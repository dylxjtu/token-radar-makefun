// Offline budgeting assumptions, not quotes or verified eligibility rules.
import type { BoardRow, Protocol } from './model.ts';

type Tier = BoardRow['tier'];
const budgets = {
  early: { pilot: [25, 50], add: [25, 100], minutes: '15–25', weeks: 12, review: 8 },
  mid: { pilot: [50, 100], add: [50, 200], minutes: '20–30', weeks: 10, review: 7 },
  large: { pilot: [100, 250], add: [150, 500], minutes: '25–40', weeks: 8, review: 6 },
  largest: { pilot: [200, 400], add: [300, 600], minutes: '30–45', weeks: 8, review: 6 },
} as const;

function gasTier(chain: string) {
  if (chain === 'Ethereum' || chain === 'Bitcoin') return { label: 'mainnet', lo: 2, hi: 15, order: 2 };
  if (/^(Arbitrum|Base|Optimism|Polygon|Solana|Sui|Aptos|Avalanche|Bittensor|Starknet|Linea|Scroll|zkSync Era)$/.test(chain)) {
    return { label: 'low-fee tier', lo: 0.05, hi: 1.5, order: 0 };
  }
  return { label: 'wide fee band', lo: 0.25, hi: 8, order: 1 };
}

const range = (lo: number, hi: number) => `$${lo}–$${hi}`;

// These are conditional product actions, not claims about particular apps.
function usage(category: string): [pilot: string, check: string, add: string, exit: string, exclusions: string] {
  const c = category.toLowerCase();
  if (/prediction/.test(c)) return [
    'Take one position you already want exposure to, only where permitted',
    'Review resolution criteria, liquidity and maximum loss', 'add only if another real position fits your risk cap',
    'Close or settle the position and withdraw unused balance', 'self-matching, coordinated bets or fake volume',
  ];
  if (/dex|liquidity manager/.test(c)) return [
    'Make one swap you need, or pilot a supported pool position if using a liquidity manager',
    'Check fill, slippage and, for LP, time in range and divergence loss', 'make one useful swap or increase the supported position',
    'Remove any liquidity, withdraw proceeds and revoke unused approvals', 'wash trades, self-swaps or circular volume',
  ];
  if (/lending|cdp|collateral/.test(c)) return [
    'Supply one supported asset; on CDPs, test collateral and the close flow before considering any debt',
    'Check withdrawal liquidity, bad-debt disclosures and collateral requirements', 'increase the same supply or collateral without leveraging up',
    'Repay any debt first, then withdraw collateral or supplied assets', 'recursive leverage for volume, sybil wallets or one-shot deposits',
  ];
  if (/derivative|basis/.test(c)) return [
    'Test a listed market or packaged strategy only if you understand margin and settlement; avoid leverage for rewards',
    'Check funding, spread, fee tier and settlement or strategy unwind terms', 'add only if measured costs fit and downside stays inside budget',
    'Close exposure and withdraw collateral after settlement', 'wash volume, self-matching or loops made solely to inflate activity',
  ];
  if (/chain bridge/.test(c)) return [
    'Send one needed transfer to a documented destination and verify receipt before adding size',
    'Check both transaction receipts, net received and finality', 'repeat the verified route only for another transfer you need',
    'Claim pending funds and reconcile source and destination balances', 'circular bridging, sybil clusters or churn without a real transfer need',
  ];
  if (/rwa|index|insurance|marketplace/.test(c)) return [
    'Check access and redemption minimums; make one purchase or subscription you actually need if eligible',
    'Check issuer reporting and the next settlement or redemption window', 'add only if access and liquidity terms still fit',
    'Request redemption or close the position at the next valid window', 'access-rule violations, linked-account claims or manufactured volume',
  ];
  if (/staking|vault|yield|allocator|curator|farm|cedefi/.test(c)) return [
    'Try one documented vault, stake or curated market with an exit you understand',
    'Check share balance, net yield, withdrawal liquidity and the exit queue', 'add to the same position if exits still work; do not cycle deposits',
    'Start any unbonding, then redeem shares or withdraw the position', 'one-shot deposits, deposit/withdraw loops or linked-wallet farming',
  ];
  if (/stablecoin|payment|card|btc/.test(c)) return [
    'Use a documented transfer or mint/redeem flow you need; confirm net receipt and backing terms',
    'Check net received, redemption cost and any backing or settlement delay', 'repeat only for a real payment or redemption need',
    'Redeem or withdraw unused balance and reconcile the settled amount', 'self-payments, circular transfers or linked-wallet claims',
  ];
  return [
    'Identify a documented core action you need; skip if there is no verified public product',
    'Check the receipt, balance change and exit against published terms', 'reuse the action only where it serves a genuine need',
    'Close any position or withdraw unused balances', 'bulk wallets, fake referrals or repetition solely for eligibility',
  ];
}

export function farmPlan(p: Protocol, category: string, tier: Tier) {
  const s = tier === 'below floor' ? budgets.early : tier === 'above floor' ? budgets.mid : p.tvl_usd >= 500_000_000 ? budgets.largest : budgets.large;
  const routes = [...new Set(p.chains)].map(name => ({ name, ...gasTier(name) })).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  const route = routes[0];
  const gas = route ? range(route.lo, route.hi) : null;
  const cost = range(s.pilot[0] + s.add[0], s.pilot[1] + s.add[1]);
  const time = `${s.minutes} min/week · ${s.weeks} weeks`;
  const [pilot, check, add, exit, exclusions] = usage(category);
  const scope = tier === 'watchlist' ? 'house watchlist · established TVL tier' : tier === 'below floor' ? 'below-floor radar find · smaller test, longer observation, higher uncertainty' : 'above the TVL floor but not on the house list; check product affiliation';
  const destination = category === 'Cross Chain Bridge' ? routes[1] : undefined;
  const execution = route ? `on ${route.name}${destination ? ` → ${destination.name} only if documented` : ''}` : 'only after confirming a supported chain';
  const fees = route ? `${range(4 * route.lo, 6 * route.hi)} network gas on ${route.name}${destination ? ' (destination gas extra)' : ''}` : 'Gas unknown: no chain listed';
  const steps = [
    `Week 0 · Verify first: $0. ${p.name}: ${scope}. Check official app, chain support, eligibility and exit rules; reserve ${cost} max working capital. Snapshot chains: ${p.chains.slice(0, 5).join(', ') || 'none listed'}${p.chains.length > 5 ? ` (+${p.chains.length - 5} listed in detail)` : ''}.`,
    `Week 1 · Pilot: ${range(...s.pilot)} ${execution}. ${pilot}. ${route ? `Gas: ${gas}/tx (${route.label}); verify the wallet quote first.` : 'No fee band without a supported chain.'}`,
    `Weeks 2–3 · Check receipts: $0 new capital; ${s.minutes} min/week. ${check}. Keep the pilot only while product and exit behave as documented.`,
    `Week 4 · Optional add: ${range(...s.add)} new capital ${execution}; ${add}. Stay within ${cost} across both tranches. If pilot checks fail, add $0.`,
    `Weeks 5–${s.review} · Monitor: $0 new capital. In the official app and announcements, check any verified points, epoch or season terms; log transaction IDs and fees. If no program is documented, track usage only.`,
    `Week ${s.review} · Go/no-go: $0 new capital. Stop adding if fees exceed reserve, terms change, exits stall or use has no independent benefit. Budget ${fees} for 4–6 transactions, excluding product fees, slippage and extra routes.`,
    `By week ${s.weeks} · Exit: $0 new capital; ${gas ? `allow ${gas}/tx in gas` : 'confirm gas first'}. ${exit}. Start earlier if the published exit queue requires it. Record net cost and close unused approvals where supported.`,
    `Guardrails: $0 extra. Potential exclusions: ${exclusions}; official rules govern. ${p.name} records no token on DefiLlama; no launch, airdrop or eligibility is promised. Capital is at risk.`,
  ];
  return { steps, cost, time, fees };
}
