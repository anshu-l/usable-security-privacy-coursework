# The Dataset, Explained

A plain-language, visual walkthrough of the seven CanteenGo study
participants: who they are, what they were asked to do, how easy each of
them found every task, and what their survey scores mean — built so the
dataset can be understood at a glance without reading the full report.

This is a companion piece, not a replacement for any other deliverable.

**Previously** this page explained a *fabricated* first-draft dataset. That
dataset no longer exists: it was replaced by real responses from seven
participants collected on 15 September 2026, and this page was rewritten
around them. The framing changed too — because every participant completed
every task, the page now leads with **ease ratings and error counts** rather
than pass/fail outcomes, since success alone separates nobody.

## Run it
Open `index.html` in any browser. No build step, no dependencies.

## Published version (live link)
https://claude.ai/code/artifact/4017d007-82c9-4ad9-8a18-725cc7b4a3ff

> This URL still hosts the pre-interview version. It needs re-publishing to
> match the current file.

## Source of truth
Every number on this page is copied from, and must stay consistent with:
- `../research/data_task_performance.csv` (outcomes, times, errors, ease ratings)
- `../research/data_survey_responses.csv` (SUS and custom items)
- `../research/analysis_results.json` (output of `../research/analyze.py`)
- `../research/raw_form_responses.csv` (the unedited form export)

The per-participant values are written into the HTML by hand rather than
computed in the browser, so if the CSVs are ever replaced this page must be
updated to match.

## Honesty notes carried on this page
The page states, rather than hides, that timings were self-reported instead
of measured, that the sample is homogeneous (all undergraduates, all
existing food-app users), and that the study produced **no accessibility
data** — so no accessibility claim is made anywhere. These match the
Limitations section of the report and the data-quality notes in
`../research/02_participants.md`.
