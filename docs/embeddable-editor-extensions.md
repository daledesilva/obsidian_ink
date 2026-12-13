# Embeddable editor extensions (other plugins' editors)

Other plugins can host their own Live Preview editor outside a `MarkdownView` (flashcard fields, modals, sidebars). `InkPlugin.getEmbeddableEditorExtensions(sourcePath)` returns CodeMirror 6 extensions that make Ink embeds render and stay editable in such an editor.

## Usage

```ts
const ink = app.plugins.getPlugin('ink') as InkPlugin | null;
const inkExtensions = ink?.getEmbeddableEditorExtensions?.(sourcePath) ?? [];
// Add to the host editor, e.g. in a ScrollableMarkdownEditor subclass:
buildLocalExtensions() { return [...super.buildLocalExtensions(), ...inkExtensions]; }
```

- Guard for the method being absent so the host still works with older Ink versions.
- The host editor must be a Live Preview editor (it needs Obsidian's `editorLivePreviewField`). Without that field the editor is treated as Source mode and no widgets render; nothing throws.
- Writing and drawing extensions are only included when the matching feature is enabled in Ink settings. The settings are read when the method is called, so call it again (and rebuild the editor) after a settings change.

## How the host note is resolved

`getInkEmbedHost()` (`src/components/formats/current/ink-embeds-extension/ink-embed-host.ts`) reads everything from the editor's own state rather than the active leaf:

| Value | Source, in order |
|-------|------------------|
| Live Preview? | `editorLivePreviewField` (read with `false` so a missing field means Source mode) |
| Note (`mdFile`) | `inkEmbedSourcePathFacet` (set by this API) → `editorInfoField` (Canvas cards) → active `MarkdownView` |

`sourcePath` is the vault path of the note the embed links are relative to. It is normalised with `normalizePath` (leading `/` and backslashes are accepted) and falls back to link-style resolution (e.g. a missing `.md`). If nothing resolves, no embeds render in that editor. The path is fixed per editor, so a renamed or moved note needs a fresh editor.

Each editor has its own facet value, so several embedded editors with different source paths can be open at once.

## Limitations

Embeds in these editors have no workspace leaf, so leaf-scoped features do not apply:

- **Undo/redo:** the unified embed + note undo stack is keyed by workspace leaf and the commands act on the active `MarkdownView`. Use the editor's own undo, and the canvas undo button inside the embed.
- **Single active embed (Boox):** active-leaf tracking is skipped when there is no leaf (`workspaceLeafId` is empty). All embedded editors share that empty id in the embed registry.
- **Selection highlight and forced refresh** are based on the active `MarkdownView` in places and may not update in the host editor.

Giving each foreign editor its own pseudo leaf id is a possible future change; it would alter Boox overlay behaviour and needs on-device testing first.

## Tests

- Unit: `tests/components/formats/current/ink-embeds-extension/ink-embed-host.test.ts`
- E2E: `tests/e2e/embeddable-editor-extensions.e2e.ts` (modal-hosted editor with no active `MarkdownView`)
