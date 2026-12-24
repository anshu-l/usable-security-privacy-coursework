# CanteenGo Figma Prototype Builder

A Figma plugin that rebuilds the CanteenGo low-fidelity prototype as real,
editable Figma frames — 12 screens, greyscale wireframe styling matching
`prototype/styles.css`, with the click-through prototype links already wired.
Run it once and you get a genuine shareable Figma prototype link, not a set
of flat screenshots.

## Why a plugin instead of pasting screenshots

The assignment (see `Assignment#1.pdf`) only asks for a link to a low-fidelity
prototype — Figma isn't required, and the GitHub Pages deployment already
satisfies that. This exists because you asked for a Figma version alongside
it. Building it this way means the layers stay editable in Figma if you want
to adjust anything, and the navigation (including "sold out" and the back
button) actually clicks through.

## Setup (5 minutes, one-time)

1. Open **Figma desktop app** (the plugin API for local plugins needs the
   desktop app, not the browser).
2. Create a new design file (or open an existing one — the plugin adds new
   frames, it doesn't touch anything else on the page).
3. Menu: **Plugins → Development → Import plugin from manifest…**
4. In the file picker, select `manifest.json` from this folder
   (`figma-plugin/manifest.json`).
5. Menu: **Plugins → Development → CanteenGo Prototype Builder** to run it.

It runs once, builds all 12 screens laid out in a grid, wires every
button/link/back-button to the right destination, and sets the Login screen
as the prototype's starting frame. Takes a few seconds.

## After it runs

- Click the **Present** (▶) button in the top-right of Figma, or press
  the **Play** icon, to test the prototype in-browser.
- To get a shareable link: **Share → Copy link**, then make sure the link
  share setting allows "Anyone with the link" to view (top-right Share
  dialog) so your teacher can open it without a Figma account/login prompt
  blocking them. If your Figma plan restricts public sharing, use "Anyone in
  \[your Figma team]" only if your teacher will be added to that team —
  otherwise "Anyone with the link" is what you want.
- Everything the plugin created is normal Figma layers (frames, auto-layout,
  text) — you can restyle, move, or add to it like anything else you'd
  design by hand.

## Screens it builds

1. Login (SSO / ID+PIN / guest)
2. Home / Browse (menu grid, stall tabs, search)
3. Item detail (available item)
4. Item detail (sold out — the panel, "notify me", suggested alternatives)
5. Cart
6. Checkout
7. Payment (UPI default, wallet balance shown, privacy link)
8. Order confirmation (token + receipt)
9. Order tracking (status stepper, ready banner)
10. Profile
11. Payment Methods & Security
12. Data & Privacy

## Navigation wiring

Matches the fixed `goBack()` behavior in `prototype/app.js`: every topbar
back button uses Figma's native **BACK** prototype action, which pops the
click history the same way the app's nav stack does — so Payment → Data &
Privacy → back correctly returns to Payment, not to Profile, same as the
deployed prototype.

## If something looks off after running it

- **Missing font**: the script tries Inter, falling back to Roboto. If your
  Figma account has neither available, install/enable Inter first (it's free
  and built into Figma's default font list — check *Text → Fonts* if it
  doesn't show).
- **Re-running the plugin** adds a second full set of frames rather than
  replacing the first — delete the old set first if you want to regenerate.
- This targets the standard Figma Plugin API (`api: "1.0.0"` in
  `manifest.json`); if your Figma desktop app is very out of date, update it
  first.
