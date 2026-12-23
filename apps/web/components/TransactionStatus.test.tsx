import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { TransactionStatus, transactionUrl, type TransactionState } from "./TransactionStatus";

const EXPLORER = "https://stellar.expert/explorer/testnet";
const HASH = "ab".repeat(32);
const LINK = `href="${EXPLORER}/tx/${HASH}"`;

const render = (state: TransactionState, label?: string) =>
  renderToStaticMarkup(<TransactionStatus state={state} explorerBase={EXPLORER} label={label} />);

describe("TransactionStatus", () => {
  it("keeps an empty live region on the page while idle", () => {
    const html = render({ phase: "idle" });
    assert.match(html, /role="status"/);
    assert.match(html, /aria-live="polite"/);
    assert.doesNotMatch(html, /<p|<a/);
  });

  it("shows pending as busy, with a link only once there is a hash", () => {
    const waiting = render({ phase: "pending" });
    assert.match(waiting, /aria-busy="true"/);
    assert.match(waiting, /Transaction pending/);
    assert.doesNotMatch(waiting, /<a/);
    assert.ok(render({ phase: "pending", hash: HASH }).includes(LINK));
  });

  it("shows success with an explorer link and the given label", () => {
    const html = render({ phase: "success", hash: HASH }, "Subscription");
    assert.match(html, /aria-busy="false"/);
    assert.match(html, /Subscription confirmed\./);
    assert.ok(html.includes(LINK));
  });

  it("shows the error message, escaped, and links only if it reached the network", () => {
    const html = render({ phase: "error", message: "rejected <b>" });
    assert.match(html, /Transaction failed: rejected &lt;b&gt;/);
    assert.match(html, /role="status"/);
    assert.doesNotMatch(html, /<a/);
    assert.ok(render({ phase: "error", message: "x", hash: HASH }).includes(LINK));
  });

  it("builds explorer URLs without a double slash", () => {
    assert.equal(transactionUrl(`${EXPLORER}/`, "abc"), `${EXPLORER}/tx/abc`);
  });
});
