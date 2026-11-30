import {
  BASE_FEE,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import type { Config } from "./config.js";
import { sleep } from "./util.js";

/** The subset of chain access the keeper loop needs. Easy to fake in tests. */
export interface KeeperChain {
  subscriptionCount(): Promise<bigint>;
  isDue(subId: bigint): Promise<boolean>;
  charge(subId: bigint): Promise<string>;
}

export class StellarChain implements KeeperChain {
  private readonly server: rpc.Server;
  private readonly keypair: Keypair;
  private readonly contract: Contract;
  private readonly networkPassphrase: string;

  constructor(cfg: Config) {
    this.server = new rpc.Server(cfg.rpcUrl, { allowHttp: cfg.rpcUrl.startsWith("http://") });
    this.keypair = Keypair.fromSecret(cfg.keeperSecret);
    this.contract = new Contract(cfg.contractId);
    this.networkPassphrase = cfg.networkPassphrase;
  }

  get publicKey(): string {
    return this.keypair.publicKey();
  }

  private async buildTx(method: string, args: xdr.ScVal[]) {
    const account = await this.server.getAccount(this.keypair.publicKey());
    return new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(30)
      .build();
  }

  private async read<T>(method: string, args: xdr.ScVal[] = []): Promise<T> {
    const tx = await this.buildTx(method, args);
    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(`simulation of ${method} failed: ${sim.error}`);
    }
    if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) {
      throw new Error(`simulation of ${method} returned no result`);
    }
    return scValToNative(sim.result.retval) as T;
  }

  private async write(method: string, args: xdr.ScVal[]): Promise<string> {
    const tx = await this.buildTx(method, args);
    const prepared = await this.server.prepareTransaction(tx);
    prepared.sign(this.keypair);
    const sent = await this.server.sendTransaction(prepared);
    if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") {
      throw new Error(`sendTransaction for ${method} returned ${sent.status}`);
    }
    await this.waitForTx(sent.hash);
    return sent.hash;
  }

  private async waitForTx(hash: string): Promise<void> {
    for (let attempt = 0; attempt < 30; attempt++) {
      const res = await this.server.getTransaction(hash);
      if (res.status === rpc.Api.GetTransactionStatus.SUCCESS) {
        return;
      }
      if (res.status === rpc.Api.GetTransactionStatus.FAILED) {
        throw new Error(`transaction ${hash} failed on-chain`);
      }
      await sleep(1000);
    }
    throw new Error(`transaction ${hash} was not confirmed in time`);
  }

  async subscriptionCount(): Promise<bigint> {
    return this.read<bigint>("subscription_count");
  }

  async isDue(subId: bigint): Promise<boolean> {
    return this.read<boolean>("is_due", [nativeToScVal(subId, { type: "u64" })]);
  }

  async charge(subId: bigint): Promise<string> {
    return this.write("charge", [nativeToScVal(subId, { type: "u64" })]);
  }
}
