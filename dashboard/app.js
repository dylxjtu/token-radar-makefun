// Offline, built from the same rows as board.json. No fetches or live prices.
const R = window.RADAR;
const $ = id => document.getElementById(id);
const bySlug = new Map(R.rows.map(r => [r.slug, r]));
const byCategory = new Map(R.multiples.map(m => [m.category, m]));
const best = R.rows[0].implied_value_usd;
const gradeName = { A: 'Strong', B: 'Partial', C: 'Thin' };
const labels = { watchlist: 'Watchlist', 'above floor': 'Above floor', 'below floor': 'Below floor' };
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const exactUsd = x => '$' + x.toLocaleString('en-US');
const money = x => x >= 1e9 ? '$' + (x / 1e9).toFixed(2) + 'B' : x >= 1e6 ? '$' + (x / 1e6).toFixed(1) + 'M' : x >= 1e3 ? '$' + (x / 1e3).toFixed(0) + 'K' : exactUsd(x);
const multiple = (x, places = 3) => x === null ? '—' : x.toFixed(places) + '×';
const percent = x => x === null ? '—' : (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toFixed(1) + '%';
const delta = x => `<span class="delta${x < 0 ? ' down' : ''}">${x ? `<span class="direction" aria-hidden="true">${x < 0 ? '↓' : '↑'}</span>` : ''}${percent(x)}</span>`;
const tierBadge = r => `<span class="badge ${r.watchlist ? 'watch' : r.tier === 'below floor' ? 'early' : ''}">${labels[r.tier]}</span>`;
const evidence = r => `<span class="evidence ${r.evidence.toLowerCase()}" title="${byCategory.get(r.category).peers} eligible same-category peers · 7-day change ${r.change_7d === null ? 'missing' : 'present'} · listed date ${r.age_days === null ? 'missing' : 'present'}"><b>${r.evidence}</b> <strong>${gradeName[r.evidence]}</strong></span>`;
const age = x => x === null ? 'not reported' : x >= 365 ? (x / 365.25).toFixed(1) + ' yr' : x + ' d';
const shortChains = r => r.chains.length ? r.chains.slice(0, 3).join(' · ') + (r.chains.length > 3 ? ` +${r.chains.length - 3}` : '') : 'No chains listed';
const table = (heads, rows) => '<thead><tr>' + heads.map(h => `<th scope="col">${h}</th>`).join('') + `</tr></thead><tbody>${rows}</tbody>`;
const nums = cells => cells.map(v => `<td class="num">${v}</td>`).join('');
const tiles = items => items.map(([l, v]) => `<div><span>${l}</span><b>${v}</b></div>`).join('');
const sortGrowth = (a, b) => (b.change_7d ?? -Infinity) - (a.change_7d ?? -Infinity) || a.rank - b.rank;
const sorts = {
  rank: (a, b) => a.rank - b.rank,
  tvl: (a, b) => b.tvl_usd - a.tvl_usd || a.rank - b.rank,
  growth: sortGrowth,
  age: (a, b) => (b.age_days ?? -1) - (a.age_days ?? -1) || a.rank - b.rank,
  evidence: (a, b) => a.evidence.localeCompare(b.evidence) || a.rank - b.rank,
};

function renderOverview() {
  $('snapshotDate').textContent = R.as_of;
  const below = R.rows.filter(r => r.tier === 'below floor').length;
  const items = [
    ['Protocols scanned', R.scanned, `${R.tokenized} record a token · set aside`],
    ['Protocols ranked', R.board_size, `${below} below the ${money(R.floor_usd)} floor`],
    ['Watchlist covered', `${R.watchlist_covered} / ${R.watchlist_size}`, `${money(R.floor_usd)} house TVL floor`],
    ['Total implied value', money(R.total_implied_usd), 'Sum across all ranked protocols'],
  ];
  $('stats').innerHTML = items.map(([label, value, note]) => `<div class="stat"><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`).join('');
  $('stats').lastElementChild.querySelector('strong').title = exactUsd(R.total_implied_usd);
  $('moverCards').innerHTML = R.rows.filter(r => r.change_7d > 0).sort(sortGrowth).slice(0, 3).map(r =>
    `<button class="mover" type="button" data-slug="${esc(r.slug)}"><span>${esc(r.name)}</span><b>${delta(r.change_7d)}</b></button>`).join('');
  $('footNote').textContent = `DefiLlama · ${R.as_of} · Sealed snapshot · No live data`;
}

function renderAudit() {
  $('multNote').textContent = `Overall median: ${multiple(R.overall_median, 6)} from ${R.peers.length} tokenized peers with positive market cap and TVL in the sealed snapshot. Raw and bounded medians are shown separately.`;
  $('multTable').innerHTML = table(['Category', 'Peers', 'Raw', 'Bounded', 'Weight', 'Used'], R.multiples.map(m =>
    `<tr><td>${esc(m.category)}</td>${nums([m.peers, multiple(m.median), multiple(m.bounded_median), (100 * m.weight).toFixed(1) + '%', `<b>${multiple(m.used)}</b>`])}</tr>`).join(''));
  $('peerNote').textContent = `${R.tokenized} protocols record a token and are excluded from the ranked board. ${R.peers.length} qualify for peer calibration; below are the 24 largest eligible peers by market cap.`;
  $('peerTable').innerHTML = table(['Protocol', 'Category', 'Market cap', 'TVL', 'Mcap / TVL'], R.peers.slice(0, 24).map(p =>
    `<tr><td><b>${esc(p.name)}</b></td><td>${esc(p.category)}</td>${nums([money(p.mcap_usd), money(p.tvl_usd), multiple(p.ratio)])}</tr>`).join(''));
}

const filterKeys = ['q', 'cat', 'chain', 'grade', 'sort', 'wl'];
const defaults = { q: '', cat: '', chain: '', grade: '', sort: 'rank', wl: false };
const state = { ...defaults, p: null };
const completed = new Map();
const chipCounts = new Map();
let detailTrigger = null;

function setupFilters() {
  for (const r of R.rows) chipCounts.set(r.category, (chipCounts.get(r.category) ?? 0) + 1);
  const appendOptions = (id, all, values) => {
    $(id).innerHTML = `<option value="">${all}</option>` + values.map(c => `<option>${esc(c)}</option>`).join('');
  };
  appendOptions('cat', 'All categories', [...chipCounts.keys()].sort());
  appendOptions('chain', 'All chains', [...new Set(R.rows.flatMap(r => r.chains))].sort());
  renderChips();
  for (const id of filterKeys) {
    $(id).addEventListener(id === 'q' ? 'input' : 'change', () => {
      state[id] = id === 'wl' ? $(id).checked : $(id).value;
      updateBoard();
    });
  }
  $('reset').addEventListener('click', () => { Object.assign(state, defaults); updateBoard(); });
  $('categoryChips').addEventListener('click', e => {
    const chip = e.target.closest('button[data-category]');
    if (!chip) return;
    state.cat = chip.dataset.category === state.cat ? '' : chip.dataset.category;
    updateBoard();
  });
}

function renderChips() {
  const categories = [...chipCounts].sort(([a, x], [b, y]) => y - x || a.localeCompare(b)).slice(0, 6);
  $('categoryChips').innerHTML = [['', R.board_size], ...categories].map(([cat, n]) =>
    `<button type="button" data-category="${esc(cat)}" aria-pressed="false">${esc(cat || 'All')} <b>${n}</b></button>`).join('');
}

function syncFilters() {
  for (const id of filterKeys) {
    if (id === 'wl') $(id).checked = state.wl;
    else if ($(id).value !== state[id]) $(id).value = state[id];
    if ($(id).tagName === 'SELECT') $(id).classList.toggle('filtered', state[id] !== defaults[id]);
  }
  for (const chip of $('categoryChips').querySelectorAll('button')) chip.setAttribute('aria-pressed', String(chip.dataset.category === state.cat));
}

function filteredRows() {
  const q = state.q.trim().toLowerCase();
  return R.rows.filter(r => (!q || r.name.toLowerCase().includes(q) || r.slug.toLowerCase().includes(q)) &&
    (!state.cat || r.category === state.cat) && (!state.chain || r.chains.includes(state.chain)) &&
    (!state.grade || r.evidence === state.grade) && (!state.wl || r.watchlist)).sort(sorts[state.sort]);
}

function renderBoard() {
  const rows = filteredRows();
  const filters = [state.q.trim() && `“${state.q.trim()}”`, state.cat, state.chain, state.grade && `Evidence ${state.grade}`, state.wl && 'Watchlist only'].filter(Boolean);
  const sort = $('sort').selectedOptions[0].textContent;
  $('activeNote').textContent = `${rows.length} of ${R.board_size} ranked · ${filters.length ? 'Active: ' + filters.join(' / ') + ' · ' : 'All protocols · '}${sort}`;
  $('boardBody').innerHTML = rows.length ? rows.map(r => {
    const relative = 100 * r.implied_value_usd / best;
    return `<tr data-slug="${esc(r.slug)}">
      <td class="rank">${String(r.rank).padStart(2, '0')}</td>
      <td><div class="protocol"><button type="button" class="name" aria-haspopup="dialog">${esc(r.name)}</button>${tierBadge(r)}<span class="chains" title="${esc(r.chains.join(', '))}">${esc(shortChains(r))}</span></div></td>
      <td>${esc(r.category)}</td><td title="${exactUsd(r.tvl_usd)}">${money(r.tvl_usd)}</td>
      <td title="${exactUsd(r.implied_value_usd)} · ${relative.toFixed(2)}% of global #1"><span class="value">${money(r.implied_value_usd)}</span><span class="value-track" aria-hidden="true"><i style="width:${relative}%"></i></span></td>
      <td>${delta(r.change_7d)}</td><td>${evidence(r)}</td>
    </tr>`;
  }).join('') : '<tr><td class="empty" colspan="7">No match. Broaden the filters or select Reset.</td></tr>';
}

function updateBoard(write = true) {
  syncFilters();
  renderBoard();
  $('boardScroll').scrollTop = 0;
  if (write) writeHash();
}

// The bars share one centered multiplier scale. Length is distance from ×1.
function factorBar(label, raw) {
  const length = Math.abs(raw - 1) / 0.6 * 50;
  const less = raw < 1;
  return `<div class="factor" title="${raw}"><span class="label">${label}</span><span class="factor-track" aria-hidden="true"><i class="${less ? 'less' : ''}" style="left:${less ? 50 - length : 50}%;width:${length}%"></i></span><b>${multiple(raw, 4)}</b></div>`;
}

function nearestPeers(r) {
  const distance = (a, b) => Math.abs(a.tvl_usd - r.tvl_usd) - Math.abs(b.tvl_usd - r.tvl_usd) || a.slug.localeCompare(b.slug);
  const same = R.peers.filter(p => p.category === r.category).sort(distance).slice(0, 3);
  const supplement = same.length < 3 ? R.peers.filter(p => p.category !== r.category).sort(distance).slice(0, 3 - same.length) : [];
  return [...same, ...supplement];
}

function renderDetail(r) {
  const m = byCategory.get(r.category);
  const peers = nearestPeers(r);
  const full = [r.tvl_usd, r.multiple, r.growth_factor, r.maturity_factor, r.interaction_factor, r.reach_factor].join(' × ');
  const peerTable = table(['Tokenized peer', 'TVL', 'Mcap / TVL'], peers.map(p => `<tr><td><b>${esc(p.name)}</b><small>${p.category === r.category ? 'Same category' : `Context only · ${esc(p.category)}`}</small></td>${nums([money(p.tvl_usd), multiple(p.ratio)])}</tr>`).join(''));
  const steps = r.farm_steps.map((step, index) => {
    const separator = step.indexOf(':');
    const head = separator >= 0 ? step.slice(0, separator) : `Step ${index + 1}`;
    const body = separator >= 0 ? step.slice(separator + 1).trim() : step;
    return `<li><label><input type="checkbox" data-step="${index}" ${completed.get(r.slug)?.has(index) ? 'checked' : ''}><span><b>${esc(head)}</b>${esc(body)}</span></label></li>`;
  }).join('');
  $('drawerBody').innerHTML = `
    <header class="detail-head"><div><p class="eyebrow">PROTOCOL FILE / GLOBAL RANK #${r.rank} OF ${R.board_size}</p><h2 id="detailTitle">${esc(r.name)}</h2><p class="meta">${esc(r.category)} ${tierBadge(r)}</p></div><div class="lead-value" title="${exactUsd(r.implied_value_usd)}"><strong>${money(r.implied_value_usd)}</strong><span>Implied launch value</span></div></header>
    <div class="detail-grid">
      <section class="detail-side" aria-label="Valuation breakdown">
        <p class="eyebrow">01 / THE VALUATION</p><h3>Why it ranks here</h3><p class="why">${esc(r.why)}</p>
        <p>${evidence(r)} <span class="muted">· ${m.peers} same-category peers · change ${r.change_7d === null ? 'missing' : 'present'} · date ${r.age_days === null ? 'missing' : 'present'}</span></p>
        <hr><h3>Peer calibration</h3><div class="audit-numbers">${tiles([['Peer count', m.peers], ['Raw median', multiple(m.median)], ['Local weight', (100 * m.weight).toFixed(1) + '%'], ['Shrunk value', multiple(m.used)]])}</div>
        <p class="minor">Overall ${multiple(R.overall_median)}${m.median !== m.bounded_median ? ` · raw bounded to ${multiple(m.bounded_median)} before shrinkage` : ''} · ${money(r.tvl_usd)} TVL base</p>
        <h3>Factor adjustments</h3><div class="factor-axis" aria-hidden="true"><span>0.4×</span><span>1×</span><span>1.6×</span></div>
        ${factorBar('Growth · ' + percent(r.change_7d), r.growth_factor)}
        ${factorBar('Maturity · ' + age(r.age_days), r.maturity_factor)}
        ${factorBar('Growth × age', r.interaction_factor)}
        ${factorBar('Reach · ' + new Set(r.chains).size + ' chains', r.reach_factor)}
        <details class="exact"><summary>Show exact calculation</summary><code>round(${full}) = ${exactUsd(r.implied_value_usd)}</code></details>
        <hr><h3>Nearest tokenized peers by TVL</h3><p class="minor">Same category first. Context-only peers do not set the local median.</p><table class="detail-peers">${peerTable}</table>
        <p class="minor"><b>Snapshot chains:</b> ${esc(r.chains.join(', ') || 'none listed')}</p>
      </section>
      <section class="detail-side" aria-label="Farm plan">
        <p class="eyebrow">02 / FARM PLAN</p><h3>Usage checklist</h3>
        <div class="budget">${tiles([['Working capital', esc(r.farm_cost)], ['Estimated network gas', esc(r.farm_fees.replace(' network gas', ''))], ['Weekly effort / horizon', esc(r.farm_time)]])}</div>
        <p class="minor">Budget is a planning estimate, not a quote. Use only a verified product you would use without rewards.</p>
        <ol class="checklist">${steps}</ol>
      </section>
    </div>`;
}

function openDetail(slug, trigger = null, write = true) {
  const row = bySlug.get(slug);
  if (!row) return;
  state.p = slug;
  detailTrigger = trigger;
  renderDetail(row);
  if (!$('drawer').open) $('drawer').showModal();
  $('drawer').scrollTop = 0;
  if (write) writeHash();
}

function closeDetail(write = true) {
  state.p = null;
  if ($('drawer').open) $('drawer').close();
  if (detailTrigger?.isConnected) detailTrigger.focus({ preventScroll: true });
  detailTrigger = null;
  if (write) writeHash();
}

function writeHash() {
  const params = new URLSearchParams();
  if (state.p) params.set('p', state.p);
  for (const id of filterKeys) if (state[id] !== defaults[id]) params.set(id, id === 'wl' ? '1' : state[id]);
  if (params.size) history.replaceState(null, '', '#' + params.toString());
  else if (location.hash.includes('=')) history.replaceState(null, '', location.pathname + location.search);
}

function readHash() {
  if (/^#(board|model|launched)$/.test(location.hash)) return;
  const params = new URLSearchParams(location.hash.slice(1));
  Object.assign(state, defaults, { q: params.get('q') ?? '', wl: params.get('wl') === '1' });
  for (const id of ['cat', 'chain', 'grade', 'sort']) {
    let value = params.get(id);
    if (id === 'sort' && value === 'value') value = 'rank'; // v1 links
    if (Array.from($(id).options).some(o => o.value === value)) state[id] = value;
  }
  updateBoard(false);
  if (bySlug.has(params.get('p'))) openDetail(params.get('p'), null, false);
  else closeDetail(false);
}

$('boardBody').addEventListener('click', e => {
  const tr = e.target.closest('tr[data-slug]');
  if (tr) openDetail(tr.dataset.slug, tr.querySelector('button'));
});
$('moverCards').addEventListener('click', e => {
  const trigger = e.target.closest('button[data-slug]');
  if (trigger) openDetail(trigger.dataset.slug, trigger);
});
$('drawerClose').addEventListener('click', () => closeDetail());
$('drawer').addEventListener('cancel', e => { e.preventDefault(); closeDetail(); });
$('drawer').addEventListener('click', e => { if (e.target === $('drawer')) closeDetail(); });
$('drawerBody').addEventListener('change', e => {
  if (!e.target.matches('input[data-step]')) return;
  if (!completed.has(state.p)) completed.set(state.p, new Set());
  const done = completed.get(state.p);
  if (e.target.checked) done.add(Number(e.target.dataset.step));
  else done.delete(Number(e.target.dataset.step));
});
window.addEventListener('hashchange', readHash);
renderOverview();
renderAudit();
setupFilters();
updateBoard(false);
readHash();
