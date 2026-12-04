# ClassRegister — Design & Tasks

## Design notes

- **Views:** Students (roster) · Subjects · Attendance (date picker + roster with present/absent toggles) · Scores (entry form + list) · Class Summary. Navigation is hub-and-spoke: Home is the hub, each view is a spoke reached from Home and returning Home, and there is no tab bar. `kit/shell.css` is used throughout.
- **Attendance UX is the heart of this app:** one screen, one date, the whole roster, one tap per student to flip present/absent. Marks stage as unsaved drafts, kept on the device across a reload and counted nowhere until one explicit Save commits them (design rule 50); the state line reads "Not saved yet" while drafts wait. Saving writes through the data layer (an Attendance row per student per date; re-marking updates the existing row, never duplicates it).
- **Scores:** the form picks student and subject from searchable pickers (schema `ref` fields), names the assessment, and takes a 0–100 score. The schema's `min`/`max` rules are enforced in the form and again in the data layer.
- **Averages and bands** come only from `withComputed` — the class summary renders `attendancePercent`, `averageScore` and `gradeBand` straight from the data layer.
- All data access goes through `apps/classregister/generated/db.js`. App code never imports Dexie directly. This app never imports anything from `apps/gbesebook/`.

## Tasks (in order, after GbeseBook works end to end; ClassRegister was built second, to show that the kit raises a second, different app)

- [x] **C1. Generated layer.** `generated/schema.js` mirroring `schemas/classregister.schema.md`, plus generated `db.js` and `forms.js` — produced by the same kit code that produced GbeseBook's, with no kit changes.
- [x] **C2. Roster + subjects.** Student and subject lists and forms.
- [x] **C3. Attendance.** Date picker + roster marking screen with staged marks, one explicit Save and same-date correction.
- [x] **C4. Scores.** Score entry form and per-student score list.
- [x] **C5. Class summary + attendance summary.** Both from the schema's report definitions via `kit/reports.js`.
- [x] **C6. PWA + acceptance.** Manifest + service worker; run the acceptance script in requirements.md in airplane mode.
- [x] **C7. (STRETCH — only if C1–C6 are done and verified.)** Printable per-student term report from the report engine.
