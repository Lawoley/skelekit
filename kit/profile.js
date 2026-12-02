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
    const current = load();
    const inputs = {};
    for (const f of decl) {
      if (f.type === 'select') continue;
      const wrap = el('div', 'sk-field');
      wrap.setAttribute('data-field', f.name);
      const label = el('label', null, f.label);
      const input = document.createElement('input');
      input.type = 'text';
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
      const clean = save({ ...load(), ...entered });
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
    wrap.appendChild(intro);
    wrap.appendChild(renderProfileForm({ onSaved: onDone, onSkip: onDone }));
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

  // Mount the hero header: the profile disc in the top row, and the
  // greeting row (decorative disc, display name, person name).
  function mountHeader({ onProfile = null, onSettings = null } = {}) {
    const header = document.querySelector('.app-header');
    if (!header) return;
    const top = header.querySelector('.app-hero__top') || header;
    const name = displayName();
    const person = personName();

    let menu = header.querySelector('.sk-disc-menu');
    if (!menu) {
      menu = el('div', 'sk-disc-menu');
      menu.hidden = true;
      header.appendChild(menu);
    }

    let btn = header.querySelector('.app-header__disc');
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
        if (mInitials) mDisc.textContent = mInitials;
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
    if (onProfile) btn._skOnProfile = onProfile;
    if (onSettings) btn._skOnSettings = onSettings;
    const ownerName = person || name;
    if (ownerName) {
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

    let greeting = header.querySelector('.app-hero__greeting');
    if (!greeting) {
      greeting = el('div', 'app-hero__greeting');
      header.appendChild(greeting);
    }
    let gDisc = greeting.querySelector('.app-hero__disc');
    if (!gDisc) {
      gDisc = el('span', 'app-hero__disc');
      gDisc.setAttribute('aria-hidden', 'true');
      greeting.prepend(gDisc);
    }
    const discInitials = initialsOf(name || person);
    if (discInitials) gDisc.textContent = discInitials;
    else gDisc.innerHTML = PERSON_SVG;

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
        names.appendChild(small);
      }
      small.textContent = person;
    } else if (small) {
      small.remove();
    }

    greeting.style.display = (name || person) ? '' : 'none';
  }

  // The designed header unit for the Profile view; null when nothing is set.
  function renderProfileHeader() {
    const person = personName();
    const disp = displayName();
    if (!person && !disp) return null;
    const head = el('div', 'sk-profile-head');
    const disc = el('div', 'sk-profile-disc');
    const initials = initialsOf(person || disp);
    if (initials) disc.textContent = initials;
    else disc.innerHTML = PERSON_SVG;
    head.appendChild(disc);
    if (person) head.appendChild(el('div', 'sk-profile-person', person));
    if (disp) head.appendChild(el('div', 'sk-profile-display', disp));
    return head;
  }

  return {
    isDeclared, load, save, displayName, seen, markSeen,
    shouldOfferSetup, renderProfileForm, renderSetupView, mountHeader,
    renderProfileHeader,
  };
}
