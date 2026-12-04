# SkeleKit — Design

## Stack decisions (fixed — do not substitute)

| Layer | Choice | Why |
|---|---|---|
| Language | Plain JavaScript, ES modules | No build step; a fresh clone runs anywhere |
| Storage | IndexedDB via **Dexie** (loaded as an ES module) | Offline-first local data with a sane API |
| UI | Hand-written CSS in the kit shell; no UI framework | Modest phones; tiny payload; no toolchain |
| App form | PWA: manifest + service worker per app | Installable, offline, no app store |
| Serving | Any static file server | Judges run it from the README with one command |

## Repo layout (fixed)

```
skelekit/
├── .kiro/                  # specs, steering, hooks — NEVER gitignored
├── schemas/
│   ├── gbesebook.schema.md
│   └── classregister.schema.md
├── kit/
│   ├── schema.js           # schema format: loader + validator (hand-written, the kit's core)
│   ├── db.js               # data-layer factory: schema -> Dexie db + CRUD + computed fields
│   ├── forms.js            # form + list generator from a schema
│   ├── reports.js          # report renderer from schema report definitions
│   └── shell.css           # shared app-shell styles (touch targets, offline banner)
├── apps/
│   ├── gbesebook/          # proof app 1 — generated from schemas/gbesebook.schema.md
│   │   ├── index.html
│   │   ├── app.js          # hand-written wiring (routes, views)
│   │   ├── generated/      # GENERATED files only — never hand-edited
│   │   │   ├── db.js       # data layer instantiated for this app's schema
│   │   │   ├── forms.js    # generated forms/validators for this app
│   │   │   └── schema.js   # the app schema as a JS object (mirrors the .schema.md YAML)
│   │   ├── manifest.webmanifest
│   │   ├── sw.js           # service worker
│   │   └── CHANGELOG.md    # Reanimate appends here
│   └── classregister/      # proof app 2 — same internal layout
├── LICENSE                 # MIT
├── .gitignore              # must NOT exclude .kiro
└── README.md               # run instructions for both apps
```

Rules that follow from the layout:
- The kit in `kit/` is **app-agnostic**. It never mentions GbeseBook or ClassRegister.
- An app folder contains only: its hand-written wiring (`app.js`, `index.html`, PWA files) and its `generated/` folder.
- `apps/<app>/generated/schema.js` must always mirror the YAML block in `schemas/<app>.schema.md` exactly — same entities, fields, rules. If they disagree, the schema file wins and `generated/` is regenerated.

## The schema format

A schema file is Markdown with ONE fenced YAML block. The YAML block is the only part the kit reads.

```yaml
app: gbesebook
title: GbeseBook
version: 1
entities:
  - name: Customer
    fields:
      - { name: fullName, type: text, required: true }
      - { name: phone, type: phone }
    computed:
      - name: balance
        rule: "sum of Entry.amount where kind = credit, minus sum where kind = payment"
        from: Entry
relations:
  - { from: Entry.customer, to: Customer }
reports:
  - name: dailySummary
    title: "Daily summary"
    source: Entry
    filter: "date = today"
    totals: [amount by kind]
```

Field definition keys: `name`, `type` (text | phone | number | money | date | boolean | enum | ref), `required` (bool), `values` (for enum), `target` (for ref), `min`/`max` (for number/money), `default` (a value, or `today` for dates).

`kit/schema.js` provides:
- `parseSchema(markdownText)` → schema object; throws with a line-specific message on malformed YAML or unknown types.
- `validateSchema(schema)` → list of problems (unknown ref targets, computed fields naming unknown entities, duplicate field names). Empty list = valid.

## Data layer design (`kit/db.js`)

- `createDb(schema)` builds a Dexie database named `skelekit-<app>` with one table per entity: `++id, createdAt, updatedAt` plus an index on each `ref` and `date` field.
- Returns an object with one accessor per entity: `db.Customer.add(record)`, `.update(id, patch)`, `.remove(id)`, `.get(id)`, `.list(filter?)`.
- `add`/`update` run the schema's validation first and reject with the list of failed rules. Timestamps are set by the data layer, never by callers.
- Computed fields: `db.<Entity>.withComputed(record)` returns the record plus its computed fields, evaluated from live queries (e.g. a customer's balance is summed from Entry rows at read time). List views and reports use `withComputed`; stored rows never contain computed values.

## Form generator design (`kit/forms.js`)

- `renderForm(schema, entityName, record?)` → a `<form>` element with one labelled control per field, typed per the schema (select for enum, picker populated from the target table for ref, `inputmode="decimal"` for money/number).
- On submit: validate → `db.<Entity>.add/update` → on failure, show every failed rule beside its field; never a silent failure.
- `renderList(schema, entityName)` → newest-first list, tap to edit, delete asks for confirmation first.

## Report engine design (`kit/reports.js`)

- `renderReport(schema, reportName)` → a printable view: title, the filtered/grouped records, and totals computed through the data layer only.
- Print stylesheet hides all app chrome; only the report prints.

## App shell design

- Each app's `index.html` loads `kit/shell.css`, shows a header with the app title and a permanent **offline indicator** (green "Online" / amber "Offline — records are saved in this browser."). Navigation is hub-and-spoke: Home is the only root and the hub, every section (each entity list, the reports) is a spoke reached from Home's rows, and every section carries a "← Home" return at its top (design rule 24). There is no tab bar.
- `sw.js` caches the app shell and kit files on install; data is never cached (it lives in IndexedDB).

## The Reanimate hook (design summary — full design in `.kiro/hooks/reanimate.md`)

Trigger: a file under `schemas/` is saved. Action: Kiro regenerates the affected app's `generated/` folder (schema.js mirror, db instantiation, forms + validators) from the new schema and appends a dated entry to that app's `CHANGELOG.md` describing what changed. Hand-written files (`app.js`, `index.html`) are never touched by the hook.
