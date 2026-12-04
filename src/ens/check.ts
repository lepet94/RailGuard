// RailGuard — ENS policy diagnostic (read-only, no private key needed).
// Usage: npm run ens:check -- [name]        (default: railguard.eth)
//
// On Sepolia this exercises the ENSv2 reader in src/policy/ens.ts:
//   1. ETHRegistry status of the .eth label (unregistered / reserved-v1 / registered)
//   2. Universal Resolver findResolver() for the full name
//   3. The four railguard.* text records + description, read via ENSIP-10
//      resolve() through the ENSv2 Universal Resolver
//   4. The effective policy readPolicyFromEns() derives from them
// An unregistered name is reported as a first-class state (exit code 0):
// it means "registration pending", not "reader broken".
import { ethers } from "ethers";
import { CHAIN_ID_SEPOLIA, TOKENS_SEPOLIA } from "../config.js";
import { defaultPolicy } from "../policy/engine.js";
import {
  ENSV2_SEPOLIA,
  EnsNameNotRegisteredError,
  findEnsV2Resolver,
  getEnsV2EthNameStatus,
  getEnsV2Text,
  readPolicyFromEns,
} from "../policy/ens.js";

const NAME = process.argv[2] || process.env.AGENT_ENS_NAME || "railguard.eth";
const RPC_URL = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
const KEYS = [
  "railguard.max_tx_usd",
  "railguard.daily_cap_usd",
  "railguard.allowlist",
  "railguard.router",
  "description",
];

async function main(): Promise<void> {
  const provider = new ethers.JsonRpcProvider(RPC_URL, CHAIN_ID_SEPOLIA);
  console.log(`ENS check for ${NAME} on Sepolia (${CHAIN_ID_SEPOLIA})`);
  console.log(`  Universal Resolver: ${ENSV2_SEPOLIA.universalResolver}`);
  console.log(`  ENSv2 ETHRegistry:  ${ENSV2_SEPOLIA.ethRegistry}`);

  const parts = NAME.split(".");
  if (parts.length === 2 && parts[1] === "eth") {
    const status = await getEnsV2EthNameStatus(provider, parts[0]);
    console.log(`  ETHRegistry status of '${parts[0]}': ${status}`);
  }

  const resolver = await findEnsV2Resolver(provider, NAME);
  console.log(`  findResolver: ${resolver}`);
  if (resolver === ethers.ZeroAddress) {
    console.log(
      "  -> NOT REGISTERED in ENSv2 yet. Register via sepolia.app.ens.domains; " +
        "the policy reader will pick the name up as soon as it has a resolver."
    );
    return;
  }

  for (const key of KEYS) {
    const value = await getEnsV2Text(provider, NAME, key);
    console.log(`  text(${key}): ${value ?? "(unset)"}`);
  }

  const fallback = defaultPolicy(50, 200, [
    TOKENS_SEPOLIA.ETH,
    TOKENS_SEPOLIA.WETH,
    TOKENS_SEPOLIA.USDC,
  ]);
  try {
    const policy = await readPolicyFromEns(provider, NAME, fallback);
    console.log("  effective policy:", JSON.stringify(policy, null, 2));
  } catch (error) {
    if (error instanceof EnsNameNotRegisteredError) {
      console.log(`  -> ${error.message}`);
      return;
    }
    throw error;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
