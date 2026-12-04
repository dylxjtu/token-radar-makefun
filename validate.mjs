// Local gate validator: checks every rule the sealed scorer checks, plus
// determinism and model sanity. Run after main.ts has written out/:
//   node validate.mjs [outDir] [snapshotPath]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { buildDossier } from './vendor/makefun-board.ts';

const out = process.argv[2] ?? 'out';
const snapPath = process.argv[3] ?? '../token-radar-01-kit/input/snapshot.json';
const snapshot = JSON.parse(readFileSync(snapPath, 'utf8'));
const board = JSON.parse(readFileSync(join(out, 'board.json'), 'utf8')).rows;

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
};

// board_file + sorted_by_value
check('board rows 100-4000', board.length >= 100 && board.length <= 4000, `${board.length} rows`);
const slugs = new Set(snapshot.protocols.map((p) => p.slug));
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
check('farm_steps shape', board.every((r) => r.farm_steps.length >= 3 && r.farm_steps.length <= 12 && r.farm_steps.every((s) => s.trim().length >= 20 && s.trim().length <= 600)));

// model sanity: no tokenized protocol ranked; hand-check three values
const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
check('no tokenized protocol on board', board.every((r) => { const p = bySlug.get(r.slug); return p.gecko_id === null && p.symbol === null; }));
for (const idx of [0, 9, 49]) {
  const r = board[idx];
  const expected = Math.round(r.tvl_usd * r.multiple * r.growth_factor * r.maturity_factor * r.reach_factor);
  check(`hand-check rank ${r.rank} (${r.slug})`, Math.abs(expected - r.implied_value_usd) <= Math.max(2, r.implied_value_usd * 0.002), `model ${expected} vs board ${r.implied_value_usd}`);
}
check('multiples within clamp', board.every((r) => r.multiple >= 0.05 && r.multiple <= 3.0));

// dashboard_files
const dashDir = join(out, 'dashboard');
const dashFiles = readdirSync(dashDir).filter((f) => statSync(join(dashDir, f)).isFile());
check('dashboard has index.html + css + js', dashFiles.includes('index.html') && dashFiles.some((f) => f.endsWith('.css')) && dashFiles.some((f) => f.endsWith('.js')), dashFiles.join(', '));
const dashBytes = dashFiles.reduce((sum, f) => sum + statSync(join(dashDir, f)).size, 0);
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
