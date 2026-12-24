// On the virtual phone, after smoke-android.sh: uses the app, plays the partner's phone through a stand-in shared log,
// and reads back what Android really shows. Prints one line per check; any FAIL stops the build.
const { execSync } = require('child_process'), fs = require('fs'), mock = require('./mock-log');
const APP = 'com.babycentre.preview', PORT = 9099, sh = c => execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 }), adb = c => sh('adb ' + c), sleep = ms => new Promise(r => setTimeout(r, ms));
const lines = []; let bad = 0;
const ok = (c, m, extra) => { if (!c) bad++; const s = (c ? 'ok ' : 'FAIL ') + m + (c || !extra ? '' : ' :: ' + extra); lines.push(s); console.log(s); };
const shown = () => adb('shell dumpsys notification --noredact').split('NotificationRecord(').slice(1).filter(x => x.includes('pkg=' + APP)).map(x => ({ title: (/android\.title=\S+ \((.*)\)/.exec(x) || [])[1] || '', text: (/android\.text=\S+ \((.*)\)/.exec(x) || [])[1] || '', chrono: /android\.showChronometer=Boolean \(true\)/.test(x), flags: (/ flags=(\S+)/.exec(x) || [])[1] || '', raw: x.slice(0, 1500) }));
const until = async (fn, s) => { for (let i = 0; i < s; i++) { try { const v = await fn(); if (v) return v; } catch (e) { } await sleep(1000); } return null; };
const find = (re, s = 20) => until(() => shown().find(n => re.test(n.title)), s), gone = (re, s = 20) => until(() => !shown().some(n => re.test(n.title)), s), all = () => shown().map(n => n.title + ' | ' + n.text).join(' ; ');
async function page() { // talks to the app's web view
  const pid = adb('shell pidof ' + APP).trim(); adb('forward tcp:9222 localabstract:webview_devtools_remote_' + pid);
  const t = await until(async () => (await (await fetch('http://127.0.0.1:9222/json')).json()).find(x => x.type === 'page'), 30), ws = new WebSocket(t.webSocketDebuggerUrl); let n = 0; const wait = {};
  await new Promise((y, no) => { ws.onopen = y; ws.onerror = no; }); ws.onmessage = e => { const m = JSON.parse(e.data); if (wait[m.id]) wait[m.id](m); };
  return x => new Promise(y => { wait[++n] = m => y(m.result && m.result.result && m.result.result.value); ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression: x, awaitPromise: true, returnByValue: true } })); });
}
(async () => {
  const sdk = +adb('shell getprop ro.build.version.sdk'), log = mock.start(PORT), H = 36e5, now = Date.now(), iso = t => new Date(t).toISOString();
  adb(`reverse tcp:${PORT} tcp:${PORT}`); adb(`shell pm grant ${APP} android.permission.POST_NOTIFICATIONS`); adb(`shell appops set ${APP} SCHEDULE_EXACT_ALARM allow`);
  let js = await page();
  const data = { schemaVersion: 2, data: { baby: { name: 'Test', dob: iso(now - 80 * 24 * H).slice(0, 10), u: 5 }, settings: { me: 'Aisha' }, events: [2, 5, 8, 11].map((h, i) => ({ id: 'feedtest000' + i, type: 'feed', kind: 'bottle', ml: 90, start: iso(now - h * H), end: iso(now - h * H + 6e5) })) } };
  await js(`localStorage.setItem('babycentre.v1', ${JSON.stringify(JSON.stringify(data))}); localStorage.setItem('babycentre.sync', ${JSON.stringify(JSON.stringify({ mode: 'fb', url: 'http://localhost:' + PORT, room: 'testroom', role: 'owner', dirty: {} }))}); location.reload()`);
  await sleep(5000); js = await page();
  ok(await until(() => log.listeners('testroom/live') === 1, 30), 'the background listener is connected'); ok(await find(/^Partner alerts are on/), 'and says so quietly', all());
  await js(`document.querySelector('[data-action="breast:L"]').click()`); await sleep(1500); await js(`(document.getElementById('confirm-yes')||{click(){}}).click()`);
  const feed = await find(/^Feeding on the left/); ok(feed && feed.chrono, 'a feed shows as a running timer', all()); ok(feed && (/ONGOING/.test(feed.raw) || /flags=0x[0-9a-f]*[2367abef]\b/.test(feed.raw)), 'that stays in the list', feed && feed.raw.slice(0, 400));
  if (sdk >= 36) ok(feed && /PROMOTED/.test(feed.raw), 'as an Android 16 live update', feed && feed.flags + ' ' + feed.raw.slice(0, 500));
  const live = await until(() => log.data['testroom/live'], 15); ok(live && live.timers.length === 1 && live.name === 'Aisha', 'and is announced to the partner');
  await js(`document.querySelector('[data-action="feed-pause"]').click()`); ok(await find(/paused at/), 'pausing shows on the notification', all()); await js(`document.querySelector('[data-action="feed-resume"]').click()`); await sleep(1500);
  adb('shell input keyevent KEYCODE_HOME'); await sleep(3000);
  const mine = (log.data['testroom/live'] || {}).timers || [], put = o => fetch(`http://localhost:${PORT}/rooms/testroom/live.json`, { method: 'PUT', body: JSON.stringify({ timers: mine, lf: Date.now(), nx: Date.now() + 3 * H, by: 'partnerphone', name: 'Nadia', u: Date.now(), ...o }) });
  const nap = { id: 'naptest0001', k: 'sleep', start: Date.now(), base: Date.now() };
  await put({ timers: [...mine, nap] }); ok(await find(/^Nadia started the sleep timer/), 'app closed: told that the partner started a timer', all()); ok(await find(/^Sleeping/), 'and the partner’s timer runs here too', all());
  adb('shell cmd statusbar expand-notifications'); await sleep(2500); execSync('adb exec-out screencap -p > screen-notify.png', { shell: '/bin/bash' }); adb('shell cmd statusbar collapse');
  adb('install -r android/app/build/outputs/apk/debug/app-debug.apk'); // an update stops the app, as a restart of the phone does
  ok(await find(/^Sleeping/, 30) && await find(/^Feeding on the left/), 'timers come back by themselves after an app update', all()); ok(await until(() => log.listeners('testroom/live') === 1, 40), 'and so does the listener');
  await put({}); ok(await find(/^Nadia stopped the sleep timer/), 'told that the partner stopped it', all()); ok(await gone(/^Sleeping/), 'and its running timer goes', all());
  // a feed that makes the next one due in about 40 seconds: usual setting is the forecast, 10 minutes ahead
  await put({ timers: [], lf: Date.now() + 1000, nx: Date.now() + 10 * 6e4 + 40000 }); await sleep(2000);
  ok(/BabyNotify|REMIND/.test(adb('shell dumpsys alarm').split('\n').filter(l => l.includes('REMIND')).join()), 'the feed reminder is set'); ok(await find(/^Next feed about/, 75), 'and arrives with the app closed', all());
  const crash = adb('logcat -d -b crash').split('\n').filter(l => l.includes(APP)); ok(!crash.length, 'no crashes', crash.slice(0, 5).join(' '));
})().catch(e => ok(false, 'test stopped: ' + (e && e.stack || e))).finally(() => {
  const esc = s => s.replace(/%/g, '%25').replace(/\r?\n/g, '%0A');
  if (bad) { try { lines.push(adb('logcat -d -s BabyNotify AndroidRuntime Capacitor/Console').split('\n').slice(-25).join('\n')); } catch (e) { } }
  console.log(`::${bad ? 'error' : 'notice'} title=Notifications::${esc(lines.join('\n').slice(0, 6000))}`); process.exit(bad ? 1 : 0);
});
