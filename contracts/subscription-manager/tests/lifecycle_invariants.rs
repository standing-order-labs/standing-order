//! Lifecycle invariants checked through the public contract interface:
//!
//! - #129: `plan_count` and `subscription_count` only ever increase, by one per
//!   successful create/subscribe, and failed calls change neither.
//! - #130: resubscribing after a cancel is allowed and creates a new subscription.
//! - #133: pausing leaves plans and subscriptions untouched.
//! - #138: schedule math near the largest u64 timestamps never panics or wraps.
//!
//! These live in their own integration-test file so they don't touch the
//! crate's unit tests in `src/test.rs`.

use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    Address, Env,
};
use subscription_manager::{
    Error, Plan, Subscription, SubscriptionManager, SubscriptionManagerClient, SubscriptionStatus,
};

const START: u64 = 1_700_000_000;
const PERIOD: u64 = 30 * 24 * 3_600;
const PRICE: i128 = 10_000_000;
const APPROVE_UNTIL: u32 = 100_000;

struct Ctx<'a> {
    env: &'a Env,
    client: SubscriptionManagerClient<'a>,
    token: TokenClient<'a>,
    token_admin: StellarAssetClient<'a>,
    contract_id: Address,
    merchant: Address,
}

fn setup(env: &Env) -> Ctx<'_> {
    env.mock_all_auths();
    env.ledger().set_timestamp(START);
    let token_addr = env
        .register_stellar_asset_contract_v2(Address::generate(env))
        .address();
    let contract_id = env.register(SubscriptionManager, ());
    let client = SubscriptionManagerClient::new(env, &contract_id);
    client.init_admin(&Address::generate(env));
    client.allow_token(&token_addr);
    Ctx {
        env,
        client,
        token: TokenClient::new(env, &token_addr),
        token_admin: StellarAssetClient::new(env, &token_addr),
        contract_id,
        merchant: Address::generate(env),
    }
}

/// A funded subscriber that has approved the contract for future charges.
fn funded_subscriber(c: &Ctx) -> Address {
    let who = Address::generate(c.env);
    c.token_admin.mint(&who, &(PRICE * 10));
    c.token
        .approve(&who, &c.contract_id, &(PRICE * 10), &APPROVE_UNTIL);
    who
}

fn new_plan(c: &Ctx) -> u64 {
    c.client
        .create_plan(&c.merchant, &c.token.address, &PRICE, &PERIOD)
}

fn set_time(env: &Env, t: u64) {
    env.ledger().set_timestamp(t);
}

fn counters(c: &Ctx) -> (u64, u64) {
    (c.client.plan_count(), c.client.subscription_count())
}

// ------------------------------------------------------------------ #129

#[test]
fn plan_count_rises_by_one_per_create_plan_and_not_on_deactivate() {
    let env = Env::default();
    let c = setup(&env);
    assert_eq!(c.client.plan_count(), 0);

    let mut ids = std::vec::Vec::new();
    for expected in 1..=3u64 {
        let id = new_plan(&c);
        ids.push(id);
        assert_eq!(c.client.plan_count(), expected);
    }
    // Ids are the counter's values: distinct and increasing.
    assert!(ids.windows(2).all(|w| w[0] < w[1]));

    c.client.deactivate_plan(&ids[0]);
    assert_eq!(c.client.plan_count(), 3);
    assert_eq!(c.client.subscription_count(), 0);
}

#[test]
fn subscription_count_rises_by_one_per_subscribe_and_not_on_cancel() {
    let env = Env::default();
    let c = setup(&env);
    let plan = new_plan(&c);

    let mut subs = std::vec::Vec::new();
    for expected in 1..=3u64 {
        let id = c.client.subscribe(&funded_subscriber(&c), &plan);
        subs.push(id);
        assert_eq!(c.client.subscription_count(), expected);
    }
    assert!(subs.windows(2).all(|w| w[0] < w[1]));

    c.client.cancel(&subs[1]);
    assert_eq!(counters(&c), (1, 3));
}

#[test]
fn failed_calls_change_neither_counter() {
    let env = Env::default();
    let c = setup(&env);
    let plan = new_plan(&c);
    let subscriber = funded_subscriber(&c);
    c.client.subscribe(&subscriber, &plan);
    let before = counters(&c);

    // create_plan rejections.
    assert_eq!(
        c.client
            .try_create_plan(&c.merchant, &c.token.address, &0, &PERIOD),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        c.client
            .try_create_plan(&c.merchant, &c.token.address, &PRICE, &1),
        Err(Ok(Error::InvalidPeriod))
    );
    let other_token = Address::generate(&env);
    assert_eq!(
        c.client
            .try_create_plan(&c.merchant, &other_token, &PRICE, &PERIOD),
        Err(Ok(Error::TokenNotAllowed))
    );
    // subscribe rejections.
    assert_eq!(
        c.client.try_subscribe(&funded_subscriber(&c), &999),
        Err(Ok(Error::PlanNotFound))
    );
    assert_eq!(
        c.client.try_subscribe(&subscriber, &plan),
        Err(Ok(Error::DuplicateActiveSubscription))
    );
    // A subscriber who can't pay the first period: the token's own transfer
    // error aborts the call (not a subscription-manager error code).
    let broke = Address::generate(&env);
    assert!(c.client.try_subscribe(&broke, &plan).is_err());
    // Paused.
    c.client.pause();
    assert_eq!(
        c.client
            .try_create_plan(&c.merchant, &c.token.address, &PRICE, &PERIOD),
        Err(Ok(Error::ContractPaused))
    );
    assert_eq!(
        c.client.try_subscribe(&funded_subscriber(&c), &plan),
        Err(Ok(Error::ContractPaused))
    );

    assert_eq!(counters(&c), before);

    // After the failures the next ids continue without a gap.
    c.client.unpause();
    assert_eq!(new_plan(&c), before.0 + 1);
    assert_eq!(
        c.client.subscribe(&funded_subscriber(&c), &plan),
        before.1 + 1
    );
}

// ------------------------------------------------------------------ #130

#[test]
fn resubscribing_after_cancel_creates_a_new_subscription_with_its_own_schedule() {
    let env = Env::default();
    let c = setup(&env);
    let plan = new_plan(&c);
    let subscriber = funded_subscriber(&c);

    let first = c.client.subscribe(&subscriber, &plan);
    set_time(&env, START + 1_000);
    c.client.cancel(&first);

    set_time(&env, START + 5_000);
    let second = c.client.subscribe(&subscriber, &plan);
    assert_ne!(first, second);
    assert!(second > first);

    // The old subscription stays cancelled and can't be charged, even once due.
    let old = c.client.get_subscription(&first);
    assert_eq!(old.status, SubscriptionStatus::Cancelled);
    set_time(&env, START + PERIOD + 10_000);
    assert_eq!(
        c.client.try_charge(&first),
        Err(Ok(Error::SubscriptionNotActive))
    );
    assert_eq!(c.client.get_subscription(&first), old);

    // The new one starts its own schedule at the second subscribe time.
    let new = c.client.get_subscription(&second);
    assert_eq!(new.status, SubscriptionStatus::Active);
    assert_eq!(new.charges, 1);
    assert_eq!(new.next_charge, START + 5_000 + PERIOD);
    assert_ne!(new.next_charge, old.next_charge);
}

#[test]
fn a_second_subscribe_while_the_new_one_is_active_is_rejected() {
    let env = Env::default();
    let c = setup(&env);
    let plan = new_plan(&c);
    let subscriber = funded_subscriber(&c);

    let first = c.client.subscribe(&subscriber, &plan);
    c.client.cancel(&first);
    c.client.subscribe(&subscriber, &plan);
    let count = c.client.subscription_count();

    assert_eq!(
        c.client.try_subscribe(&subscriber, &plan),
        Err(Ok(Error::DuplicateActiveSubscription))
    );
    assert_eq!(c.client.subscription_count(), count);
}

// ------------------------------------------------------------------ #133

#[test]
fn pausing_leaves_plans_and_subscriptions_untouched_and_unpause_restores_charging() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let kept_by = funded_subscriber(&c);
    let cancelled_by = funded_subscriber(&c);
    let kept = c.client.subscribe(&kept_by, &plan_id);
    let to_cancel = c.client.subscribe(&cancelled_by, &plan_id);

    let plan_before: Plan = c.client.get_plan(&plan_id);
    let sub_before: Subscription = c.client.get_subscription(&kept);
    let counts_before = counters(&c);

    c.client.pause();
    assert!(c.client.is_paused());
    assert_eq!(c.client.get_plan(&plan_id), plan_before);
    assert_eq!(c.client.get_subscription(&kept), sub_before);

    // New activity is blocked with ContractPaused, even for a due subscription.
    set_time(&env, sub_before.next_charge);
    assert_eq!(
        c.client
            .try_create_plan(&c.merchant, &c.token.address, &PRICE, &PERIOD),
        Err(Ok(Error::ContractPaused))
    );
    assert_eq!(
        c.client.try_subscribe(&funded_subscriber(&c), &plan_id),
        Err(Ok(Error::ContractPaused))
    );
    assert_eq!(c.client.try_charge(&kept), Err(Ok(Error::ContractPaused)));
    assert_eq!(c.client.get_subscription(&kept), sub_before);

    // Cancel still works while paused.
    c.client.cancel(&to_cancel);
    assert_eq!(
        c.client.get_subscription(&to_cancel).status,
        SubscriptionStatus::Cancelled
    );

    c.client.unpause();
    assert!(!c.client.is_paused());
    assert_eq!(c.client.get_plan(&plan_id), plan_before);
    assert_eq!(c.client.get_subscription(&kept), sub_before);
    assert_eq!(counters(&c), counts_before);

    // The due subscription charges normally after unpausing.
    let merchant_before = c.token.balance(&c.merchant);
    c.client.charge(&kept);
    let after = c.client.get_subscription(&kept);
    assert_eq!(after.charges, sub_before.charges + 1);
    assert_eq!(after.next_charge, sub_before.next_charge + PERIOD);
    assert_eq!(c.token.balance(&c.merchant), merchant_before + PRICE);
}

// ------------------------------------------------------------------ #138

#[test]
fn subscribe_near_u64_max_succeeds_while_the_schedule_fits() {
    let env = Env::default();
    let c = setup(&env);
    let plan = new_plan(&c);

    // now + period still fits in a u64: subscribe works and next_charge is exact.
    let now = u64::MAX - PERIOD;
    set_time(&env, now);
    let sub = c.client.subscribe(&funded_subscriber(&c), &plan);
    assert_eq!(c.client.get_subscription(&sub).next_charge, u64::MAX);
}

#[test]
fn subscribe_past_the_last_representable_period_returns_schedule_overflow() {
    let env = Env::default();
    let c = setup(&env);
    let plan = new_plan(&c);
    let subscriber = funded_subscriber(&c);
    let balance = c.token.balance(&subscriber);
    let count = c.client.subscription_count();

    // now + period would wrap: a typed error, no panic, no payment, no id used.
    set_time(&env, u64::MAX - PERIOD + 1);
    assert_eq!(
        c.client.try_subscribe(&subscriber, &plan),
        Err(Ok(Error::ScheduleOverflow))
    );
    set_time(&env, u64::MAX);
    assert_eq!(
        c.client.try_subscribe(&subscriber, &plan),
        Err(Ok(Error::ScheduleOverflow))
    );
    assert_eq!(c.token.balance(&subscriber), balance);
    assert_eq!(c.client.subscription_count(), count);
}

#[test]
fn charges_near_u64_max_move_next_charge_forward_then_stop_with_schedule_overflow() {
    let env = Env::default();
    let c = setup(&env);
    let plan = new_plan(&c);
    let subscriber = funded_subscriber(&c);

    let t0 = u64::MAX - 2 * PERIOD;
    set_time(&env, t0);
    let sub = c.client.subscribe(&subscriber, &plan);
    let mut last = c.client.get_subscription(&sub).next_charge;
    assert_eq!(last, u64::MAX - PERIOD);

    // Due at u64::MAX - PERIOD: the next charge lands exactly on u64::MAX.
    set_time(&env, last);
    c.client.charge(&sub);
    let after = c.client.get_subscription(&sub);
    assert!(
        after.next_charge > last,
        "next_charge must never go backwards"
    );
    assert_eq!(after.next_charge, u64::MAX);
    last = after.next_charge;

    // Due at u64::MAX: the following period can't be represented, so charge
    // refuses with ScheduleOverflow before moving any funds, and the stored
    // schedule is unchanged (it does not wrap to a small timestamp).
    set_time(&env, u64::MAX);
    let merchant_before = c.token.balance(&c.merchant);
    assert_eq!(c.client.try_charge(&sub), Err(Ok(Error::ScheduleOverflow)));
    let stuck = c.client.get_subscription(&sub);
    assert_eq!(stuck.next_charge, last);
    assert_eq!(stuck.charges, after.charges);
    assert_eq!(c.token.balance(&c.merchant), merchant_before);
}

#[test]
fn a_long_missed_gap_near_u64_max_skips_ahead_without_wrapping() {
    let env = Env::default();
    let c = setup(&env);
    let plan = new_plan(&c);

    // Subscribe, then let many periods pass: missed periods are skipped, so the
    // next charge is one period after "now", never a wrapped value.
    set_time(&env, u64::MAX - 10 * PERIOD);
    let sub = c.client.subscribe(&funded_subscriber(&c), &plan);
    let first_due = c.client.get_subscription(&sub).next_charge;

    let now = u64::MAX - 3 * PERIOD - 7;
    set_time(&env, now);
    c.client.charge(&sub);
    let next = c.client.get_subscription(&sub).next_charge;
    assert!(next > first_due);
    assert_eq!(next, now + PERIOD);
}
