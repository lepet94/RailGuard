// RailGuard — Uniswap Trading API client (CLASSIC routing only).
// Docs: developers.uniswap.org — Trading API.
// Base: https://trade-api.gateway.uniswap.org/v1
// Auth: x-api-key header. Every request here forces protocols V2/V3/V4 so
// routing is always CLASSIC (no UniswapX DUTCH orders on testnet) and
// permitAmount EXACT (never FULL / unlimited) — see policy engine.
import { uniswapApiKeyOrThrow, type RailGuardConfig } from "../config.js";

const BASE = "https://trade-api.gateway.uniswap.org/v1";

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

export interface QuoteResponse {
  quote: {
    amountOut: string;
    gasFeeUSD?: string;
    routeString?: string;
  };
  routing: "CLASSIC" | "WRAP" | "UNWRAP" | "BRIDGE" | string;
  permitData?: unknown;
  permitAmount?: string;
  swapper?: string;
  [k: string]: unknown;
}

export interface SwapResponse {
  swap: { to: string; data: string; value: string };
  quote: QuoteResponse["quote"];
  routing: string;
  [k: string]: unknown;
}

export class UniswapClient {
  private readonly apiKey: string;

  constructor(cfg: RailGuardConfig) {
    this.apiKey = uniswapApiKeyOrThrow(cfg);
  }

  private async post<T>(path: string, body: Record<string, unknown>): Promise<T> {
    const res = await fetch(`${BASE}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": this.apiKey,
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

  /** POST /swap — returns the unsigned transaction. Never modify `data`. */
  async swap(quote: QuoteResponse): Promise<SwapResponse> {
    return this.post<SwapResponse>("/swap", { quote });
  }
}
