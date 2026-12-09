////////
////////

// Settings shape introduced in 0.5.0.
// Adds settingsVersion and four new fields that were not in 0.4.0.

import { PluginSettings_0_4_0 } from './plugin-settings_0_4_0';
import {
	DEFAULT_BODY_PEN_ID,
	cloneDefaultInkPens,
	type InkPenDefinition,
} from 'src/pens/pen-types';

export type DominantHand = 'left' | 'right';

export interface PluginSettings_0_5_0 extends PluginSettings_0_4_0 {
	settingsVersion: string,
	// General (new in 0.5.0)
	gettingStartedExpanded: boolean,
	debugLoggingEnabled: boolean,
	dominantHand: DominantHand,
	/** User-configured pen types synced with the vault. */
	pens: InkPenDefinition[],
	/** Last selected pen ID across editors. */
	activePenId: string,
	// Writing specific (new in 0.5.0)
	writingBufferLines: number,
	writingLineHeight: number,
	/** Auto-enqueue handwriting transcription when a writing embed locks or dedicated view closes. */
	writingAutoTranscribeOnClose: boolean,
	/** Minimum stroke change (0–95%) before writing auto-transcribe runs again; 0 = always. */
	writingAutoTranscribeChangeThresholdPercent: number,
	// Drawing specific (new in 0.5.0)
	drawingGridEnabledByDefault: boolean,
	/** Auto-enqueue a drawing description and any writing in it when a drawing embed locks or a dedicated view closes. */
	drawingAutoTranscribeOnClose: boolean,
	/** Minimum stroke change (0–95%) before drawing auto-transcribe runs again; 0 = always. */
	drawingAutoTranscribeChangeThresholdPercent: number,
}

export const DEFAULT_PLUGIN_SETTINGS_0_5_0: PluginSettings_0_5_0 = {
	settingsVersion: '0.5.0',	// Settings version aligns with the plugin version it was introduced in
	// Helpers
	onboardingTips: {
		welcomeTipRead: false,
		strokeLimitTipRead: false,
		lastVersionTipRead: '',
	},
	// General
	gettingStartedExpanded: true,
	customAttachmentFolders: false,
	noteAttachmentFolderLocation: 'obsidian',
	notelessAttachmentFolderLocation: 'obsidian',
	writingSubfolder: 'Ink/Writing',
	drawingSubfolder: 'Ink/Drawing',
	debugLoggingEnabled: false,
	dominantHand: 'right',
	pens: cloneDefaultInkPens(),
	activePenId: DEFAULT_BODY_PEN_ID,
	// Writing specific
	writingEnabled: true,
	writingStrokeLimit: 200,
	writingBufferLines: 3,
	writingLineHeight: 150,
	writingDynamicStrokeThickness: true,
	writingSmoothing: false,
	writingLinesWhenLocked: true,
	writingBackgroundWhenLocked: true,
	writingAutoTranscribeOnClose: true,
	writingAutoTranscribeChangeThresholdPercent: 20,
	// Drawing specific
	drawingEnabled: true,
	drawingGridEnabledByDefault: true,
	// On for new vaults. A vault that already saved false keeps that choice; migration only fills a missing key.
	drawingAutoTranscribeOnClose: true,
	drawingAutoTranscribeChangeThresholdPercent: 20,
	drawingFrameWhenLocked: false,
	drawingBackgroundWhenLocked: false,
}
