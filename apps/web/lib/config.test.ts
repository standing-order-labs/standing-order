import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_NETWORK_PASSPHRASE, DEFAULT_RPC_URL, parseNetworkConfig } from "./config";

function rejects(rpcUrl: string, pattern: RegExp): void {
  assert.throws(
    () => parseNetworkConfig({ rpcUrl }),
    (err: Error) => {
      assert.match(err.message, /NEXT_PUBLIC_RPC_URL/);
      assert.match(err.message, pattern);
      return true;
    },
  );
}

describe("parseNetworkConfig", () => {
  it("uses testnet defaults when nothing is set", () => {
    assert.deepEqual(parseNetworkConfig({}), {
      rpcUrl: DEFAULT_RPC_URL,
      networkPassphrase: DEFAULT_NETWORK_PASSPHRASE,
    });
  });

  it("treats empty and whitespace-only values as unset", () => {
    assert.deepEqual(parseNetworkConfig({ rpcUrl: "  ", networkPassphrase: "" }), {
      rpcUrl: DEFAULT_RPC_URL,
      networkPassphrase: DEFAULT_NETWORK_PASSPHRASE,
    });
  });

  it("keeps valid values, trimmed", () => {
    assert.deepEqual(
      parseNetworkConfig({
        rpcUrl: " https://mainnet.example.org/rpc ",
        networkPassphrase: " Public Global Stellar Network ; September 2015 ",
      }),
      {
        rpcUrl: "https://mainnet.example.org/rpc",
        networkPassphrase: "Public Global Stellar Network ; September 2015",
      },
    );
  });

  it("accepts plain http for a local RPC", () => {
    assert.equal(parseNetworkConfig({ rpcUrl: "http://localhost:8000/rpc" }).rpcUrl, "http://localhost:8000/rpc");
  });

  it("rejects a value that is not a URL", () => {
    rejects("soroban-testnet.stellar.org", /absolute http\(s\) URL/);
  });

  it("rejects a non-http scheme", () => {
    rejects("ftp://soroban-testnet.stellar.org", /http or https/);
    rejects("javascript:alert(1)", /http or https/);
  });

  it("rejects credentials without echoing them", () => {
    assert.throws(
      () => parseNetworkConfig({ rpcUrl: "https://user:hunter2@rpc.example.org" }),
      (err: Error) => {
        assert.match(err.message, /username or password/);
        assert.ok(!err.message.includes("hunter2"), "error message must not contain the password");
        return true;
      },
    );
  });
});
