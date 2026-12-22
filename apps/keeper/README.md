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

## Version in the startup log

The `keeper started` log line includes the keeper's `version` (from `apps/keeper/package.json`) and, when the `GIT_COMMIT` environment variable is set, the `commit` it was built from, so a bug report can name the exact build:

```json
{"level":"info","msg":"keeper started","version":"0.1.0","commit":"3f9c2ab","contract":"C...","keeper":"G..."}
```

The Docker image takes it as a build argument (`docker build --build-arg GIT_COMMIT=$(git rev-parse --short HEAD) -f apps/keeper/Dockerfile -t standing-order-keeper .`). Outside Docker, export `GIT_COMMIT` yourself. Only a plain revision string (letters, digits, `.`, `_`, `/`, `-`, at most 64 characters) is logged; any other value is ignored. Without it, the line has no `commit` field.

## Failure alerts (optional webhook)

Set `WEBHOOK_URL` to get a JSON `POST` when a subscription keeps failing, instead of finding out from the logs. It is off by default.

| Variable | Default | Description |
| --- | --- | --- |
| `WEBHOOK_URL` | unset (off) | `https://` URL to notify. Any other scheme is rejected at startup. |
| `FAILURE_ALERT_THRESHOLD` | 5 | Consecutive failing ticks of one subscription (its `is_due` check or its `charge` failed) before an alert is sent. A successful tick resets the count. |

**Exactly what leaves the process** is this body, with these three fields and nothing else:

```json
{"subscriptionId":"42","errorCode":"Contract#8","keeperPublicKey":"GBRP..."}
```

`errorCode` is a short code, never the error message: a contract error such as `Contract#8` (`PaymentFailed`, see `contracts/subscription-manager/src/errors.rs`), or one of `SEND_ERROR`, `TRY_AGAIN_LATER`, `TX_FAILED`, `TX_TIMEOUT`, `SIMULATION_FAILED` or `UNKNOWN`. No secret, configuration value, error text or stack trace is ever sent. The request carries only a `content-type: application/json` header.

- **Never blocks the keeper.** Alerts are sent in the background; each request times out after 5 seconds and doesn't follow redirects. A failed or rejected request is logged as a warning and not retried.
- **At most one alert per subscription per hour**, however long it keeps failing.
- **The URL stays private.** Webhook URLs often embed a token, so the keeper logs only the webhook's host, never the full URL, path or query. Keep `WEBHOOK_URL` in the same protected env file as `KEEPER_SECRET`.
- **Streaks are in memory.** Counts restart when the keeper restarts, and alerts need the long-running mode: with `--once` each process sees only one tick.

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

**User, state volume and health check.** The container runs as the unprivileged `node` user (uid 1000), never root. Its state file is `/data/keeper-state.json` on the `/data` volume (`KEEPER_STATE_PATH`), so the cursor survives replacing the container; mount a named volume there, for example `-v standing-order-keeper-state:/data`. Without a mount, Docker creates an anonymous volume that `docker rm -v` deletes. After every tick the keeper touches a heartbeat file (`KEEPER_HEARTBEAT_PATH`, `/tmp/keeper-heartbeat` in the image), and the image's `HEALTHCHECK` (`node dist/healthcheck.js`) reports the container **unhealthy** when that file is older than three poll intervals (`3 × POLL_INTERVAL_SECONDS`), i.e. the loop is stuck. The first check runs after a 5-minute start period, which covers the first tick's bootstrap scan. `docker inspect --format '{{.State.Health.Status}}' standing-order-keeper` shows the result; outside Docker, set `KEEPER_HEARTBEAT_PATH` to get the same file for your own monitoring.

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

On `SIGINT` or `SIGTERM`, the keeper finishes the charge currently in flight, then exits without starting another charge. A second signal forces immediate exit. `SHUTDOWN_GRACE_SECONDS` (default `30`) bounds graceful shutdown; if it expires, the keeper logs the timeout and exits. Docker kills the container 10 seconds after `docker stop`, so use `docker stop -t 60 standing-order-keeper` to allow a long in-flight charge to finish. Stopping mid-pass is safe: each `charge` is its own transaction, and the next run picks up whatever is still due. The env file uses plain `KEY=value` lines with no quotes, because Docker passes the rest of each line through as-is. The container runs as the unprivileged `node` user and only needs outbound HTTPS to the RPC endpoint.

**Docker Compose.** [`docker-compose.example.yml`](docker-compose.example.yml) runs the same image with the `.env` file in this directory and keeps the state file on a named volume (`keeper-state`, mounted at `/data`, `KEEPER_STATE_PATH=/data/keeper-state.json`), so the cursor survives `docker compose down`, upgrades and rebuilds. A one-shot `state-init` service hands the fresh volume to the `node` user before the keeper starts. Every setting is commented in the file. Use a testnet-only key. From `apps/keeper`:

```bash
cp docker-compose.example.yml docker-compose.yml
chmod 600 .env
docker compose run --rm keeper --once --dry-run   # one pass, sends nothing
docker compose up -d                              # long-running keeper
```

`docker compose down --volumes` deletes the state volume, which resets the keeper to a first run (see [Recovery behavior](#recovery-behavior)).

## Scheduled runs

Instead of a long-running process, you can run one pass (`--once`) on a schedule. Pick an interval no shorter than the time a pass takes. One pass a few minutes apart is plenty for monthly plans, because `charge` stays due until someone calls it.

**cron** (every 5 minutes, using the Docker image and the env file above):

```cron
*/5 * * * * docker run --rm --env-file /home/keeper/.config/standing-order-keeper.env standing-order-keeper --once >> /var/log/standing-order-keeper.log 2>&1
```

**Kubernetes** CronJob: [`deploy/cronjob.yaml`](deploy/cronjob.yaml) runs `--once` every 5 minutes with `concurrencyPolicy: Forbid`, so two passes never overlap. It includes a Secret for `KEEPER_SECRET` (or create it with `kubectl create secret generic`, as the file's header shows, to keep the key out of git), a ConfigMap for the other settings, and a PersistentVolumeClaim mounted at `/data` for the state file. The pod runs as the non-root `node` user (uid 1000, with `fsGroup` so the volume is writable), with a read-only root filesystem, all capabilities dropped and CPU and memory limits. Push the image to your own registry and set `image:` first. Check the files with `kubectl apply --dry-run=client -f deploy/cronjob.yaml`.

**GitHub Actions** schedule: [`docs/examples/keeper-schedule.yml`](../../docs/examples/keeper-schedule.yml) runs one pass from a fork of this repository, with `KEEPER_SECRET` as a repository secret and the other settings as repository variables. Its header explains the limits: runs at most every 5 minutes and often late, scheduled workflows are disabled after 60 days of repository inactivity, and there is no persistent disk, so the state file is kept in the Actions cache on a best-effort basis. Use only a dedicated testnet key, because anyone who can change the repository's workflows can read the secret.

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
| `POLL_INTERVAL_SECONDS`   | 60      | Seconds between passes                                                                    |
| `MAX_CHARGES_PER_TICK`    | 25      | Upper bound of charge transactions per pass                                               |
| `DRY_RUN`                 | false   | Log due subscriptions without submitting charges. `--dry-run` overrides `DRY_RUN=false`. |
| `RPC_MAX_ATTEMPTS`        | 4       | Maximum attempts per RPC call (1 initial attempt plus up to 3 retries)                    |
| `RPC_RETRY_BASE_DELAY_MS` | 500     | Initial backoff delay in milliseconds before the first retry                              |
| `RPC_RETRY_MAX_DELAY_MS`  | 5000    | Upper bound in milliseconds on the delay between retry attempts                           |
| `SHUTDOWN_GRACE_SECONDS`  | 30      | Maximum graceful shutdown wait before forced exit                                         |
| `HEALTH_HOST`           | 127.0.0.1 | Bind address for the HTTP `/healthz` server                                               |
| `HEALTH_PORT`           | 8080      | Port for the HTTP `/healthz` server (`0` disables the HTTP server)                        |
| `MIN_BALANCE_XLM`       | 5       | Warn when the keeper account holds less than this many XLM. |
| `LOG_LEVEL`             | info    | `debug`, `info`, `warn` or `error`. Lower levels are not printed. Any other value stops startup. |
| `POLL_JITTER_PERCENT`   | 0       | Randomize each sleep by up to this percentage either way (0-50), so keepers started together drift apart. |
| `FAILURE_THRESHOLD`     | 3       | Consecutive failed charges before a subscription backs off. |
| `FEE_STROOPS`           | 100     | Fee, in stroops, for every transaction the keeper builds. Raise it on a congested network. |
| `TX_TIMEOUT_SECONDS`    | 30      | Transaction validity window, in seconds, passed to `setTimeout`. Raise it alongside `FEE_STROOPS` if transactions expire before they confirm. |
| `OUTCOME_LOG_PATH`      | unset   | Append one JSON line per failed `is_due` check or failed `charge` to this file. Unset: nothing is opened or written. |
| `OUTCOME_LOG_SIGN`      | false   | Sign each outcome line with `KEEPER_SECRET` so it can be verified offline later. Has no effect if `OUTCOME_LOG_PATH` is unset. |

### Startup checks

- **Network.** Before anything is signed, the keeper asks the RPC for its network passphrase and compares it with `NETWORK_PASSPHRASE`. If they differ, for example a mainnet RPC with the testnet passphrase, it exits with code **2** and a message naming both values. Fix `STELLAR_RPC_URL` or `NETWORK_PASSPHRASE` so they name the same network.
- **Balance.** The keeper pays every charge's fee from its own account, so charges stop when it runs dry. At startup, and then once an hour while it runs, it reads the account's native balance. Below `MIN_BALANCE_XLM` it logs a `warn` naming the account's public key (never the secret). On testnet the warning includes a friendbot link to refill it. A failed balance read is logged and does not stop the keeper.

### Log levels

Logs are JSON lines. `LOG_LEVEL=debug` adds one line per subscription checked (`"msg":"is_due result"` with `subId` and `due`) and the balance on each check. It is useful when a subscription is not being charged, but noisy on large deployments. `warn` keeps only problems.

### Machine-readable result

`--json-summary` with `--once` prints the pass's result as the **last line** of output, one JSON object:

```bash
npm run once -w apps/keeper -- --json-summary | tail -n 1
# {"ok":true,"checked":3,"due":2,"charged":2,"failed":0,"events":0,"cursor":1234}
```

If the pass failed, the line is `{"ok":false,"error":"…"}`. Without the flag, output is unchanged.

### Exit codes for `--once`

| Code | Meaning |
| ---- | ------- |
| `0`  | The pass ran and no charge failed. |
| `1`  | At least one subscription could not be charged (its charge or `is_due` check failed), or the pass itself failed (for example the RPC was unreachable). |
| `2`  | Configuration error, such as a missing or invalid variable. Nothing was attempted. |

A scheduler (cron, a systemd timer, a CI job) can alert on a non-zero exit. A long-running keeper exits `0` when it is asked to stop.

### Backoff for failing subscriptions

A subscription whose charge keeps failing, for example because its subscriber revoked the allowance, would otherwise fail and pay fees on every pass. The state file records consecutive failures per subscription id. After `FAILURE_THRESHOLD` failures in a row it is skipped for 1, then 2, 4, 8 … passes, capped at 24 hours' worth of passes. One successful charge resets it. Skips are logged at debug (`LOG_LEVEL=debug`) and counted as `skipped` in each pass's result.

### Pruning

The state file only holds live subscriptions. A `cancelled` event removes its id, and a `plan_deactivated` event removes every subscription the keeper saw subscribe to that plan, along with any failure counters. Resubscribing creates a new id, which is added as usual. Subscriptions ingested before this version have no recorded plan, so they are left to `is_due` until they are cancelled.

## How it works

1. `latestLedger` and `getEvents` update the active candidate set from contract events (`reconcile` falls back to `subscription_count` when needed).
2. For each candidate id, `is_due` is simulated (read-only).
3. Due subscriptions get a `charge` transaction. A failure, for example `PaymentFailed` when an allowance ran out, is logged and the pass continues.

### Structured metrics

After each completed `tick`, the keeper emits a structured JSON metric line (`kind: "metric"`, `metric: "keeper.tick"`) to standard output via `logger.metric`:

| Field        | Description                                                |
| ------------ | ---------------------------------------------------------- |
| `checked`    | Candidate subscriptions evaluated with `is_due`            |
| `due`        | Subscriptions reported due                                 |
| `charged`    | Subscriptions successfully charged                         |
| `failed`     | Subscriptions that failed `is_due` or `charge`             |
| `events`     | New contract events ingested during the pass               |
| `cursor`     | Last processed ledger after the pass                       |
| `durationMs` | Elapsed tick duration in milliseconds                      |

### Health endpoint

In long-running mode (when `--once` is not set and `HEALTH_PORT > 0`), the keeper serves an HTTP health endpoint on `http://<HEALTH_HOST>:<HEALTH_PORT>/healthz` (default `http://127.0.0.1:8080/healthz`):

- **`GET /healthz` / `HEAD /healthz`**:
  - Returns **`200 OK`** (`status: "ok"`) while the keeper is running and has not failed its latest pass or begun shutting down.
  - Returns **`503 Service Unavailable`** (`status: "unhealthy"`, with `reason`) if the latest pass threw an error or the process received `SIGINT`/`SIGTERM` and is shutting down.
  - Response JSON includes `status`, optional `reason`, `startedAt`, `lastTickAt`, and `lastTick` (`TickResult` counters), and never exposes secrets or environment configuration.
- Other paths return **`404 Not Found`**; methods other than `GET` and `HEAD` return **`405 Method Not Allowed`**.

### Retry and backoff

Each RPC call (`latestLedger`, `getEvents`, `isDue`, `charge`, and `subscriptionCount` during `--reconcile`) is wrapped in bounded exponential backoff:

- **Attempt limit and delay bound**: A call runs at most `RPC_MAX_ATTEMPTS` times (default `4`). Before retry `n` (`1`-indexed), the keeper waits `min(RPC_RETRY_MAX_DELAY_MS, RPC_RETRY_BASE_DELAY_MS * 2^(n - 1))` ms (with defaults: `500ms`, `1000ms`, `2000ms`, capped at `5000ms`). `RPC_RETRY_MAX_DELAY_MS` must be `>= RPC_RETRY_BASE_DELAY_MS`.
- **Transient vs. permanent errors**:
  - **Retried (transient)**: Network/socket errors (`ECONNRESET`, `ECONNREFUSED`, `ETIMEDOUT`, `ENOTFOUND`, `EAI_AGAIN`, fetch/abort timeouts), HTTP `408`/`425`/`429`/`5xx`, JSON-RPC internal/server errors (`-32603`, `-32000..-32099`), `sendTransaction` returning `TRY_AGAIN_LATER`, and transaction confirmation timeouts.
  - **Not retried (permanent)**: Simulation/contract failures (e.g., `PaymentFailed`, `NotDue`, `PlanInactive`), `sendTransaction` returning `ERROR`, on-chain `FAILED` transactions, HTTP `4xx` errors other than `408`/`425`/`429`, JSON-RPC invalid request/params (`-32600`, `-32601`, `-32602`, `-32700`), and unrecognized errors.
- **Per-subscription isolation**: If `isDue` or `charge` encounters a permanent error or exhausts `RPC_MAX_ATTEMPTS`, the failure is logged and counted, and the keeper continues processing the remaining subscriptions.

## Running more than one keeper

`charge` is permissionless, so nothing stops two keepers from both deciding the same subscription is due and both calling `charge` for it. The first call to actually land advances `next_charge`; the second reverts with the contract's `NotDue` error, because by the time it executes the subscription is no longer due. The keeper detects this specific revert (not just any charge failure) and logs it at `info` level instead of `warn`, and does not count it in `failed` — it is an expected outcome of running more than one keeper, not a sign that anything is broken. Any other charge error (for example `PaymentFailed` from an exhausted allowance) is still logged at `warn` and counted as a failure, exactly as before.

This makes it safe to run multiple keeper instances — on different machines, with different accounts, or on overlapping schedules — as a way to raise availability. Each instance pays its own transaction fees independently; the common case (the loser's `charge` reverts during simulation, before the transaction is ever submitted) costs the loser nothing, though a closer race where both transactions reach the network could still have the losing one charged a fee for a failed submission.

## Security

Never commit `.env`. The keeper account cannot move subscriber funds except through the contract's `charge`, but treat its secret like any key.

For day-to-day operation (funding, key rotation, what each log line means, alerts, restarts and upgrades) see the [keeper operations runbook](../../docs/KEEPER_OPERATIONS.md).

## Event-driven indexing

The keeper no longer scans `1..subscription_count()` on every pass. Instead, it ingests the contract's events (see [`docs/EVENT_SCHEMA.md`](../../docs/EVENT_SCHEMA.md)) and maintains a **candidate set** of active subscription ids.

### Event source

The keeper subscribes to four Soroban contract events emitted by `subscription-manager`, filtered by contract id and by topic 0:

| Event | Topic 0 | Effect on candidates |
| --- | --- | --- |
| `Subscribed` | `subscribed` | add `sub_id` |
| `Cancelled` | `cancelled` | remove `sub_id` |
| `PlanDeactivated` | `plan_deactivated` | drops that plan's subscriptions from the candidate set (see Pruning) |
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

**Format version and atomic writes.** Every file the keeper writes has a `"version"` field (currently `1`). On load, an older file, including one written before the field existed, is migrated in memory and keeps its cursor; it is rewritten in the current format at the next save. A file with a version newer than this keeper understands is refused with an error that names the file and both versions, and is left untouched, so a downgraded keeper can't overwrite a newer keeper's progress. Saves write a uniquely named temporary file in the same directory, flush it to disk, then rename it over the state file (retrying briefly on Windows while another process holds the file open). If anything fails before the rename, the old file stays as it was and the temporary file is removed.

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

### Outcome log

By default a failed `is_due` check or failed `charge` only appears in the process log (`log.warn`), which is not durable. Setting `OUTCOME_LOG_PATH` makes the keeper also append one append-only JSON line per failure, so a merchant and a subscriber have something to compare notes against after a dispute:

```bash
OUTCOME_LOG_PATH=/var/log/standing-order-keeper/outcomes.jsonl npm run dev -w apps/keeper
```

Each line looks like:

```json
{"time":"2026-12-19T10:00:00.000Z","subscriptionId":"42","step":"charge","error":"charge failed for 42","ledger":123456}
```

Set `OUTCOME_LOG_SIGN=true` to also sign each line with `KEEPER_SECRET` (the same key the keeper already uses to sign transactions — no separate key is generated) and embed the signing public key in the line. Verify a log file offline, without network access, at any time:

```bash
npm run verify-outcome-log -w apps/keeper -- /var/log/standing-order-keeper/outcomes.jsonl
```

It recomputes each signed line's signature from its own `time`/`subscriptionId`/`step`/`error`/`ledger` fields and reports which lines verify, which fail, and which were written unsigned.

**What a signed record proves:** whoever held the private key for the embedded public key produced that exact line, with those exact field values, at some point. Mutating any field after the fact breaks the signature.

**What it does not prove:**

- That the chain state the keeper claims to have observed (the failure, the ledger) was actually correct at that moment — the keeper is self-reporting what it saw, not citing a chain-verifiable proof.
- That the operator ran the keeper continuously, or at all — a missing record proves nothing, since nothing stops someone from not running it or from deleting the file (append-only is this tool's own behavior, not something enforced against whoever controls the filesystem).
- Anything, if `KEEPER_SECRET` itself is compromised: the same key both authorizes charges and signs these records, so a compromised key can forge outcome lines just as easily as it can submit transactions.

See `docs/THREAT_MODEL.md` for how this fits into the project's broader threat model (short version: it is explicitly out of scope for the contract's own guarantees, in the same way the rest of keeper deployment security is).

### Tests

Run the keeper tests, type check, and build from the repository root:

```bash
npm test -w apps/keeper
npm run typecheck -w apps/keeper
npm run build -w apps/keeper
```

`apps/keeper/src/keeper.test.ts` uses an in-memory `FakeChain` to cover event ingestion, duplicate events, cancellation, due filtering, dry-run behavior, charge limits, continuation after fake `isDue`/`charge` failures, structured `keeper.tick` metrics, the `/healthz` endpoint, the outcome log, transient RPC retries with bounded exponential backoff, retry exhaustion, non-retryable permanent errors, cursor persistence across restart, gap recovery, bootstrap scanning, and idempotency.
