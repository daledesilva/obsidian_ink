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

### What "dominance" means

Dominance is how strongly a stroke stands out from the page, as a person perceives it. Each colour has a fixed **dominance rung**, and every mode's shade is solved to land on that rung:

| Colour | Rung |
|---|---|
| Red | 68 |
| Blue | 59 |
| Green | 50 |
| Yellow | 41 |
| Purple | 32 |

The rung belongs to the colour, not the mode. That is what makes a colour feel equally dominant in Light, Dark, and Grayscale.

Dominance is measured in two steps:

1. **Saturation's effect on brightness.** Saturated colours look brighter than their luminance suggests (the Helmholtz–Kohlrausch effect), most strongly for purple, blue and red and least for yellow. The Fairchild & Pirrotta (1991) correction turns each colour into the gray that would look equally bright.
2. **Contrast against the page.** That gray is scored against the page with APCA, the contrast model proposed for WCAG 3. It treats dark-on-light and light-on-dark differently, which plain contrast ratios do not.

Grays have no saturation, so for grayscale/e-ink the measure is just APCA contrast.

How each mode reaches the rung:

- **Light mode** — the page is white, so the colour gets darker to climb the ladder.
- **Dark mode** — the page is near-black, so the colour gets brighter to climb the ladder.
- **Grayscale / e-ink** — each colour becomes the gray that sits on its rung.

### Why some colours look muted

A colour is drawn as saturated as possible, then darkened or brightened until it lands on its rung. Saturation itself adds perceived brightness, so a very saturated colour can overshoot. The solver then has to move it far from the page colour, or give saturation back.

- **Purple in dark mode** is the clearest case. Saturated violet looks much brighter than its luminance, so at the bottom rung it would have to be nearly black to stay least dominant. That is unreadable, so the solver keeps it readable by giving up saturation, and it becomes a muted grey-violet.
- **Yellow** leans amber, which stays richer than olive at the dimmer brightness its rung needs in dark mode.
- **Red, blue and green** keep most of their saturation in both modes.

Wide-gamut screens (most Macs, iPads and modern phones) get a Display P3 version solved to the same rung, which can hold a little more saturation.

## Technical details

- **Measure:** `src/pens/pen-dominance.ts` (`perceivedDominance`) applies the Fairchild & Pirrotta H–K correction, then APCA 0.0.98G contrast against the page.
- **Palette:** `PEN_COLOR_PALETTE` in `src/pens/pen-color-engine.ts` gives each colour a hue per mode, a maximum chroma, and its `dominance` rung. There are no hand-picked lightness values.
- **Solver:** `resolvePenColor` bisects OKLCH lightness for each mode until the colour hits its rung against `PEN_DOMINANCE_PAGE_HEX` (`#ffffff` light, `#1e1e1e` dark). It starts at maximum chroma and lowers chroma only if plain APCA contrast (without the saturation boost) would drop below `PEN_MIN_PLAIN_CONTRAST`. That floor keeps strokes readable.
- **Grayscale:** solved the same way, as grays, against the same page colours.
- **Wide gamut:** the dark Display P3 shade (`darkP3Css`) is solved separately with the P3 gamut and applied inside `@media (color-gamut: p3)`. Grayscale rules are more specific, so e-ink is unaffected.
- **Cost:** solving all colours takes about 10 ms. It runs once and is cached, and never runs on the drawing path.
- **Order:** `PEN_COLOR_IDS` in `src/pens/pen-types.ts`.
- **Calibration sheet:** `npm run pen-calibration` bundles the real solver into `dist/pen-calibration.html` (git-ignored). It shows handwriting-like strokes for each colour in light, dark, wide-gamut dark, and both grayscale pages. Sliders change a colour’s rung, hue, or maximum chroma and re-solve every panel. **Copy values** prints the palette numbers to paste back into `PEN_COLOR_PALETTE`. The sheet does not change the plugin until those numbers are saved in source.
- **Tests:** `tests/pens/pen-color-engine.test.ts` checks:
  - the rungs are ordered with steps of at least 8,
  - every mode lands within 1.5 of each rung,
  - the order is identical in every mode,
  - grayscale levels stay more than 5 L* apart,
  - strokes keep the readability floor.

## Technical gotchas

1. **Do not "fix" one mode by swapping two colours.** It passes visual review in that mode and silently breaks the meaning of every note in the other modes. The cross-mode order test exists to stop this.
2. **Tune rungs, hues, or maximum chroma, never shades.** The shades are outputs of the solver. Editing a hex directly would be overwritten and would break the rung tests.
3. **The model is an average.** H–K strength varies between people, screens and stroke widths, and the Fairchild & Pirrotta correction is known to run strong for very saturated colours. If a colour still feels off on real strokes, adjust its rung or hue and keep the change the same for every mode.
4. **Raising maximum chroma past the gamut edge does nothing.** Gamut mapping caps it at the most vivid colour the screen can show.

## See also

- [Pens](pens.md) — How a pen’s colour id is stored and themed
- [Ink colours and theming](ink-colours-and-theming.md) — Baked file colours vs themed display colours
- [High contrast user interface](high-contrast-user-interface.md) — E-ink chrome overlay
