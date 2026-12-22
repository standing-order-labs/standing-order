use soroban_sdk::{Address, BytesN, Env, Vec};

use crate::{
    types::{DataKey, Plan, Subscription},
    Error,
};

const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_THRESHOLD: u32 = 15 * DAY_IN_LEDGERS;
const TTL_EXTEND_TO: u32 = 30 * DAY_IN_LEDGERS;

pub fn extend_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn next_id(env: &Env, key: &DataKey) -> Result<u64, Error> {
    let current: u64 = env.storage().instance().get(key).unwrap_or(0u64);
    let id = current.checked_add(1).ok_or(Error::IdExhausted)?;
    env.storage().instance().set(key, &id);
    Ok(id)
}

fn count(env: &Env, key: &DataKey) -> u64 {
    env.storage().instance().get(key).unwrap_or(0u64)
}

pub fn next_plan_id(env: &Env) -> Result<u64, Error> {
    next_id(env, &DataKey::PlanCount)
}

pub fn next_sub_id(env: &Env) -> Result<u64, Error> {
    next_id(env, &DataKey::SubCount)
}

pub fn plan_count(env: &Env) -> u64 {
    count(env, &DataKey::PlanCount)
}

pub fn sub_count(env: &Env) -> u64 {
    count(env, &DataKey::SubCount)
}

pub fn get_plan(env: &Env, id: u64) -> Option<Plan> {
    let key = DataKey::Plan(id);
    let plan: Option<Plan> = env.storage().persistent().get(&key);
    if plan.is_some() {
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    }
    plan
}

pub fn set_plan(env: &Env, id: u64, plan: &Plan) {
    let key = DataKey::Plan(id);
    env.storage().persistent().set(&key, plan);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

pub fn get_sub(env: &Env, id: u64) -> Option<Subscription> {
    let key = DataKey::Sub(id);
    let sub: Option<Subscription> = env.storage().persistent().get(&key);
    if sub.is_some() {
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    }
    sub
}

pub fn set_sub(env: &Env, id: u64, sub: &Subscription) {
    let key = DataKey::Sub(id);
    env.storage().persistent().set(&key, sub);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

pub fn get_admin(env: &Env) -> Option<Address> {
    env.storage().instance().get(&DataKey::Admin)
}

pub fn set_admin(env: &Env, admin: &Address) {
    env.storage().instance().set(&DataKey::Admin, admin);
}

pub fn get_pending_admin(env: &Env) -> Option<Address> {
    env.storage().instance().get(&DataKey::PendingAdmin)
}

pub fn set_pending_admin(env: &Env, admin: &Address) {
    env.storage().instance().set(&DataKey::PendingAdmin, admin);
}

pub fn clear_pending_admin(env: &Env) {
    env.storage().instance().remove(&DataKey::PendingAdmin);
}

pub fn is_paused(env: &Env) -> bool {
    env.storage()
        .instance()
        .get(&DataKey::Paused)
        .unwrap_or(false)
}

pub fn set_paused(env: &Env, paused: bool) {
    env.storage().instance().set(&DataKey::Paused, &paused);
}

pub fn is_token_allowed(env: &Env, token: &Address) -> bool {
    let key = DataKey::AllowedToken(token.clone());
    let allowed = env.storage().persistent().has(&key);
    if allowed {
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    }
    allowed
}

pub fn set_token_allowed(env: &Env, token: &Address, allowed: bool) {
    let key = DataKey::AllowedToken(token.clone());
    if allowed {
        env.storage().persistent().set(&key, &true);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    } else {
        env.storage().persistent().remove(&key);
    }
}

pub fn bump_subscription(env: &Env, sub_id: u64) -> Result<(), Error> {
    let sub = get_sub(env, sub_id).ok_or(Error::SubscriptionNotFound)?;
    let _plan = get_plan(env, sub.plan_id).ok_or(Error::PlanNotFound)?;
    extend_instance(env);
    Ok(())
}

/// Number of `Active` subscriptions on a plan (0 when none were ever created).
pub fn active_subs(env: &Env, plan_id: u64) -> u32 {
    let key = DataKey::ActiveSubs(plan_id);
    let n: Option<u32> = env.storage().persistent().get(&key);
    if n.is_some() {
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    }
    n.unwrap_or(0)
}

pub fn set_active_subs(env: &Env, plan_id: u64, n: u32) {
    let key = DataKey::ActiveSubs(plan_id);
    env.storage().persistent().set(&key, &n);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

pub fn get_subscriptions_of(env: &Env, subscriber: &Address) -> Vec<u64> {
    let key = DataKey::SubscriptionsOf(subscriber.clone());
    match env.storage().persistent().get::<_, Vec<u64>>(&key) {
        Some(ids) => {
            env.storage()
                .persistent()
                .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
            ids
        }
        None => Vec::new(env),
    }
}

pub fn add_subscription_of(env: &Env, subscriber: &Address, sub_id: u64) {
    let key = DataKey::SubscriptionsOf(subscriber.clone());
    let mut ids: Vec<u64> = env
        .storage()
        .persistent()
        .get(&key)
        .unwrap_or_else(|| Vec::new(env));
    ids.push_back(sub_id);
    env.storage().persistent().set(&key, &ids);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

/// Active subscription for this exact subscriber/plan pair, if any.
pub fn get_active_subscription(env: &Env, subscriber: &Address, plan_id: u64) -> Option<u64> {
    let key = DataKey::ActiveSubscription(subscriber.clone(), plan_id);
    let sub_id: Option<u64> = env.storage().persistent().get(&key);
    if sub_id.is_some() {
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    }
    sub_id
}

pub fn set_active_subscription(env: &Env, subscriber: &Address, plan_id: u64, sub_id: u64) {
    let key = DataKey::ActiveSubscription(subscriber.clone(), plan_id);
    env.storage().persistent().set(&key, &sub_id);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

pub fn clear_active_subscription(env: &Env, subscriber: &Address, plan_id: u64) {
    env.storage()
        .persistent()
        .remove(&DataKey::ActiveSubscription(subscriber.clone(), plan_id));
}

pub fn get_plans_of(env: &Env, merchant: &Address) -> Vec<u64> {
    let key = DataKey::PlansOf(merchant.clone());
    match env.storage().persistent().get::<_, Vec<u64>>(&key) {
        Some(ids) => {
            env.storage()
                .persistent()
                .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
            ids
        }
        None => Vec::new(env),
    }
}

pub fn add_plan_of(env: &Env, merchant: &Address, plan_id: u64) {
    let key = DataKey::PlansOf(merchant.clone());
    let mut ids: Vec<u64> = env
        .storage()
        .persistent()
        .get(&key)
        .unwrap_or_else(|| Vec::new(env));
    ids.push_back(plan_id);
    env.storage().persistent().set(&key, &ids);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

/// Remove `plan_id` from `merchant`'s plan index, keeping the order of the
/// rest. The key is deleted when no plans are left.
pub fn remove_plan_of(env: &Env, merchant: &Address, plan_id: u64) {
    let key = DataKey::PlansOf(merchant.clone());
    let Some(mut ids) = env.storage().persistent().get::<_, Vec<u64>>(&key) else {
        return;
    };
    let Some(index) = ids.first_index_of(plan_id) else {
        return;
    };
    ids.remove(index);
    if ids.is_empty() {
        env.storage().persistent().remove(&key);
    } else {
        env.storage().persistent().set(&key, &ids);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    }
}

/// Account nominated to take over a plan, if a transfer is pending.
pub fn get_pending_merchant(env: &Env, plan_id: u64) -> Option<Address> {
    let key = DataKey::PendingMerchant(plan_id);
    let nominee: Option<Address> = env.storage().persistent().get(&key);
    if nominee.is_some() {
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    }
    nominee
}

pub fn set_pending_merchant(env: &Env, plan_id: u64, nominee: &Address) {
    let key = DataKey::PendingMerchant(plan_id);
    env.storage().persistent().set(&key, nominee);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

pub fn clear_pending_merchant(env: &Env, plan_id: u64) {
    env.storage()
        .persistent()
        .remove(&DataKey::PendingMerchant(plan_id));
}

/// A plan's off-chain terms hash, if the merchant has set one. Stored
/// separately from `Plan` so adding it never changes `Plan`'s storage shape.
pub fn get_plan_metadata_hash(env: &Env, plan_id: u64) -> Option<BytesN<32>> {
    let key = DataKey::PlanMetadataHash(plan_id);
    let hash: Option<BytesN<32>> = env.storage().persistent().get(&key);
    if hash.is_some() {
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    }
    hash
}

pub fn set_plan_metadata_hash(env: &Env, plan_id: u64, hash: &BytesN<32>) {
    let key = DataKey::PlanMetadataHash(plan_id);
    env.storage().persistent().set(&key, hash);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}
