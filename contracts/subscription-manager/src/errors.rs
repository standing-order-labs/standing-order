use soroban_sdk::contracterror;

/// Errors returned by the `subscription-manager` contract.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// Plan amount must be strictly positive.
    InvalidAmount = 1,
    /// Plan period is shorter than `MIN_PERIOD_SECS` or longer than
    /// `MAX_PERIOD_SECS`.
    InvalidPeriod = 2,
    /// No plan exists with the given id.
    PlanNotFound = 3,
    /// The plan was deactivated by its merchant.
    PlanInactive = 4,
    /// The plan has reached its `max_subscribers` cap. (Code 16: codes 10-15
    /// are reserved by the admin/pause work.)
    PlanFull = 16,
    /// No subscription exists with the given id.
    SubscriptionNotFound = 5,
    /// The subscription has been cancelled.
    SubscriptionNotActive = 6,
    /// The next charge is not due yet.
    NotDue = 7,
    /// The token transfer failed (usually insufficient balance or allowance).
    PaymentFailed = 8,
    /// The plan is already deactivated.
    PlanAlreadyInactive = 9,
    // Code 10 (`AdminAlreadyInitialized`) was retired when `init_admin` was
    // replaced by a constructor (breaking change, see CHANGELOG.md). It is
    // not reused, so old clients that still check for it see a clean miss
    // rather than a reassigned meaning.
    /// Contract admin has not been initialized. Unreachable through this
    /// contract's own API now that the admin is set by the constructor at
    /// deployment; kept as a defensive check in admin-gated functions.
    AdminNotInitialized = 11,
    /// No pending admin nomination exists.
    NoPendingAdmin = 12,
    /// The contract is currently paused.
    ContractPaused = 13,
    /// The contract is already paused.
    AlreadyPaused = 14,
    /// The contract is not paused.
    NotPaused = 15,
    /// The token is not on the allow-list, so plans cannot use it.
    TokenNotAllowed = 17,
    /// The token is already on the allow-list.
    TokenAlreadyAllowed = 18,
    /// The next charge date would be past the largest representable ledger
    /// timestamp, so the schedule cannot advance. No funds move.
    ScheduleOverflow = 19,
    /// The subscriber already has an active subscription to this plan.
    DuplicateActiveSubscription = 20,
    /// The supplied batch exceeds the bounded `charge_many` or `cancel_many`
    /// size.
    BatchTooLarge = 21,
    /// A subscription in a `cancel_many` list belongs to a different
    /// subscriber than the one who signed. Nothing is cancelled.
    SubscriberMismatch = 22,
    /// `accept_merchant` or `cancel_merchant_nomination` was called on a plan
    /// with no pending transfer.
    NoPendingMerchant = 23,
    /// `nominate_merchant` named the plan's current merchant.
    NomineeIsMerchant = 24,
    /// The plan or subscription ID counter has reached its maximum value.
    IdExhausted = 25,
    /// A merchant attempted to subscribe to their own plan.
    SelfSubscription = 26,
}
