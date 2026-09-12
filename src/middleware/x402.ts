import { RequestHandler } from 'express';
import { getEnv } from '../config/env';
import { OKXFacilitatorClient } from '@okxweb3/x402-core';
import { x402ResourceServer } from '@okxweb3/x402-core/server';
import { ExactEvmScheme } from '@okxweb3/x402-evm/exact/server';
import { paymentMiddleware } from '@okxweb3/x402-express';

let initializedMiddleware: RequestHandler | null = null;

function initializeMiddleware(): RequestHandler {
  const env = getEnv();
  console.log(`DEBUG: X402_AMOUNT = ${env.X402_AMOUNT} (type: ${typeof env.X402_AMOUNT})`);

  const facilitator = new OKXFacilitatorClient({
    apiKey: env.OKX_API_KEY || '',
    secretKey: env.OKX_SECRET_KEY || '',
    passphrase: env.OKX_PASSPHRASE || '',
    baseUrl: env.OKX_FACILITATOR_BASE_URL || 'https://facilitator.x402.org',
  });

  const resourceServer = new x402ResourceServer(facilitator);
  resourceServer.register(env.X402_NETWORK as `${string}:${string}`, new ExactEvmScheme());

  const routes = {
    'POST /scan': {
      accepts: {
        scheme: 'exact' as const,
        payTo: '0x6d05cb3a50279600bf5dccbcf9c8342c57b9c325',
        price: env.X402_AMOUNT,
        network: env.X402_NETWORK as `${string}:${string}`,
        extra: {
          asset: env.X402_ASSET,
        },
      },
      description: 'DEX Pair Health Scan',
    },
    'POST /pair-scan': {
      accepts: {
        scheme: 'exact' as const,
        payTo: '0x6d05cb3a50279600bf5dccbcf9c8342c57b9c325',
        price: env.X402_AMOUNT,
        network: env.X402_NETWORK as `${string}:${string}`,
        extra: {
          asset: env.X402_ASSET,
        },
      },
      description: 'DEX Pair Health Scan',
    },
  };

  return paymentMiddleware(routes, resourceServer);
}

export const x402Middleware: RequestHandler = (req, res, next) => {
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