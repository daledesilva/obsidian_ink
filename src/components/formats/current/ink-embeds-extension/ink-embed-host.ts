import { EditorState, Facet } from '@codemirror/state';
import { editorInfoField, editorLivePreviewField, MarkdownView, normalizePath, TFile } from 'obsidian';
import type InkPlugin from 'src/main';

/**
 * Source note path of an editor that is not a MarkdownView (e.g. another plugin's
 * embedded Live Preview editor). Set through InkPlugin.getEmbeddableEditorExtensions().
 */
export const inkEmbedSourcePathFacet = Facet.define<string, string | null>({
	combine: (values) => values[0] ?? null,
});

export type InkEmbedHost = {
	mdFile: TFile | null;
	isLivePreview: boolean;
};

/**
 * Resolve a host-supplied source path to a vault file. Accepts vault paths in any slash style or
 * with a leading slash, and falls back to link-style resolution (e.g. a missing `.md` extension).
 */
function resolveSourceFile(plugin: InkPlugin, sourcePath: string): TFile | null {
	const normalized = normalizePath(sourcePath);
	return (
		plugin.app.vault.getFileByPath(normalized) ??
		plugin.app.metadataCache.getFirstLinkpathDest(normalized, '')
	);
}

/**
 * Note and editor mode that embed decorations are built for, read from the editor's own state
 * so it works in Canvas cards and other plugins' editors where the active leaf is not a MarkdownView.
 * Resolution order for the note: source path facet, Obsidian's editor info, active MarkdownView.
 */
export function getInkEmbedHost(plugin: InkPlugin, state: EditorState): InkEmbedHost {
	const isLivePreview = state.field(editorLivePreviewField, false) ?? false;

	const sourcePath = state.facet(inkEmbedSourcePathFacet);
	if (sourcePath !== null) {
		return { mdFile: resolveSourceFile(plugin, sourcePath), isLivePreview };
	}

	const editorInfo = state.field(editorInfoField, false);
	const mdFile = editorInfo?.file ?? plugin.app.workspace.getActiveViewOfType(MarkdownView)?.file ?? null;
	return { mdFile, isLivePreview };
}
