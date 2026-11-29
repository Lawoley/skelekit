---
inclusion: always
---

# Steering — Schema First (the kit's first law)

1. **The schema file is the single source of truth.** Every entity, field, validation rule, computed field and report in an app comes from `schemas/<app>.schema.md`. If it is not in the schema, it does not exist in the app.
2. **Never invent a field.** When writing app code, if a field or entity seems needed but is not in the schema, STOP and say so. Do not add it to generated code, do not store it, do not render it. The fix is always: edit the schema first, then regenerate.
3. **Generated code mirrors the schema exactly.** `apps/<app>/generated/schema.js` must match the YAML block of `schemas/<app>.schema.md` — same entities, same fields, same rules, same order. If they disagree, the schema file wins.
4. **Validation lives in the schema and is enforced twice:** in the generated form (so the user sees the problem) and in the data layer (so no code path can save an invalid record). Never enforce a rule in only one place, and never hard-code a rule that is not in the schema.
5. **Computed fields are computed, never stored.** A balance, an average, a percentage is calculated at read time from stored records. Never write a computed value into a table, and never let a form edit one.
6. **Change flow is one-directional:** schema file → regenerate `generated/` → hand-written wiring adapts if needed. Never edit a file inside `generated/` by hand; it carries a GENERATED header and will be overwritten.
