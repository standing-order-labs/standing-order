"use client";

import { useState, type FormEvent } from "react";
import { isValidContractAddress } from "../lib/stellarAddress";

type Status = "idle" | "loading" | "allowed" | "not-allowed" | "invalid-address" | "error";

export function TokenAllowlistCheck() {
  const [tokenId, setTokenId] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    if (!isValidContractAddress(tokenId)) {
      setStatus("invalid-address");
      return;
    }

    setStatus("loading");
    try {
      const res = await fetch("/api/check-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: tokenId }),
      });
      const data = await res.json();
      if (data.status === "allowed" || data.status === "not-allowed" || data.status === "invalid-address") {
        setStatus(data.status);
      } else {
        setStatus("error");
        setMessage(data.message ?? "Unknown error");
      }
    } catch (err) {
      setStatus("error");
      setMessage(err instanceof Error ? err.message : "Network error");
    }
  }

  return (
    <section aria-labelledby="allowlist-heading" className="card">
      <h2 id="allowlist-heading">Check a token's allow-list status</h2>
      <p>This only simulates a read-only call. Nothing is signed or submitted.</p>
      <form onSubmit={handleSubmit}>
        <label htmlFor="token-id">Token contract address</label>
        <input
          id="token-id"
          name="token-id"
          type="text"
          value={tokenId}
          onChange={(event) => setTokenId(event.target.value)}
          placeholder="C..."
          autoComplete="off"
          spellCheck={false}
        />
        <button type="submit" disabled={status === "loading"}>
          Check
        </button>
      </form>
      {status === "invalid-address" && <p role="alert">That is not a valid contract address.</p>}
      {status === "allowed" && <p role="status">Allowed — this token can be used in a plan.</p>}
      {status === "not-allowed" && <p role="status">Not allowed — the admin has not added this token.</p>}
      {status === "error" && <p role="alert">Could not check the token{message ? `: ${message}` : "."}</p>}
    </section>
  );
}
