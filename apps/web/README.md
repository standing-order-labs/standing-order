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

## Configuration

| Variable | Default | Description |
| -------- | ------- | ----------- |
| `NEXT_PUBLIC_NETWORK` | `testnet` | Network name shown on the page |
| `NEXT_PUBLIC_CONTRACT_ID` | none | Contract id to display |
| `NEXT_PUBLIC_EXPLORER_BASE` | stellar.expert for the network | Explorer base URL |

`NEXT_PUBLIC_*` values are embedded in the browser bundle at build time, so never put secrets in them.

## Deploying

Any host that runs Next.js works. On Vercel, import the repository, set the root directory to `apps/web`, enable access to files outside the root directory (npm workspaces), and add the three variables above.
