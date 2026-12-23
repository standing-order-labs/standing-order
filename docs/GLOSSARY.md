# Glossary

| Term | Meaning in Standing Order |
| ---- | ------------------------- |
| **Admin** | The account that can pause the contract and manage the token allow-list; it cannot move subscriber funds. |
| **Allow-list** | The set of token contracts that the admin permits for new plans. |
| **Allowance** | A bounded amount a subscriber authorizes a token contract to let `subscription-manager` pull, together with an expiry ledger. |
| **Archival** | The state in which a persistent ledger entry has passed its TTL and must be restored before it can be read or used. |
| **Auth entry** | A Soroban authorization record that describes which address or contract invocation must approve an operation. |
| **Charge** | One permissionless pull payment for a due period, moved from subscriber to merchant with `transfer_from`. |
| **Contract ID** | The StrKey address identifying the deployed `subscription-manager` contract on a particular network. |
| **Footprint** | The ledger keys a Soroban transaction reads or writes; the RPC simulation returns it with resource estimates. |
| **Keeper** | A program or person that calls `charge` when a subscription is due. A keeper has no special contract privilege. |
| **Ledger** | A Stellar block, normally closing about every five seconds on the public networks. |
| **Ledger entry** | A piece of on-chain state addressed by a ledger key, such as a plan or subscription record. |
| **Merchant** | The account that creates a plan and receives its recurring payments. A plan can change merchants through a two-step nomination and acceptance. |
| **Pause** | The admin switch that blocks plan creation, subscriptions, charges and plan transfers; cancellation remains available. |
| **Period** | The number of seconds between scheduled charges. The contract enforces a minimum period. |
| **Plan** | A merchant's offer containing a token, amount per period, period length and active status. |
| **Resource fee** | The Soroban execution fee estimated from instructions, memory and ledger footprint; the transaction submitter pays it. |
| **SAC** | Stellar Asset Contract, the Soroban wrapper that exposes a classic Stellar asset through the SEP-41 token interface. |
| **ScVal** | Soroban's serialized value type used for contract arguments, return values and ledger data. |
| **SEP-41** | Stellar's standard token interface for Soroban assets, including `approve`, `transfer` and `transfer_from`. |
| **Simulation** | An RPC preview of a Soroban transaction used to estimate resources and detect likely failures before signing. |
| **Soroban RPC** | The RPC service used to simulate transactions, submit them and read contract ledger state. |
| **Subscriber** | The account that opts into a plan and authorizes the token allowance used for future payments. |
| **Subscription** | One subscriber's enrollment in a plan, including status, charge count and next-charge schedule. |
| **Testnet** | Stellar's shared public test network. Its tokens have no real value, but the network can be slower or reset independently of local development. |
| **TTL** | Time-to-live of a persistent storage entry, measured in ledgers; expired entries are archived. |
| **XDR** | External Data Representation, the canonical binary encoding Stellar uses for transactions, authorization entries and Soroban values. |
