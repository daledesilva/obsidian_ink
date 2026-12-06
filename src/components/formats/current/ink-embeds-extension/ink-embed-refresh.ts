import { EditorView } from '@codemirror/view';
import { editorLivePreviewField, MarkdownView } from 'obsidian';
import InkPlugin from 'src/main';
import { refreshDrawingEmbedsNow } from '../drawing/drawing-embed-extension/drawing-embed-extension';
import { refreshWritingEmbedsNow } from '../writing/writing-embed-extension/writing-embed-extension';
import { clearAllInkCmScrollerScrollLocks } from 'src/components/jsx-components/finger-blocker/finger-blocker';

export type InkEmbedRefreshRequest = {
	viewportFrom?: number;
	forceRebuild?: boolean;
};

export function parseInkEmbedRefreshEffectValue(
	value: number | InkEmbedRefreshRequest | void | undefined,
): { viewportFrom?: number; forceRebuild: boolean } {
	if (typeof value === 'number') {
		return { viewportFrom: value, forceRebuild: false };
	}
	if (value && typeof value === 'object') {
		return {
			viewportFrom: value.viewportFrom,
			forceRebuild: value.forceRebuild ?? false,
		};
	}
	return { forceRebuild: false };
}

const LIVE_PREVIEW_EMBED_REFRESH_MAX_ATTEMPTS = 24;

/**
 * After leaving Reading mode, CM embed widgets may not exist until Live Preview is active.
 * Retries until editorLivePreviewField is true, then force-rebuilds widgets (no stale reuse).
 */
export function refreshLivePreviewEmbedsWhenReady(plugin: InkPlugin, targetView?: MarkdownView) {
	let attempt = 0;

	const tryRefresh = () => {
		attempt += 1;

		const markdownView = targetView ?? plugin.app.workspace.getActiveViewOfType(MarkdownView);
		if (!markdownView || markdownView.getMode() !== 'source') return;

		const editor = markdownView.editor;
		// @ts-expect-error not typed by Obsidian
		const cmView = editor?.cm as EditorView | undefined;
		const isLivePreview = cmView?.state.field(editorLivePreviewField, false) ?? false;
		const ownerWin = cmView?.dom.ownerDocument.defaultView
			?? markdownView.containerEl.ownerDocument.defaultView
			?? window;

		if (!cmView || !isLivePreview) {
			if (attempt < LIVE_PREVIEW_EMBED_REFRESH_MAX_ATTEMPTS) {
				// Popout-safe: use the window that owns this editor, not the global.
				ownerWin.requestAnimationFrame(tryRefresh);
			}
			return;
		}

		// Workspace/panel changes often force-rebuild; clear any stranded pen scroll-lock first.
		clearAllInkCmScrollerScrollLocks('forceRebuild-live-preview-refresh');
		refreshDrawingEmbedsNow(undefined, { forceRebuild: true, cmView });
		refreshWritingEmbedsNow(undefined, { forceRebuild: true, cmView });
	};

	const initialWin = targetView?.containerEl.ownerDocument.defaultView ?? window;
	queueMicrotask(() => initialWin.requestAnimationFrame(tryRefresh));
}
