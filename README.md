# Montra Radar

An independent, mobile-friendly intelligence dashboard for the Montra ecosystem.

## Current implementation

- Vibrant, responsive dashboard UI.
- Public market API adapter targeting the current official API host.
- Token discovery and stats refresh independently with bounded retries, `Retry-After` support, and separate persistent last-good snapshots.
- SSE trade stream reconnects with backoff; after repeated failures the feed switches to explicitly labelled market-snapshot polling (not fabricated individual trades).
- Market, stats, wallet, and feed states distinguish live, stale, partial, and unavailable data.
- Official points-checker link; no fabricated points scores.
- Weekly market Top 10 snapshots are captured automatically by GitHub Actions and committed as dated JSON; the first capture begins the archive.
- X Pulse scans public Montra/Elysium discussion hourly through the no-key FxTwitter (FxEmbed) public JSON API; results are stored on a separate data branch and displayed with post attribution and timestamps. The upstream search surface is unofficial and can be unavailable or incomplete. Early-discoverer rankings remain in preview until timestamped on-chain trade history is indexed.

## Data integrity

- Never label sample data as live.
- The current official API docs identify `https://api.montraxyz.com` as the base URL, no-key read access, and SSE live trades.
- A community API reference lists detailed route shapes but names a different host, `https://api.montramarkets.xyz`. The app tests route compatibility against the current official host; if it fails, it stays in preview mode.
- The documented market API does not expose the Season 2 points leaderboard. Points and wallet standing must not be inferred from trading data.
- Historical rankings require dated, persistent snapshots. Do not fabricate prior weeks.
- Show source and last-updated time; missing data is unavailable, not zero.
- Respect 429 rate limits and back off.

## Run locally

Open `index.html` directly or run `npx serve .`.

## Official references

- https://montra.exchange/
- https://montra.exchange/airdrop/
- https://montra.exchange/docs/api/
- https://montra.exchange/docs/build/

Research and source notes: [DATA_SOURCES.md](DATA_SOURCES.md)

Not affiliated with Montra.


## Personal X recap cards

X Pulse includes an optional personal recap generator for public X usernames. It uses the xfetch profile workflow to retrieve a profile and its recent-post sample, then renders shareable PNG cards in the browser. The first version is deliberately sample-scoped (up to 20 recent posts); it does not claim to represent an account's complete history.

To enable the feature in production:

1. Add `XFETCH_API_KEY` as a server-side Environment Variable in Vercel (Production, and Preview if desired).
2. Redeploy the project.
3. Never put the key in browser JavaScript, a public JSON file, or Git.

The `/api/xfetch` proxy keeps the key server-side, validates usernames, applies a best-effort per-IP request limit, and allows Vercel edge caching for 15 minutes to reduce repeated provider charges. A visitor's first uncached lookup consumes the project's xfetch credits. The UI reports the provider's charged-credit metadata when available. If the provider is unavailable or returns an unexpected response shape, no recap is generated.

The recap displays sample counts, sample engagement, sample top post, UTC posting rhythm, common words/hashtags and a playful text-pattern archetype. These are not full-history analytics or personality assessments.
