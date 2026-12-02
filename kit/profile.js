/**
 * kit/profile.js — schema-declared local profile for one app copy.
 *
 * export: createProfile(schema) → {
 *   isDeclared, load, save, displayName, seen, markSeen,
 *   shouldOfferSetup, renderProfileForm, renderSetupView, mountHeader
 * }
 *
 * The schema declares the fields (schema.profile.fields: [{ name, label,
 * display? }]); the kit owns storage, the setup screen, the profile form
 * and the header line. Values live in localStorage only.
 */

function storage() {
  try { return globalThis.localStorage || null; } catch (_) { return null; }
}

export function createProfile(schema) {
  const decl = (schema && schema.profile && Array.isArray(schema.profile.fields))
    ? schema.profile.fields : [];
  const app = (schema && schema.app) || 'app';
  const valuesKey = `skelekit-${app}-profile`;
  const seenKey = `skelekit-${app}-profile-seen`;

  function isDeclared() { return decl.length > 0; }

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
    return out;
  }

  function save(values) {
    const clean = {};
    for (const f of decl) {
      const v = values && values[f.name] != null ? String(values[f.name]).trim() : '';
      clean[f.name] = v;
    }
    try {
      const s = storage();
      if (s) s.setItem(valuesKey, JSON.stringify(clean));
    } catch (_) { /* storage full/blocked: the profile is a nicety, never a wall */ }
    return clean;
  }

  function displayField() { return decl.find(f => f.display) || null; }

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
    form.style.cssText = 'display:flex;flex-direction:column;gap:14px;';
    const current = load();
    const inputs = {};
    for (const f of decl) {
      const wrap = el('div', 'sk-field');
      wrap.setAttribute('data-field', f.name);
      wrap.style.cssText = 'display:flex;flex-direction:column;gap:4px;';
      const label = el('label', null, f.label);
      label.style.cssText = 'font-weight:600;font-size:0.95em;';
      const input = document.createElement('input');
      input.type = 'text';
      input.id = `profile-${f.name}`;
      input.name = f.name;
      input.value = current[f.name] || '';
      input.style.cssText = 'padding:10px 12px;border:1px solid #bbb;border-radius:4px;font-size:1em;width:100%;box-sizing:border-box;min-height:44px;background:#fff;color:#222;';
      label.htmlFor = input.id;
      wrap.append(label, input);
      form.appendChild(wrap);
      inputs[f.name] = input;
    }
    const btnRow = el('div');
    btnRow.style.cssText = 'display:flex;gap:10px;margin-top:4px;align-items:center;';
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
    form.appendChild(el('p', 'sk-profile-note',
      'Your book lives on this phone only. Use Backup to keep a copy.'));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const values = {};
      for (const f of decl) values[f.name] = inputs[f.name].value;
      const clean = save(values);
      markSeen();
      if (onSaved) onSaved(clean);
    });
    return form;
  }

  // The one-time fresh-install setup screen.
  function renderSetupView({ onDone = null } = {}) {
    const wrap = el('div', 'sk-profile-setup');
    wrap.appendChild(el('h1', null, 'Set Up Your Profile'));
    const intro = el('p', null,
      `Put your name on this copy of ${(schema && schema.title) || 'the app'}. You can change it any time in Profile.`);
    intro.style.color = '#585350';
    wrap.appendChild(intro);
    wrap.appendChild(renderProfileForm({ onSaved: onDone, onSkip: onDone }));
    return wrap;
  }

  // Show the display name in the app header, under the app title.
  function mountHeader() {
    const header = document.querySelector('.app-header');
    if (!header) return;
    let wrap = header.querySelector('.app-header__titles');
    if (!wrap) {
      wrap = el('div', 'app-header__titles');
      const title = header.querySelector('.app-header__title');
      if (title) {
        header.insertBefore(wrap, title);
        wrap.appendChild(title);
      } else {
        header.prepend(wrap);
      }
    }
    let line = wrap.querySelector('.app-header__profile');
    if (!line) {
      line = el('span', 'app-header__profile');
      wrap.appendChild(line);
    }
    const name = displayName();
    line.textContent = name;
    line.style.display = name ? '' : 'none';
  }

  return {
    isDeclared, load, save, displayName, seen, markSeen,
    shouldOfferSetup, renderProfileForm, renderSetupView, mountHeader,
  };
}
