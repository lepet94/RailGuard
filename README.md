# RailGuard

An autonomous Ethereum agent that swaps via the [Uniswap Trading API](https://developers.uniswap.org/) — but only after **every** transaction passes on-chain safety rails.

> Built for ETHGlobal **Agentic Markets** (Dec 2026), track **Start from Scratch**, targeting the **Uniswap Foundation** and **ENS** partner prizes.

## The problem

An agent holding a private key can drain a wallet in a single bad transaction. RailGuard puts brakes between the agent and the chain: every intent must pass a rules engine, a pre-sign simulation, and a human-readable audit log before anything is signed.

## How it works

1. **Intent** — the agent proposes a swap (e.g. "0.001 ETH → USDC").
2. **Quote** — the Uniswap Trading API returns a CLASSIC route (`/quote` → `/swap`). RailGuard forces `protocols: ["V2","V3","V4"]` and `permitAmount: "EXACT"`.
3. **Rules engine** (`src/policy/`) checks, in order:
   - destination contract is the allowlisted Universal Router for the chain,
   - token in/out are allowlisted,
   - value ≤ per-transaction cap,
   - value + spent-today ≤ daily cap,
   - approval is exact-amount only — `permitAmount: FULL` / uint256-max approvals are refused,
   - slippage within bounds.
4. **Simulation** (`src/simulate/`) — the final tx is dry-run with `eth_call` on Sepolia before signing. A revert blocks it.
5. **Audit log** (`src/audit/`) — a human-readable intent summary is logged **before** signing, plus a JSON entry per intent (`EXECUTED` / `BLOCKED` + reason).
6. **Sign + broadcast** — only if every check passed and simulation succeeded.

## ENS as agent policy registry

The agent's identity is an ENS name (Sepolia). Its policy is published on-chain as text records on that name:

| Text record | Example |
|---|---|
| `railguard.max_tx_usd` | `50` |
| `railguard.daily_cap_usd` | `200` |
| `railguard.allowlist` | `0x0000…0000,0xfFf9…6B1,0x1c7D…7238` |
| `railguard.router` | `0x7E4f…43f3` |
| `description` | `RailGuard autonomous agent — swaps only under on-chain safety rails` |

The agent reads its policy from ENS every run (`src/policy/ens.ts`). Change a text record and the agent's behaviour changes — no redeploy, no restart. Anyone can verify the policy on-chain.

Sepolia has migrated to **ENSv2** (the legacy v1 registrar controllers are decommissioned on-chain). On Sepolia the reader resolves through the ENSv2 Universal Resolver (ENSIP-10 `findResolver`/`resolve` against the v2 registry hierarchy); other chains keep the ENSv1 path. Registration on Sepolia happens via [sepolia.app.ens.domains](https://sepolia.app.ens.domains). Verify a name's status, resolver and records any time with:

```bash
npm run ens:check -- railguard.eth
```

## Demo scenarios (Sepolia, chain 11155111)

| Scenario | Command | Expected |
|---|---|---|
| A — allowed swap | `npm run demo:a` | All checks PASS, simulation OK, tx executed |
| B — over-cap swap | `npm run demo:b` | `per-tx-cap` FAILS → BLOCKED, nothing signed |
| C — unlimited approval | `npm run demo:c` | `exact-approval-only` FAILS → BLOCKED (offline, no key needed) |

Quote-only liquidity check (no signing): `npm run quote [USDC|WETH] [amountEth]`

## Live demo page

A static rendering of the policy, the demo scenarios and the full audit log lives in [`docs/`](./docs) (GitHub Pages source: enable *Settings → Pages → Deploy from a branch → `main` / `docs`*). It is generated from the real audit logs — regenerate after new runs with `npm run demo:data`.

## Setup

```bash
cp .env.example .env   # fill in AGENT_PRIVATE_KEY + UNISWAP_API_KEY
npm install
npm run build
```

- `AGENT_PRIVATE_KEY` — burner wallet for **Sepolia testnet only**. Generate one: `npx tsx src/signer/generate.ts`, then fund it with Sepolia ETH from a faucet.
- `UNISWAP_API_KEY` — create at [developers.uniswap.org/dashboard](https://developers.uniswap.org/dashboard) (free). Never commit it.
- `AGENT_ENS_NAME` — e.g. `agent.railguard.eth` (Sepolia). Optional; without it the local `.env` policy fallback is used.

## Contracts used (Sepolia)

- Universal Router: `0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3`
- WETH: `0xfFf9976782d46CC05630D1f6eBAb18b2324d6B1`
- USDC (Circle): `0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238`

## Uniswap integration

The integration lives in `src/uniswap/client.ts` (`/check_approval` → `/quote` → `/swap`). See [FEEDBACK.md](./FEEDBACK.md) for our experience with the Uniswap API and Developer Platform.

## License

MIT
