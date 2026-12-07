# Montra Radar — data source and contribution research

Research checked: 6 December 2026.

## What the official campaign says

The official [Montra Airdrop page](https://montramarkets.xyz/airdrop) describes five 5% allocations within a 25% airdrop. The Contributions allocation is described as going to **verified quality creator and builder referrals and social media engagement**, including exclusive X posts, retweets, YouTube videos, and other meaningful forms of content creation and distribution.

This means building a useful public tool is relevant supporting work, but the official wording does **not** promise that software development alone earns contribution rewards. We should distribute the tool with original explainers, demos, research and useful updates, and must not claim guaranteed eligibility or points.

The campaign page also says reviews are subject to change and may remove abuse, farming and misconduct. Do not spam, manufacture engagement, use fake accounts, or make unsupported claims.

## Confirmed public data surfaces

The Montra API documentation is now linked at `https://montramarkets.xyz/docs/api`. On 8 Dec 2026, the production Radar proxy returned HTTP 200 and reported `api.montramarkets.xyz` as its upstream host. This confirms the live market API path used by Radar, not the ownership of the website domain.
- Base URL: `https://api.montraxyz.com`
- Public read endpoints require no key and allow browser reads.
- The indexed data layer includes tokens, prices, charts, trades, holders and platform totals.
- Live trades are delivered over Server-Sent Events (SSE).
- Respect HTTP 429 and back off.

Official docs: https://montramarkets.xyz/docs/api

## Important documentation discrepancy

The Montra-XYZ community docs repository's API reference lists detailed routes such as:
- `GET /api/tokens?sort=trending&limit=50`
- `GET /api/stats`
- `GET /api/tokens/{token}/trades`
- `GET /api/stream`
- `GET /api/wallets/{wallet}/holdings`, `/launches`, `/trades`

However, that reference names a different base host (`https://api.montramarkets.xyz`). Earlier documentation identified `https://api.montraxyz.com`; Radar retains it as a compatibility fallback. Do not silently treat the old host and current host as interchangeable. The app currently tests the current official host using the documented route conventions and validates the returned payload before displaying it as live. If the route or schema does not match, it remains in clearly labelled preview mode.

Detailed community API reference: https://github.com/Montra-XYZ/montra-docs-hub/blob/main/docs/for-builders/api.md

## Data classification

| Feature | Source status | Product treatment |
|---|---|---|
| Token discovery, prices, market cap, 24h volume, holders | Official API data categories confirmed; route/schema compatibility being tested | Show live only after a successful response |
| Live trade tape | Official SSE support confirmed; route compatibility being tested | Show indexed trades only when stream connects |
| Platform totals | Official API data category confirmed; response fields being checked | Missing fields remain “—” |
| Season 2 points leaderboard | Visible on official airdrop page; not documented in market API | Link to official source; never infer points |
| Wallet points lookup | Official airdrop page supports address standing lookup; no public API route documented in the market API reference | Direct users to official checker |
| Historical weekly Top 10 | Campaign has a Top 10 allocation; no verified public historical endpoint identified | Do not invent old weeks; add snapshots only from verified source |
| Early Discoverer ranking | Can be derived from timestamped indexed swaps and token outcomes, but needs durable historical collection and disclosed methodology | Not yet published as a ranking |
| Daily Radar | Can use verified live SSE trades plus verified market changes | Label event source and timestamp |

## Early Discoverer methodology — proposed, not official

1. Index actual buy-side trades with token, wallet, block, timestamp and transaction hash.
2. Define a transparent observation window relative to launch (for example, first 1h / 6h / 24h).
3. Define the outcome milestone independently (for example, inclusion in an officially observed weekly Top 10 snapshot).
4. Rank wallets by repeat early participation across multiple tokens, with minimum sample size and clear exclusions.
5. Publish raw methodology and caveats. This is an analytics heuristic, not an official Montra ranking, and wallet clustering / sybil attribution cannot be assumed.

## Next engineering requirements

- Confirm current API host + route compatibility from the live deployment.
- Add persistent server-side storage before claiming a cross-user historical archive.
- Capture dated weekly Top 10 snapshots only from verified official data.
- Find an official points/standing endpoint or keep points data linked to the official checker.
- Record source URL, collection timestamp and schema version for each dataset.
