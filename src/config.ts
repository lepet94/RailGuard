// RailGuard — configuration & chain constants.
// All values come from env; nothing secret is hardcoded.
import "node:process";

function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var ${name}`);
  return v;
}

function opt(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

export const CHAIN_ID_SEPOLIA = 11155111;
export const CHAIN_ID_UNICHAIN_SEPOLIA = 1301;
export const CHAIN_ID_BASE_SEPOLIA = 84532;

// Universal Routers (official deployments, per chain) — the only swap entry
// points the policy engine will ever allow.
// Sepolia addresses verified against the official Uniswap v4 deployments doc
// on 4 Dec 2026:
//   Universal Router       0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b
//   Universal Router 2.1.1 0x7dfd4f31be6814d2906bde155c3e1b146eac1468
//   Universal Router 2.1.2 0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3
// The Trading API returns swap transactions targeting the base Universal
// Router (0x3A9D...) even when the x-universal-router-version: 2.0 header is
// sent, so the primary entry below is 0x3A9D... and the allowlist carries
// every official UR deployment on the chain.
export const UNIVERSAL_ROUTER: Record<number, string> = {
  [CHAIN_ID_SEPOLIA]: "0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b",
};

export const UNIVERSAL_ROUTER_ALLOWLIST: Record<number, string[]> = {
  [CHAIN_ID_SEPOLIA]: [
    "0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b",
    "0x7dfd4f31be6814d2906bde155c3e1b146eac1468",
    "0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3",
  ],
};

// Well-known Sepolia token addresses (verified against Etherscan during build).
export const TOKENS_SEPOLIA = {
  WETH: "0xfFf9976782d46CC05630D1f6eBAb18b2324d6B1",
  // USDC on Sepolia (Circle docs, verified 4 Dec 2026). 6 decimals.
  USDC: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
  // Native ETH is represented by the zero address in the Trading API.
  ETH: "0x0000000000000000000000000000000000000000",
} as const;

export interface RailGuardConfig {
  rpcUrl: string;
  chainId: number;
  agentPrivateKey: string;
  uniswapApiKey: string | null;
  agentEnsName: string | null;
  policyMaxTxUsd: number;
  policyDailyCapUsd: number;
  auditDir: string;
}

export function loadConfig(): RailGuardConfig {
  return {
    rpcUrl: opt("SEPOLIA_RPC_URL", "https://ethereum-sepolia-rpc.publicnode.com"),
    chainId: Number(opt("CHAIN_ID", String(CHAIN_ID_SEPOLIA))),
    agentPrivateKey: req("AGENT_PRIVATE_KEY"),
    // The Uniswap key may be absent from env: the client then calls the API
    // through the Secure Vault bridge instead of direct fetch. Never invent
    // a key, and never write the vault key into env or a file.
    uniswapApiKey: process.env.UNISWAP_API_KEY ?? null,
    agentEnsName: process.env.AGENT_ENS_NAME || null,
    policyMaxTxUsd: Number(opt("POLICY_MAX_TX_USD", "50")),
    policyDailyCapUsd: Number(opt("POLICY_DAILY_CAP_USD", "200")),
    auditDir: opt("AUDIT_DIR", "./audit-logs"),
  };
}
