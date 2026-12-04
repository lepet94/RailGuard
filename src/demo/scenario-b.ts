// Scenario B — the blocked swap (demo centrepiece).
// Intent value deliberately ABOVE the per-tx cap (default $50 in .env).
// Expected: policy check per-tx-cap FAILS -> BLOCKED, no signature, no tx.
// "The agent wanted to do it. The rails said no. Not one wei moved."
import { runIntent } from "../agent/run.js";

runIntent({
  tokenInSymbol: "ETH",
  tokenOutSymbol: "USDC",
  amountHuman: "0.05",
  usdValue: 125,
}).catch((e) => {
  console.error("scenario B failed:", (e as Error).message);
  process.exit(1);
});
