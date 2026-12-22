//! # Standing Order - `subscription-manager`
//!
//! Pull-based recurring payments for any SEP-41 token on Soroban.
//!
//! * A **merchant** publishes a [`Plan`] (token, amount, period).
//! * A **subscriber** calls [`SubscriptionManager::subscribe`], pays the first period
//!   immediately (or starts a free trial if the plan has one), and grants this
//!   contract a token allowance for later periods.
//! * **Anyone** (a keeper bot, the merchant, the subscriber) may call
//!   [`SubscriptionManager::charge`] once a period has elapsed. Funds always move
//!   directly from subscriber to merchant; the contract never holds balances.
//!
//! See `docs/ARCHITECTURE.md` for the full design.
#![no_std]

mod errors;
mod events;
mod storage;
mod types;

#[cfg(test)]
mod test;

pub use errors::Error;
pub use types::{ChargeManyResult, Plan, Subscription, SubscriptionStatus};

use soroban_sdk::{contract, contractimpl, token, Address, BytesN, Env, Vec};

/// Shortest allowed billing period (one hour). Guards against accidental
/// "charge every second" plans.
pub const MIN_PERIOD_SECS: u64 = 3_600;

/// Longest allowed billing period: ten 365-day years (315,360,000 seconds).
///
/// That is longer than any real billing cycle, multi-year licences included,
/// so no sensible plan is refused. It keeps every plan readable as "charge
/// every N days, months or years", and it keeps `next_charge` arithmetic far
/// below `u64::MAX`: `now + period` cannot overflow until ledger timestamps
/// are about 580 billion years past 1970.
pub const MAX_PERIOD_SECS: u64 = 10 * 365 * 24 * 3_600;

/// The `next_charge` after a successful charge at `now`, or `None` if it
/// cannot be represented.
///
/// Keeps the subscription on its original cadence (`next_charge + period`)
/// unless that is not in the future, in which case missed periods are skipped
/// and the next charge is one period from `now`. For `period > 0` and
/// `now >= next_charge` the result is strictly greater than both `now` and
/// `next_charge`, so the schedule only moves forward.
pub(crate) fn next_charge_after(next_charge: u64, now: u64, period: u64) -> Option<u64> {
    match next_charge.checked_add(period) {
        Some(next) if next > now => Some(next),
        _ => now.checked_add(period),
    }
}

/// Maximum number of subscription ids accepted by one `charge_many` call.
pub const MAX_CHARGE_MANY: u32 = 25;

/// Maximum number of subscription ids accepted by one `cancel_many` call.
/// Matches [`MAX_CHARGE_MANY`] so one transaction stays well inside Soroban's
/// per-transaction read and write limits.
pub const MAX_CANCEL_MANY: u32 = 25;

#[contract]
pub struct SubscriptionManager;

#[contractimpl]
impl SubscriptionManager {
    // ------------------------------------------------------------------- admin

    /// Set the contract admin atomically at deployment. Replaces the old
    /// `init_admin` call that ran as a separate transaction after
    /// deployment, which left a window where anyone could claim the role
    /// first (see `docs/THREAT_MODEL.md`, item 6). There is no way to call
    /// this again or otherwise reset the admin; the only way to change it
    /// afterwards is the two-step `nominate_admin` / `accept_admin` transfer.
    pub fn __constructor(env: Env, admin: Address) {
        admin.require_auth();
        storage::extend_instance(&env);
        storage::set_admin(&env, &admin);
    }

    /// Start a two-step admin transfer by nominating `new_admin`.
    /// Requires the current admin's authorization.
    pub fn nominate_admin(env: Env, new_admin: Address) -> Result<(), Error> {
        let admin = storage::get_admin(&env).ok_or(Error::AdminNotInitialized)?;
        admin.require_auth();
        storage::extend_instance(&env);
        storage::set_pending_admin(&env, &new_admin);
        Ok(())
    }

    /// Complete a two-step admin transfer. Requires the nominated admin's authorization.
    pub fn accept_admin(env: Env) -> Result<(), Error> {
        let pending = storage::get_pending_admin(&env).ok_or(Error::NoPendingAdmin)?;
        pending.require_auth();
        storage::extend_instance(&env);
        storage::set_admin(&env, &pending);
        storage::clear_pending_admin(&env);
        Ok(())
    }

    /// Pause `create_plan`, `subscribe`, `charge`, `nominate_merchant` and
    /// `accept_merchant`. Subscribers can still `cancel` and `cancel_many`.
    /// Requires the admin's authorization.
    pub fn pause(env: Env) -> Result<(), Error> {
        let admin = storage::get_admin(&env).ok_or(Error::AdminNotInitialized)?;
        admin.require_auth();
        if storage::is_paused(&env) {
            return Err(Error::AlreadyPaused);
        }
        storage::extend_instance(&env);
        storage::set_paused(&env, true);
        Ok(())
    }

    /// Resume `create_plan`, `subscribe`, and `charge`. Requires the admin's authorization.
    pub fn unpause(env: Env) -> Result<(), Error> {
        let admin = storage::get_admin(&env).ok_or(Error::AdminNotInitialized)?;
        admin.require_auth();
        if !storage::is_paused(&env) {
            return Err(Error::NotPaused);
        }
        storage::extend_instance(&env);
        storage::set_paused(&env, false);
        Ok(())
    }

    /// Add `token` to the allow-list so merchants can create plans with it.
    /// Requires the admin's authorization.
    pub fn allow_token(env: Env, token: Address) -> Result<(), Error> {
        let admin = storage::get_admin(&env).ok_or(Error::AdminNotInitialized)?;
        admin.require_auth();
        if storage::is_token_allowed(&env, &token) {
            return Err(Error::TokenAlreadyAllowed);
        }
        storage::extend_instance(&env);
        storage::set_token_allowed(&env, &token, true);
        events::TokenAllowed { token }.publish(&env);
        Ok(())
    }

    /// Remove `token` from the allow-list. New plans can no longer use it;
    /// existing plans and subscriptions are not affected. Requires the
    /// admin's authorization.
    pub fn disallow_token(env: Env, token: Address) -> Result<(), Error> {
        let admin = storage::get_admin(&env).ok_or(Error::AdminNotInitialized)?;
        admin.require_auth();
        if !storage::is_token_allowed(&env, &token) {
            return Err(Error::TokenNotAllowed);
        }
        storage::extend_instance(&env);
        storage::set_token_allowed(&env, &token, false);
        events::TokenDisallowed { token }.publish(&env);
        Ok(())
    }

    // ---------------------------------------------------------------- merchants

    /// Create a plan. Requires the merchant's authorization, and `token` must be
    /// on the allow-list (see `allow_token`). Returns the plan id.
    pub fn create_plan(
        env: Env,
        merchant: Address,
        token: Address,
        amount: i128,
        period: u64,
    ) -> Result<u64, Error> {
        if storage::is_paused(&env) {
            return Err(Error::ContractPaused);
        }
        merchant.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        if !(MIN_PERIOD_SECS..=MAX_PERIOD_SECS).contains(&period) {
            return Err(Error::InvalidPeriod);
        }
        if !storage::is_token_allowed(&env, &token) {
            return Err(Error::TokenNotAllowed);
        }

        storage::extend_instance(&env);
        let plan_id = storage::next_plan_id(&env)?;
        let plan = Plan {
            merchant: merchant.clone(),
            token: token.clone(),
            amount,
            period,
            trial_period: 0,
            active: true,
            max_subscribers: None,
        };
        storage::set_plan(&env, plan_id, &plan);
        storage::add_plan_of(&env, &merchant, plan_id);

        events::PlanCreated {
            plan_id,
            merchant,
            token,
            amount,
            period,
        }
        .publish(&env);
        Ok(plan_id)
    }

    /// Cap the number of active subscriptions a plan accepts. `None` removes
    /// the cap. Lowering the cap below the current count never cancels anyone;
    /// it only blocks new subscriptions until enough subscribers cancel.
    /// Requires the merchant's authorization.
    pub fn set_max_subscribers(
        env: Env,
        plan_id: u64,
        max_subscribers: Option<u32>,
    ) -> Result<(), Error> {
        let mut plan = storage::get_plan(&env, plan_id).ok_or(Error::PlanNotFound)?;
        plan.merchant.require_auth();
        if !plan.active {
            return Err(Error::PlanInactive);
        }

        storage::extend_instance(&env);
        plan.max_subscribers = max_subscribers;
        storage::set_plan(&env, plan_id, &plan);
        events::MaxSubscribersSet {
            plan_id,
            max_subscribers,
        }
        .publish(&env);
        Ok(())
    }

    /// Stop a plan. No new subscriptions are accepted and existing ones can no
    /// longer be charged. Requires the merchant's authorization.
    pub fn deactivate_plan(env: Env, plan_id: u64) -> Result<(), Error> {
        let mut plan = storage::get_plan(&env, plan_id).ok_or(Error::PlanNotFound)?;
        plan.merchant.require_auth();
        if !plan.active {
            return Err(Error::PlanAlreadyInactive);
        }

        storage::extend_instance(&env);
        plan.active = false;
        storage::set_plan(&env, plan_id, &plan);
        events::PlanDeactivated { plan_id }.publish(&env);
        Ok(())
    }

    /// Set the free-trial length (in seconds) for new subscriptions to a plan.
    /// `0` removes the trial. Subscriptions that already exist keep their
    /// schedule. Requires the merchant's authorization.
    pub fn set_trial_period(env: Env, plan_id: u64, trial_period: u64) -> Result<(), Error> {
        let mut plan = storage::get_plan(&env, plan_id).ok_or(Error::PlanNotFound)?;
        plan.merchant.require_auth();
        if !plan.active {
            return Err(Error::PlanInactive);
        }

        storage::extend_instance(&env);
        plan.trial_period = trial_period;
        storage::set_plan(&env, plan_id, &plan);
        events::TrialPeriodSet {
            plan_id,
            trial_period,
        }
        .publish(&env);
        Ok(())
    }

    /// Set (or replace) a 32-byte hash of a plan's off-chain terms document,
    /// so a subscriber can check that the terms they saw are the ones the
    /// merchant committed to. Purely informational: it does not affect
    /// `create_plan`, `subscribe` or `charge`, and is stored separately from
    /// `Plan` so existing plan storage is unaffected. Requires the plan's
    /// merchant's authorization. Allowed while the contract is paused and on
    /// a deactivated plan, matching `set_trial_period` and
    /// `set_max_subscribers`: like those, it only changes how the plan is
    /// described, not what it charges.
    pub fn set_plan_metadata_hash(env: Env, plan_id: u64, hash: BytesN<32>) -> Result<(), Error> {
        let plan = storage::get_plan(&env, plan_id).ok_or(Error::PlanNotFound)?;
        plan.merchant.require_auth();

        storage::extend_instance(&env);
        storage::set_plan_metadata_hash(&env, plan_id, &hash);
        events::PlanMetadataHashSet { plan_id, hash }.publish(&env);
        Ok(())
    }

    /// The plan's off-chain terms hash, or `None` if the merchant has not
    /// set one. Read-only.
    pub fn get_plan_metadata_hash(env: Env, plan_id: u64) -> Option<BytesN<32>> {
        storage::get_plan_metadata_hash(&env, plan_id)
    }

    /// Start a two-step transfer of a plan to `new_merchant` (see
    /// `docs/adr/0009-two-step-plan-transfer.md`). Requires the current
    /// merchant's authorization and an active plan. A new nomination replaces
    /// any pending one, so only the latest nominee can accept. Nothing about
    /// the plan changes until the nominee calls `accept_merchant`. Blocked
    /// while paused.
    pub fn nominate_merchant(env: Env, plan_id: u64, new_merchant: Address) -> Result<(), Error> {
        if storage::is_paused(&env) {
            return Err(Error::ContractPaused);
        }
        let plan = storage::get_plan(&env, plan_id).ok_or(Error::PlanNotFound)?;
        plan.merchant.require_auth();
        if !plan.active {
            return Err(Error::PlanInactive);
        }
        if new_merchant == plan.merchant {
            return Err(Error::NomineeIsMerchant);
        }

        storage::extend_instance(&env);
        storage::set_pending_merchant(&env, plan_id, &new_merchant);
        events::MerchantNominated {
            plan_id,
            merchant: plan.merchant,
            nominee: new_merchant,
        }
        .publish(&env);
        Ok(())
    }

    /// Withdraw a pending plan transfer. Requires the current merchant's
    /// authorization. Allowed while paused and on deactivated plans, because
    /// it only removes a pending change.
    pub fn cancel_merchant_nomination(env: Env, plan_id: u64) -> Result<(), Error> {
        let plan = storage::get_plan(&env, plan_id).ok_or(Error::PlanNotFound)?;
        plan.merchant.require_auth();
        let nominee =
            storage::get_pending_merchant(&env, plan_id).ok_or(Error::NoPendingMerchant)?;

        storage::extend_instance(&env);
        storage::clear_pending_merchant(&env, plan_id);
        events::MerchantNominationCancelled { plan_id, nominee }.publish(&env);
        Ok(())
    }

    /// Complete a plan transfer. Requires the nominee's authorization.
    ///
    /// The nominee becomes the plan's merchant: every later `charge` and new
    /// subscription pays them, and only they can manage the plan. The plan's
    /// token, amount, period, trial and cap are unchanged, and existing
    /// subscriptions keep their schedule. The plan moves from the previous
    /// merchant's `list_plans` index to the end of the new merchant's.
    /// Blocked while paused.
    pub fn accept_merchant(env: Env, plan_id: u64) -> Result<(), Error> {
        if storage::is_paused(&env) {
            return Err(Error::ContractPaused);
        }
        let mut plan = storage::get_plan(&env, plan_id).ok_or(Error::PlanNotFound)?;
        let nominee =
            storage::get_pending_merchant(&env, plan_id).ok_or(Error::NoPendingMerchant)?;
        nominee.require_auth();
        if !plan.active {
            return Err(Error::PlanInactive);
        }

        storage::extend_instance(&env);
        let previous = plan.merchant;
        plan.merchant = nominee.clone();
        storage::set_plan(&env, plan_id, &plan);
        storage::remove_plan_of(&env, &previous, plan_id);
        storage::add_plan_of(&env, &nominee, plan_id);
        storage::clear_pending_merchant(&env, plan_id);
        events::PlanTransferred {
            plan_id,
            from: previous,
            to: nominee,
        }
        .publish(&env);
        Ok(())
    }

    // -------------------------------------------------------------- subscribers

    /// Subscribe to a plan. Without a trial, the first period is paid immediately
    /// and directly to the merchant. If the plan has a `trial_period`, nothing is
    /// paid now and the first charge becomes due when the trial ends. To allow
    /// later charges the subscriber must also call the token's
    /// `approve(subscriber, <this contract>, amount, live_until_ledger)`.
    ///
    /// Rejects `SelfSubscription` when `subscriber` is the plan's merchant.
    pub fn subscribe(env: Env, subscriber: Address, plan_id: u64) -> Result<u64, Error> {
        if storage::is_paused(&env) {
            return Err(Error::ContractPaused);
        }
        subscriber.require_auth();
        let (plan, active_subs) = subscription_plan(&env, &subscriber, plan_id)?;
        let (next_charge, charges) = subscription_schedule(&env, &plan)?;
        create_subscription(
            &env,
            subscriber,
            plan_id,
            &plan,
            active_subs,
            next_charge,
            charges,
        )
    }

    /// Subscribe and grant this contract the allowance for future charges in
    /// one subscriber authorization tree. The first period is still paid
    /// directly to the merchant (unless the plan has a free trial).
    ///
    /// `allowance` is the total token amount this contract may later pull via
    /// `charge`; it is not an unlimited approval. `live_until_ledger` is the
    /// token allowance expiration ledger.
    ///
    /// Rejects `SelfSubscription` when `subscriber` is the plan's merchant.
    pub fn subscribe_with_approval(
        env: Env,
        subscriber: Address,
        plan_id: u64,
        allowance: i128,
        live_until_ledger: u32,
    ) -> Result<u64, Error> {
        if storage::is_paused(&env) {
            return Err(Error::ContractPaused);
        }
        subscriber.require_auth();
        let (plan, active_subs) = subscription_plan(&env, &subscriber, plan_id)?;
        let (next_charge, charges) = subscription_schedule(&env, &plan)?;

        token::TokenClient::new(&env, &plan.token).approve(
            &subscriber,
            &env.current_contract_address(),
            &allowance,
            &live_until_ledger,
        );

        create_subscription(
            &env,
            subscriber,
            plan_id,
            &plan,
            active_subs,
            next_charge,
            charges,
        )
    }

    /// Cancel a subscription. Requires the subscriber's authorization.
    /// Subscribers should also revoke their token allowance.
    pub fn cancel(env: Env, sub_id: u64) -> Result<(), Error> {
        let sub = storage::get_sub(&env, sub_id).ok_or(Error::SubscriptionNotFound)?;
        sub.subscriber.require_auth();
        if sub.status != SubscriptionStatus::Active {
            return Err(Error::SubscriptionNotActive);
        }

        storage::extend_instance(&env);
        cancel_subscription(&env, sub_id, sub);
        Ok(())
    }

    /// Cancel several of `subscriber`'s subscriptions in one call, up to
    /// [`MAX_CANCEL_MANY`] ids. Requires the subscriber's authorization once.
    ///
    /// All or nothing: every id is checked before anything is written. If any
    /// id is unknown (`SubscriptionNotFound`), belongs to another subscriber
    /// (`SubscriberMismatch`), is already cancelled or appears twice in the
    /// list (`SubscriptionNotActive`), no subscription is cancelled. A list
    /// longer than [`MAX_CANCEL_MANY`] returns `BatchTooLarge`. An empty list
    /// succeeds and changes nothing.
    ///
    /// Like `cancel`, it works while the contract is paused, and each
    /// cancelled subscription emits its own `Cancelled` event in list order.
    pub fn cancel_many(env: Env, subscriber: Address, sub_ids: Vec<u64>) -> Result<(), Error> {
        if sub_ids.len() > MAX_CANCEL_MANY {
            return Err(Error::BatchTooLarge);
        }
        subscriber.require_auth();

        // Check every id first, so a bad id anywhere in the list leaves all
        // subscriptions untouched.
        let mut subs = Vec::new(&env);
        for (index, sub_id) in sub_ids.iter().enumerate() {
            let sub = storage::get_sub(&env, sub_id).ok_or(Error::SubscriptionNotFound)?;
            if sub.subscriber != subscriber {
                return Err(Error::SubscriberMismatch);
            }
            // A repeated id would be cancelled twice, so it fails the same way
            // a second `cancel` would.
            let first_index = sub_ids.first_index_of(sub_id);
            if sub.status != SubscriptionStatus::Active || first_index != u32::try_from(index).ok()
            {
                return Err(Error::SubscriptionNotActive);
            }
            subs.push_back((sub_id, sub));
        }

        if subs.is_empty() {
            return Ok(());
        }
        storage::extend_instance(&env);
        for (sub_id, sub) in subs.iter() {
            cancel_subscription(&env, sub_id, sub);
        }
        Ok(())
    }

    // ------------------------------------------------------------------ keepers

    /// Pull the next payment for a subscription. Permissionless: anyone may call
    /// it once the subscription is due. Missed periods are skipped, not back-billed.
    pub fn charge(env: Env, sub_id: u64) -> Result<(), Error> {
        if storage::is_paused(&env) {
            return Err(Error::ContractPaused);
        }
        let mut sub = storage::get_sub(&env, sub_id).ok_or(Error::SubscriptionNotFound)?;
        if sub.status != SubscriptionStatus::Active {
            return Err(Error::SubscriptionNotActive);
        }
        let plan = storage::get_plan(&env, sub.plan_id).ok_or(Error::PlanNotFound)?;
        if !plan.active {
            return Err(Error::PlanInactive);
        }

        let now = env.ledger().timestamp();
        if now < sub.next_charge {
            return Err(Error::NotDue);
        }
        // Worked out before the transfer so an unrepresentable schedule moves
        // no funds.
        let next =
            next_charge_after(sub.next_charge, now, plan.period).ok_or(Error::ScheduleOverflow)?;

        let res = token::TokenClient::new(&env, &plan.token).try_transfer_from(
            &env.current_contract_address(),
            &sub.subscriber,
            &plan.merchant,
            &plan.amount,
        );
        if !matches!(res, Ok(Ok(()))) {
            return Err(Error::PaymentFailed);
        }

        storage::extend_instance(&env);
        sub.next_charge = next;
        sub.charges = sub.charges.saturating_add(1);
        storage::set_sub(&env, sub_id, &sub);

        events::Charged {
            sub_id,
            amount: plan.amount,
            charges: sub.charges,
            next_charge: next,
        }
        .publish(&env);
        Ok(())
    }

    /// Attempt to charge every supplied subscription id, up to
    /// [`MAX_CHARGE_MANY`] ids. Each result is returned in input order.
    ///
    /// A failed or not-due item is recorded with its contract error code and
    /// does not prevent later items from being attempted. An oversized batch is
    /// rejected before any item is processed.
    pub fn charge_many(env: Env, sub_ids: Vec<u64>) -> Result<Vec<ChargeManyResult>, Error> {
        if sub_ids.len() > MAX_CHARGE_MANY {
            return Err(Error::BatchTooLarge);
        }

        let mut results = Vec::new(&env);
        for index in 0..sub_ids.len() {
            if let Some(sub_id) = sub_ids.get(index) {
                let error = match Self::charge(env.clone(), sub_id) {
                    Ok(()) => None,
                    Err(error) => Some(error as u32),
                };
                results.push_back(ChargeManyResult { sub_id, error });
            }
        }
        Ok(results)
    }

    /// Extend the TTL of a subscription and its referenced plan without modifying
    /// their stored values. Permissionless: anyone (users or keepers) may call
    /// it to prevent untouched entries from expiring.
    pub fn bump_subscription(env: Env, sub_id: u64) -> Result<(), Error> {
        storage::bump_subscription(&env, sub_id)
    }

    // -------------------------------------------------------------------- views

    pub fn get_plan(env: Env, plan_id: u64) -> Result<Plan, Error> {
        storage::get_plan(&env, plan_id).ok_or(Error::PlanNotFound)
    }

    pub fn get_subscription(env: Env, sub_id: u64) -> Result<Subscription, Error> {
        storage::get_sub(&env, sub_id).ok_or(Error::SubscriptionNotFound)
    }

    /// Return the current charge state of a subscription.
    ///
    /// `Cancelled` reflects stored state. `Paused` means the contract is paused
    /// or the plan is inactive. Otherwise, `Due` means the next charge time has
    /// arrived; `Active` means it has not. This view does not change the stored
    /// subscription status. Returns `SubscriptionNotFound` for an unknown id
    /// and `PlanNotFound` if the subscription's plan is unavailable.
    pub fn get_subscription_status(env: Env, sub_id: u64) -> Result<SubscriptionStatus, Error> {
        let sub = storage::get_sub(&env, sub_id).ok_or(Error::SubscriptionNotFound)?;
        if sub.status == SubscriptionStatus::Cancelled {
            return Ok(SubscriptionStatus::Cancelled);
        }
        if storage::is_paused(&env) {
            return Ok(SubscriptionStatus::Paused);
        }
        let plan = storage::get_plan(&env, sub.plan_id).ok_or(Error::PlanNotFound)?;
        if !plan.active {
            return Ok(SubscriptionStatus::Paused);
        }
        if env.ledger().timestamp() >= sub.next_charge {
            Ok(SubscriptionStatus::Due)
        } else {
            Ok(SubscriptionStatus::Active)
        }
    }

    pub fn plan_count(env: Env) -> u64 {
        storage::plan_count(&env)
    }

    pub fn subscription_count(env: Env) -> u64 {
        storage::sub_count(&env)
    }

    /// Number of `Active` subscriptions on a plan. Read-only.
    ///
    /// This reads the same `ActiveSubs(plan_id)` counter that enforces
    /// `max_subscribers`, so it is never a second copy that could drift.
    /// `subscribe` raises it by one; `cancel` (and each id in `cancel_many`)
    /// lowers it by one. Cancelled subscriptions are never counted. Charges,
    /// pausing, deactivating the plan and transferring it to a new merchant
    /// leave it unchanged. Returns 0 for unknown plans.
    pub fn active_subscriber_count(env: Env, plan_id: u64) -> u32 {
        storage::active_subs(&env, plan_id)
    }

    /// Paginated list of subscription ids created by `subscriber` in creation order.
    ///
    /// Uses a 0-based `start` offset and returns at most `limit` ids (including both
    /// active and cancelled subscriptions). Returns an empty vector when the
    /// subscriber has no subscriptions, `limit == 0`, or `start` is out of range.
    pub fn list_subscriptions(env: Env, subscriber: Address, start: u32, limit: u32) -> Vec<u64> {
        let ids = storage::get_subscriptions_of(&env, &subscriber);
        let len = ids.len();
        let mut page = Vec::new(&env);
        if start >= len || limit == 0 {
            return page;
        }
        let end = start.saturating_add(limit).min(len);
        for i in start..end {
            if let Some(id) = ids.get(i) {
                page.push_back(id);
            }
        }
        page
    }

    /// Paginated list of plan ids created by `merchant`, in creation order.
    ///
    /// Uses a 0-based `start` offset and returns at most `limit` ids (both active
    /// and deactivated plans are included). Returns an empty vector when the
    /// merchant has no plans, `limit == 0`, or `start` is out of range.
    pub fn list_plans(env: Env, merchant: Address, start: u32, limit: u32) -> Vec<u64> {
        let ids = storage::get_plans_of(&env, &merchant);
        let len = ids.len();
        let mut page = Vec::new(&env);
        if start >= len || limit == 0 {
            return page;
        }
        let end = start.saturating_add(limit).min(len);
        for i in start..end {
            if let Some(id) = ids.get(i) {
                page.push_back(id);
            }
        }
        page
    }

    /// `true` if `charge(sub_id)` would pass its time and status checks right
    /// now. It does not check the subscriber's balance or allowance.
    pub fn is_due(env: Env, sub_id: u64) -> bool {
        if storage::is_paused(&env) {
            return false;
        }
        let Some(sub) = storage::get_sub(&env, sub_id) else {
            return false;
        };
        if sub.status != SubscriptionStatus::Active {
            return false;
        }
        match storage::get_plan(&env, sub.plan_id) {
            Some(plan) => plan.active && env.ledger().timestamp() >= sub.next_charge,
            None => false,
        }
    }

    pub fn get_admin(env: Env) -> Option<Address> {
        storage::get_admin(&env)
    }

    pub fn get_pending_admin(env: Env) -> Option<Address> {
        storage::get_pending_admin(&env)
    }

    /// The account nominated to take over a plan, or `None` when no transfer
    /// is pending or the plan does not exist.
    pub fn get_pending_merchant(env: Env, plan_id: u64) -> Option<Address> {
        storage::get_pending_merchant(&env, plan_id)
    }

    pub fn is_paused(env: Env) -> bool {
        storage::is_paused(&env)
    }

    /// `true` if plans can be created with `token`.
    pub fn is_token_allowed(env: Env, token: Address) -> bool {
        storage::is_token_allowed(&env, &token)
    }

    /// Contract version, bumped on every release.
    pub fn version(_env: Env) -> u32 {
        2
    }
}

/// Load a plan and enforce all checks that must happen before a subscription
/// may move funds or write state.
fn subscription_plan(env: &Env, subscriber: &Address, plan_id: u64) -> Result<(Plan, u32), Error> {
    let plan = storage::get_plan(env, plan_id).ok_or(Error::PlanNotFound)?;
    if !plan.active {
        return Err(Error::PlanInactive);
    }
    if *subscriber == plan.merchant {
        return Err(Error::SelfSubscription);
    }
    if storage::get_active_subscription(env, subscriber, plan_id).is_some() {
        return Err(Error::DuplicateActiveSubscription);
    }
    let active_subs = storage::active_subs(env, plan_id);
    if let Some(max) = plan.max_subscribers {
        if active_subs >= max {
            return Err(Error::PlanFull);
        }
    }
    Ok((plan, active_subs))
}

/// Compute scheduling before any token operation so overflow does not move
/// funds or change an allowance.
fn subscription_schedule(env: &Env, plan: &Plan) -> Result<(u64, u32), Error> {
    let now = env.ledger().timestamp();
    if plan.trial_period == 0 {
        Ok((
            now.checked_add(plan.period)
                .ok_or(Error::ScheduleOverflow)?,
            1,
        ))
    } else {
        Ok((
            now.checked_add(plan.trial_period)
                .ok_or(Error::ScheduleOverflow)?,
            0,
        ))
    }
}

/// Mark an active subscription cancelled, free its slot under the plan's cap
/// and emit `Cancelled`. Callers must authenticate the subscriber and check
/// that `sub` is active.
fn cancel_subscription(env: &Env, sub_id: u64, mut sub: Subscription) {
    sub.status = SubscriptionStatus::Cancelled;
    storage::set_sub(env, sub_id, &sub);
    storage::clear_active_subscription(env, &sub.subscriber, sub.plan_id);
    let active_subs = storage::active_subs(env, sub.plan_id);
    storage::set_active_subs(env, sub.plan_id, active_subs.saturating_sub(1));
    events::Cancelled { sub_id }.publish(env);
}

/// Collect the first payment when applicable, then create the subscription.
/// Callers must authenticate the subscriber and validate the plan and schedule.
fn create_subscription(
    env: &Env,
    subscriber: Address,
    plan_id: u64,
    plan: &Plan,
    active_subs: u32,
    next_charge: u64,
    charges: u32,
) -> Result<u64, Error> {
    if plan.trial_period == 0 {
        token::TokenClient::new(env, &plan.token).transfer(
            &subscriber,
            &plan.merchant,
            &plan.amount,
        );
    }

    storage::extend_instance(env);
    let sub_id = storage::next_sub_id(env)?;
    let sub = Subscription {
        plan_id,
        subscriber: subscriber.clone(),
        next_charge,
        charges,
        status: SubscriptionStatus::Active,
    };
    storage::set_sub(env, sub_id, &sub);
    storage::add_subscription_of(env, &sub.subscriber, sub_id);
    storage::set_active_subscription(env, &sub.subscriber, plan_id, sub_id);
    storage::set_active_subs(env, plan_id, active_subs.saturating_add(1));

    events::Subscribed {
        sub_id,
        plan_id,
        subscriber,
    }
    .publish(env);
    Ok(sub_id)
}
