# CanteenGo — Usability Study Report

**Course:** CSE 347/547 | DES306/525 — Usable Security and Privacy
**Assignment:** Assignment I (100 points)
**Project:** CanteenGo — a mobile ordering app for a university campus canteen
**Study:** 7 participants, 15 September 2026
**Report type:** Individual usability study, real primary data

---

## Live deliverable links

| Deliverable | Link |
|---|---|
| Low-fidelity clickable prototype (v2) | https://claude.ai/code/artifact/6cfca620-dc1f-4fb5-b699-5bb48cd61e21 |
| Protocol design / task-flow flowchart | https://claude.ai/code/artifact/35ccb99c-a1f0-4f48-a225-d03911439c10 |
| Visual insight board (personas, affinity map, SWOT, priority matrix) | https://claude.ai/code/artifact/6437dfc2-6021-4e1f-8e70-24c3d8320317 |
| This report (polished, navigable version) | https://claude.ai/code/artifact/94fe5676-1d71-42db-9fe9-d66a31f09791 |
| The dataset, explained (plain-language walkthrough) | https://claude.ai/code/artifact/4017d007-82c9-4ad9-8a18-725cc7b4a3ff |

> **Note:** these links host the versions published *before* the September
> 2026 interview round. The local files in this repository are the current
> source of truth and need re-publishing to those URLs.

Local files: `prototype/`, `protocol/study_protocol.md`, `research/`,
`questionnaire/`, `miro/artifact_insights_board.html`, `explainer/`.

---

## 1. Project details

**Product:** CanteenGo, a mobile ordering app for a university
food-court-style canteen with multiple vendor stalls (North Indian, South
Indian, Chinese/Asian, and a café/bakery counter).

**Core problem — stated by every participant in their own words.** Students
have short, fixed breaks, and ordering at a physical counter means queuing
without knowing whether an item is available, what the wait will be, or when
the food is ready. All seven pre-study answers to "what frustrates you most
about ordering food on campus today?" describe exactly this:

> *"Rushing between breaks only to wait in line behind 20 people just to
> punch an order token."* — P3
>
> *"Long physical queues during peak lunch hours, uncertain preparation
> times, and items running out without notice."* — P2
>
> *"Crowded pick-up counters where people shout token numbers over
> background noise."* — P6

**Why it matters:** the average participant eats on campus **7.9 times a
week** — more than once a day. This is repeated friction, not occasional
friction. Because this is a *usable security and privacy* course, payment
trust and data handling are treated as first-class usability concerns, and
the study's two most durable findings turned out to sit exactly there.

**Target users:** university students who eat on campus regularly. The study
sampled seven of them; §13 is candid about who that leaves out.

**Usability objectives:** task completion without assistance; low error rate
through browse → cart → checkout; clarity of order status at all times;
perceived trust and control at the payment step; and comprehension of what
the app stores and who can see it.

---

## 2. Prototype

A genuinely clickable low-fidelity (wireframe-style) prototype in plain
HTML/CSS/JavaScript — no framework, no backend, runs from `index.html`.
Source in `prototype/`.

**Two versions matter to this report:**

- **v1** is what the seven participants tested.
- **v2** is the current prototype, revised *because of* what they said.
  Seventeen changes, each traceable to a specific participant quote or
  metric — the full table is in `prototype/README.md`, and §9 and §11 below
  summarise them.

The flow: **Login (Campus SSO / ID+PIN / guest) → Browse, search, filter →
Item detail → Add to cart → Cart → Checkout → Payment → Confirm modal →
Order confirmation (token + receipt) → Live tracking (status + ready state)
→ Profile → Payment Methods & Security / Data & Privacy.**

The visual design is deliberately greyscale and boxy — low fidelity is the
appropriate level for evaluating flow and concept at this stage (Rudd, Stern
& Isensee, §8 S3), which is also why one participant's request for "smooth
animations" and haptics was *not* acted on while his request for clearer
icons was.

v2 was verified end-to-end by an automated headless run covering all six
task paths plus every new state — **44 checks, all passing**. Live
in-browser testing was unavailable in the build environment, so this
substitutes for it.

---

## 3. Protocol design / task flow

Full protocol: `protocol/study_protocol.md`. Visual flowchart: link above.

| Task | Question it answers | Screens exercised |
|---|---|---|
| T1 | Can users find an item matching diet + price constraints? | Home → search/filter |
| T2 | Is cart quantity control fast and error-free? | Item detail → cart |
| T3 | Do users notice and recover from an unavailable item? | Item detail (sold-out state) |
| T4 | Is checkout clear enough to complete with confidence? | Cart → checkout → payment → confirm |
| T5 | Does the app resolve queue-wait uncertainty? | Confirmation → tracking |
| T6 | Can users find and control stored payment/order data? | Profile → Data & Privacy |

---

## 4. Primary research method

Full instrument: `research/01_research_instrument.md`. Blank form:
`questionnaire/response_template.md`. Raw export:
`research/raw_form_responses.csv`.

**Method:** a structured, task-based walkthrough of the prototype
administered as a single online form. Each participant completed a ten-item
background questionnaire, performed tasks T1–T6 while recording outcome,
time, errors, a description, an ease rating and confusion notes for each,
then completed the standard SUS, six custom trust/privacy items, and five
open debrief questions.

**How this differed from the designed protocol — and why it is stated up
front.** `protocol/study_protocol.md` specifies a *moderated think-aloud*
session with researcher-timed tasks. What actually ran was
**self-administered with self-reported measurements**. Three consequences,
all treated as limitations rather than smoothed over:

1. Times are estimates, not measurements (one participant reported 45
   seconds for four consecutive tasks), so timing ranks tasks rather than
   measuring them, and medians are reported alongside means.
2. Error counts and outcome labels were self-classified, and applied
   inconsistently — one participant logged "success with difficulty" while
   rating the same task 5/5 with nothing confusing.
3. Several answers describe an app the participant *expected* rather than
   the prototype in front of them. These are excluded from behavioural
   claims and retained as expectation data (§7, Theme 6).

**The single most productive item in the whole instrument** was the debrief
question *"What is one thing you'd change first?"* It produced four
independent, specific and non-overlapping design proposals for the same
defect. The Likert items, by contrast, clustered in a narrow 3.43–4.71 band
and would have supported almost no conclusions on their own.

---

## 5. Participants

Seven real participants, recruited by convenience sampling from the
researcher's campus peer group, tested the prototype on 15 September 2026.
Full profiles: `research/02_participants.md`. First names are used with
permission; no contact details or timestamps appear in any published
artifact.

| ID | Name | Role | Visits/wk | App comfort | Payment pref. | Privacy concern | SUS |
|---|---|---|---|---|---|---|---|
| P1 | P1 | 4th-yr UG | 7 | 5/5 | UPI | 4/5 | 62.5 |
| P2 | P2 | 2nd-yr UG | 8+ | 5/5 | UPI | 4/5 | 82.5 |
| P3 | P3 | 4th-yr UG | 12 | 5/5 | **Cash** | 3/5 | 97.5 |
| P4 | P4 | 4th-yr UG | 10 | 5/5 | UPI | 4/5 | 100.0 |
| P5 | P5 | 3rd-yr UG | 6 | 4/5 | UPI | 3/5 | 80.0 |
| P6 | P6 | 4th-yr UG (ECE) | 5 | 5/5 | UPI | 4/5 | 90.0 |
| P7 | P7 | 4th-yr UG | 7 | 4/5 | UPI | 4/5 | 85.0 |

**This sample is homogeneous, and that shapes every number in §6.** All
seven are undergraduates aged 19–22; all seven are habitual Swiggy/Zomato
users; all rate their app comfort 4 or 5 out of 5; six of seven prefer UPI
and **none** prefers a campus wallet. There are no staff, no postgraduates,
no first-time app users, and — because all seven answered "none" or left it
blank — **no accessibility data at all**. See §13.

---

## 6. Quantitative results

Full detail: `research/03_quantitative_analysis.md`. All figures computed by
`research/analyze.py` from the raw CSVs.

**Task performance (n = 7 per task):**

| Task | Clean success | Completion | Avg. time | Median | Errors | Avg. ease |
|---|---|---|---|---|---|---|
| T1 — Find veg item <₹60 | 100% | 100% | 22.4s | 19s | 3 | 4.86 |
| T2 — Add to cart, qty→2 | 85.7% | 100% | 16.3s | 12s | 0 | **5.00** |
| T3 — Sold-out recovery | **71.4%** | 100% | 26.9s | 26s | **6** | **4.14** |
| T4 — Checkout + confirm | 100% | 100% | 23.9s | 21s | 0 | 4.71 |
| T5 — Track order/token | 100% | 100% | 21.1s | **11s** | 4 | 4.71 |
| T6 — Find privacy controls | **71.4%** | 100% | **33.1s** | **30s** | 5 | **4.00** |

**Overall: 100% completion, 88.1% clean success, zero failures, 18 errors
across 42 attempts, mean ease 4.57/5.**

**System Usability Scale: mean 85.4 (SD 12.5), range 62.5–100.** The
published cross-study average is ~68 (Sauro, §8 S8), so this sits roughly 17
points above benchmark, in the "excellent" band, with six of seven scoring
80+.

**Custom trust/privacy/clarity items (1–5):**

| Item | Average |
|---|---|
| C4 — Order status/tracking was clear | **4.71** (highest) |
| C6 — Comfortable using this daily | 4.43 |
| C2 — Clear what happens next | 4.29 |
| C1 — Trust this app with payment info | 4.14 |
| C3 — Felt in control, could undo/cancel | 3.71 |
| C5 — Understood what data is stored | **3.43** (lowest) |

**Three things this data says that the headline numbers hide:**

1. **T3 and T6 are weak on every measure at once** — lowest clean success,
   highest errors, lowest ease, and (for T6) slowest time. Simultaneous
   weakness across independent measures is what makes them trustworthy
   findings rather than noise, and both were redesigned as a result.
2. **C5 (3.43) is the only item nobody rated 5**, and it stays low even for
   the two least privacy-concerned participants — so it measures the
   interface, not the audience.
3. **The gap between C1 (4.14) and C5 (3.43) is the most informative
   comparison in the dataset**: participants will trust the app with a
   *transaction* while remaining unclear about what it *retains*.

---

## 7. Qualitative findings

Full analysis: `research/04_qualitative_analysis.md`. Six themes, ordered by
strength of evidence.

**Theme 1 — Unavailability is the dominant defect, and it fails at the menu
grid, not at the label (6/7 participants).** T3 produced the most errors of
any task. Six participants described the same failure in different words:
you only discover an item is sold out *after* opening it, and the disabled
control that meets you neither explains itself nor offers a next step.
*Four participants independently proposed four different fixes* — a grid
overlay (P2), a "Sold Out — Back Tomorrow" banner (P3), a restock
notification (P4), and a hide-sold-out toggle (P7). **All four were built.**

Critically, this is a *signifier* problem, not a contrast problem —
*"the item card was still clickable even though the action button inside was
disabled"* (P6). Nobody said they could not read the label.

**Theme 2 — Every participant has a data question, and they are all about
retention and third-party visibility (7/7).** C5 is the lowest-rated item in
the study. The seven questions cluster into four asks: how long is it kept
(P6, P7), who else can see it — stall staff, vendors, administrators (P3,
P4, P5), is my location collected (P2), and are you profiling my spending
(P1). **The v1 privacy screen answered none of them.** It stated what is
stored and that card details are not kept — a correct answer to a question
nobody asked.

**Theme 3 — Payment trust is conditional and structural (7/7).** All seven
said they would trust the app, and all seven attached a condition about
*architecture*: route through UPI or institute SSO, store no credentials.
Meanwhile **six of seven prefer UPI, one prefers cash, and nobody prefers a
campus wallet — which is what v1 defaulted to and what the T4 task script
told them to use.**

**Theme 4 — Account and privacy controls are the hardest thing to find, and
users look in "Order History" first (6/7).** T6 was the slowest task with
the lowest ease rating. Three participants went to Order History first. P5
asked for profile and payment settings to be moved "to a persistent bottom
navigation bar" — which the prototype **already had**, meaning the entry
point existed but did not read as the place where payment and privacy live.

**Theme 5 — Wait-time uncertainty is the motivating problem; the token
solves it; users now want the estimate earlier (7/7 motivation, 3/7
extension).** C4 is the highest-rated item and T5 has the fastest median.
Five participants named the token or tracker as what they liked most. But
three want prep time *before* committing to an order — the point at which
it could actually change what they order. One honest counter-signal: P1
logged 2 errors on T5 and called it *"a bit confusing to navigate"*.

**Theme 6 — Participants imported Swiggy/Zomato conventions and described
features the prototype never had (5/7).** A price slider, a bottom-sheet
cart, haptics, restock timers. This is both a methodological problem
(excluded from behavioural claims) and a design finding (Jakob's Law, §8
S12): when five of seven describe a control that isn't there, that gap is
evidence.

**Positive findings.** The core flow is genuinely easy for this population.
Cart interaction was the best-performing element in the study (5.00 ease,
zero errors). The confirm-before-pay dialog was named by P4 as a reason the
app felt reliable. Nobody was confused about what the app is for.

---

## 8. Secondary research and literature review

Two documents. `research/05_secondary_research.md` is the practitioner
bibliography: twelve sources, each tied to one specific design decision —
usability heuristics (Nielsen 1994), the SUS instrument and its norms
(Brooke 1996; Sauro 2011), prototyping fidelity (Rudd, Stern & Isensee
1996), the psychology of waiting (Maister 1985), usable security (Adams &
Sasse 1999), accessibility standards (WCAG 2.1), campus food-app adoption
(Taylor 2020), credibility and prominence (Fogg 2003), confirmation
dialogs (NN/g 2020), affordances and signifiers (Norman 2013), and
Jakob's Law. The last two were added after the interviews, because the
original ten could not explain two patterns the real data produced: a card
that signals "tappable" while the control inside affords nothing (Norman),
and participants describing controls from apps they already use (Jakob's
Law). WCAG 2.1 has been explicitly reframed rather than left as
misapplied evidence: an earlier draft cited it for an accessibility
finding this round did not produce, so it is now used *normatively* — the
standard the new sold-out state is built to — not as evidence of something
observed.

`research/06_literature_review.md` is a **thematic literature review**,
gathered by web search specifically for this revision, adding eleven
further real, verifiable sources across six themes: campus food-ordering
adoption, the psychology and economics of queueing, usable security and
mobile payment trust, data-retention transparency, food-app accessibility,
and a correction to the SUS adjective-rating citation. It is not a list —
each theme synthesises multiple sources and states plainly what they do
for this study. Three results stand out:

- **A near-identical study exists.** Ahmad Fakri, Ismail & Mohd Lokman
  (2022) usability-tested a school-canteen ordering app against the same
  short-break, queue-avoidance problem, with a structurally identical
  instrument at 7× this study's sample size, and reported scores in the
  same high band as CanteenGo's (SUS 85.4; theirs 91% usability). This
  makes this study's headline numbers *plausible*, not suspiciously high.
- **Retention-period opacity is an industry norm, not a CanteenGo defect.**
  Rodriguez et al. (2024), auditing the Google Play Store, found explicit
  retention periods are rare across the ecosystem. CanteenGo v1's silence
  on retention was typical, not unusual — which reframes v2's fix from
  correcting an oversight to a stated differentiator.
- **The accessibility gap has a plausible structural cause, not just a
  sampling one.** Nair et al. (2023) documents accessibility failures in
  food-delivery apps generally, and names Swiggy and Zomato specifically —
  the two apps every participant in this sample already uses fluently.
  Convenience sampling from that fluent population is close to sampling
  *from* an audience these apps already serve, which is not neutral with
  respect to who gets excluded.

---

## 9. Analysis — problem → design → evidence → change

This traceability is the core of the study. Every row ends in a change that
now exists in the prototype.

| User problem | v1 design | Task | Evidence from round 1 | Change made in v2 |
|---|---|---|---|---|
| Can't tell what's unavailable until too late | Faint "Sold Out" caption on the detail screen | T3 | 6 errors (most of any task); 6/7 described it; 4 independent fix proposals | SOLD OUT ribbon with icon on the **grid card**; dashed card treatment |
| Disabled control explains nothing | Greyed-out Add button | T3 | P3: *"the disabled msg should have a small written down thing also"*; P7: *"no popup explanation or restock timer"* | Panel stating "sold out for today — back tomorrow from 11:00" |
| Unavailability is a dead end | Loop back to browsing | T3 | P4: *"lacked a 'Suggest Similar' or 'Notify when available' affordance"* | "Notify me when it's back" + suggested in-stock alternatives |
| Sold-out clutter | — | T3 | P7: *"toggle … to hide sold-out items entirely"* | "Hide sold-out items" filter |
| Nobody uses the default payment method | Campus Wallet first and pre-selected | T4 | 6/7 prefer UPI, 1 cash, **0 wallet** | **UPI is first and default**; wallet second |
| Hidden wallet balance | Balance shown only after selecting | T4 | P2, P5, P7 all described hunting for it | Balance + "covers this order" shown unselected |
| Subtle deduction | Confirmation showed token only | T4 | P7: *"balance deduction confirmation was subtle"* | Explicit receipt: amount deducted, resulting balance |
| Trust requires not storing credentials | ID+PIN login; card option | T4 | All 7 trust answers conditional on SSO/UPI/no storage | Campus SSO as primary login; UPI copy stating nothing is stored |
| Privacy controls hard to find | "Data & Privacy" a plain row mid-menu | T6 | Slowest task (33.1s), lowest ease (4.00), 5/7 erred | Payment & Privacy promoted to **top** of Profile, with icons |
| Users look in Order History | No link there | T6 | P2, P3, P7 all checked Order History first | Privacy link placed inside Order History |
| Retention and visibility unknown | Screen stated only what is stored | T6 | 7/7 asked a data question; C5 = 3.43, lowest item | Screen now states 90-day retention, what the stall sees, no location, no profiling |
| Prep time unknown before ordering | ETA only after checkout | T5 | P7, P5, P2 | Prep estimate on card, detail, cart and checkout |
| Noisy pickup counter | Status stepper only | T5 | P6: *"people shout token numbers over background noise"* | Prominent "READY — collect at Counter N" banner + alert copy |
| Price filtering expected | Sort only | T1 | P3, P7 described a price slider that doesn't exist; P3 said it *skipped* values | Discrete max-price chips (can't skip a value) |

---

## 10. Insights and conclusions

1. **The concept is validated; the friction has moved.** With a fluent
   sample, 100% completion and SUS 85.4, the question is no longer "can they
   use it". The two things that still failed are *recovering from
   unavailability* and *understanding what the app keeps* — both outside the
   happy path, both inside this course's subject matter.

2. **Unavailability is a flow state, not an edge case.** The single most
   convergent result in the study, and the only one where four participants
   each designed a different fix unprompted. A sold-out item is not an error
   to be reported; it is a decision point that owes the user information and
   an alternative.

3. **Privacy questions were specific, uniform, and answerable with copy.**
   Not one of the four asks — retention, third-party visibility, location,
   profiling — needed a new feature. This is the study's cheapest
   high-impact finding and its clearest usable-privacy result: *a privacy
   screen that is correct but answers the wrong question buys no trust.*

4. **Trust is architectural, not decorative.** Every participant's condition
   was about where the credential lives, not about how the app reassures
   them. The trustworthy design is the one that is never in a position to
   lose the secret — which is Adams & Sasse's argument in the participants'
   own words.

5. **The default was wrong, and only the pre-study questionnaire caught
   it.** Nobody preferred the wallet the prototype defaulted to. Task
   observation alone would have missed this entirely, because the task
   script *told* participants to use it — measuring compliance rather than
   behaviour.

6. **A high SUS with a homogeneous sample is a ceiling, not a verdict.**
   The findings that survive are the ones that appeared *despite* an expert
   sample. What this study cannot tell you is how the design performs for
   anyone outside it — and that gap is the most important output of the
   round (§13).

**Conclusion.** CanteenGo's core concept is validated by real users: every
participant completed every task, the token-and-tracker feature directly
answers the queue-and-wait uncertainty that all seven named as their biggest
frustration, and the ordering flow itself needs no rework. The prototype was
not, however, ready to be called *usable* in the fullest sense at v1: it
handled its happy path well and handled unavailability and data
transparency poorly. v2 addresses both with seventeen traceable changes.
Whether those changes work is a question this round cannot answer — it
requires re-testing T3 and T6 with a sample that includes the users this one
missed.

---

## 11. Recommendations

**Already implemented in v2** (evidence in §9): grid-level sold-out status
with notify-me and alternatives; a hide-sold-out filter; UPI as default with
SSO login and no-storage microcopy; visible wallet balance and explicit
deduction receipt; Profile reordered with payment and privacy first; a
privacy screen stating retention, third-party visibility, location and
profiling; prep-time estimates before ordering; a prominent ready-for-pickup
state; discrete max-price filter chips.

**Not yet implemented — next design round:**

1. **Add a cancel window for a just-placed order.** C3 ("felt in control /
   could undo") is the second-lowest item at 3.71, with three participants
   rating it 3/5. No participant raised this in free text, so this is a
   flagged opportunity from the scale data, not a demonstrated defect — it
   should be validated before being built.
2. **Improve delete/clear iconography.** P4: the data-clearing icon *"looked
   like a generic archive box rather than a direct trash/delete action"*.
3. **Show live stall busy-ness**, not just per-item prep time — P4 described
   *"sudden order bottlenecks right after major lectures end"*, which a
   static per-item estimate does not capture.

**Research recommendations (equally important):**

4. **Moderate the next round.** Self-reported timing and error counts were
   the largest source of noise in this study.
5. **Recruit beyond the peer group** — at minimum two participants with no
   prior food-app experience, one staff member, and one with a stated
   accessibility need.
6. **Stop naming the payment method in T4.** Prescribing Campus Wallet
   measured compliance, not preference.
7. **Re-test T3 and T6 specifically** against the v1 baselines (ease 4.14
   and 4.00; 6 and 5 errors). If v2 does not move those numbers, the
   redesign failed.

---

## 12. Usable security, privacy and accessibility

- **Payment trust as architecture.** v2 leads with UPI redirect and campus
  SSO, states plainly that no PIN, card number or CVV is stored, and keeps
  the wallet as a secondary option with its balance visible up front. This
  is a direct implementation of the seven conditional trust answers, not an
  interpretation of them.
- **Error prevention.** The confirm-before-pay modal is retained and now
  names the amount, the method and the resulting wallet balance. It remains
  confined to payment — a costly, hard-to-reverse action — and is
  deliberately absent from cart actions to avoid confirmation fatigue (§8
  S10). P4 confirmed it is working as intended.
- **Data transparency.** The Data & Privacy screen now answers the four
  questions participants actually asked: 90-day retention; the stall sees
  only the token, items and pickup time; location is never collected; no
  spending profile is built or shared. "Clear order history" is retained and
  "Download my data" added.
- **Accessibility — stated honestly.** This study produced **no
  accessibility findings**, because all seven participants reported no
  accessibility needs. No accessibility claim is made anywhere in this
  report. WCAG 2.1 was applied proactively to the new sold-out state (icon
  and text label rather than shading alone), and recruiting participants
  with accessibility needs is the top priority for round 2.

---

## 13. Limitations and data quality

Stated plainly, because several of these materially constrain what the
numbers above can support.

**Sample limitations**
- **n = 7**, the assignment minimum — enough to surface recurring usability
  problems, not enough for statistical inference. No significance is claimed
  anywhere in this report.
- **Convenience sampling from the researcher's peer group**, producing a
  homogeneous sample: all undergraduates aged 19–22, all habitual
  food-delivery-app users, all self-rating app comfort 4–5/5.
- **No staff, postgraduate, first-time-app-user or accessibility-needs
  participants.** The high completion rate and SUS should be read as "this
  works for app-fluent frequent users", which is the population most
  predisposed to rate it well.

**Measurement limitations**
- **Self-reported timings**, not stopwatch-measured (one participant
  reported 45 seconds for four consecutive tasks; another reported 0 seconds
  for one task). Medians are reported alongside means for this reason.
- **Self-classified outcomes and error counts**, applied inconsistently
  between participants.
- **Near-endpoint-only SUS responding** by the two highest scorers: P4
  answered 1 or 5 on all ten items and P3 on nine of ten, which inflates
  those scores and reduces the scale's discriminating power.
- **Some responses describe an expected app rather than this prototype.**
  Excluded from behavioural claims; retained as expectation data (§7, Theme
  6).

**Data cleaning applied** — every transformation is listed in
`research/02_participants.md` §"Data quality notes". In summary: free-text
frequencies normalised ("Everyday" → 7); one participant's T4–T6 answers
were offset by one field in the raw export and were re-matched to the
sub-question each plainly answers, leaving two error counts absent (recorded
as 0, making the error totals a conservative lower bound); one blank outcome
recorded as Success on the evidence of the rest of that row; one
non-descriptive narrative field recorded as "no further detail recorded"
rather than reconstructed. **No response was discarded and no text was
invented.** The unedited export is preserved at
`research/raw_form_responses.csv` so any of these decisions can be checked.

**Researcher position.** Participants were recruited from the researcher's
own peer group, which aids candour but risks acquiescence bias — and six of
seven scored the prototype 80+ on SUS.

---

## 14. What is real in this package

| Component | Status |
|---|---|
| 7 participants, task results, survey responses, quotes | **Real primary data**, collected 15 Sept 2026 |
| Raw response export | Preserved unedited (`research/raw_form_responses.csv`) |
| Statistics (§6) | Computed by `research/analyze.py` from the raw CSVs |
| Prototype v1 (tested) and v2 (revised) | Real, working, tested artifacts |
| Protocol, research instrument, questionnaire | Original design work |
| Secondary research sources (§8) | Real, verifiable, published |
| Themes, insights, recommendations | Interpretation of the real data, with evidence cited inline |

To repeat this study: administer `questionnaire/response_template.md`
following `protocol/study_protocol.md` (with the round-2 changes in its §8),
replace the three `research/data_*.csv` files in the same schema, re-run
`python3 research/analyze.py`, and update §6–§7 and §9–§11 with the output.
