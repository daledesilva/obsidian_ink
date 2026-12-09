# Ink colours and theming

## Why it exists

Ink strokes need to stay visible in light themes, dark themes, and when you print or share the raw SVG file. Those situations need different colours.

If the app only stored “whatever colour looked right on screen right now,” the file would look wrong when you switched theme, opened the SVG outside Obsidian, or printed it.

Ink splits the problem in two: **colours baked into the saved file**, and **colours applied when the app displays the file**.

## Conceptual understanding

### Saved file colours

When Ink saves an SVG, each stroke gets a **light-mode paper colour** baked into the path fill. Strokes drawn with a pen use that pen’s light-mode hex. Older strokes with no pen metadata stay **black** (`#000000`). Writing guide lines stay **medium gray** (`#888888`).

Those fills are the colour you see if you open the file outside Obsidian or print it. Inside Obsidian, theme CSS replaces them.

The SVG also carries class names on strokes and lines. Pen strokes keep `ink-type-stroke ink-color-primary`, plus a palette class (`ink-pen-color-red` and so on) and a stable pen class (`ink-pen-heading-1`). The stroke record in the file metadata also stores the pen’s id and the name it had when the stroke was drawn. See [Pens](pens.md).

### Display colours

When Ink **shows** an ink SVG inside Obsidian, it does not rely on the baked black and gray alone. It loads the SVG into the page as real SVG markup (not a flat image tag) and applies CSS that points at Obsidian’s theme variables.

That themed display path is shared across:

- **Note embeds** (Live Preview and Reading mode locks)
- **SVG file picker** thumbnails
- **Obsidian’s native SVG leaf** when you open an ink `.svg` attachment directly (before switching into Ink’s custom writing/drawing editor)

- **Pen strokes** use `--ink-stroke-fill`. Body and other neutral pens follow `--text-normal`. Coloured pens use the light, dark, or grayscale shade for that palette colour. On wide-gamut screens, dark mode can use a Display P3 shade. See [Pen colour hierarchy](pen-colour-hierarchy.md).
- **Writing guide lines** use `currentColor` at **30% opacity** and **1 CSS-px** width (`ink-writing-guide-lines.scss`) — same in the live editor and locked previews. See [Ink writing guide lines](ink-writing-guide-lines.md).
- **Optional writing background and drawing frame** use other theme surface colours when those settings are on.

When you toggle light or dark mode, those variables change. The preview updates without resaving the SVG.

```mermaid
flowchart LR
    Save["Save to vault"]
    Baked["File: paper-colour strokes, gray lines"]
    Show["Show in Obsidian"]
    Inline["Inline SVG in DOM"]
    Theme["CSS reads theme variables"]
    Screen["Screen matches current theme"]
    Save --> Baked
    Show --> Inline --> Theme --> Screen
    Baked -.->|"file unchanged"| Show
```

### Two layers, one file

| Layer | Where it lives | Purpose |
|-------|----------------|---------|
| Baked colours | Inside the `.svg` file on disk | Print, export, fallback outside Obsidian |
| Theme colours | Ink preview CSS while viewing in Obsidian | Match light/dark and editor appearance |

The file on disk keeps the paper colours and gray guide lines. The preview overrides those fills for display only.

## Flows

### Saving

1. You draw or write in the editor.
2. Ink exports paths and lines into the SVG.
3. Strokes get their light-mode paper fill, the stroke class, and any pen classes.
4. Guide lines get gray stroke and the line class.
5. The file is written to your vault.

### Displaying in Live Preview or Reading mode

1. Ink loads the SVG with `vault.read` and passes **raw markup** into the embed preview (see [Embed preview SVG loading](embed-preview-svg-loading.md)) — not an `app://` resource URL and not a data URI.
2. Theme CSS sets stroke and fill from Obsidian variables.
3. Guide lines pick up the writing-line colour. Pen paths pick up `--ink-stroke-fill` from the pen stylesheet.
4. You change theme → variables change → preview colours change immediately.

### Opening an ink SVG in Obsidian’s native leaf

Opening an attachment as a normal SVG file uses Obsidian’s built-in media view (`img` / `object`), which cannot recolour inner paths. Ink detects ink writing/drawing metadata, then:

```mermaid
flowchart TD
    Open["Open ink SVG attachment"]
    Native["Obsidian native SVG leaf"]
    Suppress["Mark leaf awaiting-theme — hide img/object"]
    Detect["ensureThemedNativeInkSvgView reads SVG"]
    Mount["Mount inlined SVG under embed preview host class"]
    Theme["Preview theme applies --ink-stroke-fill"]
    Edit["Edit button switches to custom writing/drawing view"]
    Open --> Native --> Suppress --> Detect
    Detect --> Mount --> Theme
    Detect --> Edit
```

1. `ensureThemedNativeInkSvgView` marks the leaf awaiting-theme **before** `vault.read`.
2. It confirms ink metadata, then mounts themed chrome via `addEditButtonToSvgView`.
3. Native media is hidden immediately (`ddc_ink_svg-view--awaiting-theme`, then `ddc_ink_svg-native-media--hidden` after mount).
4. `mountInlineSvgPreview` parses the SVG string into a real `<svg>` under `ddc_ink_svg-native-view-preview` plus the same writing/drawing embed preview class used elsewhere.
5. Shared rules in `ink-svg-preview-theme.scss` restyle paths to `var(--text-normal)`.
6. If inline mount fails, native media is unhidden so the leaf still shows the baked file.

### Displaying outside Ink’s preview

If something shows the SVG as a normal image (or you open the raw file in a browser), you see the **baked** black and gray. That is expected. Theme colours only apply when Ink’s preview CSS is active.

### Dark-mode native image fallback (Reading mode)

Before the Reading-mode post-processor mounts an inlined preview — or if that mount is delayed on a large SVG — Obsidian may still show a native `img` with `alt="InkWriting"` / `alt="InkDrawing"`. Those tags cannot restyle inner paths, so baked black strokes disappear on dark backgrounds.

`ink-svg-preview-theme.scss` (imported once from `main.ts`) applies `filter: invert(1)` only to those native images under `.theme-dark .markdown-preview-view`. React preview hosts are excluded; they continue to use `--text-normal` on inlined paths. The invert assumes monochrome Ink exports.

## Technical details

| Element | Baked in file | On screen in Ink preview |
|---------|---------------|--------------------------|
| Pen strokes | `#000000` | `var(--text-normal)` |
| Writing guide lines | `#888888` at 30% opacity | `currentColor` at 30% opacity, 1px |
| Writing background (optional setting) | — | `var(--color-base-05)` |
| Drawing frame (optional setting) | — | `var(--color-base-30)` |

Constants for baked values live in `src/default-content-colours.ts`. Shared preview theme rules live in `src/components/shared/ink-svg-preview-theme.scss`.

Ink must **inline** the SVG for theme CSS to reach individual paths and lines. A plain `<img src="file.svg">` tag treats the drawing as one bitmap-like object; inner paths cannot be restyled.

| Surface | Entry | Mount helper | Theme host classes |
|---------|-------|--------------|--------------------|
| Note embeds | Embed preview `refreshSrc` → `react-inlinesvg` | Raw SVG string from `vault.read` (see [Embed preview SVG loading](embed-preview-svg-loading.md)) | `ddc_ink_writing-embed-preview` / `ddc_ink_drawing-embed-preview` |
| SVG picker | `svg-picker-modal.ts` | `mountInlineSvgPreview` | Same embed preview classes |
| Native SVG leaf | `ensureThemedNativeInkSvgView` (writing/drawing registers) | `mountInlineSvgPreview` | `ddc_ink_svg-native-view-preview` **plus** the matching embed preview class |

Native-leaf layout (sizing, scroll, centered media) lives in `src/logic/utils/svg-edit-button.scss`. Colour overrides stay in the shared theme partial so dedicated native views cannot drift from embeds.

## Technical gotchas

1. **Image tags do not theme** — Reading mode, the native SVG leaf, and any other `img`/`object` path must swap to (or hide behind) an inlined SVG preview for proper `--text-normal` theming. Dark mode temporarily inverts native Ink `img` markers as a readability fallback until (or unless) the inline host mounts — do not invert the React preview hosts. Writing embed previews also treat `data:` `src` as `<img>` — keep locked writing on raw SVG markup for InlineSVG ([Embed preview SVG loading](embed-preview-svg-loading.md)).
2. **Baked black wins without CSS** — SVG `fill="#000000"` on a path is strong. Preview CSS uses `!important` so theme colour can override it inside Ink previews.
3. **Reuse embed host classes on the native leaf** — Native-view layout uses `ddc_ink_svg-native-view-preview`; colour comes from the same writing/drawing embed classes. Do not invent a parallel stroke-colour stylesheet for dedicated native views.
4. **Hide native media before `vault.read`** — Ink marks the leaf with `ddc_ink_svg-view--awaiting-theme` synchronously on open so Obsidian’s `img`/`object` never paints baked-black strokes during the async read. Removing that early suppress brings back a dark-mode flash.
5. **Hide native media only after a successful inline mount** — If parse/mount fails, restoring the `img`/`object` keeps the leaf usable with baked colours.
6. **Editor vs file** — While editing, the canvas may still use live drawing colours. Only the **exported SVG** and **locked / native previews** follow the bake + theme rules described here.
7. **Legacy files** — Older tldraw-era SVGs may use different stored colours. New ink-canvas exports follow black strokes and gray guide lines.
8. **Print and share** — Exported files intentionally stay black/gray so hard copies stay legible.
9. **Theme partial is global** — Import `ink-svg-preview-theme.scss` from `main.ts` rather than only `@use` from individual embed SCSS files, so dark-mode native-`img` rules apply even when a given preview SCSS chunk is not loaded.

## See also

- [Pens](pens.md) — Toolbar pens, thickness, and how strokes remember a pen
- [Pen colour hierarchy](pen-colour-hierarchy.md) — One shared pen colour dominance order across all modes
- [Embed preview SVG loading](embed-preview-svg-loading.md) — Why locked previews use `vault.read` + raw SVG
- [Reading mode](reading-mode.md) — How Reading mode loads and shows embed previews
- [Reading mode embed rendering](reading-mode-embed-rendering.md) — Reading mode implementation
- [Plugin memory and persistence](plugin-memory-and-persistence.md) — What lives in vault files vs settings
- [High contrast user interface](high-contrast-user-interface.md) — Device-local e-ink chrome overlay (does not change baked SVG colours)
- [Ink writing guide lines](ink-writing-guide-lines.md) — shared live, locked, and export guide styling
