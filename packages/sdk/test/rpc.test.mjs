import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { RpcClient } from "../dist/rpc.js";

// A minimal fake Soroban JSON-RPC server for exercising the SDK's RPC
// helpers without hitting a real network or node.
function startFakeRpcServer(handlers) {
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const body = JSON.parse(raw);
      const handler = new Map(Object.entries(handlers)).get(body.method);
      res.setHeader("content-type", "application/json");
      if (typeof handler !== "function") {
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            error: { code: -32601, message: "Method not found" },
          }),
        );
        return;
      }
      const result = handler(body.params);
      res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result }));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

async function withFakeServer(handlers, fn) {
  const server = await startFakeRpcServer(handlers);
  const { port } = server.address();
  try {
    await fn(new RpcClient({ url: `http://127.0.0.1:${port}` }));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("getLatestLedger returns the sequence from the fake RPC server", async () => {
  await withFakeServer({ getLatestLedger: () => ({ sequence: 42 }) }, async (client) => {
    const result = await client.getLatestLedger();
    assert.equal(result.sequence, 42);
  });
});

test("getHealth surfaces the status field", async () => {
  await withFakeServer({ getHealth: () => ({ status: "healthy" }) }, async (client) => {
    const result = await client.getHealth();
    assert.equal(result.status, "healthy");
  });
});

test("getAccount passes through the account_id param", async () => {
  await withFakeServer(
    {
      getAccount: (params) => ({ id: params.account_id, sequence: "100" }),
    },
    async (client) => {
      const result = await client.getAccount("GABC123");
      assert.equal(result.id, "GABC123");
      assert.equal(result.sequence, "100");
    },
  );
});

test("call() rejects on a JSON-RPC error response", async () => {
  await withFakeServer({}, async (client) => {
    await assert.rejects(() => client.call("unknownMethod"), /Method not found/);
  });
});

test("call() rejects on a non-2xx HTTP response", async () => {
  const server = http.createServer((_req, res) => {
    res.statusCode = 500;
    res.end("boom");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const client = new RpcClient({ url: `http://127.0.0.1:${port}` });
  try {
    await assert.rejects(() => client.call("getHealth"), /RPC HTTP error 500/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
