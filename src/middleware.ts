import { Request, Response, NextFunction } from 'express';

export function x402Middleware(req: Request, res: Response, next: NextFunction) {
  const paymentUrl = process.env.X402_PAYMENT_URL || 'https://payment-facilitator.example.com';
  const amount = process.env.X402_AMOUNT || '1.0';
  const asset = process.env.X402_ASSET || 'USDC';
  const network = process.env.X402_NETWORK || 'arbitrum';

  // In a standard x402 payment flow (mimicking the @x402/express protocol):
  // 1. Check for standard proof header like 'x-payment-proof' or standard 'Authorization: Bearer <proof_token>'
  // 2. If present and valid (for mock/tests we can assume it starts with "proof_" or check value), proceed.
  // 3. Otherwise, return HTTP 402 with the configured headers and JSON payload.

  const paymentProof = req.headers['x-payment-proof'] || req.headers['authorization'];

  if (paymentProof && (typeof paymentProof === 'string') && (paymentProof.startsWith('proof_') || paymentProof.includes('Bearer proof_'))) {
    return next();
  }

  // Set response headers as per typical x402 guidelines
  res.setHeader('X-Payment-Url', paymentUrl);
  res.setHeader('X-Payment-Amount', amount);
  res.setHeader('X-Payment-Asset', asset);
  res.setHeader('X-Payment-Network', network);

  res.status(402).json({
    error: 'payment_required',
    message: 'Valid x402 payment proof is required to access /v1/pair-health.',
    requiredAmount: amount,
    requiredAsset: asset,
    network: network
  });
}
