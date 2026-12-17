# Build brief for Gemini: Crux A3 poster set, option A

You are building four static A3 posters for Crux (a study app for Kenyatta University engineering students). Write exactly these four files into the folder you are running in (the options/a folder):
- poster-1-tutor.html
- poster-2-figures.html
- poster-3-pastpapers.html
- poster-4-price.html
Write nothing else. No other files, no external URLs, no CDN, no JavaScript needed, no motion.

## Hard rules
- Each file is one HTML page: `@page { size: A3; margin: 0 }`, one `.poster` sheet exactly 297mm x 420mm with `overflow: hidden`, `-webkit-print-color-adjust: exact`.
- Fonts (offline): `url("../../assets/fonts/fraunces-latin-opsz-normal.woff2")` family "Fraunces" weight 100 900; `url("../../assets/fonts/manrope-latin-wght-normal.woff2")` family "Manrope" weight 200 800.
- QR: `<img src="../../qr.svg">` at 42mm x 42mm inside a white box with 3mm padding (48mm box), bottom-right. Never smaller than 40mm.
- Brand icon: `../../assets/crux-icon.png`.
- Every poster carries the shared copy block, the link crux.engineeringhub.site, and the footer "By the Engineering Study Hub".
- Use the exact copy and exact spec values below. Do not rewrite copy, add claims, or add hype words. Do not use em dashes.
- Headline cap height at least 30mm (Fraunces cap height is 0.72em, so font-size at least 42mm for two-line headlines; poster 4 is 70mm).
- Inline the SVG drawings given in the spec. Do not redraw them with different numbers.
- No beam diagrams.

## Self-check before you finish (do each, fix, repeat)
1. Each file renders as exactly one A3 page (297 x 420 mm), nothing cut off at any edge, nothing overlapping the QR box, bottom block fully visible.
2. Headline cap height at least 30mm on all four.
3. QR box present, at least 40mm image, white quiet zone intact.
4. Copy matches copy.md character for character (apart from typographic quotes).
5. Poster 3 shows five steps with step 4 as written and nothing marking it.
6. No `http` (the SVG xmlns attribute is the only allowed exception), no `@import`, no `<link>`, no `<script>` in any file.
Render check (optional): `"/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" --headless=new --disable-gpu --window-size=1123,1587 --screenshot=<abs png> file:///<abs html>`.

## Reference: finished mock of poster 1 (use its CSS as the base for the shared look and the bottom block; it already fits one A3 page)
```html
<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><title>Mock - Tuko pamoja?</title>
<style>
@page{size:A3;margin:0}
@font-face{font-family:"Fraunces";src:url("../../assets/fonts/fraunces-latin-opsz-normal.woff2") format("woff2");font-weight:100 900}
@font-face{font-family:"Manrope";src:url("../../assets/fonts/manrope-latin-wght-normal.woff2") format("woff2");font-weight:200 800}
:root{--yellow:#f2c200;--coral:#e2674a;--ink:#f4efe9;--ink2:#b9aea3;--dark:#17110d;--glass:rgba(255,255,255,.065);--edge:rgba(255,255,255,.13)}
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;overflow:hidden;background:#0b0806;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.poster{width:297mm;height:420mm;overflow:hidden;position:relative;display:flex;flex-direction:column;padding:12mm 19mm 12mm;color:var(--ink);font-family:"Manrope",sans-serif;
 background:radial-gradient(70% 38% at 96% 0%,rgba(226,103,74,.42),transparent 70%),radial-gradient(60% 30% at 0% 100%,rgba(242,194,0,.16),transparent 70%),linear-gradient(175deg,#241813,#17110d 45%,#0f0b08)}
.poster>*{flex:none}.chat>*{flex:none}
h1{margin:0;font-family:"Fraunces",serif;font-weight:600;font-size:43mm;line-height:.9;letter-spacing:-.025em}
.glass{background:var(--glass);border:.4mm solid var(--edge);border-radius:7mm;box-shadow:0 5mm 16mm rgba(0,0,0,.4)}
.chat{margin-top:6mm;padding:5mm 7mm 6mm;display:flex;flex-direction:column;gap:3.2mm;transform:rotate(-.8deg)}
.chat-h{display:flex;align-items:center;gap:4mm;font-weight:700;font-size:6mm;color:var(--ink2);padding-bottom:3mm;border-bottom:.3mm solid var(--edge)}
.dot{width:9mm;height:9mm;border-radius:50%;background:var(--coral)}
.row{display:flex;justify-content:space-between;align-items:flex-start;gap:4mm}.msg{max-width:150mm;font-weight:600;font-size:7.4mm;line-height:1.2;padding:3mm 5mm;border-radius:5mm;background:rgba(255,255,255,.1);align-self:flex-start}
.msg small{display:block;font-size:4.6mm;font-weight:700;color:var(--ink2);margin-bottom:.6mm}
.msg.r{background:var(--yellow);color:var(--dark)}
.msg.r small{color:rgba(23,17,13,.7)}
.band{margin:5mm -19mm 0;background:var(--yellow);color:var(--dark);text-align:center;padding:3.5mm 19mm 4mm;box-shadow:0 6mm 20mm rgba(0,0,0,.4)}
.band b{display:block;font-family:"Fraunces",serif;font-weight:800;font-size:36mm;line-height:.9;letter-spacing:-.03em}
.band span{display:block;font-weight:700;font-size:7.5mm;margin-top:1mm}
.tutor{margin-top:5mm;padding:6mm 7mm;display:flex;gap:6mm;align-items:flex-start}
.step{flex:0 0 16mm;height:16mm;border-radius:50%;background:var(--yellow);color:var(--dark);font-weight:800;font-size:9mm;display:grid;place-items:center}
.tutor h2{margin:0;font-family:"Fraunces",serif;font-weight:600;font-size:12mm;line-height:1}
.tutor .lab{margin:1.5mm 0 2.5mm;font-size:5mm;font-weight:700;color:var(--ink2)}
.tutor p.q{margin:0 0 3mm;font-size:6.4mm;font-weight:600;line-height:1.22}
.opts{display:flex;gap:3mm}.opts i{font-style:normal;font-weight:700;font-size:6mm;padding:1.6mm 4.5mm;border-radius:3mm;border:.4mm solid var(--edge)}
.opts i.on{background:var(--yellow);color:var(--dark);border-color:var(--yellow)}
.real{margin:3mm 0 3mm;font-weight:700;font-size:8mm}.real b{color:var(--yellow)}
.bottom{margin-top:auto}
.blurb{border-left:1.5mm solid var(--yellow);padding-left:5.5mm}
.blurb h3{margin:0 0 1.5mm;font-family:"Fraunces",serif;font-weight:600;font-size:10mm;line-height:1.05}
.blurb p{margin:0;font-weight:600;font-size:6.6mm;line-height:1.28;color:var(--ink2)}
.foot{margin-top:5mm;padding-top:5mm;border-top:.5mm solid rgba(244,239,233,.16);display:flex;justify-content:space-between;align-items:flex-end}
.brand{display:flex;align-items:center;gap:4mm;margin-bottom:2.5mm}.brand img{width:13mm;height:13mm;border-radius:4mm}.brand span{font-family:"Fraunces",serif;font-weight:600;font-size:11mm}
.url{margin:0;font-weight:800;font-size:11.5mm;letter-spacing:-.02em}
.by{margin:2.5mm 0 0;font-weight:600;font-size:6mm;color:var(--ink2)}
.qr{background:#fff;padding:3mm;border-radius:5mm}.qr img{display:block;width:42mm;height:42mm}
</style></head><body>
<main class="poster">
  <h1>Tuko<br>pamoja?</h1>
  <section class="glass chat">
    <div class="chat-h"><span class="dot"></span>Mechanics 2 class group</div>
    <div class="row"><div class="msg"><small>Lecturer</small>Tuko pamoja?</div>
    <div class="msg r"><small>Class</small>eeeh</div></div>
    <div class="row"><div class="msg"><small>Class rep</small>Is it in the exam?</div>
    <div class="msg r"><small>Someone</small>Does anyone have last year's CAT?</div></div>
    <div class="msg"><small>Someone else</small>sent a photo, page 1 of 40</div>
  </section>
  <section class="band"><b>EEEH.</b><span>the whole class, 8 am lecture</span></section>
  <section class="glass tutor">
    <div class="step">1</div>
    <div><h2>It asks first.</h2>
      <p class="q">A 10 N force acts 2 m from a pivot. The distance doubles. What happens to the moment?</p>
      <div class="opts"><i>It halves.</i><i class="on">It doubles.</i><i>Nothing.</i></div></div>
  </section>
  <p class="real">Not “eeeh”. <b>A real answer.</b></p>
  <div class="bottom">
    <section class="blurb"><h3>Crux is a study app for KU engineering units.</h3>
      <p>Its tutor teaches from your unit's own notes and past papers. Then you practise real CAT and exam questions, and it shows where your working went wrong.</p></section>
    <footer class="foot"><div><div class="brand"><img src="../../assets/crux-icon.png" alt=""><span>Crux</span></div>
      <p class="url">crux.engineeringhub.site</p><p class="by">By the Engineering Study Hub</p></div>
      <div class="qr"><img src="../../qr.svg" alt="QR"></div></footer>
  </div>
</main></body></html>

```

## Exact copy
# Copy, option A

## Shared block (every poster)

Crux is a study app for KU engineering units.

Its tutor teaches from your unit's own notes and past papers. Then you practise real CAT and exam questions, and it shows where your working went wrong.

crux.engineeringhub.site

By the Engineering Study Hub

## Poster 1: Tuko pamoja?

Headline: Tuko pamoja?

Group chat header: Mechanics 2 class group

Messages:
- Lecturer: Tuko pamoja?
- Class: eeeh
- Class rep: Is it in the exam?
- Someone: Does anyone have last year's CAT?
- Someone else: sent a photo, page 1 of 40

Band: EEEH.
Band sub: the whole class, 8 am lecture

Tutor card title: It asks first.
Tutor card label: Mechanics notes, week 4
Tutor question: A 10 N force acts 2 m from a pivot. The distance doubles. What happens to the moment?
Options: It halves. / It doubles. / Nothing.
Line under card: Not "eeeh". A real answer.

## Poster 2: Turn the element.

Headline: Turn the element.
Sub: Then watch its point move round the circle.
Card label: Mohr's circle, plane stress, in MPa
Given: sigma x = 80, sigma y = 20, tau xy = 30
Turn the element 30 degrees: sigma x' = 91.0, sigma y' = 9.0, tau x'y' = -11.0
Principal stresses: 92.4 and 7.6
Maximum shear: 42.4
Line: Your lecturer rubbed the board before you copied it. The figure stays.
Fact line: Interactive figures for trusses and frames, and for circuits and gas cycles.

## Poster 3: You were not pamoja.

Headline: You were not pamoja.
Paper header: CAT 1, Electric Circuits
Question: Q2. The source is 12 V. Find the current through R2.
Given: R1 = 4 ohm, R2 = 6 ohm, R3 = 3 ohm
Step 1: R2 in parallel with R3 = (6 x 3) / (6 + 3) = 2 ohm
Step 2: R total = 4 + 2 = 6 ohm
Step 3: I = 12 / 6 = 2 A
Step 4: V across R2 = I x R2 = 2 x 6 = 12 V
Step 5: I2 = 12 / 6 = 2 A
Checkpoint: Mark the step that broke.
Note: One step is wrong. Crux checkpoints work like this on real past papers.

## Poster 4: 50 bob.

Headline: 50 bob.
Sub: a semester
Line: Everyone send 50. This one is for you.
Plan 1: Gacrux. KES 50 a semester. 15 AI actions a day.
Plan 2: Mimosa. KES 500 a semester. 40 AI actions a day, and more models.
Upgrade: Already on Gacrux? Upgrade to Mimosa for KES 350.
Steps: Sign in with Discord. Use it free for 7 days. Keep going for KES 50.


## Exact spec
# Spec, option A: "Tuko pamoja?" pushed further

Direction: dark ember background, Fraunces display type, yellow step circles, glass cards, class humour. Every poster is a joke the class has lived, then one plain fact about Crux.

## Palette
| Token | Hex | Use |
|---|---|---|
| yellow | #f2c200 | step circles, bands, highlighted answers |
| coral | #e2674a | corner glow, small accents, sigma-y arrows |
| ink | #f4efe9 | main text |
| ink-2 | #b9aea3 | secondary text |
| dark | #17110d | text on yellow and on paper |
| paper | #f6f1e7 | past-paper sheet (poster 3) |
| ember bg | linear-gradient(175deg, #241813, #17110d 45%, #0f0b08) | page |
| glow top-right | radial rgba(226,103,74,.42) | 70% x 38% at 96% 0% |
| glow bottom-left | radial rgba(242,194,0,.16) | 60% x 30% at 0% 100% |
| glass | rgba(255,255,255,.065), 0.4 mm border rgba(255,255,255,.13), radius 7 mm, shadow 0 5mm 16mm rgba(0,0,0,.4) | cards |

## Type
Fraunces (display, weight 600; 800 for EEEH.), Manrope (everything else, 600-800). Fonts from ../../assets/fonts/fraunces-latin-opsz-normal.woff2 and manrope-latin-wght-normal.woff2. Fraunces cap height measured at 0.72 em, so a 43 mm headline gives 31 mm caps (minimum 30 mm).

## Sheet and shared bottom block
A3 297 x 420 mm, padding 12 mm top and bottom, 19 mm left and right, content width 259 mm. Flex column; the bottom block is pushed down with margin-top: auto. Content above it must end at or before y = 306 mm.

Bottom block (identical on all four, y 306 to 408 mm):
1. Blurb with 1.5 mm yellow left rule, 5.5 mm indent. Title (Fraunces 600, 10 mm, line 1.05): "Crux is a study app for KU engineering units." Body (Manrope 600, 6.6 mm, line 1.28, ink-2): "Its tutor teaches from your unit's own notes and past papers. Then you practise real CAT and exam questions, and it shows where your working went wrong."
2. Footer, 5 mm below, top border 0.5 mm rgba(244,239,233,.16), 5 mm padding. Left: brand row (assets crux-icon.png 13 mm, radius 4 mm; "Crux" Fraunces 600 11 mm), then "crux.engineeringhub.site" (Manrope 800, 11.5 mm), then "By the Engineering Study Hub" (Manrope 600, 6 mm, ink-2). Right: QR.
3. QR: ../../qr.svg at 42 x 42 mm (the SVG carries its own 2-module quiet zone) inside a white box, 3 mm padding, radius 5 mm, so the box is 48 mm square. Placed bottom-right, right edge at x = 278 mm, bottom at y = 408 mm. Do not recolour or crop.

No motion. All posters static.

## Poster 1: "Tuko pamoja?" (the tutor). Built and checked in mock.html; copy its CSS.
Grid, top to bottom (content zone ends y = 306 mm):
- Headline "Tuko" / "pamoja?" two lines, Fraunces 600, 43 mm, line-height .9, letter-spacing -.025em, ink. Cap height about 31 mm. Left aligned. y 12 to 96.
- Group-chat glass card, margin-top 6 mm, rotate(-0.8deg), padding 5 / 7 mm. Header row: coral dot 9 mm + "Mechanics 2 class group" (Manrope 700, 6 mm, ink-2), hairline under. Messages are bubbles (radius 5 mm, padding 3 x 5 mm, 3.2 mm gap): sender label 4.6 mm Manrope 700 over text 7.4 mm Manrope 600. Row 1: left bubble (white 10%) Lecturer "Tuko pamoja?"; right bubble (yellow, dark text) Class "eeeh". Row 2: left Class rep "Is it in the exam?"; right yellow Someone "Does anyone have last year's CAT?". Row 3: left Someone else "sent a photo, page 1 of 40".
- Yellow full-bleed band (margin 5 mm, extends to sheet edges), padding 3.5 / 4 mm, shadow 0 6mm 20mm rgba(0,0,0,.4). "EEEH." Fraunces 800, 36 mm, dark, centred, line .9, letter-spacing -.03em. Under it "the whole class, 8 am lecture", Manrope 700, 7.5 mm.
- Tutor glass card (margin-top 5 mm): yellow circle 16 mm with "1" (Manrope 800, 9 mm). Title "It asks first." Fraunces 600 12 mm. Question Manrope 600 6.4 mm: "A 10 N force acts 2 m from a pivot. The distance doubles. What happens to the moment?" Three option pills (Manrope 700, 6 mm, radius 3 mm, 0.4 mm edge): "It halves." / "It doubles." (yellow fill, dark text, correct: M = F x d doubles) / "Nothing."
- Line under the card, Manrope 700 8 mm: Not "eeeh". then "A real answer." in yellow.

## Poster 2: "Turn the element." (figures; no beam)
- Headline "Turn the" / "element." Fraunces 600, 43 mm, as poster 1. y 12 to 96. Under it sub, Manrope 600 7.5 mm ink-2: "Then watch its point move round the circle."
- Main glass card (y 112 to 262, padding 6 mm). Card label top-left, Manrope 700 5.5 mm ink-2: "Mohr's circle, plane stress, in MPa". Inside: left column 50 mm wide holds the element SVG; right column about 190 mm wide holds the Mohr SVG. Both SVGs below, drawn with viewBox units = mm.
- Row of three glass chips under the card (y 268 to 298), each 80 mm wide, Fraunces 600 11 mm value + Manrope 600 5.5 mm label: "92.4 and 7.6" / "principal stresses"; "42.4" / "maximum shear"; "30°" / "turn the element" (yellow-outlined).
- Given line, Manrope 600 6.4 mm, inside the card under the drawings: "Given: σx = 80, σy = 20, τxy = 30. Turn 30°: σx′ = 91.0, σy′ = 9.0, τx′y′ = −11.0."
- Joke line (yellow circle 2, Manrope 700 8 mm): "Your lecturer rubbed the board before you copied it. The figure stays." Fact line, ink-2 6 mm: "Interactive figures for trusses and frames, and for circuits and gas cycles."
- If the zone runs past y = 306, drop the fact line first, then shrink the chips.

Checked numbers (Python): C = (80 + 20)/2 = 50; R = sqrt(30^2 + 30^2) = 42.43; principals 92.43 and 7.57; 2θp = atan2(60, 60) = 45°, θp = 22.5°; for θ = 30°: σx′ = 50 + 30cos60° + 30sin60° = 90.98; σy′ = 9.02; τx′y′ = −30sin60° + 30cos60° = −10.98 (sum σx′ + σy′ = 100 = σx + σy). Convention: τ plotted downward positive; X = (σx, +τxy), rotating the element by θ counter-clockwise rotates the point 2θ counter-clockwise on the circle.

Mohr SVG (viewBox 0 0 170 120, scale 1.5 mm per MPa, σ = 0 at x = 12, centre at x = 87, y = 60):
```
<svg viewBox="0 0 170 120" xmlns="http://www.w3.org/2000/svg" font-family="Manrope">
  <line x1="4" y1="60" x2="166" y2="60" stroke="#b9aea3" stroke-width="0.5"/>
  <line x1="12" y1="6" x2="12" y2="114" stroke="#b9aea3" stroke-width="0.5"/>
  <text x="160" y="57" fill="#b9aea3" font-size="6" font-style="italic">σ</text>
  <text x="14" y="112" fill="#b9aea3" font-size="6" font-style="italic">τ (down +)</text>
  <circle cx="87.0" cy="60" r="63.6" fill="rgba(242,194,0,0.07)" stroke="#f4efe9" stroke-width="0.9"/>
  <line x1="132.0" y1="105.0" x2="42.0" y2="15.0" stroke="#f4efe9" stroke-width="0.6"/>
  <line x1="148.5" y1="43.5" x2="25.5" y2="76.5" stroke="#f2c200" stroke-width="0.9" stroke-dasharray="2.5 1.6"/>
  <path d="M105.4,78.4 A26,26 0 0 0 112.1,53.3" fill="none" stroke="#f2c200" stroke-width="1"/>
  <text x="115.0" y="64" fill="#f2c200" font-size="6.4" font-weight="800">2θ = 60°</text>
  <circle cx="87.0" cy="60" r="1.3" fill="#f4efe9"/>
  <text x="83.0" y="68" fill="#b9aea3" font-size="5">C = 50</text>
  <circle cx="132.0" cy="105.0" r="2.2" fill="#f4efe9"/>
  <text x="126.0" y="113.0" fill="#f4efe9" font-size="6" font-weight="700">X (80, 30)</text>
  <circle cx="42.0" cy="15.0" r="2.2" fill="#f4efe9"/>
  <text x="34.0" y="11.0" fill="#f4efe9" font-size="6" font-weight="700">Y (20, −30)</text>
  <circle cx="148.5" cy="43.5" r="2.8" fill="#f2c200"/>
  <text x="134.5" y="38.5" fill="#f2c200" font-size="6.4" font-weight="800">X′ (91.0, −11.0)</text>
  <circle cx="25.5" cy="76.5" r="2.8" fill="#f2c200"/>
  <circle cx="150.6" cy="60" r="1.6" fill="#e2674a"/>
  <circle cx="23.4" cy="60" r="1.6" fill="#e2674a"/>
  <text x="144.6" y="56" fill="#e2674a" font-size="5.2" font-weight="700">σ1 92.4</text>
  <text x="24.4" y="56" fill="#e2674a" font-size="5.2" font-weight="700">σ2 7.6</text>
</svg>
```
Element SVG (viewBox 0 0 60 120; top: element as given, with σx yellow arrows, σy coral arrows, shear arrows ink; bottom: same element turned 30 degrees counter-clockwise, shear arrows reversed for the negative τx′y′):
```
<svg viewBox="0 0 60 120" xmlns="http://www.w3.org/2000/svg" font-family="Manrope">
  <g transform="translate(30,30) rotate(0)"><rect x="-11" y="-11" width="22" height="22" fill="rgba(244,239,233,0.08)" stroke="#f4efe9" stroke-width="0.8"/><line x1="11" y1="0" x2="21" y2="0" stroke="#f2c200" stroke-width="1"/><polygon points="21,0 18.7,1.1 18.7,-1.1" fill="#f2c200"/><line x1="-11" y1="0" x2="-21" y2="0" stroke="#f2c200" stroke-width="1"/><polygon points="-21,0 -18.7,-1.1 -18.7,1.1" fill="#f2c200"/><line x1="0" y1="-11" x2="0" y2="-21" stroke="#e2674a" stroke-width="1"/><polygon points="0,-21 1.1,-18.7 -1.1,-18.7" fill="#e2674a"/><line x1="0" y1="11" x2="0" y2="21" stroke="#e2674a" stroke-width="1"/><polygon points="0,21 -1.1,18.7 1.1,18.7" fill="#e2674a"/><line x1="16" y1="5" x2="16" y2="-5" stroke="#f4efe9" stroke-width="1"/><polygon points="16,-5 17.1,-2.7 14.9,-2.7" fill="#f4efe9"/><line x1="-16" y1="-5" x2="-16" y2="5" stroke="#f4efe9" stroke-width="1"/><polygon points="-16,5 -17.1,2.7 -14.9,2.7" fill="#f4efe9"/><line x1="-5" y1="-16" x2="5" y2="-16" stroke="#f4efe9" stroke-width="1"/><polygon points="5,-16 2.7,-14.9 2.7,-17.1" fill="#f4efe9"/><line x1="5" y1="16" x2="-5" y2="16" stroke="#f4efe9" stroke-width="1"/><polygon points="-5,16 -2.7,14.9 -2.7,17.1" fill="#f4efe9"/></g>
  <text x="30" y="58" text-anchor="middle" fill="#f4efe9" font-size="5.4" font-weight="700">σx 80 · σy 20 · τxy 30</text>
  <text x="30" y="75" text-anchor="middle" fill="#f2c200" font-size="6" font-weight="800">turn 30°</text>
  <g transform="translate(30,98) rotate(-30)"><rect x="-11" y="-11" width="22" height="22" fill="rgba(244,239,233,0.08)" stroke="#f4efe9" stroke-width="0.8"/><line x1="11" y1="0" x2="21" y2="0" stroke="#f2c200" stroke-width="1"/><polygon points="21,0 18.7,1.1 18.7,-1.1" fill="#f2c200"/><line x1="-11" y1="0" x2="-21" y2="0" stroke="#f2c200" stroke-width="1"/><polygon points="-21,0 -18.7,-1.1 -18.7,1.1" fill="#f2c200"/><line x1="0" y1="-11" x2="0" y2="-21" stroke="#e2674a" stroke-width="1"/><polygon points="0,-21 1.1,-18.7 -1.1,-18.7" fill="#e2674a"/><line x1="0" y1="11" x2="0" y2="21" stroke="#e2674a" stroke-width="1"/><polygon points="0,21 -1.1,18.7 1.1,18.7" fill="#e2674a"/><line x1="16" y1="-5" x2="16" y2="5" stroke="#f4efe9" stroke-width="1"/><polygon points="16,5 14.9,2.7 17.1,2.7" fill="#f4efe9"/><line x1="-16" y1="5" x2="-16" y2="-5" stroke="#f4efe9" stroke-width="1"/><polygon points="-16,-5 -14.9,-2.7 -17.1,-2.7" fill="#f4efe9"/><line x1="5" y1="-16" x2="-5" y2="-16" stroke="#f4efe9" stroke-width="1"/><polygon points="-5,-16 -2.7,-17.1 -2.7,-14.9" fill="#f4efe9"/><line x1="-5" y1="16" x2="5" y2="16" stroke="#f4efe9" stroke-width="1"/><polygon points="5,16 2.7,17.1 2.7,14.9" fill="#f4efe9"/></g>
</svg>
```
Render the SVGs inline, scaled to the column widths (Mohr about 190 mm wide, element about 50 mm wide). Text inside the SVGs is Manrope.

## Poster 3: "You were not pamoja." (past paper with a planted error)
- Headline "You were" / "not pamoja." Fraunces 600, 43 mm, two lines (check "not pamoja." fits 259 mm; if not drop to 41 mm, never below 30 mm cap height). y 12 to 96.
- Past-paper sheet, paper #f6f1e7, dark text, rotate(-1.2deg), radius 3 mm, shadow 0 6mm 18mm rgba(0,0,0,.45), y 106 to 296, padding 9 mm.
  - Header row (Manrope 700 5.5 mm, tracking .06em, dark 65%): "CAT 1, Electric Circuits", hairline under.
  - Question block: left, text Manrope 600 7 mm: "Q2. The source is 12 V. Find the current through R2." and below it "Given: R1 = 4 Ω, R2 = 6 Ω, R3 = 3 Ω" (6 mm). Right, the circuit SVG below at about 100 mm wide.
  - Working, five rows (row height 13 mm, Manrope 600 7 mm, a yellow circle 9 mm with the step number at left): 
    1. R2 in parallel with R3 = (6 × 3) / (6 + 3) = 2 Ω
    2. R total = 4 + 2 = 6 Ω
    3. I = 12 / 6 = 2 A
    4. V across R2 = I × R2 = 2 × 6 = 12 V
    5. I2 = 12 / 6 = 2 A
    Rows are plain (nothing marks the wrong one). Every row has an empty dashed ring (9 mm, 0.5 mm stroke, dark at 35%) at its right end as a tick target.
  - Checkpoint strip across the bottom of the sheet: full-width yellow bar, dark text, Fraunces 600 11 mm: "Mark the step that broke." with a small Manrope 600 5.5 mm line beneath it: "One step is wrong. Crux checkpoints work like this on real past papers."
- PLANTED ERROR (answer key, not printed on the poster): step 4 is wrong. The voltage across the parallel pair is I × Rp = 2 × 2 = 4 V, not I × R2. Correct I2 = 4 / 6 = 0.67 A (and I3 = 1.33 A, summing to 2 A). Step 5 then inherits the error; the giveaway is I2 = 2 A, the whole supply current, even though R3 also carries current, and 12 V across R2 would leave 0 V for R1. A second-year student can catch it with KVL.
- Circuit SVG (viewBox 0 0 125 80; 12 V battery with + on top, R1 in series on the top rail, R2 and R3 in parallel, return wire along the bottom; standard zigzag resistors; strokes dark):
```
<svg viewBox="0 0 125 80" xmlns="http://www.w3.org/2000/svg" font-family="Manrope">
  <polyline fill="none" stroke="#17110d" stroke-width="0.9" stroke-linejoin="round" points="10,15 24,15"/>
  <polyline fill="none" stroke="#17110d" stroke-width="0.9" stroke-linejoin="round" points="24.0,15.0 29.4,15.0 31.0,18.2 34.2,11.8 37.4,18.2 40.6,11.8 43.8,18.2 47.0,11.8 48.6,15.0 54.0,15.0"/>
  <polyline fill="none" stroke="#17110d" stroke-width="0.9" stroke-linejoin="round" points="54,15 90,15"/>
  <polyline fill="none" stroke="#17110d" stroke-width="0.9" stroke-linejoin="round" points="62.0,15.0 62.0,24.0 65.2,26.7 58.8,32.0 65.2,37.3 58.8,42.7 65.2,48.0 58.8,53.3 62.0,56.0 62.0,65.0" transform="translate(0,0)"/>
  <polyline fill="none" stroke="#17110d" stroke-width="0.9" stroke-linejoin="round" points="62,15 62,15"/>
  <polyline fill="none" stroke="#17110d" stroke-width="0.9" stroke-linejoin="round" points="90.0,15.0 90.0,24.0 93.2,26.7 86.8,32.0 93.2,37.3 86.8,42.7 93.2,48.0 86.8,53.3 90.0,56.0 90.0,65.0"/>
  <polyline fill="none" stroke="#17110d" stroke-width="0.9" stroke-linejoin="round" points="10,65 90,65"/>
  <polyline fill="none" stroke="#17110d" stroke-width="0.9" stroke-linejoin="round" points="10,15 10,35"/>
  <polyline fill="none" stroke="#17110d" stroke-width="0.9" stroke-linejoin="round" points="10,41 10,65"/>
  <line x1="3" y1="35" x2="17" y2="35" stroke="#17110d" stroke-width="1.2"/>
  <line x1="6" y1="41" x2="14" y2="41" stroke="#17110d" stroke-width="1.2"/>
  <circle cx="62" cy="15" r="1.2" fill="#17110d"/><circle cx="62" cy="65" r="1.2" fill="#17110d"/>
  <text x="17" y="31" fill="#17110d" font-size="5">+</text>
  <text x="17" y="52" fill="#17110d" font-size="5.5" font-weight="800">12 V</text>
  <text x="33" y="8" text-anchor="middle" fill="#17110d" font-size="5.5" font-weight="800">R1 4 Ω</text>
  <text x="57" y="42" text-anchor="end" fill="#17110d" font-size="5.5" font-weight="800">R2 6 Ω</text>
  <text x="97" y="42" fill="#17110d" font-size="5.5" font-weight="800">R3 3 Ω</text>
</svg>
```

## Poster 4: "50 bob." (price)
- Headline "50 bob." one line, Fraunces 600, 70 mm (cap height about 50 mm), ink. y 12 to 76. Under it "a semester" Manrope 700 12 mm yellow, and the line "Everyone send 50. This one is for you." Manrope 600 7.5 mm ink-2 (y 80 to 100).
- Two glass plan cards side by side (y 108 to 200), each 125 mm wide with 9 mm gap. Card 1: name "Gacrux" Fraunces 600 14 mm; "KES 50" Fraunces 800 22 mm yellow, "a semester" 6 mm; "15 AI actions a day" Manrope 700 6.5 mm. Card 2: "Mimosa", "KES 500", "a semester", "40 AI actions a day, and more models" (same styles, edge in yellow 0.6 mm).
- Upgrade strip (y 206 to 232): full-width glass bar, Manrope 700 7 mm: "Already on Gacrux? Upgrade to Mimosa for KES 350."
- Three step rows (y 240 to 300): yellow circles 14 mm numbered 1, 2, 3 with Manrope 700 8 mm text: "Sign in with Discord." / "Use it free for 7 days." / "Keep going for KES 50."

## Notes
All figures and prices are from the checked fact list. Do not add the desktop app, hub-PDF reading, or hype words.

