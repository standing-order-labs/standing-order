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
