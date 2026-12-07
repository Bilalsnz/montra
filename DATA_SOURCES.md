# Montra Radar — data source and contribution research

Research status: updated 8 December 2026. The new airdrop domain was supplied in a mentor handoff; its ownership has not yet been independently confirmed against the verified @MontraXYZ X profile or announcement. Keep this distinction visible in internal research and do not ask users to connect a wallet based only on a copied link.

## Airdrop details reported in the mentor handoff

The reported current page is https://montramarkets.xyz/airdrop. The handoff says the programme describes a 25% MONTRA allocation across five parts, with the early-adopters' 5% allocation split between Season 1 and Season 2. Season 1 reportedly closed on 10 November 2026 at $MONTRA launch; Season 2 is described as the current post-launch activity period.

These details are represented in the Campaign Radar card, but the card's source status stays **SOURCE UNAVAILABLE** until the automated scanner successfully fetches the page and extracts its rules version. Do not treat the reported domain as verified official until it is confirmed from @MontraXYZ's own profile or an official announcement.

## Confirmed production API observation

On 8 December 2026, the production Radar proxy returned HTTP 200 for a GET request to its stats route and identified `api.montramarkets.xyz` as the actual upstream host in the response metadata. This confirms that the live API route used by the deployed Radar was responding; it does not independently establish website ownership.

The Vercel project did not have a `MONTRA_API_URL` environment variable at the time of inspection. The proxy now prefers `https://api.montramarkets.xyz` and retains `https://api.montraxyz.com` as a compatibility fallback. A validated `MONTRA_API_URL` override is supported for those two HTTPS origins only.

API documentation link supplied in the handoff: https://montramarkets.xyz/docs/api. Its page content and current route contract have not yet been independently fetched in this session.

## Data classification

| Feature | Source status | Product treatment |
|---|---|---|
| Token discovery, prices, market cap, 24h volume, holders | Production proxy response observed; route/schema compatibility continues to be tested | Show live only after a successful response |
| Live trade tape | SSE support is implemented; runtime connection status remains the source of truth | Show indexed trades only when stream connects |
| Platform totals | Official API data category confirmed; response fields being checked | Missing fields remain “—” |
| Season 2 points leaderboard | Reported on the linked airdrop page; not documented in market API, and domain ownership remains unverified | Link to the reported source; never infer points |
| Wallet points lookup | Mentor handoff reports address standing lookup on the airdrop page; no public API route documented in the market API reference | Direct users to the linked checker, while clearly treating its domain as unverified |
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
