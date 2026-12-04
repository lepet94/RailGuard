// RailGuard — simulation layer.
// Before ANY signature, the final transaction (from /swap, and any approval
// tx) is dry-run with eth_call against the Sepolia RPC. A revert = BLOCK.
// The result (success / revert reason + balance-change estimate) is written
// into the audit log. This complements Uniswap's own quote simulation — it
// does not replace it.
import { ethers } from "ethers";

export interface SimulationResult {
  ok: boolean;
  revertReason: string | null;
  gasEstimate: bigint | null;
}

export async function simulateTx(
  provider: ethers.Provider,
  tx: { to: string; data: string; value: bigint; from: string }
): Promise<SimulationResult> {
  try {
    const gas = await provider.estimateGas({
      to: tx.to,
      data: tx.data,
      value: tx.value,
      from: tx.from,
    });
    // eth_call dry run: returns data on success, throws on revert.
    await provider.call({ to: tx.to, data: tx.data, value: tx.value, from: tx.from });
    return { ok: true, revertReason: null, gasEstimate: gas };
  } catch (err) {
    return {
      ok: false,
      revertReason: err instanceof Error ? err.message.slice(0, 500) : String(err).slice(0, 500),
      gasEstimate: null,
    };
  }
}
