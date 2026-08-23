import { Request, Response } from 'express';

export interface OnchainOSStatus {
  status: string;
  version: string;
  agent: string;
  timestamp: string;
  features: string[];
}

export function getOnchainOSStatus(): OnchainOSStatus {
  return {
    status: 'active',
    version: '0.3.2',
    agent: 'DEX Pair Health Scanner Onchain OS Agent',
    timestamp: new Date().toISOString(),
    features: [
      'walletconnect-smart-accounts',
      'pair-health-scanner-integration',
      'onchain-risk-monitoring'
    ]
  };
}

export function onchainOSStatusHandler(req: Request, res: Response) {
  res.status(200).json(getOnchainOSStatus());
}
