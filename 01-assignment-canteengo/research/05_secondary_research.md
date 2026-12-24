# Secondary Research

Method: targeted literature review of established HCI, usable-security and
service-design work relevant to a campus canteen ordering app. All sources
are real, published works. Each entry states the specific design decision or
primary finding it informed — this is a working bibliography, not a general
reading list.

> **This file is the practitioner-facing bibliography** — source tied
> directly to decision. For the thematic literature review — six themes,
> each synthesising multiple sources, comparing them, and stating what each
> confirms, sharpens, or exposes as a limitation of this study — see
> `06_literature_review.md`. That document adds eleven further sources
> gathered by web search specifically for this revision, including a
> near-identical campus-canteen usability study, an empirical audit of
> data-retention disclosure practices across the Play Store, UPI-specific
> adoption research, and a 2023 study documenting accessibility failures in
> Swiggy and Zomato specifically — the two apps every participant in this
> study already uses.

Two sources (S11, S12) were **added after the September 2026 interview
round**, because the interviews produced findings the original ten did not
explain: the sold-out affordance failure and the imported-mental-model
pattern. One source (S6, WCAG) has been **explicitly reframed**, because the
real sample produced no accessibility data and it would be dishonest to keep
citing it as evidence for a finding.

---

**S1. Nielsen, J. (1994). *10 Usability Heuristics for User Interface
Design.* Nielsen Norman Group.**
https://www.nngroup.com/articles/ten-usability-heuristics/
Used as the evaluation lens for the task observations. Two heuristics do
most of the work in this study: *visibility of system status*, which
motivated the live order-status screen (T5, the design's strongest result)
and which the sold-out state violates by hiding availability until the
detail view (Theme 1); and *help users recognise, diagnose and recover from
errors*, which is precisely what the mute disabled button fails to do —
P7's *"no popup explanation or restock timer appeared"* is a textbook
statement of that heuristic being breached.

**S2. Brooke, J. (1996). SUS: A 'quick and dirty' usability scale. In P. W.
Jordan, B. Thomas, I. L. McClelland, & B. Weerdmeester (Eds.), *Usability
Evaluation in Industry* (pp. 189–194). CRC Press / Taylor & Francis.**
Source of the standard ten-item scale used verbatim in Part C of the
instrument. Using the original unmodified wording is what makes this study's
mean of 85.4 comparable to published benchmarks (S8) rather than an
arbitrary in-house number.

**S3. Rudd, J., Stern, K., & Isensee, S. (1996). Low vs. high-fidelity
prototyping debate. *Interactions*, 3(1), 76–85. ACM.**
https://dl.acm.org/doi/10.1145/223500.223514
Justifies evaluating flow and concept with a low-fidelity, wireframe-style
clickable prototype at this stage rather than a polished mockup. It also
sets the boundary for which findings this study can legitimately act on:
structural results (where status lives, how the menu is ordered, which
payment rail is default) are in scope; P4's praise for *"smooth
animations"* and requests for haptics are not, and were deliberately not
acted upon.

**S4. Maister, D. (1985). The psychology of waiting lines. In J. A. Czepiel,
M. R. Solomon, & C. F. Surprenant (Eds.), *The Service Encounter*. Lexington
Books.**
Maister's finding that *perceived* wait time is driven by uncertainty rather
than duration is the theoretical basis for the token-and-tracker feature,
and it explains why that feature is the study's strongest result (C4 = 4.71;
every participant's D7 answer is about waiting or uncertainty). The
interviews extended its application: three participants want the prep-time
estimate *before* committing to an order, which is the same principle
applied to the decision stage rather than the waiting stage (Theme 5).

**S5. Adams, A., & Sasse, M. A. (1999). Users are not the enemy.
*Communications of the ACM*, 42(12), 39–46.**
https://dl.acm.org/doi/10.1145/322796.322806
Argues that user distrust of, or non-compliance with, security mechanisms is
usually a rational response to poor communication and design rather than
user carelessness. This frames Theme 3 directly: every participant said they
would trust the app *on condition* that it routes through UPI or institute
SSO and stores no credentials. Under this framing those conditions are not
an obstacle to be persuaded away with reassuring copy — they are a
specification for how the payment flow should be built.

**S6. World Wide Web Consortium (2018). *Web Content Accessibility
Guidelines (WCAG) 2.1.*** https://www.w3.org/TR/WCAG21/
**Reframed after the real study.** All seven participants answered "none" or
left the accessibility question blank, so this round produced **no
accessibility findings whatsoever**, and none are claimed. WCAG is retained
as a *proactive design standard* applied to the v2 changes — specifically
the "use of colour" criterion, which is why the new sold-out state pairs an
icon and a text label with the grey treatment instead of relying on shading
alone, and why status indicators do not encode meaning in colour alone. Its
role is now normative rather than evidential. Recruiting participants with
accessibility needs is the top priority for the next round.

**S7. Taylor, S., Jr. (2020). Campus dining goes mobile: Intentions of
college students to adopt a mobile food-ordering app. *Journal of
Foodservice Business Research*, 24(2), 121–139.**
https://doi.org/10.1080/15378020.2020.1814087
The most directly on-topic empirical source: what drives or blocks college
students' intention to adopt a campus mobile food-ordering app, using UTAUT
with time-pressure-related moderators. It supports treating intention to use
as an outcome measure in its own right (captured here via SUS item 1 and
custom item C6 = 4.43), and it corroborates the sample's own profile — a
high-frequency, time-pressured student population averaging 7.9 canteen
visits per week.

**S8. Sauro, J. (2011). *Measuring Usability with the System Usability Scale
(SUS).* MeasuringU.** https://measuringu.com/sus/
Establishes the ~68 cross-study average and the adjective/grade bands used
to interpret individual scores. This is what allows the study to say that
85.4 sits well above benchmark while also flagging that six of seven scores
cluster at the top of the scale — the basis for the ceiling-effect caution
in `03_quantitative_analysis.md` §4, which matters more than the headline
number.

**S9. Fogg, B. J. (2003). Prominence-Interpretation Theory: Explaining How
People Assess Credibility Online. Stanford Persuasive Technology Lab;
summarised by Nielsen Norman Group.**
https://www.nngroup.com/articles/prominence-interpretation-theory/
Credibility is assessed in two steps — the user must first *notice* an
element, then *judge* it. This explains the study's central
usable-privacy result: the Data & Privacy screen existed and worked, yet C5
is the lowest-scoring item (3.43) and T6 the slowest task. If a privacy
control is not prominent enough to be found, no credibility judgement about
data handling is ever formed, and a correct privacy screen buys no trust.
It also explains why the fix in Theme 4 is ordering and labelling rather
than new functionality.

**S10. Nielsen Norman Group (2020). Confirmation Dialogs Can Prevent User
Errors.** https://www.nngroup.com/articles/confirmation-dialog/
Confirmation dialogs are appropriate before costly or hard-to-reverse
actions but counterproductive when overused. This justified confining the
confirm-before-pay modal to the payment step and not to cart actions, and
the interviews validated the decision: P4 volunteered the *"explicit
confirmation dialogs"* as a reason the app felt reliable. The same source
supports the related v2 change of making the wallet deduction explicit on
the confirmation screen, after three participants reported uncertainty about
the balance (Theme 3).

**S11. Norman, D. A. (2013). *The Design of Everyday Things* (Revised and
expanded edition). Basic Books.** *(Added after the interview round.)*
Norman's distinction between an **affordance** and a **signifier** — what an
object permits versus what it communicates — is the most precise available
explanation of the study's dominant defect. The sold-out item card signified
"tappable" while the control inside it afforded nothing, which is exactly
what P6 described: *"the item card was still clickable even though the
action button inside was disabled."* Norman's treatment of **feedback**
(every action should produce an immediate, informative response) covers the
second half of the same defect, the disabled button that reports a fact and
offers no next step. This source is the theoretical basis for redesigning
the state at the grid level rather than merely restyling the label.

**S12. Nielsen, J. — *Jakob's Law of Internet User Experience* ("users spend
most of their time on other sites, so they prefer your site to work the same
way as all the other sites they already know").** *(Added after the
interview round.)*
https://www.nngroup.com/videos/jakobs-law-internet-ux/
Directly explains Theme 6. All seven participants are habitual Swiggy/Zomato
users, and five described interacting with controls this prototype does not
have — a price slider, a bottom-sheet cart, restock timers, notify-me
buttons. Under Jakob's Law those are not simply reporting errors; they are
evidence of the conventions this population expects a food-ordering app to
honour. It is also the reason two of those expectations (price filtering and
notify-when-available) were adopted in v2 while cosmetic ones (haptics,
animated sheets) were not — the law argues for matching *interaction
conventions*, not for imitating polish a low-fidelity prototype should not
have (S3).

---

## How secondary research maps to primary findings

| Source | Primary finding it explains or justifies |
|---|---|
| S1 Nielsen heuristics | Why status visibility (T5) succeeds and why the mute disabled state (Theme 1) fails |
| S2 Brooke (SUS) | Enables benchmarking the 85.4 mean against an external standard |
| S3 Rudd, Stern & Isensee | Justifies the fidelity level; sets which v2 changes are in scope |
| S4 Maister (waiting lines) | Why the token/tracker is the strongest result, and why prep time must move upstream (Theme 5) |
| S5 Adams & Sasse | Reframes the seven conditional trust answers as a specification (Theme 3) |
| S6 WCAG 2.1 | Normative standard for the new non-colour-dependent sold-out state; **no accessibility findings claimed** |
| S7 Taylor (2020) | Corroborates the target population and the use of intention-to-adopt as an outcome |
| S8 Sauro (SUS norms) | Benchmark and grade bands; basis for the ceiling-effect caution |
| S9 Fogg (P-I Theory) | Why a working privacy screen still scored lowest (C5) and took longest to find (T6) |
| S10 NN/g confirmation dialogs | Validates keeping the confirm-before-pay step; supports explicit deduction feedback |
| S11 Norman (affordance/signifier/feedback) | The mechanism behind Theme 1 — the card signals "tappable", the control affords nothing |
| S12 Jakob's Law | Why participants described controls that do not exist, and which of those to adopt (Theme 6) |
