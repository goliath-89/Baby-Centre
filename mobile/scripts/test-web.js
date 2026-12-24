// Runs www/ in Chromium with a stand-in for the phone's native side. Not a substitute for a real phone.
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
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
      PluginHeaders: [H('App', [m('addListener', 'callback'), m('removeListener', 'promise'), m('minimizeApp', 'promise')]), H('Share', [m('share', 'promise')]), H('Filesystem', [m('writeFile', 'promise')])],
      nativePromise(pl, me, o) { window.calls.push([pl, me, o]); return Promise.resolve(me === 'writeFile' ? { uri: 'file:///cache/' + o.path } : {}); },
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
  ok(!errs.length, 'no page errors ' + errs.join(' '));
  console.log(n - bad + ' passed, ' + bad + ' failed'); await b.close(); srv.close(); process.exit(bad ? 1 : 0);
})();
