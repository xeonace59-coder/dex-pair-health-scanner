import express, { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { DexScreenerProvider } from './provider';
import { x402Middleware } from './middleware';
import { scanPairHealth } from './scanner';
import { onchainOSStatusHandler } from './onchainos';

const app = express();
app.use(express.json());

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

// Public Onchain OS Status Endpoint
app.get('/onchain-os/status', onchainOSStatusHandler);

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
