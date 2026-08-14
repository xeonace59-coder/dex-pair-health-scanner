# DEX Pair Health Scanner Agent

An automated, developer-friendly REST service designed to assess the safety and viability of decentralised exchange (DEX) liquidity pairs. By pulling real-time metrics from DexScreener (or mocked equivalent for local/CI work), this service analyses liquidity, volume, token age, price volatility, and price impact risk, returning a highly structured, professional-grade health report JSON.

## Features

- **Multi-Chain & Dual Lookup Routing**:
  - Direct pair lookup via chain + pair address.
  - Token-based lookup via chain + token address, with deterministic primary-pair selection (filters by chain, chooses highest liquidity USD, and uses 24h volume USD as tie-breaker).
- **Zod-validated Payload**: Zod schema validation requires exactly one of `tokenAddress` or `pairAddress` along with a valid non-empty `chain`.
- **x402 Payment Flow Middleware**: Routes under `/v1/pair-health` are secured using an `x402` payment middleware. If missing a valid signature proof, it returns an HTTP `402 Payment Required` with custom payment instructions, network, asset, and payment facilitator details configured via environment variables.
- **Robust Health Logic**: Starts at a perfect score of `100`, applying deterministic penalties for low liquidity, weak volume, raw volatility, price impact heuristics, and fresh pairs (< 24 hours old).
- **Comprehensive Output Structure**:
  - `summary`: Headline, overall health category (`healthy`, `elevated`, `critical`, `inconclusive`), 0-100 score, confidence score (0-1), data completeness indicator.
  - `findings`: Granular list of security/liquidity findings, categorized and severity-ranked (`low`, `medium`, `high`, `critical`).
  - `recommendations`: Actionable trading and risk control bullet-points.
  - `metrics` and `context`: Completely preserved underlying numbers, trends, transaction activity, and pair selection statistics.

---

## Deployment & Setup

### Requirements

- Node.js (v20+ recommended)
- npm or yarn

### Installation

```bash
npm install
```

### Configurable Environment Variables

Create a `.env` file in the root directory (or inject these into your container or hosting environment):

```env
PORT=3000
NODE_ENV=production

# DexScreener API configuration
DEXSCREENER_BASE_URL=https://api.dexscreener.com
REQUEST_TIMEOUT_MS=5000
MAX_RETRIES=2

# x402 Payment Middleware setup
X402_PAYMENT_URL=https://payment-facilitator.example.com
X402_AMOUNT=1.0
X402_ASSET=USDC
X402_NETWORK=arbitrum
```

### Commands

- **Development Mode**: `npm run dev`
- **Build**: `npm run build`
- **Start**: `npm run start`
- **Lint**: `npm run lint`
- **Run Tests**: `npm run test`

---

## API Documentation

### 1. Health Endpoint

Check if the API is active.

- **URL**: `/health`
- **Method**: `GET`
- **Response**:
  ```json
  {
    "status": "OK",
    "service": "dex-pair-health-scanner"
  }
  ```

### 2. Pair Health Analysis Endpoint

Evaluate a pair's health status on a specified chain.

- **URL**: `/v1/pair-health`
- **Method**: `POST`
- **Headers**:
  - `Content-Type: application/json`
  - `x-payment-proof: proof_YOUR_VALID_PAYMENT_PROOF` (Omit to trigger a 402 payment response)
- **Body Options**:

  *Example 1: Token Lookup*
  ```json
  {
    "chain": "ethereum",
    "tokenAddress": "0xabc123..."
  }
  ```

  *Example 2: Direct Pair Address Lookup*
  ```json
  {
    "chain": "ethereum",
    "pairAddress": "0x789def..."
  }
  ```

- **Example Responses**: See snapshot outputs and standard test fixtures.

---

## Developer Practices & Testing

All third-party DexScreener provider calls are fully mocked to avoid external calls and network dependencies during CI/CD.

```bash
# Run tests and verify snapshots
npm test
```
