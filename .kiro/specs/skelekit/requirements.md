# SkeleKit — Requirements

## What SkeleKit is

SkeleKit is a reusable template ("skeleton") for building **offline-first record-keeping apps** as progressive web apps (PWAs) for low-end Android phones. A builder describes an app in **one compact schema file**; the kit supplies everything else: the offline data layer, generated entry forms, validation, computed fields, and printable reports, all inside a touch-friendly app shell that works with no network.

The audience for apps built on the kit: Nigerian record-keepers who still run their work from paper notebooks — market traders with a credit book, rural school teachers with a register and score book. They cannot afford a developer, and existing apps assume connectivity they do not have.

Two proof apps are built on the kit, in two separate repo folders, to prove the skeleton is genuinely reusable:

- **GbeseBook** (`apps/gbesebook/`) — a market trader's credit ledger.
- **ClassRegister** (`apps/classregister/`) — a school teacher's attendance and scores register.

## Requirements

### R1 — Schema format
1. An app is defined by ONE schema file in `schemas/`, named `<app>.schema.md`.
2. The machine-readable source of truth inside the schema file is a single fenced YAML block. Prose around it is for humans only.
3. The schema declares: app id and title; entities; for each entity its fields (name, type, required, validation, default); references between entities; computed fields with their rules; and report definitions.
4. Supported field types: `text`, `phone`, `number`, `money`, `date`, `boolean`, `enum` (with a values list), `ref` (with a target entity).
5. No field may exist in a generated app unless it is declared in the schema. No entity may exist unless declared.

### R2 — Offline-first data layer
1. All records are stored locally in IndexedDB via Dexie. The app must be fully usable in airplane mode.
2. The data layer is generated from the schema: one Dexie table per entity, an index on every `ref` field and every `date` field.
3. Every record carries `id` (auto-increment), `createdAt` and `updatedAt` timestamps, so a future sync layer could be added without changing the record shape.
4. The data layer exposes plain functions per entity: `add`, `update`, `remove`, `get`, `list` (with simple filter), so generated forms never touch Dexie directly.
5. Computed fields are calculated by the data layer at read time from the stored records — never stored as editable values, so a computed value can never disagree with the records it is computed from.

### R3 — Form generator
1. For each entity, the kit generates an entry/edit form from the schema: correct input per field type (date picker for `date`, select for `enum`, searchable picker for `ref`, numeric keypad hint for `money`/`number`).
2. Validation rules from the schema are enforced in the form AND in the data layer (a record that fails validation cannot be saved by any path).
3. Every entity gets a list view showing its records, newest first, with tap-to-edit and delete-with-confirmation.

### R4 — Report engine
1. Reports are declared in the schema (title, source entity, filter, grouping, totals) and rendered as clean, printable HTML views.
2. A report must print legibly on a phone-connected printer or save cleanly as a page — no app chrome in the print output.
3. Every total shown in a report is computed from the same data-layer functions the lists use. No separate arithmetic in report code.

### R5 — App shell
1. Each app is an installable PWA: web app manifest, service worker caching the app shell, and an always-visible offline/online indicator.
2. Big touch targets, high contrast, works on a small low-end Android screen. No account, no sign-up, no network needed to start keeping records.
3. No build step: each app runs as plain HTML/CSS/JavaScript ES modules served by any static file server, so a fresh clone runs with one command.

### R6 — Regeneration (the Reanimate rule)
1. When a schema file changes, the affected app's data-layer module, form components and validators are regenerated from the new schema, and a changelog entry is appended to that app's `CHANGELOG.md`.
2. Hand-written app code lives in clearly separate files from generated code, so regeneration never overwrites hand polish. Generated files carry a header comment: `// GENERATED FROM <schema file> — do not edit by hand.`

## Out of scope
- User accounts, cloud sync, payments, push notifications.
- Native Android packaging. PWA install only.
- Any field, entity or feature not declared in a schema file.
