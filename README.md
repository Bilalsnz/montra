# Montra Radar

An independent, mobile-friendly intelligence dashboard for the Montra ecosystem.

## Current implementation

- Vibrant, responsive dashboard UI.
- Public market API adapter preferring the production-confirmed `api.montramarkets.xyz` host, with `api.montraxyz.com` as compatibility fallback.
- Token discovery and stats refresh independently with bounded retries, `Retry-After` support, and separate persistent last-good snapshots.
- SSE trade stream reconnects with backoff; after repeated failures the feed switches to explicitly labelled market-snapshot polling (not fabricated individual trades).
- Market, stats, wallet, and feed states distinguish live, stale, partial, and unavailable data.
- Montra points-checker link; no fabricated points scores. The replacement airdrop domain is pending independent ownership confirmation.
- Weekly market Top 10 snapshots are captured automatically by GitHub Actions and committed as dated JSON; the first capture begins the archive.
- X Pulse scans public Montra/Elysium discussion hourly through the no-key FxTwitter (FxEmbed) public JSON API; results are stored on a separate data branch and displayed with post attribution and timestamps. The upstream search surface is unofficial and can be unavailable or incomplete. Early-discoverer rankings remain in preview until timestamped on-chain trade history is indexed.

## Data integrity

- Never label sample data as live.
- The production Radar proxy returned HTTP 200 from `api.montramarkets.xyz` on 8 Dec 2026. The API adapter prefers this host and retains `api.montraxyz.com` as a compatibility fallback. `MONTRA_API_URL` may override the order only for these allowlisted HTTPS hosts.
- API route compatibility is validated from actual proxy responses; the host reported by the production proxy is recorded in its response metadata.
- The documented market API does not expose the Season 2 points leaderboard. Points and wallet standing must not be inferred from trading data.
- Historical rankings require dated, persistent snapshots. Do not fabricate prior weeks.
- Show source and last-updated time; missing data is unavailable, not zero.
- Respect 429 rate limits and back off.

## Run locally

Open `index.html` directly or run `npx serve .`.

## Project links (verify domain ownership)

- https://montramarkets.xyz/
- https://montramarkets.xyz/airdrop
- https://montramarkets.xyz/docs/api
- https://montramarkets.xyz/docs

Research and source notes: [DATA_SOURCES.md](DATA_SOURCES.md)

Not affiliated with Montra.


## The Daily Signal

- Replaces post drafting with a Gemini-powered recap of the previous UTC calendar day across Montra and Elysium.
- Uses the collected X Pulse snapshot, separating Montra official posts, community original posts, and replies. X Pulse is a partial public-data sample, not all of X; reply fallback is disclosed and never treated as community consensus.
- Daily market snapshots are collected shortly after 00:00 UTC and stored under `data/daily-market/YYYY-MM-DD.json`. Comparisons are made only when both dated snapshots exist and share comparable token identifiers/fields. Rolling 24h API metrics are not described as exact calendar-day totals.
- Historical daily market data starts collecting when the workflow first runs; earlier dates are not backfilled. The recap states when a baseline is unavailable.
- Formats: Full recap, Quick brief, X thread, and Market edition. Nothing is auto-published.
- Configure `GEMINI_API_KEY` in Vercel. The server uses the Gemini Interactions API with `gemini-3.5-flash-lite`; the key stays server-side. The endpoint has a best-effort per-IP daily limit.
