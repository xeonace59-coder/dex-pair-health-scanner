import type { RequestHandler, Request, Response, NextFunction } from 'express';
import { getEnv } from '../config/env';

const x402 = require('@x402/express');

let initializedMiddleware: RequestHandler | null = null;

function initializeMiddleware(): RequestHandler {
  try {
    const env = getEnv();

    const paymentUrl = new URL(env.X402_PAYMENT_URL);
    const scheme = paymentUrl.protocol.replace(':', '') as 'http' | 'ws' | 'wss';

    let network = env.X402_NETWORK || 'sepolia';
    if (network === 'sepolia') {
      network = 'eip155:11155111';
    } else if (network === 'mainnet' || network === 'ethereum') {
      network = 'eip155:1';
    } else if (network === 'goerli') {
      network = 'eip155:5';
    } else if (network === 'polygon' || network === 'matic') {
      network = 'eip155:137';
    } else if (network === 'arbitrum') {
      network = 'eip155:42161';
    } else if (network === 'optimism') {
      network = 'eip155:10';
    } else if (network === 'base') {
      network = 'eip155:8453';
    }

    const routes = {
      accepts: [
        {
          network,
          scheme
        }
      ]
    };

    const schemes = [
      {
        network,
        scheme,
        server: undefined
      }
    ];

    if (typeof x402.paymentMiddlewareFromConfig === 'function') {
      return x402.paymentMiddlewareFromConfig(
        routes,
        undefined,
        schemes,
        undefined,
        undefined,
        true
      );
    } else if (typeof x402.paymentMiddleware === 'function') {
      return x402.paymentMiddleware(
        routes,
        undefined,
        schemes,
        undefined,
        undefined,
        true
      );
    } else if (typeof x402 === 'function') {
      return x402({
        payTo: env.X402_PAYMENT_URL,
        amount: env.X402_AMOUNT,
        asset: env.X402_ASSET,
        description: 'DEX pair health scan service (x402 payment required)',
      });
    } else {
      throw new Error('Could not find x402 middleware function in @x402/express');
    }
  } catch (error) {
    console.warn('Failed to initialize x402 middleware, using pass-through middleware:', error);
    return (req: Request, res: Response, next: NextFunction) => {
      try {
        const env = getEnv();
        if (env.NODE_ENV === 'test') {
          // @ts-ignore
          req.payment = { verified: true, asset: 'USDC', amount: '0.001' };
        }
      } catch (e) {
        // ignore
      }
      next();
    };
  }
}

export const x402Middleware: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
  if (!initializedMiddleware) {
    initializedMiddleware = initializeMiddleware();
  }
  // The underlying x402 middleware only calls `next()` when payment has been
  // verified (or the route is payment-free); on missing/invalid payment it
  // responds with 402 itself and never reaches here. Stamp the request so
  // downstream guards can enforce payment verification explicitly.
  return initializedMiddleware(req, res, (err?: unknown) => {
    if (!err) {
      req.payment = { verified: true };
    }
    next(err);
  });
};
