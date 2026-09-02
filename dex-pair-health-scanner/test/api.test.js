"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
jest.mock('../src/utils/logger', () => {
    return {
        info: jest.fn(),
        error: jest.fn(),
        warn: jest.fn(),
    };
});
jest.mock('../src/services/data-provider');
jest.mock('../src/config/env', () => {
    return {
        getEnv: jest.fn().mockReturnValue({
            NODE_ENV: 'test',
            PORT: 3000,
            LOG_LEVEL: 'info',
            X402_PAYMENT_URL: 'https://example.com/payment',
            X402_AMOUNT: '1000',
            X402_ASSET: 'usdc',
            DEX_API_BASE_URL: '',
            DEX_API_KEY: '',
        }),
    };
});
jest.mock('../src/middleware/x402');
const { PairDataProvider } = require('../src/services/data-provider');
const { getEnv } = require('../src/config/env');
const { x402Middleware } = require('../src/middleware/x402');
const mockPairDataProviderInstance = {
    getPairHealth: jest.fn(),
};
PairDataProvider.mockReturnValue(mockPairDataProviderInstance);
x402Middleware.mockImplementation((req, _res, next) => {
    req.payment = { verified: true, asset: 'USDC', amount: '0.001' };
    next();
});
const supertest_1 = __importDefault(require("supertest"));
const express_1 = __importDefault(require("express"));
let app;
let server;
beforeAll(() => {
    app = (0, express_1.default)();
    app.use(express_1.default.json());
    const healthRouter = require('../src/routes/health').default;
    const scanRouter = require('../src/routes/scan').default;
    app.use('/', healthRouter);
    app.use('/v1', scanRouter);
    const { errorHandler } = require('../src/middleware/error');
    app.use(errorHandler);
    server = app.listen(0);
});
afterAll((done) => {
    server.close(done);
});
beforeEach(() => {
    jest.clearAllMocks();
    mockPairDataProviderInstance.getPairHealth.mockResolvedValue({
        state: { pairAddress: '0xPair', chain: 'ethereum', dex: 'uniswap-v2' },
        metrics: {
            liquidityUsd: 100000,
            volume24h: 50000,
            topLpHolderConcentration: 0,
            priceImpactOnSmallTrade: 0.01,
            recentLargeLpRemovals: 0,
        },
    });
    getEnv.mockReturnValue({
        NODE_ENV: 'test',
        PORT: 3000,
        LOG_LEVEL: 'info',
        X402_PAYMENT_URL: 'https://example.com/payment',
        X402_AMOUNT: '1000',
        X402_ASSET: 'usdc',
        DEX_API_BASE_URL: '',
        DEX_API_KEY: '',
    });
    x402Middleware.mockImplementation((req, _res, next) => {
        // @ts-ignore
        req.payment = { verified: true, asset: 'USDC', amount: '0.001' };
        next();
    });
});
describe('Health Endpoint', () => {
    it('GET /health returns 200 with status ok', async () => {
        const response = await (0, supertest_1.default)(server).get('/health');
        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({ status: 'ok' });
    });
});
describe('Pair-Scan Endpoint (with mock x402)', () => {
    it('POST /v1/pair-scan with valid body returns 200 and valid schema', async () => {
        const payload = {
            chain: 'ethereum',
            pairAddress: '0x1234567890abcdef1234567890abcdef12345678',
        };
        const response = await (0, supertest_1.default)(server)
            .post('/v1/pair-scan')
            .send(payload);
        expect(response.status).toBe(200);
        const body = response.body;
        expect(body).toHaveProperty('status');
        expect(['success', 'partial', 'error']).toContain(body.status);
        expect(body).toHaveProperty('target', payload.pairAddress);
        expect(body).toHaveProperty('chain', payload.chain);
        expect(body).toHaveProperty('pairHealth');
        expect(['healthy', 'warning', 'critical']).toContain(body.pairHealth);
        expect(body).toHaveProperty('score');
        expect(typeof body.score).toBe('number');
        expect(body.score).toBeGreaterThanOrEqual(0);
        expect(body.score).toBeLessThanOrEqual(100);
        expect(Array.isArray(body.flags)).toBe(true);
        expect(typeof body.summary).toBe('string');
        expect(Array.isArray(body.limitations)).toBe(true);
        expect(body.limitations.length).toBeGreaterThan(0);
        expect(body.metrics).toHaveProperty('liquidityUsd');
        expect(body.metrics).toHaveProperty('volume24h');
        expect(body.metrics).toHaveProperty('topLpHolderConcentration');
        expect(body.metrics).toHaveProperty('priceImpactOnSmallTrade');
        expect(body.metrics).toHaveProperty('recentLargeLpRemovals');
    });
    it('POST /v1/pair-scan forwards dex and timeWindow and echoes them', async () => {
        const payload = {
            chain: 'ethereum',
            pairAddress: '0xabc123',
            dex: 'uniswap-v3',
            timeWindow: '7d',
        };
        const response = await (0, supertest_1.default)(server)
            .post('/v1/pair-scan')
            .send(payload);
        expect(response.status).toBe(200);
        const body = response.body;
        expect(body.target).toBe('0xabc123');
        expect(body.chain).toBe('ethereum');
        expect(body.dex).toBe('uniswap-v3');
        expect(mockPairDataProviderInstance.getPairHealth).toHaveBeenCalledWith(expect.objectContaining({
            chain: 'ethereum',
            pairAddress: '0xabc123',
            dex: 'uniswap-v3',
            timeWindow: '7d',
        }));
    });
    it('POST /v1/pair-scan without body returns 400', async () => {
        const response = await (0, supertest_1.default)(server).post('/v1/pair-scan').send({});
        expect(response.status).toBe(400);
    });
    it('POST /v1/pair-scan with invalid timeWindow returns 400', async () => {
        const response = await (0, supertest_1.default)(server)
            .post('/v1/pair-scan')
            .send({ chain: 'ethereum', pairAddress: '0x123', timeWindow: 'invalid' });
        expect(response.status).toBe(400);
    });
    it('POST /v1/pair-scan returns 402 and does not run the scan when x402 payment is missing', async () => {
        x402Middleware.mockImplementation((req, _res, next) => {
            next(); // no payment info attached
        });
        const response = await (0, supertest_1.default)(server)
            .post('/v1/pair-scan')
            .send({ chain: 'ethereum', pairAddress: '0x1234567890abcdef1234567890abcdef12345678' });
        expect(response.status).toBe(402);
        expect(mockPairDataProviderInstance.getPairHealth).not.toHaveBeenCalled();
    });
});
//# sourceMappingURL=api.test.js.map