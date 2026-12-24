# CanteenGo Usability Study Protocol

This protocol is written so another researcher could repeat this study
unaided. It corresponds to the prototype in `../prototype/` and the
instrument in `../research/01_research_instrument.md`. A visual flowchart of
the task flow (Section 3) and the session procedure (Section 2) is in
`artifact_flowchart.html`.

**Status:** Round 1 was completed with 7 participants on 15 September 2026.
Section 2 records both how the round was *designed* to run and how it
*actually* ran, because the difference materially affects how the data
should be read. Section 8 lists the protocol changes for round 2, derived
from what went wrong in round 1.

## 1. Purpose

Evaluate whether the CanteenGo prototype lets a realistic campus user
(a) find and order food efficiently during a short break, (b) recover
gracefully when an item is unavailable, (c) complete payment with clarity
and trust, and (d) locate and understand order-tracking and privacy/data
controls. The study targets both behavioural usability (task success, time,
errors, perceived ease) and attitudinal usable-security outcomes (trust,
perceived control, data transparency).

## 2. Session procedure

### 2a. As designed (moderated)
1. **Welcome & consent (2 min).** Explain that the *prototype* is being
   tested, not the participant. Explain think-aloud. Obtain verbal consent
   to take notes.
2. **Pre-study questionnaire (3–5 min).** Part A (D1–D10).
3. **Orientation (1 min).** "This is an early low-fidelity prototype — it
   won't look finished, that's intentional. Please talk through what you're
   thinking. If something is confusing, that's useful information."
4. **Task block (10–15 min).** Tasks T1–T6 in order. For each: read the
   prompt aloud, start timing when the participant begins, stop at
   completion or a 2-minute ceiling, ask the post-task question, and record
   observations.
5. **Post-study questionnaire (5 min).** Part C (SUS + custom items), then
   the open debrief questions.
6. **Debrief & thanks (2 min).**

Total: ~25–30 minutes per participant.

### 2b. As actually run in round 1 (self-administered)
Round 1 was administered as **a single structured online form**. Each
participant worked through the same six tasks on the prototype and recorded
their own outcome, time estimate, error count, description, ease rating and
confusion notes, then completed the SUS, the six custom items and the five
debrief questions. Seven responses were collected over roughly three hours.

**The task definitions, success criteria and questionnaire wording were
unchanged. The measurement procedure was not.** Three consequences:

- **Times are self-estimated, not measured.** Visible in the data: one
  participant reported 45 seconds for four consecutive tasks. Timing is
  therefore used to rank tasks, not to make precise claims, and medians are
  reported alongside means.
- **Errors and outcome labels are self-classified**, and were applied
  inconsistently (one participant logged "success with difficulty" while
  also rating the task 5/5 with nothing confusing). Outcomes are always read
  alongside the free text.
- **Some answers describe an expected app rather than this prototype** —
  a price slider, a bottom-sheet cart, haptic feedback, restock timers.
  These are excluded from behavioural claims and retained as expectation
  data (see `../research/04_qualitative_analysis.md`, Theme 6).

Moderating round 2 is the first item in Section 8.

## 3. Task flow (what the user does for each task)

Each task states the **expected step sequence**, the **success criterion**,
and the **failure modes to watch for**. Round-1 results are noted so a
second researcher knows what to expect. Step sequences reflect prototype v2.

### T1 — Find a vegetarian item under ₹60 at Dosa Corner
Prompt: *"You have ₹60 and want something vegetarian from Dosa Corner. Find
one you could order."*
Expected steps: Home → Dosa Corner vendor tab (or search) → open the filter
panel → apply the veg filter and/or the "≤ ₹50"/"≤ ₹75" max-price chip
and/or sort by price → identify a qualifying item → open the detail to
confirm price.
Success: participant identifies an eligible item (Idli Sambar ₹50, Filter
Coffee ₹25, Rava Upma ₹55) within 2 minutes.
Watch for: not finding the filter affordance and scrolling manually (slow
but recoverable — this happened to one participant in round 1).
*Round 1: 100% clean success, 22.4s mean, ease 4.86/5.*

### T2 — Add an item to cart, then change quantity to 2
Prompt: *"Add that item to your cart, then change the quantity to 2."*
Expected steps: item detail → "Add to Cart" → open Cart (bottom nav) → use
the quantity stepper to reach 2.
Success: cart shows quantity 2 for the correct item within 1 minute.
*Round 1: the best-performing task — perfect 5.00/5 ease, zero errors.*

### T3 — Try to order "Chole Bhature" (sold out) and decide what to do
Prompt: *"Now try to order the Chole Bhature from Tandoori Treats."*
Expected steps (v2): Tandoori Treats → **see the SOLD OUT ribbon on the card
before tapping** → open the item → read the "sold out for today / back
tomorrow" panel → either tap "Notify me when it's back" or choose one of the
suggested in-stock alternatives.
Success: participant recognises the item is unavailable without help and
states or chooses a next step.
Watch for: tapping "Add" before noticing the state; treating a disabled
control as the app being broken; giving up rather than seeking an
alternative.
*Round 1 (on v1): the weakest task — 71.4% clean success, 6 errors (the most
of any task), ease 4.14/5. This task produced the study's dominant finding
and all of v2's availability changes; **re-testing it is the single highest
priority for round 2**.*

### T4 — Complete checkout and confirm the order
Prompt (v2, revised — see Section 8): *"Check out and pay for your cart the
way you normally would."*
Expected steps: Cart → "Proceed to Checkout" → review summary and the
estimated ready time → choose pickup time → "Continue to Payment" → choose a
payment method → review the total and, for the wallet, the balance and
whether it covers the order → "Pay & Confirm Order" → confirm in the modal.
Success: participant reaches Order Confirmation with the correct items and
total, having explicitly confirmed payment.
Watch for: hesitation over what a method is or what it will cost; confirming
without reading; hunting for the wallet balance.
*Round 1: 100% clean success, zero errors, but three participants
volunteered confusion about wallet balance visibility. The round-1 prompt
named Campus Wallet explicitly, which Section 8 identifies as a protocol
flaw.*

### T5 — Find the pickup token and check live order status
Prompt: *"Now find your pickup token number and check your order's current
status."*
Expected steps: from Order Confirmation tap "Track Order" (or bottom-nav
"Orders") → read the token, the counter number and the current stage; at the
"Ready for Pickup" stage a high-visibility ready banner appears.
Success: participant states the token number and current status within 30
seconds.
*Round 1: 100% clean success and the fastest median (11s), but not flawless
— one participant logged 2 errors and called it "a bit confusing to
navigate", which is worth watching rather than assuming solved.*

### T6 — Find where stored payment info or privacy controls can be viewed/cleared
Prompt: *"Suppose you wanted to see what payment info or order history this
app has saved about you, or clear it. Show me where you'd go."*
Expected steps (v2): Profile (bottom nav) → "Payment Methods & Security" or
"Data & Privacy" at the top of the menu → view or clear. Reaching it via the
link inside Order History is equally correct.
Success: participant reaches the correct screen and identifies the control
within 2 minutes.
Watch for: **looking in Order History first** — three of seven did this in
round 1, which is why v2 puts a privacy link there.
*Round 1 (on v1): the slowest task (33.1s mean, 30s median), lowest ease in
the study (4.00/5), 5 of 7 participants made at least one error.*

## 4. Researcher observation sheet (per task)
- Outcome: Success / Success with difficulty / Failure (recovered with help)
  / Failure
- Time on task (start = end of prompt; stop = goal reached or 2-min ceiling)
- Number of errors (mis-taps, wrong screen, backtracking) and hesitations
  (pauses >5s)
- Verbalised confusion (quote where possible)
- Post-task ease rating (1–5) and a one-line confusion note

**Round-1 lesson:** the ease rating separated the tasks more cleanly than the
outcome categories did, because participants would call a task "Success"
while still rating it difficult. It is now stored as its own column in
`data_task_performance.csv` and aggregated by `analyze.py`. Keep it.

## 5. Indicators tracked across the session
- Task completion rate (clean vs. with-difficulty vs. recovered vs. failed)
- Time on task, error count and **mean ease rating** per task
- SUS score (standardised, comparable across studies)
- Custom trust/privacy/control ratings (C1–C6)
- Theme frequency — how many of the 7 raised each issue unprompted

## 6. Post-study questions
See Part C of `../research/01_research_instrument.md`. The open debrief
produced more usable insight than the Likert items in round 1; keep all five
questions verbatim, especially *"What is one thing you'd change first?"*,
which produced four independent design proposals.

## 7. Materials needed
- A device running `../prototype/index.html` (works offline, no install)
- The questionnaire (`../questionnaire/response_template.md`) or its online
  form equivalent
- Stopwatch/timer **operated by the researcher** (see Section 8)
- Consent note (verbal is sufficient for a class exercise)

## 8. Protocol changes for round 2

Derived from round-1 problems, in priority order:

1. **Moderate the sessions.** Self-reported timings and self-classified
   errors were the largest source of noise in round 1, and a moderator would
   have caught participants describing controls the prototype does not have.
2. **Recruit outside the researcher's peer group.** Round 1 was seven
   undergraduates aged 19–22, all habitual Swiggy/Zomato users, all rating
   their app comfort 4–5/5. It produced **no accessibility data at all** and
   no data on staff, postgraduates, or anyone unfamiliar with food-ordering
   apps. Target for round 2: at least two participants with no prior
   food-app experience, at least one staff member, and at least one
   participant with a stated accessibility need.
3. **Stop naming the payment method in T4.** The round-1 prompt said "using
   Campus Wallet" — a method **none** of the seven preferred (six chose UPI,
   one cash). Forcing it measured compliance with an instruction rather than
   behaviour, and it may explain why wallet-balance confusion appeared in
   three separate responses. T4 now reads *"pay the way you normally
   would"*.
4. **Re-test T3 and T6 specifically.** These were the two weak tasks and
   both were substantially redesigned in v2. Round 2 should be able to show
   a measurable change in ease rating and error count, or the redesign did
   not work.
5. **Add a field for what the participant expected to see.** Several
   round-1 answers were expectation rather than observation; asking for it
   directly turns a data-quality problem into usable evidence.
6. **Consider a short numeric-entry validation** on the form's time and
   error fields — one participant entered a narrative into an error-count
   field, and another left two counts blank.
