// Runs www/ in Chromium with a stand-in for the phone's native side. Not a substitute for a real phone.
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), mock = require('./mock-log');
const www = path.join(__dirname, '..', 'www'); let bad = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } else console.log('ok', m); };
(async () => {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
  const srv = http.createServer((q, r) => { const f = path.join(www, q.url === '/' ? 'index.html' : path.basename(q.url)); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(0);
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 390, height: 844 } }), errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  await p.addInitScript(() => {
    window.calls = []; window.androidBridge = { postMessage() { } };
    const m = (name, rtype) => ({ name, rtype }), H = (name, ms) => ({ name, methods: ms });
    window.Capacitor = {
      PluginHeaders: [H('App', [m('addListener', 'callback'), m('removeListener', 'promise'), m('minimizeApp', 'promise')]), H('Share', [m('share', 'promise')]), H('Filesystem', [m('writeFile', 'promise')]), H('BabyNotify', ['update', 'status', 'allow', 'openExact', 'openBattery'].map(x => m(x, 'promise')))],
      nativePromise(pl, me, o) { window.calls.push([pl, me, o]); if (me === 'status' || me === 'allow') return Promise.resolve(window.perm || { on: true, exact: true, battery: true }); return Promise.resolve(me === 'writeFile' ? { uri: 'file:///cache/' + o.path } : {}); },
      nativeCallback(pl, me, o, cb) { if (o.eventName === 'backButton') window.back = () => cb({ canGoBack: false }); return Promise.resolve('1'); }
    };
  });
  await p.goto('http://localhost:' + srv.address().port + '/'); await p.waitForTimeout(800);
  const back = async () => { await p.evaluate(() => window.back()); await p.waitForTimeout(150); }, calls = x => p.evaluate(x => window.calls.filter(c => c[1] === x).map(c => c[2]), x);
  ok(await p.locator('#top-age').count() === 1, 'opens on Home');
  ok(await p.evaluate(() => typeof window.back) === 'function', 'back button is connected');
  await p.click('#nav [data-action="nav:more"]'); await back(); ok(await p.locator('#top-age').count() === 1, 'back from More goes Home');
  await back(); ok((await calls('minimizeApp')).length === 1, 'back on Home leaves the app');
  await p.click('#nav [data-action="nav:more"]'); await p.locator('[data-action="sub:tasks"]').first().click(); await back();
  ok(await p.locator('#top-age').count() === 0 && await p.locator('[data-action="sub:tasks"]').count() > 0, 'back from Tasks goes to More');
  await p.evaluate(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['hello'])); a.download = 'log.json'; a.click(); }); await p.waitForTimeout(400);
  const w = (await calls('writeFile'))[0], s = (await calls('share'))[0];
  ok(w && w.path === 'log.json' && Buffer.from(w.data, 'base64').toString() === 'hello', 'a saved file is written in full');
  ok(s && s.files && s.files[0] === 'file:///cache/log.json', 'and opens the share sheet');
  await p.evaluate(() => navigator.share({ title: 't', text: 'code', url: 'BC1.x' })); ok((await calls('share')).some(x => x.text === 'code\n\nBC1.x'), 'sharing an invite uses the phone share sheet');
  ok(await p.evaluate(async () => !(await navigator.serviceWorker.getRegistration())), 'no offline cache registered');
  // ---- notifications ----
  const log = mock.start(0), LURL = 'http://localhost:' + log.srv.address().port, H = 36e5, iso = t => new Date(t).toISOString(), t0 = Date.now();
  ok((await calls('update')).every(u => !u.timers.length && !u.lf && !u.room) && !(await calls('allow')).length, 'sample data never notifies or asks for permission');
  const feeds = [2, 5, 8, 11].map((h, i) => ({ id: 'f' + i, type: 'feed', kind: 'bottle', ml: 90, start: iso(t0 - h * H), end: iso(t0 - h * H + 6e5) }));
  const boot = async (share, events) => { await p.evaluate(([share, events, url]) => { const s = JSON.parse(localStorage.getItem('babycentre.v1') || 'null'); localStorage.setItem('babycentre.v1', JSON.stringify({ schemaVersion: 2, data: { baby: { name: 'Test', dob: new Date(Date.now() - 80 * 864e5).toISOString().slice(0, 10), u: 5 }, settings: { me: 'Aisha' }, events: events || (s && s.data.events) } })); if (share) localStorage.setItem('babycentre.sync', JSON.stringify({ mode: 'fb', url, room: 'testroom', role: 'owner', dirty: {} })); else localStorage.removeItem('babycentre.sync'); }, [share, events, LURL]); await p.goto('http://localhost:' + srv.address().port + '/'); await p.waitForTimeout(700); };
  const lastUp = async () => (await calls('update')).pop(), live = () => log.data['testroom/live'], tap = async a => { await p.click('[data-action="' + a + '"]'); if (await p.locator('#confirm-yes').count()) await p.click('#confirm-yes'); await p.waitForTimeout(500); };
  await p.evaluate(() => localStorage.clear()); await boot(false, feeds); let u = await lastUp();
  ok(u.lf === t0 - 2 * H && u.set.feed && u.set.mins === 0 && u.set.lead === 10, 'last feed and reminder settings are handed over'); ok((await calls('allow')).length === 1, 'asks for permission once there is a real log');
  ok(u.nx > t0 && u.nx % 1 === 0, 'the forecast gives the next feed');
  await tap('breast:L'); u = await lastUp(); ok(u.timers.length === 1 && u.timers[0].k === 'feed' && u.timers[0].side === 'L' && u.timers[0].mine && Math.abs(Date.now() - u.timers[0].base) < 3000, 'a feed timer is shown'); ok(!u.room, 'nothing to listen to without sharing');
  await tap('feed-pause'); u = await lastUp(); ok(u.timers[0].pause && u.timers[0].paused < 5000, 'a paused feed stands still'); await tap('feed-resume'); ok(!(await lastUp()).timers[0].pause, 'and runs again'); 
  await p.locator('.live [data-action="feed-stop"]').first().click(); await p.waitForTimeout(400); ok(!(await lastUp()).timers.length, 'gone when the feed is done');
  await boot(true); await p.waitForTimeout(500); ok(/\/rooms\/testroom\/live\.json$/.test((await lastUp()).room), 'listens to the shared log');
  await tap('breast:R'); await p.waitForTimeout(500); ok(live() && live().timers.length === 1 && live().name === 'Aisha' && live().by && live().u, 'a timer started here is announced to the partner'); ok((await lastUp()).timers[0].mine, 'and marked as this phone’s own');
  const mark = live().u; await p.evaluate(url => fetch(url + '/rooms/testroom/r.json', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ e_mpartner00001: { id: 'mpartner00001', type: 'sleep', start: new Date().toISOString(), end: null, u: Date.now() } }) }), LURL); await p.waitForTimeout(700);
  u = await lastUp(); ok(u.timers.length === 2 && u.timers.find(t => t.k === 'sleep').mine === false, 'the partner’s timer is known as theirs'); ok(live().u === mark, 'and is not announced back');
  await p.click('#nav [data-action="nav:more"]'); await p.click('[data-action="sub:settings"]'); await p.waitForTimeout(200);
  ok(await p.locator('#ntf').count() === 1 && await p.locator('#ntf [role="switch"]').count() === 3, 'three switches in Settings');
  await p.locator('#ntf').scrollIntoViewIfNeeded(); if (process.env.SHOT) await p.locator('#ntf').screenshot({ path: process.env.SHOT });
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'settings fit the screen');
  await p.click('[data-ntf="partner"]'); ok((await lastUp()).set.partner === false && await p.locator('[data-ntf="partner"]').getAttribute('aria-checked') === 'false', 'partner alerts can be turned off'); await p.click('[data-ntf="partner"]');
  await p.click('[data-ntf="mins:150"]'); await p.click('[data-ntf="lead:0"]'); u = await lastUp(); ok(u.set.mins === 150 && u.set.lead === 0, 'every 2h 30m, when due'); await p.reload(); await p.waitForTimeout(700); u = await lastUp(); ok(u.set.mins === 150 && u.set.partner, 'choices are kept');
  await p.evaluate(() => { window.perm = { on: false, exact: false, battery: false }; }); await p.click('#nav [data-action="nav:more"]'); await p.click('[data-action="sub:settings"]'); await p.waitForTimeout(300); ok(await p.locator('[data-ntf="allow"], [data-ntf="exact"], [data-ntf="battery"]').count() === 3, 'explains what the phone is blocking');
  if (process.env.SHOT) await p.locator('#ntf').screenshot({ path: process.env.SHOT.replace('.png', '-blocked.png') });
  log.stop();
  ok(!errs.length, 'no page errors ' + errs.join(' '));
  console.log(n - bad + ' passed, ' + bad + ' failed'); await b.close(); srv.close(); process.exit(bad ? 1 : 0);
})();
