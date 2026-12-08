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


## Montra Post Studio

- AI-assisted, editable Montra and Elysium post drafts; no automatic publishing.
- One draft per generation, with short, medium, and long length controls and selectable post styles/voice.
- Four generations per rolling hour are enforced in the browser for the MVP. This is not account-level identity; clearing browser storage or switching devices can reset the local counter. The API also applies a best-effort per-IP safety limit.
- Optional latest market context is fetched from the allowlisted Montra public API. If it is unavailable, the draft is generated without live market claims and the UI labels that limitation.
- Configure the Vercel environment variable `GEMINI_API_KEY` with a Google AI Studio Gemini API key to enable generation. The server uses the Gemini Interactions API with `gemini-3.5-flash-lite`; the key is used only by the serverless API route and is never sent to the browser. Without it, Post Studio reports that setup is required.
