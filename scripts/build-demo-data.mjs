// Build docs/data.js for the static demo page (docs/index.html).
// Snapshots the real audit-log entries from audit-logs/ (gitignored — this
// snapshot is what gets committed) plus the on-chain-recovered first
// execution and the ENS policy-registry state.
// Usage: npm run demo:data
import { promises as fs } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const auditDir = join(root, "audit-logs");
const outFile = join(root, "docs", "data.js");

function classify(entry) {
  if (typeof entry.agent === "string" && entry.agent.includes("scenario-c")) {
    return { scenario: "C", label: "Scenario C — unlimited approval refused" };
  }
  if (entry.decision === "EXECUTED") {
    return { scenario: "A", label: "Scenario A — allowed swap, executed" };
  }
  if (entry.blockReason?.includes("per-tx-cap")) {
    return { scenario: "B", label: "Scenario B — over-cap swap blocked" };
  }
  if (entry.blockReason?.includes("swap build failed")) {
    return {
      scenario: "dev",
      label: "Development run — blocked by a Uniswap API integration error (fixed in 8283d08)",
    };
  }
  return { scenario: "other", label: "Intent" };
}

const files = (await fs.readdir(auditDir))
  .filter((f) => f.startsWith("intent-") && f.endsWith(".json"))
  .sort();
const entries = [];
for (const file of files) {
  const entry = JSON.parse(await fs.readFile(join(auditDir, file), "utf8"));
  entries.push({ ...entry, ...classify(entry) });
}
entries.sort((a, b) => a.timestamp.localeCompare(b.timestamp));

// Scenario A's first execution (2026-12-04) lost its audit entry to a
// BigInt serialization bug in the audit writer (fixed in ac1a140).
// These facts were recovered from the on-chain receipt on 2026-12-04:
// status 1, block 12266467, 0.001 ETH in, 47.216965 USDC out.
const recoveredExecutions = [
  {
    label: "Scenario A — first live execution (audit entry recovered from chain)",
    txHash: "0x9297702e772e0c6a6a286181ebfecfed89a862caeb5d4093bce8a6d6b3507d0f",
    block: 12266467,
    status: "success (receipt status 1)",
    from: "0x089F1f94C77582DBcc427BE50A24b505c223937C",
    to: "0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b",
    valueEth: "0.001",
    received: "47.216965 USDC",
    gasUsed: "495881",
    note:
      "The swap executed end-to-end, but its audit entry was lost when the audit writer " +
      "crashed serializing a BigInt gas estimate (fixed in commit ac1a140). The chain kept " +
      "the record even when our log didn't — verified from the transaction receipt.",
  },
];

// Policy + ENS state shown on the page. Values mirror src/config.ts and
// src/ens/register.ts (policyTextRecords). ENS status verified on-chain
// 2026-12-04: railguard.eth is REGISTERED in ENSv2 on Sepolia (registered
// via sepolia.app.ens.domains), resolver 0xB6355BB67361f4DD3e20Fb5C85508b33643b265E,
// all four policy text records live, and an agent run with
// AGENT_ENS_NAME=railguard.eth executed under the ENS-sourced policy
// (audit intent-1796350588774, tx 0xc3cfb0a1a29c959c372d6166a42532a164086e5ea1d42cee14f663e9582fa66f).
const demo = {
  generatedAt: new Date().toISOString(),
  chain: { name: "Ethereum Sepolia", id: 11155111 },
  agent: "0x089F1f94C77582DBcc427BE50A24b505c223937C",
  policy: {
    maxTxUsd: 50,
    dailyCapUsd: 200,
    maxSlippageBps: 100,
    tokens: [
      { symbol: "ETH (native)", address: "0x0000000000000000000000000000000000000000" },
      { symbol: "WETH", address: "0xfFf9976782d46CC05630D1f6eBAb18b2324d6B1" },
      { symbol: "USDC", address: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238" },
    ],
    routers: [
      "0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b",
      "0x7dfd4f31be6814d2906bde155c3e1b146eac1468",
      "0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3",
    ],
  },
  ens: {
    name: "railguard.eth",
    status: "registered",
    resolver: "0xB6355BB67361f4DD3e20Fb5C85508b33643b265E",
    addressRecord: "0x089F1f94C77582DBcc427BE50A24b505c223937C",
    statusNote:
      "Registered in ENSv2 on Sepolia — verified on-chain 4 Dec 2026. The name's " +
      "resolver is 0xB6355BB67361f4DD3e20Fb5C85508b33643b265E, its ETH address record " +
      "points at the agent wallet, and the four policy records below are live. Proven " +
      "end-to-end the same day: an agent run with AGENT_ENS_NAME=railguard.eth read " +
      "its policy from ENS (audit entry policySource \"ENS railguard.eth\") and executed " +
      "under it — tx 0xc3cfb0a1a29c959c372d6166a42532a164086e5ea1d42cee14f663e9582fa66f.",
    records: {
      "railguard.max_tx_usd": "50",
      "railguard.daily_cap_usd": "200",
      "railguard.allowlist":
        "0x0000000000000000000000000000000000000000,0xfFf9976782d46CC05630D1f6eBAb18b2324d6B1,0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
      "railguard.router":
        "0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b,0x7dfd4f31be6814d2906bde155c3e1b146eac1468,0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3",
      description: "RailGuard autonomous agent — swaps only under on-chain safety rails",
    },
    contracts: {
      universalResolver: "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe",
      ethRegistry: "0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4",
      ethRegistrar: "0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3",
    },
  },
  entries,
  recoveredExecutions,
};

await fs.mkdir(dirname(outFile), { recursive: true });
await fs.writeFile(
  outFile,
  `// Generated by scripts/build-demo-data.mjs — do not edit by hand.\n` +
    `window.RAILGUARD_DEMO = ${JSON.stringify(demo, null, 2)};\n`,
  "utf8"
);
console.log(`wrote ${outFile} with ${entries.length} audit entries`);
