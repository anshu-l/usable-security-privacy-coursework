# Literature Review

`05_secondary_research.md` is a practitioner bibliography: twelve sources,
each tied to one specific design decision or finding in this report. This
document is different in kind. It is a **thematic literature review** —
gathered by web search specifically for this revision — that situates
CanteenGo's findings inside the published research on campus food-ordering
apps, queueing psychology, mobile payment trust, data-retention
transparency, and food-app accessibility. Six themes; each synthesises
multiple sources rather than listing them, and each ends by stating
plainly what it does for this study: corroborate a finding, sharpen it, or
expose a limitation the report should own rather than hide.

Eleven of the sources below are new to this project. One (Maister, 1985)
and one (Fogg, 2003) are carried over from `05_secondary_research.md`
because they are load-bearing for this review's argument; they are not
re-annotated here. A consolidated reference list is at the end.

---

## 1. Mobile food-ordering adoption: why campus users adopt, and what they expect

Four studies converge on the same causal chain — **ease of use and design
quality drive satisfaction, and satisfaction drives continued use** — while
adding population-specific detail that matters for a campus product.

Taylor (2020), already in this project's bibliography, applies UTAUT to
college students specifically and finds that time pressure and
productivity-orientation *moderate* adoption intention: students under
more time pressure are more sensitive to how well a food-ordering app
performs. Alalwan (2020), in a broader empirical model of continued use
(*International Journal of Information Management*, 50, 28–44),
independently identifies **order tracking** as a significant driver of
e-satisfaction and repeat use — the same feature this study's Theme 1
(order tracking) validated with a 4.71/5 attitudinal score and the
fastest median task time in the dataset, arrived at by a completely
different method (structural equation modelling on a large sample vs.
seven task-based interviews). Lee, Lee, and Jeon (2017) model the
earlier step in the chain: system quality and design quality shape
perceived ease of use, which shapes attitude, before satisfaction even
enters the picture — a reminder that this study's participants were
already evaluating CanteenGo against a mental model of *what a
well-designed food app looks like*, not against a blank slate (directly
relevant to Theme 6, below).

The closest single comparator is Ahmad Fakri, Ismail, and Mohd Lokman
(2022), a usability study of **e-Runner**, a mobile ordering app built for
a Malaysian school canteen, evaluated during the exact scenario this
project targets: short, fixed breaks, students "rushing for meals between
work." Their instrument combined pre/post-test surveys, a structured
interview, and task-performance observation across nine tasks with 50
participants (students and canteen operators) — structurally the same
design as this study, at seven times the sample size. They report 90%+
task completion, an average satisfaction score above 85%, and an overall
usability score of 91%. CanteenGo's SUS of 85.4 and 88.1% clean success
sit in the same band. This matters for how this report's own numbers
should be read: a very high score on a first-deployment campus canteen app
is not, on its own, evidence of inflation or acquiescence bias — it is
consistent with at least one other real study measuring the same kind of
product with a comparable instrument. It does not resolve the
ceiling-effect concern raised in `03_quantitative_analysis.md` §4 (Ahmad
Fakri et al.'s sample was drawn from an actual, non-homogeneous school
population, including staff, which this study's was not), but it does mean
the *magnitude* of CanteenGo's scores is plausible rather than suspicious.

**What this adds:** independent, methodologically distinct confirmation
that (a) order tracking is a real satisfaction driver, not a quirk of this
sample, and (b) a canteen ordering app scoring in the high-80s to
low-90s on usability instruments during a first deployment is a
documented, replicated pattern — not an outlier this study should be
embarrassed by or suspicious of.

## 2. The psychology and economics of queueing

Maister's (1985) argument — that uncertain waits feel longer than
informed ones — is the theoretical backbone of this project's strongest
finding (Theme 5) and is unchanged by this search. Two further sources
extend it in directions this study could not test on its own.

Larson (1987), writing in *Operations Research* (35(6), 895–905), reframes
queueing as a problem of **social justice**, not only perception: how a
queue is structured determines who waits, and unequal waiting is
experienced as unfair independent of its length. This is a materially
different claim from Maister's, and it points at something CanteenGo's
study genuinely cannot see. Every one of the seven participants in this
study evaluated the app *as an app user* — nobody in the sample
experienced the counter side of a hybrid queue, where some customers skip
the line because they pre-ordered and others do not.

Robbins (2021), in a discrete-event simulation of order-ahead apps at
quick-service restaurants (*Journal of Strategic Innovation and
Sustainability*, 16(2), 72–87), makes this concrete. His model confirms
that order-ahead systems reduce *total* system wait time — the
efficiency case for CanteenGo's core design — but explicitly flags that
walk-in customers "may feel slighted as customers arrive and skip the
line," even though the system as a whole is faster. That is Larson's
fairness concern, quantified.

**What this adds:** a literature-grounded articulation of a limitation
this study's own data cannot surface. CanteenGo's seven participants are
all committed app users; none of them is the counter-only user standing
in the physical line while a pre-ordering peer walks past them. Robbins
and Larson together turn "we didn't test this" from a generic disclaimer
into a specific, named research question for the next round: does the
token system's efficiency gain come at a perceived-fairness cost for
students who don't use the app, and if so, does that matter for adoption
at scale? Section 11's recommendation to "recruit beyond the peer group"
now has a specific reason to include counter-only users, not just a
methodological instinct to diversify.

## 3. Usable security and trust in mobile payments

Adams and Sasse's (1999) argument — that when users distrust or route
around a security mechanism, this is usually a rational response to poor
communication rather than user error — is already this project's
theoretical anchor for Theme 3. What is worth adding is that this
26-year-old argument predicts, almost word for word, what seven real
participants said in September 2026 about why they would trust CanteenGo:
every one of them named an architectural condition (route through UPI or
institutional SSO, store no credentials) rather than a request for
reassurance. That is not a coincidence this report should let pass
without comment — it means the finding is not a one-off quirk of this
sample but a fresh instance of a well-established pattern.

Bravo-Lillo, Cranor, Komanduri, Schechter, and Sleeper (2014), presented
at the USENIX Symposium on Usable Privacy and Security (SOUPS), supply the
empirical mechanism behind a design choice this report defends on
practitioner authority alone (NN/g, §8 S10 in `05_secondary_research.md`):
repeated, generic confirmation dialogs produce **habituation** — users
stop reading them and click through automatically, which defeats the
dialog's purpose. Their experimental finding that confirmations work only
when they are rare, specific, and reserved for consequential actions is
the peer-reviewed version of exactly the design rule CanteenGo v1 and v2
both follow: one confirmation step, at payment only, naming the amount
and method. P4's debrief comment — that the confirmation dialog was a
reason he trusted the app — is a single data point; Bravo-Lillo et al.
is the reason to expect that comment generalises rather than being
idiosyncratic to P4.

Finally, Kiran and Vedala (2025), publishing in *Humanities and Social
Sciences Communications* (a Nature-portfolio journal), apply UTAUT
specifically to UPI adoption using survey data from 416 real Indian UPI
users, with perceived trust as an explicit factor in the model. This
grounds Theme 3's most uncomfortable number — six of seven participants
prefer UPI and zero prefer the campus wallet CanteenGo v1 defaulted to —
in the actual national payments literature rather than treating it as a
coincidence of a seven-person convenience sample. UPI is not merely what
these seven people happen to use; it is the rail the wider literature
also identifies as the trust-bearing default in this market.

**What this adds:** three independent lines of evidence — a 26-year-old
usable-security argument, a peer-reviewed habituation study, and a 2025
UTAUT study on 416 real UPI users — that converge on the same two design
decisions CanteenGo v2 actually made (UPI-first, confirm-only-at-payment).
This is the strongest-supported theme in the whole project.

## 4. Data retention, transparency, and the limits of disclosure

Theme 2 — every participant asked a data question, and C5 ("I understood
what data is stored") was the study's lowest-rated item — reads, on its
own, like a defect specific to CanteenGo v1. Two 2024–2026 sources
change that reading.

Rodriguez, Fernandez-Aller, Del Alamo, and Sadeh (2024), presented at the
IEEE European Symposium on Security and Privacy Workshops, audited data
retention disclosures across the Google Play Store at scale and found that
**explicit, stated retention periods are rare — opacity is the norm**,
not the exception, across the mobile app ecosystem. CanteenGo v1's privacy
screen, which stated what was collected but never how long it was kept,
was not an unusually bad implementation. It was a typical one. That
reframes the v2 fix (a stated 90-day retention period) from "correcting an
oversight" to "doing something most apps in this category still do not
do" — which is a stronger, more specific claim for §11's recommendations
than the original framing supported.

Wang, Liu, and Shi (2026), in *Behavioral Sciences* (16(8), 1302), add a
finding that should directly shape *how* CanteenGo's privacy screen is
written, not just *whether* it exists: transparency about high-sensitivity
information (their example: financial data) increases users' sense of
control and their intention to keep using the app, while transparency
about low-sensitivity information can instead produce cognitive fatigue
that *discourages* continued use. This is a genuinely useful, non-obvious
result for this project, because it argues against the naive fix of
"just disclose everything in more detail." It supports, after the fact,
the specific choice v2's privacy screen actually made: four short,
targeted statements answering the four questions participants actually
asked (retention, third-party visibility, location, profiling) rather
than a long, exhaustive privacy policy. Wang et al. gives a reason to
expect that the longer version would have been the worse design, not
merely a less efficient one.

**What this adds:** the retention-opacity finding upgrades v2's privacy
fix from a bug fix to a stated differentiator, and the transparency-fatigue
finding is a caution against over-correcting Theme 2 by adding more
disclosure than participants actually asked for.

## 5. Accessibility of food-ordering interfaces

This project's most honest limitation, stated plainly in
`03_quantitative_analysis.md` §4 and Report §13, is that all seven
participants reported no accessibility needs, so the study produced **no
accessibility data**. This search found a reason that gap deserves more
attention than a disclaimer.

Nair, Mathew, Mei, Milallos, Chelladurai, and Oh (2023), presented at
ACM MobileHCI, ran an online survey with 166 respondents and
semi-structured interviews with 12 blind and visually impaired (BVI)
individuals about food-delivery app use. They document persistent,
concrete usability and accessibility failures in mainstream apps in this
category — and, specifically, that popular platforms including **Swiggy
and Zomato** have known voice-accessibility and screen-reader
shortcomings. Every one of this study's seven participants is a fluent,
satisfied Swiggy/Zomato user; that is precisely the population Nair et
al.'s findings suggest is least likely to include BVI users, because the
mainstream apps this project's sample is fluent in are among the ones
documented as inaccessible to them.

This does not mean CanteenGo's sample failed to recruit accessibility
users by chance. It suggests a **structural** reason: convenience sampling
from a peer group of Swiggy/Zomato-fluent students is close to sampling
*from* the population these apps already serve, which is not neutral with
respect to accessibility. The absence of accessibility data in this study
is not just a sampling gap to fix next round — it is a plausible instance
of the same exclusion pattern Nair et al. document at scale.

**What this adds:** the recommendation in Report §11 to "recruit
participants with a stated accessibility need" now has a specific,
literature-backed reason attached to it, rather than resting on general
best-practice advice. It also means WCAG 2.1 (used normatively in this
report, not as evidence — see `05_secondary_research.md` S6) is applied
against a backdrop where the product category it targets has a
documented, independently verified track record of getting exactly this
wrong.

## 6. Interface conventions, affordances, and familiarity

Norman's (2013) affordance/signifier distinction and Jakob's Law (a card
that signals "tappable" while affording nothing; users expecting a new
app to work like the apps they already use) remain, after this search,
the correct and current framing for Themes 1 and 6. No source found here
supersedes or meaningfully extends either concept for this project's
purpose, so both are retained from `05_secondary_research.md` without
re-annotation. What this search does add is the adoption literature in
Theme 1 above (Lee, Lee & Jeon, 2017, on design-quality-driven
expectations), which supplies an empirical, rather than purely
theoretical, reason to expect participants to import conventions from
apps they already use.

## 7. A correction to the usability-measurement citation

`03_quantitative_analysis.md` and the report attribute the adjective
grading bands used to interpret individual SUS scores ("excellent,"
"good," "OK," "poor") informally to Sauro (2011). That is imprecise. The
adjective-rating scale is Bangor, Kortum, and Miller's (2009) contribution
(*Journal of Usability Studies*, 4(3), 114–123): they added a seven-point
adjective-anchored item to nearly 1,000 SUS administrations and found it
correlated strongly with the numeric SUS score (r = 0.822), which is what
licenses translating a score like P1's 62.5 into a qualitative label like
"OK" at all. Sauro (2011) is still the correct source for the ~68
cross-study benchmark mean this report compares against; Bangor, Kortum,
and Miller (2009) is the correct source for the adjective bands
themselves. Both are now cited.

---

## Synthesis: what this review is for

None of CanteenGo's six qualitative themes turns out to be idiosyncratic
to this sample of seven. Order tracking as a satisfaction driver, rational
distrust as a response to poor security communication, confirmation-dialog
habituation, retention-period opacity as an industry norm, and
accessibility gaps concentrated in exactly the mainstream apps this
sample is fluent in — each has an independent basis in published research
that this study's seven participants could not, by themselves, establish.
That raises confidence that redesigning around these findings (the
seventeen changes in prototype v2) is addressing real, generalisable
usability and usable-security patterns, not overfitting to seven people's
individual preferences. It also does the opposite where the literature
argues for restraint: Wang, Liu, and Shi's transparency-fatigue finding is
a reason v2's privacy screen stayed short and targeted rather than growing
into a longer policy document, and Robbins' and Larson's queueing-fairness
work names a real question — the effect of a hybrid queue on non-app
users — that this study was not positioned to answer and should not claim
to have answered.

---

## References (new sources gathered for this review)

Ahmad Fakri, N. Z., Ismail, A., & Mohd Lokman, A. (2022). User requirements
and usability testing on a mobile application for food ordering canteens.
*Malaysian Journal of Medicine and Health Sciences*, 18(Suppl 9), 34–39.

Alalwan, A. A. (2020). Mobile food ordering apps: An empirical study of
the factors affecting customer e-satisfaction and continued intention to
reuse. *International Journal of Information Management*, 50, 28–44.
https://doi.org/10.1016/j.ijinfomgt.2019.04.008

Bangor, A., Kortum, P., & Miller, J. (2009). Determining what individual
SUS scores mean: Adding an adjective rating scale. *Journal of Usability
Studies*, 4(3), 114–123.

Bravo-Lillo, C., Cranor, L., Komanduri, S., Schechter, S., & Sleeper, M.
(2014). Harder to ignore? Revisiting pop-up fatigue and approaches to
prevent it. *Proceedings of the Tenth Symposium on Usable Privacy and
Security (SOUPS 2014)*, 105–111.

Kiran, K. P., & Vedala, N. S. (2025). Assessing Unified Payments Interface
(UPI) adoption and usage through the interplay of UTAUT factors.
*Humanities and Social Sciences Communications*, 12, Article 1060.
https://doi.org/10.1057/s41599-025-05313-w

Larson, R. C. (1987). OR forum—Perspectives on queues: Social justice and
the psychology of queueing. *Operations Research*, 35(6), 895–905.
https://doi.org/10.1287/opre.35.6.895

Lee, E. Y., Lee, S. B., & Jeon, Y. J. J. (2017). Factors influencing the
behavioral intention to use food delivery apps. *Social Behavior and
Personality*, 45(9), 1461–1474.

Nair, A., Mathew, R., Mei, Z., Milallos, R., Chelladurai, P. K., & Oh, T.
(2023). Investigating the user experience and challenges of food delivery
applications for the blind and visually impaired. *Proceedings of the
25th International Conference on Mobile Human-Computer Interaction
(MobileHCI '23)*. https://doi.org/10.1145/3565066.3608688

Robbins, T. R. (2021). The impact of mobile order ahead apps on QSR
queuing. *Journal of Strategic Innovation and Sustainability*, 16(2),
72–87.

Rodriguez, D., Fernandez-Aller, C., Del Alamo, J. M., & Sadeh, N. (2024).
Data retention disclosures in the Google Play Store: Opacity remains the
norm. *2024 IEEE European Symposium on Security and Privacy Workshops
(EuroS&PW)*, 19–23. https://doi.org/10.1109/EuroSPW61312.2024.00009

Wang, J., Liu, W., & Shi, G. (2026). Double-edged sword effect of
information usage transparency in privacy policies on users' continuous
use intention of apps. *Behavioral Sciences*, 16(8), 1302.
https://doi.org/10.3390/bs16081302

*(Carried over from `05_secondary_research.md`, not re-annotated: Maister,
1985; Fogg, 2003; Norman, 2013; Nielsen's Jakob's Law; Adams & Sasse,
1999; Brooke, 1996; Sauro, 2011; WCAG 2.1.)*
