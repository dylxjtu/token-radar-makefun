import { farmPlan } from "./farm.ts";

// Token Launch Radar: snapshot-only scoring and conditional usage schedules.
// Value = TVL × shrunk peer multiple × growth × maturity × interaction × reach.
// Multipliers are fixed to 12 decimal places before the final dollar rounding.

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
  evidence: 'A' | 'B' | 'C';
  tier: 'watchlist' | 'above floor' | 'below floor';
  interaction_factor: number;
  growth_factor: number;
  maturity_factor: number;
  reach_factor: number;
  watchlist: boolean;
  category_rank: number;
  category_size: number;
  why: string;
  farm_cost: string;
  farm_time: string;
  farm_fees: string;
}

export interface MultipleRow {
  category: string;
  peers: number;
  median: number | null;
  bounded_median: number | null;
  weight: number;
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
const PRIOR_PEERS = 4;
const PEER_RANGE = 8;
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

// exp/pow can differ by an ulp across V8 versions. A 12-place grid is
// negligible at snapshot scale and makes the published inputs portable.
function factorPrecision(x: number): number {
  return Number(x.toFixed(12));
}

function hasPeerRatio(p: Protocol): boolean {
  return !recordsNoToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0;
}

/** Peer mcap/TVL multiples per category, derived from tokenized protocols. */
function categoryMultiples(protocols: Protocol[]): { table: MultipleRow[]; overall: number; byCategory: Map<string, MultipleRow> } {
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of protocols) {
    if (!hasPeerRatio(p)) continue;
    const ratio = p.mcap_usd! / p.tvl_usd;
    all.push(ratio);
    const cat = p.category ?? 'Uncategorized';
    const list = ratiosByCategory.get(cat) ?? [];
    list.push(ratio);
    ratiosByCategory.set(cat, list);
  }
  const overall = all.length ? median(all) : 1;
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
    // Bound the local signal relative to the prior before blending so a lone
    // very high ratio cannot dominate. Geometric shrinkage treats 2× and ½× symmetrically.
    const weight = ratios.length / (ratios.length + PRIOR_PEERS);
    const bounded = med === null ? null : clamp(med, overall / PEER_RANGE, overall * PEER_RANGE);
    const used = factorPrecision(clamp(overall * ((bounded ?? overall) / overall) ** weight, MULTIPLE_MIN, MULTIPLE_MAX));
    const row: MultipleRow = { category: cat, peers: ratios.length, median: med, bounded_median: bounded, weight, used };
    table.push(row);
    byCategory.set(cat, row);
  }
  return { table, overall, byCategory };
}

/** Monotone, smoothly saturating TVL move; missing growth is neutral. */
function growthFactor(change: number | null): number {
  if (change === null) return 1;
  return change >= 0 ? 1 + 0.60 * change / (75 + change) : 1 + 0.32 * change / (30 - change);
}

/** Age is time tracked, not verified uptime or time since inception. */
function maturityFactor(listedAt: string | null, asOf: string): { factor: number; ageDays: number | null; signal: number } {
  const ageMs = listedAt === null ? NaN : Date.parse(asOf) - Date.parse(listedAt);
  if (!Number.isFinite(ageMs) || ageMs < 0) return { factor: 1, ageDays: null, signal: 0 };
  const ageDays = Math.floor(ageMs / 86_400_000);
  const signal = 1 - Math.exp(-ageDays / (2 * 365.25));
  return { factor: 0.85 + 0.30 * signal, ageDays, signal };
}

function reachFactor(chains: string[]): number {
  return 1 + 0.02 * clamp(new Set(chains).size - 1, 0, 5);
}

function evidenceGrade(peers: number, completeness: number): BoardRow['evidence'] {
  if (peers >= 5 && completeness === 2) return 'A';
  if ((peers >= 2 && completeness === 2) || (peers >= 5 && completeness === 1)) return 'B';
  return 'C';
}

function money(usd: number): string {
  if (usd >= 1e9) return `$${(usd / 1e9).toFixed(2)}B`;
  if (usd >= 1e6) return `$${(usd / 1e6).toFixed(1)}M`;
  if (usd >= 1e3) return `$${(usd / 1e3).toFixed(0)}K`;
  return `$${usd}`;
}

/** One or two sentences on why this protocol ranks where it does. */
function whyLine(p: Protocol, category: string, categoryRank: number, categorySize: number, multiple: number, implied: number): string {
  const sizeWord = categoryRank === 1 ? `Largest ${category} protocol by TVL on the board` : `${category} protocol, #${categoryRank} of ${categorySize} in its category by TVL`;
  const growth = p.change_7d === null ? 'with no 7-day change reported' : `with TVL ${p.change_7d >= 0 ? 'up' : 'down'} ${Math.abs(p.change_7d).toFixed(1)}% on the week`;
  return `${sizeWord}: ${money(p.tvl_usd)} TVL ${growth}, using a ${multiple.toFixed(3)}× shrunk peer multiple for an implied ${money(implied)}.`;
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
    const rawGrowth = growthFactor(p.change_7d);
    const growth = factorPrecision(rawGrowth);
    const { factor, ageDays, signal } = maturityFactor(p.listed_at, snapshot.as_of);
    const maturity = factorPrecision(factor);
    const reach = factorPrecision(reachFactor(p.chains));
    const interaction = factorPrecision(1 + 0.20 * Math.max(rawGrowth - 1, 0) * signal);
    const implied = Math.max(1, Math.round(p.tvl_usd * mult.used * growth * maturity * interaction * reach));
    const evidence = evidenceGrade(mult.peers, Number(p.change_7d !== null) + Number(ageDays !== null));
    return { p, category, mult, growth, maturity, ageDays, reach, interaction, implied, evidence };
  });

  scored.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || a.p.slug.localeCompare(b.p.slug));

  const board: BoardRow[] = [];
  scored.forEach((s, index) => {
    const value = s.implied;
    const listed = watchlist.has(s.p.slug);
    const tier = listed ? 'watchlist' : s.p.tvl_usd >= snapshot.floor_usd ? 'above floor' : 'below floor';
    const plan = farmPlan(s.p, s.category, tier);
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
      age_days: s.ageDays,
      multiple: s.mult.used,
      evidence: s.evidence,
      tier,
      interaction_factor: s.interaction,
      growth_factor: s.growth,
      maturity_factor: s.maturity,
      reach_factor: s.reach,
      watchlist: listed,
      category_rank: categoryRanks.get(s.p.slug) ?? 0,
      category_size: categorySizes.get(s.category) ?? 0,
      why: whyLine(s.p, s.category, categoryRanks.get(s.p.slug) ?? 0, categorySizes.get(s.category) ?? 0, s.mult.used, value),
      farm_cost: plan.cost,
      farm_time: plan.time,
      farm_fees: plan.fees,
    });
  });

  const peers: PeerRow[] = snapshot.protocols
    .filter(hasPeerRatio)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category ?? 'Uncategorized',
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      ratio: p.mcap_usd! / p.tvl_usd,
    }))
    .sort((a, b) => b.mcap_usd - a.mcap_usd || a.slug.localeCompare(b.slug));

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
