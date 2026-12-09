# Pen colour hierarchy

## Why it exists

Pens use colour to show how much a stroke should stand out. A heading pen should pull the eye more than a comment pen. That only works if a colour means the same thing everywhere.

If Yellow stood out more than Green in dark mode but less than Green in light mode, the same note would tell a different story depending on the theme, and on an e-ink screen. So the plugin keeps **one dominance order for every mode**.

## The rule

**Colours must never swap rank between modes.** Light, Dark, and Grayscale (e-ink) all use the same order, from most to least dominant:

1. Default
2. Red
3. Blue
4. Green
5. Yellow
6. Purple

The order may change as a whole (for example, if we decide Yellow should rank above Green), but the new order must then apply to **every** mode at once. A mode-specific exception is never allowed, even when it would make one colour look nicer in one theme.

## Conceptual understanding

### What "dominance" means per mode

Dominance is contrast against the page:

- **Light mode** — the page is white, so a darker colour is more dominant. Red is the darkest colour and Purple the lightest.
- **Dark mode** — the page is near-black, so a brighter colour is more dominant. Red is the brightest colour and Purple the dimmest.
- **Grayscale / e-ink** — each colour becomes a gray. Its gray level follows the same order, with wide steps so pens stay distinguishable without hue.

### Why dark mode can look less rich than light mode

Each hue is only vivid within a certain brightness range, and dark mode flips "dominant" from darkest to brightest. So a colour at either end of the order has to look good both very dark (in one mode) and very bright (in the other).

- **Blue** is only vivid when dark, so near the top of the order it turns pastel in dark mode unless the hue leans azure.
- **Yellow** is only vivid when bright, so a low rank turns it olive in dark mode. The current order keeps it in the middle and leans it amber so it stays richer.
- **Red, green and purple** stay fairly vivid across a wide brightness range.

The current order was chosen with that in mind:

- **Red** takes the top slot: deep crimson in light mode and bright coral in dark mode both read as rich.
- **Purple** takes the bottom slot: soft lavender in light mode and saturated violet in dark mode.
- **Yellow** sits in the middle and leans amber, which stays rich at the dimmer brightness dark mode gives it.
- **Blue** sits near the top and leans azure in dark mode, which keeps more saturation when bright.

What's left is a physical limit of sRGB colour, not a tuning bug. On wide-gamut screens (most Macs, iPads and modern phones), dark mode goes further by using Display P3 colour, which allows more saturation at the same brightness.

## Technical details

- The palette lives in `src/pens/pen-color-engine.ts` (`PEN_COLOR_PALETTE`), defined in OKLCH.
- The order is `PEN_COLOR_IDS` in `src/pens/pen-types.ts`. Tests read this list to check the order.
- Each colour has separate light and dark lightness values (`lightL`, `darkL`). Chroma is requested high and gamut-mapped to the most vivid in-gamut sRGB colour.
- Dark mode's coloured steps are kept fairly tight, so hues stay vivid. Dark grayscale/e-ink gray levels come from a separate, widely spaced target (`darkGrayscaleLStar`), so e-ink stays crisp without forcing colours toward pastel.
- **Wide gamut:** each dark colour also has a Display P3 version (`darkP3Css`) at the same OKLCH lightness and hue, with chroma pushed to the P3 gamut edge. The pen stylesheet applies it inside `@media (color-gamut: p3)`. Other screens keep the sRGB hex. Grayscale rules are more specific, so e-ink is unaffected.
- `tests/pens/pen-color-engine.test.ts` enforces the shared order across Light, Dark, and Grayscale, plus minimum grayscale spacing and legibility against each page background.

## Technical gotchas

1. **Do not "fix" one mode by swapping two colours.** It passes visual review in that mode and silently breaks the meaning of every note in the other modes. The cross-mode order test exists to stop this.
2. **Raising chroma alone does nothing past the gamut edge.** Most dark-mode colours are already at maximum sRGB chroma for their lightness. Making them richer means changing lightness, hue, or the colour space, not the chroma number.
3. **P3 must obey the order too.** Adding chroma can shift luminance slightly, so a test checks the P3 dark colours keep the same order and legibility as the sRGB ones.
4. **Lightness changes ripple.** Moving one dark colour brighter can require moving every colour above it, to keep the order and the spacing tests passing.

## See also

- [Pens](pens.md) — How a pen’s colour id is stored and themed
- [Ink colours and theming](ink-colours-and-theming.md) — Baked file colours vs themed display colours
- [High contrast user interface](high-contrast-user-interface.md) — E-ink chrome overlay
