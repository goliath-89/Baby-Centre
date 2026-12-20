// Cutover test: one phone on this version and one still on an earlier release share one hosted log.
// Every entry logged on either phone must reach the other, unchanged. Run: node tests/e2e-mixed.js [git-tag, default v1.17.1]
const TZ = (() => { const off = ((13 - new Date().getUTCHours()) % 24 + 24 + 11) % 24 - 11; return off === 0 ? 'UTC' : 'Etc/GMT' + (off > 0 ? '-' + off : '+' + (-off)); })();
process.env.TZ = TZ;
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path'); const cp = require('child_process');
const { start, fakeClaude } = require('./mock-backends');
const ROOT = path.join(__dirname, '..'), TAG = process.argv[2] || 'v1.17.1';
// the release's tag if this checkout has it, else the release commit ("vX.Y.Z: ..."), since tags may not be pushed
const REF = (() => { try { cp.execFileSync('git', ['rev-parse', '-q', '--verify', TAG + '^{commit}'], { cwd: ROOT, stdio: 'ignore' }); return TAG; } catch (e) { return cp.execFileSync('git', ['log', '--format=%H', '-n', '1', '--grep', '^' + TAG.replace(/\./g, '\\.') + ':'], { cwd: ROOT }).toString().trim(); } })();
if (!REF) throw new Error('Cannot find ' + TAG + ' in git history');
const OLD = cp.execFileSync('git', ['show', REF + ':index.html'], { cwd: ROOT, maxBuffer: 1 << 26 });
const mock = start((q, r) => { const u = q.url.split(/[?#]/)[0]; if (u === '/old.html') { r.writeHead(200, { 'content-type': 'text/html' }); return r.end(OLD); } const f = path.join(ROOT, u === '/' ? 'index.html' : u); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'application/octet-stream' }); r.end(d); } }); });
let passed = 0; const fails = [];
async function step(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { fails.push(name); console.log('  FAIL ' + name + '\n       ' + String(e.message).split('\n').slice(0, 5).join(' / ')); } }
function eq(a, b, m) { if (a !== b) throw new Error((m || 'expected') + ': ' + JSON.stringify(b) + ', got ' + JSON.stringify(a)); }
function ok(v, m) { if (!v) throw new Error(m || 'assertion failed'); }
(async () => {
  await new Promise(r => mock.server.listen(0, r)); const URL = 'http://localhost:' + mock.server.address().port + '/';
  const browser = await chromium.launch(), errors = [];
  async function phone(file, arg, tag) {
    const ctx = await browser.newContext({ timezoneId: TZ, viewport: { width: 390, height: 844 }, serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] }); await ctx.addInitScript(fakeClaude, arg);
    const page = await ctx.newPage(); page.on('pageerror', e => errors.push(tag + ': ' + e)); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text())) errors.push(tag + ': ' + m.text()); });
    const p = { page, text: s => page.locator(s).first().innerText(),
      act: async a => { await page.click(`[data-action="${a}"]`); if (/^(delete|save-edit|save-profile)$/.test(a) && await page.locator('#confirm-yes').count()) await page.click('#confirm-yes'); },
      go: async v => { await page.click(`[data-action="nav:${v}"]`); if (v === 'more') await page.click('[data-action="sub:settings"]'); },
      events: () => page.evaluate(() => JSON.parse(localStorage.getItem('babycentre.v1')).data.events.map(e => JSON.stringify(Object.keys(e).sort().reduce((o, k) => (o[k] = e[k], o), {}))).sort()),
      count: () => page.evaluate(() => JSON.parse(localStorage.getItem('babycentre.v1')).data.events.length) };
    await page.goto(URL + file); return p;
  }
  const N = await phone('', { level: 'interact', owner: true, uid: 'u_a' }, 'new'), O = await phone('old.html', { level: 'interact', uid: 'u_b' }, 'old');
  const same = async (n, ms) => { const t0 = Date.now(); let a, b; while (Date.now() - t0 < (ms || 8000)) { a = await N.events(); b = await O.events(); if (a.length === n && b.length === n && a.join() === b.join()) return; await N.page.waitForTimeout(250); } throw new Error('phones differ: new ' + (a || []).length + ', old ' + (b || []).length + ', want ' + n); };
  await step('new version (owner) shares; the phone still on ' + TAG + ' joins and sees the same log', async () => {
    eq((await O.page.evaluate(() => document.documentElement.outerHTML)).includes("VERSION = '" + TAG.slice(1) + "'"), true, 'old phone runs ' + TAG);
    await N.act('profile-open'); await N.page.fill('#f-name', 'Noah'); await N.page.fill('#f-dob', new Date(Date.now() - 70 * 864e5).toISOString().slice(0, 10)); await N.act('save-profile');
    await N.act('bottle-open'); await N.act('save-bottle'); await N.go('more'); await N.act('share-claude'); await N.page.waitForSelector('#share-steps'); await N.act('sheet-close');
    await O.page.reload(); await O.page.waitForFunction(() => document.querySelector('#top h1').textContent === 'Noah', null, { timeout: 8000 }); await same(1);
  });
  await step('everything the refreshed Home logs reaches the old phone: breastfeed, burp from the offer, Fell asleep, tummy time, nappy', async () => {
    await N.go('home'); await N.act('breast:L'); await N.page.waitForTimeout(1100); await N.act('feed-stop'); await N.act('burp-start'); await N.page.waitForTimeout(1100); await N.act('burp-stop');
    await N.act('bottle-open'); await N.act('save-bottle'); await N.act('burp-asleep'); await N.page.waitForTimeout(600); await N.act('sleep-toggle');
    await N.act('tummy-start'); await N.page.waitForTimeout(1100); await N.act('tummy-stop'); await N.act('diaper-open'); await N.act('diaper:both');
    await same(7); const t = (await O.events()).map(x => JSON.parse(x).type).sort().join(); eq(t, 'burp,diaper,feed,feed,feed,sleep,tummy', 'types on the old phone');
  });
  await step('everything the old phone logs reaches the new one, and shows on its tiles and Insights', async () => {
    await O.go('home'); await O.act('breast:R'); await O.page.waitForTimeout(1100); await O.act('feed-stop'); await O.act('diaper-open'); await O.act('diaper:wet'); await O.act('tummy-start'); await O.page.waitForTimeout(1100); await O.act('tummy-stop');
    await same(10); await N.page.waitForFunction(() => /wet/i.test(document.querySelector('.stat.diaper').textContent), null, { timeout: 8000 });
    eq(await N.page.locator('[data-action="breast:L"] .tag').count(), 1, 'next side follows the old phone’s right-side feed'); ok(/\ds/.test(await N.text('#tummy-today')), await N.text('#tummy-today'));
    await N.go('trends'); await N.page.waitForSelector('#ins-cards'); await N.act('day-toggle'); ok((await N.page.locator('#day-svg').innerHTML()).includes('var(--tummy-c)'), 'old phone’s tummy time on the new day timeline');
  });
  await step('edits and deletes cross both ways', async () => {
    await N.go('home'); await N.page.locator('#view .row', { hasText: 'Nappy' }).first().click(); await N.act('delete'); await same(9);
    await O.go('home'); await O.page.locator('#view .row', { hasText: 'Tummy' }).first().click(); await O.act('delete'); await same(8);
  });
  await step('forecast (1.19): the new phone plans night feeds; the old phone carries on and never wipes the plan', async () => {
    await N.go('home'); await N.page.waitForSelector('#fc'); await N.act('fc-exp'); const n0 = +(await N.page.locator('#fc-nf .stp b').innerText());
    await N.act(n0 < 4 ? 'fc-nf:1' : 'fc-nf:-1'); const n1 = +(await N.page.locator('#fc-nf .stp b').innerText());
    await O.go('home'); await O.act('diaper-open'); await O.act('diaper:wet'); await same(9);
    await O.page.reload(); await O.page.waitForSelector('#top h1'); await O.go('home'); await O.act('diaper-open'); await O.act('diaper:dirty'); await same(10);
    await N.page.reload(); await N.page.waitForSelector('#fc'); await N.act('fc-exp'); eq(+(await N.page.locator('#fc-nf .stp b').innerText()), n1, 'plan kept after the old phone wrote');
    eq((await N.page.evaluate(() => JSON.parse(localStorage.getItem('babycentre.v1')).data.plan.nf)), n1);
  });
  await step('calendar (1.20): a family date and a monthly photo from the new phone reach the old one as an appointment and a journal entry, and stay intact', async () => {
    const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'), n0 = await N.count();
    await N.page.click('[data-action="nav:more"]'); await N.page.click('[data-action="sub:appts"]'); await N.page.click('[data-action="fam-new"]'); await N.page.fill('#f-ftitle', 'Grandma visits'); await N.page.click('[data-action="fam-save"]');
    const dob = await N.page.evaluate(() => JSON.parse(localStorage.getItem('babycentre.v1')).data.baby.dob), m1 = new Date(dob + 'T12:00'); m1.setMonth(m1.getMonth() + 1);
    for (let i = 0; i < 4 && !(await N.page.locator('[data-action="aday:' + ymd(m1) + '"]').count()); i++) await N.page.click('[data-action="amonth:-1"]'); await N.page.click('[data-action="aday:' + ymd(m1) + '"]');
    const [fc] = await Promise.all([N.page.waitForEvent('filechooser'), N.page.click('[data-action="mphoto-add:1"]')]); await fc.setFiles(path.join(__dirname, '..', 'icon-512.png')); await N.page.waitForSelector('#cal-mark img');
    await same(n0 + 2, 10000);
    await O.page.click('[data-action="nav:more"]'); await O.page.click('[data-action="sub:dev"]'); await O.page.click('[data-action="sub:appts"]'); await O.page.click('[data-action="aview:list"]').catch(() => {}); const ov = await O.page.locator('#view').innerText(); ok(ov.includes('Grandma visits'), 'old phone lists it as an appointment: ' + ov.slice(0, 300));
    await O.go('home'); await O.act('diaper-open'); await O.act('diaper:wet'); await same(n0 + 3);
    const ev = await N.page.evaluate(() => JSON.parse(localStorage.getItem('babycentre.v1')).data.events); const fam = ev.find(e => e.reason === 'Grandma visits'), mp = ev.find(e => e.mp === 1);
    ok(fam && fam.kind === 'fam' && fam.allDay, 'still a family date'); ok(mp && mp.photo && mp.photo.length > 1000, 'photo kept'); ok(Object.keys(mock.docs).some(k => /^p_vcard_mp/.test(k)), 'photo in its own document');
  });
  await step('milestone photos (1.21): the old phone keeps them intact while it logs', async () => {
    const n0 = await N.count(); await N.page.click('[data-action="nav:milestones"]'); const c0 = await N.page.locator('#pcar .pc').count(); await N.page.click('#ms-photos [data-action="moment-new"]'); await N.page.fill('#f-mtitle', 'First laugh');
    const [fc] = await Promise.all([N.page.waitForEvent('filechooser'), N.page.click('[data-action="mpic-add"]')]); await fc.setFiles([path.join(__dirname, '..', 'icon-512.png'), path.join(__dirname, '..', 'icon-180.png')]); await N.page.waitForFunction(() => document.querySelectorAll('#m-pics img').length === 2); await N.page.click('[data-action="moment-save"]');
    await same(n0 + 3, 10000); await O.go('home'); await O.act('diaper-open'); await O.act('diaper:wet'); await same(n0 + 4);
    await N.page.reload(); await N.page.click('[data-action="nav:milestones"]'); eq(await N.page.locator('#pcar .pc').count(), c0 + 2, 'both photos still there'); ok((await N.page.evaluate(() => JSON.parse(localStorage.getItem('babycentre.v1')).data.events.filter(e => e.type === 'vcard' && e.of).length)) === 2);
  });
  eq(errors.length, 0, 'console errors: ' + errors.join(' | ')); console.log(errors.length ? '  FAIL console errors: ' + errors.join(' | ') : '  ok  no console errors on either phone');
  console.log('\n' + passed + ' passed, ' + fails.length + ' failed'); await browser.close(); mock.server.close(); process.exit(fails.length || errors.length ? 1 : 0);
})();
