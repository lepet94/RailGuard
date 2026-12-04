// RailGuard — Uniswap Trading API client (CLASSIC routing only).
// Docs: developers.uniswap.org — Trading API.
// Base: https://trade-api.gateway.uniswap.org/v1
// Auth: x-api-key header. Every request here forces protocols V2/V3/V4 so
// routing is always CLASSIC (no UniswapX DUTCH orders on testnet) and
// permitAmount EXACT (never FULL / unlimited) — see policy engine.
//
// Transports:
//  - If UNISWAP_API_KEY is set in env, calls go direct via fetch.
//  - Otherwise calls shell out to the Secure Vault bridge
//    (~/workspace/custom-connectors/custom.uniswap/bin/uniswap_api.py), which
//    attaches the vault-held key through the dynamic_credentials surrogate.
//    The key itself never enters this process, a file, or a log.
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import type { RailGuardConfig } from "../config.js";

const BASE = "https://trade-api.gateway.uniswap.org/v1";

/** Run the vault bridge: JSON body in on stdin, raw JSON out on stdout. */
function runBridge(endpoint: string, body: Record<string, unknown>): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      "python3",
      [bridgePath(), endpoint],
      { timeout: 90_000, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          const e = new Error(stderr?.trim() || err.message) as Error & { stderr?: string };
          e.stderr = stderr;
          reject(e);
        } else {
          resolve(stdout);
        }
      }
    );
    child.stdin?.end(JSON.stringify(body));
  });
}

function bridgePath(): string {
  return (
    process.env.UNISWAP_BRIDGE_PATH ??
    join(homedir(), "workspace/custom-connectors/custom.uniswap/bin/uniswap_api.py")
  );
}

export interface QuoteRequest {
  tokenIn: string;
  tokenOut: string;
  tokenInChainId: number;
  tokenOutChainId: number;
  /** Amount in the token's smallest unit, as a decimal string. */
  amount: string;
  type?: "EXACT_INPUT";
  swapper: string;
  slippageTolerance?: number;
}

export interface QuoteLeg {
  amount: string;
  token: string;
  [k: string]: unknown;
}

export interface QuoteOutputLeg extends QuoteLeg {
  recipient?: string;
  minimumAmount?: string;
}

// Response shape verified live against the Trading API (4 Dec 2026):
// amounts live at quote.input.amount / quote.output.amount. There is NO
// quote.amountOut field and NO top-level permitAmount in the response —
// permitAmount EXACT is a request-side setting only (see quote() below).
export interface QuoteResponse {
  quote: {
    input: QuoteLeg;
    output: QuoteOutputLeg;
    gasFeeUSD?: string;
    routeString?: string;
    slippage?: number;
    [k: string]: unknown;
  };
  routing: "CLASSIC" | "WRAP" | "UNWRAP" | "BRIDGE" | string;
  permitData?: unknown;
  swapper?: string;
  [k: string]: unknown;
}

// Response shape verified live (4 Dec 2026): /swap returns only the swap
// transaction plus gas metadata — no quote echo, no routing field.
export interface SwapResponse {
  swap: { to: string; data: string; value: string };
  gasFee?: string;
  requestId?: string;
  [k: string]: unknown;
}

export class UniswapClient {
  private readonly apiKey: string | null;

  constructor(cfg: RailGuardConfig) {
    // Null is fine: the bridge transport is used instead of direct fetch.
    this.apiKey = cfg.uniswapApiKey;
  }

  private async post<T>(path: string, body: Record<string, unknown>): Promise<T> {
    return this.apiKey ? this.postDirect<T>(path, body) : this.postViaBridge<T>(path, body);
  }

  private async postDirect<T>(path: string, body: Record<string, unknown>): Promise<T> {
    const res = await fetch(`${BASE}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": this.apiKey as string,
        // Agent attribution header (official uniswap-ai skill).
        "x-agent-info": "railguard/1.0.0",
        "x-universal-router-version": "2.0",
      },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`Uniswap API ${path} returned non-JSON (HTTP ${res.status}): ${text.slice(0, 200)}`);
    }
    if (!res.ok) {
      const detail =
        typeof json === "object" && json !== null && "detail" in json
          ? String((json as { detail: unknown }).detail)
          : text.slice(0, 300);
      throw new Error(`Uniswap API ${path} HTTP ${res.status}: ${detail}`);
    }
    return json as T;
  }

  private async postViaBridge<T>(path: string, body: Record<string, unknown>): Promise<T> {
    const endpoint = path.replace(/^\//, "");
    let stdout: string;
    try {
      stdout = await runBridge(endpoint, body);
    } catch (e) {
      const err = e as { stderr?: string; message?: string };
      let detail = err.stderr?.trim() ?? err.message ?? "unknown bridge error";
      try {
        const parsed = JSON.parse(detail) as { error?: string; detail?: string };
        detail = `${parsed.error ?? "bridge error"}: ${(parsed.detail ?? "").slice(0, 300)}`;
      } catch {
        detail = detail.slice(0, 300);
      }
      throw new Error(`Uniswap API ${path} via bridge failed: ${detail}`);
    }
    try {
      return JSON.parse(stdout) as T;
    } catch {
      throw new Error(`Uniswap API ${path} via bridge returned non-JSON: ${stdout.slice(0, 200)}`);
    }
  }

  /** POST /check_approval — returns an approval tx if one is needed. */
  async checkApproval(req: {
    token: string;
    amount: string;
    walletAddress: string;
    tokenChainId: number;
    spender: string;
  }): Promise<{ approval?: { to: string; data: string; value: string } }> {
    return this.post("/check_approval", {
      token: req.token,
      amount: req.amount,
      walletAddress: req.walletAddress,
      // The API rejects the call without a top-level chainId (verified live
      // 4 Dec 2026: HTTP 400 "chainId is required").
      chainId: req.tokenChainId,
      tokenChainId: req.tokenChainId,
      spender: req.spender,
    });
  }

  /** POST /quote — CLASSIC protocols only, EXACT_INPUT. */
  async quote(req: QuoteRequest): Promise<QuoteResponse> {
    const body: Record<string, unknown> = {
      tokenIn: req.tokenIn,
      tokenOut: req.tokenOut,
      tokenInChainId: req.tokenInChainId,
      tokenOutChainId: req.tokenOutChainId,
      amount: req.amount,
      type: req.type ?? "EXACT_INPUT",
      swapper: req.swapper,
      protocols: ["V2", "V3", "V4"],
      permitAmount: "EXACT",
    };
    if (req.slippageTolerance !== undefined) body.slippageTolerance = req.slippageTolerance;
    return this.post<QuoteResponse>("/quote", body);
  }

  /** POST /swap — returns the unsigned transaction. Never modify `data`.
   *  The endpoint takes the FULL quote response as its body (verified live
   *  4 Dec 2026): wrapping it in { quote } fails validation with
   *  '"quote" does not match any of the allowed types'. Null permit fields
   *  must be omitted — with native-ETH input permitData is null and the API
   *  rejects it with '"permitData" must be of type object'. (For ERC20 inputs
   *  the caller must sign permitData first and pass the signature; RailGuard's
   *  flows use native ETH input, where no permit exists.) */
  async swap(quote: QuoteResponse): Promise<SwapResponse> {
    const body: Record<string, unknown> = { ...quote };
    if (body.permitData == null) delete body.permitData;
    if (body.permitTransaction == null) delete body.permitTransaction;
    return this.post<SwapResponse>("/swap", body);
  }
}
