/**
 * apps/gbesebook/tests/build40.js
 *
 * Phase 40 proofs for GbeseBook (the owner's live review, 3 Dec 2026):
 *  - Drive: create in one session, restore in a FRESH session sharing only
 *    the persisted store (no shared in-memory references); duplicates pick
 *    the newest; failed uploads refuse and never confirm (Items 1).
 *  - Button definition tokens and tier CSS (Items 2/4/9).
 *  - Settings structure: one even Backup & Restore stack, same-tier restore
 *    label (Items 2/4).
 *  - Profile picture: the form carries no picture block; the page-top
 *    display with its pencil is the one working picture (Items 5/6).
 *  - Hero medallion removed (the owner, 3 Dec ~14:45): the initials disc
 *    beside the shop name duplicated the corner disc, so it is gone —
 *    no '.app-hero__disc' renders, with or without a picture set, and
 *    the corner disc stands as the one identity mark.
 *
 * Run: node apps/gbesebook/tests/build40.js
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
const dom = new JSDOM(html, { url: 'http://localhost/apps/gbesebook/', pretendToBeVisual: true });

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

// ---------------------------------------------------------------------------
// Drive — a persisted store shared by two INDEPENDENT drive instances.
// Each instance gets its own fetchFn closure; nothing in memory is shared.
// ---------------------------------------------------------------------------
const { createDrive } = await import('../../../kit/drive.js');

function makeStore() {
  return { files: new Map(), seq: 0, clock: 0 };
}
function fetchFor(store, hooks = {}) {
  const contentOf = (body) => JSON.parse(body.split('\r\n\r\n')[2].split('\r\n--')[0]);
  return async (url, opts = {}) => {
    if (hooks.before) hooks.before(url, opts);
    if (url.includes('uploadType=multipart')) {
      const meta = JSON.parse(opts.body.split('\r\n')[3]);
      const id = 'f' + (++store.seq);
      store.files.set(id, { id, name: meta.name, modifiedTime: new Date(1700000000000 + (++store.clock) * 1000).toISOString(), content: contentOf(opts.body) });
      return { ok: true, json: async () => ({ id }) };
    }
    if (url.includes('uploadType=media')) {
      const id = url.match(/files\/([^?]+)/)[1];
      const f = store.files.get(id);
      f.content = JSON.parse(opts.body); f.modifiedTime = new Date(1700000000000 + (++store.clock) * 1000).toISOString();
      return { ok: true, json: async () => ({}) };
    }
    if (url.includes('alt=media')) {
      const id = url.match(/files\/([^?]+)/)[1];
      const f = store.files.get(id);
      return { ok: true, json: async () => f.content };
    }
    const metaRead = url.match(/\/drive\/v3\/files\/([^?]+)\?fields=/);
    if (metaRead) {
      const f = store.files.get(metaRead[1]);
      return { ok: true, json: async () => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime }) };
    }
    if (url.includes('/drive/v3/files?')) {
      const list = [...store.files.values()].sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime))
        .map(f => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime }));
      return { ok: true, json: async () => ({ files: list }) };
    }
    throw new Error('unexpected url ' + url);
  };
}
const payloadV1 = { app: 'gbesebook', version: 3, data: { Customer: [{ firstName: 'Ada', lastName: 'One' }] } };
const payloadV2 = { app: 'gbesebook', version: 3, data: { Customer: [{ firstName: 'Bola', lastName: 'Two' }] } };

{
  const store = makeStore();
  let listQuery = '';
  const driveA = createDrive({ clientId: 'c', fileName: 'GbeseBook Backup.json', requestToken: async () => 'tok',
    fetchFn: fetchFor(store, { before: (u) => { if (u.includes('orderBy')) listQuery = u; } }) });
  const up = await driveA.backupToDrive(payloadV1);
  report('backup confirms only after id + metadata read-back', up.status === 'created' && !!up.id && !!up.modifiedTime, JSON.stringify(up));
  report('the find query pins the exact name, the drive space and newest-first order',
    decodeURIComponent(listQuery.replace(/\+/g, ' ')).includes("name = 'GbeseBook Backup.json'")
    && listQuery.includes('spaces=drive') && listQuery.includes('modifiedTime') && listQuery.includes('desc'),
    listQuery.slice(0, 160));

  // Fresh session: a brand-new drive instance, no shared references.
  const driveB = createDrive({ clientId: 'c', fileName: 'GbeseBook Backup.json', requestToken: async () => 'tok', fetchFn: fetchFor(store) });
  const got = await driveB.restoreFromDrive();
  report('fresh-session restore finds what the other session created',
    got.status === 'ok' && got.payload.data.Customer[0].firstName === 'Ada', JSON.stringify(got).slice(0, 120));

  const up2 = await driveB.backupToDrive(payloadV2);
  report('a second backup updates the same file instead of piling up a duplicate',
    up2.status === 'updated' && up2.id === up.id && store.files.size === 1, JSON.stringify(up2));
  const got2 = await driveA.restoreFromDrive();
  report('restore after the update returns the newest payload',
    got2.status === 'ok' && got2.payload.data.Customer[0].firstName === 'Bola');
}

{
  // Duplicates already in the store (the repeated-tap pile-up): newest wins.
  const store = makeStore();
  const seed = fetchFor(store);
  const mk = async (payload) => {
    const boundary = 'B';
    const body = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'
      + JSON.stringify({ name: 'GbeseBook Backup.json', mimeType: 'application/json' })
      + '\r\n--' + boundary + '\r\nContent-Type: application/json\r\n\r\n'
      + JSON.stringify(payload) + '\r\n--' + boundary + '--';
    const r = await seed('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', { body });
    return (await r.json()).id;
  };
  await mk(payloadV1);
  await mk(payloadV2);
  report('the seeded pile-up holds two same-name files', store.files.size === 2);
  const drive = createDrive({ clientId: 'c', fileName: 'GbeseBook Backup.json', requestToken: async () => 'tok', fetchFn: fetchFor(store) });
  const got = await drive.restoreFromDrive();
  report('with duplicates present, restore picks the most recently modified',
    got.status === 'ok' && got.payload.data.Customer[0].firstName === 'Bola', JSON.stringify(got).slice(0, 120));
  const up = await drive.backupToDrive(payloadV1);
  report('backup with duplicates present updates the newest and creates no third file',
    up.status === 'updated' && store.files.size === 2, JSON.stringify(up));
}

{
  // Failures: no confirmation, plain-words refusals, no silent nulls.
  const noId = createDrive({ clientId: 'c', fileName: 'GbeseBook Backup.json', requestToken: async () => 'tok',
    fetchFn: async (url) => {
      if (url.includes('/drive/v3/files?')) return { ok: true, json: async () => ({ files: [] }) };
      return { ok: true, json: async () => ({}) }; // create "succeeds" but returns no id
    } });
  let err1 = '';
  try { await noId.backupToDrive(payloadV1); } catch (e) { err1 = e.message; }
  report('an upload with no file id is refused — never confirmed', err1.includes('Drive did not confirm'), err1);

  const broken = createDrive({ clientId: 'c', fileName: 'GbeseBook Backup.json', requestToken: async () => 'tok',
    fetchFn: async () => ({ ok: false, json: async () => ({}) }) });
  let err2 = '';
  try { await broken.backupToDrive(payloadV1); } catch (e) { err2 = e.message; }
  report('a failed request reads as no connection, in plain words', err2.includes('No connection'), err2);

  const denied = createDrive({ clientId: 'c', fileName: 'GbeseBook Backup.json', requestToken: async () => null, fetchFn: fetchFor(makeStore()) });
  const r = await denied.backupToDrive(payloadV1);
  const r2 = await denied.restoreFromDrive();
  report('a closed sign-in is a cancellation for both backup and restore, never silence',
    r.status === 'cancelled' && r2.status === 'cancelled', JSON.stringify([r, r2]));
}

// ---------------------------------------------------------------------------
// Button definition — the tier tokens and rules in the shipped stylesheet.
// ---------------------------------------------------------------------------
{
  const css = readFileSync(join(repoRoot, 'kit', 'shell.css'), 'utf8');
  const themeBlocks = css.split('--color-border-strong').length - 1;
  report('the strong border token is defined for base, dark and system-dark themes', themeBlocks >= 3, String(themeBlocks));
  const btnRule = css.match(/\.btn \{[^}]*\}/)[0];
  report('the Secondary button renders on the strengthened fill with the strong border',
    btnRule.includes('var(--color-btn2-bg)') && btnRule.includes('var(--color-border-strong)'), btnRule.slice(0, 140));
  report('buttons carry the −15% size with the 40px visual floor (Item 9)',
    btnRule.includes('min-height: 40px'), btnRule.slice(0, 140));
  report('list rows carry a real border, not shadow alone',
    /\.sk-list-row \{[^}]*border: 1px solid var\(--color-border-strong\)/.test(css));
  report('no bespoke restore-label styling survives — the label renders through .btn',
    !/\.sk-restore-label \{[^}]*background/.test(css));
  report('grid action labels cannot wrap (one line, whole)',
    /\.detail-actions \.btn \{[^}]*white-space: nowrap/.test(css));
  report('the stacked button group and the spaced list-rows utilities exist',
    css.includes('.sk-btn-stack') && css.includes('.sk-list-rows'));
}

// ---------------------------------------------------------------------------
// App structure — Settings stack + the Profile picture pattern.
// ---------------------------------------------------------------------------
localStorage.setItem('skelekit-gbesebook-profile', JSON.stringify({
  ownerName: 'Mama Ada', shopName: 'Ada Provisions Store', tagline: '', phone: '', address: '', email: '',
}));
const { db } = await import('../generated/db.js');
await db.Customer.add({ firstName: 'Adaeze', lastName: 'Obi', phone: '08031234567' });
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
  const allStacks = [...view.querySelectorAll('.sk-backup-group .sk-btn-stack')];
  const labels = allStacks.flatMap(st => [...st.children].map(c => c.textContent.trim().replace(/\s+/g, ' ')));
  report('the stacks hold Drive Backup, Drive Restore, Download, Restore in order (Stage F: online first)',
    labels.join('|') === 'Back up to Google Drive|Restore from Google Drive|Download Backup|Restore Backup', labels.join('|'));
  const restoreLabel = view.querySelector('.sk-backup-group--local label.btn');
  report('Restore Backup is a label wearing the same .btn tier as its neighbours',
    !!restoreLabel && restoreLabel.classList.contains('btn'), restoreLabel ? restoreLabel.className : 'none');
}

[...document.querySelectorAll('.sk-disc-menu__row')] // menu closed by navigation; reopen for Profile
document.querySelector('.app-header__disc').click();
await until(() => document.querySelector('.sk-disc-menu') && !document.querySelector('.sk-disc-menu').hidden, 'disc menu again');
[...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === 'Profile').click();
await until(() => view.textContent.includes('Ada Provisions Store'), 'profile view');
{
  const pictures = view.querySelectorAll('.sk-profile-picture');
  report('the Profile view carries exactly one working picture (plus the header disc outside the view)',
    pictures.length === 1, String(pictures.length));
  const form = view.querySelector('form');
  report('the profile form is fields only — no picture block, no Remove control',
    !!form && !form.querySelector('.sk-profile-picture') && !/Picture|Logo/.test(form.textContent), form ? form.textContent.replace(/\s+/g, ' ').slice(0, 120) : 'no form');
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
  report('the greeting still carries the shop name on its own type',
    !!greeting && greeting.textContent.includes('Ada Provisions Store'));
  const corner = document.querySelector('.app-header__disc');
  report('the corner disc stands as the identity mark (initials while no picture is set)',
    !!corner && corner.textContent.trim() === 'MA' && !corner.querySelector('img'),
    corner ? corner.textContent.trim() : 'none');
}
const PIC1PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
localStorage.setItem('skelekit-gbesebook-profile', JSON.stringify({
  ownerName: 'Mama Ada', shopName: 'Ada Provisions Store', tagline: '', phone: '', address: '', email: '', logo: PIC1PX,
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
