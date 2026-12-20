// AUTO-GENERATED FILE — do not edit by hand.
// Regenerate with: node scripts/generate-bindings.mjs
// Source of truth: contracts/**/src/lib.rs contract spec (XDR interface).
//
// This file is a minimal, hand-seeded stand-in for the real generated
// bindings until the contract-spec code generator is wired up. It exists so
// packages/sdk has a concrete "generated artifact" that the CI freshness
// check (scripts/check-bindings-freshness.mjs) and the release tarball can
// operate on.

export interface ContractMethodSpec {
  name: string;
  inputs: string[];
  output: string;
}

export const CONTRACT_METHODS: ContractMethodSpec[] = [
  { name: "create_order", inputs: ["payer", "payee", "amount", "interval"], output: "u64" },
  { name: "cancel_order", inputs: ["order_id"], output: "bool" },
  { name: "execute_order", inputs: ["order_id"], output: "bool" },
  { name: "get_order", inputs: ["order_id"], output: "Order" },
];

export const BINDINGS_SOURCE_HASH = "placeholder-hash-replace-on-regen";
