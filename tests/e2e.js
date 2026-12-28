// End-to-end test on a phone-sized screen. Run: node tests/e2e.js
// Starts its own static server, feeds a synthetic cry into a fake microphone, and walks every feature.
// Run as if it were early afternoon local time, so entries a few hours old still fall on "today" in the Timeline.
const TZ = (() => { const off = ((13 - new Date().getUTCHours()) % 24 + 24 + 11) % 24 - 11; return off === 0 ? 'UTC' : 'Etc/GMT' + (off > 0 ? '-' + off : '+' + (-off)); })();
process.env.TZ = TZ;
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const { makeCry, writeWav } = require('./synth');
const ROOT = path.join(__dirname, '..'), SHOTS = process.env.SHOTS || '';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-')), CRY = path.join(TMP, 'cry.wav'), QUIET = path.join(TMP, 'quiet.wav');
writeWav(CRY, makeCry({ f0: 600, burst: 2.6, pause: 0.2, harsh: 0.35, dur: 5.6 }), 48000);
writeWav(QUIET, new Float32Array(48000 * 6), 48000);
// A short video with the cry as its sound track, as an iPhone 'Take Video' would give (WebM here: the test browser has no AAC/H.264).
const VIDEO = (() => { try { const v = path.join(TMP, 'cry.webm'); require('child_process').execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=gray:s=160x120:d=5.6', '-i', CRY, '-c:v', 'libvpx', '-c:a', 'libopus', '-shortest', '-y', v]); return v; } catch (e) { return ''; } })();
const TYPES = { '.webp': 'image/webp', '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split(/[?#]/)[0] === '/' ? 'index.html' : q.url.split(/[?#]/)[0]); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(d); } }); });
let passed = 0; const fails = [];
async function step(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { fails.push(name); if (global.__page && process.env.FAILSHOT) await global.__page.screenshot({ path: process.env.FAILSHOT + '/fail-' + fails.length + '.png' }).catch(() => {}); console.log('  FAIL ' + name + '\n       ' + String(e.message).split('\n').slice(0, 4).join(' / ')); } }
function eq(a, b, m) { if (a !== b) throw new Error((m || 'expected') + ': ' + JSON.stringify(b) + ', got ' + JSON.stringify(a)); }
function ok(v, m) { if (!v) throw new Error(m || 'assertion failed'); }

(async () => {
  await new Promise(r => server.listen(0, r)); const URL = 'http://localhost:' + server.address().port + '/';
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-audio-capture=' + CRY] });
  const ctx = await browser.newContext({ timezoneId: TZ, viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, permissions: ['microphone', 'clipboard-read', 'clipboard-write'], acceptDownloads: true });
  const page = await ctx.newPage(); const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', e => errors.push(String(e)));
  // Existing steps go straight to Settings and accept confirmations; the menu and the confirm panels have their own steps.
  const CONFIRMS = /^(delete|save-edit|moment-save|moment-delete|save-profile|import-paste|share-stop)$/;
  const act = async a => { await page.click(`[data-action="${a}"]`); if (a === 'nav:more') await page.click('[data-action="sub:settings"]'); else if (CONFIRMS.test(a) && await page.locator('#confirm-yes').count()) await page.click('#confirm-yes'); };
  const text = s => page.locator(s).first().innerText();
  const rows = () => page.locator('#view .row').count();
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('babycentre.v1')).data);
  const noOverflow = async n => { const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); ok(o <= 0, n + ' scrolls sideways by ' + o + 'px'); };
  global.__page = page;
  const shot = async n => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, n + '.png'), fullPage: false }); };
  const dob = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);

  await page.goto(URL);
  await step('first open shows a sample week, clearly marked', async () => {
    ok((await text('.banner')).includes('sample data')); ok(await rows() > 5); eq(await text('#top h1'), 'Sample baby');
    eq(await page.evaluate(() => localStorage.getItem('babycentre.v1')), null, 'sample data is not saved'); await noOverflow('home'); await shot('01-home-sample');
  });
  await step('refreshed Home: four square tiles, arrows on Left and Right, Last 24 hours kept, no Today so far card; More icons', async () => {
    await act('nav:home'); eq(await page.locator('.status > .stat').count(), 4); eq(await page.locator('.status > .stat.feed, .status > .stat.sleep, .status > .stat.diaper, .status > #tummy').count(), 4);
    ok(await page.evaluate(() => { const r = [...document.querySelectorAll('.status > .stat')].map(e => e.getBoundingClientRect()); return Math.abs(r[0].width - r[1].width) < 2 && Math.abs(r[0].top - r[1].top) < 2 && Math.abs(r[2].top - r[3].top) < 2 && r[2].top > r[0].top; }), 'two by two');
    ok((await page.locator('[data-action="breast:L"] svg path').getAttribute('d')).startsWith('M19 12H6'), 'left arrow'); ok((await page.locator('[data-action="breast:R"] svg path').getAttribute('d')).startsWith('M5 12h13'), 'right arrow');
    eq(await page.locator('#next-side').count(), 0, 'next side lives in the dock'); ok(/Next (around|feed is due)/.test(await text('.stat.feed')) && /(usual|typical) gap/.test(await text('.stat.feed')), await text('.stat.feed'));
    eq(await page.locator('#view .sec', { hasText: 'Today so far' }).count(), 0); eq(await page.locator('#rib').count(), 1); ok((await text('#rib-read')).includes('Slide a finger'));
    await page.click('[data-action="nav:more"]'); eq(await page.locator('#view .hub .bi').count(), 6, 'big tinted icons'); await noOverflow('more'); await act('nav:home');
  });
  await step('forecast card (1.19): after Last 24 hours, two time-first rows, details with the night-feed planner, Day/Night switch, Day ahead page', async () => {
    await act('nav:home');
    ok(await page.evaluate(() => { const r = document.getElementById('rib').closest('section'), f = document.getElementById('fc'); return !!(r && f && (r.compareDocumentPosition(f) & 4) && r.nextElementSibling === f); }), 'forecast right after Last 24 hours');
    eq(await text('#fc .fch b'), 'Day ahead'); ok((await text('#fc .vtg [aria-pressed="true"]')).includes('now'), 'the automatic view is marked now');
    const rowsOf = () => page.locator('#fc-rows .rr3 > span > b').allInnerTexts(), timeFirst = r => /^\d{1,2}:\d\d\s?[AP]M(–\d{1,2}:\d\d\s?[AP]M)? – Next /i.test(r);
    let r = await rowsOf(); eq(r.length, 2, 'collapsed to two rows'); ok(r.every(timeFirst), r.join(' | ')); ok(await page.locator('#fc-rows .ci svg').count() === 2, 'an icon per row');
    await act('fc-exp'); r = await rowsOf(); ok(r.length >= 3 && r.every(timeFirst), r.join(' | ')); ok(r.some(x => / – Next bedtime$/.test(x)), 'bedtime row');
    const nf0 = +(await text('#fc-nf .stp b')); ok(nf0 >= 1, 'learned night feeds');
    await act('fc-nf:-1'); eq(+(await text('#fc-nf .stp b')), nf0 - 1); eq((await stored()).plan.nf, nf0 - 1);
    await act('fc-nf:1'); eq(+(await text('#fc-nf .stp b')), nf0); eq((await stored()).plan.nf, null, 'back to his usual');
    ok(!/Over 6 hours|most babies still feed/.test(await text('#fc')), 'no alerts in the forecast (1.22.3)');
    const first0 = await text('#fc-fs small'); await act('fc-fs:1'); eq(await text('#fc-fs .fsv'), '+30m'); ok((await text('#fc-fs small')) !== first0, 'first feed moved');
    const pl = (await stored()).plan; eq(pl.fs, 30); eq(pl.day, await page.evaluate(() => { const d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }));
    await act('fc-fs:-1'); eq(await text('#fc-fs .fsv'), '0'); for (let i = 0; i < 25 && await page.locator('[data-action="fc-fs:1"]:not([disabled])').count(); i++) await act('fc-fs:1'); ok(/latest it can go/.test(await text('#fc-lim')), 'says why + stops'); while (await text('#fc-fs .fsv') !== '0') await act('fc-fs:-1'); eq((await stored()).plan.fs, 0);
    await act('fc-view:night'); eq(await text('#fc .fch b'), 'Night ahead'); ok((await text('#fc .find')).startsWith('Tonight: bedtime about'), await text('#fc .find')); r = await rowsOf(); ok(r[0].includes('Next bedtime') && r.every(timeFirst), r.join(' | '));
    const wakeT = async () => (await page.locator('#fc-rows .t-sun .tm').innerText()).trim(), w0 = await wakeT(); eq(await text('#fc-wk .fsv'), '0');
    await act('fc-wk:1'); eq(await text('#fc-wk .fsv'), '+30m'); ok((await wakeT()) !== w0, 'wake-up moved'); eq((await stored()).plan.wk, 30); ok((await text('#fc-rows .t-sun small')).includes('30m later than usual'));
    ok(await page.evaluate(() => { const zz = [...document.querySelectorAll('#fc-rows .t-zz .tm')].map(e => e.textContent); return zz.length === 1; }), 'one long stretch row');
    await act('fc-wk:-1'); eq(await text('#fc-wk .fsv'), '0'); eq(await wakeT(), w0); eq((await stored()).plan.wk, 0);
    await act('fc-view:day'); eq(await text('#fc .fch b'), 'Day ahead');
    await noOverflow('forecast card'); await shot('03-forecast');
    await page.click('#fc .more'); eq(await text('#top h1'), 'Day ahead'); eq(await page.evaluate(() => location.hash), '#ahead');
    ok(await page.locator('#fc-plan .pr').count() > 4, 'hour by hour'); ok(await page.locator('#fc-sum svg.chart .tipz').count() === 48, 'slide to read'); ok(await page.locator('#fc-act').count() && await page.locator('#fc-track').count(), 'activity windows and track record');
    ok((await text('#fc-act')).includes('Avoiding 11 AM–4 PM heat')); await act('fc-heat'); ok((await text('#fc-act')).includes('Not avoiding')); await act('fc-heat');
    ok(await page.locator('#nav [aria-current="page"][data-action="nav:home"]').count() === 1, 'Home stays lit in the menu'); await noOverflow('Day ahead'); await shot('04-day-ahead');
    await page.click('#top .back'); eq(await text('#top h1'), 'Sample baby'); await act('fc-exp');
  });
  await step('insights: week, month and since birth; a written summary; cards with a finding, chip and chart, worth-a-look first; detail pages; day timeline minimised', async () => {
    await act('nav:trends'); ok((await text('#ins-summary')).startsWith('This week in brief'), await text('#ins-summary')); ok(await page.locator('#ins-summary li').count() >= 1);
    const cards = await page.locator('#ins-cards > .icard').evaluateAll(b => b.map(x => x.id)); eq(cards.slice().sort().join(), 'icard-bed,icard-cry,icard-feeds,icard-growth,icard-pat,icard-sleep,icard-tummy,icard-wet', 'eight cards');
    ok(/This week in brief[\s\S]*\d better/.test(await text('#ins-summary')), 'better count'); ok(/avg \d+ min/.test(await text('#icard-tummy')) || (await page.locator('#icard-tummy text.v').count()) >= 1, 'average labelled');
    eq(await page.locator('#icard-sleep svg rect[fill="var(--gr)"]').count() > 0, true, 'the week before in grey'); ok(/a night · this week[\s\S]*a night · week before/.test(await text('#icard-feeds')), 'night feeds this week against the week before: ' + await text('#icard-feeds'));
    const looks = await page.locator('#ins-cards > .icard').evaluateAll(b => b.map(x => x.classList.contains('look'))); ok(looks.indexOf(false) < 0 || looks.slice(looks.indexOf(false)).every(x => !x), 'worth a look comes first: ' + looks);
    ok(/Tummy time[\s\S]*min aim at 2 months/.test(await text('#icard-tummy')), await text('#icard-tummy')); ok(/Includes mixed nappies/.test(await text('#icard-wet')));
    eq(await page.locator('#ins-cards rect.hit').count(), 0, 'tapping a card chart opens the card, not a day');
    eq(await page.locator('#day-min').count(), 1, 'day timeline minimised'); ok(/Last 24 hours · Sleep \d+h/.test(await text('#day-sum')), await text('#day-sum'));
    await act('idet:sleep'); eq(await text('#top h1'), 'Night sleep'); eq(await page.locator('#ins-summary').count(), 0, 'no repeated summary on a detail page'); eq(await page.locator('#ins-range').count(), 0, 'detail pages cover 12 weeks');
    ok(/Last 12 weeks/.test(await text('#ins-sleep')) && /Earlier weeks|Last \d weeks/.test(await text('#ins-sleep .foot')), 'twelve weeks');
    ok(/Sleep in 24 hours[\s\S]*Day sleep[\s\S]*Longest stretch[\s\S]*Awake between naps/.test(await text('#ins-related')), await text('#ins-related')); ok(await page.locator('#ins-sleep .dl').count() >= 2, 'changes against the week before');
    ok(/This week, day by day/.test(await text('#ins-sleep')), 'day by day'); eq(await page.locator('#ins-sleep .ichart rect.hit').count() >= 7, true, 'day-by-day bars open a day');
    ok(/What’s normal at \d+ weeks[\s\S]*14–17 hours in 24/.test(await text('#ins-normal')), await text('#ins-normal'));
    ok(/Nap sweet spot: 1h \d+m–1h \d+m awake/.test(await text('#ins-sweet')), await text('#ins-sweet')); await noOverflow('sleep detail'); await shot('31b-insights-sleep');
    await act('idet:'); eq(await text('#top h1'), 'Insights');
    await act('idet:feeds'); ok(/Feeds a day/i.test(await text('#ins-feed')) && /Left \/ right/i.test(await text('#ins-feed')) && /Cluster feeding/i.test(await text('#ins-feed')) && /1–3 times between 11 PM and 6 AM/.test(await text('#ins-normal'))); await act('idet:');
    await act('idet:wet'); ok(/Dirty a day/i.test(await text('#ins-nappy'))); ok(/about 6 or more wet nappies/.test(await text('#ins-normal'))); await act('idet:');
    await act('idet:bed'); ok(/First stretch[\s\S]*Earliest[\s\S]*Latest/.test(await text('#ins-related'))); eq(await page.locator('#ins-bed svg circle').count() > 0, true, 'bedtime dots'); await act('idet:');
    await act('idet:tummy'); eq(await text('#ins-aim .aim.cur b'), '2 months'); ok((await text('#ins-aim .aim.cur')).includes('15–30 min')); eq(await page.locator('#ins-aim .aim').count(), 6); ok(/aim rises to 30–60 minutes at 3 months/.test(await text('#ins-normal')), await text('#ins-normal')); await shot('31c-insights-tummy'); await act('idet:');
    await act('idet:pat'); ok((await text('#ins-patterns')).includes('Patterns in the last 30 days')); ok(/Longest sleep[\s\S]*Longest nap[\s\S]*Tummy streak/i.test(await text('#ins-bests')), await text('#ins-bests')); await act('idet:');
    await act('week:1'); ok((await text('#ins-summary')).startsWith('That week in brief')); await act('week:-1');
    await act('irange:m'); ok((await text('#ins-summary')).startsWith('Last 30 days in brief')); ok(await page.locator('#view svg.chart').count() >= 4);
    await act('irange:b'); ok(/^Since birth/i.test(await text('#ins-label')), await text('#ins-label')); ok(/compared with the first week you logged/.test(await text('#ins-summary')), await text('#ins-summary'));
    await act('irange:w'); ok((await text('#view')).includes('Learned from Sample baby’s own naps'), 'Plan ahead uses the sweet spot');
    await act('idet:feeds'); await page.locator('#ins-feed svg rect.hit').nth(1).click(); eq(await text('#top h1'), 'Insights', 'back on Insights'); ok(!/Last 24 hours/.test(await text('#day-label')), 'tapping a bar opens that day: ' + await text('#day-label'));
    await act('day-toggle'); eq(await page.locator('#day-min').count(), 1, 'Hide folds it again');
    await act('irange:b'); await noOverflow('insights since birth'); await shot('31-insights'); await act('irange:w'); await act('nav:home'); { const st = await text('#view .stat.sleep'); ok(/Asleep/i.test(st) || /sweet spot/i.test(st), 'Home names the sweet spot: ' + st); }
  });
  await step('refreshed Cry, Milestones and More: record ring, likely reasons from the day, progress ring, journal from both places', async () => {
    await page.click('[data-action="nav:cry"]'); ok(/Tap, then hold the phone near Sample baby|Tap to record Sample baby crying/.test(await text('.rech')), await text('.rech'));
    ok(/Likely right now[\s\S]*From Sample baby’s day/.test(await text('#cry-likely')), await text('#cry-likely')); ok(/(Last fed|Awake|Last nappy) .*(most likely|stands out)/i.test(await text('#cry-likely p')), await text('#cry-likely p'));
    ok(await page.locator('#cry-hist .row').count() <= 5, 'five recent checks'); await noOverflow('cry'); await shot('06a-cry-refresh');
    await page.click('[data-action="nav:milestones"]'); ok(/^\d+ of 12$/.test(await text('#ms-count'))); eq(await page.locator('.msring svg circle').count() >= 1, true, 'progress ring');
    ok(/not yet|Reached/.test(await text('.mslist')), 'reached date or category'); await page.click('#ms-journal'); eq(await text('#top h1'), 'Milestone journal'); await page.click('[data-action="sub:"]'); eq(await text('#top h1'), 'More');
    await page.click('[data-action="sub:growth"]'); eq(await text('#top h1'), 'Growth'); await page.click('[data-action="sub:"]'); eq(await text('#top h1'), 'More', 'growth goes back to More');
    await page.click('[data-action="search-open"]'); eq(await page.locator('#f-search').count(), 1); await page.click('[data-action="sheet-close"]'); await noOverflow('more'); await shot('08a-more-refresh'); await page.click('[data-action="nav:home"]');
  });
  await step('charts: a floating tooltip with the exact value (hover, or press and slide); a slide does not open the card; values under small charts', async () => {
    await page.click('[data-action="nav:trends"]'); const svg = page.locator('#icard-sleep svg.chart'); await svg.evaluate(e => e.scrollIntoView({ block: 'center' })); const bx = await svg.boundingBox();
    await page.mouse.move(bx.x + bx.width * 0.8, bx.y + bx.height * 0.6); ok(/^Night of \w{3}, .+: \d+h \d+m/.test(await text('#ctip')), await text('#ctip'));
    await page.mouse.move(bx.x + bx.width * 0.1, bx.y + bx.height * 0.6); ok(/\(period before\)/.test(await text('#ctip')), 'the week before is labelled: ' + await text('#ctip'));
    ok(/Slide along the chart/.test(await text('#icard-sleep .tipread')) || /Night of/.test(await text('#icard-sleep .tipread')), 'readout under a busy chart');
    const tb = await page.locator('#icard-tummy svg.chart').boundingBox(); await page.mouse.move(tb.x + tb.width * 0.5, tb.y + tb.height * 0.5); ok(/aim 15–30 min/.test(await text('#ctip')), 'aim in the tooltip: ' + await text('#ctip'));
    eq(await page.locator('#icard-tummy text.bv').count(), 7, 'a value under each day'); await page.mouse.move(1, 1);
    const y = bx.y + bx.height / 2, touch = (type, x) => page.evaluate(([type, x, y]) => document.elementFromPoint(x, y).dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 11, clientX: x, clientY: y, bubbles: true })), [type, x, y]);
    await touch('pointerdown', bx.x + 30); await touch('pointermove', bx.x + 120); await touch('pointermove', bx.x + 250); ok(/^Night of/.test(await text('#ctip')), 'slide shows the tooltip'); await touch('pointerup', bx.x + 250);
    await page.evaluate(([x, y]) => document.elementFromPoint(x, y).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })), [bx.x + 250, y]); eq(await text('#top h1'), 'Insights', 'a slide does not open the card');
    await page.evaluate(([x, y]) => document.elementFromPoint(x, y).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })), [bx.x + 250, y]); eq(await text('#top h1'), 'Night sleep', 'a tap does');
    ok(await page.locator('#view svg.chart .tipz').count() > 20, 'every chart on the page has tooltips'); await page.click('[data-action="idet:"]'); await page.click('[data-action="nav:home"]');
  });
  await step('fits narrow phones: no text or chevron outside its tile or card at 320 px', async () => {
    await page.setViewportSize({ width: 320, height: 760 });
    for (const v of ['home', 'trends', 'cry', 'milestones', 'more']) { await page.click('[data-action="nav:' + v + '"]'); await noOverflow(v + ' at 320');
      const bad = await page.evaluate(() => { const out = []; document.querySelectorAll('.stat,.card,.hub').forEach(c => { const cr = c.getBoundingClientRect(); c.querySelectorAll('.go,.pill,.ichip,b,span').forEach(e => { const r = e.getBoundingClientRect(); if (r.width && !e.closest('svg') && r.right > cr.right + 0.5) out.push((c.id || c.className) + ' > ' + (e.className || e.tagName) + ' ' + e.textContent.trim().slice(0, 20)); }); }); return out; });
      eq(bad.join(' | '), '', v + ' overflow'); }
    await page.setViewportSize({ width: 390, height: 844 }); await page.click('[data-action="nav:home"]');
  });
  await step('timeline shows today only; the back arrow walks through earlier days with the day, date and that day’s entries', async () => {
    ok(/^Today · \w{3}/.test(await text('#tl-when')), await text('#tl-when')); ok(await page.locator('[data-action="tl-day:-1"]').isDisabled(), 'cannot go past today');
    const today = await page.$$eval('#view .row .tm', r => r.length); ok(today > 0);
    await act('tl-day:1'); ok(/^Yesterday · /.test(await text('#tl-when')), await text('#tl-when')); ok(/\d+ feeds · sleep \d+h/.test(await text('#tl-sum')), await text('#tl-sum')); ok(await rows() > 5, 'a full day of sample entries');
    await act('tl-day:1'); ok(!/Today|Yesterday/.test(await text('#tl-when')), 'earlier days show just the date'); eq(await page.locator('[data-action="tl-today"]').count(), 1);
    await act('filter:sleep'); ok(/sleeps?$/.test(await text('#tl-sum')), 'filter applies within the day'); await shot('03g-tl-back');
    await act('tl-today'); ok(/^Today/.test(await text('#tl-when'))); await act('filter:all'); await page.evaluate(() => scrollTo(0, 0)); await noOverflow('timeline nav');
  });
  await step('every tab renders without sideways scroll', async () => {
    for (const v of ['trends', 'cry', 'milestones', 'more', 'home']) { await act('nav:' + v); await noOverflow(v); if (v !== 'home') await shot('02-' + v + '-sample'); }
    await act('nav:trends'); ok(await page.locator('#view svg.chart').count() >= 4); await act('week:1'); ok(await page.locator('#view svg.chart').count() >= 4, 'an earlier week has its own cards'); await act('week:-1'); await act('nav:home');
  });
  await step('About shows the version, build date and time, and opens the release notes', async () => {
    await act('nav:more'); const v = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
    ok((await text('#view')).includes('Baby Centre ' + v), 'version'); ok(/^Built \d{1,2} \w{3} \d{4}, \d{1,2}:\d{2}/.test(await text('#build')) || /^Built \w{3} \d{1,2}, \d{4}, \d{1,2}:\d{2}/.test(await text('#build')), await text('#build'));
    await act('notes-open'); ok((await text('#notes h3')).startsWith(v), 'newest notes first: ' + await text('#notes h3')); ok(await page.locator('#notes table').count() > 0, 'tables rendered'); await shot('22-notes'); await noOverflow('release notes');
    await act('sheet-close'); await act('nav:home');
  });
  await step('More is a menu; Settings holds sharing, baby, preferences, Excel, backup and About, with a back arrow', async () => {
    await page.click('[data-action="nav:more"]'); eq(await text('#top h1'), 'More'); eq(await page.locator('#view .hub').count(), 6); ok(/Tasks[\s\S]*Growth[\s\S]*Calendar[\s\S]*Vaccinations[\s\S]*Milestone journal[\s\S]*Settings/.test(await text('#view')), await text('#view')); eq(await page.locator('#view .srch[data-action="search-open"]').count(), 1, 'search bar');
    await shot('25-more-menu'); await page.click('[data-action="sub:settings"]'); eq(await text('#top h1'), 'Settings'); ok(await page.evaluate(() => document.querySelector('#view section').id === 'share'));
    for (const s of ['Baby', 'Bottle units', 'Appearance', 'Excel', 'Backup', 'About']) ok(/* headings are upper-cased on screen */ (await text('#view')).toUpperCase().includes(s.toUpperCase()), s);
    await page.click('[data-action="sub:"]'); eq(await text('#top h1'), 'More'); await act('nav:home');
  });
  await step('profile form validates, then replaces sample data', async () => {
    await act('profile-open'); await act('save-profile'); ok((await text('#sheet-err')).includes('name'));
    await page.fill('#f-name', 'Mia <b>'); await act('save-profile'); ok((await text('#sheet-err')).includes('date of birth'));
    await page.fill('#f-dob', dob); await act('save-profile');
    eq(await text('#top h1'), 'Mia <b>'); eq(await rows(), 0); eq(await page.locator('.banner').count(), 0);
    ok(/^8 weeks/.test(await text('header .age')), 'age label');
  });
  await step('breast feed: one tap starts, switch side, stop saves both sides', async () => {
    await act('breast:L'); ok((await text('.live.feed')).includes('left')); eq(await page.locator('.qa.on').count(), 1);
    await page.waitForTimeout(2200); ok(/0:0[1-9]/.test(await text('.live.feed .t')), 'timer runs');
    await act('breast:R'); ok((await text('.live.feed')).includes('right')); await page.waitForTimeout(1200);
    await act('feed-stop'); eq(await page.locator('.live.feed').count(), 0); eq(await rows(), 1);
    const e = (await stored()).events[0]; ok(e.end && e.lsec >= 1 && e.rsec >= 1 && e.side === 'R' && !e.segStart, JSON.stringify(e));
    eq(await page.locator('[data-action="breast:L"] .tag').count(), 1, 'left is tagged next'); eq((await text('#last-side')).toUpperCase(), 'RIGHT', 'last side shown'); ok(/^\s*LAST FEED\s*RIGHT/i.test(await text('.stat.feed .k')), await text('.stat.feed .k'));
  });
  await step('undo brings back the running feed, then finish it again', async () => {
    await act('undo'); eq(await page.locator('.live.feed').count(), 1); await act('feed-stop'); eq(await rows(), 1);
  });
  await step('pause stops the feed clock, resume continues on the same side, paused time is not counted', async () => {
    await act('breast:L'); await page.waitForTimeout(1200); await act('feed-pause');
    ok((await text('#feed-title')) === 'Paused on the left' && (await text('#feed-state')).startsWith('Since ')); const frozen = await text('.live.feed .t'); eq(await page.locator('[data-action="feed-resume"]').count(), 2, 'banner and dock both offer Resume');
    await page.waitForTimeout(2300); eq(await text('.live.feed .t'), frozen, 'clock stands still'); await page.reload(); eq(await text('.live.feed .t'), frozen, 'still paused after reopening'); await shot('02b-paused');
    await act('feed-resume'); ok((await text('#feed-title')) === 'Feeding on the left'); await page.waitForTimeout(1200); await act('feed-pause');
    await act('breast:R'); ok((await text('#feed-title')) === 'Feeding on the right', 'switching while paused resumes on the other side'); await page.waitForTimeout(1100);
    await act('feed-pause'); await page.waitForTimeout(1200); await act('feed-stop');
    const e = (await stored()).events.filter(x => x.kind === 'breast').sort((a, b) => a.start < b.start ? 1 : -1)[0];
    ok(e.end && !e.paused && !e.segStart && e.lsec >= 2 && e.lsec <= 3 && e.rsec >= 1 && e.rsec <= 2, 'only feeding time counted: ' + JSON.stringify(e));
    await page.locator('#view .row').first().click(); await act('delete'); eq(await rows(), 1);
  });
  await step('bottle: stepper and save in two taps', async () => {
    await act('bottle-open'); eq(await page.inputValue('#f-amount'), '120'); await act('amt:1'); await act('save-bottle'); eq((await text('#last-side')).toUpperCase(), 'BOTTLE', 'last feed was a bottle'); eq(await page.locator('[data-action="breast:L"] .tag').count(), 1, 'next breast side still tagged after a bottle');
    eq(await rows(), 2); ok((await text('#view .row')).includes('130 ml')); ok((await text('#snack')).includes('130 ml'));
  });
  await step('bottle timer: start with the amount, a titled card that survives a reload, finish with what was drunk, or discard', async () => {
    await act('bottle-open'); await page.fill('#f-amount', '150'); await act('bottle-start'); ok((await text('#snack')).includes('Bottle started · 150 ml'));
    eq(await text('#bottle-title'), 'Bottle feeding · 150 ml'); ok((await text('#bottle-run')).includes('Since ')); ok((await text('#dock')).includes('Done'), 'dock offers Done');
    await page.reload(); eq(await text('#bottle-title'), 'Bottle feeding · 150 ml', 'still running after a reload'); ok((await text('#view .row')).includes('Bottle now'));
    await act('bottle-discard'); eq(await page.locator('#bottle-run').count(), 0); eq(await rows(), 2);
    await act('bottle-open'); await act('bottle-start'); await page.waitForTimeout(1100); await page.click('#dock [data-action="bottle-open"]'); ok((await text('.sheet')).includes('How much was drunk?'));
    await page.fill('#f-amount', '110'); await act('bottle-finish'); ok((await text('#snack')).includes('Bottle finished · 110 ml')); eq(await page.locator('#bottle-run').count(), 0); eq(await rows(), 3);
    await page.locator('#view .row', { hasText: '110 ml' }).first().click(); await act('delete'); eq(await rows(), 2);
  });
  await step('sleep timer survives a reload, then saves', async () => {
    await act('sleep-toggle'); eq(await page.locator('#sleep-run').count(), 1);
    const outline = sel => page.evaluate(s => getComputedStyle(document.querySelector(s)).boxShadow, sel);
    ok(/inset/.test(await outline('#sleep-run')), 'running sleep card has an outline');
    await act('breast:L'); ok(/inset/.test(await outline('.live.feed')), 'running feed card has an outline'); await act('undo'); eq(await page.locator('.live.feed').count(), 0);
    await page.reload();
    eq(await page.locator('#sleep-run').count(), 1); eq(await text('#top h1'), 'Mia <b>'); ok((await text('#stat-sleep')).startsWith('Asleep'));
    await act('sleep-toggle'); eq(await page.locator('#sleep-run').count(), 0); eq(await rows(), 3); ok((await text('#stat-sleep')).startsWith('Awake'));
  });
  await step('nappy: two taps, undo removes it', async () => {
    await act('diaper-open'); await act('diaper:both'); eq(await rows(), 4); ok((await text('.stat.diaper')).includes('1 today'));
    await act('undo'); eq(await rows(), 3); await act('diaper-open'); await act('diaper:wet'); eq(await rows(), 4);
  });
  await step('edit an entry, with validation; delete and undo', async () => {
    await page.locator('#view .row', { hasText: 'Bottle' }).click(); await page.fill('#f-amount', '0'); await act('save-edit'); ok((await text('#sheet-err')).includes('amount'));
    await page.fill('#f-amount', '150'); await act('save-edit'); ok((await text('#view')).includes('150 ml'));
    await page.locator('#view .row', { hasText: 'Bottle' }).click(); await act('delete'); eq(await rows(), 3); await act('undo'); eq(await rows(), 4);
  });
  await step('add a past sleep; rejects wake before start and future times', async () => {
    const inp = t => { const d = new Date(t), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
    await act('add-open'); await act('add-kind:sleep');
    await page.fill('#f-start', inp(Date.now() - 3 * 36e5)); await page.fill('#f-end', inp(Date.now() - 4 * 36e5)); await act('save-edit'); ok((await text('#sheet-err')).includes('after the start'));
    await page.fill('#f-end', inp(Date.now() + 2 * 36e5)); await act('save-edit'); ok((await text('#sheet-err')).includes('future'));
    await page.fill('#f-end', inp(Date.now() - 2 * 36e5)); await act('save-edit'); eq(await rows(), 5);
    await act('add-open'); await act('add-kind:breast'); await page.fill('#f-l', '12'); await page.fill('#f-r', '0'); await act('save-edit'); eq(await rows(), 6);
    await act('add-open'); await act('add-kind:solids'); await page.fill('#f-note', 'Banana'); await act('save-edit'); ok((await text('#view')).includes('Banana'));
    await noOverflow('home with data'); await shot('03-home-own');
  });
  await step('edits and deletes ask first: the changes are listed, Back keeps what was typed, Keep cancels; no-change saves just close', async () => {
    await page.locator('#view .row', { hasText: 'Bottle' }).first().click(); await page.click('[data-action="save-edit"]'); ok((await text('#snack')).includes('No changes'), 'nothing changed: no question');
    await page.locator('#view .row', { hasText: 'Bottle' }).first().click(); await page.fill('#f-amount', '170'); await page.click('[data-action="save-edit"]');
    ok(/Amount: 150 ml → 170 ml/.test(await text('#confirm-lines')), await text('#confirm-lines')); await shot('26-confirm-edit');
    await page.click('#confirm-no'); eq(await page.inputValue('#f-amount'), '170', 'Back keeps the typed value'); await page.click('[data-action="save-edit"]'); await page.click('#confirm-yes');
    ok((await text('#view')).includes('170 ml')); await act('undo'); ok((await text('#view')).includes('150 ml'), 'undo after a confirmed edit');
    await page.locator('#view .row', { hasText: 'Bottle' }).first().click(); await page.click('[data-action="delete"]'); ok((await text('#confirm-lines')).includes('Bottle'));
    await page.click('#confirm-no'); await act('sheet-close'); ok((await text('#view')).includes('150 ml'), 'Back: not deleted');
    await act('nav:more'); await act('units:oz'); ok((await text('#snack')).includes('Bottle units: ounces')); await act('undo'); eq(await page.getAttribute('[data-action="units:ml"]', 'aria-pressed'), 'true', 'units undo'); await act('nav:home');
  });
  await step('growth: More → Development tracker → Growth; ask boy/girl, check entries, percentile, same-day update, edit and delete ask first; not in the care timeline', async () => {
    const go = async a => page.click(`[data-action="${a}"]`);
    await go('nav:more'); await go('sub:growth'); eq(await text('#top h1'), 'Growth');
    ok((await text('#g-sex')).includes('Boy or girl'), 'asks for sex'); await go('gsex:f'); eq(await page.locator('#g-sex').count(), 0);
    await go('growth-new'); await page.fill('#f-gwt', '50'); await go('growth-save'); ok((await text('.sheet')).includes('Weight looks wrong'), 'out of range');
    await page.fill('#f-gwt', ''); await go('growth-save'); ok((await text('.sheet')).includes('at least one'), 'empty');
    await page.fill('#f-gwt', '4100'); await page.fill('#f-ghc', '37'); await go('growth-save'); ok((await text('#snack')).includes('Measurement saved'));
    ok(/weight percentile: \w+/.test(await text('#g-pct')), await text('#g-pct')); ok((await text('#view')).includes('4.1 kg')); eq(await page.locator('#g-chart circle:not(.tipz)').count(), 1); eq(await page.locator('#g-chart circle.tipz').count(), 1, 'tooltip on the point'); await shot('27-growth');
    await go('growth-new'); await page.fill('#f-glen', '55'); await go('growth-save'); ok(/Length: none → 55 cm/.test(await text('#confirm-lines')), await text('#confirm-lines')); await page.click('#confirm-yes');
    eq(await page.locator('[data-action^="growth-edit:"]').count(), 1, 'same day merged'); await go('gtab:len'); ok((await text('#view')).includes('55 cm'));
    await go('gtab:sum'); ok(/Weight[\s\S]*4\.1 kg[\s\S]*Head[\s\S]*37 cm/.test(await text('#view')), await text('#view')); ok((await text('#view')).includes('girls')); ok(/^Overall: /.test(await text('#g-head')), await text('#g-head')); ok(/Weight for length \w+ percentile/.test(await text('#g-meaning')), 'weight-for-length line'); ok((await text('#g-disclaimer')).includes('not a diagnosis'));
    await go('gtab:wt'); await page.locator('[data-action^="growth-edit:"]').first().click(); await page.fill('#f-gwt', '4.2'); await go('growth-save');
    ok(/Weight: 4\.1 kg → 4\.2 kg/.test(await text('#confirm-lines'))); await page.click('#confirm-no'); eq(await page.inputValue('#f-gwt'), '4.2'); await go('growth-save'); await page.click('#confirm-yes'); ok((await text('#view')).includes('4.2 kg'));
    await page.locator('[data-action^="growth-edit:"]').first().click(); await go('growth-delete'); await page.click('#confirm-yes'); ok((await text('#snack')).includes('deleted')); await act('undo'); ok((await text('#view')).includes('4.2 kg'), 'undo delete');
    await go('sub:'); ok(/Latest 4\.2 kg/.test(await text('#dev-growth')), await text('#dev-growth')); eq(await text('#top h1'), 'More');
    await go('nav:home'); ok(!(await text('#view')).includes('Growth'), 'not in the care timeline'); await noOverflow('growth');
  });
  await step('search: one search icon on every page finds notes by words, highlights them, and opens the entry', async () => {
    const go = async a => page.click(`[data-action="${a}"]`), ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    await go('nav:more'); await go('sub:growth'); await go('growth-new'); await page.fill('#f-gday', ymd(new Date(Date.now() - 864e5))); await page.fill('#f-gwt', '4.15'); await page.fill('#f-gnote', 'Weighed at KK Ampang by Dr Lim'); await go('growth-save');
    await page.click('#search-btn'); eq(await page.evaluate(() => document.activeElement.id), 'f-search'); await page.fill('#f-search', 'd'); ok((await text('#search-out')).includes('at least 2 letters'));
    await page.fill('#f-search', 'dr LIM'); ok(/1 result[\s\S]*Growth · 1[\s\S]*Measurement/i.test(await text('#search-out')), await text('#search-out')); eq(await page.locator('#search-out mark').count(), 2, 'both words highlighted');
    await page.fill('#f-search', 'mpang'); ok((await text('#search-out')).includes('Ampang'), 'falls back to matches inside words'); await page.fill('#f-search', 'zzzz'); ok((await text('#search-out')).includes('Nothing found'));
    await page.fill('#f-search', 'ampang'); await page.locator('.sres').first().click(); eq(await page.inputValue('#f-gnote'), 'Weighed at KK Ampang by Dr Lim', 'opens the entry');
    await go('growth-delete'); await page.click('#confirm-yes'); await page.click('#search-btn'); eq(await page.inputValue('#f-search'), 'ampang', 'remembers the last search'); ok((await text('#search-out')).includes('Nothing found'), 'deleted entries disappear');
    await act('sheet-close'); await go('sub:'); await noOverflow('search'); await go('nav:home');
  });
  await step('appointments: calendar and list, questions, validation, Home reminder, confirmed edits, copyable visit summary, measurements from a visit, delete', async () => {
    const go = async a => page.click(`[data-action="${a}"]`), ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const tom = new Date(Date.now() + 864e5), yst = new Date(Date.now() - 864e5);
    await go('nav:more'); await go('sub:appts'); eq(await text('#top h1'), 'Calendar'); ok((await text('#appt-day')).includes('No appointments'));
    const m0 = await text('#cal-month'); await go('amonth:1'); ok(await text('#cal-month') !== m0, 'next month'); await go('amonth:-1'); eq(await text('#cal-month'), m0);
    await go('appt-qs'); ok((await text('#snack')).includes('Add it first')); eq(await page.inputValue('#f-aday'), ymd(tom)); eq(await page.evaluate(() => document.activeElement.id), 'f-aqs');
    await page.fill('#f-aqs', 'Fever after vaccines?\nHow much milk?'); await go('appt-save'); ok((await text('.sheet')).includes('reason, place or doctor'), 'needs a reason, place or doctor');
    await page.fill('#f-areason', '2-month vaccines'); await page.fill('#f-aplace', 'KK Bangsar'); await page.fill('#f-atime', '10:30'); await go('appt-save'); ok((await text('#snack')).includes('Appointment saved'));
    ok((await text('#appt-next')).includes('tomorrow') && (await text('#appt-next')).includes('2-month vaccines'), await text('#appt-next')); ok((await text('#appt-day')).includes('2 questions to ask'), await text('#appt-day'));
    eq(await page.locator('.cd i').count() >= 1, true, 'dot on the day'); await shot('28-appointments');
    await go('nav:home'); ok(/Tomorrow, 10:30/.test(await text('#appt-banner')), await text('#appt-banner')); await page.click('#appt-banner');
    await page.fill('#f-anote', 'Bring the pink book'); await go('appt-save'); ok((await text('#confirm-lines')).includes('Notes changed')); await page.click('#confirm-yes'); ok((await text('#snack')).includes('updated'));
    await page.click('#appt-banner'); await go('appt-save'); ok((await text('#snack')).includes('No changes'));
    await page.click('#appt-banner'); await go('appt-copy'); const sum = await page.evaluate(() => navigator.clipboard.readText());
    ok(/^Visit summary: Mia/.test(sum) && sum.includes('KK Bangsar') && sum.includes('- Fever after vaccines?') && sum.includes('Notes\nBring the pink book') && !/Daily average/.test(sum), sum); await act('sheet-close'); // no complete day was logged before today, so no daily average
    await go('nav:more'); ok(/^Next: Tomorrow/.test(await text('#dev-appt')), await text('#dev-appt')); await go('sub:appts');
    await go('aday:' + ymd(yst)); await go('appt-new'); eq(await page.inputValue('#f-aday'), ymd(yst)); await page.fill('#f-adoc', 'Dr Lim'); await go('appt-save');
    await go('aview:list'); ok((await text('#appt-past')).includes('Dr Lim') && (await text('#appt-up')).includes('2-month vaccines'));
    await page.locator('#appt-past .row').first().click(); await go('appt-growth'); eq(await page.inputValue('#f-gday'), ymd(yst), 'measurement dated on the visit'); await act('sheet-close');
    await page.locator('#appt-past .row').first().click(); await go('appt-delete'); await page.click('#confirm-yes'); ok((await text('#appt-past')).includes('No past')); await act('undo'); ok((await text('#appt-past')).includes('Dr Lim'), 'undo');
    for (const id of ['#appt-past', '#appt-up']) { await page.locator(id + ' .row').first().click(); await go('appt-delete'); await page.click('#confirm-yes'); }
    await noOverflow('appointments'); await go('aview:cal'); await go('nav:home'); eq(await page.locator('#appt-banner').count(), 0);
  });
  await step('vaccinations: KKM schedule with status, record and edit a dose, optional and custom vaccines, card photo, KKM chart and link, record from a visit', async () => {
    const go = async a => page.click(`[data-action="${a}"]`), ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const yst = ymd(new Date(Date.now() - 864e5));
    await go('nav:more'); ok(/0 of 14 KKM doses given/.test(await text('#view')), 'girl: 14 doses incl. HPV'); await go('sub:vax'); eq(await text('#top h1'), 'Vaccinations');
    ok((await text('#view')).includes('HPV'), 'HPV listed for a girl'); ok(!(await page.locator('#view .row .ti').allInnerTexts()).some(t => /^(Measles|JE)\b/.test(t)), 'no Sabah/Sarawak-only vaccines');
    await go('vax-open:bcg'); ok((await text('#vax-info')).includes('tuberculosis')); await page.fill('#f-vday', '2020-01-01'); await go('vax-save'); ok((await text('.sheet')).includes('before your baby was born'));
    await page.fill('#f-vday', '2099-01-01'); await go('vax-save'); ok((await text('.sheet')).includes('in the future'));
    await page.fill('#f-vday', yst); await page.fill('#f-vwhere', 'Hospital Ampang'); await go('vax-save'); ok((await text('#snack')).includes('Recorded: BCG single dose'));
    ok((await text('#vax-sum')).includes('1 of 14')); ok(/BCG · Single dose\s*\n?.*Given/.test(await text('#view')) || (await page.locator('.vst.given').count()) === 1, 'shown as given');
    await go('vax-open:bcg'); eq(await page.locator('[data-action="vax-delete"]').count(), 1, 'opens the record'); await page.fill('#f-vbatch', 'X1'); await go('vax-save'); ok((await text('#confirm-lines')).includes('Batch: none → X1')); await page.click('#confirm-yes');
    await go('vax-opt'); await go('vax-save'); ok((await text('.sheet')).includes('Choose the vaccine')); await go('vopt:x'); await go('vax-save'); ok((await text('.sheet')).includes('name of the vaccine'));
    await page.fill('#f-vname', 'Dengue'); await page.fill('#f-vdose', 'Dose 1'); await go('vax-save'); await go('vtab:given'); ok(/Dengue · Dose 1[\s\S]*Optional/.test(await text('#vax-given')), await text('#vax-given'));
    eq(await page.getAttribute('#card-cam', 'capture'), 'environment'); await go('vtab:card'); eq(await page.locator('[data-action="card-cam"]').count() + await page.locator('[data-action="card-add"]').count(), 2, 'camera and gallery'); await page.setInputFiles('#card-file', path.join(ROOT, 'icon-512.png')); await page.waitForSelector('#vax-cards img'); ok((await page.getAttribute('#vax-cards img', 'src')).startsWith('data:image/jpeg'));
    await page.click('#vax-cards .vcard'); await page.fill('#f-cnote', 'Page 2'); await go('card-save'); ok((await text('#vax-cards')).includes('Page 2'));
    await page.click('#vax-cards .vcard'); await go('card-delete'); await page.click('#confirm-yes'); eq(await page.locator('#vax-cards img').count(), 0); await act('undo'); eq(await page.locator('#vax-cards img').count(), 1, 'undo brings the photo back');
    await go('vtab:kkm'); ok((await text('#view .seg')).includes('KKM info')); await page.waitForFunction(() => document.getElementById('kkm-img').naturalWidth > 1000);
    await go('view-kkm'); ok(await page.isVisible('#viewer')); await page.dblclick('#viewer', { position: { x: 195, y: 420 } }); ok((await page.getAttribute('#viewer-img', 'style')).includes('scale(2.5)'), 'double-tap zooms'); await page.keyboard.press('Escape'); ok(await page.isHidden('#viewer'), 'closes'); ok((await page.getAttribute('#kkm-link', 'href')).startsWith('https://www.malaysia.gov.my/')); await shot('29-kkm');
    await go('sub:'); await go('sub:appts'); await go('aday:' + yst); await go('appt-new'); await page.fill('#f-aplace', 'KK Ampang'); await go('appt-save');
    await page.locator('#appt-day .row').first().click(); await go('appt-vax'); ok((await text('#vax-visit')).includes('KK Ampang')); await go('vax-open:hepb0'); eq(await page.inputValue('#f-vday'), yst); eq(await page.inputValue('#f-vwhere'), 'KK Ampang'); await go('vax-save'); await go('vax-visit-done');
    await go('sub:'); await go('sub:appts'); await go('aday:' + yst); await page.locator('#appt-day .row').first().click(); await go('appt-copy');
    ok(/Vaccines given\n- BCG \(single dose\), batch X1\n- Hepatitis B \(birth dose\)/.test(await page.evaluate(() => navigator.clipboard.readText())), await page.evaluate(() => navigator.clipboard.readText()));
    await go('appt-delete'); await page.click('#confirm-yes');
    // tidy up so later steps see the same log as before
    await go('sub:'); await go('sub:vax'); await go('vtab:card'); await page.click('#vax-cards .vcard'); await go('card-delete'); await page.click('#confirm-yes'); await go('vtab:given');
    while (await page.locator('#vax-given .row').count()) { await page.locator('#vax-given .row').first().click(); await go('vax-delete'); await page.click('#confirm-yes'); }
    await noOverflow('vaccinations'); await go('vtab:sched'); await go('nav:home');
  });
  await step('tasks: add from a quick pick, Home card with Done/Later/Skip, name asked once, missed ones closed, Today/Upcoming/History, edit, pause, calendar file, delete', async () => {
    const go = async a => page.click(`[data-action="${a}"]`), hhmm = t => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }, ymd = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    eq(await page.locator('#task-card').count(), 0, 'no tasks: no card');
    await go('nav:more'); await go('sub:tasks'); eq(await text('#top h1'), 'Tasks'); ok((await text('#tasks-empty')).includes('No tasks yet'));
    await go('task-new'); await go('task-save'); ok((await text('.sheet')).includes('Give the task a name'));
    await go('tpick:1'); eq(await page.inputValue('#f-tname'), 'Vitamin drops'); eq(await page.getAttribute('[data-action="tfrom:schedule"]', 'aria-pressed'), 'true', 'drops count from the schedule');
    await page.fill('#f-tday', ymd(Date.now())); await page.fill('#f-tt0', hhmm(Date.now() - 20 * 6e4)); await page.fill('#f-tnote', '1 ml'); await go('task-save'); ok((await text('#snack')).includes('Added: Vitamin drops'));
    await go('task-new'); await go('tpick:0'); eq(await page.getAttribute('[data-action="tfrom:done"]', 'aria-pressed'), 'true', 'bath counts from when done'); ok((await text('#t-prev')).includes('Every 2 days'));
    await page.fill('#f-tday', ymd(Date.now() - 2 * 864e5)); await go('task-save');
    await go('ttab:all'); ok(/Bath time[\s\S]*Every 2 days[\s\S]*Vitamin drops[\s\S]*Daily at/.test(await text('#tasks-all')), await text('#tasks-all'));
    const cols = await page.$$eval('#tasks-all .dot.task', d => d.map(x => (x.className.match(/tc\d/) || [''])[0])); ok(cols.length === 2 && cols[0] && cols[0] !== cols[1], 'each task gets its own colour: ' + cols);
    ok(/^Today · \d/.test(await text('#ttab-today')), 'Today tab shows how many are open: ' + await text('#ttab-today'));
    await go('nav:home'); const card = () => text('#task-card'), item = n => page.locator('#task-card .trow', { hasText: n });
    ok(/Tasks · 2 due/i.test(await card()), await card()); ok((await page.getAttribute('#task-card', 'class')).includes(' on'), 'outlined while tasks are due'); ok(/\d+m late/.test(await item('Vitamin drops').innerText()) && !(await card()).includes('1 ml'), 'compact: time and lateness only, details on the Tasks page: ' + await card()); ok((await item('Bath time').innerText()).includes('1 missed'), 'the first bath was missed'); await shot('30-tasks-card');
    await item('Vitamin drops').locator('[data-action^="task-done:"]').click(); eq(await page.locator('.sheet').count(), 0, 'no "who are you" question'); ok((await text('#snack')).includes('Vitamin drops done'), await text('#snack'));
    eq(await item('Vitamin drops').count(), 0, 'vitamin drops ticked'); await act('undo'); eq(await item('Vitamin drops').count(), 1, 'undo puts it back');
    await item('Vitamin drops').locator('[data-action^="task-later:"]').click(); await go('tlater:60'); ok((await text('#snack')).includes('moved to Today'));
    await item('Bath time').locator('[data-action^="task-done:"]').click(); ok((await text('#snack')).includes('Bath time done'));
    ok(/Next up[\s\S]*Vitamin drops[\s\S]*Today/.test(await text('#task-next')), await card()); ok(!(await page.getAttribute('#task-card', 'class')).includes(' on'), 'no outline when nothing is due');
    await go('tasks-open'); ok(/Vitamin drops[\s\S]*Later ·/.test(await text('#tasks-today')), await text('#tasks-today')); ok(/Bath time[\s\S]*Done · \d/.test(await text('#tasks-today')), 'no Claude account in the installed app, so no name');
    await page.locator('#tasks-today [data-action^="task-done:"]').first().click(); ok(/Vitamin drops[\s\S]*Done · \d/.test(await text('#tasks-today')), 'ticked from the Today list');
    await go('ttab:up'); ok((await text('#view')).includes('Bath time'), 'next bath is upcoming');
    await go('ttab:hist'); eq(await page.locator('.week span b').count(), 14, 'a date under each day'); eq(await page.locator('.week span.now').count(), 2, 'today is marked'); ok(/Bath time[\s\S]*Done on 1 day this week/.test(await text('#view')), await text('#view')); eq(await page.locator('.week i.x').count() >= 1, true, 'the missed bath shows red');
    await go('ttab:all'); await page.locator('#tasks-all .row', { hasText: 'Vitamin drops' }).click(); await go('tkind:days'); await page.fill('#f-tn', '3'); await go('tcol:4'); await go('task-save'); ok((await text('#confirm-lines')).includes('→ Red'), 'colour change listed');
    ok((await text('#confirm-lines')).includes('Schedule: Daily') && (await text('#confirm-lines')).includes('Every 3 days')); await page.click('#confirm-yes');
    await page.locator('#tasks-all .row', { hasText: 'Vitamin drops' }).click(); await go('tpause:1'); await go('task-save'); ok((await text('#confirm-lines')).includes('Paused')); await page.click('#confirm-yes'); ok((await text('#tasks-all')).includes('Paused'));
    await page.locator('#tasks-all .row', { hasText: 'Bath time' }).click(); const [dl] = await Promise.all([page.waitForEvent('download'), go('task-cal')]); eq(dl.suggestedFilename(), 'Bath time.ics');
    const ics = fs.readFileSync(await dl.path(), 'utf8'); ok(/BEGIN:VEVENT[\s\S]*RRULE:FREQ=DAILY;INTERVAL=2[\s\S]*BEGIN:VALARM/.test(ics), ics);
    await go('task-delete'); ok((await text('#confirm-lines')).includes('history')); await page.click('#confirm-yes'); ok(!(await text('#tasks-all')).includes('Bath time'));
    await go('sub:'); await go('sub:settings'); eq(await text('#me-name'), 'Not set', 'optional name, never asked for');
    // Calendar (1.20): the task on its day, with its state and who ticked it
    await go('sub:'); await go('sub:appts'); await go('aday:' + ymd(new Date())); ok(await page.locator('#cal-tasks .row').count() >= 1, 'tasks on the day'); ok(/Done|Skipped|Due|Not ticked|Missed|Postponed/.test(await text('#cal-tasks')), await text('#cal-tasks'));
    await page.click('#top .back'); await go('sub:tasks'); await go('ttab:all'); await page.locator('#tasks-all .row').first().click(); await go('task-delete'); await page.click('#confirm-yes');
    eq(await page.evaluate(() => JSON.parse(localStorage.getItem('babycentre.v1')).data.events.filter(e => e.type === 'task' || e.type === 'tlog').length), 0, 'tasks and their history removed');
    await noOverflow('tasks'); await go('nav:home'); eq(await page.locator('#task-card').count(), 0);
  });
  await step('calendar (1.20): Monday first, week column (his age, or calendar weeks), today circled, age on hover, each day in full, family dates, phone calendar files, look ahead', async () => {
    const go = async a => page.click(`[data-action="${a}"]`), ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const st0 = await stored(), dob = st0.baby.dob, name = st0.baby.name, today = new Date(), ydst = new Date(Date.now() - 864e5);
    await go('nav:more'); await go('sub:appts'); eq(await text('#top h1'), 'Calendar'); eq((await page.locator('#appt-cal .dow').allInnerTexts()).join(''), 'WkMTWTFSS', 'Monday first, Sunday last, with the week column'); eq(await page.locator('#appt-cal .calleg').innerText().then(t => /Given/.test(t)), false, 'no Given key'); eq(await page.locator('#appt-cal .k-vaxok').count(), 0);
    const days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(dob + 'T00:00')) / 864e5), want = name + ' is ' + (Math.floor(days / 7) ? Math.floor(days / 7) + ' weeks' + (days % 7 ? ' and ' + (days % 7) + ' day' + (days % 7 === 1 ? '' : 's') : '') : days + ' days');
    eq(await text('#cal-agecard b'), want); eq(await page.locator('#appt-cal .cd.today').getAttribute('data-age'), ymd(today), 'today circled');
    await go('aday:' + ymd(new Date(Date.now() - 864e5))); ok((await page.locator('#appt-cal .cd.today .cn').evaluate(e => getComputedStyle(e).boxShadow)).includes('inset'), 'today has a ring when another day is picked'); await go('aday:' + ymd(today));
    await page.locator('#appt-cal .cd.today').hover(); const mo = (await text('#cal-agecard .note')).match(/· (\d+) month/)[1], wantM = want + (+mo ? ' (' + mo + ' month' + (mo === '1' ? '' : 's') + ')' : ''); ok((await text('#cal-tip')).endsWith(wantM), 'hover a day'); ok((await text('#cal-read')).includes(wantM)); eq(await text('#cal-dayage'), wantM, 'months under the day heading (1.22.4)');
    const wk = await page.locator('#appt-cal .cwk').allInnerTexts(), b0 = new Date(dob + 'T12:00'), sunB = new Date(b0.getFullYear(), b0.getMonth(), b0.getDate() - (b0.getDay() + 6) % 7), sunT = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (today.getDay() + 6) % 7);
    const rowT = await page.locator('#appt-cal .cd.today').evaluate(e => { let p = e; while (p && !p.classList.contains('cwk')) p = p.previousElementSibling; return p.textContent; });
    eq(rowT, String(Math.round((sunT - sunB) / 864e5 / 7)), 'week of life: the birth week is 0, each Monday starts the next (' + wk.join(',') + ')');
    await page.locator('#appt-cal .cwk').nth(1).hover(); ok(/ – /.test(await text('#cal-tip')), 'a week shows its age range: ' + await text('#cal-tip')); await page.locator('#appt-cal .cwk').last().hover(); ok(/ – .* \((\d+–)?\d+ months?\)$/.test(await text('#cal-read')), 'with months (1.22.4): ' + await text('#cal-read'));
    await go('cal-wk:cal'); const cw = await page.locator('#appt-cal .cwk').allInnerTexts(); ok(cw.every(x => +x >= 1 && +x <= 53), cw.join(',')); eq((await stored()).settings.calWk, 'cal');
    await page.reload(); await go('nav:more'); await go('sub:appts'); eq((await page.locator('#appt-cal .cwk').allInnerTexts()).join(), cw.join(), 'kept after reload'); await go('cal-wk:age');
    // a past day from the log, and its timeline
    await go('aday:' + ymd(ydst)); ok((await text('#cal-log')).includes('That day from the log'), await text('#cal-log')); ok(await page.locator('#cal-dev').count() === 1 && (await text('#cal-dev')).includes('Around'), 'development guide');
    await go('aday:' + ymd(today)); ok((await text('#cal-log')).includes('Today so far'), await text('#cal-log')); await page.click('#cal-log [data-action^="cal-tl:"]'); ok((await text('#tl-when')).startsWith('Today'), 'opens the day on the timeline');
    // family dates: add, show on the day, the agenda and search, not as an appointment on Home; edit asks first; delete with undo
    await go('nav:more'); await go('sub:appts'); await go('aday:' + ymd(today)); await go('fam-new'); eq(await page.inputValue('#f-fday'), ymd(today));
    await go('fam-save'); ok((await text('.sheet')).includes('Enter what'), 'needs a title'); await page.fill('#f-ftitle', 'Grandma visits'); await page.fill('#f-funtil', ymd(new Date(Date.now() + 2 * 864e5))); await go('fam-save'); ok((await text('#snack')).includes('Family date saved'));
    ok((await text('#cal-fam')).includes('Grandma visits')); eq(await page.locator('#appt-cal .k-fam').count(), 0, 'no family dot'); ok(!/Family/.test(await text('#appt-cal .calleg')), 'no Family key');
    const hue = c => page.locator('#appt-cal .calleg .' + c).first().evaluate(e => getComputedStyle(e).backgroundColor); const cols = [await hue('k-appt'), await hue('k-task'), await hue('k-vaxdue'), await hue('k-ms')]; eq(new Set(cols).size, 4, 'four different colours: ' + cols.join(' '));
    const fe = (await stored()).events.find(e => e.reason === 'Grandma visits'); eq(fe.type, 'appt'); eq(fe.kind, 'fam'); eq(fe.allDay, true); eq(fe.until, ymd(new Date(Date.now() + 2 * 864e5)));
    await page.locator('#cal-fam .row').click(); const [fd] = await Promise.all([page.waitForEvent('download'), go('fam-ics')]); const fics = fs.readFileSync(await fd.path(), 'utf8'); ok(/DTSTART;VALUE=DATE:/.test(fics) && fics.includes('SUMMARY:Grandma visits'), fics);
    await page.fill('#f-ftitle', 'Grandma and Grandpa visit'); await go('fam-save'); ok((await text('#confirm-lines')).includes('What:')); await page.click('#confirm-yes'); ok((await text('#snack')).includes('updated'));
    await go('aview:list'); ok((await text('#cal-fam-up')).includes('Grandma and Grandpa visit')); ok(!(await text('#appt-up')).includes('Grandma'), 'not listed as an appointment');
    await go('nav:home'); eq(await page.locator('#appt-banner', { hasText: 'Grandma' }).count(), 0, 'no appointment reminder for a family date');
    await go('nav:more'); await go('sub:appts'); await go('aview:list'); await page.locator('#cal-fam-up .row').click(); await go('fam-delete'); await page.click('#confirm-yes'); ok((await text('#cal-fam-up')).includes('No family dates')); await act('undo'); ok((await text('#cal-fam-up')).includes('Grandma'), 'undo');
    // the vaccine schedule and an appointment to the phone calendar
    const [vd] = await Promise.all([page.waitForEvent('download'), page.click('#view [data-action="vax-ics"]')]); const vics = fs.readFileSync(await vd.path(), 'utf8'); ok((vics.match(/BEGIN:VEVENT/g) || []).length >= 3 && vics.includes('BEGIN:VALARM'), 'vaccine schedule file');
    await go('appt-new'); await page.fill('#f-areason', 'Hearing check'); await page.fill('#f-atime', '11:15'); await go('appt-save'); await page.locator('#view .row', { hasText: 'Hearing check' }).first().click();
    const [ad] = await Promise.all([page.waitForEvent('download'), go('appt-ics')]); const aics = fs.readFileSync(await ad.path(), 'utf8'); ok(aics.includes('SUMMARY:Hearing check') && /DTSTART:\d{8}T111500/.test(aics) && aics.includes('TRIGGER:-PT60M'), aics);
    await go('appt-delete'); await page.click('#confirm-yes');
    // look ahead: age on any date, and when he reaches the next ones
    await go('aview:ahead'); const d100 = new Date(new Date(dob + 'T12:00').getTime() + 100 * 864e5); await page.fill('#f-ageon', ymd(d100)); await page.locator('#f-ageon').dispatchEvent('change');
    eq(await text('#ageon-res'), '14 weeks and 2 days'); await go('age-pick:5'); ok((await text('#when-res')).startsWith('1 year: '), await text('#when-res')); ok(await page.locator('#cal-up .row').count() >= 3, 'coming up');
    await go('aview:cal'); await noOverflow('calendar'); await shot('29-calendar');
    await go('aview:list'); await page.locator('#cal-fam-up .row').click(); await go('fam-delete'); await page.click('#confirm-yes'); await go('aview:cal'); await go('nav:home'); // leave the log as the later steps expect
  });
  await step('calendar (1.20): monthly birthday photo beside last month’s, Home reminder on the day, kept as a journal entry', async () => {
    const go = async a => page.click(`[data-action="${a}"]`), ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const dob = (await stored()).baby.dob, m1 = new Date(dob + 'T12:00'); m1.setMonth(m1.getMonth() + 1);
    const toDay = async d => { for (let i = 0; i < 4 && !(await page.locator('[data-action="aday:' + ymd(d) + '"]').count()); i++) await go('amonth:-1'); await go('aday:' + ymd(d)); };
    await go('nav:more'); await go('sub:appts'); await toDay(m1); ok((await text('#cal-mark')).includes('1 month old'), await text('#cal-mark'));
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), go('mphoto-add:1')]); await fc.setFiles(path.join(ROOT, 'icon-512.png'));
    await page.waitForSelector('#cal-mark img'); const mp = (await stored()).events.find(e => e.mp === 1); eq(mp.type, 'moment'); ok(mp.id.startsWith('vcard_'), 'its own document in the shared store'); ok(mp.photo.length < 200000);
    await go('nav:more'); await go('journal-open'); eq(await page.locator('#journal img.mthumb').count(), 1, 'on the journal');
    // Home reminder: pretend today is the 2-month birthday
    await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('babycentre.v1')), b = new Date(); b.setMonth(b.getMonth() - 2); d.data.baby.dob = b.getFullYear() + '-' + String(b.getMonth() + 1).padStart(2, '0') + '-' + String(b.getDate()).padStart(2, '0'); localStorage.setItem('babycentre.v1', JSON.stringify(d)); window.__dob = 1; });
    await page.reload(); await go('nav:home'); await page.waitForSelector('#mphoto-banner'); ok((await text('#mphoto-banner')).includes('2 months old today'), await text('#mphoto-banner'));
    await page.evaluate(d => { const x = JSON.parse(localStorage.getItem('babycentre.v1')); x.data.baby.dob = d; localStorage.setItem('babycentre.v1', JSON.stringify(x)); }, dob); await page.reload();
    await go('nav:more'); await go('sub:appts'); await toDay(m1); await page.click('#cal-mark [data-action^="mphoto-del:"]'); await page.click('#confirm-yes'); eq(await page.locator('#cal-mark img').count(), 0); await go('nav:home');
  });
  await step('milestone photos (1.21): up to 2 per milestone, chosen 2 at a time; square carousel on Milestones; full-screen viewer swipes across all photos and opens the milestone', async () => {
    const go = async a => page.click(`[data-action="${a}"]`), img = path.join(ROOT, 'icon-512.png'), img2 = path.join(ROOT, 'icon-180.png');
    const cards0 = (await stored()).events.filter(e => e.type === 'vcard' && !e.of).length;
    await go('nav:milestones'); ok((await text('#ms-photos')).includes('Add up to 2 photos'), 'empty state');
    await page.click('#ms-photos [data-action="moment-new"]'); await page.fill('#f-mtitle', 'First laugh');
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), go('mpic-add')]); await fc.setFiles([img, img2, img]); await page.waitForFunction(() => document.querySelectorAll('#m-pics img').length === 2);
    ok((await text('#snack')).includes('Up to 2 photos'), 'a third photo is refused'); eq(await page.inputValue('#f-mtitle'), 'First laugh', 'typed title kept'); eq(await page.locator('[data-action="mpic-add"]').count(), 0, 'no room for a third');
    await go('moment-save'); const ps = (await stored()).events.filter(e => e.type === 'vcard' && e.of); eq(ps.length, 2); ok(ps.every(e => e.id.startsWith('vcard_ms_') && e.photo.length < 200000), 'each photo in its own document');
    await page.click('#ms-photos [data-action="moment-new"]'); await page.fill('#f-mtitle', 'Rolled over'); const [fc2] = await Promise.all([page.waitForEvent('filechooser'), go('mpic-add')]); await fc2.setFiles([img2]); await page.waitForSelector('#m-pics img'); await go('moment-save');
    eq(await page.locator('#pcar .pc').count(), 3); const sq = await page.locator('#pcar .pc img').first().evaluate(e => { const r = e.getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); }); eq(sq, '132x132', 'square previews');
    await page.locator('#pcar .pc').first().click(); await page.waitForSelector('#pview:not([hidden])'); eq(await text('#pv-n'), '1 of 3');
    await page.keyboard.press('ArrowRight'); await page.waitForTimeout(500); eq(await text('#pv-n'), '2 of 3'); await page.click('#pv-next'); await page.waitForTimeout(500); eq(await text('#pv-n'), '3 of 3'); ok(await page.locator('#pv-next').isDisabled(), 'last photo');
    const t3 = await text('#pv-t'); await page.locator('#pv-track').evaluate(e => { e.scrollLeft = 0; }); await page.waitForTimeout(300); eq(await text('#pv-n'), '1 of 3', 'swipe back');
    await page.click('#pv-open'); eq(await page.locator('#pview').isHidden(), true); eq(await text('.sheet h3'), 'Edit milestone'); ok(t3.length > 0);
    await go('mpic-del:0'); await go('moment-save'); ok((await text('#confirm-lines')).includes('Photos: 1 removed')); await page.click('#confirm-yes'); eq(await page.locator('#pcar .pc').count(), 2);
    await go('nav:more'); await go('journal-open'); ok(await page.locator('#journal img.mthumb').count() >= 2, 'journal shows a photo for each');
    await go('nav:more'); await go('sub:vax'); await go('vtab:card'); eq(await page.locator('#vax-cards img').count(), cards0, 'not among vaccination card photos'); await go('vtab:sched'); await page.click('#top .back');
    for (const t of ['First laugh', 'Rolled over']) { await go('journal-open'); await page.locator('#journal .row', { hasText: t }).click(); await go('moment-delete'); await page.click('#confirm-yes'); await page.click('#top .back').catch(() => {}); }
    eq((await stored()).events.filter(e => e.type === 'vcard' && e.of).length, 0, 'deleting a milestone deletes its photos'); await noOverflow('milestones'); await go('nav:home');
  });
  await step('styles (1.20.2): Calendar styles do not leak into other pages: task colours are full-size, vaccination dots stay green', async () => {
    await act('nav:more'); await page.click('#top .back').catch(() => {}); await page.click('[data-action="sub:tasks"]'); await page.click('[data-action="task-new"]');
    const r = await page.evaluate(() => { const bs = [...document.querySelectorAll('.cdots .cdot')].map(e => e.getBoundingClientRect()); let ov = 0; for (let i = 1; i < bs.length; i++) if (bs[i].left < bs[i - 1].right - 1 && Math.abs(bs[i].top - bs[i - 1].top) < 2) ov++; const row = document.querySelector('.cdots'), nx = row.parentElement.nextElementSibling; return { n: bs.length, h: Math.round(bs[0].height), ov, rowH: Math.round(row.getBoundingClientRect().height), gap: nx ? Math.round(nx.getBoundingClientRect().top - Math.max.apply(null, bs.map(x => x.bottom))) : 0 }; });
    eq(r.n, 10); eq(r.h, 30, 'colour buttons 30px'); eq(r.ov, 0, 'no colour overlaps another'); ok(r.rowH >= 30, 'the row holds its buttons: ' + r.rowH + 'px'); ok(r.gap >= 0, 'nothing spills onto the next field: ' + r.gap + 'px'); await act('sheet-close');
    await page.click('#top .back'); await page.click('[data-action="sub:vax"]'); const bg = await page.locator('.dot.vax').first().evaluate(e => getComputedStyle(e).backgroundColor), mile = await page.evaluate(() => { const d = document.createElement('i'); d.style.color = 'var(--mile-bg)'; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; });
    eq(bg, mile, 'vaccination dots keep their green'); await act('nav:home');
  });
  await step('timeline filter groups one activity by day with daily totals; tiles jump to their records', async () => {
    eq(await rows(), 7); await act('filter:diaper'); eq(await rows(), 1); ok(/^Today · /.test(await text('#tl-when')) && /^1 change/.test(await text('#tl-sum')), await text('#tl-sum'));
    await act('filter:feed'); eq(await rows(), 4); ok(/\d feeds? · /.test(await text('#tl-sum')) && /150 ml/.test(await text('#tl')) && /1 solids/.test(await text('#tl')), await text('#tl-sum'));
    await act('filter:sleep'); eq(await rows(), 2); ok(/\d sleeps?/.test(await text('#tl-sum')), await text('#tl-sum'));
    await act('filter:all'); eq(await rows(), 7); await page.evaluate(() => scrollTo(0, 0));
    await act('show:diaper'); eq(await rows(), 1); eq(await page.getAttribute('[data-action="filter:diaper"]', 'aria-pressed'), 'true'); ok(await page.evaluate(() => scrollY > 50), 'scrolled to the timeline');
    await shot('03b-nappies'); await page.locator('#view .row').first().click(); await act('delete'); ok((await text('#tl .empty')).includes('No nappies logged on this day')); await act('undo');
    await act('show:feed'); eq(await rows(), 4); await act('show:sleep'); eq(await rows(), 2); await act('filter:all'); await noOverflow('filtered timeline');
  });
  await step('profile photo: pick, crop to a small square, show on home, keep after reload, remove', async () => {
    eq(await page.locator('#top img.av').count(), 0); eq(await text('#top .av'), 'M');
    await act('nav:more'); await act('profile-open'); await page.fill('#f-name', 'Mia <b> R'); await page.setInputFiles('#photo-file', path.join(ROOT, 'icon-512.png'));
    await page.waitForSelector('.sheet img.av'); eq(await page.inputValue('#f-name'), 'Mia <b> R', 'typed name kept while choosing a photo');
    await page.setInputFiles('#photo-file', path.join(ROOT, 'manifest.webmanifest')); await page.waitForFunction(() => /could not be opened/.test(document.querySelector('#sheet-err')?.textContent || '')); eq(await page.locator('.sheet img.av').count(), 1);
    await page.fill('#f-name', 'Mia <b>'); await act('save-profile'); await act('nav:home'); await page.waitForSelector('#top img.av');
    const ph = (await stored()).baby.photo; ok(ph.startsWith('data:image/jpeg;base64,') && ph.length < 60000, 'photo size ' + ph.length);
    const dim = await page.evaluate(() => { const i = document.querySelector('#top img.av'); return [i.naturalWidth, i.naturalHeight, i.getBoundingClientRect().width]; }); eq(dim.join(), '256,256,48');
    await page.reload(); await page.waitForSelector('#top img.av'); await shot('03c-photo'); await noOverflow('home with photo');
    await act('nav:more'); await act('profile-open'); await shot('03d-profile'); await act('photo-remove'); await act('save-profile'); await act('nav:home'); eq(await page.locator('#top img.av').count(), 0);
    await act('undo'); await page.waitForSelector('#top img.av');
  });
  await step('last 24 hours bar: hover or slide to read what happened; a tap opens the full day timeline', async () => {
    await page.evaluate(() => document.querySelector('#rib-svg').scrollIntoView({ block: 'center' })); const box = await page.locator('#rib-svg').boundingBox(), xAt = h => box.x + box.width * (4 + 332 * (24 - h) / 24) / 340, yMid = box.y + box.height * 0.3;
    ok((await text('#rib-read')).includes('Slide a finger'));
    await page.mouse.move(xAt(2.5), yMid); let r = await text('#rib-read'); ok(/Asleep .*\(1h 00m\)/.test(r), 'hover over the logged sleep: ' + r); eq(await page.getAttribute('#rib-cur', 'visibility'), 'visible');
    await page.mouse.move(xAt(20), yMid); r = await text('#rib-read'); ok(/Awake$/.test(r.trim()), 'quiet stretch: ' + r);
    await page.mouse.move(xAt(0.02), yMid); r = await text('#rib-read'); ok(/Awake/.test(r) && /Bottle · 150 ml/.test(r) && /Nappy · Wet/.test(r), 'recent entries listed: ' + r);
    // finger: press, slide sideways, lift. The slide reads out; it must not navigate.
    const touch = (type, x) => page.evaluate(([type, x, y]) => document.querySelector('#rib-svg').dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 7, clientX: x, clientY: y, bubbles: true })), [type, x, yMid]);
    await touch('pointerdown', xAt(12)); await touch('pointermove', xAt(8)); await touch('pointermove', xAt(2.5)); ok(/Asleep/.test(await text('#rib-read')), 'slide reads the sleep');
    await touch('pointerup', xAt(2.5)); await page.evaluate(() => document.querySelector('#rib-svg').dispatchEvent(new MouseEvent('click', { bubbles: true }))); eq(await text('#top h1'), 'Mia <b>', 'still on Home after a slide');
    // press and hold without moving also reads out
    await touch('pointerdown', xAt(20)); await page.waitForTimeout(400); ok(/Awake/.test(await text('#rib-read'))); await touch('pointerup', xAt(20)); await page.evaluate(() => document.querySelector('#rib-svg').dispatchEvent(new MouseEvent('click', { bubbles: true }))); eq(await text('#top h1'), 'Mia <b>');
    await shot('03e-ribbon'); await page.mouse.move(5, 5);
    await page.click('#rib-svg'); eq(await text('#top h1'), 'Insights'); eq(await text('#day-label'), 'Last 24 hours');
    ok(await page.evaluate(() => { const r = document.querySelector('#day').getBoundingClientRect(); return r.top >= 0 && r.top < 120; }), 'scrolled to the day timeline');
    ok(/Sleep 1h 00m · 3 feeds · 1 nappy/.test(await text('#day-sum')), await text('#day-sum')); await shot('03f-dayline'); await noOverflow('day timeline');
    const svg = await page.locator('#day-svg').innerHTML(); ok(svg.includes('Bottle 150 ml') && svg.includes('>1h 00m<') && svg.includes('>Now<') && svg.includes('>Wet<'), 'labels drawn');
    await page.locator('#day-svg g[data-action^="edit:"]', { hasText: 'Bottle' }).click(); ok((await text('.sheet h3')).toLowerCase().includes('bottle')); await act('sheet-close');
    await act('day:-1'); eq(await text('#day-label'), 'Today'); await act('day:-1'); eq(await text('#day-label'), 'Yesterday'); ok(/0 feeds/.test(await text('#day-sum')));
    await act('day:1'); await act('day:1'); eq(await text('#day-label'), 'Last 24 hours'); ok(await page.locator('[data-action="day:1"]').isDisabled());
    await act('nav:home'); await act('day-open'); eq(await text('#top h1'), 'Insights'); await act('nav:home');
    await page.focus('#rib'); await page.keyboard.press('Enter'); eq(await text('#top h1'), 'Insights'); await act('nav:home');
  });
  await step('trends reflect the log', async () => {
    await act('nav:trends'); const t = await text('#view'); ok(t.includes('Next feed') && t.includes('Next sleep')); ok(await page.locator('#view svg.chart').count() >= 3);
    await act('idet:sleep'); ok(await page.locator('#view svg.chart rect[fill="var(--sleep-c)"]').count() >= 2, 'sleep blocks drawn'); await shot('04-trends-own');
  });
  await step('milestones tick, count and persist', async () => {
    await act('nav:milestones'); eq(await text('#ms-count'), '0 of 12'); await act('ms:m0a'); await act('ms:c0c'); eq(await text('#ms-count'), '2 of 12');
    await page.reload(); eq(await text('#ms-count'), '2 of 12'); await act('ms:c0c'); eq(await text('#ms-count'), '1 of 12');
    await act('band:2'); eq(await text('#ms-count'), '0 of 12'); await act('band:0'); await shot('05-milestones');
  });
  await step('cry check: records 5 seconds from the microphone and explains the result', async () => {
    await act('nav:cry'); await act('cry-record'); await page.waitForSelector('#rec-count', { timeout: 5000 }); await shot('06-cry-recording');
    await page.waitForSelector('#cry-top', { timeout: 15000 });
    const top = await text('#cry-top'), view = await text('#view'); ok(top.length > 3, 'has a cause'); ok(/\d+ Hz/.test(view) && /try this/i.test(view) && view.includes('Trust your instinct'), 'result sections: ' + view.slice(0, 200));
    const e = (await stored()).events.find(x => x.type === 'cry'); ok(e && Math.abs(e.res.f0 - 600) < 60, 'pitch from mic ' + (e && e.res.f0)); eq(e.res.top, 'pain'); ok(e.res.distress >= 60, 'distress ' + e.res.distress);
    await shot('07-cry-result'); await noOverflow('cry result');
    await act(`cry-actual:${e.id}:gas`); eq((await stored()).events.find(x => x.id === e.id).actual, 'gas');
    ok((await text('#view')).includes('No confirmed checks yet'), 'explains that answers will personalise'); eq(await page.locator('#cry-why .chip').count(), 15, '6 causes + 8 more reasons + Other');
    await act(`cry-actual:${e.id}:overtired`); eq((await stored()).events.find(x => x.id === e.id).actual, 'overtired');
    await act(`cry-other:${e.id}`); await act(`cry-other-save:${e.id}`); ok((await text('#reason-err')).includes('Type a reason'));
    await page.fill('#f-reason', 'Wanted Mum'); await act(`cry-other-save:${e.id}`); let saved = (await stored()).events.find(x => x.id === e.id); eq(saved.actual, 'x:wanted-mum'); eq(saved.actualText, 'Wanted Mum');
    ok(await page.locator('#cry-why .chip[aria-pressed="true"]', { hasText: 'Wanted Mum' }).count() === 1, 'own reason becomes a chip'); ok(saved.fv && saved.fv.f0 > 0 && 'fed' in saved.fv, 'sound and situation saved with the check');
    await shot('07b-cry-reasons'); await act('cry-history'); ok(await page.evaluate(() => { const r = document.querySelector('#cry-hist').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight - 100; }), 'All checks brings the history into view');
    ok((await text('#cry-hist')).includes('was wanted mum')); await page.locator('#cry-hist .row').first().click(); await act(`cry-actual:${e.id}:gas`);
    await act('nav:cry'); eq(await page.locator('#cry-top').count(), 0, 'tapping Cry on a record goes back to recording'); eq(await page.locator('[data-action="cry-record"]').count() >= 1, true); eq(await page.locator('#view .row').count(), 1);
    await act('nav:trends'); await act('idet:cry'); eq(await page.locator('#ins-tod > div').count(), 4, 'cry checks by time of day'); ok(/1 cry check[\s\S]*Most often: wind or tummy \(1\)/i.test(await text('#ins-cry')), await text('#ins-cry')); await act('nav:cry');
  });
  await step('cry check: cancel mid-recording saves nothing', async () => {
    await act('cry-record'); await page.waitForSelector('#rec-count'); await page.waitForTimeout(600); await act('cry-cancel');
    await page.waitForSelector('[data-action="cry-record"]'); eq((await stored()).events.filter(x => x.type === 'cry').length, 1);
  });
  await step('cry check: uploaded clip works; silent or non-audio files explain what to do', async () => {
    await page.setInputFiles('#cry-file', QUIET); await page.waitForSelector('#cry-error'); ok((await text('#cry-error')).includes('quiet'));
    await page.setInputFiles('#cry-file', path.join(ROOT, 'icon-192.png')); await page.waitForFunction(() => /has no sound this browser can open/.test(document.querySelector('#cry-error')?.textContent || ''));
    await page.setInputFiles('#cry-file', CRY); await page.waitForSelector('#cry-top'); eq((await stored()).events.filter(x => x.type === 'cry').length, 2);
  });
  let backup = '';
  await step('units and theme settings apply and persist', async () => {
    await act('nav:more'); await act('units:oz'); await act('nav:home'); ok((await text('#view')).includes('5 oz'), '150 ml shown as 5 oz');
    await act('bottle-open'); eq(await page.inputValue('#f-amount'), '5'); await act('sheet-close');
    await act('nav:more'); await act('theme:dark'); eq(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    await page.reload(); eq(await page.evaluate(() => document.documentElement.dataset.theme), 'dark'); await act('nav:home'); await shot('08-home-dark');
    await act('nav:cry'); await act('cry-show:' + (await stored()).events.find(x => x.type === 'cry').id); await shot('09-cry-dark'); await act('nav:trends'); await shot('10-trends-dark');
    await act('nav:more'); await act('theme:system'); eq(await page.evaluate(() => document.documentElement.dataset.theme), undefined); await act('units:ml');
  });
  await step('backup: download and copy', async () => {
    await act('export'); backup = await page.inputValue('#f-backup'); ok(JSON.parse(backup).data.events.length === 10, 'events in backup (includes one growth entry)');
    const [dl] = await Promise.all([page.waitForEvent('download'), act('export-file')]); ok(/baby-centre-backup-.*\.json/.test(dl.suggestedFilename()));
    await act('export-copy'); eq(await page.evaluate(() => navigator.clipboard.readText()), backup); await act('sheet-close');
  });
  await step('erase needs two taps and returns to sample data', async () => {
    await act('erase-open'); await act('erase-yes'); eq(await page.locator('.sheet').count(), 1); await act('erase-yes');
    eq(await text('#top h1'), 'Sample baby'); eq(await page.evaluate(() => localStorage.getItem('babycentre.v1')), null);
  });
  await step('restore: bad text is refused, good backup brings everything back', async () => {
    await act('nav:more'); await act('import-open'); await page.fill('#f-paste', '{"oops":'); await act('import-paste'); ok((await text('#sheet-err')).includes('not a complete backup'));
    await page.fill('#f-paste', '{"schemaVersion":1,"data":{}}'); await act('import-paste'); ok((await text('#sheet-err')).length > 5);
    await page.fill('#f-paste', backup); await act('import-paste'); await act('nav:home');
    eq(await text('#top h1'), 'Mia <b>'); eq((await stored()).events.length, 10); eq(Object.keys((await stored()).milestones).length, 1);
    const f = path.join(TMP, 'b.json'); fs.writeFileSync(f, backup); await act('nav:more'); await act('import-open'); await page.setInputFiles('#import-file', f); await page.waitForSelector('#confirm-yes'); ok((await text('#confirm-lines')).includes('replaced by the backup')); await page.click('#confirm-yes'); await page.waitForFunction(() => !document.querySelector('.sheet')); eq((await stored()).events.length, 10);
  });
  await step('burp: offered after a feed (Start burp, Fell asleep, Skip); stop saves it; no burp tile', async () => {
    await act('nav:home'); await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('babycentre.v1')); d.data.events.forEach(e => { if (e.type === 'feed') { e.start = e.end = new Date(Date.parse(e.start) - 2 * 36e5).toISOString(); } }); localStorage.setItem('babycentre.v1', JSON.stringify(d)); }); await page.reload();
    eq(await page.locator('#burp-offer').count(), 0, 'not offered when the last feed was hours ago'); eq(await page.locator('.stat.burp, #burp-quiet').count(), 0, 'no burp tile'); eq(await page.locator('.status > .stat').count(), 4, 'four tiles');
    const n0 = (await stored()).events.length;
    await act('bottle-open'); await act('save-bottle'); await page.waitForSelector('#burp-offer');
    ok(await page.evaluate(() => { const b = document.querySelector('#burp-offer').getBoundingClientRect(), f = document.querySelector('.stat.feed').getBoundingClientRect(); return b.bottom <= f.top && b.width > f.width * 1.8; }), 'full width, above the tiles');
    ok(/Time upright to burp\?[\s\S]*Bottle finished just now · 1\d0 ml/.test(await text('#burp-offer')), await text('#burp-offer')); eq(await page.locator('#burp-offer [data-action="burp-start"] svg').count(), 1, 'play icon');
    eq(await page.locator('#burp-offer [data-action="burp-asleep"]').count(), 1); eq(await page.locator('#burp-offer [data-action="burp-skip"]').count(), 1);
    await shot('12-burp-offer'); await act('burp-start'); eq(await page.locator('#burp-offer').count(), 0); ok((await text('#burp-run')).includes('BURPING') || (await text('#burp-run')).includes('Burping'));
    ok(await page.evaluate(() => { const r = document.querySelector('#burp-run').getBoundingClientRect(), s = document.querySelector('.stat.feed').getBoundingClientRect(); return r.bottom <= s.top && !document.querySelector('.status #burp-run'); }), 'running: at the top above the tiles'); ok(await page.locator('[data-action="burp-stop"] svg rect').count() === 1, 'stop icon');
    await page.waitForTimeout(2200); ok(/0:0[1-9]/.test(await text('#burp-run .t')), 'timer runs'); await shot('13-burping'); await noOverflow('burp banner');
    eq(await page.locator('#burp-run [data-action="burp-stop"] svg rect').count(), 1); eq(await page.locator('#burp-run [data-action="burp-sleep"] svg').count(), 1, 'sleep icon button beside Stop');
    await act('burp-stop'); ok(/Burp saved · .*(next nap in about|nap window is open|nap is due)/.test(await text('#snack')), await text('#snack')); eq(await page.locator('#burp-run').count(), 0); eq(await page.locator('#sleep-run').count(), 0, 'Stop does not start sleep');
    let ev = (await stored()).events; eq(ev.length, n0 + 2); const bp = ev.find(e => e.type === 'burp'); ok(bp.end && new Date(bp.end) - new Date(bp.start) >= 2000);
    ok((await text('#view')).includes('Upright'), 'burp shows in the timeline'); ok(/Next nap in|Nap window open|Past the usual|Sweet spot/.test(await text('.stat.sleep')), await text('.stat.sleep'));
    eq(await page.locator('#burp-offer').count(), 0, 'not offered twice for the same feed');
    // Skip hides it for that feed only
    await act('breast:L'); await page.waitForTimeout(1100); await act('feed-stop'); ok(/Breastfeed finished just now · L 0m · R 0m/.test(await text('#burp-offer')), await text('#burp-offer'));
    await act('burp-skip'); eq(await page.locator('#burp-offer').count(), 0, 'skipped'); eq((await stored()).events.length, n0 + 3, 'skip saves nothing');
    // Fell asleep: goes straight to sleep without a burp
    await act('bottle-open'); await act('save-bottle'); await act('burp-asleep'); eq(await page.locator('#sleep-run').count(), 1); eq(await page.locator('#burp-offer').count(), 0); eq(await page.locator('.stat.sleep.on').count(), 1, 'sleep tile lights up');
    eq((await stored()).events.filter(e => e.type === 'burp').length, 1, 'no burp saved'); await act('undo'); eq(await page.locator('#sleep-run').count(), 0, 'undo'); eq(await page.locator('#burp-offer').count(), 0, 'still dismissed for that feed');
    // offered after a feed even while asleep, without Fell asleep
    await act('sleep-toggle'); await act('breast:L'); eq(await page.locator('.stat.feed.on').count(), 1, 'feed tile lights up'); await page.waitForTimeout(1100); await act('feed-stop'); eq(await page.locator('#burp-offer').count(), 1, 'offered after a feed even while asleep'); eq(await page.locator('#burp-offer [data-action="burp-asleep"]').count(), 0, 'no Fell asleep while asleep'); await page.click('#burp-offer [data-action="burp-start"]');
    eq(await page.locator('#burp-run').count(), 1); eq(await page.locator('#burp-run [data-action="burp-sleep"]').count(), 0, 'no Asleep button when sleep is already running'); await shot('15-burp-asleep');
    await act('burp-stop'); eq(await page.locator('#sleep-run').count(), 1, 'running sleep untouched');
    for (const name of ['Burp', 'Breast']) { await page.locator('#view .row', { hasText: name }).first().click(); await act('delete'); } await act('sleep-toggle'); await page.locator('#view .row', { hasText: 'Sleep' }).first().click(); await act('delete');
    // Asleep button: starts the sleep timer and leaves the burp timer running; one undo reverses it
    await act('bottle-open'); await act('save-bottle'); await act('burp-start'); await page.waitForTimeout(1100); await act('burp-sleep'); ok((await text('#snack')).includes('Sleep started · burp timer still running'), await text('#snack'));
    eq(await page.locator('#burp-run').count(), 1, 'burp keeps running'); eq(await page.locator('#sleep-run').count(), 1); eq(await page.locator('#burp-run [data-action="burp-sleep"]').count(), 0, 'Asleep hidden once asleep');
    await act('undo'); eq(await page.locator('#burp-run').count(), 1); eq(await page.locator('#sleep-run').count(), 0); await act('burp-sleep'); await shot('14-asleep');
    await act('burp-stop'); eq(await page.locator('#sleep-run').count(), 1, 'stopping the burp leaves sleep running'); await act('sleep-toggle');
  });
  await step('burp timer during a paused feed: resuming the feed ends the burp and does not start sleep', async () => {
    await act('breast:L'); eq(await page.locator('#burp-offer').count(), 0); await act('feed-pause'); ok((await text('#burp-offer')).includes('Feed paused')); eq(await page.locator('#burp-offer [data-action="burp-asleep"]').count(), 0);
    await act('burp-start'); await page.waitForTimeout(1100); await act('feed-resume'); eq(await page.locator('#burp-run').count(), 0); eq(await page.locator('#sleep-run').count(), 0);
    await act('feed-pause'); await act('burp-start'); await act('burp-stop'); eq(await page.locator('#sleep-run').count(), 0, 'feed still paused, so no sleep'); eq(await page.locator('.live.feed').count(), 1);
    await act('feed-stop'); eq((await stored()).events.filter(e => e.type === 'burp').length, 4);
    await act('nav:trends'); await act('day-toggle'); ok((await page.locator('#day-svg').innerHTML()).includes('var(--mile)'), 'burps drawn on the day timeline'); await act('nav:home');
    await page.locator('#view .row', { hasText: 'Burp' }).first().click(); ok((await text('.sheet h3')).toLowerCase().includes('burp')); await act('save-edit');
    await act('add-open'); await act('add-kind:burp'); await act('save-edit'); eq((await stored()).events.filter(e => e.type === 'burp').length, 5);
  });
  await step('burp later from any feed: the feed’s sheet starts the burp timer or logs a burp with start and end', async () => {
    await act('nav:home'); const nb = async () => (await stored()).events.filter(e => e.type === 'burp').length, b0 = await nb();
    await act('bottle-open'); await act('save-bottle'); await act('burp-skip'); ok((await text('#snack')).includes('tap the feed in the Timeline'), await text('#snack')); eq(await page.locator('#burp-offer').count(), 0);
    await act('filter:all'); await page.locator('#view .row', { hasText: 'Bottle' }).first().click(); ok((await text('#burp-for')).includes('No burp logged after this feed'), await text('#burp-for'));
    eq(await page.locator('#burp-for [data-action="burp-now"]').count(), 1); await page.click('#burp-for [data-action^="burp-add:"]'); ok((await text('.sheet h3')).includes('Add past entry')); eq(await page.getAttribute('[data-action="add-kind:burp"]', 'aria-pressed'), 'true');
    await act('save-edit'); eq(await nb(), b0 + 1, 'burp added');
    await page.locator('#view .row', { hasText: 'Bottle' }).first().click(); ok(/Burped .* from /.test(await text('#burp-for')), await text('#burp-for'));
    await page.click('#burp-for [data-action="burp-now"]'); eq(await page.locator('#burp-run').count(), 1, 'timer started from the feed'); await act('burp-stop'); eq(await nb(), b0 + 2);
    await page.locator('#view .row', { hasText: 'Breast' }).first().click().catch(() => {}); if (await page.locator('.sheet').count()) { eq(await page.locator('#burp-for').count(), 1, 'breastfeeds too'); await act('sheet-close'); }
    await act('add-open'); eq(await page.locator('#burp-for').count(), 0, 'not on a new entry'); await act('sheet-close');
  });
  await step('burp offer (1.19.4): a burp during a paused feed counts for that feed; the offer does not come back after Stop or Done', async () => {
    await act('nav:home'); if (await page.locator('#burp-run').count()) await act('burp-stop');
    await act('breast:L'); await page.waitForTimeout(1100); await act('feed-pause'); ok(await page.locator('#burp-offer').count() === 1, 'offered while paused');
    await act('burp-start'); await page.waitForTimeout(1100); await act('burp-stop');
    eq(await page.locator('#burp-offer').count(), 0, 'no offer again while still paused');
    await act('feed-stop'); eq(await page.locator('#burp-offer').count(), 0, 'no offer after finishing the feed');
    await page.reload(); eq(await page.locator('#burp-offer').count(), 0, 'nor after a reload');
  });
  await step('More: menu rows evenly spaced', async () => {
    await page.click('[data-action="nav:more"]'); const rs = await page.locator('#view .hubs2 .hub').evaluateAll(b => b.map(x => x.getBoundingClientRect()).map(r => [r.top, r.bottom]));
    const gaps = rs.slice(1).map((r, i) => Math.round(r[0] - rs[i][1])); ok(gaps.every(g => g === gaps[0]), 'gaps ' + gaps); await act('nav:home');
  });
  await step('timers overlap: feeding or burping while asleep; nothing is cancelled; warnings point out odd combinations', async () => {
    await act('nav:home'); await act('sleep-toggle'); await act('breast:R'); ok(!(await text('#snack')).includes('Check'), 'feeding while asleep is normal');
    eq(await page.locator('#sleep-run').count(), 1); eq(await page.locator('.live.feed').count(), 1);
    eq(await page.locator('#burp-offer').count(), 0, 'no burp offer while the feed runs'); await act('feed-pause'); await act('burp-start'); eq(await page.locator('.live.feed').count(), 1, 'feed not cancelled'); eq(await page.locator('#burp-run').count(), 1);
    await act('feed-resume'); ok((await text('#snack')).includes('burp timer stopped'), 'resuming a feed says it stopped the burp'); eq(await page.locator('#burp-run').count(), 0); eq(await page.locator('#sleep-run').count(), 1, 'sleep untouched by feed changes');
    await act('feed-stop'); await act('burp-start'); await act('sleep-toggle'); eq(await page.locator('#burp-run').count(), 1, 'waking keeps the burp running'); await act('sleep-toggle');
    ok((await text('#snack')).includes('burp timer still running'), 'falling asleep while burping'); eq(await page.locator('#burp-run').count(), 1);
    await act('tummy-start'); ok((await text('#snack')).includes('Check: the sleep timer is running'), await text('#snack')); eq(await page.locator('#tummy.on').count(), 1, 'tummy not blocked'); eq(await page.locator('#sleep-run').count(), 1);
    await act('tummy-stop'); await act('burp-stop'); await shot('21-overlap');
    // a sleep timer left running for hours is pointed out when logging something else
    await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('babycentre.v1')); d.data.events.forEach(e => { if (e.type === 'sleep' && !e.end) e.start = new Date(Date.now() - 7 * 36e5).toISOString(); }); localStorage.setItem('babycentre.v1', JSON.stringify(d)); }); await page.reload();
    await act('diaper-open'); await act('diaper:wet'); await act('bottle-open'); await act('save-bottle'); ok(/Check: the sleep timer has been running 7h 0\dm/.test(await text('#snack')), await text('#snack'));
    for (const n of ['Bottle', 'Nappy']) { await page.locator('#view .row', { hasText: n }).first().click(); await act('delete'); }
    await act('sleep-toggle'); await page.locator('#view .row', { hasText: 'Sleep' }).first().click(); await act('delete');
    for (const n of ['Upright', 'Upright', 'Tummy time']) { if (await page.locator('#view .row', { hasText: n }).count()) { await page.locator('#view .row', { hasText: n }).first().click(); await act('delete'); } }
    eq((await stored()).events.filter(e => e.type === 'tummy').length, 0);
  });
  await step('tummy time: tile with today against the aim for the age, start and stop, personal record, history', async () => {
    await act('nav:home'); await page.locator('#tummy').scrollIntoViewIfNeeded(); eq(await text('#tummy-today'), '0 min'); ok(/of \d+–\d+ min today/.test(await text('#tummy-aim')), await text('#tummy-aim')); ok(await page.locator('#tummy [data-action="tummy-start"] svg').count() === 1, 'play icon');
    ok(await page.evaluate(() => { const t = document.querySelector('#tummy').getBoundingClientRect(), n = document.querySelector('.stat.diaper').getBoundingClientRect(); return Math.abs(t.top - n.top) < 2 && Math.abs(t.width - n.width) < 2; }), 'a square tile beside Nappy');
    await act('tummy-start'); ok(await page.locator('#tummy.on').count() === 1, 'lit while running'); await page.waitForTimeout(2200); ok(/0:0[1-9]/.test(await text('#tummy .v')), 'live timer'); await shot('16-tummy-running');
    await act('tummy-stop'); ok(/Tummy time saved · \ds · first session/.test(await text('#snack')), await text('#snack'), 'check 1'); eq(await page.locator('#tummy.on').count(), 0);
    await act('tummy-start'); await page.waitForTimeout(300); await act('tummy-stop'); ok(!(await text('#snack')).includes('record'), 'shorter session is not a record');
    await act('tummy-start'); await page.waitForTimeout(3300); await act('tummy-stop'); ok((await text('#snack')).includes('new record!'), 'check 2');
    ok(/^\d+s$/.test(await text('#tummy-today')), await text('#tummy-today'), 'check 3'); await shot('17-tummy'); await noOverflow('tummy tile');
    await page.click('#tummy [data-action="show:tummy"]'); eq(await page.getAttribute('[data-action="filter:tummy"]', 'aria-pressed'), 'true'); eq(await rows(), 3); ok(/\ds · 3 sessions · longest \ds/.test(await text('#tl-sum')), await text('#tl-sum'), 'check 4');
    await page.locator('#view .row').first().click(); ok((await text('.sheet h3')).toLowerCase().includes('tummy'), 'check 5'); await act('save-edit');
    await act('add-open'); await act('add-kind:tummy'); await act('save-edit'); eq(await rows(), 4); await page.reload(); await act('filter:all');
    await act('nav:trends'); await act('idet:tummy'); ok(/Aim by age/.test(await text('#view')), 'check 6'); await act('idet:'); await act('idet:pat'); ok(/Tummy streak/i.test(await text('#ins-bests')), 'tummy in bests');
    await act('nav:trends'); await act('day-toggle'); ok((await page.locator('#day-svg').innerHTML()).includes("var(--tummy-c)"), "on the day timeline"); await act('nav:home');
  });
  await step('milestone journal: suggestions or free text, date and notes, list newest first, edit, delete with undo', async () => {
    await act('nav:milestones'); ok((await text('#ms-journal')).includes('Milestone journal')); await page.click('#ms-journal'); eq(await text('#top h1'), 'Milestone journal'); ok((await text('#journal')).includes('Record your baby'), 'check 7'); await shot('18-journal-empty');
    await act('moment-new'); eq(await page.locator('#m-sugs .sug').count(), 30, '30 suggestions'); await act('moment-save'); ok((await text('#sheet-err')).includes('Enter the milestone'), 'check 8');
    await page.locator('#m-sugs .sug', { hasText: 'First laugh' }).click(); eq(await page.inputValue('#f-mtitle'), 'First laugh'); await page.fill('#f-mnote', 'Giggled at the cat\nTwice!'); await shot('19-journal-add');
    const today = await page.inputValue('#f-mday'); await act('moment-save'); ok((await text('#snack')).includes('Milestone added · First laugh'), 'check 9');
    let r = await text('#journal .row'); ok(r.includes('First laugh') && r.includes('Giggled at the cat') && /at \d+ weeks/.test(r), r);
    await act('moment-new'); await page.fill('#f-mtitle', 'Grabbed my hair'); await page.fill('#f-mday', '2020-01-01'); await act('moment-save'); ok((await text('#sheet-err')).includes('before your baby was born'), 'check 10');
    await page.fill('#f-mday', '2099-01-01'); await act('moment-save'); ok((await text('#sheet-err')).includes('in the future'), 'check 11');
    const dob = (await stored()).baby.dob, d2 = new Date(dob + 'T12:00'); d2.setDate(d2.getDate() + 10); const day2 = d2.getFullYear() + '-' + String(d2.getMonth() + 1).padStart(2, '0') + '-' + String(d2.getDate()).padStart(2, '0');
    await page.fill('#f-mday', day2); await act('moment-save');
    const titles = await page.locator('#journal .row .ti').allInnerTexts(); eq(titles.join('|'), 'First laugh|Grabbed my hair', 'newest first'); ok((await page.locator('#journal .row').nth(1).innerText()).includes('at 10 days'), 'check 12');
    await act('moment-new'); ok(await page.locator('#m-sugs .sug.done', { hasText: 'First laugh' }).count() === 1, 'recorded suggestion is ticked'); await act('sheet-close');
    await page.locator('#journal .row', { hasText: 'First laugh' }).click(); eq(await page.inputValue('#f-mday'), today); await page.fill('#f-mnote', 'Giggled at the cat'); await page.fill('#f-mtitle', 'First real laugh'); await act('moment-save');
    ok((await text('#journal')).includes('First real laugh'), 'check 13'); await page.locator('#journal .row', { hasText: 'Grabbed my hair' }).click(); await act('moment-delete'); eq(await page.locator('#journal .row').count(), 1);
    await act('undo'); eq(await page.locator('#journal .row').count(), 2); await page.reload(); ok(/2 moments saved/.test(await text('#hub-journal')), 'count on More'); await page.click('[data-action="journal-open"]'); eq(await page.locator('#journal .row').count(), 2); await shot('20-journal'); await noOverflow('journal');
    eq((await stored()).events.filter(e => e.type === 'moment').length, 2); await act('nav:home'); eq(await page.locator('#view .row', { hasText: 'First real laugh' }).count(), 0, 'journal entries stay out of the care timeline');
    await act('nav:trends'); await act('day-toggle'); ok(!(await page.locator('#day-svg').innerHTML()).includes('First real laugh'), 'check 14'); await act('nav:home');
  });
  await step('moving the start of a running timer moves its clock: breast feed (running and paused) and sleep', async () => {
    await act('nav:home'); const inp = t => { const d = new Date(t), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
    const mins = s => { const m = /^(\d+):(\d\d)$/.exec(s.trim()); return m ? +m[1] + (+m[2]) / 60 : NaN; };
    await act('breast:L'); await page.waitForTimeout(1100); await page.locator('#view .row', { hasText: 'feeding now' }).first().click();
    await page.fill('#f-start', inp(Date.now() - 10 * 60000)); await act('save-edit'); let m = mins(await text('.live.feed .t')); ok(m >= 9.9 && m < 11.1, 'feed clock follows the earlier start: ' + await text('.live.feed .t'));
    await act('feed-pause'); await page.locator('#view .row', { hasText: '(paused)' }).first().click(); await page.fill('#f-start', inp(Date.now() - 15 * 60000)); await act('save-edit');
    m = mins(await text('.live.feed .t')); ok(m >= 14.9 && m < 16.1, 'paused feed clock follows too: ' + await text('.live.feed .t'));
    await act('feed-resume'); await page.locator('#view .row', { hasText: 'feeding now' }).first().click(); await page.fill('#f-start', inp(Date.now() - 5 * 60000)); await act('save-edit');
    m = mins(await text('.live.feed .t')); ok(m >= 4.9 && m < 6.1, 'a later start shortens the clock: ' + await text('.live.feed .t'));
    const runId = (await stored()).events.find(x => x.kind === 'breast' && !x.end).id; await act('feed-stop'); const f = (await stored()).events.find(x => x.id === runId); ok(Math.abs(f.lsec + f.rsec - 300) < 70, 'saved feed length matches: ' + (f.lsec + f.rsec));
    await act('sleep-toggle'); await page.locator('#view .row', { hasText: 'Asleep now' }).first().click(); await page.fill('#f-start', inp(Date.now() - 10 * 60000)); await act('save-edit');
    m = mins(await text('#sleep-run .t')); ok(m >= 9.9 && m < 11.1, 'sleep clock follows: ' + await text('#sleep-run .t')); await act('sleep-toggle');
    await page.locator('#view .row', { hasText: 'Sleep' }).first().click(); await act('delete'); await page.locator(`[data-action="edit:${runId}"]`).click(); await act('delete');
  });
  await step('unreadable saved data is kept aside, not destroyed', async () => {
    await page.evaluate(() => localStorage.setItem('babycentre.v1', '{broken')); await page.goto(URL + '#home'); await page.reload();
    eq(await text('#top h1'), 'Sample baby'); eq(await page.evaluate(() => localStorage.getItem('babycentre.v1.unreadable')), '{broken');
  });
  await step('works installed and offline (service worker)', async () => {
    await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await ctx.setOffline(true); await page.reload(); eq(await text('#top h1'), 'Sample baby'); await act('nav:trends'); ok(await page.locator('#view svg.chart').count() >= 3); await ctx.setOffline(false);
  });
  await step('small phone (320px) and large text do not break the layout', async () => {
    await page.setViewportSize({ width: 320, height: 568 }); for (const v of ['home', 'trends', 'cry', 'milestones', 'more']) { await act('nav:' + v); await noOverflow(v + ' @320'); }
    await act('nav:home'); await act('bottle-open'); await noOverflow('sheet @320'); await act('sheet-close'); await act('breast:L'); await noOverflow('feed banner @320'); await shot('11-home-320'); await act('feed-stop');
  });
  await step('no console errors during the whole run', async () => { eq(errors.filter(e => !/Failed to load resource/.test(e)).join(' | '), ''); });
  // Microphone refused
  const ctx2 = await browser.newContext({ timezoneId: TZ, viewport: { width: 390, height: 844 } }); const p2 = await ctx2.newPage(); await p2.goto(URL + '#cry');
  await step('deep link opens the cry tab; a blocked microphone gives a clear way forward', async () => {
    eq(await p2.locator('#top h1').innerText(), 'Cry check');
    await p2.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('x'), { name: 'NotAllowedError' })); });
    await p2.click('[data-action="cry-record"]'); await p2.waitForSelector('#cry-error'); ok((await p2.locator('#cry-error').innerText()).includes('opens your phone’s recorder'));
    eq(await p2.locator('[data-action="cry-record"]').count(), 0, 'live recording no longer offered'); ok(await p2.locator('#cry-cap').getAttribute('capture') !== null, 'recorder input asks for capture');
    const [fc] = await Promise.all([p2.waitForEvent('filechooser'), p2.click('[data-action="cry-native"]')]); await fc.setFiles(CRY); await p2.waitForSelector('#cry-top', { timeout: 15000 });
    await p2.reload(); eq(await p2.locator('[data-action="cry-native"]').count(), 1, 'remembered after reopening');
  });
  const ctx3 = await browser.newContext({ timezoneId: TZ, viewport: { width: 390, height: 844 } }); await ctx3.addInitScript(() => { window.claude = { use: () => Promise.resolve(null) }; });
  const p3 = await ctx3.newPage(); await p3.goto(URL + '#cry');
  const ctx4 = await browser.newContext({ timezoneId: TZ, viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' });
  await ctx4.addInitScript(() => { window.claude = { use: () => Promise.resolve(null) }; });
  const p4 = await ctx4.newPage(); await p4.goto(URL + '#cry');
  await step('on iPhone, Record offers Take Video or Choose File and analyses the sound from a video', async () => {
    eq(await p4.locator('#cry-cap').getAttribute('capture'), null, 'no capture: iOS would open the video camera with no choice'); ok((await p4.locator('#cry-cap').getAttribute('accept')).includes('video/*'));
    ok((await p4.locator('#cry-how').innerText()).includes('Take Video')); if (SHOTS) await p4.screenshot({ path: path.join(SHOTS, '24-cry-ios.png') });
    if (VIDEO) { const [fc] = await Promise.all([p4.waitForEvent('filechooser'), p4.click('[data-action="cry-native"]')]); await fc.setFiles(VIDEO); await p4.waitForSelector('#cry-top', { timeout: 20000 }); eq(await p4.locator('#cry-top').innerText(), 'Pain or distress', 'sound taken from the video'); }
  });
  await step('inside the shared Claude page, Record opens the phone recorder straight away and the clip is analysed', async () => {
    ok((await p3.locator('#cry-how').innerText()).includes('phone’s recorder')); eq(await p3.locator('[data-action="cry-record"]').count(), 0);
    if (SHOTS) await p3.screenshot({ path: path.join(SHOTS, '23-cry-native.png') });
    const [fc] = await Promise.all([p3.waitForEvent('filechooser'), p3.click('[data-action="cry-native"]')]); ok(!fc.isMultiple());
    await fc.setFiles(CRY); await p3.waitForSelector('#cry-top', { timeout: 15000 }); eq(await p3.locator('#cry-top').innerText(), 'Pain or distress');
  });
  await step('toast (1.22): green tick, 4-second bar that pauses, swipe, flick, spring back, close', async () => {
    await act('nav:home'); await page.mouse.move(5, 5);
    const T = page.locator('#snack'), up = () => T.isVisible(), n0 = async () => (await stored()).events.length, bar = () => page.evaluate(() => { const a = document.querySelector('#snack .sbar').getAnimations()[0]; return { t: a.currentTime, d: a.effect.getTiming().duration, s: a.playState, e: a.effect.getTiming().easing }; });
    const show = async () => { await act('diaper-open'); await act('diaper:wet'); ok(await up(), 'shown'); await page.mouse.move(5, 5); await page.waitForTimeout(260); }, box = () => T.boundingBox();
    const swipe = async (dx, steps, wait) => { const b = await box(), x = b.x + 90, y = b.y + b.height / 2; await page.mouse.move(x, y); await page.mouse.down(); for (let i = 1; i <= steps; i++) { await page.mouse.move(x + dx * i / steps, y); await page.waitForTimeout(wait); } };
    let n = await n0(); const t0 = Date.now(); await show(); ok(await T.evaluate(e => e.classList.contains('ok') && !!e.querySelector('.sk svg')), 'tick badge'); let b = await bar(); eq(b.d, 4000); eq(b.e, 'linear'); eq(b.s, 'running');
    ok(await page.evaluate(() => { const t = document.getElementById('snack').getBoundingClientRect(), r = document.querySelector('#snack .sbar').parentElement.getBoundingClientRect(), s = getComputedStyle(document.querySelector('#snack .sbar')); return s.bottom === '0px' && s.left === '0px' && t.left >= 0 && t.right <= innerWidth && r.width > 0; }), 'bar flush with the bottom edge');
    await T.waitFor({ state: 'hidden', timeout: 5000 }); ok(Date.now() - t0 > 3500 && Date.now() - t0 < 5200, 'gone after 4 seconds: ' + (Date.now() - t0));
    await show(); let c = await box(); await page.mouse.move(c.x + 60, c.y + 20); await page.waitForTimeout(80); b = await bar(); eq(b.s, 'paused', 'hover pauses'); await page.waitForTimeout(300); eq((await bar()).t, b.t, 'and holds'); await page.mouse.move(5, 5); await page.waitForTimeout(80); eq((await bar()).s, 'running', 'then goes on from there');
    await page.keyboard.press('Tab'); await page.evaluate(() => document.querySelector('#snack .su2').focus()); eq((await bar()).s, 'paused', 'keyboard focus pauses'); await page.evaluate(() => document.activeElement.blur()); eq((await bar()).s, 'running');
    await swipe(40, 8, 40); ok(await T.evaluate(e => +e.style.opacity < 1 && /translateX\(40px\)/.test(e.style.transform)), 'follows the finger and fades'); await page.mouse.up(); await page.waitForTimeout(280); ok(await up(), 'a short slow drag springs back'); eq(await T.evaluate(e => e.style.transform), '');
    await swipe(200, 10, 20); await page.mouse.up(); await page.waitForTimeout(300); ok(!await up(), 'a long swipe right dismisses');
    await show(); await swipe(-60, 3, 5); await page.mouse.up(); await page.waitForTimeout(300); ok(!await up(), 'a quick flick left dismisses');
    await show(); c = await T.locator('.su2').boundingBox(); n = await n0(); await page.mouse.move(c.x + 20, c.y + 15); await page.mouse.down(); await page.mouse.move(c.x - 20, c.y + 15, { steps: 4 }); await page.waitForTimeout(150); await page.mouse.up(); await page.waitForTimeout(300); eq(await n0(), n, 'a drag that starts on Undo does not undo');
    if (await up()) await page.click('[data-action="snack-close"]'); await page.waitForTimeout(250); ok(!await up(), 'close button');
    await show(); n = await n0(); await act('undo'); eq(await n0(), n - 1, 'Undo works'); ok(!await up());
    await page.locator('#view .row[data-action^="edit:"]').first().click(); await page.click('[data-action="save-edit"]'); ok(await T.evaluate(e => e.classList.contains('info')), 'a tip is not shown as a success'); await noOverflow('toast');
  });
  await step('toast on a touch screen: a swipe dismisses it and the very next tap still counts', async () => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }), p = await c.newPage(); await p.goto(URL); const tap = a => p.locator(`[data-action="${a}"]`).first().tap();
    await tap('diaper-open'); await tap('diaper:wet'); await p.waitForTimeout(300); const cdp = await c.newCDPSession(p), b = await p.locator('#snack').boundingBox(), t = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: b.y + 25 }] });
    await t('touchStart', b.x + 80); for (let i = 1; i <= 6; i++) { await t('touchMove', b.x + 80 + i * 20); await p.waitForTimeout(12); } await t('touchEnd'); await p.waitForTimeout(350);
    ok(!await p.locator('#snack').isVisible(), 'dismissed'); await p.locator('[data-action="bottle-open"]').first().tap(); await p.waitForTimeout(200); eq(await p.locator('.sheet').count(), 1, 'the next tap opens Bottle'); await c.close();
  });
  await step('public holidays (1.23): shaded, named on tap, and gone when the module is off', async () => {
    const run = async off => { const c = await browser.newContext({ viewport: { width: 390, height: 844 } }), p = await c.newPage(); await p.clock.setFixedTime(new Date(2027, 1, 3, 10)); 
      if (off) await p.route(u => !/\.(js|png|svg|webp)/.test(u.href), async r => { const x = await r.fetch(), b = await x.text(); r.fulfill({ response: x, body: b.replace('id="holidays">{"enabled":true', 'id="holidays">{"enabled":false') }); });
      await p.goto(URL); await p.click('[data-action="nav:more"]'); await p.click('[data-action="sub:appts"]'); return { c, p, t: s => p.locator(s).first().innerText() }; };
    let { c, p, t } = await run(false); eq(await p.locator('#appt-cal .cd.hol:not(.out)').count(), 5, 'February: 1, 6, 7, 8 and 24'); ok(/Public holiday/.test(await t('.calleg')));
    ok(await p.locator('#appt-cal .cd.hol').first().evaluate(e => getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)'), 'shaded');
    await p.click('[data-action="aday:2027-02-06"]'); ok(/Chinese New Year/.test(await t('#cal-hol')) && /· National/.test(await t('#cal-hol'))); ok(/Chinese New Year/.test(await t('#cal-read'))); await p.locator('[data-action="aday:2027-02-08"]').hover(); ok(/^Chinese New Year \(replacement day\)/.test(await t('#cal-tip')));
    await p.click('[data-action="aday:2027-02-01"]'); ok(/Kuala Lumpur only/.test(await t('#cal-hol'))); await p.click('[data-action="aday:2027-02-03"]'); eq(await p.locator('#cal-hol').count(), 0, 'an ordinary day'); await c.close();
    ({ c, p, t } = await run(true)); eq(await p.locator('#appt-cal .cd.hol').count(), 0, 'off: no shading'); ok(!/Public holiday/.test(await t('.calleg'))); await p.click('[data-action="aday:2027-02-06"]'); eq(await p.locator('#cal-hol').count(), 0); await c.close();
  });
  await browser.close(); server.close(); fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`\n${passed} passed, ${fails.length} failed`); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
