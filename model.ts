// Token launch radar model.
//
// Reads the sealed DefiLlama snapshot and derives, for every protocol that
// records no token, an implied launch value from the snapshot's own figures:
//
//   implied = TVL x category multiple x growth factor x maturity factor x reach factor
//
// The category multiple is the median market-cap/TVL ratio of the tokenized
// protocols in the same category inside this snapshot (overall median when a
// category has fewer than three tokenized peers), clamped to [0.05, 3.0].
// Growth uses the 7-day TVL change, maturity uses how long DefiLlama has
// tracked the protocol with no token recorded, and reach rewards multi-chain
// presence. Nothing is a hardcoded name list: every number below is computed
// from the snapshot at run time.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  tvl_usd: number;
  change_7d: number | null;
  category: string;
  chains: string[];
  age_days: number | null;
  multiple: number;
  multiple_source: string;
  growth_factor: number;
  maturity_factor: number;
  reach_factor: number;
  watchlist: boolean;
  category_rank: number;
  category_size: number;
  why: string;
  farm_cost: string;
  farm_time: string;
}

export interface MultipleRow {
  category: string;
  peers: number;
  median: number | null;
  used: number;
}

export interface PeerRow {
  slug: string;
  name: string;
  category: string;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
}

export interface RadarData {
  as_of: string;
  floor_usd: number;
  scanned: number;
  tokenized: number;
  tokenless: number;
  board_size: number;
  watchlist_size: number;
  watchlist_covered: number;
  total_implied_usd: number;
  overall_median: number;
  multiples: MultipleRow[];
  peers: PeerRow[];
  rows: BoardRow[];
}

const MIN_TVL = 5_000_000;
const MIN_PEERS = 3;
const MULTIPLE_MIN = 0.05;
const MULTIPLE_MAX = 3.0;

/** Categories that are products of an already-traded token, per the house rule. */
const PRODUCT_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Parse and lightly validate the sealed snapshot JSON. */
export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot: protocols and watchlist arrays are required');
  }
  return raw;
}

/** True when the snapshot records no token for this protocol. */
function recordsNoToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

/**
 * The house exclusion for wrapped, staked or bridged products of a token that
 * already trades: product categories, version-marked names, names carrying a
 * whole word wrapped/staked/staking, and exchange-prefixed names.
 */
function isTokenProduct(p: Protocol): boolean {
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return true;
  if (/\s(?:V\d|v\d|\d\.\d)/.test(p.name)) return true;
  if (/\b(?:wrapped|staked|staking)\b/i.test(p.name)) return true;
  return EXCHANGE_PREFIXES.some((prefix) => p.name.startsWith(prefix));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

/** Peer mcap/TVL multiples per category, derived from tokenized protocols. */
function categoryMultiples(protocols: Protocol[]): { table: MultipleRow[]; overall: number; byCategory: Map<string, MultipleRow> } {
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    all.push(ratio);
    const cat = p.category ?? 'Uncategorized';
    const list = ratiosByCategory.get(cat) ?? [];
    list.push(ratio);
    ratiosByCategory.set(cat, list);
  }
  const overall = clamp(median(all), MULTIPLE_MIN, MULTIPLE_MAX);
  const categories = new Set<string>();
  for (const p of protocols) categories.add(p.category ?? 'Uncategorized');
  const table: MultipleRow[] = [];
  const byCategory = new Map<string, MultipleRow>();
  const sortedCategories = [...categories].sort(
    (a, b) => (ratiosByCategory.get(b)?.length ?? 0) - (ratiosByCategory.get(a)?.length ?? 0) || a.localeCompare(b),
  );
  for (const cat of sortedCategories) {
    const ratios = ratiosByCategory.get(cat) ?? [];
    const med = ratios.length > 0 ? median(ratios) : null;
    const used = ratios.length >= MIN_PEERS && med !== null ? clamp(med, MULTIPLE_MIN, MULTIPLE_MAX) : overall;
    const row: MultipleRow = { category: cat, peers: ratios.length, median: med === null ? null : round3(med), used: round3(used) };
    table.push(row);
    byCategory.set(cat, row);
  }
  return { table, overall: round3(overall), byCategory };
}

/** 7-day growth factor: +20% on the week lifts value by a tenth. */
function growthFactor(change7d: number | null): number {
  if (change7d === null) return 1;
  return round3(1 + clamp(change7d, -30, 60) / 200);
}

/** Maturity factor: demand proven over years of tokenless operation. */
function maturityFactor(listedAt: string | null, asOf: string): { factor: number; ageDays: number | null } {
  if (listedAt === null) return { factor: 1, ageDays: null };
  const ageMs = Date.parse(asOf) - Date.parse(listedAt);
  if (!Number.isFinite(ageMs) || ageMs < 0) return { factor: 1, ageDays: null };
  const ageDays = Math.floor(ageMs / 86_400_000);
  const years = ageDays / 365.25;
  return { factor: round3(0.85 + 0.3 * (1 - Math.exp(-years / 2))), ageDays };
}

/** Reach factor: +2% per extra chain, capped at +10%. */
function reachFactor(chains: string[]): number {
  return round3(1 + 0.02 * Math.min(Math.max(chains.length - 1, 0), 5));
}

function money(usd: number): string {
  if (usd >= 1e9) return `$${(usd / 1e9).toFixed(2)}B`;
  if (usd >= 1e6) return `$${(usd / 1e6).toFixed(1)}M`;
  if (usd >= 1e3) return `$${(usd / 1e3).toFixed(0)}K`;
  return `$${usd}`;
}

/** Capital band and weekly effort scaled to the protocol's size. */
function farmScale(tvl: number): { capital: string; stake: string; minutes: string; horizon: string } {
  if (tvl >= 500_000_000) return { capital: '$1,000-$3,000', stake: '$500-$1,500', minutes: '30-45 minutes a week', horizon: '10-12 weeks' };
  if (tvl >= 100_000_000) return { capital: '$500-$1,500', stake: '$250-$750', minutes: '25-40 minutes a week', horizon: '8-12 weeks' };
  if (tvl >= 25_000_000) return { capital: '$250-$750', stake: '$100-$400', minutes: '20-30 minutes a week', horizon: '8-10 weeks' };
  return { capital: '$100-$300', stake: '$50-$150', minutes: '15-25 minutes a week', horizon: '6-10 weeks' };
}

/** Category playbooks: concrete actions, each with amount, cadence and purpose. */
function playbook(category: string, p: Protocol, s: ReturnType<typeof farmScale>): string[] {
  const chain = p.chains[0] ?? 'its main chain';
  const chain2 = p.chains[1] ?? chain;
  const cat = category.toLowerCase();
  if (cat.includes('dex') || cat.includes('swap')) {
    return [
      `Week 1: swap ${s.stake} across the two deepest pools on ${chain} in 3-5 trades; early swap history is the cheapest activity signal a DEX can record.`,
      `Add ${s.stake} of liquidity to a core pair and keep it in for the full ${s.horizon}; LP tenure usually counts more than LP size.`,
      `Swap once a week (${s.minutes} total) and route one trade a month through ${chain2} so the wallet reads as a multi-chain user, not a one-off.`,
      `If the DEX runs points, quests or a testnet, finish the weekly quests and keep the streak unbroken; streaks are hard to fake late.`,
      `Join governance or community votes when they open and leave one substantive comment; visible users are cheaper to reward than silent wallets.`,
    ];
  }
  if (cat.includes('lending') || cat.includes('cdp')) {
    return [
      `Week 1: supply ${s.stake} of a major asset on ${chain} and leave it supplied; a standing supply position is the base signal for a lender.`,
      `Borrow a small amount (under 40% loan-to-value) against it, hold 3-5 days, then repay; repeat the cycle monthly to show real borrower activity.`,
      `Add a second supplied asset or a position on ${chain2} within the first month so the account is not single-market.`,
      `Keep the position open through the full ${s.horizon} and top up after any liquidation-risk warning instead of withdrawing.`,
      `Follow the risk/governance forum and vote when proposals open; lenders reward wallets that stayed through a full market cycle.`,
    ];
  }
  if (cat.includes('yield') || cat.includes('vault') || cat.includes('allocator') || cat.includes('curator') || cat.includes('farming')) {
    return [
      `Week 1: deposit ${s.stake} into the flagship vault on ${chain} and enable auto-compounding if offered; vault tenure is the metric curators can see.`,
      `Leave the deposit untouched for at least 4 weeks, then add a second tranche; two deposits separated in time read as conviction, not farming.`,
      `Spread a smaller deposit to a second strategy or to ${chain2} so the wallet shows breadth across the product line.`,
      `Reinvest harvested rewards back into the vault monthly instead of withdrawing them; compounding wallets are the cheapest to keep.`,
      `Track epoch or season deadlines in the app and stay deposited across at least two of them (${s.horizon} total).`,
    ];
  }
  if (cat.includes('derivative') || cat.includes('perp') || cat.includes('options') || cat.includes('basis')) {
    return [
      `Week 1: deposit ${s.stake} of margin on ${chain} and place small maker limit orders near mid-price; maker volume is usually weighted above taker volume.`,
      `Trade 2-3 sessions a week with modest size, aiming for steady weekly volume rather than one large day; consistency is what volume tiers measure.`,
      `Hold at least one position overnight each week and avoid closing everything to zero; open-interest history separates traders from tourists.`,
      `If the venue runs a points season, reach the first volume tier early and defend it weekly (${s.minutes}).`,
      `Keep margin topped up through volatile weeks instead of withdrawing; surviving a drawdown is a strong loyalty signal.`,
    ];
  }
  if (cat.includes('restaking') || cat.includes('staking')) {
    return [
      `Week 1: stake ${s.stake} through the protocol on ${chain} and choose an operator with a long uptime record; operator choice is visible on-chain.`,
      `Delegate to a second operator or restake a second asset within the first month to show breadth.`,
      `Hold through at least two reward epochs (${s.horizon}); unstaking early resets most tenure-based scoring.`,
      `Claim and restake rewards monthly rather than selling them; compounding restakers are the cohort protocols design launches for.`,
      `Vote in operator or governance polls when they appear; governance participation is a cheap, durable signal.`,
    ];
  }
  if (cat.includes('bridge') || cat.includes('cross chain')) {
    return [
      `Week 1: bridge ${s.stake} from ${chain} to ${chain2} and back on a different day; two-way volume counts more than a single crossing.`,
      `Repeat a monthly round trip with varied amounts and at least three destination chains over ${s.horizon}.`,
      `Use the bridge's own interface, not an aggregator, so the volume is attributed to your wallet by the protocol itself.`,
      `Keep total bridged volume in the ${s.capital} range rather than one large transfer; repeat users are weighted above whales in most retroactive schemes.`,
      `Save transaction hashes and check the protocol's explorer page monthly to confirm your wallet's history is accumulating.`,
    ];
  }
  if (cat.includes('prediction')) {
    return [
      `Week 1: fund ${s.stake} and take small positions in 3-5 different markets on ${chain}; breadth across markets beats one large bet.`,
      `Trade weekly, including at least one position you hold to resolution; resolved positions prove you are a user, not a passer-by.`,
      `Provide liquidity in one active market for at least two weeks if the venue allows it; liquidity providers are a distinct reward cohort.`,
      `Keep a public profile or username claimed if the platform offers one, and stay active across ${s.horizon}.`,
      `Avoid wash-trading or self-matching; venues exclude manipulated volume from any reward calculation.`,
    ];
  }
  if (cat.includes('rwa')) {
    return [
      `Week 1: complete any KYC or allowlist step the protocol requires, then deposit ${s.stake} into its flagship product on ${chain}.`,
      `Hold the position through at least two distribution or reporting cycles (${s.horizon}); RWA rewards, if any, track holding duration.`,
      `Add a second product or a position on ${chain2} so the wallet is not single-asset.`,
      `Reinvest distributions instead of withdrawing them, and keep records of each cycle for your own accounting.`,
      `Follow issuer updates and vote in any holder consultations; RWA protocols reward identifiable long-term holders.`,
    ];
  }
  if (cat.includes('launchpad') || cat.includes('nft') || cat.includes('marketplace')) {
    return [
      `Week 1: connect a wallet on ${chain}, complete the profile or verification steps, and make one real transaction of ${s.stake}.`,
      `Take part in at least one sale, mint or listing cycle per month over ${s.horizon}; participation history is the asset being built.`,
      `Keep a small balance idle in the wallet between events so you can act in the first hour of new drops.`,
      `Avoid flipping everything immediately; holding one position to the end of a cycle marks you as a user rather than a bot.`,
      `Join the community channels and complete official quests when they run; quest streaks are cheap to keep and hard to backfill.`,
    ];
  }
  return [
    `Week 1: use the core product on ${chain} with ${s.stake} in a real transaction, not a test amount; first-use depth is the base signal.`,
    `Repeat the core action weekly (${s.minutes}) and vary amounts slightly so the history reads as genuine use.`,
    `Add a second product surface or a position on ${chain2} within the first month to show breadth.`,
    `Stay active across the full ${s.horizon} and through any points season or epoch boundary the protocol announces.`,
    `Join governance or community discussions and complete official quests when they run; visible, persistent users are the cheapest cohort to reward.`,
  ];
}

/** A full farm plan: playbook steps plus setup, budget and risk lines. */
function farmPlan(p: Protocol, category: string): { steps: string[]; cost: string; time: string } {
  const s = farmScale(p.tvl_usd);
  const chain = p.chains[0] ?? 'its main chain';
  const steps = [
    `Set up a dedicated wallet, fund it with ${s.capital} of working capital on ${chain}, and keep gas topped up; a clean wallet makes your activity easy to attribute.`,
    ...playbook(category, p, s),
    `Budget check: total working capital ${s.capital}, gas roughly $5-$30 across the plan depending on chain fees, ${s.minutes}, horizon ${s.horizon}.`,
    `Risk: ${p.name} records no token on DefiLlama today, and no launch or airdrop is promised; smart-contract and market risk apply, so never farm with funds you cannot afford to lock or lose.`,
  ];
  return { steps, cost: s.capital, time: `${s.minutes}, ${s.horizon}` };
}

/** One or two sentences on why this protocol ranks where it does. */
function whyLine(p: Protocol, category: string, categoryRank: number, categorySize: number, multiple: number, implied: number): string {
  const sizeWord = categoryRank === 1 ? `Largest tokenless ${category} protocol on the board` : `Tokenless ${category} protocol, #${categoryRank} of ${categorySize} in its category by TVL`;
  const growth = p.change_7d === null ? 'with no 7-day change reported' : `with TVL ${p.change_7d >= 0 ? 'up' : 'down'} ${Math.abs(p.change_7d).toFixed(1)}% on the week`;
  return `${sizeWord}: ${money(p.tvl_usd)} TVL ${growth}, valued at the ${multiple.toFixed(2)}x peer multiple for an implied ${money(implied)}.`;
}

/** Build the ranked board and every figure the dashboard shows. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const { table, overall, byCategory } = categoryMultiples(snapshot.protocols);
  const watchlist = new Set(snapshot.watchlist);

  const candidates = snapshot.protocols.filter(
    (p) => recordsNoToken(p) && p.tvl_usd >= MIN_TVL && !isTokenProduct(p),
  );

  const categorySizes = new Map<string, number>();
  for (const p of candidates) categorySizes.set(p.category ?? 'Uncategorized', (categorySizes.get(p.category ?? 'Uncategorized') ?? 0) + 1);
  const categoryRanks = new Map<string, number>();
  const byTvl = [...candidates].sort((a, b) => b.tvl_usd - a.tvl_usd || a.slug.localeCompare(b.slug));
  const seenInCategory = new Map<string, number>();
  for (const p of byTvl) {
    const cat = p.category ?? 'Uncategorized';
    const next = (seenInCategory.get(cat) ?? 0) + 1;
    seenInCategory.set(cat, next);
    categoryRanks.set(p.slug, next);
  }

  const scored = candidates.map((p) => {
    const category = p.category ?? 'Uncategorized';
    const mult = byCategory.get(category)!;
    const growth = growthFactor(p.change_7d);
    const maturity = maturityFactor(p.listed_at, snapshot.as_of);
    const reach = reachFactor(p.chains);
    const implied = Math.max(1, Math.round(p.tvl_usd * mult.used * growth * maturity.factor * reach));
    return { p, category, mult, growth, maturity, reach, implied };
  });

  scored.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || a.p.slug.localeCompare(b.p.slug));

  const board: BoardRow[] = [];
  let previous = Number.POSITIVE_INFINITY;
  scored.forEach((s, index) => {
    // Values are sorted descending already; this guard only ever caps a
    // rounding artifact so the board can never rise with rank.
    const value = Math.min(s.implied, previous);
    previous = value;
    const plan = farmPlan(s.p, s.category);
    board.push({
      slug: s.p.slug,
      name: s.p.name,
      rank: index + 1,
      implied_value_usd: value,
      farm_steps: plan.steps,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      category: s.category,
      chains: s.p.chains,
      age_days: s.maturity.ageDays,
      multiple: s.mult.used,
      multiple_source: s.mult.peers >= MIN_PEERS ? `median of ${s.mult.peers} tokenized ${s.category} peers` : `overall median (${s.mult.peers} tokenized peer${s.mult.peers === 1 ? '' : 's'} in category)`,
      growth_factor: s.growth,
      maturity_factor: s.maturity.factor,
      reach_factor: s.reach,
      watchlist: watchlist.has(s.p.slug),
      category_rank: categoryRanks.get(s.p.slug) ?? 0,
      category_size: categorySizes.get(s.category) ?? 0,
      why: whyLine(s.p, s.category, categoryRanks.get(s.p.slug) ?? 0, categorySizes.get(s.category) ?? 0, s.mult.used, value),
      farm_cost: plan.cost,
      farm_time: plan.time,
    });
  });

  const peers: PeerRow[] = snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category ?? 'Uncategorized',
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      ratio: round3(p.mcap_usd! / p.tvl_usd),
    }))
    .sort((a, b) => b.mcap_usd - a.mcap_usd)
    .slice(0, 24);

  const radar: RadarData = {
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    scanned: snapshot.protocols.length,
    tokenized: snapshot.protocols.filter((p) => !recordsNoToken(p)).length,
    tokenless: snapshot.protocols.filter((p) => recordsNoToken(p)).length,
    board_size: board.length,
    watchlist_size: snapshot.watchlist.length,
    watchlist_covered: board.filter((r) => r.watchlist).length,
    total_implied_usd: board.reduce((sum, r) => sum + r.implied_value_usd, 0),
    overall_median: overall,
    multiples: table.filter((m) => board.some((r) => r.category === m.category)),
    peers,
    rows: board,
  };
  return { board, radar };
}

/** The gate's board rules, checked locally so a bad board fails before writing. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100-4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let previous = Number.POSITIVE_INFINITY;
  for (const [index, row] of board.entries()) {
    if (row.rank !== index + 1) return `rank ${row.rank} at position ${index + 1}`;
    if (!slugs.has(row.slug)) return `slug ${row.slug} is not in the snapshot`;
    if (seen.has(row.slug)) return `slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd <= 0) return `${row.slug}: implied value not a positive integer`;
    if (row.implied_value_usd > previous) return `${row.slug}: implied value rises with rank`;
    previous = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `${row.slug}: ${row.farm_steps.length} farm steps`;
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `${row.slug}: farm step of ${len} characters`;
    }
  }
  if (board.every((r) => r.implied_value_usd === board[0]!.implied_value_usd)) return 'all implied values are equal';
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist slug ${slug} missing from the board`;
  }
  return null;
}

/** The dashboard's data file: one assignment the page reads offline. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
