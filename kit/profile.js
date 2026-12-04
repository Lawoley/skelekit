/**
 * kit/profile.js — schema-declared local profile for one app copy.
 *
 * export: createProfile(schema) → {
 *   isDeclared, load, save, displayName, seen, markSeen,
 *   shouldOfferSetup, renderProfileForm, renderSetupView, mountHeader,
 *   renderProfileHeader
 * }
 *
 * The schema declares the fields (schema.profile.fields: [{ name, label,
 * display? }]); the kit owns storage, the setup screen, the profile form
 * and the header line. Values live in localStorage only.
 */

import { renderRestoreEntry } from './restore-entry.js';
import { ensureSlimBar, setSlimName } from './slimbar.js';
import { installFit } from './fit.js';

const MAX_LOGO_LENGTH = 150000;

function storage() {
  try { return globalThis.localStorage || null; } catch (_) { return null; }
}

export function createProfile(schema) {
  let lastHeaderArgs = null;
  let logoListenerAdded = false;
  const decl = (schema && schema.profile && Array.isArray(schema.profile.fields))
    ? schema.profile.fields : [];
  const app = (schema && schema.app) || 'app';
  const valuesKey = `skelekit-${app}-profile`;
  const seenKey = `skelekit-${app}-profile-seen`;

  function isDeclared() { return decl.length > 0; }

  // A field declared type: chooser is drawn by the app (it knows the choices):
  // fn() returns an element, or a promise of one. If the element has getValue(),
  // the form saves that; otherwise the stored value is kept as it is.
  const fieldRenderers = {};
  function setFieldRenderer(name, fn) { fieldRenderers[name] = fn; }

  function load() {
    const out = {};
    let raw = null;
    try {
      const s = storage();
      raw = s ? s.getItem(valuesKey) : null;
    } catch (_) { raw = null; }
    let parsed = null;
    if (raw) { try { parsed = JSON.parse(raw); } catch (_) { parsed = null; } }
    for (const f of decl) {
      const v = parsed && typeof parsed[f.name] === 'string' ? parsed[f.name] : '';
      out[f.name] = v;
    }
    if (parsed && typeof parsed.logo === 'string') out.logo = parsed.logo;
    return out;
  }

  function save(values) {
    const clean = {};
    for (const f of decl) {
      const v = values && values[f.name] != null ? String(values[f.name]).trim() : '';
      clean[f.name] = v;
    }
    if (values && typeof values.logo === 'string' && values.logo) clean.logo = values.logo;
    try {
      const s = storage();
      if (s) s.setItem(valuesKey, JSON.stringify(clean));
    } catch (_) { /* storage full/blocked: the profile is a nicety, never a wall */ }
    return clean;
  }

  function displayField() { return decl.find(f => f.display) || null; }

  function getLogo() {
    const v = load().logo;
    return (typeof v === 'string' && v.startsWith('data:image/')) ? v : '';
  }

  function setLogo(dataUrl) {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return 'That file is not an image.';
    if (dataUrl.length > MAX_LOGO_LENGTH) return 'That image is too large to keep in this book. Try a smaller one.';
    const values = load();
    values.logo = dataUrl;
    save(values);
    return '';
  }

  function clearLogo() {
    const values = load();
    delete values.logo;
    save(values);
  }

  async function processLogoFile(file) {
    let original = '';
    try {
      original = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(r.error);
        r.readAsDataURL(file);
      });
    } catch (_) { return ''; }
    try {
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error('image'));
        i.src = original;
      });
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (!w || !h) return original;
      const scale = Math.min(1, 256 / Math.max(w, h));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return original;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      let url = canvas.toDataURL('image/png');
      if (url.length > MAX_LOGO_LENGTH) url = canvas.toDataURL('image/jpeg', 0.85);
      return (typeof url === 'string' && url.startsWith('data:image/')) ? url : original;
    } catch (_) { return original; }
  }

  function displayName() {
    const f = displayField();
    if (!f) return '';
    return (load()[f.name] || '').trim();
  }

  function seen() {
    try {
      const s = storage();
      return !!s && s.getItem(seenKey) === '1';
    } catch (_) { return false; }
  }

  function markSeen() {
    try {
      const s = storage();
      if (s) s.setItem(seenKey, '1');
    } catch (_) { /* ignore */ }
  }

  // The one-time setup is offered only on a fresh install: declared,
  // never seen, and the app holds no records yet. Existing installs are
  // never gated — they meet the profile in its own view instead.
  function shouldOfferSetup(hasRecords) {
    return isDeclared() && !seen() && !hasRecords;
  }

  function el(tag, className, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  // The form shared by the one-time setup and the Profile view.
  function renderProfileForm({ onSaved = null, onSkip = null } = {}) {
    const form = document.createElement('form');
    form.className = 'sk-form sk-profile-form';
    form.noValidate = true;
    const current = load();
    const inputs = {};
    const choosers = {};
    for (const f of decl) {
      if (f.settings === true) continue;
      const wrap = el('div', 'sk-field');
      wrap.setAttribute('data-field', f.name);
      const label = el('label', null, f.label);
      if (f.showOptional === true) label.appendChild(el('span', 'sk-label-suffix', ' (optional)'));
      let input;
      if (f.type === 'chooser' && fieldRenderers[f.name]) {
        const host = el('div', 'sk-chooser-host');
        const lab = el('label', null, f.label);
        wrap.append(lab, host);
        const put = (node) => { if (node) { host.appendChild(node); choosers[f.name] = node; } };
        const made = fieldRenderers[f.name]();
        if (made && typeof made.then === 'function') made.then(put); else put(made);
        form.appendChild(wrap);
        continue;
      }
      if (f.type === 'select') {
        input = document.createElement('select');
        const blank = document.createElement('option');
        blank.value = '';
        blank.textContent = '— Select ' + f.label + ' —';
        input.appendChild(blank);
        for (const v of (Array.isArray(f.values) ? f.values : [])) {
          const o = document.createElement('option');
          o.value = String(v);
          o.textContent = String(v);
          input.appendChild(o);
        }
      } else {
        input = document.createElement('input');
        input.type = f.type === 'tel' ? 'tel' : 'text';
      }
      input.id = `profile-${f.name}`;
      input.name = f.name;
      input.value = current[f.name] || '';
      label.htmlFor = input.id;
      wrap.append(label, input);
      form.appendChild(wrap);
      inputs[f.name] = input;
    }
    const btnRow = el('div', 'sk-btn-row');
    const saveBtn = el('button', 'btn btn-primary', 'Save Profile');
    saveBtn.type = 'submit';
    btnRow.appendChild(saveBtn);
    if (onSkip) {
      const skipBtn = el('button', 'btn-text', 'Skip for now');
      skipBtn.type = 'button';
      skipBtn.addEventListener('click', () => { markSeen(); onSkip(); });
      btnRow.appendChild(skipBtn);
    }
    form.appendChild(btnRow);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const entered = {};
      for (const name of Object.keys(inputs)) entered[name] = inputs[name].value;
      const values = { ...entered };
      const existing = load();
      for (const f of decl) {
        if (f.type !== 'chooser' || !fieldRenderers[f.name]) continue;
        const node = choosers[f.name];
        values[f.name] = node && typeof node.getValue === 'function' ? node.getValue() : existing[f.name];
      }
      if (existing.logo) values.logo = existing.logo;
      const clean = save(values);
      markSeen();
      if (onSaved) onSaved(clean);
    });
    return form;
  }

  // The ordered second line declared in schema.profile.secondLine.
  function secondLine() {
    const order = schema && schema.profile && schema.profile.secondLine;
    if (!Array.isArray(order)) return '';
    const values = load();
    const parts = [];
    for (const name of order) {
      const d = decl.find(f => f.name === name);
      if (!d) continue;
      const raw = typeof values[name] === 'string' ? values[name].trim() : '';
      if (raw === '') continue;
      const text = typeof d.lineSuffix === 'string' ? raw + d.lineSuffix : raw;
      if (d.attach === true && parts.length > 0) parts[parts.length - 1] += text;
      else parts.push(text);
    }
    return parts.join(' · ');
  }

  // The one-time fresh-install setup screen.
  // `restore` (optional) adds the quiet "already have a backup" route:
  // { label, driveClientId, downloadName, backup, onRestored }.
  function renderSetupView({ onDone = null, restore = null } = {}) {
    const wrap = el('div', 'sk-profile-setup');
    wrap.appendChild(el('h1', null, 'Set Up Your Profile'));
    const intro = el('p', null,
      `Put your name on this copy of ${(schema && schema.title) || 'the app'}. You can change it any time in Profile.`);
    wrap.appendChild(intro);
    wrap.appendChild(renderProfileHeader());
    wrap.appendChild(renderProfileForm({ onSaved: onDone, onSkip: onDone }));
    if (restore) {
      const entry = renderRestoreEntry({
        ...restore,
        onRestored: async () => { markSeen(); if (restore.onRestored) await restore.onRestored(); },
      });
      if (entry) wrap.appendChild(entry);
    }
    return wrap;
  }

  const PERSON_SVG = '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true">'
    + '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8z"/></svg>';

  // The person's name: the first declared field that is not the display field.
  function personFieldDecl() { return decl.find(f => !f.display) || null; }

  function personName() {
    const f = personFieldDecl();
    return f ? (load()[f.name] || '').trim() : '';
  }

  function initialsOf(name) {
    return name.split(/\s+/).filter(Boolean).slice(0, 2)
      .map(w => w.charAt(0).toUpperCase()).join('');
  }

  // One disc and its menu in `root`, placed in `top`. The hero and the slim bar
  // each carry one; they share this code and the same callbacks.
  function mountDisc(root, top, slim, { onProfile, onSettings }) {
    const name = displayName();
    const person = personName();
    let menu = root.querySelector('.sk-disc-menu');
    if (!menu) {
      menu = el('div', 'sk-disc-menu');
      menu.hidden = true;
      root.appendChild(menu);
    }

    let btn = root.querySelector('.app-header__disc');
    if (!btn) {
      btn = el('button', 'app-header__disc');
      btn.type = 'button';
      btn.setAttribute('aria-haspopup', 'true');
      btn.setAttribute('aria-expanded', 'false');

      const onOutside = (e) => {
        if (menu.contains(e.target) || btn.contains(e.target)) return;
        closeMenu();
      };
      const onKey = (e) => { if (e.key === 'Escape') closeMenu(); };
      function closeMenu() {
        menu.hidden = true;
        btn.setAttribute('aria-expanded', 'false');
        document.removeEventListener('pointerdown', onOutside);
        document.removeEventListener('keydown', onKey);
      }
      function openMenu() {
        const disp = displayName();
        const pers = personName();
        menu.textContent = '';
        const identity = el('div', 'sk-disc-menu__identity');
        const mDisc = el('span', 'sk-disc-menu__disc');
        const mInitials = initialsOf(disp || pers);
        const mLogo = getLogo();
        if (mLogo) {
          const im = el('img', 'sk-disc__img');
          im.src = mLogo;
          im.alt = '';
          mDisc.appendChild(im);
        } else if (mInitials) mDisc.textContent = mInitials;
        else mDisc.innerHTML = PERSON_SVG;
        identity.appendChild(mDisc);
        const text = el('div');
        if (disp || pers) {
          text.appendChild(el('div', 'sk-disc-menu__person', pers || disp));
          if (disp && pers) text.appendChild(el('div', 'sk-disc-menu__display', disp));
        } else {
          text.appendChild(el('div', 'sk-disc-menu__person', 'Your profile'));
        }
        identity.appendChild(text);
        menu.appendChild(identity);

        const profileRow = el('button', 'sk-disc-menu__row', 'Profile');
        profileRow.type = 'button';
        profileRow.addEventListener('click', () => {
          closeMenu();
          if (btn._skOnProfile) btn._skOnProfile();
        });
        menu.appendChild(profileRow);
        if (btn._skOnSettings) {
          const settingsRow = el('button', 'sk-disc-menu__row', 'Settings');
          settingsRow.type = 'button';
          settingsRow.addEventListener('click', () => {
            closeMenu();
            if (btn._skOnSettings) btn._skOnSettings();
          });
          menu.appendChild(settingsRow);
        }

        menu.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
        document.addEventListener('pointerdown', onOutside);
        document.addEventListener('keydown', onKey);
      }
      btn.addEventListener('click', () => { if (menu.hidden) openMenu(); else closeMenu(); });
    }
    if (btn.parentNode !== top) top.appendChild(btn);
    if (slim) btn.tabIndex = -1;
    if (onProfile) btn._skOnProfile = onProfile;
    if (onSettings) btn._skOnSettings = onSettings;
    const ownerName = person || name;
    const logoUrl = getLogo();
    if (logoUrl) {
      btn.textContent = '';
      const im = el('img', 'sk-disc__img');
      im.src = logoUrl;
      im.alt = '';
      btn.appendChild(im);
      btn.classList.add('app-header__disc--set');
      btn.classList.remove('app-header__disc--empty');
      btn.setAttribute('aria-label', ownerName || 'Profile');
    } else if (ownerName) {
      btn.textContent = initialsOf(ownerName);
      btn.classList.add('app-header__disc--set');
      btn.classList.remove('app-header__disc--empty');
      btn.setAttribute('aria-label', ownerName);
    } else {
      btn.innerHTML = PERSON_SVG;
      btn.classList.add('app-header__disc--empty');
      btn.classList.remove('app-header__disc--set');
      btn.setAttribute('aria-label', 'Profile');
    }

  }

  // Mount the hero header: the profile disc in the top row, and the
  // greeting row (decorative disc, display name, person name).
  function mountHeader({ onProfile = null, onSettings = null } = {}) {
    lastHeaderArgs = { onProfile, onSettings };
    installFit();
    if (!logoListenerAdded && typeof window !== 'undefined') {
      logoListenerAdded = true;
      window.addEventListener('skelekit:logo', () => { if (lastHeaderArgs) mountHeader(lastHeaderArgs); });
    }
    const header = document.querySelector('.app-header');
    if (!header) return;
    const top = header.querySelector('.app-hero__top') || header;
    const name = displayName();
    const person = personName();

    mountDisc(header, top, false, { onProfile, onSettings });

    let greeting = header.querySelector('.app-hero__greeting');
    if (!greeting) {
      greeting = el('div', 'app-hero__greeting');
      header.appendChild(greeting);
    }
    let names = greeting.querySelector('.app-hero__names');
    if (!names) {
      names = el('div', 'app-hero__names');
      greeting.appendChild(names);
    }
    let line = header.querySelector('.app-header__profile');
    if (!line) line = el('span', 'app-header__profile');
    if (line.parentNode !== names) names.prepend(line);
    const strong = name || person;
    line.textContent = strong;
    line.style.display = strong ? '' : 'none';

    let small = names.querySelector('.app-hero__person');
    if (person && name) {
      if (!small) {
        small = el('div', 'app-hero__person');
        names.insertBefore(small, names.querySelector('.app-hero__subline'));
      }
      small.textContent = person;
    } else if (small) {
      small.remove();
    }

    const second = secondLine();
    let sub = names.querySelector('.app-hero__subline');
    if (second) {
      if (!sub) {
        sub = el('div', 'app-hero__subline');
        names.appendChild(sub);
      }
      sub.textContent = second;
    } else if (sub) {
      sub.remove();
    }

    greeting.style.display = (name || person || second) ? '' : 'none';
    // No identity set: the slim bar names the app instead.
    header.classList.toggle('app-header--anon', !(name || person || second));
    // The slim bar that pins under the hero: identity line (the app's own name
    // when no identity is set), the headline figure (kept current by
    // setHeroHeadline), the online dot, and its own profile disc.
    const slimParts = ensureSlimBar();
    if (slimParts) {
      const anonTitle = header.querySelector('.app-header__title');
      setSlimName(strong || (anonTitle ? anonTitle.textContent : ''));
      mountDisc(slimParts.bar, slimParts.badge, true, { onProfile, onSettings });
    }
  }

  // The designed header unit for the Profile view and the first-run setup:
  // always present, so the picture control is there even before a name is set.
  function renderProfileHeader() {
    const person = personName();
    const disp = displayName();
    const second = secondLine();
    const head = el('div', 'sk-profile-head');
    const box = el('div', 'sk-profile-picture');
    const initials = initialsOf(person || disp);
    const PENCIL_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>';

    function showError(msg) {
      let p = head.querySelector('.sk-logo-error');
      if (!p) { p = el('p', 'sk-logo-error'); head.appendChild(p); }
      p.textContent = msg;
    }
    function clearError() {
      const p = head.querySelector('.sk-logo-error');
      if (p) p.remove();
    }
    function refresh() {
      box.textContent = '';
      const disc = el('div', 'sk-profile-disc');
      const pic = getLogo();
      if (pic) {
        const im = el('img', 'sk-disc__img');
        im.src = pic;
        im.alt = '';
        disc.appendChild(im);
        disc.addEventListener('click', () => {
          const stored = getLogo();
          if (!stored) return;
          const viewer = el('div', 'sk-picture-viewer');
          const big = document.createElement('img');
          big.src = stored;
          big.alt = '';
          viewer.appendChild(big);
          viewer.addEventListener('click', () => viewer.remove());
          document.body.appendChild(viewer);
        });
      } else if (initials) disc.textContent = initials;
      else disc.innerHTML = PERSON_SVG;

      const pencil = el('button', 'sk-picture-edit');
      pencil.type = 'button';
      pencil.setAttribute('aria-label', 'Picture options');
      pencil.innerHTML = PENCIL_SVG;
      let menu = null;
      function closeMenu() { if (menu) { menu.remove(); menu = null; } }
      function clampPictureMenu(menu) {
        const r = menu.getBoundingClientRect();
        if (!r.width) return;
        const M = 8;
        let dx = 0, dy = 0;
        if (r.left < M) dx = M - r.left; else if (r.right > window.innerWidth - M) dx = (window.innerWidth - M) - r.right;
        if (r.top < M) dy = M - r.top; else if (r.bottom > window.innerHeight - M) dy = (window.innerHeight - M) - r.bottom;
        if (dx || dy) menu.style.transform = 'translate(' + dx + 'px, ' + dy + 'px)';
      }
      function afterChange() {
        refresh();
        window.dispatchEvent(new CustomEvent('skelekit:logo'));
      }
      function chooseFile() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.className = 'sk-logo-file';
        input.style.position = 'absolute';
        input.style.opacity = '0';
        input.style.width = '1px';
        input.style.height = '1px';
        input.addEventListener('change', async () => {
          const file = input.files && input.files[0];
          input.remove();
          if (!file) return;
          const url = await processLogoFile(file);
          const err = setLogo(url);
          if (err) showError(err);
          else { clearError(); afterChange(); }
        });
        box.appendChild(input);
        input.click();
      }
      pencil.addEventListener('click', () => {
        if (menu) { closeMenu(); return; }
        menu = el('div', 'sk-picture-menu');
        if (getLogo()) {
          const change = el('button', null, 'Change Picture');
          change.type = 'button';
          change.addEventListener('click', () => { closeMenu(); chooseFile(); });
          const remove = el('button', null, 'Remove Picture');
          remove.type = 'button';
          remove.addEventListener('click', () => {
            closeMenu();
            clearLogo();
            clearError();
            afterChange();
          });
          menu.append(change, remove);
        } else {
          const add = el('button', null, 'Add Picture');
          add.type = 'button';
          add.addEventListener('click', () => { closeMenu(); chooseFile(); });
          menu.appendChild(add);
        }
        box.appendChild(menu);
        clampPictureMenu(menu);
      });
      box.append(disc, pencil);
    }
    refresh();
    head.appendChild(box);
    if (person) head.appendChild(el('div', 'sk-profile-person', person));
    if (disp) head.appendChild(el('div', 'sk-profile-display', disp));
    if (second) head.appendChild(el('div', 'sk-profile-subline', second));
    return head;
  }

  // The printed letterhead: display name, person, second line, then any
  // other declared field that holds a value.
  function renderLetterhead() {
    const box = el('div', 'sk-letterhead');
    const disp = displayName();
    const person = personName();
    const second = secondLine();
    const lhLogo = getLogo();
    if (lhLogo) {
      const im = el('img', 'sk-letterhead__logo');
      im.src = lhLogo;
      im.alt = '';
      box.appendChild(im);
    }
    if (disp) box.appendChild(el('div', 'sk-letterhead__name', disp));
    if (person) box.appendChild(el('div', 'sk-letterhead__person', person));
    if (second) box.appendChild(el('div', 'sk-letterhead__line', second));
    const skip = new Set(Array.isArray(schema && schema.profile && schema.profile.secondLine)
      ? schema.profile.secondLine : []);
    const pf = personFieldDecl();
    const values = load();
    for (const f of decl) {
      if (f.display || (pf && f.name === pf.name) || skip.has(f.name) || f.settings === true) continue;
      const v = (values[f.name] || '').trim();
      if (v) box.appendChild(el('div', 'sk-letterhead__line', v));
    }
    return box;
  }

  return {
    isDeclared, load, save, displayName, seen, markSeen,
    setFieldRenderer, shouldOfferSetup, renderProfileForm, renderSetupView, mountHeader,
    renderProfileHeader, secondLine, renderLetterhead,
    getLogo, setLogo, clearLogo, processLogoFile,
  };
}
