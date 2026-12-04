// RailGuard — audit log.
// Every intent produces ONE audit entry: a machine-readable JSON file plus a
// human-readable summary line. The summary is logged BEFORE signing — that is
// the "human-readable intent summary logged before signing" requirement.
// No secrets are ever written to the audit log.
import { promises as fs } from "node:fs";
import { join } from "node:path";
import type { CheckResult } from "../policy/engine.js";
import type { SimulationResult } from "../simulate/simulate.js";

export type Decision = "EXECUTED" | "BLOCKED";

export interface AuditEntry {
  id: string;
  timestamp: string;
  agent: string; // ENS name, or address when no name is set
  intent: string; // human-readable, e.g. "Swap 0.05 ETH -> USDC (~$12.50)"
  policySource: string;
  checks: CheckResult[];
  simulation: SimulationResult | null;
  decision: Decision;
  blockReason: string | null;
  txHash: string | null;
}

export function humanSummary(e: AuditEntry): string {
  const lines = [
    `[${e.timestamp}] ${e.agent} — ${e.intent}`,
    `  policy: ${e.policySource}`,
    ...e.checks.map((c) => `  [${c.pass ? "PASS" : "FAIL"}] ${c.name}: ${c.reason}`),
  ];
  if (e.simulation) {
    lines.push(
      e.simulation.ok
        ? `  simulation: OK (est. gas ${e.simulation.gasEstimate?.toString() ?? "?"})`
        : `  simulation: REVERT — ${e.simulation.revertReason}`
    );
  }
  lines.push(
    e.decision === "EXECUTED"
      ? `  DECISION: EXECUTED${e.txHash ? ` — tx ${e.txHash}` : ""}`
      : `  DECISION: BLOCKED — ${e.blockReason ?? "policy violation"}`
  );
  return lines.join("\n");
}

export async function writeAuditEntry(dir: string, entry: AuditEntry): Promise<string> {
  await fs.mkdir(dir, { recursive: true });
  const file = join(dir, `${entry.id}.json`);
  // Simulation results carry bigint gas estimates — serialize them as
  // strings instead of crashing the audit write (found live 4 Dec 2026:
  // the first executed swap's audit entry was lost to this).
  const json = JSON.stringify(
    entry,
    (_key, value: unknown) => (typeof value === "bigint" ? value.toString() : value),
    2
  );
  await fs.writeFile(file, json + "\n", "utf8");
  return file;
}
