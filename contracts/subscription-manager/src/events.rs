use soroban_sdk::{contractevent, Address, BytesN};

#[contractevent]
pub struct PlanCreated {
    #[topic]
    pub plan_id: u64,
    pub merchant: Address,
    pub token: Address,
    pub amount: i128,
    pub period: u64,
}

#[contractevent]
pub struct PlanDeactivated {
    #[topic]
    pub plan_id: u64,
}

#[contractevent]
pub struct TrialPeriodSet {
    #[topic]
    pub plan_id: u64,
    pub trial_period: u64,
}

#[contractevent]
pub struct Subscribed {
    #[topic]
    pub sub_id: u64,
    #[topic]
    pub plan_id: u64,
    pub subscriber: Address,
}

#[contractevent]
pub struct Charged {
    #[topic]
    pub sub_id: u64,
    pub amount: i128,
    pub charges: u32,
    pub next_charge: u64,
}

#[contractevent]
pub struct TokenAllowed {
    #[topic]
    pub token: Address,
}

#[contractevent]
pub struct TokenDisallowed {
    #[topic]
    pub token: Address,
}

#[contractevent]
pub struct Cancelled {
    #[topic]
    pub sub_id: u64,
}

#[contractevent]
pub struct MaxSubscribersSet {
    #[topic]
    pub plan_id: u64,
    pub max_subscribers: Option<u32>,
}

/// A merchant nominated `nominee` to take over the plan. Replaces any earlier
/// nomination for the same plan.
#[contractevent]
pub struct MerchantNominated {
    #[topic]
    pub plan_id: u64,
    pub merchant: Address,
    pub nominee: Address,
}

/// The merchant withdrew the pending nomination of `nominee`.
#[contractevent]
pub struct MerchantNominationCancelled {
    #[topic]
    pub plan_id: u64,
    pub nominee: Address,
}

/// The nominee accepted: the plan now belongs to, and pays, `to`.
#[contractevent]
pub struct PlanTransferred {
    #[topic]
    pub plan_id: u64,
    pub from: Address,
    pub to: Address,
}

/// The plan's merchant set (or replaced) the plan's off-chain terms hash.
#[contractevent]
pub struct PlanMetadataHashSet {
    #[topic]
    pub plan_id: u64,
    pub hash: BytesN<32>,
}
