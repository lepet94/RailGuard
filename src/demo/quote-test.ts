// RailGuard — Day 1 liquidity check.
// Quotes a tiny swap on Sepolia via the Uniswap Trading API and reports
// whether a CLASSIC route exists. No signing, no broadcast.
// Usage: npx tsx src/demo/quote-test.ts [tokenOut] [amountEth]
// Auth: UNISWAP_API_KEY from env when set; otherwise the client falls back
// to the Secure Vault bridge (the key itself never leaves the vault).
import { ethers } from "ethers";
import { loadConfig, TOKENS_SEPOLIA } from "../config.js";
import { UniswapClient } from "../uniswap/client.js";

const TOKEN_OUT: Record<string, string> = {
  WETH: TOKENS_SEPOLIA.WETH,
  USDC: TOKENS_SEPOLIA.USDC,
};

const DECIMALS: Record<string, number> = { WETH: 18, USDC: 6 };

async function main() {
  const cfg = loadConfig();
  const tokenOutSymbol = (process.argv[2] ?? "USDC").toUpperCase();
  const amountEth = process.argv[3] ?? "0.001";
  const tokenOut = TOKEN_OUT[tokenOutSymbol] ?? process.argv[2]!;
  const wallet = new ethers.Wallet(cfg.agentPrivateKey);

  console.log(`Quoting ${amountEth} ETH -> ${tokenOutSymbol} (${tokenOut}) on chain ${cfg.chainId}...`);
  const client = new UniswapClient(cfg);
  const amount = ethers.parseEther(amountEth).toString();
  const quote = await client.quote({
    tokenIn: TOKENS_SEPOLIA.ETH,
    tokenOut,
    tokenInChainId: cfg.chainId,
    tokenOutChainId: cfg.chainId,
    amount,
    swapper: wallet.address,
  });
  const outAmount = quote.quote.output.amount;
  const decimals = DECIMALS[tokenOutSymbol] ?? 18;
  console.log("routing:", quote.routing);
  console.log(`output: ${outAmount} base units (${ethers.formatUnits(outAmount, decimals)} ${tokenOutSymbol})`);
  console.log("minimum output:", quote.quote.output.minimumAmount ?? "n/a");
  console.log("gasFeeUSD:", quote.quote.gasFeeUSD ?? "n/a");
  console.log("slippage:", quote.quote.slippage ?? "n/a");
  console.log("route:", quote.quote.routeString ?? "n/a");
  console.log("RESULT: CLASSIC route available on Sepolia:", quote.routing === "CLASSIC");
}

main().catch((e) => {
  console.error("QUOTE FAILED:", (e as Error).message);
  process.exit(1);
});
