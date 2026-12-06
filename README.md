# Montra Radar

An independent, mobile-friendly intelligence dashboard for the Montra ecosystem.

## Current state

This first commit is a polished, interactive frontend preview. The token rows, metrics, historical rankings, points and activity feed are **illustrative sample data**. They are clearly marked in the UI and must not be presented as live Montra data.

## Run locally

No build step is required.

- Open `index.html` directly in a browser, or
- Run a static server from the project root, for example `npx serve .`.

## Deploy

Import this repository into Vercel. It is a static site and requires no build command; the output is the repository root.

## Data integration plan

The official Montra documentation describes a public read API at `https://api.montraxyz.com`, with token, price, chart, trade, holder and platform-statistics data, plus an SSE live-trade stream. Exact route paths and response shapes must be verified against the live documentation before integration.

- Market discovery and token details: pending route/schema verification.
- Live trades: pending SSE route verification and reconnect/backoff handling.
- Historical weekly Top 10: requires stored snapshots; do not fabricate prior weeks.
- Points leaderboard and wallet lookup: requires an official, public and permitted source; not assumed to be available from the market API.
- Early discoverer rankings: requires historical indexed swaps, timestamps, clear scoring rules and anti-sybil caveats.

## Data integrity rules

1. Never label sample data as live.
2. Show source and last-updated time for every live dataset.
3. Preserve historical snapshots with collection timestamps.
4. Treat missing data as unavailable, not zero.
5. Respect API rate limits and use exponential backoff on HTTP 429.
6. Do not infer points or wallet identities from unrelated market activity.

## Design

Midnight-blue surfaces, electric blue/cyan/violet/magenta/lime accents, Space Grotesk display typography, DM Mono technical labels, responsive cards and reduced-motion support.

## Official references

- Montra: https://montra.exchange/
- Public API documentation: https://montra.exchange/docs/api/
- Builder documentation: https://montra.exchange/docs/build/

Not affiliated with Montra.