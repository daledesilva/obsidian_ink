import "./drawing-embed.scss";
import * as React from "react";
import { useRef } from "react";
import { InkFileData } from "src/components/formats/current/types/file-data";
import { isInkCanvasFile } from "src/components/formats/current/utils/ink-file-storage-engine";
import { embedShouldActivateImmediately, hasActivateNextEmbedPending } from "src/logic/utils/storage";
import { getBooxConnectionEnabled } from "src/logic/device-settings/device-settings";
import { useBooxConnectionEnabled } from "src/logic/device-settings/use-boox-connection-enabled";
import { getFullPageWidth } from "src/logic/utils/getFullPageWidth";
import { inkDebugLog, verbose } from "src/logic/utils/universal-dev-logging";
import { logToVault } from "src/logic/utils/log-to-vault";
import { getGlobals } from "src/stores/global-store";
import { openInkFileInView, openInkFileInViewAndLocate } from "src/logic/utils/open-file";
import {
	cancelPendingInkWorkspaceChromeHide,
	requestInkWorkspaceChromeForNextDedicatedView,
} from "src/logic/utils/ink-workspace-chrome";
import { FileConversionModal } from "src/components/dom-components/modals/file-conversion-modal/file-conversion-modal";
import { ConfirmationModal } from "src/components/dom-components/modals/confirmation-modal/confirmation-modal";
import { openRemoveEmbedFlow } from "src/logic/utils/remove-embed-flow";
import { TFile, WorkspaceLeaf, Notice } from "obsidian";
import classNames from "classnames";
import { atom, useAtomValue, useSetAtom } from "jotai";
import { DRAWING_INITIAL_WIDTH, DRAWING_INITIAL_ASPECT_RATIO } from "src/constants";
import { pushDrawingEmbedResize } from "src/logic/undo-redo/unified-undo-stack";
import { DrawingEmbedPreviewWrapper } from "../drawing-embed-preview/drawing-embed-preview";
import { EmbedSettings } from "src/types/embed-settings";
import { DrawingEditorWrapper } from "../drawing-editor/drawing-editor";
import { type MenuOption } from "src/components/jsx-components/overflow-menu/overflow-menu";
import { copyEmbedMarkdownToClipboard } from "src/logic/utils/copy-embed-to-clipboard";
import { EmbedPreviewContextMenu } from "src/components/jsx-components/embed-preview-context-menu/embed-preview-context-menu";
import { replaceActiveInkEmbed, clearActiveInkEmbed } from "src/stores/active-ink-embed-store";
import { extractInkJsonFromSvg } from "src/logic/utils/extractInkJsonFromSvg";
import { dismissLegacyInkNoticesForFile } from "src/logic/utils/legacy-ink-notice";
import { inkEmbedSyncWidgetRootMinHeightToContent } from "src/logic/utils/ink-embed-height-cache";
import { recordInkCloseAndMaybeShowAccountNotice } from "src/components/dom-components/auto-transcribe-account-notice";
import { enqueueAuto, enqueueManualTranscription } from "src/logic/handwriting-transcription-queue";
import { useInkFileTranscript } from "src/logic/use-ink-file-transcript";
import { useInkFileSourceImageUrl } from "src/logic/use-ink-file-source-image";
import { useInkEmbedDisplayMode, useLockedInkTranscriptMode } from "src/logic/use-ink-embed-display-mode";
import { InkEmbedTranscriptControls, InkTranscriptView } from "src/components/formats/current/ink-transcript-view/ink-transcript-view";
import { InkPhotoView } from "src/components/formats/current/ink-photo-view/ink-photo-view";

///////
///////

type DrawingFormat = 'legacyInk' | 'ink-canvas' | 'unknown';

// Per-embed edit state: multiple drawing embeds can be in edit mode at once (both unlocked).
// embedStateAtom_v2 retained for keyboard-handler "any embed in edit mode" check.
export enum DrawingEmbedState {
	preview = 'preview',
	loadingEditor = 'loadingEditor',
	editor = 'editor',
	loadingPreview = 'unloadingEditor',
}
export const embedsInEditModeAtom_v2 = atom<Set<string>>(new Set<string>());
export const embedStateAtom_v2 = atom(DrawingEmbedState.preview);

/** True if any drawing embed is in edit mode (for keyboard handler). */
export const anyDrawingEmbedInEditModeAtom_v2 = atom<boolean>((get) => {
	return get(embedsInEditModeAtom_v2).size > 0;
});

///////

export type DrawingEditorControls = {
	save: () => void | Promise<void>,
	saveAndHalt: () => Promise<void>,
	eraseAll: () => Promise<void>,
	/** Notify the editor that the host view is becoming active or inactive.
	 *  When inactive, the Boox overlay is closed and adjustment sends are suppressed.
	 *  When active, the overlay is re-opened at the current bounds. Only meaningful
	 *  for dedicated drawing views; embeds can ignore this. */
	setBooxOverlayActive?: (isActive: boolean) => void,
}

interface DrawingEmbed_Props {
	/** Empty if leaf could not be resolved from CodeMirror (unified undo disabled for this embed). */
	workspaceLeafId: string,
	embedId?: string,
	embeddedFile: TFile | null,
	embedSettings: EmbedSettings,
	/**
	 * False when the Edit link carried no viewBox params, so the SVG file's own viewBox wins (#180).
	 *
	 * Threaded all the way from `parseSettingsFromUrl` because `embedSettings` alone cannot tell
	 * "the URL said `0 0 500 281`" apart from "the URL said nothing and we defaulted to it".
	 */
	hasExplicitViewBox?: boolean,
	saveSrcFile: (pageData: InkFileData) => void,
    remove: () => void,
    setEmbedProps?: (width: number, aspectRatio: number) => void,
	setEmbedViewBox?: (viewBox: { x: number; y: number; width: number; height: number }) => void,
	setEmbedPropsAndViewBox?: (params: {
		width: number;
		aspectRatio: number;
		viewBox: { x: number; y: number; width: number; height: number };
	}) => void,
    onRequestMeasure?: () => void,
	partialEmbedFilepath: string,
	sourceMdFile?: TFile,
	isPendingPaste?: boolean,
	resolveAsReference?: () => void,
	resolveAsDuplicate?: () => void | Promise<void>,
	locateFile?: () => void,
	replaceEmbedAfterConversion?: (
		finalFile: TFile,
		toType: 'inkWriting' | 'inkDrawing',
	) => void | Promise<void>,
	getEmbedMarkdown?: () => string | null,
	deleteEmbed?: () => void,
	updateEmbedTranscript?: (transcript: string) => void,
}

export function DrawingEmbed (props: DrawingEmbed_Props) {

	const isBooxConnectionEnabled = useBooxConnectionEnabled();
	const embedContainerElRef = useRef<HTMLDivElement>(null);
	const resizeContainerElRef = useRef<HTMLDivElement>(null);
	const editorControlsRef = useRef<DrawingEditorControls>();
	const embedWidthRef = useRef<number>(props.embedSettings.embedDisplay.width || DRAWING_INITIAL_WIDTH);
	const embedAspectRatioRef = useRef<number>(props.embedSettings.embedDisplay.aspectRatio || DRAWING_INITIAL_ASPECT_RATIO);
	const didExplicitSaveEmbedSettingsRef = useRef(false);
	// Widget reuse after save framing does not remount React, so props.embedSettings
	// stay at unlock-time values. Keep the last persisted framing here for preview/lock.
	const [savedEmbedSettings, setSavedEmbedSettings] = React.useState<EmbedSettings>(props.embedSettings);
	const resizeStartWidthRef = useRef<number>(0);
	const resizeStartAspectRatioRef = useRef<number>(0);
	const [drawingFormat, setDrawingFormat] = React.useState<DrawingFormat>('unknown');
	const [transcriptHeightPx, setTranscriptHeightPx] = React.useState(0);

	const setEmbedsInEditMode = useSetAtom(embedsInEditModeAtom_v2);
	const embedsInEditMode = useAtomValue(embedsInEditModeAtom_v2);
	const isThisEmbedEditing = !!(props.embedId && embedsInEditMode.has(props.embedId));
	const transcript = useInkFileTranscript(props.embeddedFile);
	const { hasTranscript, showTranscript } = useLockedInkTranscriptMode(
		props.embeddedFile?.path,
		transcript,
		isThisEmbedEditing,
	);
	const sourceImageUrl = useInkFileSourceImageUrl(getGlobals().plugin, props.embeddedFile);
	const hasSourcePhoto = !!sourceImageUrl;
	const embedDisplayMode = useInkEmbedDisplayMode(props.embeddedFile?.path);
	const showPhoto = !isThisEmbedEditing && hasSourcePhoto && embedDisplayMode === 'photo';
	// Window resize handler is registered once; it must not squash Text-mode height.
	const showTranscriptRef = useRef(false);
	showTranscriptRef.current = showTranscript;

	let resizeHeightPx = embedWidthRef.current / embedAspectRatioRef.current;
	const transcriptHeightIsReady = showTranscript && transcriptHeightPx > 0;
	if (transcriptHeightIsReady) {
		resizeHeightPx = transcriptHeightPx;
	}

	let resizeContainerStyle: React.CSSProperties = {
		width: embedWidthRef.current + 'px',
		height: resizeHeightPx + 'px',
		position: 'relative',
		left: '50%',
		translate: '-50%',
	};
	if (showTranscript) {
		// Auto until the markdown has been measured. An aspect-ratio height makes the
		// first toggle report the ink box, and CodeMirror never remeasures.
		resizeContainerStyle = {
			position: 'relative',
			height: transcriptHeightIsReady ? resizeHeightPx + 'px' : 'auto',
		};
	}

	// Transcript on a drawing embed uses writing column width; undo LP full-bleed margins.
	React.useLayoutEffect(() => {
		const embedEl = embedContainerElRef.current;
		const resizeContainerEl = resizeContainerElRef.current;
		if (!embedEl) return;

		embedEl.classList.toggle('ddc_ink_drawing-text-layout', showTranscript);
		const embedBlockEl = embedEl.closest('.cm-embed-block');
		if (embedBlockEl instanceof HTMLElement) {
			embedBlockEl.classList.toggle('ddc_ink_drawing-text-layout', showTranscript);
		}

		if (!resizeContainerEl) return;
		if (showTranscript) {
			resizeContainerEl.setAttribute('data-ink-display-mode', 'text');
			resizeContainerEl.style.removeProperty('max-width');
			resizeContainerEl.classList.remove('ddc_ink_smooth-transition');
		} else if (showPhoto) {
			// Keep the ink frame size. Photo fills that height and shrinks its width to the image.
			resizeContainerEl.setAttribute('data-ink-display-mode', 'photo');
		} else {
			resizeContainerEl.removeAttribute('data-ink-display-mode');
		}
	}, [showTranscript, showPhoto]);

	// Detect file format on mount
	React.useEffect(() => {
		if (!props.embeddedFile) return;
		void detectFormat(props.embeddedFile);
	}, [props.embeddedFile?.path]);

	async function detectFormat(file: TFile) {
		try {
			const svgString = await file.vault.read(file);
			if (!svgString) { setDrawingFormat('legacyInk'); return; }
			const inkFileData = extractInkJsonFromSvg(svgString);
			if (!inkFileData) { setDrawingFormat('legacyInk'); return; }
			// Editor is always ink-canvas; legacy ink files migrate on load.
			setDrawingFormat(isInkCanvasFile(inkFileData) ? 'ink-canvas' : 'legacyInk');
		} catch {
			setDrawingFormat('legacyInk');
		}
	}

	// On first mount: consume the flag inside the timer so an early forceRebuild does not drop it.
	React.useEffect( () => {
		let activateTimerId: number | undefined;
		if (props.embedId && hasActivateNextEmbedPending()) {
			activateTimerId = window.setTimeout( () => {
				if (embedShouldActivateImmediately()) {
					void switchToEditMode();
				}
			}, 200);
		}
		
		window.addEventListener('resize', handleResize);
		handleResize();

        return () => {
			if (activateTimerId !== undefined) window.clearTimeout(activateTimerId);
			window.removeEventListener('resize', handleResize);
		}
	}, [])

	// Mirror the active-leaf-change behaviour from drawing-view.tsx: restore or close
	// the Boox overlay when the user switches to/from the note containing this embed.
	// Only has any effect while the embed is in editor mode (editorControlsRef is set).
	React.useEffect(() => {
		if (!props.workspaceLeafId) return;
		const plugin = getGlobals().plugin;
		const booxConnectionTyped = plugin.booxConnection as { getSessionCount?: () => number } | undefined;
		const handler = (leaf: WorkspaceLeaf | null) => {
			const isThisLeafActive = leaf?.id === props.workspaceLeafId;
			const sessionCount = booxConnectionTyped?.getSessionCount?.() ?? '?';
			inkDebugLog({
				hypothesisId: 'MULTI-CLOSE',
				location: 'drawing-embed.tsx:active-leaf-change-handler',
				message: 'active-leaf-change fired on embed',
				runId: 'view-connect-debug',
				data: {
					isThisLeafActive,
					thisLeafId: props.workspaceLeafId,
					incomingLeafId: leaf?.id ?? null,
					editorControlsPresent: !!editorControlsRef.current,
					sessionCount,
				},
			});
			editorControlsRef.current?.setBooxOverlayActive?.(isThisLeafActive);
		};
		plugin.app.workspace.on('active-leaf-change', handler);
		return () => {
			plugin.app.workspace.off('active-leaf-change', handler);
		};
	}, [props.workspaceLeafId])

	function handleCopyEmbed(_source: 'context-menu' | 'overflow-menu') {
		const embedStr = props.getEmbedMarkdown?.() ?? null;
		if (!embedStr) {
			new Notice('Could not read embed Markdown to copy');
			return;
		}
		void copyEmbedMarkdownToClipboard(embedStr);
	}

	function handleDeleteEmbed() {
		const removeFn = props.deleteEmbed ?? props.remove;
		if (!props.embeddedFile || !props.sourceMdFile) {
			removeFn();
			return;
		}
		openRemoveEmbedFlow(
			getGlobals().plugin,
			props.embeddedFile,
			props.sourceMdFile,
			'inkDrawing',
			() => removeFn(),
		);
	}

	const embedClipboardMenuOptions: MenuOption[] = [
		{
			text: 'Copy embed',
			action: () => { handleCopyEmbed('context-menu'); },
		},
		{
			text: 'Delete embed',
			warning: true,
			action: () => { handleDeleteEmbed(); },
		},
	];

	function handleCopyTranscript() {
		const text = transcript?.trim() ?? '';
		if (!text) {
			new Notice('No description or transcript to copy');
			return;
		}
		void navigator.clipboard.writeText(text).then(() => {
			new Notice('Description/transcript copied to clipboard');
		}).catch(() => {
			new Notice('Failed to copy transcript to clipboard');
		});
	}

	// Locked editor is unmounted, so this reads the saved SVG instead of the live canvas.
	async function updateTranscriptFromLockedEmbed() {
		if (!props.embeddedFile) return;
		const svgFileContent = await props.embeddedFile.vault.read(props.embeddedFile);
		await enqueueManualTranscription({
			file: props.embeddedFile,
			fileType: 'inkDrawing',
			svgFileContent,
		});
	}

	// includeCopyTranscript: transcript view always; ink view only once a transcript exists.
	function lockedEmbedMenuOptions(includeCopyTranscript: boolean): MenuOption[] {
		const options: MenuOption[] = [
			{
				text: hasTranscript ? 'Update description/transcript' : 'Describe/transcribe',
				action: () => { void updateTranscriptFromLockedEmbed(); },
			},
			{
				text: 'Open drawing',
				action: () => { void openInDedicatedView({ enterFullScreen: false }); },
			},
			{ separator: true },
		];
		if (includeCopyTranscript) {
			options.push({
				text: 'Copy description/transcript',
				action: () => { handleCopyTranscript(); },
			});
		}
		options.push(...embedClipboardMenuOptions);
		return options;
	}

	const commonExtendedOptions = [
		{
			text: 'Open drawing',
			action: async () => {
				await openInDedicatedView({ enterFullScreen: false });
			}
		},
		{ separator: true },
		{
			text: 'Copy embed',
			action: () => { handleCopyEmbed('overflow-menu'); },
		},
		{
			text: 'Convert to Writing',
			action: () => {
				if (!props.embeddedFile) return;
				new FileConversionModal(getGlobals().plugin, props.embeddedFile, 'inkWriting', {
					sourceMdFile: props.sourceMdFile,
					onConversionComplete: (finalFile, toType) => {
						if (finalFile) void props.replaceEmbedAfterConversion?.(finalFile, toType);
						ignoreChangesAndSwitchToPreviewMode();
					},
				}).open();
			}
		},
		{ separator: true },
		{
			text: 'Erase all',
			warning: true,
			action: () => {
				new ConfirmationModal({
					plugin: getGlobals().plugin,
					title: 'Erase all strokes?',
					message: 'This will remove all strokes from the canvas.',
					confirmLabel: 'Erase all',
					confirmAction: () => void editorControlsRef.current?.eraseAll?.(),
				}).open();
			},
		},
		{
			text: 'Delete embed',
			destructive: true,
			action: () => { handleDeleteEmbed(); },
		},
	].filter(Boolean) as MenuOption[]

	////////////

	// When no file, show a unified not-found banner regardless of pending state
	if (!props.embeddedFile) {
		return <>
			<div className='ddc_ink_embed ddc_ink_drawing-embed'>
				<div className='ddc_ink_pending-banner ddc_ink_pending-banner--not-found'>
					<span className='ddc_ink_pending-banner__title'>Drawing file not found: {props.partialEmbedFilepath}</span>
					<div className='ddc_ink_pending-banner__actions'>
						<button
							className='ddc_ink_pending-banner__btn ddc_ink_pending-banner__btn--primary'
							onClick={() => props.locateFile?.()}
						>
							Locate file
						</button>
					</div>
				</div>
			</div>
		</>;
	}

	return <>
		<div
			ref = {embedContainerElRef}
			className = {classNames([
				'ddc_ink_embed',
				'ddc_ink_drawing-embed',
				showTranscript && 'ddc_ink_drawing-text-layout',
				props.isPendingPaste && 'ddc_ink_embed--pending',
			])}
			style = {{
				// Must be padding as margin creates codemirror calculation issues
				paddingTop: '1em',
				paddingBottom: '1em',
			}}
		>
			{props.isPendingPaste && props.embeddedFile && (
				<div className='ddc_ink_pending-banner'>
					<span className='ddc_ink_pending-banner__title'>Copied embed — reference source or duplicate?</span>
					<div className='ddc_ink_pending-banner__actions'>
						<button
							className='ddc_ink_pending-banner__btn ddc_ink_pending-banner__btn--primary'
							onClick={() => props.resolveAsReference?.()}
						>
							Reference existing file
						</button>
						<button
							className='ddc_ink_pending-banner__btn ddc_ink_pending-banner__btn--primary'
							onClick={() => void props.resolveAsDuplicate?.()}
						>
							Make duplicate
						</button>
					</div>
				</div>
			)}

			{/* Include another container so that it's height isn't affected by the padding of the outer container */}
			{props.embeddedFile && (
				<div
					className = {classNames([
						'ddc_ink_resize-container',
						isBooxConnectionEnabled && 'ddc_ink_resize-container--boox',
					])}
					ref = {resizeContainerElRef}
					data-ink-display-mode={showTranscript ? 'text' : undefined}
					style = {resizeContainerStyle}
				>
				
				{showPhoto && sourceImageUrl && (
					<EmbedPreviewContextMenu menuOptions={lockedEmbedMenuOptions(hasTranscript)}>
						<InkPhotoView sourceImageUrl={sourceImageUrl} />
					</EmbedPreviewContextMenu>
				)}
				{showTranscript && transcript && (
					<EmbedPreviewContextMenu
						menuOptions={lockedEmbedMenuOptions(true)}
						layout='content'
					>
						<InkTranscriptView
							app={getGlobals().plugin.app}
							markdown={transcript}
							sourcePath={props.sourceMdFile?.path ?? ''}
							onHeightChange={applyTranscriptHeight}
						/>
					</EmbedPreviewContextMenu>
				)}
				{!showTranscript && !showPhoto && (
					<EmbedPreviewContextMenu menuOptions={lockedEmbedMenuOptions(hasTranscript)}>
						<DrawingEmbedPreviewWrapper
							embedId = {props.embedId}
							embeddedFile = {props.embeddedFile}
							embedSettings = {savedEmbedSettings}
							hasExplicitViewBox = {props.hasExplicitViewBox ?? true}
							onReady = {() => {}}
							onClick = {props.isPendingPaste ? () => {} : () => void switchToEditMode()}
						/>
					</EmbedPreviewContextMenu>
				)}
				{!isThisEmbedEditing && (
					<InkEmbedTranscriptControls
						filePath={props.embeddedFile.path}
						inkIconKind='drawing'
						hasTranscript={hasTranscript}
						hasSourcePhoto={hasSourcePhoto}
					/>
				)}

				{(drawingFormat === 'ink-canvas' || drawingFormat === 'legacyInk') && (
					<DrawingEditorWrapper
						embedId = {props.embedId}
						workspaceLeafId = {props.workspaceLeafId}
						onReady = {() => {}}
						drawingFile = {props.embeddedFile}
						save = {props.saveSrcFile}
						extendedMenu = {commonExtendedOptions}
						embedSettings = {savedEmbedSettings}
						onSaveCameraPosition = {(viewBox) => {
							didExplicitSaveEmbedSettingsRef.current = true;
							const nextEmbedSettings: EmbedSettings = {
								embedDisplay: {
									width: embedWidthRef.current,
									aspectRatio: embedAspectRatioRef.current,
								},
								viewBox,
							};
							setSavedEmbedSettings(nextEmbedSettings);
							// Single rewrite: updating width/aspectRatio first can invalidate the widget
							// range, causing a subsequent viewBox rewrite to silently no-op.
							props.setEmbedPropsAndViewBox?.({
								width: embedWidthRef.current,
								aspectRatio: embedAspectRatioRef.current,
								viewBox,
							});
						}}
						embedded
						saveControlsReference = {registerEditorControls}
						closeEditor = {() => saveAndSwitchToPreviewMode()}
						onTranscriptSaved={(transcript) => props.updateEmbedTranscript?.(transcript)}
						resizeEmbed = {resizeEmbed}
						onResizeStart = {onResizeStart}
						onResizeEnd = {onResizeEnd}
						onEmbedResizeEnd = {() => {}}
						applyEmbedDimensions = {applyEmbedDimensions}
						onOpenInDedicatedView = {() => void openInDedicatedView()}
					/>
				)}

			</div>
		)}

		</div>
	</>;

	//// Helper functions
	/////////////////////

	function registerEditorControls(handlers: DrawingEditorControls) {
		editorControlsRef.current = handlers;
	}

	/**
	 * Used for resizes during edit mode.
	 * @param pxWidthDiff 
	 * @param pxHeightDiff 
	 * @returns 
	 */
	function resizeEmbed(pxWidthDiff: number, pxHeightDiff: number) {
		if(!resizeContainerElRef.current) return;
		const maxWidth = getFullPageWidth(embedContainerElRef.current)
		if(!maxWidth) return;

		let destWidth = embedWidthRef.current + pxWidthDiff;
		destWidth = Math.max(destWidth, 150);
		destWidth = Math.min(destWidth, maxWidth);
		
		const curHeight = resizeContainerElRef.current.getBoundingClientRect().height;
		let destHeight = curHeight + pxHeightDiff;
		destHeight = Math.max(destHeight, 150);
		
		embedWidthRef.current = destWidth;
		embedAspectRatioRef.current = destWidth / destHeight;
		resizeContainerElRef.current.style.width = embedWidthRef.current + 'px';
		resizeContainerElRef.current.style.height = destHeight + 'px';
		inkEmbedSyncWidgetRootMinHeightToContent({
			widgetRootEl: embedContainerElRef.current?.closest('.ddc_ink_widget-root'),
		});
		props.onRequestMeasure?.();
		// props.setEmbedProps(embedHeightRef.current); // NOTE: Can't do this here because it causes the embed to reload
	}

	function onResizeStart() {
		resizeStartWidthRef.current = embedWidthRef.current;
		resizeStartAspectRatioRef.current = embedAspectRatioRef.current;
	}

	function onResizeEnd() {
		const fromWidth = resizeStartWidthRef.current;
		const fromAspectRatio = resizeStartAspectRatioRef.current;
		const toWidth = embedWidthRef.current;
		const toAspectRatio = embedAspectRatioRef.current;
		const dimensionsChanged = fromWidth !== toWidth || fromAspectRatio !== toAspectRatio;
		if (dimensionsChanged && props.embedId && props.workspaceLeafId) {
			pushDrawingEmbedResize(props.workspaceLeafId, {
				type: 'embed-resize',
				embedId: props.embedId,
				fromWidth,
				fromAspectRatio,
				toWidth,
				toAspectRatio,
			});
		}
	}

	function applyTranscriptHeight(heightPx: number) {
		if (heightPx <= 0) return;
		setTranscriptHeightPx((currentHeightPx) => {
			const heightIsUnchanged = Math.abs(currentHeightPx - heightPx) <= 1;
			if (heightIsUnchanged) return currentHeightPx;
			return heightPx;
		});
		if (!resizeContainerElRef.current) return;
		resizeContainerElRef.current.classList.remove('ddc_ink_smooth-transition');
		resizeContainerElRef.current.style.height = heightPx + 'px';
		inkEmbedSyncWidgetRootMinHeightToContent({
			widgetRootEl: embedContainerElRef.current?.closest('.ddc_ink_widget-root'),
		});
		// Always remeasure. Skipping when the pixel height matches the ink box left
		// the first toggle stuck until the user switched away and back.
		props.onRequestMeasure?.();
	}

	function applyEmbedDimensions(width: number, aspectRatio: number) {
		embedWidthRef.current = width;
		embedAspectRatioRef.current = aspectRatio;
		if (resizeContainerElRef.current) {
			resizeContainerElRef.current.style.width = width + 'px';
			resizeContainerElRef.current.style.height = width / aspectRatio + 'px';
			inkEmbedSyncWidgetRootMinHeightToContent({
				widgetRootEl: embedContainerElRef.current?.closest('.ddc_ink_widget-root'),
			});
			props.onRequestMeasure?.();
		}
	}

	/**
	 * Used when initialising edit mode
	 * @returns 
	 */
	function applyEmbedHeight() {
		if(!resizeContainerElRef.current) return;
		resizeContainerElRef.current.style.width = embedWidthRef.current + 'px';
		const curWidth = resizeContainerElRef.current.getBoundingClientRect().width;
		resizeContainerElRef.current.style.height = curWidth/embedAspectRatioRef.current + 'px';
		inkEmbedSyncWidgetRootMinHeightToContent({
			widgetRootEl: embedContainerElRef.current?.closest('.ddc_ink_widget-root'),
		});
		props.onRequestMeasure?.();
	}

	// function resetEmbedHeight() {
	// 	if(!embedContainerElRef.current) return;
	// 	const newHeight = embedContainerElRef.current?.offsetHeight;
	// 	if(newHeight) {
	// 		embedContainerElRef.current.style.height = newHeight + 'px';
	// 	} else {
	// 		embedContainerElRef.current.style.height = 'unset'; // TODO: CSS transition doesn't work between number and unset
	// 	}
	// }

	async function switchToEditMode() {
		if (!props.embedId) return;
		didExplicitSaveEmbedSettingsRef.current = false;
		verbose(['Add embed to edit mode', props.embedId]);
		logToVault('Drawing embed → edit: ' + (props.embeddedFile?.path ?? props.partialEmbedFilepath));

		// When Boox is enabled, only one ink embed (writing or drawing) can be active at a time.
		if (getBooxConnectionEnabled()) {
			await replaceActiveInkEmbed(props.embedId, saveAndSwitchToPreviewMode);
		}

		applyEmbedHeight();
		setEmbedsInEditMode((prev: Set<string>) => new Set(prev).add(props.embedId!));
	}

	function ignoreChangesAndSwitchToPreviewMode() {
		logToVault('Drawing embed → preview (discarded): ' + (props.embeddedFile?.path ?? props.partialEmbedFilepath));
		if (props.embedId) {
			clearActiveInkEmbed(props.embedId);
			setEmbedsInEditMode((prev: Set<string>) => {
				const next = new Set(prev);
				next.delete(props.embedId!);
				return next;
			});
		}
	}

    async function openInDedicatedView(options?: { enterFullScreen?: boolean }) {
		if (!props.embeddedFile) return;
		const enterFullScreen = options?.enterFullScreen !== false;
		// Drop the embed's migrate CTA before expand — saveAndHalt may already rewrite a
		// tldraw SVG as ink-canvas, and a leftover notice would then fail as "not eligible".
		dismissLegacyInkNoticesForFile(props.embeddedFile.path);
		if (editorControlsRef.current) {
			await editorControlsRef.current.saveAndHalt();
		}
		// Dedicated tab edits the same file while this embed could still be "unlocked" in
		// memory. Leaving edit mode unmounts the embed editor so a later lock cannot
		// completeSave stale canvas state over the dedicated view (see vault.modify sequence).
		if (props.embedId) {
			clearActiveInkEmbed(props.embedId);
			setEmbedsInEditMode((prev: Set<string>) => {
				const next = new Set(prev);
				next.delete(props.embedId!);
				return next;
			});
		}
		editorControlsRef.current = undefined;
		if (enterFullScreen) {
			// Full screen continues in the dedicated view: hide ribbon, tabs, and the view header.
			requestInkWorkspaceChromeForNextDedicatedView();
		}
		try {
			if (enterFullScreen) {
				await openInkFileInView(props.embeddedFile, 'inkDrawing');
			} else {
				await openInkFileInViewAndLocate(props.embeddedFile, 'inkDrawing');
			}
		} catch (error) {
			if (enterFullScreen) {
				// The dedicated view never opened, so it will not consume the request.
				cancelPendingInkWorkspaceChromeHide();
			}
			throw error;
		}
	}

    async function saveAndSwitchToPreviewMode() {
		verbose(['Remove embed from edit mode', props.embedId]);
		logToVault('Drawing embed → preview (saved): ' + (props.embeddedFile?.path ?? props.partialEmbedFilepath));

		if(editorControlsRef.current) {
			await editorControlsRef.current.saveAndHalt();
		}

		if (props.embedId) {
			clearActiveInkEmbed(props.embedId);
			setEmbedsInEditMode((prev: Set<string>) => {
				const next = new Set(prev);
				next.delete(props.embedId!);
				return next;
			});
		}

		if (props.embeddedFile) {
			void enqueueAuto(props.embeddedFile.path);
		}

		const plugin = getGlobals().plugin;
		if (plugin) recordInkCloseAndMaybeShowAccountNotice(plugin);

		// If the user did NOT explicitly save embed settings, revert any local resize to the
		// last-saved embed settings so a lock/unlock doesn't appear to have persisted changes.
		if (!didExplicitSaveEmbedSettingsRef.current) {
			embedWidthRef.current = savedEmbedSettings.embedDisplay.width || DRAWING_INITIAL_WIDTH;
			embedAspectRatioRef.current = savedEmbedSettings.embedDisplay.aspectRatio || DRAWING_INITIAL_ASPECT_RATIO;
			applyEmbedDimensions(embedWidthRef.current, embedAspectRatioRef.current);
		}

	}

	function handleResize() {
		const maxWidth = getFullPageWidth(embedContainerElRef.current);
		if (resizeContainerElRef.current) {
			if (showTranscriptRef.current) {
				resizeContainerElRef.current.style.removeProperty('max-width');
				return;
			}
			resizeContainerElRef.current.style.maxWidth = maxWidth + 'px';
			const curWidth = resizeContainerElRef.current.getBoundingClientRect().width;
			resizeContainerElRef.current.style.height = curWidth/embedAspectRatioRef.current + 'px';
			inkEmbedSyncWidgetRootMinHeightToContent({
				widgetRootEl: embedContainerElRef.current?.closest('.ddc_ink_widget-root'),
			});
			props.onRequestMeasure?.();
		}
	};
};


export default DrawingEmbed;
