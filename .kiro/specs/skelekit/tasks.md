# SkeleKit — Tasks

Ordered so a working end-to-end slice exists as early as possible. Do not skip ahead: each task is verified before the next starts. Tasks 1–5 produce a running slice of GbeseBook on the kit; everything after generalises or polishes.

## Phase 1 — The slice (kit core + GbeseBook data layer)

- [ ] **T1. Repo skeleton.** LICENSE (MIT), `.gitignore` (must NOT exclude `.kiro`), `kit/`, `apps/gbesebook/`, `apps/classregister/` folders, schemas and `.kiro` in place.
- [ ] **T2. Schema loader.** Implement `kit/schema.js`: `parseSchema` + `validateSchema` per design.md. Verify: it parses both real schema files and reports no problems; it rejects a deliberately broken schema with a specific message.
- [ ] **T3. Data-layer factory.** Implement `kit/db.js`: `createDb(schema)` with per-entity CRUD, validation on write, timestamps, `withComputed` per design.md.
- [ ] **T4. GbeseBook generated data layer.** Create `apps/gbesebook/generated/schema.js` mirroring `schemas/gbesebook.schema.md`, and `apps/gbesebook/generated/db.js` instantiating `createDb` with it.
- [ ] **T5. Smoke slice.** Minimal `apps/gbesebook/index.html` + `app.js`: on load, add one customer and one credit entry through the data layer, then display the customer's computed balance. Verify in the browser with DevTools → Application → IndexedDB that rows exist. **This is the end-to-end proof the kit works.**

## Phase 2 — Kit completion

- [x] **T6. Form generator.** Implement `kit/forms.js` (`renderForm`, `renderList`) per design.md.
- [x] **T7. Report engine.** Implement `kit/reports.js` (`renderReport` + print stylesheet behaviour) per design.md.
- [x] **T8. Shell styles.** Implement `kit/shell.css`: layout, big touch targets, offline indicator styles, print rules (app chrome hidden when printing).

## Phase 3 — GbeseBook full app

- [x] **T9. GbeseBook wiring.** `apps/gbesebook/app.js` + `index.html`: entity tabs (Customers, Entries), forms and lists from the kit, defaulter view, reports tab (daily summary, defaulter list, customer statement).
- [x] **T10. GbeseBook PWA.** `manifest.webmanifest` + `sw.js`; verify installable and fully usable in airplane mode.
- [x] **T11. Balance invariant check.** A small runnable check (`apps/gbesebook/tests/balance-invariant.js`): generate random customers/entries, then attack the invariant — edit amounts, delete entries, re-save customers — asserting after EVERY operation that each customer's computed balance equals the sum of their surviving entries. Must pass. (This is the entry's only property-based test — it guards the money path.)

## Phase 4 — Reanimate hook

- [x] **T12. Reanimate hook live.** Create the hook per `.kiro/hooks/reanimate.md`. Verify: edit `schemas/gbesebook.schema.md` (add a harmless field), save, watch `apps/gbesebook/generated/` regenerate and `CHANGELOG.md` gain an entry. Then remove the test field and regenerate back.

## Phase 5 — ClassRegister (second proof app)

- [ ] **T13. ClassRegister generated layer.** `apps/classregister/generated/schema.js` mirroring `schemas/classregister.schema.md`, plus its generated `db.js` and forms.
- [ ] **T14. ClassRegister wiring + PWA.** Roster, attendance marking, score entry, averages and grade bands views; manifest + service worker; airplane-mode check.
- [ ] **T15. README.** Run instructions for both apps (one static-server command), what SkeleKit is, and the folder map. Verify from a fresh clone: both apps run from the README alone.

## Phase 6 — Prove it, then score it (ship discipline — never skipped)

- [ ] **T16. Adversarial pass.** Write `VERIFY.md` at the repo root: for each headline claim (balance invariant, Reanimate regeneration, offline usability), record what was done to try to break it and what actually happened. Failures found here get fixed and re-attacked, or the claim is removed from the README and every description.
- [ ] **T17. Self-evaluation.** In `VERIFY.md`, score the finished build 1–5 on Potential Impact, Technological Implementation, Design, Innovation/Idea and Presentation, one line of evidence per score. Any score under 3 gets a fix task or an honest note carried into the submission text.

## Explicitly NOT tasks (cut in win-plan v2 — do not build)
- No custom agent (SkeleSmith). No test-gate hook. No property-based tests beyond T11. No MCP setup unless it slots in during T3 with zero friction. No ClassRegister report printing beyond what T7 gives for free (stretch only).
