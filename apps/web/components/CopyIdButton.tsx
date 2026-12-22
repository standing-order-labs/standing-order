"use client";

import { useState } from "react";

export function CopyIdButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      className="copy-id-button"
      onClick={handleCopy}
      aria-label="Copy contract ID"
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
