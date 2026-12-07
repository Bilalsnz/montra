# Early Discoverer — methodology and implementation plan

## Purpose

Identify Elysium wallets that repeatedly participate in Montra markets early, then evaluate whether those markets later reach independently defined milestones. This is an independent research ranking, not an official Montra or Elysium leaderboard, investment advice, or a prediction of future returns.

## Data sources and confidence

- Chain: Elysium, chain ID 99901.
- Primary market/index data: Montra's public read API at `https://api.montraxyz.com`, once each route is confirmed against the live host.
- Trade stream: Montra documents SSE trade events with token, pool, sender, buy/sell side, block, log index, transaction hash and millisecond timestamp.
- Per-token trade history and wallet trade/holding/launch routes are described in the community API reference hosted by Montra-XYZ. That reference uses the legacy `api.montramarkets.xyz` host, so Radar must runtime-verify compatibility with the current official API host before treating those routes as available.
- Official Elysium RPC: `https://rpc.montraxyz.com`, chain ID 99901. It is a restricted Montra RPC; use read calls only and do not treat it as a general-purpose write endpoint.

## Required raw trade record

Every stored trade should preserve:
- `chainId`
- `tokenAddress` and `poolId`
- `sender` (the indexer's trader attribution; not necessarily the transaction's `from`)
- `isBuy`
- `blockNumber`, `logIndex`, `transactionHash`
- `timestamp` in milliseconds
- `quoteAmount`, `tokenAmount`, `price`
- `sourceHost`, `fetchedAt`, `schemaVersion`

Stable deduplication key: lowercase transaction hash + log index. Preserve raw events so scoring can be recalculated later.

## Proposed scoring rules (version 1)

1. **Eligible first entry:** a wallet's first indexed buy of a token within 24 hours of that token's recorded `launchedAt`. Exclude sells and trades with missing sender, timestamp, token or stable event identity.
2. **Outcome:** a token qualifies only if it appears in a verified dated Montra Radar weekly market snapshot. A snapshot is evidence of that token's ranking at that capture time, not proof of price performance or future returns.
3. **Early-entry credit:** allocate one token-level credit to each eligible first-entry wallet. Multiple swaps by the same wallet in the same token/window do not multiply its credit.
4. **Repeatability:** rank by qualifying distinct tokens, not raw trade count. Publish total eligible token entries, qualifying token entries, hit rate and observation coverage alongside the score.
5. **Minimum sample:** do not show a ranked wallet until it has at least 3 eligible distinct token entries and the cohort contains at least 10 tokens with complete observation windows.
6. **Freshness:** never score a token until its full 7-day outcome window has elapsed and the corresponding archive observation exists.
7. **Ties:** order by qualifying distinct tokens, then hit rate, then earliest median entry time relative to launch. Publish the exact rule version and calculation timestamp.

The first version deliberately uses a simple, auditable weekly-ranking outcome. It does not claim to detect profitability, wallet ownership, insider status or causal skill.

## Known limitations

- Indexer history may be incomplete or corrected; record its health/head block where available.
- The API's `sender` is an indexer attribution and can identify a router/contract rather than the ultimate human or beneficial owner.
- One person may control many wallets; many people may share one router or custody address. No identity clustering or sybil conclusions are made.
- Weekly trending order is not the same as market-cap performance. The outcome label and snapshot ordering must remain explicit.
- Newly launched tokens need a full observation period. Recent entries remain pending, not misses.
- API availability, pagination caps and route compatibility must be tested before a public ranking is enabled.

## Build stages

- [x] Define a reproducible first-pass methodology and raw event schema.
- [x] Add strict, address-validated proxy allowlisting for wallet holdings/trades/launches and token trade history routes.
- [ ] Verify these routes on the current official API host and inspect real response envelopes.
- [ ] Add scheduled, durable raw-trade collection with idempotent writes and pagination.
- [ ] Join token launch times, trade events and dated outcome snapshots.
- [ ] Add unit tests for first-buy selection, time windows, deduplication, minimum samples and scoring.
- [ ] Publish rankings only after completeness checks pass; otherwise keep the methodology/coverage preview visible.

## Integrity rule

No seeded wallets, fabricated histories, guessed launch times or synthetic performance. If source coverage is incomplete, the UI must say so and suppress the ranking.
