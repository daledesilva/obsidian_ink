# Ink Embeds: Contexts and Limitations

## Why it exists

Ink embeds (writing and drawing) are rendered via CodeMirror widgets in Obsidian’s Live Preview editor. Their behaviour depends on the surrounding markdown structure. This document explains where embeds work fully, where they are limited, and where workarounds are needed — so users and contributors understand expectations.

## Conceptual overview

```mermaid
flowchart TD
    subgraph editing [Editing a note]
        A[User focuses on embed area] --> B{Cursor in column layout?}
        B -->|Yes| C[Obsidian uses raw Markdown]
        C --> D[Embed widgets do not mount]
        D --> E[Edit not possible]
        B -->|No| F[CodeMirror parses markdown]
        F --> G[Widget renders]
        G --> H[Edit possible]
    end
```

### Context matrix

| Context | Insert | Display | Edit in place | Notes |
|---------|--------|---------|---------------|-------|
| Normal paragraphs | Yes | Yes | Yes | Fully supported |
| Native callouts | Yes | Yes | Yes | Fully supported |
| Blockquotes | Yes | Yes | Yes | May overflow right edge; fix planned — see [Embeds in blockquotes](#embeds-in-blockquotes) |
| Columns (Obsidian Columns, MCM, MCL) | Yes | Yes | No | See [Embeds in columns](embeds-in-columns.md) |
| Admonition code blocks | Yes | No | No | Content parsed as code, opaque to markdown parser |
| Source mode | N/A | No | N/A | Live Preview only; extensions return `Decoration.none` |
| Reading mode | N/A | Yes | No | Preview-only; sizing matches LP — see [Reading mode embed rendering](reading-mode-embed-rendering.md) |
| Canvas note cards | Yes | Yes | Yes | Reading post-processor when unselected; Live Preview widget inside Canvas card editor when editing — see [Canvas cards](#canvas-cards) |
| Canvas text cards | N/A | Yes | No | Reading post-processor when unselected; no backing `.md` file in edit mode (falls back to dark-inverted native `<img>`) |
| PDF export | N/A | Yes | No | Same post-processor path as Reading mode; full-page root — see [PDF export](reading-mode-embed-rendering.md#pdf-export) |
| Other plugins' editors | Not covered | Yes | Yes | Host adds `InkPlugin.getEmbeddableEditorExtensions(sourcePath)` to its Live Preview editor; links resolve from `sourcePath`; no undo/single-active-embed — see [Embeddable editor extensions](embeddable-editor-extensions.md) |

## Supported contexts

- **Normal flow** — Embeds between paragraphs, in lists, in tables, or inside native Obsidian callouts (`> [!note]`, etc.) work as expected.
- **Native callouts** — Obsidian’s built-in callout syntax is parsed as markdown, so ink widgets mount and editing works.
- **Lists and tables** — The QA vault tests embeds in list items and table cells; they render and are editable in Live Preview.

## Limited or unsupported contexts

### Embeds in columns

Ink embeds can be inserted into column layouts (e.g. Obsidian Columns `[!col]`, Multi-Column Markdown, MCL `[!multi-column]`). They display correctly in Reading mode and Live Preview when you are not editing that area. **You cannot edit embeds while the cursor is inside the column structure** — Obsidian’s column rendering collapses back to raw Markdown when you focus on editing, so the CodeMirror widgets never mount.

See [Embeds in columns](embeds-in-columns.md) for details and workarounds.

### Embeds in blockquotes

Embeds inside blockquotes (`> ...`) may overflow the right edge of the note because our full-bleed CSS is designed for full-page width. A fix is planned. See [plan-embeds-in-quote-blocks](../.github/plans/plan-embeds-in-quote-blocks.md).

### Admonition code blocks

Embeds inside Admonition plugin blocks (e.g. ` ```ad-note`) do not render. The content is inside a fenced code block, so Obsidian parses it as code, not markdown. CodeMirror extensions only process markdown syntax; they cannot see inside code fences.

### Source mode

In Source mode, Obsidian shows raw markdown. Ink embed extensions intentionally return `Decoration.none` when `editorLivePreviewField` is false, so no widgets are rendered. See [ux-decisions](ux-decisions.md#embed-extensions-and-source-mode).

### Reading mode

Embeds display in Reading mode with the same preview sizing and layout as Live Preview (read-only — no in-place editing). Implemented via a markdown post-processor. See [Reading mode embed rendering](reading-mode-embed-rendering.md).

### Canvas cards

Notes containing ink embeds can be placed on an Obsidian Canvas as file cards or pasted into text cards:

- **Unselected (reading view):** Obsidian renders the card via `.markdown-embed` / `.markdown-preview-view`, so `registerReadingModeInkEmbeds` replaces both placeholder (`InkWriting` / `InkDrawing`) and transcribed `.svg` embeds with theme-aware inline SVG previews.
- **Editing a note card (Live Preview):** Entering edit mode mounts a CodeMirror 6 Live Preview editor inside the card (within `iframe.embed-iframe`) while the active workspace leaf remains `CanvasView`. Both `embedStateFieldWriting` and `embedStateField` (drawing) read `editorLivePreviewField`, `editorInfoField`, and `editorEditorField` from `transaction.state` rather than `app.workspace.getActiveViewOfType(MarkdownView)` so Ink widgets mount inside Canvas cards instead of falling back to raw uninverted `#000000` images.
- **Editing a text card:** Canvas text cards have no backing markdown `TFile` (`editorInfo.file` is `null`), so Live Preview widgets do not mount. `ink-svg-preview-theme.scss` inverts fallback `img:is([alt="InkWriting"], [alt="InkDrawing"])` inside `.theme-dark :is(.markdown-preview-view, .markdown-source-view)` so baked black strokes remain readable in dark mode.

### PDF export

**Export to PDF** uses Obsidian’s print renderer, not Live Preview widgets. Ink’s reading-mode post-processor must run on the temporary print DOM so drawing reframes (`viewBox`), width, and aspect ratio match what you see in Reading mode. See [Reading mode embed rendering — PDF export](reading-mode-embed-rendering.md#pdf-export).

## Technical gotchas

1. **Writing embeds never show the drawing grid** — The teal dot grid is a drawing-only feature. Writing embeds always render without it, even if the source file was converted from a drawing.
2. **Live Preview vs Source** — Ink embeds exist only in Live Preview. Any view that uses raw markdown (Source mode, or collapsed column markup during edit) will not show interactive embeds.
3. **Column plugins** — Community column plugins (Obsidian Columns, Multi-Column Markdown, MCL) rely on Live Preview’s rendered output. When you focus on editing that region, Obsidian may switch to a source representation, bypassing the widget pipeline.
4. **Code fences** — Content inside ` ```...` code blocks is never parsed as markdown; ink embed syntax there is treated as literal text.
5. **Do not gate CM6 embed state fields on `getActiveViewOfType(MarkdownView)`** — On Canvas, the active leaf is `CanvasView`, so looking up the active `MarkdownView` returns `null` and silently disables Live Preview widgets in Canvas note cards, causing baked `#000000` SVGs to blend into dark-mode backgrounds. Always read `editorLivePreviewField`, `editorInfoField`, and `editorEditorField` from `transaction.state`.

## See also

- [Embeds in columns](embeds-in-columns.md) — Detailed explanation of the columns limitation.
- [Reading mode embed rendering](reading-mode-embed-rendering.md) — How reading mode matches Live Preview preview layout.
- [Blocked features](blocked-features.md) — Other incomplete features (if any).
- [UX decisions](ux-decisions.md) — Source mode technical notes.
