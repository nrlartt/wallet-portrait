import type { Metadata } from 'next'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { getFreshCache } from '@/src/server/cache'
import { getEnv } from '@/src/server/env'
import { buildStory } from '@/src/story/buildStory'
import { formatAddressShort } from '@/src/story/format'
import type { StoryJSON, WalletData } from '@/src/story/types'
import { WalletFilmClient } from '@/src/ui/WalletFilmClient'

export const dynamic = 'force-dynamic'

const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ address: string }>
  searchParams: Promise<{ seal?: string }>
}): Promise<Metadata> {
  const { address } = await params
  const { seal } = await searchParams
  const short = formatAddressShort(address)
  const ogUrl = seal
    ? `/api/og/${address}?seal=${encodeURIComponent(seal)}`
    : `/api/og/${address}`
  return {
    title: `Wallet Portrait \u00B7 ${short}`,
    description: `112-second on-chain film for Solana wallet ${short}.`,
    openGraph: {
      title: `Wallet Portrait \u00B7 ${short}`,
      description: `112-second on-chain film for Solana wallet ${short}.`,
      images: [{ url: ogUrl, width: 1200, height: 630 }],
    },
    twitter: {
      card: 'summary_large_image',
      title: `Wallet Portrait \u00B7 ${short}`,
      description: `112-second on-chain film for Solana wallet ${short}.`,
      images: [ogUrl],
    },
  }
}

async function resolveCachedOrFixture(address: string): Promise<StoryJSON | null> {
  if (!BASE58_RE.test(address)) return null
  const env = getEnv()

  if (env.effectiveDataMode === 'fixtures') {
    const dir = path.join(process.cwd(), 'fixtures')
    for (const file of ['wallet-degen.json', 'wallet-whale.json', 'wallet-empty.json']) {
      try {
        const parsed = JSON.parse(await readFile(path.join(dir, file), 'utf8')) as WalletData
        if (parsed.address === address) {
          return buildStory(
            { ...parsed, sources: { ...parsed.sources, plan: 'fixtures' } },
            { now: parsed.fetchedAt },
          )
        }
      } catch {
        // continue
      }
    }
    // No key and no matching capture: still play a film, and say it is sample data.
    try {
      const parsed = JSON.parse(await readFile(path.join(dir, 'wallet-degen.json'), 'utf8')) as WalletData
      const story = buildStory(
        { ...parsed, sources: { ...parsed.sources, plan: 'fixtures' } },
        { now: parsed.fetchedAt },
      )
      story.meta.warnings = [
        ...story.meta.warnings,
        'Sample data: no live CoinGecko key for this address, so the recorded degen wallet is shown.',
      ]
      return story
    } catch {
      return null
    }
  }

  const cached = await getFreshCache<{ story: StoryJSON; wallet: WalletData }>(`story:v1:${address}`)
  return cached?.data.story ?? null
}

export default async function WalletFilmPage({
  params,
}: {
  params: Promise<{ address: string }>
}) {
  const { address } = await params
  const initialStory = await resolveCachedOrFixture(address)
  return <WalletFilmClient address={address} initialStory={initialStory} />
}
