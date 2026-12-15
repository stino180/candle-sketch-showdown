# Chartist

**Draw where a Solana token goes in the next 5 minutes. Then the market paints the real line over yours.**

(Formerly Call It; the repo name stayed.)

Live: https://stino180-candle-sketch-showdown.we93ff.workers.dev
Track: Consumer · Long Tail hackathon (CoinGecko API × Superteam)

![Play page](docs/screenshots/play.jpg)

## How it plays

1. Pick a token from the board (SOL, JUP, BONK, WIF, PUMP).
2. The chart shows the last 60 minutes. To the right of the "now" line is an empty 5-minute area: draw your call with a mouse or finger.
3. Shape it: tap the line to add a point, drag a point to move it, double-tap or hold to remove it (2 to 12 points). Undo with Ctrl/Cmd+Z.
4. Lock in before the round starts. Rounds start every 5 minutes, on the clock.
5. The real price is drawn over your line as the round plays. You're scored when it ends.
6. **My works** lists your upcoming, live and finished calls. **Leaderboard** ranks today and all time.

### Scoring

You're scored on skill, not luck: how much closer your line stayed to the real price than a flat "nothing happens" line did. Later points count more than early ones. There's a small bonus for nailing where the price ends up, but only when the rest of your line is good too. Calmer tokens pay a difficulty multiplier (1× to 3×). Rounds where CoinGecko returned too few real prices are voided, not scored.

## How CoinGecko API is used

All CoinGecko calls run on the server (`src/lib/cg.server.ts`); the key never reaches the browser. Answers are cached for 30 seconds in the `cg_cache` table (5 seconds for round sampling).

| Endpoint | Used for |
| --- | --- |
| `/onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` | Board: token prices, 24h change, and each token's most liquid pool |
| `/onchain/networks/solana/pools/{pool}/ohlcv/minute` | The 60-minute chart and each token's volatility (sets the chart scale and difficulty) |
| `/onchain/networks/solana/pools/{pool}` | Live price from the token's trusted pool. Sampled every 10 seconds during a round; these samples are what scoring uses |
| `/onchain/simple/networks/solana/token_price/{address}` | Fallback price when the pool call fails |

A scheduled job (`/api/public/jobs/tick-rounds`, every minute) keeps sampling and closing rounds even when nobody is watching.

## How Solana is used

- Every token on the board is a Solana token, priced from its Solana DEX pool.
- **Onchain commit-reveal (devnet).** With Phantom or Solflare connected, "Lock in onchain" writes a Memo transaction on Solana devnet before the round starts: `callit:v1:<sha256 of your call + a secret salt>`. Nobody can read your line from the chain, but it's provably made before the round. When the round ends, the server reveals the salt and checks the hash, the signer and the block time (`src/lib/commit.ts`, `src/lib/commit.server.ts`). Each verified call links to Solana Explorer.
- **Devnet SOL stakes.** A connected player can stake 0.05 devnet SOL in the same transaction as the commit, paid to the game's treasury. When the round ends, the server checks each stake onchain and splits the pot by score, sending SOL back from the treasury (`src/lib/payout.server.ts`). A void round, a round no one won, or a lone staker gets a full refund. Payouts refuse to run unless the server's RPC is devnet (genesis hash check).
- Guests can play without a wallet; their calls are stored server-side only.

## Run it locally

Requirements: [Bun](https://bun.sh) (or Node 20+), a [Supabase](https://supabase.com) project, and a CoinGecko API key.

```bash
bun install
cp .env.example .env          # fill in the values
# In the Supabase SQL editor, run supabase/schema.sql once
bun run dev                   # http://localhost:5173 (or the port Vite prints)
bun run test                  # 87 unit tests: drawing, rounds, scoring, commits
```

### Environment

See `.env.example`. The committed `.env` holds only the Supabase URL and **publishable** key, which are meant to be public (browsers use them; table access is protected by row-level security). Every secret (`COINGECKO_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `LOVABLE_CRON_SECRET`) is set as a Cloudflare Worker secret and never committed.

## Deploy

Cloudflare Workers, built from this repo on every push: build command `bun run build`, deploy command `npx wrangler deploy`. Add the secrets above as **Secret** variables (plain-text variables are wiped on each deploy). Point a cron (cron-job.org works) at `POST /api/public/jobs/tick-rounds` every minute with `Authorization: Bearer <LOVABLE_CRON_SECRET>`.

## Stack

TanStack Start (React, server functions), Vite, TypeScript, Tailwind, Supabase (Postgres), @solana/web3.js, Cloudflare Workers. Charts are hand-drawn SVG.

Data by [CoinGecko API](https://www.coingecko.com/en/api).
