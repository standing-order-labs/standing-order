import { getSiteConfig } from "../../../lib/config";
import { CopyCommand } from "./CopyCommand";

export const metadata = {
  title: "Try it on testnet — Standing Order",
};

export default function TryItPage() {
  const config = getSiteConfig();
  const contractId = config.contractId ?? "<CONTRACT_ID>";

  const commands = [
    {
      label: "Configure the Soroban CLI for testnet",
      command: "soroban network add testnet --rpc-url https://soroban-testnet.stellar.org:443 --network-passphrase \"Test SDF Network ; September 2015\"",
    },
    {
      label: "Generate and fund a testnet identity",
      command: "soroban keys generate alice --network testnet && soroban keys fund alice --network testnet",
    },
    {
      label: "Inspect the deployed contract",
      command: `soroban contract info interface --id ${contractId} --network testnet`,
    },
    {
      label: "Invoke a read-only contract method",
      command: `soroban contract invoke --id ${contractId} --network testnet --source alice -- list_plans`,
    },
  ];

  return (
    <main>
      <h1>Try it on testnet</h1>
      <p>
        Follow these steps with the Soroban CLI to interact with the Standing Order contract on Stellar testnet.
        Each command below is copyable.
      </p>
      {commands.map((item) => (
        <section key={item.label} aria-label={item.label}>
          <h2>{item.label}</h2>
          <CopyCommand command={item.command} />
        </section>
      ))}
      {!config.contractId ? (
        <p>
          <em>No contract is configured yet (NEXT_PUBLIC_CONTRACT_ID), so the commands above use a placeholder.</em>
        </p>
      ) : null}
    </main>
  );
}
