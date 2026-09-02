"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
jest.mock('../src/utils/logger', () => ({
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
}));
// Mock the data provider so assessPairHealth receives predefined metrics and
// never touches the real DEX API.
jest.mock('../src/services/data-provider');
const data_provider_1 = require("../src/services/data-provider");
const scan_engine_1 = require("../src/services/scan-engine");
const metrics_1 = require("../src/utils/metrics");
const MockedPairDataProvider = data_provider_1.PairDataProvider;
function mockHealth(metrics, state = { pairAddress: '0xPair' }) {
    MockedPairDataProvider.prototype.getPairHealth.mockResolvedValue({
        state,
        metrics,
    });
}
function healthyMetrics() {
    return {
        liquidityUsd: 500000,
        volume24h: 200000,
        topLpHolderConcentration: 0.1,
        priceImpactOnSmallTrade: 0.001,
        recentLargeLpRemovals: 0,
    };
}
describe('assessPairHealth Phase A health classification', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });
    it('classifies a liquid, unconcentrated pair as healthy with a placeholder score', async () => {
        mockHealth(healthyMetrics());
        const result = await (0, scan_engine_1.assessPairHealth)({
            chain: 'ethereum',
            pairAddress: '0xHealthy',
        });
        expect(result.status).toBe('success');
        expect(result.pairHealth).toBe('healthy');
        expect(result.score).toBe(0);
        expect(result.flags).toEqual([]);
        expect(result.summary).toContain('healthy');
    });
    it('classifies a low-liquidity pair as critical', async () => {
        mockHealth({
            ...healthyMetrics(),
            liquidityUsd: 1000,
        });
        const result = await (0, scan_engine_1.assessPairHealth)({
            chain: 'ethereum',
            pairAddress: '0xThin',
        });
        expect(result.pairHealth).toBe('critical');
        expect(result.score).toBe(0);
        expect(result.flags).toEqual(expect.arrayContaining([expect.stringContaining('Low liquidity')]));
    });
    it('classifies a pair with high LP concentration as warning', async () => {
        mockHealth({
            ...healthyMetrics(),
            topLpHolderConcentration: 0.7,
        });
        const result = await (0, scan_engine_1.assessPairHealth)({
            chain: 'ethereum',
            pairAddress: '0xConcentrated',
        });
        expect(result.pairHealth).toBe('warning');
        expect(result.flags).toEqual(expect.arrayContaining([expect.stringContaining('concentration')]));
    });
    it('classifies a pair with high price impact as warning', async () => {
        mockHealth({
            ...healthyMetrics(),
            priceImpactOnSmallTrade: 0.1,
        });
        const result = await (0, scan_engine_1.assessPairHealth)({
            chain: 'ethereum',
            pairAddress: '0xSlippery',
        });
        expect(result.pairHealth).toBe('warning');
        expect(result.flags).toEqual(expect.arrayContaining([expect.stringContaining('price impact')]));
    });
    it('reports error + critical health when the pair is not found', async () => {
        mockHealth({}, null);
        const result = await (0, scan_engine_1.assessPairHealth)({
            chain: 'ethereum',
            pairAddress: '0xMissing',
        });
        expect(result.status).toBe('error');
        expect(result.pairHealth).toBe('critical');
        expect(result.flags).toEqual(expect.arrayContaining([expect.stringContaining('not found')]));
    });
    it('reports partial + warning when the data provider errors', async () => {
        MockedPairDataProvider.prototype.getPairHealth.mockRejectedValue(new Error('provider down'));
        const result = await (0, scan_engine_1.assessPairHealth)({
            chain: 'ethereum',
            pairAddress: '0xDown',
        });
        expect(result.status).toBe('partial');
        expect(result.pairHealth).toBe('warning');
        expect(result.summary).toContain('provisional');
    });
    it('includes Phase A limitations in the response', async () => {
        mockHealth(healthyMetrics());
        const result = await (0, scan_engine_1.assessPairHealth)({
            chain: 'ethereum',
            pairAddress: '0xLimits',
        });
        expect(result.limitations).toEqual(expect.arrayContaining([
            expect.stringContaining('Phase A'),
            expect.stringContaining('Phase B'),
            expect.stringContaining('LP holder'),
        ]));
    });
});
describe('scan counters', () => {
    // getScanCounters() returns a live mutable object, so snapshot values.
    function snapshotCounters() {
        const c = (0, metrics_1.getScanCounters)();
        return {
            totalScans: c.totalScans,
            scansByHealth: { ...c.scansByHealth },
            failedScans: { ...c.failedScans },
        };
    }
    it('increments totalScans and health-level counters for completed scans', async () => {
        const before = snapshotCounters();
        mockHealth(healthyMetrics());
        await (0, scan_engine_1.assessPairHealth)({ chain: 'ethereum', pairAddress: '0xCountA' });
        mockHealth({ ...healthyMetrics(), liquidityUsd: 1000 });
        await (0, scan_engine_1.assessPairHealth)({ chain: 'ethereum', pairAddress: '0xCountB' });
        const after = snapshotCounters();
        expect(after.totalScans - before.totalScans).toBe(2);
        expect(after.scansByHealth.healthy - before.scansByHealth.healthy).toBe(1);
        expect(after.scansByHealth.critical - before.scansByHealth.critical).toBe(1);
        expect(after.failedScans.validation - before.failedScans.validation).toBe(0);
        expect(after.failedScans.payment - before.failedScans.payment).toBe(0);
    });
    it('records a provider failure when the data provider errors', async () => {
        const before = snapshotCounters();
        MockedPairDataProvider.prototype.getPairHealth.mockRejectedValue(new Error('provider down'));
        await (0, scan_engine_1.assessPairHealth)({ chain: 'ethereum', pairAddress: '0xCountC' });
        const after = snapshotCounters();
        expect(after.failedScans.provider - before.failedScans.provider).toBe(1);
        expect(after.totalScans - before.totalScans).toBe(1);
    });
});
//# sourceMappingURL=scoring.test.js.map