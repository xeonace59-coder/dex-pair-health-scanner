import { PairHealth } from '../types/index';

export type FailedScanKind = 'validation' | 'provider' | 'payment';

export interface ScanCounters {
  totalScans: number;
  scansByHealth: Record<PairHealth, number>;
  failedScans: Record<FailedScanKind, number>;
}

// In-memory counters. Intentionally simple; exposed only through logs for now.
const counters: ScanCounters = {
  totalScans: 0,
  scansByHealth: { healthy: 0, warning: 0, critical: 0 },
  failedScans: { validation: 0, provider: 0, payment: 0 },
};

export function recordCompletedScan(health: PairHealth): void {
  counters.totalScans += 1;
  counters.scansByHealth[health] += 1;
}

export function recordFailedScan(kind: FailedScanKind): void {
  counters.failedScans[kind] += 1;
}

export function getScanCounters(): Readonly<ScanCounters> {
  return counters;
}
