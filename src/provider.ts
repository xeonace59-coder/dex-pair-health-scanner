import http from 'http';
import https from 'https';

export interface DexScreenerToken {
  address: string;
  name: string;
  symbol: string;
}

export interface DexScreenerPair {
  chainId: string;
  dexId: string;
  url: string;
  pairAddress: string;
  baseToken: DexScreenerToken;
  quoteToken: DexScreenerToken;
  priceNative: string;
  priceUsd?: string;
  txns?: {
    m5?: { buys: number; sells: number };
    h1?: { buys: number; sells: number };
    h6?: { buys: number; sells: number };
    h24?: { buys: number; sells: number };
  };
  volume?: {
    m5?: number;
    h1?: number;
    h6?: number;
    h24?: number;
  };
  priceChange?: {
    m5?: number;
    h1?: number;
    h6?: number;
    h24?: number;
  };
  liquidity?: {
    usd?: number;
    base?: number;
    quote?: number;
  };
  fdv?: number;
  pairCreatedAt?: number;
}

export interface DexScreenerResponse {
  schemaVersion: string;
  pairs: DexScreenerPair[] | null;
  pair?: DexScreenerPair | null;
}

export class DexScreenerProvider {
  private baseUrl: string;
  private timeoutMs: number;
  private maxRetries: number;

  constructor() {
    this.baseUrl = process.env.DEXSCREENER_BASE_URL || 'https://api.dexscreener.com';
    this.timeoutMs = parseInt(process.env.REQUEST_TIMEOUT_MS || '5000', 10);
    this.maxRetries = parseInt(process.env.MAX_RETRIES || '2', 10);
  }

  private async fetchWithRetry(url: string, attempt: number = 1): Promise<any> {
    return new Promise((resolve, reject) => {
      const client = url.startsWith('https') ? https : http;

      const req = client.get(url, { timeout: this.timeoutMs }, (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(data));
            } catch (err) {
              reject(new Error(`Failed to parse response JSON: ${(err as Error).message}`));
            }
          } else {
            reject(new Error(`HTTP error: ${res.statusCode}`));
          }
        });
      });

      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Request timeout'));
      });

      req.on('error', (err) => {
        reject(err);
      });
    }).catch(async (err) => {
      if (attempt <= this.maxRetries) {
        // Wait briefly before retrying
        await new Promise((r) => setTimeout(r, 100 * attempt));
        return this.fetchWithRetry(url, attempt + 1);
      }
      throw err;
    });
  }

  /**
   * Look up a single pair by chain and pairAddress
   */
  public async getPair(chain: string, pairAddress: string): Promise<DexScreenerPair | null> {
    const cleanChain = chain.toLowerCase();
    const cleanPair = pairAddress.toLowerCase();

    // DexScreener format is: /latest/dex/pairs/:chainId/:pairAddress
    const url = `${this.baseUrl}/latest/dex/pairs/${cleanChain}/${cleanPair}`;
    try {
      const result = await this.fetchWithRetry(url) as DexScreenerResponse;
      if (result && result.pairs && result.pairs.length > 0) {
        // Find the matching pair just to be completely precise
        const found = result.pairs.find(
          p => p.chainId.toLowerCase() === cleanChain && p.pairAddress.toLowerCase() === cleanPair
        );
        return found || result.pairs[0];
      }
      if (result && result.pair) {
        return result.pair;
      }
      return null;
    } catch (err) {
      console.error(`DexScreener getPair error: ${(err as Error).message}`);
      throw err;
    }
  }

  /**
   * Look up a token's pairs by chain and tokenAddress,
   * then return the primary pair selected deterministically:
   * 1. Filter by chainId === chain
   * 2. Sort by highest liquidityUsd, tie-breaker: highest volume24hUsd
   */
  public async getPairsByToken(chain: string, tokenAddress: string): Promise<{
    chosenPair: DexScreenerPair | null;
    candidatePairs: DexScreenerPair[];
    chosenPairIndex: number | null;
  }> {
    const cleanChain = chain.toLowerCase();
    const cleanToken = tokenAddress.toLowerCase();

    // DexScreener format is: /latest/dex/tokens/:tokenAddress
    const url = `${this.baseUrl}/latest/dex/tokens/${cleanToken}`;
    try {
      const result = await this.fetchWithRetry(url) as DexScreenerResponse;
      if (!result || !result.pairs || result.pairs.length === 0) {
        return { chosenPair: null, candidatePairs: [], chosenPairIndex: null };
      }

      // Filter pairs for the specified chain
      const candidatePairs = result.pairs.filter(
        p => p.chainId.toLowerCase() === cleanChain
      );

      if (candidatePairs.length === 0) {
        return { chosenPair: null, candidatePairs: [], chosenPairIndex: null };
      }

      // Sort candidatePairs to deterministically find primary pair:
      // First sort by highest liquidityUsd, then highest volume24hUsd
      const sortedPairs = [...candidatePairs].sort((a, b) => {
        const liqA = a.liquidity?.usd ?? 0;
        const liqB = b.liquidity?.usd ?? 0;
        if (liqB !== liqA) {
          return liqB - liqA;
        }

        const volA = a.volume?.h24 ?? 0;
        const volB = b.volume?.h24 ?? 0;
        return volB - volA;
      });

      const chosenPair = sortedPairs[0];
      const chosenPairIndex = candidatePairs.findIndex(
        p => p.pairAddress.toLowerCase() === chosenPair.pairAddress.toLowerCase()
      );

      return {
        chosenPair,
        candidatePairs,
        chosenPairIndex: chosenPairIndex !== -1 ? chosenPairIndex : 0
      };
    } catch (err) {
      console.error(`DexScreener getPairsByToken error: ${(err as Error).message}`);
      throw err;
    }
  }
}
