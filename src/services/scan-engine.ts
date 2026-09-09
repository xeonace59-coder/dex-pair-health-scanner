import {
  PairScanRequest,
  PairScanResponse,
  PairScanMetrics,
  PairHealth,
  ScanStatus,
} from '../types/index';
import logger from '../utils/logger';
import { recordCompletedScan, recordFailedScan, getScanCounters } from '../utils/metrics';
import { PairDataProvider } from './data-provider';

const dataProvider = new PairDataProvider();

const LIMITATIONS = [
  'Phase A: health classification is provisional and based only on liquidity, LP concentration, and price-impact heuristics; the score is a placeholder (0) and will be refined in Phase B.',
  'Pair and liquidity data come from the connected DEX API (DexScreener); accuracy depends on the upstream data source.',
  'LP holder distribution is not exposed by the connected DEX API, so topLpHolderConcentration is 0 (stubbed) until a holder-aware source is added.',
  'DexScreener reports 24h volume only; the 7d window falls back to the same 24h volume figure.',
  'Large LP removal (burn) detection requires event-level data not provided by the connected API; recentLargeLpRemovals is stubbed at 0.',
];

const LOW_LIQUIDITY_THRESHOLD_USD = 10_000;
const HIGH_CONCENTRATION_THRESHOLD = 0.5;
const HIGH_PRICE_IMPACT_THRESHOLD = 0.05;

export async function assessPairHealth(params: PairScanRequest): Promise<PairScanResponse> {
  const { chain, pairAddress, dex, timeWindow } = params;
  const target = pairAddress;

  logger.info(`Performing DEX pair health scan for ${chain}:${target}`);

  let metrics: PairScanMetrics = {};
  let status: ScanStatus = 'success';
  let pairFound = true;

  try {
    const { state, metrics: computed } = await dataProvider.getPairHealth({
      chain,
      pairAddress,
      dex,
      timeWindow,
    });
    metrics = computed;
    pairFound = state !== null;
    if (!pairFound) {
      status = 'error';
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    logger.warn(`Failed to fetch DEX pair data for ${target}: ${message}`);
    status = 'partial'; // Inconclusive/Partial result
  }

  const { pairHealth, flags } = determinePairHealth(metrics, pairFound, status);
  // Placeholder: scoring is refined in Phase B.
  const score = 0;

  const summary = buildSummary(pairHealth, score, flags, status);

  recordCompletedScan(pairHealth);
  if (status !== 'success') {
    recordFailedScan('provider');
  }

  logger.info({
    msg: 'pair-scan completed',
    chain,
    pairAddress,
    dex,
    pairHealth,
    score,
    status,
    flags,
    scanCounters: getScanCounters(),
  });

  return {
    status,
    target,
    chain,
    dex,
    pairHealth,
    score,
    flags,
    summary,
    limitations: LIMITATIONS,
    metrics,
  };
}

/**
 * Provisional Phase A health rules. Kept intentionally simple; will be replaced
 * by a weighted score in Phase B.
 */
function determinePairHealth(
  metrics: PairScanMetrics,
  pairFound: boolean,
  status: ScanStatus
): { pairHealth: PairHealth; flags: string[] } {
  const flags: string[] = [];

  if (!pairFound || status === 'error') {
    return { pairHealth: 'critical', flags: ['Pair not found or data source unreachable'] };
  }

  if (metrics.liquidityUsd === undefined) {
    return { pairHealth: 'warning', flags: ['Liquidity data unavailable; health unverified'] };
  }

  let health: PairHealth = 'healthy';

  if (metrics.liquidityUsd < LOW_LIQUIDITY_THRESHOLD_USD) {
    health = 'critical';
    flags.push(
      `Low liquidity (${formatUsd(metrics.liquidityUsd)}) below ${formatUsd(LOW_LIQUIDITY_THRESHOLD_USD)}`
    );
  }

  if (
    metrics.topLpHolderConcentration !== undefined &&
    metrics.topLpHolderConcentration > HIGH_CONCENTRATION_THRESHOLD
  ) {
    if (health !== 'critical') health = 'warning';
    flags.push(
      `High top LP holder concentration (${Math.round(metrics.topLpHolderConcentration * 100)}%)`
    );
  }

  if (
    metrics.priceImpactOnSmallTrade !== undefined &&
    metrics.priceImpactOnSmallTrade > HIGH_PRICE_IMPACT_THRESHOLD
  ) {
    if (health !== 'critical') health = 'warning';
    flags.push(
      `High price impact on small trade (${Math.round(metrics.priceImpactOnSmallTrade * 100)}%)`
    );
  }

  return { pairHealth: health, flags };
}

function buildSummary(
  health: PairHealth,
  score: number,
  flags: string[],
  status: ScanStatus
): string {
  if (status === 'error') {
    return `Pair health is ${health} (score ${score}/100 provisional). Could not fetch pair data for the requested target.`;
  }
  if (flags.length === 0) {
    return `Pair health is ${health} (score ${score}/100 provisional, Phase A). No significant health flags detected.`;
  }
  const reasons = flags.join(', ').toLowerCase();
  return `Pair health is ${health} (score ${score}/100 provisional, Phase A). Indicators: ${reasons}.`;
}

function formatUsd(value: number): string {
  return `$${Math.round(value).toLocaleString('en-US')}`;
}
