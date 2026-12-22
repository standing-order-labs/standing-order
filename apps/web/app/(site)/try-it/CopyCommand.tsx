"use client";

import { useState } from "react";

export function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API can be unavailable (older browsers, insecure context);
      // the command text is still selectable/copyable manually.
    }
  }

  return (
    <div className="card">
      <pre style={{ margin: 0, overflowX: "auto" }}>
        <code>{command}</code>
      </pre>
      <button type="button" onClick={handleCopy} aria-label={`Copy command: ${command}`}>
        {copied ? "Copied!" : "Copy"}
      </button>
    </div>
  );
}
