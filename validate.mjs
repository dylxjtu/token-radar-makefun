// Local gate validator: checks every rule the sealed scorer checks, plus
// determinism and model sanity. Run after main.ts has written out/:
//   node validate.mjs [outDir] [snapshotPath]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { buildDossier } from './vendor/makefun-board.ts';

const out = process.argv[2] ?? 'out';
const snapPath = process.argv[3] ?? '../token-radar-01-kit/input/snapshot.json';
const snapshot = JSON.parse(readFileSync(snapPath, 'utf8'));
const boardFile = readFileSync(join(out, 'board.json'));
const { rows: board } = JSON.parse(boardFile);
const dataSource = readFileSync(join(out, 'data.js'), 'utf8');
const radar = JSON.parse(dataSource.slice('window.RADAR='.length).trimEnd().slice(0, -1));

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
};

// board_file + sorted_by_value
check('board rows 100-4000', board.length >= 100 && board.length <= 4000, `${board.length} rows`);
const slugs = new Set(snapshot.protocols.map((p) => p.slug));
check('board ≤ 8 MiB', boardFile.length <= 8 * 1024 * 1024, `${boardFile.length} bytes`);
check('row names and slug shape', board.every(r => typeof r.name === 'string' && r.name.trim() && typeof r.slug === 'string' && /^\S{1,128}$/.test(r.slug)));
check('every slug in snapshot', board.every((r) => slugs.has(r.slug)));
check('slugs unique', new Set(board.map((r) => r.slug)).size === board.length);
check('ranks exactly 1..N', board.every((r, i) => r.rank === i + 1));
check('values positive integers', board.every((r) => Number.isInteger(r.implied_value_usd) && r.implied_value_usd > 0 && r.implied_value_usd <= 1e14));
check('values non-increasing', board.every((r, i) => i === 0 || r.implied_value_usd <= board[i - 1].implied_value_usd));
check('values not all equal', new Set(board.map((r) => r.implied_value_usd)).size > 1, `${new Set(board.map((r) => r.implied_value_usd)).size} distinct`);

// coverage
const onBoard = new Set(board.map((r) => r.slug));
check('watchlist coverage 100%', snapshot.watchlist.every((s) => onBoard.has(s)), `${snapshot.watchlist.filter((s) => onBoard.has(s)).length}/${snapshot.watchlist.length}`);

// farm_steps
check('farm_steps shape', board.every((r) => Array.isArray(r.farm_steps) && r.farm_steps.length >= 3 && r.farm_steps.length <= 12 && r.farm_steps.every((s) => typeof s === 'string' && s.trim().length >= 20 && s.trim().length <= 600)));

const steps = board.flatMap(r => r.farm_steps);
const stepLengths = steps.map(s => s.trim().length);
check('eight usage steps per row', board.every(r => r.farm_steps.length === 8), `${steps.length} steps, ${Math.min(...stepLengths)}–${Math.max(...stepLengths)} characters`);

// Independent reconstruction from the sealed inputs, plus an exact check of the
// published multiplication. Do not import model helpers into this validator.
const bySlug = new Map(snapshot.protocols.map(p => [p.slug, p]));
const watch = new Set(snapshot.watchlist);
const noToken = p => p && p.gecko_id === null && p.symbol === null;
const ratios = snapshot.protocols.filter(p => !noToken(p) && p.mcap_usd > 0 && p.tvl_usd > 0);
const med = peers => {
  const xs = peers.map(p => p.mcap_usd / p.tvl_usd).sort((a, b) => a - b);
  return xs.length ? (xs[Math.floor((xs.length - 1) / 2)] + xs[Math.floor(xs.length / 2)]) / 2 : null;
};
const fixed = n => +n.toFixed(12);
const prior = med(ratios) ?? 1;
const cats = [...new Set(board.map(r => r.category))].sort();
const expectedMultiples = new Map(cats.map(category => {
  const peers = ratios.filter(p => (p.category ?? 'Uncategorized') === category);
  const median = med(peers);
  const bounded_median = median === null ? null : Math.max(prior / 8, Math.min(prior * 8, median));
  const weight = peers.length / (peers.length + 4);
  const used = fixed(Math.max(0.05, Math.min(3, prior * ((bounded_median ?? prior) / prior) ** weight)));
  return [category, { category, peers: peers.length, median, bounded_median, weight, used }];
}));
check('no tokenized protocol on board', board.every(r => noToken(bySlug.get(r.slug))));
check('dashboard data matches board and totals', dataSource.startsWith('window.RADAR=') && JSON.stringify(radar.rows) === JSON.stringify(board) &&
  radar.board_size === board.length && radar.scanned === snapshot.protocols.length && radar.watchlist_size === watch.size &&
  radar.watchlist_covered === board.filter(r => watch.has(r.slug)).length &&
  radar.total_implied_usd === board.reduce((sum, r) => sum + r.implied_value_usd, 0));
check('all peer ratios and shrinkage inputs match snapshot', radar.overall_median === prior && radar.peers.length === ratios.length &&
  new Set(radar.peers.map(p => p.slug)).size === ratios.length && radar.peers.every(r => {
    const p = bySlug.get(r.slug);
    return p && !noToken(p) && p.mcap_usd > 0 && p.tvl_usd > 0 && r.ratio === p.mcap_usd / p.tvl_usd &&
      r.category === (p.category ?? 'Uncategorized') && r.tvl_usd === p.tvl_usd && r.mcap_usd === p.mcap_usd;
  }) && radar.multiples.length === cats.length && new Set(radar.multiples.map(m => m.category)).size === cats.length &&
  radar.multiples.every(m => JSON.stringify(m) === JSON.stringify(expectedMultiples.get(m.category))), `${ratios.length} eligible peers`);
const dollars = r => Math.max(1, Math.round(r.tvl_usd * r.multiple * r.growth_factor * r.maturity_factor * r.interaction_factor * r.reach_factor));
const mismatches = board.filter(r => {
  const p = bySlug.get(r.slug);
  if (!p) return true;
  const m = expectedMultiples.get(r.category);
  const x = p.change_7d;
  const growth = x === null ? 1 : x < 0 ? 1 + 0.32 * x / (30 - x) : 1 + 0.60 * x / (75 + x);
  const days = (Date.parse(snapshot.as_of) - Date.parse(p.listed_at ?? '')) / 86400000;
  const age = Number.isFinite(days) && days >= 0 ? Math.floor(days) : null;
  const signal = age === null ? 0 : 1 - Math.exp(-age / (2 * 365.25));
  const maturity = age === null ? 1 : 0.85 + 0.30 * signal;
  const interaction = 1 + 0.20 * Math.max(growth - 1, 0) * signal;
  const reach = 1 + 0.02 * Math.min(5, Math.max(0, new Set(p.chains).size - 1));
  const completeness = Number(x !== null) + Number(age !== null);
  const grade = m.peers >= 5 ? (completeness === 2 ? 'A' : completeness === 1 ? 'B' : 'C') : (m.peers >= 2 && completeness === 2 ? 'B' : 'C');
  const tier = watch.has(r.slug) ? 'watchlist' : p.tvl_usd >= snapshot.floor_usd ? 'above floor' : 'below floor';
  return r.category !== (p.category ?? 'Uncategorized') || r.name !== p.name || r.tvl_usd !== p.tvl_usd || r.change_7d !== x || r.age_days !== age ||
    JSON.stringify(r.chains) !== JSON.stringify(p.chains) || r.watchlist !== watch.has(r.slug) || r.tier !== tier || r.evidence !== grade ||
    r.multiple !== m.used || r.growth_factor !== fixed(growth) || r.maturity_factor !== fixed(maturity) || r.interaction_factor !== fixed(interaction) || r.reach_factor !== fixed(reach) ||
    dollars(r) !== r.implied_value_usd;
});
check('every valuation, factor, grade and tier matches sealed inputs exactly', mismatches.length === 0, mismatches.length ? mismatches.map(r => r.slug).slice(0, 5).join(', ') : `${board.length} rows`);
for (const idx of [0, 9, 49]) {
  const r = board[idx];
  check(`hand-check rank ${r.rank} (${r.slug})`, dollars(r) === r.implied_value_usd, `model ${dollars(r)} vs board ${r.implied_value_usd}`);
}

// dashboard_files
const dashDir = join(out, 'dashboard');
const dashFiles = readdirSync(dashDir).filter((f) => statSync(join(dashDir, f)).isFile());
check('dashboard has index.html + css + js', dashFiles.includes('index.html') && dashFiles.some((f) => f.endsWith('.css')) && dashFiles.some((f) => f.endsWith('.js')), dashFiles.join(', '));
const dashBytes = dashFiles.reduce((sum, f) => sum + statSync(join(dashDir, f)).size, 0);
check('dashboard gate file names and caps', dashFiles.length === readdirSync(dashDir).length && dashFiles.length <= 400 && dashBytes <= 4 * 1024 * 1024 && dashFiles.every(f => /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(f)));
check('dashboard source < 64KB (dossier shows whole)', dashBytes < 65536, `${dashBytes} bytes`);
let urlHits = [];
for (const f of dashFiles) {
  const text = readFileSync(join(dashDir, f), 'utf8');
  if (/https?:\/\//.test(text)) urlHits.push(f);
}
check('no http/https strings in dashboard sources', urlHits.length === 0, urlHits.join(', '));

// screenshots
const shotDir = join(out, 'screenshots');
const shots = readdirSync(shotDir).filter((f) => !f.startsWith('.'));
check('screenshots 3-4', shots.length >= 3 && shots.length <= 4, `${shots.length}`);
for (const f of shots) {
  const buf = readFileSync(join(shotDir, f));
  const isPng = buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8;
  let dims = '';
  if (isPng) dims = `${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`;
  check(`screenshot ${f}`, (isPng || isJpeg) && buf.length <= 524288, `${buf.length} bytes ${dims}`);
  if (isPng) {
    const w = buf.readUInt32BE(16); const h = buf.readUInt32BE(20);
    check(`screenshot ${f} sides`, Math.max(w, h) <= 1440 && Math.min(w, h) >= 800, `${w}x${h}`);
  }
}

// dossier_matches
const rebuilt = buildDossier(out, { text_max_bytes: 65536, screenshots: { max: 4, max_bytes: 524288 }, dashboard: { max_files: 400, max_bytes: 4194304 } });
const onDisk = readFileSync(join(out, 'dossier.json'));
check('dossier byte-identical on rebuild', Buffer.from(rebuilt).equals(onDisk), `${onDisk.length} bytes`);
check('dossier ≤ 1.5MiB', onDisk.length <= 1.5 * 1024 * 1024);

console.log(failures === 0 ? '\nALL CHECKS PASS' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
