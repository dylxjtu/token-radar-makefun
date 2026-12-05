# Token Launch Radar — v2 build report

**Sealed DefiLlama snapshot: 2026-11-14.** The board ranks 198 of 758 scanned protocols and covers 40/40 house watchlist names. It adds 20 names above the $50M floor that are not on the house list and 138 below the floor. All 416 protocols that record a token are excluded from the board; 128 of them supply eligible peer ratios. The total modeled value is **$5,562,144,943**, up **13.8%** from the verified v1 baseline of $4,886,320,042.

## Model and audit trail

`lib/model.ts` derives the board from TVL, seven-day TVL change, listed date, chain count and tokenized peer records. The board keeps the v1 scope: no Gecko ID or symbol recorded, at least $5M TVL, and the existing exclusions for modeled token products. House watchlist membership is read directly from the snapshot; not every above-floor row is a house watchlist member.

`implied = max(1, round(TVL × shrunk multiple × G × M × I × R))`

- **Peer multiple.** Eligible peers record a token and have positive market cap and TVL. Let `P` be their overall median mcap/TVL (0.21380325885644053×), `n` the same-category peer count, and `w = n/(n+4)`. Bound the raw category median to `[P/8, P×8]` and use `clamp(P × (bounded/P)^w, 0.05, 3.00)`. With no local peers use `P`, subject to the same clamp. A log-space blend treats equal proportional moves above and below the prior symmetrically; the input bound prevents a single extreme ratio from running the score. The ordinary median already ignores extreme tails in the better-sampled categories; trimming both tails symmetrically before taking a median would leave it unchanged.
- **Growth `G`.** For seven-day TVL change `x` in percentage points, use `1 + 0.60x/(75+x)` for nonnegative moves or `1 + 0.32x/(30−x)` for negative ones. The response is monotone and saturates smoothly instead of flattening every move above +60%. Missing growth is neutral (1×).
- **Maturity `M` and interaction `I`.** Let `s = 1 − exp(−age_days/730.5)` and `M = 0.85 + 0.30s`. With a missing, invalid or future listed date, `s = 0` and `M = 1`. `I = 1 + 0.20 × max(G−1, 0) × s`: the same positive move gets a modest premium for an older listing. This is not evidence of sustained growth; the snapshot includes only one week of change.
- **Reach `R`.** Add 2% per distinct chain beyond the first, up to 10%.
- **Precision and evidence.** The multiple and four adjustments are fixed to 12 decimal places before multiplying and rounding to dollars. The five published inputs plus TVL reproduce the result exactly. Evidence A: ≥5 peers with both growth and tracked age; B: ≥2 peers with both, or ≥5 with one; C: otherwise. Grades are not probabilities and do not affect rank. There are 75 A, 54 B, 69 C; 2 rows lack growth and 7 lack tracked age.

### Multiples for every ranked category

| Category | Peers | Raw × | Bounded × | Local weight | Used × |
|---|---:|---:|---:|---:|---:|
| Lending | 15 | 0.132 | 0.132 | 78.9% | 0.146 |
| Dexs | 11 | 0.342 | 0.342 | 73.3% | 0.302 |
| RWA | 9 | 0.275 | 0.275 | 69.2% | 0.254 |
| Yield | 9 | 0.191 | 0.191 | 69.2% | 0.198 |
| Basis Trading | 7 | 0.654 | 0.654 | 63.6% | 0.436 |
| Cross Chain Bridge | 4 | 1.220 | 1.220 | 50.0% | 0.511 |
| Yield Aggregator | 4 | 0.151 | 0.151 | 50.0% | 0.180 |
| CDP | 3 | 0.169 | 0.169 | 42.9% | 0.193 |
| Indexes | 3 | 0.148 | 0.148 | 42.9% | 0.182 |
| Derivatives | 2 | 2.162 | 1.710 | 33.3% | 0.428 |
| Onchain Capital Allocator | 2 | 0.012 | 0.027 | 33.3% | 0.107 |
| Payments | 2 | 0.181 | 0.181 | 33.3% | 0.202 |
| Restaking | 2 | 0.025 | 0.027 | 33.3% | 0.107 |
| Staking Pool | 2 | 0.002 | 0.027 | 33.3% | 0.107 |
| Chain | 1 | 3.026 | 1.710 | 20.0% | 0.324 |
| Dual-Token Stablecoin | 1 | 0.032 | 0.032 | 20.0% | 0.146 |
| Leveraged Farming | 1 | 0.172 | 0.172 | 20.0% | 0.205 |
| Liquidity Manager | 1 | 0.015 | 0.027 | 20.0% | 0.141 |
| Prediction Market | 1 | 400.204 | 1.710 | 20.0% | 0.324 |
| Risk Curators | 1 | 2.975 | 1.710 | 20.0% | 0.324 |
| Anchor BTC | 0 | — | — | 0.0% | 0.214 |
| CDP Manager | 0 | — | — | 0.0% | 0.214 |
| CeDeFi | 0 | — | — | 0.0% | 0.214 |
| Collateral Markets | 0 | — | — | 0.0% | 0.214 |
| Crypto Card Issuer | 0 | — | — | 0.0% | 0.214 |
| Decentralized BTC | 0 | — | — | 0.0% | 0.214 |
| Farm | 0 | — | — | 0.0% | 0.214 |
| Governance Incentives | 0 | — | — | 0.0% | 0.214 |
| Insurance | 0 | — | — | 0.0% | 0.214 |
| Interest Rate Derivatives | 0 | — | — | 0.0% | 0.214 |
| OTC Marketplace | 0 | — | — | 0.0% | 0.214 |
| Stablecoin Wrapper | 0 | — | — | 0.0% | 0.214 |
| Uncollateralized Lending | 0 | — | — | 0.0% | 0.214 |

Derivatives moves from the v1 fallback of 0.214× to 0.428×; Onchain Capital Allocator moves to 0.107×, so Veda falls from #4 to #5. Risk Curators gets 0.324×, not the 2.975× raw singleton. The top three remain the same, sum to 45.0% of the board's implied value, and are all flagged C. The highest used multiple on the board is 0.511× (Cross Chain Bridge), outside the top 15. The largest 7-day gain (+4,448.5% for Shift DeFi) has a 1.59005× base growth factor and ranks #54, not near the top. Those are limits on outlier leverage, not evidence the valuations are market forecasts.

### Top 15 (factors rounded for display)

| # | Protocol | Category | TVL ($M) | Multiple | G | M | I | R | Implied ($) | Grade |
|---:|---|---|---:|---:|---:|---:|---:|---:|---:|:---:|
| 1 | Steakhouse Financial | Risk Curators | 2753.98 | 0.32407 | 0.97820 | 1.00734 | 1.00000 | 1.10000 | 967,361,636 | C |
| 2 | Sentora Curator | Risk Curators | 2757.59 | 0.32407 | 1.01836 | 0.97815 | 1.00157 | 1.06000 | 945,046,555 | C |
| 3 | Gauntlet | Risk Curators | 1577.69 | 0.32407 | 1.04200 | 1.00734 | 1.00441 | 1.10000 | 592,923,029 | C |
| 4 | USDD | CDP | 1055.79 | 0.19316 | 0.97263 | 1.02002 | 1.00000 | 1.04000 | 210,418,723 | B |
| 5 | Veda | Onchain Capital Allocator | 1563.42 | 0.10690 | 0.93072 | 1.02370 | 1.00000 | 1.10000 | 175,164,058 | B |
| 6 | Nonce Capital | Risk Curators | 513.78 | 0.32407 | 0.92158 | 0.86792 | 1.00000 | 1.02000 | 135,840,382 | C |
| 7 | Polymarket International | Prediction Market | 320.19 | 0.32407 | 0.98886 | 1.12600 | 1.00000 | 1.00000 | 115,536,413 | C |
| 8 | BitFi Basis | Basis Trading | 214.93 | 0.43570 | 0.91845 | 1.02474 | 1.00000 | 1.10000 | 96,950,876 | A |
| 9 | RockawayX | Risk Curators | 292.51 | 0.32407 | 0.97497 | 0.93193 | 1.00000 | 1.10000 | 94,740,069 | C |
| 10 | Bittensor dTAO | Dexs | 376.03 | 0.30201 | 0.94259 | 0.87214 | 1.00000 | 1.00000 | 93,358,320 | A |
| 11 | OnRe | RWA | 308.88 | 0.25436 | 1.00086 | 0.99619 | 1.00008 | 1.00000 | 78,343,116 | A |
| 12 | Hyperithm | Risk Curators | 221.64 | 0.32407 | 0.95927 | 1.00734 | 1.00000 | 1.10000 | 76,346,469 | C |
| 13 | K3 Capital | Risk Curators | 207.71 | 0.32407 | 0.92677 | 1.00734 | 1.00000 | 1.10000 | 69,124,826 | C |
| 14 | OpenTrade | RWA | 241.50 | 0.25436 | 0.98339 | 1.03618 | 1.00000 | 1.04000 | 65,098,868 | A |
| 15 | Upshift | Onchain Capital Allocator | 499.08 | 0.10690 | 1.05986 | 1.03650 | 1.00744 | 1.10000 | 64,951,073 | B |

## Farm schedules

`lib/farm.ts` builds eight ordered steps per row: verify terms, pilot, inspect receipts, optionally add, monitor, decide whether to continue, exit, and check possible exclusions. Protocol category determines the action and exit flow; actual snapshot chains determine which route to verify and the chain-tier gas band. Watchlist plans have an eight-week horizon ($250–$750 or $500–$1,000 working capital); off-watchlist above-floor plans run ten weeks ($100–$300); below-floor finds are cheaper, longer and marked more uncertain (12 weeks, $50–$150). The gas envelope assumes 4–6 transactions: $0.05–$1.50/tx on the modeled low-fee tier, $0.25–$8/tx on the wide band, and $2–$15/tx on Ethereum/Bitcoin. These are schedule and budget assumptions, not snapshot quotes; product fees, slippage and extra routes are excluded.

“Records no token on DefiLlama” does not mean no token exists. Plans do not assert support for specific contracts or claim that any points program exists. Official terms govern eligibility, and no launch, airdrop or eligibility is promised. Capital is at risk.

## Dashboard and verification

The first screen puts headline stats, board-wide movers, category chips, all controls and eight full ranked rows above the fold. Relative bars use the global #1 denominator even when filtered. Detail uses a common ×1 baseline for the adjustments, an expandable exact calculation, three TVL-nearest eligible peers (same category first, clearly labeled context-only fill if needed), and an interactive checklist. Methodology and Already launched remain separate sections. The latter shows the 24 largest eligible tokenized peers; the detail view searches all 128. Hash links preserve protocol and filters and still accept the old `sort=value` key.

| Real Chromium capture | Content | Dimensions | Bytes |
|---|---|---|---:|
| `01-board.png` | Default board with headline stats, movers and evidence | 1440×1000 | 201,718 |
| `02-detail.png` | BitFi Basis, all eight checklist steps, all three peers | 1440×1000 | 254,892 |
| `03-filtered.png` | Dexs / 7-day growth; 21 rows, Manifest Trade first (+73.7%) | 1440×1000 | 187,759 |

- Local gate and independent model replay: **ALL CHECKS PASS**. Exact score and input checks for all 198 rows; 1,584 farm steps, 170–316 characters; 198 distinct implied values, no tokenized rows. `board.json`: 501,234 bytes.
- Browser: asserted all rendered ranks, category and grade, growth sort, search, chain, watchlist, details, deep links, checklist, keyboard and mobile layout. Zero console/page errors and zero network requests. Visually inspected the three captures.
- Dashboard source: 36,286 bytes, three files, no network URL strings. Dossier: **897,150 bytes**, byte-identical against `buildDossier`; vendor source unchanged.
- Two clean Node 22.23.5 builds match byte for byte for `board.json`, `data.js` and `dossier.json`; Node 24.22.1 and final `out/` match too. One timed Node 22 build completed in 4.113 seconds. An initial staging attempt timed out; runtime integrity was checked on the successful retry.

From `entry-v2/`, with the existing sibling browser tooling installed:

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
node shots.mjs
MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
node validate.mjs out
```
