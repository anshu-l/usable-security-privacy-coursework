# CanteenGo — Usability Study Package

Complete deliverable for **CSE 347/547 | DES306/525: Usable Security and
Privacy — Assignment I**. An individual usability study of a Campus Canteen
App concept ("CanteenGo"), built to the spec in `Assignment#1.pdf`.

**The study is based on seven real participants**, tested on 15 September
2026. The prototype was then redesigned around what they said — seventeen
traceable changes, listed in `prototype/README.md`.

## Start here

**The report is the entry point:** [`report/Usability_Study_Report.md`](report/Usability_Study_Report.md)
ties every other artifact together. A polished, navigable HTML version is at
`report/artifact_report.html`.

## Live artifacts (shareable links)

| Deliverable | Link |
|---|---|
| Low-fidelity clickable prototype | https://claude.ai/code/artifact/6cfca620-dc1f-4fb5-b699-5bb48cd61e21 |
| Protocol design / task-flow flowchart | https://claude.ai/code/artifact/35ccb99c-a1f0-4f48-a225-d03911439c10 |
| Visual insight board (Miro-style) | https://claude.ai/code/artifact/6437dfc2-6021-4e1f-8e70-24c3d8320317 |
| Usability Study Report (HTML) | https://claude.ai/code/artifact/94fe5676-1d71-42db-9fe9-d66a31f09791 |
| The dataset, explained (plain-language walkthrough) | https://claude.ai/code/artifact/4017d007-82c9-4ad9-8a18-725cc7b4a3ff |

> **These links host the versions published *before* the September 2026
> interview round.** The local files are the current source of truth and
> need re-publishing to refresh those URLs. They are private (visible only
> from the owning account); use each page's Share button to generate a
> public link for submission.

## Folder structure

```
Assignment#1.pdf                  Official assignment spec (read first)
README.md                         This file
report/
  Usability_Study_Report.md       Full written report — source of truth
  artifact_report.html            Polished HTML version
prototype/
  index.html, styles.css, app.js  Clickable low-fidelity prototype (v2)
  artifact_prototype.html         Same prototype merged into one file
  README.md                       The 17 v2 changes and the evidence for each
protocol/
  study_protocol.md               Task scripts, observation sheet, round-2 changes
  artifact_flowchart.html         Task-flow + protocol diagram
questionnaire/
  README.md                       How each answer flows into the project
  response_template.md            The blank form, one copy per participant
research/
  raw_form_responses.csv          Unedited export of the 7 real responses
  01_research_instrument.md       The instrument, and how it actually ran
  02_participants.md              The 7 participants + every data-cleaning decision
  03_quantitative_analysis.md     Computed statistics
  04_qualitative_analysis.md      Six themes, positive findings, priorities
  05_secondary_research.md        12 sources, each tied to one design decision
  06_literature_review.md         Thematic literature review, 11 more sources
  data_*.csv                      Cleaned dataset (3 files)
  analyze.py                      Recomputes all statistics from the CSVs
  analysis_results.json           Output of analyze.py
miro/
  artifact_insights_board.html    Personas, friction chart, affinity map, SWOT, priority matrix
explainer/
  index.html                      Plain-language walkthrough of the dataset
  README.md                       Notes on how it stays in sync with the data
excalidraw/
  CanteenGo_User_Flow.excalidraw  Hand-drawn wireframe of the prototype screens
```

## What the study found

- **100% task completion, zero failures, SUS 85.4** (vs the ~68 published
  average) — the core ordering flow works for this population.
- **The two weak points are unavailability (T3) and finding privacy
  controls (T6)**, which were worst on every measure simultaneously — lowest
  ease, most errors, and for T6 the slowest task in the study.
- **All seven participants asked a data question** — about retention and
  about who else can see their orders. C5 ("I understood what data is
  stored") was the lowest-rated item and the only one nobody scored 5.
- **Nobody preferred the payment method the prototype defaulted to.** Six of
  seven prefer UPI, one cash, zero the campus wallet.
- **The study produced no accessibility data**, because all seven
  participants reported no accessibility needs. No accessibility claim is
  made anywhere in the report.

## Limitations, stated up front

n = 7 (the assignment minimum). Convenience sampling from the researcher's
peer group produced a homogeneous sample — all undergraduates aged 19–22,
all habitual Swiggy/Zomato users, all self-rating app comfort 4–5/5.
Timings and error counts were self-reported rather than researcher-measured.
Full detail in §13 of the report and in `research/02_participants.md`.

## Reproducing / extending the study

1. Run the study using `questionnaire/response_template.md` and
   `protocol/study_protocol.md` — including the six round-2 protocol changes
   in its §8 (moderate the sessions; recruit beyond the peer group; stop
   naming the payment method in T4).
2. Replace the three `research/data_*.csv` files with the new data, keeping
   the same column schema.
3. Run `python3 analyze.py` inside `research/` to regenerate
   `analysis_results.json`.
4. Update the numbers and quotes in `research/03_quantitative_analysis.md`,
   `research/04_qualitative_analysis.md`, and §5–§7 and §9–§11 of the report.
5. Re-publish the HTML artifacts to refresh the live links.

## Running the prototype locally

Open `prototype/index.html` directly in a browser — no build step, no
server, no dependencies.
