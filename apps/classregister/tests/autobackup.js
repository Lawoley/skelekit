/**
 * apps/classregister/tests/autobackup.js
 *
 * Stage E — scheduled automatic backup (kit/autobackup.js, kit/drive.js).
 * A web app cannot run while closed, so the schedule is checked only for
 * what it can do: back up on open or while open once the set time has
 * passed, show a Back up now prompt on Home when sign-in is needed, and
 * stamp the last backup only after the Drive upload is confirmed.
 *
 * Run in Node:
 *   node apps/classregister/tests/autobackup.js
 */

let JSDOM;
try {
  ({ JSDOM } = await import('jsdom'));
} catch (_) {
  console.error('This test needs jsdom (npm i -D jsdom).');
  process.exit(2);
}
const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/apps/classregister/' });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.localStorage = dom.window.localStorage;

let passed = 0;
let failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

const { schema } = await import('../generated/schema.js');
const { createAutoBackup, isDue, readAutoSettings, DEFAULT_TIME, AUTO_BACKUP_COPY } = await import('../../../kit/autobackup.js');
const { readLastBackup } = await import('../../../kit/settings.js');
const { createDrive } = await import('../../../kit/drive.js');

const at = (h, m = 0) => new Date(2026, 11, 3, h, m, 0, 0);
let clock = at(19);
const now = () => clock;
const backup = { hasData: async () => true, exportData: async () => ({ app: 'classregister', data: {} }) };
function fakeDrive(result) {
  const calls = [];
  return {
    calls,
    configured: () => true,
    backupToDrive: async (payload, opts = {}) => { calls.push(opts); return typeof result === 'function' ? result(opts) : result; },
  };
}
const reset = () => { localStorage.clear(); };

// Settings and the due rule
reset();
report('default time is close of day and the setting starts off',
  readAutoSettings(schema).time === DEFAULT_TIME && readAutoSettings(schema).enabled === false);
report('off is never due', isDue({ enabled: false, time: '18:00' }, at(23), null) === false);
report('before the set time is not due', isDue({ enabled: true, time: '18:00' }, at(17, 59), null) === false);
report('at the set time with no backup today is due', isDue({ enabled: true, time: '18:00' }, at(18), null) === true);
report('already stamped today is not due',
  isDue({ enabled: true, time: '18:00' }, at(19), at(10).toISOString()) === false);
report('stamped yesterday is due after the time',
  isDue({ enabled: true, time: '18:00' }, at(19), new Date(2026, 11, 2, 20).toISOString()) === true);

// Backs up on open once the time has passed; stamps only on a confirmed file id
reset();
let d = fakeDrive({ status: 'updated', id: 'f1' });
let ab = createAutoBackup({ schema, backup, drive: d, now });
ab.setSettings({ enabled: true, time: '18:00' });
await new Promise(r => setTimeout(r, 20));
report('on open after the set time the backup runs silently',
  d.calls.length >= 1 && d.calls.every(o => o.silent === true));
report('the stamp is set after a confirmed upload', readLastBackup(schema) === clock.toISOString());
const n = d.calls.length;
await ab.tick();
report('a second check the same day does not back up again', d.calls.length === n);

// Not due yet: nothing runs
reset();
clock = at(9);
d = fakeDrive({ status: 'updated', id: 'f1' });
ab = createAutoBackup({ schema, backup, drive: d, now });
ab.setSettings({ enabled: true, time: '18:00' });
report('before the set time nothing runs', (await ab.tick()) === 'not-due' && d.calls.length === 0);

// While open: the time arrives
clock = at(18, 1);
report('while the app stays open, the set time arriving triggers the backup',
  (await ab.tick()) === 'backed-up' && d.calls.length === 1);

// Sign-in needed: no stamp, a prompt, no claim of a backup
reset();
clock = at(19);
d = fakeDrive({ status: 'needs-signin' });
ab = createAutoBackup({ schema, backup, drive: d, now });
ab.setSettings({ enabled: true, time: '18:00' });
await new Promise(r => setTimeout(r, 20));
report('needs-signin leaves no stamp', readLastBackup(schema) === null);
const slot = ab.renderPrompt();
document.body.appendChild(slot);
const btn = slot.querySelector('button');
report('Home carries a Back up now prompt when sign-in is needed',
  !!btn && btn.textContent === 'Back up now' && /has not run/.test(slot.textContent));
d.backupToDrive = async (p, o = {}) => { d.calls.push(o); return { status: 'created', id: 'f2' }; };
btn.click();
await new Promise(r => setTimeout(r, 20));
report('the Back up now tap uses the interactive route and stamps once confirmed',
  d.calls[d.calls.length - 1].silent !== true && readLastBackup(schema) === clock.toISOString());
report('the prompt clears after a confirmed backup', !slot.querySelector('button'));

// Unconfirmed upload: no stamp
reset();
d = fakeDrive({ status: 'created' });
ab = createAutoBackup({ schema, backup, drive: d, now });
ab.setSettings({ enabled: true, time: '18:00' });
await new Promise(r => setTimeout(r, 20));
report('an upload with no file id is not stamped', readLastBackup(schema) === null && ab.state.status === 'failed');
reset();
d = fakeDrive(() => { throw new Error('Drive could not confirm the backup.'); });
ab = createAutoBackup({ schema, backup, drive: d, now });
ab.setSettings({ enabled: true, time: '18:00' });
await new Promise(r => setTimeout(r, 20));
report('a failed read-back is not stamped and is stated',
  readLastBackup(schema) === null && /has not run/.test(ab.state.message));

// Honest copy and no Drive
reset();
report('the copy states a closed app cannot back up',
  /closed app cannot back up by itself/.test(AUTO_BACKUP_COPY) && !/even when|while closed|in the background/i.test(AUTO_BACKUP_COPY));
ab = createAutoBackup({ schema, backup, drive: null, now });
report('without Drive the feature is unavailable and never runs', ab.available() === false && (await ab.tick()) === 'unavailable');
report('settings stay on the device, outside the backup payload',
  !JSON.stringify(await backup.exportData()).includes('auto-backup'));

// Drive: silent route never opens a window
const calls = [];
const drv = createDrive({ clientId: 'x', fileName: 'F.json', requestToken: async (o) => (o && o.silent ? null : 'tok'),
  fetchFn: async (u) => { calls.push(u); return { ok: true, json: async () => ({}) }; } });
const r = await drv.backupToDrive({}, { silent: true });
report('drive silent backup with no grant returns needs-signin and uploads nothing',
  r.status === 'needs-signin' && calls.length === 0);

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
