# Feedback — Uniswap API & Developer Platform

*RailGuard's experience building on the Uniswap Trading API during ETHGlobal Agentic Markets (Dec 2026). This file is required for the Uniswap partner prize; it is a living draft and will be completed as the build progresses.*

## What worked well

- First live quote on Sepolia (4 Dec 2026): 0.001 ETH → USDC returned routing CLASSIC with a full V4 route, sensible slippage (2.5%) and price impact (0.46%). Testnet liquidity for the demo pair is real and usable.
- `permitAmount: "EXACT"` on the quote request is accepted and native-ETH input cleanly returns `permitData: null`.

## Friction & bugs

- The quote response shape differs from what the docs examples led us to expect: amounts live at `quote.input.amount` / `quote.output.amount`, and there is no `quote.amountOut` field and no top-level `permitAmount` echo. We only discovered this by inspecting a live response.
- `POST /check_approval` rejects a body that carries only `tokenChainId` with HTTP 400 `"chainId" is required` — a top-level `chainId` field is also required but this was not obvious from the reference.
- The approval transaction returned by `/check_approval` defaults to an **unlimited (uint256 max) allowance** even for a 1 USDC check. For an agent-safety project this is exactly the wrong default: we have to detect and refuse it in our policy layer. An exact-amount approval option on this endpoint would remove a whole class of agent risk.

## Documentation gaps

- A single canonical, versioned response schema for `/quote`, `/check_approval` and `/swap` (with required vs optional fields) would have saved us a round of live probing on testnet.

## Feature requests

- (To be filled in.)

## Verdict

- (To be filled in before submission, 6 Dec 2026.)
