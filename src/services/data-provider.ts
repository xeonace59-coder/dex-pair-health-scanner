import { PairScanMetrics, TimeWindow } from '../types/index';
import { getEnv } from '../config/env';
import logger from '../utils/logger';

export interface TokenInfo {
  address: string;
  symbol: string;
  name?: string;
  priceUsd?: number;
}

/**
 * Normalized snapshot of a DEX pair pulled from the connected DEX API.
 * Reserves are raw token amounts (token0/token1), so a small-trade price
 * impact can be simulated with the constant-product formula.
 */
export interface PairState {
  pairAddress: string;
  chain: string;
  dex: string;
  token0?: TokenInfo;
  token1?: TokenInfo;
  reserve0?: number;
  reserve1?: number;
  liquidityUsd?: number;
  volume24h?: number;
  volume7d?: number;
  priceUsd?: number;
  updatedAt?: number;
}

export interface LpHolder {
  address: string;
  shareUsd?: number;
  sharePct?: number;
}

export interface LpHoldersResult {
  supported: boolean;
  holders: LpHolder[];
}

/**
 * Size (in USD) of the "small trade" used when simulating price impact.
 */
export const SMALL_TRADE_USD = 1000;

const DEFAULT_BASE_URL = 'https://api.dexscreener.com';

const CHAIN_SLUGS: Record<string, string> = {
  ethereum: 'ethereum',
  eth: 'ethereum',
  mainnet: 'ethereum',
  polygon: 'polygon',
  matic: 'polygon',
  bsc: 'bsc',
  binance: 'bsc',
  arbitrum: 'arbitrum',
  optimism: 'optimism',
  base: 'base',
  avalanche: 'avax',
  avax: 'avax',
  fantom: 'fantom',
  linea: 'linea',
  '196': 'xlayer',
  xlayer: 'xlayer',
};

function parseNumber(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = Number(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Rounds a fractional value (0–1) to 4 decimal places. */
function roundFraction(value: number): number {
  return Math.round(clamp01(value) * 10000) / 10000;
}

export class PairDataProvider {
  private apiKey: string;
  private baseUrl: string;

  constructor() {
    const env = getEnv();
    this.apiKey = env.DEX_API_KEY ?? '';
    this.baseUrl = (env.DEX_API_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
    logger.info(
      `PairDataProvider initialized (apiKey: ${this.apiKey ? 'set' : 'not set'}, ` +
        `baseUrl: ${this.baseUrl})`
    );
  }

  private getChainSlug(chain: string): string | null {
    const slug = CHAIN_SLUGS[chain.toLowerCase()];
    if (slug) return slug;

    // Return null for unrecognized chain IDs to signal unsupported chain
    return null;
  }

  /**
   * Fetches the current state of a DEX pair from the connected DEX API
   * (DexScreener). Returns null (rather than throwing) when the pair is not
   * found, the API errors, or no API key / bad config prevents the call.
   */
  async fetchPairState(params: {
    chain: string;
    pairAddress: string;
    dex?: string;
  }): Promise<PairState | null> {
    const { chain, pairAddress, dex } = params;
    const slug = this.getChainSlug(chain);

    if (!slug) {
      logger.warn(`Unsupported chain requested: ${chain}`);
      return null;
    }

    const url = `${this.baseUrl}/latest/dex/pairs/${slug}/${pairAddress}`;

    logger.info(`Fetching DEX pair state: ${url}`);

    let response: Response;
    try {
      const headers: Record<string, string> = {};
      if (this.apiKey) {
        headers['X-API-Key'] = this.apiKey;
      }
      response = await fetch(url, { headers });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      logger.warn(`DEX pair fetch failed: ${message}`);
      return null;
    }

    if (!response.ok) {
      logger.warn(`DexScreener pair endpoint error: ${response.status} ${response.statusText}`);
      return null;
    }

    let data: any;
    try {
      data = await response.json();
    } catch (err) {
      logger.warn('DexScreener returned a non-JSON response');
      return null;
    }

    if (!data || !Array.isArray(data.pairs) || data.pairs.length === 0) {
      logger.warn(`No pair found for ${chain}:${pairAddress}`);
      return null;
    }

    const lowerPair = pairAddress.toLowerCase();
    // Prefer a pair whose dexId matches the requested dex, then any pair with a
    // matching address, then the first pair returned by the API.
    const pair =
      (dex &&
        data.pairs.find(
          (p: any) =>
            (p.pairAddress || '').toLowerCase() === lowerPair &&
            (p.dexId || '').toLowerCase() === dex.toLowerCase()
        )) ||
      data.pairs.find(
        (p: any) => (p.pairAddress || '').toLowerCase() === lowerPair
      ) ||
      data.pairs[0];

    return mapPairResponse(pair, chain, dex);
  }

  /**
   * Estimates the LP holder distribution for a pair.
   *
   * Phase A: the connected DEX API (DexScreener) does not expose LP holder
   * breakdowns, so this returns `supported: false`. Callers fall back to a
   * top-concentration of 0 (see `computePairMetrics`). A holder-aware data
   * source (e.g. a Uniswap subgraph) can be wired in later without changing
   * the scan engine.
   */
  async fetchLpHolders(params: {
    chain: string;
    pairAddress: string;
  }): Promise<LpHoldersResult> {
    logger.info(
      `LP holder data is not supported by the connected DEX API; ` +
        `returning empty holder list for ${params.chain}:${params.pairAddress}`
    );
    return { supported: false, holders: [] };
  }

  async getPairHealth(params: {
    chain: string;
    pairAddress: string;
    dex?: string;
    timeWindow?: TimeWindow;
  }): Promise<{ state: PairState | null; metrics: PairScanMetrics }> {
    const { chain, pairAddress, dex } = params;

    const state = await this.fetchPairState({ chain, pairAddress, dex });
    if (!state) {
      return { state: null, metrics: {} };
    }

    const holders = await this.fetchLpHolders({ chain, pairAddress });
    const metrics = computePairMetrics(state, holders);

    return { state, metrics };
  }
}

function mapPairResponse(pair: any, chain: string, dex?: string): PairState {
  const baseToken: TokenInfo | undefined = pair.baseToken
    ? {
        address: pair.baseToken.address,
        symbol: pair.baseToken.symbol,
        name: pair.baseToken.name,
      }
    : undefined;

  const quoteToken: TokenInfo | undefined = pair.quoteToken
    ? {
        address: pair.quoteToken.address,
        symbol: pair.quoteToken.symbol,
        name: pair.quoteToken.name,
      }
    : undefined;

  const priceUsd = parseNumber(pair.priceUsd);
  const reserve0 = parseNumber(pair.liquidity?.base);
  const reserve1 = parseNumber(pair.liquidity?.quote);

  // DexScreener's priceUsd is the base token price in USD; derive the quote
  // token price from the reserves when both are present.
  if (baseToken) {
    baseToken.priceUsd = priceUsd;
  }
  if (quoteToken && priceUsd !== undefined && reserve0 && reserve1 && reserve0 > 0) {
    quoteToken.priceUsd = roundFraction((priceUsd * reserve0) / reserve1);
  }

  return {
    pairAddress: pair.pairAddress,
    chain: pair.chainId || chain,
    dex: pair.dexId || dex || 'unknown',
    token0: baseToken,
    token1: quoteToken,
    reserve0,
    reserve1,
    liquidityUsd: parseNumber(pair.liquidity?.usd),
    volume24h: parseNumber(pair.volume?.h24),
    volume7d: parseNumber(pair.volume?.d7),
    priceUsd,
    updatedAt: Date.now(),
  };
}

/**
 * Computes the DEX pair health metrics from a normalized pair snapshot and
 * optional LP holder distribution. Pure function — testable with synthetic
 * data. Unknown numeric metrics default to 0 rather than being dropped, so
 * callers always see a stable shape.
 */
export function computePairMetrics(
  pairState: PairState,
  lpHolders: LpHoldersResult
): PairScanMetrics {
  const metrics: PairScanMetrics = {
    liquidityUsd: pairState.liquidityUsd,
    volume24h: pairState.volume24h,
    topLpHolderConcentration: 0,
    priceImpactOnSmallTrade: 0,
    recentLargeLpRemovals: 0,
  };

  if (lpHolders.supported && lpHolders.holders.length > 0) {
    metrics.topLpHolderConcentration = computeTopLpHolderConcentration(lpHolders.holders);
  }

  const impact = computePriceImpact(pairState);
  if (impact !== undefined) {
    metrics.priceImpactOnSmallTrade = impact;
  }

  return metrics;
}

/**
 * Top LP holder concentration = the fraction of total LP value held by the
 * single largest holder. Uses `sharePct` when present, otherwise derives a
 * share from `shareUsd` (top holder / total). Returns 0 when no holder data.
 */
export function computeTopLpHolderConcentration(holders: LpHolder[]): number {
  if (holders.length === 0) return 0;

  const withPct = holders.filter((h) => h.sharePct !== undefined && h.sharePct > 0);
  if (withPct.length > 0) {
    const max = Math.max(...withPct.map((h) => h.sharePct as number));
    return Math.round(clamp01(max) * 1000) / 1000;
  }

  const withUsd = holders.filter((h) => h.shareUsd !== undefined && h.shareUsd > 0);
  if (withUsd.length === 0) return 0;

  const total = withUsd.reduce((sum, h) => sum + (h.shareUsd as number), 0);
  if (total <= 0) return 0;
  const max = Math.max(...withUsd.map((h) => h.shareUsd as number));
  return Math.round(clamp01(max / total) * 1000) / 1000;
}

/**
 * Price impact (0–1 fraction) of a `SMALL_TRADE_USD` buy simulated against the
 * pair. Uses the constant-product formula when reserves are available:
 *
 *   impact ≈ dx / (reserve0 - dx),  dx = SMALL_TRADE_USD / price(token0)
 *
 * Falls back to a liquidity-based heuristic when reserves are unavailable
 * (e.g. concentrated-liquidity v3 pools that expose no fixed reserves).
 * Returns undefined only when there is nothing to estimate from.
 */
export function computePriceImpact(pairState: PairState): number | undefined {
  const { reserve0, reserve1, liquidityUsd } = pairState;

  if (reserve0 !== undefined && reserve1 !== undefined && reserve0 > 0 && reserve1 > 0) {
    const tokenPrice = pairState.token0?.priceUsd;
    let delta0: number | undefined;

    if (tokenPrice !== undefined && tokenPrice > 0) {
      delta0 = SMALL_TRADE_USD / tokenPrice;
    } else if (liquidityUsd !== undefined && liquidityUsd > 0) {
      // No token price: approximate token0's pool-side value as half the pool
      // and derive the token amount that the small trade maps to.
      delta0 = (SMALL_TRADE_USD / liquidityUsd) * reserve0;
    }

    if (delta0 !== undefined && delta0 > 0) {
      if (delta0 >= reserve0) return 1; // trade exceeds the pool
      return roundFraction(delta0 / (reserve0 - delta0));
    }
  }

  if (liquidityUsd !== undefined && liquidityUsd > 0) {
    return roundFraction(SMALL_TRADE_USD / liquidityUsd);
  }

  return undefined;
}
