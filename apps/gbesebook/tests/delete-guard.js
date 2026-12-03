/**
 * apps/gbesebook/tests/delete-guard.js
 *
 * Referential-integrity guard in kit/db.js remove(): a record that other
 * records reference can never be deleted. Exercises BOTH apps' generated
 * data layers.
 *
 * Run in Node:
 *   node apps/gbesebook/tests/delete-guard.js
 * (fake-indexeddb must be installed as a dev dependency:  npm i -D fake-indexeddb)
 */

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

const today = '2026-01-01';

// (a) GbeseBook Customer with entries is rejected, row survives
{
  const c = await gb.Customer.add({ firstName: 'Ada', lastName: 'Stock', phone: '08032220001' });
  await gb.Entry.add({ customer: c, kind: 'credit', item: 'Rice', amount: 5000, date: today });
  await gb.Entry.add({ customer: c, kind: 'payment', amount: 2000, date: today });
  const r = await rejection(gb.Customer.remove(c));
  report('(a) Customer with entries: delete rejected, in plain words',
    Array.isArray(r) && r.length === 1 && r[0] === 'This customer has 2 entries. Delete those entries first.',
    JSON.stringify(r));
  report('(a) Customer with entries: row still exists', (await gb.Customer.get(c)) !== null);
  report('(a) Customer with entries: entries untouched', (await gb.Entry.list({ customer: c })).length === 2);

  // Once the entries are gone the same delete succeeds.
  for (const e of await gb.Entry.list({ customer: c })) await gb.Entry.remove(e.id);
  const r2 = await rejection(gb.Customer.remove(c));
  report('(a) Customer deletable after its entries are deleted',
    r2 === null && (await gb.Customer.get(c)) === null);
}

// (b) GbeseBook Customer with no entries
{
  const c = await gb.Customer.add({ firstName: 'Bola', lastName: 'Empty', phone: '08032220002' });
  const r = await rejection(gb.Customer.remove(c));
  report('(b) Customer with no entries: delete succeeds',
    r === null && (await gb.Customer.get(c)) === null);
}

// (c) ClassRegister referenced Pupil / Subject
{
  const maths = await cr.Subject.add({ name: 'Maths' });
  const pAtt = await cr.Pupil.add({ firstName: 'Pupil With', lastName: 'Attendance', gender: 'female' });
  const pScore = await cr.Pupil.add({ firstName: 'Pupil With', lastName: 'Score', gender: 'male' });
  await cr.Attendance.add({ pupil: pAtt, date: today, status: 'present' });
  await cr.Score.add({ pupil: pScore, subject: maths, assessment: 'Test 1', score: 70 });

  const r1 = await rejection(cr.Pupil.remove(pAtt));
  report('(c) Pupil with Attendance: delete rejected, in plain words',
    Array.isArray(r1) && r1.length === 1 && r1[0] === 'This student has 1 attendance record. Delete that attendance record first.',
    JSON.stringify(r1));
  report('(c) Pupil with Attendance: row still exists', (await cr.Pupil.get(pAtt)) !== null);

  const r2 = await rejection(cr.Pupil.remove(pScore));
  report('(c) Pupil with Score: delete rejected, in plain words',
    Array.isArray(r2) && r2.length === 1 && r2[0] === 'This student has 1 score. Delete that score first.',
    JSON.stringify(r2));
  report('(c) Pupil with Score: row still exists', (await cr.Pupil.get(pScore)) !== null);

  const r3 = await rejection(cr.Subject.remove(maths));
  report('(c) Subject referenced by Score: delete rejected, in plain words',
    Array.isArray(r3) && r3.length === 1 && r3[0] === 'This subject has 1 score. Delete that score first.',
    JSON.stringify(r3));
  report('(c) Subject referenced by Score: row still exists', (await cr.Subject.get(maths)) !== null);

  // A pupil referenced from two entities gets one message per entity/field.
  await cr.Score.add({ pupil: pAtt, subject: maths, assessment: 'Test 2', score: 50 });
  const r4 = await rejection(cr.Pupil.remove(pAtt));
  report('(c) Pupil with Attendance and Score: one plain message per referencing entity',
    Array.isArray(r4) && r4.length === 2 &&
    r4.some(s => s.includes('attendance record')) && r4.some(s => s.includes('has 1 score')), JSON.stringify(r4));
}

// (d) ClassRegister unreferenced Pupil
{
  const p = await cr.Pupil.add({ firstName: 'Unreferenced', lastName: 'Pupil', gender: 'female' });
  const r = await rejection(cr.Pupil.remove(p));
  report('(d) Unreferenced Pupil: delete succeeds',
    r === null && (await cr.Pupil.get(p)) === null);
}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
// eslint-disable-next-line no-undef
process.exit(failed === 0 ? 0 : 1);
