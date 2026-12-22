# Standing Order keeper

A small TypeScript bot that scans `subscription-manager` subscriptions and calls `charge` for every one that is due. The contract's `charge` is permissionless, so the keeper holds no privileges: its account only pays transaction fees.

## Setup

Requires Node 20+. From the repository root:

```bash
npm install
cp apps/keeper/.env.example apps/keeper/.env
```

Create a dedicated, funded testnet account and put its secret in `apps/keeper/.env`:

```bash
stellar keys generate keeper --network testnet --fund
stellar keys secret keeper
```

## Run

```bash
DRY_RUN=true npm run once -w apps/keeper   # simulate due charges, send nothing
npm run once -w apps/keeper -- --dry-run
npm run dev -w apps/keeper                 # poll forever (tsx)
npm run build -w apps/keeper && npm run start -w apps/keeper
```

**Dry run.** With `--dry-run` or `DRY_RUN=true`, the keeper does everything a real pass does except submit: for each due subscription it builds the same `charge` transaction and simulates it on the RPC, then logs the expected result. Nothing is signed or sent, so the keeper account pays nothing and its sequence number doesn't change. Each due subscription produces one line:

| Log line | Meaning |
| --- | --- |
| `dry run: charge would succeed` (`info`, with `minResourceFee`) | A real pass would charge it. |
| `dry run: charge would fail` (`warn`, with `code` such as `Contract#8` and `reason` such as `PaymentFailed`) | A real pass would fail with this contract error; `reason` is the error name from `contracts/subscription-manager/src/errors.rs`. Common ones: `PaymentFailed` (allowance or balance too low), `ContractPaused`. |
| `dry run: charge simulation failed` (`warn`, with `error`) | The simulation itself couldn't run, for example the RPC was unreachable. |

## Run with Docker

`apps/keeper/Dockerfile` builds the keeper with the same workspace scripts (`npm ci`, `npm run build -w apps/keeper`) and runs `node dist/index.js`. Build it **from the repository root**, because the npm workspace lockfile lives there:

```bash
docker build -f apps/keeper/Dockerfile -t standing-order-keeper .
```

The image contains no configuration and no secrets. `apps/keeper/Dockerfile.dockerignore` keeps `.env` files, keys, `node_modules` and `target/` out of the build context. Supply the [configuration](#configuration) at run time, for example from an env file that only your user can read:

```bash
install -m 600 /dev/null ~/.config/standing-order-keeper.env
$EDITOR ~/.config/standing-order-keeper.env   # STELLAR_RPC_URL=..., KEEPER_SECRET=..., etc.

# one dry-run pass: logs due subscriptions, sends nothing
docker run --rm --env-file ~/.config/standing-order-keeper.env -e DRY_RUN=true standing-order-keeper --once

# long-running keeper that polls every POLL_INTERVAL_SECONDS
docker run -d --name standing-order-keeper --restart unless-stopped \
  --env-file ~/.config/standing-order-keeper.env standing-order-keeper
docker logs -f standing-order-keeper
```

On `SIGTERM` the keeper stops after the current pass. Docker kills the container 10 seconds after `docker stop`, so use `docker stop -t 60 standing-order-keeper` to let a long pass finish. Stopping mid-pass is safe anyway: each `charge` is its own transaction, and the next run picks up whatever is still due. The env file uses plain `KEY=value` lines with no quotes, because Docker passes the rest of each line through as-is. The container runs as the unprivileged `node` user and only needs outbound HTTPS to the RPC endpoint.

## Scheduled runs

Instead of a long-running process, you can run one pass (`--once`) on a schedule. Pick an interval no shorter than the time a pass takes. One pass a few minutes apart is plenty for monthly plans, because `charge` stays due until someone calls it.

**cron** (every 5 minutes, using the Docker image and the env file above):

```cron
*/5 * * * * docker run --rm --env-file /home/keeper/.config/standing-order-keeper.env standing-order-keeper --once >> /var/log/standing-order-keeper.log 2>&1
```

**systemd** timer, without Docker, from a checkout where `npm ci && npm run build -w apps/keeper` has been run. Keep the configuration in a root-owned `0600` file referenced by `EnvironmentFile=`, so the secret never appears in the unit, the command line or `ps` output:

```ini
# /etc/systemd/system/standing-order-keeper.service
[Unit]
Description=Standing Order keeper (one pass)
Wants=network-online.target
After=network-online.target

[Service]
Type=oneshot
User=keeper
WorkingDirectory=/opt/standing-order/apps/keeper
EnvironmentFile=/etc/standing-order/keeper.env
ExecStart=/usr/bin/node dist/index.js --once
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
```

```ini
# /etc/systemd/system/standing-order-keeper.timer
[Unit]
Description=Run the Standing Order keeper every 5 minutes

[Timer]
OnBootSec=1min
OnUnitActiveSec=5min

[Install]
WantedBy=timers.target
```

```bash
sudo install -d -m 700 /etc/standing-order
sudo install -m 600 -o root -g root keeper.env /etc/standing-order/keeper.env
sudo systemctl daemon-reload
sudo systemctl enable --now standing-order-keeper.timer
journalctl -u standing-order-keeper.service -f
```

systemd reads `EnvironmentFile=` as root before it drops to `User=keeper`, so the file can stay root-only.

## Configuration

| Variable                | Default | Description                                         |
| ----------------------- | ------- | --------------------------------------------------- |
| `STELLAR_RPC_URL`       | -       | Soroban RPC endpoint                                |
| `NETWORK_PASSPHRASE`    | -       | Network passphrase                                  |
| `CONTRACT_ID`           | -       | Deployed `subscription-manager` contract id (C... address) |
| `KEEPER_SECRET`         | -       | Secret key of the fee-paying keeper account (S... seed) |
| `POLL_INTERVAL_SECONDS` | 60      | Seconds between passes                              |
| `MAX_CHARGES_PER_TICK`  | 25      | Upper bound of charge transactions per pass         |
| `DRY_RUN`               | false   | Log due subscriptions without submitting charges. `--dry-run` overrides `DRY_RUN=false`. |

## How it works

1. `subscription_count` gives the highest subscription id.
2. For each id, `is_due` is simulated (read-only).
3. Due subscriptions get a `charge` transaction. A failure, for example `PaymentFailed` when an allowance ran out, is logged and the pass continues.

Known limits (good contributor issues): full scan every pass, no retry/backoff, no metrics, no unit tests yet.

## Security

Never commit `.env`. The keeper account cannot move subscriber funds except through the contract's `charge`, but treat its secret like any key.

## Event-driven indexing

The keeper no longer scans `1..subscription_count()` on every pass. Instead, it ingests the contract's events (see [`docs/EVENT_SCHEMA.md`](../../docs/EVENT_SCHEMA.md)) and maintains a **candidate set** of active subscription ids.

### Event source

The keeper subscribes to four Soroban contract events emitted by `subscription-manager`, filtered by contract id and by topic 0:

| Event | Topic 0 | Effect on candidates |
| --- | --- | --- |
| `Subscribed` | `subscribed` | add `sub_id` |
| `Cancelled` | `cancelled` | remove `sub_id` |
| `PlanDeactivated` | `plan_deactivated` | logged; `is_due` short-circuits inactive plans |
| `Charged` | `charged` | no change (subscription stays active) |

Events are fetched via `Soroban RPC getEvents` in `apps/keeper/src/chain.ts` (`StellarChain.getEvents`). Each event is normalized to a `KeeperEvent` with a stable dedupe key `txHash:eventIndex`.

### State persistence

State lives in a small JSON file (default `./.keeper-state.json`, override with `KEEPER_STATE_PATH`). It is written atomically (temp file + rename) after every tick, and contains:

```json
{
  "cursor": 123456,
  "lastEventId": "abc...:0",
  "candidates": ["1", "2", "42"]
}
```

- `cursor` — highest ledger fully ingested.
- `lastEventId` — last event id processed in `cursor` (same-ledger dedupe).
- `candidates` — active subscription ids the keeper will consider for charging.

Because writes are atomic, a crash mid-tick leaves the previous state intact and the next tick re-processes the same events; `applyEvent` is idempotent.

### Recovery behavior

| Situation | Behavior |
| --- | --- |
| No state file (first run) | Bootstrap scan of the last `DEFAULT_BACKFILL_WINDOW` ledgers (~7 days). Older subscriptions are not discovered by events. Run `--reconcile` once after a first deploy to seed the candidate set. |
| Cursor present, gap ≤ `DEFAULT_GAP_WINDOW` (~1 day) | Normal incremental scan from `cursor + 1`. |
| Cursor present, gap > `DEFAULT_GAP_WINDOW` | Gap detected, log a warning, re-scan the gap window. If the gap exceeds the RPC's event retention, run `--reconcile`. |
| `--reconcile` flag | Ignores events; rebuilds candidates from a full `1..subscription_count()` scan. Safe to run anytime. |
| `--force-backfill` flag | Re-runs the bootstrap scan even when a cursor exists. |

The RPC's event retention window is network-defined; production deployments should either run the keeper continuously or schedule `--reconcile` periodically to guarantee no subscription is missed.

### Several contracts in one process

Set `CONTRACT_IDS` to a comma-separated list of contract ids to serve several deployments (for example several testnet instances) from one keeper process. `CONTRACT_ID` keeps working for a single contract; setting both is a configuration error.

```bash
CONTRACT_IDS=CDQLKZDCNTWQS7BFFTILQQEG37K2OV5HV2GR6A5QZZZUUNWER7UQPEH4,CC35ZGUDYXYVX3JLP4WK5SS4WTTY45ZLI6V53YY7DFOTJACCK5BTN56D
```

- **Own state file per contract**, derived from its id next to `KEEPER_STATE_PATH`: `.keeper-state.json` becomes `.keeper-state.<CONTRACT_ID>.json`. With `CONTRACT_ID` the path is used unchanged, so existing deployments keep their cursor. To move a single-contract deployment to `CONTRACT_IDS` without a new bootstrap scan, rename its file to the derived name first.
- **Failures are isolated.** Each pass handles the contracts in order. If one contract's tick, reconcile or state save fails, the error is logged with its `contract` and the next contract still runs. A contract whose state file can't be loaded is skipped with an error, and the others start; the keeper exits only if none can be loaded.
- **Shared settings.** Every log line carries a `contract` field. One `KEEPER_SECRET` pays the fees for all contracts, so fund it accordingly. `MAX_CHARGES_PER_TICK` applies to each contract separately.

### Running with indexing

```bash
npm run dev -w apps/keeper                      # event-driven, persists .keeper-state.json
KEEPER_STATE_PATH=/var/lib/keeper/state.json \
  npm run dev -w apps/keeper                    # custom state location
npm run dev -w apps/keeper -- --reconcile       # rebuild candidates from full scan
npm run dev -w apps/keeper -- --force-backfill  # re-run bootstrap scan
```

### Tests

Run the keeper tests and type check from the repository root:

```bash
npm test -w apps/keeper
npm run typecheck -w apps/keeper
```

`apps/keeper/src/keeper.test.ts` uses an in-memory `FakeChain` to cover event ingestion, duplicate events, cancellation, due filtering, dry-run behavior, charge limits, continuation after fake `isDue`/`charge` failures, cursor persistence across restart, gap recovery, bootstrap scanning, and idempotency.
