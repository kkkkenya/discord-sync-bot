# Brief v2: four A3 campus posters for Crux, in the "Tuko pamoja?" ad style

The owner found the first set too plain. Redo all four in the look of the Crux Harness TikTok ad. Look at `assets/style-ref-first-principles.png` and `assets/style-ref-contact-sheet.jpg` first: that is the target style. Overwrite `poster-1-tutor.html`, `poster-2-figures.html`, `poster-3-pastpapers.html`, `poster-4-price.html` in this folder. Touch no other file in the repo.

## Format (same as before)
- A3 portrait: `@page { size: A3 portrait; margin: 0 }`, one `.poster` element exactly 297mm x 420mm, `overflow: hidden`, html/body margin 0. Plain HTML + CSS, no JavaScript, no CSS animation, nothing loaded from the internet.
- Fonts, local only:
  `@font-face { font-family: "Fraunces"; src: url("assets/fonts/fraunces-latin-opsz-normal.woff2") format("woff2"); font-weight: 100 900; }`
  `@font-face { font-family: "Manrope"; src: url("assets/fonts/manrope-latin-wght-normal.woff2") format("woff2"); font-weight: 200 800; }`
  Headlines Fraunces 600, letter-spacing -0.02em, line-height 1.0. Everything else Manrope.
- Tokens: `--yellow #f2c200; --coral #e2674a; --ink #f4efe9; --ink-2 #b9aea3; --dark #17110d; --paper #f6f1e7`.
- Ember background (posters 2 and 3):
  `radial-gradient(70% 45% at 92% 4%, rgba(213,109,85,.34), transparent 70%), radial-gradient(65% 45% at 0% 92%, rgba(242,194,0,.17), transparent 70%), linear-gradient(170deg, #1d1511, #0e0a08)`.
- Glass card: `border-radius: 10mm; background: rgba(255,255,255,.07); border: 0.6mm solid rgba(255,255,255,.16); box-shadow: 0 8mm 22mm rgba(0,0,0,.45), inset 0 0.6mm 0 rgba(255,255,255,.12)`. Card labels: Manrope 800, uppercase, letter-spacing .14em, `--ink-2`.
- Yellow step circle (as in the ad): a yellow disc with a dark number, Manrope 800.
- Caption line under the card like the ad's ("Not memorised. **Understood.**"): Manrope 700, ink, with the key words in yellow `<b>`.
- Read from 3 metres: headline cap height at least 25mm. Card text at least 6mm. Caption at least 9mm.
- Footer on every poster (keep it, restyled): `assets/crux-icon.png` (about 22mm) + "Crux" in Fraunces, the link `crux.engineeringhub.site` in Manrope 800 at least 10mm tall, then `Engineering Study Hub · for KU engineering`. The QR `<img src="qr.svg">` at least 70mm wide on a white rounded square (padding 5mm) at bottom right.
- The cards are drawn mock-ups of the app in the ad's style (like the "Why it works" card), not screenshots. Keep any engineering in them correct.

## The four posters (use this copy exactly; you choose the layout within the style)

1. **poster-1-tutor.html — the hook.** Background: the ad's chalkboard: dark green `linear-gradient(170deg, #1f2e27, #0f1712)` with a faint chalk formula top-left in Fraunces at 25% opacity: `M = wL/4`. Top half: headline in off-white chalk serif `Tuko pamoja?` with the small line `every lecturer, every week` under it. Below, a yellow block full width (like the ad's EEEH frame) with huge Fraunces dark text `EEEH.` and a small line `the whole class`. Then a glass-free line on the green: `Crux doesn't take "eeeh" for an answer. It teaches from your unit's own notes and past papers.` with `"eeeh"` in yellow. No step circle on this one.

2. **poster-2-figures.html — figures.** Ember. Step circle `1`. Headline `Drag the load.` Sub line in `--ink-2`: `Watch the bending moment follow.` Glass card, label `BEAM · SIMPLY SUPPORTED`: a beam in ink with pin and roller supports, a yellow downward point-load arrow, a slider track under it with a yellow knob below the load, and under that the triangular bending moment diagram (peak under the load, filled with yellow at 20% opacity, yellow outline). Under the figure, a row of outline chips (yellow 0.5mm border, yellow text): `Trusses`, `Mohr's circle`, `Circuits`, `Three-phase`, `Root locus`, `Gas cycles`. Caption: `Figures you can <b>move</b>, drawn while the tutor explains.`

3. **poster-3-pastpapers.html — the wrong answer.** Ember. Step circle `2`. Headline `You were not pamoja.` (small yellow kicker above it: `CAT week.`). Glass card, label `PAST PAPER · Q3`, question text `A 6 m simply supported beam carries 10 kN at midspan. Find the maximum bending moment.` Then four numbered checkpoint rows: `1  Reactions: 5 kN each` (yellow tick), `2  Max moment is under the load` (yellow tick), `3  M = 5 × 6 = 30 kN·m` (coral border, coral cross, and a yellow pill to its right reading `Here.`), `4  Answer` (dim). Caption: `Wrong? Mark <b>the step where it broke.</b>` (The right value is 5 × 3 = 15 kN·m; step 3 is the planted mistake, so do not "fix" it.)

4. **poster-4-price.html — the price.** Background solid yellow like the ad's EEEH frame, dark text. Small kicker `Crux, for a whole semester:`. Huge Fraunces headline `50 bob.` (the biggest type on any poster). Line under it, Manrope 700: `First 7 days free. Sign in with Discord.` Then one dark card (`--dark` background, radius 10mm) with three rows in ink: `Gacrux · KES 50 a semester · 15 AI actions a day`, `Mimosa · KES 500 a semester · 40 a day, more models`, `Already on Gacrux? Upgrade for KES 350.` Plan names in yellow. On this poster the footer text is dark and the QR keeps its white square.

## Done when
- Four files render as single A3 pages, nothing cut off or overlapping, fonts load from `assets/fonts`, QR and icon show.
- Reply with the four file names and nothing else.
