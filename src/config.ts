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

// Universal Router (official, per chain) — the only swap entry point allowed.
export const UNIVERSAL_ROUTER: Record<number, string> = {
  [CHAIN_ID_SEPOLIA]: "0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3",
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
    // The Uniswap key may be absent: quote/swap then fail loudly, everything
    // else (policy engine, simulation, audit) still runs. Never invent a key.
    uniswapApiKey: process.env.UNISWAP_API_KEY ?? null,
    agentEnsName: process.env.AGENT_ENS_NAME ?? null,
    policyMaxTxUsd: Number(opt("POLICY_MAX_TX_USD", "50")),
    policyDailyCapUsd: Number(opt("POLICY_DAILY_CAP_USD", "200")),
    auditDir: opt("AUDIT_DIR", "./audit-logs"),
  };
}

export function uniswapApiKeyOrThrow(cfg: RailGuardConfig): string {
  if (!cfg.uniswapApiKey) {
    throw new Error(
      "UNISWAP_API_KEY is not set. The key is held in the Secure Vault — " +
        "provide it via .env (UNISWAP_API_KEY=...) to run quote/swap. " +
        "Never paste it into chat."
    );
  }
  return cfg.uniswapApiKey;
}
