# ClassRegister — Design & Tasks

## Design notes

- **Views:** Pupils (roster) · Subjects · Attendance (date picker + roster with present/absent toggles) · Scores (entry form + list) · Class Summary. Bottom tab bar; `kit/shell.css` throughout.
- **Attendance UX is the heart of this app:** one screen, one date, the whole roster, one tap per pupil to flip present/absent. Saving is automatic per tap through the data layer (an Attendance row per pupil per date; re-marking updates the existing row, never duplicates it).
- **Scores:** the form picks pupil and subject from searchable pickers (schema `ref` fields), names the assessment, and takes a 0–100 score. The schema's `min`/`max` rules are enforced in the form and again in the data layer.
- **Averages and bands** come only from `withComputed` — the class summary renders `attendancePercent`, `averageScore` and `gradeBand` straight from the data layer.
- All data access goes through `apps/classregister/generated/db.js`. App code never imports Dexie directly. This app never imports anything from `apps/gbesebook/`.

## Tasks (in order — after GbeseBook works end-to-end; that ordering is the Skeleton Crew reuse evidence)

- [ ] **C1. Generated layer.** `generated/schema.js` mirroring `schemas/classregister.schema.md`, plus generated `db.js` and `forms.js` — produced by the same kit code that produced GbeseBook's, with no kit changes. Note the elapsed time in the build log: raising app 2 fast is the category evidence.
- [ ] **C2. Roster + subjects.** Pupil and subject lists and forms.
- [ ] **C3. Attendance.** Date picker + roster marking screen with per-tap save and same-date correction.
- [ ] **C4. Scores.** Score entry form and per-pupil score list.
- [ ] **C5. Class summary + attendance summary.** Both from the schema's report definitions via `kit/reports.js`.
- [ ] **C6. PWA + acceptance.** Manifest + service worker; run the acceptance script in requirements.md in airplane mode.
- [ ] **C7. (STRETCH — only if C1–C6 are done and verified.)** Printable per-pupil term report from the report engine.
