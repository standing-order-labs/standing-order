#![cfg(test)]

use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    Address, Env,
};

use crate::{
    Error, SubscriptionManager, SubscriptionManagerClient, SubscriptionStatus, MIN_PERIOD_SECS,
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
    subscriber: Address,
}

fn setup(env: &Env) -> Ctx<'_> {
    env.mock_all_auths();
    env.ledger().set_timestamp(START);

    let admin = Address::generate(env);
    let token_addr = env.register_stellar_asset_contract_v2(admin).address();
    let contract_id = env.register(SubscriptionManager, ());

    let token = TokenClient::new(env, &token_addr);
    let token_admin = StellarAssetClient::new(env, &token_addr);
    let client = SubscriptionManagerClient::new(env, &contract_id);

    let merchant = Address::generate(env);
    let subscriber = Address::generate(env);
    token_admin.mint(&subscriber, &(PRICE * 10));
    token.approve(&subscriber, &contract_id, &(PRICE * 10), &APPROVE_UNTIL);

    Ctx {
        env,
        client,
        token,
        token_admin,
        contract_id,
        merchant,
        subscriber,
    }
}

fn advance(env: &Env, secs: u64) {
    env.ledger().with_mut(|l| l.timestamp += secs);
}

fn new_plan(c: &Ctx) -> u64 {
    c.client
        .create_plan(&c.merchant, &c.token.address, &PRICE, &PERIOD)
}

// ------------------------------------------------------------------ plans

#[test]
fn create_plan_stores_plan() {
    let env = Env::default();
    let c = setup(&env);
    let id = new_plan(&c);

    assert_eq!(id, 1);
    assert_eq!(c.client.plan_count(), 1);
    let plan = c.client.get_plan(&id);
    assert_eq!(plan.merchant, c.merchant);
    assert_eq!(plan.token, c.token.address);
    assert_eq!(plan.amount, PRICE);
    assert_eq!(plan.period, PERIOD);
    assert!(plan.active);
}

#[test]
fn plan_ids_increment() {
    let env = Env::default();
    let c = setup(&env);
    assert_eq!(new_plan(&c), 1);
    assert_eq!(new_plan(&c), 2);
    assert_eq!(c.client.plan_count(), 2);
}

#[test]
fn create_plan_rejects_non_positive_amount() {
    let env = Env::default();
    let c = setup(&env);
    let res = c
        .client
        .try_create_plan(&c.merchant, &c.token.address, &0, &PERIOD);
    assert_eq!(res, Err(Ok(Error::InvalidAmount)));
}

#[test]
fn create_plan_rejects_short_period() {
    let env = Env::default();
    let c = setup(&env);
    let res = c.client.try_create_plan(
        &c.merchant,
        &c.token.address,
        &PRICE,
        &(MIN_PERIOD_SECS - 1),
    );
    assert_eq!(res, Err(Ok(Error::InvalidPeriod)));
}

#[test]
fn get_plan_unknown_id_fails() {
    let env = Env::default();
    let c = setup(&env);
    assert_eq!(c.client.try_get_plan(&42), Err(Ok(Error::PlanNotFound)));
}

#[test]
fn deactivate_plan_marks_inactive_and_blocks_new_subscribers() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);

    c.client.deactivate_plan(&plan_id);
    assert!(!c.client.get_plan(&plan_id).active);
    assert_eq!(
        c.client.try_subscribe(&c.subscriber, &plan_id),
        Err(Ok(Error::PlanInactive))
    );
    assert_eq!(
        c.client.try_deactivate_plan(&plan_id),
        Err(Ok(Error::PlanAlreadyInactive))
    );
}

// ------------------------------------------------------------- subscribing

#[test]
fn subscribe_pays_first_period_immediately() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);

    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    assert_eq!(sub_id, 1);
    assert_eq!(c.token.balance(&c.merchant), PRICE);
    assert_eq!(c.token.balance(&c.subscriber), PRICE * 9);
    // The contract never custodies funds.
    assert_eq!(c.token.balance(&c.contract_id), 0);

    let sub = c.client.get_subscription(&sub_id);
    assert_eq!(sub.plan_id, plan_id);
    assert_eq!(sub.subscriber, c.subscriber);
    assert_eq!(sub.charges, 1);
    assert_eq!(sub.next_charge, START + PERIOD);
    assert_eq!(sub.status, SubscriptionStatus::Active);
}

#[test]
fn subscribe_unknown_plan_fails() {
    let env = Env::default();
    let c = setup(&env);
    assert_eq!(
        c.client.try_subscribe(&c.subscriber, &7),
        Err(Ok(Error::PlanNotFound))
    );
}

#[test]
fn subscribe_fails_when_subscriber_balance_is_insufficient() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);

    let subscriber = Address::generate(c.env);
    let initial_balance = PRICE - 1;
    c.token_admin.mint(&subscriber, &initial_balance);
    c.token
        .approve(&subscriber, &c.contract_id, &PRICE, &APPROVE_UNTIL);

    assert_eq!(c.client.plan_count(), 1);

    let res = c.client.try_subscribe(&subscriber, &plan_id);
    assert!(res.is_err());

    assert_eq!(c.client.subscription_count(), 0);
    assert_eq!(
        c.client.try_get_subscription(&1),
        Err(Ok(Error::SubscriptionNotFound))
    );

    assert_eq!(c.client.plan_count(), 1);
    assert_eq!(c.token.balance(&subscriber), initial_balance);
    assert_eq!(c.token.balance(&c.merchant), 0);
    assert_eq!(c.token.balance(&c.contract_id), 0);
}

// ---------------------------------------------------------------- charging

#[test]
fn charge_before_due_fails() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    advance(c.env, PERIOD - 1);
    assert!(!c.client.is_due(&sub_id));
    assert_eq!(c.client.try_charge(&sub_id), Err(Ok(Error::NotDue)));
}

#[test]
fn charge_after_period_pays_merchant_and_advances_schedule() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    advance(c.env, PERIOD);
    assert!(c.client.is_due(&sub_id));
    c.client.charge(&sub_id);

    assert_eq!(c.token.balance(&c.merchant), PRICE * 2);
    assert_eq!(c.token.balance(&c.subscriber), PRICE * 8);

    let sub = c.client.get_subscription(&sub_id);
    assert_eq!(sub.charges, 2);
    assert_eq!(sub.next_charge, START + 2 * PERIOD);
    assert!(!c.client.is_due(&sub_id));
}

#[test]
fn charge_cannot_be_repeated_in_the_same_period() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    advance(c.env, PERIOD);
    c.client.charge(&sub_id);
    assert_eq!(c.client.try_charge(&sub_id), Err(Ok(Error::NotDue)));
}

#[test]
fn charge_skips_missed_periods_instead_of_back_billing() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    advance(c.env, 3 * PERIOD);
    c.client.charge(&sub_id);

    let sub = c.client.get_subscription(&sub_id);
    assert_eq!(sub.charges, 2);
    assert_eq!(sub.next_charge, START + 3 * PERIOD + PERIOD);
    assert_eq!(c.client.try_charge(&sub_id), Err(Ok(Error::NotDue)));
}

#[test]
fn charge_fails_without_allowance_and_leaves_state_untouched() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);

    // A second subscriber who funds the account but never approves the contract.
    let lazy = Address::generate(c.env);
    c.token_admin.mint(&lazy, &(PRICE * 2));
    let sub_id = c.client.subscribe(&lazy, &plan_id);

    advance(c.env, PERIOD);
    assert_eq!(c.client.try_charge(&sub_id), Err(Ok(Error::PaymentFailed)));

    let sub = c.client.get_subscription(&sub_id);
    assert_eq!(sub.charges, 1);
    assert_eq!(sub.next_charge, START + PERIOD);
    assert_eq!(c.token.balance(&lazy), PRICE);
}

#[test]
fn charge_unknown_subscription_fails() {
    let env = Env::default();
    let c = setup(&env);
    assert_eq!(
        c.client.try_charge(&99),
        Err(Ok(Error::SubscriptionNotFound))
    );
    assert!(!c.client.is_due(&99));
}

#[test]
fn charge_blocked_after_plan_deactivated() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    c.client.deactivate_plan(&plan_id);
    advance(c.env, PERIOD);

    assert!(!c.client.is_due(&sub_id));
    assert_eq!(c.client.try_charge(&sub_id), Err(Ok(Error::PlanInactive)));
}

// ------------------------------------------------------------- free trials

const TRIAL: u64 = 7 * 24 * 3_600;

fn new_trial_plan(c: &Ctx) -> u64 {
    let plan_id = new_plan(c);
    c.client.set_trial_period(&plan_id, &TRIAL);
    plan_id
}

#[test]
fn plans_have_no_trial_by_default() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    assert_eq!(c.client.get_plan(&plan_id).trial_period, 0);
}

#[test]
fn set_trial_period_updates_plan_and_requires_merchant_auth() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);

    c.client.set_trial_period(&plan_id, &TRIAL);
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, c.merchant);
    assert_eq!(c.client.get_plan(&plan_id).trial_period, TRIAL);

    // Setting it back to zero removes the trial.
    c.client.set_trial_period(&plan_id, &0);
    assert_eq!(c.client.get_plan(&plan_id).trial_period, 0);
}

#[test]
fn set_trial_period_rejects_unknown_and_inactive_plans() {
    let env = Env::default();
    let c = setup(&env);
    assert_eq!(
        c.client.try_set_trial_period(&99, &TRIAL),
        Err(Ok(Error::PlanNotFound))
    );

    let plan_id = new_plan(&c);
    c.client.deactivate_plan(&plan_id);
    assert_eq!(
        c.client.try_set_trial_period(&plan_id, &TRIAL),
        Err(Ok(Error::PlanInactive))
    );
}

#[test]
fn subscribe_during_trial_defers_first_payment() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_trial_plan(&c);

    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    // Nothing moves on subscribe.
    assert_eq!(c.token.balance(&c.merchant), 0);
    assert_eq!(c.token.balance(&c.subscriber), PRICE * 10);
    assert_eq!(c.token.balance(&c.contract_id), 0);

    let sub = c.client.get_subscription(&sub_id);
    assert_eq!(sub.charges, 0);
    assert_eq!(sub.next_charge, START + TRIAL);
    assert_eq!(sub.status, SubscriptionStatus::Active);
}

#[test]
fn trial_boundary_first_charge_due_exactly_when_trial_ends() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_trial_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    // One second before the trial ends: not due.
    advance(c.env, TRIAL - 1);
    assert!(!c.client.is_due(&sub_id));
    assert_eq!(c.client.try_charge(&sub_id), Err(Ok(Error::NotDue)));

    // At the exact end of the trial the first payment is due.
    advance(c.env, 1);
    assert!(c.client.is_due(&sub_id));
    c.client.charge(&sub_id);

    assert_eq!(c.token.balance(&c.merchant), PRICE);
    let sub = c.client.get_subscription(&sub_id);
    assert_eq!(sub.charges, 1);
    assert_eq!(sub.next_charge, START + TRIAL + PERIOD);
    assert_eq!(c.client.try_charge(&sub_id), Err(Ok(Error::NotDue)));
}

#[test]
fn after_trial_subscription_follows_the_normal_period() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_trial_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    advance(c.env, TRIAL);
    c.client.charge(&sub_id);
    advance(c.env, PERIOD - 1);
    assert_eq!(c.client.try_charge(&sub_id), Err(Ok(Error::NotDue)));
    advance(c.env, 1);
    c.client.charge(&sub_id);

    assert_eq!(c.token.balance(&c.merchant), PRICE * 2);
    let sub = c.client.get_subscription(&sub_id);
    assert_eq!(sub.charges, 2);
    assert_eq!(sub.next_charge, START + TRIAL + 2 * PERIOD);
}

#[test]
fn late_first_charge_after_trial_is_not_back_billed() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_trial_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    // Keeper only shows up two periods after the trial ended.
    advance(c.env, TRIAL + 2 * PERIOD);
    c.client.charge(&sub_id);

    assert_eq!(c.token.balance(&c.merchant), PRICE);
    let sub = c.client.get_subscription(&sub_id);
    assert_eq!(sub.charges, 1);
    assert_eq!(sub.next_charge, START + TRIAL + 3 * PERIOD);
}

#[test]
fn cancel_during_trial_means_nothing_is_ever_charged() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_trial_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    advance(c.env, TRIAL - 1);
    c.client.cancel(&sub_id);

    advance(c.env, 1);
    assert!(!c.client.is_due(&sub_id));
    assert_eq!(
        c.client.try_charge(&sub_id),
        Err(Ok(Error::SubscriptionNotActive))
    );
    assert_eq!(c.token.balance(&c.merchant), 0);
    assert_eq!(c.token.balance(&c.subscriber), PRICE * 10);
    assert_eq!(c.client.get_subscription(&sub_id).charges, 0);
}

#[test]
fn trial_change_applies_only_to_new_subscriptions() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);

    // Subscribed before the trial existed: paid immediately.
    let paid = c.client.subscribe(&c.subscriber, &plan_id);
    c.client.set_trial_period(&plan_id, &TRIAL);

    let other = Address::generate(c.env);
    c.token_admin.mint(&other, &(PRICE * 2));
    c.token
        .approve(&other, &c.contract_id, &(PRICE * 2), &APPROVE_UNTIL);
    let trial = c.client.subscribe(&other, &plan_id);

    let paid_sub = c.client.get_subscription(&paid);
    assert_eq!(paid_sub.charges, 1);
    assert_eq!(paid_sub.next_charge, START + PERIOD);

    let trial_sub = c.client.get_subscription(&trial);
    assert_eq!(trial_sub.charges, 0);
    assert_eq!(trial_sub.next_charge, START + TRIAL);
    assert_eq!(c.token.balance(&c.merchant), PRICE);
}

#[test]
fn removing_the_trial_restores_immediate_first_payment() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_trial_plan(&c);
    c.client.set_trial_period(&plan_id, &0);

    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
    assert_eq!(c.token.balance(&c.merchant), PRICE);
    let sub = c.client.get_subscription(&sub_id);
    assert_eq!(sub.charges, 1);
    assert_eq!(sub.next_charge, START + PERIOD);
}

#[test]
fn two_merchants_and_many_subscribers_do_not_interfere() {
    let env = Env::default();
    let c = setup(&env);

    // Plan A: merchant A (c.merchant), amount = PRICE, period = PERIOD
    let plan_a = new_plan(&c);

    // Plan B: merchant B, distinct schedule and amount
    let merchant_b = Address::generate(c.env);
    let price_b = PRICE * 2;
    let period_b = 2 * PERIOD;
    let plan_b = c
        .client
        .create_plan(&merchant_b, &c.token.address, &price_b, &period_b);

    assert_eq!(c.client.plan_count(), 2);

    // Subscriber 1 (c.subscriber from setup) joins Plan A
    let sub_1 = c.subscriber.clone();
    let sub_1_id = c.client.subscribe(&sub_1, &plan_a);

    // Subscriber 2 joins Plan A
    let sub_2 = Address::generate(c.env);
    c.token_admin.mint(&sub_2, &(PRICE * 10));
    c.token
        .approve(&sub_2, &c.contract_id, &(PRICE * 10), &APPROVE_UNTIL);
    let sub_2_id = c.client.subscribe(&sub_2, &plan_a);

    // Subscriber 3 joins Plan B
    let sub_3 = Address::generate(c.env);
    c.token_admin.mint(&sub_3, &(price_b * 10));
    c.token
        .approve(&sub_3, &c.contract_id, &(price_b * 10), &APPROVE_UNTIL);
    let sub_3_id = c.client.subscribe(&sub_3, &plan_b);

    assert_eq!(c.client.subscription_count(), 3);

    // Initial state after subscribe (first period transferred immediately)
    assert_eq!(c.token.balance(&c.merchant), PRICE * 2);
    assert_eq!(c.token.balance(&merchant_b), price_b);
    assert_eq!(c.token.balance(&sub_1), PRICE * 9);
    assert_eq!(c.token.balance(&sub_2), PRICE * 9);
    assert_eq!(c.token.balance(&sub_3), price_b * 9);
    assert_eq!(c.token.balance(&c.contract_id), 0);

    // Advance to T = START + PERIOD
    advance(c.env, PERIOD);
    assert!(c.client.is_due(&sub_1_id));
    assert!(c.client.is_due(&sub_2_id));
    assert!(!c.client.is_due(&sub_3_id));
    assert_eq!(c.client.try_charge(&sub_3_id), Err(Ok(Error::NotDue)));

    // Charge sub_1 and verify sub_2 / sub_3 remain unaffected
    c.client.charge(&sub_1_id);
    let s1 = c.client.get_subscription(&sub_1_id);
    assert_eq!(s1.charges, 2);
    assert_eq!(s1.next_charge, START + 2 * PERIOD);

    let s2 = c.client.get_subscription(&sub_2_id);
    assert_eq!(s2.charges, 1);
    assert_eq!(s2.next_charge, START + PERIOD);

    let s3 = c.client.get_subscription(&sub_3_id);
    assert_eq!(s3.charges, 1);
    assert_eq!(s3.next_charge, START + period_b);

    assert_eq!(c.token.balance(&c.merchant), PRICE * 3);
    assert_eq!(c.token.balance(&sub_1), PRICE * 8);
    assert_eq!(c.token.balance(&sub_2), PRICE * 9);
    assert_eq!(c.token.balance(&sub_3), price_b * 9);

    // Charge sub_2 within the same period
    c.client.charge(&sub_2_id);
    assert_eq!(c.token.balance(&c.merchant), PRICE * 4);
    assert_eq!(c.token.balance(&sub_2), PRICE * 8);

    // Advance to T = START + 2 * PERIOD
    advance(c.env, PERIOD);
    assert!(c.client.is_due(&sub_1_id));
    assert!(c.client.is_due(&sub_2_id));
    assert!(c.client.is_due(&sub_3_id));

    // Charge sub_1 and sub_3, but leave sub_2 uncharged to prove independent schedules
    c.client.charge(&sub_1_id);
    c.client.charge(&sub_3_id);

    // Assert independent next_charge and charges counts
    let s1_final = c.client.get_subscription(&sub_1_id);
    assert_eq!(s1_final.charges, 3);
    assert_eq!(s1_final.next_charge, START + 3 * PERIOD);
    assert!(!c.client.is_due(&sub_1_id));

    let s2_final = c.client.get_subscription(&sub_2_id);
    assert_eq!(s2_final.charges, 2);
    assert_eq!(s2_final.next_charge, START + 2 * PERIOD);
    assert!(c.client.is_due(&sub_2_id));

    let s3_final = c.client.get_subscription(&sub_3_id);
    assert_eq!(s3_final.charges, 2);
    assert_eq!(s3_final.next_charge, START + 2 * period_b);
    assert!(!c.client.is_due(&sub_3_id));

    // Assert final merchant and subscriber balances
    assert_eq!(c.token.balance(&c.merchant), PRICE * 5);
    assert_eq!(c.token.balance(&merchant_b), price_b * 2);
    assert_eq!(c.token.balance(&sub_1), PRICE * 7);
    assert_eq!(c.token.balance(&sub_2), PRICE * 8);
    assert_eq!(c.token.balance(&sub_3), price_b * 8);
    assert_eq!(c.token.balance(&c.contract_id), 0);
}

// -------------------------------------------------------------- cancelling

#[test]
fn cancel_stops_future_charges() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    c.client.cancel(&sub_id);
    assert_eq!(
        c.client.get_subscription(&sub_id).status,
        SubscriptionStatus::Cancelled
    );

    advance(c.env, PERIOD);
    assert!(!c.client.is_due(&sub_id));
    assert_eq!(
        c.client.try_charge(&sub_id),
        Err(Ok(Error::SubscriptionNotActive))
    );
}

#[test]
fn cancel_twice_fails() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    c.client.cancel(&sub_id);
    assert_eq!(
        c.client.try_cancel(&sub_id),
        Err(Ok(Error::SubscriptionNotActive))
    );
}

#[test]
fn cancel_requires_subscriber_authorization() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    c.client.cancel(&sub_id);

    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, c.subscriber);
}

// ------------------------------------------------------------------ ttl bump

#[test]
fn bump_subscription_extends_both_ttls_and_preserves_values() {
    use crate::types::DataKey;
    use soroban_sdk::testutils::storage::Persistent as _;

    let env = Env::default();
    let c = setup(&env);
    env.ledger().with_mut(|l| l.sequence_number = 1_000);

    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
    let plan_before = c.client.get_plan(&plan_id);
    let sub_before = c.client.get_subscription(&sub_id);

    let day_in_ledgers: u32 = 17_280;
    let ttl_extend_to: u32 = 30 * day_in_ledgers;

    // Advance 16 days so remaining TTL (14 days) drops below the 15-day threshold.
    env.ledger()
        .with_mut(|l| l.sequence_number += 16 * day_in_ledgers);

    let (plan_ttl_before, sub_ttl_before) = env.as_contract(&c.contract_id, || {
        (
            env.storage().persistent().get_ttl(&DataKey::Plan(plan_id)),
            env.storage().persistent().get_ttl(&DataKey::Sub(sub_id)),
        )
    });
    assert_eq!(plan_ttl_before, 14 * day_in_ledgers);
    assert_eq!(sub_ttl_before, 14 * day_in_ledgers);

    // Clear any mocked auths from setup and call `bump_subscription` without auth.
    env.set_auths(&[]);
    c.client.bump_subscription(&sub_id);
    assert!(env.auths().is_empty());

    let (plan_ttl_after, sub_ttl_after) = env.as_contract(&c.contract_id, || {
        (
            env.storage().persistent().get_ttl(&DataKey::Plan(plan_id)),
            env.storage().persistent().get_ttl(&DataKey::Sub(sub_id)),
        )
    });
    assert_eq!(plan_ttl_after, ttl_extend_to);
    assert_eq!(sub_ttl_after, ttl_extend_to);

    // Stored values remain unchanged.
    assert_eq!(c.client.get_plan(&plan_id), plan_before);
    assert_eq!(c.client.get_subscription(&sub_id), sub_before);
}

#[test]
fn bump_subscription_unknown_subscription_fails() {
    let env = Env::default();
    let c = setup(&env);
    assert_eq!(
        c.client.try_bump_subscription(&99),
        Err(Ok(Error::SubscriptionNotFound))
    );
}

#[test]
fn bump_subscription_missing_plan_fails() {
    use crate::types::DataKey;

    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    env.as_contract(&c.contract_id, || {
        env.storage().persistent().remove(&DataKey::Plan(plan_id));
    });

    assert_eq!(
        c.client.try_bump_subscription(&sub_id),
        Err(Ok(Error::PlanNotFound))
    );
}

// ------------------------------------------------ subscriber subscription index

#[test]
fn list_subscriptions_empty_for_unknown_subscriber() {
    let env = Env::default();
    let c = setup(&env);
    let stranger = Address::generate(c.env);

    assert!(c.client.list_subscriptions(&stranger, &0, &10).is_empty());
    assert!(c
        .client
        .list_subscriptions(&c.subscriber, &0, &0)
        .is_empty());
}

#[test]
fn list_subscriptions_paginates_partial_and_out_of_range_pages() {
    let env = Env::default();
    let c = setup(&env);
    let plan1 = new_plan(&c);
    let plan2 = new_plan(&c);

    let other = Address::generate(c.env);
    c.token_admin.mint(&other, &(PRICE * 2));

    let s1 = c.client.subscribe(&c.subscriber, &plan1);
    let s2 = c.client.subscribe(&c.subscriber, &plan2);
    let _other_sub = c.client.subscribe(&other, &plan1);
    let s4 = c.client.subscribe(&c.subscriber, &plan1);
    let s5 = c.client.subscribe(&c.subscriber, &plan2);

    // Cancelled subscriptions remain in the index in creation order.
    c.client.cancel(&s2);

    let page1 = c.client.list_subscriptions(&c.subscriber, &0, &2);
    assert_eq!(page1.len(), 2);
    assert_eq!(page1.get(0), Some(s1));
    assert_eq!(page1.get(1), Some(s2));

    // Partial page at the end (`c.subscriber` has 4 subscriptions: s1, s2, s4, s5).
    let page2 = c.client.list_subscriptions(&c.subscriber, &2, &5);
    assert_eq!(page2.len(), 2);
    assert_eq!(page2.get(0), Some(s4));
    assert_eq!(page2.get(1), Some(s5));

    // Zero limit and out-of-range offsets return empty pages.
    assert!(c
        .client
        .list_subscriptions(&c.subscriber, &0, &0)
        .is_empty());
    assert!(c
        .client
        .list_subscriptions(&c.subscriber, &4, &2)
        .is_empty());
    assert!(c
        .client
        .list_subscriptions(&c.subscriber, &100, &10)
        .is_empty());

    // Overflow-safe `start + limit`.
    let page_max = c.client.list_subscriptions(&c.subscriber, &3, &u32::MAX);
    assert_eq!(page_max.len(), 1);
    assert_eq!(page_max.get(0), Some(s5));

    // Other subscriber stays isolated.
    let other_page = c.client.list_subscriptions(&other, &0, &10);
    assert_eq!(other_page.len(), 1);
}

#[test]
fn subscriptions_of_index_survives_ttl_extension() {
    use crate::types::DataKey;
    use soroban_sdk::testutils::storage::Persistent as _;

    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);

    env.ledger().with_mut(|l| l.sequence_number = 1_000);
    let s1 = c.client.subscribe(&c.subscriber, &plan_id);

    let day_in_ledgers: u32 = 17_280;
    let ttl_extend_to: u32 = 30 * day_in_ledgers;

    // Initial write sets TTL to 30 days.
    let initial_ttl = env.as_contract(&c.contract_id, || {
        env.storage()
            .persistent()
            .get_ttl(&DataKey::SubscriptionsOf(c.subscriber.clone()))
    });
    assert_eq!(initial_ttl, ttl_extend_to);

    // Advance 16 days so remaining TTL (14 days) drops below the 15-day threshold.
    env.ledger()
        .with_mut(|l| l.sequence_number += 16 * day_in_ledgers);
    let before_read_ttl = env.as_contract(&c.contract_id, || {
        env.storage()
            .persistent()
            .get_ttl(&DataKey::SubscriptionsOf(c.subscriber.clone()))
    });
    assert_eq!(before_read_ttl, 14 * day_in_ledgers);

    // Reading via `list_subscriptions` extends the index TTL back to 30 days.
    let listed = c.client.list_subscriptions(&c.subscriber, &0, &10);
    assert_eq!(listed.len(), 1);
    assert_eq!(listed.get(0), Some(s1));

    let after_read_ttl = env.as_contract(&c.contract_id, || {
        env.storage()
            .persistent()
            .get_ttl(&DataKey::SubscriptionsOf(c.subscriber.clone()))
    });
    assert_eq!(after_read_ttl, ttl_extend_to);

    // Advance another 16 days and write a second subscription: index survives and extends again.
    env.ledger()
        .with_mut(|l| l.sequence_number += 16 * day_in_ledgers);
    let s2 = c.client.subscribe(&c.subscriber, &plan_id);

    let after_write_ttl = env.as_contract(&c.contract_id, || {
        env.storage()
            .persistent()
            .get_ttl(&DataKey::SubscriptionsOf(c.subscriber.clone()))
    });
    assert_eq!(after_write_ttl, ttl_extend_to);

    let all = c.client.list_subscriptions(&c.subscriber, &0, &10);
    assert_eq!(all.len(), 2);
    assert_eq!(all.get(0), Some(s1));
    assert_eq!(all.get(1), Some(s2));
}
