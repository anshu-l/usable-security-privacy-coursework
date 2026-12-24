# Qualitative Analysis

Method: affinity-style thematic clustering of the free-text task notes,
confusion notes and five open debrief answers from all seven participants
(source: `raw_form_responses.csv`; cleaned narratives in
`data_task_performance.csv` and quoted profiles in `02_participants.md`).
Six themes emerged, plus one methodological finding. Each is stated with its
evidence, its frequency across participants, and what changed in the
prototype because of it.

Quotes are verbatim, including where participants wrote informally.

---

## Theme 1 — Unavailability is the study's dominant defect, and it fails at the menu grid, not at the label

**Frequency: 6 of 7 participants.** The most convergent finding in the
dataset by a wide margin.

**Behavioural evidence.** T3 produced the highest error count of any task
(6), the second-lowest ease rating (4.14), the lowest single ease rating
anyone gave anything (P7, 3/5), and two of the study's five
"success with difficulty" outcomes.

**What participants said, and note how different their wording is while
their complaint is identical:**

- P2: *"Discovering an item was sold out only after clicking into its
  detailed view."*
- P6: *"Clicking into a sold-out item card only to realize the internal
  button was disabled"* and *"the item card was still clickable even though
  the action button inside was disabled."*
- P3: *"greyed out chole bhature should give a feel that it is not
  available"*; *"the disabled msg should have a small written down thing
  also"*; and, as his top frustration, *"the lack of immediate visual
  feedback on unavailable menu items."*
- P7: *"No popup explanation or restock timer appeared when tapping the
  unavailable item."*
- P5: *"Initially tried clicking 'Add' before realizing the button was
  disabled."*
- P4: *"The disabled card lacked a quick 'Suggest Similar' or 'Notify when
  available' affordance."*

**Four participants independently proposed a fix, and no two proposed the
same one:**

| Participant | Proposed fix |
|---|---|
| P2 | *"Display 'Sold Out' overlays directly on the stall menu grid so users don't open unavailable items."* |
| P3 | *"Add an explicit 'Sold Out — Back Tomorrow' banner across disabled item cards."* |
| P4 | *"Add a 'Notify Me When Restocked' button on sold-out item cards."* |
| P7 | *"Include a quick toggle on the main home screen to hide sold-out items entirely."* |

**Interpretation.** This is a *signifier* problem, not a contrast problem.
The card carries the visual affordance of something tappable (Norman, S11),
the user acts on it, and the disabled control that meets them neither
explains itself nor offers a next action. Three distinct sub-defects are
present and they need three distinct fixes:

1. **Detection is too late** — status is discoverable only after navigating
   into the detail view (P2, P6).
2. **The disabled state is mute** — it reports a fact and stops (P3, P7).
3. **The state is a dead end** — no restock signal, no alternative, nothing
   to do next (P4, P7).

Note what participants did *not* say: nobody reported being unable to read
the label, and nobody described it as too faint to see. The earlier draft of
this study attributed this problem to low grey-on-grey contrast and framed
it as an accessibility defect. **The real data does not support that
framing** — the sample contains no participants with vision-related needs —
and it has been removed rather than retained.

**Priority: 1 (highest).** Most frequent, most severe, and the only finding
with four independent user-authored solutions.

**Design changes made:** sold-out state moved onto the grid card as an
explicit overlay with an icon; disabled cards no longer accept a tap into a
dead end; the detail view gained "Notify me when it's back" and suggested
in-stock alternatives from the same stall; a "Hide sold-out items" toggle
was added to the filter panel.

---

## Theme 2 — Every participant has a data question, and they are all about retention and third-party visibility

**Frequency: 7 of 7 participants.** The most *uniform* finding, even though
it produced the widest variety of wording.

**Attitudinal evidence.** C5 ("I understood what data the app stores about
me") is the lowest-rated item in the study at **3.43**, and the only item on
which **no participant scored 5**. This holds for the low-privacy-concern
participants too, so it measures the interface, not the audience.

**What they asked, unprompted, when asked what they would want to know
before using this for real:**

- P6: *"A clear statement on how long order records and payment tokens are
  stored on the server."*
- P7: *"Whether order logs are retained after the semester ends or purged
  periodically."*
- P3: *"Whether order histories are visible to canteen staff or strictly
  kept private to the account holder."*
- P4: *"Whether student transaction logs are accessible to external canteen
  vendors or strictly managed by campus administrators."*
- P5: *"Whether student phone numbers and purchase histories are shared with
  individual canteen vendor staff."*
- P2: *"Clarification on whether location tracking is active in the
  background or restricted only during order pickup verification."*
- P1, in answer to what would earn his trust: *"That don't track my spending
  habits."*

**Interpretation.** These seven questions cluster into exactly four asks:

| Ask | Raised by |
|---|---|
| **How long is it kept?** | P6, P7 |
| **Who else can see it — stall staff, vendors, administrators?** | P3, P4, P5 |
| **Is my location being collected?** | P2 |
| **Are you profiling my spending?** | P1 |

Not one of these four questions was answerable from the prototype's Data &
Privacy screen, which stated only what is stored and that card numbers and
CVV are not kept. The screen was not wrong; it answered a question nobody
asked while leaving every question they did ask unaddressed. This is a
content and information-architecture failure, not a feature gap — the fix is
copy, and it is cheap.

The pattern also refines the finding from the earlier draft. That version
claimed users did not understand what data was stored. The real data is more
specific and more useful: **users understand what is stored; they do not
know for how long, or who else gets to see it.**

**Priority: 2 (high, lowest cost of any major fix).**

**Design changes made:** the Data & Privacy screen now states an explicit
retention period, states exactly what the stall does and does not see,
states that location is never collected, states that no spending profile is
built or sold, and keeps the working "Clear order history" control.

---

## Theme 3 — Payment trust is conditional and structural: don't store credentials, use rails users already trust

**Frequency: 7 of 7 participants.**

**Attitudinal evidence.** C1 (trust with payment information) is **4.14**
with nobody rating below 4 — payment is not a crisis. But **all seven "would
you trust this app" answers are conditional**, and every condition is about
architecture rather than reassurance:

- P6: *"Yes, because standard UPI app-switch flows do not require storing
  permanent card numbers."*
- P2: *"Yes, as long as it routes through standard UPI or authenticated
  university single sign-on rather than storing raw credentials locally."*
- P7: *"Yes, as long as it adheres to standard institute-backed payment
  gateway redirects."*
- P5: *"Yes, as long as it handles payments through standard gateways like
  UPI."*
- P4: *"Yes, the explicit confirmation dialogs and standard UPI redirection
  patterns make it feel reliable."*
- P3: *"Yes/may be, because Campus Wallet limits exposure by keeping
  balances capped at student-set limits."*

The D10 answers name the same conditions ahead of time: institute SSO (P2,
P7), gateway security badges and 2FA (P6), campus-hosted data and two-factor
PIN (P3), biometric authentication and no hidden transaction retention (P4).

**The behavioural counterpart is the most uncomfortable number in the
study: 6 of 7 participants prefer UPI, 1 prefers cash, and nobody prefers a
campus wallet — yet the prototype defaulted to Campus Wallet and the task
script told them to use it.** The design's default payment method is the one
method no participant chose for themselves.

Wallet friction shows up three separate times, from three participants who
all still completed T4 without error:

- P2: *"Wallet balance was not shown upfront until the payment method was
  selected."*
- P5: *"Had to check if there was enough balance before tapping confirm."*
- P7: *"Balance deduction confirmation was subtle before redirecting to the
  receipt page."*

**Interpretation.** Trust here is not earned by microcopy; it is earned by
*not being in a position to lose the credential in the first place*. Users
are telling us the trustworthy design is the one that never holds the
secret — a redirect to a rail they already trust (UPI, institute SSO). This
is Adams & Sasse's argument (S5) in the participants' own words: the
security posture they want is one that removes the need to trust the app.
P4's comment also confirms that the confirm-before-pay dialog is doing
useful work and should be kept (S10).

**Priority: 3 (high).**

**Design changes made:** UPI is now the default and first-listed payment
method with explicit "you'll be redirected, we never see your PIN or card
number" copy; Campus Wallet remains but shows its balance and whether it
covers the order *before* selection; the confirmation screen states the
deduction and resulting balance explicitly; the login screen now offers
Campus SSO as the primary path.

---

## Theme 4 — Account and privacy controls are the hardest thing to find, and users look in "Order History" first

**Frequency: 6 of 7 participants.**

**Behavioural evidence.** T6 is the **slowest task by mean (33.1s) and
median (30s)**, has the **lowest ease rating in the study (4.00)**, joint
lowest clean success (71.4%), and 5 of 7 participants logged an error.

**The wrong-first-guess is consistent, and it is the same wrong guess:**

- P3: *"Looked inside 'Order History' initially before checking the main
  Profile tab."*
- P2: *"Checked 'Order History' first instead of Settings."*
- P7: *"'Order History' and 'Data Privacy Controls' were in separate
  submenus."*
- P6: *"Looked under 'Saved Addresses' first before scrolling further down
  to find 'Manage Payment Methods & Security'"*, and: *"Payment and account
  privacy settings were placed below delivery/pickup preferences."*
- P5: *"Navigating through settings to find saved payment details took
  longer than expected."*
- P4: *"The icon used for data clearing looked like a generic archive box
  rather than a direct trash/delete action."*

**Two participants proposed structural fixes:**

- P6: *"Reorganize the profile tab so that 'Payment Methods & Security' sits
  at the top of the menu."*
- P5: *"Move the user profile and payment settings to a persistent bottom
  navigation bar for quicker access."*

**Interpretation.** P5's suggestion is the revealing one, because the
prototype **already has** a persistent bottom navigation bar containing
Profile. He used it, completed the task, and still asked for the thing that
was already there — which means the entry point exists but does not read as
the place where payment and privacy live. That is a labelling and ordering
problem, not a navigation-structure problem.

The repeated Order-History-first behaviour is the actionable part. Users
reason about their data through their *orders*, not through an abstract
"account" concept, so the system should meet them where they go rather than
training them out of it. Fogg's prominence-interpretation model (S9)
explains the C5 score directly: a control the user never notices cannot
produce a credibility judgement at all.

**Priority: 4 (medium-high).**

**Design changes made:** the Profile menu was reordered to put "Payment
Methods & Security" and "Data & Privacy" at the top, above order history and
preferences; both now carry icons rather than text-only rows; and the order
history view carries a direct link to the privacy controls, meeting the
users who look there first.

---

## Theme 5 — Wait-time uncertainty is the motivating problem, the token solves it, and users now want the estimate *earlier*

**Frequency: 7 of 7 participants (motivation); 3 of 7 (the extension).**

**Every single pre-study frustration answer is about waiting, queueing, or
not knowing how long something will take:**

- P3: *"Rushing between breaks only to wait in line behind 20 people just to
  punch an order token."*
- P2: *"Long physical queues during peak lunch hours, uncertain preparation
  times, and items running out without notice."*
- P7: *"Uncertain queue times leading to delayed meals right before
  scheduled lab sessions."*
- P4: *"Cluttered physical counter spaces, lack of clear menu status
  visibility from afar, and sudden order bottlenecks right after major
  lectures end."*
- P5: *"Not knowing how long food will actually take to prepare, leading to
  standing around the counter waiting."*
- P6: *"Crowded pick-up counters where people shout token numbers over
  background noise."*
- P1: *"Waiting time and overprice"*

**The token and tracker are the validated answer.** C4 is the highest-rated
item (4.71, five 5/5 scores); T5 has the fastest median time (11s) and
unanimous clean success; and it dominates the "what did you like most"
answers — P2 (*"prominent token display and real-time status tracker"*), P4
(*"high-visibility token card"*), P5 (*"the simple token system"*), P6
(*"immediate token display after checkout"*), P7 (*"clear visibility of the
pickup token on the final screen"*).

**Honest counter-evidence:** P1 reported 2 errors and 60 seconds on T5 and
called it *"a bit confusing to navigate"*. One dissenting voice out of seven
does not overturn the finding, but this is recorded rather than dropped,
because the earlier draft of this study claimed a flawless 7/7 result for
this screen and the real data is not quite that clean.

**The new part of this theme is what the token does *not* solve.** P6's
frustration is about the pickup counter being *noisy*, not about the queue.
And three participants want the time estimate before they commit, not after:

- P7, on what frustrated him most: *"The inability to see estimated
  preparation times for individual items prior to placing them in the
  cart."*
- P5: *"Not knowing how long food will actually take to prepare."*
- P2: *"uncertain preparation times."*

**Interpretation.** Maister's waiting-lines research (S4) explains why the
tracker performs so well — an informed wait feels shorter than an uncertain
one — but it applies equally to the *decision* stage that currently has no
information at all. Prep time is currently revealed after checkout, which is
after the point where it could influence what the user orders. For someone
with a 15-minute break, that is the moment the information actually matters.

**Priority: 5 — protect what exists, extend it upstream.**

**Design changes made:** prep-time estimates now appear on each item card
and detail view *before* adding to cart; the tracking screen gained an
explicit high-visibility "Ready — collect at counter N" state answering P6's
noise problem; nothing about the existing token design was simplified away.

---

## Theme 6 — Participants imported Swiggy/Zomato conventions and described features the prototype never had

**Frequency: 5 of 7 participants.** This is both a limitation and a design
finding, and it would be dishonest to report it only as the former.

Participants described, as though they had used them: a **price slider**
(P3: *"the price filter slider was slightly sensitive and skipped from ₹50
directly to ₹75 on the first drag"*; P7: *"used the price filter slider set
to under ₹60"*), a **bottom-sheet cart preview** (P4, P6), **haptic
feedback** (P4: *"micro-interactions and haptic feedback were clear"*),
**restock timers** (P7), **suggest-similar affordances** (P4), and token
formats such as `#A-42`, `#B-18`, `#C-07` that this prototype does not
generate.

None of these exist in the prototype. All seven participants are habitual
Swiggy/Zomato users; several use three or more such apps.

**Interpretation.** Two conclusions, and they point in different directions:

1. **Methodologically**, these responses cannot be treated as observations
   of the prototype, and no behavioural claim in this report rests on them.
   A moderated session would have caught this in real time.
2. **As design evidence, they are valuable.** This is Jakob's Law (S12) in
   action: users expect a new product to work like the products they already
   use. When five of seven participants describe a control that isn't there,
   the gap between their mental model and the interface is a real finding —
   and notably, the two most-described missing controls (price filtering and
   a notify-me on unavailable items) are also independently requested in
   Themes 1 and 5.

**Priority: 6 (method fix first; adopt the two well-supported conventions).**

**Design changes made:** discrete max-price filter chips were added — chosen
over a slider specifically because P3's complaint was that the slider
*skipped values*, which discrete chips cannot do; "notify me when it's back"
was added per Theme 1. Haptics and bottom-sheet animation are out of scope
for a low-fidelity prototype and were deliberately not added.

---

## Positive findings

These held across the sample and should be protected in any redesign:

- **The core ordering flow is genuinely easy for this population.** 100%
  completion, zero failures, 88.1% clean success, mean ease 4.57/5, SUS 85.4.
- **Cart interaction is the single best-performing element**: T2 scored a
  perfect 5.00 ease with zero errors across all seven participants.
- **The token and live tracker are the most-praised feature in the study**
  (Theme 5) and the highest-scoring attitudinal item (C4, 4.71).
- **The confirm-before-pay dialog is earning its place.** P4 named it as a
  reason he would trust the app: *"the explicit confirmation dialogs and
  standard UPI redirection patterns make it feel reliable."*
- **Nobody was confused about what the app is for.** No participant asked
  what the product does or why it exists.
- **Filter and sort work when they are found.** P6: *"None. Sort option made
  it immediate."*

## Prioritised recommendation summary

| # | Theme | Type of fix | Effort |
|---|---|---|---|
| 1 | Unavailability (Theme 1) | Grid-level status, explained disabled state, notify-me, hide toggle | Medium |
| 2 | Data retention & visibility (Theme 2) | Copy + IA only — state retention, stall visibility, no location, no profiling | Low |
| 3 | Payment rails & trust (Theme 3) | Default to UPI, SSO login, surface wallet balance and deduction | Medium |
| 4 | Account/privacy findability (Theme 4) | Reorder profile menu, add icons, cross-link from order history | Low |
| 5 | Prep time upstream + ready state (Theme 5) | Show ETA pre-cart; prominent ready-for-collection state | Low-medium |
| 6 | Expected conventions (Theme 6) | Max-price filter chips; moderated next round | Low |

Full traceability from problem → design decision → prototype screen →
research evidence → change is mapped in the report
(`../report/Usability_Study_Report.md`, §9).
