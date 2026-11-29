---
inclusion: always
---

# Steering — Folder Discipline

1. **The kit is app-agnostic.** Code in `kit/` must never mention GbeseBook, ClassRegister, customers, pupils, or any app's domain words. If kit code needs an app-specific value, it reads it from the schema.
2. **The two apps never share code directly.** `apps/gbesebook/` must never import from `apps/classregister/` or the reverse. Shared behaviour belongs in `kit/`; both apps import from `../../kit/`.
3. **Generated code lives only in `apps/<app>/generated/`** and always carries the header `// GENERATED FROM schemas/<app>.schema.md — do not edit by hand.` Hand-written code never goes in `generated/`; generated code never goes anywhere else.
4. **One app's files stay in that app's folder.** When working on GbeseBook, do not open, edit or "quickly fix" ClassRegister files, and vice versa. If a change seems to need both, it belongs in `kit/` or in both schemas — say so first.
5. **Schemas live in `schemas/` at the repo root** — never inside an app folder, never inside `.kiro/`.
6. **`.kiro/` is a deliverable.** Specs, steering and hooks live there. It must never be added to `.gitignore`, and `.gitignore` must never contain a pattern that matches it.
7. **Names are fixed:** app folders are `apps/gbesebook/` and `apps/classregister/`; schema files are `schemas/gbesebook.schema.md` and `schemas/classregister.schema.md`. Do not rename, abbreviate or "improve" them.
