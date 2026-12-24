# CanteenGo — Participant Questionnaire Pack

This folder holds the **complete set of questions asked of a study
participant**, pulled together from `research/01_research_instrument.md`
and `protocol/study_protocol.md` into one fillable form
(`response_template.md`), so a real response can be collected and hand it
back for the project to be updated.

## How to use this

1. Make a copy of `response_template.md` per participant (e.g.
   `response_P1_yourname.md`), or just send the filled-in answers back in
   chat/as a file — either works.
2. Fill in every field. Part B (the task-based test) is best done by
   actually opening `../prototype/index.html` and attempting each task,
   but a realistic description of what would happen is also usable.
3. Hand back the completed set (7–8 of these total). Each one gets folded
   into the project — see "Where each answer goes" below.

## Where each answer goes

| Part | Question(s) | Raw storage | Computed by | Shows up in |
|---|---|---|---|---|
| A — Pre-study (D1–D10) | Demographics, habits, comfort, payment pref., frustration, privacy concern, accessibility, trust drivers | `research/data_prestudy_demographics.csv` (structured) + `research/02_participants.md` (D7/D9/D10 as prose) | — | Report §1 (framing/quotes), §5 (participant table), `03_quantitative_analysis.md` §4 (sample averages) |
| B — Task test (T1–T6) | Outcome, time, errors, notes, ease rating, confusion | `research/data_task_performance.csv` (one row per task) | `research/analyze.py` — per-task clean-success %, completion %, avg time, error totals | `03_quantitative_analysis.md` §1, Report §6, Miro board heatmap/priority matrix, explainer page heatmap |
| C1 — SUS (10 items) | Standard usability scale | `research/data_survey_responses.csv` (SUS1–SUS10) | `analyze.py` — SUS score (0–100) | `03_quantitative_analysis.md` §2, Report §6, explainer SUS chart |
| C2 — Custom trust items (C1–C6) | Trust, clarity, control, tracking, data understanding, daily comfort | `research/data_survey_responses.csv` (C1–C6) | `analyze.py` — per-item averages | `03_quantitative_analysis.md` §3, Report §6, explainer chart |
| C3 — Open debrief (5 Qs) | Frustration, favorite thing, payment trust, data-use concerns, one change | Quoted directly, no CSV | — (manual synthesis) | `04_qualitative_analysis.md` (theme evidence/quotes), Report §7/§9/§10, Miro affinity-map sticky notes |

**Downstream ripple effects of any one participant's answers:** a new/changed
response can shift the six qualitative *themes* in
`04_qualitative_analysis.md` (their evidence, priority, even whether a
theme still holds at n=7/8), the SUS mean/SD narrative in
`03_quantitative_analysis.md` §2, the traceability table in Report §9, the
conclusions in §10, and the recommendation ordering in §11 — not just the
raw numbers. The prototype (`prototype/`) and protocol
(`protocol/study_protocol.md`) are the fixed artifact being tested; they
are not derived from participant answers and should not change because of
one.

## Files here
- `response_template.md` — the blank form, one copy per participant.
