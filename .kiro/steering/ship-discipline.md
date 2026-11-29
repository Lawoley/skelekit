---
inclusion: always
---

# Steering — Ship Discipline (gates, evidence, claims)

1. **Gates before features.** The submission gates are: MIT LICENSE present, `.gitignore` does not match `.kiro`, both app folders exist with their fixed names, both schema files present. Before starting any feature task, confirm the gates still hold. If a gate is broken, fixing it IS the task — stop and do that first.
2. **Evidence first.** A task is done only when its verification artifact exists and has been seen: test output, a browser check, a file listing. "I implemented it" is not done. If you cannot produce the artifact, the task is not finished — say what is missing instead of claiming completion.
3. **Claims rule.** The README, app descriptions and any write-up may claim only features that exist in the built files. Every claim must trace to a file or a test that proves it. If a feature was cut or never built, it is not mentioned — not even as "coming soon".
4. **Attack your own headline claims before anyone else does.** Before the build is called finished, one dedicated pass tries to BREAK the two claims this entry stands on: (a) a GbeseBook balance can never disagree with its entries — attack it with edits, deletes and re-saves, not just fresh adds; (b) Reanimate regenerates the right app when its schema changes — attack it by changing one app's schema and confirming the other app is untouched. Record what was tried and what happened. A claim that breaks is fixed, or the claim is dropped from every description.
5. **Score before submit.** Before submission, score the build 1–5 on the five judging criteria — Potential Impact, Technological Implementation, Design, Innovation/Idea, Presentation — with one line of evidence for each score. Any criterion under 3 gets a fix task or an honest note. Never submit unscored.
