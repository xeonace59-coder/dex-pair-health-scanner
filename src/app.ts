import express, { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { DexScreenerProvider } from './provider';
import { x402Middleware } from './middleware';
import { scanPairHealth } from './scanner';

const { paymentMiddleware, x402ResourceServer } = require('@okxweb3/x402-express');
const { ExactEvmScheme } = require('@okxweb3/x402-evm/exact/server');
const { OKXFacilitatorClient } = require('@okxweb3/x402-core');

const app = express();
app.use(express.json());

const NETWORK = 'eip155:196'; // X Layer mainnet
const PAY_TO = process.env.PAY_TO || '0x6d05cb3a50279600bf5dccbcf9c8342c57b9c325';

// Zod validation schema for scan request
const ScanSchema = z.object({
  pairAddress: z.string().min(1, 'pairAddress is required').optional(),
  tokenAddress: z.string().min(1, 'tokenAddress is required').optional(),
  chainId: z.union([z.number(), z.string()]).optional(),
  chain: z.string().optional(),
}).refine(data => !!data.pairAddress || !!data.tokenAddress, {
  message: 'At least one of pairAddress or tokenAddress is required.',
  path: ['pairAddress']
});

// Validation middleware that executes BEFORE paymentMiddleware
export const validateScanRequest = (req: Request, res: Response, next: NextFunction): void => {
  const parseResult = ScanSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({
      error: 'validation_error',
      message: 'Invalid input parameters.',
      details: parseResult.error.format(),
    });
    return;
  }
  next();
};

// Mount validation middleware BEFORE payment middleware on all scan endpoints
app.use(['/v1/scan', '/health/scan'], validateScanRequest);

const facilitatorClient = new OKXFacilitatorClient({
  apiKey: process.env.OKX_API_KEY,
  secretKey: process.env.OKX_SECRET_KEY,
  passphrase: process.env.OKX_PASSPHRASE,
});

export const x402ResourceServerInstance = new x402ResourceServer(facilitatorClient);
x402ResourceServerInstance.register(NETWORK, new ExactEvmScheme());

// Pre-populate supported kinds map for X Layer eip155:196 so resource server functions seamlessly with fallback assets
const kindV1 = {
  kinds: [
    {
      x402Version: 1,
      network: NETWORK,
      scheme: 'exact',
      asset: '0x779ded0c9e1022225f8e0630b35a9b54be713736'
    }
  ]
};

const kindV2 = {
  kinds: [
    {
      x402Version: 2,
      network: NETWORK,
      scheme: 'exact',
      asset: '0x779ded0c9e1022225f8e0630b35a9b54be713736'
    }
  ]
};

const versionMap1 = new Map();
versionMap1.set(NETWORK, new Map([['exact', kindV1]]));
x402ResourceServerInstance.supportedResponsesMap.set(1, versionMap1);

const versionMap2 = new Map();
versionMap2.set(NETWORK, new Map([['exact', kindV2]]));
x402ResourceServerInstance.supportedResponsesMap.set(2, versionMap2);

app.use(paymentMiddleware({
  'POST /v1/scan': {
    accepts: [{
      scheme: 'exact',
      network: NETWORK,
      payTo: PAY_TO,
      price: '$5.00',
    }],
    description: 'NEXARA DEX Pair Health Scanner service (x402 payment required)',
    mimeType: 'application/json',
  },
  'POST /health/scan': {
    accepts: [{
      scheme: 'exact',
      network: NETWORK,
      payTo: PAY_TO,
      price: '$5.00',
    }],
    description: 'NEXARA DEX Pair Health Scanner service (x402 payment required)',
    mimeType: 'application/json',
  },
}, x402ResourceServerInstance, undefined, undefined, false));

// Chain ID map for mapping numeric or string chain IDs to DexScreener chain names
const CHAIN_ID_MAP: Record<string, string> = {
  '1': 'ethereum',
  '137': 'polygon',
  '42161': 'arbitrum',
  '10': 'optimism',
  '56': 'bsc',
  '8453': 'base',
  '43114': 'avalanche',
  '250': 'fantom',
  '59144': 'linea',
  '534352': 'scroll',
  '81457': 'blast',
  '7777777': 'zora',
};

export function resolveChain(chainId?: string | number, chain?: string): string {
  if (chain && chain.trim().length > 0) {
    return chain.trim().toLowerCase();
  }
  if (chainId !== undefined && chainId !== null) {
    const key = String(chainId).trim();
    if (CHAIN_ID_MAP[key]) {
      return CHAIN_ID_MAP[key];
    }
    return key.toLowerCase();
  }
  return 'ethereum';
}

// Zod validation schema for pair-health request
const PairHealthSchema = z.object({
  chain: z.string().min(1, 'chain is required'),
  tokenAddress: z.string().optional(),
  pairAddress: z.string().optional(),
}).refine((data) => {
  const hasToken = !!data.tokenAddress;
  const hasPair = !!data.pairAddress;
  return (hasToken || hasPair) && !(hasToken && hasPair);
}, {
  message: 'Exactly one of tokenAddress or pairAddress is required.',
  path: ['tokenAddress'],
});

const provider = new DexScreenerProvider();

// Public Health Check Endpoint
app.get('/health', (req: Request, res: Response) => {
  res.status(200).json({ status: 'OK', service: 'dex-pair-health-scanner' });
});

// Route handler for scan endpoints
const handleScan = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const parseResult = ScanSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({
        error: 'validation_error',
        message: 'Invalid input parameters.',
        details: parseResult.error.format(),
      });
      return;
    }

    const { pairAddress, chainId, chain, tokenAddress } = parseResult.data;
    const resolvedChain = resolveChain(chainId, chain);

    if (pairAddress) {
      const pair = await provider.getPair(resolvedChain, pairAddress);
      const report = scanPairHealth(pair, {
        candidatePairsCount: pair ? 1 : 0,
        chosenPairIndex: pair ? 0 : null,
      });
      res.json(report);
      return;
    } else if (tokenAddress) {
      const { chosenPair, candidatePairs, chosenPairIndex } = await provider.getPairsByToken(resolvedChain, tokenAddress);
      const report = scanPairHealth(chosenPair, {
        candidatePairsCount: candidatePairs.length,
        chosenPairIndex,
      });
      res.json(report);
      return;
    }
  } catch (error) {
    console.error(`Error in scan endpoint: ${(error as Error).message}`);
    res.status(500).json({
      error: 'internal_server_error',
      message: 'Failed to complete DEX pair health scan.',
    });
  }
};

// POST /v1/scan and POST /health/scan
app.post('/v1/scan', handleScan);
app.post('/health/scan', handleScan);

// POST /v1/pair-health with x402 protection
app.post('/v1/pair-health', x402Middleware, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const parseResult = PairHealthSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({
        error: 'validation_error',
        message: 'Invalid input parameters.',
        details: parseResult.error.format(),
      });
      return;
    }

    const { chain, tokenAddress, pairAddress } = parseResult.data;

    if (pairAddress) {
      // 1. Pair lookup
      const pair = await provider.getPair(chain, pairAddress);
      const report = scanPairHealth(pair, {
        candidatePairsCount: pair ? 1 : 0,
        chosenPairIndex: pair ? 0 : null,
      });
      res.json(report);
      return;
    } else if (tokenAddress) {
      // 2. Token lookup
      const { chosenPair, candidatePairs, chosenPairIndex } = await provider.getPairsByToken(chain, tokenAddress);
      const report = scanPairHealth(chosenPair, {
        candidatePairsCount: candidatePairs.length,
        chosenPairIndex,
      });
      res.json(report);
      return;
    }
  } catch (error) {
    console.error(`Error in pair-health endpoint: ${(error as Error).message}`);
    res.status(500).json({
      error: 'internal_server_error',
      message: 'Failed to complete DEX pair health scan.',
    });
  }
});

// Global error handler
app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
  console.error(`Unhandled error: ${err.message}`);
  res.status(500).json({
    error: 'internal_server_error',
    message: 'An unexpected error occurred.',
  });
});

export default app;

import path from 'path';

app.get('/openapi.json', (_req: Request, res: Response) => {
  res.sendFile(path.join(__dirname, 'openapi.json'));
});
