# SkeleKit

Describe your records in one Markdown file and SkeleKit raises the whole app that keeps them: forms, lists, totals that work themselves out, statements that print. Offline, no server, no build step. Change the file and a Kiro hook raises the app again in its new shape. Built for Kiroween 2026 (Skeleton Crew).

Version: v2.0 · 3 Dec 2026.

## The two proof apps

Both apps are raised from the same kit, from their own schema files, with no shared app code.

**[GbeseBook](apps/gbesebook/)** is the market trader's credit ledger. Customers, credit and payment entries; balances computed from entries and never typed; the who-owes-me view; a daily summary; and a printable customer statement.

**[ClassRegister](apps/classregister/)** is the rural teacher's register. It holds the class roster of students, daily attendance saved with an explicit Save, scores with averages and grade bands computed at read time, and a class summary.

## Screenshot

GbeseBook home screen, light theme (the other showcase images are in [`assets/`](assets/)):

![GbeseBook home screen in the light theme](assets/gbesebook-home-light.png)

## Documentation

- Specs: [`.kiro/specs/`](.kiro/specs/) (SkeleKit, GbeseBook and ClassRegister requirements, design and tasks)
- Schemas: [`schemas/gbesebook.schema.md`](schemas/gbesebook.schema.md) and [`schemas/classregister.schema.md`](schemas/classregister.schema.md)
- Steering rules: [`.kiro/steering/`](.kiro/steering/)
- Changelogs: [GbeseBook](apps/gbesebook/CHANGELOG.md) and [ClassRegister](apps/classregister/CHANGELOG.md)
- Evidence record: [`VERIFY.md`](VERIFY.md)

## Run it

From the repo root:

```bash
python3 -m http.server 8000
```

Then open:

- http://localhost:8000/ (the showcase page)
- http://localhost:8000/apps/gbesebook/
- http://localhost:8000/apps/classregister/

Any static file server works. After first load, the apps keep working without internet: the service worker serves the cached app shell and the records live in IndexedDB.

## How it works

- The schema file is the single source of truth: `schemas/*.schema.md`. Each app's schema lives in its own file under `schemas/`, and each file holds one fenced YAML block describing that app: its entities, fields, validation rules, computed fields and reports.
- `kit/` holds the app-agnostic engine: `schema.js` (loader + validator), `db.js` (data-layer factory over IndexedDB/Dexie), `forms.js` (form + list generator), `reports.js` (report engine) and `shell.css` (the shared app shell).
- Each app has hand-written wiring (`app.js`, `index.html`) plus a `generated/` folder produced from its schema.
- **Drive backup lives at the base.** The mechanism is entirely in the kit (`kit/drive.js`: Google sign-in with the drive.file scope, find-or-create by the app's backup filename, overwrite, restore through the same restore path as the file backup), so every generated app inherits it with no app-level Drive code. The only per-app inputs are configuration, declared in the app's own `config.js`: that app's OAuth client ID and its backup filename (`<App> Backup.json`). To give a new app Drive backup, register its own Google project, drop its client ID into its `config.js`, and its Settings' Backup & Restore rows go live. Each app keeps one file in the owner's own Drive, overwritten on every backup.
- Computed fields (a balance, an average, a grade band) are calculated at read time from stored records and never stored.

## Reanimate

The agent hook lives in `.kiro/hooks/` (definition `reanimate.json`, design `reanimate.md`). When a schema file is saved in the Kiro IDE, the affected app's `generated/` folder is regenerated from the new schema and a dated entry is appended to that app's `CHANGELOG.md`. Hand-written files are never touched.

## Verify it yourself

The balance invariant test (`apps/gbesebook/tests/balance-invariant.js`) performs 300 randomised operations (adds, edits, kind flips, deletes and re-saves). After every operation it asserts that every customer's computed balance equals the sum of their entries, and that no stored row ever carries a balance field. It also attacks the validation layer (a credit without an item, and zero or negative amounts, must be rejected without touching the balance).

In Node it needs an IndexedDB shim: install `fake-indexeddb` in a scratch copy (or with `node_modules` where Node can resolve it), then:

```bash
npm i -D fake-indexeddb
node apps/gbesebook/tests/balance-invariant.js
```

In a browser it runs as-is. Expected output:

```
BALANCE INVARIANT: PASS — 300 operations, 1806 assertions, 0 mismatches
```

## Folder map

```
skelekit/
├── .kiro/                      # specs, steering, hooks, never gitignored
│   └── hooks/reanimate.json    # the Reanimate hook definition
├── schemas/
│   ├── gbesebook.schema.md
│   └── classregister.schema.md
├── kit/
│   ├── schema.js               # schema loader + validator
│   ├── db.js                   # data-layer factory (Dexie/IndexedDB)
│   ├── forms.js                # form + list generator
│   ├── reports.js              # report engine
│   ├── shell.css               # shared app-shell styles
│   └── vendor/dexie.mjs        # vendored Dexie (no CDN)
├── apps/
│   ├── gbesebook/              # proof app 1: the credit ledger
│   │   ├── index.html
│   │   ├── app.js              # hand-written wiring
│   │   ├── generated/          # schema.js, db.js, forms.js (generated)
│   │   ├── manifest.webmanifest
│   │   ├── sw.js
│   │   ├── tests/balance-invariant.js
│   │   └── CHANGELOG.md
│   └── classregister/          # proof app 2: same internal layout
├── index.html                  # the showcase page
├── LICENSE                     # MIT
└── .gitignore
```

## Licence

MIT. See [LICENSE](LICENSE).
