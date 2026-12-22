# Keeper operations runbook

This guide is for anyone running the keeper in `apps/keeper` for real. The [keeper README](../apps/keeper/README.md) covers what it is and how to start it. This page covers keeping it running: funding, the key, logs, alerts, the state file, choosing an RPC provider and upgrades.

Every command below was run against testnet, with the v0.2.0 instance from [deployments/testnet.md](deployments/testnet.md). The log lines are real output, shortened where marked `…`.

## What the keeper can and cannot do

`charge` is permissionless. The keeper account signs and pays the transaction fee, nothing else. It cannot choose who is paid, how much or when; the plan fixes all three ([THREAT_MODEL.md](THREAT_MODEL.md), keeper row). A stolen keeper key therefore costs you the account's XLM balance and nothing more. Treat it as a hot wallet holding only fee money.

## 1. Fund the keeper account

Use a dedicated account that holds nothing else.

```sh
stellar keys generate keeper --network testnet --fund   # testnet only: Friendbot funds it
stellar keys address keeper
```

On mainnet there is no Friendbot. Send XLM from another account, and keep at least the 1 XLM base reserve plus fees for your expected charges.

Check the balance:

```sh
curl -s "https://horizon-testnet.stellar.org/accounts/$(stellar keys address keeper)" \
  | jq -r '.balances[] | select(.asset_type=="native") | .balance'
```

Each `charge` is one Soroban transaction. Size the balance from the fee your RPC reports for a simulated `charge`, times `MAX_CHARGES_PER_TICK`, times passes per day, and top up well before it runs out. A keeper that can't pay fees logs `charge failed` for every due subscription (see [Logs](#3-log-messages)).

## 2. Handle and rotate the key

- Keep `KEEPER_SECRET` only in the environment: an `.env` file with mode `0600`, a Docker `--env-file`, or a root-owned systemd `EnvironmentFile=`. The README's [Run with Docker](../apps/keeper/README.md#run-with-docker) and [Scheduled runs](../apps/keeper/README.md#scheduled-runs) sections show each. Never pass it as a command-line flag, where `ps` shows it.
- The keeper never prints the secret. `keeper started` logs only the public key.
- Never reuse the key for an admin, merchant or subscriber account.

To rotate the key (routinely, or right away if it may have leaked):

1. Create and fund a new account: `stellar keys generate keeper2 --network testnet --fund`.
2. Put the new secret in the env file and restart the keeper. Check that `keeper started` shows the new `keeper` address.
3. Move what is left on the old account to the new one, then stop using the old one:

   ```sh
   stellar tx new account-merge --source-account keeper \
     --account "$(stellar keys address keeper2)" --network testnet
   ```

No contract state refers to the keeper address, so rotation needs no on-chain change and loses no state.

## 3. Log messages

The keeper writes one JSON object per line: `time`, `level`, `msg` and fields. `error` lines go to stderr, everything else to stdout. This table lists every message in `apps/keeper/src`.

| `msg` | Level | Fields | Meaning | Action |
| ----- | ----- | ------ | ------- | ------ |
| `keeper started` | info | `contract`, `keeper`, `dryRun`, `once`, `cursor`, `candidates`, `statePath` | Startup, after loading config and state | Check `contract` and `keeper` are what you expect |
| `bootstrap event scan` | info | `fromLedger`, `toLedger` | No cursor yet (or `--force-backfill`): scanning about the last 7 days of events | None; see [state cursor](#5-the-state-cursor-after-a-restart) |
| `event gap detected, backfilling` | warn | `cursor`, `latest`, `fromLedger` | The cursor is more than about one day behind; only the last day is re-scanned | Expected after downtime. Over a day of downtime may have missed new subscriptions |
| `ingested events` | info | `applied`, `cursor` | New `subscribed` / `cancelled` / `plan_deactivated` / `charged` events were applied | None |
| `charge limit reached for this tick` | info | `limit` | `MAX_CHARGES_PER_TICK` charges sent; the rest wait for the next pass | If it shows up every pass, raise the limit or poll more often |
| `is_due check failed` | warn | `subId`, `error` | The read-only `is_due` simulation failed for one subscription | Isolated: ignore. Every id failing: RPC trouble |
| `dry run: subscription is due` | info | `subId` | Dry run: this one would be charged | None |
| `charged subscription` | info | `subId`, `hash` | `charge` was submitted and succeeded | None |
| `charge failed` | warn | `subId`, `error` | `charge` failed, e.g. `PaymentFailed` (allowance or balance ran out) or a fee problem | Isolated: the subscriber's problem. All failing: check the keeper's balance and RPC |
| `tick complete` | info | `checked`, `due`, `charged`, `failed`, `events`, `cursor` | One pass finished and the state file was saved | Track `failed` and `cursor` |
| `tick failed` | error | `error` | The pass threw before finishing, usually reading events from RPC. State was not saved | Alert if it repeats (below) |
| `shutdown requested` | info | `signal` | `SIGINT` / `SIGTERM`; the keeper stops after the current pass | None |
| `keeper stopped` | info | `cursor` | Clean exit after saving state | None |
| `fatal` | error | `error` | Startup failed (bad config, unreadable state file); exits with code 1 | Fix the config or state file |

A healthy `--once` dry run on testnet looks like this:

```console
$ npx tsx src/index.ts --once --dry-run
{"time":"…","level":"info","msg":"keeper started","contract":"CDQLKZ…","keeper":"GCKEBM…","dryRun":true,"once":true,"cursor":6364456,…}
{"time":"…","level":"info","msg":"tick complete","checked":0,"due":0,"charged":0,"failed":0,"events":0,"cursor":6364457}
{"time":"…","level":"info","msg":"keeper stopped","cursor":6364457}
```

## 4. What to alert on

| Condition | Why |
| --------- | --- |
| No `tick complete` for 3 × `POLL_INTERVAL_SECONDS` (or 3 scheduled runs) | The keeper is down, stuck or failing every pass |
| `tick failed` on several passes in a row | RPC outage, or a cursor outside the RPC's retention (below) |
| `tick complete` with `failed` equal to `checked` and `checked > 0` | Every charge is failing: usually an empty keeper account or a broken RPC |
| `cursor` in `tick complete` not increasing | Events are not being read |
| Keeper balance below a few days of fees | Charges will start failing |
| `fatal` | The process exited and will not retry |

The keeper doesn't exit non-zero after a failed `--once` pass today, so a scheduler (cron, systemd timer) can't use the exit code to alert. Alert on the log lines instead. Example with `jq` on a JSON log file:

```sh
jq -c 'select(.msg=="tick failed" or .msg=="fatal" or (.msg=="tick complete" and .failed>0))' /var/log/standing-order-keeper.log
```

## 5. The state cursor after a restart

State lives in `KEEPER_STATE_PATH` (default `./.keeper-state.json` in the working directory). It holds `cursor` (last ledger fully read), `lastEventId` and `candidates` (subscription ids the keeper charges from). It's written atomically after every successful pass, so killing the keeper mid-pass is safe: the next run repeats that pass, and applying events is idempotent. Keep the file on persistent storage, for example a Docker volume. The image has none by default, so a container without one starts fresh every run.

After a restart:

| Downtime | What happens |
| -------- | ------------ |
| Under about 1 day (`DEFAULT_GAP_WINDOW`, 17,280 ledgers) | Continues from `cursor + 1`. Nothing is missed |
| Over about 1 day | `event gap detected, backfilling` and only the last ~1 day is read. Subscriptions created during the rest of the downtime are not picked up |
| No state file | `bootstrap event scan` of the last ~7 days (`DEFAULT_BACKFILL_WINDOW`, 120,960 ledgers). Older subscriptions are not picked up |

### Known issues (as of this writing)

- **Bootstrap fails on the public testnet RPC.** Testnet keeps exactly 120,960 ledgers of events, so a 120,960-ledger bootstrap starts a couple of ledgers before the oldest one the RPC has and every pass fails with `tick failed` (the RPC's `startLedger must be within the ledger range` message currently logs as `"[object Object]"`). You can confirm the RPC's range with:

  ```sh
  curl -s -X POST https://soroban-testnet.stellar.org -H 'content-type: application/json' \
    -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' | jq .result
  ```

  Workaround: seed the state file with a cursor inside the range, then start the keeper. It then takes the gap path (last ~1 day) instead of the bootstrap:

  ```sh
  OLDEST=$(curl -s -X POST https://soroban-testnet.stellar.org -H 'content-type: application/json' \
    -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' | jq .result.oldestLedger)
  printf '{"cursor": %d, "lastEventId": null, "candidates": []}\n' $((OLDEST + 100)) > "$KEEPER_STATE_PATH"
  ```

  Subscriptions older than a day are not picked up this way; add their ids to `candidates` by hand (as strings, e.g. `["1","2"]`). The keeper checks `is_due` before charging, so an id that is cancelled or not due is skipped.
- **`--reconcile` exits with `fatal` / `chain.subscriptionCount is not a function`.** The full-scan recovery the README describes isn't wired to the chain client yet. Until it is, use the hand-seeded `candidates` above.

## 6. Choosing an RPC provider

- The keeper needs `getLatestLedger`, `getEvents`, `simulateTransaction`, `sendTransaction` and `getTransaction`. Any Stellar RPC provides them.
- **Retention:** how many ledgers of events the provider keeps (see `ledgerRetentionWindow` from `getHealth`). The keeper's windows assume at least 7 days; less than that makes the bootstrap fail as above.
- **Rate limits:** each pass makes about one `is_due` simulation per candidate plus one transaction per due subscription.
- `https://soroban-testnet.stellar.org` is fine for testnet. For mainnet, use a provider with an SLA or your own `stellar-rpc` node. The [Stellar docs](https://developers.stellar.org/docs/data/apis/rpc/providers) list providers.
- `STELLAR_RPC_URL` and `NETWORK_PASSPHRASE` must match: testnet is `Test SDF Network ; September 2015`, mainnet is `Public Global Stellar Network ; September 2015`.

## 7. Upgrading

1. Read [CHANGELOG.md](../CHANGELOG.md) for keeper changes, new environment variables and state-file changes.
2. Stop the keeper with `SIGTERM` and let the current pass finish (`docker stop -t 60 …`, or `systemctl stop`).
3. Back up the state file: `cp "$KEEPER_STATE_PATH" "$KEEPER_STATE_PATH.bak"`.
4. Update and rebuild: `git pull && npm ci && npm run build -w apps/keeper`, or rebuild the image with `docker build -f apps/keeper/Dockerfile -t standing-order-keeper .`.
5. Run one dry pass against the same state file: `DRY_RUN=true npm run once -w apps/keeper`. Check `keeper started` shows the expected `cursor` and `tick complete` follows.
6. Start the keeper again.

If the contract is redeployed (new `CONTRACT_ID`), start with a **new** state file. The old cursor and candidates belong to the old contract.
