# Local Stellar network

A local standalone network is useful when Testnet is slow or when a development
change should not touch a shared deployment. The commands below use Docker's
Stellar quickstart image and the repository's existing build and deployment
scripts. They are for development only; use a separate identity and never place
a valuable secret in a local `.env` file.

## Prerequisites

Install Docker Desktop (Windows or macOS) or Docker Engine (Linux), the
`stellar-cli` 25.2 or newer, Rust with the `wasm32v1-none` target, and Git. On
Windows, run the commands from WSL or Git Bash. Docker Desktop must be running,
and the repository must be on a filesystem visible to that shell.

## Start the standalone network

Pull and run the testing quickstart image. The command keeps the node in the
foreground so its logs show ledger closure and RPC errors:

```sh
docker run --rm -it \
  -p 8000:8000 \
  stellar/quickstart:testing \
  --standalone --enable-soroban-rpc
```

Leave this terminal open. The local RPC endpoint is
`http://localhost:8000/soroban/rpc`, and the standalone network passphrase is
`Standalone Network ; February 2017`. In a second terminal, register both with
the CLI. The friendbot entry lets `stellar keys generate --fund` fund a local
identity when the CLI version supports that option:

```sh
stellar network add local \
  --rpc-url http://localhost:8000/soroban/rpc \
  --network-passphrase "Standalone Network ; February 2017" \
  --friendbot-url http://localhost:8000/friendbot
```

Check that the RPC answers before building a contract:

```sh
stellar network latest-ledger --network local
```

If your CLI does not accept `--friendbot-url` on `network add`, add the network
with the RPC and passphrase, then fund the account by opening
`http://localhost:8000/friendbot?addr=<ACCOUNT_ADDRESS>` or by using the
quickstart's documented friendbot endpoint. Do not substitute the Testnet
passphrase: a passphrase mismatch makes the CLI reject otherwise valid XDR.

## Fund a deployer and deploy

Generate a disposable local identity and fund it from the standalone friendbot:

```sh
stellar keys generate local-deployer --network local --fund
stellar keys address local-deployer
```

From the repository root, build the optimized WASM and deploy it. The deploy
script passes the deployer address to the constructor, so the contract is
initialized atomically; there is no separate `init_admin` call in this release.

```sh
./scripts/build.sh subscription-manager
./scripts/deploy.sh subscription-manager local local-deployer
```

Copy the printed contract ID into `LOCAL_CONTRACT_ID` for the remaining commands.
The setup script verifies the constructor admin and allow-lists native XLM's
asset contract. Its fourth argument is the network name, so it must be `local`:

```sh
LOCAL_CONTRACT_ID="<CONTRACT_ID_FROM_DEPLOY>"
./scripts/testnet-setup.sh "$LOCAL_CONTRACT_ID" local-deployer "" local
stellar contract invoke --id "$LOCAL_CONTRACT_ID" --network local --send no -- get_admin
stellar contract invoke --id "$LOCAL_CONTRACT_ID" --network local --send no -- is_paused
```

The script name is retained for compatibility with Testnet; it does not mean
that the command contacts Testnet when the fourth argument is `local`.

## Connect SDK and keeper tools

Use the local RPC and passphrase explicitly in any client. Do not use the SDK's
testnet defaults for this network. The keeper requires the same pair:

```sh
export STELLAR_RPC_URL=http://localhost:8000/soroban/rpc
export NETWORK_PASSPHRASE='Standalone Network ; February 2017'
export CONTRACT_ID="$LOCAL_CONTRACT_ID"
export KEEPER_SECRET='<local-test-secret>'
```

Only use a disposable local secret. The local network has no real value, but a
secret committed to the repository can still be reused accidentally elsewhere.

## Reset the network

The command above uses an ephemeral container. Stop it with `Ctrl-C`; the ledger
and all deployed contracts disappear when the container exits. Start the same
command again for a clean chain and redeploy from scratch. If you run the image
with a named volume for faster restarts, remove that volume deliberately when a
clean state is needed:

```sh
docker ps --filter ancestor=stellar/quickstart:testing
docker volume ls
docker volume rm <LOCAL_STELLAR_VOLUME>
```

Never remove a volume until you have confirmed it belongs to the local quickstart
node. A reset invalidates every local contract ID, account balance and transaction
hash; rebuild and rerun the deployment after resetting.

## Common errors

- **Port 8000 is already allocated:** stop the old quickstart container or map a
  different host port, then use that host port in the RPC and friendbot URLs.
- **`network passphrase mismatch`:** inspect `stellar network ls` and ensure the
  local entry says exactly `Standalone Network ; February 2017`.
- **`connection refused`:** Docker is stopped, the container is still starting,
  or the wrong host port is configured. Check the first terminal's logs.
- **`contract build` cannot find the WASM:** run `./scripts/build.sh
  subscription-manager` from the repository root before deploy.
- **`account not found` or `insufficient balance`:** fund the local identity and
  confirm that the address used by `--source-account` is the one you funded.
- **The contract ID no longer works:** the network was reset; deploy again and
  update `LOCAL_CONTRACT_ID`.
- **Docker permission denied on Linux:** add your user to the Docker group or
  use the Docker installation's supported permission setup; do not run the whole
  repository as root.
- **Windows path or shell errors:** use WSL or Git Bash, quote paths containing
  spaces, and run Docker Desktop with Linux containers enabled.

## Stop

Press `Ctrl-C` in the quickstart terminal. Because the command uses `--rm`, the
container is removed automatically. For a persistent local node, manage its
container lifecycle with `docker stop` and `docker start`, and record the volume
name so a future reset is intentional.
