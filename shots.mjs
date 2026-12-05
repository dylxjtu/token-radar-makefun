// Local-only capture and browser smoke test. Uses the existing shot-tools install.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const entry = fileURLToPath(new URL('.', import.meta.url));
const tools = join(entry, '../shot-tools');
const puppeteer = createRequire(join(tools, 'package.json'))('puppeteer-core');
const browsers = join(tools, 'browsers/chrome-headless-shell');
const chrome = process.env.RADAR_CHROME ?? join(browsers,
  readdirSync(browsers).filter(n => n.startsWith('linux-')).sort().at(-1),
  'chrome-headless-shell-linux64/chrome-headless-shell');
const base = pathToFileURL(join(entry, 'out/dashboard/index.html')).href;
const { rows } = JSON.parse(readFileSync(join(entry, 'out/board.json'), 'utf8'));
const browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-gpu', '--disable-background-networking', '--force-color-profile=srgb'] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  const errors = [], nonLocal = [], images = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  page.on('requestfailed', req => errors.push(`${req.url()}: ${req.failure()?.errorText}`));
  await page.setRequestInterception(true);
  page.on('request', req => {
    if (req.url().startsWith('file:')) void req.continue();
    else { nonLocal.push(req.url()); void req.abort(); }
  });
  const rendered = () => page.$$eval('#boardBody tr[data-slug]', trs => trs.map(tr => tr.dataset.slug));
  const expectRows = async expected => assert.deepEqual(await rendered(), expected.map(r => r.slug));
  const capture = async name => {
    const png = Buffer.from(await page.screenshot({ type: 'png' }));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1440, 1000]);
    assert.ok(png.length <= 340_000, `${name}: ${png.length} bytes exceeds target`);
    images.push([name, png]);
  };
  const expectDetail = async slug => {
    const row = rows.find(r => r.slug === slug);
    assert.equal(await page.$eval('#drawer', el => el.open), true);
    assert.equal(await page.$eval('#detailTitle', el => el.textContent), row.name);
    assert.equal(await page.$$eval('.checklist input', els => els.length), 8);
    assert.equal(await page.$$eval('.detail-peers tbody tr', els => els.length), 3);
  };

  await page.goto(base, { waitUntil: 'load' });
  await expectRows(rows);
  assert.equal(rows.length, 198);
  assert.ok(await page.$eval('#boardBody tr:nth-child(8)', el => el.getBoundingClientRect().bottom <= innerHeight));
  await capture('01-board.png');

  const feature = 'bitfi-basis';
  await page.click(`#boardBody tr[data-slug="${feature}"] button`);
  await expectDetail(feature);
  assert.ok(await page.$eval('#drawer', el => el.scrollHeight <= el.clientHeight + 1), 'feature checklist must fit in the detail screenshot');
  await capture('02-detail.png');
  await page.click('.checklist input');
  assert.equal(await page.$eval('.checklist input', el => el.checked), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.$eval('#drawer', el => el.open), false);
  assert.equal(await page.evaluate(() => document.activeElement.closest('tr').dataset.slug), feature);
  await page.keyboard.press('Enter');
  await expectDetail(feature);
  assert.equal(await page.$eval('.checklist input', el => el.checked), true);
  await page.click('#drawerClose');

  await page.click('#categoryChips [data-category="Dexs"]');
  await page.select('#sort', 'growth');
  const dexs = rows.filter(r => r.category === 'Dexs').sort((a, b) => (b.change_7d ?? -Infinity) - (a.change_7d ?? -Infinity) || a.rank - b.rank);
  await expectRows(dexs);
  assert.equal(dexs.length, 21);
  assert.match(await page.$eval('#activeNote', el => el.textContent), /21 of 198 ranked · Active: Dexs · 7-day growth/);
  assert.equal(await page.$eval('#categoryChips [data-category="Dexs"]', el => el.getAttribute('aria-pressed')), 'true');
  await page.evaluate(() => { window.scrollTo(0, 0); document.activeElement.blur(); });
  await capture('03-filtered.png');

  await page.select('#grade', 'A');
  await expectRows(dexs.filter(r => r.evidence === 'A'));
  await page.click('#reset');
  await page.type('#q', 'veda');
  assert.deepEqual(await rendered(), ['veda']);
  await page.click('#boardBody tr[data-slug="veda"] button');
  await expectDetail('veda');
  assert.equal(await page.$$eval('.detail-peers small', els => els.filter(el => el.textContent.startsWith('Context only')).length), 1);
  await page.click('#drawerClose');
  await page.click('#reset');
  await page.click('#wl');
  await expectRows(rows.filter(r => r.watchlist));
  assert.equal((await rendered()).length, 40);
  await page.select('#chain', 'Ethereum');
  await expectRows(rows.filter(r => r.watchlist && r.chains.includes('Ethereum')));

  await page.evaluate(() => { location.hash = 'p=polymarket-international&sort=value'; });
  await page.waitForSelector('#drawer[open]');
  await expectDetail('polymarket-international');
  await expectRows(rows);
  await page.goto(base + '#p=manifest-trade&cat=Dexs&sort=growth', { waitUntil: 'load' });
  await expectDetail('manifest-trade');
  await expectRows(dexs);
  await page.click('#drawerClose');
  await page.click('#reset');
  await page.click('nav a[href="#launched"]');
  assert.equal(await page.$$eval('#peerTable tbody tr', trs => trs.length), 24);
  assert.equal(await page.evaluate(() => location.hash), '#launched');

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(await page.$eval('#boardScroll', el => el.scrollWidth > el.clientWidth), true);

  assert.deepEqual(nonLocal, []);
  assert.deepEqual(errors, []);
  for (const [name, png] of images) {
    writeFileSync(join(entry, 'screenshots', name), png);
    console.log(`${name}: ${png.length} bytes · 1440×1000`);
  }
  console.log('Browser PASS: all 198 ranks, 21 Dexs sorted by growth, evidence, chain, search, 40 watchlist, detail, checklist, keyboard, deep links, mobile layout, 0 console/page errors, 0 network requests.');
} finally {
  await browser.close();
}
