# ClassRegister — Requirements

Proof app 2 for SkeleKit (Skeleton Crew) — a genuinely different user, logic and output from GbeseBook, raised from the same skeleton. Built entirely from `schemas/classregister.schema.md` on the kit in `kit/`. The schema is the source of truth for entities, fields and rules.

## The user

A rural primary school teacher keeping a class register and score book on paper: a roster, daily attendance ticks, continuous-assessment scores, and — at term's end — a weekend of manual arithmetic to produce averages and grade bands for every student.

## Requirements (v2.0 scope — nothing beyond this list)

1. **Roster.** Add students (name, optional gender, optional admission number) and subjects (name). List the class.
2. **Daily attendance.** Pick a date (defaults to today), walk the roster, mark each student present or absent. Re-opening the same date shows the saved marks and allows corrections.
3. **Scores.** Record a score for a student in a subject for a named assessment (e.g. "Test 1", "Mid-term"), 0–100. Out-of-range scores are refused by the data layer.
4. **Computed results.** For each student: attendance percentage, average score across their scores, and grade band (A = 70–100, B = 60–69, C = 50–59, D = 45–49, E = 40–44, F = 0–39). All computed at read time — correct a score and every average and band updates immediately. No average is ever typed in.
5. **Class summary.** Every student with attendance %, average and grade band, best average first — the term-end table, with none of the manual arithmetic.
6. **Attendance summary.** For a chosen date: how many present, how many absent.
7. **Fully offline.** Everything works in airplane mode, no account, with the always-visible indicator that records are saved in this browser.

## Explicitly out of scope (decided during planning)

- A printable per-student term report sheet is a **stretch goal only** — build it only if requirements 1–7 are fully working and time remains. Note (3 Dec 2026): the per-student term report was built later, once requirements 1–7 were working (see VERIFY.md, rule 55).
- No promotion/term management, no parent messaging, no multi-class support beyond naming students in one roster.

## Acceptance (plain-English)

- Fresh install → add 3 students and 2 subjects → mark today's attendance (2 present, 1 absent) → enter scores 80 and 60 for one student → her average reads 70 and her band reads A; the class summary shows her on top.
- Correct the 60 to 40 → average reads 60, band reads B, with no manual recalculation anywhere.
- All of the above with the phone in airplane mode.
