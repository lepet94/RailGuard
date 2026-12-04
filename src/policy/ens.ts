// RailGuard — ENS policy reader.
// The agent's policy lives on-chain as text records on its ENS name, e.g.
// railguard.eth:
//   railguard.max_tx_usd   -> "50"
//   railguard.daily_cap_usd -> "200"
//   railguard.allowlist    -> "0x...,0x..." (token addresses, comma separated)
//   railguard.router       -> "0x7E4f..."   (Universal Router, comma separated)
//   description            -> human-readable description
// Changing a text record changes agent behaviour with no redeploy — that is
// the ENS prize narrative: "ENS as agent policy registry".
//
// Two resolution stacks are supported, picked by chain:
//  - ENSv1 (mainnet and everywhere else): the classic registry + resolver
//    flow via ethers' provider.getResolver(). Mainnet still resolves through
//    ENSv1 until the ENSv2 launch completes (docs.ens.domains/learn/deployments).
//  - ENSv2 (Sepolia, chain 11155111): Sepolia has migrated to ENSv2. Names
//    live in the v2 registry hierarchy (RootRegistry -> ETHRegistry) and are
//    invisible to the v1 registry. Resolution goes through the ENSv2
//    Universal Resolver (ENSIP-10): findResolver(dnsName), then
//    resolve(dnsName, text(node, key)). See ENSV2_SEPOLIA below.
import { ethers } from "ethers";
import type { Policy } from "./engine.js";

const POLICY_KEYS = {
  maxTx: "railguard.max_tx_usd",
  dailyCap: "railguard.daily_cap_usd",
  allowlist: "railguard.allowlist",
  router: "railguard.router",
} as const;

function applyRecords(
  fallback: Policy,
  ensName: string,
  records: Record<(typeof POLICY_KEYS)[keyof typeof POLICY_KEYS], string | null>
): Policy {
  const policy: Policy = {
    ...fallback,
    source: "ens",
    ensName,
  };
  const maxTx = records[POLICY_KEYS.maxTx];
  const dailyCap = records[POLICY_KEYS.dailyCap];
  const allowlist = records[POLICY_KEYS.allowlist];
  const router = records[POLICY_KEYS.router];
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

/** Read policy from the agent's ENS name. Throws if the name has no resolver. */
export async function readPolicyFromEns(
  provider: ethers.AbstractProvider,
  ensName: string,
  fallback: Policy
): Promise<Policy> {
  const { chainId } = await provider.getNetwork();
  if (chainId === BigInt(ENSV2_SEPOLIA.chainId)) {
    return readPolicyFromEnsV2(provider, ensName, fallback);
  }
  return readPolicyFromEnsV1(provider, ensName, fallback);
}

/** ENSv1 path: classic registry/resolver via ethers. */
async function readPolicyFromEnsV1(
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
  return applyRecords(fallback, ensName, {
    [POLICY_KEYS.maxTx]: maxTx,
    [POLICY_KEYS.dailyCap]: dailyCap,
    [POLICY_KEYS.allowlist]: allowlist,
    [POLICY_KEYS.router]: router,
  });
}

/** Resolve the agent's ENS name to an address (forward resolution). */
export async function resolveEnsAddress(
  provider: ethers.AbstractProvider,
  ensName: string
): Promise<string | null> {
  const { chainId } = await provider.getNetwork();
  if (chainId === BigInt(ENSV2_SEPOLIA.chainId)) {
    try {
      return await ensV2ResolveAddress(provider, ensName);
    } catch (error) {
      if (error instanceof EnsNameNotRegisteredError) return null;
      throw error;
    }
  }
  return provider.resolveName(ensName);
}

// ---------------------------------------------------------------------------
// ENSv2 on Sepolia
//
// Deployment (docs.ens.domains/learn/deployments, "Sepolia (ENSv2)"),
// verified on-chain 2026-12-04:
//  - The Universal Resolver proxy answers ROOT_REGISTRY() with the docs'
//    RootRegistry address, i.e. the docs deployment is the live one wired
//    into the resolver entry point.
//  - findResolver(dnsEncode("railguard.eth")) returns resolver = address(0)
//    while the name is unregistered; resolve() reverts ResolverNotFound.
//  - hello.eth (status REGISTERED in the v2 ETHRegistry) resolves through
//    the same path: findResolver returns its per-account Permissioned
//    Resolver and resolve(text(node, key)) answers (empty string for unset
//    keys) — the classic ENSIP-5 text(bytes32, string) record interface is
//    unchanged in ENSv2; only the registry/resolver discovery moved.
// ---------------------------------------------------------------------------

export const ENSV2_SEPOLIA = {
  chainId: 11155111,
  /** UpgradableUniversalResolverProxy — the resolution entry point. Same address on mainnet and Sepolia. */
  universalResolver: "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe",
  /** UniversalResolverV2 implementation behind the proxy (informational). */
  universalResolverV2Impl: "0x24e1d8e068620b647ca097f961a61055f4f42d72",
  /** ETHRegistry — ERC-1155 registry holding .eth names in ENSv2. */
  ethRegistry: "0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4",
  /** ETHRegistrar — ENSv2 .eth registrar (registration happens via sepolia.app.ens.domains). */
  ethRegistrar: "0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3",
  /** RootRegistry — ROOT_REGISTRY() of the Universal Resolver; sanity anchor for the deployment. */
  rootRegistry: "0xb458d6a3a77919449d03e7a6903c26827c1ec43f",
} as const;

/** Thrown when a name has no resolver in the ENSv2 registry hierarchy —
 *  i.e. it is not registered (yet). Distinct from an RPC/integration failure:
 *  catching this means "go register the name", not "the reader is broken". */
export class EnsNameNotRegisteredError extends Error {
  readonly ensName: string;
  constructor(ensName: string) {
    super(
      `ENSv2: name ${ensName} is not registered on Sepolia — the Universal Resolver ` +
        `found no resolver for it in the ENSv2 registry hierarchy. Register it via ` +
        `sepolia.app.ens.domains, then set the railguard.* text records on its resolver.`
    );
    this.name = "EnsNameNotRegisteredError";
    this.ensName = ensName;
  }
}

const UNIVERSAL_RESOLVER_ABI = [
  "function findResolver(bytes name) view returns (address resolver, bytes32 node, uint256 offset)",
  "function resolve(bytes name, bytes data) view returns (bytes result, address resolver)",
] as const;

const RESOLVER_RECORDS_ABI = [
  "function text(bytes32 node, string key) view returns (string)",
  "function addr(bytes32 node) view returns (address)",
] as const;

const ETH_REGISTRY_ABI = [
  "function getStatus(uint256 labelId) view returns (uint8)",
] as const;

// ENSIP-10 ResolverNotFound(bytes name) error selector.
const RESOLVER_NOT_FOUND_SELECTOR = "0x77209fe8";

function isResolverNotFound(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const data = (error as { data?: unknown }).data;
  return typeof data === "string" && data.startsWith(RESOLVER_NOT_FOUND_SELECTOR);
}

/** Low-level call helper: CCIP-Read enabled so offchain resolvers also work. */
async function call(
  provider: ethers.AbstractProvider,
  to: string,
  iface: ethers.Interface,
  fragment: string,
  args: unknown[]
): Promise<ethers.Result> {
  const raw = await provider.call({
    to,
    data: iface.encodeFunctionData(fragment, args),
    enableCcipRead: true,
  });
  return iface.decodeFunctionResult(fragment, raw);
}

const urIface = new ethers.Interface(UNIVERSAL_RESOLVER_ABI);
const recordsIface = new ethers.Interface(RESOLVER_RECORDS_ABI);

/** ENSv2: find the name's resolver through the Universal Resolver.
 *  Returns the zero address when the name is unregistered. */
export async function findEnsV2Resolver(
  provider: ethers.AbstractProvider,
  ensName: string
): Promise<string> {
  const dnsName = ethers.dnsEncode(ensName);
  const [resolver] = await call(
    provider,
    ENSV2_SEPOLIA.universalResolver,
    urIface,
    "findResolver",
    [dnsName]
  );
  return resolver as string;
}

/** ENSv2: read one text record through the Universal Resolver (ENSIP-10). */
export async function getEnsV2Text(
  provider: ethers.AbstractProvider,
  ensName: string,
  key: string
): Promise<string | null> {
  const dnsName = ethers.dnsEncode(ensName);
  const node = ethers.namehash(ensName);
  const data = recordsIface.encodeFunctionData("text", [node, key]);
  let result: ethers.Result;
  try {
    result = await call(provider, ENSV2_SEPOLIA.universalResolver, urIface, "resolve", [
      dnsName,
      data,
    ]);
  } catch (error) {
    if (isResolverNotFound(error)) throw new EnsNameNotRegisteredError(ensName);
    throw error;
  }
  const [resultBytes] = result;
  const [value] = recordsIface.decodeFunctionResult("text", resultBytes as string);
  return value === "" ? null : (value as string);
}

/** ENSv2: forward-resolve a name to its ETH address through the Universal Resolver. */
async function ensV2ResolveAddress(
  provider: ethers.AbstractProvider,
  ensName: string
): Promise<string | null> {
  const dnsName = ethers.dnsEncode(ensName);
  const node = ethers.namehash(ensName);
  const data = recordsIface.encodeFunctionData("addr", [node]);
  let result: ethers.Result;
  try {
    result = await call(provider, ENSV2_SEPOLIA.universalResolver, urIface, "resolve", [
      dnsName,
      data,
    ]);
  } catch (error) {
    if (isResolverNotFound(error)) throw new EnsNameNotRegisteredError(ensName);
    throw error;
  }
  const [resultBytes] = result;
  const [address] = recordsIface.decodeFunctionResult("addr", resultBytes as string);
  return address === ethers.ZeroAddress ? null : (address as string);
}

/** ENSv2 .eth name status from the ETHRegistry (2LD labels only):
 *  0 = unregistered, 1 = reserved (unmigrated ENSv1 name), 2 = registered in ENSv2. */
export type EnsV2EthNameStatus = "unregistered" | "reserved-v1" | "registered";

export async function getEnsV2EthNameStatus(
  provider: ethers.AbstractProvider,
  label: string
): Promise<EnsV2EthNameStatus> {
  const iface = new ethers.Interface(ETH_REGISTRY_ABI);
  const labelId = ethers.keccak256(ethers.toUtf8Bytes(label));
  const [status] = await call(provider, ENSV2_SEPOLIA.ethRegistry, iface, "getStatus", [
    labelId,
  ]);
  switch (Number(status)) {
    case 0:
      return "unregistered";
    case 1:
      return "reserved-v1";
    case 2:
      return "registered";
    default:
      throw new Error(`ENSv2 ETHRegistry returned unknown status ${String(status)} for label ${label}`);
  }
}

/** ENSv2 policy read (Sepolia). Throws EnsNameNotRegisteredError when the
 *  name has no resolver in the v2 hierarchy. */
async function readPolicyFromEnsV2(
  provider: ethers.AbstractProvider,
  ensName: string,
  fallback: Policy
): Promise<Policy> {
  const resolver = await findEnsV2Resolver(provider, ensName);
  if (resolver === ethers.ZeroAddress) {
    throw new EnsNameNotRegisteredError(ensName);
  }
  const get = async (key: string): Promise<string | null> => {
    try {
      return await getEnsV2Text(provider, ensName, key);
    } catch (error) {
      if (error instanceof EnsNameNotRegisteredError) throw error;
      return null;
    }
  };
  const [maxTx, dailyCap, allowlist, router] = await Promise.all([
    get(POLICY_KEYS.maxTx),
    get(POLICY_KEYS.dailyCap),
    get(POLICY_KEYS.allowlist),
    get(POLICY_KEYS.router),
  ]);
  return applyRecords(fallback, ensName, {
    [POLICY_KEYS.maxTx]: maxTx,
    [POLICY_KEYS.dailyCap]: dailyCap,
    [POLICY_KEYS.allowlist]: allowlist,
    [POLICY_KEYS.router]: router,
  });
}
