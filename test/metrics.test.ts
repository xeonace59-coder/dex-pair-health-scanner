jest.mock('../src/utils/logger', () => ({
  info: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
}));

jest.mock('../src/config/env', () => ({
  getEnv: jest.fn(),
}));

import { getEnv } from '../src/config/env';
import {
  computePairMetrics,
  computeTopLpHolderConcentration,
  computePriceImpact,
  PairDataProvider,
  PairState,
  SMALL_TRADE_USD,
} from '../src/services/data-provider';

const mockedGetEnv = getEnv as jest.Mock;

function mockEnv(overrides: Record<string, unknown> = {}) {
  mockedGetEnv.mockReturnValue({
    NODE_ENV: 'test',
    PORT: 3001,
    LOG_LEVEL: 'info',
    X402_PAYMENT_URL: 'https://test-pay.example.com',
    X402_AMOUNT: 100,
    X402_ASSET: 'testcoin',
    X402_NETWORK: 'sepolia',
    DEX_API_BASE_URL: '',
    DEX_API_KEY: '',
    ...overrides,
  });
}

describe('computePairMetrics', () => {
  it('computes liquidity, volume, and defaults concentration/removals when LP data is unsupported', () => {
    const state: PairState = {
      pairAddress: '0xPair',
      chain: 'ethereum',
      dex: 'uniswap-v2',
      reserve0: 10000,
      reserve1: 20000,
      liquidityUsd: 100000,
      volume24h: 50000,
      token0: { address: '0xBase', symbol: 'BASE', priceUsd: 2 },
    };

    const metrics = computePairMetrics(state, { supported: false, holders: [] });

    expect(metrics.liquidityUsd).toBe(100000);
    expect(metrics.volume24h).toBe(50000);
    expect(metrics.topLpHolderConcentration).toBe(0);
    expect(metrics.recentLargeLpRemovals).toBe(0);
    // dx = SMALL_TRADE_USD / price = 1000 / 2 = 500
    // impact = 500 / (10000 - 500) = 0.0526...
    expect(metrics.priceImpactOnSmallTrade).toBeCloseTo(0.0526, 4);
  });

  it('computes top LP holder concentration from synthetic holder shares', () => {
    const state: PairState = {
      pairAddress: '0xPair',
      chain: 'ethereum',
      dex: 'uniswap-v2',
      liquidityUsd: 100000,
    };

    const metrics = computePairMetrics(state, {
      supported: true,
      holders: [
        { address: '0xA', sharePct: 0.4 },
        { address: '0xB', sharePct: 0.3 },
        { address: '0xC', sharePct: 0.3 },
      ],
    });

    expect(metrics.topLpHolderConcentration).toBe(0.4);
  });

  it('keeps all numeric metrics present even when inputs are missing', () => {
    const metrics = computePairMetrics(
      { pairAddress: '0xPair', chain: 'ethereum', dex: 'uniswap-v2' },
      { supported: false, holders: [] }
    );

    expect(metrics.liquidityUsd).toBeUndefined();
    expect(metrics.volume24h).toBeUndefined();
    expect(metrics.topLpHolderConcentration).toBe(0);
    expect(metrics.priceImpactOnSmallTrade).toBe(0);
    expect(metrics.recentLargeLpRemovals).toBe(0);
  });
});

describe('computeTopLpHolderConcentration', () => {
  it('uses sharePct when provided', () => {
    const concentration = computeTopLpHolderConcentration([
      { address: '0xA', sharePct: 0.5 },
      { address: '0xB', sharePct: 0.25 },
      { address: '0xC', sharePct: 0.25 },
    ]);
    expect(concentration).toBe(0.5);
  });

  it('derives share from shareUsd when sharePct is absent', () => {
    const concentration = computeTopLpHolderConcentration([
      { address: '0xA', shareUsd: 600 },
      { address: '0xB', shareUsd: 300 },
      { address: '0xC', shareUsd: 100 },
    ]);
    expect(concentration).toBe(0.6);
  });

  it('returns 0 for empty or all-zero holders', () => {
    expect(computeTopLpHolderConcentration([])).toBe(0);
    expect(
      computeTopLpHolderConcentration([{ address: '0xA', shareUsd: 0 }])
    ).toBe(0);
  });
});

describe('computePriceImpact', () => {
  it('simulates a small trade from pool reserves (constant product)', () => {
    const state: PairState = {
      pairAddress: '0xPair',
      chain: 'ethereum',
      dex: 'uniswap-v2',
      reserve0: 10000,
      reserve1: 20000,
      token0: { address: '0xBase', symbol: 'BASE', priceUsd: 2 },
    };

    const impact = computePriceImpact(state);

    expect(impact).toBeCloseTo(0.0526, 4);
  });

  it('falls back to a liquidity heuristic when reserves are unavailable', () => {
    const state: PairState = {
      pairAddress: '0xPair',
      chain: 'ethereum',
      dex: 'uniswap-v3',
      liquidityUsd: 100000,
    };

    const impact = computePriceImpact(state);

    expect(impact).toBeCloseTo(SMALL_TRADE_USD / 100000, 4);
    expect(impact).toBeCloseTo(0.01, 4);
  });

  it('clamps to 1 when the small trade exceeds the pool', () => {
    const state: PairState = {
      pairAddress: '0xPair',
      chain: 'ethereum',
      dex: 'uniswap-v2',
      reserve0: 1,
      reserve1: 1,
      token0: { address: '0xBase', symbol: 'BASE', priceUsd: 0.001 },
    };

    expect(computePriceImpact(state)).toBe(1);
  });

  it('returns undefined when there is nothing to estimate from', () => {
    const state: PairState = {
      pairAddress: '0xPair',
      chain: 'ethereum',
      dex: 'uniswap-v2',
    };

    expect(computePriceImpact(state)).toBeUndefined();
  });
});

describe('PairDataProvider.fetchPairState', () => {
  let fetchMock: jest.Mock;

  function mockDexScreenerResponse(pairs: unknown[]) {
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      json: jest.fn().mockResolvedValue({ pairs }),
    };
  }

  beforeEach(() => {
    mockEnv();
    fetchMock = jest.fn();
    (global as any).fetch = fetchMock;
  });

  afterEach(() => {
    delete (global as any).fetch;
  });

  it('maps a DexScreener pair to a normalized PairState with metrics', async () => {
    fetchMock.mockResolvedValue(
      mockDexScreenerResponse([
        {
          chainId: 'ethereum',
          dexId: 'uniswap-v2',
          pairAddress: '0xPair',
          baseToken: { address: '0xBase', name: 'Base Token', symbol: 'BASE' },
          quoteToken: { address: '0xQuote', name: 'Quote Token', symbol: 'QUOTE' },
          priceNative: '0.0002',
          priceUsd: '2.00',
          volume: { h24: 50000, h6: 20000 },
          liquidity: { usd: 100000, base: 10000, quote: 20000 },
          pairCreatedAt: 1675880999000,
        },
      ])
    );

    const provider = new PairDataProvider();
    const state = await provider.fetchPairState({
      chain: 'ethereum',
      pairAddress: '0xPair',
    });

    expect(state).not.toBeNull();
    expect(state!.pairAddress).toBe('0xPair');
    expect(state!.chain).toBe('ethereum');
    expect(state!.dex).toBe('uniswap-v2');
    expect(state!.liquidityUsd).toBe(100000);
    expect(state!.volume24h).toBe(50000);
    expect(state!.reserve0).toBe(10000);
    expect(state!.reserve1).toBe(20000);
    expect(state!.token0!.priceUsd).toBe(2);
    expect(state!.token1!.priceUsd).toBe(1);

    const { metrics } = await provider.getPairHealth({
      chain: 'ethereum',
      pairAddress: '0xPair',
    });
    expect(metrics.liquidityUsd).toBe(100000);
    expect(metrics.volume24h).toBe(50000);
    expect(metrics.recentLargeLpRemovals).toBe(0);
    expect(metrics.priceImpactOnSmallTrade).toBeCloseTo(0.0526, 4);
  });

  it('prefers a pair matching the requested dex', async () => {
    fetchMock.mockResolvedValue(
      mockDexScreenerResponse([
        { chainId: 'ethereum', dexId: 'uniswap-v2', pairAddress: '0xPair' },
        { chainId: 'ethereum', dexId: 'sushiswap', pairAddress: '0xPair' },
      ])
    );

    const provider = new PairDataProvider();
    const state = await provider.fetchPairState({
      chain: 'ethereum',
      pairAddress: '0xPair',
      dex: 'sushiswap',
    });

    expect(state!.dex).toBe('sushiswap');
  });

  it('returns null when the DEX API returns an HTTP error', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
    });

    const provider = new PairDataProvider();
    const state = await provider.fetchPairState({
      chain: 'ethereum',
      pairAddress: '0xPair',
    });

    expect(state).toBeNull();
  });

  it('returns null when the network request rejects', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));

    const provider = new PairDataProvider();
    const state = await provider.fetchPairState({
      chain: 'ethereum',
      pairAddress: '0xPair',
    });

    expect(state).toBeNull();
  });

  it('returns null when no pairs are returned', async () => {
    fetchMock.mockResolvedValue(mockDexScreenerResponse([]));

    const provider = new PairDataProvider();
    const state = await provider.fetchPairState({
      chain: 'ethereum',
      pairAddress: '0xPair',
    });

    expect(state).toBeNull();
  });

  it('returns null when the response has an unexpected shape', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: jest.fn().mockResolvedValue({ foo: 'bar' }),
    });

    const provider = new PairDataProvider();
    const state = await provider.fetchPairState({
      chain: 'ethereum',
      pairAddress: '0xPair',
    });

    expect(state).toBeNull();
  });

  it('returns an unsupported holder result for the connected DEX API', async () => {
    const provider = new PairDataProvider();
    const result = await provider.fetchLpHolders({
      chain: 'ethereum',
      pairAddress: '0xPair',
    });

    expect(result.supported).toBe(false);
    expect(result.holders).toEqual([]);
  });
});
