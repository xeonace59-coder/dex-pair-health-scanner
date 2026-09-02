import { z } from 'zod';
import * as dotenv from 'dotenv';

dotenv.config();

const envSchema = z.object({
  PORT: z.string().transform(Number).pipe(z.number().positive()).default('3000'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.string().optional(),

  // Make x402 fields optional for now so server can start
  X402_PAYMENT_URL: z.string().url('Must be a valid URL').optional().default('https://example.com/payment'),
  X402_AMOUNT: z.string().transform(Number).pipe(z.number().positive()).refine(val => Number.isInteger(val), {
    message: 'Must be an integer',
  }).optional().default('1000'),
  X402_ASSET: z.string().min(1, 'Asset cannot be empty').optional().default('usdc'),
  X402_NETWORK: z.string().default('sepolia'),

  // DEX pair data source (DexScreener API)
  DEX_API_BASE_URL: z.string().optional(),
  DEX_API_KEY: z.string().optional(),
  // OKX Wallet Configuration
  WALLET_EVM_ADDRESS: z.string().regex(/^0x[a-fA-F0-9]{40}$/, 'Invalid EVM address format').optional(),
  WALLET_SOL_ADDRESS: z.string().min(32, 'Invalid Solana address format').optional(),
  OKX_WALLET_ID: z.string().uuid('Invalid OKX Wallet ID format').optional(),
});

type Env = z.infer<typeof envSchema>;

let cachedEnv: Env | null = null;

export function getEnv(): Env {
  if (cachedEnv) {
    return cachedEnv;
  }

  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    console.error('Invalid environment configuration:');
    result.error.issues.forEach(issue => {
      const path = issue.path.join('.');
      console.error(`  - ${path}: ${issue.message}`);
    });
    throw new Error('Invalid environment configuration. Application startup aborted.');
  }

  cachedEnv = result.data;
  return cachedEnv;
}

export { envSchema };