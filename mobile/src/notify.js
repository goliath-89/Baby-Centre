// Android notifications: running timers, partner alerts and the feed reminder. This side works out what is true now and
// hands a small summary to Android (NotifyPlugin.java), which shows it even when the app is closed.
import { registerPlugin } from '@capacitor/core';
const Native = registerPlugin('BabyNotify');
const KEY = 'babycentre.ntf', KINDS = ['feed', 'sleep', 'burp', 'tummy'];
const rand = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => ('0' + b.toString(16)).slice(-2)).join('');

export function startNotify() {
  // Per phone, never shared: the switches, this phone's id and which running timers it started.
  let cfg = { timers: true, partner: true, feed: true, mins: 0, lead: 10, me: rand(), mine: [], asked: false };
  try { Object.assign(cfg, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { } };
  save();
  let app = null, allowed = null, changed = false, unsent = false, sending = false, sent = '', told = '', before = null;

  function timers(state, C) {
    return KINDS.map(k => C.active(state.events, k)).filter(Boolean).map(e => {
      const start = C.T(e.start), t = { id: e.id, k: e.type, start, base: start };
      if (e.type === 'feed') {
        const banked = ((e.lsec || 0) + (e.rsec || 0)) * 1000; // the clock counts feeding time only
        t.side = e.side; t.pause = !!e.paused || !e.segStart; t.paused = banked; t.base = t.pause ? 0 : C.T(e.segStart) - banked;
      }
      return t;
    });
  }
  // The next feed as the app shows it: by day the usual gap after the last feed, by night the planned night feeds.
  function nextFeed(a) {
    const f = a.forecast(a.now), n = f.night && f.events.find(e => e.k === 'feed' && e.a > a.now);
    return n ? n.a : a.C.predictFeed(a.state.events, a.state.baby.dob, a.now).at || 0;
  }
  function publish(a, live) { // the shared log keeps one small record of what is running, for the other phone to listen to
    const c = a.sync, body = JSON.stringify(live);
    if (!c || c.mode !== 'fb' || a.state.demo) { unsent = false; return; }
    if (!unsent || sending || a.status !== 'on') return;
    if (body === sent) { unsent = false; return; }
    sending = true; unsent = false;
    fetch(c.url + '/rooms/' + c.room + '/live.json', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...live, by: cfg.me, name: a.state.settings.me || '', u: Date.now() }) })
      .then(r => { sending = false; if (r.ok) sent = body; else if (r.status >= 500) unsent = true; if (unsent && app) setTimeout(() => drawn(app), 5000); }, () => { sending = false; unsent = true; setTimeout(() => { if (app) drawn({ ...app, now: Date.now() }); }, 10000); });
  }
  function drawn(a) {
    app = a;
    const { state, C, now } = a, demo = !!state.demo || !state.baby, run = demo ? [] : timers(state, C), ids = run.map(t => t.id), local = changed;
    if (local) { ids.forEach(id => { if (before && !before.includes(id) && !cfg.mine.includes(id)) cfg.mine.push(id); }); unsent = true; }
    const mine = before ? cfg.mine.filter(id => ids.includes(id)) : cfg.mine; if (mine.length !== cfg.mine.length || local) { cfg.mine = mine; save(); }
    changed = false; before = ids;
    const milk = state.events.filter(e => e.type === 'feed' && e.kind !== 'solids').reduce((m, e) => Math.max(m, C.T(e.start)), 0), live = { timers: run, lf: demo ? 0 : milk, nx: demo || !milk ? 0 : nextFeed(a) };
    publish(a, live);
    const shared = !demo && a.sync && a.sync.mode === 'fb';
    const out = { ...live, timers: run.map(t => ({ ...t, mine: !shared || cfg.mine.includes(t.id) })), me: cfg.me, set: { timers: cfg.timers, partner: cfg.partner, feed: cfg.feed, mins: cfg.mins, lead: cfg.lead }, room: shared ? a.sync.url + '/rooms/' + a.sync.room + '/live.json' : '' };
    const text = JSON.stringify(out);
    if (text !== told || local) { told = text; Native.update({ ...out, local }).catch(() => { told = ''; }); }
    // Ask for permission the first time it is of use: when real entries exist, not on the sample.
    if (!demo && milk && !cfg.asked && (cfg.timers || cfg.partner || cfg.feed)) { cfg.asked = true; save(); Native.allow({}).then(setAllowed, () => { }); }
  }
  function setAllowed(s) { const was = JSON.stringify(allowed); allowed = s; if (app && JSON.stringify(s) !== was && document.getElementById('ntf')) app.draw(); }
  const check = () => Native.status().then(setAllowed, () => { });

  const line = (k, title, note) => '<div class="line"><span><b>' + title + '</b><br><span class="note">' + note + '</span></span><button class="btn' + (cfg[k] ? ' pri' : '') + '" role="switch" aria-checked="' + cfg[k] + '" aria-label="' + title + '" data-ntf="' + k + '">' + (cfg[k] ? 'On' : 'Off') + '</button></div>';
  const pick = (seg, k, opts) => seg('ntf-' + k, opts, cfg[k]).replace(/data-action="ntf-/g, 'data-ntf="');
  const fix = (text, act, label) => '<div class="line"><span class="note">' + text + '</span><button class="btn" data-ntf="' + act + '">' + label + '</button></div>';
  function settings(seg) {
    if (!allowed) check();
    const shared = app && app.sync && app.sync.mode === 'fb', any = cfg.timers || cfg.partner || cfg.feed;
    return '<section class="sec" id="ntf"><h2>Notifications</h2><div class="card set">' +
      (allowed && !allowed.on && any ? fix('Notifications are blocked for this app on this phone.', 'allow', 'Allow') : '') +
      line('timers', 'Running timer', 'Keeps a feed, sleep, burp or tummy timer in your notifications until it stops.') +
      line('partner', 'Partner’s timers', shared ? 'Tells you when your partner starts or stops a timer, even with the app closed. A small “Partner alerts are on” notice stays in the list.' : 'Tells you when your partner starts or stops a timer. Works once both phones share a log: see Share with partner above.') +
      (cfg.partner && shared && allowed && !allowed.battery ? fix('If alerts arrive late, let this app run without battery limits.', 'battery', 'Battery') : '') +
      line('feed', 'Feed reminder', 'Before the next feed is due.') +
      (cfg.feed ? '<span class="note">Next feed is</span>' + pick(seg, 'mins', [[0, 'Forecast'], [120, '2h'], [150, '2h 30m'], [180, '3h'], [210, '3h 30m'], [240, '4h']]) + '<span class="note">' + (cfg.mins ? 'Counted from the start of the last milk feed, day and night.' : 'The forecast on Home: the usual gap by day, the planned feeds by night.') + '</span>' +
        '<span class="note">Remind me</span>' + pick(seg, 'lead', [[0, 'When due'], [10, '10 min before'], [20, '20 min before'], [30, '30 min before']]) +
        (allowed && !allowed.exact ? fix('Android may delay reminders. Allow exact times to get them on the minute.', 'exact', 'Allow') : '') : '') +
      '</div></section>';
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-ntf]'); if (!b) return;
    const [k, v] = b.dataset.ntf.split(':');
    if (k === 'allow') return void Native.allow({ settings: true }).then(setAllowed, () => { });
    if (k === 'exact') return void Native.openExact();
    if (k === 'battery') return void Native.openBattery();
    cfg[k] = v === undefined ? !cfg[k] : +v; save();
    if (cfg[k] && allowed && !allowed.on) Native.allow({}).then(setAllowed, () => { });
    if (app) app.draw();
  });
  // Back in the app: show again anything swiped away, and notice permissions changed in the phone's settings.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { told = ''; check(); if (app) drawn({ ...app, now: Date.now() }); } });
  window.BCNotify = { drawn, settings, changed: () => { changed = true; } };
}
