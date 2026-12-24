# Quantitative Analysis (n = 7)

All figures are computed from `data_task_performance.csv` and
`data_survey_responses.csv` by `analyze.py`; machine-readable output is in
`analysis_results.json`. Timings are participant-reported estimates rather
than stopwatch measurements — see `01_research_instrument.md` — so medians
are reported alongside means and timing is used to rank tasks, not to make
precise claims.

## 1. Task performance

| Task | Clean success | Success w/ difficulty | Completion | Avg. time (s) | Median (s) | Errors | Avg. ease (1–5) |
|---|---|---|---|---|---|---|---|
| T1 — Find veg item <₹60 | 100% | 0 | 100% | 22.4 | 19 | 3 | 4.86 |
| T2 — Add to cart, qty→2 | 85.7% | 1 | 100% | 16.3 | 12 | 0 | **5.00** |
| T3 — Sold-out recovery | **71.4%** | 2 | 100% | 26.9 | 26 | **6** | **4.14** |
| T4 — Checkout + confirm | 100% | 0 | 100% | 23.9 | 21 | 0 | 4.71 |
| T5 — Track order/token | 100% | 0 | 100% | 21.1 | **11** | 4 | 4.71 |
| T6 — Find privacy controls | **71.4%** | 2 | 100% | **33.1** | **30** | 5 | **4.00** |

**Headline figures: 100% completion, 88.1% clean success, zero failures,
18 errors across 42 task attempts, mean ease 4.57/5.**

Every participant completed every task. There were no failures and no task
required researcher intervention. Against the previous draft of this study
this is a substantially stronger result, and it is the first thing that has
to be interpreted carefully rather than celebrated — see §4 on the ceiling
effect.

**The two weak tasks are T3 and T6, and they are weak on every measure at
once**, which is what makes them trustworthy findings rather than noise:

- **T3 (sold-out recovery)** — joint-lowest clean success (71.4%), **the
  highest error count in the study (6)**, and the second-lowest ease rating
  (4.14). It also contains the lowest single ease rating anyone gave any
  task (P7, 3/5). Two participants logged "success with difficulty" here.
  The failure mode is consistent across participants: they reach the item,
  try to act on it, and the interface neither stops them early nor explains
  itself.
- **T6 (finding payment/privacy controls)** — joint-lowest clean success
  (71.4%), **the slowest task by both mean (33.1s) and median (30s)**, and
  **the lowest ease rating in the study (4.00)**. Five of seven participants
  logged at least one error. It was also the slowest or joint-slowest task
  for *five of the seven participants individually* — strictly slowest for
  P4, P5 and P6, and tied with T5 for P1 and P2 — so the ranking is not an
  artefact of one slow outlier. (For P3 and P7 the slowest task was T3, the
  other weak task.)

**T2 is the strongest task** (5.00 ease, zero errors, 12s median) and **T5
has the fastest median (11s)** with unanimous clean success. T5's mean
(21.1s) is pulled up by two outlying self-estimates — P1's 60s and P2's 35s,
against 9–12s for the other five — so its median is by far the more honest
figure.

**T1 and T4 are clean but not frictionless.** Both had 100% clean success,
yet T1 still accumulated 3 errors (P1 browsing without filtering, P3
fighting the price filter) and T4 drew confusion notes from three separate
participants about wallet balance visibility despite nobody making an error.
Error-free is not the same as doubt-free, which is exactly the distinction
the C-items pick up in §3.

## 2. System Usability Scale

| Participant | SUS |
|---|---|
| P4 | 100.0 |
| P3 | 97.5 |
| P6 | 90.0 |
| P7 | 85.0 |
| P2 | 82.5 |
| P5 | 80.0 |
| P1 | 62.5 |

**Mean 85.4, SD 12.5, range 62.5–100.**

The published cross-study average is approximately 68 (Sauro, 2011 — S8), so
this sits roughly 17 points above the benchmark, inside the band usually
labelled "excellent". Six of seven participants scored it 80 or above.

Three things stop this from being a straightforwardly good result:

1. **The sample is homogeneous and self-selected** (§4). Every participant
   is an app-fluent frequent canteen user recruited from the researcher's
   peer group, which is the population most predisposed to rate this design
   well.
2. **The two highest scores come from near-exclusive use of the scale
   endpoints.** P4 answered 1 or 5 on all ten SUS items and P3 on nine of
   ten, against 1–6 endpoint answers for everyone else. Endpoint-only
   responding inflates SUS in the positive direction and reduces the scale's
   discriminating power, so P4's 100 and P3's 97.5 should be read as "very
   positive" rather than as precise measurements.
3. **The lowest scorer is also the least engaged respondent.** P1's 62.5 —
   still above the 68 benchmark's lower neighbours but 22.9 points below the
   sample mean — came with the briefest free-text answers and the coarsest
   timings. His score is not evidence of a usability cliff; his *comments*
   (navigation confusion on T5) are the useful part.

**The distribution is the finding, not the mean.** A score of 85.4 says the
core ordering flow is not where the problems are. It says nothing about the
two specific defects in §1, both of which sit in tasks that participants
still completed successfully — which is precisely why task-level and
attitudinal measures were collected alongside SUS instead of relying on it.

## 3. Custom trust / privacy / clarity items (1–5, n = 7)

| Item | Average | Range |
|---|---|---|
| C4 — Order status/tracking was clear and reassuring | **4.71** | 4–5 |
| C6 — Would be comfortable using this daily | 4.43 | 4–5 |
| C2 — Clear at every step what would happen next | 4.29 | 4–5 |
| C1 — Trust this app with payment information | 4.14 | 4–5 |
| C3 — Felt in control, could undo or cancel | **3.71** | 3–4 |
| C5 — Understood what data the app stores about me | **3.43** | 3–4 |

- **C4 is the highest-rated item (4.71)** and corroborates the task data:
  order tracking is the design's strongest element. Five of seven gave it
  5/5. This is the one result that is consistent across the pre-study
  frustrations (§4), the task data, the debrief answers, and this scale.
- **C5 is the lowest-rated item (3.43)**, and **no participant rated it
  above 4** — the only item where nobody reached 5. This holds even for the
  two participants with the lowest general privacy concern (P3 and P5, both
  3/5 on D8), so it is not an artefact of a few privacy-sensitive people. It
  is a statement about what the interface communicates, not about who the
  users are. It is also the *only* item that is both low and unanimous.
- **C3 is the second-lowest (3.71)** and is easy to overlook. Three
  participants rated it 3/5. No one wrote a debrief comment about undo
  directly, so this is a weaker signal than C5 — but it is consistent with
  two things the free text does show: the sold-out state is a dead end with
  no next action (Theme 1), and there is no way to cancel an order once
  placed. It is recorded here as a flagged design opportunity, not as a
  demonstrated defect.
- **C1 (payment trust) is 4.14 with nobody below 4** — the payment step is
  *not* a trust crisis in this sample. This directly contradicts the earlier
  draft of this study, which treated checkout as the weakest point of the
  design. The real constraint on trust is conditional and structural, and it
  shows up in the debrief rather than in this number (Theme 3).

**The gap between C1 (4.14) and C5 (3.43) is the most informative single
comparison in the dataset**: participants are willing to trust the app with
a *transaction* while being unclear what it retains about them afterwards.

## 4. Sample characteristics and the ceiling-effect problem

| Measure | Value |
|---|---|
| Participants | 7 |
| Age range | 19–22 (all undergraduates) |
| Mean canteen visits/week | **7.9** |
| Mean self-rated app comfort | **4.71 / 5** |
| Mean privacy concern (D8) | 3.71 / 5 |
| Prior food-delivery-app users | **7 / 7** |
| Prefer UPI | 6 / 7 (1 cash, **0 campus wallet**) |

Two of these numbers do most of the interpretive work:

**Mean 7.9 canteen visits per week** means the average participant eats on
campus more than once a day. Friction here is not experienced once; it is
experienced repeatedly, which raises the value of small fixes and makes the
"one screen too many" style of complaint more significant than it would be
for an occasional-use product.

**App comfort 4.71/5 with 7/7 prior food-app experience** is the ceiling
effect. This sample arrived already fluent in the conventions the prototype
uses — filters, steppers, carts, bottom navigation, wallet/UPI checkout — so
a high completion rate and a high SUS are close to the expected result
rather than a discovery. The scores confirm the design does not obstruct
expert users; they cannot tell us whether it works for a first-time app
user, a staff member, or anyone with an accessibility need, because the
sample contains none of those people. **D9 returned "none" or blank from all
seven participants, so this study produced no accessibility data at all.**

This is the study's principal limitation and it is stated again in the
report rather than left here. The practical consequence is that the findings
in §1 and §3 — which come from free text and from the two weak tasks — are
more durable than the headline SUS figure, because they identify defects
that appeared *despite* an expert sample rather than because of a novice one.
