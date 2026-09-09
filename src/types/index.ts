export type TimeWindow = "24h" | "7d";

export type ScanStatus = "success" | "partial" | "error";

export type PairHealth = "healthy" | "warning" | "critical";

export interface PairScanRequest {
  chain: string;
  pairAddress: string;
  dex?: string;
  timeWindow?: TimeWindow;
}

export interface PairScanMetrics {
  liquidityUsd?: number;
  volume24h?: number;
  topLpHolderConcentration?: number;
  priceImpactOnSmallTrade?: number;
  recentLargeLpRemovals?: number;
}

export interface PairScanResponse {
  status: ScanStatus;
  target: string;
  chain: string;
  dex?: string;
  pairHealth: PairHealth;
  score: number;
  flags: string[];
  summary: string;
  limitations: string[];
  metrics: PairScanMetrics;
  x402Payment?: {
    verified: true;
    asset: string;
    amount: string;
  };
}

export interface HealthResponse {
  status: "ok";
  timestamp: number;
}

export interface ErrorResponse {
  error: string;
  code?: string;
  details?: unknown;
}

export interface PaymentContext {
  verified: boolean;
  asset?: string;
  amount?: string;
}
