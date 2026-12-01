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

// ------------------------------------------------------------ admin & pause

#[test]
fn init_admin_sets_admin_and_rejects_reinitialization() {
    let env = Env::default();
    let c = setup(&env);
    let admin = Address::generate(c.env);
    let other = Address::generate(c.env);

    assert_eq!(c.client.get_admin(), None);
    assert_eq!(c.client.get_pending_admin(), None);
    assert!(!c.client.is_paused());

    c.client.init_admin(&admin);
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, admin);
    assert_eq!(c.client.get_admin(), Some(admin));

    assert_eq!(
        c.client.try_init_admin(&other),
        Err(Ok(Error::AdminAlreadyInitialized))
    );
}

#[test]
fn admin_operations_fail_when_uninitialized() {
    let env = Env::default();
    let c = setup(&env);
    let candidate = Address::generate(c.env);

    assert_eq!(
        c.client.try_nominate_admin(&candidate),
        Err(Ok(Error::AdminNotInitialized))
    );
    assert_eq!(c.client.try_accept_admin(), Err(Ok(Error::NoPendingAdmin)));
    assert_eq!(c.client.try_pause(), Err(Ok(Error::AdminNotInitialized)));
    assert_eq!(c.client.try_unpause(), Err(Ok(Error::AdminNotInitialized)));
}

#[test]
fn admin_two_step_transfer_transitions_and_authorization() {
    let env = Env::default();
    let c = setup(&env);
    let admin = Address::generate(c.env);
    let wrong_candidate = Address::generate(c.env);
    let next_admin = Address::generate(c.env);

    c.client.init_admin(&admin);

    // Nominate a wrong address, then overwrite nomination before acceptance.
    c.client.nominate_admin(&wrong_candidate);
    assert_eq!(c.client.get_pending_admin(), Some(wrong_candidate));
    c.client.nominate_admin(&next_admin);
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, admin);
    assert_eq!(c.client.get_admin(), Some(admin));
    assert_eq!(c.client.get_pending_admin(), Some(next_admin.clone()));

    // Pending admin accepts; old admin loses privileges and pending clears.
    c.client.accept_admin();
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, next_admin);
    assert_eq!(c.client.get_admin(), Some(next_admin.clone()));
    assert_eq!(c.client.get_pending_admin(), None);

    // Second accept fails because pending admin was cleared.
    assert_eq!(c.client.try_accept_admin(), Err(Ok(Error::NoPendingAdmin)));

    // Pause requires the new admin's authorization.
    c.client.pause();
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, next_admin);
}

#[test]
fn admin_methods_reject_missing_authorization() {
    let env = Env::default();
    let c = setup(&env);
    let admin = Address::generate(c.env);
    let next_admin = Address::generate(c.env);

    c.client.init_admin(&admin);
    c.client.nominate_admin(&next_admin);

    env.set_auths(&[]);
    assert!(c.client.try_accept_admin().is_err());
    assert!(c.client.try_nominate_admin(&next_admin).is_err());
    assert!(c.client.try_pause().is_err());

    // Restore mocked auths, pause, then verify unpause rejects without auth.
    env.mock_all_auths();
    c.client.pause();
    env.set_auths(&[]);
    assert!(c.client.try_unpause().is_err());
}

#[test]
fn pause_and_unpause_transitions_and_errors() {
    let env = Env::default();
    let c = setup(&env);
    let admin = Address::generate(c.env);
    c.client.init_admin(&admin);

    assert_eq!(c.client.try_unpause(), Err(Ok(Error::NotPaused)));

    c.client.pause();
    assert!(c.client.is_paused());
    assert_eq!(c.client.try_pause(), Err(Ok(Error::AlreadyPaused)));

    c.client.unpause();
    assert!(!c.client.is_paused());
    assert_eq!(c.client.try_unpause(), Err(Ok(Error::NotPaused)));
}

#[test]
fn paused_contract_blocks_plan_subscribe_charge_but_allows_cancel() {
    let env = Env::default();
    let c = setup(&env);
    let admin = Address::generate(c.env);
    c.client.init_admin(&admin);

    let plan_id = new_plan(&c);
    let sub1 = c.client.subscribe(&c.subscriber, &plan_id);
    let sub2 = c.client.subscribe(&c.subscriber, &plan_id);
    advance(c.env, PERIOD);
    assert!(c.client.is_due(&sub2));

    c.client.pause();
    assert!(c.client.is_paused());
    assert!(!c.client.is_due(&sub2));

    // create_plan, subscribe, and charge revert while paused.
    assert_eq!(
        c.client
            .try_create_plan(&c.merchant, &c.token.address, &PRICE, &PERIOD),
        Err(Ok(Error::ContractPaused))
    );
    assert_eq!(
        c.client.try_subscribe(&c.subscriber, &plan_id),
        Err(Ok(Error::ContractPaused))
    );
    assert_eq!(c.client.try_charge(&sub2), Err(Ok(Error::ContractPaused)));

    // Subscribers can still cancel while paused.
    c.client.cancel(&sub1);
    assert_eq!(
        c.client.get_subscription(&sub1).status,
        SubscriptionStatus::Cancelled
    );

    // After unpausing, normal operations resume.
    c.client.unpause();
    assert!(!c.client.is_paused());
    assert!(c.client.is_due(&sub2));
    c.client.charge(&sub2);
    assert_eq!(c.client.get_subscription(&sub2).charges, 2);

    let plan2 = new_plan(&c);
    let sub3 = c.client.subscribe(&c.subscriber, &plan2);
    assert_eq!(
        c.client.get_subscription(&sub3).status,
        SubscriptionStatus::Active
    );
}
