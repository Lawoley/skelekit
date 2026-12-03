/**
 * apps/gbesebook/tests/validation-boundaries.js
 *
 * Boundary and attack tests for validation, ref integrity, report logic and
 * the schema layer. Some tests are EXPECTED to fail against current code.
 *
 * Run in Node (from the repo root):
 *   node apps/gbesebook/tests/validation-boundaries.js
 * (fake-indexeddb must be installed as a dev dependency:  npm i -D fake-indexeddb)
 */

import { readFileSync } from 'node:fs';

if (typeof globalThis.indexedDB === 'undefined') {
  try {
    await import('fake-indexeddb/auto');
  } catch (_) {
    console.error(
      'This test needs an IndexedDB implementation: ' +
      'in Node, install fake-indexeddb (npm i -D fake-indexeddb) ' +
      'or run it in a browser.'
    );
    // eslint-disable-next-line no-undef
    process.exit(2);
  }
}

const { db: gb } = await import('../generated/db.js');
const { db: cr } = await import('../../classregister/generated/db.js');
const { parseSchema, validateSchema } = await import('../../../kit/schema.js');
const { createReportEngine } = await import('../../../kit/reports.js');
const { schema: gbSchema } = await import('../generated/schema.js');

let passed = 0;
let failed = 0;

function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

/** Returns the rejection value, or null if the promise resolved. */
async function rejection(promise) {
  try { await promise; return null; } catch (e) { return e; }
}

function isMessages(r, ...needles) {
  return Array.isArray(r) && r.length > 0 && r.every(s => typeof s === 'string') &&
    needles.every(n => r.some(s => s.includes(n)));
}

function todayISO() { return new Date().toISOString().slice(0, 10); }
function daysAgo(n) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

const today = todayISO();
const engine = createReportEngine(gb);

/** Run a section; an unexpected throw is a FAIL, not a crash. */
async function section(name, fn) {
  try { await fn(); } catch (e) {
    report(`${name}: unexpected exception`, false, e && e.stack ? e.stack.split('\n')[0] : JSON.stringify(e));
  }
}

const credit = (customer, amount, date, item = 'rice') =>
  gb.Entry.add({ customer, kind: 'credit', item, amount, date });
const payment = (customer, amount, date) =>
  gb.Entry.add({ customer, kind: 'payment', amount, date });

// 1. F13 — dailySummary isolation
await section('F13', async () => {
  const c = await gb.Customer.add({ firstName: 'Daily', lastName: 'Dana', phone: '08031110001' });
  await credit(c, 5000, today, 'rice');
  await payment(c, 2000, today);
  await credit(c, 3000, daysAgo(1), 'oil');
  const data = await engine.getReportData(gbSchema, 'dailySummary');
  report('F13 dailySummary: only today\'s 2 rows', data.rows.length === 2, `rows=${data.rows.length}`);
  const t = data.totals;
  report('F13 dailySummary: credit total ₦5,000',
    t.some(x => x.label === 'Credit' && x.value === '₦5,000'), JSON.stringify(t));
  report('F13 dailySummary: payment total ₦2,000',
    t.some(x => x.label === 'Payment' && x.value === '₦2,000'), JSON.stringify(t));
  report('F13 dailySummary: entries count 2', t.some(x => x.value === '2'), JSON.stringify(t));
});

// 2. F12 — defaulter ageing
await section('F12', async () => {
  const fred = await gb.Customer.add({ firstName: 'Fifo', lastName: 'Fred', phone: '08031110002' });
  await credit(fred, 1000, daysAgo(60));
  await payment(fred, 1000, daysAgo(59));
  await credit(fred, 500, daysAgo(1));
  const pam = await gb.Customer.add({ firstName: 'Partial', lastName: 'Pam', phone: '08031110003' });
  await credit(pam, 1000, daysAgo(60));
  await payment(pam, 400, daysAgo(59));
  const sam = await gb.Customer.add({ firstName: 'Span', lastName: 'Sam', phone: '08031110004' });
  await credit(sam, 500, daysAgo(30));
  await credit(sam, 500, daysAgo(10));
  await payment(sam, 600, daysAgo(5));

  const data = await engine.getReportData(gbSchema, 'defaulterList');
  const row = n => data.rows.find(r => ((r.firstName || '') + ' ' + (r.lastName || '')).trim() === n);
  const f = row('Fifo Fred'), p = row('Partial Pam'), s = row('Span Sam');
  const show = r => r ? `daysOwing=${r.daysOwing} owingSince=${r.owingSince}` : 'row missing';
  report('F12 Fifo Fred: fully paid old credit ignored',
    !!f && f.daysOwing === 1 && f.owingSince === daysAgo(1), show(f));
  report('F12 Partial Pam: partly paid credit still owes from its date',
    !!p && p.daysOwing === 60 && p.owingSince === daysAgo(60), show(p));
  report('F12 Span Sam: payment spans credits, oldest consumed first',
    !!s && s.owingSince === daysAgo(10) && s.daysOwing === 10, show(s));
});

// Shared fixtures for later sections
let keeper, keeperEntry;

// 3. F1 — undeclared and computed keys rejected
await section('F1', async () => {
  let r = await rejection(gb.Customer.add({ firstName: 'Extra', phone: '08031110005', nickname: 'ZZ' }));
  report('F1 Customer.add undeclared key rejected', isMessages(r, 'nickname'), JSON.stringify(r));
  r = await rejection(gb.Customer.add({ firstName: 'Comp', phone: '08031110006', balance: 9999 }));
  report('F1 Customer.add computed key rejected', isMessages(r, 'balance'), JSON.stringify(r));

  keeper = await gb.Customer.add({ firstName: 'Keeper', phone: '08031110007' });
  keeperEntry = await gb.Entry.add({ customer: keeper, kind: 'credit', item: 'rice', amount: 100, date: today });
  r = await rejection(gb.Customer.update(keeper, { balance: 4242 }));
  report('F1 Customer.update computed key rejected', isMessages(r, 'balance'), JSON.stringify(r));
  const stored = await gb.Customer.get(keeper);
  report('F1 stored Customer has no balance key', !!stored && !('balance' in stored), JSON.stringify(stored));
  r = await rejection(gb.Customer.update(keeper, { nickname: 'x' }));
  report('F1 Customer.update undeclared key rejected', isMessages(r, 'nickname'), JSON.stringify(r));
  r = await rejection(cr.Pupil.add({ firstName: 'Extra', lastName: 'Pupil', gender: 'female', nickname: 'zz' }));
  report('F1 Pupil.add undeclared key rejected', isMessages(r, 'nickname'), JSON.stringify(r));
});

// 4. F2 — ref targets must exist
let mathsId;
await section('F2', async () => {
  let r = await rejection(gb.Entry.add({ customer: 99999, kind: 'payment', amount: 100, date: today }));
  report('F2 Entry.add with missing customer rejected', isMessages(r, '99999'), JSON.stringify(r));
  mathsId = await cr.Subject.add({ name: 'Maths' });
  r = await rejection(cr.Score.add({ pupil: 99999, subject: mathsId, assessment: 'CA', score: 10 }));
  report('F2 Score.add with missing pupil rejected', r !== null, JSON.stringify(r));
  r = await rejection(gb.Entry.update(keeperEntry, { customer: 77777 }));
  report('F2 Entry.update to missing customer rejected', r !== null, JSON.stringify(r));
  const e = await gb.Entry.get(keeperEntry);
  report('F2 Entry still points at keeper', !!e && e.customer === keeper, JSON.stringify(e));
});

// 5. F3 — number/money strictness
await section('F3', async () => {
  const base = { customer: keeper, kind: 'credit', item: 'x', date: today };
  for (const [label, amount] of [['Infinity', Infinity], ['boolean true', true], ["string '5000'", '5000']]) {
    const r = await rejection(gb.Entry.add({ ...base, amount }));
    report(`F3 amount ${label} rejected`, r !== null, r === null ? 'accepted' : JSON.stringify(r));
  }
  let id = null;
  const r = await rejection((async () => { id = await gb.Entry.add({ ...base, amount: 10.5 }); })());
  const stored = id != null ? await gb.Entry.get(id) : null;
  report('F3 amount 10.5 accepted and stored as 10.5',
    r === null && !!stored && stored.amount === 10.5, r ? JSON.stringify(r) : JSON.stringify(stored));
  const somePupil = await cr.Pupil.add({ firstName: 'somePupil', gender: 'male' });
  const r2 = await rejection(cr.Score.add({ pupil: somePupil, subject: mathsId, assessment: 'CA', score: '50' }));
  report("F3 Score score '50' (string) rejected", r2 !== null, r2 === null ? 'accepted' : JSON.stringify(r2));
});

// 6. F4 — whitespace-only required text
await section('F4', async () => {
  let r = await rejection(gb.Customer.add({ firstName: '', phone: '08031110008' }));
  report('F4 Customer firstName whitespace rejected', r !== null, r === null ? 'accepted' : JSON.stringify(r));
  r = await rejection(cr.Pupil.add({ firstName: '', gender: 'female' }));
  report('F4 Pupil firstName whitespace rejected', r !== null, r === null ? 'accepted' : JSON.stringify(r));
  r = await rejection(cr.Subject.add({ name: ' ' }));
  report('F4 Subject name whitespace rejected', r !== null, r === null ? 'accepted' : JSON.stringify(r));
});

// 7. F5 — date fields are ISO strings only
await section('F5', async () => {
  const base = { customer: keeper, kind: 'payment', amount: 5 };
  for (const [label, date] of [['number 20260101', 20260101], ["'Jan 5 2026'", 'Jan 5 2026'], ["'2026-13-45'", '2026-13-45']]) {
    const r = await rejection(gb.Entry.add({ ...base, date }));
    report(`F5 date ${label} rejected`, r !== null, r === null ? 'accepted' : JSON.stringify(r));
  }
});

// 8. F6 — update() on nonexistent id
await section('F6', async () => {
  let r = await rejection(gb.Customer.update(88888, { notes: 'ghost' }));
  report('F6 Customer.update missing id names the id', isMessages(r, '88888'), r === null ? 'accepted' : JSON.stringify(r));
  r = await rejection(cr.Pupil.update(88888, { firstName: 'Ghost' }));
  report('F6 Pupil.update missing id names the id', isMessages(r, '88888'), r === null ? 'accepted' : JSON.stringify(r));
});

// 9. F7-F10 — schema layer
await section('F7-F10', async () => {
  const wrap = body => '# t\n\n```yaml\n' + body + '```\n';
  const problemsOf = md => { const s = parseSchema(md); return validateSchema(s); };
  const strs = p => Array.isArray(p) ? p.map(x => typeof x === 'string' ? x : JSON.stringify(x)) : [];
  const attempt = md => { try { return problemsOf(md); } catch (e) { return [`THROWN: ${e && e.message}`]; } };

  const base = 'app: x\nentities:\n  - name: E1\n    fields:\n      - { name: f, type: text }\n';

  let p = strs(attempt(wrap(base + '  - name: E1\n    fields:\n      - { name: f, type: text }\n')));
  report('F7 duplicate entity names reported', p.some(s => s.includes('E1') && /duplicate/i.test(s)), JSON.stringify(p));

  p = strs(attempt(wrap('app: x\nentities:\n  - name: E1\n    fields:\n      - { name: f, type: text, requried: true }\n')));
  report("F8a misspelled field key 'requried' reported", p.some(s => s.includes('requried')), JSON.stringify(p));

  p = strs(attempt(wrap('app: x\nentities:\n  - name: E1\n    feilds:\n      - { name: f, type: text }\n')));
  report("F8b misspelled entity key 'feilds' reported", p.some(s => s.includes('feilds')), JSON.stringify(p));

  p = strs(attempt(wrap('entities:\n  - name: E1\n    fields:\n      - { name: f, type: text }\n')));
  report("F9 missing 'app:' reported", p.some(s => s.includes('app')), JSON.stringify(p));

  let err = null;
  try { parseSchema(wrap(base) + '\n' + wrap(base)); } catch (e) { err = e; }
  report('F10 two yaml blocks: parseSchema throws', err !== null && /more than one|exactly one/i.test(String(err && err.message)),
    err ? String(err.message) : 'did not throw');

  for (const f of ['schemas/gbesebook.schema.md', 'schemas/classregister.schema.md']) {
    let probs;
    try { probs = validateSchema(parseSchema(readFileSync(f, 'utf8'))); } catch (e) { probs = [`THROWN: ${e && e.message}`]; }
    report(`Control: ${f} parses with no problems`, Array.isArray(probs) && probs.length === 0, JSON.stringify(probs));
  }
});

// 10. Case 26 — subjectAverage semantics
await section('Case 26', async () => {
  const english = await cr.Subject.add({ name: 'English' });
  const pid = await cr.Pupil.add({ firstName: 'Subject', lastName: 'Pupil', gender: 'male' });
  await cr.Score.add({ pupil: pid, subject: mathsId, assessment: 'CA', score: 100 });
  await cr.Score.add({ pupil: pid, subject: english, assessment: 'CA', score: 0 });
  const enriched = await cr.Pupil.withComputed(await cr.Pupil.get(pid));
  report('Case 26 averageScore === 50', enriched.averageScore === 50, `averageScore=${enriched.averageScore}`);
  report('Case 26 subjectAverage is undefined (not the overall mean)', enriched.subjectAverage === undefined,
    `subjectAverage=${enriched.subjectAverage}`);
});

// 11. Phase 9 — uniqueness
await section('Phase 9', async () => {
  const uma = await cr.Pupil.add({ firstName: 'Unique', lastName: 'Uma', gender: 'female' });
  const uche = await cr.Pupil.add({ firstName: 'Unique', lastName: 'Uche', gender: 'male' });
  const d3 = daysAgo(3), d2 = daysAgo(2), d1 = daysAgo(1);

  let id3 = null;
  let r = await rejection((async () => { id3 = await cr.Attendance.add({ pupil: uma, date: d3, status: 'present' }); })());
  report('Phase 9 first Attendance (Uma, d-3) resolves', r === null, JSON.stringify(r));

  r = await rejection(cr.Attendance.add({ pupil: uma, date: d3, status: 'absent' }));
  report('Phase 9 duplicate (pupil, date) rejected naming Attendance, pupil, date', isMessages(r, 'Attendance', 'pupil', 'date'), JSON.stringify(r));

  const rows = (await cr.Attendance.list()).filter(a => a.pupil === uma && a.date === d3);
  report('Phase 9 exactly one Attendance row for Uma on d-3', rows.length === 1, `rows=${rows.length}`);

  let id2 = null;
  r = await rejection((async () => { id2 = await cr.Attendance.add({ pupil: uma, date: d2, status: 'present' }); })());
  report('Phase 9 same pupil, different date resolves', r === null, JSON.stringify(r));

  r = await rejection(cr.Attendance.add({ pupil: uche, date: d3, status: 'absent' }));
  report('Phase 9 different pupil, same date resolves', r === null, JSON.stringify(r));

  r = await rejection(cr.Attendance.update(id2, { date: d3 }));
  report('Phase 9 update colliding with another row rejected', r !== null, 'resolved');

  r = await rejection(cr.Attendance.update(id3, { status: 'absent' }));
  const got = await cr.Attendance.get(id3);
  report('Phase 9 row updating itself is not a collision', r === null && got && got.status === 'absent',
    `rejection=${JSON.stringify(r)} status=${got && got.status}`);

  const petra = await cr.Pupil.add({ firstName: 'Percent', lastName: 'Petra', gender: 'female' });
  await cr.Attendance.add({ pupil: petra, date: d1, status: 'present' });
  r = await rejection(cr.Attendance.add({ pupil: petra, date: d1, status: 'absent' }));
  report('Phase 9 Petra duplicate day rejected', r !== null, 'resolved');
  const pe = await cr.Pupil.withComputed(await cr.Pupil.get(petra));
  report('Phase 9 Petra attendancePercent === 100', pe.attendancePercent === 100, `attendancePercent=${pe.attendancePercent}`);

  const wrap = body => '# t\n\n```yaml\n' + body + '```\n';
  const strs = p => Array.isArray(p) ? p.map(x => typeof x === 'string' ? x : JSON.stringify(x)) : [];
  const attempt = md => { try { return validateSchema(parseSchema(md)); } catch (e) { return [`THROWN: ${e && e.message}`]; } };
  const base = 'app: x\nentities:\n  - name: E1\n    fields:\n      - { name: f, type: text }\n      - { name: g, type: text }\n';

  let p = strs(attempt(wrap(base + '    unique:\n      - [f, g]\n')));
  report('Phase 9 schema: valid unique declaration has zero problems', p.length === 0, JSON.stringify(p));

  p = strs(attempt(wrap(base + '    unique: [[f, nope]]\n')));
  report("Phase 9 schema: unknown field 'nope' in unique reported", p.some(s => s.includes('nope')), JSON.stringify(p));

  for (const [label, line] of [['[f]', '    unique: [f]\n'], ['[[]]', '    unique: [[]]\n'], ['pupil', '    unique: pupil\n']]) {
    p = strs(attempt(wrap(base + line)));
    report(`Phase 9 schema: malformed unique ${label} reported as unique problem, not unknown key`,
      p.some(s => s.includes('unique')) && !p.some(s => s.includes('unknown key')), JSON.stringify(p));
  }
});

// 12. Phase 14 — phone and gender are now required
await section('Phase 14', async () => {
  let r = await rejection(gb.Customer.add({ firstName: 'No', lastName: 'Phone' }));
  report('Phase 14 Customer.add without phone rejected', isMessages(r, '"phone" is required'), JSON.stringify(r));
  r = await rejection(cr.Pupil.add({ firstName: 'No', lastName: 'Gender' }));
  report('Phase 14 Pupil.add without gender rejected', isMessages(r, '"gender" is required'), JSON.stringify(r));
});

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
// eslint-disable-next-line no-undef
process.exit(failed === 0 ? 0 : 1);
