#![cfg(test)]

use soroban_sdk::{
    testutils::{Address as _, Events as _, Ledger as _, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    vec, Address, BytesN, Env, Event, IntoVal, Val, Vec,
};

use crate::{
    events, ChargeManyResult, Error, Plan, Subscription, SubscriptionManager,
    SubscriptionManagerClient, SubscriptionStatus, MAX_CANCEL_MANY, MAX_CHARGE_MANY,
    MAX_PERIOD_SECS, MIN_PERIOD_SECS,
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
    /// The contract's admin, set by the constructor at registration.
    admin: Address,
}

/// Registers the contract with a freshly generated admin. Most tests don't
/// care which address the admin is, only that admin-gated calls work.
fn setup(env: &Env) -> Ctx<'_> {
    setup_with_admin(env, &Address::generate(env))
}

/// Registers the contract with `admin` passed to its constructor, for tests
/// that need to assert against a specific admin address later.
fn setup_with_admin<'a>(env: &'a Env, admin: &Address) -> Ctx<'a> {
    env.mock_all_auths();
    env.ledger().set_timestamp(START);

    let token_sac_admin = Address::generate(env);
    let token_addr = env
        .register_stellar_asset_contract_v2(token_sac_admin)
        .address();
    let contract_id = env.register(SubscriptionManager, (admin.clone(),));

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
        admin: admin.clone(),
    }
}

fn advance(env: &Env, secs: u64) {
    env.ledger().with_mut(|l| l.timestamp += secs);
}

/// `event` as the subscription manager would emit it, for comparing with
/// `env.events().all()`.
fn emitted(c: &Ctx, event: &impl Event) -> (Address, Vec<Val>, Val) {
    (
        c.contract_id.clone(),
        event.topics(c.env),
        event.data(c.env),
    )
}

/// Events the subscription manager emitted during the last contract call.
fn manager_events(c: &Ctx) -> soroban_sdk::testutils::ContractEvents {
    c.env.events().all().filter_by_contract(&c.contract_id)
}

/// Puts the test token on the allow-list. The admin always exists (it is
/// set by the constructor at registration), so this only needs to allow the
/// token.
fn allow_test_token(c: &Ctx) {
    if !c.client.is_token_allowed(&c.token.address) {
        c.client.allow_token(&c.token.address);
    }
}

fn new_plan(c: &Ctx) -> u64 {
    allow_test_token(c);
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
fn create_plan_emits_plan_created() {
    let env = Env::default();
    let c = setup(&env);
    allow_test_token(&c);

    let plan_id = c
        .client
        .create_plan(&c.merchant, &c.token.address, &PRICE, &PERIOD);

    let mut expected = Vec::new(&env);
    expected.push_back(emitted(
        &c,
        &events::PlanCreated {
            plan_id,
            merchant: c.merchant.clone(),
            token: c.token.address.clone(),
            amount: PRICE,
            period: PERIOD,
        },
    ));
    assert_eq!(manager_events(&c), expected);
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
fn exhausted_plan_id_counter_returns_typed_error() {
    use crate::types::DataKey;

    let env = Env::default();
    let c = setup(&env);
    allow_test_token(&c);
    env.as_contract(&c.contract_id, || {
        env.storage().instance().set(&DataKey::PlanCount, &u64::MAX);
    });

    assert_eq!(
        c.client
            .try_create_plan(&c.merchant, &c.token.address, &PRICE, &PERIOD),
        Err(Ok(Error::IdExhausted))
    );
    assert_eq!(c.client.plan_count(), u64::MAX);
}

#[test]
fn exhausted_subscription_id_counter_returns_typed_error_without_payment() {
    use crate::types::DataKey;

    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    env.as_contract(&c.contract_id, || {
        env.storage().instance().set(&DataKey::SubCount, &u64::MAX);
    });
    let subscriber_balance = c.token.balance(&c.subscriber);

    assert_eq!(
        c.client.try_subscribe(&c.subscriber, &plan_id),
        Err(Ok(Error::IdExhausted))
    );
    assert_eq!(c.client.subscription_count(), u64::MAX);
    assert_eq!(c.token.balance(&c.subscriber), subscriber_balance);
    assert_eq!(c.token.balance(&c.merchant), 0);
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
fn create_plan_accepts_min_period() {
    let env = Env::default();
    let c = setup(&env);
    allow_test_token(&c);
    let plan_id = c
        .client
        .create_plan(&c.merchant, &c.token.address, &PRICE, &MIN_PERIOD_SECS);

    let plan = c.client.get_plan(&plan_id);
    assert_eq!(plan.period, MIN_PERIOD_SECS);
    assert!(plan.active);

    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
    let sub = c.client.get_subscription(&sub_id);
    assert_eq!(sub.charges, 1);
    assert_eq!(sub.next_charge, START + MIN_PERIOD_SECS);
    assert_eq!(sub.status, SubscriptionStatus::Active);
}

#[test]
fn max_period_is_ten_365_day_years() {
    // Clients validate periods before sending them, so this value is part of
    // the interface.
    assert_eq!(MAX_PERIOD_SECS, 315_360_000);
}

#[test]
fn create_plan_accepts_the_longest_period_and_charges_on_it() {
    let env = Env::default();
    let c = setup(&env);
    allow_test_token(&c);
    let plan_id = c
        .client
        .create_plan(&c.merchant, &c.token.address, &PRICE, &MAX_PERIOD_SECS);
    assert_eq!(c.client.get_plan(&plan_id).period, MAX_PERIOD_SECS);

    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
    assert_eq!(
        c.client.get_subscription(&sub_id).next_charge,
        START + MAX_PERIOD_SECS
    );

    advance(c.env, MAX_PERIOD_SECS - 1);
    assert_eq!(c.client.try_charge(&sub_id), Err(Ok(Error::NotDue)));
    advance(c.env, 1);
    c.client.charge(&sub_id);
    let sub = c.client.get_subscription(&sub_id);
    assert_eq!(sub.charges, 2);
    assert_eq!(sub.next_charge, START + 2 * MAX_PERIOD_SECS);
    assert_eq!(c.token.balance(&c.merchant), PRICE * 2);
}

#[test]
fn create_plan_rejects_a_period_one_second_over_the_maximum() {
    let env = Env::default();
    let c = setup(&env);
    allow_test_token(&c);
    let res = c.client.try_create_plan(
        &c.merchant,
        &c.token.address,
        &PRICE,
        &(MAX_PERIOD_SECS + 1),
    );
    assert_eq!(res, Err(Ok(Error::InvalidPeriod)));
    assert_eq!(c.client.plan_count(), 0);
    assert!(c.client.list_plans(&c.merchant, &0, &10).is_empty());

    assert_eq!(
        c.client
            .try_create_plan(&c.merchant, &c.token.address, &PRICE, &u64::MAX),
        Err(Ok(Error::InvalidPeriod))
    );
}

#[test]
fn get_plan_unknown_id_fails() {
    let env = Env::default();
    let c = setup(&env);
    assert_eq!(c.client.try_get_plan(&42), Err(Ok(Error::PlanNotFound)));
}

/// #128: every read function that takes an id answers unknown ids, at both
/// ends of the `u64` range, with the documented result. Extends
/// `get_plan_unknown_id_fails` (id 42) and `charge_unknown_subscription_fails`
/// (which checks `is_due(99)`).
#[test]
fn read_functions_return_documented_results_for_unknown_ids() {
    let env = Env::default();
    let c = setup(&env);
    // One real plan and subscription, so "unknown" means a gap, not an empty
    // contract: ids 1 exist, 0 and u64::MAX do not.
    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
    assert_eq!((plan_id, sub_id), (1, 1));

    for id in [0, u64::MAX] {
        assert_eq!(c.client.try_get_plan(&id), Err(Ok(Error::PlanNotFound)));
        assert_eq!(
            c.client.try_get_subscription(&id),
            Err(Ok(Error::SubscriptionNotFound))
        );
        assert_eq!(
            c.client.try_get_subscription_status(&id),
            Err(Ok(Error::SubscriptionNotFound))
        );
        assert!(!c.client.is_due(&id));
        assert_eq!(c.client.active_subscriber_count(&id), 0);
        assert_eq!(c.client.get_pending_merchant(&id), None);
    }

    // The codes clients see on the wire are the ones in errors.rs.
    assert_eq!(Error::PlanNotFound as u32, 3);
    assert_eq!(Error::SubscriptionNotFound as u32, 5);

    // is_due is also false for an unknown id once the real subscription is
    // due, so the answer does not depend on the ledger time.
    advance(c.env, PERIOD);
    assert!(c.client.is_due(&sub_id));
    assert!(!c.client.is_due(&0));
    assert!(!c.client.is_due(&u64::MAX));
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

#[test]
fn deactivate_plan_emits_plan_deactivated() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);

    c.client.deactivate_plan(&plan_id);

    let mut expected = Vec::new(&env);
    expected.push_back(emitted(&c, &events::PlanDeactivated { plan_id }));
    assert_eq!(manager_events(&c), expected);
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
fn subscribe_emits_subscribed() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);

    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    let mut expected = Vec::new(&env);
    expected.push_back(emitted(
        &c,
        &events::Subscribed {
            sub_id,
            plan_id,
            subscriber: c.subscriber.clone(),
        },
    ));
    assert_eq!(manager_events(&c), expected);
}

#[test]
fn subscribe_rejects_a_second_active_subscription_to_the_same_plan() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    c.client.subscribe(&c.subscriber, &plan_id);

    assert_eq!(
        c.client.try_subscribe(&c.subscriber, &plan_id),
        Err(Ok(Error::DuplicateActiveSubscription))
    );
}

#[test]
fn subscribe_allows_the_same_subscriber_on_different_plans() {
    let env = Env::default();
    let c = setup(&env);
    let first_plan = new_plan(&c);
    let second_plan = new_plan(&c);

    let first_sub = c.client.subscribe(&c.subscriber, &first_plan);
    let second_sub = c.client.subscribe(&c.subscriber, &second_plan);

    assert_ne!(first_sub, second_sub);
    assert_eq!(c.client.active_subscriber_count(&first_plan), 1);
    assert_eq!(c.client.active_subscriber_count(&second_plan), 1);
}

#[test]
fn subscribe_rejects_merchant_subscribing_to_own_plan() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    c.token_admin.mint(&c.merchant, &(PRICE * 2));
    c.token
        .approve(&c.merchant, &c.contract_id, &PRICE, &APPROVE_UNTIL);

    assert_eq!(
        c.client.try_subscribe(&c.merchant, &plan_id),
        Err(Ok(Error::SelfSubscription))
    );
    assert!(manager_events(&c).events().is_empty());
    assert_eq!(c.client.subscription_count(), 0);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 0);
    assert!(c.client.list_subscriptions(&c.merchant, &0, &10).is_empty());
    assert_eq!(c.token.balance(&c.merchant), PRICE * 2);
    assert_eq!(c.token.allowance(&c.merchant, &c.contract_id), PRICE);

    // Free trials are rejected for the plan's merchant too.
    let trial_plan = new_trial_plan(&c);
    assert_eq!(
        c.client.try_subscribe(&c.merchant, &trial_plan),
        Err(Ok(Error::SelfSubscription))
    );
    assert!(manager_events(&c).events().is_empty());
    assert_eq!(c.client.subscription_count(), 0);
    assert_eq!(c.client.active_subscriber_count(&trial_plan), 0);
}

#[test]
fn subscribe_with_approval_rejects_merchant_before_approving_or_writing_state() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    c.token_admin.mint(&c.merchant, &(PRICE * 2));

    assert_eq!(
        c.client
            .try_subscribe_with_approval(&c.merchant, &plan_id, &PRICE, &APPROVE_UNTIL),
        Err(Ok(Error::SelfSubscription))
    );
    assert!(manager_events(&c).events().is_empty());
    assert_eq!(c.token.allowance(&c.merchant, &c.contract_id), 0);
    assert_eq!(c.token.balance(&c.merchant), PRICE * 2);
    assert_eq!(c.client.subscription_count(), 0);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 0);
}

#[test]
fn subscribe_allows_a_merchant_to_subscribe_to_another_merchants_plan() {
    let env = Env::default();
    let c = setup(&env);
    allow_test_token(&c);
    let other_merchant = Address::generate(&env);
    let other_plan = c
        .client
        .create_plan(&other_merchant, &c.token.address, &PRICE, &PERIOD);
    c.token_admin.mint(&c.merchant, &(PRICE * 2));

    let sub_id = c
        .client
        .subscribe_with_approval(&c.merchant, &other_plan, &PRICE, &APPROVE_UNTIL);

    assert_eq!(c.client.get_subscription(&sub_id).subscriber, c.merchant);
    assert_eq!(c.token.balance(&c.merchant), PRICE);
    assert_eq!(c.token.balance(&other_merchant), PRICE);
    assert_eq!(c.client.active_subscriber_count(&other_plan), 1);
}

#[test]
fn subscribe_with_approval_pays_and_grants_future_allowance_under_one_auth() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let subscriber = Address::generate(c.env);
    let allowance = PRICE * 2;
    c.token_admin.mint(&subscriber, &(PRICE * 3));

    let sub_id =
        c.client
            .subscribe_with_approval(&subscriber, &plan_id, &allowance, &APPROVE_UNTIL);

    // The manager call and both token calls share one subscriber authorization.
    // Capture it before subsequent token reads replace the test host's auth log.
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths.first().map(|auth| &auth.0), Some(&subscriber));

    assert_eq!(sub_id, 1);
    assert_eq!(c.token.balance(&subscriber), PRICE * 2);
    assert_eq!(c.token.balance(&c.merchant), PRICE);
    assert_eq!(c.token.allowance(&subscriber, &c.contract_id), allowance);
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
fn subscribe_with_approval_rejects_unknown_plan_before_approving_or_writing_state() {
    let env = Env::default();
    let c = setup(&env);
    let subscriber = Address::generate(c.env);
    c.token_admin.mint(&subscriber, &PRICE);

    assert_eq!(
        c.client
            .try_subscribe_with_approval(&subscriber, &7, &PRICE, &APPROVE_UNTIL,),
        Err(Ok(Error::PlanNotFound))
    );
    assert_eq!(c.client.subscription_count(), 0);
    assert_eq!(c.token.allowance(&subscriber, &c.contract_id), 0);
    assert_eq!(c.token.balance(&subscriber), PRICE);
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

#[test]
fn subscribe_with_approval_reverts_approval_and_subscription_when_first_payment_fails() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let subscriber = Address::generate(c.env);
    let initial_balance = PRICE - 1;
    c.token_admin.mint(&subscriber, &initial_balance);

    let result =
        c.client
            .try_subscribe_with_approval(&subscriber, &plan_id, &PRICE, &APPROVE_UNTIL);
    assert!(result.is_err());

    // The failed transaction rolls back the approval as well as all contract state.
    assert_eq!(c.client.subscription_count(), 0);
    assert_eq!(c.token.allowance(&subscriber, &c.contract_id), 0);
    assert_eq!(c.token.balance(&subscriber), initial_balance);
    assert_eq!(c.token.balance(&c.merchant), 0);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 0);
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
fn charge_emits_charged() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    advance(c.env, PERIOD);
    c.client.charge(&sub_id);

    let mut expected = Vec::new(&env);
    expected.push_back(emitted(
        &c,
        &events::Charged {
            sub_id,
            amount: PRICE,
            charges: 2,
            next_charge: START + 2 * PERIOD,
        },
    ));
    assert_eq!(manager_events(&c), expected);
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
    assert_eq!(c.token.balance(&c.merchant), PRICE);
    assert_eq!(c.token.allowance(&lazy, &c.contract_id), 0);
}

#[test]
fn charge_many_continues_after_not_due_failing_and_unknown_items() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);

    let due = c.client.subscribe(&c.subscriber, &plan_id);

    // This subscriber has enough balance for the first direct payment, but no
    // allowance for a later pull.
    let failing_subscriber = Address::generate(c.env);
    c.token_admin.mint(&failing_subscriber, &(PRICE * 2));
    let failing = c.client.subscribe(&failing_subscriber, &plan_id);

    advance(c.env, PERIOD);

    // Created after the time advance, so it must remain not due in the batch.
    let not_due_subscriber = funded_subscriber(&c);
    let not_due = c.client.subscribe(&not_due_subscriber, &plan_id);
    let missing = 99;

    let mut ids = Vec::new(c.env);
    ids.push_back(due);
    ids.push_back(not_due);
    ids.push_back(failing);
    ids.push_back(missing);
    let results = c.client.charge_many(&ids);

    assert_eq!(results.len(), 4);
    assert_eq!(
        results.get(0),
        Some(ChargeManyResult {
            sub_id: due,
            error: None,
        })
    );
    assert_eq!(
        results.get(1),
        Some(ChargeManyResult {
            sub_id: not_due,
            error: Some(Error::NotDue as u32),
        })
    );
    assert_eq!(
        results.get(2),
        Some(ChargeManyResult {
            sub_id: failing,
            error: Some(Error::PaymentFailed as u32),
        })
    );
    assert_eq!(
        results.get(3),
        Some(ChargeManyResult {
            sub_id: missing,
            error: Some(Error::SubscriptionNotFound as u32),
        })
    );

    // Only the due item advanced and moved its recurring payment.
    assert_eq!(c.client.get_subscription(&due).charges, 2);
    assert_eq!(c.client.get_subscription(&not_due).charges, 1);
    assert_eq!(c.client.get_subscription(&failing).charges, 1);
    assert_eq!(c.token.balance(&failing_subscriber), PRICE);
    assert_eq!(c.token.balance(&c.merchant), PRICE * 4);
}

#[test]
fn charge_many_rejects_oversized_batches_without_processing_any_item() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let due = c.client.subscribe(&c.subscriber, &plan_id);
    advance(c.env, PERIOD);

    let mut ids = Vec::new(c.env);
    ids.push_back(due);
    for _ in 0..MAX_CHARGE_MANY {
        ids.push_back(99);
    }

    assert_eq!(
        c.client.try_charge_many(&ids),
        Err(Ok(Error::BatchTooLarge))
    );
    assert_eq!(c.client.get_subscription(&due).charges, 1);
    assert_eq!(c.token.balance(&c.merchant), PRICE);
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

// ---------------------------------------------------- allowance and balance

/// A fresh subscriber holding `balance` tokens who has approved the contract
/// for exactly `allowance`.
fn subscriber_with(c: &Ctx, balance: i128, allowance: i128) -> Address {
    let who = Address::generate(c.env);
    c.token_admin.mint(&who, &balance);
    c.token
        .approve(&who, &c.contract_id, &allowance, &APPROVE_UNTIL);
    who
}

/// Everything a failed charge must leave alone.
#[derive(Debug, PartialEq)]
struct ChargeState {
    sub: Subscription,
    allowance: i128,
    subscriber_balance: i128,
    merchant_balance: i128,
    contract_balance: i128,
}

fn charge_state(c: &Ctx, sub_id: u64) -> ChargeState {
    let sub = c.client.get_subscription(&sub_id);
    ChargeState {
        allowance: c.token.allowance(&sub.subscriber, &c.contract_id),
        subscriber_balance: c.token.balance(&sub.subscriber),
        merchant_balance: c.token.balance(&c.merchant),
        contract_balance: c.token.balance(&c.contract_id),
        sub,
    }
}

#[test]
fn each_charge_consumes_exactly_the_plan_amount_of_allowance() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let who = subscriber_with(&c, PRICE * 10, PRICE * 2);

    // The first period is paid by a direct transfer, so the allowance is untouched.
    let sub_id = c.client.subscribe(&who, &plan_id);
    assert_eq!(c.token.allowance(&who, &c.contract_id), PRICE * 2);

    for period in 1..=2u32 {
        advance(c.env, PERIOD);
        let before = charge_state(&c, sub_id);
        c.client.charge(&sub_id);
        let after = charge_state(&c, sub_id);

        assert_eq!(after.allowance, before.allowance - PRICE);
        assert_eq!(after.subscriber_balance, before.subscriber_balance - PRICE);
        assert_eq!(after.merchant_balance, before.merchant_balance + PRICE);
        assert_eq!(after.contract_balance, 0);
        assert_eq!(after.sub.charges, 1 + period);
    }
    assert_eq!(c.token.allowance(&who, &c.contract_id), 0);
}

#[test]
fn an_allowance_for_two_periods_stops_the_third_charge() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let who = subscriber_with(&c, PRICE * 10, PRICE * 2);
    let sub_id = c.client.subscribe(&who, &plan_id);

    advance(c.env, PERIOD);
    c.client.charge(&sub_id);
    advance(c.env, PERIOD);
    c.client.charge(&sub_id);

    // The balance could cover many more periods; only the allowance is spent.
    advance(c.env, PERIOD);
    assert!(c.client.is_due(&sub_id));
    let before = charge_state(&c, sub_id);
    assert_eq!(c.client.try_charge(&sub_id), Err(Ok(Error::PaymentFailed)));
    assert_eq!(charge_state(&c, sub_id), before);

    assert_eq!(before.allowance, 0);
    assert_eq!(before.subscriber_balance, PRICE * 7);
    assert_eq!(before.merchant_balance, PRICE * 3);
    assert_eq!(before.sub.charges, 3);
    assert_eq!(before.sub.next_charge, START + 3 * PERIOD);
    // Still due, so a keeper can retry once the subscriber approves more.
    assert!(c.client.is_due(&sub_id));

    // A fresh approval for one more period is consumed exactly as well.
    c.token
        .approve(&who, &c.contract_id, &PRICE, &APPROVE_UNTIL);
    c.client.charge(&sub_id);
    assert_eq!(c.token.allowance(&who, &c.contract_id), 0);
    assert_eq!(c.client.get_subscription(&sub_id).charges, 4);
}

#[test]
fn a_failed_charge_leaves_a_partial_allowance_balances_and_schedule_unchanged() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    // Enough for one pull, one unit short of a second.
    let who = subscriber_with(&c, PRICE * 10, PRICE * 2 - 1);
    let sub_id = c.client.subscribe(&who, &plan_id);

    advance(c.env, PERIOD);
    c.client.charge(&sub_id);
    assert_eq!(c.token.allowance(&who, &c.contract_id), PRICE - 1);

    advance(c.env, PERIOD);
    let before = charge_state(&c, sub_id);
    assert_eq!(c.client.try_charge(&sub_id), Err(Ok(Error::PaymentFailed)));
    assert_eq!(charge_state(&c, sub_id), before);
    assert_eq!(before.allowance, PRICE - 1);
    assert_eq!(before.sub.charges, 2);
    assert_eq!(before.sub.next_charge, START + 2 * PERIOD);
}

#[test]
fn charge_fails_when_balance_is_below_the_plan_amount_despite_enough_allowance() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    // Pays the first period, then holds one unit less than the plan amount,
    // with allowance left for ten more periods.
    let who = subscriber_with(&c, PRICE * 2 - 1, PRICE * 10);
    let sub_id = c.client.subscribe(&who, &plan_id);

    advance(c.env, PERIOD);
    let before = charge_state(&c, sub_id);
    assert_eq!(before.subscriber_balance, PRICE - 1);
    assert_eq!(before.allowance, PRICE * 10);

    assert_eq!(c.client.try_charge(&sub_id), Err(Ok(Error::PaymentFailed)));
    assert_eq!(charge_state(&c, sub_id), before);
    assert_eq!(before.sub.charges, 1);
    assert_eq!(before.sub.next_charge, START + PERIOD);
    assert_eq!(before.merchant_balance, PRICE);

    // A balance of exactly the plan amount is enough.
    c.token_admin.mint(&who, &1);
    c.client.charge(&sub_id);
    assert_eq!(c.token.balance(&who), 0);
    assert_eq!(c.token.balance(&c.merchant), PRICE * 2);
    assert_eq!(c.client.get_subscription(&sub_id).charges, 2);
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
    assert_eq!(auths.first().map(|auth| &auth.0), Some(&c.merchant));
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
fn cancel_emits_cancelled() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    c.client.cancel(&sub_id);

    let mut expected = Vec::new(&env);
    expected.push_back(emitted(&c, &events::Cancelled { sub_id }));
    assert_eq!(manager_events(&c), expected);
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
fn cancel_allows_resubscribing_to_the_same_plan() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let first_sub = c.client.subscribe(&c.subscriber, &plan_id);

    c.client.cancel(&first_sub);
    let second_sub = c.client.subscribe(&c.subscriber, &plan_id);

    assert_ne!(first_sub, second_sub);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 1);
}

// ------------------------------------------------------------- cancel_many

/// Asserts every id in `ids` has `status`.
fn assert_statuses(c: &Ctx, ids: &Vec<u64>, status: SubscriptionStatus) {
    for sub_id in ids.iter() {
        assert_eq!(c.client.get_subscription(&sub_id).status, status);
    }
}

#[test]
fn cancel_many_cancels_every_listed_subscription_under_one_signature() {
    let env = Env::default();
    let c = setup(&env);
    let (who, ids) = subscriber_with_subscriptions(&c, 3);

    c.client.cancel_many(&who, &ids);

    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths.first().map(|auth| &auth.0), Some(&who));
    // One normal `Cancelled` event per subscription, in list order.
    let mut expected = Vec::new(&env);
    for sub_id in ids.iter() {
        expected.push_back(emitted(&c, &events::Cancelled { sub_id }));
    }
    assert_eq!(manager_events(&c), expected);

    assert_statuses(&c, &ids, SubscriptionStatus::Cancelled);
    advance(c.env, PERIOD);
    for sub_id in ids.iter() {
        let plan_id = c.client.get_subscription(&sub_id).plan_id;
        assert_eq!(c.client.active_subscriber_count(&plan_id), 0);
        assert!(!c.client.is_due(&sub_id));
    }

    // The per-plan duplicate guard is released, so the subscriber can come back.
    let first_id = ids.get(0).unwrap_or_default();
    let plan_id = c.client.get_subscription(&first_id).plan_id;
    c.token_admin.mint(&who, &PRICE);
    c.client.subscribe(&who, &plan_id);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 1);
}

#[test]
fn cancel_many_with_a_foreign_id_cancels_nothing() {
    let env = Env::default();
    let c = setup(&env);
    let (who, ids) = subscriber_with_subscriptions(&c, 2);
    let plan_id = new_plan(&c);
    let foreign = c.client.subscribe(&c.subscriber, &plan_id);

    // The foreign id sits between two of the caller's own ids, so the first
    // one would already have been cancelled by a cancel-as-you-go loop.
    let mut list = Vec::new(&env);
    list.push_back(ids.get(0).unwrap_or_default());
    list.push_back(foreign);
    list.push_back(ids.get(1).unwrap_or_default());
    assert_eq!(
        c.client.try_cancel_many(&who, &list),
        Err(Ok(Error::SubscriberMismatch))
    );
    assert_statuses(&c, &list, SubscriptionStatus::Active);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 1);

    // Naming someone else as the subscriber fails the same way.
    assert_eq!(
        c.client.try_cancel_many(&c.subscriber, &ids),
        Err(Ok(Error::SubscriberMismatch))
    );
    assert_statuses(&c, &ids, SubscriptionStatus::Active);
}

#[test]
fn cancel_many_needs_the_subscribers_own_signature() {
    let env = Env::default();
    let c = setup(&env);
    let (who, ids) = subscriber_with_subscriptions(&c, 2);
    let outsider = Address::generate(&env);

    sign_as(
        &c,
        &outsider,
        "cancel_many",
        (who.clone(), ids.clone()).into_val(&env),
    );
    assert!(c.client.try_cancel_many(&who, &ids).is_err());
    assert_statuses(&c, &ids, SubscriptionStatus::Active);

    sign_as(
        &c,
        &who,
        "cancel_many",
        (who.clone(), ids.clone()).into_val(&env),
    );
    c.client.cancel_many(&who, &ids);
    assert_statuses(&c, &ids, SubscriptionStatus::Cancelled);
}

#[test]
fn cancel_many_works_while_paused() {
    let env = Env::default();
    let c = setup(&env);
    let (who, ids) = subscriber_with_subscriptions(&c, 3);
    c.client.pause();

    c.client.cancel_many(&who, &ids);

    assert!(c.client.is_paused());
    assert_statuses(&c, &ids, SubscriptionStatus::Cancelled);
}

#[test]
fn cancel_many_rejects_unknown_cancelled_and_repeated_ids_and_cancels_nothing() {
    let env = Env::default();
    let c = setup(&env);
    let (who, ids) = subscriber_with_subscriptions(&c, 3);
    let first = ids.get(0).unwrap_or_default();
    let second = ids.get(1).unwrap_or_default();
    let already_cancelled = ids.get(2).unwrap_or_default();
    c.client.cancel(&already_cancelled);
    let mut live = Vec::new(&env);
    live.push_back(first);
    live.push_back(second);

    let mut unknown = live.clone();
    unknown.push_back(99);
    assert_eq!(
        c.client.try_cancel_many(&who, &unknown),
        Err(Ok(Error::SubscriptionNotFound))
    );

    let mut with_cancelled = live.clone();
    with_cancelled.push_back(already_cancelled);
    assert_eq!(
        c.client.try_cancel_many(&who, &with_cancelled),
        Err(Ok(Error::SubscriptionNotActive))
    );

    let mut repeated = live.clone();
    repeated.push_back(first);
    assert_eq!(
        c.client.try_cancel_many(&who, &repeated),
        Err(Ok(Error::SubscriptionNotActive))
    );

    assert_statuses(&c, &live, SubscriptionStatus::Active);
    for sub_id in live.iter() {
        let plan_id = c.client.get_subscription(&sub_id).plan_id;
        assert_eq!(c.client.active_subscriber_count(&plan_id), 1);
    }
}

#[test]
fn cancel_many_accepts_the_maximum_and_rejects_one_more() {
    let env = Env::default();
    let c = setup(&env);
    let (who, ids) = subscriber_with_subscriptions(&c, MAX_CANCEL_MANY);

    let mut too_many = ids.clone();
    too_many.push_back(ids.get(0).unwrap_or_default());
    assert_eq!(
        c.client.try_cancel_many(&who, &too_many),
        Err(Ok(Error::BatchTooLarge))
    );
    assert_statuses(&c, &ids, SubscriptionStatus::Active);

    c.client.cancel_many(&who, &ids);
    assert_statuses(&c, &ids, SubscriptionStatus::Cancelled);
}

#[test]
fn cancel_many_with_an_empty_list_changes_nothing() {
    let env = Env::default();
    let c = setup(&env);
    let (who, ids) = subscriber_with_subscriptions(&c, 1);

    c.client.cancel_many(&who, &Vec::new(&env));

    assert!(manager_events(&c).events().is_empty());
    assert_statuses(&c, &ids, SubscriptionStatus::Active);
}

#[test]
fn new_error_codes_are_stable() {
    assert_eq!(Error::BatchTooLarge as u32, 21);
    assert_eq!(Error::SubscriberMismatch as u32, 22);
    assert_eq!(Error::NoPendingMerchant as u32, 23);
    assert_eq!(Error::NomineeIsMerchant as u32, 24);
    assert_eq!(Error::IdExhausted as u32, 25);
    assert_eq!(Error::SelfSubscription as u32, 26);
}

// ------------------------------------------------------------ subscriber cap

/// A funded subscriber who has approved the contract.
fn funded_subscriber(c: &Ctx) -> Address {
    let who = Address::generate(c.env);
    c.token_admin.mint(&who, &(PRICE * 10));
    c.token
        .approve(&who, &c.contract_id, &(PRICE * 10), &APPROVE_UNTIL);
    who
}

#[test]
fn plans_are_uncapped_by_default() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    assert_eq!(c.client.get_plan(&plan_id).max_subscribers, None);

    for _ in 0..5 {
        let who = funded_subscriber(&c);
        c.client.subscribe(&who, &plan_id);
    }
    assert_eq!(c.client.active_subscriber_count(&plan_id), 5);
}

#[test]
fn set_max_subscribers_updates_plan_and_requires_merchant_auth() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);

    c.client.set_max_subscribers(&plan_id, &Some(2));
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths.first().map(|auth| &auth.0), Some(&c.merchant));
    assert_eq!(c.client.get_plan(&plan_id).max_subscribers, Some(2));

    c.client.set_max_subscribers(&plan_id, &None);
    assert_eq!(c.client.get_plan(&plan_id).max_subscribers, None);
}

#[test]
fn set_max_subscribers_rejects_unknown_and_inactive_plans() {
    let env = Env::default();
    let c = setup(&env);
    assert_eq!(
        c.client.try_set_max_subscribers(&99, &Some(1)),
        Err(Ok(Error::PlanNotFound))
    );

    let plan_id = new_plan(&c);
    c.client.deactivate_plan(&plan_id);
    assert_eq!(
        c.client.try_set_max_subscribers(&plan_id, &Some(1)),
        Err(Ok(Error::PlanInactive))
    );
}

#[test]
fn subscribe_below_cap_succeeds_and_at_cap_fails() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    c.client.set_max_subscribers(&plan_id, &Some(2));

    c.client.subscribe(&c.subscriber, &plan_id);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 1);
    let second = funded_subscriber(&c);
    c.client.subscribe(&second, &plan_id);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 2);

    let third = funded_subscriber(&c);
    assert_eq!(
        c.client.try_subscribe(&third, &plan_id),
        Err(Ok(Error::PlanFull))
    );
    // The rejected subscriber paid nothing and no subscription was created.
    assert_eq!(c.token.balance(&third), PRICE * 10);
    assert_eq!(c.client.subscription_count(), 2);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 2);
}

#[test]
fn cancelling_frees_a_slot_under_the_cap() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    c.client.set_max_subscribers(&plan_id, &Some(1));

    let first = c.client.subscribe(&c.subscriber, &plan_id);
    let other = funded_subscriber(&c);
    assert_eq!(
        c.client.try_subscribe(&other, &plan_id),
        Err(Ok(Error::PlanFull))
    );

    c.client.cancel(&first);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 0);
    c.client.subscribe(&other, &plan_id);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 1);
}

#[test]
fn lowering_cap_below_current_count_keeps_existing_subscribers() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let first = c.client.subscribe(&c.subscriber, &plan_id);
    let second_who = funded_subscriber(&c);
    c.client.subscribe(&second_who, &plan_id);

    c.client.set_max_subscribers(&plan_id, &Some(1));

    // Existing subscriptions keep being charged.
    advance(c.env, PERIOD);
    c.client.charge(&first);
    assert_eq!(c.client.get_subscription(&first).charges, 2);

    // New ones are blocked until the count drops below the cap.
    let third = funded_subscriber(&c);
    assert_eq!(
        c.client.try_subscribe(&third, &plan_id),
        Err(Ok(Error::PlanFull))
    );
    c.client.cancel(&first);
    assert_eq!(
        c.client.try_subscribe(&third, &plan_id),
        Err(Ok(Error::PlanFull))
    );
}

#[test]
fn cap_is_counted_per_plan() {
    let env = Env::default();
    let c = setup(&env);
    let capped = new_plan(&c);
    let open = new_plan(&c);
    c.client.set_max_subscribers(&capped, &Some(1));

    c.client.subscribe(&c.subscriber, &capped);
    let other = funded_subscriber(&c);
    c.client.subscribe(&other, &open);

    assert_eq!(c.client.active_subscriber_count(&capped), 1);
    assert_eq!(c.client.active_subscriber_count(&open), 1);
    assert_eq!(c.client.active_subscriber_count(&99), 0);
}

// --------------------------------------------------- active subscriber count

#[test]
fn active_subscriber_count_rises_on_subscribe_and_falls_on_cancel() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 0);

    let first = c.client.subscribe(&c.subscriber, &plan_id);
    let second_who = funded_subscriber(&c);
    let second = c.client.subscribe(&second_who, &plan_id);
    let third_who = funded_subscriber(&c);
    let third = c.client.subscribe(&third_who, &plan_id);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 3);

    c.client.cancel(&second);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 2);
    c.client.cancel(&first);
    c.client.cancel(&third);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 0);
}

#[test]
fn active_subscriber_count_never_counts_cancelled_subscriptions() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let first = c.client.subscribe(&c.subscriber, &plan_id);
    let other = funded_subscriber(&c);
    c.client.subscribe(&other, &plan_id);

    c.client.cancel(&first);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 1);

    // A rejected second cancel of the same subscription does not lower the
    // count again.
    assert_eq!(
        c.client.try_cancel(&first),
        Err(Ok(Error::SubscriptionNotActive))
    );
    assert_eq!(c.client.active_subscriber_count(&plan_id), 1);

    // Resubscribing counts the new subscription once; the cancelled one stays
    // out of the count.
    c.client.subscribe(&c.subscriber, &plan_id);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 2);
    assert_eq!(c.client.subscription_count(), 3);
}

#[test]
fn active_subscriber_count_ignores_charges_deactivation_and_pause() {
    let env = Env::default();
    let c = setup(&env);
    let (plan_id, sub_id) = pausable_with_subscription(&c);
    let other = funded_subscriber(&c);
    let other_sub = c.client.subscribe(&other, &plan_id);

    // Charging does not change how many subscriptions are active.
    advance(c.env, PERIOD);
    c.client.charge(&sub_id);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 2);

    // The count stays readable while paused, and a cancel made during the
    // pause still lowers it.
    c.client.pause();
    assert_eq!(c.client.active_subscriber_count(&plan_id), 2);
    c.client.cancel(&other_sub);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 1);
    c.client.unpause();

    // Deactivation stops charges but does not cancel subscriptions, so they
    // are still counted until each subscriber cancels.
    c.client.deactivate_plan(&plan_id);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 1);
    c.client.cancel(&sub_id);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 0);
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
    assert_eq!(auths.first().map(|auth| &auth.0), Some(&c.subscriber));
}

// ------------------------------------------------- cancel authorization (#127)

/// #127: `cancel` without the subscriber's signature fails, whether nobody
/// signed or someone else (here the merchant) did, and the subscription stays
/// active and chargeable. `cancel_requires_subscriber_authorization` only
/// checked the recorded auth on the success path.
#[test]
fn cancel_without_the_subscribers_authorization_fails_and_keeps_it_active() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    // No authorization at all.
    env.set_auths(&[]);
    assert!(c.client.try_cancel(&sub_id).is_err());
    assert_eq!(
        c.client.get_subscription(&sub_id).status,
        SubscriptionStatus::Active
    );

    // Signed by the wrong party: the merchant, then an outsider.
    let outsider = Address::generate(&env);
    for signer in [&c.merchant, &outsider] {
        sign_as(&c, signer, "cancel", (sub_id,).into_val(&env));
        assert!(c.client.try_cancel(&sub_id).is_err());
        assert_eq!(
            c.client.get_subscription(&sub_id).status,
            SubscriptionStatus::Active
        );
        assert_eq!(c.client.active_subscriber_count(&plan_id), 1);
    }

    // Still charged normally afterwards.
    env.mock_all_auths();
    advance(c.env, PERIOD);
    c.client.charge(&sub_id);
    assert_eq!(c.client.get_subscription(&sub_id).charges, 2);

    // The subscriber's own signature succeeds.
    sign_as(&c, &c.subscriber, "cancel", (sub_id,).into_val(&env));
    c.client.cancel(&sub_id);
    assert_eq!(
        c.client.get_subscription(&sub_id).status,
        SubscriptionStatus::Cancelled
    );
}

/// #127: a merchant deactivating the plan must not trap subscribers: they can
/// still cancel, and the cancelled subscription can never be charged, even if
/// the plan's state no longer matters.
#[test]
fn subscriber_can_cancel_after_the_plan_is_deactivated_and_is_never_charged_again() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
    let balance_after_subscribe = c.token.balance(&c.subscriber);

    c.client.deactivate_plan(&plan_id);
    assert!(!c.client.get_plan(&plan_id).active);

    sign_as(&c, &c.subscriber, "cancel", (sub_id,).into_val(&env));
    c.client.cancel(&sub_id);
    assert_eq!(
        c.client.get_subscription(&sub_id).status,
        SubscriptionStatus::Cancelled
    );
    assert_eq!(c.client.active_subscriber_count(&plan_id), 0);

    env.mock_all_auths();
    for _ in 0..3 {
        advance(c.env, PERIOD);
        assert!(!c.client.is_due(&sub_id));
        // Cancelled is checked before the plan, so the error names the
        // subscription, not the inactive plan.
        assert_eq!(
            c.client.try_charge(&sub_id),
            Err(Ok(Error::SubscriptionNotActive))
        );
        let results = c.client.charge_many(&vec![&env, sub_id]);
        assert_eq!(
            results.get(0).unwrap().error,
            Some(Error::SubscriptionNotActive as u32)
        );
    }
    assert_eq!(c.token.balance(&c.subscriber), balance_after_subscribe);
    assert_eq!(c.client.get_subscription(&sub_id).charges, 1);
}

/// #127: a cancelled subscription stays uncharged on an active plan too, and
/// cancelling again reports `SubscriptionNotActive` without changing it.
#[test]
fn a_cancelled_subscription_on_an_active_plan_cannot_be_charged() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
    c.client.cancel(&sub_id);

    advance(c.env, PERIOD * 2);
    assert!(c.client.get_plan(&plan_id).active);
    assert_eq!(
        c.client.try_charge(&sub_id),
        Err(Ok(Error::SubscriptionNotActive))
    );
    assert_eq!(
        c.client.try_cancel(&sub_id),
        Err(Ok(Error::SubscriptionNotActive))
    );
    assert_eq!(c.client.get_subscription(&sub_id).charges, 1);
}

// ------------------------------------------------------------ admin & pause

#[test]
fn setup_registers_the_admin_passed_to_the_constructor() {
    let env = Env::default();
    let c = setup(&env);
    assert_eq!(c.client.get_admin(), Some(c.admin.clone()));
}

#[test]
fn constructor_sets_admin_and_admin_functions_work_afterwards() {
    let env = Env::default();
    let admin = Address::generate(&env);
    let c = setup_with_admin(&env, &admin);

    // The admin is already set from registration: there is no separate
    // initialization call and no window where it is unset.
    assert_eq!(c.client.get_admin(), Some(admin.clone()));
    assert_eq!(c.client.get_pending_admin(), None);
    assert!(!c.client.is_paused());

    // Admin-gated functions work immediately, authorized by that same
    // address, with no extra setup call.
    c.client.pause();
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, admin);
    assert!(c.client.is_paused());
}

#[test]
fn admin_two_step_transfer_transitions_and_authorization() {
    let env = Env::default();
    let admin = Address::generate(&env);
    let c = setup_with_admin(&env, &admin);
    let wrong_candidate = Address::generate(c.env);
    let next_admin = Address::generate(c.env);

    // Nominate a wrong address, then overwrite nomination before acceptance.
    c.client.nominate_admin(&wrong_candidate);
    assert_eq!(c.client.get_pending_admin(), Some(wrong_candidate));
    c.client.nominate_admin(&next_admin);
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths.first().map(|auth| &auth.0), Some(&admin));
    assert_eq!(c.client.get_admin(), Some(admin));
    assert_eq!(c.client.get_pending_admin(), Some(next_admin.clone()));

    // Pending admin accepts; old admin loses privileges and pending clears.
    c.client.accept_admin();
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths.first().map(|auth| &auth.0), Some(&next_admin));
    assert_eq!(c.client.get_admin(), Some(next_admin.clone()));
    assert_eq!(c.client.get_pending_admin(), None);

    // Second accept fails because pending admin was cleared.
    assert_eq!(c.client.try_accept_admin(), Err(Ok(Error::NoPendingAdmin)));

    // Pause requires the new admin's authorization.
    c.client.pause();
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths.first().map(|auth| &auth.0), Some(&next_admin));
}

#[test]
fn admin_methods_reject_missing_authorization() {
    let env = Env::default();
    let c = setup(&env);
    let next_admin = Address::generate(c.env);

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

    let plan_id = new_plan(&c);
    let sub1 = c.client.subscribe(&c.subscriber, &plan_id);
    let second_subscriber = funded_subscriber(&c);
    let sub2 = c.client.subscribe(&second_subscriber, &plan_id);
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

// ------------------------------------------------------ is_due and state

/// A contract (its admin is already set by the constructor) with one
/// subscription, so tests can pause it.
fn pausable_with_subscription(c: &Ctx) -> (u64, u64) {
    let plan_id = new_plan(c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
    (plan_id, sub_id)
}

#[test]
fn is_due_turns_true_exactly_at_next_charge_and_stays_true_until_charged() {
    let env = Env::default();
    let c = setup(&env);
    let (_, sub_id) = pausable_with_subscription(&c);
    let next_charge = c.client.get_subscription(&sub_id).next_charge;

    env.ledger().set_timestamp(next_charge - 1);
    assert!(!c.client.is_due(&sub_id));
    assert_eq!(c.client.try_charge(&sub_id), Err(Ok(Error::NotDue)));

    env.ledger().set_timestamp(next_charge);
    assert!(c.client.is_due(&sub_id));

    // Missing several periods does not stop it from being due.
    env.ledger().set_timestamp(next_charge + 5 * PERIOD);
    assert!(c.client.is_due(&sub_id));
    c.client.charge(&sub_id);
    assert!(!c.client.is_due(&sub_id));
}

#[test]
fn a_subscription_that_falls_due_while_paused_is_due_right_after_unpause() {
    let env = Env::default();
    let c = setup(&env);
    let (_, sub_id) = pausable_with_subscription(&c);

    // Paused before the period ends, then the period passes while paused.
    c.client.pause();
    assert!(!c.client.is_due(&sub_id));
    advance(&env, PERIOD);
    assert!(!c.client.is_due(&sub_id));
    assert_eq!(c.client.try_charge(&sub_id), Err(Ok(Error::ContractPaused)));
    // Unknown ids stay false while paused too.
    assert!(!c.client.is_due(&999));

    c.client.unpause();
    assert!(c.client.is_due(&sub_id));
    c.client.charge(&sub_id);
    assert_eq!(c.client.get_subscription(&sub_id).charges, 2);

    // A second pause and unpause round trip behaves the same way.
    advance(&env, PERIOD);
    c.client.pause();
    assert!(!c.client.is_due(&sub_id));
    c.client.unpause();
    assert!(c.client.is_due(&sub_id));
}

#[test]
fn a_subscription_cancelled_while_paused_is_never_due_again() {
    let env = Env::default();
    let c = setup(&env);
    let (_, sub_id) = pausable_with_subscription(&c);
    advance(&env, PERIOD);

    c.client.pause();
    c.client.cancel(&sub_id);
    assert!(!c.client.is_due(&sub_id));

    c.client.unpause();
    assert!(!c.client.is_due(&sub_id));
    advance(&env, 3 * PERIOD);
    assert!(!c.client.is_due(&sub_id));
    assert_eq!(
        c.client.try_charge(&sub_id),
        Err(Ok(Error::SubscriptionNotActive))
    );
}

#[test]
fn a_deactivated_plan_stays_not_due_and_other_plans_are_unaffected() {
    let env = Env::default();
    let c = setup(&env);
    let (plan_id, sub_id) = pausable_with_subscription(&c);
    let other_plan = new_plan(&c);
    let other_sub = c.client.subscribe(&c.subscriber, &other_plan);
    advance(&env, PERIOD);
    assert!(c.client.is_due(&sub_id));

    c.client.deactivate_plan(&plan_id);
    assert!(!c.client.is_due(&sub_id));
    // The same subscriber's subscription on another plan is still due.
    assert!(c.client.is_due(&other_sub));

    // A pause and unpause does not bring the deactivated plan back.
    c.client.pause();
    c.client.unpause();
    advance(&env, PERIOD);
    assert!(!c.client.is_due(&sub_id));
    assert_eq!(c.client.try_charge(&sub_id), Err(Ok(Error::PlanInactive)));
    assert!(c.client.is_due(&other_sub));
    c.client.charge(&other_sub);
}

#[test]
fn get_subscription_status_reports_each_state() {
    let env = Env::default();
    let c = setup(&env);
    let (_, sub_id) = pausable_with_subscription(&c);

    assert_eq!(
        c.client.get_subscription_status(&sub_id),
        SubscriptionStatus::Active
    );
    advance(&env, PERIOD);
    assert_eq!(
        c.client.get_subscription_status(&sub_id),
        SubscriptionStatus::Due
    );

    c.client.pause();
    assert_eq!(
        c.client.get_subscription_status(&sub_id),
        SubscriptionStatus::Paused
    );
    c.client.cancel(&sub_id);
    assert_eq!(
        c.client.get_subscription_status(&sub_id),
        SubscriptionStatus::Cancelled
    );
    assert_eq!(
        c.client.try_get_subscription_status(&999),
        Err(Ok(Error::SubscriptionNotFound))
    );
}

#[test]
fn get_subscription_status_reports_deactivated_plan_as_paused() {
    let env = Env::default();
    let c = setup(&env);
    let (plan_id, sub_id) = pausable_with_subscription(&c);

    c.client.deactivate_plan(&plan_id);

    assert_eq!(
        c.client.get_subscription(&sub_id).status,
        SubscriptionStatus::Active
    );
    assert_eq!(
        c.client.get_subscription_status(&sub_id),
        SubscriptionStatus::Paused
    );
}

/// What the read-only functions return for the state built in
/// `read_only_functions_keep_working_while_paused`.
#[derive(Debug, PartialEq)]
struct Views {
    plans: [Plan; 3],
    subs: [Subscription; 4],
    plan_count: u64,
    subscription_count: u64,
    merchant_plans: Vec<u64>,
    other_merchant_plans: Vec<u64>,
    subscriber_subs: Vec<u64>,
    late_subscriber_subs: Vec<u64>,
    active_subscribers: u32,
    admin: Option<Address>,
    pending_admin: Option<Address>,
    token_allowed: bool,
    version: u32,
}

#[test]
fn read_only_functions_keep_working_while_paused() {
    let env = Env::default();
    let c = setup(&env);
    let (plan_id, due_sub) = pausable_with_subscription(&c);
    c.client.nominate_admin(&Address::generate(c.env));

    // A second merchant, a deactivated plan, a cancelled subscription, and a
    // subscription that is not due yet, so every read has something to show.
    let other_merchant = Address::generate(c.env);
    let other_plan = c
        .client
        .create_plan(&other_merchant, &c.token.address, &PRICE, &PERIOD);
    let retired_plan = new_plan(&c);
    let retired_sub = c.client.subscribe(&c.subscriber, &retired_plan);
    c.client.deactivate_plan(&retired_plan);
    let cancelled_sub = c.client.subscribe(&c.subscriber, &other_plan);
    c.client.cancel(&cancelled_sub);
    advance(c.env, PERIOD);
    let late_subscriber = funded_subscriber(&c);
    let not_due_sub = c.client.subscribe(&late_subscriber, &plan_id);
    let all_subs = [due_sub, retired_sub, cancelled_sub, not_due_sub];

    let views = || Views {
        plans: [plan_id, other_plan, retired_plan].map(|id| c.client.get_plan(&id)),
        subs: all_subs.map(|id| c.client.get_subscription(&id)),
        plan_count: c.client.plan_count(),
        subscription_count: c.client.subscription_count(),
        merchant_plans: c.client.list_plans(&c.merchant, &0, &10),
        other_merchant_plans: c.client.list_plans(&other_merchant, &0, &10),
        subscriber_subs: c.client.list_subscriptions(&c.subscriber, &0, &10),
        late_subscriber_subs: c.client.list_subscriptions(&late_subscriber, &0, &10),
        active_subscribers: c.client.active_subscriber_count(&plan_id),
        admin: c.client.get_admin(),
        pending_admin: c.client.get_pending_admin(),
        token_allowed: c.client.is_token_allowed(&c.token.address),
        version: c.client.version(),
    };
    let before = views();
    assert!(!c.client.is_paused());
    assert!(c.client.is_due(&due_sub));
    assert_eq!(before.plan_count, 3);
    assert_eq!(before.subscription_count, 4);
    assert_eq!(before.merchant_plans, vec![&env, plan_id, retired_plan]);
    assert_eq!(
        before.subscriber_subs,
        vec![&env, due_sub, retired_sub, cancelled_sub]
    );

    c.client.pause();
    assert!(c.client.is_paused());
    assert_eq!(views(), before);
    // Pages and unknown ids behave as they do when not paused.
    assert_eq!(
        c.client.list_plans(&c.merchant, &1, &1),
        vec![&env, retired_plan]
    );
    assert_eq!(
        c.client.list_subscriptions(&c.subscriber, &1, &2),
        vec![&env, retired_sub, cancelled_sub]
    );
    assert_eq!(c.client.try_get_plan(&99), Err(Ok(Error::PlanNotFound)));
    assert_eq!(
        c.client.try_get_subscription(&99),
        Err(Ok(Error::SubscriptionNotFound))
    );

    // Nothing is due while paused, even once every active subscription is
    // past its next charge.
    for id in all_subs {
        assert!(!c.client.is_due(&id));
    }
    advance(c.env, PERIOD);
    for id in all_subs {
        assert!(!c.client.is_due(&id));
    }
    assert_eq!(views(), before);

    c.client.unpause();
    assert!(!c.client.is_paused());
    assert_eq!(views(), before);
    assert!(c.client.is_due(&due_sub));
    assert!(c.client.is_due(&not_due_sub));
}

#[test]
fn version_is_pinned_to_release() {
    let env = Env::default();
    let c = setup(&env);

    // Update this assertion together with the release steps in docs/RELEASING.md.
    assert_eq!(c.client.version(), 3);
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

/// Advancing past the TTL window a subscription and its plan were *originally*
/// written with does not make them unreadable, as long as `bump_subscription`
/// renewed them first.
#[test]
fn bump_subscription_keeps_entries_readable_past_their_original_ttl_window() {
    let env = Env::default();
    let c = setup(&env);
    env.ledger().with_mut(|l| l.sequence_number = 1_000);

    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
    let plan_before = c.client.get_plan(&plan_id);
    let sub_before = c.client.get_subscription(&sub_id);

    let day_in_ledgers: u32 = 17_280;

    // Advance 16 days (remaining TTL now below the 15-day renewal threshold)
    // and bump before either entry would otherwise expire.
    env.ledger()
        .with_mut(|l| l.sequence_number += 16 * day_in_ledgers);
    c.client.bump_subscription(&sub_id);

    // Advance another 20 days: 36 days have now passed since both entries
    // were written with a 30-day TTL, so without the bump both would be long
    // past their original expiry. Because `bump_subscription` reset the TTL,
    // they are still readable and unchanged.
    env.ledger()
        .with_mut(|l| l.sequence_number += 20 * day_in_ledgers);

    assert_eq!(c.client.get_plan(&plan_id), plan_before);
    assert_eq!(c.client.get_subscription(&sub_id), sub_before);
}

/// A subscription and plan that are written once and never read, written or
/// bumped again are archived once the ledger sequence passes their TTL, not
/// lost: since protocol 23 an archived persistent entry is restored
/// automatically when an invocation next reads it (the caller pays for the
/// restore), and it comes back unchanged.
#[test]
fn entry_past_its_ttl_is_restored_unchanged_on_the_next_read() {
    let env = Env::default();
    let c = setup(&env);
    env.ledger().with_mut(|l| l.sequence_number = 1_000);

    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
    let plan_before = c.client.get_plan(&plan_id);
    let sub_before = c.client.get_subscription(&sub_id);

    let day_in_ledgers: u32 = 17_280;
    // The initial write set a 30-day TTL. Advance 35 days with nothing in
    // between to renew it, well past that window.
    env.ledger()
        .with_mut(|l| l.sequence_number += 35 * day_in_ledgers);

    assert_eq!(c.client.get_plan(&plan_id), plan_before);
    assert_eq!(c.client.get_subscription(&sub_id), sub_before);
}

/// `charge` extends the TTL of both the subscription it updates and the plan
/// it reads, since it calls `get_plan` (a TTL-extending read) and rewrites
/// the subscription via `set_sub`.
#[test]
fn charge_extends_subscription_and_plan_ttl() {
    use crate::types::DataKey;
    use soroban_sdk::testutils::storage::Persistent as _;

    let env = Env::default();
    let c = setup(&env);
    // `setup`'s allowance expires at ledger 100_000, well before the TTL
    // advances below exercise; re-approve with a distant expiry so `charge`'s
    // `transfer_from` keeps working after the ledger sequence jump.
    c.token
        .approve(&c.subscriber, &c.contract_id, &(PRICE * 10), &6_000_000);
    env.ledger().with_mut(|l| l.sequence_number = 1_000);

    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    let day_in_ledgers: u32 = 17_280;
    let ttl_extend_to: u32 = 30 * day_in_ledgers;

    // Advance the clock so the next charge is due, and the ledger sequence
    // so the stored TTL drops below the renewal threshold.
    advance(c.env, PERIOD);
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

    c.client.charge(&sub_id);

    let (plan_ttl_after, sub_ttl_after) = env.as_contract(&c.contract_id, || {
        (
            env.storage().persistent().get_ttl(&DataKey::Plan(plan_id)),
            env.storage().persistent().get_ttl(&DataKey::Sub(sub_id)),
        )
    });
    assert_eq!(plan_ttl_after, ttl_extend_to);
    assert_eq!(sub_ttl_after, ttl_extend_to);
}

/// `cancel` extends the TTL of the subscription it rewrites, but it never
/// reads or writes the plan, so the plan's TTL is left exactly where it was.
#[test]
fn cancel_extends_subscription_ttl_but_not_plan_ttl() {
    use crate::types::DataKey;
    use soroban_sdk::testutils::storage::Persistent as _;

    let env = Env::default();
    let c = setup(&env);
    env.ledger().with_mut(|l| l.sequence_number = 1_000);

    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    let day_in_ledgers: u32 = 17_280;
    let ttl_extend_to: u32 = 30 * day_in_ledgers;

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

    c.client.cancel(&sub_id);

    let (plan_ttl_after, sub_ttl_after) = env.as_contract(&c.contract_id, || {
        (
            env.storage().persistent().get_ttl(&DataKey::Plan(plan_id)),
            env.storage().persistent().get_ttl(&DataKey::Sub(sub_id)),
        )
    });
    assert_eq!(plan_ttl_after, plan_ttl_before);
    assert_eq!(sub_ttl_after, ttl_extend_to);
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
    let plan3 = new_plan(&c);
    let plan4 = new_plan(&c);

    let other = Address::generate(c.env);
    c.token_admin.mint(&other, &(PRICE * 2));

    let s1 = c.client.subscribe(&c.subscriber, &plan1);
    let s2 = c.client.subscribe(&c.subscriber, &plan2);
    let _other_sub = c.client.subscribe(&other, &plan1);
    let s4 = c.client.subscribe(&c.subscriber, &plan3);
    let s5 = c.client.subscribe(&c.subscriber, &plan4);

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
fn subscription_list_keeps_order_after_cancel_and_resubscribe() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);

    let first = c.client.subscribe(&c.subscriber, &plan_id);
    c.client.cancel(&first);
    let second = c.client.subscribe(&c.subscriber, &plan_id);
    c.client.cancel(&second);
    let third = c.client.subscribe(&c.subscriber, &plan_id);
    let expected = vec![&env, first, second, third];

    assert_eq!(
        c.client.get_subscription(&first).status,
        SubscriptionStatus::Cancelled
    );
    assert_eq!(
        c.client.get_subscription(&second).status,
        SubscriptionStatus::Cancelled
    );
    assert_eq!(
        c.client.get_subscription(&third).status,
        SubscriptionStatus::Active
    );
    assert_eq!(
        c.client.list_subscriptions(&c.subscriber, &0, &10),
        expected
    );

    for limit in 1..=4 {
        let seen = walk(&env, limit, |start, limit| {
            c.client.list_subscriptions(&c.subscriber, &start, &limit)
        });
        assert_eq!(seen, expected, "page size {limit}");
    }
}

#[test]
fn subscriptions_of_index_survives_ttl_extension() {
    use crate::types::DataKey;
    use soroban_sdk::testutils::storage::Persistent as _;

    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let second_plan_id = new_plan(&c);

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
    let s2 = c.client.subscribe(&c.subscriber, &second_plan_id);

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

// ------------------------------------------------------- merchant plan index

#[test]
fn list_plans_empty_for_unknown_merchant_and_zero_limit() {
    let env = Env::default();
    let c = setup(&env);
    let stranger = Address::generate(c.env);
    assert!(c.client.list_plans(&stranger, &0, &10).is_empty());

    new_plan(&c);
    assert!(c.client.list_plans(&c.merchant, &0, &0).is_empty());
}

#[test]
fn list_plans_paginates_partial_and_out_of_range_pages() {
    let env = Env::default();
    let c = setup(&env);
    let other_merchant = Address::generate(c.env);

    let p1 = new_plan(&c);
    let p2 = new_plan(&c);
    let other_plan = c
        .client
        .create_plan(&other_merchant, &c.token.address, &PRICE, &PERIOD);
    let p4 = new_plan(&c);
    let p5 = new_plan(&c);

    // Deactivated plans stay in the index in creation order.
    c.client.deactivate_plan(&p2);

    let page1 = c.client.list_plans(&c.merchant, &0, &2);
    assert_eq!(page1.len(), 2);
    assert_eq!(page1.get(0), Some(p1));
    assert_eq!(page1.get(1), Some(p2));

    // Partial page at the end (`c.merchant` has 4 plans: p1, p2, p4, p5).
    let page2 = c.client.list_plans(&c.merchant, &2, &5);
    assert_eq!(page2.len(), 2);
    assert_eq!(page2.get(0), Some(p4));
    assert_eq!(page2.get(1), Some(p5));

    // Out-of-range offsets return empty pages.
    assert!(c.client.list_plans(&c.merchant, &4, &2).is_empty());
    assert!(c.client.list_plans(&c.merchant, &100, &10).is_empty());

    // Overflow-safe `start + limit`.
    let page_max = c.client.list_plans(&c.merchant, &3, &u32::MAX);
    assert_eq!(page_max.len(), 1);
    assert_eq!(page_max.get(0), Some(p5));

    // The other merchant's index is isolated.
    let other_page = c.client.list_plans(&other_merchant, &0, &10);
    assert_eq!(other_page.len(), 1);
    assert_eq!(other_page.get(0), Some(other_plan));
}

#[test]
fn list_plans_keeps_interleaved_merchants_separate_and_in_creation_order() {
    let env = Env::default();
    let c = setup(&env);
    allow_test_token(&c);
    let alice = c.merchant.clone();
    let bob = Address::generate(c.env);
    let carol = Address::generate(c.env);
    let plan_for = |merchant: &Address| {
        c.client
            .create_plan(merchant, &c.token.address, &PRICE, &PERIOD)
    };

    // An irregular interleaving: A B B A B A A.
    let a1 = plan_for(&alice);
    let b1 = plan_for(&bob);
    let b2 = plan_for(&bob);
    let a2 = plan_for(&alice);
    let b3 = plan_for(&bob);
    let a3 = plan_for(&alice);
    let a4 = plan_for(&alice);

    let alice_plans = vec![&env, a1, a2, a3, a4];
    let bob_plans = vec![&env, b1, b2, b3];
    assert_eq!(c.client.list_plans(&alice, &0, &u32::MAX), alice_plans);
    assert_eq!(c.client.list_plans(&bob, &0, &u32::MAX), bob_plans);

    // Each listed plan belongs to the merchant it is listed for, and ids are
    // strictly increasing, which is creation order.
    for (merchant, ids) in [(&alice, &alice_plans), (&bob, &bob_plans)] {
        let mut previous = 0;
        for id in ids.iter() {
            assert_eq!(c.client.get_plan(&id).merchant, *merchant);
            assert!(id > previous);
            previous = id;
        }
    }
    // Between them the two lists hold every plan once.
    assert_eq!(
        u64::from(alice_plans.len() + bob_plans.len()),
        c.client.plan_count()
    );

    // Pages from one merchant never pick up the other's plans.
    assert_eq!(c.client.list_plans(&alice, &1, &2), vec![&env, a2, a3]);
    assert_eq!(c.client.list_plans(&bob, &2, &5), vec![&env, b3]);

    // A merchant with no plans gets an empty list at any offset.
    assert!(c.client.list_plans(&carol, &0, &u32::MAX).is_empty());
    assert!(c.client.list_plans(&carol, &1, &10).is_empty());
}

#[test]
fn plans_of_index_ttl_is_extended_on_read_and_write() {
    use crate::types::DataKey;
    use soroban_sdk::testutils::storage::Persistent as _;

    let env = Env::default();
    let c = setup(&env);
    env.ledger().with_mut(|l| l.sequence_number = 1_000);
    let p1 = new_plan(&c);

    let day_in_ledgers: u32 = 17_280;
    let ttl_extend_to: u32 = 30 * day_in_ledgers;
    let index_ttl = || {
        env.as_contract(&c.contract_id, || {
            env.storage()
                .persistent()
                .get_ttl(&DataKey::PlansOf(c.merchant.clone()))
        })
    };

    // The first write sets the TTL to 30 days.
    assert_eq!(index_ttl(), ttl_extend_to);

    // 16 days later the remaining TTL (14 days) is below the 15-day threshold.
    env.ledger()
        .with_mut(|l| l.sequence_number += 16 * day_in_ledgers);
    assert_eq!(index_ttl(), 14 * day_in_ledgers);

    // Reading through `list_plans` extends it back to 30 days.
    let listed = c.client.list_plans(&c.merchant, &0, &10);
    assert_eq!(listed.len(), 1);
    assert_eq!(listed.get(0), Some(p1));
    assert_eq!(index_ttl(), ttl_extend_to);

    // Another 16 days, then a new plan: the index survives and is extended again.
    env.ledger()
        .with_mut(|l| l.sequence_number += 16 * day_in_ledgers);
    let p2 = new_plan(&c);
    assert_eq!(index_ttl(), ttl_extend_to);

    let all = c.client.list_plans(&c.merchant, &0, &10);
    assert_eq!(all.len(), 2);
    assert_eq!(all.get(0), Some(p1));
    assert_eq!(all.get(1), Some(p2));
}
// ------------------------------------------------------- pagination edges

/// `n` plans created by `c.merchant`, in creation order.
fn merchant_with_plans(c: &Ctx, n: u32) -> Vec<u64> {
    let mut ids = Vec::new(c.env);
    for _ in 0..n {
        ids.push_back(new_plan(c));
    }
    ids
}

/// A fresh subscriber with one subscription on each of `n` new plans, and
/// the subscription ids in creation order. The plans belong to a separate
/// merchant, so `c.merchant`'s plan index is left alone.
fn subscriber_with_subscriptions(c: &Ctx, n: u32) -> (Address, Vec<u64>) {
    allow_test_token(c);
    let who = Address::generate(c.env);
    let merchant = Address::generate(c.env);
    let total = PRICE * i128::from(n);
    c.token_admin.mint(&who, &total);
    c.token
        .approve(&who, &c.contract_id, &total, &APPROVE_UNTIL);
    let mut ids = Vec::new(c.env);
    for _ in 0..n {
        let plan_id = c
            .client
            .create_plan(&merchant, &c.token.address, &PRICE, &PERIOD);
        ids.push_back(c.client.subscribe(&who, &plan_id));
    }
    (who, ids)
}

#[test]
fn list_plans_exact_multiple_and_single_item_last_pages() {
    let env = Env::default();
    let c = setup(&env);
    let ids = merchant_with_plans(&c, 6);

    // 6 plans in pages of 3: the second page is full and is the last one.
    assert_eq!(c.client.list_plans(&c.merchant, &0, &3), ids.slice(0..3));
    assert_eq!(c.client.list_plans(&c.merchant, &3, &3), ids.slice(3..6));
    assert!(c.client.list_plans(&c.merchant, &6, &3).is_empty());

    // 6 plans in pages of 5: the last page holds the single remaining plan.
    assert_eq!(c.client.list_plans(&c.merchant, &5, &5), ids.slice(5..6));
    // The last valid offset with a limit of 1.
    assert_eq!(c.client.list_plans(&c.merchant, &5, &1), ids.slice(5..6));
}

#[test]
fn list_subscriptions_exact_multiple_and_single_item_last_pages() {
    let env = Env::default();
    let c = setup(&env);
    let (who, ids) = subscriber_with_subscriptions(&c, 6);

    assert_eq!(c.client.list_subscriptions(&who, &0, &3), ids.slice(0..3));
    assert_eq!(c.client.list_subscriptions(&who, &3, &3), ids.slice(3..6));
    assert!(c.client.list_subscriptions(&who, &6, &3).is_empty());

    assert_eq!(c.client.list_subscriptions(&who, &5, &5), ids.slice(5..6));
    assert_eq!(c.client.list_subscriptions(&who, &5, &1), ids.slice(5..6));
}

/// Follows pages of `limit` from offset 0 until an empty page, the way a
/// client would, and returns everything it saw.
fn walk(env: &Env, limit: u32, page: impl Fn(u32, u32) -> Vec<u64>) -> Vec<u64> {
    let mut seen = Vec::new(env);
    let mut start = 0;
    loop {
        let got = page(start, limit);
        if got.is_empty() {
            return seen;
        }
        assert!(got.len() <= limit, "page longer than its limit");
        seen.append(&got);
        start += got.len();
    }
}

#[test]
fn walking_list_plans_with_any_page_size_returns_each_plan_once_in_order() {
    let env = Env::default();
    let c = setup(&env);
    let ids = merchant_with_plans(&c, 7);
    for limit in 1..=8 {
        let seen = walk(&env, limit, |start, limit| {
            c.client.list_plans(&c.merchant, &start, &limit)
        });
        assert_eq!(seen, ids, "page size {limit}");
    }
}

#[test]
fn walking_list_subscriptions_with_any_page_size_returns_each_once_in_order() {
    let env = Env::default();
    let c = setup(&env);
    let (who, ids) = subscriber_with_subscriptions(&c, 7);
    for limit in 1..=8 {
        let seen = walk(&env, limit, |start, limit| {
            c.client.list_subscriptions(&who, &start, &limit)
        });
        assert_eq!(seen, ids, "page size {limit}");
    }
}

#[test]
fn extreme_offsets_return_empty_pages_without_overflow() {
    let env = Env::default();
    let c = setup(&env);
    let stranger = Address::generate(&env);

    // An empty index with a non-zero offset.
    assert!(c.client.list_plans(&stranger, &1, &10).is_empty());
    assert!(c.client.list_subscriptions(&stranger, &1, &10).is_empty());

    merchant_with_plans(&c, 3);
    let (who, _) = subscriber_with_subscriptions(&c, 3);

    // `start` at the top of the u32 range, with and without a huge limit.
    for limit in [1, u32::MAX] {
        assert!(c
            .client
            .list_plans(&c.merchant, &u32::MAX, &limit)
            .is_empty());
        assert!(c
            .client
            .list_subscriptions(&who, &u32::MAX, &limit)
            .is_empty());
    }
    // One past the last item.
    assert!(c.client.list_plans(&c.merchant, &3, &u32::MAX).is_empty());
    assert!(c.client.list_subscriptions(&who, &3, &u32::MAX).is_empty());
}

/// Neither list caps `limit`: a single call returns the whole index. If a
/// cap is ever added, this test is the place to assert it.
#[test]
fn list_limits_are_not_capped() {
    let env = Env::default();
    let c = setup(&env);
    let plans = merchant_with_plans(&c, 30);
    let (who, subs) = subscriber_with_subscriptions(&c, 30);

    assert_eq!(c.client.list_plans(&c.merchant, &0, &u32::MAX), plans);
    assert_eq!(c.client.list_plans(&c.merchant, &0, &30), plans);
    assert_eq!(c.client.list_subscriptions(&who, &0, &u32::MAX), subs);
    assert_eq!(c.client.list_subscriptions(&who, &0, &30), subs);
}

/// Checks that `env.cost_estimate()` for the immediately preceding `list_*`
/// call stays within explicit ceilings, while asserting non-zero metering.
///
/// Native Rust tests omit WASM VM instantiation and execution costs, so the
/// ceilings give ~4x headroom over the measured native baseline while staying
/// well under Stellar Mainnet invocation limits (400M instructions, 40 MiB).
fn assert_list_cost(
    env: &Env,
    max_instructions: i64,
    max_mem_bytes: i64,
    max_budget_cpu: u64,
    max_budget_mem: u64,
) {
    let res = env.cost_estimate().resources();
    let cpu = env.cost_estimate().budget().cpu_instruction_cost();
    let mem = env.cost_estimate().budget().memory_bytes_cost();

    assert!(res.instructions > 0);
    assert!(res.mem_bytes > 0);
    assert!(
        res.instructions <= max_instructions,
        "instructions {} exceeded ceiling {max_instructions}",
        res.instructions
    );
    assert!(
        res.mem_bytes <= max_mem_bytes,
        "mem_bytes {} exceeded ceiling {max_mem_bytes}",
        res.mem_bytes
    );
    assert!(
        cpu <= max_budget_cpu,
        "budget cpu {cpu} exceeded ceiling {max_budget_cpu}"
    );
    assert!(
        mem <= max_budget_mem,
        "budget mem {mem} exceeded ceiling {max_budget_mem}"
    );
}

#[test]
fn list_plans_cost_at_1000_entries() {
    const ENTRIES: u32 = 1_000;
    const PAGE_SIZE: u32 = 100;

    let env = Env::default();
    let c = setup(&env);
    let ids = merchant_with_plans(&c, ENTRIES);

    // Measured native baseline at 1,000 entries:
    // - 100-item page: 226,194 instructions / 198,421 mem_bytes
    //   (budget: 689,321 cpu / 738,047 mem)
    // - 1,000-item full index: 2,500,494 instructions / 4,248,421 mem_bytes
    //   (budget: 2,964,078 cpu / 4,787,151 mem)
    let page = c
        .client
        .list_plans(&c.merchant, &(ENTRIES - PAGE_SIZE), &PAGE_SIZE);
    assert_eq!(page, ids.slice((ENTRIES - PAGE_SIZE)..ENTRIES));
    assert_list_cost(&env, 1_000_000, 2_000_000, 3_000_000, 4_000_000);

    let all = c.client.list_plans(&c.merchant, &0, &ENTRIES);
    assert_eq!(all, ids);
    assert_list_cost(&env, 10_000_000, 18_000_000, 12_000_000, 20_000_000);
}

#[test]
fn list_subscriptions_cost_at_1000_entries() {
    const ENTRIES: u32 = 1_000;
    const PAGE_SIZE: u32 = 100;

    let env = Env::default();
    let c = setup(&env);
    // Use a free-trial plan and cancel/resubscribe so all 1,000 entries are
    // created through `subscribe` without 1,000 token transfers slowing setup.
    let plan_id = new_trial_plan(&c);
    let mut ids = Vec::new(&env);
    for i in 0..ENTRIES {
        let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
        ids.push_back(sub_id);
        if i + 1 < ENTRIES {
            c.client.cancel(&sub_id);
        }
    }

    // Measured native baseline at 1,000 entries:
    // - 100-item page: 246,816 instructions / 267,404 mem_bytes
    //   (budget: 711,514 cpu / 809,134 mem)
    // - 1,000-item full index: 2,521,116 instructions / 4,317,404 mem_bytes
    //   (budget: 2,986,271 cpu / 4,858,238 mem)
    let page = c
        .client
        .list_subscriptions(&c.subscriber, &(ENTRIES - PAGE_SIZE), &PAGE_SIZE);
    assert_eq!(page, ids.slice((ENTRIES - PAGE_SIZE)..ENTRIES));
    assert_list_cost(&env, 1_000_000, 2_000_000, 3_000_000, 4_000_000);

    let all = c.client.list_subscriptions(&c.subscriber, &0, &ENTRIES);
    assert_eq!(all, ids);
    assert_list_cost(&env, 10_000_000, 18_000_000, 12_000_000, 20_000_000);
}

// ---------------------------------------------------------- token allow-list

#[test]
fn allow_list_events_include_token_address_and_failed_calls_emit_nothing() {
    let env = Env::default();
    let c = setup(&env);
    let token = c.token.address.clone();

    // `manager_events` holds only the last contract call's events, so each
    // check below is about the call just before it.
    c.client.allow_token(&token);
    let allowed = emitted(
        &c,
        &events::TokenAllowed {
            token: token.clone(),
        },
    );
    assert_eq!(manager_events(&c), vec![&env, allowed]);

    assert_eq!(
        c.client.try_allow_token(&token),
        Err(Ok(Error::TokenAlreadyAllowed))
    );
    assert!(manager_events(&c).events().is_empty());

    c.client.disallow_token(&token);
    let disallowed = emitted(
        &c,
        &events::TokenDisallowed {
            token: token.clone(),
        },
    );
    assert_eq!(manager_events(&c), vec![&env, disallowed]);

    assert_eq!(
        c.client.try_disallow_token(&token),
        Err(Ok(Error::TokenNotAllowed))
    );
    assert!(manager_events(&c).events().is_empty());
}

#[test]
fn create_plan_rejects_tokens_not_on_the_allow_list() {
    let env = Env::default();
    let c = setup(&env);
    // No admin and an empty list: nothing is allowed.
    assert_eq!(
        c.client
            .try_create_plan(&c.merchant, &c.token.address, &PRICE, &PERIOD),
        Err(Ok(Error::TokenNotAllowed))
    );

    // Another token stays unlisted after the test token is allowed.
    allow_test_token(&c);
    let other = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    assert!(!c.client.is_token_allowed(&other));
    assert_eq!(
        c.client
            .try_create_plan(&c.merchant, &other, &PRICE, &PERIOD),
        Err(Ok(Error::TokenNotAllowed))
    );
    assert_eq!(c.client.plan_count(), 0);
}

#[test]
fn allowing_and_disallowing_a_token() {
    let env = Env::default();
    let c = setup(&env);
    let token = c.token.address.clone();

    c.client.allow_token(&token);
    assert!(c.client.is_token_allowed(&token));
    assert_eq!(
        c.client.try_allow_token(&token),
        Err(Ok(Error::TokenAlreadyAllowed))
    );
    let plan_id = c.client.create_plan(&c.merchant, &token, &PRICE, &PERIOD);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    c.client.disallow_token(&token);
    assert!(!c.client.is_token_allowed(&token));
    assert_eq!(
        c.client.try_disallow_token(&token),
        Err(Ok(Error::TokenNotAllowed))
    );
    assert_eq!(
        c.client
            .try_create_plan(&c.merchant, &token, &PRICE, &PERIOD),
        Err(Ok(Error::TokenNotAllowed))
    );

    // Existing plans and subscriptions keep working.
    advance(&env, PERIOD);
    c.client.charge(&sub_id);
    assert_eq!(c.client.get_subscription(&sub_id).charges, 2);

    // Listing it again makes it usable for new plans.
    c.client.allow_token(&token);
    assert_eq!(
        c.client.create_plan(&c.merchant, &token, &PRICE, &PERIOD),
        plan_id + 1
    );
}

#[test]
fn allow_list_changes_need_the_admin() {
    let env = Env::default();
    let c = setup(&env);
    let token = c.token.address.clone();

    env.mock_auths(&[]);
    assert!(c.client.try_allow_token(&token).is_err());
    env.mock_all_auths();
    c.client.allow_token(&token);
    env.mock_auths(&[]);
    assert!(c.client.try_disallow_token(&token).is_err());
    assert!(c.client.is_token_allowed(&token));
}

/// Authorizes exactly one call: `signer` signing `fn_name(args)` on the
/// subscription manager. Anything else in that call is unauthorized.
fn sign_as(c: &Ctx, signer: &Address, fn_name: &str, args: Vec<Val>) {
    c.env.mock_auths(&[MockAuth {
        address: signer,
        invoke: &MockAuthInvoke {
            contract: &c.contract_id,
            fn_name,
            args,
            sub_invokes: &[],
        },
    }]);
}

#[test]
fn only_the_latest_nominee_can_accept_an_admin_transfer() {
    let env = Env::default();
    let admin = Address::generate(&env);
    let c = setup_with_admin(&env, &admin);
    let replaced = Address::generate(&env);
    let nominee = Address::generate(&env);

    // The constructor-set admin with no nomination still has nothing to accept.
    assert_eq!(c.client.try_accept_admin(), Err(Ok(Error::NoPendingAdmin)));

    c.client.nominate_admin(&replaced);
    c.client.nominate_admin(&nominee);

    // The replaced nominee's signature no longer completes the transfer.
    sign_as(&c, &replaced, "accept_admin", ().into_val(&env));
    assert!(c.client.try_accept_admin().is_err());
    assert_eq!(c.client.get_admin(), Some(admin.clone()));
    assert_eq!(c.client.get_pending_admin(), Some(nominee.clone()));

    sign_as(&c, &nominee, "accept_admin", ().into_val(&env));
    c.client.accept_admin();
    assert_eq!(c.client.get_admin(), Some(nominee.clone()));
    assert_eq!(c.client.get_pending_admin(), None);

    // The previous admin has lost control of the contract.
    sign_as(&c, &admin, "pause", ().into_val(&env));
    assert!(c.client.try_pause().is_err());
    assert!(!c.client.is_paused());
    sign_as(
        &c,
        &admin,
        "nominate_admin",
        (admin.clone(),).into_val(&env),
    );
    assert!(c.client.try_nominate_admin(&admin).is_err());
    assert_eq!(c.client.get_pending_admin(), None);
}

#[test]
fn admin_calls_signed_by_another_account_fail_and_change_nothing() {
    let env = Env::default();
    let admin = Address::generate(&env);
    let c = setup_with_admin(&env, &admin);
    let outsider = Address::generate(&env);
    let token = c.token.address.clone();

    sign_as(
        &c,
        &outsider,
        "nominate_admin",
        (outsider.clone(),).into_val(&env),
    );
    assert!(c.client.try_nominate_admin(&outsider).is_err());
    assert_eq!(c.client.get_pending_admin(), None);

    sign_as(&c, &outsider, "pause", ().into_val(&env));
    assert!(c.client.try_pause().is_err());
    assert!(!c.client.is_paused());

    sign_as(
        &c,
        &outsider,
        "allow_token",
        (token.clone(),).into_val(&env),
    );
    assert!(c.client.try_allow_token(&token).is_err());
    assert!(!c.client.is_token_allowed(&token));

    // Put the contract in the opposite state so the reverse calls have
    // something to undo.
    env.mock_all_auths();
    c.client.pause();
    c.client.allow_token(&token);

    sign_as(&c, &outsider, "unpause", ().into_val(&env));
    assert!(c.client.try_unpause().is_err());
    assert!(c.client.is_paused());

    sign_as(
        &c,
        &outsider,
        "disallow_token",
        (token.clone(),).into_val(&env),
    );
    assert!(c.client.try_disallow_token(&token).is_err());
    assert!(c.client.is_token_allowed(&token));

    assert_eq!(c.client.get_admin(), Some(admin));
}

#[test]
fn disallowing_a_token_that_was_never_listed_fails() {
    let env = Env::default();
    let c = setup(&env);
    let never_listed = Address::generate(&env);

    assert_eq!(
        c.client.try_disallow_token(&never_listed),
        Err(Ok(Error::TokenNotAllowed))
    );
    assert!(!c.client.is_token_allowed(&never_listed));

    // Listing a different token does not make this one removable.
    c.client.allow_token(&c.token.address);
    assert_eq!(
        c.client.try_disallow_token(&never_listed),
        Err(Ok(Error::TokenNotAllowed))
    );
    assert!(c.client.is_token_allowed(&c.token.address));
}

#[test]
fn admin_cannot_be_reset_after_a_transfer() {
    let env = Env::default();
    let admin = Address::generate(&env);
    let c = setup_with_admin(&env, &admin);
    let next_admin = Address::generate(&env);
    c.client.nominate_admin(&next_admin);
    c.client.accept_admin();

    // There is no entry point that resets `Admin`: the constructor runs
    // only once, at deployment, and the only way to change the role
    // afterwards is the two-step `nominate_admin` / `accept_admin` transfer
    // completed above. The previous admin has no path back to it except
    // being re-nominated and accepted by the current admin.
    sign_as(&c, &admin, "pause", ().into_val(&env));
    assert!(c.client.try_pause().is_err());
    assert_eq!(c.client.get_admin(), Some(next_admin));
}

/// Clients match on these numbers, so changing one is a breaking change.
/// Code 10 (`AdminAlreadyInitialized`) was retired along with `init_admin`
/// and is intentionally absent, not renumbered.
#[test]
fn admin_error_codes_are_stable() {
    assert_eq!(Error::AdminNotInitialized as u32, 11);
    assert_eq!(Error::NoPendingAdmin as u32, 12);
    assert_eq!(Error::ContractPaused as u32, 13);
    assert_eq!(Error::AlreadyPaused as u32, 14);
    assert_eq!(Error::NotPaused as u32, 15);
    assert_eq!(Error::TokenNotAllowed as u32, 17);
    assert_eq!(Error::TokenAlreadyAllowed as u32, 18);
}

// ------------------------------------------------- plan ownership transfer

/// Nominates `to` for `plan_id` and has them accept, with mocked auths.
fn transfer_plan(c: &Ctx, plan_id: u64, to: &Address) {
    c.client.nominate_merchant(&plan_id, to);
    c.client.accept_merchant(&plan_id);
}

#[test]
fn plan_transfer_moves_ownership_only_after_the_nominee_accepts() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    c.client.set_max_subscribers(&plan_id, &Some(5));
    c.client.set_trial_period(&plan_id, &TRIAL);
    let before = c.client.get_plan(&plan_id);
    let new_merchant = Address::generate(&env);
    assert_eq!(c.client.get_pending_merchant(&plan_id), None);

    c.client.nominate_merchant(&plan_id, &new_merchant);
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths.first().map(|auth| &auth.0), Some(&c.merchant));
    let mut expected = Vec::new(&env);
    expected.push_back(emitted(
        &c,
        &events::MerchantNominated {
            plan_id,
            merchant: c.merchant.clone(),
            nominee: new_merchant.clone(),
        },
    ));
    assert_eq!(manager_events(&c), expected);

    // A nomination on its own changes nothing about the plan.
    assert_eq!(
        c.client.get_pending_merchant(&plan_id),
        Some(new_merchant.clone())
    );
    assert_eq!(c.client.get_plan(&plan_id), before);

    c.client.accept_merchant(&plan_id);
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths.first().map(|auth| &auth.0), Some(&new_merchant));
    let mut expected = Vec::new(&env);
    expected.push_back(emitted(
        &c,
        &events::PlanTransferred {
            plan_id,
            from: c.merchant.clone(),
            to: new_merchant.clone(),
        },
    ));
    assert_eq!(manager_events(&c), expected);

    // Only the merchant changed: token, amount, period, trial, cap and
    // status are exactly what they were.
    let after = c.client.get_plan(&plan_id);
    assert_eq!(after.merchant, new_merchant);
    let mut unchanged = after.clone();
    unchanged.merchant = c.merchant.clone();
    assert_eq!(unchanged, before);
    assert_eq!(c.client.get_pending_merchant(&plan_id), None);

    // The plan moved between the merchants' indexes.
    assert!(c.client.list_plans(&c.merchant, &0, &10).is_empty());
    let mut received = Vec::new(&env);
    received.push_back(plan_id);
    assert_eq!(c.client.list_plans(&new_merchant, &0, &10), received);
}

#[test]
fn existing_subscriptions_keep_their_terms_and_future_charges_pay_the_new_merchant() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
    let late_who = funded_subscriber(&c);
    let late = c.client.subscribe(&late_who, &plan_id);
    let sub_before = c.client.get_subscription(&sub_id);
    let new_merchant = Address::generate(&env);

    transfer_plan(&c, plan_id, &new_merchant);

    // Subscriptions are untouched by the transfer itself.
    assert_eq!(c.client.get_subscription(&sub_id), sub_before);
    assert_eq!(c.client.active_subscriber_count(&plan_id), 2);
    assert_eq!(c.token.balance(&c.merchant), PRICE * 2);
    assert_eq!(c.token.balance(&new_merchant), 0);

    // The next charge is due on the original schedule and pays the new
    // merchant the original amount.
    advance(c.env, PERIOD - 1);
    assert_eq!(c.client.try_charge(&sub_id), Err(Ok(Error::NotDue)));
    advance(c.env, 1);
    c.client.charge(&sub_id);
    let sub = c.client.get_subscription(&sub_id);
    assert_eq!(sub.charges, 2);
    assert_eq!(sub.next_charge, START + 2 * PERIOD);
    assert_eq!(c.token.balance(&new_merchant), PRICE);
    assert_eq!(c.token.balance(&c.merchant), PRICE * 2);

    // Keepers' batch charges follow the plan too.
    let mut batch = Vec::new(&env);
    batch.push_back(late);
    c.client.charge_many(&batch);
    assert_eq!(c.client.get_subscription(&late).charges, 2);
    assert_eq!(c.token.balance(&new_merchant), PRICE * 2);

    // New subscribers pay the new merchant from the first period.
    let newcomer = funded_subscriber(&c);
    c.client.subscribe(&newcomer, &plan_id);
    assert_eq!(c.token.balance(&new_merchant), PRICE * 3);
    assert_eq!(c.token.balance(&c.merchant), PRICE * 2);
    assert_eq!(c.token.balance(&c.contract_id), 0);
}

#[test]
fn a_pending_nomination_can_be_replaced_and_only_the_latest_nominee_can_accept() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let replaced = Address::generate(&env);
    let nominee = Address::generate(&env);

    c.client.nominate_merchant(&plan_id, &replaced);
    c.client.nominate_merchant(&plan_id, &nominee);
    let mut expected = Vec::new(&env);
    expected.push_back(emitted(
        &c,
        &events::MerchantNominated {
            plan_id,
            merchant: c.merchant.clone(),
            nominee: nominee.clone(),
        },
    ));
    assert_eq!(manager_events(&c), expected);
    assert_eq!(
        c.client.get_pending_merchant(&plan_id),
        Some(nominee.clone())
    );

    // The replaced nominee's signature no longer completes the transfer.
    sign_as(&c, &replaced, "accept_merchant", (plan_id,).into_val(&env));
    assert!(c.client.try_accept_merchant(&plan_id).is_err());
    assert_eq!(c.client.get_plan(&plan_id).merchant, c.merchant);

    sign_as(&c, &nominee, "accept_merchant", (plan_id,).into_val(&env));
    c.client.accept_merchant(&plan_id);
    assert_eq!(c.client.get_plan(&plan_id).merchant, nominee);
    assert_eq!(c.client.get_pending_merchant(&plan_id), None);
}

#[test]
fn a_cancelled_nomination_cannot_be_accepted() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let nominee = Address::generate(&env);
    c.client.nominate_merchant(&plan_id, &nominee);

    c.client.cancel_merchant_nomination(&plan_id);
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths.first().map(|auth| &auth.0), Some(&c.merchant));
    let mut expected = Vec::new(&env);
    expected.push_back(emitted(
        &c,
        &events::MerchantNominationCancelled {
            plan_id,
            nominee: nominee.clone(),
        },
    ));
    assert_eq!(manager_events(&c), expected);
    assert_eq!(c.client.get_pending_merchant(&plan_id), None);

    sign_as(&c, &nominee, "accept_merchant", (plan_id,).into_val(&env));
    assert_eq!(
        c.client.try_accept_merchant(&plan_id),
        Err(Ok(Error::NoPendingMerchant))
    );
    env.mock_all_auths();
    assert_eq!(
        c.client.try_cancel_merchant_nomination(&plan_id),
        Err(Ok(Error::NoPendingMerchant))
    );
    assert_eq!(c.client.get_plan(&plan_id).merchant, c.merchant);
}

#[test]
fn plan_transfer_calls_signed_by_the_wrong_account_fail_and_change_nothing() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let nominee = Address::generate(&env);
    let outsider = Address::generate(&env);

    // Only the current merchant can nominate, even when the outsider names
    // themselves.
    sign_as(
        &c,
        &outsider,
        "nominate_merchant",
        (plan_id, outsider.clone()).into_val(&env),
    );
    assert!(c.client.try_nominate_merchant(&plan_id, &outsider).is_err());
    assert_eq!(c.client.get_pending_merchant(&plan_id), None);

    env.mock_all_auths();
    c.client.nominate_merchant(&plan_id, &nominee);

    // Neither an outsider nor the nominee can withdraw the nomination.
    for signer in [&outsider, &nominee] {
        sign_as(
            &c,
            signer,
            "cancel_merchant_nomination",
            (plan_id,).into_val(&env),
        );
        assert!(c.client.try_cancel_merchant_nomination(&plan_id).is_err());
        assert_eq!(
            c.client.get_pending_merchant(&plan_id),
            Some(nominee.clone())
        );
    }

    // Neither the merchant nor an outsider can accept for the nominee.
    for signer in [&c.merchant, &outsider] {
        sign_as(&c, signer, "accept_merchant", (plan_id,).into_val(&env));
        assert!(c.client.try_accept_merchant(&plan_id).is_err());
        assert_eq!(c.client.get_plan(&plan_id).merchant, c.merchant);
    }
}

#[test]
fn the_previous_merchant_loses_control_and_the_new_one_gains_it() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let new_merchant = Address::generate(&env);
    transfer_plan(&c, plan_id, &new_merchant);

    sign_as(
        &c,
        &c.merchant,
        "set_trial_period",
        (plan_id, TRIAL).into_val(&env),
    );
    assert!(c.client.try_set_trial_period(&plan_id, &TRIAL).is_err());
    sign_as(
        &c,
        &c.merchant,
        "nominate_merchant",
        (plan_id, c.merchant.clone()).into_val(&env),
    );
    assert!(c
        .client
        .try_nominate_merchant(&plan_id, &c.merchant)
        .is_err());
    sign_as(
        &c,
        &c.merchant,
        "deactivate_plan",
        (plan_id,).into_val(&env),
    );
    assert!(c.client.try_deactivate_plan(&plan_id).is_err());
    assert!(c.client.get_plan(&plan_id).active);

    // The new merchant can manage the plan, including handing it back.
    env.mock_all_auths();
    c.client.set_max_subscribers(&plan_id, &Some(3));
    let auths = env.auths();
    assert_eq!(auths.first().map(|auth| &auth.0), Some(&new_merchant));
    transfer_plan(&c, plan_id, &c.merchant);
    assert_eq!(c.client.get_plan(&plan_id).merchant, c.merchant);
    c.client.deactivate_plan(&plan_id);
    let auths = env.auths();
    assert_eq!(auths.first().map(|auth| &auth.0), Some(&c.merchant));
}

#[test]
fn plan_transfer_rejects_unknown_plans_self_nomination_and_missing_nominations() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let nominee = Address::generate(&env);

    assert_eq!(
        c.client.try_nominate_merchant(&99, &nominee),
        Err(Ok(Error::PlanNotFound))
    );
    assert_eq!(
        c.client.try_accept_merchant(&99),
        Err(Ok(Error::PlanNotFound))
    );
    assert_eq!(
        c.client.try_cancel_merchant_nomination(&99),
        Err(Ok(Error::PlanNotFound))
    );
    assert_eq!(c.client.get_pending_merchant(&99), None);

    assert_eq!(
        c.client.try_nominate_merchant(&plan_id, &c.merchant),
        Err(Ok(Error::NomineeIsMerchant))
    );
    assert_eq!(
        c.client.try_accept_merchant(&plan_id),
        Err(Ok(Error::NoPendingMerchant))
    );
    assert_eq!(
        c.client.try_cancel_merchant_nomination(&plan_id),
        Err(Ok(Error::NoPendingMerchant))
    );
    assert_eq!(c.client.get_pending_merchant(&plan_id), None);
}

#[test]
fn deactivated_plans_cannot_be_transferred_but_a_stale_nomination_can_be_withdrawn() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let nominee = Address::generate(&env);
    c.client.nominate_merchant(&plan_id, &nominee);
    c.client.deactivate_plan(&plan_id);

    assert_eq!(
        c.client.try_accept_merchant(&plan_id),
        Err(Ok(Error::PlanInactive))
    );
    assert_eq!(
        c.client.try_nominate_merchant(&plan_id, &nominee),
        Err(Ok(Error::PlanInactive))
    );
    assert_eq!(c.client.get_plan(&plan_id).merchant, c.merchant);

    c.client.cancel_merchant_nomination(&plan_id);
    assert_eq!(c.client.get_pending_merchant(&plan_id), None);
}

#[test]
fn pause_blocks_nominating_and_accepting_but_not_withdrawing_a_nomination() {
    let env = Env::default();
    let c = setup(&env);
    let (plan_id, _) = pausable_with_subscription(&c);
    let nominee = Address::generate(&env);
    c.client.nominate_merchant(&plan_id, &nominee);

    c.client.pause();
    assert_eq!(
        c.client.try_accept_merchant(&plan_id),
        Err(Ok(Error::ContractPaused))
    );
    assert_eq!(
        c.client
            .try_nominate_merchant(&plan_id, &Address::generate(&env)),
        Err(Ok(Error::ContractPaused))
    );
    assert_eq!(c.client.get_plan(&plan_id).merchant, c.merchant);
    // The pending nomination is still readable during the pause.
    assert_eq!(
        c.client.get_pending_merchant(&plan_id),
        Some(nominee.clone())
    );

    // Withdrawing only removes a pending change, so it stays open.
    c.client.cancel_merchant_nomination(&plan_id);
    assert_eq!(c.client.get_pending_merchant(&plan_id), None);

    c.client.unpause();
    transfer_plan(&c, plan_id, &nominee);
    assert_eq!(c.client.get_plan(&plan_id).merchant, nominee);
}

#[test]
fn plan_transfer_keeps_the_order_of_both_merchants_plan_indexes() {
    let env = Env::default();
    let c = setup(&env);
    let new_merchant = Address::generate(&env);
    let p1 = new_plan(&c);
    let p2 = new_plan(&c);
    let p3 = new_plan(&c);
    let own = c
        .client
        .create_plan(&new_merchant, &c.token.address, &PRICE, &PERIOD);

    transfer_plan(&c, p2, &new_merchant);

    let mut old_index = Vec::new(&env);
    old_index.push_back(p1);
    old_index.push_back(p3);
    assert_eq!(c.client.list_plans(&c.merchant, &0, &10), old_index);

    // Received plans are appended after the merchant's own, in the order
    // they were accepted.
    let mut new_index = Vec::new(&env);
    new_index.push_back(own);
    new_index.push_back(p2);
    assert_eq!(c.client.list_plans(&new_merchant, &0, &10), new_index);
    assert_eq!(c.client.plan_count(), 4);
}

#[test]
fn a_pending_nomination_ttl_is_extended_when_read() {
    use crate::types::DataKey;
    use soroban_sdk::testutils::storage::Persistent as _;

    let env = Env::default();
    let c = setup(&env);
    env.ledger().with_mut(|l| l.sequence_number = 1_000);
    let plan_id = new_plan(&c);
    let nominee = Address::generate(&env);
    c.client.nominate_merchant(&plan_id, &nominee);

    let day_in_ledgers: u32 = 17_280;
    let ttl = || {
        env.as_contract(&c.contract_id, || {
            env.storage()
                .persistent()
                .get_ttl(&DataKey::PendingMerchant(plan_id))
        })
    };
    assert_eq!(ttl(), 30 * day_in_ledgers);

    env.ledger()
        .with_mut(|l| l.sequence_number += 16 * day_in_ledgers);
    assert_eq!(c.client.get_pending_merchant(&plan_id), Some(nominee));
    assert_eq!(ttl(), 30 * day_in_ledgers);
}

// --------------------------------------------------------- plan metadata hash

fn hash(env: &Env, fill: u8) -> BytesN<32> {
    BytesN::from_array(env, &[fill; 32])
}

#[test]
fn set_plan_metadata_hash_success_and_replacement() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    assert_eq!(c.client.get_plan_metadata_hash(&plan_id), None);

    let terms_v1 = hash(&env, 1);
    c.client.set_plan_metadata_hash(&plan_id, &terms_v1);
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, c.merchant);
    // `events().all()` only holds the latest invocation, so check the event
    // before calling the getter.
    let mut expected = Vec::new(&env);
    expected.push_back(emitted(
        &c,
        &events::PlanMetadataHashSet {
            plan_id,
            hash: terms_v1.clone(),
        },
    ));
    assert_eq!(manager_events(&c), expected);
    assert_eq!(c.client.get_plan_metadata_hash(&plan_id), Some(terms_v1));

    // Replacing an existing hash overwrites it and emits again.
    let terms_v2 = hash(&env, 2);
    c.client.set_plan_metadata_hash(&plan_id, &terms_v2);
    let mut expected = Vec::new(&env);
    expected.push_back(emitted(
        &c,
        &events::PlanMetadataHashSet {
            plan_id,
            hash: terms_v2.clone(),
        },
    ));
    assert_eq!(manager_events(&c), expected);
    assert_eq!(c.client.get_plan_metadata_hash(&plan_id), Some(terms_v2));
}

#[test]
fn set_plan_metadata_hash_rejects_wrong_caller() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let outsider = Address::generate(&env);

    sign_as(
        &c,
        &outsider,
        "set_plan_metadata_hash",
        (plan_id, hash(&env, 9)).into_val(&env),
    );
    assert!(c
        .client
        .try_set_plan_metadata_hash(&plan_id, &hash(&env, 9))
        .is_err());
    assert_eq!(c.client.get_plan_metadata_hash(&plan_id), None);
}

#[test]
fn set_plan_metadata_hash_rejects_unknown_plan() {
    let env = Env::default();
    let c = setup(&env);
    assert_eq!(
        c.client.try_set_plan_metadata_hash(&99, &hash(&env, 1)),
        Err(Ok(Error::PlanNotFound))
    );
}

#[test]
fn get_plan_metadata_hash_is_none_for_unknown_plan() {
    let env = Env::default();
    let c = setup(&env);
    assert_eq!(c.client.get_plan_metadata_hash(&99), None);
}

#[test]
fn plan_metadata_hash_does_not_affect_subscribing_or_charging() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    c.client.set_plan_metadata_hash(&plan_id, &hash(&env, 3));

    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
    advance(&env, PERIOD);
    assert!(c.client.is_due(&sub_id));
    c.client.charge(&sub_id);
    assert_eq!(c.client.get_subscription(&sub_id).charges, 2);

    // Setting it after the plan is deactivated (and while paused) still
    // works: it only describes the plan, it does not gate charging.
    c.client.deactivate_plan(&plan_id);
    c.client.set_plan_metadata_hash(&plan_id, &hash(&env, 4));
    c.client.pause();
    c.client.set_plan_metadata_hash(&plan_id, &hash(&env, 5));
    assert_eq!(
        c.client.get_plan_metadata_hash(&plan_id),
        Some(hash(&env, 5))
    );
}

#[test]
fn plan_metadata_hash_ttl_is_extended_when_read() {
    use crate::types::DataKey;
    use soroban_sdk::testutils::storage::Persistent as _;

    let env = Env::default();
    let c = setup(&env);
    env.ledger().with_mut(|l| l.sequence_number = 1_000);
    let plan_id = new_plan(&c);
    c.client.set_plan_metadata_hash(&plan_id, &hash(&env, 6));

    let day_in_ledgers: u32 = 17_280;
    let ttl = || {
        env.as_contract(&c.contract_id, || {
            env.storage()
                .persistent()
                .get_ttl(&DataKey::PlanMetadataHash(plan_id))
        })
    };
    assert_eq!(ttl(), 30 * day_in_ledgers);

    env.ledger()
        .with_mut(|l| l.sequence_number += 16 * day_in_ledgers);
    assert!(c.client.get_plan_metadata_hash(&plan_id).is_some());
    assert_eq!(ttl(), 30 * day_in_ledgers);
}

// ------------------------------------------- disallow_token on existing plans

#[test]
fn disallow_token_blocks_new_plan_creation() {
    let env = Env::default();
    let c = setup(&env);
    allow_test_token(&c);
    let token = c.token.address.clone();
    c.client.disallow_token(&token);

    assert_eq!(
        c.client
            .try_create_plan(&c.merchant, &token, &PRICE, &PERIOD),
        Err(Ok(Error::TokenNotAllowed))
    );
}

/// `subscribe` does not check the plan's token against the allow-list (only
/// `create_plan` does, per `subscription_plan` in lib.rs), so a disallowed
/// token does not stop new subscribers from joining an existing plan. This
/// may be more permissive than a reader of `disallow_token`'s doc comment
/// ("existing plans and subscriptions are not affected") would expect, since
/// it also covers subscribers who join *after* the token was disallowed, not
/// just ones who joined before. Pinned here as the current, real behavior.
#[test]
fn disallow_token_does_not_block_subscribing_to_an_existing_plan() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let token = c.token.address.clone();
    c.client.disallow_token(&token);

    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
    assert_eq!(
        c.client.get_subscription(&sub_id).status,
        SubscriptionStatus::Active
    );
}

#[test]
fn disallow_token_does_not_block_charging_an_existing_subscription() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
    let token = c.token.address.clone();
    c.client.disallow_token(&token);

    advance(&env, PERIOD);
    assert!(c.client.is_due(&sub_id));
    c.client.charge(&sub_id);
    assert_eq!(c.client.get_subscription(&sub_id).charges, 2);
}

#[test]
fn disallow_token_does_not_block_cancelling_an_existing_subscription() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
    let token = c.token.address.clone();
    c.client.disallow_token(&token);

    c.client.cancel(&sub_id);
    assert_eq!(
        c.client.get_subscription(&sub_id).status,
        SubscriptionStatus::Cancelled
    );
}

#[test]
fn allow_token_again_restores_plan_creation() {
    let env = Env::default();
    let c = setup(&env);
    allow_test_token(&c);
    let token = c.token.address.clone();
    c.client.disallow_token(&token);
    assert_eq!(
        c.client
            .try_create_plan(&c.merchant, &token, &PRICE, &PERIOD),
        Err(Ok(Error::TokenNotAllowed))
    );

    c.client.allow_token(&token);
    let plan_id = c.client.create_plan(&c.merchant, &token, &PRICE, &PERIOD);
    assert!(c.client.get_plan(&plan_id).active);
}

#[test]
fn self_subscription_follows_the_current_merchant_after_plan_transfer() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let new_merchant = Address::generate(&env);
    c.token_admin.mint(&c.merchant, &(PRICE * 2));
    c.token_admin.mint(&new_merchant, &(PRICE * 2));

    transfer_plan(&c, plan_id, &new_merchant);

    // The new merchant cannot subscribe to the plan they now own.
    assert_eq!(
        c.client.try_subscribe(&new_merchant, &plan_id),
        Err(Ok(Error::SelfSubscription))
    );
    assert_eq!(
        c.client
            .try_subscribe_with_approval(&new_merchant, &plan_id, &PRICE, &APPROVE_UNTIL),
        Err(Ok(Error::SelfSubscription))
    );
    assert_eq!(c.token.allowance(&new_merchant, &c.contract_id), 0);

    // The previous merchant is no longer the payee and can now subscribe.
    let sub_id = c
        .client
        .subscribe_with_approval(&c.merchant, &plan_id, &PRICE, &APPROVE_UNTIL);
    assert_eq!(c.client.get_subscription(&sub_id).subscriber, c.merchant);
    assert_eq!(c.token.balance(&c.merchant), PRICE);
    assert_eq!(c.token.balance(&new_merchant), PRICE * 3);
}

#[test]
fn plan_transfer_to_an_existing_subscriber_keeps_their_subscription_and_blocks_resubscribe() {
    let env = Env::default();
    let c = setup(&env);
    let plan_id = new_plan(&c);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    transfer_plan(&c, plan_id, &c.subscriber);

    assert_eq!(
        c.client.get_subscription(&sub_id).status,
        SubscriptionStatus::Active
    );
    c.client.cancel(&sub_id);
    assert_eq!(
        c.client.get_subscription(&sub_id).status,
        SubscriptionStatus::Cancelled
    );

    assert_eq!(
        c.client.try_subscribe(&c.subscriber, &plan_id),
        Err(Ok(Error::SelfSubscription))
    );
}

/// #132: every `Error` variant is reachable through the public contract API.
///
/// `trigger` builds the smallest scenario that returns each variant, in a
/// fresh environment. Its `match` has no wildcard arm, so adding a variant to
/// errors.rs without a scenario here is a compile error. `ALL` is checked
/// against errors.rs and the error table in docs/ARCHITECTURE.md, so the code,
/// the docs and this test cannot drift apart. The narrower tests elsewhere in
/// this file still cover each error in context; see the table in the PR.
mod error_coverage {
    extern crate std;

    use std::{collections::BTreeMap, string::String, string::ToString};

    use soroban_sdk::{testutils::Address as _, testutils::Ledger as _, Address, Env, Vec};

    use super::{advance, allow_test_token, new_plan, setup, APPROVE_UNTIL, PERIOD, PRICE};
    use crate::{Error, MAX_CHARGE_MANY, MIN_PERIOD_SECS};

    const ALL: [Error; 25] = [
        Error::InvalidAmount,
        Error::InvalidPeriod,
        Error::PlanNotFound,
        Error::PlanInactive,
        Error::SubscriptionNotFound,
        Error::SubscriptionNotActive,
        Error::NotDue,
        Error::PaymentFailed,
        Error::PlanAlreadyInactive,
        Error::AdminNotInitialized,
        Error::NoPendingAdmin,
        Error::ContractPaused,
        Error::AlreadyPaused,
        Error::NotPaused,
        Error::PlanFull,
        Error::TokenNotAllowed,
        Error::TokenAlreadyAllowed,
        Error::ScheduleOverflow,
        Error::DuplicateActiveSubscription,
        Error::BatchTooLarge,
        Error::SubscriberMismatch,
        Error::NoPendingMerchant,
        Error::NomineeIsMerchant,
        Error::IdExhausted,
        Error::SelfSubscription,
    ];

    /// The contract error from a `try_*` call; panics on success or on a
    /// host-level failure, which would mean the scenario is wrong.
    macro_rules! contract_err {
        ($call:expr) => {
            match $call {
                Err(Ok(e)) => e,
                Err(Err(_)) => panic!("host error instead of a contract error"),
                Ok(_) => panic!("call succeeded instead of returning an error"),
            }
        };
    }

    /// A funded, approved subscriber other than the default one.
    fn funded(c: &super::Ctx) -> Address {
        let who = Address::generate(c.env);
        c.token_admin.mint(&who, &(PRICE * 10));
        c.token
            .approve(&who, &c.contract_id, &(PRICE * 10), &APPROVE_UNTIL);
        who
    }

    /// Runs the scenario for `expected` and returns the error it produced.
    fn trigger(expected: Error) -> Error {
        let env = Env::default();
        let c = setup(&env);
        match expected {
            Error::SelfSubscription => {
                let plan_id = new_plan(&c);
                contract_err!(c.client.try_subscribe(&c.merchant, &plan_id))
            }
            Error::IdExhausted => {
                allow_test_token(&c);
                env.as_contract(&c.contract_id, || {
                    env.storage()
                        .instance()
                        .set(&crate::types::DataKey::PlanCount, &u64::MAX);
                });
                contract_err!(c.client.try_create_plan(
                    &c.merchant,
                    &c.token.address,
                    &PRICE,
                    &PERIOD
                ))
            }
            Error::InvalidAmount => {
                allow_test_token(&c);
                contract_err!(c
                    .client
                    .try_create_plan(&c.merchant, &c.token.address, &0, &PERIOD))
            }
            Error::InvalidPeriod => {
                allow_test_token(&c);
                contract_err!(c.client.try_create_plan(
                    &c.merchant,
                    &c.token.address,
                    &PRICE,
                    &(MIN_PERIOD_SECS - 1)
                ))
            }
            Error::PlanNotFound => contract_err!(c.client.try_get_plan(&7)),
            Error::PlanInactive => {
                let plan_id = new_plan(&c);
                c.client.deactivate_plan(&plan_id);
                contract_err!(c.client.try_subscribe(&c.subscriber, &plan_id))
            }
            Error::SubscriptionNotFound => contract_err!(c.client.try_get_subscription(&7)),
            Error::SubscriptionNotActive => {
                let plan_id = new_plan(&c);
                let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
                c.client.cancel(&sub_id);
                contract_err!(c.client.try_cancel(&sub_id))
            }
            Error::NotDue => {
                let plan_id = new_plan(&c);
                let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
                contract_err!(c.client.try_charge(&sub_id))
            }
            Error::PaymentFailed => {
                // Pays the first period directly but never approves the contract.
                let plan_id = new_plan(&c);
                let lazy = Address::generate(c.env);
                c.token_admin.mint(&lazy, &(PRICE * 2));
                let sub_id = c.client.subscribe(&lazy, &plan_id);
                advance(c.env, PERIOD);
                contract_err!(c.client.try_charge(&sub_id))
            }
            Error::PlanAlreadyInactive => {
                let plan_id = new_plan(&c);
                c.client.deactivate_plan(&plan_id);
                contract_err!(c.client.try_deactivate_plan(&plan_id))
            }
            // Unreachable through the public API since the constructor sets the
            // admin, so remove it from storage to exercise the defensive check.
            Error::AdminNotInitialized => {
                env.as_contract(&c.contract_id, || {
                    env.storage()
                        .instance()
                        .remove(&crate::types::DataKey::Admin);
                });
                contract_err!(c.client.try_pause())
            }
            Error::NoPendingAdmin => {
                contract_err!(c.client.try_accept_admin())
            }
            Error::ContractPaused => {
                allow_test_token(&c);
                c.client.pause();
                contract_err!(c.client.try_create_plan(
                    &c.merchant,
                    &c.token.address,
                    &PRICE,
                    &PERIOD
                ))
            }
            Error::AlreadyPaused => {
                c.client.pause();
                contract_err!(c.client.try_pause())
            }
            Error::NotPaused => {
                contract_err!(c.client.try_unpause())
            }
            Error::PlanFull => {
                let plan_id = new_plan(&c);
                c.client.set_max_subscribers(&plan_id, &Some(1));
                c.client.subscribe(&c.subscriber, &plan_id);
                contract_err!(c.client.try_subscribe(&funded(&c), &plan_id))
            }
            Error::TokenNotAllowed => contract_err!(c.client.try_create_plan(
                &c.merchant,
                &c.token.address,
                &PRICE,
                &PERIOD
            )),
            Error::TokenAlreadyAllowed => {
                allow_test_token(&c);
                contract_err!(c.client.try_allow_token(&c.token.address))
            }
            Error::ScheduleOverflow => {
                let plan_id = new_plan(&c);
                env.ledger().set_timestamp(u64::MAX - PERIOD + 1);
                contract_err!(c.client.try_subscribe(&c.subscriber, &plan_id))
            }
            Error::DuplicateActiveSubscription => {
                let plan_id = new_plan(&c);
                c.client.subscribe(&c.subscriber, &plan_id);
                contract_err!(c.client.try_subscribe(&c.subscriber, &plan_id))
            }
            Error::BatchTooLarge => {
                let mut ids = Vec::new(&env);
                for id in 1..=u64::from(MAX_CHARGE_MANY) + 1 {
                    ids.push_back(id);
                }
                contract_err!(c.client.try_charge_many(&ids))
            }
            Error::SubscriberMismatch => {
                let plan_id = new_plan(&c);
                let other = funded(&c);
                let foreign = c.client.subscribe(&other, &plan_id);
                let ids = soroban_sdk::vec![&env, foreign];
                contract_err!(c.client.try_cancel_many(&c.subscriber, &ids))
            }
            Error::NoPendingMerchant => {
                let plan_id = new_plan(&c);
                contract_err!(c.client.try_accept_merchant(&plan_id))
            }
            Error::NomineeIsMerchant => {
                let plan_id = new_plan(&c);
                contract_err!(c.client.try_nominate_merchant(&plan_id, &c.merchant))
            }
        }
    }

    #[test]
    fn every_error_variant_is_reachable_through_the_public_api() {
        for expected in ALL {
            assert_eq!(trigger(expected), expected, "scenario for {expected:?}");
        }
    }

    /// `Name = code` pairs declared in errors.rs.
    fn declared_in_errors_rs() -> BTreeMap<u32, String> {
        let mut out = BTreeMap::new();
        for line in include_str!("errors.rs").lines() {
            let line = line.trim().trim_end_matches(',');
            if let Some((name, code)) = line.split_once(" = ") {
                if let Ok(code) = code.parse::<u32>() {
                    out.insert(code, name.to_string());
                }
            }
        }
        out
    }

    /// `| code | `Name` | ... |` rows of the "Error codes" table in
    /// docs/ARCHITECTURE.md.
    fn documented_in_architecture_md() -> BTreeMap<u32, String> {
        let doc = include_str!("../../../docs/ARCHITECTURE.md");
        let section = doc
            .split("## Error codes")
            .nth(1)
            .expect("ARCHITECTURE.md has an Error codes section");
        let section = section.split("\n## ").next().unwrap();
        let mut out = BTreeMap::new();
        for row in section.lines().filter(|l| l.starts_with('|')) {
            let cells: std::vec::Vec<&str> = row.split('|').map(str::trim).collect();
            if let (Some(code), Some(name)) = (cells.get(1), cells.get(2)) {
                // Retired codes stay in the table but have no variant.
                if name.contains("retired") {
                    continue;
                }
                if let Ok(code) = code.parse::<u32>() {
                    out.insert(code, name.trim_matches('`').to_string());
                }
            }
        }
        out
    }

    #[test]
    fn the_variant_list_matches_errors_rs_and_the_architecture_doc() {
        let from_test: BTreeMap<u32, String> = ALL
            .iter()
            .map(|e| (*e as u32, std::format!("{e:?}")))
            .collect();
        assert_eq!(from_test.len(), ALL.len(), "codes are unique");
        assert_eq!(declared_in_errors_rs(), from_test, "errors.rs vs ALL");
        assert_eq!(
            documented_in_architecture_md(),
            from_test,
            "ARCHITECTURE.md vs ALL"
        );
    }
}

// ------------------------------------------------------------- re-entrancy

/// A token that tries to call back into `charge` from inside `transfer_from`,
/// the external call `charge` makes before it updates the subscription.
mod hostile_token {
    use soroban_sdk::{contract, contractimpl, contracttype, Address, Env};

    use crate::SubscriptionManagerClient;

    #[contracttype]
    #[derive(Clone, Copy, Debug, Eq, PartialEq)]
    pub enum Reentry {
        NotTried,
        Succeeded,
        Rejected,
    }

    #[contracttype]
    enum Key {
        Balance(Address),
        Target,
        Propagate,
        Reentry,
    }

    #[contract]
    pub struct HostileToken;

    fn balance_of(env: &Env, id: &Address) -> i128 {
        env.storage()
            .instance()
            .get(&Key::Balance(id.clone()))
            .unwrap_or(0)
    }

    fn move_funds(env: &Env, from: &Address, to: &Address, amount: i128) {
        let from_balance = balance_of(env, from);
        assert!(from_balance >= amount, "insufficient balance");
        env.storage()
            .instance()
            .set(&Key::Balance(from.clone()), &(from_balance - amount));
        let to_balance = balance_of(env, to);
        env.storage()
            .instance()
            .set(&Key::Balance(to.clone()), &(to_balance + amount));
    }

    #[contractimpl]
    impl HostileToken {
        pub fn mint(env: Env, to: Address, amount: i128) {
            let balance = balance_of(&env, &to);
            env.storage()
                .instance()
                .set(&Key::Balance(to), &(balance + amount));
        }

        pub fn balance(env: Env, id: Address) -> i128 {
            balance_of(&env, &id)
        }

        /// Arm the token: on the next `transfer_from` it calls
        /// `manager.charge(sub_id)`. With `propagate`, a failed re-entry
        /// aborts the transfer; otherwise the token swallows it and pays.
        pub fn arm(env: Env, manager: Address, sub_id: u64, propagate: bool) {
            env.storage()
                .instance()
                .set(&Key::Target, &(manager, sub_id));
            env.storage().instance().set(&Key::Propagate, &propagate);
        }

        pub fn reentry(env: Env) -> Reentry {
            env.storage()
                .instance()
                .get(&Key::Reentry)
                .unwrap_or(Reentry::NotTried)
        }

        /// Used by `subscribe` for the first period. Never re-enters.
        pub fn transfer(env: Env, from: Address, to: Address, amount: i128) {
            from.require_auth();
            move_funds(&env, &from, &to, amount);
        }

        pub fn transfer_from(env: Env, spender: Address, from: Address, to: Address, amount: i128) {
            spender.require_auth();
            let target: Option<(Address, u64)> = env.storage().instance().get(&Key::Target);
            if let Some((manager, sub_id)) = target {
                let outcome = SubscriptionManagerClient::new(&env, &manager).try_charge(&sub_id);
                let reentry = if matches!(outcome, Ok(Ok(()))) {
                    Reentry::Succeeded
                } else {
                    Reentry::Rejected
                };
                env.storage().instance().set(&Key::Reentry, &reentry);
                let propagate: bool = env
                    .storage()
                    .instance()
                    .get(&Key::Propagate)
                    .unwrap_or(false);
                if propagate && reentry == Reentry::Rejected {
                    panic!("re-entry into charge was rejected");
                }
            }
            move_funds(&env, &from, &to, amount);
        }
    }
}

use hostile_token::{HostileToken, HostileTokenClient, Reentry};

struct Hostile<'a> {
    client: SubscriptionManagerClient<'a>,
    token: HostileTokenClient<'a>,
    contract_id: Address,
    merchant: Address,
    subscriber: Address,
    sub_id: u64,
}

/// A subscription paid in the hostile token, due for its second charge.
fn hostile_setup(env: &Env) -> Hostile<'_> {
    env.mock_all_auths();
    env.ledger().set_timestamp(START);
    let token = HostileTokenClient::new(env, &env.register(HostileToken, ()));
    let contract_id = env.register(SubscriptionManager, (Address::generate(env),));
    let client = SubscriptionManagerClient::new(env, &contract_id);
    let merchant = Address::generate(env);
    let subscriber = Address::generate(env);
    token.mint(&subscriber, &(PRICE * 10));

    // Plans need an allow-listed token; listing a hostile one is exactly the
    // mistake these tests guard against.
    client.allow_token(&token.address);
    let plan_id = client.create_plan(&merchant, &token.address, &PRICE, &PERIOD);
    let sub_id = client.subscribe(&subscriber, &plan_id);
    advance(env, PERIOD);
    Hostile {
        client,
        token,
        contract_id,
        merchant,
        subscriber,
        sub_id,
    }
}

#[test]
fn reentrant_charge_from_token_is_rejected_and_charges_once() {
    let env = Env::default();
    let h = hostile_setup(&env);
    h.token.arm(&h.contract_id, &h.sub_id, &false);

    h.client.charge(&h.sub_id);

    // Soroban refuses to call back into a contract that is already on the
    // call stack, so the nested `charge` never ran.
    assert_eq!(h.token.reentry(), Reentry::Rejected);
    let sub = h.client.get_subscription(&h.sub_id);
    assert_eq!(sub.status, SubscriptionStatus::Active);
    assert_eq!(sub.charges, 2);
    assert_eq!(sub.next_charge, START + 2 * PERIOD);
    assert_eq!(h.token.balance(&h.merchant), 2 * PRICE);
    assert_eq!(h.token.balance(&h.subscriber), 8 * PRICE);
    assert!(!h.client.is_due(&h.sub_id));
}

#[test]
fn token_that_aborts_on_failed_reentry_leaves_state_untouched() {
    let env = Env::default();
    let h = hostile_setup(&env);
    h.token.arm(&h.contract_id, &h.sub_id, &true);

    assert_eq!(
        h.client.try_charge(&h.sub_id),
        Err(Ok(Error::PaymentFailed))
    );

    // The token's panic rolls back its own writes, including the record of
    // the attempt, and `charge` stops before touching the subscription.
    assert_eq!(h.token.reentry(), Reentry::NotTried);
    let sub = h.client.get_subscription(&h.sub_id);
    assert_eq!(sub.status, SubscriptionStatus::Active);
    assert_eq!(sub.charges, 1);
    assert_eq!(sub.next_charge, START + PERIOD);
    assert_eq!(h.token.balance(&h.merchant), PRICE);
    assert_eq!(h.token.balance(&h.subscriber), 9 * PRICE);
    assert!(h.client.is_due(&h.sub_id));
}
// ------------------------------------------------ Stellar asset issuer powers

/// #139 and #140: a plan on a Stellar asset whose issuer can revoke
/// authorization (freeze) and claw back balances. Unlike `setup`, the issuer
/// flags are set before anything is minted, because a balance takes its
/// clawback flag from the issuer when it is created.
mod issuer_powers {
    use soroban_sdk::{
        testutils::{Address as _, IssuerFlags},
        token::{StellarAssetClient, TokenClient},
        Address, Env,
    };

    use super::{advance, APPROVE_UNTIL, PERIOD, PRICE, START};
    use crate::{
        Error, Subscription, SubscriptionManager, SubscriptionManagerClient, SubscriptionStatus,
    };

    struct Asset<'a> {
        env: &'a Env,
        client: SubscriptionManagerClient<'a>,
        token: TokenClient<'a>,
        issuer: StellarAssetClient<'a>,
        merchant: Address,
        subscriber: Address,
        sub_id: u64,
    }

    impl Asset<'_> {
        /// Balances, allowance, subscription and counters: everything a failed
        /// charge must leave alone.
        fn state(&self) -> (i128, i128, i128, Subscription, u64, u32) {
            let sub = self.client.get_subscription(&self.sub_id);
            let plan_id = sub.plan_id;
            (
                self.token.balance(&self.subscriber),
                self.token.balance(&self.merchant),
                self.token.allowance(&self.subscriber, &self.client.address),
                sub,
                self.client.subscription_count(),
                self.client.active_subscriber_count(&plan_id),
            )
        }
    }

    /// Registers a revocable, clawback-enabled asset, allow-lists it and
    /// subscribes a holder (which takes the first period's payment).
    fn subscribed(env: &Env) -> Asset<'_> {
        env.mock_all_auths();
        env.ledger().set_timestamp(START);

        let sac = env.register_stellar_asset_contract_v2(Address::generate(env));
        sac.issuer().set_flag(IssuerFlags::RevocableFlag);
        sac.issuer().set_flag(IssuerFlags::ClawbackEnabledFlag);
        let token = TokenClient::new(env, &sac.address());
        let issuer = StellarAssetClient::new(env, &sac.address());

        let contract_id = env.register(SubscriptionManager, (Address::generate(env),));
        let client = SubscriptionManagerClient::new(env, &contract_id);
        client.allow_token(&token.address);

        let merchant = Address::generate(env);
        let subscriber = Address::generate(env);
        issuer.mint(&subscriber, &(PRICE * 10));
        token.approve(&subscriber, &contract_id, &(PRICE * 10), &APPROVE_UNTIL);

        let plan_id = client.create_plan(&merchant, &token.address, &PRICE, &PERIOD);
        let sub_id = client.subscribe(&subscriber, &plan_id);
        Asset {
            env,
            client,
            token,
            issuer,
            merchant,
            subscriber,
            sub_id,
        }
    }

    use soroban_sdk::testutils::Ledger as _;

    #[test]
    fn frozen_subscriber_cannot_be_charged_and_state_stays_intact() {
        let env = Env::default();
        let a = subscribed(&env);
        a.issuer.set_authorized(&a.subscriber, &false);
        assert!(!a.issuer.authorized(&a.subscriber));
        advance(a.env, PERIOD);
        let before = a.state();

        assert_eq!(
            a.client.try_charge(&a.sub_id),
            Err(Ok(Error::PaymentFailed))
        );

        // Balances, allowance, schedule, charge count and counters are unchanged.
        assert_eq!(a.state(), before);
        let sub = &before.3;
        assert_eq!(sub.status, SubscriptionStatus::Active);
        assert_eq!(sub.charges, 1);
        assert_eq!(sub.next_charge, START + PERIOD);
        // Still due: nothing was consumed by the failed attempt.
        assert!(a.client.is_due(&a.sub_id));
    }

    #[test]
    fn restoring_authorization_lets_the_next_charge_succeed() {
        let env = Env::default();
        let a = subscribed(&env);
        a.issuer.set_authorized(&a.subscriber, &false);
        advance(a.env, PERIOD);
        assert_eq!(
            a.client.try_charge(&a.sub_id),
            Err(Ok(Error::PaymentFailed))
        );

        a.issuer.set_authorized(&a.subscriber, &true);
        a.client.charge(&a.sub_id);

        let sub = a.client.get_subscription(&a.sub_id);
        assert_eq!(sub.charges, 2);
        assert_eq!(sub.next_charge, START + 2 * PERIOD);
        assert_eq!(a.token.balance(&a.subscriber), 8 * PRICE);
        assert_eq!(a.token.balance(&a.merchant), 2 * PRICE);
    }

    #[test]
    fn a_frozen_merchant_cannot_receive_and_the_charge_fails_cleanly() {
        let env = Env::default();
        let a = subscribed(&env);
        a.issuer.set_authorized(&a.merchant, &false);
        advance(a.env, PERIOD);
        let before = a.state();

        assert_eq!(
            a.client.try_charge(&a.sub_id),
            Err(Ok(Error::PaymentFailed))
        );
        assert_eq!(a.state(), before);
    }

    #[test]
    fn clawback_between_periods_makes_the_next_charge_fail_cleanly() {
        let env = Env::default();
        let a = subscribed(&env);
        // The issuer claws back the subscriber's whole remaining balance.
        let remaining = a.token.balance(&a.subscriber);
        assert_eq!(remaining, 9 * PRICE);
        a.issuer.clawback(&a.subscriber, &remaining);
        assert_eq!(a.token.balance(&a.subscriber), 0);

        advance(a.env, PERIOD);
        let before = a.state();
        assert_eq!(
            a.client.try_charge(&a.sub_id),
            Err(Ok(Error::PaymentFailed))
        );

        // The schedule is not corrupted: same next date and count, still due,
        // and the allowance was not consumed.
        assert_eq!(a.state(), before);
        let sub = a.client.get_subscription(&a.sub_id);
        assert_eq!(sub.status, SubscriptionStatus::Active);
        assert_eq!(sub.charges, 1);
        assert_eq!(sub.next_charge, START + PERIOD);
        assert!(a.client.is_due(&a.sub_id));
        assert_eq!(
            a.token.balance(&a.merchant),
            PRICE,
            "only the first payment arrived"
        );
    }

    #[test]
    fn after_a_clawback_a_top_up_lets_charging_resume_on_the_same_schedule() {
        let env = Env::default();
        let a = subscribed(&env);
        a.issuer
            .clawback(&a.subscriber, &a.token.balance(&a.subscriber));
        advance(a.env, PERIOD);
        assert_eq!(
            a.client.try_charge(&a.sub_id),
            Err(Ok(Error::PaymentFailed))
        );

        a.issuer.mint(&a.subscriber, &PRICE);
        a.client.charge(&a.sub_id);
        let sub = a.client.get_subscription(&a.sub_id);
        assert_eq!(sub.charges, 2);
        assert_eq!(sub.next_charge, START + 2 * PERIOD);
    }

    #[test]
    fn a_partial_clawback_that_leaves_less_than_one_period_also_fails_cleanly() {
        let env = Env::default();
        let a = subscribed(&env);
        a.issuer.clawback(
            &a.subscriber,
            &(a.token.balance(&a.subscriber) - (PRICE - 1)),
        );
        advance(a.env, PERIOD);
        let before = a.state();
        assert_eq!(
            a.client.try_charge(&a.sub_id),
            Err(Ok(Error::PaymentFailed))
        );
        assert_eq!(a.state(), before);
        assert_eq!(a.token.balance(&a.subscriber), PRICE - 1);
    }
}

// ------------------------------------------------------- shortest schedule

/// #141: the shortest allowed period, charged back to back. `subscribe` pays
/// the first period with a direct transfer the subscriber signs, so it does
/// not use the allowance: an allowance of 24 periods covers exactly 24
/// charges, and the 25th finds it exhausted.
#[test]
fn hourly_plan_can_be_charged_24_times_in_a_row() {
    let env = Env::default();
    let c = setup(&env);
    allow_test_token(&c);
    // Plenty of balance, so the 25th charge fails on allowance, not funds.
    c.token_admin.mint(&c.subscriber, &(PRICE * 40));
    c.token
        .approve(&c.subscriber, &c.contract_id, &(PRICE * 24), &APPROVE_UNTIL);
    let plan_id = c
        .client
        .create_plan(&c.merchant, &c.token.address, &PRICE, &MIN_PERIOD_SECS);
    let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

    let start = c.client.get_subscription(&sub_id);
    assert_eq!(start.charges, 1);
    assert_eq!(
        c.token.allowance(&c.subscriber, &c.contract_id),
        PRICE * 24,
        "subscribing does not draw on the allowance"
    );
    assert_eq!(start.next_charge, START + MIN_PERIOD_SECS);

    for n in 1..=24u32 {
        advance(&env, MIN_PERIOD_SECS);
        let before = c.client.get_subscription(&sub_id);
        assert_eq!(
            env.ledger().timestamp(),
            before.next_charge,
            "charge {n} is exactly on time"
        );
        c.client.charge(&sub_id);
        let after = c.client.get_subscription(&sub_id);
        // Exactly one period later and one more charge: no drift, no skips.
        assert_eq!(
            after.next_charge,
            before.next_charge + MIN_PERIOD_SECS,
            "charge {n}"
        );
        assert_eq!(after.charges, before.charges + 1, "charge {n}");
        assert_eq!(
            after.next_charge,
            START + u64::from(n + 1) * MIN_PERIOD_SECS
        );
        // Charging again within the same hour is refused.
        assert_eq!(
            c.client.try_charge(&sub_id),
            Err(Ok(Error::NotDue)),
            "charge {n}"
        );
    }
    // The subscription's first payment plus 24 charges.
    assert_eq!(c.token.balance(&c.merchant), PRICE * 25);
    assert_eq!(c.token.allowance(&c.subscriber, &c.contract_id), 0);

    // The 25th charge: due, funded, but the allowance is used up.
    advance(&env, MIN_PERIOD_SECS);
    let before = c.client.get_subscription(&sub_id);
    let balance = c.token.balance(&c.subscriber);
    assert_eq!(c.client.try_charge(&sub_id), Err(Ok(Error::PaymentFailed)));
    assert_eq!(c.client.get_subscription(&sub_id), before);
    assert_eq!(before.charges, 25);
    assert_eq!(c.token.balance(&c.subscriber), balance);
    assert!(
        balance >= PRICE,
        "the failure is the allowance, not the balance"
    );
}

// ------------------------------------------------------- storage key layout

/// #145: plans and subscriptions both count from 1, so plan 1 and
/// subscription 1 share a number. They never share a storage key:
///
/// - `DataKey::Plan(id)` holds a `Plan`, in persistent storage;
/// - `DataKey::Sub(id)` holds a `Subscription`, in persistent storage;
/// - `DataKey::PlanCount` and `DataKey::SubCount` are separate instance counters;
/// - `DataKey::ActiveSubs(plan_id)` counts a plan's active subscribers.
///
/// Each is a different enum variant, so the encoded keys differ even when the
/// numbers match. These tests pin that: if two variants were ever merged, or
/// one id space reused for both, a plan would overwrite a subscription.
mod storage_keys {
    extern crate std;

    use soroban_sdk::{testutils::Address as _, Address, Env};
    use std::vec::Vec as StdVec;

    use super::{advance, allow_test_token, setup, APPROVE_UNTIL, PERIOD, PRICE};
    use crate::{types::DataKey, Plan, Subscription, SubscriptionStatus};

    #[test]
    fn plan_and_subscription_with_the_same_id_live_under_different_keys() {
        let env = Env::default();
        let c = setup(&env);
        allow_test_token(&c);
        let plan_id = c
            .client
            .create_plan(&c.merchant, &c.token.address, &PRICE, &PERIOD);
        let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
        assert_eq!((plan_id, sub_id), (1, 1), "the ids collide numerically");

        env.as_contract(&c.contract_id, || {
            let plan: Plan = env.storage().persistent().get(&DataKey::Plan(1)).unwrap();
            let sub: Subscription = env.storage().persistent().get(&DataKey::Sub(1)).unwrap();
            assert_eq!(plan.merchant, c.merchant);
            assert_eq!(sub.subscriber, c.subscriber);
            assert_eq!(sub.plan_id, 1);
            // Counters are their own keys too.
            assert_eq!(
                env.storage().instance().get::<_, u64>(&DataKey::PlanCount),
                Some(1)
            );
            assert_eq!(
                env.storage().instance().get::<_, u64>(&DataKey::SubCount),
                Some(1)
            );
        });
    }

    #[test]
    fn interleaved_creation_cancellation_and_deactivation_never_touch_another_record() {
        let env = Env::default();
        let c = setup(&env);
        allow_test_token(&c);

        let merchants: StdVec<Address> = (0..3).map(|_| Address::generate(&env)).collect();
        let subscribers: StdVec<Address> = (0..3)
            .map(|_| {
                let s = Address::generate(&env);
                c.token_admin.mint(&s, &(PRICE * 20));
                c.token
                    .approve(&s, &c.contract_id, &(PRICE * 20), &APPROVE_UNTIL);
                s
            })
            .collect();

        // Interleave: plan, sub, plan, sub, ... so the counters move in step
        // and every plan id also exists as a subscription id.
        let mut plans: StdVec<(u64, Plan)> = StdVec::new();
        let mut subs: StdVec<(u64, Subscription)> = StdVec::new();
        for (i, merchant) in merchants.iter().enumerate() {
            let amount = PRICE * (i as i128 + 1);
            let period = PERIOD + i as u64;
            let plan_id = c
                .client
                .create_plan(merchant, &c.token.address, &amount, &period);
            plans.push((plan_id, c.client.get_plan(&plan_id)));
            for (j, subscriber) in subscribers.iter().enumerate().take(i + 1) {
                let sub_id = c.client.subscribe(subscriber, &plan_id);
                subs.push((sub_id, c.client.get_subscription(&sub_id)));
                assert_eq!(subs.last().unwrap().1.subscriber, subscribers[j]);
            }
        }
        assert_eq!(c.client.plan_count(), 3);
        assert_eq!(c.client.subscription_count(), 6);

        // Every id reads back its own record.
        let check = |plans: &[(u64, Plan)], subs: &[(u64, Subscription)]| {
            for (id, plan) in plans {
                assert_eq!(&c.client.get_plan(id), plan, "plan {id}");
            }
            for (id, sub) in subs {
                assert_eq!(&c.client.get_subscription(id), sub, "subscription {id}");
            }
        };
        check(&plans, &subs);

        // Cancel subscription 1: plan 1 is untouched, as is every other record.
        c.client.cancel(&1);
        subs[0].1.status = SubscriptionStatus::Cancelled;
        check(&plans, &subs);

        // Deactivate plan 2: only the plan record changes. Its subscriptions
        // (2 and 3) and the subscription numbered 2 keep their own records.
        c.client.deactivate_plan(&2);
        plans[1].1.active = false;
        check(&plans, &subs);

        // A new plan (id 4) and a new subscription to it (id 7) do not disturb
        // subscription 4 or anything else.
        let new_plan = c
            .client
            .create_plan(&merchants[0], &c.token.address, &PRICE, &PERIOD);
        assert_eq!(new_plan, 4);
        plans.push((new_plan, c.client.get_plan(&new_plan)));
        let new_sub = c.client.subscribe(&subscribers[2], &new_plan);
        assert_eq!(new_sub, 7);
        subs.push((new_sub, c.client.get_subscription(&new_sub)));
        check(&plans, &subs);

        // A charge on subscription 4 changes only subscription 4.
        advance(&env, PERIOD + 10);
        c.client.charge(&4);
        let idx = subs.iter().position(|(id, _)| *id == 4).unwrap();
        subs[idx].1 = c.client.get_subscription(&4);
        assert_eq!(subs[idx].1.charges, 2);
        check(&plans, &subs);
    }
}

// ------------------------------------------------------- schedule properties

mod schedule {
    use proptest::prelude::*;
    use soroban_sdk::{testutils::Ledger as _, Env};

    use super::{advance, allow_test_token, new_plan, setup, APPROVE_UNTIL, PERIOD, PRICE};
    use crate::{next_charge_after, Error, MIN_PERIOD_SECS};

    /// Periods from the minimum up to about 100 years.
    fn period() -> impl Strategy<Value = u64> {
        MIN_PERIOD_SECS..=100 * 365 * 24 * 3_600
    }

    proptest! {
        // Pure schedule math is cheap, so it runs the full PROPTEST_CASES
        // (256 by default; CI raises it).

        /// Whenever a charge is due, the next date is strictly later than
        /// both the old date and now, keeps the cadence when it can, and is
        /// never more than one period away.
        #[test]
        fn prop_next_charge_advances_strictly(
            next_charge in any::<u64>(),
            late_by in any::<u64>(),
            period in period(),
        ) {
            let now = next_charge.saturating_add(late_by);
            match next_charge_after(next_charge, now, period) {
                Some(next) => {
                    prop_assert!(next > next_charge);
                    prop_assert!(next > now);
                    prop_assert!(next - now <= period);
                    if let Some(on_cadence) = next_charge.checked_add(period) {
                        if on_cadence > now {
                            prop_assert_eq!(next, on_cadence);
                        }
                    }
                }
                // Only when even `now + period` does not fit in a u64.
                None => prop_assert!(now.checked_add(period).is_none()),
            }
        }

        /// Near the top of the u64 range the result is either exact or None:
        /// it never wraps around to a small value.
        #[test]
        fn prop_next_charge_never_wraps(
            from_top in 0..(2 * 100 * 365 * 24 * 3_600u64),
            late_by in 0..(2 * 100 * 365 * 24 * 3_600u64),
            period in period(),
        ) {
            let next_charge = u64::MAX - from_top;
            let now = next_charge.saturating_add(late_by);
            if let Some(next) = next_charge_after(next_charge, now, period) {
                prop_assert!(next > next_charge);
                prop_assert!(u128::from(next) <= u128::from(now) + u128::from(period));
            }
        }
    }

    proptest! {
        // Each case runs the contract in a fresh Env, so keep the count low.
        // PROPTEST_CASES overrides it, which is why CI only raises it for the
        // `prop_next` tests.
        #![proptest_config(ProptestConfig::with_cases(32))]

        /// Charging a subscription at random times only ever moves
        /// `next_charge` forward, once per successful charge.
        #[test]
        fn prop_contract_schedule_is_monotonic(
            period in MIN_PERIOD_SECS..=PERIOD,
            delays in prop::collection::vec(0..(3 * PERIOD), 1..8),
        ) {
            let env = Env::default();
            let c = setup(&env);
            allow_test_token(&c);
            let plan_id = c.client.create_plan(&c.merchant, &c.token.address, &PRICE, &period);
            let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
            let mut last = c.client.get_subscription(&sub_id);
            for delay in delays {
                advance(&env, delay);
                let now = env.ledger().timestamp();
                let result = c.client.try_charge(&sub_id);
                let sub = c.client.get_subscription(&sub_id);
                if now >= last.next_charge {
                    prop_assert_eq!(result, Ok(Ok(())));
                    prop_assert!(sub.next_charge > last.next_charge);
                    prop_assert!(sub.next_charge > now);
                    prop_assert_eq!(sub.charges, last.charges + 1);
                } else {
                    prop_assert_eq!(result, Err(Ok(Error::NotDue)));
                    prop_assert_eq!(&sub, &last);
                }
                last = sub;
            }
        }
    }

    #[test]
    fn next_charge_after_edges() {
        // On time and late by less than a period keep the cadence.
        assert_eq!(next_charge_after(100, 100, 10), Some(110));
        assert_eq!(next_charge_after(100, 109, 10), Some(110));
        // Exactly one period late resets to now + period.
        assert_eq!(next_charge_after(100, 110, 10), Some(120));
        // Cadence overflows but now + period fits.
        assert_eq!(
            next_charge_after(u64::MAX - 5, u64::MAX - 20, 10),
            Some(u64::MAX - 10)
        );
        // Nothing fits.
        assert_eq!(next_charge_after(u64::MAX, u64::MAX, 10), None);
        assert_eq!(next_charge_after(u64::MAX - 5, u64::MAX - 5, 10), None);
    }

    #[test]
    fn subscribe_refuses_a_first_charge_date_past_u64_max() {
        let env = Env::default();
        let c = setup(&env);
        let plan_id = new_plan(&c);
        env.ledger().set_timestamp(u64::MAX - PERIOD + 1);

        assert_eq!(
            c.client.try_subscribe(&c.subscriber, &plan_id),
            Err(Ok(Error::ScheduleOverflow))
        );
        assert_eq!(c.token.balance(&c.subscriber), PRICE * 10);
        assert_eq!(c.client.subscription_count(), 0);
    }

    #[test]
    fn combined_subscription_refuses_an_overflowing_schedule_before_approval() {
        let env = Env::default();
        let c = setup(&env);
        let plan_id = new_plan(&c);
        let allowance_before = c.token.allowance(&c.subscriber, &c.contract_id);
        env.ledger().set_timestamp(u64::MAX - PERIOD + 1);

        assert_eq!(
            c.client
                .try_subscribe_with_approval(&c.subscriber, &plan_id, &PRICE, &APPROVE_UNTIL,),
            Err(Ok(Error::ScheduleOverflow))
        );
        assert_eq!(
            c.token.allowance(&c.subscriber, &c.contract_id),
            allowance_before
        );
        assert_eq!(c.client.subscription_count(), 0);
    }

    #[test]
    fn subscribe_refuses_a_trial_ending_past_u64_max() {
        let env = Env::default();
        let c = setup(&env);
        let plan_id = new_plan(&c);
        c.client.set_trial_period(&plan_id, &u64::MAX);

        assert_eq!(
            c.client.try_subscribe(&c.subscriber, &plan_id),
            Err(Ok(Error::ScheduleOverflow))
        );
        assert_eq!(c.client.subscription_count(), 0);
    }

    #[test]
    fn charge_at_the_end_of_time_fails_without_moving_funds() {
        let env = Env::default();
        let c = setup(&env);
        let plan_id = new_plan(&c);
        // The last moment a subscription can start: next_charge == u64::MAX.
        env.ledger().set_timestamp(u64::MAX - PERIOD);
        let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
        assert_eq!(c.client.get_subscription(&sub_id).next_charge, u64::MAX);

        env.ledger().set_timestamp(u64::MAX);
        let before = c.token.balance(&c.subscriber);
        // Before this fix the schedule saturated at u64::MAX and the same
        // subscription could be charged again and again at this timestamp.
        assert_eq!(
            c.client.try_charge(&sub_id),
            Err(Ok(Error::ScheduleOverflow))
        );
        assert_eq!(c.token.balance(&c.subscriber), before);
        let sub = c.client.get_subscription(&sub_id);
        assert_eq!(sub.charges, 1);
        assert_eq!(sub.next_charge, u64::MAX);
    }
}

mod pagination_properties {
    use proptest::prelude::*;
    use soroban_sdk::Env;

    use super::{allow_test_token, new_plan, setup};

    proptest! {
        #![proptest_config(ProptestConfig::with_cases(32))]

        /// Both list entrypoints remain safe and bounded for arbitrary offsets
        /// and limits, including explicit values at the u32 boundaries.
        #[test]
        fn prop_list_pages_handle_arbitrary_start_and_limit(start in any::<u32>(), limit in any::<u32>()) {
            let env = Env::default();
            let c = setup(&env);
            allow_test_token(&c);

            let plan_1 = new_plan(&c);
            let plan_2 = new_plan(&c);
            let plan_3 = new_plan(&c);
            c.client.subscribe(&c.subscriber, &plan_1);
            c.client.subscribe(&c.subscriber, &plan_2);
            c.client.subscribe(&c.subscriber, &plan_3);

            let plan_ids = [plan_1, plan_2, plan_3];
            let subscription_ids = [1_u64, 2, 3];
            let cases = [
                (start, limit),
                (0, 0),
                (1, 1),
                (3, u32::MAX),
                (u32::MAX - 1, u32::MAX),
                (u32::MAX, u32::MAX),
            ];

            for (start, limit) in cases {
                let start_wide = u64::from(start);
                let end_wide = start_wide.saturating_add(u64::from(limit));
                let mut expected_plans = soroban_sdk::Vec::new(&env);
                for (index, id) in plan_ids.iter().enumerate() {
                    let index = index as u64;
                    if index >= start_wide && index < end_wide {
                        expected_plans.push_back(*id);
                    }
                }
                let plans = c.client.list_plans(&c.merchant, &start, &limit);
                prop_assert!(plans.len() <= limit);
                prop_assert!(u64::from(plans.len()) <= 3_u64.saturating_sub(start_wide));
                prop_assert_eq!(plans, expected_plans);

                let mut expected_subscriptions = soroban_sdk::Vec::new(&env);
                for (index, id) in subscription_ids.iter().enumerate() {
                    let index = index as u64;
                    if index >= start_wide && index < end_wide {
                        expected_subscriptions.push_back(*id);
                    }
                }
                let subscriptions = c.client.list_subscriptions(&c.subscriber, &start, &limit);
                prop_assert!(subscriptions.len() <= limit);
                prop_assert!(u64::from(subscriptions.len()) <= 3_u64.saturating_sub(start_wide));
                prop_assert_eq!(subscriptions, expected_subscriptions);
            }
        }
    }
}

// ------------------------------------------------------------- resource usage

/// Measures CPU instructions and memory for `subscribe`, `charge` and
/// `cancel`, with a small amount of existing state and with 100 existing
/// subscriptions on the plan, as a baseline and an early warning if the
/// contract becomes noticeably more expensive as state grows.
///
/// **The ceilings asserted below are placeholders, not real measurements.**
/// This environment does not run `cargo test`, so the actual instruction and
/// memory counts for this SDK/contract version have never been observed
/// here. Run
/// `cargo test --package subscription-manager resource_usage -- --nocapture`
/// once, read the printed values, and replace every `UNVERIFIED_CEILING_*`
/// constant below with the real measured value plus headroom. The
/// `docs/RESOURCE_USAGE.md` table this issue also added must be filled in
/// from that same run; its cells currently say so explicitly instead of
/// carrying invented numbers.
mod resource_usage {
    extern crate std;

    use soroban_sdk::{testutils::Address as _, Address, Env};

    use super::{new_plan, setup, PERIOD, PRICE};

    // PLACEHOLDER: unverified. See the module doc comment above.
    const UNVERIFIED_CEILING_INSTRUCTIONS: i64 = 50_000_000;
    const UNVERIFIED_CEILING_MEM_BYTES: i64 = 10_000_000;

    struct Usage {
        instructions: i64,
        mem_bytes: i64,
    }

    fn measure(env: &Env, f: impl FnOnce()) -> Usage {
        f();
        let resources = env.cost_estimate().resources();
        Usage {
            instructions: resources.instructions,
            mem_bytes: resources.mem_bytes,
        }
    }

    fn assert_within_ceiling(label: &str, usage: &Usage) {
        // Printed so a real `cargo test -- --nocapture` run surfaces the
        // numbers that belong in docs/RESOURCE_USAGE.md and in the
        // UNVERIFIED_CEILING_* constants above.
        std::println!(
            "{label}: {} instructions, {} mem_bytes",
            usage.instructions,
            usage.mem_bytes
        );
        assert!(
            usage.instructions < UNVERIFIED_CEILING_INSTRUCTIONS,
            "{label}: {} instructions exceeds the placeholder ceiling of {}",
            usage.instructions,
            UNVERIFIED_CEILING_INSTRUCTIONS
        );
        assert!(
            usage.mem_bytes < UNVERIFIED_CEILING_MEM_BYTES,
            "{label}: {} mem_bytes exceeds the placeholder ceiling of {}",
            usage.mem_bytes,
            UNVERIFIED_CEILING_MEM_BYTES
        );
    }

    /// Creates `count` additional active subscriptions on `plan_id`, each for
    /// a distinct, funded and approved subscriber.
    fn fill_subscriptions(c: &super::Ctx<'_>, plan_id: u64, count: u32) {
        let live_until = c.env.ledger().sequence().saturating_add(6_000_000);
        for _ in 0..count {
            let subscriber = Address::generate(c.env);
            c.token_admin.mint(&subscriber, &(PRICE * 2));
            c.token
                .approve(&subscriber, &c.contract_id, &(PRICE * 2), &live_until);
            c.client.subscribe(&subscriber, &plan_id);
        }
    }

    #[test]
    fn subscribe_resource_usage_small_state() {
        let env = Env::default();
        let c = setup(&env);
        let plan_id = new_plan(&c);
        let other = Address::generate(c.env);
        c.token_admin.mint(&other, &(PRICE * 2));

        let usage = measure(&env, || {
            c.client.subscribe(&other, &plan_id);
        });
        assert_within_ceiling("subscribe (small state)", &usage);
    }

    #[test]
    fn subscribe_resource_usage_with_100_existing_subscriptions() {
        let env = Env::default();
        let c = setup(&env);
        let plan_id = new_plan(&c);
        fill_subscriptions(&c, plan_id, 100);

        let other = Address::generate(c.env);
        c.token_admin.mint(&other, &(PRICE * 2));

        let usage = measure(&env, || {
            c.client.subscribe(&other, &plan_id);
        });
        assert_within_ceiling("subscribe (100 existing subscriptions)", &usage);
    }

    #[test]
    fn charge_resource_usage_small_state() {
        let env = Env::default();
        let c = setup(&env);
        let plan_id = new_plan(&c);
        let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
        super::advance(c.env, PERIOD);

        let usage = measure(&env, || {
            c.client.charge(&sub_id);
        });
        assert_within_ceiling("charge (small state)", &usage);
    }

    #[test]
    fn charge_resource_usage_with_100_existing_subscriptions() {
        let env = Env::default();
        let c = setup(&env);
        let plan_id = new_plan(&c);
        fill_subscriptions(&c, plan_id, 100);
        let sub_id = c.client.subscribe(&c.subscriber, &plan_id);
        super::advance(c.env, PERIOD);

        let usage = measure(&env, || {
            c.client.charge(&sub_id);
        });
        assert_within_ceiling("charge (100 existing subscriptions)", &usage);
    }

    #[test]
    fn cancel_resource_usage_small_state() {
        let env = Env::default();
        let c = setup(&env);
        let plan_id = new_plan(&c);
        let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

        let usage = measure(&env, || {
            c.client.cancel(&sub_id);
        });
        assert_within_ceiling("cancel (small state)", &usage);
    }

    #[test]
    fn cancel_resource_usage_with_100_existing_subscriptions() {
        let env = Env::default();
        let c = setup(&env);
        let plan_id = new_plan(&c);
        fill_subscriptions(&c, plan_id, 100);
        let sub_id = c.client.subscribe(&c.subscriber, &plan_id);

        let usage = measure(&env, || {
            c.client.cancel(&sub_id);
        });
        assert_within_ceiling("cancel (100 existing subscriptions)", &usage);
    }
}

// ------------------------------------------------------- sequence properties

/// #144: random sequences of subscribe, charge, cancel and time advances for
/// several users keep every invariant after every step. Complements
/// `schedule::prop_contract_schedule_is_monotonic`, which drives one
/// subscription with charges only.
mod sequences {
    extern crate std;

    use proptest::prelude::*;
    use soroban_sdk::{testutils::Address as _, Address, Env, Vec as SorobanVec};
    use std::{format, vec, vec::Vec as StdVec};

    use super::{advance, allow_test_token, setup, Ctx, APPROVE_UNTIL, PERIOD, PRICE};
    use crate::{Subscription, SubscriptionStatus, MIN_PERIOD_SECS};

    const USERS: usize = 3;
    const PLANS: usize = 2;
    const MERCHANTS: usize = 4;
    /// What each subscriber is minted. Allowances are drawn below this, so
    /// some charges fail for lack of allowance and others for lack of funds.
    const MINTED: i128 = 6 * PRICE;

    #[derive(Clone, Debug)]
    enum Op {
        Subscribe {
            user: usize,
            plan: usize,
        },
        /// Charge the n-th subscription created so far (modulo the count).
        Charge(usize),
        Cancel(usize),
        Advance(u64),
        NominateMerchant {
            plan: usize,
            merchant: usize,
        },
        AcceptMerchant(usize),
        Pause,
        Unpause,
        DeactivatePlan(usize),
        CancelMany {
            user: usize,
            selection: usize,
            mode: usize,
        },
    }

    fn op() -> impl Strategy<Value = Op> {
        prop_oneof![
            3 => (0..USERS, 0..PLANS)
                .prop_map(|(user, plan)| Op::Subscribe { user, plan }),
            4 => any::<usize>().prop_map(Op::Charge),
            1 => any::<usize>().prop_map(Op::Cancel),
            3 => (0..(2 * PERIOD)).prop_map(Op::Advance),

            2 => (0..PLANS, 0..MERCHANTS)
                .prop_map(|(plan, merchant)| Op::NominateMerchant { plan, merchant }),
            2 => (0..PLANS).prop_map(Op::AcceptMerchant),
            1 => Just(Op::Pause),
            1 => Just(Op::Unpause),
            1 => (0..PLANS).prop_map(Op::DeactivatePlan),
            3 => (0..USERS, any::<usize>(), 0usize..4)
                .prop_map(|(user, selection, mode)| Op::CancelMany {
                    user,
                    selection,
                    mode,
                }),
        ]
    }

    /// Everything an operation could change, read back from the contract and
    /// the token.
    #[derive(Clone, Debug, PartialEq)]
    struct Snapshot {
        subs: StdVec<Subscription>,
        balances: StdVec<i128>,
        sub_count: u64,
        active_per_plan: StdVec<u32>,
        paused: bool,
        plan_merchants: StdVec<Address>,
        plan_active: StdVec<bool>,
        pending_merchants: StdVec<Option<Address>>,
        merchant_plans: StdVec<StdVec<u64>>,
    }

    struct World<'a> {
        c: Ctx<'a>,
        users: StdVec<Address>,
        /// Every address that can hold the token: users, merchants, contract.
        holders: StdVec<Address>,
        merchants: StdVec<Address>,
        plans: StdVec<u64>,
        plan_merchants: StdVec<Address>,
        subs: StdVec<u64>,
        supply: i128,
    }

    impl World<'_> {
        fn snapshot(&self) -> Snapshot {
            Snapshot {
                subs: self
                    .subs
                    .iter()
                    .map(|id| self.c.client.get_subscription(id))
                    .collect(),
                balances: self
                    .holders
                    .iter()
                    .map(|a| self.c.token.balance(a))
                    .collect(),
                sub_count: self.c.client.subscription_count(),
                active_per_plan: self
                    .plans
                    .iter()
                    .map(|p| self.c.client.active_subscriber_count(p))
                    .collect(),
                paused: self.c.client.is_paused(),
                plan_merchants: self
                    .plans
                    .iter()
                    .map(|p| self.c.client.get_plan(p).merchant)
                    .collect(),
                plan_active: self
                    .plans
                    .iter()
                    .map(|p| self.c.client.get_plan(p).active)
                    .collect(),
                pending_merchants: self
                    .plans
                    .iter()
                    .map(|p| self.c.client.get_pending_merchant(p))
                    .collect(),
                merchant_plans: self
                    .merchants
                    .iter()
                    .map(|merchant| {
                        self.c
                            .client
                            .list_plans(merchant, &0, &100)
                            .iter()
                            .collect()
                    })
                    .collect(),
            }
        }
    }

    fn world<'a>(env: &'a Env, periods: [u64; PLANS], allowances: [i128; USERS]) -> World<'a> {
        let c = setup(env);
        allow_test_token(&c);
        // `setup` funds its own subscriber; that account is a holder too.
        let mut holders = vec![c.subscriber.clone(), c.contract_id.clone()];
        let mut users = StdVec::new();
        for allowance in allowances {
            let user = Address::generate(env);
            c.token_admin.mint(&user, &MINTED);
            c.token
                .approve(&user, &c.contract_id, &allowance, &APPROVE_UNTIL);
            holders.push(user.clone());
            users.push(user);
        }
        // Create all possible merchants and include them in balance tracking.
        let mut merchants = StdVec::new();
        for _ in 0..MERCHANTS {
            let merchant = Address::generate(env);
            holders.push(merchant.clone());
            merchants.push(merchant);
        }
        let mut plans = StdVec::new();
        let mut plan_merchants = StdVec::new();
        for (i, period) in periods.into_iter().enumerate() {
            let merchant = merchants[i].clone();
            // Different prices per plan, so a mix-up between plans shows up in balances.
            let amount = PRICE * (i as i128 + 1);
            let plan_id = c
                .client
                .create_plan(&merchant, &c.token.address, &amount, &period);
            plans.push(plan_id);
            plan_merchants.push(merchant);
        }
        let supply = holders.iter().map(|a| c.token.balance(a)).sum();
        World {
            c,
            users,
            holders,
            merchants,
            plans,
            plan_merchants,
            subs: StdVec::new(),
            supply,
        }
    }

    proptest! {
        // Each case runs a fresh Env with up to 24 contract calls; keep the
        // count low so CI stays fast. PROPTEST_CASES overrides it.
        #![proptest_config(ProptestConfig::with_cases(32))]

        #[test]
        fn prop_random_sequences_keep_invariants(
            periods in [MIN_PERIOD_SECS..=PERIOD, MIN_PERIOD_SECS..=PERIOD],
            allowances in [0..=MINTED + PRICE, 0..=MINTED + PRICE, 0..=MINTED + PRICE],
            ops in prop::collection::vec(op(), 1..24),
        ) {
            let env = Env::default();
            let mut w = world(&env, periods, allowances);
            for (step, operation) in ops.iter().cloned().enumerate() {
                let before = w.snapshot();
                // Remember which subscription is being charged so we can verify
                // the exact merchant that received the payment.
                let charged_subscription = match &operation {
                    Op::Charge(n) if !w.subs.is_empty() => {
                        let index = *n % w.subs.len();
                        Some(index)
                    }
                    _ => None,
                };
                let ok = match &operation {
                    Op::Subscribe { user, plan } => {
                        match w.c.client.try_subscribe(&w.users[*user], &w.plans[*plan]) {
                            Ok(Ok(id)) => {
                                prop_assert!(
                                    !w.subs.contains(&id),
                                    "step {step}: subscription ID was reused; ops: {ops:?}"
                                );
                                w.subs.push(id);
                                true
                            }
                            _ => false,
                        }
                    }
                    Op::Charge(n) => {
                        if w.subs.is_empty() {
                            false
                        } else {
                            let id = w.subs[*n % w.subs.len()];
                            matches!(w.c.client.try_charge(&id), Ok(Ok(())))
                        }
                    }
                    Op::Cancel(n) => {
                        if w.subs.is_empty() {
                            false
                        } else {
                            let id = w.subs[*n % w.subs.len()];
                            matches!(w.c.client.try_cancel(&id), Ok(Ok(())))
                        }
                    }
                    Op::Advance(secs) => {
                        advance(&env, *secs);
                        true
                    }
                    Op::NominateMerchant { plan, merchant } => {
                        let plan_id = w.plans[*plan];
                        let new_merchant = &w.merchants[*merchant];
                        matches!(
                            w.c.client.try_nominate_merchant(&plan_id, new_merchant),
                            Ok(Ok(()))
                        )
                    }
                    Op::AcceptMerchant(plan) => {
                        let plan_id = w.plans[*plan];
                        let result = matches!(
                            w.c.client.try_accept_merchant(&plan_id),
                            Ok(Ok(()))
                        );
                        if result {
                            if let Some(new_merchant) = before.pending_merchants[*plan].clone() {
                                w.plan_merchants[*plan] = new_merchant;
                            }
                        }
                        result
                    }
                    Op::Pause => {
                        matches!(w.c.client.try_pause(), Ok(Ok(())))
                    }
                    Op::Unpause => {
                        matches!(w.c.client.try_unpause(), Ok(Ok(())))
                    }
                    Op::DeactivatePlan(plan) => {
                        let plan_id = w.plans[*plan];
                        matches!(
                            w.c.client.try_deactivate_plan(&plan_id),
                            Ok(Ok(()))
                        )
                    }
                    Op::CancelMany {user, selection, mode} => {
                        let subscriber = &w.users[*user];
                        let mut ids = SorobanVec::new(&env);
                        // Collect active subscriptions belonging to the selected subscriber.
                        let active_ids: StdVec<u64> = before
                            .subs
                            .iter()
                            .enumerate()
                            .filter_map(|(index, sub)| {
                                if sub.subscriber == *subscriber
                                    && sub.status == SubscriptionStatus::Active
                                {
                                    Some(w.subs[index])
                                } else {
                                    None
                                }
                            })
                            .collect();
                        match mode {
                            // Mode 0: valid batch (possibly empty).
                            0 => {
                                for (index, id) in active_ids.iter().enumerate() {
                                    if (index + *selection) % 2 == 0 {
                                        ids.push_back(*id);
                                    }
                                }
                            }
                            // Mode 1: valid ID followed by an unknown subscription ID.
                            1 => {
                                if let Some(id) = active_ids.first() {
                                    ids.push_back(*id);
                                }
                                ids.push_back(u64::MAX);
                            }
                            // Mode 2: valid ID followed by a duplicate subscription ID.
                            2 => {
                                if active_ids.len() >= 2 {
                                    ids.push_back(active_ids[0]);
                                    ids.push_back(active_ids[1]);
                                    ids.push_back(active_ids[1]);
                                } else if let Some(id) = active_ids.first() {
                                    ids.push_back(*id);
                                    ids.push_back(*id);
                                }
                            }
                            // Mode 3: valid ID followed by a foreign subscriber's ID.
                            _ => {
                                if let Some(id) = active_ids.first() {
                                    ids.push_back(*id);
                                }

                                let foreign_id = before
                                    .subs
                                    .iter()
                                    .enumerate()
                                    .find(|(_, sub)| {
                                        sub.subscriber != *subscriber
                                            && sub.status == SubscriptionStatus::Active
                                    })
                                    .map(|(index, _)| w.subs[index]);

                                if let Some(id) = foreign_id {
                                    ids.push_back(id);
                                }
                            }
                        }
                        matches!(
                            w.c.client.try_cancel_many(subscriber, &ids),
                            Ok(Ok(()))
                        )
                    }
                };
                let after = w.snapshot();
                // Include the complete operation sequence in assertion failures.
                let context = format!("step {step}, operation: {operation:?}, sequence: {ops:?}");
                // Token supply is conserved and nobody goes negative.
                let total: i128 = after.balances.iter().sum();
                prop_assert_eq!(total, w.supply, "{}: token supply changed", context);
                prop_assert!(
                    after.balances.iter().all(|balance| *balance >= 0),
                    "{}: negative token balance",
                    context
                );
                // Schedules and charge counts never move backwards.
                for (old, new) in before.subs.iter().zip(after.subs.iter()) {
                    prop_assert!(
                        new.next_charge >= old.next_charge,
                        "{}: next_charge moved backwards",
                        context
                    );
                    prop_assert!(
                        new.charges >= old.charges,
                        "{}: charge count moved backwards",
                        context
                    );
                    prop_assert_eq!(
                        &new.subscriber,
                        &old.subscriber,
                        "{}: subscription subscriber changed",
                        context
                    );
                    prop_assert_eq!(
                        new.plan_id,
                        old.plan_id,
                        "{}: subscription plan changed",
                        context
                    );
                }
                // A failed operation must leave contract and token state unchanged.
                if !ok {
                    prop_assert_eq!(
                        &after,
                        &before,
                        "{}: failed operation changed state",
                        context
                    );
                }
                // Every plan's stored active count must equal the actual number
                // of active subscriptions belonging to that plan.
                for (plan_index, plan_id) in w.plans.iter().enumerate() {
                    let actual_count = after
                        .subs
                        .iter()
                        .filter(|sub| {
                            sub.plan_id == *plan_id
                                && sub.status == SubscriptionStatus::Active
                        })
                        .count() as u32;

                        prop_assert_eq!(
                            after.active_per_plan[plan_index],
                            actual_count,
                            "{}: active subscriber count mismatch for plan {}",
                            context,
                            plan_id
                        );
                }
                prop_assert_eq!(
                    after.sub_count,
                    w.subs.len() as u64,
                    "{}: total subscription count mismatch",
                    context
                );

                // The contract's merchant ownership must match our expected model.
                for (plan_index, expected_merchant) in w.plan_merchants.iter().enumerate() {
                    prop_assert_eq!(
                        &after.plan_merchants[plan_index],
                        expected_merchant,
                        "{}: unexpected merchant for plan {}",
                        context,
                        w.plans[plan_index]
                    );
                }
                // Every plan must appear in exactly one merchant's plan list,
                // and that list must belong to its current merchant.
                for (plan_index, plan_id) in w.plans.iter().enumerate() {
                    let occurrences = after
                        .merchant_plans
                        .iter()
                        .filter(|plans| plans.contains(plan_id))
                        .count();
                        prop_assert_eq!(
                            occurrences,
                            1,
                            "{}: plan {} must appear in exactly one merchant list",
                            context,
                            plan_id
                        );
                    let owner_index = w
                        .merchants
                        .iter()
                        .position(|merchant| merchant == &w.plan_merchants[plan_index])
                        .expect("current merchant must be in the merchant pool");
                        prop_assert!(
                            after.merchant_plans[owner_index].contains(plan_id),
                            "{}: plan {} missing from its current merchant's list",
                            context,
                            plan_id
                        );
                }
                // A successful charge must pay the plan's current merchant.
                if ok {
                    if let Some(sub_index) = charged_subscription {
                        let subscription = &before.subs[sub_index];
                        let plan_index = w
                            .plans
                            .iter()
                            .position(|plan_id| *plan_id == subscription.plan_id)
                            .expect("subscription must reference a known plan");
                            prop_assert!(
                                !before.paused,
                                "{}: charge succeeded while contract was paused",
                                context
                            );
                            prop_assert!(
                                before.plan_active[plan_index],
                                "{}: charge succeeded for an inactive plan",
                                context
                            );
                        let merchant = &before.plan_merchants[plan_index];
                        let merchant_holder_index = w
                            .holders
                            .iter()
                            .position(|holder| holder == merchant)
                            .expect("merchant must be tracked as a token holder");
                        let amount = PRICE * (plan_index as i128 + 1);
                        prop_assert_eq!(
                            after.balances[merchant_holder_index],
                            before.balances[merchant_holder_index] + amount,
                            "{}: charge did not pay the current merchant",
                            context
                        );
                        let subscriber_holder_index = w
                            .holders
                            .iter()
                            .position(|holder| holder == &subscription.subscriber)
                            .expect("subscriber must be tracked as a token holder");
                        prop_assert_eq!(
                            after.balances[subscriber_holder_index],
                            before.balances[subscriber_holder_index] - amount,
                            "{}: charge did not debit the subscriber correctly",
                            context
                        );
                    }
                }
                // Paused contracts and inactive plans must reject charges.
                if let Op::Charge(n) = &operation {
                    if !w.subs.is_empty() {
                        let sub_index = *n % w.subs.len();
                        let subscription = &before.subs[sub_index];
                        let plan_index = w
                            .plans
                            .iter()
                            .position(|plan_id| *plan_id == subscription.plan_id)
                            .expect("subscription must reference a known plan");
                        if before.paused || !before.plan_active[plan_index] {
                            prop_assert!(
                                !ok,
                                "{}: charge unexpectedly succeeded while paused or inactive",
                                context
                            );
                        }
                    }
                }
            }
        }
    }
}
