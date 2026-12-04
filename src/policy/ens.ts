// RailGuard — ENS policy reader.
// The agent's policy lives on-chain as text records on its ENS name, e.g.
// agent.railguard.eth:
//   railguard.max_tx_usd   -> "50"
//   railguard.daily_cap_usd -> "200"
//   railguard.allowlist    -> "0x...,0x..." (token addresses, comma separated)
//   railguard.router       -> "0x7E4f..."   (Universal Router, comma separated)
//   description            -> human-readable description
// Changing a text record changes agent behaviour with no redeploy — that is
// the ENS prize narrative: "ENS as agent policy registry".
import { ethers } from "ethers";
import { defaultPolicy, type Policy } from "./engine.js";

const POLICY_KEYS = {
  maxTx: "railguard.max_tx_usd",
  dailyCap: "railguard.daily_cap_usd",
  allowlist: "railguard.allowlist",
  router: "railguard.router",
} as const;

/** Read policy from the agent's ENS name. Throws if the name has no resolver. */
export async function readPolicyFromEns(
  provider: ethers.AbstractProvider,
  ensName: string,
  fallback: Policy
): Promise<Policy> {
  const resolver = await provider.getResolver(ensName);
  if (!resolver) {
    throw new Error(`ENS name ${ensName} has no resolver on this chain`);
  }
  const get = async (key: string): Promise<string | null> => {
    try {
      return await resolver.getText(key);
    } catch {
      return null;
    }
  };
  const [maxTx, dailyCap, allowlist, router] = await Promise.all([
    get(POLICY_KEYS.maxTx),
    get(POLICY_KEYS.dailyCap),
    get(POLICY_KEYS.allowlist),
    get(POLICY_KEYS.router),
  ]);
  const policy: Policy = {
    ...fallback,
    source: "ens",
    ensName,
  };
  if (maxTx) policy.maxTxUsd = Number(maxTx);
  if (dailyCap) policy.dailyCapUsd = Number(dailyCap);
  if (allowlist) {
    policy.allowedTokens = allowlist
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  }
  if (router) {
    policy.allowedRouters = router
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  }
  return policy;
}

/** Resolve the agent's ENS name to an address (forward resolution). */
export async function resolveEnsAddress(
  provider: ethers.AbstractProvider,
  ensName: string
): Promise<string | null> {
  return provider.resolveName(ensName);
}
