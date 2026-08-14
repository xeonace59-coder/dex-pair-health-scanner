import { DexScreenerPair } from './provider';

export type DataCompleteness = 'complete' | 'partial' | 'insufficient';

export interface Summary {
  headline: string;
  healthLevel: 'healthy' | 'elevated' | 'critical' | 'inconclusive';
  healthScore: number;       // 0–100
  confidence: number;        // float 0–1
  dataCompleteness: DataCompleteness;
}

export interface Metrics {
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  fdvUsd?: number | null;
  ageCategory: 'new' | 'mature' | 'unknown';
  priceChange24hPct: number | null;
  priceImpactRisk: 'low' | 'medium' | 'high' | 'unknown';
  volumeTrend: 'normal' | 'spike' | 'drop' | 'unknown';
}

export interface Context {
  txActivity?: {
    buys24h?: number;
    sells24h?: number;
  };
  pairSelection?: {
    selectionMode: 'highest_liquidity_then_volume';
    candidatePairs: number;
    chosenPairIndex: number | null;
  };
}

export interface Finding {
  category: string;          // e.g. "liquidity", "volatility", "activity", "data"
  severity: 'low' | 'medium' | 'high' | 'critical';
  title: string;
  evidence: string;
  recommendation: string;
}

export interface Recommendations {
  trading: string[];
  riskControls: string[];
}

export interface HealthReport {
  summary: Summary;
  findings: Finding[];
  recommendations: Recommendations;
  metrics: Metrics;
  context: Context;
}

export function scanPairHealth(
  pair: DexScreenerPair | null,
  contextOptions?: {
    candidatePairsCount?: number;
    chosenPairIndex?: number | null;
  }
): HealthReport {
  const findings: Finding[] = [];
  const tradingRecs: string[] = [];
  const riskRecs: string[] = [];

  // Default / No Data Case
  if (!pair) {
    return {
      summary: {
        headline: 'No liquidity pairs discovered for the specified token.',
        healthLevel: 'inconclusive',
        healthScore: 0,
        confidence: 0,
        dataCompleteness: 'insufficient',
      },
      findings: [
        {
          category: 'data',
          severity: 'critical',
          title: 'No DEX Liquidity Found',
          evidence: 'Zero pools or pairs found matching the search criteria.',
          recommendation: 'Verify the token contract address or chain, or wait until liquidity pool is deployed.',
        }
      ],
      recommendations: {
        trading: [
          'Abstain from any trading activity as there is no validated DEX liquidity yet.'
        ],
        riskControls: [
          'Configure alerts to monitor when a liquidity pool is successfully initialized.'
        ],
      },
      metrics: {
        liquidityUsd: null,
        volume24hUsd: null,
        fdvUsd: null,
        ageCategory: 'unknown',
        priceChange24hPct: null,
        priceImpactRisk: 'unknown',
        volumeTrend: 'unknown',
      },
      context: {
        pairSelection: {
          selectionMode: 'highest_liquidity_then_volume',
          candidatePairs: contextOptions?.candidatePairsCount ?? 0,
          chosenPairIndex: contextOptions?.chosenPairIndex ?? null,
        }
      }
    };
  }

  // 1. Gather Metrics
  const liquidityUsd = pair.liquidity?.usd ?? null;
  const volume24hUsd = pair.volume?.h24 ?? null;
  const fdvUsd = pair.fdv ?? null;
  const priceChange24hPct = pair.priceChange?.h24 ?? null;
  const createdAt = pair.pairCreatedAt ?? null;

  // Track if essential data is missing
  const hasEssentialData = liquidityUsd !== null && volume24hUsd !== null;

  // Let's calculate the completeness and confidence
  let dataCompleteness: DataCompleteness = 'complete';
  let confidence = 1.0;
  let missingCount = 0;

  if (liquidityUsd === null) missingCount++;
  if (volume24hUsd === null) missingCount++;
  if (priceChange24hPct === null) missingCount++;
  if (createdAt === null) missingCount++;
  if (fdvUsd === null) missingCount++;

  if (missingCount >= 3) {
    dataCompleteness = 'insufficient';
    confidence = 0.3;
  } else if (missingCount > 0) {
    dataCompleteness = 'partial';
    confidence = 0.7;
  }

  // Calculate ageCategory
  let ageCategory: 'new' | 'mature' | 'unknown' = 'unknown';
  let ageHours: number | null = null;
  if (createdAt !== null) {
    const ageMs = Date.now() - createdAt;
    ageHours = Math.max(0, ageMs / (1000 * 60 * 60));
    ageCategory = ageHours >= 168 ? 'mature' : 'new'; // 7 days = 168 hours
  }

  // Calculate priceImpactRisk heuristic
  let priceImpactRisk: 'low' | 'medium' | 'high' | 'unknown' = 'unknown';
  if (liquidityUsd !== null && volume24hUsd !== null) {
    if (volume24hUsd > liquidityUsd * 2) {
      priceImpactRisk = 'high';
    } else if (volume24hUsd > liquidityUsd) {
      priceImpactRisk = 'medium';
    } else {
      priceImpactRisk = 'low';
    }
  }

  // Calculate volume trend (heuristic based on 24h vs. 1h/6h normalized)
  let volumeTrend: 'normal' | 'spike' | 'drop' | 'unknown' = 'normal';
  if (pair.volume?.h24 !== undefined && pair.volume?.h6 !== undefined) {
    const hourly24 = pair.volume.h24 / 24;
    const hourly6 = pair.volume.h6 / 6;
    if (hourly6 > hourly24 * 3) {
      volumeTrend = 'spike';
    } else if (hourly6 < hourly24 * 0.3) {
      volumeTrend = 'drop';
    }
  } else if (volume24hUsd === null) {
    volumeTrend = 'unknown';
  }

  // Determine scoring and individual categories status
  // Start score at 100, and apply penalties.
  let score = 100;
  let hasCritical = false;
  let hasElevated = false;

  // A. Liquidity evaluation
  let liqSeverity: 'low' | 'medium' | 'high' | 'critical' | null = null;
  if (liquidityUsd !== null) {
    if (liquidityUsd >= 50000) {
      liqSeverity = 'low';
    } else if (liquidityUsd >= 10000) {
      liqSeverity = 'medium';
      score -= 20;
      hasElevated = true;
    } else {
      liqSeverity = 'critical';
      score -= 40;
      hasCritical = true;
    }
  } else {
    // Missing essential data
    score -= 30;
  }

  if (liqSeverity === 'medium') {
    findings.push({
      category: 'liquidity',
      severity: 'medium',
      title: 'Moderate Liquidity Pool Size',
      evidence: `Liquidity is $${liquidityUsd?.toLocaleString() || '0'}, placing it in the elevated-risk band ($10k - $50k).`,
      recommendation: 'Use smaller order sizes to minimize price impact during trade execution.',
    });
  } else if (liqSeverity === 'critical') {
    findings.push({
      category: 'liquidity',
      severity: 'critical',
      title: 'Critically Low Liquidity',
      evidence: `Liquidity is $${liquidityUsd?.toLocaleString() || '0'}, which is below the safe threshold of $10,000.`,
      recommendation: 'Strictly avoid trading large amounts. High slippage and extreme price manipulation are highly likely.',
    });
  }

  // B. 24h Volume evaluation
  let volSeverity: 'low' | 'medium' | 'high' | 'critical' | null = null;
  if (volume24hUsd !== null) {
    if (volume24hUsd >= 10000) {
      volSeverity = 'low';
    } else if (volume24hUsd >= 1000) {
      volSeverity = 'medium';
      score -= 15;
      hasElevated = true;
    } else {
      volSeverity = 'critical';
      score -= 30;
      hasCritical = true;
    }
  } else {
    // Missing essential data
    score -= 20;
  }

  if (volSeverity === 'medium') {
    findings.push({
      category: 'volume',
      severity: 'medium',
      title: 'Modest Trading Volume',
      evidence: `24h volume is $${volume24hUsd?.toLocaleString() || '0'}, showing moderate trade execution activity.`,
      recommendation: 'Exercise caution as liquidity may dry up or spread may widen during off-peak hours.',
    });
  } else if (volSeverity === 'critical') {
    findings.push({
      category: 'volume',
      severity: 'critical',
      title: 'Critically Low Trading Volume',
      evidence: `24h volume is $${volume24hUsd?.toLocaleString() || '0'}, indicating stagnant or inactive market interest.`,
      recommendation: 'Be aware that exiting your position could take considerable time due to lack of buyer demand.',
    });
  }

  // C. Pair age evaluation
  let ageSeverity: 'low' | 'medium' | 'critical' | null = null;
  if (ageHours !== null) {
    if (ageHours >= 168) {
      ageSeverity = 'low';
    } else if (ageHours >= 24) {
      ageSeverity = 'medium';
      score -= 10;
      hasElevated = true;
    } else {
      ageSeverity = 'critical';
      score -= 25;
      hasCritical = true;
    }
  }

  if (ageSeverity === 'medium') {
    findings.push({
      category: 'age',
      severity: 'medium',
      title: 'Relatively New Liquidity Pair',
      evidence: `Pair age is approximately ${(ageHours! / 24).toFixed(1)} days.`,
      recommendation: 'Monitor token holder distribution and lock status for early-stage rug pull risks.',
    });
  } else if (ageSeverity === 'critical') {
    findings.push({
      category: 'age',
      severity: 'critical',
      title: 'Critically New Pair',
      evidence: `Pair was created less than 24 hours ago (approx. ${ageHours?.toFixed(1)} hours ago).`,
      recommendation: 'Extreme danger. The vast majority of malicious tokens pull liquidity within the first 24 hours.',
    });
  }

  // D. Price Volatility evaluation
  let volPctAbs = priceChange24hPct !== null ? Math.abs(priceChange24hPct) : null;
  let priceSeverity: 'low' | 'medium' | 'high' | 'critical' | null = null;
  if (volPctAbs !== null) {
    if (volPctAbs < 20) {
      priceSeverity = 'low';
    } else if (volPctAbs < 50) {
      priceSeverity = 'medium';
      score -= 10;
      hasElevated = true;
    } else {
      priceSeverity = 'critical';
      score -= 20;
      hasCritical = true;
    }
  }

  if (priceSeverity === 'medium') {
    findings.push({
      category: 'volatility',
      severity: 'medium',
      title: 'Elevated Price Volatility',
      evidence: `Absolute 24h price fluctuation is ${priceChange24hPct?.toFixed(2)}%.`,
      recommendation: 'Prepare for sudden price swings. Avoid tight stop-losses that can get triggered prematurely.',
    });
  } else if (priceSeverity === 'critical') {
    findings.push({
      category: 'volatility',
      severity: 'critical',
      title: 'Extreme Price Volatility',
      evidence: `Absolute 24h price fluctuation is ${priceChange24hPct?.toFixed(2)}%, signifying an incredibly volatile asset.`,
      recommendation: 'Highly speculative conditions. Use high slippage tolerance but do not risk capital you cannot afford to lose.',
    });
  }

  // E. Price Impact evaluation (based on heuristic)
  if (priceImpactRisk === 'high') {
    score -= 15;
    hasElevated = true; // High price impact risk counts towards elevated issues
    findings.push({
      category: 'impact',
      severity: 'high',
      title: 'High Price Impact Risk',
      evidence: `24h volume ($${volume24hUsd?.toLocaleString()}) is more than double the total liquidity ($${liquidityUsd?.toLocaleString()}).`,
      recommendation: 'Break trades into much smaller, spaced-out transactions to avoid triggering massive adverse price movements.',
    });
  } else if (priceImpactRisk === 'medium') {
    score -= 5;
    findings.push({
      category: 'impact',
      severity: 'medium',
      title: 'Moderate Price Impact Risk',
      evidence: `24h volume ($${volume24hUsd?.toLocaleString()}) exceeds total liquidity ($${liquidityUsd?.toLocaleString()}).`,
      recommendation: 'Trade with care. Do not submit single large market orders.',
    });
  }

  // Ensure score is clamped between 0 and 100
  const finalScore = Math.max(0, Math.min(100, score));

  // Determine overall healthLevel
  let healthLevel: 'healthy' | 'elevated' | 'critical' | 'inconclusive';
  if (!hasEssentialData) {
    healthLevel = 'inconclusive';
  } else if (hasCritical) {
    healthLevel = 'critical';
  } else if (hasElevated) {
    healthLevel = 'elevated';
  } else {
    healthLevel = 'healthy';
  }

  // Generate Headlines based on healthLevel
  let headline = '';
  if (healthLevel === 'healthy') {
    headline = 'This pair meets or exceeds all key safety, liquidity, and stability thresholds.';
    tradingRecs.push('Suitable for standard sized positions based on your risk tolerance.');
    tradingRecs.push('Standard execution strategies can be employed.');
    riskRecs.push('Standard portfolio rebalancing.');
    riskRecs.push('No unusual on-chain risk mitigations required.');
  } else if (healthLevel === 'elevated') {
    headline = 'This pair presents elevated risk due to moderate liquidity, young age, or notable volatility.';
    tradingRecs.push('Reduce standard position size by 50% or more.');
    tradingRecs.push('Consider executing trades limit orders or small batches.');
    riskRecs.push('Double check token contract verification status.');
    riskRecs.push('Set price alerts to catch sharp reversals.');
  } else if (healthLevel === 'critical') {
    headline = 'This pair exhibits high-risk indicators such as extremely low liquidity, a fresh contract, or extreme volatility.';
    tradingRecs.push('Avoid buying unless willing to accept 100% loss capital.');
    tradingRecs.push('If holding, evaluate exit routes while some liquidity remains.');
    riskRecs.push('Assume contract logic could have rug-pull or honeypot risks.');
    riskRecs.push('Use strict hard stop-losses if applicable, or keep capital completely out.');
  } else {
    headline = 'Inconclusive health report due to missing essential market metrics.';
    tradingRecs.push('Refrain from executing trades until reliable liquidity data becomes available.');
    riskRecs.push('Verify contract status manually on block explorer.');
  }

  // Preserve txActivity and context
  const context: Context = {
    txActivity: {
      buys24h: pair.txns?.h24?.buys ?? 0,
      sells24h: pair.txns?.h24?.sells ?? 0,
    },
    pairSelection: {
      selectionMode: 'highest_liquidity_then_volume',
      candidatePairs: contextOptions?.candidatePairsCount ?? 1,
      chosenPairIndex: contextOptions?.chosenPairIndex ?? 0,
    },
  };

  return {
    summary: {
      headline,
      healthLevel,
      healthScore: finalScore,
      confidence,
      dataCompleteness,
    },
    findings,
    recommendations: {
      trading: tradingRecs,
      riskControls: riskRecs,
    },
    metrics: {
      liquidityUsd,
      volume24hUsd,
      fdvUsd,
      ageCategory,
      priceChange24hPct,
      priceImpactRisk,
      volumeTrend,
    },
    context,
  };
}
