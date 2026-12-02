# SkeleKit — Verification Record (T16 adversarial pass + T17 self-evaluation)

Written by the supervising reviewer from independently run checks, not from the
builder's reports. Every claim below names the check that backs it. Build date:
29 Nov 2026. Method: Kiro (CLI, Joseph's account) built every file under
supervision; the reviewer re-ran the acceptance scenarios, the attack test and
fresh-clone checks independently (Node + jsdom + fake-indexeddb harnesses).
Addendum 2 Dec 2026: the two items deferred by the 29 Nov credit stop (below)
were completed in Kiro sessions once the credits landed (50 December plan
credits + the 4,000 Kiroween bonus) and re-verified independently by the
reviewer; the sections they touch are updated in place and marked.
Second addendum, also 2 Dec 2026: a Lafiya-style hardening sweep (a 42-case
attack script plus a random-operation battery of 6,994,797 invariant checks)
found twelve defects, all at the validation boundary — the arithmetic core
held. Every defect was fixed the same day in supervised Kiro sessions
(Phase 8), each with a committed test; see "Hardening sweep — 2 Dec 2026".

Third addendum, also 2 Dec 2026: Joseph's verdict on the shipped look was
that it looked old — "like some Windows 365 program" — so Phase 10
modernized the visual identity only (CSS-led; no functional file changed).
The "Visual identity" section below now describes the new scheme; details
sit in "Phase 10 — visual modernization" after the hardening section.

Fourth addendum, also 2 Dec 2026: Joseph tried to delete a customer in
GbeseBook on the live site and couldn't — the Phase 7 guard refused from
the list, and the detail view had no delete at all. Phase 11 fixed the
delete experience in both apps (confirmed cascade from the detail view;
the guard itself unchanged); see "Phase 11 — delete experience".

## Visual identity (design record)

- **Surfaces:** crisp light grey — app background `#F4F6F8`, white cards
  `#FFFFFF`, cool-grey borders `#DFE4E9`, soft layered cool shadows.
  **Text:** deep ink `#16191D`, cool grey secondary `#57616C`.
- **Header and navigation:** a deep-ink header band (gradient `#1E242B` →
  `#14181D`, white title, 3px emerald underline; the browser theme-color
  `#171B1F` matches the band), and a floating segmented pill tab bar — a
  white pill with a soft shadow whose active view is an emerald-gradient
  pill.
- **One vivid accent:** emerald `#00A651`, kept from the original identity —
  primary buttons are now a subtle emerald gradient (`#00B95C` → `#00A651`)
  with a soft emerald shadow, focus states are soft emerald halos, and the
  accent still carries the active tab, links and the online state. Amber and
  red appear ONLY as functional semantics (offline pill, ageing badges,
  danger actions, grade bands), and those badges are now soft tinted pills;
  grade-band chips are round, soft-tinted chips.
- **Type and geometry:** system stack, 17px base, headings at 700/800 with
  tight letter-spacing, sentence-case field labels, tabular figures for
  money; cards at 14px radius, controls at 10px, pills fully rounded.
- **History:** the original identity (through Phase 9) was bone-white
  `#FAF8F3`/`#FFFDF9` with warm-grey borders, warm-tinted shadows, a flat
  light header, an edge-to-edge bottom tab bar, 16px base and small-caps
  labels. Joseph's verdict on it (2 Dec 2026) was that it looked old, like a
  desktop program. Phase 10 replaced it with the scheme above; the print
  rules and the statement's document styling were deliberately left
  byte-identical.
- **Motif:** the skeleton appears in exactly two places — a "bones" shimmer
  loading state (`.sk-skeleton`) and the regeneration moment (when an app's
  schema hash changes, the shell shows the shimmer briefly: "Rebuilt from its
  schema"). No clip-art, no skull imagery.
- **Hero surfaces:** GbeseBook's Who Owes Me (balance cards, oldest-first,
  ageing badges: ≤7 days fresh, 8–30 amber, >30 red) and its printable customer
  statement (`.report.statement` — letterhead, ruled table, double-ruled totals);
  ClassRegister's class summary (grade-band chips A–F).

## Headline claim 1 — a GbeseBook balance can never disagree with its entries

- `apps/gbesebook/tests/balance-invariant.js`: 300 seeded random operations
  (adds, amount edits, kind flips, deletes, customer re-saves), balance asserted
  after EVERY operation for EVERY customer — **PASS, 1,806 assertions,
  0 mismatches** (run by the builder and re-run independently by the reviewer,
  including once from a fresh clone).
- Acceptance arithmetic re-run independently: ₦5,000 credit − ₦2,000 payment =
  ₦3,000 in the customers view, the statement and the defaulter card; delete the
  payment → ₦5,000 everywhere, no manual adjustment (jsdom DOM check, 9/9).
- Entry reassignment attack: moving an entry to another customer moves the
  balance with it (A=0, B=₦4,000). Large amounts stay exact (₦250,000,000 − ₦1
  = ₦249,999,999). Stored customer rows never contain a `balance` key. (That
  sentence was true of every app-driven write but violable at the data-layer
  API until the 2 Dec 2026 hardening sweep: a caller could pass a `balance`
  key to add/update and have it stored — sweep cases 3 and 15. F1 now rejects
  computed keys at the data layer, so the sentence holds by enforcement; see
  "Hardening sweep" below.)
- Validation attacks: credit without an item, amount 0, and negative amounts are
  all rejected by the data layer (the conditional-required rule from the schema
  is enforced in `kit/db.js`, not only in the form).
- **FINDING (recorded 29 Nov, claim intact; FIXED 2 Dec 2026):** deleting a
  record that others reference was not guarded — deleting a customer orphaned
  their entries (they remained in entry lists and daily totals, attached to
  nobody). Per-customer balances still always equalled their entries, so the
  headline claim held; the hole was data hygiene. The designed fix is now
  applied: `kit/db.js` `remove()` runs a schema-driven referential-integrity
  guard — for every entity in the schema, every `ref` field targeting the
  entity being deleted from is counted against the record's id, and if any
  referencing rows exist the delete is refused with a rejection naming the
  referencing entity, field and count (no app, entity or field names are
  hard-coded). Evidence: `apps/gbesebook/tests/delete-guard.js` — **13 passed,
  0 failed**, covering both apps' generated data layers: a GbeseBook customer
  with entries cannot be deleted (row and entries untouched; deletable once
  the entries are gone), an unreferenced customer deletes fine, a
  ClassRegister pupil with Attendance or Score rows and a Subject referenced
  by a Score are likewise protected, and an unreferenced pupil deletes fine.
  The balance invariant was re-run against the guarded code: **PASS — 300
  operations, 1,806 assertions, 0 mismatches** (builder run and independent
  reviewer re-run agree).

## Headline claim 2 — Reanimate regenerates the right app, and only that app

- Hook definition ships in the repo: `.kiro/hooks/reanimate.json` (trigger:
  fileEdited on `schemas/*.schema.md`; action: askAgent with the regeneration
  prompt) + design in `.kiro/hooks/reanimate.md`.
- Live test, both directions (29 Nov): added `nickname` to Customer in
  `schemas/gbesebook.schema.md` → regeneration mirrored the field into
  `apps/gbesebook/generated/schema.js` and appended a dated CHANGELOG entry
  ("Regenerated by the Reanimate hook."); removed the field → regenerated back.
  After the round trip, `git diff` on `generated/` and `schemas/` was **empty**
  (byte-identical), and `apps/classregister/` was never touched (git-verified).
- **Mechanism, stated honestly:** in the Kiro IDE the hook fires automatically
  on schema save. This build ran on the Kiro CLI, which has no file-watch
  trigger in non-interactive mode — so after each save, the hook's exact
  askAgent prompt was executed in a Kiro CLI session. Same instruction, same
  agent, same result; the automatic save-trigger itself is an IDE behaviour and
  is claimed only as such.
- Reverse-direction attack — **run 2 Dec 2026** (deferred on 29 Nov by the
  credit limit below): added a temporary `guardianPhone` (phone) field to
  Pupil in `schemas/classregister.schema.md` and executed the hook's exact
  askAgent prompt in a Kiro CLI session. The field mirrored into
  `apps/classregister/generated/schema.js`, `apps/classregister/CHANGELOG.md`
  gained a dated entry (2026-12-02) ending "Regenerated by the Reanimate
  hook.", and `apps/gbesebook/` was completely untouched (git status compared
  before and after: the only new changes were the ClassRegister schema,
  generated mirror and changelog). The field was then removed and the prompt
  executed again: after the round trip, `git diff` on `schemas/` and both
  apps' `generated/` folders is **empty** (byte-identical), with both dated
  changelog entries remaining as the record. Isolation is now git-verified in
  both directions.

## Headline claim 3 — both apps work fully offline

- Code audit: the only `fetch(` in the codebase is inside the two service
  workers' fetch handlers (network-first with cache fallback since the
  2 Dec 2026 hardening sweep — see below). No app or kit code makes a network
  call; Dexie is vendored at `kit/vendor/dexie.mjs`; no CDN references anywhere.
- Fresh-clone run-through: cloned the committed repo, served it with
  `python3 -m http.server`, every key URL returned 200, and **all 28
  service-worker cache entries (14 per app) resolve to real files** — a SW
  install cannot fail on a missing asset. `.kiro` is present in the clone and
  `git check-ignore` confirms it is not ignored.
- Data-layer and DOM acceptance for both apps ran against IndexedDB with the
  network never involved (ClassRegister: averages 70→A, correction 60→B,
  attendance %, score 101 and negative scores refused, re-marking attendance
  never duplicates a row — 10/10 reviewer checks, 25/25 builder jsdom checks).
  Update (Phase 9, 2 Dec 2026): the no-duplicate property is now enforced at
  the data layer too, not only by the register view's flow. Attendance
  declares `unique: [[pupil, date]]` in its schema, and `kit/db.js` enforces
  declared unique field sets on add and update for any entity — the
  mechanism is generic, driven entirely by the schema. Evidence and history:
  the case-16 entry in "Hardening sweep" below (§11 of
  validation-boundaries.js: the manufactured present/absent conflict now
  reads attendancePercent 100, not 50).
- Limit of the evidence: no real-browser airplane-mode toggle was available to
  this reviewer (headless DOM + static audit only). The claim rests on the
  audit, the cache-list completeness and the SW design (shell cached, data only
  in IndexedDB).

## Schema-first integrity

- Broken-schema attacks: an unknown field type and a `ref` to a nonexistent
  entity are both caught with specific messages by `kit/schema.js`.
- Generated mirrors: `generated/schema.js` for both apps verified byte-equal to
  the parsed schema YAML (builder mirror check + the Reanimate round trip).

## Credit stop (why two items were deferred) — CLOSED 2 Dec 2026

On 29 Nov, during Phase 6, the Kiro account returned "You've reached your
monthly usage limit" — the free-tier credits (50 base, plus Session 1's earlier
use) were consumed by the day's supervised build sessions. Work stopped
cleanly: the working tree was verified untouched by the failed session
(`git status` clean, HEAD = Phase 5 commit). Deferred to the next credit
window (the 1 Dec reset and/or the awaited 4,000-credit code), both well
before the 4 Dec deadline:

1. The referential-integrity guard in `kit/db.js` (finding above).
2. The reverse-direction Reanimate attack (ClassRegister schema edit).

Neither blocked the entry's completeness: both apps were built, verified and
committed; these were a hardening fix and an extra attack, recorded here so
the submission text never claimed them as done before they were.

**Closure (2 Dec 2026):** the 4,000-credit Kiroween grant was redeemed on top
of the December plan credits (4,050 available, 0 used at check time), and both
items were completed the same day in supervised Kiro CLI sessions and
independently re-verified by the reviewer: the guard is implemented and
covered by `apps/gbesebook/tests/delete-guard.js` (13/13, with the balance
invariant still passing at 1,806 assertions, 0 mismatches), and the
reverse-direction Reanimate attack passed with a byte-identical round trip
and git-verified isolation. Nothing in this record remains deferred.

## Hardening sweep — 2 Dec 2026 (Phase 8)

Ordered by Joseph on the Lafiya lesson: a build that looks ready can still
fail under real use, so attack it first. Method: a 42-case attack script
(silent-miss inputs at every boundary, plus report and grade arithmetic) and
a seeded random-operation battery against the data layer. Battery result:
**6,994,797 invariant checks, 0 failures** (GbeseBook leg: 4,000 operations
attempted, 3,283,787 checks), re-run after the fixes with the identical
result. The arithmetic core held under random valid operations; every defect
found lives at the validation boundary. All fixes were made in supervised
Kiro CLI sessions and are covered by the committed test
`apps/gbesebook/tests/validation-boundaries.js` — 39 checks: **10 passed /
29 failed before the fixes, 39/39 after**. The pre-existing suites were
re-run on the fixed tree: balance invariant **PASS (300 operations, 1,806
assertions, 0 mismatches)**, delete guard **13/13**. The attack script was
also re-run against the fixed code; every defect case now matches its
"should", case 8 and the previously held cases are unchanged.

### Data layer — kit/db.js

- **F1 (cases 2, 3, 15):** add()/update() stored undeclared fields and even
  computed fields — a caller could write a `balance` key into a stored row.
  validateRecord now enforces key discipline: any payload key that is not a
  declared field is rejected (the layer-managed keys `id`, `createdAt`,
  `updatedAt` are exempt); a computed key is rejected with `"<key>" is a
  computed field and cannot be stored`, any other with `"<key>" is not a
  declared field`. Test: validation-boundaries §3.
- **F2 (cases 4, 14):** ref targets were never existence-checked — an entry
  for customer 99999 was stored, and an update could re-point an entry at a
  customer that does not exist. The Session-1 design promised this check; it
  was never actually enforced. add()/update() now run an async ref-existence
  stage (`checkRefsExist`) and reject with `"<field>" references <Target>
  <id>, which does not exist`. Test: §4.
- **F3 (cases 5, 6, 7):** money/number fields accepted `Infinity`, `true`
  and the string `"5000"` (stored verbatim). They now require a real finite
  number (`typeof 'number'` and `Number.isFinite`); anything else rejects
  with `"<name>" must be a number`. Case 8 (`amount: 10.5`) stays ACCEPTED —
  the schemas set no integer rule and none was invented. Test: §5.
- **F4 (case 9):** a whitespace-only string satisfied a required text field.
  Whitespace-only strings now count as empty in validateRecord and in the
  conditional-required evaluator. Test: §6.
- **F5 (case 12):** date fields accepted a bare number (`20260101`, stored
  verbatim) and any string the Date parser could make sense of. Date fields
  now accept only `YYYY-MM-DD` strings that are real calendar dates.
  Test: §7.
- **F6 (case 13):** update() on a nonexistent id resolved silently, telling
  the caller success while changing nothing. It now rejects with
  `Cannot update <Entity> <id>: no such record exists.` Test: §8.

### Schema layer — kit/schema.js

- **F7 (case 34):** duplicate entity names passed validation silently (the
  second would overwrite the first in createDb's accessor map). Now reported:
  `duplicate entity name "<name>"`. Test: §9.
- **F8 (cases 37, 38):** unknown keys passed silently — a `requried` typo on
  a field lost its required rule with no signal, and an entity key typo
  (`feilds`) was only caught indirectly. validateSchema now reports unknown
  field keys (allowed: name, type, required, values, target, min, max,
  default) and unknown entity keys (allowed: name, title, fields, computed,
  validation), naming the offending key. Both real schemas still validate
  with zero problems (positive control in §9).
- **F9 (case 39):** a missing app name passed; createDb then named the
  database `skelekit-undefined`. Now reported: `schema is missing an "app"
  name`. Test: §9.
- **F10 (case 40):** two fenced YAML blocks in one file — the first won
  silently, though the spec says exactly one. parseSchema now throws a
  specific error when more than one block exists. Test: §9.

### Reports — kit/reports.js

- **F12 (case 29):** defaulter ageing was wrong. A customer whose 60-day-old
  credit was fully repaid and whose live debt was 1 day old was reported as
  owing for 60 days, because owingSince was simply the earliest credit date.
  The schema defines it as days since the oldest **unpaid** credit entry.
  computeOwingEnrichment now replays each debtor's entries in date order
  (ties by id), FIFO: payments consume the oldest credit lots first, and
  owingSince is the date of the oldest lot with anything remaining. Tests
  (§2): repaid-old + fresh debt → daysOwing 1; partly repaid old credit →
  still ages from day 60; a payment spanning two credits consumes the older
  one first.

### Case 26 — subjectAverage: a semantics verdict, with a small code guard

The rule reads "mean of Score.score for this pupil in one chosen subject".
That makes subjectAverage a **parameter-dependent** computed field: its value
exists only relative to a chosen subject. `withComputed(record)` takes no
parameters, so no correct value exists at that API — yet the evaluator's
generic mean pattern silently returned the pupil's overall mean (50, for
Maths 100 / English 0) under the subjectAverage name. Nothing in either app
displays the field (the report engine already skipped 'chosen' rules when
building columns; the pupil view shows averageScore). Verdict: the case
exposed a semantics trap, not a wrong number in any used path. Precise
semantics, stated for the record: **subjectAverage(pupil, subject) = the mean
of that pupil's Score.score rows in that one subject; it is undefined until a
subject is chosen.** Code guard added in evalComputed: a rule mentioning
"chosen" returns undefined instead of a plausible-looking wrong number — the
same convention kit/reports.js already used. Test: §10 (averageScore 50,
subjectAverage undefined).

### Case 16 — attendance duplicates: FIXED at the data layer (Phase 9, 2 Dec 2026)

In Phase 8 this was scoped, not fixed: the data layer allowed two Attendance
rows for the same pupil+date (attendancePercent then read 50 for one day),
and the one-mark-per-day property lived only in the register view's flow.
Joseph ordered the limit itself fixed, so Phase 9 closed it where it belongs.
The schema format gained an optional entity-level `unique` key — a list of
field-name lists. ClassRegister's Attendance declares `unique: [[pupil,
date]]`; Score deliberately declares none (multiple Score rows per
pupil+subject are legitimate: CA1, CA2, Exam), and GbeseBook declares none.
`kit/schema.js` validates the declaration (`unique` is an allowed entity key;
each entry must be a non-empty list naming declared fields of that entity,
anything else is a problem naming the entity and the bad entry).
`kit/db.js` enforces every declared set generically — no entity or field
names hard-coded: add() rejects when an existing row matches the candidate
on every field of a set, and update() rejects when the merged row would
match a *different* row (a row updating its own other fields, e.g. status,
still succeeds), with a message naming the entity and the fields. The schema
change was reanimated: ClassRegister's generated mirror was regenerated by
executing the Reanimate hook's exact prompt in a Kiro session, the dated
CHANGELOG entry was appended, the mirror deep-equals the parsed schema, and
apps/gbesebook/ is git-verified untouched. Evidence:
`validation-boundaries.js` §11 — before the fix, 10 of the 14 new checks
failed (a duplicate day could be stored and Petra's attendancePercent read
50, the manufactured conflict); after, **53/53** overall, the duplicate add
and the colliding update are rejected, exactly one row exists for the day,
and attendancePercent reads 100. Delete guard (13/13) and the balance
invariant (1,806 assertions) re-run clean on the final tree.

### Case 28 — dailySummary "₦∞": contamination, not a date bug (F13)

In the sweep's shared database, dailySummary printed credit "₦∞" because the
Infinity entry stored by case 5 poisoned the totals. Re-run in isolation
(clean database; credit ₦5,000 and payment ₦2,000 today, a credit yesterday):
dailySummary returns exactly today's 2 rows and totals ₦5,000 / ₦2,000 / 2
entries — the date filtering was never broken. F3 makes the poisoning input
impossible. In the post-fix attack re-run, the shared-database totals are
₦5,410.50 credit / ₦2,000 payment over the 4 legitimate same-day entries the
script itself created — no infinity, yesterday's entries excluded.
Test: §1.

### Service workers — the stale-shell fix

Both workers were cache-first under a fixed `v1` cache name: a fix deployed
to app.js alone would never reach an installed user (the Lafiya failure).
Both are now **network-first** for shell GETs with the cache as the offline
fallback, cache names bumped to `v2` (the activate handler deletes the old
caches), and each app shows a visible build label — a footer at boot driven
by a single `BUILD` constant per app (`'Build 8 · 2 Dec 2026'`). Offline
behaviour is unchanged: with the network down, the cached shell serves and
records stay in IndexedDB.

### Claims reconciled

- "Stored customer rows never contain a `balance` key" (claim 1) and
  "computed fields are never stored" (README, showcase): **falsified at the
  data-layer API level** by cases 3/15 (true for every app-driven write).
  After F1 both hold by enforcement; claim 1's text above carries the note.
- Claim 3's "cache-first handlers" phrase: corrected to network-first.
- Claim 3's "re-marking attendance never duplicates a row": scoped to the
  register-view flow in Phase 8 (case 16), then restored to the enforced
  form in Phase 9 when the data layer gained schema-declared uniqueness —
  the guarantee now holds at both layers.
- "Both apps work fully offline": stands — network-first falls back to the
  cached shell offline, and no data path touches the network.
- Generated mirrors byte-equal to the parsed schemas (cases 41/42): held
  before and after; the fixes touched no generated file.
- Grade-band boundaries and average arithmetic (cases 17–25, 27) and entry
  reassignment (case 30): held before and after, unchanged.

Criterion scores are **not** re-stated: the evidence for Technological
Implementation is stronger (the validation boundary now enforces what the
design always claimed), but its recorded dock — the hook's IDE-fired save
trigger — is unaffected, and no other criterion's evidence moved.

## Phase 10 — visual modernization, 2 Dec 2026

Joseph looked at the live site and his verdict was: "The site looks old,
like some Windows 365 program. Modernize." This phase is design only.

- **What changed:** `kit/shell.css` was restyled in place (new token values,
  a deep-ink gradient header band, the bottom tab bar became a floating
  segmented pill control, gradient primary buttons with soft shadows,
  emerald-halo focus states, sentence-case labels, soft tinted pill badges,
  round grade-band chips, clean balance cards), and the showcase
  `index.html` got a modern hero (deep-ink gradient band, 3.4rem wordmark,
  emerald fact pills, tinted app-card icon tiles, stronger hover lift). The
  only other edits: the `BUILD` constant in both `app.js` files ('Build 10 ·
  2 Dec 2026') and the `theme-color` metas (`#171B1F`, matching the header
  band). Emerald `#00A651` is unchanged — it is the brand colour; its
  presentation was modernized, not replaced.
- **What did not change:** every selector and class name in `shell.css`
  (audited by diffing the selector lists before and after — the only
  additions are two `:focus-visible` rules reusing existing classes), the
  `@media print` block (byte-identical before and after, so the GbeseBook
  statement prints exactly as before), the effect of the
  `.report.statement` rules, and every functional file: `kit/db.js`,
  `kit/schema.js`, `kit/reports.js` logic and all generated files are
  untouched. The full diff names only `kit/shell.css`, `index.html`, the
  two `app.js` BUILD lines, the two app `index.html` theme-color lines,
  and this record.
- **Re-verification on the final tree:** validation-boundaries **53 passed,
  0 failed**; delete-guard **13 passed, 0 failed**; balance invariant
  **PASS — 300 operations, 1,806 assertions, 0 mismatches** (scratch copy
  with fake-indexeddb, the same method as Phases 8/9). Both apps booted
  under jsdom with no JS errors and rendered the 'Build 10 · 2 Dec 2026'
  footer; all 28 service-worker shell entries (14 per app) still resolve to
  real files.

Criterion scores are **not** re-stated for this phase either: it moves the
Design evidence (a modern, coherent identity replacing the dated one), but
the recorded dock — never rendered on a real device for this review —
stands until Joseph's demo recording exercises it on his own machine.

## Phase 11 — delete experience, 2 Dec 2026

Joseph's report: he tried to delete a customer in GbeseBook on the live
site and couldn't. Reproduced under jsdom before any fix: the customer
detail view offered Add entry / Statement / Edit customer and per-entry
Delete buttons, but no way to delete the customer; the Customers list's
per-row Delete hit the Phase 7 referential-integrity guard and surfaced
`Delete failed: Cannot delete Customer 1: it is referenced by 3 Entry
record(s) via the field 'customer'. Delete those records first.` — the
only working delete was for a customer with no entries at all. The guard
is a safety law and was NOT weakened; the experience around it was the
defect. ClassRegister's pupil detail view had the same trap (Edit pupil
only; the guard blocks a referenced pupil the same way).

- **Fix (both apps, detail view):** a danger-styled (`btn btn-danger`)
  "Delete customer" / "Delete pupil" button beside the other detail-view
  actions. With no dependent records it asks the plain confirm
  (`Delete "<name>"? This cannot be undone.`). With dependents, the
  confirm names them — GbeseBook: `Adaeze has 3 entries. Deleting this
  customer will also delete all 3 entries. This cannot be undone.`;
  ClassRegister names both counts (`Ngozi has 2 attendance records and
  1 score. …`). Only on an explicit yes does the app delete the dependent
  rows first and then the record, and navigate back to the list; declining
  changes nothing, and any unexpected error surfaces via `alert(...)`,
  never silently. The cascade is an explicit, user-confirmed app action;
  a bare `remove()` at the data layer is still refused by the guard.
- **Evidence:** two new committed jsdom acceptance suites drive the real
  UIs — `apps/gbesebook/tests/delete-cascade.js` and
  `apps/classregister/tests/delete-cascade.js`, **13 passed, 0 failed**
  each: danger-styled button present in the detail view; plain confirm
  and clean delete for a record with no dependents; count-naming cascade
  confirm; decline leaves record and dependents untouched; accept removes
  dependents and record, the list no longer shows them, and unrelated
  records (including a computed balance) are untouched. Re-run on the
  final tree: validation-boundaries **53/53**, delete-guard **13/13**
  (the guard claim unchanged), balance invariant **PASS — 300 operations,
  1,806 assertions, 0 mismatches**. The original reproduction re-run
  after the fix shows "Delete customer" present in the detail view and
  the list-row bare delete still refused by the guard, as designed.
- **Also in this phase:** the `BUILD` constant in both `app.js` files
  ('Build 11 · 2 Dec 2026'). No kit or generated file changed.

## Phase 13 — human form labels, 2 Dec 2026

Joseph's report, using GbeseBook's Add Customer form himself: the labels
read `fullName*` and `notes?` — raw camelCase schema field names with a
bare asterisk. Unprofessional. Audit found the leak was kit-wide and not
only in forms: every label derived from a field name was the raw name —
form labels, enum select placeholders (`— select kind —`), report table
column headings (`lastActivity`, `attendancePercent`, …), report totals
built from computed names (`Adaeze Obi lastActivity`), the kit list
renderer’s field lines, and validation messages quoted on the form
(`"fullName" is required`).

- **Fix (kit level, both apps inherit; display only — stored field
  names, schema files and the data layer unchanged):** a `humanLabel()`
  helper in `kit/forms.js` and `kit/reports.js` converts a field name to
  Title Case words (camelCase split, first letter of each word
  capitalised): `fullName` → "Full Name", `admissionNo` → "Admission
  No", `gradeBand` → "Grade Band". Form labels show the human name;
  required fields carry ` *` after the words; optional fields show a
  muted `(optional)` instead of the old bare name. Enum placeholders use
  the human name (`— select Kind —`); ref placeholders already used the
  target entity’s title and are unchanged. Report column headings and
  computed footer labels use the human form (the columns’ `field:` data
  keys are untouched). Validation messages displayed on the form swap
  quoted raw names for human labels at the display point only
  (`"Full Name" is required`); `kit/db.js` message strings are
  unchanged. Enum *values* shown as report totals (`credit`, `payment`,
  `present`, `male`) are values, not field names, and are unchanged —
  the committed suite asserts them. No regeneration was needed: the
  generated files hold no label code (they wrap the kit), so no schema
  or mirror changed; both apps’ CHANGELOGs record the fix.
- **Evidence:** a jsdom smoke driving the real kit engines (the exact
  render path both apps use) across every form and report in both apps —
  **1,187 assertions, 0 failed**: every form label matched its expected
  Title Case string exactly (e.g. Customer form: "Full Name *",
  "Phone (optional)", "Notes (optional)"); every report column and
  rendered `<th>` matched; no label contains a raw field name, a
  camelCase join, or a trailing `?`; an empty-submit shows the field
  error `"Full Name" is required`. Re-run on the final tree:
  validation-boundaries **53/53**, delete-guard **13/13**,
  delete-cascade **13/13 ×2**, balance invariant **PASS — 300
  operations, 1,806 assertions, 0 mismatches**. One honest limit: a
  full-app jsdom boot harness used for this check hangs before the
  footer renders — identically on the unmodified Phase 12 tree — so
  boot evidence here is the engine-level smoke above plus the live
  served-file check, not a full boot.
- **Also in this phase:** the `BUILD` constant in both `app.js` files
  ('Build 12 · 2 Dec 2026').

## Phase 14 — required/optional correction, 2 Dec 2026

Joseph's decision, made while using the apps himself: "Make things that aren't optional not optional. Not need to put (optional) there. Notes is understandable, use your initiative for the rest." He then went further: drop the asterisk too. All form labels are plain Title Case names with no markers at all; required-ness is communicated only by the refusal behaviour and its message.

- **Schema changes (source of truth, then Reanimate regeneration):** GbeseBook Customer `phone`: optional → required (a credit book cannot chase a debt without a contact). ClassRegister Pupil `gender`: optional → required (basic register data a teacher always has). Left optional: GbeseBook Customer `notes` (remarks — Joseph named this one himself), GbeseBook Entry `item` (a payment has no item; the conditional rule already requires it for credits), ClassRegister Pupil `admissionNo` (not always issued or known at enrolment).
- **Regeneration:** both apps regenerated through the Reanimate hook path. `generated/schema.js` deep-equals the parsed edited schema for both apps (verified programmatically). `generated/db.js` and `generated/forms.js` read the schema, so the new rules are enforced in the data layer and the forms with no per-field code change. Both app CHANGELOGs carry the dated Phase 14 entry ending "Regenerated by the Reanimate hook."
- **Labels (kit/forms.js):** the ` *` required suffix and the muted `(optional)` span are both deleted. Every form label is now exactly the plain Title Case name ("Phone", "Notes", "Admission No"). Report headings (kit/reports.js) never carried markers and are unchanged.
- **Refusal behaviour:** the mechanism is unchanged; it is now exercised by the two new rules. Adding a customer with no phone is refused with `"phone" is required` at the data layer, shown on the form as `"Phone" is required` (the Phase 13 display swap); a pupil with no gender likewise.
- **Tests:** validation-boundaries **55 passed, 0 failed** — 53 before, plus two new Phase 14 cases asserting exactly those two refusals. Every other change in that suite is a fixture completion so pre-existing cases keep testing what they tested: a phone added to 8 Customer adds (Daily Dana, Fifo Fred, Partial Pam, Span Sam, Extra, Comp, Keeper, and the F4 whitespace case) and a gender added to 7 Pupil adds (Extra Pupil, somePupil, the F4 whitespace case, Subject Pupil, Unique Uma, Unique Uche, Percent Petra). Fixture completions also in delete-guard (2 customers, 3 pupils) and both delete-cascade suites (3 customers, 3 pupils); tallies unchanged: delete-guard 13/13, delete-cascade 13/13 ×2, balance invariant PASS (300 operations, 1,806 assertions, 0 mismatches). Label smoke re-run against the real kit form engine: 72 assertions, 0 failed — every form label in both apps equals its plain Title Case name; no label carries `*` or `(optional)`; enum placeholders marker-free.
- **Build label:** Build 13 · 2 Dec 2026 in both apps.

## Phase 15 — batch entries with quantity and unit price, 2 Dec 2026

Joseph's combined requirement, in his words: "Should be addressed together. I should be able to make all entries at once." It ties together his two complaints from using GbeseBook himself: a customer who bought several things (different types, quantities that matter) forced several separate entries, and recording one visit meant typing a credit entry and then a separate payment entry — "Why do I gotta type in two entries too. One for credit and another for payment. It's stressful."

- **Schema (GbeseBook only):** Entry gained two optional fields after `item`: `quantity` (number) and `unitPrice` (money). Edited in `schemas/gbesebook.schema.md`, regenerated through the Reanimate hook path; the generated mirror deep-equals the parsed schema (verified programmatically) and the app CHANGELOG carries the dated entry ending "Regenerated by the Reanimate hook." ClassRegister's schema is untouched. `amount` stays a stored field and the balance rule is unchanged — a balance is still the sum of stored amounts; for entries created with quantity + unit price, the form derives the amount (quantity × unit price) at save time so it is never typed.
- **Batch flow (the centrepiece):** the customer page gains a primary "Add Entries" action; the single "Add entry" form remains, demoted to a plain button. One form headed "Add Entries — \<name\>": dynamic item rows (Item, Quantity, Unit Price, a live line total per row, per-row Remove, "Add Another Item"), one Date for the whole batch pre-filled with today, an optional Paid Now field, and a live summary — Total for goods, Paid Now, Added to What's Owed (goods − paid). Saving writes one credit Entry per completed row (amount = quantity × unitPrice, the batch date) plus one payment Entry when Paid Now > 0, then returns to the customer's page with the updated balance. Validation is all-or-nothing and plain-spoken, in the app's existing error box: a row with anything filled must be complete (item named; Quantity a whole number above 0; Unit Price a number, 0 or more; the row's total at least ₦1), completely empty rows are ignored, a bad Paid Now is named, and saving with no completed row and no payment is refused. Nothing is written until everything passes.
- **Single entry form:** for credits it now also shows Quantity and Unit Price; while both are filled, Amount fills itself (quantity × unit price) and follows changes; with either empty, Amount is typed as before. Editing an entry that carries quantity/unitPrice shows them and keeps the derivation. Payments hide Item, Quantity and Unit Price (Item was already payment-hidden).
- **Display:** an entry with quantity/unitPrice reads "3 × Bags of Rice @ ₦50,000" — the item text exactly as the user typed it — alongside its amount, in the customer's entry list and in the Entries view. On the customer statement the same merged text replaces the Item cell and the separate Quantity and Unit Price columns are dropped (statement only). Entries without quantity/unitPrice display exactly as before.
- **One regression found by the suites and fixed at the cause:** the schema change initially failed two validation-boundaries cases — F13 dailySummary footer totals read ₦0/₦0 instead of credit ₦5,000 / payment ₦2,000. Cause: `kit/reports.js` chose the money field for report footer totals as the FIRST money field on the entity; with `unitPrice` now sitting before `amount` in the Entry field order, the totals summed unit prices (absent on plain entries, hence ₦0). The live daily summary had the same bug. Fixed in the kit: the totals field is the money field named `amount` when one exists, otherwise the first money field — a unit price is a component of an amount, never the total itself. No test fixtures or expectations were changed; the suite was right.
- **Tests:** new committed suite `apps/gbesebook/tests/batch-flow.js` boots the real `app.js` in jsdom over fake-indexeddb and drives the UI with clicks and typing — **33 assertions, 0 failed**: a two-row batch (3 × Bags of Rice @ ₦50,000; 2 × Cartons of Oil @ ₦30,000) plus an empty third row plus ₦60,000 Paid Now saves as exactly three entries (credits ₦150,000 and ₦60,000 with quantity/unitPrice stored, one ₦60,000 payment with neither), the detail page and the computed balance net to ₦150,000, and the detail list shows "3 × Bags of Rice @ ₦50,000"; an item-only row is refused with a "Row 1" message and writes nothing; an empty save is refused; the single form derives ₦1,000 from 4 × 250, follows to ₦1,250 at 5 × 250, derives nothing from quantity alone, and hides Item/Quantity/Unit Price for payments. Re-run on the final tree: validation-boundaries **55/55**, delete-guard **13/13**, delete-cascade **13/13 ×2**, balance invariant **PASS** (300 operations, 1,806 assertions, 0 mismatches).
- **Build label:** Build 14 · 2 Dec 2026 in both apps.

## Phase 16 — the batch form becomes an invoice, 2 Dec 2026

Joseph's verdict on Build 14's Add Entries form, from using it himself: "You acting like you've never seen how an order invoice works." He was right about the shape: each item row rendered as a big bordered card with stacked full-width labelled fields (Item, then Quantity + Unit Price, 44px inputs, card padding), so a five-item purchase read as filling in five small forms. An invoice is one compact table of lines. Presentation only — the Phase 15 logic (dynamic rows, quantity × unit price derivation, Paid Now, all-or-nothing validation, one save) is unchanged and its validation messages are byte-identical.

- **Layout (GbeseBook `makeBatchEntryForm` only):** column headers appear ONCE at the top — Item | Qty | Price | Amount — in small muted capitals. Each item is now ONE tight line: a wide Item input (flex), a 52px Quantity input, a 76px Unit Price input, the line Amount as plain right-aligned text (76px, still updating live), and a small ✕ (28px) that removes the line. Inputs are compact (36px high), rows carry no card, no border box and no per-row labels — at most a hairline underneath. "+ Add Item" adds another line directly under the last, so the whole purchase stays visible together like lines on an invoice. The Date sits at the top beside the heading (one date for the invoice, pre-filled with today). The foot reads as an invoice foot: Total for goods, the Paid Now input as a foot row, and Added to What's Owed in bold.
- **Phone fit (verified by code arithmetic — jsdom does no layout):** at a 360px viewport the view leaves 328px, the form's tightened side padding (10px) leaves 306px; the fixed columns (52 + 76 + 76 + 28) plus four 5px gaps take 252px, and Item — the only flexible cell, `min-width: 0` against `flex: 0 0` siblings — takes the remaining ~54px and absorbs any further squeeze, so horizontal scrolling cannot occur at any width. On a 390–412px phone Item gets ~84–106px.
- **Tests:** `batch-flow.js` updated only where the reshape forced it — the rows holder is now found by its `.sk-batch-rows` class instead of child position, and the add-row button by its new text "+ Add Item"; no assertion added or removed, and the suite passes on the final tree at **33 assertions, 0 failed** (same behaviours: multi-row batch with derived amounts and part-payment netting, row-named refusal writing nothing, empty-save refusal, single-form derivation). Re-run on the final tree: validation-boundaries **55/55**, delete-guard **13/13**, delete-cascade **13/13 ×2**, balance invariant **PASS** (300 operations, 1,806 assertions, 0 mismatches).
- **Build label:** Build 15 · 2 Dec 2026 in both apps.

## Phase 17 — sorting, search and sort switches everywhere, 2 Dec 2026

Joseph, using the apps himself: "Customer entry should be sorted in some order. Same with other entries. Adding up customers now and it's stacked based on recency. So if I got 2000 customers I gotta keep checking one by one? There should even be a search bar. Same for the drop downs part." Then, in sequence: report choosers must be searchable ("Checking a report and wanting to choose a customer — I should be able to just search the names"); "No scroll and search — they don't have to eliminate each other" (both: the full scrollable list stays, search is a filter added on top, never a replacement); "I should be able to search who owes me too"; and "Same with entries. All pages. Even ClassRegister. SkeleKit." — every list also gets a sort switch with the orders that make sense for its content. His standing direction: these are kit-level properties that any app the kit raises inherits by birth, not per-app patches.

- **Kit level (`kit/forms.js`) — because the kit owns these surfaces, so both apps (and any future app) inherit the behaviour:** the list renderer gained a `sorts` option — an array of named orders rendered as a segmented pill switch (emerald fill on the active order) whenever more than one order is offered — plus `defaultSort`, and a `searchFields` option that renders a search input above the rows. Sorting is applied to records AFTER computed-field enrichment, because two of the orders (Biggest Balance, Highest Average) sort on computed values that do not exist on stored rows. Search filters the fetched records by case-insensitive substring, digits-aware so a phone number matches on its digits alone; the rows render into an inner holder beneath the search box and the switch, so the full list stays present and scrollable and typing only narrows it — clearing restores everything. The form engine's record dropdowns (ref selects) now sort their options alphabetically by display name (case-insensitive), blank placeholder first. Sort choices are in-page state only; nothing is stored.
- **The switches, per list:** GbeseBook Customers — Name (default) / Biggest Balance / Recently Added, searchable by name and phone. GbeseBook Entries, global and on the customer's page — Newest (default) / Oldest / Biggest Amount. GbeseBook Who Owes Me — Biggest (default; Joseph's pick between the three was still open when this shipped, and Biggest is the fallback he was offered) / Oldest Debt / Name, with a name search filtering within whichever order is chosen; Oldest Debt is the original defaulter order (oldest unpaid first) untouched. ClassRegister Pupils — Name (default) / Highest Average / Recently Added, searchable by name. ClassRegister Scores, in the Scores view and on the pupil's page — Newest (default) / Oldest; Score has no date field in the schema, so its newest-first is most recently added first. ClassRegister Subjects keep the single sensible order (Name) with no switch, and the attendance roster keeps register (alphabetical) order — it is a marking sheet, not a browsing list. The class summary keeps its report order (best average first); printed statements keep chronological order.
- **App level — hand-written surfaces the kit does not render, given the identical pattern by hand:** GbeseBook's Entries customer filter and ClassRegister's Scores pupil filter now build their options alphabetically. GbeseBook's Who Owes Me is a hand-built card view: it gained the same pill switch and a name search over the cards, order preserved under filtering. GbeseBook's report chooser is no longer a plain dropdown at all: the Reports page shows a search box over a full scrollable alphabetical list of customer names — empty search shows everyone, typing narrows the names, tapping one runs that customer's statement. (ClassRegister has no per-pupil report chooser; its reports are class-wide or date-driven.) The rules are also written into the repo's steering as `.kiro/steering/design-rules.md`, so a future app built from the kit starts with them.
- **Tests:** two new committed suites drive the real UIs in jsdom. `apps/gbesebook/tests/list-order.js` — **22 assertions, 0 failed**: customers seeded out of order render alphabetical case-insensitively, Biggest Balance re-orders 8000/5000/3000, search narrows by partial name and by phone digits and clearing restores; entries render newest-date-first and Oldest reverses; the entry form's Customer dropdown is alphabetical; a customer's entries are newest-first and Biggest Amount re-orders; Who Owes Me defaults to Biggest, Oldest Debt shows oldest-unpaid-first, and search narrows within that order and restores it; the report chooser lists alphabetically, a partial name narrows it to the one match, clearing restores, and tapping the name produces that customer's statement. `apps/classregister/tests/list-order.js` — **12 assertions, 0 failed**: pupils alphabetical, search narrows/restores, Highest Average re-orders 90/70/40; subjects alphabetical; scores most-recently-added first with Oldest reversing; the score form's Pupil and Subject dropdowns alphabetical. Re-run on the final tree: batch-flow **33/33**, validation-boundaries **55/55**, delete-guard **13/13**, delete-cascade **13/13 ×2**, balance invariant **PASS** (300 operations, 1,806 assertions, 0 mismatches).
- **Build label:** Build 16 · 2 Dec 2026 in both apps.

## T17 — Self-evaluation (1–5, evidence per score)

| Criterion | Score | Evidence |
|---|---|---|
| Potential Impact | 4 | Two real paper workflows replaced (traders' credit ledgers, teachers' registers) for users with low-end phones and no network; both apps verified end-to-end. Docked one point: no real-world user has run it yet. |
| Technological Implementation | 4 | One schema file drives data layer, forms, validators and reports for two distinct apps; computed fields are never stored; invariant attack test passes 1,806 assertions; hook regeneration verified in both directions on both apps (add/remove round trips byte-identical, isolation git-verified); the schema-driven delete guard is implemented and covered by a 13-case test across both apps. Docked one point: the hook's save-trigger is IDE-fired (CLI execution of its prompt is what was demonstrated here). |
| Design | 4 | A recorded identity system (bone/ink/one accent), hero defaulter cards with ageing badges, a statement that prints like a business document, band chips, skeleton motif used with restraint. Docked one point: never rendered on a real device for this review. |
| Innovation / Idea | 4 | The schema→app regeneration loop with a named agent hook is the entry's distinctive mechanism, and the kit genuinely raised a second, different app with zero kit changes. Docked one point: template + two proof apps is the category's known winning shape, adopted deliberately. |
| Presentation | 3 | Showcase page and README are complete, honest and verified from a fresh clone. Capped at 3 until the demo video exists (it is recorded separately, Thu 3 Dec) and the Devpost text is written — neither is part of this build. |

## Phase 18 addendum

- The report chooser is search-first: no names show until you type, and the prompt reads "Type a name to search".
- A Recent row (the last 5 statement choices, kept in localStorage) shows before typing once any exist.
- Matches are capped at 30 rendered, with a "Showing 30 of N matches" line.
- Tapping a name runs the statement and records the recent.
- Browsing lists keep the Phase 17 scroll and search unchanged.

## Phase 19 addendum

- Sort pills are replaced by a single "Sort by: <current> ▾" dropdown everywhere: the kit list renderer and Who Owes Me.
- The open menu ticks the current order. Choosing an order applies immediately, with no confirm step (the pattern from the VA.gov Sort research). Clicking elsewhere closes the menu and leaves the order unchanged.
- Orders, labels and defaults are the same as Phase 17.

## Phase 20 addendum

- Lists render at most 50 rows initially. A "Show More" button adds 50 more, and a muted "Showing X of Y" line appears whenever the set is larger than what is rendered.
- Search and sort apply to the full set before the render cap, so a search reaches records beyond the first 50.
- Implemented in the kit list renderer and in Who Owes Me's hand-built cards.
- Scale tested at 120 customers (`apps/gbesebook/tests/list-order.js`, section F).

## Phase 21 addendum

- ClassRegister attendance view has a "Mark All Present" button. One tap sets every pupil present for the chosen date. Existing marks are updated in place and no pupil+date ever gets a second record.
- When marks already exist for the date, a plain confirm asks first ("This will set every pupil to Present for this date, replacing the marks already there. Continue?"). Cancelling changes nothing. With no marks, it runs straight away.
- The teacher then corrects the few absent pupils with the per-pupil buttons, unchanged.
- Basis: the register research (every register tool opens with mark-all-present, then the teacher corrects the exceptions; pupil-by-pupil marking is about 10x slower).
- Tested in `apps/classregister/tests/mark-all-present.js`.

## Phase 22 addendum

- **WhatsApp reminder (GbeseBook customer page).** A "Remind on WhatsApp" link opens a `wa.me` URL. Nigerian numbers are normalised (a leading 0 becomes 234, spaces, plus signs and punctuation are removed, numbers already starting 234 are kept). The message is pre-filled with the customer's first name and the computed balance: "Good day Adaeze, this is a reminder that your balance is ₦5,000 for goods taken on credit. Thank you." The link is hidden when the balance is zero. Tested in `apps/gbesebook/tests/whatsapp-reminder.js`.
- **Backup in both apps.** `kit/backup.js` exports all records as one JSON file and restores from it. A restore replaces the current records after a plain confirm. Ids and computed values (GbeseBook balance, ClassRegister attendance percent) survive a round trip. A restore refreshes `createdAt` and `updatedAt` timestamps, so those two fields are not preserved. Controls: Reports tab in GbeseBook, Summary tab in ClassRegister. Tested in `apps/gbesebook/tests/backup-roundtrip.js` and `apps/classregister/tests/backup-roundtrip.js`.
- **Persistent storage.** `navigator.storage.persist()` is requested once, after the first successful save in each app.
- **Forgiving number parsing in forms.** Commas and spaces are stripped, so "5,000" is read as 5000. The data layer is unchanged and still strict.
- **On-blur inline validation** in kit forms and in the batch form, tested in `apps/gbesebook/tests/form-polish.js`. Reasoning: the owner has ruled there will be no asterisk and no "(optional)" markers. The form research objects that a rule taught only by a post-submit refusal is a rule taught too late. So the rule is now taught at the field, the moment the user leaves it, in the same plain words as the submit-time message, and it clears as they fix it.

## Phase 23 addendum

Trigger: three screenshots from the owner on Build 22. (1) The entry form's Customer field and the Entries view "Show:" filter were still native dropdowns — "When I have so many customers, is my only option supposed to be scrolling?" Phase 17 had sorted them but left them native; Phase 18 made only the report chooser search-first. (2) A global Entries card reading "2026-12-02 / Payment / ₦1,000,000" named no customer — "How do I know who a entry belongs to?" (3) The James Abiola case: a ₦1,000,000 payment made ahead printed as a negative balance and sorted oddly.

The governing rule is the VA.gov threshold research in `learning/02-list-search-sort.md`: 6–15 options suit a select; 16–100 want a typeahead combo; 101+ want search-first; recents are endorsed. Phase 23 applies it to every record picker, not just reports.

- **Searchable picker at kit level (`kit/forms.js`).** A new `createRefPicker` in the form engine replaces the native select for every reference field (GbeseBook Entry.customer; ClassRegister Score.pupil, Score.subject, Attendance.pupil) and is also used standalone for record-backed filters. It shows the chosen record's name (or "— select <Entity> —"), opens on a search box, lists Recents first (last chosen for that app+field, max 5, localStorage), then the alphabetical list capped at 30 rendered with a "Showing 30 of N" line; typing filters by name substring, case-insensitive, and by phone digits where the target has a phone. It integrates with the form engine exactly as the select did: `.value` read on save, required and on-blur validation wording unchanged, the `defaults` preset pre-fills it, edit mode opens showing the current record. Enum selects (Kind, Gender, Status, Assessment) stay native — few fixed options, where the thresholds agree.
- **Filters.** The GbeseBook Entries "Show:" filter and the ClassRegister Scores filter are the same picker with a pinned "All customers" / "All pupils" option always at the top; choosing a name filters as before, choosing All clears.
- **Shared lists name their person.** The kit list renderer now resolves reference fields to display names for its default rows, and GbeseBook's global Entries rows lead with the customer name (ClassRegister score rows show pupil and subject). A person's own detail page does not repeat the name. New design rule 11: "A record in a shared list names the person it belongs to."
- **The James Abiola diagnosis.** The arithmetic was verified correct everywhere: balance = credits − payments, one computed value, and Biggest Balance sorts by that same value descending — no sign bug. What was broken was meaning and consistency. Fixes: (a) a negative balance is never printed as negative money — the list row and statement footer read "Balance: ₦1,000,000 with us", the customer page header "Balance: ₦1,000,000 with us (paid ahead)"; the word "credit" is never used for this state, because in this book credit means goods taken. Zero and positive balances render exactly as before, and the sort does not change. (b) The customer statement now prints amounts signed (+ for credit, − for payment, matching the customer's page) and carries a Running Balance column (chronological; a negative running value prints as a positive amount with "with us"). (c) Who Owes Me gains a **Money With Us** section below the owing cards: every customer with a balance below zero, biggest amount first, with the date their money first went ahead (replaying their entries with the same first-in-first-out lot logic the owing ageing uses). The view's name search filters both sections; the section is absent when nobody has money with us; a customer appears in exactly one section, or neither at zero. New design rule 12 records the wording rule, and design rule 4 now covers form fields and filters as well as reports.
- **Tests.** New suites: `apps/gbesebook/tests/ref-picker.js` (15 assertions — cap line with 37 seeded customers, partial-name and phone-digit filtering, tap-sets-value, save persists under the chosen customer, recents, edit form, preset, filter pin/filter/restore), `apps/classregister/tests/ref-picker.js` (9 assertions — score form pupil+subject pickers, scores filter, rows naming pupil+subject), `apps/gbesebook/tests/balance-words.js` (24 assertions — list/header/statement wording, signed statement amounts, running balance, Money With Us membership, ordering, search, and a debtor moving sections after paying past zero). The four suites that drove the old native selects (batch-flow, form-polish, both list-order suites) were updated to drive the picker with the same behaviours asserted. Full battery after Phase 23: all 16 suites green — validation-boundaries 55/55, delete-guard 13/13, delete-cascade 13/13 in both apps, balance invariant PASS (300 operations, 1,806 assertions), batch-flow PASS, list-order PASS in both apps, mark-all-present 12/12, whatsapp-reminder PASS, backup-roundtrip PASS in both apps, form-polish PASS, ref-picker PASS in both apps, balance-words PASS.

## Phase 24 addendum

Trigger: the owner's hands-on testing of Build 23. (1) A screenshot of the new customer picker: the option names ("Zainab Adeleke", "Ben Adeni", "James Abiola") rendered as small blue link text — "The names are too small to read." (2) "You still didn't correct the issue — what if more than a variety of item is bought? Rice beans yam car etc." The multi-item invoice form existed only on the customer's page; the Entries tab still opened the single-item form. (3) A later instruction the same day: "Notes should carry 'optional'", and "Across all builds pls" — every kit-level fix verified in ClassRegister as well as GbeseBook, not assumed from the shared kit.

- **Picker option rows are full-size (kit).** The ref picker's option buttons set no font-size and no colour, so the phone rendered them at its small default in link blue. They now carry the standard both inline and as a stylesheet rule in kit/shell.css (.sk-ref-picker-option, mirrored for the report chooser's .sk-report-choice / .sk-report-recent): body size (1rem = 17px), dark ink (var(--color-text) / #16191D), min-height 48px, 12px 14px padding, hairline separators. The GbeseBook report chooser buttons gained the ink colour inline (their size was already 1em). Section notes like "Recent" and the "Showing 30 of N" line stay small and muted — it is the names that are full size. Asserted on the elements and on the stylesheet rule in both apps' ref-picker suites.
- **The sweep (both apps).** Every tappable or selectable text surface was checked for the same defect class. Found and raised to the same standard: the kit sort control's button (40px, no font-size) and menu options (44px, no font-size, no colour); the kit list "Show More" button (no font-size, no colour); the Who Owes Me hand-built sort button, sort options and "Show More" (same gaps, GbeseBook); the kit list-row Delete button (0.8em, 36px — now 1em, 48px, class sk-row-delete); ClassRegister's attendance Present/Absent buttons, which a too-broad stylesheet rule (.sk-list-row button, 0.8rem) was shrinking and stripping of their state colours — the rule is now scoped to .sk-row-delete (base, :hover and :active), so the buttons render as the .btn they are, and their inline height is 48px. Already compliant and unchanged: .btn (1rem, ink, 48px), list-row titles (1rem ink), picker and search inputs (1em via styleControl), the owing search input. Left as they are, deliberately: the tab bar's icon captions (0.78rem navigation chrome), age badges, the offline pill, report and statement tables (print documents), and the batch form's ✕ remove glyph (an icon, in the owner-approved one-line invoice row) — none of them is text a user reads to choose.
- **The Entries tab adds entries the invoice way (GbeseBook).** makeBatchEntryForm is parameterised: the customer is an optional preset. From the Entries tab ("Add Entries") the same form opens with the Phase 23 searchable picker at the top and no preset; item rows, one date, optional Paid Now and the live summary behave exactly as on the customer page, and saving returns to the Entries view filtered to that customer. A payment-only save (no item rows, Paid Now filled) writes the single payment entry — the advance case: the summary's "Added to What's Owed" line now speaks through the balance formatter, so an advance reads "₦1,000,000 with us" instead of negative money. Saving without a customer is refused in plain words ("Choose the customer first."); a row missing its price blocks the whole save and names the row, as before. The customer page keeps its preset batch form unchanged, and the kit single-entry form remains for editing and the customer page's "Add entry".
- **Notes carries "(optional)" (owner's refinement of the Phase 14 ruling).** Driven from the schema, not hard-coded: a field may carry showOptional in the schema (added to the kit validator's field keys); the kit form renderer appends a muted " (optional)" suffix, at the label's own size, to the label of a showOptional field that is not required. GbeseBook's Customer.notes is flagged in schemas/gbesebook.schema.md and its generated mirror. ClassRegister's schema has no Notes field, so nothing is marked there; the mechanism is kit-level and shared. No other field gains a marker — required fields stay unmarked, and other optional fields (Entry.item, Pupil.admissionNo) stay unmarked, exactly as ruled in Phase 14. Forms only: detail views and report headings keep the plain "Notes".
- **Per-app coverage (Phases 23–24).** Searchable pickers for record fields and filters: GbeseBook applied, ClassRegister applied. Picker/chooser option rows at full size: both applied (chooser is GbeseBook-only — ClassRegister has no per-pupil report chooser). Shared lists naming their person: both applied. Sort-by dropdown control: both applied. Render cap of 50 with Show More: both applied. Batch invoice form, including the global Entries flow: GbeseBook only by nature (ClassRegister records are single scores/attendance, no multi-item entry). Balances in words and the Money With Us section: GbeseBook only by nature (ClassRegister holds no money). WhatsApp reminder: GbeseBook only by nature. Mark All Present: ClassRegister only by nature. Notes "(optional)": GbeseBook applied (the only Notes field in either schema); ClassRegister — no Notes field exists.
- **Tests.** batch-flow grows to 51 assertions: the global flow (three items — Rice, Beans, Yam — plus a part-payment landing as 3 credits + 1 payment with the right balance), the payment-only advance (one payment entry; the customer's page reads "Balance: ₦1,000,000 with us (paid ahead)"), the missing-price refusal naming the row, the no-customer refusal, and the single-form derivation checks moved to the customer page. ref-picker: GbeseBook 24 assertions, ClassRegister 16 — option class, inline body size and ink asserted on the elements in both apps, the stylesheet rules asserted from kit/shell.css, and the report chooser's names asserted in GbeseBook. form-polish 13 assertions: the Notes label carries the suffix in the customer form, Item does not, required fields stay unmarked; ClassRegister's ref-picker asserts Admission No and every pupil-form label stay unmarked. Full battery: all 16 suites green (validation-boundaries 55/55, delete-guard 13/13, delete-cascade 13/13 in both apps, balance invariant PASS at 1,806 assertions, list-order in both apps, mark-all-present 12/12, whatsapp-reminder, backup-roundtrip in both apps, balance-words 24).

## Phase 25 addendum

Trigger: the owner's screenshot of Build 24's Entries list after ONE batch save (Rice 5 × ₦25,000 + Beans 5 × ₦50,000, with payments). The list showed four separate cards — two payments and the two items scattered — each repeating the customer's name, the credit lines running in red under the Delete button and truncating mid-price ("5 × Beans @ ₦" cut off). His words: "Rice and beans was made in one try, why did it split it — and order ID should be enough — Entry ID"; and "Why's it showing the content of the entry in red too? Makes it look crowded."

Why it split: the batch save has always written one Entry record per item row (the balance invariant sums entry lines, and that does not change), and the list rendered one card per record. The data stays line-based; the presentation was the defect. Phase 25 groups a save into one order.

- **Order identity (schema + data).** GbeseBook's Entry gains two optional fields, `orderId` (text) and `orderNo` (number), both flagged `system` in the schema — a new field key in the kit validator (kit/schema.js), skipped by the kit form renderer, the kit list default renderer and the report column builder, so they are never typed and never printed as raw columns. Added through schemas/gbesebook.schema.md and the Reanimate regeneration (generated/schema.js mirror + CHANGELOG entry). Every write path stamps them at save time: the batch form (all item rows and the Paid Now payment share one stamp), the single-entry form (via a new create-only `stamp` option in the kit form engine — an order of one), and the payment-only advance (an order of one). orderNo is computed at save time as (distinct orderIds already on that customer's entries) + 1; entries saved before Phase 25 carry no orderId, do not count, and are never renumbered — a customer's first stamped order is Order #1.
- **Grouped entries list (kit grouping, GbeseBook rendering).** The kit list renderer gains opt-in grouping (`groupBy`, `groupRepresentative`, `renderGroup` options): records sharing a key render as one card built by the app; ungrouped records keep the ordinary row, and the standard confirm-delete-refresh is shared by the row Delete button and the grouped cards' per-line deletes (helpers.remove). ClassRegister passes no grouping options, so its lists take the unchanged path. In GbeseBook (Entries view and the customer's own entry list alike), an order renders as one card: header — customer name on the shared list only (rule 11), then "Order #N" and the date — then one line per item ("5 × Beans @ ₦50,000 — ₦250,000"), a "Paid — ₦200,000" line when the order has a payment, and "Total for goods: ₦…". Each line keeps its own working Delete; deleting a line updates the card and the balance as before. Sorting choice (documented per the brief): orders sort by the entry that sorts first under the active order — the newest entry for Newest, the oldest for Oldest — and for Biggest Amount the representative's amount is the order's total for goods, so orders rank by their whole purchase, not by a single line. The 50-row render cap now counts cards.
- **Statement.** Each customer-statement line gains an Order column just before Item, printing "Order #N" (an em dash for pre-order entries), inserted by the statement's existing post-processing alongside the signed amounts; the Phase 23 running-balance walk is unchanged and still ends at the computed balance.
- **Colour and crowding.** On entry cards only the kind word carries colour (Credit red, Payment green; Paid green inside an order card). The date is muted, the item detail sits on its own full-width line in plain ink — it no longer runs under the Delete button or truncates mid-price — and the amount is plain. The customer page's rows follow the same structure (they previously coloured the whole signed amount line). New design rules 14 and 15 record the order rule and the colour rule.
- **Tests.** New suite `apps/gbesebook/tests/orders.js` (23 assertions): legacy entries render as single cards with no Order reference; one batch save (Rice + Beans + Paid Now ₦200,000) renders as one Order #1 card with both lines, the Paid line and the ₦375,000 goods total; the kind word carries the credit colour while the item detail — on a single card and on a grouped line — carries none; deleting the Beans line leaves the Rice line, the Paid line and a correct −₦60,000 balance; a single-form save is stamped Order #2 and renders as its own card; the statement prints the Order column per line and its running balance ends at the computed balance (₦58,000 with us). batch-flow grows 51 → 63 assertions: the shared stamp in the data (one orderId, orderNo 1, per customer), the grouped Order #1 card on the customer page, a second save as Order #2 never merged, and Chidi's payment-only order as its own card with a ₦0 goods total. list-order and ref-picker were updated where the row structure changed (detail-row dates now read from row text; a grouped line's text is the edit tap target) with the same behaviours asserted. Full battery: all 17 suites green — validation-boundaries 55/55, delete-guard 13/13, delete-cascade 13/13 in both apps, balance invariant PASS (300 operations, 1,806 assertions), batch-flow 63, orders 23, list-order 48 + 17, ref-picker 24 + 16, balance-words 24, form-polish 13, mark-all-present 12, whatsapp-reminder 6, backup-roundtrip 8 + 7.

## Phase 26 addendum

- **Trigger.** The owner's one-word verdict on Build 25's grouped order card, "Ew", aimed at the three big red Delete buttons stacked down its right side (one per line). His follow-up: "I don't need to see all the contents of the order before clicking on it."
- **What changed.** Grouped order cards carry no Delete buttons. The card is collapsed by default and shows only its summary: the customer name on shared lists, "Order #N · date" with a ▾ chevron, Total for goods, and a quiet Paid line (the sum of the order's payments) when the order has a payment. Tapping the header expands the card in place to its item lines; tapping again collapses it. Each line still opens its entry. The entry's edit form now carries the one Delete button ("Delete entry"). The kit form had no delete (checked first: renderForm offers only Save/Cancel), so the button is added in `makeEntryForm` for edit mode only, behind the standard confirm. Deleting one line leaves the order's other lines and the balance correct. Single (ungrouped) cards keep their face Delete button, unchanged. The collapsed default applies in both places the card appears (Entries view and customer page), since both use the same `entryGroupContent`. Sorting and the render cap are unchanged because cards were already the unit. Design rules 14 (amended) and 16 (new) record the rule. Build label: Build 26 in both apps.
- **Tests.** The orders suite grows 23 → 30 assertions: single cards keep their Delete button; the grouped card has no buttons at all; the order starts collapsed with its lines inside the hidden container while total and Paid stay visible; tapping the header opens it and tapping again collapses it; the Beans line opens its entry, whose form carries "Delete entry"; deleting from inside leaves Rice, Paid and the −₦60,000 balance. Full battery: all 17 suites green. validation-boundaries 55/55, delete-guard 13/13, delete-cascade 13/13 in both apps, balance invariant PASS (300 operations, 1,806 assertions), batch-flow 63, orders 30, list-order 48 + 17, ref-picker 24 + 16, balance-words 24, form-polish 13, mark-all-present 12, whatsapp-reminder 6, backup-roundtrip 8 + 7.

## Phase 27 addendum

- **Trigger.** The owner's words on Build 26: "Money with us should be green for them not red too. Also 'with us' is somehow. That whole tile and set up could be more professional. So like a section of debts and the opposite."
- **The word is "Advance" now; the old wording is retired everywhere.** An advance payment is money a customer paid ahead, to take goods against. The phrase from Phase 23 survives nowhere in either app's UI text (grep-verified over the served files). Every surface routes through ONE kit helper — `formatBalance` / `formatRunningBalance` in kit/reports.js — ending the Phase 23 duplication where GbeseBook's app.js and kit/reports.js each formatted balances their own way (the app's local copy is deleted). Exact strings: customers list row and customer page header read "Advance: ₦1,000,000" below zero (zero and positive keep "Balance: ₦…" exactly as before); the statement footer reads "Advance: ₦1,000,000"; a negative running-balance cell prints "₦1,000,000 advance"; the batch form's third summary line reads "Advance: ₦…" when Paid Now exceeds the goods total and stays "Added to What's Owed: ₦…" otherwise. "₦-" still never appears.
- **The view is two opposed sections.** The Who Owes Me page is now a professional pair. Section 1: heading "Who Owes Me" with a totals line "Total owed: ₦…" (the sum over every debtor, not just the search's matches), the sort control and the debt cards exactly as before, in red. Section 2: renamed from "Money With Us" to **Advance Payments**, with a totals line "Total in advance: ₦…" (sum of advance amounts, shown positive); its cards mirror the debt cards' layout — name, amount, an "Advance since <date>" line carrying the same first-went-ahead date Phase 23 computed — but in the payment green: a new `.balance-card--advance` rule in kit/shell.css turns the amount emerald (var(--color-accent), #00A651), never red. The search still filters both sections; a section — header, total and cards — disappears when it has nobody in it (the sort control hides with section 1); a customer is in exactly one section or neither. The customers-list "Advance:" line and the customer-page header also render the amount in the same payment green (the header already did; the list line gains it).
- **Docs.** Design rule 12 is rewritten: debts and advances as two opposed sections, each in its own colour and its own word, one helper owning the wording. The demo walkthrough's Who Owes Me beat now names Advance Payments (and its build references point at Build 27); devpost-text.md was checked and carried no trace of the retired wording, so it needed no change. Build label: Build 27 in both apps.
- **Process note.** The Kiro CLI was unavailable for this phase (ModelRegistryUnavailableError on two attempts), so the edits were made directly and audited against the phase brief line by line; the full battery below was run from the committed tree in a scratch copy, as before.
- **Tests.** balance-words grows 24 → 35 assertions: the Advance strings on list, header and statement; the payment-green colour asserted on the list line and the page header (rgb(0, 166, 81)); the retired wording asserted absent from list, statement and cards; the seed gains a second debtor (Musa, ₦30,000) so the section totals are real sums — "Total owed: ₦50,000", "Total in advance: ₦1,050,000" — and after Dan pays past zero both totals follow (₦30,000 / ₦1,055,000); the advance card carries the green modifier class; the renamed section, membership, ordering and two-section search behave as before. batch-flow's payment-only check now reads the summary's third line as "Advance: ₦1,000,000", and orders' final running balance reads "₦58,000 advance". Full battery: all 17 suites green (tallies in the phase report).

## Phase 28 addendum

- **Trigger.** The owner's question on Build 27's expanded Order #1 card, which showed "Paid — ₦100,000" twice — once in the card's summary block and again as a line inside the expanded contents: "Why does paid appear twice?" He was right: the Phase 26 summary prints the order's Paid total, and the contents renderer ALSO listed the payment entry as a line. Same money, written twice on one card.
- **What changed.** In `entryGroupContent` (GbeseBook, both places the card renders — Entries view and customer page, same renderer): the expanded contents now list ONLY the credit (item) lines; the payment entry is never rendered as a content line. The summary owns the payment: it renders one "Paid — ₦…" line per payment record (an order normally carries exactly one, so the common card looks as before), the "Paid" word stays green, and each Paid line is now the path to its entry — tapping it opens that payment entry (edit view, where Delete entry lives) with the tap stopped from toggling the card open or closed, whether the card is collapsed or expanded. Nothing else changed: totals, colours, sorting, collapsed-by-default.
- **The two-payments question.** A fresh save can stamp at most one payment into an order (the batch form writes its item rows plus a single Paid Now payment under one stamp; the single-entry form starts a new order of one; the stamp is create-only and the order fields are system fields the forms never render, so an entry cannot be moved between orders). One path can still produce a second payment inside an order: editing an item line and changing its kind to Payment — the kind is editable and the entry keeps its order stamp. The renderer handles that case as specified: each payment gets its own tappable Paid line in the summary block, and none appears in the contents.
- **Process note.** The Kiro CLI was attempted first, as usual: the first session could not edit (tool approvals are denied in non-interactive mode), the second failed to load models (ModelRegistryUnavailableError, the Phase 27 failure), and the third applied the app.js and orders.js changes but was cut off by a connection reset before running any suite. The full diff was audited line by line against the phase brief; the one leftover it contained — the now-unused `paidTotal` sum — was removed, and the whole battery below was run by the supervisor from the final tree in a scratch copy.
- **Tests.** The orders suite grows 30 → 38 assertions: "Paid" appears exactly once in the card's rendered text, collapsed and expanded; the expanded contents hold the Rice and Beans lines and no payment line; tapping the summary Paid line opens the ₦200,000 payment entry; deleting it there removes the Paid line from the card and the balance follows (credits ₦147,000 − legacy payment ₦5,000 = ₦142,000). Design rule 14 gains the sentence: "A figure appears once on a card — the summary owns the Paid line; contents are items only." Build label: Build 28 in both apps. Full battery: all 17 suites green (tallies in the phase report).

## Phase 29 addendum

- **Trigger.** The owner's screenshot of Build 28's customer statement for Ebunoluwa Ojo: the report table rendered wider than the phone — the right-hand amounts clipped mid-figure ("₦30,00" for ₦30,000, "₦50,00" for ₦50,000) and the left edge starting mid-table. His follow-ups in the same sitting chose the word **"Outstanding"** for the customer's outstanding figure, and asked why her own statement's footer still prefixed her name onto its lines: "If that's her card why still write Ebunoluwa Ojo last activity and not just last activity?"
- **Why the table could not simply be squeezed.** The statement carries seven columns (Customer, Kind, Order, Item, Amount, Date, Outstanding). At a 360px viewport the table area is ~270px (view padding 16px a side, statement card padding 28px a side) — less than the Date (~86px), Amount (~90px) and Outstanding (~88px) columns alone need at a legible size, before Kind, Order, Item and Customer take anything. The old CSS made it worse: `.report` was a sideways-scroll container (`overflow-x: auto`) and header cells were `white-space: nowrap`, so the table's min-content width (~600px) set the layout. No width juggling fixes the arithmetic; the shape has to change on small screens.
- **The layout fix (kit level, both apps inherit it).** `kit/reports.js` now stamps every header and body cell with its column class (`col-<type>`) and every body cell with a `data-label` naming its column; GbeseBook's statement post-processing does the same for the two columns it inserts (Order → `col-order`, Outstanding → `col-money` with label "Outstanding"), and ClassRegister's hand-built class-summary table carries the same labels (Pupil / Attendance / Average / Band). In kit/shell.css: report tables use `table-layout: fixed` at 100% width; the sideways-scroll container is gone from `.report`; header cells may wrap; text cells wrap (`overflow-wrap: break-word`) while money, number, computed and date cells are protected (`white-space: nowrap`, tabular figures) — if a column must give, it is the text that wraps, never a number. Below 480px (screen only; print keeps the table), every report table reflows into a **stacked ledger**: the header row is retired, each record becomes a block, and each cell renders as a labelled line (label from its data-label, small and muted; the value whole). Name and item cells go full-width with the label on top; on the statement the repeated Customer line is dropped (the letterhead already names her) and the reading order is date, item, then the money lines. The statement footer needed no fix — it already wrapped acceptably in the screenshot and wraps still.
- **The word is "Outstanding" now.** `formatBalance` (the one wording owner) returns "Outstanding: ₦X" at zero and above; "Advance: ₦X" below zero is unchanged. Every surface follows: customers list row, customer page header, statement footer. The statement's running-balance column is headed **Outstanding** (header and data-label). The customers sort option "Biggest Balance" becomes **Biggest Outstanding**. The WhatsApp reminder message is rephrased — before: "…this is a reminder that your balance is ₦5,000 for goods taken on credit."; after: "…this is a reminder that you have ₦5,000 outstanding for goods taken on credit." A grep of both apps and the kit for user-visible "Balance" strings leaves no survivor: the only remaining occurrences are internal identifiers (formatBalance, byBalanceDesc — kept, per the brief) and two code comments, one of which quotes the retired "<Name> Balance: …" footer shape as a counterexample. ClassRegister has no money balance and no occurrence, as expected.
- **The name comes off her own card.** The kit footer's record-scoped lines were prefixed with the record's name ("Ebunoluwa Ojo Balance: ₦550,000", "Ebunoluwa Ojo Last Activity: 2026-12-02"). They are label-only now — "Outstanding: ₦550,000", "Last Activity: 2026-12-02" — with the balance line's label and value split out of the one wording helper. Her name stays where it belongs: the statement's heading (view title and letterhead). The rest of the statement and her customer page were checked for the same pattern: the statement's other footer lines (credit / payment / Entries) were already label-only; her page header is her name (the page's title, kept); the delete confirms name her deliberately (kept — a destructive confirm should say who); the global Entries list still names each row's customer, per rule 11 and the owner's own Phase 23 requirement (untouched).
- **ClassRegister check.** The same defect class was present: its attendance summary goes through the kit renderer (3 columns — it fit, but only by the old scroll), and its hand-built class summary (Pupil / Attendance / Average / Band) relied on nowrap headers wider than a phone. Both now ride the kit fix — fixed layout above 480px, the stacked ledger below it — and the class summary's cells carry data-labels so its lines are labelled in the reflow. No figures, signs or wording changed in either app; this phase is layout and labels only.
- **Docs.** Design rule 12 updated to the Outstanding wording; rule 2's example order renamed; new rule 17 records the whole-document rule (no sideways scrolling, no clipped figures, stacked ledger below 480px, label-only lines on a person's own document). demo-walkthrough.md: the GbeseBook segment now says "She has 3,000 naira outstanding…" and "the amount she has outstanding filled in", and its build references point at Build 29. devpost-text.md: the WhatsApp line now reads "the amount outstanding already written in the message" (its other "balance" mentions are prose about the computed invariant, not the UI label, and stay).
- **Process note.** The Kiro CLI was attempted first and this time applied a real base change (table-layout: fixed, header nowrap removed, a small-screen padding query). Audited against the arithmetic above, that change alone could not fit the statement — equal fixed columns at ~270px clip the figures it was meant to protect — so the column hooks, the figure protection and the stacked-ledger reflow were implemented directly on top of it, Kiro's padding query was folded into the reflow block, and the full diff was audited line by line. The full battery below was run from the final tree in a scratch copy.
- **Tests.** New suite `apps/gbesebook/tests/statement-layout.js` (32 assertions): the screenshot's own shape seeded (Ebunoluwa Ojo; Rice 10 × ₦50,000 + Beans 5 × ₦30,000 + ₦100,000 part payment under one order) — the merged item lines, signed amounts and outstanding walk render whole, with a regex guard against any figure clipped mid-number; every statement cell carries its column class and a data-label matching its header, the Item cell is the flexible text column and the Amount/Outstanding cells are protected money columns; the stylesheet assertions carry the fit (fixed layout at 100%, no sideways-scroll container, headers wrappable, money cells nowrap, text cells wrapping, the ≤480px block retiring the header row, stacking rows, labelling cells from data-label, full-width text cells, the statement's customer line dropped, and no fixed pixel width on any report table or cell); the footer asserts "Outstanding: ₦550,000" and "Last Activity: 2026-12-02" with no footer line repeating her name. balance-words grows 35 → 38 assertions: "Outstanding: ₦20,000" on the debtor's list row and page header, the statement's Outstanding column, and label-only footers asserted for both seeded statements (no "<Name> Balance" / "<Name> Last Activity" / "<Name> Outstanding"; "Last Activity: 2026-12-02" present). batch-flow, list-order ("Biggest Outstanding") and whatsapp-reminder (the exact new message) updated to the new strings. Build label: Build 29 in both apps. Full battery: all 18 suites green — GbeseBook: validation-boundaries 55/55, delete-guard 13/13, delete-cascade 13/13, balance invariant PASS (300 operations, 1,806 assertions), batch-flow, list-order, ref-picker 24, balance-words 38, orders, form-polish, whatsapp-reminder, backup-roundtrip, statement-layout 32 (new); ClassRegister: delete-cascade 13/13, list-order, mark-all-present 12, ref-picker 16, backup-roundtrip.

## Phase 30 addendum

- **Trigger.** The owner's verdict on Build 29's GbeseBook customer page, from his screenshot of Ebunoluwa Ojo's page: "This page could be better. Too big buttons and poor arrangement. Also, name should stand bold as an header and that red money should find a better place. Note that it should be green if it was a plus from them." The screenshot showed the shape he meant: a giant Back block in a flex header row, the name squeezed beside it, "Outstanding: ₦550,000" in red jammed inline against the name and clipped at the screen edge, then six chunky buttons (Add Entries / Add entry / Statement / Edit customer / Delete customer / Remind on WhatsApp) in irregular staggered rows eating half the screen before the first entry.
- **What changed (GbeseBook customer page, arrangement and hierarchy only).** The flex header row is gone from this view: a small quiet "← Back" text button (new `.btn-text` in kit/shell.css — no border, no fill, 36px) sits on its own line, and the customer's name stands alone as the page header — an `h1.detail-name`, full width, nothing beside it. The money has its own place: a `.detail-summary` band directly under the name carries the figure on its own line (`.detail-summary .money` — 1.3rem, nowrap, so it never clips or wraps mid-number) with "Last activity: …" as a quiet line beneath it inside the band. Colour follows meaning, as the owner ruled: red while the customer owes (balance > 0), green when the figure is a plus from them — the Advance state renders green in the band exactly as Phase 27 set on the list (the existing ternary and colour values are unchanged; only their home moved). Actions are arranged in three tiers: **Add Entries** is one full-width primary (`btn btn-primary btn-block`, 48px) — the page's main job; one even row (`.detail-actions`, equal flex shares, ~44px) holds **Add entry · Statement · Remind on WhatsApp**, Remind present only while money is owed, exactly as before, the other two sharing the row evenly when it is absent; and a quiet management row (`.detail-manage`) holds **Edit customer** and **Delete customer** as small text buttons, Delete in red text (`.btn-text-danger`) instead of the big outlined danger block — the Phase 11 confirm naming the entry count is untouched. Every handler keeps its exact behaviour; the three forms (single entry, batch, edit customer) now insert after the management row (`formAnchor`) instead of the old button row — the same place on the page, below the header block and above the entries list, which follows with its Sort by control as before.
- **ClassRegister pupil page — same pattern, applied.** It had the identical arrangement in miniature: the same flex header row with the giant Back block and the name squeezed beside it, and Edit pupil / Delete pupil as two chunky buttons, Delete a big outlined danger block. It now has the same quiet text Back, the name standing alone as `h1.detail-name`, and Edit/Delete in a quiet `.detail-manage` row with Delete in red text; its computed-results card (Average on its own line) already gave the summary figure its own place and is unchanged. No primary/even action rows exist on that page and none were invented.
- **Process note.** The Kiro CLI was attempted first: the session understood the brief and produced a correct plan, but every write failed with "tool permission approval is not supported in non-interactive mode" (the Phase 28 session-1 failure), and it changed nothing. The phase was therefore implemented directly from the brief — Kiro's own plan, including the `formAnchor` naming, matched the brief and was followed — and the full diff was audited line by line: handlers, the remind condition (now `balN > 0`, the same value the old inline expression computed) and the colour ternary are byte-identical in effect; only structure, classes and the form anchor moved.
- **Tests.** New suite `apps/gbesebook/tests/detail-header.js` (23 assertions), seeded with the screenshot's own shape (Ebunoluwa Ojo: ₦650,000 credit, ₦100,000 paid): exactly one h1 and it is the name standing alone; Back is a `.btn-text` button sharing no row with the name (both direct children of the view, Back first); the figure "Outstanding: ₦550,000" lives in the `.detail-summary` band, not in the name's line, and is red (rgb(192, 57, 43)); Last activity is a quiet line inside the band; Add Entries is the full-width primary; the even row reads exactly [Add entry, Statement, Remind on WhatsApp]; Edit/Delete are text buttons in the management row, Delete carrying `.btn-text-danger` and no `.btn-danger` surviving anywhere on the page; and each action still opens what it opened — the single-entry form, the batch form, the edit form with her name in it, the statement document. On James Abiola's page the band reads "Advance: ₦1,000,000" in the payment green (rgb(0, 166, 81)) with no Remind and a two-button row; on a settled page there is no Remind either. The delete-cascade suites in both apps had asserted the old danger block (`btn-danger`); they now assert the quiet danger styling (`.btn-text-danger`, and explicitly not the block), and ClassRegister's gains the pupil-page header assertions (name as `h1.detail-name`, Back a text button) — 13 → 14 there. Build label: Build 30 in both apps. Full battery: all 19 suites green — GbeseBook: validation-boundaries 55/55, delete-guard 13/13, delete-cascade 13/13, balance invariant PASS (300 operations, 1,806 assertions), batch-flow 63, orders 38, list-order 48, ref-picker 24, balance-words 38, statement-layout 32, detail-header 23 (new), form-polish 13, whatsapp-reminder 6, backup-roundtrip 8; ClassRegister: delete-cascade 14, list-order 17, mark-all-present 12, ref-picker 16, backup-roundtrip 7. New design rule 18 records the detail-page shape.

## Phase 31 addendum

- **Trigger.** The owner's verdict after a day of catching defects one screenshot at a time: "Why is there add entry and then add entries — the add entry doesn't allow for multi variable items. And see the way the name shows in that page again [the statement]. Do through sweep of skelekit. Fix things like this before I get there please. I'm sick of the whole endless rebuilding." Widened minutes later: "Check for a million and more possible things that I could possibly flag and correct. Take your time." — plus three more rulings folded in: buttons are still a little too big (slim them product-wide); the customer-page header "should look unique" (a designed header unit, not a plain name over a plain card); and "Why is 'Add entries' the green one that draws all attention" (it joins the actions row at standard size — the page's visual weight belongs to the header and the figure). This phase is a screen-by-screen, state-by-state audit of the whole product — both apps, the kit, the showcase — with everything found fixed in one build.
- **Method.** (1) Every main source read in full (both app.js files, kit/forms.js, kit/reports.js, kit/db.js, kit/shell.css, index.html, the generated schemas, design-rules, VERIFY). (2) Two new adversarial suites written and run against Build 30 FIRST, driving the real apps with hostile data: empty everything; 2,000 customers; 500 entries on one customer; 200 pupils; a 75-character name; an apostrophe name; ₦999,999,999 and ₦1; exact settle; ₦1 past settle; grade bands at every boundary (100/70/69.5/60/59.5/50/49.5/45/44.5/40/39.5/0); Mark All Present twice; attendance edit-in-place; 2-of-3 percent rounding; duplicate-day refusal; guarded deletes; backup export → wipe → restore on realistic data. (3) A wording grep over every user-visible string. (4) All fixes driven through supervised Kiro CLI sessions (see process note), every diff audited line by line. (5) Full battery re-run.
- **Findings table — found → fixed.**
  1. *Customer page — duplicate create path (the named defect 1).* The page carried both "Add Entries" (invoice form) and "Add entry" (single-item form). → The single-item CREATE path is removed from the customer page; the invoice form is the one create path (it covers one row, many rows, payment-only). The single-entry form survives ONLY as the edit form when an existing entry is opened (both entry lists' onEdit paths verified intact). Whole-product check for the same pattern: no other duplicates exist (Entries view has only Add Entries; ClassRegister has one add per entity).
  2. *Statement page header (the named defect 2).* Old flex header: chunky Back block with "Statement — Ebunoluwa Ojo" squeezed and wrapping beside it; the name repeated in the document meta line; the heading printed twice ("Customer Statement" letterhead + "Customer statement" report h2); Print a giant green block. → Quiet text Back on its own line; page title is "Statement" alone; the name appears once, as the letterhead subject line; the report's own h2 is removed inside the statement document only (Daily summary keeps its); Print is a modest `btn`.
  3. *Every other viewHeader in both apps* used the same old flex row (chunky `.btn` Back + squeezed h1). → All rebuilt to the Phase 30 pattern: `.btn-text` Back on its own line (only where a Back existed — top-level tab views never had one and still don't), title alone full-width.
  4. *Who Owes Me printed its heading twice* (view title + section h2). → Section h2 removed; the "Total owed" line and the "Advance Payments" section heading stay.
  5. *ClassRegister Summary printed "Attendance summary" twice* (app h2 + report h2). → App h2 removed.
  6. *Statement/report footers printed raw lowercase enum values* — "credit: ₦650,000", "payment: ₦100,000" (visible in the owner's own screenshot). → Kit footer labels go through humanLabel: "Credit: …", "Payment: …" (both enum footer branches).
  7. *Kit form enum dropdowns showed raw lowercase values* ('credit', 'payment', 'female', 'male', 'present', 'absent'). → Options display humanLabel(value); stored values unchanged.
  8. *Kit form Save/Add buttons were BLUE (#2c7be5)* while every app primary is emerald. → styleButton primary is now #00A651; padding slimmed.
  9. *Kit list-row Delete was a filled red block* (inline styles: #e74c3c fill, white text, absolutely positioned over the row's top-right, 48px). → Quiet red text, in-flow, 44px — destructive is text, never a block, product-wide (design rule 18 extended by the sweep).
  10. *Edit-entry form's "Delete entry" was an outlined danger block.* → `btn-text btn-text-danger`, same confirm and behaviour.
  11. *A pupil's average wore the debt red* — the pupil page reused `.balance-card__amount`, whose colour is the danger red, for "Average 82". → The pupil page's figure now uses the neutral detail-figure style (see 13); nothing on that page is red unless it means debt, and a pupil's average never does.
  12. *Stacked-ledger rows printed a bare "—" line* for empty cells (a payment's Item, a legacy entry's Order, a pupil's missing attendance/average/band) on phone widths. → Such cells carry `is-empty` (kit renderReport, the app-inserted Order cell path via the kit, ClassRegister's summary table) and the ≤480px stylesheet hides them; table and print layouts keep the dash.
  13. *Detail-page headers were generic* — a plain name over a plain card (the owner's "it should look unique"). → Both person pages now open with a designed header unit (.detail-head) found on no other page: an initials disc (contacts-app style), the name as the header, phone and last activity as quiet meta lines, and the money as a figure pill on its own line inside the unit — red-tinted while owed, green-tinted for an advance, plain at zero. ClassRegister mirrors it: disc, name, gender/admission meta, the attendance line, and the average (with grade chip) as the unit's figure line; the separate computed-results card is gone (it only duplicated the figure).
  14. *"Add Entries" was a full-width saturated-green banner* dominating the customer page. → It joins the actions row as the row's first button — still the page's one filled button, at standard size. The row reads Add Entries · Statement · Remind on WhatsApp. New design rule 20: one filled button per screen, standard size (a selected-state toggle is a state, not an action).
  15. *Buttons were a little too big, product-wide.* → `.btn` min-height 48 → 44px with tighter padding; kit form buttons slimmed; list "Show More" buttons 48 → 44px; Who Owes Me "Show More" 48 → 44px; the Sort by control 48 → 42px; roster Present/Absent and Mark All Present 48 → 44px. Tab-bar buttons deliberately untouched (the owner's earlier "captions left small" position stands; the tab targets were not part of the complaint).
  16. *Batch form heading repeated the customer's name on her own page* ("Add Entries — Adaeze Obi"). → Always just "Add Entries".
  17. *Customers list printed a "—" phone line* for legacy records with no phone. → The line is omitted when there is no phone.
  18. *Balance-card sub-lines printed dash dates* ("Owing since —", "Advance since —"). → The since-part is omitted when no date exists; the days part stands on its own.
  19. *A superseded list paint ran to completion.* renderList's paint enriches every record with per-record awaits and only checked its token after the loop — at 2,000 customers, stale paints (search keystrokes, tab switches) burned full enrichment passes behind the current one. → The loop aborts on its first iteration once superseded. (The Who Owes Me paints were checked for the same class: they are synchronous over rows enriched once per view entry — no interleaving is possible; no guard needed, and none was left in as dead code.)
  20. *Add-toggle buttons broke Title Case* — "Add customer", "Add pupil", "Add subject", "Add score", "Close form" sat beside Title Case "Add Entries". → All Title Case now, both apps.
  21. *Showcase inaccuracies.* The schema excerpt showed Phone without `required: true` though the shipped schema requires it; the GbeseBook card claimed "The people who have owed longest come first" though Who Owes Me sorts biggest first by default. → Excerpt corrected; copy now reads "The biggest debts come first".
- **Checked and found clean (no change).** Empty states everywhere (zero customers/entries/pupils/scores/attendance/summary — plain lines, zero totals, no NaN/undefined anywhere on any surface, asserted). Scale: 2,000 customers render capped at 50 with a truthful "Showing 50 of 2005"; search narrows 2,000 → 1 correctly; 500 entries on one customer cap with the true ₦50,000 balance; 200-pupil roster renders every pupil. Extremes: the 75-character name renders whole in list, header and roster; the apostrophe name works everywhere; ₦999,999,999 prints whole; ₦1 reads "Outstanding: ₦1"; exact settle shows "Outstanding: ₦0" with no Remind; ₦1 past settle is "Advance: ₦1" in the advance section only, and settled/zero customers appear in NEITHER Who Owes Me section; "1 day" singular (never "1 days"). Grade bands: 70 → A, 69.5 → B, and every other boundary correct (the bands are the schema's stated bands). Attendance: Mark All Present twice leaves exactly one row per pupil; flipping present → absent edits the same row; 2/3 days = 67%; a second mark for the same pupil+day is refused by the data layer. Deletes: the data layer's referential guard refuses to delete a customer/subject with records (alert explains; records survive); deleting the only entry of an order removes the card and zeroes the figure; edit-then-delete keeps the balance true at each step. Backup: export → wipe → restore preserves every order stamp (orderId/orderNo) and recomputes the ₦1 advance exactly. Service workers: network-first with cache fallback, skipWaiting + clients.claim in both apps — the Lafiya stale-shell pattern is not present. Print stylesheet: hides controls, keeps the table layout (the stacked-ledger rules are screen-only). Pluralisation spot-checks (entry/entries in confirms, days, Entries count) all correct. The delete-guard alert's wording is technical ("…referenced by N Score record(s) via the field 'subject'…") — it only appears when a delete is refused, it does explain the refusal and what to delete first, and it comes from the kit's data layer; left as is rather than inventing per-entity phrasing in the data layer.
- **Process note.** All product-code changes in this phase were written by the Kiro CLI using the tool-trust route (`kiro-cli chat --no-interactive --trust-all-tools`), in eight supervised sessions scoped per file (kit/forms.js, kit/reports.js, kit/shell.css, gbesebook views, gbesebook detail, classregister, showcase, and one corrective session). Kiro CAN write with the trust flag — Phase 30's failure was the missing flag, not an outage. Every diff was audited line by line. Three brief errors of mine were caught by Kiro or by the audit and corrected in the open: the brief wrongly described viewHeader as always rendering Back (it renders only when an onBack is passed — Kiro's first pass added Back buttons to top-level tab views; the corrective session restored the conditional); the brief asked for staleness tokens in the Who Owes Me paints, which are synchronous (Kiro flagged it; the dead counters were removed rather than left pretending to guard); and the advance sub-line briefly referenced a days-ahead field that does not exist (simplified to the since-date or nothing). Test-suite updates (below) were made directly, as they are the record of the work, not product code.
- **Tests.** Two new adversarial suites (gbesebook 76 assertions, classregister 52). detail-header rewritten for the header unit (23 → 32): disc + initials, meta lines, figure pill with owed/advance/plain styles, Add Entries inside the row at standard size with no btn-block, NO 'Add entry' button anywhere on the page, the edit form's quiet-text Delete, and the statement page structure (title "Statement" alone, one heading, name once as subject). Suites updated for the behaviour they asserted: batch-flow (heading no longer names the customer; its single-form kind/derivation checks now run in the edit form, where that form survives; 63), orders (the Order #2 stamp check now saves through a one-row invoice — the only create path; 38), form-polish (creation via the invoice form, forgiving-parse + picker checks in the edit form; 13 → 14), ref-picker (the defaults-preset block replaced by the no-Add-entry assertion + invoice opens; 24 → 25), balance-words (header figure style + no duplicate owing heading; 38), validation-boundaries (footer labels Title Case; 55). Three waits in batch-flow/detail-header were hardened against paint races the new header ordering exposed (header renders before the list paints). Full battery: all 21 suites green — GbeseBook: adversarial 76, validation-boundaries 55, delete-guard 13, delete-cascade 13, balance invariant PASS (300 operations, 1,806 assertions), batch-flow 63, orders 38, list-order 48, ref-picker 25, balance-words 38, statement-layout 32, detail-header 32, form-polish 14, whatsapp-reminder 6, backup-roundtrip 8; ClassRegister: adversarial 52, delete-cascade 14, list-order 17, mark-all-present 12, ref-picker 16, backup-roundtrip 7. Build label: Build 31 in both apps. Design rules: 18 rewritten for the header unit, 19 added (one job, one button; one screen, one heading; check the whole product, not the pointed-at page), 20 added (one filled button per screen, standard size). demo-walkthrough.md build references point at Build 31 (its flow already used Add Entries only); devpost-text.md checked — no stale wording.

## Phase 32 addendum

- **Trigger — the owner's words, in order.** (1) He opened the ₦100,000 payment from Order #1 to edit it and landed in the single-entry form — one item, one amount: "Edit entry or add entry and I can do for multiple types of items." (2) "I should even be able to edit entries among the things." (3) "I wanna add entry and no option for payment — just credit. Are you mad" (4) "Then it should be edit entry, not just add. What if I wanna remove" (5) He tried to delete a student entry in ClassRegister and could not; the sweep's delete coverage had not reached every corner. (6) On attendance: "No save or edit for attendance." (7) The profile goes in — then his refinement: a GbeseBook profile can't be the same as a ClassRegister profile, so the profile must be schema-declared, the SkeleKit way; and the declared values must ride in the backup. (8) "No homepage. It's like I just open GbeseBook and it's [straight] to business. There should be a landing page from which I then pivot to what I need to do."
- **One form for adding and editing (GbeseBook).** The kit single-entry form is RETIRED from GbeseBook (grep `makeEntryForm` in apps/gbesebook/app.js = 0; it stays in the kit — ClassRegister still uses single forms). `makeBatchEntryForm` gained an edit mode: opening ANY entry — a line in an order card, the card's new quiet "Edit" action, a row in the Entries list, a legacy single card's new "Edit" label, or the summary Paid line — opens its whole ORDER in the invoice form, headed "Edit Order #N" ("Edit Entry" for an unstamped legacy entry). Every line is pre-filled and fully editable where it sits (item name, quantity, unit price — asserted not read-only/disabled); lines are addable and removable (row ✕) in the same sitting; Paid Now is pre-filled with the order's payment total (two payment entries, reachable only via the old kind-edit edge, pre-fill as their sum and consolidate to one on save); the order's date sits at the top, editable, and applies to every line and the payment; the customer picker renders pre-set and LOCKED (moving an order between customers would renumber two customers' orders — out of scope). Saving updates the order IN PLACE under the same orderId/orderNo: matched rows update by id, removed rows delete their entries, new rows are stamped with the same stamp; Paid Now above zero creates or updates the one payment entry, zero/blank deletes it; validation is all-or-nothing exactly as create. Legacy unstamped entries open as an order of one and gain the customer's next stamp on save. Deleting inside the form: row removal + save for single lines; one quiet danger text action "Delete Order" ("Delete Entry" for a legacy single) behind a confirm naming the order and its entry count; and the clear-everything case — every row removed AND Paid Now blank — warns in plain words in the summary, "Saving removes this order.", and saving then deletes the order outright (create mode with nothing stays refused). The create heading stays "Add Entries"; the save button reads "Save Changes" in edit mode.
- **Pure credit, and the BEFORE fact the owner was owed.** Probed on the Build 31 code before changing anything: the create form's Paid Now already started EMPTY (""), and a blank-Paid-Now save already wrote ONLY the credit entries (zero payment entries, balance = full goods total). The one visible defect was the live summary displaying "Paid Now: ₦0" while the field was blank, which reads as a payment option forced on a credit sale. Fix: the summary's Paid Now line (`.sk-summary-paid`) is hidden whenever the field is blank, in both modes; a credit-only order's card shows no "Paid" anywhere (suite-asserted). In edit mode the mirror holds: a credit-only order opens with Paid Now blank; clearing it removes the payment on save.
- **Delete paths — exercised in the real UI first (jsdom probes), before → after.** ClassRegister pupil from the Pupils LIST: before — a Delete button existed, but the confirm was the bare `Delete "NAME"?` and the delete then dead-ended on the data-layer guard, alerting the raw technical text (two messages jammed together: "Cannot delete Pupil 1: it is referenced by 1 Attendance record(s) via the field 'pupil'…"); the pupil survived. After — the list runs the same cascade as the pupil page (one shared helper, `deletePupilWithRecords`): the confirm names the counts ("Adaeze Obi has 2 attendance records and 1 score. Deleting this pupil will also delete all of them. This cannot be undone.") and accepting deletes pupil, scores and attendance. Pupil from the pupil page: worked before (Phase 11), unchanged behaviour, now via the shared helper. Score from the Scores list: worked before (confirm names the assessment); unchanged. Subject from the Subjects list: before — with scores, refused with the technical message; after — still refused (a subject's scores are not cascade-deleted), but the words are plain (below). Attendance record: before — no delete existed anywhere; after — Clear on a marked roster row, Delete on the pupil page's attendance rows, and Delete inside the record's edit form. GbeseBook mirror: customer from the Customers LIST had the identical dead-end (bare confirm → technical guard alert → customer survives); the list now runs the customer page's cascade (kit list gained an `onRemove(record, refresh)` hook both apps use).
- **The guard message, in plain words at last.** The Phase 31 sweep left this behind; it does not survive this build. kit/db.js now builds the refusal from the schemas' own titles: "This subject has 4 scores. Delete those scores first." / "This pupil has 1 score. Delete that score first." / "This pupil has 12 attendance records. Delete those attendance records first." / "This customer has 2 entries. Delete those entries first." The kit list's delete alert shows the plain sentence directly (no "Delete failed:" prefix) when the refusal is one of these. delete-guard.js now asserts the exact plain sentences.
- **Attendance — diagnosed end to end, then fixed.** Before: marks DID persist the moment they were set (the roster writes on tap, awaited — proven by probe: a flip survived in the store and across view reloads), but nothing anywhere said so — no save affordance, no confirmation, no "saved" text in the view; a single mark could not be opened, edited as a record, or deleted from anywhere (the pupil page showed only a percentage); and loadRoster had no stale-load guard, so a fast date change could paint (and write against) a stale date's roster. After: marks still save the moment they're set, and the view now says it — a "Marks saved on this phone." line appears under the counts whenever the shown date holds marks and after every write; loadRoster carries a load-token guard like the kit lists; any date reopens and flips in place (one record per pupil per day, unchanged, still refused at the data layer); a marked roster row gains a quiet "Clear" (confirm names the mark); and the pupil page gains an Attendance section listing each mark (date · Present/Absent) with Edit and Delete — Edit opens the record in the kit form (status and date editable, its own quiet "Delete attendance record" inside, via a new kit form option `onDelete`/`deleteLabel`), Delete sits on the row. Mark All Present behaviour untouched.
- **Profile — schema-declared, kit-rendered.** Each schema declares its own profile (schemas/*.schema.md + generated schema.js kept in sync): GbeseBook `ownerName` "Owner Name" + `shopName` "Shop Name" (display); ClassRegister `teacherName` "Teacher Name" + `schoolName` "School Name" (display). New kit/profile.js owns storage (localStorage, `skelekit-<app>-profile`, never in the record schemas), the one-time setup, the Profile form/view, and the header line. A fresh install (declared, never seen, no records) is offered the setup once, with "Skip for now" — never a wall; an install with records is NOT gated and boots as before. The display name shows under the app name in the header, as the Home identity, and on the GbeseBook statement letterhead (the business line above "Customer Statement", falling back to "GbeseBook"). The Profile view (new tab in both apps) carries the storage truth in one plain line: "Your book lives on this phone only. Use Backup to keep a copy." Backup coherence: kit/backup.js payloads now carry the profile values; a restore writes them back and marks the profile seen, so a phone change returns records and identity together; pre-profile backups leave the profile untouched (round-trip asserted in both backup suites).
- **Home — the front door.** Both apps open on a Home tab (first tab): identity (profile display name, else the app title), glance figures, and pivot tiles into every section — composed by new kit/home.js from each app's declared stats and routes. GbeseBook: Total Outstanding (debtor count as sub-line), Total in Advance, Goods Out Today, Paid Today (from entries dated today); pivots Customers, Add Entries (the Entries view, where the form lives), Who Owes Me, Reports (Backup reachable there, as before). ClassRegister: Pupils, Subjects, Today's Attendance ("Not marked yet", else "X of Y present" with the unmarked count as sub-line); pivots Pupils, Attendance, Scores, Reports (the Summary view). Suite-asserted coherence: Home's outstanding equals the Who Owes Me total; Home's attendance state equals the roster counts for today.
- **Found, stated plainly, NOT fixed in this build (outside its named scope).** In ClassRegister, tapping a Score row or a Subject row still opens no edit form — those lists' onEdit simply re-navigates to the same view, so scores and subjects can be added and deleted but never edited in the UI. It predates this build and was not part of the owner's complaints; flagged here for a decision rather than silently absorbed.
- **Process note.** All product code was written by the Kiro CLI (`kiro-cli chat --no-interactive --trust-all-tools`) in ten supervised sessions: the order edit-mode unification + Build-label bump (2), kit/db.js guard words, kit/forms.js hooks, GbeseBook list cascade, ClassRegister deletes + attendance (4), schema profile declarations, kit profile/home/backup/CSS, GbeseBook wiring, ClassRegister wiring (4). Every diff was audited line by line; `node --check` passes on all touched files. Kiro's one judgment call — setting the attendance saved line before loadRoster's no-pupils early return — was audited and is correct. Diagnosis probes (throwaway jsdom scripts against the real UIs) established every before-state quoted above; nothing was fixed on assumption. Test updates were written directly (the record, not product code): orders re-pointed + six new Phase 32 sections, batch-flow's single-form section re-pointed to the order edit form, form-polish / adversarial B1 / detail-header / ref-picker re-points, delete-guard's exact plain-word assertions, both adversarial suites updated where Phase 32 deliberately changed the behaviour they asserted (the guard alert's words; the list delete is now a cascade — its decline path is what the GbeseBook suite now asserts), delete-cascade sections for both apps' list cascades, boot-settle + first-tab patches in the suites that assumed the old boot view, and eight new suites (per app: delete-paths (CR) / attendance-edit (CR), fresh-boot, fresh-skip, profile-home) plus profile round-trip sections in both backup suites.
- **Tests.** Full battery: all 29 suites green. GbeseBook (18): adversarial 77, backup-roundtrip 12, balance invariant PASS (300 operations, 1,806 assertions), balance-words 38, batch-flow 60, delete-cascade 20, delete-guard 13, detail-header 32, form-polish 15, fresh-boot 11, fresh-skip 6, list-order 48, orders 79, profile-home 17, ref-picker 26, statement-layout 32, validation-boundaries 55, whatsapp-reminder 6. ClassRegister (11): adversarial 52, attendance-edit 17, backup-roundtrip 11, delete-cascade 14, delete-paths 11, fresh-boot 10, fresh-skip 7, list-order 17, mark-all-present 12, profile-home 14, ref-picker 16. Build label: Build 32 in both apps. Design rules: 21 (one form for adding and editing), 22 (profile) and 23 (home) added; rules 14 and 16 updated to point at rule 21. demo-walkthrough.md updated: the recording starts on Home, works the profile setup, and pivots into Customers; build references point at Build 32. devpost-text.md checked — no stale wording.

## Phase 33 addendum

- **Trigger.** The Phase 32 addendum closed with one item found, stated plainly, and NOT fixed: in ClassRegister, tapping a Score row or a Subject row opened no edit form — those lists' `onEdit` simply re-navigated to the same view, so scores and subjects could be added and deleted but never edited. Same class of defect the owner had been flagging all day; this phase closes the flag. Scope stayed named and small: ClassRegister Score/Subject edit paths, plus a tap audit of every list in both apps.
- **What changed (ClassRegister only; GbeseBook product code untouched except its Build label).** One shared helper, `confirmRemove(table, record, name)`, owns the in-form delete flow: confirm `Delete "<name>"? This cannot be undone.`, delete, and on refusal show the data layer's plain-words guard sentence directly when it starts with "This " (otherwise "Delete failed: …").
  - **Scores list:** tapping a Score row now opens the kit single form in EDIT mode inline, anchored after the Add Score button, pre-filled with the record's own fields — pupil and subject pickers carrying the score's pupil and subject, assessment, score (the Score schema declares pupil, subject, assessment, score; it has no date field, and the form carries exactly the schema's fields). Save updates the same record in place and refreshes the Scores view. The form carries a quiet "Delete score" (the kit `onDelete`/`deleteLabel` pattern the attendance record uses) behind the standard confirm naming the assessment. The Add Score and edit forms are coordinated: only one is open at a time and the Add button's label resets when the edit form opens.
  - **Pupil page Scores section:** its list had the same dead tap in miniature — `onEdit` navigated to the global Scores view (which ignores the pupil parameter), so the tap went nowhere useful. It now opens the same score edit form inline, in an anchor between the "Scores" heading and the list; Save and in-form Delete return to the same pupil's page, so the header average and grade band refresh from the edit.
  - **Subjects list:** tapping a Subject row opens its edit form inline (name editable; Save renames in place under the same id, and scores keep resolving to it because they reference the id). The form carries a quiet "Delete subject": a scoreless subject deletes; a subject with scores is refused by the Phase 32 plain-words guard from the form exactly as from the list ("This subject has 1 score. Delete that score first."), and both survive.
- **Tap audit — every list in both apps, each row's tap result.**
  - GbeseBook, Customers list row → that customer's page. (tap-audit.js (a); also detail-header, list-order.)
  - GbeseBook, Entries list — grouped order card: header tap expands/collapses the card in place; an item line tap opens the whole order in the invoice edit form; the Paid line tap opens the same form; the card's Edit action opens the same form. (orders.js.)
  - GbeseBook, Entries list — legacy single row → its "Edit Entry" invoice form. (orders.js; tap-audit.js (d).) The customer page's own entries list behaves identically to the Entries list. (orders.js.)
  - GbeseBook, Who Owes Me — owing card → the debtor's customer page (tap-audit.js (b)); Advance Payments card → that customer's page (tap-audit.js (c)).
  - ClassRegister, Pupils list row → that pupil's page. (edit-paths.js (e); delete-cascade.)
  - ClassRegister, pupil page Scores row → the score's edit form inline. WAS DEAD (re-navigated to the global Scores view) — fixed above. (edit-paths.js (b).)
  - ClassRegister, pupil page Attendance rows → control rows, not tap-to-open: each carries Edit (opens the mark's record form) and Delete on the row itself. (attendance-edit.js (d).)
  - ClassRegister, Subjects list row → the subject's edit form. WAS DEAD — fixed above. (edit-paths.js (d), (f), (g).)
  - ClassRegister, Scores list row → the score's edit form. WAS DEAD — fixed above. (edit-paths.js (a), (c).)
  - ClassRegister, Attendance roster rows → control rows, not tap-to-open, by design: Present/Absent set or correct the day's mark in place, Clear removes it. (attendance-edit.js (a)–(c).)
  - ClassRegister, Summary class-summary table row → that pupil's page (click handler on the row; code-audited).
  - No other dead tap was found in either app; the two dead taps fixed here were the audit's only failures, and both were the flagged ones.
- **Process note.** All product code was written by the Kiro CLI (`kiro-cli chat --no-interactive --trust-all-tools`) in two supervised sessions: the ClassRegister edit paths, then the Build-label bump in both apps. Every diff was audited line by line: the ClassRegister diff touches only the three `onEdit` paths, the shared `confirmRemove` helper and the pupil-page score anchor; the GbeseBook diff is the one-line label. `node --check` passes on both app files. Test suites were written directly (the record, not product code).
- **Tests.** Two new suites: ClassRegister `edit-paths.js` (22 assertions — global score edit end to end: form pre-filled on all four fields, 70 → 60 saved in place under the same id, pupil page reads "Average 60" with band chip B, class summary row shows 60/B; pupil-page inline edit; in-form score delete with the assessment named in the confirm; subject rename with the score still resolving to "Mathematics"; the plain-words in-form subject refusal with both surviving; scoreless subject deleted from its form; tap-audit assertions for the Pupils row and the attendance mark's Edit) and GbeseBook `tap-audit.js` (4 assertions — Customers row, owing card, advance card, legacy entry row). Full battery: all 31 suites green. GbeseBook (19): adversarial 77, backup-roundtrip 12, balance invariant PASS (300 operations, 1,806 assertions), balance-words 38, batch-flow 60, delete-cascade 20, delete-guard 13, detail-header 32, form-polish 15, fresh-boot 11, fresh-skip 6, list-order 48, orders 79, profile-home 17, ref-picker 26, statement-layout 32, tap-audit 4 (new), validation-boundaries 55, whatsapp-reminder 6. ClassRegister (12): adversarial 52, attendance-edit 17, backup-roundtrip 11, delete-cascade 14, delete-paths 11, edit-paths 22 (new), fresh-boot 10, fresh-skip 7, list-order 17, mark-all-present 12, profile-home 14, ref-picker 16. Build label: Build 33 in both apps. demo-walkthrough.md build references point at Build 33; its flows are unchanged (the ClassRegister segment already showed correcting a score from the Scores list, which is now literally true).

## Phase 34 addendum

Joseph's screenshot verdict on the Build 33 Home page: "This is ugly as fvck. Can't tell the buttons from the KPIs. If the buttons are already in the homepage, why do they still show as ugly taps with oversized texts and icons at the base." — followed, in order, by a payment defect, the tab bar's abolition, the profile's move to the header, and a one-word governing verdict: "Convention." Five defects, all fixed in this phase; the design-rules file gains the Convention rule at its head (in Joseph's fuller form: "Convention first, never dogmatically…") and three new rules (24–26).

- **Defect 0 — "I still can't make a payment entry. I could before. Only entry allowed now is credit."** Diagnosed first, on unmodified Build 33 code, in the harness (jsdom + fake-indexeddb): the customer-page invoice form with an untouched item row and ₦20,000 in Paid Now DID save — one payment entry, its own order stamp, balance ₦50,000 → ₦30,000; the Entries-tab path likewise. The defect was real but it was a missing door, not a broken save: (a) nothing anywhere offered "a payment" — the only visible entry kind was credit (Add Entries); (b) the one payment field, Paid Now, mislabelled the act — with ₦50,000 owed and ₦20,000 in Paid Now the form's own summary called it "Advance: ₦20,000", the word for money held ahead, not a debt being paid; (c) the moment the user touched the item row (a name typed, no quantity), the same save REFUSED — "Row 1: Quantity must be a whole number above 0…" — so the natural attempt ("fill something in, put the money in Paid Now") ended in a refusal. Fix, two doors in the ledger's own shape (goods out / money in): a named **Record Payment** action — on the customer page in the actions row beside Add Entries (Add Entries keeps the filled style; Record Payment is a standard button; Statement and Remind keep their places), and on the Entries view beside Add Entries. Its form is ONLY Customer (preset on the customer page, the searchable picker on the Entries view), Amount, Date; saving writes exactly one payment entry stamped as its own order and returns to the customer page / the Entries list filtered to that customer; a payment past the debt lands as Advance by the existing arithmetic. Belt and braces: the invoice form's summary no longer calls a part-payment against a debt an "Advance" (it prints "Paid Now", as the field is named), and the touched-row refusal stands as correct validation of a row the user has typed into. New suite `payment-paths.js` (18 assertions) proves all of it, including credit-only still writing no payment.
- **Defect 1 — the ₦ glyph collides into the first digit at figure sizes.** Cause, as suspected in the brief and confirmed in the CSS: the figure styles set the system font's U+20A6 at font-weight 800 with tight negative letter-spacing (the detail figure at -0.02em, the Home stat values at 800 weight); the glyph's double horizontal bars render heavy at that weight and the tightened spacing crowds it into the first digit, so "₦550,000" reads as a struck-through blob welded to the 5. Fix: money figures now render through one kit helper (`fillMoney` in kit/reports.js) that splits the figure into a symbol span (0.8em, weight 600, a hair of right margin) and a digits span (tabular numbers); figure weight is capped at 700 and the negative letter-spacing reduced to -0.01em. Applied at the Home KPI values, the detail-header figure pill, the customer-page balance cards, the Who Owes Me cards and totals, and the statement totals. The home-design suite renders the screenshot's actual figures (₦550,000, ₦0, ₦650,000, ₦100,000) in the harness DOM and asserts the symbol span is separate from the digits span on each.
- **Defect 2 — KPI cards and pivot buttons were twins.** Before: four stat boxes and six pivot boxes, all white rounded rectangles in the same 2-column grid — the routes read as more stats. After: the stats live in ONE quiet panel (2×2, hairline dividers, small labels, strong figures, no per-stat boxes), and the pivots are full-width navigation rows in a single column — a small geometric marker (inline SVG shapes, no emoji), the label at normal text size, and a trailing › chevron. Asserted in home-design: exactly one `.sk-home-panel` containing all the stats; every pivot row carrying mark, label and chevron spans.
- **Defect 3 — the tab bar, abolished rather than slimmed.** Joseph's logic: "If home, customers, entries and who owes me are on the homepage, why do I need them as tabs?" He is right; the brief's four-tab slimming was replaced mid-phase by full removal. Before: a six-tab bottom bar (labels colliding at 360px — "CustomersEntries", "Who Owes Me" wrapping to three lines, oversized emoji icons, a giant green active blob). After: no tab bar at all — the markup is gone from both apps' index.html and every tabbar style is gone from the kit shell (grep: zero `tabbar` references in product code). Navigation is hub-and-spoke: Home is the only root; every section is reached from Home's pivot rows (GbeseBook: Customers, Add Entries, Record Payment, Who Owes Me, Reports; ClassRegister: Pupils, Subjects, Attendance, Scores, Reports — Subjects folded in from the old bar, its view unchanged) and every section view carries a "← Home" return at its top; deeper views keep their Back chains, which terminate at Home. Reload always lands on Home; the save-returns (customer page, filtered Entries) work as plain navigation. The flow suites were re-pointed from tab clicks to hub navigation (a shared walk-to-Home-then-pivot helper per suite); home-design asserts no `.tabbar` exists in either app, every section is reachable from its pivot, and every section exposes a working Home return.
- **Defect 4 — Home's title duplicated the app bar.** Before: with no profile set, Home's giant heading repeated "GbeseBook" directly under the "GbeseBook" app bar. After: the heading is the profile display name when one exists; when it does not, the heading is "Home" and a quiet setup prompt row appears — "Set up your shop profile ›" (ClassRegister: "Set up your school profile ›") — opening the Profile view. The app name never appears twice on one screen. Asserted both states in home-design and profile-home/fresh-skip (updated).
- **Profile placement — the header disc.** Joseph: "Profile button is usually at the top right corner. Why should ours be different?" It shouldn't. The kit shell's app header now carries the profile disc at the top right on EVERY view in both apps: the owner's initials when a profile is set (accessible label = the owner's name — "when logged in, it shows with the details"), a neutral person mark when it is not. The Online indicator shrank to make room (small dot + "Online" text at caption size). Profile came OUT of the Home pivots (reachable from everywhere via the header); the Defect 4 setup prompt stays. The Profile view leads with a proper profile header when a profile exists — big disc, owner name, shop/school name, the Edit form below — and opens on the setup form when it does not. home-design asserts the disc on deep views (a customer page, the pupils list), both disc states, the tap opening Profile, and both Profile-view states.
- **Convention audit (recorded per the governing rule).** Tab-bar removal follows the hub pattern of small single-purpose tools — one root screen carrying routes as rows, spokes returning to it — rather than a browser-style tab bar the content had outgrown. Two entry doors (Add Entries for goods out, Record Payment for money in) follow the ledger category's own shape: a book of debts has exactly two kinds of event, and each now has its own named door. The profile disc at the header's top right is the platform convention (the account avatar position in the platform's own apps and across the category). One deliberate non-deviation note: the filled-button discipline (rule 20) was kept over the category habit of several filled actions — Add Entries filled, Record Payment standard — because the convention of one main action per screen is the stronger pattern and Joseph's Phase 31/32 rulings already settled it.
- **Process note.** All product code was written by the Kiro CLI (`kiro-cli chat --no-interactive --trust-all-tools`) in supervised sessions scoped per file (GbeseBook app.js twice — payment form, then design/navigation; kit reports.js, home.js, profile.js, shell.css; ClassRegister app.js; both index.html files), plus one corrective micro-session (a stale `--tabbar-height` reference in ClassRegister's footer padding). Every diff was audited line by line against its session brief; `node --check` passes on both app files and all three kit files. Suites were written and repaired directly (the record, not product code). One harness lesson recorded: the suites' navigation helper must wait for the app to settle before walking — the old tab buttons were static HTML, always present, and their absence at first paint is exactly the kind of thing the hub design changes.
- **Tests.** Three new suites: GbeseBook `payment-paths.js` (18 assertions — Defect 0 end to end), GbeseBook `home-design.js` (32 assertions) and ClassRegister `home-design.js` (27 assertions). Existing suites updated where the design changed their ground: profile-home in both apps (heading is "Home" + setup prompt when unset; Profile reached via the header disc; pivot labels read from their label spans), fresh-skip in both apps (same heading rule), detail-header (the actions row is now Add Entries · Record Payment · Statement · Remind on WhatsApp; the advance-page row counts three children), and every flow suite's navigation re-pointed to the hub helper. Full battery: all 34 suites green. GbeseBook (21): adversarial 77, backup-roundtrip PASS, balance invariant PASS (300 operations, 1,806 assertions), balance-words 38, batch-flow 60, delete-cascade 20, delete-guard 13, detail-header 32, form-polish PASS, fresh-boot 11, fresh-skip 6, home-design 32 (new), list-order PASS, orders 79, payment-paths 18 (new), profile-home 18, ref-picker 26, statement-layout 32, tap-audit 4, validation-boundaries 55, whatsapp-reminder PASS. ClassRegister (13): adversarial 52, attendance-edit 17, backup-roundtrip PASS, delete-cascade 14, delete-paths 11, edit-paths 22, fresh-boot 10, fresh-skip 7, home-design 27 (new), list-order PASS, mark-all-present 12, profile-home 15, ref-picker 16. Build label: Build 34 in both apps. demo-walkthrough.md updated for hub-and-spoke navigation, the new Home layout and the header disc; build references point at Build 34.

## Phase 35 addendum

Joseph showed a fintech reference — deep gradient hero, greeting + avatar row, soft floating cards, pill actions, room to breathe — and said: "Not saying I want something like this but you see the aesthetics. I want that." Then: "Skelekit is too ugly." This phase gives the kit a real design language. Visual system only: every behaviour from Builds 32–34 is unchanged. The design-rules file gains rule 27 ("One colour story, told once…").

- **Tokens (kit/shell.css).** One palette, drawn from by every surface: app background tinted #EDF1F5; hero gradient --hero-grad (linear, 165deg, #081226 → #0D2B52 → #17548F) with --hero-muted (white at 74%) for secondary hero text; the emerald accent kept and disciplined (#00A651 family with tint and deeper variants); fills --color-fill #EFF3F6 (inputs), --color-tint #E7EDF2 / --color-tint-strong #D8E1E9 (secondary pills); near-black primary --color-ink-btn #12181F → #1E2732; radii --radius-card 20px for cards, pills full; shadows re-based on deep ink (rgba(10,25,47,…)) and softened, with --shadow-card / --shadow-soft aliases; the 4-pt spacing scale stands.
- **Header → hero (both apps).** Before: a flat dark band — app name, Online pill, disc. After: the gradient hero, rounded at the foot with a soft shadow — a top row (app name small, Online shrunk to a quiet dot + caption, the profile disc top-right in translucent white, Build 34 placement kept), a greeting row (44px disc with the display name's initials, the display name strong, the person's name small beneath; the whole row hidden when no profile is set), and a headline slot beneath. The greeting's strong line keeps its .app-header__profile class.
- **Home.** The headline figure lives IN the hero: GbeseBook — "TOTAL OUTSTANDING", the split-span money figure at 2.05rem in white, "N customers owing" beneath; ClassRegister — "TODAY'S ATTENDANCE" with the state ("Not marked yet" / "X of Y present") and the unmarked line. The in-page identity heading is gone (the identity is in the hero; one heading per screen, rule 19). The stats panel holds the remaining figures (GbeseBook 3, ClassRegister 2) as a borderless floating card; pivot rows are soft cards with a 36px circular icon chip (inline SVG), a strong label, a muted detail line, and the chevron.
- **Lists.** Rows are borderless floating cards (20px radius, soft shadow) opening with a 42px initials chip in the accent tint. The kit's list engine no longer paints rows, sort menus, pickers or controls with inline styles — all of it draws from shell.css classes (.sk-control filled inputs, .sk-sort-*, .sk-ref-picker-*). The row's edit tap now sits on the whole row, chip included; Delete keeps its own tap and its stop-propagation.
- **Detail headers, cards, reports.** .detail-head is a soft card; its disc is accent-tint with deep-green initials; the figure is the hero element — big plain type (1.35rem, weight 800), red while owed, deep green for an advance, no pill background. (The block's broken token references — var(--radius), var(--shadow-sm), --color-text-muted — are fixed.) Balance cards, the report card and the statement card are borderless with the card radius and shadow; the print rules are untouched.
- **Forms.** Filled inputs (soft fill, transparent border, accent ring on focus) inside a floating card; ONE near-black pill primary per screen; tinted pills for secondary actions; a soft red pill for danger; quiet text for destructive links. The GbeseBook invoice and payment forms and ClassRegister's hand-built controls were de-inlined onto the same classes; the kind word's colour is now the .sk-kind--credit / .sk-kind--payment classes (same hues as before); stray inline colours and font sizes in list rows were removed onto token classes.
- **Showcase.** The hero takes the same gradient, rounded foot and soft shadow; the app cards are borderless floating cards; theme-color follows the hero ink (#081226, in both apps' index.html too).
- **Constraints held.** Sunlight rule: hero text is white at display sizes over the deep end of the gradient; figures and labels keep their contrast pairs; meaning never rides on a fine colour difference (the kind word is still a word). Performance: CSS gradients and shadows only — no images, no large-area blur, no webfonts. The ₦ split-span rendering is untouched and now also renders the hero headline figure. Hub-and-spoke navigation and every flow unchanged.
- **Suite re-points (declared, none deleted).** home-design (both apps): identity-heading assertions moved to the hero greeting (hidden when unset, the name when set); panel counts 4→3 (GbeseBook) and 3→2 (ClassRegister) with the headline figure asserted in the hero — label, split-span value, sub-line; pivot marks asserted as icon chips. fresh-boot, fresh-skip, profile-home (both apps): identity assertions moved to the header greeting; fresh-skip's zero figures now count the panel's three stats plus the hero ₦0; the headline-figure assertions in profile-home (GbeseBook) and profile-home/fresh-skip (ClassRegister) read the hero. balance-words: the advance line's payment green asserted via its .sk-kind--payment class. orders: the kind word's credit colour via .sk-kind--credit. ref-picker (both apps): option and chooser size/ink asserted as stylesheet rules plus the absence of inline styles, replacing the inline 1em / rgb reads.
- **Process note.** All product code was written by the Kiro CLI in supervised sessions scoped per file (shell.css; profile.js + home.js; forms.js; both index.html; GbeseBook app.js; ClassRegister app.js; one leftover-styles micro-session covering both apps; showcase index.html), every diff audited line by line against its brief; `node --check` passes on every edited JS file. Tooling note, recorded honestly: the CLI's --trust-all-tools path failed all evening with ModelRegistryUnavailableError (five attempts over ~2 hours, while plain chat probes answered); sessions ran with --trust-tools=fs_read,fs_write,execute_bash after a probe proved tool-writing worked through that path — same writer, a narrower trust list. Known flake, proven pre-existing: GbeseBook adversarial.js crashed once in three runs on BOTH Build 34 (git HEAD) and Build 35 code with the same tab() pivot timeout under load, and passes on re-run (77 assertions, 0 failed). Not a Phase 35 regression; the suite helper's waits are the suspect, not the product.
- **Tests.** No new suites — the design assertions live in the re-pointed suites above. Full battery: all 34 suites green. GbeseBook (21): adversarial 77, backup-roundtrip PASS, balance invariant PASS (300 operations, 1,806 assertions), balance-words 38, batch-flow PASS, delete-cascade 20, delete-guard 13, detail-header 32, form-polish PASS, fresh-boot 11, fresh-skip 6, home-design 33, list-order PASS, orders 79, payment-paths 18, profile-home 18, ref-picker 25, statement-layout 32, tap-audit 4, validation-boundaries 55, whatsapp-reminder PASS. ClassRegister (13): adversarial 52, attendance-edit 17, backup-roundtrip PASS, delete-cascade 14, delete-paths 11, edit-paths 22, fresh-boot 10, fresh-skip 7, home-design 28, list-order PASS, mark-all-present 12, profile-home 15, ref-picker 15. Build label: Build 35 in both apps. demo-walkthrough.md: the Home beats rewritten for the hero (headline figure in the top band); build references point at Build 35. devpost-text.md checked — no stale design claims (it never described the old chrome).

## Phase 36 addendum

Trigger (Joseph, verbatim): "Add entries and record payment have different buttons but then go on again to appear in each other. Make your mind up." He was right: Build 34 gave payments their own door, but Paid Now still lived inside the goods form — the separation leaked. The decision, made: STRICT SEPARATION. Each door holds only its own kind.

- **Invoice form = goods only.** Paid Now is removed from the batch/invoice form, create and edit modes alike; the summary is one line, "Total for goods: ₦…". Saving an order writes credit lines and nothing else. An emptied edit-save deletes only the order's credits; its warning reads "Saving removes the goods in this order. Its payment is not touched." when the order carries a payment. Delete Order deletes the order's credits only, with a payment-aware confirm that names the surviving payment and where to delete it.
- **Legacy handled honestly.** Orders written by Builds 25–34 may carry a payment entry stamped with the order. That entry keeps its stamp and the order card still displays its "Paid — ₦…" line (display unchanged), but the order form never reads it for writing: an edit-mode save of such an order leaves the payment entry byte-for-byte as it was (suite-asserted in orders, batch-flow and the new strict-separation suite).
- **Record Payment = money only, now with edit mode.** Opening any payment entry — the order card's Paid line, a payment row in Entries, a payment line on the customer page — opens the payment form pre-filled (customer locked, Amount, Date); Save updates the entry in place (stamp, customer and kind untouched); a quiet "Delete payment" inside (standard confirm) removes it. Payment-only entries (an advance with no goods) edit wholly through this form. Two micro-fixes rode along: the payment form no longer renders its own heading when a view header already names it, and an order card's Edit action opens the goods form even when the group's first record is its payment.
- **The rule, asserted.** The invoice form renders no payment field; the payment form renders no item field — asserted in the DOM across orders, batch-flow, payment-paths and strict-separation, and at source level (no "Paid Now" string remains in GbeseBook's app.js).
- **Suite re-points (declared, none deleted).** orders: the batch save now writes goods only, with the ₦200,000 stamped payment seeded directly as the legacy shape; Paid-line taps open the payment form; the Phase 32 "clearing Paid Now removes the payment" behaviour re-pointed to the payment form's Delete payment; Delete Order and the emptied save now assert the payment survives; the summary's payment lines are asserted absent. batch-flow: part-payments in sections A, D and E re-pointed through Record Payment (the payment takes its own stamp — Adaeze's payment is her Order #2, her second goods save Order #3); its `until` helper does not await async predicates, so the Bala payment wait keys on the form closing, the reliable sync signal. payment-paths: the belt-and-braces section inverts — an untouched invoice save is now refused ("Add at least one item before saving.") and writes nothing. detail-header: the edit form's Delete action may be Delete Order, Delete Entry or Delete payment (whichever door the entry opens) — the quiet-red-text styling assertion is unchanged. NEW suite strict-separation (22 assertions): the two doors' field purity, zero payments from an order save, one payment with its own stamp from Record Payment, the legacy order end-to-end (display, untouched edit, payment-form edit and delete), balances throughout.
- **Process note.** Product code written by the Kiro CLI in supervised sessions (the GbeseBook separation; a two-item fix session; the ClassRegister label), every diff audited line by line; suites written directly. The known GbeseBook adversarial flake appeared once in the full battery and passed on re-run (77 assertions), as on Builds 34–35.
- **Tests.** Full battery: all 35 suites green. GbeseBook (22): adversarial 77, backup-roundtrip PASS, balance invariant PASS (300 operations, 1,806 assertions), balance-words 38, batch-flow PASS (65 assertions), delete-cascade 20, delete-guard 13, detail-header 32, form-polish PASS, fresh-boot 11, fresh-skip 6, home-design 33, list-order PASS, orders PASS, payment-paths 19, profile-home 18, ref-picker 25, statement-layout 32, strict-separation 22, tap-audit 4, validation-boundaries 55, whatsapp-reminder PASS. ClassRegister (13): unchanged code except the build label — adversarial 52, attendance-edit 17, backup-roundtrip PASS, delete-cascade 14, delete-paths 11, edit-paths 22, fresh-boot 10, fresh-skip 7, home-design 28, list-order PASS, mark-all-present 12, profile-home 15, ref-picker 15. Build label: Build 36 in both apps. demo-walkthrough.md: the GbeseBook beat is now two taps — save the goods, then Record Payment — landing on the same ₦2,000 state; build references point at Build 36.

## Phase 37 addendum

Triggers (Joseph, verbatim): "GbeseBook should not be limited to the naira btw. It's money. Worldwide usage is expected." — "Maybe someplace in settings, theme choice, currency too." — "Settings can fall under same menu where profile is chosen from. Not that you go give it some giant bubble on the main page again." — "Applied throughout skelekit." — "Through Kiro."

- **RECOVERY NOTE — read first.** This phase was recovered, not run clean. The previous session built the whole phase and ended mid-build WITHOUT committing or reporting: the work sat uncommitted in the working tree (three new kit modules, eleven modified files, three new suites). The recovery audited the full diff file by file against the spec before trusting any of it. Audit outcome, plainly: the implementation was COMPLETE and sound in its architecture — kit/money.js, kit/theme.js, kit/settings.js, the disc menu in kit/profile.js, the money delegation in kit/reports.js and kit/forms.js, both apps' wiring, the schema change, the dark token set, and the three new suites all matched the spec. Two defects were found and fixed: (1) the backup line in Settings was a paraphrase ("…Download a backup file to keep it safe.") where the spec's line is verbatim — "Your book lives on this phone only. Use Backup to keep a copy." — restored exactly, in a supervised Kiro session on kit/settings.js (its first attempt hit ModelRegistryUnavailableError; the retry landed the edit before a connection reset, and the diff was verified to be that one line); (2) four existing suites had not been re-pointed to the phase's own moves — backup-roundtrip in both apps still waited for the backup section in its old home, and home-design in both apps still expected the disc to open the Profile view directly instead of the new menu — all four re-pointed (the record, written directly) and passing. Nothing was rebuilt beyond the one line; nothing of the uncommitted work was discarded.
- **Currency — the owner's setting, never the app's assumption.** GbeseBook's schema profile declares a `currency` field (type: select, after Shop Name; generated mirror and CHANGELOG updated; the profile form itself skips select fields — the field is edited in Settings, not in the identity form). kit/money.js is the one owner of money formatting: the world list (NGN ₦ default, USD $, GBP £, EUR €, GHS GH₵, KES KSh, ZAR R, INR ₹, PKR ₨, BDT ৳, PHP ₱, IDR Rp, CAD $, AUD $, JPY ¥), setCurrency/currencySymbol/formatMoney. kit/reports.js and kit/forms.js delegate to it; GbeseBook's app.js formats through the kit; the ₦ sweep is grep-clean — the only '₦' literal in product code is the currency table itself (suite-asserted). One currency per book: amounts are plain numbers in the owner's currency — no conversion, no per-entry currency, and the suite asserts none. Changing the currency in Settings saves it into the profile, re-renders the app at once (Home headline, customer figure, order cards, statement, WhatsApp reminder — all asserted in $ after a switch), persists across boot (applied from the profile at startup), rides the backup payload with the other profile values, and a restore applies the payload's currency (asserted end to end through the Settings file input: EUR payload onto a GBP book lands €). ClassRegister declares no currency and its Settings shows none (asserted).
- **Settings — behaviour's one home, behind the disc menu.** A Settings view in both apps holds: Currency (GbeseBook only, rendered only when the schema's profile declares a select field), Theme, and Backup & Restore — moved here as its ONE home: the old sections are deleted from GbeseBook's Reports view and ClassRegister's Summary view, download/restore logic and all (suite-asserted absent there, present here). The line "Your book lives on this phone only. Use Backup to keep a copy." sits in Settings above the backup actions; it no longer appears in the Profile form or the setup view (asserted). Settings is reached ONLY through the header disc's compact menu: the disc now opens a menu (identity at top — disc, owner name, shop/school name; then quiet Profile and Settings rows) that toggles on the disc and dismisses on tap-away or Escape. The HARD RULE is suite-asserted in both apps: the Home view contains NO Settings element, tile, bubble or row. The Profile view keeps identity + edit only.
- **Theme — the device's preference, not book data.** Light / Dark / Follow device, on Build 35's token system: kit/theme.js stores the choice in localStorage under its own per-app key (never in the backup payload — asserted by its absence from the export shape), applies instantly via the data-theme attribute ("Follow device" removes the attribute and lets prefers-color-scheme decide). kit/shell.css gains the full dark token set under [data-theme="dark"] and the same set under the prefers-color-scheme media query, plus a print reset so a dark-themed phone still prints light. Contrast is not eyeballed: both settings-theme suites compute WCAG ratios from the stylesheet's own hex tokens and assert ≥ 4.5 for the text/secondary/danger/accent pairs on surface and background in BOTH themes, plus white on the hero's deep end.
- **Design rules.** New rule 29 (identity in Profile, behaviour in Settings, Settings behind the disc menu and never on Home; theme is a device preference; money is worldwide — the currency is the owner's setting). Rule 22 amended (the storage-truth line lives in Settings now) and rule 25 amended (the disc opens the menu, not the Profile view directly).
- **Tests.** Three new suites: GbeseBook currency-settings (22 assertions), GbeseBook settings-theme (26), ClassRegister settings-theme (27 — including NO currency section). Re-pointed: profile-home and fresh-boot in both apps (disc menu; the storage-truth line's move), home-design and backup-roundtrip in both apps (see the recovery note). Full battery: all 37 suites green. GbeseBook (23): adversarial 77, backup-roundtrip 12, balance invariant PASS (300 operations, 1,806 assertions), balance-words 38, batch-flow PASS, currency-settings 22, delete-cascade 20, delete-guard 13, detail-header 32, form-polish PASS, fresh-boot 11, fresh-skip 6, home-design 33, list-order PASS, orders PASS, payment-paths 19, profile-home 20, ref-picker 25, settings-theme 26, statement-layout 32, strict-separation 22, tap-audit 4, validation-boundaries 55, whatsapp-reminder PASS. ClassRegister (14): adversarial 52, attendance-edit 17, backup-roundtrip 11, delete-cascade 14, delete-paths 11, edit-paths 22, fresh-boot 10, fresh-skip 7, home-design 28, list-order PASS, mark-all-present 12, profile-home 16, ref-picker 15, settings-theme 27. Build label: Build 37 in both apps. demo-walkthrough.md: the Settings beat is in the GbeseBook script (disc → menu → Settings: currency, theme, backup) and the front matter describes the disc menu; build references point at Build 37. devpost-text.md checked — no stale currency or settings claims.
