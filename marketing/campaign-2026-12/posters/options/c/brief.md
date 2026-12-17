# Build brief for Gemini: Crux campaign option C (four A3 posters)

You are writing four self-contained HTML files into the folder this brief is in:
- poster-1-tutor.html
- poster-2-figures.html
- poster-3-pastpapers.html
- poster-4-price.html

Write only these four files. No other files. No external URLs, no CDN, no JavaScript needed, no animation. Reference only these local paths: `../../assets/fonts/fraunces-latin-opsz-normal.woff2`, `../../assets/fonts/manrope-latin-wght-normal.woff2`, `../../qr.svg`. Do not edit mock.html, mock.png, spec.md, copy.md or any file outside this folder.

Reference: open mock.html (it is poster 2, drawn already). Poster 2 must reproduce its look, numbers and layout; you may take its CSS and SVG as the starting point. Posters 1, 3 and 4 follow the same system.

Rules for every poster:
- One A3 portrait sheet, `@page { size: A3; margin: 0 }`, `.poster` 297mm x 420mm, overflow hidden, one page when printed.
- Every poster carries, verbatim, the block: "Crux is a study app for KU engineering units. Its tutor teaches from your unit's own notes and past papers. Then you practise real CAT and exam questions, and it shows where your working went wrong." plus the link crux.engineeringhub.site, the footer line "By the Engineering Study Hub", and the QR from ../../qr.svg at 48mm x 48mm in a white 56mm box (quiet zone kept, nothing overlapping it).
- Headline cap height at least 30 mm (46 mm Fraunces 700 gives about 32 mm). Exact headlines: "Tuko pamoja?" with band "EEEH."; "Turn the element."; "You were not pamoja."; "50 bob."
- Do not add any claim, word or number that is not in the spec below. Banned words: revolutionary, ultimate, unlock, supercharge, game-changer, effortless, seamless, ace, crush. Do not mention a desktop app or hub-PDF reading.
- No beam sketches anywhere.
- Numbers in the drawings are verified; do not change them. Draw every line hand-drawn (jittered polylines, fixed values, no libraries).

Self-check before you finish (verify each, fix, repeat):
1. Each file renders as exactly one A3 page (297 x 420 mm); nothing is cut off at any edge; no text overlaps another element; no text outside the sheet.
2. Headline cap height is at least 30 mm (font-size 46 mm or more for Fraunces).
3. QR is 48 mm in a 56 mm white box, fully visible, nothing on top of it.
4. The four copy items (Crux block, link, footer credit, headline) are present on every poster.
5. No http/https URLs and no files other than the three font/QR paths.
6. Poster 3 does not reveal which step is wrong.
7. All doodle text is 5.5 mm or larger on the sheet.

Everything below is the exact spec.

# Option C spec: "Notebook margin" (hand-drawn engineering doodles)

Direction: a cream graph-paper notebook page. Big Fraunces headline, ink-and-red-pen doodles that look hand-drawn but are exact. No beam sketches. Static, no motion. Reference render of poster 2: mock.html / mock.png (copy its CSS and its hand-drawn SVG approach).

## Shared system (all four posters)

Sheet: 297 mm x 420 mm, `@page { size: A3; margin: 0 }`, `.poster { width:297mm; height:420mm; overflow:hidden; position:relative }`. Doodles are one inline SVG, `viewBox="0 0 297 420"`, sized 297mm x 420mm, absolutely positioned under the HTML text. All SVG coordinates below are millimetres.

Palette (hex):
- paper #f4ecd8; grid lines #c9dde6 (0.25 mm lines, 6 mm pitch, CSS linear-gradients); red margin rule #d8452e at 55% opacity, 0.5 mm wide, at x = 14 mm
- ink navy #1f2a44 (headline, main strokes); pen red #d8452e (given values, loads, corrections); pen green #2f7d5b (results, constructions); highlighter yellow #f2c200 (headline highlight at 70%, fills at 14-18%); muted ink #5b6477 (footer credit)

Fonts: Fraunces (headline, weight 700) from `../../assets/fonts/fraunces-latin-opsz-normal.woff2`; Manrope (body, 600-800) from `../../assets/fonts/manrope-latin-wght-normal.woff2`; notes in SVG: `font-family: "Ink Free", "Segoe Print", cursive` (installed on Windows, nothing downloaded). Define @font-face exactly as in mock.html.

Hand-drawn rule: every line is a polyline split into ~9 mm segments, each inner vertex offset sideways by random +-0.35 mm (seeded, fixed values written into the file); circles are 48-point polygons with radius wobble +-0.3 mm and a 4% overshoot at the end; stroke-linecap round; stroke width 0.55 mm (0.8 mm for the hero curve); arrow heads are two 2.6 mm strokes at +-0.4 rad. Fills (yellow 14-18%) are drawn as a clean shape under the wobbly outline.

Footer (all posters): top rule 0.6 mm navy at y = 320 mm to 327 mm band start; left block x = 20 mm, right edge 277 mm, bottom padding 15 mm. Contents, in order: h2 "Crux is a study app for KU engineering units." (Fraunces 700, 10.5 mm, line-height 1.05); paragraph "Its tutor teaches from your unit's own notes and past papers. Then you practise real CAT and exam questions, and it shows where your working went wrong." (Manrope 600, 6 mm, line-height 1.28, max width about 190 mm); URL "crux.engineeringhub.site" (Manrope 800, 9.5 mm); credit "By the Engineering Study Hub" (Manrope 600, 5.5 mm, #5b6477). QR box at the bottom right: white #ffffff box, 4 mm padding, 0.5 mm navy border; image `../../qr.svg` at 48 mm x 48 mm (box 56 mm x 56 mm, QR 48 mm square with the white padding as quiet zone), bottom edge 15 mm above the sheet bottom, right edge 20 mm from the sheet right. The QR must never be below 40 mm, never recoloured, never overlapped.

Headline: Fraunces 700, font-size 46 mm (cap height about 32 mm, minimum 30 mm), line-height 0.92, letter-spacing -0.02em, at left 20 mm, top 12 mm. Highlighter swatch behind the last word: `linear-gradient(transparent 62%, rgba(242,194,0,.7) 62% 92%, transparent 92%)`. Subline: Manrope 700, 7 mm, line-height 1.2, left 20 mm, width 255 mm, top about 103 mm.

Doodle zone: y 125 mm to 318 mm. Doodle labels in the hand font are drawn at size = (number) x 1.3 mm; minimum label size 5.5 mm on the sheet. No text under 5.5 mm except the footer credit (5.5 mm).

## Poster 1: "Tuko pamoja?" / "EEEH." (the tutor)

Hero doodle: a thermodynamic P-V cycle (Otto cycle) drawn as a lecture-board scribble, with an "EEEH." band in the middle of the page.

Layout: headline "Tuko pamoja?" on two lines ("Tuko" / "pamoja?"), top 12 mm, font 46 mm, "pamoja?" highlighted. Directly under it, handwritten note (red, 7.5 mm) "the whole room, every lecture". EEEH band: full-bleed yellow #f2c200 band y = 150 mm to 215 mm; text "EEEH." Fraunces 800, 52 mm, navy, centred, slightly rotated -1.5 degrees; the band's top and bottom edges are torn-notebook wobbly lines (same wobble rule). Under the band (y 222-262): line "Ask Crux instead. It teaches the unit again from your own notes." Manrope 700, 8 mm. P-V doodle: y 232-318, x 150-277 (right) while the line sits left x 20-140. Footer as shared.

P-V cycle: axes P (up) and V (right) with arrowheads. Numbers (normalised): r = 8, gamma = 1.4. State 1: V = 8, P = 1. State 2: V = 1, P = 8^1.4 = 18.38. State 3: V = 1, P = 36.76 (2 x P2). State 4: V = 8, P = 2.0 (= 36.76 / 8^1.4). Curves 1-2 and 3-4 are PV^1.4 = const: P = C / V^1.4 sampled at V = 1, 1.5, 2, 3, 4, 5, 6, 7, 8 (C = 8^1.4 = 18.38 for 1-2; C = 36.76 for 3-4). Process 2-3 is a vertical line at V = 1; 4-1 a vertical line at V = 8. Scale: V 1 -> x 158 mm, V 8 -> x 268 mm; P 0 -> y 316 mm, P 36.76 -> y 238 mm (2.12 mm per unit P). Arrows on the curve show direction 1 -> 2 -> 3 -> 4 -> 1. Label the four states with small red dots and the digits 1 to 4. Notes (green): "1-2 PV^1.4 = C" with the exponent written as a raised "1.4", "2-3 heat in, V constant", "4-1 heat out", and at the bottom "r = 8, eta = 1 - 8^(-0.4) = 56.5 %" (all computed: 1 - 8^-0.4 = 0.5647). Small yellow fill inside the loop at 18%.

Margin scribbles (optional, keep small): a speech bubble with "eeeh" near the band, three question marks. A small RC circuit sketch is NOT needed.

## Poster 2: "Turn the element." (Mohr's circle, figures)

Fully drawn in mock.html / mock.png: copy that file's structure and numbers. Summary:

Headline "Turn the / element." (46 mm, "element." highlighted). Subline: "Mohr's circle, drawn as you work it. Turn the element 26.6 degrees and the shear is gone." (7 mm).

Mohr's circle (plane stress sigma_x = 80, sigma_y = 20, tau_xy = 40, all MPa): C = (80+20)/2 = 50; R = sqrt(30^2 + 40^2) = 50; sigma1 = 100, sigma2 = 0, tau_max = 50; tan 2theta_p = 2*40/(80-20) = 80/60, 2theta_p = 53.13 degrees, theta_p = 26.57 degrees. Plot: sigma = 0 at x = 90 mm, 1.2 mm per MPa; tau axis points DOWN (clockwise positive), tau = 0 at y = 200 mm. Centre (150, 200), radius 60 mm. Points: X (80, 40) at (186, 248) red; Y (20, -40) at (114, 152) red; sigma1 (210, 200); sigma2 (90, 200); tau_max (150, 140) green. Dashed red diameter X-Y; green radii C-sigma1 and C-X; green arc radius 22 mm labelled "2theta_p = 53.1 deg" (angle measured from the sigma1 side clockwise on the sheet, to X below the axis). Fill 14% yellow.
Elements (left column x 18-80): (1) "as given": 28 mm square at (45, 160), normal arrows red 80 on the left/right faces and 20 on top/bottom faces (0.22 mm per MPa), green shear arrows on all faces: right face down, left face up, top face left, bottom face right; (2) "turn it 26.6 deg (half of 53.1 deg)" with a curved arrow; the same square at (45, 236) rotated -26.565 degrees (counter-clockwise on the sheet) with red 100 arrows on its two faces and no shear. Caption: "sigma1 = 100, sigma2 = 0, shear 0".
Right notes: "C = (80 + 20) / 2 = 50", "R = sqrt(30^2 + 40^2) = 50", "sigma1,2 = 50 +- 50 = 100, 0", "tan 2theta_p = 80 / 60", "MPa, plane stress"; margin note "check: the circle passes through X and Y and both are 50 from C. They are."
Small truss (bottom left, not a beam): triangle pin-pin, span 4 m, rise 3 m, base at y = 319 mm (9 mm per m, left joint x = 40). Apex load 12 kN (red arrow down); reactions 6 kN each; "AB = 4.0 kN (T)", "AC = 7.2 kN (C)" (check: AC = 6 x 3.606/3 = 7.21; AB = 7.21 x 2/3.606 = 4.00).
Figures line to add in the right margin under the notes, hand font, red: "Figures for trusses, frames, circuits, three-phase, root locus, control plots and gas cycles." (3 lines, x 224-280, y 250-290).

## Poster 3: "You were not pamoja." (past paper, planted error)

Headline: "You were not / pamoja." ("pamoja." highlighted). Subline: "Five steps of working. One of them is wrong." Hero: a notebook "past paper" panel.

Panel (y 125-312): tag at top-left in red pen "Circuits CAT, sample question" (7 mm). Left half (x 20-150): circuit. Right half (x 155-277): the five steps as handwritten lines, each in a 0.5 mm wobbly navy box, 11 mm high, with a small empty square checkbox (7 mm) at the left of each.

Circuit (standard symbols, y up): 12 V DC source on the left (battery symbol: long plate = positive, up; label "12 V"), x = 28. Top wire y = 160 from the source to R1 = 4 ohm (zigzag, 22 mm long, x 50-72) then to node A at x = 100. From A two vertical branches down to the bottom wire y = 232: R2 = 6 ohm at x = 100 and R3 = 3 ohm at x = 130 (vertical zigzags, 28 mm long; top wire continues from x = 100 to 130 at y = 160). Bottom wire at y = 232 returns to the source's negative plate. Labels in pen red: "4 ohm", "6 ohm", "3 ohm" (use the Omega sign), "12 V", and a green arrow "I" on the top wire. Ground symbol not needed.

Steps (verbatim):
1. R2 || R3 = (6 x 3) / (6 + 3) = 2 ohm
2. R_total = R1 + 2 = 4 + 2 = 6 ohm
3. I = 12 / 6 = 2 A
4. V across R2 = I x R2 = 2 x 6 = 12 V
5. I3 = 12 / 3 = 4 A

THE PLANTED ERROR is step 4 (steps 1-3 are right). The 2 A is the total current and splits between R2 and R3; the voltage across the parallel pair is I x R_parallel = 2 x 2 = 4 V, so I2 = 4/6 = 0.667 A and I3 = 4/3 = 1.333 A (sum 2.0 A). Step 5 inherits the mistake; a branch cannot carry 4 A when the source supplies 2 A, a check a second-year student can make. The poster must NOT mark or reveal the wrong step. Checkpoint, handwritten in red pen under the steps, 9 mm, with a drawn arrow to the boxes: "Mark the step that broke." Nothing else on the poster says which step.

## Poster 4: "50 bob." (price)

Headline: "50 bob." on one line, Fraunces 700, 78 mm (cap height about 55 mm), top 14 mm, with a red-pen wobbly ellipse drawn around "50" (stroke 1.2 mm, #d8452e, overshoot loop at the end). Subline (7 mm): "One semester of Crux. First 7 days free. Sign in with Discord."

Price list as a ruled notebook "receipt" (y 125-215, x 20-190), Manrope 700:
- Gacrux: KES 50 a semester. 15 AI actions a day.  (the "KES 50" in a yellow highlighter swatch, larger, 12 mm)
- Mimosa: KES 500 a semester. 40 a day, and more models.
- Upgrade: KES 350 from Gacrux to Mimosa.
- Exam week: a timed mock and a one-page formula sheet.
Each line 8 mm, separated by dotted hand-drawn rules.

Hero doodle (y 225-312): a control block diagram with a step response. Left, x 20-150: blocks in a row at y = 245: R(s) -> summing junction (circle 9 mm, plus at the input, minus on the feedback side) -> block "G(s) = 4 / (s(s+2))" (box 44 x 18 mm) -> C(s); a feedback wire from the output back under the blocks to the junction (unity feedback). Right, x 160-277: step response plot, axes t (0 to 6 s) and y (0 to 1.3). The curve is the closed loop 4/(s^2 + 2s + 4): wn = 2, zeta = 0.5, y(t) = 1 - e^(-t) / sqrt(0.75) x sin(1.732 t + 60 degrees). Sample at t = 0, 0.25, 0.5 ... 6 s. Peak 1.163 at t = 1.81 s (overshoot 16.3 %), settles to 1 (dashed line, red). Label "overshoot 16.3 %", "wn = 2, zeta = 0.5". Plot scale: t 0 -> x 165, 6 s -> x 272; y 0 -> y 312, y 1.3 -> y 240.

## QR size and position (all posters)
Image 48 mm x 48 mm inside a 56 mm x 56 mm white box; box bottom-right at x = 277 mm, y = 405 mm (so box x 221-277, y 349-405).

## Exact copy
# Crux campaign C copy

## Shared block (every poster)

Crux is a study app for KU engineering units. Its tutor teaches from your unit's own notes and past papers. Then you practise real CAT and exam questions, and it shows where your working went wrong.

Link: crux.engineeringhub.site
Footer: By the Engineering Study Hub

## Poster 1

Headline: Tuko pamoja?
Band: EEEH.
Margin note: the whole room, every lecture
Line: Ask Crux instead. It teaches the unit again from your own notes.

## Poster 2

Headline: Turn the element.
Line: Mohr's circle, drawn as you work it. Turn the element 26.6 degrees and the shear is gone.
Figures line: Figures for trusses, frames, circuits, three-phase, root locus, control plots and gas cycles.

## Poster 3

Headline: You were not pamoja.
Question label: Circuits CAT, sample question
Line: Five steps of working. One of them is wrong.
Checkpoint: Mark the step that broke.

## Poster 4

Headline: 50 bob.
Line: One semester of Crux. First 7 days free. Sign in with Discord.
Gacrux: KES 50 a semester. 15 AI actions a day.
Mimosa: KES 500 a semester. 40 a day, and more models.
Upgrade: KES 350 from Gacrux to Mimosa.
Exam week: a timed mock and a one-page formula sheet.
