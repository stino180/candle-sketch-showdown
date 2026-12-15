<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- CoinGecko is reached only through the `cg-proxy` server functions (`src/lib/cg-proxy.functions.ts`, helpers in `src/lib/cg.server.ts`), which read `COINGECKO_API_KEY` on the server. Why: the key must never reach browser code; this stack does not use Supabase Edge Functions.
- CoinGecko answers are cached in the `cg_cache` table for 30 seconds, never in server memory. Why: server instances keep no state between requests.
- `cg-proxy` only serves tokens on the board (`FIXED_TOKENS` plus the latest `daily_token` row). Why: an open proxy would let anyone spend the key.
- Game writes use server functions with validated inputs and server-issued HttpOnly guest capabilities; no browser-supplied player IDs or prices. Why: guests can play without wallets while predictions remain private and price observations trusted.
- Round bookkeeping (current rounds, sigma5, price samples, gap fill, done/void) lives in `src/lib/round-engine.server.ts` and is idempotent; viewers call it every 10 seconds and the every-minute job calls `/api/public/jobs/tick-rounds`, which ticks three times 10 s apart (later passes `light`) so a round gets about 15 real samples with nobody watching (MIN_REAL_SAMPLES is 12) (guarded by `authenticateCronRequest`). Why: rounds must be sampled and closed even when nobody watches, and both callers may run at once.
- A round's p0 is always the stored `round_prices` row at `t_index` 0; `entries.base_price` is display only. Why: every entry in a round shares one baseline.
- Pure game rules live in `src/lib/stroke.ts`, `src/lib/rounds.ts` and `src/lib/score.ts` with tests of the same name in `src/test/`. Why: drawing snap and round timing must stay testable without a browser.
- Charts are hand-drawn SVG in `src/components/draw-chart.tsx`; times render only after mount (`useNow`). Why: the drawing area needs pointer input and server and browser clocks differ.
- Schema field transitions are additive, with database triggers synchronizing retained legacy fields; price samples use the canonical round/time-index uniqueness key. Why: stored rounds and existing callers must survive schema upgrades without losing data.
- Scores are computed only by `scoreEntry` in `src/lib/score.ts` and saved to `entries.score` by `finalizeRound` before the round is marked done; the play page reads the saved score and recomputes only the breakdown. Why: one scoring rule, and a failed save is retried by the next caller.
- `DrawChart` keeps an in-progress edit (draw or handle drag) in local state and hands the parent one full 30-point line per finished edit; the play page stores those in its undo history (`remember` in `src/lib/stroke.ts`). Why: one gesture is one undo step, and the page never sees half-drawn lines.
- The chart's y range comes from `drawRange(sigma5)` in `src/lib/stroke.ts` and only grows to fit the last hour of history, a locked call or the real price. Why: one shared % scale keeps the drawing area sized to the token's volatility, and a clipped history line reads as broken (gaps where it leaves the chart). Once a round is done the play page zooms to `zoomRange(peak of the real line)` by default (toggle "Show full scale"), only when that is under 75% of the normal range. Why: a quiet 5 minutes otherwise reads as a dead flat line.
- Guest display names live in the server-only `players` table keyed by the guest capability; names are created by the `ensure_player` database function and the board is aggregated by the `leaderboard` database function, both called only from `src/lib/players.server.ts`. Why: the capability is a secret, so player ids never reach the browser, and totals must not require loading every entry into server memory.
- Name rules (`cleanName`) and the UTC day boundary (`utcDayStart`) are pure in `src/lib/names.ts` with tests in `src/test/names.test.ts`. Why: the browser form and the server share one rule.
- Wallet players commit each call on Solana devnet before lock-in: one Memo transaction `callit:v1:<sha256 of commitMessage>` (`src/lib/commit.ts`, tested in `src/test/commit.test.ts`). The server re-hashes the call and checks signer, memo and block time against lock time (`src/lib/commit.server.ts`); pending commits are settled again in `finalizeRound` before scoring. The salt is returned only after the round is done. Why: the call is provably made before the round, by the wallet that claims it, without revealing it early.
- `src/lib/solana-wallet.ts` is browser-only and imported lazily from click handlers; `vite.config.ts` stubs it outside the client bundle and maps `buffer` to the npm package in the browser. Why: @solana/web3.js does not run in the Cloudflare worker, and needs Buffer in the browser.
- Visual world is a modern art gallery (tokens in `src/styles.css`): every page sits in a drawn gallery room (`.gallery-room` in `__root.tsx`: warm wall, three spotlights from a ceiling track, baseboard and oak floor, fixed behind the content; body has bottom padding for the floor). Home tokens hang as framed works (their last hour drawn in ink) with white placards (`wall-label`). Warm off-white walls, near-black type, square corners, hairline rules, no background texture. One signature colour, International Klein Blue (`--player`), for the player's call and hovers; the real price is black ink (`--real`), history is grey. Instrument Serif (weight 400, never bold) for headings and token symbols, Instrument Sans for text, IBM Plex Mono via `figure` for every price, percentage, countdown and score. Tokens are shown as museum wall labels (`wall-label`: hairline rule above, a short definition list); the chart hangs like a framed work (1px black frame, `shadow-pop`). No pills, eyebrow labels, glows, gradients or heavy weights. Why: the product is drawing, so it should feel like work on a gallery wall, not a generic crypto app. The name is Chartist; the onchain memo prefix stays `callit:v1` so older commits still verify.
- Wallet sign-in links a wallet to a player (`players.wallet`): the wallet signs `signInMessage` (bound to a hash of this browser's guest capability, valid 5 minutes; `src/lib/wallet-auth.ts`), the server checks it with WebCrypto Ed25519 (`wallet-auth.server.ts`) and `linkWallet` either claims the current guest or switches the browser's cookie to the wallet's existing player, moving guest calls along. Wallet players may rename any time; guests once. Why: names and history follow the wallet across devices, and a copied signature can't sign in anyone else.
- A call locked in as a guest can get its onchain commit later (`addProof` in `entries.server.ts`) until the round locks; it hashes the stored points, so the call itself can't change. Why: connecting a wallet after locking in shouldn't mean redrawing.
- Devnet stakes (`src/lib/stakes.ts`, tested in `src/test/stakes.test.ts`): a wallet call may carry `STAKE_LAMPORTS` to `TREASURY_ADDRESS` in its commit transaction; the stake counts only if the commit checks out and the transfer is in that transaction (`stakePaid`). `settlePayouts` (`src/lib/payout.server.ts`, run by tick-rounds) claims a `round_payouts` row before sending one transfer transaction per round, built and signed without web3.js (`solana-tx.ts`, `solana-sign.server.ts`) from the `TREASURY_SECRET_KEY` secret. Pots split by score; void rounds, solo stakers and rounds nobody won are refunded. Devnet only: never point this at mainnet. Why: real-money wagering is gambling, and the claim row stops two callers paying a round twice.
- The browser times rounds by the server's clock: `useNow` and `serverNow()` (`src/lib/clock.ts`) add an offset measured once per page load against `getServerTime`. Never use `Date.now()` in browser code for anything about rounds. Why: a device clock a minute slow aimed calls at rounds the server had already locked ("Lock-in just closed"), after the wallet had already sent the commit and stake.

