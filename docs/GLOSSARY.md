# Glossary

| Term | Meaning |
| ---- | ------- |
| **Plan** | A merchant's offer: token, amount per period and period length. |
| **Subscription** | One subscriber's enrolment in a plan, with a schedule of next charge time. |
| **Merchant** | The account that creates a plan and receives payments. A plan can move to a new merchant through a two-step transfer (`nominate_merchant`, then `accept_merchant`). |
| **Subscriber** | The account that pays for a subscription. |
| **Period** | Seconds between charges. The minimum is one hour. |
| **Charge** | A pull payment for one period, moved from subscriber to merchant with `transfer_from`. |
| **Keeper** | A program or person that calls `charge` when a subscription is due. Holds no privileges. |
| **Allowance** | The amount a subscriber lets the contract pull from their token balance, with an expiry ledger. |
| **SEP-41** | Stellar's standard token interface for Soroban tokens. |
| **SAC** | Stellar Asset Contract: the SEP-41 contract that wraps a classic Stellar asset. |
| **Allow-list** | The set of tokens the admin lets new plans use. |
| **Admin** | The account that can pause the contract and manage the allow-list. It cannot move funds. |
| **Pause** | Admin switch that blocks `create_plan`, `subscribe`, `charge` and plan transfers (`nominate_merchant`, `accept_merchant`); `cancel`, `cancel_many` and `cancel_merchant_nomination` keep working. |
| **TTL** | Time-to-live of a storage entry in ledgers. Expired entries are archived. |
| **Ledger** | A Stellar block, closed about every five seconds. |
| **Testnet** | Stellar's test network. Nothing on it has real value. |
