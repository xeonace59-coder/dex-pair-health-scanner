# DEX Pair Health Scanner

An x402-protected Node/TypeScript API that assesses the health of a DEX trading pair from real on-chain data.

## What it does

Given a `chain` and a `pairAddress` (and optionally a DEX and time window), the agent fetches live pair data — liquidity, volume, token prices — from the **DexScreener API** and computes basic health metrics:

| Metric | Meaning |
|--------|---------|
| `liquidityUsd` | Total pool liquidity in USD. |
| `volume24h` | Trading volume over the last 24 hours. |
| `topLpHolderConcentration` | Share of pool value held by the largest LP holder (0 in Phase A — the connected API does not expose holder breakdowns). |
| `priceImpactOnSmallTrade` | Simulated price impact of a small trade (`$1,000`) against the pool reserves (constant-product formula, with a liquidity fallback). |
| `recentLargeLpRemovals` | Count of recent large LP removals (0 in Phase A — requires event-level data). |

It then produces a provisional `pairHealth` (`healthy` / `warning` / `critical`) from simple rules.

> **Phase A status:** This build wires up real data + metrics and uses **simple, provisional health rules**. The `score` is a placeholder (`0`) and the health logic will be refined into a full scoring model in **Phase B**.

## Endpoints

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| `GET` | `/health` | None | Health check |
| `POST` | `/v1/pair-scan` | x402 | DEX pair health scan |

## Example Request

```bash
curl -X POST http://localhost:3000/v1/pair-scan \
  -H "Content-Type: application/json" \
  -d '{
    "chain": "ethereum",
    "pairAddress": "0x0d4a11d5EEaaC28EC3F61d100daF4d40471f1852",
    "dex": "uniswap-v2",
    "timeWindow": "24h"
  }'
```

## Example Response

```json
{
  "status": "success",
  "target": "0x0d4a11d5EEaaC28EC3F61d100daF4d40471f1852",
  "chain": "ethereum",
  "dex": "uniswap-v2",
  "pairHealth": "healthy",
  "score": 0,
  "flags": [],
  "summary": "Pair health is healthy (score 0/100 provisional, Phase A). No significant health flags detected.",
  "limitations": [
    "Phase A: health classification is provisional and based only on liquidity, LP concentration, and price-impact heuristics; the score is a placeholder (0) and will be refined in Phase B.",
    "Pair and liquidity data come from the connected DEX API (DexScreener); accuracy depends on the upstream data source.",
    "LP holder distribution is not exposed by the connected DEX API, so topLpHolderConcentration is 0 (stubbed) until a holder-aware source is added.",
    "DexScreener reports 24h volume only; the 7d window falls back to the same 24h volume figure.",
    "Large LP removal (burn) detection requires event-level data not provided by the connected API; recentLargeLpRemovals is stubbed at 0."
  ],
  "metrics": {
    "liquidityUsd": 1282637,
    "volume24h": 194572,
    "topLpHolderConcentration": 0,
    "priceImpactOnSmallTrade": 0.0004,
    "recentLargeLpRemovals": 0
  }
}
```

## Provisional Phase A health rules

- **Critical** — pair not found / data source unreachable, **or** liquidity below `$10,000`.
- **Warning** — liquidity unavailable or unverified, **or** top LP holder concentration above `50%`, **or** simulated small-trade price impact above `5%`.
- **Healthy** — otherwise.

The numeric `score` is intentionally a placeholder (`0`) in Phase A and will be replaced by a weighted scoring model in Phase B.

## Setup

```bash
cp .env.example .env   # edit with your x402 payment config
npm install
npm run build
npm start
```

### Environment variables

| Variable | Required | Default | Notes |
|----------|----------|---------|-------|
| `X402_PAYMENT_URL` | yes | — | Payment URL used by the x402 middleware. |
| `X402_AMOUNT` | yes | — | Payment amount (integer). |
| `X402_ASSET` | yes | — | Payment asset, e.g. `usdc`. |
| `X402_NETWORK` | no | `sepolia` | CAIP-2 network for x402 (`sepolia` / `mainnet` / `polygon` / …). |
| `DEX_API_BASE_URL` | no | `https://api.dexscreener.com` | Base URL for the DEX pair API. |
| `DEX_API_KEY` | no | — | Optional API key (DexScreener's public endpoint requires none). |

## Tests

```bash
npm test
```

Covers the API (`/health`, `/v1/pair-scan` validation + x402 gating), the data provider (DexScreener mapping + metric computation with synthetic pool/LP data), and the provisional health classification.

## Project Structure

```
src/
  index.ts              # Entry point
  server.ts             # Express app factory + graceful shutdown
  config/env.ts         # Zod-validated env config
  middleware/
    x402.ts             # x402 payment gating (with test pass-through)
    error.ts            # Centralized error handler
  routes/
    health.ts           # GET /health
    scan.ts             # POST /v1/pair-scan
  services/
    data-provider.ts    # DexScreener DEX pair data + metric heuristics
    scan-engine.ts      # Provisional health classification
  types/index.ts        # Shared types
  utils/
    logger.ts           # Pino logger
    metrics.ts          # In-memory scan counters
    async.ts            # asyncHandler wrapper
test/
  setup-env.js
  api.test.ts
  metrics.test.ts
  scoring.test.ts
```

## Disclaimer

This agent provides **analytical information only**. It is not financial, investment, legal, or tax advice.

- A `healthy` rating does **not** mean an asset is "safe" or "risk-free".
- Nothing produced by this agent is a recommendation to buy, sell, or hold any token.
- You are responsible for your own decisions and should do your own research and, where appropriate, consult a qualified professional.
- The authors and operators of this agent are not liable for any losses or decisions made based on its outputs.
