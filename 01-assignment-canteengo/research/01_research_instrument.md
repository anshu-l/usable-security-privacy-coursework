# Primary Research Instrument

Project: CanteenGo, a mobile ordering app for a university campus canteen
(food-court model with multiple vendor stalls).

**Method as executed:** a structured, task-based walkthrough of the
clickable prototype, administered as a single online form. Each participant
worked through the same six tasks (T1–T6) on the prototype and recorded, for
every task, the outcome, an estimated time, an error count, a free-text
description of what happened, an ease rating, and anything that confused
them. Before the tasks they completed a ten-item background questionnaire;
afterwards, the standard ten-item System Usability Scale, six custom
trust/privacy items, and five open debrief questions. Seven participants
completed it on 15 September 2026.

This blends behavioural data (outcome, time, errors), attitudinal data
(Likert ratings) and qualitative data (free-text descriptions and debrief
answers) in a single pass, which is the most that can reasonably be
collected from a low-fidelity prototype in one short session per person.

## How this differs from the originally designed protocol, and why it matters

`../protocol/study_protocol.md` was written as a **moderated, in-person
think-aloud** study, in which a researcher reads each task aloud, times it
with a stopwatch, and records errors by observation. What actually happened
was a **self-administered walkthrough with self-reported measurements**. The
task definitions, success criteria and questionnaire items are unchanged;
the measurement procedure is not. Three consequences follow, and they are
treated as real limitations rather than hidden:

1. **Times are estimates, not measurements.** This is visible in the data:
   P1 reported 45 seconds for four consecutive tasks and 60 for two more.
   Because of this, `03_quantitative_analysis.md` reports medians alongside
   means and treats timing as an ordinal signal ("which task took longest")
   rather than a precise quantity.
2. **Errors are self-classified.** Participants decided for themselves what
   counted as an error or as "success with difficulty", and they applied
   those labels inconsistently — P2 recorded "success with difficulty" on T2
   while also rating it 5/5 for ease with nothing confusing. Outcome
   categories are therefore interpreted alongside the free text, never on
   their own.
3. **Some answers describe an expected app rather than the actual
   prototype.** Several participants referred to a price *slider*, a
   bottom-sheet cart, haptic feedback, restock timers and token formats
   (`#A-42`, `#B-18`) that this prototype does not contain. Every
   participant is a habitual Swiggy/Zomato user, so these are imported
   mental models. They are **excluded from behavioural claims** (we do not
   assert a participant used a control that does not exist) but **retained
   as expectation data**, because a consistent expectation that the product
   fails to meet is a genuine design finding — see Theme 6 in
   `04_qualitative_analysis.md`.

A moderated round would fix (1) and (2) and is the first recommendation for
the next study iteration.

---

## Part A — Pre-study background questionnaire

| # | Question | Type |
|---|---|---|
| D1 | What is your age and current role/year? | Open |
| D2 | How many times per week do you typically visit a campus canteen or food court? | Numeric |
| D3 | On a typical day, how much time do you have for a meal/snack break? | <15 / 15–30 / 30–45 / 45–60 / 60+ min |
| D4 | How comfortable are you using mobile apps in general? | Likert 1–5 |
| D5 | Have you used a food-ordering app before? If yes, which? | Open |
| D6 | What is your preferred payment method for small campus purchases (under ₹150)? | Cash / Campus Wallet / UPI / Card / Other |
| D7 | What frustrates you most about ordering food on campus today? | Open |
| D8 | How concerned are you about apps storing your payment or personal information? | Likert 1–5 |
| D9 | Do you have any accessibility needs that affect how you use a mobile app? | Open, optional |
| D10 | What would make you trust a new campus app with your payment details? | Open |

Responses: `data_prestudy_demographics.csv` (structured fields); D7, D9 and
D10 are quoted in full per participant in `02_participants.md`.

**D6 and D10 turned out to be the two highest-yield questions in the
instrument.** D6 established that nobody in the sample prefers a campus
wallet, which invalidated the prototype's default payment method; D10
produced seven independent, specific and largely convergent trust
conditions, which drove the payment and login redesign (Theme 3).

---

## Part B — Task-based walkthrough

Six tasks on the prototype. Full prompts, success criteria and expected step
sequences: `../protocol/study_protocol.md`.

| Task | Goal | Flow exercised |
|---|---|---|
| T1 | Find a vegetarian item under ₹60 at Dosa Corner | Browse → search/filter |
| T2 | Add an item to cart, then change quantity to 2 | Item detail → cart |
| T3 | Try to order a sold-out item and decide what to do next | Unavailability / error state |
| T4 | Complete checkout and confirm the order | Cart → checkout → payment → confirmation |
| T5 | Find the pickup token and check the live order status | Order tracking |
| T6 | Find where stored payment info or order history can be viewed/cleared | Profile / privacy controls |

Recorded per task: outcome (Success / Success with difficulty / Failure
recovered / Failure), time in seconds, error count, what happened, ease
rating (1–5), and what was confusing.

Results: `data_task_performance.csv`.

**Instrument change carried forward:** the ease rating is now stored as its
own column (`ease_rating`) and aggregated by `analyze.py`. The earlier draft
of this instrument collected it on paper but never recorded it in the
dataset, so it could not be analysed. It turned out to separate the tasks
more cleanly than the outcome categories did — T6 scored 4.00 and T3 scored
4.14 against 5.00 for T2 — precisely because participants were willing to
call a task "Success" while still rating it difficult.

---

## Part C — Post-study questionnaire

### C1. System Usability Scale (SUS)
Standard ten-item instrument (Brooke, 1996 — see `05_secondary_research.md`,
S2), 5-point agreement scale, used unmodified so the resulting score is
comparable to published benchmarks.

1. I think that I would like to use this system frequently.
2. I found the system unnecessarily complex.
3. I thought the system was easy to use.
4. I think that I would need the support of a technical person to be able to use this system.
5. I found the various functions in this system were well integrated.
6. I thought there was too much inconsistency in this system.
7. I would imagine that most people would learn to use this system very quickly.
8. I found the system very cumbersome to use.
9. I felt very confident using the system.
10. I needed to learn a lot of things before I could get going with this system.

### C2. Custom usable-security / privacy and trust items
Added because this is a usable security and privacy study, not a pure
visual-UX study. Same 1–5 agreement scale.

- C1 — I trust this app to handle my payment information securely.
- C2 — It was clear at every step what would happen next.
- C3 — I felt in control and could easily undo or cancel an action.
- C4 — The order status/tracking information was clear and reassuring.
- C5 — I understood what data the app stores about me and my orders.
- C6 — I would feel comfortable using this app daily for my campus meals.

### C3. Open-ended debrief
- What frustrated you the most during this session?
- What did you like the most?
- Would you trust this app with your payment information? Why or why not?
- Is there anything about *how your data is used* that you'd want to know before using this for real?
- What is one thing you'd change first?

Responses: `data_survey_responses.csv` (Likert data); debrief answers are
quoted throughout `04_qualitative_analysis.md`.

**The debrief carried more weight than the Likert items.** C1–C6 produced a
narrow band of 3.43–4.71 with almost no variance between participants, which
tells you very little on its own. The open questions, by contrast, produced
seven distinct and specific data concerns and four independent feature
requests for the same defect. The "what is one thing you'd change first"
question was the single most productive item in the entire instrument and
should be kept verbatim in any future round.

---

## Design rationale

- **SUS unmodified** so the result (85.4) is benchmarkable against the
  published ~68 average (S2/S8) instead of being an arbitrary in-house score.
- **Task-based walkthrough rather than a survey alone**, because the flow
  being tested is procedural; problems like "the card looks tappable but the
  button inside is disabled" only appear when someone actually attempts the
  task (S1).
- **Custom C1–C6 items** because a usable-security course requires evidence
  about whether users understood and trusted how their money and data were
  handled, not only whether the flow was easy (S5).
- **Open debrief** to capture the *why* behind the ratings. This is where
  the study's two strongest findings actually came from; without it the
  dataset would have read as "everything is fine, SUS 85".
