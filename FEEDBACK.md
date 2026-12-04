# Feedback — Uniswap API & Developer Platform

*RailGuard's experience building on the Uniswap Trading API during ETHGlobal Agentic Markets (Dec 2026). This file is required for the Uniswap partner prize; it is a living draft and will be completed as the build progresses.*

## What worked well

- First live quote on Sepolia (4 Dec 2026): 0.001 ETH → USDC returned routing CLASSIC with a full V4 route, sensible slippage (2.5%) and price impact (0.46%). Testnet liquidity for the demo pair is real and usable.
- `permitAmount: "EXACT"` on the quote request is accepted and native-ETH input cleanly returns `permitData: null`.

## Friction & bugs

- The quote response shape differs from what the docs examples led us to expect: amounts live at `quote.input.amount` / `quote.output.amount`, and there is no `quote.amountOut` field and no top-level `permitAmount` echo. We only discovered this by inspecting a live response.
- `POST /check_approval` rejects a body that carries only `tokenChainId` with HTTP 400 `"chainId" is required` — a top-level `chainId` field is also required but this was not obvious from the reference.
- The approval transaction returned by `/check_approval` defaults to an **unlimited (uint256 max) allowance** even for a 1 USDC check. For an agent-safety project this is exactly the wrong default: we have to detect and refuse it in our policy layer. An exact-amount approval option on this endpoint would remove a whole class of agent risk.

### From the first live swaps (Day 1, 4 Dec 2026)

- `POST /swap` wants the **entire quote response object as its request body**. Wrapping it in the obvious envelope (`{ "quote": { ... } }`) is rejected with HTTP 400: `"quote" does not match any of the allowed types`. Nothing in the endpoint name or the error suggests the quote must be inlined at the top level; we found this by trial and error against the live API.
- Null fields from the quote must be stripped before calling `/swap`: a quote for native-ETH input returns `permitData: null` (and `permitTransaction: null`), and passing them through verbatim fails validation with `"permitData" must be of type object`. The API hands you a body it then refuses to accept unchanged.
- The swap transaction targets the chain's **base Universal Router** (on Sepolia, `0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b`) even when the request carries the `x-universal-router-version: 2.0` header. The deployments documentation lists Universal Router 2.1.2 at a different address (`0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3`). An integrator who allowlists only the documented 2.x router — exactly what a safety-focused agent should do — would block **every** swap the API returns. Either the version header should steer the returned router, or the docs should state plainly which router the API targets per chain.
- The successful SwapResponse shape is `{ swap: { to, from, value, data, gasLimit, chainId }, gasFee, requestId }` — the transaction object is nested under `swap`, which again differs from the flat shape the examples suggest. (Once decoded, execution was flawless: two live Sepolia swaps, 0.001 ETH → ~47.2 USDC each, receipts status 1.)

## Documentation gaps

- A single canonical, versioned response schema for `/quote`, `/check_approval` and `/swap` (with required vs optional fields) would have saved us a round of live probing on testnet.

## Feature requests

- (To be filled in.)

## Verdict

- (To be filled in before submission, 6 Dec 2026.)
