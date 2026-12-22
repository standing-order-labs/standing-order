//! Only the plan's merchant can deactivate a plan (#126).

use soroban_sdk::{
    testutils::{Address as _, Events as _, MockAuth, MockAuthInvoke},
    Address, Env, IntoVal,
};
use subscription_manager::{SubscriptionManager, SubscriptionManagerClient};

const PRICE: i128 = 10_000_000;
const PERIOD: u64 = 30 * 24 * 3_600;

struct Ctx<'a> {
    env: &'a Env,
    client: SubscriptionManagerClient<'a>,
    contract_id: Address,
    merchant: Address,
    plan: u64,
}

/// A contract with one active plan, created with every auth mocked; later
/// calls in each test mock only the authorization they name.
fn setup(env: &Env) -> Ctx<'_> {
    env.mock_all_auths();
    let token = env
        .register_stellar_asset_contract_v2(Address::generate(env))
        .address();
    let contract_id = env.register(SubscriptionManager, ());
    let client = SubscriptionManagerClient::new(env, &contract_id);
    client.init_admin(&Address::generate(env));
    client.allow_token(&token);
    let merchant = Address::generate(env);
    let plan = client.create_plan(&merchant, &token, &PRICE, &PERIOD);
    Ctx {
        env,
        client,
        contract_id,
        merchant,
        plan,
    }
}

/// Authorizes exactly `deactivate_plan(plan)` for `who`, and nothing else.
fn authorize_deactivate(c: &Ctx, who: &Address) {
    c.env.mock_auths(&[MockAuth {
        address: who,
        invoke: &MockAuthInvoke {
            contract: &c.contract_id,
            fn_name: "deactivate_plan",
            args: (c.plan,).into_val(c.env),
            sub_invokes: &[],
        },
    }]);
}

fn manager_event_count(c: &Ctx) -> usize {
    c.env
        .events()
        .all()
        .filter_by_contract(&c.contract_id)
        .events()
        .len()
}

#[test]
fn a_call_without_any_authorization_fails_and_the_plan_stays_active() {
    let env = Env::default();
    let c = setup(&env);
    let before = c.client.get_plan(&c.plan);

    env.mock_auths(&[]);
    assert!(c.client.try_deactivate_plan(&c.plan).is_err());

    assert_eq!(c.client.get_plan(&c.plan), before);
    assert!(c.client.get_plan(&c.plan).active);
}

#[test]
fn a_call_authorized_by_someone_else_fails_without_events_or_state_changes() {
    let env = Env::default();
    let c = setup(&env);
    let before = c.client.get_plan(&c.plan);
    let count_before = c.client.plan_count();

    for intruder in [Address::generate(&env), c.client.get_admin().unwrap()] {
        authorize_deactivate(&c, &intruder);
        assert!(
            c.client.try_deactivate_plan(&c.plan).is_err(),
            "only the merchant may deactivate, not {intruder:?}"
        );
        // A failed call is rolled back: it emits nothing and writes nothing.
        assert_eq!(manager_event_count(&c), 0);
        assert_eq!(c.client.get_plan(&c.plan), before);
    }
    assert_eq!(c.client.plan_count(), count_before);
}

#[test]
fn the_merchant_can_deactivate_and_the_plan_becomes_inactive() {
    let env = Env::default();
    let c = setup(&env);

    authorize_deactivate(&c, &c.merchant);
    c.client.deactivate_plan(&c.plan);
    assert_eq!(manager_event_count(&c), 1, "one PlanDeactivated event");
    assert_eq!(
        env.auths()
            .iter()
            .map(|(addr, _)| addr.clone())
            .collect::<std::vec::Vec<_>>(),
        std::vec![c.merchant.clone()],
        "the merchant's authorization was required"
    );

    let plan = c.client.get_plan(&c.plan);
    assert!(!plan.active);
    assert_eq!(plan.merchant, c.merchant);
}
