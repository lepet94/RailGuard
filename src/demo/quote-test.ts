// RailGuard — Day 1 liquidity check.
// Quotes a tiny swap on Sepolia via the Uniswap Trading API and reports
// whether a CLASSIC route exists. No signing, no broadcast.
// Usage: UNISWAP_API_KEY=... npx tsx src/demo/quote-test.ts [tokenOut] [amountEth]
import { ethers } from "ethers";
import { loadConfig, TOKENS_SEPOLIA } from "../config.js";
import { UniswapClient } from "../uniswap/client.js";

const TOKEN_OUT: Record<string, string> = {
  WETH: TOKENS_SEPOLIA.WETH,
  USDC: TOKENS_SEPOLIA.USDC,
};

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
  console.log("routing:", quote.routing);
  console.log("amountOut:", quote.quote.amountOut);
  console.log("gasFeeUSD:", quote.quote.gasFeeUSD ?? "n/a");
  console.log("route:", quote.quote.routeString ?? "n/a");
  console.log("permitAmount:", quote.permitAmount ?? "n/a");
  console.log("RESULT: CLASSIC route available on Sepolia:", quote.routing === "CLASSIC");
}

main().catch((e) => {
  console.error("QUOTE FAILED:", (e as Error).message);
  process.exit(1);
});
