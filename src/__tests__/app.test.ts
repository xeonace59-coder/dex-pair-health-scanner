import request from 'supertest';
import app, { resolveChain } from '../app';
import { DexScreenerProvider } from '../provider';

// Mock the DexScreenerProvider class
jest.mock('../provider');

describe('DEX Pair Health Scanner App', () => {
  let mockGetPair: jest.Mock;
  let mockGetPairsByToken: jest.Mock;

  // Freeze time to make Date.now() deterministic for tests (for pair age calculation)
  const systemTime = 1718000000000; // Monday, June 10, 2024

  beforeAll(() => {
    jest.useFakeTimers({ legacyFakeTimers: false });
    jest.setSystemTime(systemTime);
  });

  afterAll(() => {
    jest.useRealTimers();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetPair = DexScreenerProvider.prototype.getPair as jest.Mock;
    mockGetPairsByToken = DexScreenerProvider.prototype.getPairsByToken as jest.Mock;
  });

  describe('GET /health', () => {
    test('returns 200 and OK status', async () => {
      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        status: 'OK',
        service: 'dex-pair-health-scanner',
      });
    });
  });

  describe('resolveChain helper function', () => {
    test('resolves numeric chainId 1 to ethereum', () => {
      expect(resolveChain(1)).toBe('ethereum');
    });

    test('resolves string chainId "137" to polygon', () => {
      expect(resolveChain('137')).toBe('polygon');
    });

    test('resolves explicit chain string parameter over chainId', () => {
      expect(resolveChain(1, 'arbitrum')).toBe('arbitrum');
    });

    test('defaults to ethereum if neither chainId nor chain provided', () => {
      expect(resolveChain()).toBe('ethereum');
    });
  });

  describe('POST /v1/scan - Public endpoint', () => {
    test('allows access without payment proof using numeric chainId', async () => {
      mockGetPair.mockResolvedValue({
        chainId: 'ethereum',
        pairAddress: '0x11b815ef18d5a39b130400801d006520716d0294',
        baseToken: { address: '0xabc', name: 'TKA', symbol: 'TKA' },
        quoteToken: { address: '0xdef', name: 'TKB', symbol: 'TKB' },
        priceNative: '1.0',
        liquidity: { usd: 100000 },
        volume: { h24: 20000 },
        priceChange: { h24: 5 },
        pairCreatedAt: systemTime - (10 * 24 * 60 * 60 * 1000),
      });

      const res = await request(app)
        .post('/v1/scan')
        .send({
          pairAddress: '0x11b815ef18d5a39b130400801d006520716d0294',
          chainId: 1,
        });

      expect(res.status).toBe(200);
      expect(res.body.summary.healthLevel).toBe('healthy');
      expect(mockGetPair).toHaveBeenCalledWith('ethereum', '0x11b815ef18d5a39b130400801d006520716d0294');
    });

    test('returns 400 if pairAddress is missing', async () => {
      const res = await request(app)
        .post('/v1/scan')
        .send({ chainId: 1 });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('validation_error');
    });
  });

  describe('POST /v1/pair-health - x402 payment validation', () => {
    test('returns 402 Payment Required if no payment proof is provided', async () => {
      const res = await request(app)
        .post('/v1/pair-health')
        .send({ chain: 'ethereum', pairAddress: '0x123' });

      expect(res.status).toBe(402);
      expect(res.body).toEqual({
        error: 'payment_required',
        message: 'Valid x402 payment proof is required to access /v1/pair-health.',
        requiredAmount: '1.0',
        requiredAsset: 'USDC',
        network: 'arbitrum',
      });
      expect(res.headers['x-payment-url']).toBeDefined();
    });

    test('allows access if authorization starting with proof_ is present', async () => {
      mockGetPair.mockResolvedValue({
        chainId: 'ethereum',
        pairAddress: '0x123',
        baseToken: { address: '0xabc', name: 'TKA', symbol: 'TKA' },
        quoteToken: { address: '0xdef', name: 'TKB', symbol: 'TKB' },
        priceNative: '1.0',
        liquidity: { usd: 100000 },
        volume: { h24: 20000 },
        priceChange: { h24: 5 },
        pairCreatedAt: systemTime - (10 * 24 * 60 * 60 * 1000), // 10 days ago
      });

      const res = await request(app)
        .post('/v1/pair-health')
        .set('x-payment-proof', 'proof_valid_signature_or_tx_hash')
        .send({ chain: 'ethereum', pairAddress: '0x123' });

      expect(res.status).toBe(200);
      expect(res.body.summary.healthLevel).toBe('healthy');
    });
  });

  describe('POST /v1/pair-health - validation', () => {
    test('returns 400 when both tokenAddress and pairAddress are missing', async () => {
      const res = await request(app)
        .post('/v1/pair-health')
        .set('x-payment-proof', 'proof_test')
        .send({ chain: 'ethereum' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('validation_error');
    });

    test('returns 400 when both tokenAddress and pairAddress are supplied', async () => {
      const res = await request(app)
        .post('/v1/pair-health')
        .set('x-payment-proof', 'proof_test')
        .send({ chain: 'ethereum', tokenAddress: '0xabc', pairAddress: '0x123' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('validation_error');
    });
  });

  describe('POST /v1/pair-health - snapshots', () => {
    test('Healthy output snapshot', async () => {
      mockGetPair.mockResolvedValue({
        chainId: 'ethereum',
        pairAddress: '0x123',
        baseToken: { address: '0xabc', name: 'Token A', symbol: 'TKA' },
        quoteToken: { address: '0xdef', name: 'Token B', symbol: 'TKB' },
        priceNative: '1.0',
        liquidity: { usd: 150000 },
        volume: { h24: 30000, h6: 8000 },
        priceChange: { h24: -5.4 },
        pairCreatedAt: systemTime - (14 * 24 * 60 * 60 * 1000), // 14 days ago
        fdv: 2000000,
        txns: { h24: { buys: 120, sells: 80 } },
      });

      const res = await request(app)
        .post('/v1/pair-health')
        .set('x-payment-proof', 'proof_test')
        .send({ chain: 'ethereum', pairAddress: '0x123' });

      expect(res.status).toBe(200);
      expect(res.body).toMatchSnapshot();
    });

    test('Critical output snapshot', async () => {
      // Extremely low liquidity, new pair, high price volatility
      mockGetPair.mockResolvedValue({
        chainId: 'ethereum',
        pairAddress: '0x123',
        baseToken: { address: '0xabc', name: 'Token A', symbol: 'TKA' },
        quoteToken: { address: '0xdef', name: 'Token B', symbol: 'TKB' },
        priceNative: '1.0',
        liquidity: { usd: 2500 },
        volume: { h24: 6000, h6: 3000 }, // High volume relative to liquidity (triggers price impact risk)
        priceChange: { h24: 75.8 },
        pairCreatedAt: systemTime - (2 * 60 * 60 * 1000), // 2 hours ago
        fdv: 10000,
        txns: { h24: { buys: 50, sells: 450 } },
      });

      const res = await request(app)
        .post('/v1/pair-health')
        .set('x-payment-proof', 'proof_test')
        .send({ chain: 'ethereum', pairAddress: '0x123' });

      expect(res.status).toBe(200);
      expect(res.body).toMatchSnapshot();
    });

    test('Inconclusive output snapshot (no pairs / data)', async () => {
      mockGetPairsByToken.mockResolvedValue({
        chosenPair: null,
        candidatePairs: [],
        chosenPairIndex: null,
      });

      const res = await request(app)
        .post('/v1/pair-health')
        .set('x-payment-proof', 'proof_test')
        .send({ chain: 'ethereum', tokenAddress: '0xabc' });

      expect(res.status).toBe(200);
      expect(res.body).toMatchSnapshot();
    });
  });
});
