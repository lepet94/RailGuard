import { ethers } from "ethers";
import { loadConfig, TOKENS_SEPOLIA, UNIVERSAL_ROUTER_ALLOWLIST } from "../config.js";
import { readPolicyFromEns } from "../policy/ens.js";
import { defaultPolicy } from "../policy/engine.js";

/**
 * Register the agent's ENS name and publish the RailGuard policy as text records.
 *
 * Intended flow (ENS v1 registrar, commit-reveal):
 *   1. Preflight: name unregistered, registrar controller authorized, balance covers rent.
 *   2. commit(makeCommitment(...)) -> wait minCommitmentAge -> register{ value: rentPrice }.
 *   3. Point the name at the Public Resolver, set addr + the policy text records
 *      (railguard.max_tx_usd / railguard.daily_cap_usd / railguard.allowlist / railguard.router).
 *   4. Verify by reading the policy back through readPolicyFromEns().
 *
 * STATUS on Sepolia (verified on-chain 2026-12-04): BLOCKED by the network, not by this code.
 * Sepolia has migrated to ENSv2 (see https://docs.ens.domains/learn/deployments — Sepolia
 * resolves through the ENSv2 ETHRegistry + UniversalResolverV2, registration via
 * sepolia.app.ens.domains). The legacy v1 stack is decommissioned: the base registrar's
 * controllers() mapping is false for every deployed legacy controller
 * (0xfb3cE5D01e0f33f41DbB39035dB9745962F1f968 and 0x59E16fcCd424Cc24e280Be16E11Bcd56fb0CE547),
 * so register() would revert inside BaseRegistrar.register (onlyController), and the
 * documented legacy controller answers no known makeCommitment() signature.
 * Registration on Sepolia therefore happens through ENSv2 (sepolia.app.ens.domains),
 * driven by Cecep in the browser. That is no longer a dead end for the policy reader:
 * src/policy/ens.ts reads Sepolia names through the ENSv2 Universal Resolver
 * (ENSIP-10 findResolver/resolve against the v2 registry hierarchy), so a v2-registered
 * railguard.eth with the records below IS readable by readPolicyFromEns(). Verify with
 * `npm run ens:check`. This script stops at preflight on Sepolia (exit code 2, no gas
 * spent) and runs end-to-end on any network where a v1 controller is authorized
 * (e.g. mainnet).
 * Set ENS_REGISTER_DRY_RUN=1 to stop after preflight even when registration is possible.
 */

const NAME = process.env.AGENT_ENS_NAME || "railguard.eth";
const LABEL = NAME.split(".")[0];

// Sepolia legacy ENS v1 deployments (docs.ens.domains/learn/deployments, "Sepolia (Legacy)").
const REGISTRY_ADDRESS = "0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e";
const CONTROLLER_ADDRESS =
  process.env.ENS_CONTROLLER_ADDRESS || "0xfb3cE5D01e0f33f41DbB39035dB9745962F1f968";
const PUBLIC_RESOLVER = "0xE99638b40E4Fff0129D56f03b55b6bbC4BBE49b5";

const REGISTRY_ABI = [
  "function owner(bytes32 node) view returns (address)",
  "function resolver(bytes32 node) view returns (address)",
  "function setResolver(bytes32 node, address resolver)",
];
const BASE_REGISTRAR_ABI = ["function controllers(address) view returns (bool)"];
const CONTROLLER_ABI = [
  "function available(string name) view returns (bool)",
  "function rentPrice(string name, uint256 duration) view returns (uint256 base, uint256 premium)",
  "function minCommitmentAge() view returns (uint256)",
  "function makeCommitment(string name, address owner, uint256 duration, bytes32 secret, address resolver, bytes[] data, bool reverseRecord, uint16 ownerControlledFuses) view returns (bytes32)",
  "function commit(bytes32 commitment)",
  "function register(string name, address owner, uint256 duration, bytes32 secret, address resolver, bytes[] data, bool reverseRecord, uint16 ownerControlledFuses) payable",
];
const RESOLVER_ABI = [
  "function setAddr(bytes32 node, address addr)",
  "function setText(bytes32 node, string key, string value)",
];

/** The policy this script publishes — mirrors the demo defaults in src/policy/engine.ts. */
export function policyTextRecords(routerAllowlist: string[]): Record<string, string> {
  return {
    "railguard.max_tx_usd": "50",
    "railguard.daily_cap_usd": "200",
    "railguard.allowlist": [TOKENS_SEPOLIA.ETH, TOKENS_SEPOLIA.WETH, TOKENS_SEPOLIA.USDC].join(","),
    "railguard.router": routerAllowlist.join(","),
  };
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  const provider = new ethers.JsonRpcProvider(cfg.rpcUrl, cfg.chainId);
  const wallet = new ethers.Wallet(cfg.agentPrivateKey, provider);
  const node = ethers.namehash(NAME);

  const registry = new ethers.Contract(REGISTRY_ADDRESS, REGISTRY_ABI, provider);
  const baseRegistrarAddress: string = await registry.owner(ethers.namehash("eth"));
  const baseRegistrar = new ethers.Contract(baseRegistrarAddress, BASE_REGISTRAR_ABI, provider);
  const controller = new ethers.Contract(CONTROLLER_ADDRESS, CONTROLLER_ABI, provider);

  console.log(`ENS registration preflight for ${NAME} (owner ${wallet.address})`);
  const currentOwner: string = await registry.owner(node);
  console.log(`  registry owner of ${NAME}: ${currentOwner}`);
  if (currentOwner !== ethers.ZeroAddress) {
    throw new Error(`${NAME} is already registered (owner ${currentOwner}); aborting.`);
  }
  console.log(`  controller.available('${LABEL}'): ${await controller.available(LABEL)}`);

  const authorized: boolean = await baseRegistrar.controllers(CONTROLLER_ADDRESS);
  console.log(`  baseRegistrar.controllers(${CONTROLLER_ADDRESS}): ${authorized}`);
  if (!authorized) {
    console.error(
      [
        "BLOCKED: the legacy ENS registrar controller is not authorized on the Sepolia base registrar.",
        "Sepolia has migrated to ENSv2; .eth registration there happens via sepolia.app.ens.domains.",
        "The policy reader (src/policy/ens.ts) reads v2 names through the ENSv2 Universal Resolver,",
        "so once the name is registered with its text records, verify with `npm run ens:check`.",
        "No transaction was sent. See the header comment of this file for the full diagnosis.",
      ].join("\n"),
    );
    process.exit(2);
  }

  const duration = 365n * 24n * 3600n; // 1 year
  const price = await controller.rentPrice(LABEL, duration);
  const totalPrice: bigint = price.base + price.premium;
  const balance: bigint = await provider.getBalance(wallet.address);
  console.log(`  rent for 1 year: ${ethers.formatEther(totalPrice)} ETH; balance ${ethers.formatEther(balance)} ETH`);
  if (balance < totalPrice) throw new Error("Insufficient balance for registration rent.");
  if (process.env.ENS_REGISTER_DRY_RUN === "1") {
    console.log("ENS_REGISTER_DRY_RUN=1 — stopping after preflight.");
    return;
  }

  // Commit-reveal registration.
  const secret = ethers.randomBytes(32);
  const commitment: string = await controller.makeCommitment(
    LABEL, wallet.address, duration, secret, PUBLIC_RESOLVER, [], false, 0,
  );
  const controllerWriter = controller.connect(wallet) as ethers.Contract;
  const commitTx = await controllerWriter.commit(commitment);
  console.log(`  commit tx: ${commitTx.hash}`);
  await commitTx.wait();

  const minAge = Number(await controller.minCommitmentAge());
  console.log(`  waiting ${minAge + 5}s for the commitment to age...`);
  await new Promise((resolve) => setTimeout(resolve, (minAge + 5) * 1000));

  const registerTx = await controllerWriter.register(
    LABEL, wallet.address, duration, secret, PUBLIC_RESOLVER, [], false, 0,
    { value: totalPrice },
  );
  console.log(`  register tx: ${registerTx.hash}`);
  await registerTx.wait();

  // Resolver + records.
  const registryWriter = registry.connect(wallet) as ethers.Contract;
  if ((await registry.resolver(node)) !== PUBLIC_RESOLVER) {
    const setResolverTx = await registryWriter.setResolver(node, PUBLIC_RESOLVER);
    await setResolverTx.wait();
  }
  const resolver = new ethers.Contract(PUBLIC_RESOLVER, RESOLVER_ABI, wallet);
  const setAddrTx = await resolver.setAddr(node, wallet.address);
  await setAddrTx.wait();
  const records = policyTextRecords(UNIVERSAL_ROUTER_ALLOWLIST[cfg.chainId] ?? []);
  for (const [key, value] of Object.entries(records)) {
    const tx = await resolver.setText(node, key, value);
    console.log(`  setText ${key} tx: ${tx.hash}`);
    await tx.wait();
  }

  // Read-back verification through the project's own reader.
  const fallback = defaultPolicy(cfg.policyMaxTxUsd, cfg.policyDailyCapUsd);
  const policy = await readPolicyFromEns(provider, NAME, fallback);
  console.log("Read-back policy from ENS:", JSON.stringify(policy, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
