const { StandingOrderClient } = require("../dist/cjs/index.js");

if (typeof StandingOrderClient !== "function") {
  throw new Error("CommonJS require of @standing-order/sdk failed to resolve StandingOrderClient");
}
console.log("CommonJS require OK");
