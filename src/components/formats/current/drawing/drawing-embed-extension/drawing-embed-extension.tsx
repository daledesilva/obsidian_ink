import { syntaxTree } from '@codemirror/language';
import {
    Extension,
    RangeSetBuilder,
    StateEffect,
    StateField,
    Transaction,
} from "@codemirror/state";
import {
    Decoration,
    DecorationSet,
    EditorView,
    WidgetType,
} from "@codemirror/view";
import { editorInfoField, editorLivePreviewField, MarkdownView, normalizePath, Notice, TFile } from 'obsidian';
import InkPlugin from 'src/main';
import * as React from "react";
import { createRoot, Root } from "react-dom/client";
import { getGlobals } from 'src/stores/global-store';
import {
    Provider as JotaiProvider,
    getDefaultStore,
} from "jotai";
import { DrawingEmbed } from 'src/components/formats/current/drawing/drawing-embed/drawing-embed';
import { InkFileData } from 'src/components/formats/current/types/file-data';
import { SyntaxNodeRef } from '@lezer/common';
import { EmbedSettings, formatEmbedAspectRatio } from 'src/types/embed-settings';
import './drawing-embed-extension.scss';
import { preventWidgetRootStealingFocus } from '../../utils/preventWidgetRootStealingFocus';
import { preventCodeMirrorHandlingWidgetsEvents } from '../../utils/createWidgetRootDomEventHandlers';
import { parseSettingsFromUrl } from '../../utils/parse-settings-from-url';
import { buildFileStr } from '../../utils/buildFileStr';
import { preserveBboxCellsOnStrokeSave } from '../../utils/preserve-bbox-cells-on-stroke-save';
import { buildDrawingEmbedLine, buildWritingEmbedLine, patchDrawingEmbedTranscriptInEmbedSnippet } from '../../utils/build-embeds';
import { buildDrawingEmbedSettingsFromFile } from 'src/logic/utils/build-drawing-embed-settings-from-file';
import { duplicateDrawingFile } from '../../utils/duplicate-files';
import { openInkFilePicker } from 'src/logic/utils/open-ink-file-picker';
import {
	inkEmbedIsInEditModeAtom,
	inkEmbedRecallHeightForFilepath,
	inkEmbedRememberMeasuredHeightPx,
	inkEmbedScheduleAfterLayout,
	inkEmbedStoreHeightForFilepath,
	inkEmbedSyncWidgetRootMinHeightToContent,
} from 'src/logic/utils/ink-embed-height-cache';
import { embedsInEditModeAtom_v2 } from 'src/components/formats/current/drawing/drawing-embed/drawing-embed';
import { createDetachedDiv } from 'src/logic/utils/dom-cross-window';
import { getWorkspaceLeafForEditorView } from 'src/logic/undo-redo/workspace-leaf-from-cm';
import { applyCommonAncestorStyling } from 'src/logic/utils/embed';
import { parseInkEmbedRefreshEffectValue, type InkEmbedRefreshRequest } from '../../ink-embeds-extension/ink-embed-refresh';
import { readWritingFileAspectRatio } from 'src/logic/utils/writing-embed-aspect-ratio';
import { debug, error } from 'src/logic/utils/universal-dev-logging';
import {
	getEmbedDecorationRange,
	getEmbedMarkdownRange,
	findEmbedMarkdownRangeForFile,
	inkEmbedMarkdownOnlyAltOrEditQueryChanged,
} from 'src/logic/utils/embed-markdown-range';

/////////////////////
/////////////////////

// Refresh effect that can carry viewport position to filter embeds, or force a full widget rebuild
const refreshEmbedsEffectDrawing = StateEffect.define<number | InkEmbedRefreshRequest | void>();

const mountedDecorationIds: string[] = [];

export class DrawingEmbedWidget extends WidgetType {
    id: string;
    mdFile: TFile;
    embeddedFile: TFile | null;
    embedSettings: EmbedSettings;
    partialEmbedFilepath: string;
    isPendingPaste: boolean;
    isHighlighted: boolean = false;
    private rootEl?: HTMLElement;
    private reactRoot: Root | null = null;
    // Survives CM offscreen destroy→toDOM remounts (widget instance is reused via decoration eq).
    private lastMeasuredHeightPx: number | null = null;
    /**
     * False when the embed's Edit link had no viewBox params. The preview then trusts the SVG
     * file's own viewBox instead of the default, which otherwise crops the drawing (#180).
     */
    private hasExplicitViewBox: boolean;

    constructor(mdFile: TFile, embeddedFile: TFile | null, embedSettings: EmbedSettings, partialEmbedFilepath: string, isPendingPaste: boolean, hasExplicitViewBox: boolean = true) {
        super();
        this.mdFile = mdFile;
        this.id = crypto.randomUUID(); // REVIEW: Is this available everyhere? // Also, what's it for?
        this.embeddedFile = embeddedFile;
        this.embedSettings = embedSettings;
        this.partialEmbedFilepath = partialEmbedFilepath;
        this.isPendingPaste = isPendingPaste;
        this.hasExplicitViewBox = hasExplicitViewBox;
        this.lastMeasuredHeightPx = inkEmbedRecallHeightForFilepath(partialEmbedFilepath);
    }

    toDOM(view: EditorView): HTMLElement {

        const rootEl = createDetachedDiv(view.dom.ownerDocument);
        this.rootEl = rootEl;
        rootEl.className = 'ddc_ink_widget-root';
        rootEl.setAttribute('data-widget-id', this.id);

        preventWidgetRootStealingFocus(rootEl);
        applyCommonAncestorStyling(rootEl);

        this.unmountReactRoot();
        const root = createRoot(rootEl);
        this.reactRoot = root;

        mountedDecorationIds.push(this.id);

        const estimatedHeight = this.estimatedHeight;
        // Same as writing: lock reserved height before React paint so CM remounts do not
        // momentarily drop the widget to 0px and yank scrollTop.
        const layoutReserveHeightPx = (this.lastMeasuredHeightPx && this.lastMeasuredHeightPx > 0)
            ? this.lastMeasuredHeightPx
            : estimatedHeight;
        if (layoutReserveHeightPx > 0) {
            rootEl.style.minHeight = `${layoutReserveHeightPx}px`;
        } else {
            rootEl.style.removeProperty('min-height');
        }

        const { plugin } = getGlobals();
        const hostLeaf = getWorkspaceLeafForEditorView(plugin, view);
        const workspaceLeafId = hostLeaf?.id ?? '';

        // Update highlight state based on current selection
        this.updateHighlightState(view, rootEl);

        root.render(
            // Share the app default store so unlock state survives CM widget remounts.
            // A bare <Provider> creates an isolated store that is discarded on destroy → looks "locked".
            <JotaiProvider store={getDefaultStore()}>
                <DrawingEmbed
                    workspaceLeafId={workspaceLeafId}
                    embedId={this.id}
                    embeddedFile={this.embeddedFile}
                    embedSettings={this.embedSettings}
                    hasExplicitViewBox={this.hasExplicitViewBox}
                    saveSrcFile={(pageData: InkFileData) => void this.save(pageData)}
                    remove={() => { this.removeEmbed(view); }}
                    getEmbedMarkdown={() => this.getEmbedMarkdown(view)}
                    deleteEmbed={() => { this.removeEmbed(view); }}
                    setEmbedProps={(width, aspectRatio) => {
                        void this.setEmbedProps(view, width, aspectRatio);
                    }}
					setEmbedViewBox={(viewBox) => {
						void this.setEmbedViewBox(view, viewBox);
					}}
					setEmbedPropsAndViewBox={(params) => {
						void this.setEmbedPropsAndViewBox(view, params);
					}}
                    onRequestMeasure={() => this.requestMeasure(view)}
                    partialEmbedFilepath={this.partialEmbedFilepath}
                    sourceMdFile={this.mdFile}
                    isPendingPaste={this.isPendingPaste}
                    resolveAsReference={() => this.resolveAsReference(view)}
                    resolveAsDuplicate={() => {
                        void this.resolveAsDuplicate(view);
                    }}
                    locateFile={() => {
                        void this.locateFile(view);
                    }}
                    replaceEmbedAfterConversion={(finalFile, toType) => {
                        void this.replaceEmbedAfterConversion(view, finalFile, toType);
                    }}
                    updateEmbedTranscript={(transcript) => {
                        this.updateEmbedTranscript(view, transcript);
                    }}
                />
            </JotaiProvider>
        );

        // REGRESSION: do not measure sync after render — use after-layout (see ink-embed-height-cache.ts).
        inkEmbedScheduleAfterLayout(() => {
            inkEmbedSyncWidgetRootMinHeightToContent({ widgetRootEl: rootEl });
            this.rememberMeasuredHeight(rootEl);
            view.requestMeasure();
        });

        return rootEl;
    }

    destroy(dom: HTMLElement): void {
        // CM redraws a reused block widget as toDOM(new node) then destroy(old node).
        // toDOM has already moved this.reactRoot onto the new node. Unmounting it here
        // blanks the embed until the editor view is recreated.
        const replacementAlreadyMounted = this.rootEl !== undefined && this.rootEl !== dom;
        this.rememberMeasuredHeight(dom);
        // toDOM pushes this id again before CM calls destroy on the old node.
        // Drop one entry either way so a redraw does not leave a duplicate mount.
        const idx = mountedDecorationIds.indexOf(this.id);
        if (idx >= 0) mountedDecorationIds.splice(idx, 1);
        if (replacementAlreadyMounted) return;
        // Closing the markdown tab only calls WidgetType.destroy. Without unmount the
        // transcription session stays open and enqueueAuto never runs.
        this.unmountReactRoot();
    }

    private unmountReactRoot(): void {
        this.reactRoot?.unmount();
        this.reactRoot = null;
    }

    get estimatedHeight(): number {
        // Prefer last real layout height so CM remounts do not collapse unlocked embeds.
        if (this.lastMeasuredHeightPx && this.lastMeasuredHeightPx > 0) {
            return this.lastMeasuredHeightPx;
        }
        // Return estimated height to prevent layout shifts when widget is mounted
        // Calculate based on embed settings if available, otherwise use default
        let height: number;
        if (this.embedSettings?.embedDisplay) {
            const { width = 500, aspectRatio = 16/9 } = this.embedSettings.embedDisplay;
            const calculatedHeight = width / aspectRatio;
            // Add padding (1em top + 1em bottom ≈ 32px)
            height = calculatedHeight + 32;
        } else {
            // Default: 500px width / (16/9) = ~281px + 24px padding ≈ 305px
            height = 305;
        }
        return height;
    }

    updateHighlightState(view: EditorView, rootEl: HTMLElement) {
        // Find this widget's position in the document
        const decorations = view.state.field(embedStateField, false);
        if (!decorations) return;
        
        const it = decorations.iter();
        while (it.value) {
            const widget = drawingEmbedWidgetFromDecoration(it.value);
            if (widget && widget.id === this.id) {
                const widgetStart = it.from;
                const widgetEnd = it.to;
                
                // Check if any selection range actually spans across this widget
                // Selection must have length > 0 and either start before and end after, or encompass the widget
                const isHighlighted = view.state.selection.ranges.some(range => {
                    const hasSelection = range.from !== range.to; // Must be an actual selection, not just cursor position
                    const spansWidget = (range.from < widgetStart && range.to > widgetEnd) || // Selection encompasses entire widget
                                      (range.from < widgetStart && range.to > widgetStart && range.to <= widgetEnd) || // Selection starts before and ends within
                                      (range.from >= widgetStart && range.from < widgetEnd && range.to > widgetEnd); // Selection starts within and ends after
                    return hasSelection && spansWidget;
                });
                
                // Update the highlight state and CSS class
                if (isHighlighted !== this.isHighlighted) {
                    this.isHighlighted = isHighlighted;
                    if (isHighlighted) {
                        rootEl.classList.add('ddc_ink_widget-highlighted');
                    } else {
                        rootEl.classList.remove('ddc_ink_widget-highlighted');
                    }
                }
                break;
            }
            it.next();
        }
    }

	// Helper functions
	///////////////////

	save = async (inkFileData: InkFileData) => {
		if(!this.embeddedFile) return;
		const plugin = getGlobals().plugin;
		await preserveBboxCellsOnStrokeSave(plugin, this.embeddedFile, inkFileData);
		const inkFileContents = buildFileStr(inkFileData);
		await plugin.app.vault.modify(this.embeddedFile, inkFileContents);
	}

	setEmbedProps = async (view: EditorView, width: number, aspectRatio: number) => {
        const newEmbedSettings: EmbedSettings = {
            ...this.embedSettings,
            embedDisplay: {
                ...this.embedSettings?.embedDisplay,
                width,
                aspectRatio,
            },
            viewBox: {
                ...this.embedSettings?.viewBox,
            },
        }
        this.updateEmbed(view, newEmbedSettings);
	}

	setEmbedViewBox = async (
		view: EditorView,
		viewBox: { x: number; y: number; width: number; height: number },
	) => {
		const newEmbedSettings: EmbedSettings = {
			...this.embedSettings,
			embedDisplay: {
				...this.embedSettings?.embedDisplay,
			},
			viewBox: {
				x: viewBox.x,
				y: viewBox.y,
				width: viewBox.width,
				height: viewBox.height,
			},
		};
		this.updateEmbed(view, newEmbedSettings);
	}

	setEmbedPropsAndViewBox = async (
		view: EditorView,
		params: {
			width: number;
			aspectRatio: number;
			viewBox: { x: number; y: number; width: number; height: number };
		},
	) => {
		const newEmbedSettings: EmbedSettings = {
			...this.embedSettings,
			embedDisplay: {
				...this.embedSettings?.embedDisplay,
				width: params.width,
				aspectRatio: params.aspectRatio,
			},
			viewBox: {
				x: params.viewBox.x,
				y: params.viewBox.y,
				width: params.viewBox.width,
				height: params.viewBox.height,
			},
		};
		this.updateEmbed(view, newEmbedSettings);
	}

    private resolveAsReference(view: EditorView) {
        const range = this.getEmbedMarkdownRangeInView(view);
        if (!range) return;
        const currentText = view.state.doc.sliceString(range.from, range.to);
        const updated = currentText.replace(/&pendingPaste=true/, '');
        if (updated === currentText) return;
        const tr = view.state.update({ changes: { from: range.from, to: range.to, insert: updated } });
        view.dispatch(tr);
    }

    private async resolveAsDuplicate(view: EditorView) {
        if (!this.embeddedFile) return;
        const { plugin } = getGlobals();
        const duplicatedFile = await duplicateDrawingFile(plugin, this.embeddedFile, this.mdFile);
        if (!duplicatedFile) return;

        new Notice('Drawing file duplicated');

        await this.replaceEmbedAfterConversion(view, duplicatedFile, 'inkDrawing');
    }

    private async replaceEmbedAfterConversion(
        view: EditorView,
        finalFile: TFile,
        toType: 'inkWriting' | 'inkDrawing',
    ) {
        const { plugin } = getGlobals();
        const writingAspectRatio = toType === 'inkWriting'
            ? await readWritingFileAspectRatio(plugin, finalFile)
            : null;
        const insertEmbedMarkdown = toType === 'inkWriting'
            ? buildWritingEmbedLine(finalFile.path, {
                ...(writingAspectRatio != null ? { aspectRatio: writingAspectRatio } : {}),
            })
            : buildDrawingEmbedLine(finalFile.path, {
                embedSettings: await buildDrawingEmbedSettingsFromFile(plugin, finalFile),
            });

        const range = this.getEmbedMarkdownRangeInView(view);
        if (!range) return;

        const tr = view.state.update({
            changes: { from: range.from, to: range.to, insert: insertEmbedMarkdown },
        });
        view.dispatch(tr);
    }

    private async locateFile(view: EditorView) {
        const { plugin } = getGlobals();
        await openInkFilePicker(plugin, 'inkDrawing', 'Locate drawing file', (chosenFile) => {
            this.updateEmbedFilepath(view, chosenFile.path);
        });
    }

    private updateEmbedFilepath(view: EditorView, newFilepath: string) {
        const range = this.getEmbedMarkdownRangeInView(view);
        if (!range) return;
        const currentText = view.state.doc.sliceString(range.from, range.to);
        let updated = currentText.replace(/\(<([^>]+)>\)/, `(<${newFilepath}>)`);
        if (!this.isPendingPaste) {
            updated = updated.replace(/&pendingPaste=true/, '');
        }
        if (updated === currentText) return;
        const tr = view.state.update({ changes: { from: range.from, to: range.to, insert: updated } });
        view.dispatch(tr);
    }

    private getDecorationBounds(view: EditorView): { decFrom: number; decTo: number } | null {
        const decorations = view.state.field(embedStateField, false);
        if (!decorations) return null;
        const it = decorations.iter();
        while (it.value) {
            const widget = drawingEmbedWidgetFromDecoration(it.value);
            if (widget && widget.id === this.id) {
                return { decFrom: it.from, decTo: it.to };
            }
            it.next();
        }
        return null;
    }

    private getEmbedMarkdownRangeInView(view: EditorView) {
        const bounds = this.getDecorationBounds(view);
        if (!bounds) return null;
        return getEmbedMarkdownRange(
            view.state.doc,
            bounds.decFrom,
            bounds.decTo,
            'inkDrawing',
        );
    }

    /**
     * Decoration range first, then a path-based fallback.
     * The fallback is what keeps "Delete embed" working after a widget rebuild (#69).
     */
    private getEmbedMarkdownRangeInViewOrFallback(view: EditorView) {
        const rangeFromDecoration = this.getEmbedMarkdownRangeInView(view);
        if (rangeFromDecoration) return rangeFromDecoration;

        const embeddedFilePath = this.embeddedFile?.path;
        if (!embeddedFilePath) return null;

        const fallbackRange = findEmbedMarkdownRangeForFile(view.state.doc, embeddedFilePath, 'inkDrawing');
        debug([
            'Drawing embed range fallback',
            `decorationRangeFound=${!!rangeFromDecoration}`,
            `fallbackRangeFound=${!!fallbackRange}`,
            embeddedFilePath,
        ]);
        return fallbackRange;
    }

    getEmbedMarkdown(view: EditorView): string | null {
        const range = this.getEmbedMarkdownRangeInView(view);
        if (!range) return null;
        return view.state.doc.sliceString(range.from, range.to);
    }

    private removeEmbed(view: EditorView) {
        // Never fail silently: a no-op delete is what issue #69 reported.
        const range = this.getEmbedMarkdownRangeInViewOrFallback(view);
        if (!range) {
            error([
                'Could not remove drawing embed',
                'No embed Markdown found for this widget',
                this.embeddedFile?.path ?? '(unknown file)',
            ]);
            new Notice('Could not find this embed in the note. Remove the embed line manually.');
            return;
        }
        const tr = view.state.update({ changes: { from: range.from, to: range.to, insert: '' } });
        view.dispatch(tr);
    }

    /**
     * Writes the transcript into the image alt text (`![transcript](<file>)`).
     * Placeholder InkDrawing is replaced; later updates overwrite the alt.
     */
    private updateEmbedTranscript(view: EditorView, transcript: string) {
        const range = this.getEmbedMarkdownRangeInView(view);
        if (!range) return;
        const currentText = view.state.doc.sliceString(range.from, range.to);
        const updated = patchDrawingEmbedTranscriptInEmbedSnippet(currentText, transcript);
        if (updated === currentText) return;
        const tr = view.state.update({ changes: { from: range.from, to: range.to, insert: updated } });
        view.dispatch(tr);
    }

    private requestMeasure(view: EditorView) {
        // Cache live height before CM remeasures so the next remount estimate matches unlocked layout.
        this.rememberMeasuredHeight(this.rootEl);
        view.requestMeasure();
    }

    private rememberMeasuredHeight(dom: HTMLElement | null | undefined) {
        this.lastMeasuredHeightPx = inkEmbedRememberMeasuredHeightPx({
            previousHeightPx: this.lastMeasuredHeightPx,
            nextHeightPx: dom?.offsetHeight ?? 0,
            isInEditMode: inkEmbedIsInEditModeAtom(embedsInEditModeAtom_v2, this.id),
            // Live corner-resize is a real shrink; the remount-flash guard would keep CM
            // estimatedHeight at the pre-shrink size and leave a tall empty widget.
            allowShrinkWhileEditing: true,
        });
        inkEmbedStoreHeightForFilepath(this.partialEmbedFilepath, this.lastMeasuredHeightPx);
    }

    private updateEmbed(view: EditorView, newEmbedSettings: EmbedSettings) {
        const range = this.getEmbedMarkdownRangeInView(view);
        if (!range) return;

        this.embedSettings = newEmbedSettings;
        const currentText = view.state.doc.sliceString(range.from, range.to);
        let updated = currentText;
        if (/width=[^&)]+/.test(updated)) {
            updated = updated.replace(/(width=)([^&)]+)/, `$1${newEmbedSettings.embedDisplay.width}`);
        }
        if (/aspectRatio=[^&)]+/.test(updated)) {
            updated = updated.replace(/(aspectRatio=)([^&)]+)/, `$1${formatEmbedAspectRatio(newEmbedSettings.embedDisplay.aspectRatio)}`);
        }

        const viewBoxParams: Array<[key: string, value: number]> = [
            ['viewBoxX', newEmbedSettings.viewBox.x],
            ['viewBoxY', newEmbedSettings.viewBox.y],
            ['viewBoxW', newEmbedSettings.viewBox.width],
            ['viewBoxH', newEmbedSettings.viewBox.height],
        ];

        for (const [key, value] of viewBoxParams) {
            const valStr = (Math.round(value * 1000) / 1000).toString();
            const re = new RegExp(`(${key}=)([^&)]+)`);
            if (re.test(updated)) {
                updated = updated.replace(re, `$1${valStr}`);
                continue;
            }
            updated = updated.replace(
                /(\[Edit Drawing\]\([^?]+)(\?[^)]*)?(\))/,
                (_match, p1, p2, p3) => {
                    if (p2) return `${p1}${p2}&${key}=${valStr}${p3}`;
                    return `${p1}?${key}=${valStr}${p3}`;
                },
            );
        }
        if (updated === currentText) return;
        const tr = view.state.update({
            changes: { from: range.from, to: range.to, insert: updated },
            annotations: [Transaction.addToHistory.of(false)],
        });
        view.dispatch(tr);
    }
}

function drawingEmbedWidgetFromDecoration(deco: Decoration): DrawingEmbedWidget | undefined {
    const specUnknown: unknown = deco.spec;
    if (!specUnknown || typeof specUnknown !== 'object' || !('widget' in specUnknown)) {
        return undefined;
    }
    const widgetCandidate: unknown = Reflect.get(specUnknown, 'widget');
    return widgetCandidate instanceof DrawingEmbedWidget ? widgetCandidate : undefined;
}

// Define a StateField to monitor the state of all decorations on the page
const embedStateField: StateField<DecorationSet> = StateField.define<DecorationSet>({

    // Starts with an empty DecorationSet
    create(): DecorationSet {
        return Decoration.none;
    },

    update(prevEmbeds: DecorationSet, transaction: Transaction): DecorationSet {
        const { plugin } = getGlobals();

        // Read directly from this editor's transaction state so pop-out windows work
        // even when the main workspace leaf is active or differs from this EditorView.
        const isLivePreview = transaction.state.field(editorLivePreviewField, false);
        if (!isLivePreview) return Decoration.none;

        const editorInfo = transaction.state.field(editorInfoField, false);
        const mdFile = editorInfo?.file ?? plugin.app.workspace.getActiveViewOfType(MarkdownView)?.file ?? null;
        if (!mdFile) return prevEmbeds;

        const firstRun = prevEmbeds.size === 0;

        // Update highlight state for existing widgets when selection changes
        if (!firstRun && transaction.changes.empty && transaction.selection) {
            updateWidgetHighlights(transaction, prevEmbeds);
        }

        // Check for refresh effect and extract viewportFrom if present
        const refreshEffect = transaction.effects.find(e => e.is(refreshEmbedsEffectDrawing));
        const hasRefreshEffect = !!refreshEffect;
        const { viewportFrom, forceRebuild } = parseInkEmbedRefreshEffectValue(refreshEffect?.value);

        if (!firstRun && transaction.changes.empty && !hasRefreshEffect) {
            return prevEmbeds;
        }

        const builder = new RangeSetBuilder<Decoration>();

        // If viewportFrom is provided, preserve existing decorations above it (unless force-rebuilding all)
        if (viewportFrom !== undefined && !forceRebuild) {
            const iter = prevEmbeds.iter();
            while (iter.value) {
                // Map positions through document changes to ensure correct placement
                const mappedFrom = transaction.changes.mapPos(iter.from);
                const mappedTo = transaction.changes.mapPos(iter.to);
                
                if (mappedFrom < viewportFrom) {
                    builder.add(mappedFrom, mappedTo, iter.value);
                }
                iter.next();
            }
        }

        // Iterate syntax tree, optionally starting from viewportFrom
        const iterateOptions = viewportFrom !== undefined 
            ? { from: viewportFrom, enter: iterateCallback }
            : { enter: iterateCallback };

        function iterateCallback(syntaxNodeRef: SyntaxNodeRef): boolean | void {
            if (!mdFile) return true; // continue traversal

            const {embedLinkInfo, alterFlow} = detectMarkdownEmbedLink(mdFile, syntaxNodeRef, transaction);
            
            if(!embedLinkInfo) return true; // continue traversal
            if(alterFlow === 'ignore-children') return false;
            if(alterFlow === 'continue-traversal') return true;
            
            // Expand decoration only over characters that actually exist (block `\n ` / trailing `\n`, or inline space).
            const decorationRange = getEmbedDecorationRange(
                transaction.state.doc,
                embedLinkInfo.startPosition,
                embedLinkInfo.endPosition,
            );
            embedLinkInfo.startPosition = decorationRange.from;
            embedLinkInfo.endPosition = decorationRange.to;

            let decorationAlreadyExists = false;
                const oldDecoration = prevEmbeds.iter();

                // Find the relevant decoration reference if it already exists
                while(oldDecoration.value) {
                    const oldDecFrom = transaction.changes.mapPos(oldDecoration.from);
                    const oldDecTo = transaction.changes.mapPos(oldDecoration.to);
                    const positionsMatch = oldDecFrom === embedLinkInfo.startPosition && oldDecTo === embedLinkInfo.endPosition;
                    if (positionsMatch) {
                        // Don't reuse if any change touched this decoration's range — stale widget would show wrong state
                        let rangeWasModified = false;
                        if (!transaction.changes.empty) {
                            transaction.changes.iterChangedRanges((fromA, toA) => {
                                if (fromA < oldDecoration.to && toA > oldDecoration.from) {
                                    rangeWasModified = true;
                                }
                            });
                        }
                        decorationAlreadyExists = !rangeWasModified;
                        if (!decorationAlreadyExists) {
                            // Transcript alt edits sit inside this widget. Rebuilding it
                            // re-reads the edit link and snaps preview framing back.
                            const beforeSnippet = transaction.startState.doc.sliceString(oldDecoration.from, oldDecoration.to);
                            const afterSnippet = transaction.state.doc.sliceString(oldDecFrom, oldDecTo);
                            // Alt-only or Edit-link query-only (save framing). A rebuild
                            // mints a new embedId, so edit mode is lost and preview can collapse.
                            decorationAlreadyExists = inkEmbedMarkdownOnlyAltOrEditQueryChanged(beforeSnippet, afterSnippet);
                        }
                        if (decorationAlreadyExists) break;
                    }
                    oldDecoration.next();
                }

            if (!forceRebuild && decorationAlreadyExists && oldDecoration.value) {
                // Reuse previous decoration
                builder.add(
                    embedLinkInfo.startPosition,
                    embedLinkInfo.endPosition,
                    oldDecoration.value
                );
            } else {
                // create new decoration
                builder.add(
                    embedLinkInfo.startPosition,  
                    embedLinkInfo.endPosition,
                    Decoration.replace({
                        widget: new DrawingEmbedWidget(mdFile, embedLinkInfo.embeddedFile, embedLinkInfo.embedSettings, embedLinkInfo.partialEmbedFilepath, embedLinkInfo.isPendingPaste, embedLinkInfo.hasExplicitViewBox),
                        isBlock: true,
                    })
                );
            }

            return true;
        }

        syntaxTree(transaction.state).iterate(iterateOptions);

        return builder.finish();
    },

    provide(stateField: StateField<DecorationSet>): Extension {        
        return [
            EditorView.decorations.from(stateField),
            EditorView.atomicRanges.of( (view: EditorView) => {
                const decorations = view.state.field(embedStateField, false);
                return decorations || Decoration.none;
            }),
            preventCodeMirrorHandlingWidgetsEvents()
            
        ];
    },
})

// Helper function to update widget highlight states when selection changes
function updateWidgetHighlights(transaction: Transaction, decorations: DecorationSet) {
    const { plugin } = getGlobals();
    const editorInfo = transaction.state.field(editorInfoField, false);
    const activeEditor = editorInfo?.editor ?? plugin.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
    if (!activeEditor) return;

    // @ts-expect-error, not typed
    const view = activeEditor.cm as EditorView | undefined;
    if (!view) return;
    
    // Build a map of widget positions and their highlight states
    const widgetHighlightStates = new Map<string, boolean>();
    
    const it = decorations.iter();
    while (it.value) {
        const widget = drawingEmbedWidgetFromDecoration(it.value);
        if (widget) {
            const widgetStart = it.from;
            const widgetEnd = it.to;
            
            // Check if any selection range actually spans across this widget
            // Selection must have length > 0 and either start before and end after, or encompass the widget
            const isHighlighted = transaction.newSelection.ranges.some(range => {
                const hasSelection = range.from !== range.to; // Must be an actual selection, not just cursor position
                const spansWidget = (range.from < widgetStart && range.to > widgetEnd) || // Selection encompasses entire widget
                                  (range.from < widgetStart && range.to > widgetStart && range.to <= widgetEnd) || // Selection starts before and ends within
                                  (range.from >= widgetStart && range.from < widgetEnd && range.to > widgetEnd); // Selection starts within and ends after
                return hasSelection && spansWidget;
            });
            
            widgetHighlightStates.set(widget.id, isHighlighted);
        }
        it.next();
    }
    
    // Update each widget's DOM element based on its specific highlight state
    const widgetElements = view.dom.querySelectorAll('.ddc_ink_widget-root');
    for (const element of widgetElements) {
        const htmlElement = element as HTMLElement;
        
        // Find the corresponding widget by searching through decorations again
        const decorationsIter = decorations.iter();
        let matchedWidget: DrawingEmbedWidget | undefined;
        
        while (decorationsIter.value) {
            const widget = drawingEmbedWidgetFromDecoration(decorationsIter.value);
            if (widget) {
                // Try to match this DOM element with the widget by checking if it's the same element
                // We'll use a data attribute approach for better matching
                const widgetId = htmlElement.getAttribute('data-widget-id');
                if (widgetId === widget.id || (!widgetId && matchedWidget === undefined)) {
                    matchedWidget = widget;
                    htmlElement.setAttribute('data-widget-id', widget.id);
                    break;
                }
            }
            decorationsIter.next();
        }
        
        if (matchedWidget) {
            const isHighlighted = widgetHighlightStates.get(matchedWidget.id) || false;
            if (isHighlighted) {
                htmlElement.classList.add('ddc_ink_widget-highlighted');
            } else {
                htmlElement.classList.remove('ddc_ink_widget-highlighted');
            }
        }
    }
}

export function drawingEmbedExtension(): Extension {
    return [embedStateField];
}

// Public callable function to force an immediate rebuild of decorations/widgets
// If viewportFrom is provided, only rebuilds embeds at or below that position
export function refreshDrawingEmbedsNow(
	viewportFrom?: number,
	options?: { forceRebuild?: boolean; cmView?: EditorView },
): void {
    let cmView = options?.cmView;
    if (!cmView) {
        const { plugin } = getGlobals();
        const activeView = plugin.app.workspace.getActiveViewOfType(MarkdownView);
        const editor = activeView?.editor;
        if (!editor) return;
        // @ts-expect-error not typed by Obsidian
        cmView = editor.cm as EditorView | undefined;
    }
    if (!cmView) return;

	const payload: number | InkEmbedRefreshRequest | undefined = options?.forceRebuild
		? { viewportFrom, forceRebuild: true }
		: viewportFrom;

	// Keep note scroll anchored across decoration rebuilds (iPad jump / panel forceRebuild).
    cmView.dispatch({
		effects: [
			refreshEmbedsEffectDrawing.of(payload),
			cmView.scrollSnapshot(),
		],
	});
}

export function registerDrawingEmbed(plugin: InkPlugin) {
    plugin.registerEditorExtension([
        drawingEmbedExtension(),
    ]);
}

interface embedLinkInfoNew {
    startPosition: number,
    endPosition: number,
    embeddedFile: TFile | null,
    embedSettings: EmbedSettings,
    partialEmbedFilepath: string,
    isPendingPaste: boolean,
    /** False when the Edit link carried no viewBox params, so the SVG file's own viewBox wins (#180). */
    hasExplicitViewBox: boolean,
}



function detectMarkdownEmbedLink(mdFile: TFile, previewLinkStartNode: SyntaxNodeRef, transaction: Transaction): {
    embedLinkInfo?: embedLinkInfoNew,
    alterFlow?: 'ignore-children' | 'continue-traversal'
} {
    const { plugin } = getGlobals();

    let nextNode: SyntaxNodeRef | null = null;

    // space                   
    // !                    formatting_formatting-image_image_image-marker
    // [                    formatting_formatting-image_image_image-alt-text_link
    // altText              image_image-alt-text_link
    // ]                    formatting_formatting-image_image_image-alt-text_link
    // (                    formatting_formatting-link-string_string_url
    // partialFilePath      string_url
    // )                    formatting_formatting-link-string_string_url
    // [
    // Edit Drawing
    // ]
    // (
    // urlAndSettings                  
    // )

    // console.log('previewLinkStartNode', previewLinkStartNode.name);
    // Check for "!"
    if (!previewLinkStartNode || !previewLinkStartNode.name.includes('formatting_formatting-image_image_image-marker')) {
        return {alterFlow: 'continue-traversal'};
    }
    // console.log(`---- Found "!" marker:`, `"${transaction.state.doc.sliceString(previewLinkStartNode.from, previewLinkStartNode.to)}"`);
    
    
    // Ensure there's a space before the embed
    const spaceBefore = transaction.state.doc.sliceString(previewLinkStartNode.from - 1, previewLinkStartNode.from);
    if(spaceBefore !== ' ') {
        return {alterFlow: 'continue-traversal'};
    }
        
    // Check for "[" or "[]"
    const transcriptStartNode = previewLinkStartNode.node.nextSibling;
    if(!transcriptStartNode || !transcriptStartNode.name.includes('formatting_formatting-image_image_image-alt-text_link')) {
        return {alterFlow: 'continue-traversal'};
    }
    // console.log(`---- Found transcript start:`, `"${transaction.state.doc.sliceString(transcriptStartNode.from, transcriptStartNode.to)}"`);

    // Get the next node, which could be alt text or could be "("
    nextNode = transcriptStartNode.node.nextSibling;
    if(!nextNode) {
        return {alterFlow: 'continue-traversal'};
    }
    
    // Containers for alt text nodes if they exist
    let transcriptTextNode: SyntaxNodeRef | null = null;
    let transcriptEndNode: SyntaxNodeRef | null = null;

    // If the start node was "[", then the next node must be alt text
    if(transcriptStartNode.to-transcriptStartNode.from === 1) {
        transcriptTextNode = nextNode;
        // console.log(`---- Found transcript text:`, `"${transaction.state.doc.sliceString(transcriptTextNode.from, transcriptTextNode.to)}"`);
        transcriptEndNode = transcriptTextNode.node.nextSibling;
        if(!transcriptEndNode || !transcriptEndNode.name.includes('formatting_formatting-image_image_image-alt-text_link')) {
            return {alterFlow: 'continue-traversal'};
        }
        // console.log(`---- Found transcript end:`, `"${transaction.state.doc.sliceString(transcriptEndNode.from, transcriptEndNode.to)}"`);
        nextNode = transcriptEndNode.node.nextSibling;
    }
    
    // Check for "("
    const previewUrlStartNode = nextNode;
    // Allows for quote_quote inbetween
    if(!previewUrlStartNode || (!previewUrlStartNode.name.includes('formatting_formatting-link-string') && !previewUrlStartNode.name.includes('string_url'))) {
        return {alterFlow: 'continue-traversal'};
    }
    // console.log(`---- Found preview URL start:`, `"${transaction.state.doc.sliceString(previewUrlStartNode.from, previewUrlStartNode.to)}"`);

    // Check for filepath section
    const previewFilepathNode = previewUrlStartNode.node.nextSibling;
    if(!previewFilepathNode || !previewFilepathNode.name.includes('string_url')) {
        return {alterFlow: 'continue-traversal'};
    }
    // console.log(`---- Found preview URL path:`, `"${transaction.state.doc.sliceString(previewFilepathNode.from, previewFilepathNode.to)}"`);

    // Check for ")"
    const previewUrlEndNode = previewFilepathNode.node.nextSibling;
    // Allows for quote_quote inbetween
    if(!previewUrlEndNode || (!previewUrlEndNode.name.includes('formatting_formatting-link-string') && !previewUrlEndNode.name.includes('string_url'))) {
        return {alterFlow: 'continue-traversal'};
    }
    // console.log(`---- Found preview URL end:`, `"${transaction.state.doc.sliceString(previewUrlEndNode.from, previewUrlEndNode.to)}"`);

    // Allows any amount of white space inbetween
    // Skip any number of nodes with name "quote_quote-1" (Blank spaces within a quote section)
    let quoteNode = previewUrlEndNode.node.nextSibling;
    while (quoteNode && quoteNode.name === "quote_quote-1") {
        quoteNode = quoteNode.node.nextSibling;
    }
    nextNode = quoteNode;

    // Now check for the settings section
    /////////////////////////////////////

    // Check for "[" or "[]"
    const editTextStartNode = nextNode;
    if(!editTextStartNode || !editTextStartNode.name.includes('formatting_formatting-link_link')) {
        // console.log(`ERROR! editTextStartNode`, editTextStartNode);
        if(editTextStartNode) {
            // console.log(`xxxx :`, `"${transaction.state.doc.sliceString(editTextStartNode.from, editTextStartNode.to)}"`);
        }
        return {alterFlow: 'continue-traversal'};
    }
    // console.log(`---- Found edit text start:`, `"${transaction.state.doc.sliceString(editTextStartNode.from, editTextStartNode.to)}"`);

    // Get the next node, which could be alt text or could be "("
    nextNode = editTextStartNode.node.nextSibling;
    if(!nextNode) {
        return {alterFlow: 'continue-traversal'};
    }
    
    // Containers for alt text nodes if they exist
    let editTextNode: SyntaxNodeRef | null = null;
    let editTextEndNode: SyntaxNodeRef | null = null;

    // If the start node was "[", then the next node must be alt text
    if(editTextStartNode.to-editTextStartNode.from === 1) {
        editTextNode = nextNode;
        const editText = transaction.state.doc.sliceString(editTextNode.from, editTextNode.to);
        // console.log(`---- Found edit text:`, `"${editText}"`);
        // Disambiguate: Require correct drawing label
        if (editText.trim() !== 'Edit Drawing') {
            return {alterFlow: 'continue-traversal'};
        }
        editTextEndNode = editTextNode.node.nextSibling;
        if(!editTextEndNode || !editTextEndNode.name.includes('formatting_formatting-link_link')) {
            if(editTextEndNode) {
                // console.log(`xxxx :`, `"${transaction.state.doc.sliceString(editTextEndNode.from, editTextEndNode.to)}"`);
            }
            return {alterFlow: 'continue-traversal'};
        }
        // console.log(`---- Found edit text end:`, `"${transaction.state.doc.sliceString(editTextEndNode.from, editTextEndNode.to)}"`);
        nextNode = editTextEndNode.node.nextSibling;
    }
    
    // Check for "("
    const settingsUrlStartNode = nextNode;
    // Allows for quote_quote inbetween
    if(!settingsUrlStartNode || !settingsUrlStartNode.name.includes('formatting_formatting-link-string') && !settingsUrlStartNode.name.includes('string_url')) {
        return {alterFlow: 'continue-traversal'};
    }
    // console.log(`---- Found settings URL start:`, `"${transaction.state.doc.sliceString(settingsUrlStartNode.from, settingsUrlStartNode.to)}"`);

    // Check for url and settings section
    const settingsUrlPathNode = settingsUrlStartNode.node.nextSibling;
    if(!settingsUrlPathNode || !settingsUrlPathNode.name.includes('string_url')) {
        // console.log(`ERROR! settingsUrlPathNode`, settingsUrlPathNode);
        if(settingsUrlPathNode) {
            // console.log(`xxxx :`, `"${transaction.state.doc.sliceString(settingsUrlPathNode.from, settingsUrlPathNode.to)}"`);
        }
        return {alterFlow: 'continue-traversal'};
    }
    // console.log(`---- Found settings URL path:`, `"${transaction.state.doc.sliceString(settingsUrlPathNode.from, settingsUrlPathNode.to)}"`);

    // Check for ")"
    const settingsUrlEndNode = settingsUrlPathNode.node.nextSibling;
    // Allows for quote_quote inbetween
    if(!settingsUrlEndNode || (!settingsUrlEndNode.name.includes('formatting_formatting-link-string') && !settingsUrlEndNode.name.includes('string_url'))) {
        // console.log(`ERROR! settingsUrlEndNode`, settingsUrlEndNode);
        if(settingsUrlEndNode) {
            // console.log(`xxxx :`, `"${transaction.state.doc.sliceString(settingsUrlEndNode.from, settingsUrlEndNode.to)}"`);
        }
        return {alterFlow: 'continue-traversal'};
    }
    // console.log(`---- Found settings URL end:`, `"${transaction.state.doc.sliceString(settingsUrlEndNode.from, settingsUrlEndNode.to)}"`);
    
    // It's definitely a markdown embed, let's now focus on the urlText to check it's an Ink embed.
    const previewPartialFilepath = transaction.state.doc.sliceString(previewFilepathNode.from+1, previewFilepathNode.to-1); // +&- to remove <> brackets
    const urlAndSettings = transaction.state.doc.sliceString(settingsUrlPathNode.from, settingsUrlPathNode.to);
    // Require query param to include type=InkDrawing (host agnostic)
    if (!urlAndSettings.includes('type=inkDrawing')) {
        return {alterFlow: 'continue-traversal'};
    }
    
    // Prepare the data needed for decoration
    const startOfReplacement = previewLinkStartNode.from;
    const endOfReplacement = settingsUrlEndNode.to;

    const { embedSettings, isPendingPaste, hasExplicitViewBox } = parseSettingsFromUrl(urlAndSettings);

    // Log the complete detected embed structure
    // console.log(`---- Successfully detected complete embed structure:`);
    // console.log(`---- Preview URL:`, previewPartialFilepath);
    // console.log(`---- Edit Url:`, urlAndSettings);
    // console.log(`---- Settings:`, embedSettings);
    // console.log(`---- Full replacement range:`, transaction.state.doc.sliceString(startOfReplacement, endOfReplacement));

    // If altText exists, then it is the transcription
    // if(altTextNode) {
    //     embedSettings.transcription = transaction.state.doc.sliceString(altTextNode.from, altTextNode.to);
    // }

    const embeddedFile = plugin.app.metadataCache.getFirstLinkpathDest(normalizePath(previewPartialFilepath), mdFile.path)

    return {
        embedLinkInfo: {
            startPosition: startOfReplacement,
            endPosition: endOfReplacement,
            embeddedFile: embeddedFile,
            embedSettings: embedSettings,
            partialEmbedFilepath: previewPartialFilepath,
            isPendingPaste: isPendingPaste,
            hasExplicitViewBox: hasExplicitViewBox,
        },
    }

}




