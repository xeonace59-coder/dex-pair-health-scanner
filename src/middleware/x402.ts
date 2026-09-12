import { RequestHandler, Request, Response, NextFunction } from 'express';
import { getEnv } from '../config/env';
import { OKXFacilitatorClient } from '@okxweb3/x402-core';
import { x402ResourceServer } from '@okxweb3/x402-core/server';
import { ExactEvmScheme } from '@okxweb3/x402-evm/exact/server';
import { paymentMiddleware } from '@okxweb3/x402-express';

let initializedMiddleware: RequestHandler | null = null;

function initializeMiddleware(): RequestHandler {
  const env = getEnv();

  // Create facilitator client - for now using empty config
  // In production, this would need OKX API credentials
  const facilitator = new OKXFacilitatorClient({
    apiKey: env.OKX_API_KEY || '',
    secretKey: env.OKX_SECRET_KEY || '',
    passphrase: env.OKX_PASSPHRASE || '',
    baseUrl: env.OKX_FACILITATOR_BASE_URL || 'https://facilitator.x402.org',
  });

  // Create resource server and register EVM scheme
  const resourceServer = new x402ResourceServer(facilitator);
  resourceServer.register(env.X402_NETWORK as `${string}:${string}`, new ExactEvmScheme());

  // Configure routes with payment requirements
  // Note: scanRouter is mounted at /v1 in src/server.ts, so the x402-express
  // middleware receives Express req.path, which is the router-local path
  // (/scan), not the full external path (/v1/scan). Route keys
  // must include the HTTP method and match req.path exactly.
  const routes = {
    'POST /scan': {
      accepts: {
        scheme: 'exact' as const,
        payTo: env.X402_PAY_TO,
        price: String(env.X402_AMOUNT),
        network: env.X402_NETWORK as `${string}:${string}`,
        extra: {
          asset: env.X402_ASSET,
        },
      },
      description: 'DEX Pair Health Scan',
    },
  };

  // Create and return payment middleware
  return paymentMiddleware(routes, resourceServer);
}

export const x402Middleware: RequestHandler = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  if (!initializedMiddleware) {
    try {
      initializedMiddleware = initializeMiddleware();
    } catch (error) {
      console.error('Critical failure initializing x402 payment middleware:', error);
      res.status(503).json({
        error: 'Payment Service Unavailable',
        code: 'X402_INIT_FAILURE',
      });
      return;
    }
  }

  return initializedMiddleware(req, res, next);
};
