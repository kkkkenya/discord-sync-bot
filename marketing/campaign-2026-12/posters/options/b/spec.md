# Option B spec: Swiss wall posters (A3 portrait, 297 x 420 mm)

## Shared system
- Colours: paper #F5F4F0, ink #0D0D0D, signal #FF3D12 (ink on signal 6.4:1; never white text on signal). No other colours, no gradients, no shadows, no rounded corners (radius 0), no motion.
- Fonts: Manrope (../../assets/fonts/manrope-latin-wght-normal.woff2, weight 200-800) for everything. Fraunces (../../assets/fonts/fraunces-latin-opsz-normal.woff2) only for the formula and number labels inside drawings (italic not available, so keep upright). Headlines Manrope 800, letter-spacing -0.04em, line-height 0.88. Manrope cap height is about 0.72 em, so 56 mm type gives 40 mm caps.
- Grid: 12 columns, margins 15 mm left/right, 5 mm gutters, column 17.67 mm. Left-aligned flush-left everywhere, ragged right. Hard 2 mm ink rules separate zones. Everything snaps to a 5 mm baseline unit.
- Type scale (mm): headline 56-72; band word 72; drawing labels 6-7; body (what-is-Crux block) 7.5, weight 600, line-height 1.3, max 65 characters a line; link 13 weight 800; credit 6.5 weight 600.
- Footer bar (all posters): ink, full bleed, y 350-420 (70 mm). QR on a white 50 x 50 mm square at x 232-282, y 360-410 (the svg itself is 50 x 50 mm; its built-in 2-module quiet zone gives 3 mm). Left of it: link crux.engineeringhub.site, 13 mm paper-coloured, at x 15, y 372; below it "By the Engineering Study Hub" 6.5 mm paper at y 392. Poster 1 and 4 add "Sign in with Discord. The first 7 days are free." 6.5 mm at y 400.
- Header: "Crux" wordmark, 9 mm Manrope 800, at x 15, y 10-19, with a 2 mm ink rule under it at y 22 across the margins.
- Each poster carries the what-is-Crux block (7.5 mm) in the zone directly above the footer, in columns 1-9 (x 15-210), preceded by a 1 mm ink rule.

## Poster 1: Tuko pamoja? / EEEH.
- Paper background. H1 "Tuko pamoja?" ink, two lines, 62 mm, y 28-135, x 15.
- Class grid at top right: 6 x 4 squares, each 9 mm, 3 mm gap (x 213-282, y 32-77; it must not touch the second headline line); squares ink; the one at row 3 col 3 is a 0.8 mm signal outline, empty. Reads as "everyone nods, one does not".
- Signal band, full bleed, y 152-252 (clears the descenders of "pamoja?"). "EEEH." ink 72 mm, left at x 15, top y 160, with a 2 mm ink rule on its top and bottom edges.
- Block: x 15-210, y 262-335. Footer bar y 350-420.

## Poster 2: Turn the element.
- Paper. H1 "Turn the / element." 58 mm, two lines, y 28-132.
- Drawing zone y 140-330, with ink hairline axes. Computed: sx 80, sy 20, txy 30 MPa. C = 50, R = 42.43, sigma1 = 92.43, sigma2 = 7.57, tau_max = 42.43, theta_p = 22.5 deg (2 theta_p = 45 deg).
- Mohr's circle (tau positive downward, textbook): scale 1.7 mm per MPa, sigma = 0 at x 105, tau = 0 at y 215. Centre (190, 215), radius 72.1 mm, stroke 1.2 mm ink. Sigma axis from x 100 to 275 at y 215, tau axis at x 105 from y 140 to 290. Point X = (241, 266) solid signal dot 5 mm, label "X (80, 30)"; point Y = (139, 164) ink dot, label "Y (20, -30)"; diameter line X-Y 0.8 mm. Principal points (117.9, 215) and (262.1, 215): ink dots labelled "sigma2 = 7.6" and "sigma1 = 92.4" (Greek letters in text). Arc of 2 theta_p = 45 deg, radius 25 mm at the centre, from line CX to the sigma1 axis, signal stroke, label "2 theta_p = 45 deg".
- Stress element at left: 38 mm square, ink outline 1.2 mm, centre (55, 215), rotated 22.5 deg counter-clockwise, with small ink arrows on the faces for sigma and tau; dashed unrotated square behind it (0.5 mm). Label under: "theta_p = 22.5 deg". Axes ticks x and y at the left of it.
- Caption 6 mm under drawing: "Stress element at 22.5 degrees, Mohr's circle for 80, 20 and 30 MPa."
- Line "Figures you can turn: trusses, frames, Mohr's circle, circuits, three-phase, root locus and control plots, gas cycles." 6.5 mm weight 700, x 15-95, y 150-185 (left column above the element).
- Block y 300-345 at 7.5 mm. If space is short, shrink the circle scale to 1.5.

## Poster 3: You were not pamoja.
- Paper. H1 "You were / not / pamoja." 56 mm, three lines, y 28-170.
- Past-paper panel y 176-300: 1 mm ink border, no fill. Header line "Circuits. Past paper. One step is wrong." 7 mm 800.
- Circuit (left, x 15-150, y 190-290), IEC symbols, 1 mm ink wires: 12 V battery (long/short plates) on the left at x 30; R1 = 4 ohm rectangle 20 x 8 mm in the top wire; node N at x 85; two vertical branches at x 105 (6 ohm) and x 130 (3 ohm), rectangles 8 x 20 mm; bottom return wire closes to the battery. Values labelled beside parts in 6 mm.
- Steps (right, x 160-282), 7 mm, each in a ruled row 11 mm high with a 5 mm empty tick box at left:
  1. Rp = 6 x 3 / (6 + 3) = 2 ohm
  2. RT = 4 + 2 = 6 ohm
  3. I = 12 / 6 = 2 A
  4. Vp = I x 3 = 6 V   (the planted error: the parallel voltage is I x Rp = 2 x 2 = 4 V; the student used the 3 ohm branch resistor. Do not mark it.)
  5. I(6 ohm) = 6 / 6 = 1 A, I(3 ohm) = 6 / 3 = 2 A
  Check: 1 + 2 = 3 A, which does not match the 2 A from the source. Correct values: Vp 4 V, 0.67 A and 1.33 A.
- Below steps, signal block 122 x 14 mm with ink text "Mark the step that broke." 8 mm 800.
- Block y 305-345 at 7.5 mm. Footer y 350-420.

## Poster 4: 50 bob.
- Paper. "50 bob." H1 72 mm, one line, y 28-110, with "50" on a full-bleed signal band y 20-125 (ink text) and "bob." in ink on the same band. Cap height 52 mm.
- Price table y 135-290, hard 2 mm rules, 3 rows, columns: plan name (x 15), price (x 90), what you get (x 160), 7.5 mm text, price 20 mm weight 800:
  - Gacrux | KES 50 a semester | 15 AI actions a day
  - Mimosa | KES 500 a semester | 40 a day, more models
  - Upgrade | KES 350 | Gacrux to Mimosa
- Strip y 295-318: "The first 7 days are free. Sign in with Discord." 11 mm 800 ink on paper with a 4 mm signal rule above.
- Block y 322-348 at 7 mm; if too tight, drop the strip's size to 9 mm. Footer y 350-420.

## QR
All four: ../../qr.svg, 50 x 50 mm, bottom right at x 232-282, y 360-410, on white.
