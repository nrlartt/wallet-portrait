import { COINGECKO_API_URL, GECKOTERMINAL_URL } from '@/src/config/constants'
import { LandingForm } from '@/src/ui/LandingForm'

const FEATURE_TILES = [
  {
    title: 'The long tail, finally visible',
    body: 'Not just your top 5 coins. Every token above and below $1,000 liquidity is measured, named, and placed in the water.',
  },
  {
    title: 'Every number is real',
    body: 'Spam and zero-liquidity traps are filtered transparently. Missing metrics show unavailable instead of fake zeroes.',
  },
  {
    title: 'Sealed on Solana',
    body: 'Finish the film and etch its canonical SHA-256 story hash into a Solana Memo transaction directly from your browser.',
  },
]

export default function HomePage() {
  return (
    <main className="min-h-screen bg-[#0A0A0A] text-[#F5F5F5]">
      <div className="mx-auto flex min-h-screen max-w-6xl flex-col justify-between px-6 py-10 md:px-10 md:py-14">
        <header className="flex items-center justify-between text-xs text-[#C7C7C7]">
          <span className="font-mono tracking-wide text-white">WALLET PORTRAIT</span>
          <span>Solana &middot; 112-second film</span>
        </header>

        <section className="my-12 grid items-center gap-12 lg:grid-cols-[1.15fr_0.85fr]">
          <div>
            <h1
              className="tracking-[-0.01em] text-[#F5F5F5]"
              style={{
                fontFamily: 'var(--font-serif)',
                fontSize: 'clamp(52px, 5.4vw, 88px)',
                lineHeight: 1.0,
              }}
            >
              Your wallet, as a film.
            </h1>
            <p className="mt-5 max-w-xl text-lg text-[#C7C7C7] md:text-xl" style={{ lineHeight: 1.5 }}>
              Paste any Solana address. Get a 112-second film about what you hold, what you forgot,
              and how you trade, made from real on-chain data.
            </p>

            <div className="mt-8">
              <LandingForm />
            </div>
          </div>

          {/* Lightweight static/SVG hero preview frame (zero Three.js on landing per §14.3) */}
          <div className="relative aspect-video overflow-hidden rounded-2xl border border-white/15 bg-white p-6 text-[#111111] shadow-2xl">
            <div className="flex items-center justify-between text-xs text-[#595959]">
              <span>Wallet Portrait &middot; 9 chapters</span>
              <span className="font-mono">01 / 09</span>
            </div>
            <div className="mt-8 flex flex-col justify-center">
              <div
                className="inline-block w-fit border border-[#2B66FA] px-3 py-2"
                style={{ fontFamily: 'var(--font-serif)', fontSize: 'clamp(28px, 3vw, 44px)', lineHeight: 1.05 }}
              >
                This slide is{' '}
                <span className="relative inline-block">
                  boring.
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 140 16"
                    className="absolute -bottom-1.5 left-0 h-3 w-full"
                  >
                    <path
                      d="M3 10 Q 70 4 137 11"
                      fill="none"
                      stroke="#E5484D"
                      strokeWidth="4"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
              </div>
              <p className="mt-4 text-xs text-[#595959]">
                112 seconds &middot; 16:9 / 1:1 / 9:16 &middot; Export PNG or MP4
              </p>
            </div>
            <div className="absolute bottom-4 right-5 text-right font-mono text-sm font-semibold text-[#111111]">
              5,000
              <div className="font-sans text-[10px] font-medium uppercase tracking-wider text-[#595959]">
                signatures read
              </div>
            </div>
          </div>
        </section>

        {/* Three feature tiles */}
        <section className="grid gap-5 border-t border-white/10 pt-8 md:grid-cols-3">
          {FEATURE_TILES.map(tile => (
            <div
              key={tile.title}
              className="rounded-xl border border-white/10 bg-[#121215] p-5"
            >
              <h2 className="text-base font-semibold text-white">{tile.title}</h2>
              <p className="mt-2 text-sm text-[#C7C7C7]" style={{ lineHeight: 1.55 }}>
                {tile.body}
              </p>
            </div>
          ))}
        </section>

        <footer className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-6 text-xs text-[#C7C7C7]/80">
          <span>
            On-chain data provided by{' '}
            <a
              href={GECKOTERMINAL_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:text-white"
            >
              GeckoTerminal
            </a>{' '}
            &middot; Price data by{' '}
            <a
              href={COINGECKO_API_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:text-white"
            >
              CoinGecko
            </a>
          </span>
          <span>
            Built for the Long Tail hackathon &middot;{' '}
            <a
              href="https://github.com"
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:text-white"
            >
              GitHub
            </a>
          </span>
        </footer>
      </div>
    </main>
  )
}
