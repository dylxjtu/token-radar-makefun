// Token Launch Radar dashboard.
//
// Everything renders offline from window.RADAR (data.js, written by main.ts
// from the same board as board.json). The functions below are the whole app:
// formatMoney and friends format figures, renderStats fills the header,
// renderMultiples shows the peer-multiple table the model used,
// filteredRows applies the controls, renderBoard draws the table,
// openDetail builds one protocol's drawer (model breakdown bars, nearest
// tokenized peers, farm checklist), and readHash applies deep links of the
// form #p=<slug>&cat=<category>&sort=<key>&wl=1&q=<text>.

const R = window.RADAR;
const $ = (id) => document.getElementById(id);

const state = { q: '', cat: '', chain: '', sort: 'rank', wl: false, selected: null };

function formatMoney(usd) {
  if (usd >= 1e9) return '$' + (usd / 1e9).toFixed(2) + 'B';
  if (usd >= 1e6) return '$' + (usd / 1e6).toFixed(1) + 'M';
  if (usd >= 1e3) return '$' + (usd / 1e3).toFixed(0) + 'K';
  return '$' + usd;
}

function formatPct(x) {
  if (x === null || x === undefined) return '—';
  return (x >= 0 ? '+' : '') + x.toFixed(1) + '%';
}

function formatAge(days) {
  if (days === null || days === undefined) return '—';
  if (days >= 730) return (days / 365.25).toFixed(1) + 'y';
  if (days >= 60) return Math.round(days / 30.44) + 'mo';
  return days + 'd';
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderStats() {
  const items = [
    [R.as_of, 'Snapshot date'],
    [R.scanned.toLocaleString('en-US'), 'Protocols scanned'],
    [R.board_size.toLocaleString('en-US'), 'Pre-token on board'],
    [R.watchlist_covered + ' / ' + R.watchlist_size, 'Watchlist covered'],
    [formatMoney(R.total_implied_usd), 'Total implied value'],
  ];
  $('stats').innerHTML = items.map(([v, l]) => '<div class="stat"><b>' + esc(v) + '</b><span>' + esc(l) + '</span></div>').join('');
  $('boardCount').textContent = R.board_size + ' protocols ranked · watchlist ' + R.watchlist_covered + '/' + R.watchlist_size + ' covered';
  $('footNote').textContent = 'Snapshot of ' + R.as_of + ' (DefiLlama, sealed): ' + R.scanned + ' protocols at or above $5M TVL; ' +
    R.tokenized + ' already trade a token and are set aside as peers; ' + R.tokenless + ' record no token. ' +
    'Implied values are this radar\u2019s model output, not a launch prediction.';
}

function renderMultiples() {
  const head = '<tr><th>Category</th><th class="num">Tokenized peers</th><th class="num">Median mcap/TVL</th><th class="num">Multiple used</th></tr>';
  const body = R.multiples.map((m) =>
    '<tr><td>' + esc(m.category) + '</td><td class="num">' + m.peers + '</td><td class="num">' +
    (m.median === null ? '—' : m.median.toFixed(3) + 'x') + '</td><td class="num"><b>' + m.used.toFixed(3) + 'x</b></td></tr>').join('');
  $('multTable').innerHTML = head + body;
  $('multNote').textContent = 'Overall median across all tokenized protocols: ' + R.overall_median.toFixed(3) +
    'x. Categories with fewer than 3 tokenized peers fall back to the overall median; every multiple is clamped to 0.05x–3.00x so one outlier cannot dominate.';
}

function fillControls() {
  const cats = [...new Set(R.rows.map((r) => r.category))].sort();
  const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
  $('cat').innerHTML = '<option value="">All categories</option>' + cats.map((c) => '<option>' + esc(c) + '</option>').join('');
  $('chain').innerHTML = '<option value="">All chains</option>' + chains.map((c) => '<option>' + esc(c) + '</option>').join('');
}

const SORTS = {
  rank: (a, b) => a.rank - b.rank,
  value: (a, b) => b.implied_value_usd - a.implied_value_usd,
  tvl: (a, b) => b.tvl_usd - a.tvl_usd,
  growth: (a, b) => (b.change_7d ?? -1e9) - (a.change_7d ?? -1e9),
  age: (a, b) => (b.age_days ?? -1) - (a.age_days ?? -1),
};

function filteredRows() {
  const q = state.q.trim().toLowerCase();
  const rows = R.rows.filter((r) => {
    if (q && !(r.name.toLowerCase().includes(q) || r.slug.includes(q))) return false;
    if (state.cat && r.category !== state.cat) return false;
    if (state.chain && !r.chains.includes(state.chain)) return false;
    if (state.wl && !r.watchlist) return false;
    return true;
  });
  return rows.sort(SORTS[state.sort] || SORTS.rank);
}

function describeFilters(count) {
  const bits = [];
  if (state.q) bits.push('search “' + state.q + '”');
  if (state.cat) bits.push('category ' + state.cat);
  if (state.chain) bits.push('chain ' + state.chain);
  if (state.wl) bits.push('watchlist only');
  if (state.sort !== 'rank') bits.push('sorted by ' + $('sort').selectedOptions[0].textContent.toLowerCase());
  return bits.length === 0
    ? 'Showing all ' + count + ' ranked protocols. Click a row for its detail view.'
    : 'Filtered view: ' + bits.join(' · ') + ' — ' + count + ' of ' + R.board_size + ' protocols shown.';
}

function chainLabel(chains) {
  return chains.length <= 4 ? chains.join(', ') : chains.slice(0, 4).join(', ') + ' +' + (chains.length - 4) + ' more';
}

function renderBoard() {
  const rows = filteredRows();
  $('activeNote').textContent = describeFilters(rows.length);
  $('boardBody').innerHTML = rows.map((r) =>
    '<tr data-slug="' + esc(r.slug) + '"' + (state.selected === r.slug ? ' class="selected"' : '') + '>' +
    '<td class="num rank">' + r.rank + '</td>' +
    '<td><span class="pname">' + esc(r.name) + '</span> ' + (r.watchlist ? '<span class="badge wl">watchlist</span>' : '') +
    '<div class="pmeta">' + esc(r.category) + ' · ' + esc(chainLabel(r.chains)) + '</div></td>' +
    '<td class="num val">' + formatMoney(r.implied_value_usd) + '</td>' +
    '<td class="num">' + formatMoney(r.tvl_usd) + '</td>' +
    '<td class="num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'up' : 'down') + '">' + formatPct(r.change_7d) + '</td>' +
    '<td class="num">' + r.multiple.toFixed(2) + 'x</td>' +
    '<td class="num">' + formatAge(r.age_days) + '</td>' +
    '<td>' + esc(r.farm_cost) + '</td></tr>').join('');
  for (const tr of document.querySelectorAll('#boardBody tr')) {
    tr.addEventListener('click', () => openDetail(tr.dataset.slug));
  }
}

function factorBar(label, factor, lo, hi) {
  const pct = Math.max(2, Math.min(100, ((factor - lo) / (hi - lo)) * 100));
  return '<div class="bar-row"><span>' + label + '</span><div class="bar"><i style="width:' + pct.toFixed(1) + '%"></i></div><b>×' + factor.toFixed(3) + '</b></div>';
}

function nearestPeers(row) {
  const same = R.peers.filter((p) => p.category === row.category);
  const pool = same.length > 0 ? same : R.peers;
  return [...pool].sort((a, b) => Math.abs(a.ratio - row.multiple) - Math.abs(b.ratio - row.multiple)).slice(0, 3);
}

function openDetail(slug) {
  const r = R.rows.find((x) => x.slug === slug);
  if (!r) return;
  state.selected = slug;
  const peers = nearestPeers(r);
  const peerHtml = peers.map((p) =>
    '<div class="peer-line">' + esc(p.name) + ' — mcap ' + formatMoney(p.mcap_usd) + ' on TVL ' + formatMoney(p.tvl_usd) +
    ' = <b>' + p.ratio.toFixed(2) + 'x</b></div>').join('');
  $('drawerBody').innerHTML =
    '<h2>' + esc(r.name) + '</h2>' +
    '<p class="pmeta">#' + r.rank + ' of ' + R.board_size + ' · ' + esc(r.category) + ' · ' + esc(r.chains.join(', ')) +
    (r.watchlist ? ' · <span class="badge wl">watchlist</span>' : '') + '</p>' +
    '<div class="big">' + formatMoney(r.implied_value_usd) + '</div>' +
    '<p class="note">Implied launch value if the record stayed as it is. ' + esc(r.why) + '</p>' +
    '<h3>Model breakdown</h3>' +
    '<p class="note">' + formatMoney(r.tvl_usd) + ' TVL × ' + r.multiple.toFixed(3) + 'x peer multiple (' + esc(r.multiple_source) + ') × growth × maturity × reach</p>' +
    factorBar('Peer multiple', r.multiple, 0, 3) +
    factorBar('Growth (7d ' + formatPct(r.change_7d) + ')', r.growth_factor, 0.8, 1.35) +
    factorBar('Maturity (' + formatAge(r.age_days) + ')', r.maturity_factor, 0.8, 1.2) +
    factorBar('Reach (' + r.chains.length + ' chains)', r.reach_factor, 0.95, 1.15) +
    '<div class="kv">' +
    '<div><b>' + formatMoney(r.tvl_usd) + '</b><span>TVL</span></div>' +
    '<div><b>' + formatPct(r.change_7d) + '</b><span>7-day change</span></div>' +
    '<div><b>#' + r.category_rank + ' / ' + r.category_size + '</b><span>Category rank by TVL</span></div>' +
    '<div><b>' + formatAge(r.age_days) + '</b><span>Tracked, no token</span></div>' +
    '</div>' +
    '<h3>Nearest tokenized peers</h3>' + peerHtml +
    '<p class="note">Peers already trade a token; they set the multiple and never appear on the board.</p>' +
    '<h3>Farm plan</h3>' +
    '<p class="note">Working capital ' + esc(r.farm_cost) + ' · ' + esc(r.farm_time) + '. Concrete steps, in order:</p>' +
    '<ol class="farm">' + r.farm_steps.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ol>' +
    '<p class="note warn">Honest limits: this protocol records no token on DefiLlama in the ' + R.as_of +
    ' snapshot. Farming builds an activity history; it does not guarantee a launch, an airdrop, or eligibility.</p>';
  $('drawer').classList.add('open');
  $('drawer').setAttribute('aria-hidden', 'false');
  $('scrim').classList.add('on');
  renderBoard();
}

function closeDetail() {
  state.selected = null;
  $('drawer').classList.remove('open');
  $('drawer').setAttribute('aria-hidden', 'true');
  $('scrim').classList.remove('on');
  renderBoard();
}

function renderPeers() {
  const head = '<thead><tr><th>Protocol</th><th>Category</th><th class="num">Market cap</th><th class="num">TVL</th><th class="num">mcap/TVL</th></tr></thead>';
  const body = R.peers.map((p) =>
    '<tr><td><span class="pname">' + esc(p.name) + '</span></td><td>' + esc(p.category) + '</td>' +
    '<td class="num">' + formatMoney(p.mcap_usd) + '</td><td class="num">' + formatMoney(p.tvl_usd) + '</td>' +
    '<td class="num">' + p.ratio.toFixed(2) + 'x</td></tr>').join('');
  $('peerTable').innerHTML = head + '<tbody>' + body + '</tbody>';
}

function readHash() {
  const params = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (params.get('q')) state.q = params.get('q');
  if (params.get('cat')) state.cat = params.get('cat');
  if (params.get('chain')) state.chain = params.get('chain');
  if (params.get('sort')) state.sort = params.get('sort');
  if (params.get('wl') === '1') state.wl = true;
  $('q').value = state.q;
  $('cat').value = state.cat;
  $('chain').value = state.chain;
  $('sort').value = state.sort;
  $('wl').checked = state.wl;
  renderBoard();
  const slug = params.get('p');
  if (slug) openDetail(slug);
}

function bindControls() {
  $('q').addEventListener('input', (e) => { state.q = e.target.value; renderBoard(); });
  $('cat').addEventListener('change', (e) => { state.cat = e.target.value; renderBoard(); });
  $('chain').addEventListener('change', (e) => { state.chain = e.target.value; renderBoard(); });
  $('sort').addEventListener('change', (e) => { state.sort = e.target.value; renderBoard(); });
  $('wl').addEventListener('change', (e) => { state.wl = e.target.checked; renderBoard(); });
  $('reset').addEventListener('click', () => {
    Object.assign(state, { q: '', cat: '', chain: '', sort: 'rank', wl: false });
    $('q').value = ''; $('cat').value = ''; $('chain').value = ''; $('sort').value = 'rank'; $('wl').checked = false;
    renderBoard();
  });
  $('drawerClose').addEventListener('click', closeDetail);
  $('scrim').addEventListener('click', closeDetail);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDetail(); });
  window.addEventListener('hashchange', readHash);
}

renderStats();
renderMultiples();
fillControls();
renderPeers();
bindControls();
readHash();
