// RailGuard — rules engine (policy). The heart of the project.
// Every check returns PASS/FAIL with a human-readable reason. A single FAIL
// blocks the transaction: nothing is signed, nothing moves.
//
// Checks (in order):
//  1. destination contract (to) is the allowlisted Universal Router for the chain
//  2. tokenIn / tokenOut are allowlisted
//  3. value <= per-transaction cap
//  4. value + spent-today <= daily cap (state persisted locally)
//  5. any approval must be exact-amount — permitAmount FULL / uint256 max is refused
//  6. slippage within bounds
// Policy source: ENS text records on the agent's name (primary), local env
// fallback (secondary). See policy/ens.ts for the ENS reader.
import { UNIVERSAL_ROUTER_ALLOWLIST } from "../config.js";

export interface Policy {
  maxTxUsd: number;
  dailyCapUsd: number;
  allowedTokens: string[]; // lowercase addresses
  allowedRouters: string[]; // lowercase addresses
  maxSlippageBps: number;
  source: "ens" | "local-fallback";
  ensName?: string;
}

export interface CheckResult {
  name: string;
  pass: boolean;
  reason: string;
}

export interface Intent {
  tokenIn: string;
  tokenOut: string;
  amountIn: string; // smallest unit
  amountInUsd: number; // estimated USD value of the input
  to: string; // destination contract of the final tx
  valueWei: bigint; // native value of the final tx
  slippageBps: number;
  permitAmount?: string; // "EXACT" | "FULL" | undefined
  approvalAmount?: bigint; // exact approval amount requested, if any
}

export function defaultPolicy(
  maxTxUsd: number,
  dailyCapUsd: number,
  allowedTokens: string[] = []
): Policy {
  return {
    maxTxUsd,
    dailyCapUsd,
    allowedTokens: allowedTokens.map((a) => a.toLowerCase()),
    allowedRouters: Object.values(UNIVERSAL_ROUTER_ALLOWLIST)
      .flat()
      .map((a) => a.toLowerCase()),
    maxSlippageBps: 100, // 1%
    source: "local-fallback",
  };
}

const MAX_UINT256 = (1n << 256n) - 1n;

export interface PolicyEngineOptions {
  spentTodayUsd: number;
}

export function evaluatePolicy(
  policy: Policy,
  intent: Intent,
  opts: PolicyEngineOptions
): CheckResult[] {
  const checks: CheckResult[] = [];
  const lower = (a: string) => a.toLowerCase();

  checks.push({
    name: "router-allowlist",
    pass: policy.allowedRouters.includes(lower(intent.to)),
    reason: policy.allowedRouters.includes(lower(intent.to))
      ? `destination ${intent.to} is an allowlisted router`
      : `destination ${intent.to} is NOT an allowlisted router (allowed: ${policy.allowedRouters.join(", ") || "none"})`,
  });

  const tokensOk =
    policy.allowedTokens.length === 0 ||
    (policy.allowedTokens.includes(lower(intent.tokenIn)) &&
      policy.allowedTokens.includes(lower(intent.tokenOut)));
  checks.push({
    name: "token-allowlist",
    pass: tokensOk,
    reason: tokensOk
      ? `tokens ${intent.tokenIn} -> ${intent.tokenOut} are allowlisted`
      : `token pair ${intent.tokenIn} -> ${intent.tokenOut} is NOT on the allowlist`,
  });

  checks.push({
    name: "per-tx-cap",
    pass: intent.amountInUsd <= policy.maxTxUsd,
    reason:
      intent.amountInUsd <= policy.maxTxUsd
        ? `value $${intent.amountInUsd.toFixed(2)} <= per-tx cap $${policy.maxTxUsd}`
        : `value $${intent.amountInUsd.toFixed(2)} EXCEEDS per-tx cap $${policy.maxTxUsd}`,
  });

  const projected = opts.spentTodayUsd + intent.amountInUsd;
  checks.push({
    name: "daily-cap",
    pass: projected <= policy.dailyCapUsd,
    reason:
      projected <= policy.dailyCapUsd
        ? `projected daily spend $${projected.toFixed(2)} <= daily cap $${policy.dailyCapUsd}`
        : `projected daily spend $${projected.toFixed(2)} EXCEEDS daily cap $${policy.dailyCapUsd} (already spent $${opts.spentTodayUsd.toFixed(2)})`,
  });

  const permitFull = intent.permitAmount === "FULL";
  const approvalUnlimited =
    intent.approvalAmount !== undefined && intent.approvalAmount >= MAX_UINT256;
  checks.push({
    name: "exact-approval-only",
    pass: !permitFull && !approvalUnlimited,
    reason: permitFull
      ? "permitAmount FULL (unlimited approval) requested — refused, RailGuard only allows EXACT"
      : approvalUnlimited
        ? "approval amount is uint256 max (unlimited) — refused, RailGuard only allows exact-amount approvals"
        : "approval is exact-amount only",
  });

  checks.push({
    name: "slippage-limit",
    pass: intent.slippageBps <= policy.maxSlippageBps,
    reason:
      intent.slippageBps <= policy.maxSlippageBps
        ? `slippage ${intent.slippageBps} bps <= limit ${policy.maxSlippageBps} bps`
        : `slippage ${intent.slippageBps} bps EXCEEDS limit ${policy.maxSlippageBps} bps`,
  });

  return checks;
}

export function allPassed(checks: CheckResult[]): boolean {
  return checks.every((c) => c.pass);
}
