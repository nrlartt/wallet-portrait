import { z } from 'zod'
import { logInfo } from './log'

const EnvSchema = z.object({
  COINGECKO_PLAN: z.enum(['analyst', 'pro', 'demo']).default('analyst'),
  COINGECKO_API_KEY: z.string().optional().default(''),
  COINGECKO_RPM: z.coerce.number().int().min(1).max(2000).default(400),
  COINGECKO_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(6),

  SOLANA_RPC_URL: z.string().url().default('https://api.mainnet-beta.solana.com'),
  SOLANA_RPC_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(4),
  SOLANA_MAX_SIGNATURE_PAGES: z.coerce.number().int().min(1).max(10).default(5),

  NEXT_PUBLIC_SOLANA_RPC_MAINNET: z.string().url().default('https://api.mainnet-beta.solana.com'),
  NEXT_PUBLIC_SOLANA_RPC_DEVNET: z.string().url().default('https://api.devnet.solana.com'),
  NEXT_PUBLIC_DEFAULT_CLUSTER: z.enum(['devnet', 'mainnet-beta']).default('devnet'),
  NEXT_PUBLIC_SITE_URL: z.string().default('http://localhost:3000'),

  DATA_MODE: z.enum(['live', 'fixtures']).default('live'),
  STORY_CACHE_TTL_SECONDS: z.coerce.number().int().min(10).max(86400).default(600),
  PER_IP_STORY_RPM: z.coerce.number().int().min(1).max(1000).default(10),

  UPSTASH_REDIS_REST_URL: z.string().optional().default(''),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional().default(''),
})

export type AppEnv = z.infer<typeof EnvSchema> & {
  effectiveDataMode: 'live' | 'fixtures'
}

let cachedEnv: AppEnv | null = null
let warnedMissingKey = false

export function getEnv(): AppEnv {
  if (cachedEnv) return cachedEnv

  const parsed = EnvSchema.safeParse(process.env)
  const raw = parsed.success ? parsed.data : EnvSchema.parse({})

  let effectiveDataMode: 'live' | 'fixtures' = raw.DATA_MODE
  if (raw.DATA_MODE === 'live' && !raw.COINGECKO_API_KEY.trim()) {
    if (!warnedMissingKey) {
      warnedMissingKey = true
      logInfo('fixtures-fallback', {
        reason: 'COINGECKO_API_KEY missing; serving sample fixtures',
      })
    }
    effectiveDataMode = 'fixtures'
  }

  cachedEnv = { ...raw, effectiveDataMode }
  return cachedEnv
}

export function resetEnvForTest(): void {
  cachedEnv = null
}
