# CanteenGo — Low-Fidelity Prototype (v2)

A clickable, low-fidelity wireframe prototype of a campus canteen ordering
app, built for the CSE 347/547 | DES306/525 Usability Study (Assignment I).
Plain HTML/CSS/JS, no build step, no dependencies, no backend.

**v2 is the post-interview revision.** v1 was tested with seven participants
on 15 September 2026; every change below is traceable to what they said. The
evidence for each is in `../research/04_qualitative_analysis.md` (themes) and
`../research/03_quantitative_analysis.md` (task metrics).

## Run it
Open `index.html` in any modern browser. No server required.

## Flow
Login (Campus SSO or ID+PIN or guest) → Browse / search / filter → Item
detail → Add to cart → Cart → Checkout → Payment → Confirm modal → Order
confirmation (token + receipt) → Live tracking (status stepper + ready
state) → Profile → Payment Methods & Security / Data & Privacy.

## What changed in v2, and why

| # | Change | Driven by | Evidence |
|---|---|---|---|
| 1 | **Sold-out status moved onto the menu grid** — a ribbon with an icon and an uppercase label over the card image, plus a dashed card treatment, instead of a faint italic caption visible only after opening the item | Theme 1 | P2: *"Discovering an item was sold out only after clicking into its detailed view"*; P6: *"Clicking into a sold-out item card only to realize the internal button was disabled"*; P3: *"the lack of immediate visual feedback on unavailable menu items"* |
| 2 | **The sold-out detail state now explains itself** — states when the item returns instead of only that it is unavailable | Theme 1 | P3: *"the disabled msg should have a small written down thing also"*; P7: *"No popup explanation or restock timer appeared"* |
| 3 | **"Notify me when it's back" added** to sold-out items | Theme 1 | P4: *"Add a 'Notify Me When Restocked' button on sold-out item cards"* |
| 4 | **Suggested in-stock alternatives** from the same stall on the sold-out screen | Theme 1 | P4: *"the disabled card lacked a quick 'Suggest Similar' … affordance"* |
| 5 | **"Hide sold-out items" filter toggle** | Theme 1 | P7: *"Include a quick toggle on the main home screen to hide sold-out items entirely"* |
| 6 | **UPI is now the default, first-listed payment method**; Campus Wallet is second | Theme 3 | 6 of 7 prefer UPI, 1 cash, **0 chose Campus Wallet** — which v1 used as its default |
| 7 | **Wallet balance and whether it covers the order are shown before selecting it** | Theme 3 | P2: *"Wallet balance was not shown upfront until the payment method was selected"*; P5: *"Had to check if there was enough balance"* |
| 8 | **Explicit payment receipt** on confirmation (amount deducted, resulting balance) | Theme 3 | P7: *"Balance deduction confirmation was subtle"* |
| 9 | **UPI microcopy states nothing is stored** — no PIN, card number or CVV | Theme 3 | All 7 trust answers are conditional on not storing credentials |
| 10 | **Campus SSO added as the primary login path** | Theme 3 | P2: *"authenticated university single sign-on"*; P7: *"Integration with the standard institute SSO portal"* |
| 11 | **Profile menu reordered** — Payment Methods & Security and Data & Privacy at the top, with icons and one-line descriptions | Theme 4 | P6: *"Reorganize the profile tab so that 'Payment Methods & Security' sits at the top"*; P4 asked for clearer icons; T6 was the slowest task in the study |
| 12 | **Privacy link placed inside Order History** (and on the payment screen) | Theme 4 | P3, P2, P7 all looked in Order History *first* when hunting for privacy controls |
| 13 | **Data & Privacy rewritten** to state retention (90 days), exactly what the stall can and cannot see, that location is never collected, and that no spending profile is built | Theme 2 | All 7 asked a data question; C5 was the study's lowest-rated item (3.43) |
| 14 | **"Download my data"** control added alongside "Clear order history" | Theme 2 | Retention/portability questions from P6, P7 |
| 15 | **Prep-time estimates on item cards, item detail, cart and checkout** — before committing, not after | Theme 5 | P7: *"inability to see estimated preparation times … prior to placing them in the cart"*; P5, P2 said the same in D7 |
| 16 | **Prominent "READY FOR PICKUP" state** naming the token and counter, plus copy saying the app will alert you | Theme 5 | P6: *"Crowded pick-up counters where people shout token numbers over background noise"* |
| 17 | **Discrete max-price filter chips** (≤₹50 / ≤₹75 / ≤₹100) rather than a slider | Theme 6 | P3: the slider *"skipped from ₹50 directly to ₹75 on the first drag"* — discrete chips cannot skip a value |

## What deliberately did *not* change

Being evidence-led cuts both ways. These were left alone because the data
does not support touching them:

- **The cart quantity stepper.** v1's README described its 26px buttons as a
  deliberate defect. T2 then scored a **perfect 5.00/5 ease with zero errors
  across all seven participants** — the best-performing task in the study.
  There is no evidence for a change, so there isn't one.
- **The confirm-before-pay modal.** Kept, and kept *only* at payment. P4
  named it as a reason the app felt trustworthy.
- **Greyscale, boxy, unbranded visuals.** This is still a low-fidelity
  prototype (Rudd, Stern & Isensee — S3). P4's requests for *"smooth
  animations"* and haptic feedback are out of scope at this fidelity and
  were not acted on.
- **Accessibility-specific changes are not claimed as findings.** All seven
  participants reported no accessibility needs, so this round produced no
  accessibility data. WCAG 2.1 was applied *proactively* to the new sold-out
  state (icon + text label, not shading alone) rather than in response to an
  observed defect.

## Files
- `index.html` — all screens
- `styles.css` — wireframe styling (v2 components are grouped at the end)
- `app.js` — navigation, cart/order state, filters, notify list, tracking
- `artifact_prototype.html` — the same prototype merged into a single file

## State/data notes
All data is in-memory; nothing is persisted or sent anywhere, and reloading
resets the app. Two items are hard-coded as sold out (Chole Bhature, Spring
Rolls) to support task T3.

## Verification
`index.html` was exercised end-to-end by an automated headless run covering
all six task paths plus the v2 states — SSO login, grid sold-out rendering,
the hide-sold-out and max-price filters, notify-me, suggested alternatives,
wallet coverage and deduction, the ready-for-pickup state, the reordered
profile, the privacy controls, and the empty-cart guard — **44 checks, all
passing**. Live in-browser testing via the browser extension was unavailable
in this environment, so the headless pass substitutes for it.
