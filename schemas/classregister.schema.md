# ClassRegister — Schema

A rural primary school teacher's register and score book: class roster, daily attendance, continuous-assessment scores, and automatically computed averages and grade bands — replacing the weekend of manual arithmetic at the end of every term. Fully offline.

The YAML block below is the single source of truth. Everything in the app is generated from it.

**Scope:** roster + attendance + scores + averages/grade bands. A printable per-student term report sheet is a **stretch goal only** and is deliberately NOT defined as a report below.

**Note:** the per-student term report was built later as an app feature. It is not defined as a report in this schema.

```yaml
app: classregister
title: ClassRegister
version: 1

entities:
  - name: Pupil
    title: Student
    fields:
      - { name: firstName, type: text, required: true }
      - { name: lastName, type: text }
      - { name: gender, type: enum, values: [female, male], required: true }
      - { name: admissionNo, type: text }
      - { name: email, type: email }
      - { name: dateOfBirth, type: date }
      - { name: guardianName, type: text }
      - { name: guardianPhone, type: phone }
      - { name: notes, type: text }
      - { name: picture, type: text, system: true }
    computed:
      - name: attendancePercent
        from: Attendance
        rule: "100 x (Attendance rows for this student with status = present) / (all Attendance rows for this student); empty if the student has no attendance rows"
      - name: averageScore
        from: Score
        rule: 'score percentage: 100 x (sum of Score.score over all Score rows for this student) / (sum of Score.maxScore over all Score rows for this student); empty if the student has no scores'
      - name: gradeBand
        from: Score
        rule: "from averageScore: A = 70-100, B = 60-69, C = 50-59, D = 45-49, E = 40-44, F = 0-39; empty if the student has no scores"
      - name: subjectAverage
        from: Score
        rule: "mean of Score.score for this student in one chosen subject; used by the student summary view"

  - name: Subject
    title: Subject
    fields:
      - { name: name, type: text, required: true }
      - { name: description, type: text, showOptional: true }

  - name: Attendance
    title: Attendance
    fields:
      - { name: pupil, type: ref, target: Pupil, required: true }
      - { name: date, type: date, required: true, default: today }
      - { name: status, type: enum, values: [present, absent], required: true }
      - { name: session, type: text, system: true }
      - { name: term, type: text, system: true }
    unique:
      - [pupil, date]

  - name: Score
    title: Score
    fields:
      - { name: pupil, type: ref, target: Pupil, required: true }
      - { name: subject, type: ref, target: Subject, required: true }
      - { name: assessment, type: text, required: true }
      - { name: score, type: number, required: true, min: 0, max: 100 }
      - { name: maxScore, type: number }
      - { name: typeId, type: text, system: true }
      - { name: auto, type: boolean, system: true }
      - { name: session, type: text, system: true }
      - { name: term, type: text, system: true }

relations:
  - { from: Attendance.pupil, to: Pupil }
  - { from: Score.pupil, to: Pupil }
  - { from: Score.subject, to: Subject }

profile:
  fields:
    - { name: teacherName, label: "Teacher Name" }
    - { name: schoolName, label: "School Name", display: true }
    - { name: className, label: "Class" }
    - { name: classArm, label: "Class Arm", showOptional: true, attach: true }
    - { name: session, label: "Academic Session", type: chooser }
    - { name: term, label: "Term", type: select, values: [First, Second, Third], lineSuffix: " Term" }
  secondLine: [className, classArm, term, session]
reports:
  - name: classSummary
    title: "Class summary"
    source: Pupil
    shows: "every student with their attendancePercent, averageScore and gradeBand"
    order: "averageScore, highest first"
  - name: attendanceSummary
    title: "Attendance summary"
    source: Attendance
    filter: "date = selected date"
    totals: "number present; number absent"
```

## Notes for the builder

- **Averages and grade bands are computed fields** — calculated at read time from the stored scores, never typed in, never stored. A teacher corrects a score and every average and band is right immediately.
- Attendance is marked per student per day: pick the date, walk the roster, tap present/absent.
- Grade bands (Nigerian scheme): A = 70–100, B = 60–69, C = 50–59, D = 45–49, E = 40–44, F = 0–39.
- Scores are 0–100 (`max: 100` in the schema). The data layer must refuse a score outside that range.
