// Unit tests for the pure logic inside index.html. Run: node --test tests/core.test.js
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const src = html.match(/<script id="core">([\s\S]*?)<\/script>/)[1];
const sandbox = { module: { exports: {} } }; vm.runInNewContext(src, sandbox);
const C = sandbox.module.exports;
const { makeCry, makeSpeechLike } = require('./synth');
const H = 3600000, M = 60000, D = 86400000;
const NOW = new Date(2026, 10, 12, 14, 0).getTime();
const iso = t => new Date(t).toISOString();
const feed = (t, extra) => Object.assign({ id: 'f' + t, type: 'feed', kind: 'bottle', ml: 120, start: iso(t), end: iso(t) }, extra);
const sleep = (a, b) => ({ id: 's' + a, type: 'sleep', start: iso(a), end: b ? iso(b) : null });
const DOB = '2026-09-03'; // 70 days before NOW

test('age label and guidance by age', () => {
  assert.equal(C.ageDays(DOB, NOW), 70);
  assert.equal(C.ageLabel(DOB, NOW), '10 weeks old');
  assert.equal(C.ageLabel('2026-11-07', NOW), '5 days old');
  assert.equal(C.ageLabel('2026-04-10', NOW), '7 months old');
  assert.deepEqual([...C.wakeWindow(70)], [60, 90]);
  assert.equal(C.bandForAge(DOB, NOW), 0);
  assert.equal(C.bandForAge('2026-04-10', NOW), 2);
  assert.equal(C.bandForAge('2025-01-01', NOW), 3);
});

test('next feed uses the baby\'s own median gap once there is enough data', () => {
  const ev = [0, 1, 2, 3, 4].map(i => feed(NOW - 13 * H + i * 3 * H)); // every 3h, last at NOW-1h
  const p = C.predictFeed(ev, DOB, NOW);
  assert.equal(p.basis, 'yours'); assert.equal(p.gapMs, 3 * H); assert.equal(p.at, NOW - H + 3 * H);
});
test('age is the same in every time zone (a date of birth is a local day)', () => {
  const cp = require('child_process'), file = path.join(__dirname, '..', 'index.html');
  const code = "const vm=require('vm'),fs=require('fs');const h=fs.readFileSync(process.argv[1],'utf8');const sb={module:{exports:{}}};vm.runInNewContext(h.match(/<script id=\"core\">([\\s\\S]*?)<\\/script>/)[1],sb);const C=sb.module.exports;const now=new Date(2026,10,12,9,0).getTime();process.stdout.write(C.ageDays('2026-09-03',now)+'|'+C.ageLabel('2026-11-02',now))";
  for (const tz of ['America/New_York', 'Pacific/Auckland', 'Asia/Kuala_Lumpur', 'UTC']) {
    const out = cp.execFileSync(process.execPath, ['-e', code, file], { env: { ...process.env, TZ: tz } }).toString();
    assert.equal(out, '70|10 days old', tz);
  }
});
test('next feed falls back to the age default with little data, and ignores solids', () => {
  const ev = [feed(NOW - 2 * H), feed(NOW - 30 * M, { kind: 'solids' })];
  const p = C.predictFeed(ev, DOB, NOW);
  assert.equal(p.basis, 'age'); assert.equal(p.gapMs, 180 * M); assert.equal(p.at, NOW + H);
  assert.equal(C.predictFeed([], DOB, NOW).at, null);
});
test('next sleep window follows the last wake time', () => {
  const p = C.predictSleep([sleep(NOW - 3 * H, NOW - 30 * M)], DOB, NOW);
  assert.equal(p.asleep, false); assert.equal(p.from, NOW + 30 * M); assert.equal(p.to, NOW + 60 * M);
  assert.equal(C.predictSleep([sleep(NOW - 20 * M)], DOB, NOW).asleep, true);
});
test('with no sleep logged yet, the nap countdown runs from the end of the last burp', () => {
  const p = C.predictSleep([{ id: 'b', type: 'burp', start: iso(NOW - 40 * M), end: iso(NOW - 30 * M) }], DOB, NOW);
  assert.equal(p.basis, 'burp'); assert.equal(p.from, NOW + 30 * M); assert.equal(p.to, NOW + 60 * M);
  const q = C.predictSleep([{ id: 'b', type: 'burp', start: iso(NOW - 40 * M), end: iso(NOW - 30 * M) }, sleep(NOW - 3 * H, NOW - 50 * M)], DOB, NOW);
  assert.equal(q.basis, undefined); assert.equal(q.from, NOW + 10 * M, 'a logged wake time takes priority');
});
test('daily stats split sleep across midnight and count an ongoing sleep', () => {
  const mid = C.dayStart(NOW);
  const ev = [sleep(mid - 2 * H, mid + 5 * H), sleep(NOW - H), feed(NOW - 2 * H), feed(mid - 3 * H),
    { id: 'b', type: 'feed', kind: 'breast', side: 'R', start: iso(NOW - 4 * H), end: iso(NOW - 4 * H + 20 * M), lsec: 600, rsec: 600 },
    { id: 'd', type: 'diaper', kind: 'wet', start: iso(NOW - H) }];
  const [y, t] = C.dailyStats(ev, NOW, 2);
  assert.equal(y.sleepMs, 2 * H); assert.equal(t.sleepMs, 6 * H); assert.equal(t.longestMs, 5 * H);
  assert.equal(t.feeds, 2); assert.equal(y.feeds, 1); assert.equal(t.bottleMl, 120); assert.equal(t.lMs, 600000); assert.equal(t.diapers, 1);
  const prev = C.dailyStats(ev, NOW, 7, 7); assert.equal(prev.length, 7); assert.equal(prev[6].day, mid - 7 * D);
});

test('silence and quiet room noise are not reported as a cry', () => {
  assert.equal(C.analyzeCry(new Float32Array(48000 * 5), 48000).isCry, false);
  const noise = new Float32Array(48000 * 5).map(() => (Math.random() - 0.5) * 0.004);
  const a = C.analyzeCry(noise, 48000); assert.equal(a.isCry, false); assert.equal(a.reason, 'quiet');
});
test('loud broadband noise and low-pitched speech-like sound are rejected', () => {
  const noise = new Float32Array(48000 * 5).map(() => (Math.random() - 0.5) * 0.6);
  assert.equal(C.analyzeCry(noise, 48000).isCry, false);
  assert.equal(C.analyzeCry(makeSpeechLike(), 48000).isCry, false);
});
test('pitch and rhythm are measured accurately at 48k, 44.1k and 16k', () => {
  for (const sr of [48000, 44100, 16000]) {
    const a = C.analyzeCry(makeCry({ f0: 440, burst: 0.9, pause: 0.35, sr }), sr);
    assert.equal(a.isCry, true, 'sr ' + sr);
    assert.ok(Math.abs(a.features.f0 - 440) < 25, `f0 ${a.features.f0} at ${sr}`);
    assert.ok(Math.abs(a.features.burstDur - 0.9) < 0.15, `burst ${a.features.burstDur}`);
    assert.ok(Math.abs(a.features.pause - 0.35) < 0.12, `pause ${a.features.pause}`);
    assert.equal(a.features.bursts, 4);
  }
});
test('high pitch is tracked without octave errors', () => {
  for (const f0 of [320, 520, 650]) {
    const a = C.analyzeCry(makeCry({ f0, burst: 1.5, pause: 0.3 }), 48000);
    assert.ok(Math.abs(a.features.f0 - f0) < f0 * 0.07, `wanted ${f0}, got ${a.features.f0}`);
  }
});

const ctxNeutral = { ageDays: 70, sinceFeedMs: null, awakeMs: null, sinceDiaperMin: null, sinceFeedEndMin: null, gapMs: 3 * H, wake: [60, 90], counts: {} };
const classify = (opts, ctx) => C.classifyCry(C.analyzeCry(makeCry(opts), 48000).features, ctx || ctxNeutral);
test('acoustic profiles: rhythmic mid-pitch reads as hungry; long harsh high-pitch as pain; sparse low as tired or comfort', () => {
  assert.equal(classify({ f0: 430, burst: 0.9, pause: 0.35 }).top, 'hungry');
  const pain = classify({ f0: 600, burst: 2.6, pause: 0.2, harsh: 0.35 });
  assert.equal(pain.top, 'pain'); assert.ok(pain.distress >= 60, 'distress ' + pain.distress);
  const low = classify({ f0: 360, burst: 0.5, pause: 1.0 });
  assert.ok(['tired', 'comfort'].includes(low.top), low.top); assert.ok(low.distress < 30);
});
test('probabilities sum to 1 and are sorted', () => {
  const r = classify({});
  assert.ok(Math.abs(r.probs.reduce((a, p) => a + p[1], 0) - 1) < 1e-9);
  for (let i = 1; i < r.probs.length; i++) assert.ok(r.probs[i - 1][1] >= r.probs[i][1]);
});
test('logged context shifts the answer: overdue feed, long awake, recent feed', () => {
  const amb = { f0: 420, burst: 0.75, pause: 0.5 };
  const p = (r, id) => r.probs.find(x => x[0] === id)[1];
  const base = classify(amb);
  const hungry = classify(amb, { ...ctxNeutral, sinceFeedMs: 4 * H, sinceFeedEndMin: 230, awakeMs: 20 * M, sinceDiaperMin: 20 });
  assert.equal(hungry.top, 'hungry'); assert.ok(p(hungry, 'hungry') > p(base, 'hungry'));
  const justFed = classify(amb, { ...ctxNeutral, sinceFeedMs: 20 * M, sinceFeedEndMin: 10, awakeMs: 20 * M, sinceDiaperMin: 20 });
  assert.ok(p(justFed, 'hungry') < p(base, 'hungry')); assert.ok(p(justFed, 'gas') > p(base, 'gas'));
  const tired = classify({ f0: 380, burst: 0.6, pause: 0.8 }, { ...ctxNeutral, sinceFeedMs: 30 * M, sinceFeedEndMin: 90, awakeMs: 2.2 * H, sinceDiaperMin: 20 });
  assert.equal(tired.top, 'tired');
});
test('cryContext reads the log', () => {
  const ev = [feed(NOW - 2 * H), sleep(NOW - 4 * H, NOW - 80 * M), { id: 'd', type: 'diaper', kind: 'wet', start: iso(NOW - 50 * M) },
    { id: 'c', type: 'cry', start: iso(NOW - D), actual: 'tired' }];
  const c = C.cryContext(ev, DOB, NOW);
  assert.equal(c.sinceFeedMs, 2 * H); assert.equal(c.awakeMs, 80 * M); assert.equal(Math.round(c.sinceDiaperMin), 50); assert.equal(c.counts.tired, 1);
});
test('confirmed past answers nudge future results', () => {
  const amb = { f0: 400, burst: 0.6, pause: 0.7 };
  const a = classify(amb), b = classify(amb, { ...ctxNeutral, counts: { tired: 8 } });
  const p = (r, id) => r.probs.find(x => x[0] === id)[1];
  assert.ok(p(b, 'tired') > p(a, 'tired'));
});

test('reasons: presets, sound-based parents, free text', () => {
  assert.equal(C.reasonKey('Overtired'), 'overtired'); assert.equal(C.baseOf('overtired'), 'tired'); assert.equal(C.reasonKey('tired'), 'tired'); assert.equal(C.reasonKey('Tired / sleepy'), 'tired');
  assert.equal(C.reasonKey('Wanted Mum!'), 'x:wanted-mum'); assert.equal(C.reasonLabel('x:wanted-mum', 'Wanted Mum!'), 'Wanted Mum!'); assert.equal(C.reasonKey('  '), null);
  assert.ok(Object.keys(C.EXTRA).length >= 8);
});
test('personal model: similar confirmed cries pull the answer toward what they really were, including free-text reasons', () => {
  const ctx = { ageDays: 70, sinceFeedMs: 2 * H, gapMs: 3 * H, awakeMs: 80 * M, wake: [60, 90], sinceDiaperMin: 40, sinceFeedEndMin: 100, counts: {} };
  const ft = C.analyzeCry(makeCry({ f0: 430, burst: 0.9, pause: 0.35 }), 48000).features, fv = C.cryVector(ft, ctx, NOW), base = C.classifyCry(ft, ctx);
  assert.equal(C.personalize(base, fv, []).top, base.top, 'no history: unchanged');
  const near = k => ({ fv: Object.fromEntries(Object.entries(fv).map(([x, v]) => [x, v == null ? null : v + 0.1])), key: k });
  const one = C.personalize(base, fv, [near('overtired')]);
  assert.ok(one.probs.find(p => p[0] === 'overtired')[1] > 0.15 && one.top === base.top, 'one example nudges, does not take over');
  const many = C.personalize(base, fv, [near('overtired'), near('overtired'), near('overtired'), near('overtired'), near('overtired')]);
  assert.equal(many.top, 'overtired'); assert.equal(many.personal.near, 'overtired'); assert.ok(many.personal.weight > 0.5);
  const far = { fv: Object.fromEntries(Object.entries(fv).map(([x, v]) => [x, v == null ? null : v + 6])), key: 'x:wanted-mum' };
  const f = C.personalize(base, fv, [far, far, far, far, far]); assert.equal(f.top, base.top, 'very different past cries barely count');
  const custom = C.personalize(base, fv, [near('x:wanted-mum'), near('x:wanted-mum'), near('x:wanted-mum'), near('x:wanted-mum')]); assert.equal(custom.top, 'x:wanted-mum');
  const s = custom.probs.reduce((a, p) => a + p[1], 0); assert.ok(Math.abs(s - 1) < 1e-9);
  // the situation matters, not only the sound: same sound, very different feed timing, counts less
  const ctx2 = { ...ctx, sinceFeedMs: 10 * M, sinceFeedEndMin: 2, awakeMs: 5 * M }, fv2 = C.cryVector(ft, ctx2, NOW);
  const same = C.personalize(base, fv, [{ fv, key: 'hungry' }]).probs.find(p => p[0] === 'hungry')[1], diff = C.personalize(base, fv2, [{ fv, key: 'hungry' }]).probs.find(p => p[0] === 'hungry')[1];
  assert.ok(same > diff, 'feeds and sleep context are part of the comparison');
});
test('confirmed reasons count toward their sound-based cause in the overall tally', () => {
  const ev = [{ id: 'c1', type: 'cry', start: iso(NOW - H), actual: 'overtired' }, { id: 'c2', type: 'cry', start: iso(NOW - H), actual: 'x:wanted-mum', actualText: 'Wanted Mum' }];
  const c = C.cryContext(ev, DOB, NOW); assert.equal(c.counts.tired, 1); assert.equal(Object.keys(c.counts).length, 1);
});
test('WHO growth percentiles match the published standards', () => {
  const d = m => m * 30.4375, near = (a, b, tol) => Math.abs(a - b) <= tol;
  assert.ok(near(C.growthPct('wfa', 'm', d(12), 9.6479).p, 50, 0.5), 'median boy at 12 months');
  assert.ok(near(C.growthPct('wfa', 'm', d(12), 7.85).p, 3, 0.5) && near(C.growthPct('wfa', 'm', d(12), 11.83).p, 97, 0.5), 'P3 and P97 at 12 months (WHO chart: 7.8 / 11.8 kg)');
  assert.ok(near(C.growthPct('lhfa', 'm', 0, 49.8842).p, 50, 0.5) && near(C.growthPct('hcfa', 'm', 0, 34.4618).p, 50, 0.5));
  assert.ok(near(C.growthPct('wfa', 'f', 0, 3.2322).p, 50, 0.5), 'girls use their own table'); assert.ok(C.growthPct('wfa', 'f', 0, 3.3464).p > 55);
  const p15 = C.lmsValue(C.PCT_Z[1][1], C.whoLms('wfa', 'm', d(6))); assert.ok(near(C.growthPct('wfa', 'm', d(6), p15).p, 15, 0.1), 'lmsValue and growthPct agree');
  assert.equal(C.growthPct('wfa', 'm', d(25), 12), null, 'beyond 24 months: no percentile'); assert.equal(C.growthPct('wfa', 'm', d(6), 0), null);
  assert.ok(C.growthPct('wfa', 'm', d(6), 3).p < 0.1 && C.growthPct('wfa', 'm', d(6), 13).p > 99.9, 'extremes stay in range');
});
test('backup round trip keeps everything; bad or newer backups are refused', () => {
  const d = C.demoData(NOW), back = C.migrate(JSON.parse(JSON.stringify({ schemaVersion: C.SCHEMA, data: d })));
  assert.equal(back.events.length, d.events.length); assert.equal(back.baby.name, 'Sample baby'); assert.equal(Object.keys(back.milestones).length, 6);
  assert.throws(() => C.migrate({ hello: 1 }), /not a Baby Centre backup/);
  assert.throws(() => C.migrate({ schemaVersion: 99, data: { events: [] } }), /newer version/);
  assert.throws(() => C.migrate({ schemaVersion: 1, data: {} }), /no entries/);
});
test('sample data is a realistic, finished week', () => {
  const d = C.demoData(NOW), st = C.dailyStats(d.events, NOW, 7);
  assert.ok(d.events.every(e => e.type === 'appt' || new Date(e.start).getTime() <= NOW && (e.end === undefined || e.end)));
  for (const s of st.slice(1, 6)) { assert.ok(s.feeds >= 5 && s.feeds <= 12, 'feeds ' + s.feeds); assert.ok(s.sleepMs > 11 * H && s.sleepMs < 18 * H, 'sleep ' + s.sleepMs / H); }
  assert.equal(new Set(d.events.map(e => e.id)).size, d.events.length);
  assert.ok(d.events.some(e => e.type === 'appt' && new Date(e.start).getTime() > NOW), 'one upcoming sample appointment');
});

test('KKM vaccination schedule: due dates by calendar month, status windows, sex filter, names', () => {
  const day = t => { const d = new Date(t); return [d.getFullYear(), d.getMonth() + 1, d.getDate()]; };
  assert.deepEqual(day(C.addMonths('2026-01-31', 1)), [2026, 2, 28], 'end of month clamps'); assert.deepEqual(day(C.addMonths('2026-09-16', 3)), [2026, 12, 16]); assert.deepEqual(day(C.addMonths('2026-09-16', 84)), [2033, 9, 16]);
  const now = new Date(2026, 10, 25, 13).getTime(), D = 864e5;
  assert.equal(C.vaxStatus(now + 40 * D, null, now), 'later'); assert.equal(C.vaxStatus(now + 20 * D, null, now), 'soon'); assert.equal(C.vaxStatus(now + 10 * D, null, now), 'due');
  assert.equal(C.vaxStatus(now - 28 * D, null, now), 'due'); assert.equal(C.vaxStatus(now - 29 * D, null, now), 'overdue'); assert.equal(C.vaxStatus(now - 99 * D, { id: 1 }, now), 'given');
  assert.equal(C.vaxList('m').length, 13); assert.equal(C.vaxList('f').length, 14); assert.ok(C.vaxList('m').every(v => v[0] !== 'hpv'));
  assert.ok(!C.VAX.some(v => /measles|je/i.test(v[1])), 'Sabah/Sarawak-only vaccines are not in the Peninsular list');
  assert.deepEqual(C.vaxName({ key: 'pcvb' }), { name: 'Pneumococcal (PCV)', dose: 'Booster', opt: false }); assert.equal(C.vaxName({ key: 'o:flu', dose: 'Dose 2' }).name, 'Influenza (flu)'); assert.equal(C.vaxName({ key: 'x:dengue', name: 'Dengue' }).opt, true);
  assert.equal(C.vaxKey('MMR', 'dose 2'), 'mmr2'); assert.equal(C.vaxKey('hepatitis a', ''), 'o:hepa'); assert.equal(C.vaxKey('BCG', 'Dose 9'), 'x:bcg');
  assert.ok(C.okCard('data:image/jpeg;base64,AAAA')); assert.ok(!C.okCard('data:image/png;base64,AAAA')); assert.ok(!C.okCard('data:image/jpeg;base64,' + 'A'.repeat(200000)));
});

test('tasks: due times on a schedule, several times a day, every N days, weekly, monthly, once, and endings', () => {
  const at = (d, h, m) => new Date(2026, 10, d, h, m || 0).getTime(), L = {};
  const drops = { id: 'd', start: iso(at(10, 15)), kind: 'daily', n: 1, times: ['15:00'], from: 'schedule' };
  assert.deepEqual(C.taskOcc(drops, L, at(24, 0), at(26, 23)).map(x => new Date(x).getDate()), [24, 25, 26]);
  const ster = { id: 's', start: iso(at(10, 9)), kind: 'daily', times: ['15:30', '09:00'], from: 'schedule' };
  assert.deepEqual(C.taskOcc(ster, L, at(26, 0), at(26, 23)).map(x => new Date(x).getHours()), [9, 15], 'two times a day, sorted');
  const every2 = { id: 'e', start: iso(at(10, 9)), kind: 'days', n: 2, times: ['09:00'], from: 'schedule' };
  assert.deepEqual(C.taskOcc(every2, L, at(20, 0), at(26, 23)).map(x => new Date(x).getDate()), [20, 22, 24, 26]);
  const weekly = { id: 'w', start: iso(at(14, 10)), kind: 'weekly', n: 1, times: ['10:00'], from: 'schedule' };
  assert.deepEqual(C.taskOcc(weekly, L, at(1, 0), at(30, 23)).map(x => new Date(x).getDate()), [14, 21, 28], 'never before the first due');
  const monthly = { id: 'm', start: iso(new Date(2026, 0, 31, 8).getTime()), kind: 'monthly', times: ['08:00'], from: 'schedule' };
  assert.deepEqual(C.taskOcc(monthly, L, new Date(2026, 0, 1).getTime(), new Date(2026, 3, 30, 23).getTime()).map(x => new Date(x).getDate()), [31, 28, 31, 30], 'clamped to month end');
  assert.equal(C.taskOcc({ id: 'o', start: iso(at(27, 9)), kind: 'once', times: ['09:00'] }, L, at(1, 0), at(30, 0)).length, 1);
  assert.equal(C.taskOcc(Object.assign({}, drops, { ends: { k: 'count', count: 3 } }), L, at(1, 0), at(30, 23)).length, 3, 'ends after 3 times');
  assert.equal(C.taskOcc(Object.assign({}, drops, { ends: { k: 'date', date: '2026-11-12' } }), L, at(1, 0), at(30, 23)).length, 3, 'ends on a date');
});
test('tasks: the Home card shows the latest open one, counts missed ones, hides postponed ones until near their new time', () => {
  const at = (d, h, m) => new Date(2026, 10, d, h, m || 0).getTime(), now = at(26, 15, 20);
  const t = { id: 'd', start: iso(at(10, 15)), kind: 'daily', times: ['15:00'], from: 'schedule' }, log = (d, a, x) => Object.assign({ id: C.tlogId('d', d), type: 'tlog', task: 'd', start: iso(d), a, at: iso(d + 6e5) }, x);
  let ev = [20, 21, 22, 23, 24].map(d => log(at(d, 15), 'done')), L = C.taskLogs(ev, 'd');
  let due = C.taskDue(t, L, now); assert.equal(due.due, at(26, 15)); assert.equal(due.miss, 1, 'yesterday was not ticked');
  ev.push(log(at(26, 15), 'later', { until: iso(now + 60 * M) })); L = C.taskLogs(ev, 'd');
  assert.equal(C.taskDue(t, L, now), null, 'postponed an hour: hidden'); assert.equal(C.taskDue(t, L, now + 31 * M).later, true, 'back 30 minutes before');
  assert.equal(C.taskNext(t, L, now).eff, now + 60 * M);
  ev.push(log(at(25, 15), 'missed'), log(at(26, 15), 'done')); L = C.taskLogs(ev, 'd');
  assert.equal(C.taskDue(t, L, now), null); assert.equal(new Date(C.taskNext(t, L, now).due).getDate(), 27);
  assert.equal(C.taskDue(Object.assign({}, t, { paused: true }), {}, now), null, 'paused tasks never show');
  assert.equal(C.tlogId('d', at(26, 15)), C.tlogId('d', iso(at(26, 15))), 'the same due time gives the same record on every phone');
});
test('tasks: "counts from when done" moves the next one from the day it was ticked; skip keeps the gap from the last time done', () => {
  const at = (d, h, m) => new Date(2026, 10, d, h, m || 0).getTime();
  const bath = { id: 'b', start: iso(at(10, 9)), kind: 'days', n: 2, times: ['09:00'], from: 'done' };
  assert.deepEqual(C.taskOcc(bath, {}, at(10, 0), at(13, 0)).map(x => new Date(x).getDate()), [10, 12], 'not done yet: from the first due');
  const L = { [at(24, 9)]: { a: 'done', at: iso(at(25, 19)) } }; // done a day late, in the evening
  const next = C.taskNext(bath, L, at(25, 20)); assert.deepEqual([new Date(next.due).getDate(), new Date(next.due).getHours()], [27, 9], 'two days after it was done, at 9');
  L[at(27, 9)] = { a: 'skip', at: iso(at(27, 10)) }; assert.equal(new Date(C.taskNext(bath, L, at(27, 11)).due).getDate(), 29, 'after a skip, one more step');
  assert.equal(C.taskOcc(Object.assign({}, bath, { ends: { k: 'count', count: 1 } }), L, at(1, 0), at(30, 0)).filter(d => !L[d]).length, 0, 'ends after being done once');
});
test('tasks: rule text and the calendar file', () => {
  const t = { id: 'b1', name: 'Bath; time, warm', start: iso(new Date(2026, 10, 27, 9).getTime()), kind: 'days', n: 2, times: ['09:00'], from: 'done', note: 'Lotion after', ends: { k: 'count', count: 10 } };
  assert.match(C.taskRule(t), /^Every 2 days at 9:00\s?AM, 10 times · counts from when done$/i);
  const ics = C.taskIcs(t, NOW);
  assert.match(ics, /BEGIN:VCALENDAR\r\n/); assert.ok(ics.includes('SUMMARY:Bath\\; time\\, warm\r\n'), 'text is escaped'); assert.match(ics, /RRULE:FREQ=DAILY;INTERVAL=2;COUNT=10\r\n/); assert.match(ics, /TRIGGER:PT0M/); assert.match(ics, /DTSTART:20261127T090000/);
  const two = C.taskIcs({ id: 'm', name: 'Medicine', start: iso(new Date(2026, 10, 27, 8).getTime()), kind: 'daily', times: ['08:00', '20:00'], from: 'schedule' }, NOW);
  assert.equal(two.match(/BEGIN:VEVENT/g).length, 2, 'one event per time of day'); assert.match(two, /RRULE:FREQ=DAILY\r\n/);
});

test('growth: WHO weight-for-length matches published medians, and the plain-language report reads the numbers correctly', () => {
  assert.ok(Math.abs(C.wflPct('m', 65, 7.2666).p - 50) < 0.1, 'boys 65 cm median 7.27 kg'); assert.ok(Math.abs(C.wflPct('f', 50, 3.3518).p - 50) < 0.1, 'girls 50 cm median');
  assert.ok(Math.abs(C.wflPct('m', 65.5, (7.2666 + C.wflPct.length * 0 + 7.2666) / 2).p - 50) < 8, 'between rows is interpolated'); assert.equal(C.wflPct('m', 40, 3), null);
  const dob = '2026-07-01', day = d => new Date(2026, 6, 1 + d, 12).getTime(), zOf = p => [[3, -1.880794], [8, -1.405072], [16, -0.994458], [50, 0]].find(x => x[0] === p)[1];
  const at = (ind, d, p) => Math.round(C.lmsValue(zOf(p), C.whoLms(ind, 'm', d)) * 100) / 100, g = (d, wt, len, hc) => ({ id: 'g' + d, type: 'growth', start: new Date(day(d)).toISOString(), wt, len, hc });
  // The example from the feedback: weight 16th, length 8th at 4 months, following the same curve since 2 months.
  const ev = [g(61, at('wfa', 61, 16), at('lhfa', 61, 8), at('hcfa', 61, 50)), g(122, at('wfa', 122, 16), at('lhfa', 122, 8), at('hcfa', 122, 50))];
  const r = C.growthReport(ev, { dob, sex: 'm' }, day(125));
  assert.match(r.headline, /^Overall: smaller than average and (well-proportioned|solidly built)\.$/, r.headline);
  assert.match(r.lines[0].text, /^Weight 16th percentile\. Out of 100 boys the same age, about 16 weigh less and 84 weigh more\. Within the usual range/);
  assert.match(r.lines[1].text, /^Length 8th percentile/); assert.ok(r.wfl && r.wfl.p > 15 && r.wfl.p < 97, 'proportion ' + (r.wfl && r.wfl.p)); assert.equal(r.flags.length, 0); assert.ok(r.steady, 'on the same curve');
  // Below the 3rd percentile, and a drop across two lines, are flagged.
  const low = C.growthReport([g(61, at('wfa', 61, 50), at('lhfa', 61, 50)), g(122, at('wfa', 122, 3) - 0.3, at('lhfa', 122, 50))], { dob, sex: 'm' }, day(125));
  assert.ok(low.flags.some(f => /Weight is below the 3rd/.test(f)), low.flags.join(' | ')); assert.ok(low.flags.some(f => /Weight has dropped across two percentile lines/.test(f))); assert.ok(low.flags.some(f => /Weight for length is below the 3rd/.test(f)));
  assert.match(low.headline, /very small for age and thin for their length/);
  assert.deepEqual(C.growthReport(ev, { dob }, day(125)), { needSex: true }); assert.equal(C.growthReport([], { dob, sex: 'm' }, day(125)), null);
});

test('insights: night and day sleep, bedtime, naps, night feeds, cluster feeding, side balance and nappies over a period', () => {
  const at = (d, h, m) => new Date(2026, 10, d, h, m || 0).getTime(), ev = [], now = at(20, 12), H6 = 60000;
  const sl = (a, b) => ev.push({ id: 's' + a, type: 'sleep', start: iso(a), end: iso(b) }), bf = (t, l, r) => ev.push({ id: 'b' + t, type: 'feed', kind: 'breast', side: 'L', start: iso(t), end: iso(t + (l + r) * 1000), lsec: l, rsec: r }), dp = (t, k) => ev.push({ id: 'd' + t, type: 'diaper', kind: k, start: iso(t) });
  for (let d = 14; d <= 19; d++) {
    sl(at(d, 20, 30), at(d + 1, 2)); sl(at(d + 1, 2, 40), at(d + 1, 6, 30)); // bedtime 8:30 PM, one night feed at 2:10
    sl(at(d, 9), at(d, 10)); sl(at(d, 12), at(d, 13, 30)); // two naps, 1h 30m awake between
    bf(at(d + 1, 2, 10), 600, 600); [7, 11, 14].forEach(h => bf(at(d, h), 900, 300)); [17, 18, 19].forEach(h => bf(at(d, h, 30), 600, 600)); // evening cluster from 5:30 PM
    [8, 10, 12, 14, 16, 18].forEach(h => dp(at(d, h), h === 12 ? 'dirty' : 'wet'));
  }
  const r = C.periodStats(ev, C.dayList(at(14, 0), 6), now);
  assert.equal(r.fullDays, 6); assert.equal(r.nights, 6, 'every night ended before noon on the 20th'); assert.equal(C.periodStats(ev, C.dayList(at(14, 0), 6), at(20, 6)).nights, 5, 'a night still going is left out');
  assert.equal(Math.round(r.nightSleep / 6e4), 330 + 230, 'night sleep 7 PM–7 AM'); assert.equal(Math.round(r.daySleep / 6e4), 150); assert.equal(r.naps, 2);
  assert.equal(Math.round(r.bedtime), 20 * 60 + 30); assert.equal(Math.round(r.bedSpread), 0); assert.equal(r.nightFeeds, 1); assert.equal(Math.round(r.wake), 120);
  assert.equal(Math.round(r.feeds * 6), 41, 'the first day has no feed from the night before'); assert.equal(r.clusterDays, 6); assert.equal(Math.round(r.clusterAt), 17 * 60 + 30);
  assert.ok(r.leftShare > 0.55 && r.leftShare < 0.65, 'more on the left: ' + r.leftShare); assert.equal(r.wet, 5); assert.equal(r.dirty, 1); assert.equal(Math.round(r.dirtyGapMax / 36e5), 24);
  const thin = C.periodStats([{ id: 'm', type: 'moment', start: iso(at(15, 12)), title: 'x' }], C.dayList(at(14, 0), 6), now); assert.equal(thin.fullDays, 0, 'a milestone alone is not a logged day');
});

test('insights v1.17: sweet spot found only for a real effect, patterns need a clear difference, personal bests and streak', () => {
  const at = (d, h, m) => new Date(2026, 10, d, h, m || 0).getTime(), mk = () => { let n = 0; const ev = []; return { ev, add: o => ev.push(Object.assign({ id: 'e' + n++ }, o)) }; };
  // Naps after 80–100 min awake last 90 min; after shorter or longer windows, 45 min.
  const A = mk(); for (let d = 10; d <= 20; d++) { let t = at(d, 7); A.add({ type: 'sleep', start: iso(at(d, 5)), end: iso(t) }); [50, 90, 130, 85].forEach(w => { const s = t + w * 6e4, len = w >= 80 && w < 100 ? 90 : 45; A.add({ type: 'sleep', start: iso(s), end: iso(s + len * 6e4) }); t = s + len * 6e4; }); }
  const sw = C.sweetSpot(A.ev, at(21, 6), [60, 90]); assert.ok(sw, 'found'); assert.ok(sw.from >= 60 && sw.to <= 105 && sw.nap >= 85, JSON.stringify(sw));
  assert.equal(C.sweetSpot(A.ev, at(21, 6), [180, 240]), null, 'ignored when far from the guide for the age');
  const B = mk(); for (let d = 10; d <= 20; d++) { let t = at(d, 7); B.add({ type: 'sleep', start: iso(at(d, 5)), end: iso(t) }); [50, 90, 130, 85].forEach((w, i) => { const s = t + w * 6e4, len = 50 + ((d * 7 + i * 13) % 20); B.add({ type: 'sleep', start: iso(s), end: iso(s + len * 6e4) }); t = s + len * 6e4; }); }
  assert.equal(C.sweetSpot(B.ev, at(21, 6), [60, 90]), null, 'no sweet spot when nap length does not depend on time awake');
  assert.equal(C.patterns(B.ev, at(21, 6)).length, 0, 'no patterns in data without one');
  const P = mk(); for (let d = 1; d <= 20; d++) { P.add({ type: 'sleep', start: iso(at(d, 6)), end: iso(at(d, 7)) }); [9, 12, 15].forEach((h, i) => { const tu = (d + i) % 2 === 0; if (tu) P.add({ type: 'tummy', start: iso(at(d, h - 1, 10)), end: iso(at(d, h - 1, 25)) }); const len = (tu ? 80 : 45) + ((d * 7 + i * 3) % 11); P.add({ type: 'sleep', start: iso(at(d, h)), end: iso(at(d, h) + len * 6e4) }); }); }
  const pt = C.patterns(P.ev, at(21, 12)); assert.equal(pt.length, 1); assert.match(pt[0].t, /after tummy time lasted <b>3\d min longer/);
  const b = C.bests(P.ev, at(20, 20)); assert.equal(Math.round(b.sleep.v / 6e4), 90); assert.equal(Math.round(b.tummy.v / 6e4), 30); assert.equal(b.streak, 20, 'every day had 15+ min of tummy time');
});

test('tummy time aim follows age, and period stats give tummy minutes per logged day', () => {
  const a = d => { const x = C.tummyAim(d); return [x.lo, x.hi, x.label]; };
  assert.deepStrictEqual(a(0), [5, 10, 'Newborn']); assert.deepStrictEqual(a(27), [5, 10, 'Newborn']);
  assert.deepStrictEqual(a(28), [10, 15, '1 month']); assert.deepStrictEqual(a(70), [15, 30, '2 months']);
  assert.deepStrictEqual(a(91), [30, 60, '3 months']); assert.deepStrictEqual(a(130), [60, 80, '4 months']); assert.deepStrictEqual(a(200), [60, null, '5–6 months']);
  assert.strictEqual(C.tummyAim(70).at, 'at 2 months'); assert.strictEqual(C.TUMMY.length, 6);
  // three full logged days with 10, 20 and 0 minutes of tummy time
  const d0 = C.dayStart(NOW) - 3 * D, ev = [];
  for (let i = 0; i < 3; i++) { const d = d0 + i * D; ev.push(feed(d + 8 * H), feed(d + 12 * H), feed(d + 16 * H)); if (i < 2) ev.push({ id: 't' + i, type: 'tummy', start: iso(d + 10 * H), end: iso(d + 10 * H + (i + 1) * 10 * M) }); }
  const p = C.periodStats(ev, C.dayList(d0, 3), NOW);
  assert.strictEqual(p.fullDays, 3); assert.strictEqual(Math.round(p.tummy / M), 10);
});

// ---- wake and feed forecast (1.19) ----
// Three weeks of a steady routine: bedtime 7:50 PM, night feeds 11:35 PM and 3:05 AM, morning feed 6:15 AM, up 6:55 AM,
// naps 8:20, 11:00, 3:20 and 5:55, day feeds 9:35, 12:35, 5:10 and 7:20.
function routine(days, endDay) {
  const ev = [], at = (d, h, m) => new Date(2026, 11, 16 + d, h, m).getTime(); let n = 0;
  const S = (a, b) => ev.push({ id: 'rs' + n++, type: 'sleep', start: iso(a), end: b ? iso(b) : null }), Fd = a => ev.push({ id: 'rf' + n++, type: 'feed', kind: 'bottle', ml: 120, start: iso(a), end: iso(a + 10 * M) });
  for (let d = -days; d <= endDay; d++) {
    S(at(d - 1, 19, 50), at(d - 1, 23, 30)); Fd(at(d - 1, 23, 35)); S(at(d - 1, 23, 55), at(d, 3, 0)); Fd(at(d, 3, 5)); S(at(d, 3, 25), at(d, 6, 10)); Fd(at(d, 6, 15)); S(at(d, 6, 35), at(d, 6, 55));
    if (d === endDay) break;
    [[8, 20, 70], [11, 0, 70], [15, 20, 70], [17, 55, 35]].forEach(x => S(at(d, x[0], x[1]), at(d, x[0], x[1]) + x[2] * M));
    [[9, 35], [12, 35], [17, 10], [19, 20]].forEach(x => Fd(at(d, x[0], x[1])));
  }
  return { ev, at, S, Fd };
}
const FDOB = '2026-10-07', clk = t => { const d = new Date(t); return d.getHours() * 60 + d.getMinutes(); };
test('forecast: learns his usual night (bedtime, wake-up, night feeds and when)', () => {
  const r = routine(21, 0), p = C.nightPattern(r.ev, FDOB, r.at(0, 14, 45));
  assert.equal(p.bed, 470); assert.equal(p.wake, 1135); assert.equal(p.morn, 1095); assert.equal(p.nf, 2); assert.deepEqual([...p.times], [695, 905]); // 7:50 PM, 6:55 AM, 6:15 AM, 11:35 PM and 3:05 AM
});
test('forecast by day: naps, feeds and bedtime ahead, tonight planned, activity windows out of the midday heat', () => {
  const r = routine(21, 0); [[8, 20, 70], [11, 0, 70]].forEach(x => r.S(r.at(0, x[0], x[1]), r.at(0, x[0], x[1]) + x[2] * M)); [[9, 35], [12, 35]].forEach(x => r.Fd(r.at(0, x[0], x[1])));
  const now = r.at(0, 14, 45), f = C.forecast(r.ev, FDOB, now, null);
  assert.equal(f.night, false); assert.equal(f.rough, false); assert.equal(clk(f.bed), 19 * 60 + 50); assert.equal(clk(f.wake), 6 * 60 + 55); assert.equal(clk(f.morn), 6 * 60 + 15);
  assert.deepEqual(f.feeds.map(clk), [23 * 60 + 35, 3 * 60 + 5]); assert.equal(f.learned, true);
  const nap = f.events.find(e => e.k === 'nap' && e.a > now); assert.ok(nap && nap.a < f.bed, 'a nap before bedtime');
  assert.ok(f.events.every(e => e.a % (5 * M) === 0), 'times to the nearest 5 minutes');
  assert.ok(f.windows.length && f.windows.every(w => { const a = new Date(w.a).getHours() + new Date(w.a).getMinutes() / 60, b = new Date(w.b).getHours() + new Date(w.b).getMinutes() / 60; return w.b - w.a >= 30 * M && w.b - w.a <= 60 * M && (b <= 11 || a >= 16); }), 'no window inside 11 AM–4 PM');
  assert.ok(C.forecast(r.ev, FDOB, now, null, { heat: false }).windows.some(w => { const h = new Date(w.a).getHours(); return h >= 11 && h < 16; }), 'heat rule can be turned off');
  assert.equal(C.forecast(r.ev.slice(-30), FDOB, now, null).rough, true, 'a few days of logs is a rough guess');
});
test('forecast by night: once bedtime sleep starts it is the night; planned feeds move the night', () => {
  const r = routine(21, 0); r.S(r.at(0, 19, 52), null); const now = r.at(0, 22, 40);
  let f = C.forecast(r.ev, FDOB, now, null); assert.equal(f.night, true); assert.deepEqual(f.feeds.map(clk), [23 * 60 + 35, 3 * 60 + 5]);
  const blk = f.events.find(e => e.k === 'night' && e.now); assert.ok(blk && clk(blk.a) === 19 * 60 + 52, 'the sleep under way is the first stretch');
  f = C.forecast(r.ev, FDOB, now, { nf: 1, fs: 0 }); assert.deepEqual(f.feeds.map(clk), [50]); assert.equal(f.learned, false); // one feed: midway between the 7:20 PM and 6:15 AM feeds
  f = C.forecast(r.ev, FDOB, now, { nf: 0, fs: 0 }); assert.deepEqual([...f.feeds], []); assert.ok(!f.events.some(e => e.k === 'feed' && e.night));
  f = C.forecast(r.ev, FDOB, now, { nf: 2, fs: 60, day: '2026-12-16' }); assert.deepEqual(f.feeds.map(clk), [35, 205]); assert.equal(f.fs, 60); // 12:35 AM, then 3:25 AM re-spaced
  f = C.forecast(r.ev, FDOB, now, { nf: 2, fs: 60, day: '2026-12-15' }); assert.equal(f.fs, 0, 'a shifted first feed is for that night only');
});
test('forecast: a night feed wake stays the night; up for the day turns it to day', () => {
  const r = routine(21, 0); r.S(r.at(0, 19, 52), r.at(0, 23, 30)); r.Fd(r.at(0, 23, 35)); r.S(r.at(0, 23, 55), r.at(1, 3, 0)); r.Fd(r.at(1, 3, 5));
  assert.equal(C.forecast(r.ev, FDOB, r.at(1, 3, 20), null).night, true);
  r.S(r.at(1, 3, 25), r.at(1, 6, 50)); r.Fd(r.at(1, 6, 55)); const f = C.forecast(r.ev, FDOB, r.at(1, 7, 20), null);
  assert.equal(f.night, false); assert.ok(f.bed > r.at(1, 12, 0), 'next bedtime is tonight');
});
test('forecast: the first night feed moves in 30-minute steps, within safe limits', () => {
  const r = routine(21, 0), p = C.nightPattern(r.ev, FDOB, r.at(0, 14, 45));
  assert.deepEqual([...C.fsRange(p, 2)], [-90, 210]); assert.equal(C.clampFS(p, 2, 40), 30); assert.equal(C.clampFS(p, 2, 999), 210); assert.equal(C.clampFS(p, 2, -999), -90); assert.equal(C.clampFS(p, 0, 60), 0);
  assert.ok(C.okPlan({ nf: 2, fs: 30, day: '2026-12-16' })); assert.ok(!C.okPlan({ nf: 2, fs: 15, day: '2026-12-16' })); assert.ok(!C.okPlan({ nf: 5, fs: 0 })); assert.ok(C.okPlan({ nf: null, fs: 0 }));
});
test('forecast: rhythm and track record use only the past', () => {
  const r = routine(21, 0), now = r.at(0, 14, 45), rh = C.sleepRhythm(r.ev, now);
  assert.ok(rh.days >= 21); assert.ok(rh.v[2 * 2] > 0.9 && rh.v[2 * 13 + 1] < 0.1, 'asleep at 2 AM, awake at 1:30 PM');
  const tr = C.trackRecord(r.ev, FDOB, now); assert.ok(tr.beds.length >= 5 && tr.beds.every(Boolean), 'a steady bedtime is predicted every night');
});
test('forecast: still up after his usual bedtime, bedtime is due shortly rather than in the past', () => {
  const r = routine(21, 0); [[8, 20, 70], [11, 0, 70], [15, 20, 70], [17, 55, 35]].forEach(x => r.S(r.at(0, x[0], x[1]), r.at(0, x[0], x[1]) + x[2] * M));
  const now = r.at(0, 20, 20), f = C.forecast(r.ev, FDOB, now, null);
  assert.equal(f.night, false); assert.ok(f.bed > now && f.bed <= now + 15 * M, 'bedtime due within 15 min'); assert.ok(f.feeds.every(t => t > f.bed + H));
});
test('forecast: the last stretch ends at the wake-up when the morning feed comes after waking; sleeping in moves the morning', () => {
  const ev = [], at = (d, h, m) => new Date(2026, 11, 16 + d, h, m).getTime(); let n = 0;
  const S = (a, b) => ev.push({ id: 'w' + n++, type: 'sleep', start: iso(a), end: b ? iso(b) : null }), Fd = a => ev.push({ id: 'w' + n++, type: 'feed', kind: 'bottle', ml: 120, start: iso(a), end: iso(a + 10 * M) });
  for (let d = -21; d < 0; d++) { S(at(d - 1, 20, 0), at(d, 0, 0)); Fd(at(d, 0, 5)); S(at(d, 0, 25), at(d, 4, 0)); Fd(at(d, 4, 5)); S(at(d, 4, 25), at(d, 7, 50)); Fd(at(d, 8, 15)); [[9, 30], [12, 30], [15, 30]].forEach(x => S(at(d, x[0], x[1]), at(d, x[0], x[1]) + 60 * M)); [[11, 0], [14, 0], [17, 0], [19, 30]].forEach(x => Fd(at(d, x[0], x[1]))); }
  S(at(-1, 20, 0), at(0, 0, 0)); Fd(at(0, 0, 5)); S(at(0, 0, 25), at(0, 4, 0)); Fd(at(0, 4, 5)); S(at(0, 6, 2), null);
  let f = C.forecast(ev, FDOB, at(0, 6, 30), null), last = f.events.filter(e => e.k === 'night' && e.a < f.wake).pop();
  assert.equal(clk(f.wake), 7 * 60 + 50); assert.equal(last.b, f.wake, 'no stretch past the wake-up'); assert.ok(f.morn > f.wake);
  f = C.forecast(ev, FDOB, at(0, 6, 30), { nf: null, fs: 0, wk: 60, day: '2026-12-15' }); last = f.events.filter(e => e.k === 'night' && e.a < f.wake).pop();
  assert.equal(f.wk, 60); assert.equal(clk(f.wake), 8 * 60 + 50); assert.equal(last.b, f.wake); assert.equal(clk(f.morn), 9 * 60 + 15);
  assert.equal(C.forecast(ev, FDOB, at(0, 6, 30), { nf: null, fs: 0, wk: 60, day: '2026-12-14' }).wk, 0, 'sleeping in is for that morning only');
  assert.ok(C.okPlan({ nf: null, fs: 0, wk: 90, day: '2026-12-15' })); assert.ok(!C.okPlan({ nf: null, fs: 0, wk: 45, day: '2026-12-15' })); assert.ok(!C.okPlan({ nf: null, fs: 0, wk: 210, day: '2026-12-15' })); assert.ok(!C.okPlan({ nf: null, fs: 0, wk: 30 }));
});

test('calendar (1.20): age on a day, Sunday week numbers, age milestones, development guide, calendar files', () => {
  const dob = '2026-09-02', at = (y, m, d) => new Date(y, m - 1, d, 15).getTime();
  assert.equal(C.ageWords('Zavian', C.ageOn(dob, at(2026, 12, 17))), 'Zavian is 15 weeks and 1 day'); assert.equal(C.ageOn(dob, at(2026, 12, 17)).m, 3);
  assert.equal(C.ageWords('Zavian', C.ageOn(dob, at(2026, 9, 2))), 'Zavian was born'); assert.equal(C.ageWords('Zavian', C.ageOn(dob, at(2026, 9, 5))), 'Zavian is 3 days');
  assert.equal(C.ageWords('Zavian', C.ageOn(dob, at(2026, 8, 30))), 'Before Zavian was born'); assert.equal(C.ageWords('Z', C.ageOn(dob, at(2026, 9, 9))), 'Z is 1 week');
  assert.equal(C.ageOn('2026-01-31', at(2026, 2, 28)).m, 1, 'end of a short month counts');
  assert.equal(C.calWeek(at(2026, 12, 17)), 51); assert.equal(C.calWeek(at(2026, 12, 28)), 53, 'ISO: 2026 has 53 weeks'); assert.equal(C.calWeek(at(2027, 1, 3)), 53); assert.equal(C.calWeek(at(2027, 1, 4)), 1); assert.equal(C.calWeek(at(2025, 12, 29)), 1, 'the week with the first Thursday'); assert.equal(C.calWeek(at(2026, 1, 4)), 1); assert.equal(C.calWeek(at(2026, 1, 5)), 2);
  const mk = C.ageMarks(dob, at(2026, 12, 1), at(2027, 9, 30)).map(x => new Date(x.t).getDate() + '/' + (new Date(x.t).getMonth() + 1) + ' ' + x.label);
  assert.deepEqual(mk.slice(0, 3), ['2/12 3 months old', '11/12 100 days old', '2/1 4 months old']); assert.ok(mk.includes('2/3 Half-year · 6 months old') && mk.includes('2/9 First birthday'));
  assert.equal(C.ageMarks(dob, at(2026, 9, 1), at(2026, 10, 3))[0].label, '1 month old');
  const dv = C.devAround(15); assert.ok(dv.length && dv.every(x => x.w >= 13 && x.w <= 18)); assert.ok(Object.keys(C.DEV_WK).length === C.MS.length && C.MS.every(x => C.DEV_WK[x[0]] != null), 'every tracker item has a week');
  const ics = C.icsDoc([{ uid: 'a1', start: new Date(2026, 11, 22, 9, 30).getTime(), title: 'Check-up, 3 months', where: 'Klinik; Bangsar', alarm: 60 }, { uid: 'f1', start: new Date(2026, 11, 24).getTime(), end: new Date(2026, 11, 26).getTime(), allDay: true, title: 'Trip', alarm: 900 }], NOW);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n')); assert.ok(ics.includes('DTSTART:20261222T093000') && ics.includes('SUMMARY:Check-up\\, 3 months') && ics.includes('LOCATION:Klinik\\; Bangsar') && ics.includes('TRIGGER:-PT60M'));
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20261224') && ics.includes('DTEND;VALUE=DATE:20261227'), 'all-day, end date inclusive'); assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
});

test('calendar (1.20.3): week of life counts Monday weeks from the week of birth (week 0)', () => {
  const at = (m, d) => new Date(2026, m - 1, d, 15).getTime(), dob = '2026-09-22'; // a Tuesday: its week runs Monday 21 to Sunday 27 September
  assert.equal(C.lifeWeek(dob, at(9, 21)), 0); assert.equal(C.lifeWeek(dob, at(9, 27)), 0); assert.equal(C.lifeWeek(dob, at(9, 28)), 1); assert.equal(C.lifeWeek(dob, at(10, 4)), 1);
  assert.equal(C.lifeWeek(dob, at(10, 5)), 2); assert.equal(C.lifeWeek(dob, at(9, 20)), -1); assert.equal(C.lifeWeek(dob, at(12, 18)), 12);
});

test('header age (1.21.1): weeks and days, then months in brackets, no "old"', () => {
  const dob = '2026-09-02', at = (m, d, y) => new Date(y || 2026, m - 1, d, 15).getTime();
  assert.equal(C.ageShortLabel(dob, at(12, 4)), '13 weeks 2 days (3 months)');
  assert.equal(C.ageShortLabel(dob, at(12, 2)), '13 weeks (3 months)');
  assert.equal(C.ageShortLabel(dob, at(9, 20)), '2 weeks 4 days');
  assert.equal(C.ageShortLabel(dob, at(9, 3)), '1 day'); assert.equal(C.ageShortLabel(dob, at(9, 2)), 'Born today');
  assert.equal(C.ageShortLabel(dob, at(10, 2)), '4 weeks 2 days (1 month)'); assert.equal(C.ageShortLabel(dob, at(9, 15, 2028)), '24 months', 'from 2 years, the app\'s usual age words');
});

test('forecast (1.22.2): a long evening nap is not the start of the night', () => {
  // usual bedtime 7:52 PM; this evening: fed 4:30, slept 4:45-7:20 PM (over 2h), fed 7:40, then down for the night at 8:05 PM
  const r = routine(21, 0), eve = () => { const x = routine(21, 0); x.Fd(x.at(0, 16, 30)); x.S(x.at(0, 16, 45), x.at(0, 19, 20)); x.Fd(x.at(0, 19, 40)); x.S(x.at(0, 20, 5), null); return x; };
  let f = C.forecast(eve().ev, FDOB, r.at(0, 21, 0), null); assert.equal(clk(f.lastFeed), 19 * 60 + 40); assert.equal(clk(f.feeds[0]), 23 * 60 + 55, 'the usual 4h 15m later');
  // a late sleeper (bed 10:30 PM, fed 9:30 PM, night feed 4:30 AM), as in the reported night: nap 6:45-11:12 PM, fed 11:32 PM, asleep 11:52 PM
  const late = () => { const ev = [], at = (d, h, m) => r.at(d, h, m), S = (a, b) => ev.push({ id: 's' + a, type: 'sleep', start: iso(a), end: b == null ? null : iso(b) }), Fd = t => ev.push({ id: 'f' + t, type: 'feed', kind: 'bottle', ml: 90, start: iso(t), end: iso(t) });
    for (let d = -15; d < 0; d++) { Fd(at(d, 18, 0)); Fd(at(d, 21, 30)); S(at(d, 22, 30), at(d + 1, 4, 20)); Fd(at(d + 1, 4, 30)); S(at(d + 1, 4, 50), at(d + 1, 7, 50)); Fd(at(d + 1, 8, 20)); S(at(d + 1, 10, 0), at(d + 1, 11, 0)); Fd(at(d + 1, 13, 0)); }
    Fd(at(0, 18, 30)); S(at(0, 18, 45), at(0, 23, 12)); Fd(at(0, 23, 32)); S(at(0, 23, 52), null); return ev; };
  f = C.forecast(late(), FDOB, r.at(1, 0, 55), null); assert.equal(clk(f.lastFeed), 23 * 60 + 32, 'not the 6:30 PM feed'); assert.equal(clk(f.feeds[0]), 6 * 60 + 30, 'the usual 7 hours later');
  // the next day, that evening's nap is not learned as a bedtime, and a feed already given in the night is not forecast again
  const ev2 = late(); ev2[ev2.length - 1].end = iso(r.at(1, 7, 50)); const n = C.nightLog(ev2, r.at(1, 12, 0), 30), z = n[n.length - 1]; assert.equal(clk(z.bed), 23 * 60 + 52);
  const g = eve(); g.ev[g.ev.length - 1].end = iso(r.at(0, 23, 10)); g.Fd(r.at(0, 23, 15)); g.S(r.at(0, 23, 35), null); f = C.forecast(g.ev, FDOB, r.at(0, 23, 50), null);
  assert.equal(clk(f.lastFeed), 19 * 60 + 40); assert.equal(f.fed.length, 1); const nx = f.events.filter(e => e.k === 'feed' && e.a > f.now)[0]; assert.equal(nx.a, f.feeds[1], 'the first night feed is done, so the second comes next');
});

test('public holidays (1.23): shipped list, regions, replacement days, off switch, another country', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'holidays.json'), 'utf8')), inPage = JSON.parse(html.match(/id="holidays">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(inPage.countries.MY, cfg.countries.MY, 'run scripts/stamp-build.js after editing the file');
  const plain = x => JSON.parse(JSON.stringify(x)), M = plain(C.holidayMap(cfg)), of = r => Object.keys(plain(C.holidayMap(Object.assign({}, cfg, { regions: r }))));
  assert.equal(of(['KUL']).length, 21); assert.equal(of(['SGR']).length, 21); assert.equal(Object.keys(M).length, 22);
  assert.deepEqual(M['2027-02-01'], [{ name: 'Federal Territory Day', where: 'Kuala Lumpur only', lieu: false, moon: false }]); assert.equal(M['2027-12-11'][0].where, 'Selangor only'); assert.equal(M['2027-01-22'][0].where, 'Selangor and Kuala Lumpur'); assert.equal(M['2027-08-31'][0].where, 'National');
  // each replacement day is a weekday that follows a holiday falling on a Sunday
  cfg.countries.MY.holidays.filter(h => h.lieu).forEach(h => { const d = new Date(h.date + 'T12:00'); assert.ok(d.getDay() > 0 && d.getDay() < 6, h.date); assert.ok(cfg.countries.MY.holidays.some(o => !o.lieu && o.name.startsWith(h.name) && new Date(o.date + 'T12:00').getDay() === 0 && new Date(o.date + 'T12:00') < d), h.name); });
  assert.deepEqual(plain(C.holidayMap(Object.assign({}, cfg, { enabled: false }))), {}); assert.deepEqual(plain(C.holidayMap(null)), {}); assert.deepEqual(plain(C.holidayMap(Object.assign({}, cfg, { country: 'SG' }))), {});
  const sg = { enabled: true, country: 'SG', regions: [], countries: { SG: { name: 'Singapore', regions: {}, holidays: [{ date: '2027-08-09', name: 'National Day', where: '*' }] } } }; assert.equal(C.holidayMap(sg)['2027-08-09'][0].name, 'National Day');
});

test('next feed (1.22.3): the 30-day daytime gap by day, the night forecast from the evening\'s last feed on', () => {
  const r = routine(21, 0), next = (x, now, plan) => C.nextFeed(x.ev, FDOB, now, C.forecast(x.ev, FDOB, now, plan || null));
  const now = r.at(0, 14, 45), pf = C.predictFeed(r.ev, FDOB, now), ns = C.nightLog(r.ev, now, 30), t = r.ev.filter(C.isMilk).map(e => C.T(e.start)).sort((a, b) => a - b), day = [];
  t.forEach((x, i) => { if (i && x > now - 30 * 24 * H && x - t[i - 1] >= 45 * M && !ns.some(n => x > n.bed && x <= n.morn)) day.push(x - t[i - 1]); });
  assert.equal(pf.basis, 'yours'); assert.equal(pf.gapMs, C.median ? C.median(day) : pf.gapMs, 'night gaps are left out');
  let n = next(r, now); assert.equal(n.why, 'gap'); assert.equal(n.at, pf.at);
  const x = routine(21, 0); x.Fd(x.at(0, 19, 20)); x.S(x.at(0, 19, 52), null); n = next(x, r.at(0, 20, 30)); assert.equal(n.why, 'night'); assert.equal(clk(n.at), 23 * 60 + 35); assert.equal(n.gapMs, 255 * M);
  assert.equal(next(x, r.at(0, 20, 30), { nf: 1, fs: 0 }).why, 'plan'); assert.equal(C.nextFeed(x.ev, FDOB, r.at(0, 20, 30), null).why, 'gap', 'without a forecast, the daytime gap');
  n = next(x, r.at(0, 23, 50)); assert.equal(clk(n.at), 23 * 60 + 35, 'due now, until 45 minutes late');
  assert.equal(C.nextFeed([], FDOB, now, null).at, null);
});

test('forecast (1.21.4): the first night feed counts from the actual last feed of the evening', () => {
  // the usual night: last feed 7:20 PM, first night feed 11:35 PM, a gap of 4h 15m
  const r = routine(21, 0), p = C.nightPattern(r.ev, FDOB, r.at(0, 14, 45)); assert.equal(p.times[0] - p.lf, 255);
  const night = (h, m, bedH, bedM) => { const x = routine(21, 0); x.Fd(x.at(0, h, m)); x.S(x.at(0, bedH, bedM), null); return x; };
  let f = C.forecast(night(19, 20, 19, 52).ev, FDOB, r.at(0, 22, 0), null); assert.deepEqual(f.feeds.map(clk), [23 * 60 + 35, 185], 'a usual evening gives the usual times'); assert.equal(f.lastFeedKnown, true);
  f = C.forecast(night(20, 20, 20, 40).ev, FDOB, r.at(0, 22, 0), null); assert.equal(clk(f.feeds[0]), 35, 'fed an hour later: due an hour later'); assert.equal(clk(f.lastFeed), 20 * 60 + 20); assert.ok(clk(f.feeds[1]) > 185 && f.feeds[1] < f.morn);
  f = C.forecast(night(18, 20, 19, 52).ev, FDOB, r.at(0, 21, 0), null); assert.equal(clk(f.feeds[0]), 22 * 60 + 35, 'fed an hour earlier: due an hour earlier, whatever the bedtime');
  f = C.forecast(night(19, 20, 20, 50).ev, FDOB, r.at(0, 22, 0), null); assert.equal(clk(f.feeds[0]), 23 * 60 + 35, 'a later bedtime alone does not move it');
  const n = routine(21, 0); n.S(n.at(0, 19, 52), n.at(0, 22, 45)); n.Fd(n.at(0, 22, 50)); n.S(n.at(0, 23, 0), null); f = C.forecast(n.ev, FDOB, r.at(0, 23, 10), null); assert.equal(clk(f.lastFeed), 19 * 60 + 20, 'a night feed is not the evening feed');
  f = C.forecast(night(20, 20, 20, 40).ev, FDOB, r.at(0, 22, 0), { nf: 1, fs: 0 }); assert.equal(clk(f.feeds[0]), 80, 'one feed: midway from the last feed, 8:20 PM to 6:15 AM');
  const old = { nf: 2, fs: 60, day: '2026-12-16', u: 1 }, cur = { nf: 2, fs: 60, day: '2026-12-16', u: Date.now() + 1e9 };
  assert.equal(C.forecast(r.ev, FDOB, r.at(0, 14, 45), old).fs, 0, 'a shift set against bedtime is not carried over'); assert.equal(C.forecast(r.ev, FDOB, r.at(0, 14, 45), cur).fs, 60);
});

test('forecast (1.21.5): a late last feed still leaves room to move the first night feed later, and it never disappears', () => {
  const ev = [], at = (d, h, m) => new Date(2026, 11, 16 + d, h, m).getTime(); let n = 0;
  const S = (a, b) => ev.push({ id: 'z' + n++, type: 'sleep', start: iso(a), end: b ? iso(b) : null }), Fd = a => ev.push({ id: 'z' + n++, type: 'feed', kind: 'bottle', ml: 120, start: iso(a), end: iso(a + 10 * M) });
  for (let d = -21; d < 0; d++) { Fd(at(d - 1, 21, 0)); S(at(d - 1, 22, 0), at(d, 4, 20)); Fd(at(d, 4, 25)); S(at(d, 4, 50), at(d, 7, 50)); Fd(at(d, 8, 20)); [[11, 0], [14, 0], [17, 0]].forEach(x => Fd(at(d, x[0], x[1]))); }
  Fd(at(-1, 22, 45)); S(at(-1, 23, 3), null); const now = at(0, 0, 28), u = Date.now() + 1e9;
  const f = C.forecast(ev, FDOB, now, null); assert.equal(clk(f.feeds[0]), 6 * 60 + 10); assert.equal(f.fsRange[1], 60);
  for (const fs of [30, 60]) { const g = C.forecast(ev, FDOB, now, { nf: null, fs, day: '2026-12-15', u }); assert.equal(g.fs, fs); assert.equal(clk(g.feeds[0]), 370 + fs); assert.ok(g.events.some(e => e.k === 'feed' && e.night)); }
});
