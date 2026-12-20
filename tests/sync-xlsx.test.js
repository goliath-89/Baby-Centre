// Unit tests for the merge engine, schema migration and the Excel reader/writer.
// Run: node --test tests/sync-xlsx.test.js   (the interop tests need python3+openpyxl and LibreOffice; they skip if missing)
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm'), os = require('os'), cp = require('child_process');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const sandbox = { module: { exports: {} }, TextEncoder, TextDecoder, DecompressionStream, Response, Blob, Uint8Array, DataView, ArrayBuffer };
vm.runInNewContext(html.match(/<script id="core">([\s\S]*?)<\/script>/)[1], sandbox);
const C = sandbox.module.exports, NOW = new Date(2026, 10, 12, 14, 0).getTime(), H = 3600000, M = 60000;
const clone = o => JSON.parse(JSON.stringify(o)), iso = t => new Date(t).toISOString();
const has = cmd => { try { cp.execSync(cmd, { stdio: 'ignore' }); return true; } catch { return false; } };
const plain = s => clone(s.events).map(e => { delete e.u; return e; }).sort((a, b) => a.id < b.id ? -1 : 1);

function phone() { const s = C.blank(); s.baby = { name: 'Mia', dob: '2026-09-03', u: 1 }; return s; }
function edit(s, now, fn) { const prev = clone(s); fn(s); return C.stamp(prev, s, now); }
function sync(a, b) { // exchange every record both ways, as the transports do
  const ra = {}, rb = {}; C.syncKeys(a).forEach(k => ra[k] = clone(C.record(a, k))); C.syncKeys(b).forEach(k => rb[k] = clone(C.record(b, k)));
  C.mergeAll(a, rb); C.mergeAll(b, ra);
}

test('v1 data migrates to v2 with change stamps and nothing lost', () => {
  const v1 = { schemaVersion: 1, data: { baby: { name: 'Mia', dob: '2026-09-03' }, settings: { units: 'oz' }, milestones: { m0a: '2026-10-01' }, events: [{ id: 'a', type: 'sleep', start: iso(NOW - H), end: iso(NOW) }] } };
  const d = C.migrate(v1);
  assert.equal(d.events[0].u, 1); assert.equal(d.baby.u, 1); assert.equal(d.msU.m0a, 1); assert.equal(d.settings.units, 'oz'); assert.deepEqual({ ...d.tombs }, {});
  assert.equal(C.SCHEMA, 2);
});
test('stamp marks only what changed, and deletions leave a tombstone', () => {
  const s = phone();
  let dirty = edit(s, 100, s => s.events.push({ id: 'a', type: 'diaper', kind: 'wet', start: iso(NOW) }, { id: 'b', type: 'diaper', kind: 'wet', start: iso(NOW) }));
  assert.deepEqual([...dirty].sort(), ['e_a', 'e_b']);
  dirty = edit(s, 200, s => { s.events[0].kind = 'both'; });
  assert.deepEqual([...dirty], ['e_a']); assert.equal(s.events[0].u, 200); assert.equal(s.events[1].u, 100);
  dirty = edit(s, 300, s => { s.events = s.events.filter(e => e.id !== 'b'); s.milestones.m0a = '2026-11-01'; s.baby.name = 'Mia R'; });
  assert.deepEqual([...dirty].sort(), ['baby', 'e_b', 'm_m0a']); assert.equal(s.tombs.b, 300); assert.deepEqual({ ...C.record(s, 'e_b') }, { del: 1, u: 300 });
  dirty = edit(s, 400, () => { }); assert.equal(dirty.length, 0);
});
test('two phones converge: adds, edits, deletes and milestones', () => {
  const a = phone(), b = phone();
  edit(a, 100, s => s.events.push({ id: 'f1', type: 'feed', kind: 'bottle', ml: 120, start: iso(NOW), end: iso(NOW) }));
  edit(b, 110, s => s.events.push({ id: 's1', type: 'sleep', start: iso(NOW), end: null }));
  sync(a, b); assert.deepEqual(plain(a), plain(b)); assert.equal(a.events.length, 2);
  edit(a, 200, s => { s.events.find(e => e.id === 's1').end = iso(NOW + H); });   // partner ends the sleep
  edit(b, 210, s => { s.events = s.events.filter(e => e.id !== 'f1'); s.milestones.c0a = '2026-11-10'; });
  sync(a, b); assert.deepEqual(plain(a), plain(b)); assert.equal(a.events.length, 1); assert.ok(a.events[0].end); assert.equal(a.milestones.c0a, '2026-11-10');
  edit(b, 300, s => { delete s.milestones.c0a; }); sync(a, b); assert.equal(a.milestones.c0a, undefined);
});
test('conflicts: the newest change wins, a late stale copy cannot resurrect a deleted entry', () => {
  const a = phone(), b = phone();
  edit(a, 100, s => s.events.push({ id: 'f1', type: 'feed', kind: 'bottle', ml: 100, start: iso(NOW), end: iso(NOW) })); sync(a, b);
  edit(a, 200, s => { s.events[0].ml = 150; }); edit(b, 250, s => { s.events[0].ml = 90; });
  sync(a, b); assert.equal(a.events[0].ml, 90); assert.equal(b.events[0].ml, 90);
  const stale = clone(C.record(a, 'e_f1'));
  edit(a, 300, s => { s.events = []; }); sync(a, b); assert.equal(b.events.length, 0);
  assert.equal(C.mergeAll(b, { e_f1: stale }), 0); assert.equal(b.events.length, 0);
  // undo of a delete brings it back everywhere
  edit(a, 400, s => { s.events.push(stale); }); sync(a, b); assert.equal(b.events.length, 1); assert.equal(b.tombs.f1, undefined);
});
test('profile photo is shared, survives Excel import, and a bad photo from outside is dropped', async () => {
  const a = phone(), b = phone(), pic = 'data:image/jpeg;base64,AAAA';
  const dirty = edit(a, 500, s => { s.baby.photo = pic; }); assert.deepEqual([...dirty], ['baby']);
  sync(a, b); assert.equal(b.baby.photo, pic);
  const r = C.fromSheets(await C.xlsxRead(C.xlsxWrite(C.toSheets(a))), a, NOW); assert.equal(r.next.baby.photo, pic);
  assert.equal(C.mergeAll(b, { baby: { name: 'Mia', dob: '2026-09-03', photo: 'javascript:alert(1)', u: 900 } }), 1); assert.equal(b.baby.photo, undefined);
  assert.equal(C.migrate({ schemaVersion: 2, data: { baby: { name: 'x', dob: '2026-01-01', photo: '"><script>' }, events: [] } }).baby.photo, undefined);
  edit(a, 950, s => { delete s.baby.photo; }); sync(a, b); assert.equal(C.record(a, 'baby').photo, '');
});
test('needPush lists local records the shared copy is missing or has older; bad remote data is ignored', () => {
  const a = phone(); edit(a, 100, s => s.events.push({ id: 'x', type: 'diaper', kind: 'wet', start: iso(NOW) }));
  assert.deepEqual([...C.needPush(a, {})].sort(), ['baby', 'e_x']);
  assert.deepEqual([...C.needPush(a, { e_x: { u: 100 }, baby: { u: 5 } })], []);
  assert.equal(C.mergeAll(a, { e_y: null, e_z: 'junk', e_q: { u: 999, id: 'other', type: 'sleep', start: iso(NOW) }, zzz: { u: 9 }, baby: { u: 999 } }), 0);
  assert.equal(a.events.length, 1); assert.equal(a.baby.name, 'Mia');
});

const writeBook = s => Buffer.from(C.xlsxWrite(C.toSheets(s)));
test('Excel: export then import gives back exactly the same log', async () => {
  const s = C.demoData(NOW); s.events.push({ id: 'cry1', type: 'cry', start: iso(NOW - H), actual: 'tired', why: ['x'], res: { top: 'hungry', probs: [['hungry', 0.6]], distress: 20, f0: 430, bursts: 4 } }, { id: 'bp1', type: 'burp', start: iso(NOW - 3 * H), end: iso(NOW - 3 * H + 7.5 * M) }, { id: 'sol', type: 'feed', kind: 'solids', start: iso(NOW - 2 * H), end: iso(NOW - 2 * H), note: 'Banana & "oats" <1>' });
  const book = await C.xlsxRead(new Uint8Array(writeBook(s)));
  assert.deepEqual(Object.keys(book), ['Feeds', 'Sleep', 'Nappies', 'Burps', 'Tummy time', 'Cry checks', 'Milestones', 'Milestone journal', 'Growth', 'Appointments', 'Vaccinations', 'Tasks', 'Task log', 'Baby', 'How to edit']); assert.equal(book.Tasks.length, 3, 'two sample tasks'); assert.ok(book['Task log'].length > 5); assert.equal(book.Vaccinations.length, 4, 'three sample doses'); assert.deepEqual([...book.Vaccinations[3]].slice(1, 5), ['DTaP-IPV-Hep B-Hib', 'Dose 1', 'KKM', 'Klinik Kesihatan']); assert.equal(book.Growth.length, 5, 'four sample measurements'); assert.equal(book.Appointments.length, 3, 'two sample appointments'); assert.equal(book.Appointments[1][4], 'Is the rash on his cheeks normal?\nHow much tummy time a day?');
  assert.ok(book['Tummy time'].length > 2, 'sample tummy sessions exported'); assert.deepEqual([...book['Milestone journal'][0]], ['Date', 'Milestone', 'Notes', 'ID']); assert.equal(book['Milestone journal'].length, 4); assert.equal(book.Burps[1][2], 7.5);
  assert.equal(book.Feeds[0][0], 'Start'); assert.equal(typeof book.Feeds[1][0], 'number');
  const r = C.fromSheets(book, s, NOW);
  assert.deepEqual([...r.errors], []); assert.deepEqual(plain(r.next), plain(s)); assert.deepEqual({ ...r.next.milestones }, { ...s.milestones });
  assert.equal(r.next.baby.name, 'Sample baby'); assert.equal(r.next.baby.dob, s.baby.dob); assert.equal(r.next.baby.sex, 'm');
  assert.equal(C.stamp(clone(s), r.next, 5).filter(k => k !== 'baby').length, 0, 'an untouched file changes nothing');
});
test('Excel: a feed of a few seconds and a running feed survive the round trip untouched', async () => {
  const s = phone();
  s.events.push({ id: 'tiny', type: 'feed', kind: 'breast', side: 'R', start: iso(NOW - H), end: iso(NOW - H + 2000), lsec: 1, rsec: 1, u: 5 }, { id: 'run', type: 'feed', kind: 'breast', side: 'L', start: iso(NOW - M), segStart: iso(NOW - M), end: null, lsec: 0, rsec: 0, u: 6 });
  const r = C.fromSheets(await C.xlsxRead(C.xlsxWrite(C.toSheets(s))), s, NOW);
  assert.deepEqual([...r.errors], []); assert.deepEqual(plain(r.next), plain(s)); assert.equal(C.stamp(clone(s), r.next, 9).length, 0);
});
test('Excel: tummy time and journal rows import, including text dates and validation', async () => {
  const s = phone(), d = n => ({ dt: C.toSerial(n) });
  const ok = await C.xlsxRead(C.xlsxWrite([
    { name: 'Tummy time', rows: [['Start', 'End', 'Duration (min)', 'ID'], [d(NOW - 2 * H), d(NOW - 2 * H + 4 * M), 4, null]] },
    { name: 'Milestone journal', rows: [['Date', 'Milestone', 'Notes', 'ID'], ['2026-11-01', 'First laugh', 'At bath time', null], [{ day: Math.floor(C.toSerial(NOW)) }, 'Rolled over', null, null]] }]));
  const r = C.fromSheets(ok, s, NOW); assert.deepEqual([...r.errors], []); assert.equal(r.counts.tummy, 1); assert.equal(r.counts.moments, 2);
  const m = r.next.events.find(e => e.title === 'First laugh'), at = new Date(m.start);
  assert.deepEqual([at.getFullYear(), at.getMonth(), at.getDate(), at.getHours()], [2026, 10, 1, 12], 'a typed date is that local day'); assert.equal(m.note, 'At bath time');
  const bad = await C.xlsxRead(C.xlsxWrite([{ name: 'Milestone journal', rows: [['Date', 'Milestone', 'Notes', 'ID'], ['soon', 'x', null, null], ['2026-11-01', null, 'n', null], ['2027-05-01', 'Walks', null, null]] },
    { name: 'Tummy time', rows: [['Start', 'End', 'ID'], [d(NOW - H), d(NOW - 3.5 * H), null]] }]));
  const e = C.fromSheets(bad, s, NOW).errors;
  assert.match(e[0], /Tummy time, row 2: the end time must be after/); assert.match(e[1], /Milestone journal, row 2: the date is missing/); assert.match(e[2], /row 3: enter the milestone/); assert.match(e[3], /row 4: the date is in the future/);
});
test('Excel: confirmed cry reasons can be presets or your own words', async () => {
  const s = phone(); s.events.push({ id: 'cr', type: 'cry', start: iso(NOW - H), actual: null, res: { top: 'hungry', probs: [['hungry', 1]], distress: 10, f0: 420, bursts: 3 } });
  const set = async v => { const sh = C.toSheets(s); sh.find(x => x.name === 'Cry checks').rows[1][2] = v; return C.fromSheets(await C.xlsxRead(C.xlsxWrite(sh)), s, NOW); };
  let r = await set('Overtired'); assert.deepEqual([...r.errors], []); assert.equal(r.next.events[0].actual, 'overtired');
  r = await set('Wanted Mum'); assert.equal(r.next.events[0].actual, 'x:wanted-mum'); assert.equal(r.next.events[0].actualText, 'Wanted Mum');
  const back = C.toSheets(r.next).find(x => x.name === 'Cry checks').rows[1][2]; assert.equal(back, 'Wanted Mum');
});
test('daily stats count tummy time sessions and minutes', () => {
  const st = C.dailyStats([{ id: 't1', type: 'tummy', start: iso(NOW - 2 * H), end: iso(NOW - 2 * H + 5 * M) }, { id: 't2', type: 'tummy', start: iso(NOW - 10 * M), end: null }, { id: 'm', type: 'moment', start: iso(NOW - H), title: 'x' }], NOW, 1)[0];
  assert.equal(st.tummyN, 2); assert.equal(st.tummyMs, 15 * M); assert.equal(st.feeds + st.diapers + st.cries, 0, 'journal entries are not counted as care');
});
test('Excel: date serials convert to local time and back', () => {
  const t = new Date(2026, 2, 29, 2, 30, 15).getTime();
  assert.equal(C.fromSerial(C.toSerial(t)), t);
  assert.equal(Math.floor(C.toSerial(new Date(2026, 10, 12).getTime())), 46338); // 12 Nov 2026 in Excel
});
test('Excel: row problems are reported with sheet and row, and nothing is imported', async () => {
  const s = phone(), d = n => ({ dt: C.toSerial(n) });
  const sheets = [{ name: 'Feeds', rows: [['Start', 'Type', 'Left (min)', 'Right (min)', 'Amount (ml)', 'Notes', 'ID'], [d(NOW - H), 'Bottle', null, null, null, null, null], ['yesterday', 'Breast', 5, 5, null, null, null], [d(NOW + 5 * H), 'Solids', null, null, null, 'x', null], [d(NOW - H), 'Juice', null, null, null, null, null]] },
    { name: 'Sleep', rows: [['Start', 'End', 'ID'], [d(NOW - H), d(NOW - 2 * H), null], [d(NOW - H), null, null], [d(NOW - 30 * M), null, null]] }];
  const r = C.fromSheets(await C.xlsxRead(C.xlsxWrite(sheets)), s, NOW);
  assert.equal(r.errors.length, 6);
  assert.match(r.errors[0], /Feeds, row 2: enter the bottle amount/); assert.match(r.errors[1], /row 3: the start time is missing or not a date/); assert.match(r.errors[2], /row 4: the start time is in the future/);
  assert.match(r.errors[3], /Type must be Breast, Bottle or Solids/); assert.match(r.errors[4], /Sleep, row 2: the end time must be after/); assert.match(r.errors[5], /only one sleep/);
  assert.rejects(C.xlsxRead(new Uint8Array([1, 2, 3, 4])), /not an Excel/);
  assert.match(C.fromSheets({ Sheet1: [['a']] }, s, NOW).errors[0], /No Baby Centre sheets/);
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bcx-'));
test('Excel: file opens in a real spreadsheet reader (openpyxl) with typed dates', { skip: !has('python3 -c "import openpyxl"') }, () => {
  const s = C.demoData(NOW), f = path.join(tmp, 'a.xlsx'); fs.writeFileSync(f, writeBook(s));
  const out = cp.execFileSync('python3', ['-c', `
import openpyxl, sys, json, datetime
wb = openpyxl.load_workbook(sys.argv[1]); ws = wb['Feeds']
print(json.dumps({'sheets': wb.sheetnames, 'rows': ws.max_row, 'isdate': isinstance(ws['A2'].value, datetime.datetime), 'a2': ws['A2'].value.strftime('%Y-%m-%d %H:%M'), 'dob': wb['Baby']['B2'].value.strftime('%Y-%m-%d'), 'bold': ws['A1'].font.b}))`, f]).toString();
  const r = JSON.parse(out), feeds = C.sorted(s.events.filter(e => e.type === 'feed')), d = new Date(feeds[0].start), p = n => String(n).padStart(2, '0');
  assert.equal(r.sheets.length, 15); assert.equal(r.rows, feeds.length + 1); assert.equal(r.isdate, true); assert.equal(r.bold, true); assert.equal(r.dob, s.baby.dob);
  assert.equal(r.a2, `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`);
});
test('Excel: edits made in a spreadsheet tool (compressed file, typed cells, text dates) import correctly', { skip: !has('python3 -c "import openpyxl"') }, async () => {
  const s = phone();
  edit(s, 50, s => s.events.push({ id: 'b1', type: 'feed', kind: 'bottle', ml: 120, start: iso(NOW - 5 * H), end: iso(NOW - 5 * H) }, { id: 'b2', type: 'feed', kind: 'bottle', ml: 90, start: iso(NOW - 3 * H), end: iso(NOW - 3 * H) },
    { id: 'n1', type: 'diaper', kind: 'wet', start: iso(NOW - 2 * H) }, { id: 'z1', type: 'sleep', start: iso(NOW - 4 * H), end: iso(NOW - 3.5 * H) }));
  const f = path.join(tmp, 'b.xlsx'), g = path.join(tmp, 'b2.xlsx'); fs.writeFileSync(f, writeBook(s));
  cp.execFileSync('python3', ['-c', `
import openpyxl, sys, datetime
wb = openpyxl.load_workbook(sys.argv[1]); ws = wb['Feeds']
ws['E2'] = 150                                   # change an amount
ws.delete_rows(3)                                # delete the second bottle
ws.append([datetime.datetime(2026, 11, 12, 9, 15), 'breast', 7, 9.5, None, None, None])   # new row, real date cell
ws.append(['2026-11-12 10:05', 'Solids', None, None, None, 'Pear', None])                 # new row, date typed as text
wb['Milestones']['D2'] = datetime.date(2026, 11, 1)
wb['Nappies']['B2'] = 'Dirty'
del wb['Sleep']                                  # a removed sheet leaves sleep untouched
wb.save(sys.argv[2])`, f, g]);
  const r = C.fromSheets(await C.xlsxRead(new Uint8Array(fs.readFileSync(g))), s, NOW);
  assert.deepEqual([...r.errors], []);
  const ev = r.next.events, by = id => ev.find(e => e.id === id);
  assert.equal(by('b1').ml, 150); assert.equal(by('b2'), undefined); assert.equal(by('n1').kind, 'dirty'); assert.ok(by('z1'), 'sleep kept');
  const br = ev.find(e => e.kind === 'breast'); assert.equal(new Date(br.start).getTime(), new Date(2026, 10, 12, 9, 15).getTime()); assert.equal(br.lsec, 420); assert.equal(br.rsec, 570); assert.equal(br.side, 'R');
  const so = ev.find(e => e.kind === 'solids'); assert.equal(so.note, 'Pear'); assert.equal(new Date(so.start).getTime(), new Date(2026, 10, 12, 10, 5).getTime());
  assert.equal(r.next.milestones.m0a, '2026-11-01'); assert.deepEqual({ ...r.counts }, { feeds: 3, sleeps: 1, nappies: 1, cries: 0, burps: 0, tummy: 0, moments: 0, growth: 0, appts: 0, vax: 0, cards: 0, tasks: 0, tasklog: 0, milestones: 1 });
  const dirty = C.stamp(clone(s), r.next, 99); assert.ok(dirty.includes('e_b2') && r.next.tombs.b2 === 99, 'deleted row becomes a tombstone for sync');
});
test('Excel: survives being opened and re-saved by LibreOffice', { skip: !has('soffice --version') }, async () => {
  const s = C.demoData(NOW), dir = path.join(tmp, 'lo'); fs.mkdirSync(dir); const f = path.join(tmp, 'c.xlsx'); fs.writeFileSync(f, writeBook(s));
  cp.execFileSync('soffice', ['--headless', '--convert-to', 'xlsx', '--outdir', dir, f], { stdio: 'ignore', timeout: 90000 });
  const r = C.fromSheets(await C.xlsxRead(new Uint8Array(fs.readFileSync(path.join(dir, 'c.xlsx')))), s, NOW);
  assert.deepEqual([...r.errors], []); assert.deepEqual(plain(r.next), plain(s)); assert.deepEqual({ ...r.next.milestones }, { ...s.milestones });
});

test('Excel: appointments import (future allowed up to two years), validate, and keep the others when the sheet is missing', async () => {
  const s = phone(), d = n => ({ dt: C.toSerial(n) });
  s.events.push({ id: 'ap1', type: 'appt', start: iso(NOW + 3 * 24 * H), place: 'KK Bangsar', doctor: '', reason: 'Vaccines', qs: 'Fever?', note: '' });
  const keepAll = C.fromSheets(await C.xlsxRead(C.xlsxWrite([{ name: 'Feeds', rows: [['Start', 'Type', 'Left (min)', 'Right (min)', 'Amount (ml)', 'Notes', 'ID']] }])), s, NOW);
  assert.ok(keepAll.next.events.some(e => e.id === 'ap1'), 'no Appointments sheet: appointments untouched');
  const book = await C.xlsxRead(C.xlsxWrite([{ name: 'Appointments', rows: [['Date and time', 'Place', 'Doctor', 'Reason', 'Questions', 'Notes', 'ID'],
    [d(NOW + 3 * 24 * H), 'KK Bangsar', null, 'Vaccines', 'Fever?', 'Went well', 'ap1'], ['2027-01-15 09:30', null, 'Dr Lim', null, null, null, null]] }]));
  const r = C.fromSheets(book, s, NOW); assert.deepEqual([...r.errors], []); assert.equal(r.counts.appts, 2);
  assert.equal(r.next.events.find(e => e.id === 'ap1').note, 'Went well'); const n = r.next.events.find(e => e.doctor === 'Dr Lim'), at = new Date(n.start);
  assert.deepEqual([at.getFullYear(), at.getMonth(), at.getDate(), at.getHours(), at.getMinutes()], [2027, 0, 15, 9, 30]);
  const bad = C.fromSheets(await C.xlsxRead(C.xlsxWrite([{ name: 'Appointments', rows: [['Date and time', 'Place', 'Doctor', 'Reason', 'Questions', 'Notes', 'ID'], ['2027-01-15 09:30', null, null, null, 'q', null, null], ['2031-01-01 09:00', 'X', null, null, null, null, null], ['later', 'X', null, null, null, null, null]] }])), s, NOW);
  assert.equal(bad.errors.length, 3, bad.errors.join(' | '));
});

test('Excel: vaccinations import to KKM doses, optional and custom vaccines; card photos are kept; duplicates and future dates refused', async () => {
  const s = phone(); s.events.push({ id: 'vcard_1', type: 'vcard', start: iso(NOW - H), photo: 'data:image/jpeg;base64,AAAA', note: '' });
  const H8 = ['Date given', 'Vaccine', 'Dose', 'Programme', 'Where', 'Batch', 'Notes', 'ID'];
  const book = await C.xlsxRead(C.xlsxWrite([{ name: 'Vaccinations', rows: [H8, ['2026-11-05', 'dtap-ipv-hep b-hib', 'dose 1', null, 'KK Bangsar', 'A12', null, null], ['2026-11-06', 'Rotavirus', 'Dose 1', 'Optional', null, null, null, null], ['2026-11-07', 'Dengue', null, null, null, null, 'private', null]] }]));
  const r = C.fromSheets(book, s, NOW); assert.deepEqual([...r.errors], []); assert.equal(r.counts.vax, 3); assert.equal(r.counts.cards, 1, 'card photo kept');
  const v = r.next.events.filter(e => e.type === 'vax').sort((a, b) => a.start < b.start ? -1 : 1);
  assert.deepEqual(v.map(e => e.key), ['six1', 'o:rota', 'x:dengue']); assert.equal(v[0].batch, 'A12'); assert.equal(v[1].dose, 'Dose 1'); assert.equal(v[2].name, 'Dengue');
  const back = C.fromSheets(await C.xlsxRead(C.xlsxWrite(C.toSheets(r.next))), r.next, NOW); assert.deepEqual([...back.errors], []); assert.deepEqual(plain(back.next), plain(r.next), 'round trip');
  const bad = C.fromSheets(await C.xlsxRead(C.xlsxWrite([{ name: 'Vaccinations', rows: [H8, ['2026-11-05', 'BCG', 'Single dose', null, null, null, null, null], ['2026-11-06', 'BCG', 'Single dose', null, null, null, null, null], ['2027-06-01', 'MMR', 'Dose 1', null, null, null, null, null], ['2026-11-01', null, null, null, null, null, null, null]] }])), s, NOW);
  assert.equal(bad.errors.length, 3, bad.errors.join(' | '));
});

test('shared bottle units: the owner sets them once, the partner inherits them, newest wins, older phones ignore them', () => {
  const owner = C.migrate({ schemaVersion: C.SCHEMA, data: { baby: { name: 'Mia', dob: '2026-09-01', u: 1 }, events: [], settings: { units: 'ml' } } });
  const partner = C.migrate({ schemaVersion: C.SCHEMA, data: { baby: { name: 'Mia', dob: '2026-09-01', u: 1 }, events: [], settings: { units: 'ml' } } });
  assert.equal(owner.shared, null);
  const dirty = edit(owner, 1000, s => { s.shared = { units: 'oz' }; });
  assert.deepEqual(dirty, ['cfg']); assert.equal(owner.shared.u, 1000);
  assert.ok(C.syncKeys(owner).includes('cfg')); assert.deepEqual(C.record(owner, 'cfg'), { units: 'oz', u: 1000 });
  assert.equal(C.mergeAll(partner, { cfg: C.record(owner, 'cfg') }), 1); assert.equal(partner.shared.units, 'oz');
  assert.equal(C.mergeAll(partner, { cfg: { units: 'ml', u: 500 } }), 0, 'an older change loses'); assert.equal(partner.shared.units, 'oz');
  assert.equal(C.mergeAll(partner, { cfg: { units: 'cups', u: 2000 } }), 0, 'bad values ignored');
  assert.deepEqual(C.needPush(owner, {}), ['baby', 'cfg']);
  // unchanged units keep their stamp; a backup round trip keeps them
  assert.deepEqual(edit(owner, 3000, s => { s.events.push({ id: 'x', type: 'diaper', kind: 'wet', start: '2026-11-01T10:00:00.000Z' }); }), ['e_x']); assert.equal(owner.shared.u, 1000);
  const back = C.migrate({ schemaVersion: C.SCHEMA, data: JSON.parse(JSON.stringify(owner)) }); assert.deepEqual(back.shared, { units: 'oz', u: 1000 });
});

test('app version record: newest version wins, an older version never overwrites a newer one', () => {
  const a = C.migrate({ schemaVersion: C.SCHEMA, data: { baby: { name: 'Mia', dob: '2026-09-01', u: 1 }, events: [] } }), b = C.migrate({ schemaVersion: C.SCHEMA, data: { baby: { name: 'Mia', dob: '2026-09-01', u: 1 }, events: [] } });
  assert.deepEqual(edit(a, 1000, s => { s.appv = { ver: '1.18.7' }; }), ['app']); assert.deepEqual(C.record(a, 'app'), { ver: '1.18.7', u: 1000 });
  assert.equal(C.mergeAll(b, { app: C.record(a, 'app') }), 1); assert.equal(b.appv.ver, '1.18.7');
  assert.equal(C.mergeAll(b, { app: { ver: '1.18.6', u: 5000 } }), 0, 'an older version with a later stamp does not win');
  assert.equal(C.mergeAll(b, { app: { ver: '1.19.0', u: 6000 } }), 1); assert.equal(b.appv.ver, '1.19.0');
  assert.equal(C.mergeAll(b, { app: { ver: 'x', u: 9000 } }), 0); assert.ok(C.verCmp('1.10.0', '1.9.9') > 0);
});

test('a profile merged by an older version without the sex field is filled in later, without a new change', () => {
  const partner = C.migrate({ schemaVersion: C.SCHEMA, data: { baby: { name: 'Zavian', dob: '2026-09-21', u: 1795564775166 }, events: [] } });
  const remote = { baby: { name: 'Zavian', dob: '2026-09-21', photo: '', sex: 'm', u: 1795564775166 } };
  assert.equal(C.mergeAll(partner, remote), 1); assert.equal(partner.baby.sex, 'm'); assert.equal(partner.baby.u, 1795564775166, 'stamp unchanged');
  assert.deepEqual(C.needPush(partner, remote), [], 'nothing to send back');
  assert.equal(C.mergeAll(partner, remote), 0, 'second pass changes nothing');
  const g = [{ id: 'g1', type: 'growth', start: '2026-11-25T02:00:00.000Z', wt: 5.02 }];
  assert.ok(!C.growthReport(g, partner.baby, new Date('2026-12-12').getTime()).needSex, 'percentiles and "What this means" can show');
  // a phone that has its own sex keeps it on a matching stamp
  const other = C.migrate({ schemaVersion: C.SCHEMA, data: { baby: { name: 'Zavian', dob: '2026-09-21', sex: 'f', u: 5 }, events: [] } });
  assert.equal(C.mergeAll(other, { baby: { name: 'Zavian', dob: '2026-09-21', sex: 'm', u: 5 } }), 0); assert.equal(other.baby.sex, 'f');
});

test('night-feed plan (1.19): shared between phones, newest wins, kept in backups, bad values refused', () => {
  const a = phone(), b = phone();
  assert.deepEqual([...edit(a, 1000, s => { s.plan = { nf: 1, fs: 0, day: '' }; })], ['plan']);
  sync(a, b); assert.deepEqual({ ...b.plan }, { nf: 1, fs: 0, wk: 0, day: '', u: 1000 });
  edit(b, 2000, s => { s.plan = { nf: 1, fs: 60, day: '2026-11-12' }; }); sync(a, b);
  assert.deepEqual({ ...a.plan }, { nf: 1, fs: 60, wk: 0, day: '2026-11-12', u: 2000 });
  assert.equal(C.mergeAll(a, { plan: { nf: 3, fs: 0, day: '', u: 1500 } }), 0, 'an older change loses');
  assert.deepEqual([...edit(a, 3000, s => { s.plan.u = 2000; })], [], 'no change, no record');
  [{ nf: 7, fs: 0, u: 9e3 }, { nf: 1, fs: 45, day: '2026-11-12', u: 9e3 }, { nf: 1, fs: 30, u: 9e3 }, { nf: 'x', fs: 0, u: 9e3 }].forEach(bad => assert.equal(C.mergeAll(a, { plan: bad }), 0, JSON.stringify(bad)));
  assert.equal(C.mergeAll(a, { plan: { nf: null, fs: 0, day: '', u: 9e3 } }), 1); assert.equal(a.plan.nf, null);
  assert.ok(C.syncKeys(a).includes('plan')); assert.deepEqual(C.needPush(a, { plan: { u: 9e3 } }), C.needPush(a, { plan: { u: 9e3 } }).filter(k => k !== 'plan'));
  const back = C.migrate({ schemaVersion: C.SCHEMA, data: clone(a) }); assert.deepEqual({ ...back.plan }, { nf: null, fs: 0, wk: 0, day: '', u: 9e3 });
  assert.equal(C.migrate({ schemaVersion: C.SCHEMA, data: Object.assign(clone(a), { plan: { nf: 9 } }) }).plan, null);
  edit(a, 9500, s => { s.plan = { nf: 2, fs: 0, wk: 30, day: '2026-11-12' }; }); sync(a, b); assert.deepEqual({ ...b.plan }, { nf: 2, fs: 0, wk: 30, day: '2026-11-12', u: 9500 }, 'sleep-in travels too');
  assert.equal(C.migrate({ schemaVersion: C.SCHEMA, data: clone(b) }).plan.wk, 30);
  // a phone on an older version knows nothing of the record: it is left alone by the merge rules it does know
  const old = phone(); assert.equal(C.mergeAll(old, { zzz: { u: 5 } }), 0);
});

test('calendar (1.20): family dates and monthly photos survive an Excel round trip and sync like any entry', async () => {
  const a = phone(), b = phone(), pic = 'data:image/jpeg;base64,' + 'A'.repeat(4000);
  edit(a, 1000, s => { s.events.push({ id: 'fam1', type: 'appt', kind: 'fam', cat: 'travel', reason: 'Trip to Penang', place: '', doctor: '', qs: '', note: '', start: iso(NOW + 5 * 24 * H), allDay: true, until: '2026-11-20' });
    s.events.push({ id: 'vcard_mp1', type: 'moment', title: '1 month old', note: '', start: iso(NOW - 40 * 24 * H), photo: pic, mp: 1 }); });
  sync(a, b); const f = b.events.find(e => e.id === 'fam1'), m = b.events.find(e => e.id === 'vcard_mp1');
  assert.equal(f.kind, 'fam'); assert.equal(f.until, '2026-11-20'); assert.equal(m.photo, pic); assert.equal(m.mp, 1);
  const r = C.fromSheets(await C.xlsxRead(C.xlsxWrite(C.toSheets(a))), a, NOW); assert.deepEqual(r.errors, []);
  const f2 = r.next.events.find(e => e.id === 'fam1'), m2 = r.next.events.find(e => e.id === 'vcard_mp1');
  assert.equal(f2.kind, 'fam'); assert.equal(f2.cat, 'travel'); assert.equal(f2.until, '2026-11-20'); assert.equal(m2.photo, pic, 'photo kept');
});

test('milestone photos (1.21): kept by an Excel round trip and synced as their own records', async () => {
  const a = phone(), b = phone(), pic = 'data:image/jpeg;base64,' + 'B'.repeat(3000);
  edit(a, 1000, s => { s.events.push({ id: 'm1', type: 'moment', title: 'First laugh', note: '', start: iso(NOW - 2 * 24 * H) }, { id: 'vcard_mx1', type: 'vcard', of: 'm1', start: iso(NOW - 2 * 24 * H), photo: pic, note: '' }); });
  sync(a, b); assert.equal(b.events.find(e => e.id === 'vcard_mx1').of, 'm1');
  const r = C.fromSheets(await C.xlsxRead(C.xlsxWrite(C.toSheets(a))), a, NOW); assert.deepEqual(r.errors, []); const p = r.next.events.find(e => e.id === 'vcard_mx1'); assert.equal(p.photo, pic); assert.equal(p.of, 'm1');
});
