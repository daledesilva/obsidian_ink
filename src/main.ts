import './ddc-library/settings-styles.scss';
// Global so dark-mode native Ink img invert applies before embed SCSS chunks load.
import './components/shared/ink-svg-preview-theme.scss';
import './styles/ink-workspace-chrome.scss';
import './styles/ink-writing-guide-lines.scss';
import './styles/ink-grayscale-screen-chrome.scss';
import './styles/ink-button-hover.scss';
import { App, Editor, Notice, Platform, Plugin, addIcon } from 'obsidian';
import type { Extension } from '@codemirror/state';
import { DEFAULT_SETTINGS, PluginSettings } from 'src/types/plugin-settings';
import { registerSettingsTab } from './components/dom-components/tabs/settings-tab/settings-tab';
import { registerWritingEmbed_v1 } from './components/formats/v1-code-blocks/drawing/widgets/writing-embed-widget'
import { insertExistingWritingFile } from './commands/insert-existing-writing-file';
import { insertNewWritingFile } from './commands/insert-new-writing-file';
import { insertWritingFromPhoto } from './commands/insert-writing-from-photo';
import { registerWritingView_v1 } from './components/formats/v1-code-blocks/writing/writing-view/writing-view';
import { insertExistingDrawingFile } from './commands/insert-existing-drawing-file';
import { registerDrawingView_v1 } from './components/formats/v1-code-blocks/drawing/drawing-view/drawing-view';
import { registerDrawingEmbed_v1 } from './components/formats/v1-code-blocks/drawing/widgets/drawing-embed-widget';
import { insertNewDrawingFile } from './commands/insert-new-drawing-file';
import { showWelcomeTips_maybe } from './components/dom-components/welcome-notice';
import { blueskySvgStr, mastodonSvgStr, threadsSvgStr, twitterSvgStr } from './graphics/social-icons/social-icons';
import { showVersionNotice } from './components/dom-components/version-notices';
import { atom } from 'jotai';
import { drawingEmbedExtension, registerDrawingEmbed } from './components/formats/current/drawing/drawing-embed-extension/drawing-embed-extension';
import { registerWritingEmbed, writingEmbedExtension } from './components/formats/current/writing/writing-embed-extension/writing-embed-extension';
import { inkEmbedSourcePathFacet } from './components/formats/current/ink-embeds-extension/ink-embed-host';
import { registerReadingModeInkEmbeds } from './components/formats/current/reading-mode/register-reading-mode-ink-embeds';
import { registerPasteEmbedHandler } from './components/formats/current/utils/paste-embed-handler';
import { setGlobals } from './stores/global-store';
import { registerWritingView } from './components/formats/current/writing/writing-view/writing-view';
import { registerDrawingView } from './components/formats/current/drawing/drawing-view/drawing-view';
import { MigrationModal } from './components/dom-components/modals/migration-modal/migration-modal';
import { TldrawSvgMigrationModal } from './components/dom-components/modals/tldraw-svg-migration-modal/tldraw-svg-migration-modal';
import { FileConversionModal } from './components/dom-components/modals/file-conversion-modal/file-conversion-modal';
import { findNotesContainingFileEmbed, executeFileConversion, removeAllEmbedsOfFileFromNote } from './logic/utils/convert-file-embeds';
import { openRemoveEmbedFlow } from './logic/utils/remove-embed-flow';
import { findEmbedMarkdownRangeForFile, findEmbedMarkdownRangeInString } from './logic/utils/embed-markdown-range';
import { getNewTimestampedDrawingSvgFilepath, getNewTimestampedWritingSvgFilepath } from './logic/utils/file-manipulation';
import { RemoveEmbedModal } from './components/dom-components/modals/remove-embed-modal/remove-embed-modal';
import { registerUnifiedUndoRedo } from './logic/undo-redo/keyboard-handler';
import { registerUnifiedUndoRedoCommands } from './logic/undo-redo/unified-commands';
import { drawDefaultSvgStr, drawExistingSvgStr, drawPasteSvgStr, linkAccountUserSvgStr, writeDefaultSvgStr, writeExistingSvgStr, writePasteSvgStr } from './graphics/icons/command-icons';
import { BooxConnection } from 'src/connections/boox/boox-connection';
import { migrateOutdatedSettings } from 'src/types/plugin-settings-migrations';
import { logToVault } from 'src/logic/utils/log-to-vault';
import { releaseInkWorkspaceChromeOnPluginUnload } from 'src/logic/utils/ink-workspace-chrome';
import {
	collectInkHostProbe,
	postCursorDebugIngest,
	serializeUnknownError,
} from 'src/logic/utils/cursor-debug-ingest';
import { setDominantHand } from 'src/stores/dominant-hand-store';
import { getInkPens, syncInkPensFromSettings } from 'src/pens/pen-store';
import { applyInkPenStylesheet, removeInkPenStylesheet } from 'src/pens/pen-stylesheet';
import {
	getBooxConnectionEnabled,
	migrateBooxConnectionFromVaultToDevice,
	readLowCreditNoticeState,
	resetBooxConnectionToDefault,
	resetExperimentalDeviceSettingsToDefault,
	resetFingerDrawingToDefault,
	resetLowCreditNoticeStateForTests,
	setBooxConnectionEnabled,
	subscribeDeviceSettingsChanged,
} from 'src/logic/device-settings/device-settings';
import {
	applyHighContrastUserInterfaceBodyClass,
	releaseHighContrastUserInterfaceBodyClassOnPluginUnload,
} from 'src/logic/device-settings/high-contrast-user-interface-body-class';
import { showAlmostUsefulDevPortalNotice_maybe } from './components/dom-components/almostuseful-dev-portal-notice';
import { applyAlmostUsefulDevelopmentPortalDefault } from 'src/logic/almostuseful/almostuseful-portal-server';
import { startAlmostUsefulSessionRefresh } from 'src/logic/almostuseful/almostuseful-refresh';
import {
	initHandwritingTranscriptionQueue,
	shutdownHandwritingTranscriptionQueue,
} from 'src/logic/handwriting-transcription-queue';
import { maybeShowLowCreditNotice, resetLowCreditNoticeShowingForTests } from './components/dom-components/low-credit-notice';
import {
	clearAlmostUsefulSession,
	readAlmostUsefulSession,
	writeAlmostUsefulSession,
} from 'src/logic/almostuseful/almostuseful-session';
import { writeAlmostUsefulUsageCache } from 'src/logic/almostuseful/almostuseful-usage-cache';

////////
////////

/** Posts start/ok/fail breadcrumbs around one onload step so a Windows crash has a last-known step. */
async function runInkOnloadStep(stepName: string, runStep: () => void | Promise<void>): Promise<void> {
	postCursorDebugIngest({
		hypothesisId: 'H-win-onload-step',
		location: `main.ts:onload:${stepName}:start`,
		message: `onload step start: ${stepName}`,
	});
	try {
		await runStep();
	} catch (error) {
		postCursorDebugIngest({
			hypothesisId: 'H-win-onload-step-fail',
			location: `main.ts:onload:${stepName}:fail`,
			message: `onload step failed: ${stepName}`,
			data: serializeUnknownError(error),
		});
		throw error;
	}
	postCursorDebugIngest({
		hypothesisId: 'H-win-onload-step',
		location: `main.ts:onload:${stepName}:ok`,
		message: `onload step ok: ${stepName}`,
	});
}

export default class InkPlugin extends Plugin {
	settings: PluginSettings;

	/** Boox companion app WebSocket: open only while a drawing editor is active (unlocked). */
	booxConnection: BooxConnection;

	private unsubscribeHighContrastUserInterfaceBodyClass?: () => void;

	/** Sidebar collapsed state captured before opening a dedicated ink view, restored on close. */
	inkViewSidebarState: { leftWasCollapsed: boolean; rightWasCollapsed: boolean } | null = null;

	// Exposed for e2e testing
	readonly FileConversionModal = FileConversionModal;
	readonly findNotesContainingFileEmbed = findNotesContainingFileEmbed;
	readonly executeFileConversion = executeFileConversion;
	readonly RemoveEmbedModal = RemoveEmbedModal;
	readonly removeAllEmbedsOfFileFromNote = removeAllEmbedsOfFileFromNote;
	readonly openRemoveEmbedFlow = openRemoveEmbedFlow;
	/** Lets e2e assert the #69 removal fallback without depending on Obsidian's menu DOM. */
	readonly findEmbedMarkdownRangeForFile = findEmbedMarkdownRangeForFile;
	readonly findEmbedMarkdownRangeInString = findEmbedMarkdownRangeInString;
	/** Lets e2e resolve Ink's destination path without creating folders (#126). */
	readonly getNewTimestampedWritingSvgFilepath = getNewTimestampedWritingSvgFilepath;
	readonly getNewTimestampedDrawingSvgFilepath = getNewTimestampedDrawingSvgFilepath;
	/**
	 * Lets e2e raise the low-credit notice without a portal transcription.
	 * The real path calls this after a successful transcript; the spec seeds the usage cache first.
	 */
	readonly maybeShowLowCreditNotice = maybeShowLowCreditNotice;
	readonly readAlmostUsefulSession = readAlmostUsefulSession;
	readonly writeAlmostUsefulSession = writeAlmostUsefulSession;
	readonly clearAlmostUsefulSession = clearAlmostUsefulSession;
	readonly writeAlmostUsefulUsageCache = writeAlmostUsefulUsageCache;
	readonly readLowCreditNoticeState = readLowCreditNoticeState;
	readonly resetLowCreditNoticeStateForTests = resetLowCreditNoticeStateForTests;
	readonly resetLowCreditNoticeShowingForTests = resetLowCreditNoticeShowingForTests;

	openMigrationModal(onPermanentMigrationFinished?: () => void) {
		new MigrationModal(this, onPermanentMigrationFinished).open();
	}

	openTldrawSvgMigrationModal() {
		new TldrawSvgMigrationModal(this).open();
	}

	/**
	 * Public API for plugins that host their own Live Preview editor outside a MarkdownView
	 * (e.g. flashcard fields). Add the returned extensions to that editor so Ink embeds render
	 * and stay editable there. Embed links resolve relative to `sourcePath`.
	 */
	getEmbeddableEditorExtensions(sourcePath: string): Extension[] {
		const extensions: Extension[] = [inkEmbedSourcePathFacet.of(sourcePath)];
		if (this.settings.writingEnabled) extensions.push(writingEmbedExtension());
		if (this.settings.drawingEnabled) extensions.push(drawingEmbedExtension());
		return extensions;
	}

	async onload() {
		postCursorDebugIngest({
			hypothesisId: 'H-win-onload-enter',
			location: 'main.ts:onload:enter',
			message: 'onload entered',
			data: collectInkHostProbe(),
		});
		try {
			await runInkOnloadStep('loadSettings', async () => {
				await this.loadSettings();
			});

			await runInkOnloadStep('highContrastUserInterfaceBodyClass', () => {
				applyHighContrastUserInterfaceBodyClass();
				this.unsubscribeHighContrastUserInterfaceBodyClass = subscribeDeviceSettingsChanged(() => {
					applyHighContrastUserInterfaceBodyClass();
				});
				this.registerEvent(this.app.workspace.on('window-open', (_workspaceWindow, openedWindow) => {
					applyInkPenStylesheet(getInkPens(), openedWindow.document);
				}));
				this.registerEvent(this.app.workspace.on('window-close', (_workspaceWindow, closedWindow) => {
					removeInkPenStylesheet(closedWindow.document);
				}));
			});

			await runInkOnloadStep('booxConnection', () => {
				this.booxConnection = new BooxConnection(() => ({
					booxConnectionEnabled: getBooxConnectionEnabled(),
				}));
			});

			await runInkOnloadStep('setGlobals', () => {
				setGlobals({
					plugin: this,
				});
			});

			await runInkOnloadStep('handwritingTranscriptionQueue', () => {
				initHandwritingTranscriptionQueue(this);
			});

			logToVault(`Plugin loaded. writing=${this.settings.writingEnabled}, drawing=${this.settings.drawingEnabled}, boox=${getBooxConnectionEnabled()}`);

			await runInkOnloadStep('addIcons', () => {
				addIcon('write_default', writeDefaultSvgStr);
				addIcon('write_existing', writeExistingSvgStr);
				addIcon('write_paste', writePasteSvgStr);

				addIcon('draw_default', drawDefaultSvgStr);
				addIcon('draw_existing', drawExistingSvgStr);
				addIcon('draw_paste', drawPasteSvgStr);

				addIcon('bluesky', blueskySvgStr);
				addIcon('mastodon', mastodonSvgStr);
				addIcon('threads', threadsSvgStr);
				addIcon('twitter', twitterSvgStr);
				addIcon('ddc_ink_link_account_user', linkAccountUserSvgStr);
			});

			//: NOTE: For testing only
			// this.app.emulateMobile(true);	// Use this as true or false in console to switch
			// implementHandwrittenNoteAction(this)
			// implementHandDrawnNoteAction(this)
			type InkWindowWithOptionalProcessEnv = Window & {
				process?: { env?: Record<string, string | undefined> };
			};
			const inkProcessEnv = (window as InkWindowWithOptionalProcessEnv).process?.env;
			const emulateMobileRequested = inkProcessEnv?.INK_EMULATE_MOBILE === 'true';
			const mobileEmulationReloadGuardKey = '__inkMobileEmulationReloadInProgress';
			type AppWithOptionalMobileEmulation = App & {
				emulateMobile?: (enabled: boolean) => void;
				isMobile?: boolean;
			};
			const appWithMobileEmulation = this.app as AppWithOptionalMobileEmulation;
			const canEmulateMobile = typeof appWithMobileEmulation.emulateMobile === 'function';
			const alreadyInMobileMode = !!(Platform.isMobile || Platform.isMobileApp || appWithMobileEmulation.isMobile);
			const mobileEmulationReloadInProgress = window.localStorage.getItem(mobileEmulationReloadGuardKey) === 'true';

			if (emulateMobileRequested && canEmulateMobile && !alreadyInMobileMode && !mobileEmulationReloadInProgress) {
				// emulateMobile(true) can reload the app; guard to avoid repeatedly requesting emulation on each reload.
				window.localStorage.setItem(mobileEmulationReloadGuardKey, 'true');
				postCursorDebugIngest({
					hypothesisId: 'H-win-emulate-mobile',
					location: 'main.ts:onload:emulateMobile',
					message: 'requesting emulateMobile(true) and returning',
				});
				const runEmulateMobile = appWithMobileEmulation.emulateMobile;
				if (typeof runEmulateMobile === 'function') {
					runEmulateMobile(true);
				}
				return;
			}

			// Once emulation is active (or not requested), clear the guard for future sessions.
			if (!emulateMobileRequested || alreadyInMobileMode) {
				window.localStorage.removeItem(mobileEmulationReloadGuardKey);
			}

			postCursorDebugIngest({
				hypothesisId: 'H-win-onload-settings',
				location: 'main.ts:onload:settings',
				message: 'settings loaded',
				data: {
					writingEnabled: this.settings.writingEnabled,
					drawingEnabled: this.settings.drawingEnabled,
					booxConnectionEnabled: getBooxConnectionEnabled(),
					debugLoggingEnabled: this.settings.debugLoggingEnabled,
				},
			});

			if (this.settings.writingEnabled) {
				await runInkOnloadStep('registerWriting', () => {
					registerWritingView(this);
					registerWritingEmbed(this);
					registerUnifiedUndoRedo(this);
					registerUnifiedUndoRedoCommands(this);
					implementWritingEmbedCommands(this);
					registerWritingView_v1(this);
					registerWritingEmbed_v1(this);
				});
			}

			if (this.settings.drawingEnabled) {
				await runInkOnloadStep('registerDrawing', () => {
					registerDrawingView(this);
					registerDrawingEmbed(this);
					if (!this.settings.writingEnabled) registerUnifiedUndoRedo(this);
					if (!this.settings.writingEnabled) registerUnifiedUndoRedoCommands(this);
					implementDrawingEmbedCommands(this);
					registerDrawingView_v1(this);
					registerDrawingEmbed_v1(this);
				});
			}

			if (this.settings.writingEnabled || this.settings.drawingEnabled) {
				await runInkOnloadStep('registerEmbeds', async () => {
					const { inkEmbedsExtension } = await import('./components/formats/current/ink-embeds-extension/ink-embeds-extension');
					this.registerEditorExtension([inkEmbedsExtension()]);
					registerPasteEmbedHandler(this);
					registerReadingModeInkEmbeds(this);
				});
			}

			await runInkOnloadStep('registerSettingsTab', () => {
				registerSettingsTab(this);
			});

			await runInkOnloadStep('almostUsefulAuth', () => {
				applyAlmostUsefulDevelopmentPortalDefault();
				void startAlmostUsefulSessionRefresh();
			});

			await runInkOnloadStep('showOnboardingTips', () => {
				showAlmostUsefulDevPortalNotice_maybe();
				showOnboardingTips_maybe(this);
			});

			postCursorDebugIngest({
				hypothesisId: 'H-win-onload-complete',
				location: 'main.ts:onload:complete',
				message: 'onload completed',
			});
		} catch (error) {
			postCursorDebugIngest({
				hypothesisId: 'H-win-onload-throw',
				location: 'main.ts:onload:catch',
				message: 'onload threw',
				data: serializeUnknownError(error),
			});
			throw error;
		}
	}

	onunload() {
		postCursorDebugIngest({
			hypothesisId: 'H-win-onunload',
			location: 'main.ts:onunload',
			message: 'plugin unloading',
		});
		logToVault('Plugin unloaded');
		releaseInkWorkspaceChromeOnPluginUnload();
		releaseHighContrastUserInterfaceBodyClassOnPluginUnload();
		removeInkPenStylesheet();
		this.unsubscribeHighContrastUserInterfaceBodyClass?.();
		this.unsubscribeHighContrastUserInterfaceBodyClass = undefined;
		shutdownHandwritingTranscriptionQueue();
		this.booxConnection?.dispose();
	}

	async loadSettings() {
		const loaded = await this.loadData() as Record<string, unknown> | null;
		migrateBooxConnectionFromVaultToDevice(loaded);
		const isNewInstall = !loaded || Object.keys(loaded).length === 0;
		if (isNewInstall) {
			this.settings = Object.assign({}, DEFAULT_SETTINGS);
		} else {
			this.settings = migrateOutdatedSettings(loaded);
			this.stripLegacyBooxFromPluginSettings();
			await this.saveSettings();
		}
		setDominantHand(this.settings.dominantHand);
		const syncedPens = syncInkPensFromSettings(this.settings.pens, this.settings.activePenId);
		this.settings.pens = syncedPens.pens;
		this.settings.activePenId = syncedPens.activePenId;
	}

	/** Removes vault-synced Boox keys after they have been migrated to device storage. */
	private stripLegacyBooxFromPluginSettings(): boolean {
		const settingsRecord = this.settings as unknown as Record<string, unknown>;
		let changed = false;
		if ('booxConnectionEnabled' in settingsRecord) {
			delete settingsRecord.booxConnectionEnabled;
			changed = true;
		}
		if ('einkBridgeEnabled' in settingsRecord) {
			delete settingsRecord.einkBridgeEnabled;
			changed = true;
		}
		return changed;
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	async resetSettings() {
		this.settings = structuredClone(DEFAULT_SETTINGS);
		setDominantHand(this.settings.dominantHand);
		const syncedPens = syncInkPensFromSettings(this.settings.pens, this.settings.activePenId);
		this.settings.pens = syncedPens.pens;
		this.settings.activePenId = syncedPens.activePenId;
		resetBooxConnectionToDefault();
		resetFingerDrawingToDefault();
		resetExperimentalDeviceSettingsToDefault();
		this.booxConnection.onSettingsChanged();
		await this.saveSettings();
		new Notice('Ink plugin settings reset');
	}

	/** @internal Used by e2e tests to toggle device-local Boox connection. */
	setBooxConnectionEnabledForTests(enabled: boolean): void {
		setBooxConnectionEnabled(enabled);
		this.booxConnection.onSettingsChanged();
	}
}

export const inkPluginAtom = atom<InkPlugin>();

function implementWritingEmbedCommands(plugin: InkPlugin) {

	// Current
	plugin.addCommand({
		id: 'create-handwritten-section',
		name: 'New handwriting section',
		icon: 'write_default',
		editorCallback: (editor: Editor) => insertNewWritingFile(plugin, editor)
	});
	plugin.addCommand({
		id: 'create-handwriting-from-photo',
		// The palette name covers both destinations and the batch. The id stays so an
		// existing hotkey still runs this command.
		name: 'Insert handwriting/drawing from photos',
		icon: 'write_default',
		editorCallback: (editor: Editor) => insertWritingFromPhoto(plugin, editor),
	});
	plugin.addCommand({
		id: 'embed-writing-file',
		name: 'Existing handwriting section',
		icon: 'write_existing',
		editorCallback: (editor: Editor) => insertExistingWritingFile(plugin, editor)
	});
}

function implementDrawingEmbedCommands(plugin: InkPlugin) {

	// Current
	plugin.addCommand({
		id: 'create-drawing-section',
		name: 'New drawing',
		icon: 'draw_default',
		editorCallback: (editor: Editor) => insertNewDrawingFile(plugin, editor)
	});
	plugin.addCommand({
		id: 'embed-drawing-file',
		name: 'Existing drawing',
		icon: 'folder-dot',
		editorCallback: (editor: Editor) => insertExistingDrawingFile(plugin, editor)
	});

}

// function implementHandwrittenNoteAction(plugin: InkPlugin) {
// 	plugin.addCommand({
// 		id: 'create-writing-file',
// 		name: 'Create new handwritten note',
// 		callback: async () => {
// 			const fileRef = await createNewWritingFile(plugin);
// 			openInkFile(plugin, fileRef);
// 		}
// 	});
// 	plugin.addRibbonIcon("pencil", "New handwritten note", async () => {
// 		const fileRef = await createNewWritingFile(plugin);
// 		openInkFile(plugin, fileRef);
// 	});
// }

// function implementHandDrawnNoteAction(plugin: InkPlugin) {
// 	plugin.addCommand({
// 		id: 'create-drawing-file',
// 		name: 'Create new drawing',
// 		callback: async () => {
// 			const fileRef = await createNewDrawingFile(plugin);
// 			openInkFile(plugin, fileRef);
// 		}
// 	});
// 	plugin.addRibbonIcon("pencil", "New hand drawn note", async () => {
// 		const fileRef = await createNewDrawingFile(plugin);
// 		openInkFile(plugin, fileRef);
// 	});
// }

function showOnboardingTips_maybe(plugin: InkPlugin) {
	const newInstall = showWelcomeTips_maybe(plugin);

	if (!newInstall) {
		showVersionNotice(plugin);
	}
}
