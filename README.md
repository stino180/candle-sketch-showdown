# Candle Sketch Showdown

Build "Call It", a web game where players predict a crypto token's price by drawing it.

Stack: React + Vite + TypeScript + Tailwind + shadcn, Supabase for backend. Dark theme, bold and playful, mobile-first.

Pages:

1. Home / Round board: cards for SOL, JUP, BONK, WIF, PUMP and one "Long tail of the day" token. Each card shows logo, price, 1h % change, and a countdown to the next 5-minute round.

2. Play page (/play/:token): a chart of the last 60 minutes (line chart, y-axis in % change from the latest price). To the right of a vertical "now" line is an empty 5-minute drawing area. The player draws with mouse or finger; snap the stroke to 30 evenly spaced points (one per 10 s). Buttons: Clear, Lock in. After lock-in, show "Waiting for round to start" with a countdown, then animate the real price line over the player's line as new prices arrive.

3. Leaderboard page with Today / All time tabs (placeholder data for now).

Data: all CoinGecko calls go through a Supabase Edge Function named cg-proxy that reads COINGECKO_API_KEY from Supabase secrets. Never put the key in frontend code. Use CoinGecko onchain endpoints for Solana pools: minute OHLCV for the chart and simple token price for live prices. Cache responses for 30 seconds.

Add a small "Data by CoinGecko" attribution with a link under every chart and price.

Create Supabase tables: rounds, round_prices, entries, daily_token (columns in the spec below). Do not build scoring or wallet connection yet.

[paste the Tables list from the plan here]

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/b32de7df-3582-4b11-a524-cb3862453a43).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
