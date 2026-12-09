# Wallet Portrait

A 112-second film about a Solana wallet. Paste an address. The film is built from that wallet's CoinGecko on-chain holdings and Solana RPC activity: a paper report, a chart that stands up in the sunrise, a paper boat on the anchor holding, the long tail under the water, a gauge, a gear train, a signature grid, and a closing slide.

![Boat](docs/screenshots/film/boat.jpg)
![Tower](docs/screenshots/film/tower.jpg)
![Gauge](docs/screenshots/film/gauge.jpg)
![Signature](docs/screenshots/film/signature.jpg)

Side-by-side frames against the reference film are in [docs/compare](docs/compare).

## Run locally

Node.js 22 or newer, then:

```sh
pnpm install
cp .env.example .env
pnpm dev
```

Open the URL Next prints. With no `COINGECKO_API_KEY`, the server serves the recorded fixtures in `fixtures/` and labels that path as sample data. These three addresses play their own captures:

| Address | Fixture |
| --- | --- |
| `9PXS54A6NyZga5J8YLCVMpH31svs79a4Uw7qdxtbGpdV` | degen, about $5,682 |
| `3gd3dqgtJ4jWfBfLYTX67DALFetjc5iS72sCgRhCkW2u` | whale |
| `aouBJVSbz5Qma45vgiAQ8jS8S1hqzLgApphQPCBd6hu` | small book, two tokens |

Any other valid address in fixtures mode plays the degen capture and says so on screen. Set `COINGECKO_API_KEY` and `DATA_MODE=live` for a live wallet. See [.env.example](.env.example).

```sh
pnpm test
pnpm build
pnpm start
```

## How CoinGecko API is used

The server calls the CoinGecko on-chain API (Analyst/Pro or Demo, from `COINGECKO_PLAN`). Responses are cached. Missing numbers stay "unavailable". Spam, dust, and duplicate symbols are filtered before they reach the film. **Data by CoinGecko API**. On-chain market data provided by GeckoTerminal.

| Call | What it drives |
| --- | --- |
| `GET /onchain/wallets/{address}/balances` | Holdings, symbols, USD value, the anchor, the long tail |
| `GET /onchain/networks/solana/tokens/multi/{mints}` | Token metadata for the priced set |
| `GET /onchain/networks/solana/tokens/{mint}/info` | Names and extra fields for the top holdings |
| Pool OHLCV for the anchor and a few large holdings | The 30-day curve on the report and the tower |
| `GET /onchain/networks/solana/wallets/{address}/trades` | 30-day transaction cadence, gears, swarm |
| Wallet PnL | Realized and unrealized figures when the plan allows them |
| Simple token price | Prices when a balance row has no USD value |
| Top holders | Context for a holding, never shown as a fake zero |

## How Solana is used

The server checks that the address decodes to 32 bytes. It reads finalized signatures with `getSignaturesForAddress`, and falls back to `getTransaction` when the CoinGecko trade index is missing, so activity is not invented. Native balances can fall back to RPC when the indexer omits them. The optional seal writes the story hash in a Memo transaction from the browser on devnet or mainnet. No key is required to watch the film. Wallet connection is optional and never signs a message just to play.

## Film

Nine scenes, 112 seconds: report, tower, boat, surface, deep, gauge, gears, swarm, signature. Numbers on screen come from the story. The page counter is the scene's real figure, not a decoration. Pause, scrub, change 16:9 / 1:1 / 9:16, and export a PNG from the player.
