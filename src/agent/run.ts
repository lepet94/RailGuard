// RailGuard — agent loop.
// One intent in, one audited decision out:
//   intent -> quote -> policy checks -> simulation -> human-readable summary
//   -> sign + broadcast ONLY if everything passed.
// Usage: npx tsx src/agent/run.ts <tokenIn> <tokenOut> <amount> <usdValue>
//   e.g. npx tsx src/agent/run.ts ETH USDC 0.01 25
import { ethers } from "ethers";
import { promises as fs } from "node:fs";
import { join } from "node:path";
import {
  CHAIN_ID_SEPOLIA,
  TOKENS_SEPOLIA,
  loadConfig,
} from "../config.js";
import { UniswapClient } from "../uniswap/client.js";
import { defaultPolicy, evaluatePolicy, allPassed, type Intent } from "../policy/engine.js";
import { readPolicyFromEns } from "../policy/ens.js";
import { simulateTx } from "../simulate/simulate.js";
import { humanSummary, writeAuditEntry, type AuditEntry } from "../audit/log.js";
import { loadAgentWallet } from "../signer/wallet.js";

const SYMBOLS: Record<string, string> = {
  ETH: TOKENS_SEPOLIA.ETH,
  WETH: TOKENS_SEPOLIA.WETH,
  USDC: TOKENS_SEPOLIA.USDC,
};

async function loadSpentToday(dir: string): Promise<number> {
  const today = new Date().toISOString().slice(0, 10);
  try {
    const raw = await fs.readFile(join(dir, "spent-today.json"), "utf8");
    const data = JSON.parse(raw) as { date: string; spentUsd: number };
    return data.date === today ? data.spentUsd : 0;
  } catch {
    return 0;
  }
}

async function saveSpentToday(dir: string, spentUsd: number): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    join(dir, "spent-today.json"),
    JSON.stringify({ date: today, spentUsd }, null, 2),
    "utf8"
  );
}

export async function runIntent(opts: {
  tokenInSymbol: string;
  tokenOutSymbol: string;
  amountHuman: string;
  usdValue: number;
  slippageBps?: number;
}): Promise<AuditEntry> {
  const cfg = loadConfig();
  const provider = new ethers.JsonRpcProvider(cfg.rpcUrl, cfg.chainId);
  const wallet = loadAgentWallet(provider, cfg.agentPrivateKey);
  const agentLabel = cfg.agentEnsName ?? wallet.address;

  const tokenIn = SYMBOLS[opts.tokenInSymbol.toUpperCase()] ?? opts.tokenInSymbol;
  const tokenOut = SYMBOLS[opts.tokenOutSymbol.toUpperCase()] ?? opts.tokenOutSymbol;
  const decimalsIn = 18; // ETH/WETH; extend with a decimals map for other tokens
  const amount = ethers.parseUnits(opts.amountHuman, decimalsIn).toString();

  const fallback = defaultPolicy(cfg.policyMaxTxUsd, cfg.policyDailyCapUsd, [
    TOKENS_SEPOLIA.ETH,
    TOKENS_SEPOLIA.WETH,
    TOKENS_SEPOLIA.USDC,
  ]);
  const policy = cfg.agentEnsName
    ? await readPolicyFromEns(provider, cfg.agentEnsName, fallback).catch((e) => {
        console.warn(`ENS policy unreadable (${(e as Error).message}); using local fallback.`);
        return fallback;
      })
    : fallback;

  const spentToday = await loadSpentToday(cfg.auditDir);
  const entry: AuditEntry = {
    id: `intent-${Date.now()}`,
    timestamp: new Date().toISOString(),
    agent: agentLabel,
    intent: `Swap ${opts.amountHuman} ${opts.tokenInSymbol.toUpperCase()} -> ${opts.tokenOutSymbol.toUpperCase()} (~$${opts.usdValue.toFixed(2)})`,
    policySource: policy.source === "ens" ? `ENS ${policy.ensName}` : "local-fallback (.env)",
    checks: [],
    simulation: null,
    decision: "BLOCKED",
    blockReason: null,
    txHash: null,
  };

  const fail = async (reason: string): Promise<AuditEntry> => {
    entry.blockReason = reason;
    console.log(humanSummary(entry));
    await writeAuditEntry(cfg.auditDir, entry);
    return entry;
  };

  // 1. Quote (needs the Uniswap API key).
  const client = new UniswapClient(cfg);
  let quote;
  try {
    quote = await client.quote({
      tokenIn,
      tokenOut,
      tokenInChainId: cfg.chainId,
      tokenOutChainId: cfg.chainId,
      amount,
      swapper: wallet.address,
      slippageTolerance: (opts.slippageBps ?? 50) / 100,
    });
  } catch (e) {
    return fail(`quote failed: ${(e as Error).message}`);
  }

  if (quote.routing !== "CLASSIC") {
    return fail(`unsupported routing ${quote.routing} — RailGuard only executes CLASSIC swaps`);
  }

  // 2. Build the unsigned swap tx.
  let swap;
  try {
    swap = await client.swap(quote);
  } catch (e) {
    return fail(`swap build failed: ${(e as Error).message}`);
  }
  const tx = {
    to: swap.swap.to,
    data: swap.swap.data,
    value: BigInt(swap.swap.value),
    from: wallet.address,
  };

  // 3. Policy checks.
  const intent: Intent = {
    tokenIn,
    tokenOut,
    amountIn: amount,
    amountInUsd: opts.usdValue,
    to: tx.to,
    valueWei: tx.value,
    slippageBps: opts.slippageBps ?? 50,
    // The client forces permitAmount EXACT on every quote request; the API
    // response does not echo the field back (verified live 4 Dec 2026).
    permitAmount: "EXACT",
  };
  entry.checks = evaluatePolicy(policy, intent, { spentTodayUsd: spentToday });
  if (!allPassed(entry.checks)) {
    const failed = entry.checks.filter((c) => !c.pass).map((c) => c.name);
    return fail(`policy check failed: ${failed.join(", ")}`);
  }

  // 4. Simulation (eth_call) before signing.
  entry.simulation = await simulateTx(provider, tx);
  if (!entry.simulation.ok) {
    return fail(`simulation reverted: ${entry.simulation.revertReason}`);
  }

  // 5. Human-readable intent summary, logged BEFORE signing.
  console.log(humanSummary({ ...entry, decision: "EXECUTED" }));

  // 6. Sign + broadcast.
  const sent = await wallet.sendTransaction({
    to: tx.to,
    data: tx.data,
    value: tx.value,
  });
  entry.decision = "EXECUTED";
  entry.txHash = sent.hash;
  await writeAuditEntry(cfg.auditDir, entry);
  await saveSpentToday(cfg.auditDir, spentToday + opts.usdValue);
  console.log(`  tx sent: ${sent.hash}`);
  const receipt = await sent.wait();
  console.log(`  confirmed in block ${receipt?.blockNumber}`);
  return entry;
}

// CLI entrypoint
if (import.meta.url === `file://${process.argv[1]}`) {
  const [tokenIn, tokenOut, amount, usd] = process.argv.slice(2);
  if (!tokenIn || !tokenOut || !amount || !usd) {
    console.error("Usage: npx tsx src/agent/run.ts <tokenIn> <tokenOut> <amount> <usdValue>");
    process.exit(2);
  }
  runIntent({
    tokenInSymbol: tokenIn,
    tokenOutSymbol: tokenOut,
    amountHuman: amount,
    usdValue: Number(usd),
  }).catch((e) => {
    console.error("run failed:", (e as Error).message);
    process.exit(1);
  });
}

export { CHAIN_ID_SEPOLIA };
