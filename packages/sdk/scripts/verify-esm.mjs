import { StandingOrderClient } from "../dist/esm/index.js";

if (typeof StandingOrderClient !== "function") {
  throw new Error("ESM import of @standing-order/sdk failed to resolve StandingOrderClient");
}
console.log("ESM import OK");
