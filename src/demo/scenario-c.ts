// Scenario C — unlimited approval refused.
// Simulates the case where a quote/approval asks for permitAmount FULL
// (uint256 max). The policy engine must refuse it and force exact-amount.
// This runs offline against the policy engine directly: no API key needed,
// no transaction is built or signed.
import { evaluatePolicy, defaultPolicy, type Intent } from "../policy/engine.js";
import { TOKENS_SEPOLIA, UNIVERSAL_ROUTER, CHAIN_ID_SEPOLIA } from "../config.js";

const policy = defaultPolicy(50, 200, [
  TOKENS_SEPOLIA.ETH,
  TOKENS_SEPOLIA.WETH,
  TOKENS_SEPOLIA.USDC,
]);
const intent: Intent = {
  tokenIn: TOKENS_SEPOLIA.ETH,
  tokenOut: TOKENS_SEPOLIA.USDC,
  amountIn: "1000000000000000",
  amountInUsd: 2.5,
  to: UNIVERSAL_ROUTER[CHAIN_ID_SEPOLIA],
  valueWei: 1000000000000000n,
  slippageBps: 50,
  permitAmount: "FULL",
  approvalAmount: (1n << 256n) - 1n,
};
const checks = evaluatePolicy(policy, intent, { spentTodayUsd: 0 });
for (const c of checks) console.log(`[${c.pass ? "PASS" : "FAIL"}] ${c.name}: ${c.reason}`);
const blocked = checks.some((c) => !c.pass);
console.log(blocked ? "RESULT: BLOCKED — unlimited approval refused." : "RESULT: ERROR — unlimited approval was NOT blocked!");
process.exit(blocked ? 0 : 1);
