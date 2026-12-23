use soroban_sdk::{contracttype, Address};

/// A recurring-payment offer created by a merchant.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Plan {
    /// Account that receives every payment and manages the plan. It changes
    /// only through the two-step `nominate_merchant` / `accept_merchant`
    /// transfer.
    pub merchant: Address,
    /// SEP-41 token used for payment.
    pub token: Address,
    /// Amount charged each period, in the token's smallest unit.
    pub amount: i128,
    /// Seconds between charges.
    pub period: u64,
    /// Free-trial length in seconds before the first charge. `0` means no
    /// trial: the first period is paid on `subscribe`.
    pub trial_period: u64,
    /// `false` once the merchant deactivates the plan.
    pub active: bool,
    /// Maximum number of active subscriptions the plan accepts. `None` (the
    /// default) means no cap.
    pub max_subscribers: Option<u32>,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum SubscriptionStatus {
    /// Stored status for a subscription that has not been cancelled. The
    /// status view may report `Due` instead when its next charge time arrives.
    Active,
    /// Stored terminal status after cancellation.
    Cancelled,
    /// Computed by `get_subscription_status`; not stored on the subscription.
    Due,
    /// Computed by `get_subscription_status` while the contract or plan is
    /// paused; not stored on the subscription.
    Paused,
}

/// A subscriber's enrolment in a plan.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Subscription {
    pub plan_id: u64,
    pub subscriber: Address,
    /// Ledger timestamp (seconds) from which the next charge may be pulled.
    pub next_charge: u64,
    /// Number of successful payments so far (including the first). Starts at
    /// `0` for a subscription that begins with a free trial.
    pub charges: u32,
    /// Stored status; due and paused states are computed by
    /// `get_subscription_status`.
    pub status: SubscriptionStatus,
}

/// Outcome for one id submitted to `charge_many`.
///
/// `error` is `None` when the charge completed. Otherwise it contains the
/// numeric value of [`crate::Error`] that caused this item to be skipped.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ChargeManyResult {
    pub sub_id: u64,
    pub error: Option<u32>,
}

#[contracttype]
pub enum DataKey {
    PlanCount,
    SubCount,
    ActiveSubs(u64),
    Plan(u64),
    PlansOf(Address),
    Sub(u64),
    Admin,
    PendingAdmin,
    Paused,
    AllowedToken(Address),
    SubscriptionsOf(Address),
    /// Active subscription id for one subscriber and plan. Removed on cancellation.
    ActiveSubscription(Address, u64),
    /// Account nominated to take over a plan. Removed on acceptance or
    /// cancellation.
    PendingMerchant(u64),
    /// SHA-256 hash of a plan's off-chain terms document, set by the
    /// merchant. `None` (key absent) until `set_plan_metadata_hash` is
    /// called. Stored separately from `Plan` so existing plan storage and
    /// serialization are unaffected.
    PlanMetadataHash(u64),
}
