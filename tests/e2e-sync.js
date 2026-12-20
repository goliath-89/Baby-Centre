// End-to-end test of partner sync and Excel import/export, with two "phones" (separate browser contexts).
// Run: node tests/e2e-sync.js
// Run as if it were early afternoon local time, so entries a few hours old still fall on "today" in the Timeline.
const TZ = (() => { const off = ((13 - new Date().getUTCHours()) % 24 + 24 + 11) % 24 - 11; return off === 0 ? 'UTC' : 'Etc/GMT' + (off > 0 ? '-' + off : '+' + (-off)); })();
process.env.TZ = TZ;
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path'); const os = require('os'); const cp = require('child_process');
const { start, fakeClaude } = require('./mock-backends');
const ROOT = path.join(__dirname, '..'), TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'bcs-')), SHOTS = process.env.SHOTS || '';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const mock = start((q, r) => { const u = q.url.split(/[?#]/)[0], f = path.join(ROOT, u === '/' ? 'index.html' : u); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(d); } }); });
let passed = 0; const fails = [];
async function step(name, fn) { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { fails.push(name); console.log('  FAIL ' + name + '\n       ' + String(e.message).split('\n').slice(0, 5).join(' / ')); } }
function eq(a, b, m) { if (a !== b) throw new Error((m || 'expected') + ': ' + JSON.stringify(b) + ', got ' + JSON.stringify(a)); }
function ok(v, m) { if (!v) throw new Error(m || 'assertion failed'); }
const hasPy = (() => { try { cp.execSync('python3 -c "import openpyxl"', { stdio: 'ignore' }); return true; } catch { return false; } })();

(async () => {
  await new Promise(r => mock.server.listen(0, r)); const URL = 'http://localhost:' + mock.server.address().port + '/';
  const browser = await chromium.launch(); const errors = [];
  async function phone(init, arg) {
    const ctx = await browser.newContext({ timezoneId: TZ, viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'], acceptDownloads: true, serviceWorkers: 'block' });
    if (init) await ctx.addInitScript(init, arg);
    const page = await ctx.newPage();
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text())) errors.push(m.text()); }); page.on('pageerror', e => errors.push(String(e)));
    const p = {
      page, ctx, act: async a => { await page.click(`[data-action="${a}"]`); if (a === 'nav:more') await page.click('[data-action="sub:settings"]'); else if (/^(delete|save-edit|save-profile|import-paste|share-stop)$/.test(a) && await page.locator('#confirm-yes').count()) await page.click('#confirm-yes'); }, text: s => page.locator(s).first().innerText(),
      rows: () => page.locator('#view .row').count(), go: async v => { await page.click(`[data-action="nav:${v}"]`); if (v === 'more') await page.click('[data-action="sub:settings"]'); },
      stored: () => page.evaluate(() => JSON.parse(localStorage.getItem('babycentre.v1')).data),
      until: (fn, arg, ms) => page.waitForFunction(fn, arg, { timeout: ms || 6000 }),
      untilRows: (n, ms) => page.waitForFunction(n => document.querySelectorAll('#view .row').length === n, n, { timeout: ms || 6000 }),
      setup: async name => { await p.act('profile-open'); await page.fill('#f-name', name); await page.fill('#f-dob', new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10)); await p.act('save-profile'); }
    };
    await page.goto(URL); return p;
  }
  const A = await phone(), B = await phone(); let link = '';

  await step('sharing needs your own baby first; bad database address is refused', async () => {
    await A.go('more'); ok((await A.text('#share')).includes('Set up your baby first')); eq(await A.page.locator('[data-action="share-start"]').count(), 0); eq(await A.page.locator('#share [data-action="share-join"]').count(), 1);
    ok(await A.page.evaluate(() => document.querySelector('#view section').id === 'share'), 'sharing is the first section under More');
    await A.go('home'); await A.setup('Mia'); await A.act('bottle-open'); await A.act('save-bottle'); eq(await A.rows(), 1);
    await A.go('more'); eq(await A.text('#sync-status'), 'Not shared'); await A.act('share-start');
    await A.page.fill('#f-url', 'https://evil.example.com'); await A.act('share-create'); ok((await A.text('#sheet-err')).includes('database address'));
  });
  await step('start sharing uploads the log and shows an invite', async () => {
    await A.page.fill('#f-url', URL); await A.act('share-create'); await A.page.waitForSelector('#f-code');
    link = await A.text('#f-code'); ok(link.startsWith(URL + '#join=BC1.'), link); await A.act('share-copy'); eq(await A.page.evaluate(() => navigator.clipboard.readText()), link);
    const mail = decodeURIComponent(await A.page.getAttribute('#share-mail', 'href')); ok(mail.startsWith('mailto:?subject=Join Mia’s Baby Centre log&body=') && mail.includes(link), mail);
    if (SHOTS) await A.page.screenshot({ path: path.join(SHOTS, 's0-invite.png') });
    await A.act('sheet-close'); await A.until(() => document.querySelector('#sync-status').textContent === 'Shared · up to date');
    await A.act('share-code'); eq(await A.text('#f-code'), link, 'invite can be reopened'); await A.act('sheet-close');
    const room = Object.values(mock.rooms)[0]; ok(room.baby.name === 'Mia' && Object.keys(room).filter(k => k[0] === 'e').length === 1, JSON.stringify(Object.keys(room)));
    if (SHOTS) await A.page.screenshot({ path: path.join(SHOTS, 's1-more-shared.png') });
  });
  await step('partner joins from the invite link; sample data is replaced by the shared log', async () => {
    await B.page.goto(link); await B.page.waitForSelector('#f-invite'); eq(await B.page.inputValue('#f-invite'), link.split('#join=')[1]);
    if (SHOTS) await B.page.screenshot({ path: path.join(SHOTS, 's2-join.png') });
    await B.act('share-join-go'); await B.until(() => document.querySelector('#top h1').textContent === 'Mia'); await B.untilRows(1);
    eq(await B.page.locator('.banner').count(), 0); const s = await B.stored(); eq(s.demo, false); eq(s.events.length, 1); eq(s.baby.name, 'Mia');
  });
  await step('only the phone that started sharing can edit the profile, import, restore or erase; the partner can still download', async () => {
    await B.go('more'); eq(await B.page.locator('#view [data-action="import-open"], #view [data-action="xl-pick"], #view [data-action="erase-open"], #view [data-action="profile-open"]').count(), 0, 'partner controls hidden');
    ok((await B.text('#owner-note')).includes('Only the owner')); eq(await B.page.locator('#view [data-action="export"], #view [data-action="xl-export"]').count(), 2, 'partner can download');
    await A.go('more'); eq(await A.page.locator('#view [data-action="import-open"], #view [data-action="xl-pick"], #view [data-action="erase-open"], #view [data-action="profile-open"]').count(), 4, 'owner controls'); eq(await A.page.locator('#owner-note').count(), 0);
    await B.go('home');
  });
  await step('a nappy logged on one phone appears on the other within seconds', async () => {
    await A.go('home'); await A.act('diaper-open'); await A.act('diaper:wet'); await B.untilRows(2, 3000); ok((await B.text('.stat.diaper')).includes('1 today'));
  });
  await step('live timers are shared: sleep started on B shows on A, and A can end it', async () => {
    await B.act('sleep-toggle'); await A.page.waitForSelector('#sleep-run', { timeout: 3000 }); await A.act('sleep-toggle');
    await B.until(() => !document.querySelector('#sleep-run'), null, 3000); await B.untilRows(3); ok((await B.stored()).events.find(e => e.type === 'sleep').end);
  });
  await step('breast feed started on A, switched on B, finished on A', async () => {
    await A.act('breast:L'); await B.page.waitForSelector('.live.feed', { timeout: 3000 }); await B.page.waitForTimeout(1100); await B.act('breast:R');
    await A.until(() => /right/.test(document.querySelector('.live.feed')?.textContent || ''), null, 3000); await A.page.waitForTimeout(1100);
    await A.act('feed-pause'); await B.until(() => /Paused on the right/.test(document.querySelector('#feed-title')?.textContent || ''), null, 3000); await B.act('feed-resume'); await A.until(() => /Feeding on the right/.test(document.querySelector('#feed-title')?.textContent || ''), null, 3000); await A.act('feed-stop');
    await B.until(() => !document.querySelector('.live.feed'), null, 3000); const e = (await B.stored()).events.find(e => e.kind === 'breast'); ok(e.end && e.lsec >= 1 && e.rsec >= 1, JSON.stringify(e));
  });
  await step('delete and undo travel to the other phone', async () => {
    await A.page.locator('#view .row', { hasText: 'Nappy' }).click(); await A.act('delete'); await B.untilRows(3, 3000);
    await A.act('undo'); await B.untilRows(4, 3000);
  });
  await step('milestones and the baby profile are shared too', async () => {
    await B.go('milestones'); await B.act('ms:m0a'); await A.go('milestones'); await A.until(() => document.querySelector('#ms-count')?.textContent === '1 of 12', null, 3000);
    await A.go('more'); await A.act('profile-open'); await A.page.fill('#f-name', 'Mia Rose'); await A.act('save-profile'); await B.go('home'); await B.until(() => document.querySelector('#top h1').textContent === 'Mia Rose', null, 3000);
  });
  await step('forecast (1.19): night feeds planned on one phone show on the other, both ways', async () => {
    await A.go('home'); await B.go('home'); await A.page.waitForSelector('#fc'); await B.page.waitForSelector('#fc');
    await A.act('fc-exp'); await B.act('fc-exp');
    const nfB = () => B.page.locator('#fc-nf .stp b').innerText(), nfA = () => A.page.locator('#fc-nf .stp b').innerText(), n0 = +(await nfA());
    eq(+(await nfB()), n0, 'both phones start from the same plan');
    await A.act(n0 < 4 ? 'fc-nf:1' : 'fc-nf:-1'); const n1 = +(await nfA()); ok(n1 !== n0);
    await B.until(n => document.querySelector('#fc-nf .stp b') && +document.querySelector('#fc-nf .stp b').textContent === n, n1, 4000);
    await B.act(n0 < 4 ? 'fc-nf:-1' : 'fc-nf:1'); await A.until(n => +document.querySelector('#fc-nf .stp b').textContent === n, n0, 4000);
    eq((await A.stored()).plan.nf, null); eq((await B.stored()).plan.nf, null);
    await A.act('fc-exp'); await B.act('fc-exp');
  });
  await step('growth: the partner adds and edits measurements; the owner sets boy or girl; both phones see the same', async () => {
    const sub = async (P, v) => { await P.page.click('[data-action="nav:more"]'); if (v) await P.page.click('[data-action="sub:growth"]'); };
    await sub(B, 1); eq(await B.page.locator('#g-sex').count(), 0, 'partner is not asked boy or girl'); ok((await B.text('#g-wait')).includes('main phone')); eq(await B.page.locator('[data-action^="gsex:"]').count(), 0);
    await B.page.click('[data-action="growth-new"]'); await B.page.fill('#f-gwt', '4.5'); await B.page.click('[data-action="growth-save"]');
    await sub(A, 1); await A.until(() => /4\.5 kg/.test(document.querySelector('#view').textContent), null, 3000); await A.page.click('[data-action="gsex:m"]');
    await B.until(() => !document.querySelector('#g-sex') && /percentile: /.test(document.querySelector('#g-pct').textContent), null, 3000);
    await B.page.locator('[data-action^="growth-edit:"]').first().click(); await B.page.fill('#f-gwt', '4.6'); await B.page.click('[data-action="growth-save"]'); await B.page.click('#confirm-yes');
    await A.until(() => /4\.6 kg/.test(document.querySelector('#view').textContent), null, 3000);
    await A.go('more'); await B.go('home');
  });
  await step('appointments: the partner adds one, the owner adds notes, both phones see the same', async () => {
    const open = async P => { await P.page.click('[data-action="nav:more"]'); await P.page.click('[data-action="sub:appts"]'); await P.page.click('[data-action="aview:list"]'); };
    await B.page.click('[data-action="nav:home"]'); await open(B); await B.page.click('[data-action="appt-new"]'); await B.page.fill('#f-areason', 'Hearing test'); await B.page.click('[data-action="appt-save"]');
    await A.page.click('[data-action="nav:home"]'); await open(A); await A.until(() => /Hearing test/.test(document.querySelector('#view').textContent), null, 3000);
    await A.page.locator('#view .row', { hasText: 'Hearing test' }).click(); await A.page.fill('#f-anote', 'Passed both ears'); await A.page.click('[data-action="appt-save"]'); await A.page.click('#confirm-yes');
    await B.until(() => /Passed both ears/.test(document.querySelector('#view').textContent), null, 3000);
    await A.go('more'); await B.go('home');
  });
  await step('tasks: one phone adds a task, the partner ticks it on Home, and both see who did it', async () => {
    const hhmm = t => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }, ymd = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    await A.page.click('[data-action="nav:more"]'); await A.page.click('[data-action="sub:tasks"]'); await A.page.click('[data-action="task-new"]'); await A.page.click('[data-action="tpick:1"]');
    await A.page.fill('#f-tday', ymd(Date.now())); await A.page.fill('#f-tt0', hhmm(Date.now() - 10 * 6e4)); await A.page.click('[data-action="task-save"]');
    await B.go('home'); await B.until(() => /Vitamin drops/.test((document.querySelector('#task-card') || {}).textContent || ''), null, 4000);
    await B.page.locator('#task-card [data-action^="task-done:"]').first().click();
    await A.page.click('[data-action="ttab:today"]'); await A.until(() => /Done · \d/.test(document.querySelector('#tasks-today').textContent), null, 4000);
    await A.page.click('[data-action="ttab:all"]'); await A.page.locator('#tasks-all .row').first().click(); await A.page.click('[data-action="task-delete"]'); await A.page.click('#confirm-yes');
    await B.until(() => !document.querySelector('#task-card'), null, 4000);
    await A.go('more'); await B.go('home');
  });
  await step('units and appearance stay per phone', async () => {
    await A.act('units:oz'); await B.page.waitForTimeout(700); eq((await B.stored()).settings.units, 'ml'); await A.act('units:ml');
  });
  await step('calendar (1.20): a family date added on one phone shows on the other', async () => {
    const cal = async P => { await P.page.click('[data-action="nav:more"]'); await P.page.click('[data-action="sub:appts"]'); await P.page.click('[data-action="aview:list"]'); };
    await cal(B); await B.page.click('[data-action="fam-new"]'); await B.page.fill('#f-ftitle', 'Return to work'); await B.page.selectOption('#f-fcat', 'work'); await B.page.click('[data-action="fam-save"]');
    await cal(A); await A.until(() => (document.querySelector('#cal-fam-up') || {}).textContent.includes('Return to work'), null, 4000);
    await A.page.locator('#cal-fam-up .row').click(); await A.page.click('[data-action="fam-delete"]'); await A.page.click('#confirm-yes'); await B.until(() => document.querySelector('#cal-fam-up').textContent.includes('No family dates'), null, 4000);
    await A.go('home'); await B.go('home');
  });
  await step('offline: both phones keep logging, then merge when the connection returns', async () => {
    mock.goDown(); await A.go('home');
    await A.act('diaper-open'); await A.act('diaper:dirty'); await A.act('diaper-open'); await A.act('diaper:both'); await B.act('bottle-open'); await B.act('save-bottle');
    await A.page.waitForSelector('#sync-banner', { timeout: 8000 }); ok(/Offline · 2 changes waiting/.test(await A.text('#sync-banner')), await A.text('#sync-banner'));
    if (SHOTS) await A.page.screenshot({ path: path.join(SHOTS, 's3-offline.png') });
    eq(await A.rows(), 6); eq(await B.rows(), 5);
    mock.goUp(); await A.untilRows(7, 40000); await B.untilRows(7, 40000);
    await A.until(() => !document.querySelector('#sync-banner'), null, 30000);
    const ids = s => s.events.map(e => e.id).sort().join(); eq(ids(await A.stored()), ids(await B.stored()));
  });
  await step('sharing resumes after closing and reopening the app', async () => {
    await B.page.reload(); await B.go('more'); await B.until(() => document.querySelector('#sync-status').textContent === 'Shared · up to date');
    await A.act('diaper-open'); await A.act('diaper:wet'); await B.go('home'); await B.untilRows(8, 3000);
  });
  let xlsx = path.join(TMP, 'export.xlsx');
  await step('Excel export downloads a workbook with every sheet', async () => {
    await A.go('more'); const [dl] = await Promise.all([A.page.waitForEvent('download'), A.act('xl-export')]); ok(/^baby-centre-\d{4}-\d\d-\d\d\.xlsx$/.test(dl.suggestedFilename()), dl.suggestedFilename());
    await dl.saveAs(xlsx); ok(fs.statSync(xlsx).size > 2000); ok((await A.text('#snack')).includes('Excel file saved'));
    if (hasPy) { const names = cp.execFileSync('python3', ['-c', 'import openpyxl,sys;wb=openpyxl.load_workbook(sys.argv[1]);print(",".join(wb.sheetnames), wb["Feeds"].max_row, wb["Nappies"].max_row)', xlsx]).toString().trim(); eq(names, 'Feeds,Sleep,Nappies,Burps,Tummy time,Cry checks,Milestones,Milestone journal,Growth,Appointments,Vaccinations,Tasks,Task log,Baby,How to edit 4 5'); }
  });
  await step('Excel import: edited file updates this phone and the partner; undo restores both', async () => {
    if (!hasPy) return;
    const edited = path.join(TMP, 'edited.xlsx');
    cp.execFileSync('python3', ['-c', `
import openpyxl, sys, datetime
wb = openpyxl.load_workbook(sys.argv[1]); n = wb['Nappies']; n.delete_rows(2, 2)
f = wb['Feeds']; f.append([datetime.datetime.now() - datetime.timedelta(hours=2), 'Solids', None, None, None, 'Mango', None])
wb['Milestones']['D3'] = datetime.date.today()
wb.save(sys.argv[2])`, xlsx, edited]);
    await A.page.setInputFiles('#xlsx-file', edited); await A.page.waitForSelector('[data-action="xl-apply"]');
    const t = await A.text('.sheet'); ok(/4 feeds, 1 sleeps, 2 nappies/.test(t.replace(/\n/g, ' ')), t); ok(t.includes('partner'));
    if (SHOTS) await A.page.screenshot({ path: path.join(SHOTS, 's4-xl-confirm.png') });
    await A.act('xl-apply'); await A.go('home'); eq(await A.rows(), 7); ok((await A.text('#view')).includes('Mango'));
    await B.untilRows(7, 4000); ok((await B.text('#view')).includes('Mango')); eq(Object.keys((await B.stored()).milestones).length, 2);
    await A.act('undo'); eq(await A.rows(), 8); await B.untilRows(8, 4000); eq(Object.keys((await B.stored()).milestones).length, 1);
  });
  await step('Excel import: problems are listed and nothing changes', async () => {
    await A.go('more'); await A.page.setInputFiles('#xlsx-file', path.join(ROOT, 'icon-192.png')); await A.page.waitForSelector('#xl-errors'); ok((await A.text('#xl-errors')).includes('not an Excel'));
    await A.act('sheet-close');
    if (hasPy) {
      const bad = path.join(TMP, 'bad.xlsx'); cp.execFileSync('python3', ['-c', 'import openpyxl,sys;wb=openpyxl.load_workbook(sys.argv[1]);wb["Feeds"]["B2"]="Juice";wb["Sleep"]["B2"]="soon";wb.save(sys.argv[2])', xlsx, bad]);
      await A.page.setInputFiles('#xlsx-file', bad); await A.page.waitForSelector('#xl-errors'); const t = await A.text('#xl-errors'); ok(t.includes('Feeds, row 2') && t.includes('Sleep, row 2'), t); await A.act('sheet-close');
    }
    await A.go('home'); eq(await A.rows(), 8);
  });
  await step('a database that refuses writes is reported clearly', async () => {
    mock.state.denyWrites = true; await A.act('diaper-open'); await A.act('diaper:wet'); await A.page.waitForSelector('#sync-banner'); ok((await A.text('#sync-banner')).includes('cannot save to the shared log'));
    mock.state.denyWrites = false; await A.page.reload(); await B.untilRows(9, 8000);
  });
  await step('stop sharing on one phone keeps its copy and stops updates', async () => {
    await B.go('more'); await B.act('share-stop'); eq(await B.text('#sync-status'), 'Not shared'); eq(await B.page.locator('#view [data-action="erase-open"]').count(), 1, 'after stopping, the phone is its own again'); await A.act('diaper-open'); await A.act('diaper:wet');
    await B.go('home'); await B.page.waitForTimeout(1500); eq(await B.rows(), 9); eq(await A.rows(), 10);
  });
  await step('rejoining with the code catches up; bad codes and empty logs are explained', async () => {
    await B.go('more'); await B.act('share-join'); await B.page.fill('#f-invite', 'hello'); await B.act('share-join-go'); ok((await B.text('#sheet-err')).includes('not a Baby Centre invite'));
    await B.page.fill('#f-invite', link); await B.act('share-join-go'); await B.untilRows(10, 6000);
    const D = await phone(); await D.go('more'); await D.act('share-join'); const empty = 'BC1.' + Buffer.from(JSON.stringify({ u: URL.slice(0, -1), r: 'emptyroomemptyroom22' })).toString('base64url');
    await D.page.fill('#f-invite', empty); await D.act('share-join-go'); await D.until(() => /Nothing has been shared/.test(document.querySelector('#sheet-err')?.textContent || ''));
    eq(await D.text('#top h1'), 'Settings'); await D.act('sheet-close'); eq(await D.text('#sync-status'), 'Not shared'); await D.go('home'); eq(await D.text('#top h1'), 'Sample baby'); await D.ctx.close();
  });

  // Hosted (Claude page) mode with the fake shared store
  const CA = await phone(fakeClaude, { level: 'interact', owner: true, uid: 'u_a' }), CB = await phone(fakeClaude, { level: 'interact', uid: 'u_b' }), CV = await phone(fakeClaude, { level: 'view', uid: 'u_v' });
  const CN = await phone(() => { window.claude = { use: () => new Promise(ok => setTimeout(() => ok(null), 300)) }; });
  await step('hosted page without a shared store says so instead of offering a setup that cannot work', async () => {
    await CN.go('more'); ok((await CN.text('#share')).includes('Checking')); await CN.until(() => /not available in this view/.test(document.querySelector('#share').textContent));
    eq(await CN.page.locator('[data-action="share-start"],[data-action="share-join"],[data-action="share-claude"]').count(), 0); await CN.ctx.close();
  });
  await step('hosted page: owner turns sharing on and gets invite steps with a link to copy', async () => {
    await CA.go('more'); await CA.until(() => /Set up your baby first/.test(document.querySelector('#share').textContent)); eq(await CA.page.locator('[data-action="share-claude"]').count(), 0);
    await CA.go('home'); await CA.setup('Noah'); await CA.act('bottle-open'); await CA.act('save-bottle'); await CA.go('more'); await CA.act('share-claude');
    await CA.page.waitForSelector('#share-steps'); const steps = await CA.text('#share-steps'); ok(steps.includes('Editor') && steps.includes('Join Noah’s log'), steps);
    eq(await CA.text('#f-code'), 'https://claude.ai/artifact/test123'); await CA.act('share-copy'); eq(await CA.page.evaluate(() => navigator.clipboard.readText()), 'https://claude.ai/artifact/test123');
    if (SHOTS) await CA.page.screenshot({ path: path.join(SHOTS, 's5-hosted-invite.png') });
    await CA.act('sheet-close'); await CA.until(() => document.querySelector('#sync-status').textContent === 'Shared · up to date');
    ok(mock.docs.meta && Object.keys(mock.docs).some(k => /^b\d+$/.test(k)), 'records stored in bucket documents: ' + Object.keys(mock.docs));
  });
  await step('hosted page: partner opening the page joins the shared log automatically', async () => {
    await CB.page.reload(); await CB.until(() => document.querySelector('#top h1').textContent === 'Noah'); await CB.untilRows(1); eq(await CB.page.locator('#join-banner').count(), 0);
    ok((await CB.text('#snack')).includes('Showing Noah’s shared log')); await CB.go('more'); eq(await CB.text('#sync-status'), 'Shared · up to date');
  });
  await step('hosted page: the partner cannot edit the profile, import, restore or erase; the owner can', async () => {
    await CB.go('more'); eq(await CB.page.locator('#view [data-action="import-open"], #view [data-action="xl-pick"], #view [data-action="erase-open"], #view [data-action="profile-open"]').count(), 0); ok((await CB.text('#owner-note')).includes('Only the owner'));
    eq(await CB.page.locator('#view [data-action="export"], #view [data-action="xl-export"]').count(), 2); if (SHOTS) await CB.page.screenshot({ path: path.join(SHOTS, 's7-partner-more.png'), fullPage: true });
    await CA.page.reload(); await CA.go('more'); await CA.until(() => document.querySelector('#sync-status').textContent === 'Shared · up to date'); eq(await CA.page.locator('#view [data-action="import-open"], #view [data-action="xl-pick"], #view [data-action="erase-open"], #view [data-action="profile-open"]').count(), 4);
  });
  await step('hosted page: bottle units are set once by the owner and the partner inherits them; the partner is never asked boy or girl', async () => {
    await CA.until(() => !!JSON.parse(localStorage.getItem('babycentre.v1')).data.shared, null, 6000); // the owner's phone shares its units on its own
    await CB.until(() => (JSON.parse(localStorage.getItem('babycentre.v1')).data.shared || {}).units === 'ml', null, 6000);
    await CA.go('more'); await CA.act('units:oz'); ok((await CA.text('#snack')).includes('on both phones'), await CA.text('#snack'));
    await CB.until(() => JSON.parse(localStorage.getItem('babycentre.v1')).data.shared.units === 'oz', null, 6000);
    await CB.go('more'); eq(await CB.page.locator('[data-action^="units:"]').count(), 0, 'no units choice on the partner'); ok((await CB.text('#units')).includes('Ounces') && (await CB.text('#units')).includes('Set by the owner'), await CB.text('#units'));
    await CB.go('home'); await CB.act('bottle-open'); ok((await CB.text('.sheet')).includes(' oz'), 'the bottle sheet uses ounces'); await CB.act('sheet-close');
    await CB.page.click('[data-action="nav:more"]'); await CB.page.click('[data-action="sub:growth"]'); eq(await CB.page.locator('#g-sex, [data-action^="gsex:"]').count(), 0, 'not asked boy or girl'); eq(await CB.page.locator('#g-wait').count(), 1);
    await CA.page.click('[data-action="nav:more"]'); await CA.page.click('[data-action="sub:growth"]'); eq(await CA.page.locator('#g-sex').count(), 1, 'the owner is asked once');
    await CA.go('more'); await CA.act('units:ml'); await CB.until(() => JSON.parse(localStorage.getItem('babycentre.v1')).data.shared.units === 'ml', null, 6000); await CB.go('home'); await CA.go('home');
  });
  await step('hosted page: when the browser forgets everything, the partner is rejoined and keeps their units and theme', async () => {
    await CB.go('more'); await CB.act('theme:dark'); await CB.page.waitForTimeout(400); ok(mock.pdocs['data/users/u_b/prefs'] && mock.pdocs['data/users/u_b/prefs'].theme === 'dark', JSON.stringify(mock.pdocs));
    await CB.page.evaluate(() => localStorage.clear()); await CB.page.reload(); await CB.go('home');
    await CB.until(() => document.querySelector('#top h1').textContent === 'Noah'); await CB.untilRows(1); await CB.go('more');
    eq(await CB.page.locator('[data-action^="units:"]').count(), 0, 'units come from the owner'); eq(await CB.page.evaluate(() => document.documentElement.dataset.theme), 'dark', 'theme remembered');
    eq(await CB.text('#sync-status'), 'Shared · up to date');
    // after a deliberate Stop sharing, a forgotten browser does not rejoin by itself
    await CB.act('share-stop'); await CB.page.waitForTimeout(400); await CB.page.evaluate(() => localStorage.clear()); await CB.page.reload(); await CB.go('home');
    await CB.page.waitForSelector('#join-banner'); eq(await CB.text('#top h1'), 'Sample baby');
    await CB.page.click('#join-banner [data-action="share-claude"]'); await CB.until(() => document.querySelector('#top h1').textContent === 'Noah'); await CB.go('home'); await CB.untilRows(1);
  });
  await step('hosted page: someone with their own log is asked before it is combined', async () => {
    const P = await phone(); await P.setup('Own'); await P.act('diaper-open'); await P.act('diaper:wet'); const seed = await P.page.evaluate(() => localStorage.getItem('babycentre.v1')); await P.ctx.close();
    const ctx = await browser.newContext({ timezoneId: TZ, viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }); await ctx.addInitScript(fakeClaude, { level: 'interact', uid: 'u_d' });
    await ctx.addInitScript(s => { if (!localStorage.getItem('babycentre.v1')) localStorage.setItem('babycentre.v1', s); }, seed);
    const pg = await ctx.newPage(); await pg.goto(URL); await pg.waitForSelector('#join-banner'); eq(await pg.locator('#top h1').innerText(), 'Own', 'not combined without asking');
    await pg.click('#join-banner [data-action="share-claude"]'); await pg.waitForFunction(() => document.querySelector('#top h1').textContent === 'Noah', null, { timeout: 6000 });
    await pg.waitForFunction(() => document.querySelectorAll('#view .row').length === 2, null, { timeout: 6000 }); await CB.untilRows(2, 4000);
    await CA.go('home'); await CA.untilRows(2, 4000); await CA.page.locator('#view .row', { hasText: 'Nappy' }).first().click(); await CA.act('delete');
    await pg.waitForFunction(() => document.querySelectorAll('#view .row').length === 1, null, { timeout: 6000 }); await ctx.close();
  });
  await step('hosted page: changes flow both ways and survive a reload', async () => {
    await CB.act('sleep-toggle'); await CA.go('home'); await CA.page.waitForSelector('#sleep-run', { timeout: 3000 }); await CA.act('diaper-open'); await CA.act('diaper:wet'); await CB.untilRows(3, 3000);
    await CA.page.locator('#view .row', { hasText: 'Nappy' }).click(); await CA.act('delete'); await CB.untilRows(2, 3000);
    await CB.page.reload(); await CB.untilRows(2); await CA.act('sleep-toggle'); await CB.until(() => !document.querySelector('#sleep-run'), null, 4000);
  });
  await step('hosted page (1.19): the night-feed plan travels between phones; older phones ignore it', async () => {
    await CA.go('home'); const n = await CA.rows(); await CA.act('bottle-open'); await CA.act('save-bottle'); await CB.go('home'); await CB.untilRows(n + 1, 4000);
    await CA.page.waitForSelector('#fc'); await CB.page.waitForSelector('#fc'); await CA.act('fc-exp'); await CB.act('fc-exp');
    const n0 = +(await CA.page.locator('#fc-nf .stp b').innerText()); await CA.act(n0 < 4 ? 'fc-nf:1' : 'fc-nf:-1'); const n1 = +(await CA.page.locator('#fc-nf .stp b').innerText());
    await CB.until(v => document.querySelector('#fc-nf .stp b') && +document.querySelector('#fc-nf .stp b').textContent === v, n1, 4000);
    await CB.act(n0 < 4 ? 'fc-nf:-1' : 'fc-nf:1'); await CA.until(v => +document.querySelector('#fc-nf .stp b').textContent === v, n0, 4000);
    await CA.act('fc-exp'); await CB.act('fc-exp');
    await CA.page.locator('#view .row', { hasText: 'Bottle' }).first().click(); await CA.act('delete'); await CB.untilRows(n, 4000);
  });
  await step('hosted page: vaccine doses and card photos sync; each photo is stored in its own document, under the size limit', async () => {
    const vax = async P => { await P.page.click('[data-action="nav:more"]'); await P.page.click('[data-action="sub:vax"]'); };
    await vax(CB); await CB.page.click('[data-action="vax-open:bcg"]'); await CB.page.fill('#f-vwhere', 'Hospital'); await CB.page.click('[data-action="vax-save"]');
    await vax(CA); await CA.until(() => document.querySelectorAll('.vst.given').length === 1, null, 4000);
    const big = require('path').join(__dirname, '..', 'kkm-immunisation-schedule.webp');
    for (let i = 0; i < 3; i++) { await CA.page.click('[data-action="vtab:card"]'); await CA.page.setInputFiles('#card-file', big); await CA.page.waitForFunction(n => document.querySelectorAll('#vax-cards img').length === n, i + 1); }
    await CB.page.click('[data-action="vtab:card"]'); await CB.until(() => document.querySelectorAll('#vax-cards img').length === 3, null, 6000);
    const pd = Object.keys(mock.docs).filter(k => /^p_vcard_/.test(k)); eq(pd.length, 3, Object.keys(mock.docs).join()); ok(pd.every(k => JSON.stringify(mock.docs[k]).length < 262144));
    await CB.page.click('#vax-cards .vcard'); await CB.page.click('[data-action="card-delete"]'); await CB.page.click('#confirm-yes'); await CA.until(() => document.querySelectorAll('#vax-cards img').length === 2, null, 4000);
    eq(await CA.page.evaluate(() => JSON.parse(localStorage.getItem('babycentre.v1')).data.events.filter(e => e.type === 'vcard').length), 2);
    await CA.go('home'); await CB.go('home');
  });
  await step('hosted page (1.20): Calendar family dates and monthly photos reach the other phone; a photo has its own document', async () => {
    const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const cal = async P => { await P.page.click('[data-action="nav:more"]'); await P.page.click('[data-action="sub:appts"]'); };
    await cal(CA); await CA.page.click('[data-action="fam-new"]'); await CA.page.fill('#f-ftitle', 'Trip to Penang'); await CA.page.selectOption('#f-fcat', 'travel'); await CA.page.click('[data-action="fam-save"]');
    await cal(CB); await CB.page.click('[data-action="aview:list"]'); await CB.until(() => (document.querySelector('#cal-fam-up') || {}).textContent.includes('Trip to Penang'), null, 4000);
    const dob = (await CA.stored()).baby.dob, m1 = new Date(dob + 'T12:00'); m1.setMonth(m1.getMonth() + 1);
    const toDay = async (P, d) => { await P.page.click('[data-action="aview:cal"]'); for (let i = 0; i < 4 && !(await P.page.locator('[data-action="aday:' + ymd(d) + '"]').count()); i++) await P.page.click('[data-action="amonth:-1"]'); await P.page.click('[data-action="aday:' + ymd(d) + '"]'); };
    await toDay(CA, m1); const [fc] = await Promise.all([CA.page.waitForEvent('filechooser'), CA.page.click('[data-action="mphoto-add:1"]')]); await fc.setFiles(require('path').join(__dirname, '..', 'icon-512.png')); await CA.page.waitForSelector('#cal-mark img');
    await toDay(CB, m1); await CB.until(() => !!document.querySelector('#cal-mark img'), null, 6000);
    const pd = Object.keys(mock.docs).filter(k => /^p_vcard_mp/.test(k)); eq(pd.length, 1, Object.keys(mock.docs).join()); ok(JSON.stringify(mock.docs[pd[0]]).length < 262144);
    await CB.page.click('#cal-mark [data-action^="mphoto-del:"]'); await CB.page.click('#confirm-yes'); await CA.until(() => !document.querySelector('#cal-mark img'), null, 4000);
    await CA.page.click('[data-action="aview:list"]'); await CA.page.locator('#cal-fam-up .row').click(); await CA.page.click('[data-action="fam-delete"]'); await CA.page.click('#confirm-yes');
    await CB.page.click('[data-action="aview:list"]'); await CB.until(() => document.querySelector('#cal-fam-up').textContent.includes('No family dates'), null, 4000);
    await CA.go('home'); await CB.go('home');
  });
  await step('hosted page (1.21): two milestone photos reach the other phone, each in its own document', async () => {
    await CA.page.click('[data-action="nav:milestones"]'); await CA.page.click('#ms-photos [data-action="moment-new"]'); await CA.page.fill('#f-mtitle', 'First laugh');
    const [fc] = await Promise.all([CA.page.waitForEvent('filechooser'), CA.page.click('[data-action="mpic-add"]')]); await fc.setFiles([require('path').join(__dirname, '..', 'icon-512.png'), require('path').join(__dirname, '..', 'icon-180.png')]);
    await CA.page.waitForFunction(() => document.querySelectorAll('#m-pics img').length === 2); await CA.page.click('[data-action="moment-save"]');
    await CB.page.click('[data-action="nav:milestones"]'); await CB.until(() => document.querySelectorAll('#pcar .pc').length === 2, null, 6000);
    const pd = Object.keys(mock.docs).filter(k => /^p_vcard_ms_/.test(k)); eq(pd.length, 2, Object.keys(mock.docs).join()); ok(pd.every(k => JSON.stringify(mock.docs[k]).length < 262144));
    await CB.page.locator('#pcar .pc').first().click(); await CB.page.click('#pv-open'); await CB.page.click('[data-action="moment-delete"]'); await CB.page.click('#confirm-yes');
    await CA.until(() => !document.querySelector('#pcar .pc'), null, 4000); await CA.go('home'); await CB.go('home');
  });
  await step('hosted page: a tick records the Claude account; the other phone shows their first name, your own phone shows You; nobody is asked for a name', async () => {
    const hhmm = x => { const d = new Date(x); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }, ymd = x => { const d = new Date(x); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    await CA.page.click('[data-action="nav:more"]'); await CA.page.click('[data-action="sub:tasks"]'); await CA.page.click('[data-action="task-new"]'); await CA.page.click('[data-action="tpick:1"]');
    await CA.page.fill('#f-tday', ymd(Date.now())); await CA.page.fill('#f-tt0', hhmm(Date.now() - 10 * 6e4)); await CA.page.click('[data-action="task-save"]');
    await CB.go('home'); await CB.until(() => /Vitamin drops/.test((document.querySelector('#task-card') || {}).textContent || ''), null, 4000);
    await CB.page.locator('#task-card [data-action^="task-done:"]').first().click(); eq(await CB.page.locator('.sheet').count(), 0, 'no name question');
    const log = (await CB.stored()).events.find(e => e.type === 'tlog' && e.a === 'done'); eq(log.uid, 'u_b', 'the account id is stored'); ok(!log.by, 'no name is stored');
    await CA.page.click('[data-action="ttab:today"]'); await CA.until(() => /Done · Daniel · /.test(document.querySelector('#tasks-today').textContent), null, 4000);
    await CB.page.click('[data-action="tasks-open"]'); await CB.until(() => /Done · You · /.test(document.querySelector('#tasks-today').textContent), null, 4000);
    await CA.page.click('[data-action="ttab:all"]'); await CA.page.locator('#tasks-all .row').first().click(); await CA.page.click('[data-action="task-delete"]'); await CA.page.click('#confirm-yes');
    await CA.go('home'); await CB.go('home');
  });
  await step('hosted page: a view-only visitor sees the log but is told they cannot save', async () => {
    await CV.page.reload(); await CV.until(() => document.querySelector('#top h1').textContent === 'Noah'); await CV.untilRows(2);
    const before = JSON.stringify(mock.docs); await CV.act('diaper-open'); await CV.act('diaper:wet'); await CV.page.waitForSelector('#sync-banner'); ok((await CV.text('#sync-banner')).includes('cannot save'));
    eq(JSON.stringify(mock.docs), before, 'store untouched'); await CA.page.waitForTimeout(500); eq(await CA.rows(), 2);
  });
  await step('hosted page: a partner whose saved profile lost boy/girl (left by an older version, same stamp) gets it back and sees "What this means"', async () => {
    await CA.page.click('[data-action="nav:more"]'); await CA.page.click('[data-action="sub:growth"]'); await CA.page.click('[data-action="gsex:m"]');
    await CB.until(() => JSON.parse(localStorage.getItem('babycentre.v1')).data.baby.sex === 'm', null, 6000);
    await CB.page.click('[data-action="nav:more"]'); await CB.page.click('[data-action="sub:growth"]'); await CB.page.click('[data-action="growth-new"]'); await CB.page.fill('#f-gwt', '5.0'); await CB.page.click('[data-action="growth-save"]');
    await CB.page.waitForSelector('#g-meaning'); // the normal case
    // what an older version left behind: the same change stamp, but no sex
    await CB.page.evaluate(() => { const d = JSON.parse(localStorage.getItem('babycentre.v1')); delete d.data.baby.sex; localStorage.setItem('babycentre.v1', JSON.stringify(d)); });
    await CB.page.reload(); await CB.until(() => JSON.parse(localStorage.getItem('babycentre.v1')).data.baby.sex === 'm', null, 6000);
    await CB.page.click('[data-action="nav:more"]'); await CB.page.click('[data-action="sub:growth"]');
    eq(await CB.page.locator('#g-meaning').count(), 1, '"What this means" shows on the partner'); eq(await CB.page.locator('#g-wait, #g-sex').count(), 0, 'no boy/girl note or question');
    ok(/percentile/.test(await CB.text('#g-pct')), await CB.text('#g-pct'));
    await CB.page.click('[data-action="nav:home"]'); await CA.page.click('[data-action="nav:home"]');
  });
  await step('hosted page: each phone records its version on the log; a phone on an older version is offered a reload', async () => {
    await CA.until(v => (JSON.parse(localStorage.getItem('babycentre.v1')).data.appv || {}).ver === v, await CA.page.evaluate(() => document.documentElement.outerHTML.match(/VERSION = '([\d.]+)'/)[1]), 6000);
    await CA.page.click('[data-action="nav:more"]'); ok((await CA.text('#app-ver')).includes('up to date on this log'), await CA.text('#app-ver')); eq(await CA.page.locator('#update-banner').count(), 0);
    const cur = mock.docs.meta, rec = { ver: '9.9.9', u: Date.now() + 60000 };
    await fetch(URL + 'cdb', { method: 'POST', body: JSON.stringify({ op: 'update', id: 'meta', fields: { app: typeof cur.baby === 'string' ? JSON.stringify(rec) : rec }, level: 'interact', uid: 'u_a' }) });
    await CB.page.click('[data-action="nav:home"]'); await CB.page.waitForSelector('#update-banner', { timeout: 6000 }); ok((await CB.text('#update-banner')).includes('version 9.9.9'), await CB.text('#update-banner'));
    await CB.page.click('[data-action="nav:more"]'); ok((await CB.text('#app-ver')).includes('update available')); eq(await CB.page.locator('#update-banner [data-action="app-reload"]').count(), 1);
    await CB.page.click('[data-action="app-reload"]'); await CB.page.waitForLoadState('load'); await CB.page.waitForSelector('#view');
  });
  await step('no console errors on any phone', async () => { eq(errors.join(' | '), ''); });
  await browser.close(); mock.server.closeAllConnections(); mock.server.close(); fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`\n${passed} passed, ${fails.length} failed`); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
