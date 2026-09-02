import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { PairScanRequest, PairScanResponse } from '../types/index';
import { assessPairHealth } from '../services/scan-engine';
import { x402Middleware } from '../middleware/x402';
import { recordFailedScan, getScanCounters } from '../utils/metrics';
import logger from '../utils/logger';

const router = Router();

const pairScanSchema = z.object({
  chain: z.string().min(1, 'chain is required'),
  pairAddress: z.string().min(1, 'pairAddress is required'),
  dex: z.string().optional(),
  timeWindow: z.enum(['24h', '7d']).optional(),
});

// ← ADD THIS: Validation middleware that runs BEFORE x402
const validatePairScan = (req: Request, res: Response, next: NextFunction) => {
  try {
    pairScanSchema.parse(req.body);
    next();
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({
        error: 'Bad Request',
        code: 'VALIDATION_ERROR',
        details: err.errors,
      });
      return;
    }
    next(err);
  }
};

router.post(
  '/pair-scan',
  validatePairScan,  // ← Validation FIRST (returns 400 on bad input)
  x402Middleware,    // ← Payment SECOND (returns 402 if unpaid)
  (req: Request, res: Response, next: NextFunction) => {
    if (!req.payment?.verified) {
      recordFailedScan('payment');
      logger.warn({
        msg: 'pair-scan rejected: valid x402 payment required',
        path: req.path,
        requestId: req.requestId,
        scanCounters: getScanCounters(),
      });
      res.status(402).json({
        error: 'Payment Required',
        code: 'X402_PAYMENT_REQUIRED',
      });
      return;
    }
    next();
  },
  async (req: Request<{}, PairScanResponse, PairScanRequest>, res: Response<PairScanResponse>, next: NextFunction) => {
    try {
      const parsed = pairScanSchema.parse(req.body) as PairScanRequest;
      const result = await assessPairHealth(parsed);
      res.status(200).json(result);
    } catch (err) {
      if (err instanceof z.ZodError) {
        recordFailedScan('validation');
        logger.warn({
          msg: 'pair-scan validation failed',
          path: req.path,
          requestId: req.requestId,
          scanCounters: getScanCounters(),
        });
      }
      next(err);
    }
  }
);

export default router;