// Scenario A — the allowed swap (demo happy path).
// Small swap, inside every cap, allowlisted tokens + router, exact approval.
// Expected: all checks PASS, simulation OK, tx executed.
import { runIntent } from "../agent/run.js";

runIntent({
  tokenInSymbol: "ETH",
  tokenOutSymbol: "USDC",
  amountHuman: "0.001",
  usdValue: 2.5,
}).catch((e) => {
  console.error("scenario A failed:", (e as Error).message);
  process.exit(1);
});
