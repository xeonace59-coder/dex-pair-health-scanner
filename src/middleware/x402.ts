import type { RequestHandler, Request, Response, NextFunction } from 'express';
import { getEnv } from '../config/env';

export const x402Middleware: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
  try {
    const env = getEnv();

    // 1. Check for existing payment verification
    // Usually handled by the x402 library, but we implement a basic guard here
    if ((req as any).payment?.verified || (req as any).x402?.verified) {
      next();
      return;
    }

    // 2. Handle payment challenge generation
    const challenge = {
      payTo: '0x6d05cb3a50279600bf5dccbcf9c8342c57b9c325',
      amount: env.X402_AMOUNT,
      asset: env.X402_ASSET,
      network: env.X402_NETWORK,
      description: 'DEX pair health scan service',
    };

    const challengeB64 = Buffer.from(JSON.stringify(challenge)).toString('base64');

    res.setHeader('payment-required', challengeB64);
    res.status(402).json({
      error: 'Payment Required',
      code: 'X402_PAYMENT_REQUIRED',
    });
  } catch (error) {
    console.error('x402 middleware error:', error);
    next(); // Fail open to avoid blocking requests on config error
  }
};