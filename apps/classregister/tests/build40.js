/**
 * apps/classregister/tests/build40.js
 *
 * Phase 40 proofs for ClassRegister (the owner's live review, 3 Dec 2026):
 *  - Drive: fresh-session round trip on this app's own backup file name;
 *    failed upload refused (Item 1). The full duplicate/failure matrix is
 *    proven against the shared kit module in GbeseBook's build40.
 *  - Settings structure: one even Backup & Restore stack (Items 2/4).
 *  - Profile picture: form fields only; the page-top display + pencil is
 *    the one working picture (Items 5/6, the owner's corrected design).
 *  - Hero medallion removed (the owner, 3 Dec ~14:45): the initials disc
 *    beside the school name duplicated the corner disc, so it is gone —
 *    no '.app-hero__disc' renders, with or without a picture set, and
 *    the corner disc stands as the one identity mark.
 *  - Attendance draft styling hooks exist (Item 7).
 *
 * Run: node apps/classregister/tests/build40.js
 */

try { await import('fake-indexeddb/auto'); } catch (_) { console.error('needs fake-indexeddb'); process.exit(2); }
let JSDOM;
try { ({ JSDOM } = await import('jsdom')); } catch (_) { console.error('needs jsdom'); process.exit(2); }

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = join(appDir, '..', '..');
const html = readFileSync(join(appDir, 'index.html'), 'utf8');
const dom = new JSDOM(html, { url: 'http://localhost/apps/classregister/', pretendToBeVisual: true });

globalThis.window = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.Option = dom.window.Option;
globalThis.Node = dom.window.Node;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.localStorage = dom.window.localStorage;
globalThis.history = dom.window.history;
globalThis.Event = dom.window.Event;
globalThis.MouseEvent = dom.window.MouseEvent;
globalThis.CustomEvent = dom.window.CustomEvent;
globalThis.KeyboardEvent = dom.window.KeyboardEvent;
globalThis.confirm = () => true;
globalThis.alert = () => {};
dom.window.confirm = globalThis.confirm;
dom.window.alert = globalThis.alert;
dom.window.print = () => {};

let passed = 0, failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, what, timeout = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { if (fn()) return; await sleep(50); }
  throw new Error('timeout waiting for: ' + what);
}

const { createDrive } = await import('../../../kit/drive.js');
{
  const store = { files: new Map(), seq: 0 };
  const fetchFn = async (url, opts = {}) => {
    if (url.includes('uploadType=multipart')) {
      const meta = JSON.parse(opts.body.split('\r\n')[3]);
      const id = 'cr' + (++store.seq);
      const content = JSON.parse(opts.body.split('\r\n\r\n')[2].split('\r\n--')[0]);
      store.files.set(id, { id, name: meta.name, modifiedTime: '2026-12-03T00:00:0' + store.seq + '.000Z', content });
      return { ok: true, json: async () => ({ id }) };
    }
    if (url.includes('alt=media')) {
      const f = store.files.get(url.match(/files\/([^?]+)/)[1]);
      return { ok: true, json: async () => f.content };
    }
    const metaRead = url.match(/\/drive\/v3\/files\/([^?]+)\?fields=/);
    if (metaRead) { const f = store.files.get(metaRead[1]); return { ok: true, json: async () => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime }) }; }
    if (url.includes('/drive/v3/files?')) {
      return { ok: true, json: async () => ({ files: [...store.files.values()].map(f => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime })) }) };
    }
    throw new Error('unexpected url ' + url);
  };
  const payload = { app: 'classregister', version: 3, data: { Pupil: [{ firstName: 'Adaeze', lastName: 'Obi' }] } };
  const a = createDrive({ clientId: 'c', fileName: 'ClassRegister Backup.json', fetchFn, requestToken: async () => 'tok' });
  const up = await a.backupToDrive(payload);
  report('backup confirms with id + read-back', up.status === 'created' && !!up.id);
  const b = createDrive({ clientId: 'c', fileName: 'ClassRegister Backup.json', fetchFn, requestToken: async () => 'tok' });
  const got = await b.restoreFromDrive();
  report('a fresh instance restores this app\u2019s backup', got.status === 'ok' && got.payload.data.Pupil[0].lastName === 'Obi');

  const noId = createDrive({ clientId: 'c', fileName: 'ClassRegister Backup.json', requestToken: async () => 'tok',
    fetchFn: async (url) => url.includes('/drive/v3/files?') ? { ok: true, json: async () => ({ files: [] }) } : { ok: true, json: async () => ({}) } });
  let err = '';
  try { await noId.backupToDrive(payload); } catch (e) { err = e.message; }
  report('an unconfirmed upload is refused in plain words', err.includes('Drive did not confirm'), err);
}

{
  const css = readFileSync(join(repoRoot, 'kit', 'shell.css'), 'utf8');
  report('draft attendance marks have their own visual treatment', css.includes('.sk-toggle-draft'));
  report('the picture pencil + menu + viewer styles exist',
    css.includes('.sk-picture-edit') && css.includes('.sk-picture-menu') && css.includes('.sk-picture-viewer'));
}

localStorage.setItem('skelekit-classregister-profile', JSON.stringify({
  teacherName: 'Mrs Bello', schoolName: 'Bright Future School', className: 'Primary 5', classArm: 'A', session: '2026/2027', term: 'First',
}));
const { db } = await import('../generated/db.js');
await db.Pupil.add({ firstName: 'Adaeze', lastName: 'Obi', gender: 'female' });
await import('../app.js');
const view = document.getElementById('view');

document.querySelector('.app-header__disc').click();
await until(() => document.querySelector('.sk-disc-menu') && !document.querySelector('.sk-disc-menu').hidden, 'disc menu');
[...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === 'Settings').click();
await until(() => view.textContent.includes('Backup & Restore'), 'settings view');
{
  const stack = [...view.querySelectorAll('.sk-btn-stack')].find(s => s.textContent.includes('Back up to Google Drive'));
  report('the Backup & Restore actions form one even stack', !!stack);
  {
    const groups = [...view.querySelectorAll('.sk-backup-group')];
    const heads = groups.map(g => g.querySelector('.sk-backup-subhead')?.textContent.trim());
    report('Stage F: Backup & Restore has two subheadings, Google Drive first then On this device',
      heads.join('|') === 'Google Drive|On this device', heads.join('|'));
    const lbl = g => [...g.querySelectorAll('.btn')].map(b => b.textContent.trim().replace(/\s+/g, ' ')).join('|');
    report('Stage F: Google Drive group holds the online pair, On this device group the local pair',
      groups.length === 2 && lbl(groups[0]) === 'Back up to Google Drive|Restore from Google Drive'
      && lbl(groups[1]) === 'Download Backup|Restore Backup', groups.map(lbl).join(' / '));
    report('Stage F: subheadings are quiet h3s with no explanatory paragraph in their groups',
      groups.every(g => g.querySelector('h3.sk-backup-subhead') && !g.querySelector('p:not(.sk-drive-status)')));
  }
  const restoreLabel = view.querySelector('.sk-backup-group--local label.btn');
  report('Restore Backup renders through the same .btn tier', !!restoreLabel && restoreLabel.classList.contains('btn'));
  report('the Marks Setup section exists with a plain view mode',
    view.textContent.includes('Marks Setup') && view.textContent.includes('Total 130 of 100'));
}

document.querySelector('.app-header__disc').click();
await until(() => document.querySelector('.sk-disc-menu') && !document.querySelector('.sk-disc-menu').hidden, 'disc menu again');
[...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === 'Profile').click();
await until(() => view.textContent.includes('Bright Future School'), 'profile view');
{
  report('the Profile view carries exactly one working picture', view.querySelectorAll('.sk-profile-picture').length === 1,
    String(view.querySelectorAll('.sk-profile-picture').length));
  const form = view.querySelector('form');
  report('the profile form is fields only', !!form && !form.querySelector('.sk-profile-picture') && !/Picture|Logo/.test(form.textContent));
  const pencil = view.querySelector('.sk-picture-edit');
  report('the picture carries its pencil options button', !!pencil);
  pencil.click();
  await until(() => view.querySelector('.sk-picture-menu'), 'picture menu');
  const items = [...view.querySelectorAll('.sk-picture-menu button')].map(b => b.textContent.trim());
  report('with no picture set the pencil offers Add Picture', items.join('|') === 'Add Picture', items.join('|'));
  report('no owner-facing "Logo" wording remains on the Profile view', !view.textContent.includes('Logo'));
}

// ---------------------------------------------------------------------------
// Hero medallion: removed (the owner, 3 Dec ~14:45; the top corner
// already carries one, so this one is not needed). The corner disc is the one
// identity mark; the greeting's name stands on its own type.
// ---------------------------------------------------------------------------
{
  report('no hero medallion renders anywhere', !document.querySelector('.app-hero__disc'));
  const greeting = document.querySelector('.app-hero__greeting');
  report('the greeting still carries the school name on its own type',
    !!greeting && greeting.textContent.includes('Bright Future School'));
  const corner = document.querySelector('.app-header__disc');
  report('the corner disc stands as the identity mark (initials while no picture is set)',
    !!corner && corner.textContent.trim() === 'MB' && !corner.querySelector('img'),
    corner ? corner.textContent.trim() : 'none');
}
const PIC1PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
localStorage.setItem('skelekit-classregister-profile', JSON.stringify({
  teacherName: 'Mrs Bello', schoolName: 'Bright Future School', className: 'Primary 5', classArm: 'A', session: '2026/2027', term: 'First', logo: PIC1PX,
}));
window.dispatchEvent(new CustomEvent('skelekit:logo'));
await until(() => document.querySelector('.app-header__disc img.sk-disc__img'), 'corner disc picture');
{
  const img = document.querySelector('.app-header__disc img.sk-disc__img');
  report('with a picture set, the corner disc shows it', !!img && img.getAttribute('src') === PIC1PX);
  report('and still no hero medallion renders', !document.querySelector('.app-hero__disc'));
}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
