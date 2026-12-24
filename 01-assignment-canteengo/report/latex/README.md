# CanteenGo Report — LaTeX Build

A plain, single-column, print-formatted LaTeX version of the full Usability
Study Report, kept in **one self-contained file** so it can be dropped
straight into Overleaf and edited without juggling includes.

```
CanteenGo_Report.tex    The whole report: preamble + title page + all 14 sections
CanteenGo_Report.pdf    Compiled output (14 pages)
```

## Before you submit

Fill in the two placeholders near the top of `CanteenGo_Report.tex`
(search for `TODO`):

```tex
\newcommand{\studentName}{TODO: Your Full Name}
\newcommand{\studentID}{TODO: Student / Roll Number}
```

## Compiling

- **Overleaf (easiest, no install):** new blank project, upload
  `CanteenGo_Report.tex`, click *Recompile*. Works with the default
  pdfLaTeX compiler.
- **Locally with Tectonic:** `brew install tectonic`, then
  `tectonic CanteenGo_Report.tex`. No sudo, no multi-gigabyte install.
- **Locally with MacTeX/TeX Live:** `pdflatex CanteenGo_Report.tex`, run
  twice so the table of contents settles.

**Verified:** compiles with **zero warnings** (no overfull/underfull boxes),
14 pages, and all 31 statistics in the PDF were checked programmatically
against `research/analysis_results.json`.

## Format notes

- Plain single-column `article` class, standard report layout: title page,
  table of contents, numbered sections.
- **No colour anywhere.** No `xcolor`, no coloured boxes, no coloured links
  (`hyperref` is loaded with `hidelinks`). Callout boxes are plain black
  rules on a white background (title bars fill solid black with white
  text). Emphasis in prose and tables is bold/italic only — the weak-task
  figures (T3, T6) are bold, not red.
- Custom environments: `infobox` (bordered callout with a solid-black title
  bar), `keybox` (same, used for pull-out observations), `pquote`
  (participant quote with a left rule and right-aligned attribution via
  `\attrib{}`).
- `R{width}` is a ragged-right paragraph column, used in every table — plain
  `p{}` columns justify their text and produce stretched, gappy cells in
  narrow widths.

## Editing notes

- **Keep new text ASCII-only.** Amounts are written `Rs.` rather than the
  rupee glyph, which is absent from the default Latin Modern fonts and fails
  under pdfLaTeX. Use `---` for em dashes, `` `` `` / `` '' `` for quotes,
  and `$\rightarrow$` for arrows.
- Source of truth for all content is `report/Usability_Study_Report.md`; if
  you change a number here, change it there too (and vice versa).
