# Build brief for Gemini: four A3 posters, option B (Swiss)

Write exactly four files into this folder (C:/Users/grego/Downloads/discord-sync-bot/marketing/campaign-2026-12/posters/options/b/): poster-1-tutor.html, poster-2-figures.html, poster-3-pastpapers.html, poster-4-price.html. Write no other files. Read spec.md in this folder first; it holds every layout value, and copy.md holds the copy. This brief repeats the rules.

## Rules
- One self-contained HTML file per poster. CSS in a <style> tag, drawings as inline SVG. No external URLs, no CDN, no JavaScript, no animation.
- `@page { size: A3; margin: 0 }`; html, body margin 0; one `.poster` element 297mm x 420mm, overflow hidden, position relative. `print-color-adjust: exact`.
- Fonts via @font-face: Manrope `../../assets/fonts/manrope-latin-wght-normal.woff2` (weight 200 800); Fraunces `../../assets/fonts/fraunces-latin-opsz-normal.woff2` (drawing labels only).
- QR: `<img src="../../qr.svg">` 50mm x 50mm on a white 50mm square, bottom right (x 232-282mm, y 360-410mm). Never smaller than 40mm.
- Colours only: paper #F5F4F0, ink #0D0D0D, signal #FF3D12. Ink text on signal; never white on signal. No gradients, shadows, rounded corners.
- Sizes are in mm. Headline cap height at least 40mm (Manrope 800 at 56mm or more). Body block 7.5mm minimum 7mm.
- Do not add copy beyond what is listed. Do not use a beam diagram.

## Copy (verbatim)
Every poster: block "Crux is a study app for KU engineering units. Its tutor teaches from your unit's own notes and past papers. Then you practise real CAT and exam questions, and it shows where your working went wrong." ; link "crux.engineeringhub.site" ; footer "By the Engineering Study Hub" ; header wordmark "Crux".
1. Headline "Tuko pamoja?"; band word "EEEH."; line "Sign in with Discord. The first 7 days are free."
2. Headline "Turn the element."; "Figures you can turn: trusses, frames, Mohr's circle, circuits, three-phase, root locus and control plots, gas cycles."; caption "Stress element at 22.5 degrees, Mohr's circle for 80, 20 and 30 MPa."
3. Headline "You were not pamoja."; "A circuits question from a past paper. Every step looks fine. One is wrong."; "Mark the step that broke."; five steps listed in spec.md (step 4 is the planted wrong one; do not highlight it).
4. Headline "50 bob."; "A semester of Crux costs KES 50. That is Gacrux, with 15 AI actions a day."; "Mimosa is KES 500 a semester, with 40 a day and more models. Upgrading costs KES 350."; "The first 7 days are free. Sign in with Discord."

## Numbers (checked, do not change)
Mohr: sx 80, sy 20, txy 30 MPa; C 50; R 42.43; sigma1 92.43; sigma2 7.57; theta_p 22.5 degrees. Circuit: 12 V, R1 4 ohm in series with 6 ohm parallel 3 ohm; Rp 2 ohm; RT 6 ohm; I 2 A.

## Self-check before finishing
1. Each file is exactly one A3 page (297 x 420mm), nothing cut off or overlapping the footer bar.
2. Headline cap height at least 40mm; text readable from a corridor.
3. QR at least 40mm with white quiet zone, bottom right.
4. All four copy items present, spelled exactly; no hype words; no external URLs; `grep -c http` shows only none.
5. Open in headless Edge at 1123x1587 and look at it.
