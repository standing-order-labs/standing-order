"use client";

import { useEffect, useState } from "react";
import { connectFreighter, formatAddress, getAuthorizedAddress } from "../lib/freighter";

export interface WalletConnectProps {
  /** Called whenever the connected address changes (including back to `null`). */
  onAddressChange?: (address: string | null) => void;
}

type ConnectState = "idle" | "connecting" | "connected" | "error";

export function WalletConnect({ onAddressChange }: WalletConnectProps) {
  const [state, setState] = useState<ConnectState>("idle");
  const [address, setAddress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getAuthorizedAddress().then((existing) => {
      if (cancelled || !existing) {
        return;
      }
      setAddress(existing);
      setState("connected");
      onAddressChange?.(existing);
    });
    return () => {
      cancelled = true;
    };
    // onAddressChange is a parent callback; re-running this effect when it changes
    // identity would re-trigger the authorization check for no reason.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleConnect() {
    setState("connecting");
    setError(null);
    try {
      const { address: connected } = await connectFreighter();
      setAddress(connected);
      setState("connected");
      onAddressChange?.(connected);
    } catch (err) {
      setState("error");
      setError(err instanceof Error ? err.message : "Could not connect to Freighter.");
    }
  }

  if (state === "connected" && address) {
    return (
      <div className="wallet-status" role="status">
        Connected: <code title={address}>{formatAddress(address)}</code>
      </div>
    );
  }

  return (
    <div className="wallet-connect">
      <button type="button" onClick={handleConnect} disabled={state === "connecting"}>
        {state === "connecting" ? "Connecting..." : "Connect Freighter"}
      </button>
      {state === "error" && error ? (
        <p role="alert" className="wallet-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
