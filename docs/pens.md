# Pens

## Why it exists

A stroke should keep the role it was written with. A heading should stay a heading when you rename the pen, switch to dark mode, or open the note on an e-ink screen.

The toolbar at the top of a writing or drawing editor (and the ink embed menu) lets you pick a pen. Each pen has a name, a thickness, and a colour from a fixed palette. The file remembers which pen drew each stroke.

## Conceptual understanding

### Default pens

New vaults start with five pens. Body is selected first. Thickness is the stroke diameter in canvas units. Body matches the thickness the single pen used before pens existed.

| Pen | Colour | Thickness | Toolbar mark |
|-----|--------|-----------|--------------|
| Body | Default (neutral, theme text colour) | 4 | none |
| Bold | Default | 6.5 | B |
| Heading 1 | Blue | 10.5 | H1 |
| Heading 2 | Purple | 8 | H2 |
| Comment | Green | 3.5 | comment icon |

Heading 1 is the thickest. Heading 2 is next. Bold is thicker than Body and thinner than Heading 2. Comment is slightly thinner than Body.

You can add pens, edit them, and delete them, including the defaults. The plus control opens a pen manager. You can start from a preset (Body, Bold, headings, Comment, Quote, Correction, and others) or define the name, mark, colour, and thickness yourself.

The manager lists every pen with three stroke samples side by side: Light, Dark, and Grayscale. The samples sit on their page colours and touch, so you can compare rank without switching a theme. The closed icon field shows a centred hyphen when the pen has no icon. The dropdown still labels that choice "None".

Thickness stays between 1.5 and 14, in steps of 0.5.

### Colour is a rank, not a free hex

Each pen stores a colour id (`neutral`, `red`, `blue`, `green`, `yellow`, or `purple`), not a one-off hex. Each colour has one dominance rung. The plugin solves the light, dark, wide-gamut, and grayscale shades so they land on that rung. See [Pen colour hierarchy](pen-colour-hierarchy.md).

### What the file keeps

When you draw, the stroke stores:

- **Pen id** — stable. Renaming the pen does not change it, so old strokes still match.
- **Pen name** — the name at the time you drew the stroke.
- **Colour id** — so a stroke still themes if that pen is later deleted, or if the file is opened in a vault that does not have that pen id.
- **Size** — the thickness used for that stroke.

The visible SVG path is classed so CSS can retint it without rewriting the file:

`ink-type-stroke ink-color-primary ink-pen-color-<colour> ink-pen-<id>`

Example: a Heading 1 stroke is `ink-pen-color-blue ink-pen-heading-1`. The fill baked into the file is the light-mode paper colour. Obsidian display replaces that fill. See [Ink colours and theming](ink-colours-and-theming.md).

Strokes drawn before pens existed have no pen id. They keep the old classes and a black baked fill, and they still follow the theme text colour.

```mermaid
flowchart LR
    Pick["Pick a pen"]
    Draw["Draw a stroke"]
    Meta["Stroke stores id, name, colour id, size"]
    Svg["Path class ink-pen-id and ink-pen-color"]
    Css["Stylesheet sets --ink-stroke-fill"]
    Pick --> Draw --> Meta --> Svg --> Css
```

## Technical details

- Pen list and the active pen id live in synced plugin settings (`pens`, `activePenId` on `PluginSettings_0_5_0`). They are not device-local.
- `src/pens/pen-store.ts` copies settings into the live pen list, remembers the active pen, and rebuilds the pen stylesheet.
- `src/pens/pen-stylesheet.ts` writes theme rules for every palette colour, then stronger rules for each current pen id. Editing a pen updates matching strokes without resaving files. Grayscale rules stay more specific than the wide-gamut dark rules, so e-ink does not pick up Display P3 colour.
- Toolbar swatches use `--ddc-ink-pen-swatch-<id>` and `--ddc-ink-pen-swatch-fg-<id>`.
- Class names only keep `a-z`, digits, `_`, and `-`. Anything else in a pen id becomes a hyphen, so the class stays a valid CSS token.

## Technical gotchas

1. **The name on a stroke is a snapshot.** Later renames update the pen and future strokes. Strokes already in a file keep the old name next to the same id.
2. **Deleting a pen does not strip old strokes.** They still carry the colour id, and the palette fallback rule themes them. They lose the pen-id rule, so they no longer follow edits to a replacement pen that reused nothing of the old id.
3. **Do not bake the on-screen dark colour into the file.** The file fill is the light paper colour. Dark and grayscale colours belong in the stylesheet, or a shared SVG looks wrong when opened outside Obsidian.
