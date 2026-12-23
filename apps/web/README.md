# Standing Order web demo

A Next.js app (App Router, TypeScript) that presents the project and its live testnet contract. It currently has no wallet connection or contract calls; those are tracked as separate issues.

## Live Demo

A deployed instance runs at <https://standing-order-six.vercel.app/>.

## Run it

From the repository root:

```bash
npm install
cp apps/web/.env.example apps/web/.env.local
npm run dev -w apps/web
```

Open `http://localhost:3000`.

`/subscription` looks up a subscription by id (or `/subscription?id=1`) and shows its plan, status and next charge time. It reads the contract with simulated calls only, so nothing is signed. It uses `NEXT_PUBLIC_CONTRACT_ID`, plus `NEXT_PUBLIC_RPC_URL` and `NEXT_PUBLIC_NETWORK_PASSPHRASE` when set (testnet defaults otherwise).

## Scripts

| Command | What it does |
| ------- | ------------ |
| `npm run dev -w apps/web` | Start the development server |
| `npm run build -w apps/web` | Production build (also type-checks) |
| `npm run typecheck -w apps/web` | Run the TypeScript compiler without emitting files |
| `npm test -w apps/web` | Run the unit tests |

## Transaction status

`components/TransactionStatus.tsx` shows a transaction as idle, pending, successful or failed, with an explorer link once there is a hash. Use it for any flow that signs or submits a transaction. Keep it mounted and change its `state`, so screen readers announce each step.

## Configuration

| Variable | Default | Description |
| -------- | ------- | ----------- |
| `NEXT_PUBLIC_NETWORK` | `testnet` | Network name shown on the page |
| `NEXT_PUBLIC_CONTRACT_ID` | none | Contract id to display |
| `NEXT_PUBLIC_EXPLORER_BASE` | stellar.expert for the network | Explorer base URL |
| `NEXT_PUBLIC_RPC_URL` | `https://soroban-testnet.stellar.org` | Soroban RPC endpoint; must be an absolute `http` or `https` URL without credentials |
| `NEXT_PUBLIC_NETWORK_PASSPHRASE` | `Test SDF Network ; September 2015` | Network passphrase used when building transactions |

`NEXT_PUBLIC_*` values are embedded in the browser bundle at build time, so never put secrets in them.

An invalid `NEXT_PUBLIC_RPC_URL` (not a URL, not `http`/`https`, or containing a username or password) stops the build with an error that names the variable. When you point the app at another network, set the RPC URL and the passphrase together.

## Deploying

Any host that runs Next.js works. On Vercel, import the repository, set the root directory to `apps/web`, enable access to files outside the root directory (npm workspaces), and add the variables above.
