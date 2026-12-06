import { createSupportButtonSet } from 'src/components/dom-components/support-button-set';
import './settings-tab.scss';
import { App, ButtonComponent, Notice, PluginSettingTab, Setting, SliderComponent, TextComponent, ToggleComponent } from "obsidian";
import InkPlugin from "src/main";
import MyPlugin from "src/main";
import { ConfirmationModal } from "src/components/dom-components/modals/confirmation-modal/confirmation-modal";
import { DEFAULT_SETTINGS } from 'src/types/plugin-settings';
import { showWelcomeTips } from 'src/components/dom-components/welcome-notice';
import { showRecentChanges } from 'src/components/dom-components/version-notices';
import { ToggleAccordionSetting } from 'src/components/dom-components/toggle-accordion-setting';
import { TwoWayToggleSetting } from 'src/components/dom-components/two-way-toggle-setting/two-way-toggle-setting';
import { ThreeWayToggleSetting } from 'src/components/dom-components/three-way-toggle-setting/three-way-toggle-setting';
import { setDominantHand } from 'src/stores/dominant-hand-store';
import { vaultNeedsInkFormatMigration } from 'src/logic/utils/tldraw-svg-migration-logic';
import type { StrokeInputEditorKind, StrokeInputTreatAs } from 'src/logic/device-settings/device-settings-types';
import {
	getBooxConnectionEnabled,
	getFingerDrawingEnabled,
	getLastDetectedStrokeInput,
	getStrokeInputTreatAs,
	getStylusSideButtonTemporaryEraseEnabled,
	getHighContrastUserInterface,
	setBooxConnectionEnabled,
	setFingerDrawingEnabled,
	setStrokeInputTreatAs,
	setStylusSideButtonTemporaryEraseEnabled,
	setHighContrastUserInterface,
	subscribeDeviceSettingsChanged,
} from 'src/logic/device-settings/device-settings';
import { applyHighContrastUserInterfaceBodyClass } from 'src/logic/device-settings/high-contrast-user-interface-body-class';
import type { DominantHand } from 'src/types/plugin-settings_0_5_0';
import {
	destroyAlmostUsefulProcessingFlowTooltips,
	insertAlmostUsefulAccountSection,
	stopAlmostUsefulAccountSectionDevicePolling,
} from 'src/components/dom-components/tabs/settings-tab/almostuseful-account-section';
import {
	readAlmostUsefulSession,
	subscribeAlmostUsefulSessionChanged,
} from 'src/logic/almostuseful/almostuseful-session';
import { dropWaitingAutoTranscriptionJobsForFileType } from 'src/logic/handwriting-transcription-queue';
import { beginTranscriptionBatchFromSettings } from 'src/logic/transcription-batch-settings-entry';
import { describeInkSubfolderPathChange, sanitiseInkSubfolderPath } from 'src/logic/utils/ink-subfolder-path';
import {
	AUTO_TRANSCRIBE_CHANGE_THRESHOLD_MAX_PERCENT,
	clampAutoTranscribeChangeThresholdPercent,
} from 'src/logic/stroke-bbox-cells';
import type { HandwritingTranscriptionFileType } from 'src/logic/handwriting-transcription-queue-store';
import { isInkDevelopmentBuild } from 'src/logic/utils/ink-build-mode';
import { createCollapsibleSectionContent } from 'src/components/dom-components/tabs/settings-tab/collapsible-section-content';
import { buildInkSettingDefinitions } from 'src/components/dom-components/tabs/settings-tab/settings-definitions';
import type {
	PluginSettingTabWithDefinitions,
	SettingDefinition,
} from 'src/components/dom-components/tabs/settings-tab/obsidian-settings-api';

/////////
/////////

export function registerSettingsTab(plugin: InkPlugin) {
	plugin.addSettingTab(new MySettingsTab(plugin.app, plugin));
}

/**
 * Reopens the Ink settings tab after protocol return.
 * Obsidian closes Settings when the app is backgrounded for the browser login.
 */
export function openInkSettingsTab(plugin: InkPlugin): void {
	const setting = (
		plugin.app as App & {
			setting?: {
				open: () => void;
				openTabById: (id: string) => void;
			};
		}
	).setting;
	if (!setting?.open || !setting.openTabById) return;
	setting.open();
	setting.openTabById(plugin.manifest.id);
}

export class MySettingsTab extends PluginSettingTab implements PluginSettingTabWithDefinitions {
	plugin: MyPlugin;
	private unsubscribeDeviceSettings?: () => void;
	private unsubscribeAlmostUsefulSession?: () => void;
	private legacyMigrateScanGeneration = 0;
	private declarativeSubscriptionsActive = false;

	constructor(app: App, plugin: MyPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	/**
	 * Obsidian 1.13+ declarative settings API: exposes every real setting to global Settings Search
	 * while preserving Ink's custom controls and card styling. Older Obsidian versions fall back to display().
	 */
	getSettingDefinitions(): SettingDefinition[] {
		return buildInkSettingDefinitions(this.plugin, {
			ensureTabReady: (settingEl) => this.ensureDeclarativeTabReady(settingEl),
			refreshTab: () => this.refreshDeclarativeTab(),
			insertGettingStartedCard: (slotEl) => insertGettingStartedSection(slotEl, this.plugin),
			insertMigrateCard: (slotEl) => {
				const migrateWrapper = insertMigrateSection(slotEl, this.plugin, () => {
					void this.refreshLegacyMigrateSectionVisibility(migrateWrapper);
				});
				void this.refreshLegacyMigrateSectionVisibility(migrateWrapper);
			},
			insertPluginDevelopmentCard: (slotEl) => insertPluginDevelopmentSection(slotEl),
			buildStrokeInputDesc: (editorKind) => strokeInputTreatAsSettingDesc(editorKind),
			buildAutoTranscribeDesc: (fileType) => autoTranscribeOnCloseSettingDesc(fileType),
		});
	}

	private ensureDeclarativeTabReady(settingEl: HTMLElement): void {
		this.containerEl.addClass('ddc_ink_settings');
		settingEl.closest('.vertical-tab-content')?.classList.add('ddc_ink_settings');
		if (this.declarativeSubscriptionsActive) return;
		this.declarativeSubscriptionsActive = true;
		this.unsubscribeAlmostUsefulSession?.();
		this.unsubscribeAlmostUsefulSession = subscribeAlmostUsefulSessionChanged(() => {
			this.refreshDeclarativeTab();
		});
		this.unsubscribeDeviceSettings?.();
		this.unsubscribeDeviceSettings = subscribeDeviceSettingsChanged(() => {
			this.refreshDeclarativeTab();
		});
	}

	private refreshDeclarativeTab(): void {
		const tab = this as PluginSettingTabWithDefinitions;
		if (typeof tab.update === 'function') {
			tab.update();
			return;
		}
		this.renderSettingsTab();
	}

	display(): void {
		this.renderSettingsTab();
	}

	/** Imperative settings UI; called from display() and after reset without re-invoking deprecated display(). */
	private renderSettingsTab(): void {
		const {containerEl} = this;

		this.unsubscribeDeviceSettings?.();
		this.unsubscribeDeviceSettings = undefined;
		this.unsubscribeAlmostUsefulSession?.();
		this.unsubscribeAlmostUsefulSession = undefined;

		containerEl.empty();
		// Hook for ink-button-hover.scss so plain settings buttons hover on macOS.
		containerEl.addClass('ddc_ink_settings');
		
		containerEl.createEl('p').setText('Hand write or draw directly between paragraphs in your notes.');
		
		containerEl.createEl('hr');
		insertAlmostUsefulAccountSection(containerEl, this.plugin, () => {
			this.renderSettingsTab();
		}, (fileType) => {
			void beginTranscriptionBatchFromSettings(this.plugin, fileType);
		});
		this.unsubscribeAlmostUsefulSession = subscribeAlmostUsefulSessionChanged(() => {
			this.renderSettingsTab();
		});
		insertGettingStartedSection(containerEl, this.plugin);
		// Refresh on permanent-migrate Done (not modal close) so the card animates shut behind the completion UI.
		const migrateWrapper = insertMigrateSection(containerEl, this.plugin, () => {
			void this.refreshLegacyMigrateSectionVisibility(migrateWrapper);
		});
		void this.refreshLegacyMigrateSectionVisibility(migrateWrapper);

		// Declare refs before insertHighLevelSettings so its callbacks can close over them.
		// The callbacks only fire on user interaction, after display() has completed
		// and both refs are assigned below.
		let writingSectionEl!: HTMLElement;
		let drawingSectionEl!: HTMLElement;
		let booxCompanionToggle: ToggleComponent | undefined;
		let highContrastUserInterfaceToggle: ToggleComponent | undefined;
		let fingerDrawingToggle: ToggleComponent | undefined;
		let stylusSideButtonTemporaryEraseToggle: ToggleComponent | undefined;

		insertHighLevelSettings(containerEl, this.plugin,
			(show) => {
				if (show) writingSectionEl.classList.add('ddc_ink_expanded');
				else writingSectionEl.classList.remove('ddc_ink_expanded');
			},
			(show) => {
				if (show) drawingSectionEl.classList.add('ddc_ink_expanded');
				else drawingSectionEl.classList.remove('ddc_ink_expanded');
			},
			(toggle) => {
				fingerDrawingToggle = toggle;
			},
			(toggle) => {
				highContrastUserInterfaceToggle = toggle;
			},
		);

		if (isInkDevelopmentBuild()) {
			insertTldrawSvgMigrateSection(containerEl, this.plugin);
		}

		containerEl.createEl('hr');
		const strokeInputToggles: ThreeWayToggleSetting<StrokeInputTreatAs>[] = [];
		writingSectionEl = insertWritingSettings(containerEl, this.plugin, strokeInputToggles);
		if (this.plugin.settings.writingEnabled) writingSectionEl.classList.add('ddc_ink_expanded');
		drawingSectionEl = insertDrawingSettings(containerEl, this.plugin, strokeInputToggles);
		if (this.plugin.settings.drawingEnabled) drawingSectionEl.classList.add('ddc_ink_expanded');
		this.unsubscribeDeviceSettings = subscribeDeviceSettingsChanged(() => {
			if (strokeInputToggles[0]) {
				strokeInputToggles[0].setDesc(strokeInputTreatAsSettingDesc('inkWriting'));
			}
			if (strokeInputToggles[1]) {
				strokeInputToggles[1].setDesc(strokeInputTreatAsSettingDesc('inkDrawing'));
			}
			booxCompanionToggle?.setValue(getBooxConnectionEnabled());
			highContrastUserInterfaceToggle?.setValue(getHighContrastUserInterface());
			fingerDrawingToggle?.setValue(getFingerDrawingEnabled());
			stylusSideButtonTemporaryEraseToggle?.setValue(getStylusSideButtonTemporaryEraseEnabled());
		});
		insertFileOrganisationSection(containerEl, this.plugin);

		new Setting(containerEl)
			.setClass('ddc_ink_bare-setting')
			.addButton( (button) => {
				button.setButtonText('Reset settings…');
				button.onClick(() => {
					new ConfirmationModal({
						plugin: this.plugin,
						title: 'Please confirm',
						message: 'Revert to default settings for Ink plugin?',
						confirmLabel: 'Reset settings',
						confirmAction: () => {
							void this.plugin.resetSettings().then(() => {
								this.renderSettingsTab();
							});
						}
					}).open();
				})
			})

		containerEl.createEl('hr');
		insertExperimentalChangesSection(containerEl, this.plugin, (toggle) => {
			booxCompanionToggle = toggle;
		}, (toggle) => {
			stylusSideButtonTemporaryEraseToggle = toggle;
		});
		insertPrereleaseWarning(containerEl, this.plugin);
		insertPluginDevelopmentSection(containerEl);

		createSupportButtonSet(containerEl);
		

	}

	hide(): void {
		this.legacyMigrateScanGeneration++;
		this.declarativeSubscriptionsActive = false;
		stopAlmostUsefulAccountSectionDevicePolling();
		destroyAlmostUsefulProcessingFlowTooltips();
		this.unsubscribeDeviceSettings?.();
		this.unsubscribeDeviceSettings = undefined;
		this.unsubscribeAlmostUsefulSession?.();
		this.unsubscribeAlmostUsefulSession = undefined;
	}

	private async refreshLegacyMigrateSectionVisibility(wrapperEl: HTMLElement) {
		const generation = ++this.legacyMigrateScanGeneration;
		await Promise.resolve();

		if (generation !== this.legacyMigrateScanGeneration) return;

		const needsMigration = await vaultNeedsInkFormatMigration(
			this.plugin.app.vault,
			(linkpath, sourceNotePath) =>
				this.plugin.app.metadataCache.getFirstLinkpathDest(linkpath, sourceNotePath)?.path ?? null,
		);
		if (generation !== this.legacyMigrateScanGeneration) return;

		// Always set expanded from the latest scan — never leave a stale visible card.
		wrapperEl.classList.toggle('ddc_ink_expanded', needsMigration);
	}
}

function insertGettingStartedSection(containerEl: HTMLElement, plugin: InkPlugin) {
	const isExpanded = plugin.settings.gettingStartedExpanded ?? true;
	const wrapperEl = containerEl.createDiv('ddc_ink_section-wrapper');
	if (isExpanded) wrapperEl.classList.add('ddc_ink_expanded');

	const sectionEl = wrapperEl.createDiv('ddc_ink_controls-section');

	const headerSetting = new Setting(sectionEl)
		.setClass('ddc_ink_controls-header')
		.setClass('ddc_ink_controls-header--clickable')
		.setName('Getting started')
		// Keep "Ink" as the product name.
		.setDesc('Tips for using Ink, compatibility with other processes, and migrating from older versions.');

	const arrowEl = headerSetting.settingEl.createSpan('ddc_ink_collapse-arrow');
	arrowEl.setText('›');
	if (isExpanded) arrowEl.classList.add('ddc_ink_expanded');

	headerSetting.settingEl.addEventListener('click', () => {
		const expanded = wrapperEl.classList.toggle('ddc_ink_expanded');
		arrowEl.classList.toggle('ddc_ink_expanded', expanded);
		plugin.settings.gettingStartedExpanded = expanded;
		void plugin.saveSettings();
	});

	const contentEl = createCollapsibleSectionContent(sectionEl);

	// Information (tips) first
	const tipsSectionEl = contentEl.createDiv('ddc_ink_tips-section');
	const tipsGridEl = tipsSectionEl.createDiv('ddc_ink_tips-grid');
	// Same feature-demo reel as version notices — keep it discoverable from Getting started.
	const featureDemosLabelEl = tipsGridEl.createDiv('ddc_ink_tips-label');
	const featureDemosLinkEl = featureDemosLabelEl.createEl('a', {
		href: 'https://youtu.be/plrnx7J_Avc',
		text: 'View feature demos',
	});
	featureDemosLinkEl.setAttribute('target', '_blank');
	featureDemosLinkEl.setAttribute('rel', 'noopener');
	// Keep product names and intentional tip-label casing below.
	tipsGridEl.createDiv('ddc_ink_tips-desc').setText('Short videos demonstrating Ink\'s features.');
	tipsGridEl.createDiv('ddc_ink_tips-label').setText('Drawing embed framing');
	tipsGridEl.createDiv('ddc_ink_tips-desc').setText(`Two fingers or right mouse button to reframe. Cmd + right mouse button to zoom, or Cmd + scroll wheel.`);
	tipsGridEl.createDiv('ddc_ink_tips-label').setText('Locked embeds');
	tipsGridEl.createDiv('ddc_ink_tips-desc').setText(`Right click or tap and hold on a locked embed to copy or delete it.`);
	// Same tip as the version notice — keep discoverable after onboarding tips are dismissed.
	tipsGridEl.createDiv('ddc_ink_tips-label').setText('Temporary eraser');
	tipsGridEl.createDiv('ddc_ink_tips-desc').setText(`Hold cmd/ctrl to switch to eraser temporarily.`);
	tipsGridEl.createDiv('ddc_ink_tips-label').setText('Obsidian Sync');
	tipsGridEl.createDiv('ddc_ink_tips-desc').setText(`If using "Obsidian Sync", turn on "sync all other types" in the Obsidian Sync settings.`);

	// Short labels so both buttons fit the card width on iPad.
	new Setting(contentEl)
		.setClass('ddc_ink_bare-setting')
		.setClass('ddc_ink_bare-setting--no-bottom-margin')
		.addButton((btn) => {
			btn.setButtonText('Recent changes...');
			btn.onClick(() => showRecentChanges(plugin));
		})
		.addButton((btn) => {
			btn.setButtonText('Welcome tips...');
			btn.setCta();
			btn.onClick(() => showWelcomeTips(plugin));
		});
}

function insertMigrateSection(
	containerEl: HTMLElement,
	plugin: InkPlugin,
	onPermanentMigrationFinished?: () => void,
): HTMLElement {
	const wrapperEl = containerEl.createDiv('ddc_ink_legacy-migrate-card-wrapper');
	const innerEl = wrapperEl.createDiv('ddc_ink_legacy-migrate-card-inner');
	const cardEl = innerEl.createDiv('ddc_ink_legacy-migrate-card');

	cardEl.createDiv({
		cls: 'ddc_ink_legacy-migrate-card-title',
		text: 'Migrate Legacy Ink Files',
	});

	cardEl.createDiv({
		cls: 'ddc_ink_legacy-migrate-card-desc',
		text: 'This version of Ink uses a new SVG format. Migrate legacy .writing/.drawing files and older Ink SVG files still on the previous format to unlock newer features.',
	});

	new Setting(cardEl)
		.setClass('ddc_ink_bare-setting')
		.setClass('ddc_ink_bare-setting--left')
		.setClass('ddc_ink_legacy-migrate-card-action')
		.addButton((button) => {
			button.setCta();
			button.setButtonText('Show migration options…');
			button.onClick(() => plugin.openMigrationModal(onPermanentMigrationFinished));
		});

	return wrapperEl;
}

function insertTldrawSvgMigrateSection(containerEl: HTMLElement, plugin: InkPlugin) {
	new Setting(containerEl)
		.setClass('ddc_ink_setting')
		.setName('Developer: Migrate tldraw SVG to ink-canvas')
		.setDesc(
			'Bulk-convert v2 SVG files still on <tldraw> metadata (referenced by embeds) to ink-canvas in place. Drawing embed viewBox is refit to stroke bounds.',
		)
		.addButton((button) => {
			// Keep "SVG" acronym casing.
			button.setButtonText('Migrate tldraw SVGs…');
			button.onClick(() => plugin.openTldrawSvgMigrationModal());
		});
}

function insertPluginDevelopmentSection(containerEl: HTMLElement) {
	const wrapperEl = containerEl.createDiv('ddc_ink_section');

	const sectionEl = wrapperEl.createDiv('ddc_ink_controls-section');

	new Setting(sectionEl)
		.setClass('ddc_ink_controls-header')
		.setName('Plugin development')
		.setDesc('For information on this plugin\'s development, visit the links below.');

	const contentEl = createCollapsibleSectionContent(sectionEl);

	const tipsGridEl = contentEl.createDiv('ddc_ink_tips-grid');
	const addLinkRow = (parent: HTMLElement, href: string, label: string, description: string) => {
		const labelEl = parent.createDiv('ddc_ink_tips-label');
		const a = labelEl.createEl('a', { href, text: label });
		a.setAttribute('target', '_blank');
		a.setAttribute('rel', 'noopener');
		parent.createDiv('ddc_ink_tips-desc').setText(description);
	};
	addLinkRow(tipsGridEl, 'https://github.com/daledesilva/obsidian_ink/releases', 'Latest Changes', 'Version history, release notes, and download links for each Ink release.');
	addLinkRow(tipsGridEl, 'https://github.com/daledesilva/obsidian_ink', 'Roadmap', 'Main repository with source code, roadmap, and project information.');
	addLinkRow(tipsGridEl, 'https://youtu.be/plrnx7J_Avc', 'View feature demos', 'Short videos demonstrating Ink\'s features.');
	addLinkRow(tipsGridEl, 'https://github.com/daledesilva/obsidian_ink/issues', 'Request feature / Report bug', 'Submit feature requests, report bugs, or join the discussion.');
}

function insertHighLevelSettings(
	containerEl: HTMLElement,
	plugin: InkPlugin,
	onToggleWriting: (show: boolean) => void,
	onToggleDrawing: (show: boolean) => void,
	onFingerDrawingToggleReady?: (toggle: ToggleComponent) => void,
	onHighContrastUserInterfaceReady?: (toggle: ToggleComponent) => void,
) {

	new Setting(containerEl)
		.setClass('ddc_ink_setting')
		.setName('Enable writing')
		// .setDesc('If disabled, you will still be able to view previously created writing embeds.')
		.setDesc('If disabled, you will not be able to add new writing embeds and those already embedded will appear as raw code. Existing writing files will be hidden in Obsidian but still exist on disk. Changing this setting will require a restart of Obsidian to take effect.')
		.addToggle((toggle) => {
			toggle.setValue(plugin.settings.writingEnabled);
			toggle.onChange(async (value) => {
				plugin.settings.writingEnabled = value;
				await plugin.saveSettings();
				onToggleWriting(value);
			});
		});

	new Setting(containerEl)
		.setClass('ddc_ink_setting')
		.setName('Enable drawing')
		// .setDesc('If disabled, you will still be able to view previously created drawing embeds.')
		.setDesc('If disabled, you will not be able to add new drawing embeds and those already embedded will appear as raw code. Existing drawing files will be hidden in Obsidian but still exist on disk. Changing this setting will require a restart of Obsidian to take effect.')
		.addToggle((toggle) => {
			toggle.setValue(plugin.settings.drawingEnabled);
			toggle.onChange(async (value) => {
				plugin.settings.drawingEnabled = value;
				await plugin.saveSettings();
				onToggleDrawing(value);
			});
		});

	new Setting(containerEl)
		.setClass('ddc_ink_setting')
		.setName('Enable finger drawing')
		.setDesc('Shows a toolbar toggle while editing so you can draw with your finger on touch devices. When off, fingers scroll the note as usual.')
		.addToggle((toggle) => {
			toggle.setValue(getFingerDrawingEnabled());
			onFingerDrawingToggleReady?.(toggle);
			toggle.onChange((value: boolean) => {
				setFingerDrawingEnabled(value);
			});
		});

	new TwoWayToggleSetting<DominantHand>(containerEl)
		.setName('Dominant hand')
		.setDesc('Which side undo/redo and extend controls appear on while editing.')
		.setOptionPair('left', 'Left', 'right', 'Right')
		.setValue(plugin.settings.dominantHand)
		.onChange(async (value) => {
			plugin.settings.dominantHand = value;
			setDominantHand(value);
			await plugin.saveSettings();
		});

	new Setting(containerEl)
		.setClass('ddc_ink_setting')
		.setName('High contrast user interface')
		.setDesc('Uses high-contrast borders and controls across Ink embeds and editors — suited to e-ink and grayscale displays.')
		.addToggle((toggle) => {
			toggle.setValue(getHighContrastUserInterface());
			onHighContrastUserInterfaceReady?.(toggle);
			toggle.onChange((value: boolean) => {
				setHighContrastUserInterface(value);
				applyHighContrastUserInterfaceBodyClass();
			});
		});

}

function insertExperimentalChangesSection(
	containerEl: HTMLElement,
	plugin: InkPlugin,
	onBooxToggleReady?: (toggle: ToggleComponent) => void,
	onStylusSideButtonTemporaryEraseReady?: (toggle: ToggleComponent) => void,
) {
	// Expand/collapse header only — same pattern as "This plugin is in beta". Inner toggles
	// persist independently; do not use ToggleAccordionSetting (header toggle looked like a master switch).
	const wrapperEl = containerEl.createDiv('ddc_ink_section-wrapper');
	const controlsEl = wrapperEl.createDiv('ddc_ink_controls-section');

	const headerSetting = new Setting(controlsEl)
		.setClass('ddc_ink_controls-header')
		.setClass('ddc_ink_controls-header--clickable')
		.setName('Experimental changes')
		.setDesc('Features under active testing. They may not work on all devices and might be removed or changed in the next release. Expand for details.');

	const arrowEl = headerSetting.settingEl.createSpan('ddc_ink_collapse-arrow');
	arrowEl.setText('›');

	headerSetting.settingEl.addEventListener('click', () => {
		const expanded = wrapperEl.classList.toggle('ddc_ink_expanded');
		arrowEl.classList.toggle('ddc_ink_expanded', expanded);
	});

	const contentEl = createCollapsibleSectionContent(controlsEl);

	new Setting(contentEl)
		.setClass('ddc_ink_setting')
		// Keep "Boox" as the product name.
		.setName('Enable Boox companion app')
		.setDesc('Connects to the Boox companion app for passing through smoother pen strokes on supported tablets.')
		.addToggle((toggle) => {
			toggle.setValue(getBooxConnectionEnabled());
			onBooxToggleReady?.(toggle);
			toggle.onChange((value: boolean) => {
				// Do not enable highContrastUserInterface here — Boox and high-contrast chrome are independent.
				setBooxConnectionEnabled(value);
				plugin.booxConnection.onSettingsChanged();
			});
		});

	new Setting(contentEl)
		.setClass('ddc_ink_setting')
		.setName('Side button temporary eraser')
		.setDesc('While held, the pen barrel button (button 2) erases instead of panning. May conflict with right-click pan on some setups.')
		.addToggle((toggle) => {
			toggle.setValue(getStylusSideButtonTemporaryEraseEnabled());
			onStylusSideButtonTemporaryEraseReady?.(toggle);
			toggle.onChange((value: boolean) => {
				setStylusSideButtonTemporaryEraseEnabled(value);
			});
		});
}

function insertFileOrganisationSection(containerEl: HTMLElement, plugin: InkPlugin) {

	// Obsidian silently refuses folder names that start with a dot, so an unsanitised `.ink/Writing`
	// saved fine but produced no folder and no ink file (#64). Repair the path, write it back into
	// the input, and tell the user when the stored value differs from what they typed.
	const applyFolderValue = async (
		enteredValue: string,
		fallbackValue: string,
		inputEl: HTMLInputElement | null,
	): Promise<string> => {
		const rawValue = enteredValue || fallbackValue;
		const sanitised = sanitiseInkSubfolderPath(rawValue);
		if (inputEl) inputEl.value = sanitised.path;

		const explanation = describeInkSubfolderPathChange(sanitised);
		if (explanation) new Notice(explanation);

		return sanitised.path;
	}

	const saveWritingFolder = async (enteredValue: string, inputEl: HTMLInputElement | null) => {
		plugin.settings.writingSubfolder = await applyFolderValue(
			enteredValue,
			DEFAULT_SETTINGS.writingSubfolder,
			inputEl,
		);
		await plugin.saveSettings();
	}

	const saveDrawingFolder = async (enteredValue: string, inputEl: HTMLInputElement | null) => {
		plugin.settings.drawingSubfolder = await applyFolderValue(
			enteredValue,
			DEFAULT_SETTINGS.drawingSubfolder,
			inputEl,
		);
		await plugin.saveSettings();
	}

	new ToggleAccordionSetting(containerEl)
		.setName('Customise file organisation')
		.setExpanded(plugin.settings.customAttachmentFolders)
		.onToggle( async (value: boolean) => {
			plugin.settings.customAttachmentFolders = value;
			await plugin.saveSettings();
		})
		.setContent((container) => {
			// TODO: This should be abstracted as a dom component
			let obsidianBtn: ButtonComponent, rootBtn: ButtonComponent, noteBtn: ButtonComponent;

			const setActiveLocationButton = (active: 'obsidian' | 'root' | 'note') => {
				obsidianBtn.removeCta(); obsidianBtn.setDisabled(false);
				rootBtn.removeCta();    rootBtn.setDisabled(false);
				noteBtn.removeCta();    noteBtn.setDisabled(false);
				const activeBtn = active === 'obsidian' ? obsidianBtn : active === 'root' ? rootBtn : noteBtn;
				activeBtn.setCta(); activeBtn.setDisabled(true);
			};

			new Setting(container)
				.setClass('ddc_ink_button-set')
				// Keep "Ink" as the product name.
				.setName(`Where should Ink files be saved when created in a note?`)
				// .setDesc(`The writing and drawing files will be saved into same location as other Obsidian attachments rather than the vault's root folder. The files will still be organised into the subfolders you specify below. You can change the default Obsidian attachment path in in the Files and links tab.`)
				.addButton( (button) => {
					obsidianBtn = button;
					button.setButtonText('Obsidian attachment folder')
					button.setClass('ddc_ink_left-most')
					if(plugin.settings.noteAttachmentFolderLocation === 'obsidian') {
						button.setCta()
						button.setDisabled(true)
					}
					button.onClick( async (e) => {
						plugin.settings.noteAttachmentFolderLocation = 'obsidian';
						await plugin.saveSettings();
						setActiveLocationButton('obsidian');
					})
				})
				.addButton( (button) => {
					rootBtn = button;
					button.setButtonText('Vault root')
					button.setClass('ddc_ink_middle')
					if(plugin.settings.noteAttachmentFolderLocation === 'root') {
						button.setCta()
						button.setDisabled(true)
					}
					button.onClick( async (e) => {
						plugin.settings.noteAttachmentFolderLocation = 'root';
						await plugin.saveSettings();
						setActiveLocationButton('root');
					})
				})
				.addButton( (button) => {
					noteBtn = button;
					button.setButtonText('Next to the note')
					button.setClass('ddc_ink_right-most')
					if(plugin.settings.noteAttachmentFolderLocation === 'note') {
						button.setCta()
						button.setDisabled(true)
					}
					button.onClick( async (e) => {
						plugin.settings.noteAttachmentFolderLocation = 'note';
						await plugin.saveSettings();
						setActiveLocationButton('note');
					})
				})
			// TODO: This should be abstracted as a dom component
			// new Setting(container)
			// 	.setClass('ddc_ink_button-set')
			// 	.setName(`Where should Ink files be saved when created independantly?`)
			// 	// .setDesc(`The writing and drawing files will be saved into same location as other Obsidian attachments rather than the vault's root folder. The files will still be organised into the subfolders you specify below. You can change the default Obsidian attachment path in in the Files and links tab.`)
			// 	.addButton( (button) => {
			// 		button.setButtonText('Obsidian attachment folder')
			// 		button.setClass('ddc_ink_left-most')
			// 		if(plugin.settings.notelessAttachmentFolderLocation === 'obsidian') {
			// 			button.setCta()
			// 			button.setDisabled(true)
			// 		}
			// 		button.onClick( async (e) => {
			// 			plugin.settings.notelessAttachmentFolderLocation = 'obsidian';
			// 			await plugin.saveSettings();
			// 			refresh();
			// 		})
			// 	})
			// 	.addButton( (button) => {
			// 		button.setButtonText('Vault root')
			// 		button.setClass('ddc_ink_middle')
			// 		if(plugin.settings.notelessAttachmentFolderLocation === 'root') {
			// 			button.setCta()
			// 			button.setDisabled(true)
			// 		}
			// 		button.onClick( async (e) => {
			// 			plugin.settings.notelessAttachmentFolderLocation = 'root';
			// 			await plugin.saveSettings();
			// 			refresh();
			// 		})
			// 	})

			let inputSettingEl = new Setting(container)
				.setClass('ddc_ink_setting')
				.setName('Writing files subfolder')
				.addText((textItem) => {
					textItem.setValue(plugin.settings.writingSubfolder.toString());
					textItem.setPlaceholder(DEFAULT_SETTINGS.writingSubfolder.toString());
					textItem.inputEl.addEventListener('blur', (_ev: FocusEvent) => {
						void saveWritingFolder(textItem.getValue(), textItem.inputEl);
					})
					textItem.inputEl.addEventListener('keypress', (ev: KeyboardEvent) => {
						if(ev.key === 'Enter') void saveWritingFolder(textItem.getValue(), textItem.inputEl);
					})
				});
			inputSettingEl.settingEl.classList.add('ddc_ink_input-medium');

			inputSettingEl = new Setting(container)
				.setClass('ddc_ink_setting')
				.setName('Drawing files subfolder')
				.addText((textItem) => {
					textItem.setValue(plugin.settings.drawingSubfolder.toString());
					textItem.setPlaceholder(DEFAULT_SETTINGS.drawingSubfolder.toString());
					textItem.inputEl.addEventListener('blur', (_ev: FocusEvent) => {
						void saveDrawingFolder(textItem.getValue(), textItem.inputEl);
					})
					textItem.inputEl.addEventListener('keypress', (ev: KeyboardEvent) => {
						if(ev.key === 'Enter') void saveDrawingFolder(textItem.getValue(), textItem.inputEl);
					})
				});
			inputSettingEl.settingEl.classList.add('ddc_ink_input-medium');
		})


}

function strokeInputTreatAsSettingDesc(editorKind: StrokeInputEditorKind): DocumentFragment {
	const last = getLastDetectedStrokeInput();
	const detectedLabel = last === 'pen' ? 'Pen' : last === 'mouse' ? 'Mouse' : 'None';

	const frag = createFragment();

	const intro = createEl('p');
	intro.textContent =
		'Automatically detect pen or mouse from pressure (auto), use pen pressure and faithful smoothing (pen), or simulated pressure with higher smoothing (mouse).';
	frag.appendChild(intro);

	const detectedParagraph = createEl('p');
	detectedParagraph.classList.add('ddc_ink_stroke-input-detected-paragraph');

	const detectedLine = createEl('strong');
	detectedLine.append('Last detected input: ');
	const detectedValue = createSpan();
	detectedValue.className = 'ddc_ink_stroke-input-detected-value';
	detectedValue.textContent = detectedLabel;
	detectedLine.appendChild(detectedValue);
	detectedParagraph.appendChild(detectedLine);

	detectedParagraph.appendChild(createEl('br'));
	detectedParagraph.append('If detection is incorrect, choose Pen or Mouse manually.');

	frag.appendChild(detectedParagraph);
	return frag;
}

/** Auto-transcribe toggle copy; account requirement is shown only when not linked. */
function autoTranscribeOnCloseSettingDesc(fileType: HandwritingTranscriptionFileType): DocumentFragment {
	const frag = createFragment();

	const intro = createEl('p');
	if (fileType === 'inkDrawing') {
		// A drawing job describes the picture and transcribes writing inside it, so the toggle does not say "transcribe" alone.
		intro.textContent =
			'When you lock a drawing embed or close a dedicated drawing view, queue it automatically. The AI describes what is in the drawing and transcribes any writing in it. Describe/transcribe in the drawing\'s menu always stays available.';
	} else {
		intro.textContent =
			'When you lock a writing embed or close a dedicated writing view, queue the writing file to be transcribed automatically. Manual Transcribing in the ink file\'s menu always stays available.';
	}
	frag.appendChild(intro);

	if (!readAlmostUsefulSession()) {
		const accountParagraph = createEl('p');
		const accountLine = createEl('strong');
		if (fileType === 'inkDrawing') {
			accountLine.textContent = 'Describing and transcribing a drawing requires an Almost Useful account. Link your account above.';
		} else {
			accountLine.textContent = 'Transcription requires an Almost Useful account. Link your account above.';
		}
		accountParagraph.appendChild(accountLine);
		frag.appendChild(accountParagraph);
	}

	return frag;
}

function insertStrokeInputTreatAsSetting(
	contentEl: HTMLElement,
	editorKind: StrokeInputEditorKind,
): ThreeWayToggleSetting<StrokeInputTreatAs> {
	return new ThreeWayToggleSetting<StrokeInputTreatAs>(contentEl)
		.setName('Smoothing and pressure')
		.setDesc(strokeInputTreatAsSettingDesc(editorKind))
		.setOptions([
			{ value: 'auto', label: 'Auto' },
			{ value: 'pen', label: 'Pen' },
			{ value: 'mouse', label: 'Mouse' },
		])
		.setValue(getStrokeInputTreatAs(editorKind))
		.onChange((value) => {
			setStrokeInputTreatAs(editorKind, value);
		});
}

function insertDrawingSettings(
	containerEl: HTMLElement,
	plugin: InkPlugin,
	strokeInputToggles: ThreeWayToggleSetting<StrokeInputTreatAs>[],
): HTMLElement {
	const wrapperEl = containerEl.createDiv('ddc_ink_section-wrapper');
	const sectionEl = wrapperEl.createDiv('ddc_ink_controls-section');

	new Setting(sectionEl)
		.setClass('ddc_ink_controls-header')
		.setName('Drawing')
		.setDesc(`While editing a Markdown file, run the action 'insert new hand drawn section' to embed a drawing canvas.`);

	const contentEl = createCollapsibleSectionContent(sectionEl);

	strokeInputToggles.push(insertStrokeInputTreatAsSetting(contentEl, 'inkDrawing'));

	new Setting(contentEl)
		.setClass('ddc_ink_setting')
		.setName('Show grid in new drawings')
		.addToggle((toggle) => {
			toggle.setValue(plugin.settings.drawingGridEnabledByDefault);
			toggle.onChange(async (value: boolean) => {
				plugin.settings.drawingGridEnabledByDefault = value;
				await plugin.saveSettings();
			});
		});

	new Setting(contentEl)
		.setClass('ddc_ink_setting')
		.setName('Show frame around drawing when not editing')

		.addToggle((toggle) => {
			toggle.setValue(plugin.settings.drawingFrameWhenLocked);
			toggle.onChange( async (value: boolean) => {
				plugin.settings.drawingFrameWhenLocked = value;
				await plugin.saveSettings();
			})
		});

	new Setting(contentEl)
		.setClass('ddc_ink_setting')
		.setName('Show background when not editing')

		.addToggle((toggle) => {
			toggle.setValue(plugin.settings.drawingBackgroundWhenLocked);
			toggle.onChange( async (value: boolean) => {
				plugin.settings.drawingBackgroundWhenLocked = value;
				await plugin.saveSettings();
			})
		});

	let setDrawingThresholdVisible = (_visible: boolean) => {};

	new Setting(contentEl)
		.setClass('ddc_ink_setting')
		.setName('Automatically describe/transcribe drawings')
		.setDesc(autoTranscribeOnCloseSettingDesc('inkDrawing'))
		.addToggle((toggle) => {
			toggle.setValue(plugin.settings.drawingAutoTranscribeOnClose);
			toggle.onChange(async (value: boolean) => {
				plugin.settings.drawingAutoTranscribeOnClose = value;
				await plugin.saveSettings();
				if (!value) {
					dropWaitingAutoTranscriptionJobsForFileType('inkDrawing');
				}
				setDrawingThresholdVisible(value);
			});
		});

	setDrawingThresholdVisible = insertAutoTranscribeChangeThresholdSetting(
		contentEl,
		plugin,
		'inkDrawing',
		plugin.settings.drawingAutoTranscribeOnClose,
	);

	return wrapperEl;
}

function insertWritingSettings(
	containerEl: HTMLElement,
	plugin: InkPlugin,
	strokeInputToggles: ThreeWayToggleSetting<StrokeInputTreatAs>[],
): HTMLElement {

	const saveWritingBufferLines = async (enteredValue: string) => {
		const parsed = parseInt(enteredValue);
		const value = (!isNaN(parsed) && parsed >= 0) ? parsed : DEFAULT_SETTINGS.writingBufferLines;
		plugin.settings.writingBufferLines = value;
		await plugin.saveSettings();
	}

	let lineHeightSliderComponent: SliderComponent;
	let lineHeightTextComponent: TextComponent;

	const applyWritingLineHeight = async (value: number) => {
		const clampedValue = Math.max(50, Math.min(400, value));
		plugin.settings.writingLineHeight = clampedValue;
		await plugin.saveSettings();
		lineHeightSliderComponent.setValue(clampedValue);
		lineHeightTextComponent.setValue(clampedValue.toString());
	}

	const wrapperEl = containerEl.createDiv('ddc_ink_section-wrapper');
	const sectionEl = wrapperEl.createDiv('ddc_ink_controls-section');

	new Setting(sectionEl)
		.setClass('ddc_ink_controls-header')
		.setName('Writing')
		// Keep command-name casing as shown in the command palette.
		.setDesc(`While editing a Markdown file, run the action 'new handwriting section' to embed a section for writing with a pen.`);

	const contentEl = createCollapsibleSectionContent(sectionEl);

	strokeInputToggles.push(insertStrokeInputTreatAsSetting(contentEl, 'inkWriting'));

	new Setting(contentEl)
		.setClass('ddc_ink_setting')
		.setName('Show ruled lines when not editing')

		.addToggle((toggle) => {
			toggle.setValue(plugin.settings.writingLinesWhenLocked);
			toggle.onChange( async (value: boolean) => {
				plugin.settings.writingLinesWhenLocked = value;
				await plugin.saveSettings();
			})
		});

	new Setting(contentEl)
		.setClass('ddc_ink_setting')
		.setName('Show background when not editing')

		.addToggle((toggle) => {
			toggle.setValue(plugin.settings.writingBackgroundWhenLocked);
			toggle.onChange( async (value: boolean) => {
				plugin.settings.writingBackgroundWhenLocked = value;
				await plugin.saveSettings();
			})
		});
	
	new Setting(contentEl)
		.setClass('ddc_ink_setting')
		.setName('Line height')
		.setDesc(`Height in pixels of each ruled line. Only affects new writing embeds.`)

		.addSlider((slider) => {
			lineHeightSliderComponent = slider;
			const currentValue = plugin.settings.writingLineHeight ?? DEFAULT_SETTINGS.writingLineHeight;
			slider
				.setLimits(50, 400, 10)
				.setValue(currentValue);
			// 'input' fires continuously while dragging — update the text field in real time
			slider.sliderEl.addEventListener('input', () => {
				lineHeightTextComponent.setValue(slider.getValue().toString());
			});
			// 'onChange' uses the native 'change' event — fires on release, persists the value
			slider.onChange(async (value: number) => {
				await applyWritingLineHeight(value);
			});
		})
		.addText((textItem) => {
			lineHeightTextComponent = textItem;
			const currentValue = plugin.settings.writingLineHeight ?? DEFAULT_SETTINGS.writingLineHeight;
			textItem.setValue(currentValue.toString());
			textItem.inputEl.classList.add('ddc_ink_line-height-input');
			textItem.inputEl.addEventListener('blur', () => {
				const parsed = parseInt(textItem.getValue());
				const valueToApply = !isNaN(parsed) ? parsed : DEFAULT_SETTINGS.writingLineHeight;
				void applyWritingLineHeight(valueToApply);
			});
			textItem.inputEl.addEventListener('keypress', (ev: KeyboardEvent) => {
				if (ev.key === 'Enter') {
					const parsed = parseInt(textItem.getValue());
					const valueToApply = !isNaN(parsed) ? parsed : DEFAULT_SETTINGS.writingLineHeight;
					void applyWritingLineHeight(valueToApply);
				}
			});
		});

	new Setting(contentEl)
		.setClass('ddc_ink_setting')
		.setName('Buffer lines when editing')
		.setDesc(`Number of empty lines shown below your writing while editing. Writing reaches the last line before the embed extends in height.`)

		.addText((textItem) => {
			textItem.setValue(plugin.settings.writingBufferLines.toString());
			textItem.setPlaceholder(DEFAULT_SETTINGS.writingBufferLines.toString());
			textItem.inputEl.addEventListener('blur', () => {
				void saveWritingBufferLines(textItem.getValue());
			});
			textItem.inputEl.addEventListener('keypress', (ev: KeyboardEvent) => {
				if (ev.key === 'Enter') void saveWritingBufferLines(textItem.getValue());
			});
		});

	let setWritingThresholdVisible = (_visible: boolean) => {};

	new Setting(contentEl)
		.setClass('ddc_ink_setting')
		.setName('Automatically transcribe writing')
		.setDesc(autoTranscribeOnCloseSettingDesc('inkWriting'))
		.addToggle((toggle) => {
			toggle.setValue(plugin.settings.writingAutoTranscribeOnClose);
			toggle.onChange(async (value: boolean) => {
				plugin.settings.writingAutoTranscribeOnClose = value;
				await plugin.saveSettings();
				if (!value) {
					dropWaitingAutoTranscriptionJobsForFileType('inkWriting');
				}
				setWritingThresholdVisible(value);
			});
		});

	setWritingThresholdVisible = insertAutoTranscribeChangeThresholdSetting(
		contentEl,
		plugin,
		'inkWriting',
		plugin.settings.writingAutoTranscribeOnClose,
	);

	insertWritingLimitations(contentEl);
	return wrapperEl;
}

function insertWritingLimitations(containerEl: HTMLElement) {
	// const sectionEl = containerEl.createDiv('ddc_ink_section ddc_ink_current-limitations-section');
	// const accordion = sectionEl.createEl('details');
	// accordion.createEl('summary', { text: `Notable writing limitations (Expand for details)` });
	// accordion.createEl('p', { text: `Only the last 300 strokes will be visible while writing (Others will dissapear). This is because the plugin currently experiences lag while displaying long amounts of writing that degrades pen fluidity.` });
	// accordion.createEl('p', { text: `All your writing is still saved, however, and will appear in full whenever the embed is locked.` });
}

function insertPrereleaseWarning(containerEl: HTMLElement, plugin: InkPlugin) {
	const wrapperEl = containerEl.createDiv('ddc_ink_section-wrapper');
	const controlsEl = wrapperEl.createDiv('ddc_ink_controls-section');

	const headerSetting = new Setting(controlsEl)
		.setClass('ddc_ink_controls-header')
		.setClass('ddc_ink_controls-header--clickable')
		.setName('This plugin is in beta')
		.setDesc('Always back up your files. Expand for details.');

	const arrowEl = headerSetting.settingEl.createSpan('ddc_ink_collapse-arrow');
	arrowEl.setText('›');

	headerSetting.settingEl.addEventListener('click', () => {
		const expanded = wrapperEl.classList.toggle('ddc_ink_expanded');
		arrowEl.classList.toggle('ddc_ink_expanded', expanded);
	});

	const contentEl = createCollapsibleSectionContent(controlsEl);
	contentEl.createEl('p', { text: `Beta means the plugin is still evolving. Changes to embed formats and file-handling features, even when thoroughly tested, may occasionally introduce issues that affect your vault. Always keep backups of your data.` });

	new Setting(contentEl)
		.setClass('ddc_ink_setting')
		.setName('Enable debug logging')
		.setDesc('When enabled, debug information is written to an ink-debug.md file in your vault root. This includes writing and drawing activity, so do not enable this unless you are actively troubleshooting a bug to provide logs for a bug report. Disable it again once you\'re done.')
		.addToggle((toggle) => {
			toggle.setValue(plugin.settings.debugLoggingEnabled);
			toggle.onChange(async (value: boolean) => {
				plugin.settings.debugLoggingEnabled = value;
				await plugin.saveSettings();
			});
		});
}

/**
 * Per-type occupancy-change threshold slider (0–95%). Hidden when auto-transcribe on close is off.
 */
function insertAutoTranscribeChangeThresholdSetting(
	containerEl: HTMLElement,
	plugin: InkPlugin,
	fileType: HandwritingTranscriptionFileType,
	isAutoEnabled: boolean,
): (visible: boolean) => void {
	const settingsKey = fileType === 'inkWriting'
		? 'writingAutoTranscribeChangeThresholdPercent'
		: 'drawingAutoTranscribeChangeThresholdPercent';

	let percentTextComponent: TextComponent;
	let thresholdName = 'Re-transcribe when ink file changes significantly';
	let thresholdDesc = '0% always transcribes on close or sync; 95% only when ink is almost entirely different. Manual triggered  transcriptions ignore this.';
	if (fileType === 'inkDrawing') {
		thresholdName = 'Re-describe/transcribe when the drawing changes significantly';
		thresholdDesc = '0% always describes the drawing and transcribes writing in it on close or sync; 95% only when the drawing is almost entirely different. Describe/transcribe from the menu ignores this.';
	}
	const thresholdSetting = new Setting(containerEl)
		.setClass('ddc_ink_setting')
		.setName(thresholdName)
		.setDesc(thresholdDesc)
		.addSlider((slider) => {
			const currentValue = clampAutoTranscribeChangeThresholdPercent(plugin.settings[settingsKey]);
			slider
				.setLimits(0, AUTO_TRANSCRIBE_CHANGE_THRESHOLD_MAX_PERCENT, 1)
				.setValue(currentValue);
			slider.sliderEl.addEventListener('input', () => {
				percentTextComponent.setValue(`${slider.getValue()}%`);
			});
			slider.onChange(async (value: number) => {
				const clampedValue = clampAutoTranscribeChangeThresholdPercent(value);
				plugin.settings[settingsKey] = clampedValue;
				percentTextComponent.setValue(`${clampedValue}%`);
				await plugin.saveSettings();
			});
		})
		.addText((textItem) => {
			percentTextComponent = textItem;
			const currentValue = clampAutoTranscribeChangeThresholdPercent(plugin.settings[settingsKey]);
			textItem.setValue(`${currentValue}%`);
			textItem.inputEl.classList.add('ddc_ink_line-height-input');
			textItem.setDisabled(true);
		});

	const setVisible = (visible: boolean) => {
		thresholdSetting.settingEl.style.display = visible ? '' : 'none';
	};
	setVisible(isAutoEnabled);
	return setVisible;
}
