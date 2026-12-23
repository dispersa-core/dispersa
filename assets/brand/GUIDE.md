# Dispersa — logo usage (v2.0)

**Idea:** a swatch fan deck. Four token blades fan out from one rivet: one source, dispersed to every platform.

## Files

SVG masters live in `assets/brand/`. Raster and web assets live in `apps/docs/public/`; the docs header lockups are copies in `apps/docs/src/assets/`.

| Use                                         | File                                                                                                           |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Symbol, colour (master)                     | `dispersa-symbol.svg`                                                                                          |
| Symbol, one colour                          | `dispersa-symbol-black.svg`, `-white.svg`, `-ink.svg`                                                          |
| Small-size cut (≤ 32px: 3 blades, no rivet) | `dispersa-symbol-small.svg`, `-small-black.svg`                                                                |
| Horizontal lockup                           | `dispersa-lockup.svg` (light bg), `-on-dark.svg`, `-black.svg`, `-white.svg`                                   |
| App icon tiles                              | `dispersa-appicon-dark.svg`, `-light.svg`, `-square.svg` (full-bleed)                                          |
| Web icons                                   | `apps/docs/public/`: favicon.svg/.ico/16/32/48, apple-touch-icon, icon-192/512, maskable-512, site.webmanifest |
| Social card                                 | `apps/docs/public/og-image.png` (1200×630), `assets/brand/og-image.svg`                                        |

The maskable icon reuses the 512px tile: the symbol sits inside the central 80% safe-zone circle, so circle and squircle masks do not clip it.

## Colour

| Token                | Hex       | Role                                            |
| -------------------- | --------- | ----------------------------------------------- |
| fan-1 (top blade)    | `#D41F6B` | magenta, the brand-mono colour                  |
| fan-2                | `#EC4A58` | coral                                           |
| fan-3                | `#F57A42` | orange                                          |
| fan-4 (bottom blade) | `#F5A524` | amber                                           |
| ink                  | `#16161D` | wordmark on light, dark tiles and OG background |

The ramp always runs magenta at the top to amber at the bottom. Don't reorder it, add steps, or turn it into a gradient.
The logo never becomes a gradient. The docs site is the one exception: its chrome (hero rule, `hr`, sidebar accent) blends the ramp magenta to amber as a decorative hairline, never as a fill behind text.
Amber on white is low-contrast (≈2:1). Logos are exempt from WCAG, but never set text or UI in amber on white.

## Type

Wordmark: **Inter SemiBold**, lowercase `dispersa`, tracking −0.02em, outlined (no live text). Inter is OFL, so logo
use is allowed. Its ascender height is 0.6× the symbol height, the baseline sits on the bottom blade's bottom edge,
and the gap is 0.3× the symbol height.

## Clear space & minimum size

- Clear space on every side = one blade width (≈ 1/4 of the symbol height).
- Minimum sizes: full symbol 24px; below that use the small cut (down to 16px). Lockup 96px wide.

## Don't

Stretch, rotate or re-angle the blades; add a stroke, shadow or gradient; put the colour mark on mid-tone or photo
backgrounds (use white/black mono); reset the wordmark in another font; or put back the old prism.

## Open items

- No trademark search has been done yet (human step).
- The wordmark is set without kerning (Inter's "dispersa" pairs are near-neutral). Do a quick optical spacing pass in a vector tool if you want.
