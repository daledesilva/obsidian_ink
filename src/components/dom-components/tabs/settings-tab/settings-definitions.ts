import { ButtonComponent, Notice, Setting, SliderComponent, TextComponent } from 'obsidian';
import type InkPlugin from 'src/main';
import { DEFAULT_SETTINGS } from 'src/types/plugin-settings';
import { ConfirmationModal } from 'src/components/dom-components/modals/confirmation-modal/confirmation-modal';
import { TwoWayToggleSetting } from 'src/components/dom-components/two-way-toggle-setting/two-way-toggle-setting';
import { ThreeWayToggleSetting } from 'src/components/dom-components/three-way-toggle-setting/three-way-toggle-setting';
import { createSupportButtonSet } from 'src/components/dom-components/support-button-set';
import { setDominantHand } from 'src/stores/dominant-hand-store';
import type { DominantHand } from 'src/types/plugin-settings_0_5_0';
import type { StrokeInputEditorKind, StrokeInputTreatAs } from 'src/logic/device-settings/device-settings-types';
import {
	getBooxConnectionEnabled,
	getFingerDrawingEnabled,
	getHighContrastUserInterface,
	getStrokeInputTreatAs,
	getStylusSideButtonTemporaryEraseEnabled,
	setBooxConnectionEnabled,
	setFingerDrawingEnabled,
	setHighContrastUserInterface,
	setStrokeInputTreatAs,
	setStylusSideButtonTemporaryEraseEnabled,
} from 'src/logic/device-settings/device-settings';
import { applyHighContrastUserInterfaceBodyClass } from 'src/logic/device-settings/high-contrast-user-interface-body-class';
import { dropWaitingAutoTranscriptionJobsForFileType } from 'src/logic/handwriting-transcription-queue';
import { beginTranscriptionBatchFromSettings } from 'src/logic/transcription-batch-settings-entry';
import { describeInkSubfolderPathChange, sanitiseInkSubfolderPath } from 'src/logic/utils/ink-subfolder-path';
import {
	AUTO_TRANSCRIBE_CHANGE_THRESHOLD_MAX_PERCENT,
	clampAutoTranscribeChangeThresholdPercent,
} from 'src/logic/stroke-bbox-cells';
import type { HandwritingTranscriptionFileType } from 'src/logic/handwriting-transcription-queue-store';
import { isInkDevelopmentBuild } from 'src/logic/utils/ink-build-mode';
import { insertAlmostUsefulAccountSection } from './almostuseful-account-section';
import type { SettingDefinition } from './obsidian-settings-api';

/////////
/////////

export interface InkSettingsDefinitionCallbacks {
	ensureTabReady: (settingEl: HTMLElement) => void;
	refreshTab: () => void;
	insertGettingStartedCard: (containerEl: HTMLElement) => void;
	insertMigrateCard: (containerEl: HTMLElement) => void;
	insertPluginDevelopmentCard: (containerEl: HTMLElement) => void;
	buildStrokeInputDesc: (editorKind: StrokeInputEditorKind) => DocumentFragment;
	buildAutoTranscribeDesc: (fileType: HandwritingTranscriptionFileType) => DocumentFragment;
}

/**
 * Declarative setting definitions for Obsidian 1.13+ global Settings Search.
 * Keeps Ink's custom controls and card styling while exposing every real option
 * as an individually searchable entry. Cheap to call — no file I/O or network.
 */
export function buildInkSettingDefinitions(
	plugin: InkPlugin,
	callbacks: InkSettingsDefinitionCallbacks,
): SettingDefinition[] {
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
	};

	const renderCustomCardSlot = (
		setting: Setting,
		mountCard: (slotEl: HTMLElement) => void,
	): void => {
		callbacks.ensureTabReady(setting.settingEl);
		setting.settingEl.empty();
		setting.settingEl.classList.add('ddc_ink_custom-card-slot');
		mountCard(setting.settingEl);
	};

	const renderStrokeInputRow = (
		setting: Setting,
		editorKind: StrokeInputEditorKind,
	): void => {
		callbacks.ensureTabReady(setting.settingEl);
		setting.setDesc(callbacks.buildStrokeInputDesc(editorKind));
		new ThreeWayToggleSetting<StrokeInputTreatAs>(setting.settingEl, setting)
			.setOptions([
				{ value: 'auto', label: 'Auto' },
				{ value: 'pen', label: 'Pen' },
				{ value: 'mouse', label: 'Mouse' },
			])
			.setValue(getStrokeInputTreatAs(editorKind))
			.onChange((value) => {
				setStrokeInputTreatAs(editorKind, value);
			});
	};

	const renderChangeThresholdRow = (
		setting: Setting,
		fileType: HandwritingTranscriptionFileType,
	): void => {
		callbacks.ensureTabReady(setting.settingEl);
		const settingsKey = fileType === 'inkWriting'
			? 'writingAutoTranscribeChangeThresholdPercent'
			: 'drawingAutoTranscribeChangeThresholdPercent';
		let percentTextComponent: TextComponent;
		setting
			.setClass('ddc_ink_setting')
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
	};

	return [
		{
			id: 'ink-intro',
			name: 'Ink overview',
			desc: 'Hand write or draw directly between paragraphs in your notes.',
			cls: 'ddc_ink_custom-card-slot ddc_ink_intro-slot',
			render: (setting) => {
				renderCustomCardSlot(setting, (slotEl) => {
					slotEl.createEl('p', {
						cls: 'ddc_ink_settings-tagline',
						text: 'Hand write or draw directly between paragraphs in your notes.',
					});
					slotEl.createEl('hr');
				});
			},
		},
		{
			id: 'almostuseful-account',
			name: 'Almost Useful account',
			desc: 'Link your Almost Useful account for handwriting transcription, credit usage, and batch transcription.',
			aliases: ['account', 'transcription', 'credits', 'ai', 'login', 'sign in', 'almost useful'],
			cls: 'ddc_ink_custom-card-slot',
			render: (setting) => {
				renderCustomCardSlot(setting, (slotEl) => {
					insertAlmostUsefulAccountSection(
						slotEl,
						plugin,
						() => callbacks.refreshTab(),
						(fileType) => {
							void beginTranscriptionBatchFromSettings(plugin, fileType);
						},
					);
				});
			},
		},
		{
			id: 'getting-started',
			name: 'Getting started',
			desc: 'Tips for using Ink, feature demos, Obsidian Sync guidance, recent changes, and welcome tips.',
			aliases: ['tips', 'welcome', 'recent changes', 'demos', 'sync', 'onboarding'],
			cls: 'ddc_ink_custom-card-slot',
			render: (setting) => {
				renderCustomCardSlot(setting, (slotEl) => {
					callbacks.insertGettingStartedCard(slotEl);
				});
			},
		},
		{
			id: 'migrate-legacy-ink',
			name: 'Migrate legacy Ink files',
			desc: 'Migrate legacy .writing/.drawing files and older Ink SVG files to the current format.',
			aliases: ['migration', 'legacy', 'svg', 'upgrade'],
			cls: 'ddc_ink_custom-card-slot',
			render: (setting) => {
				renderCustomCardSlot(setting, (slotEl) => {
					callbacks.insertMigrateCard(slotEl);
				});
			},
		},
		{
			type: 'group',
			heading: 'General',
			cls: 'ddc_ink_settings-flat-group',
			items: [
				{
					id: 'enable-writing',
					name: 'Enable writing',
					desc: 'If disabled, you will not be able to add new writing embeds and those already embedded will appear as raw code. Existing writing files will be hidden in Obsidian but still exist on disk. Changing this setting will require a restart of Obsidian to take effect.',
					aliases: ['handwriting', 'writing'],
					cls: 'ddc_ink_setting',
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						setting.addToggle((toggle) => {
							toggle.setValue(plugin.settings.writingEnabled);
							toggle.onChange(async (value) => {
								plugin.settings.writingEnabled = value;
								await plugin.saveSettings();
								callbacks.refreshTab();
							});
						});
					},
				},
				{
					id: 'enable-drawing',
					name: 'Enable drawing',
					desc: 'If disabled, you will not be able to add new drawing embeds and those already embedded will appear as raw code. Existing drawing files will be hidden in Obsidian but still exist on disk. Changing this setting will require a restart of Obsidian to take effect.',
					aliases: ['drawing', 'canvas', 'sketch'],
					cls: 'ddc_ink_setting',
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						setting.addToggle((toggle) => {
							toggle.setValue(plugin.settings.drawingEnabled);
							toggle.onChange(async (value) => {
								plugin.settings.drawingEnabled = value;
								await plugin.saveSettings();
								callbacks.refreshTab();
							});
						});
					},
				},
				{
					id: 'enable-finger-drawing',
					name: 'Enable finger drawing',
					desc: 'Shows a toolbar toggle while editing so you can draw with your finger on touch devices. When off, fingers scroll the note as usual.',
					aliases: ['touch', 'finger', 'ipad', 'tablet'],
					cls: 'ddc_ink_setting',
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						setting.addToggle((toggle) => {
							toggle.setValue(getFingerDrawingEnabled());
							toggle.onChange((value: boolean) => {
								setFingerDrawingEnabled(value);
							});
						});
					},
				},
				{
					id: 'dominant-hand',
					name: 'Dominant hand',
					desc: 'Which side undo/redo and extend controls appear on while editing.',
					aliases: ['left', 'right', 'handed', 'toolbar'],
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						new TwoWayToggleSetting<DominantHand>(setting.settingEl, setting)
							.setOptionPair('left', 'Left', 'right', 'Right')
							.setValue(plugin.settings.dominantHand)
							.onChange(async (value) => {
								plugin.settings.dominantHand = value;
								setDominantHand(value);
								await plugin.saveSettings();
							});
					},
				},
				{
					id: 'high-contrast-ui',
					name: 'High contrast user interface',
					desc: 'Uses high-contrast borders and controls across Ink embeds and editors — suited to e-ink and grayscale displays.',
					aliases: ['eink', 'e-ink', 'grayscale', 'contrast', 'boox'],
					cls: 'ddc_ink_setting',
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						setting.addToggle((toggle) => {
							toggle.setValue(getHighContrastUserInterface());
							toggle.onChange((value: boolean) => {
								setHighContrastUserInterface(value);
								applyHighContrastUserInterfaceBodyClass();
							});
						});
					},
				},
				{
					id: 'developer-tldraw-svg-migrate',
					name: 'Developer: Migrate tldraw SVG to ink-canvas',
					desc: 'Bulk-convert v2 SVG files still on <tldraw> metadata (referenced by embeds) to ink-canvas in place. Drawing embed viewBox is refit to stroke bounds.',
					visible: () => isInkDevelopmentBuild(),
					cls: 'ddc_ink_setting',
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						setting.addButton((button) => {
							button.setButtonText('Migrate tldraw SVGs…');
							button.onClick(() => plugin.openTldrawSvgMigrationModal());
						});
					},
				},
			],
		},
		{
			type: 'group',
			heading: 'Writing',
			cls: 'ddc_ink_settings-card-group',
			visible: () => plugin.settings.writingEnabled,
			items: [
				{
					id: 'writing-smoothing-and-pressure',
					name: 'Smoothing and pressure',
					desc: 'Automatically detect pen or mouse from pressure, or force pen or mouse smoothing for writing.',
					aliases: ['stylus', 'pen', 'mouse', 'pressure', 'smoothing', 'writing'],
					render: (setting) => renderStrokeInputRow(setting, 'inkWriting'),
				},
				{
					id: 'writing-ruled-lines-locked',
					name: 'Show ruled lines when not editing',
					aliases: ['writing', 'lines', 'ruled', 'locked'],
					cls: 'ddc_ink_setting',
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						setting.addToggle((toggle) => {
							toggle.setValue(plugin.settings.writingLinesWhenLocked);
							toggle.onChange(async (value: boolean) => {
								plugin.settings.writingLinesWhenLocked = value;
								await plugin.saveSettings();
							});
						});
					},
				},
				{
					id: 'writing-background-locked',
					name: 'Show background when not editing',
					aliases: ['writing', 'background', 'locked'],
					cls: 'ddc_ink_setting',
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						setting.addToggle((toggle) => {
							toggle.setValue(plugin.settings.writingBackgroundWhenLocked);
							toggle.onChange(async (value: boolean) => {
								plugin.settings.writingBackgroundWhenLocked = value;
								await plugin.saveSettings();
							});
						});
					},
				},
				{
					id: 'writing-line-height',
					name: 'Line height',
					desc: 'Height in pixels of each ruled line. Only affects new writing embeds.',
					aliases: ['writing', 'spacing', 'ruled', 'pixels'],
					cls: 'ddc_ink_setting',
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						let lineHeightSliderComponent: SliderComponent;
						let lineHeightTextComponent: TextComponent;
						const applyWritingLineHeight = async (value: number) => {
							const clampedValue = Math.max(50, Math.min(400, value));
							plugin.settings.writingLineHeight = clampedValue;
							await plugin.saveSettings();
							lineHeightSliderComponent.setValue(clampedValue);
							lineHeightTextComponent.setValue(clampedValue.toString());
						};
						setting
							.addSlider((slider) => {
								lineHeightSliderComponent = slider;
								const currentValue = plugin.settings.writingLineHeight ?? DEFAULT_SETTINGS.writingLineHeight;
								slider.setLimits(50, 400, 10).setValue(currentValue);
								slider.sliderEl.addEventListener('input', () => {
									lineHeightTextComponent.setValue(slider.getValue().toString());
								});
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
									const parsed = parseInt(textItem.getValue(), 10);
									const valueToApply = !isNaN(parsed) ? parsed : DEFAULT_SETTINGS.writingLineHeight;
									void applyWritingLineHeight(valueToApply);
								});
								textItem.inputEl.addEventListener('keypress', (ev: KeyboardEvent) => {
									if (ev.key === 'Enter') {
										const parsed = parseInt(textItem.getValue(), 10);
										const valueToApply = !isNaN(parsed) ? parsed : DEFAULT_SETTINGS.writingLineHeight;
										void applyWritingLineHeight(valueToApply);
									}
								});
							});
					},
				},
				{
					id: 'writing-buffer-lines',
					name: 'Buffer lines when editing',
					desc: 'Number of empty lines shown below your writing while editing. Writing reaches the last line before the embed extends in height.',
					aliases: ['writing', 'buffer', 'padding', 'empty lines'],
					cls: 'ddc_ink_setting',
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						const saveWritingBufferLines = async (enteredValue: string) => {
							const parsed = parseInt(enteredValue, 10);
							const value = (!isNaN(parsed) && parsed >= 0) ? parsed : DEFAULT_SETTINGS.writingBufferLines;
							plugin.settings.writingBufferLines = value;
							await plugin.saveSettings();
						};
						setting.addText((textItem) => {
							textItem.setValue(plugin.settings.writingBufferLines.toString());
							textItem.setPlaceholder(DEFAULT_SETTINGS.writingBufferLines.toString());
							textItem.inputEl.addEventListener('blur', () => {
								void saveWritingBufferLines(textItem.getValue());
							});
							textItem.inputEl.addEventListener('keypress', (ev: KeyboardEvent) => {
								if (ev.key === 'Enter') void saveWritingBufferLines(textItem.getValue());
							});
						});
					},
				},
				{
					id: 'writing-auto-transcribe',
					name: 'Automatically transcribe writing',
					desc: 'When you lock a writing embed or close a dedicated writing view, queue the writing file to be transcribed automatically.',
					aliases: ['transcription', 'ai', 'handwriting', 'ocr'],
					cls: 'ddc_ink_setting',
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						setting.setDesc(callbacks.buildAutoTranscribeDesc('inkWriting'));
						setting.addToggle((toggle) => {
							toggle.setValue(plugin.settings.writingAutoTranscribeOnClose);
							toggle.onChange(async (value: boolean) => {
								plugin.settings.writingAutoTranscribeOnClose = value;
								await plugin.saveSettings();
								if (!value) {
									dropWaitingAutoTranscriptionJobsForFileType('inkWriting');
								}
								callbacks.refreshTab();
							});
						});
					},
				},
				{
					id: 'writing-auto-transcribe-threshold',
					name: 'Re-transcribe when ink file changes significantly',
					desc: '0% always transcribes on close or sync; 95% only when ink is almost entirely different. Manual triggered transcriptions ignore this.',
					aliases: ['threshold', 'transcription', 're-transcribe'],
					visible: () => plugin.settings.writingAutoTranscribeOnClose,
					render: (setting) => renderChangeThresholdRow(setting, 'inkWriting'),
				},
			],
		},
		{
			type: 'group',
			heading: 'Drawing',
			cls: 'ddc_ink_settings-card-group',
			visible: () => plugin.settings.drawingEnabled,
			items: [
				{
					id: 'drawing-smoothing-and-pressure',
					name: 'Smoothing and pressure',
					desc: 'Automatically detect pen or mouse from pressure, or force pen or mouse smoothing for drawing.',
					aliases: ['stylus', 'pen', 'mouse', 'pressure', 'smoothing', 'drawing'],
					render: (setting) => renderStrokeInputRow(setting, 'inkDrawing'),
				},
				{
					id: 'drawing-show-grid',
					name: 'Show grid in new drawings',
					aliases: ['drawing', 'grid'],
					cls: 'ddc_ink_setting',
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						setting.addToggle((toggle) => {
							toggle.setValue(plugin.settings.drawingGridEnabledByDefault);
							toggle.onChange(async (value: boolean) => {
								plugin.settings.drawingGridEnabledByDefault = value;
								await plugin.saveSettings();
							});
						});
					},
				},
				{
					id: 'drawing-frame-locked',
					name: 'Show frame around drawing when not editing',
					aliases: ['drawing', 'frame', 'border', 'locked'],
					cls: 'ddc_ink_setting',
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						setting.addToggle((toggle) => {
							toggle.setValue(plugin.settings.drawingFrameWhenLocked);
							toggle.onChange(async (value: boolean) => {
								plugin.settings.drawingFrameWhenLocked = value;
								await plugin.saveSettings();
							});
						});
					},
				},
				{
					id: 'drawing-background-locked',
					name: 'Show background when not editing',
					aliases: ['drawing', 'background', 'locked'],
					cls: 'ddc_ink_setting',
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						setting.addToggle((toggle) => {
							toggle.setValue(plugin.settings.drawingBackgroundWhenLocked);
							toggle.onChange(async (value: boolean) => {
								plugin.settings.drawingBackgroundWhenLocked = value;
								await plugin.saveSettings();
							});
						});
					},
				},
				{
					id: 'drawing-auto-transcribe',
					name: 'Automatically describe/transcribe drawings',
					desc: 'When you lock a drawing embed or close a dedicated drawing view, queue it automatically so AI describes what is in the drawing and transcribes any writing in it.',
					aliases: ['transcription', 'describe', 'ai', 'drawing'],
					cls: 'ddc_ink_setting',
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						setting.setDesc(callbacks.buildAutoTranscribeDesc('inkDrawing'));
						setting.addToggle((toggle) => {
							toggle.setValue(plugin.settings.drawingAutoTranscribeOnClose);
							toggle.onChange(async (value: boolean) => {
								plugin.settings.drawingAutoTranscribeOnClose = value;
								await plugin.saveSettings();
								if (!value) {
									dropWaitingAutoTranscriptionJobsForFileType('inkDrawing');
								}
								callbacks.refreshTab();
							});
						});
					},
				},
				{
					id: 'drawing-auto-transcribe-threshold',
					name: 'Re-describe/transcribe when the drawing changes significantly',
					desc: '0% always describes the drawing and transcribes writing in it on close or sync; 95% only when the drawing is almost entirely different. Describe/transcribe from the menu ignores this.',
					aliases: ['threshold', 'transcription', 'describe'],
					visible: () => plugin.settings.drawingAutoTranscribeOnClose,
					render: (setting) => renderChangeThresholdRow(setting, 'inkDrawing'),
				},
			],
		},
		{
			type: 'group',
			heading: 'File organisation',
			cls: 'ddc_ink_settings-card-group',
			items: [
				{
					id: 'customise-file-organisation',
					name: 'Customise file organisation',
					desc: 'Choose where new Ink writing and drawing files are stored in your vault.',
					aliases: ['attachments', 'folder', 'subfolder', 'path', 'storage'],
					cls: 'ddc_ink_setting',
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						setting.addToggle((toggle) => {
							toggle.setValue(plugin.settings.customAttachmentFolders);
							toggle.onChange(async (value: boolean) => {
								plugin.settings.customAttachmentFolders = value;
								await plugin.saveSettings();
								callbacks.refreshTab();
							});
						});
					},
				},
				{
					id: 'note-attachment-folder-location',
					name: 'Where should Ink files be saved when created in a note?',
					aliases: ['attachments', 'folder', 'vault root', 'next to note'],
					visible: () => plugin.settings.customAttachmentFolders,
					cls: 'ddc_ink_button-set',
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						let obsidianBtn: ButtonComponent;
						let rootBtn: ButtonComponent;
						let noteBtn: ButtonComponent;
						const setActiveLocationButton = (active: 'obsidian' | 'root' | 'note') => {
							obsidianBtn.removeCta(); obsidianBtn.setDisabled(false);
							rootBtn.removeCta(); rootBtn.setDisabled(false);
							noteBtn.removeCta(); noteBtn.setDisabled(false);
							const activeBtn = active === 'obsidian' ? obsidianBtn : active === 'root' ? rootBtn : noteBtn;
							activeBtn.setCta(); activeBtn.setDisabled(true);
						};
						setting
							.addButton((button) => {
								obsidianBtn = button;
								button.setButtonText('Obsidian attachment folder');
								button.setClass('ddc_ink_left-most');
								if (plugin.settings.noteAttachmentFolderLocation === 'obsidian') {
									button.setCta();
									button.setDisabled(true);
								}
								button.onClick(async () => {
									plugin.settings.noteAttachmentFolderLocation = 'obsidian';
									await plugin.saveSettings();
									setActiveLocationButton('obsidian');
								});
							})
							.addButton((button) => {
								rootBtn = button;
								button.setButtonText('Vault root');
								button.setClass('ddc_ink_middle');
								if (plugin.settings.noteAttachmentFolderLocation === 'root') {
									button.setCta();
									button.setDisabled(true);
								}
								button.onClick(async () => {
									plugin.settings.noteAttachmentFolderLocation = 'root';
									await plugin.saveSettings();
									setActiveLocationButton('root');
								});
							})
							.addButton((button) => {
								noteBtn = button;
								button.setButtonText('Next to the note');
								button.setClass('ddc_ink_right-most');
								if (plugin.settings.noteAttachmentFolderLocation === 'note') {
									button.setCta();
									button.setDisabled(true);
								}
								button.onClick(async () => {
									plugin.settings.noteAttachmentFolderLocation = 'note';
									await plugin.saveSettings();
									setActiveLocationButton('note');
								});
							});
					},
				},
				{
					id: 'writing-subfolder',
					name: 'Writing files subfolder',
					aliases: ['folder', 'path', 'writing'],
					visible: () => plugin.settings.customAttachmentFolders,
					cls: 'ddc_ink_setting ddc_ink_input-medium',
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						const saveWritingFolder = async (enteredValue: string, inputEl: HTMLInputElement | null) => {
							plugin.settings.writingSubfolder = await applyFolderValue(
								enteredValue,
								DEFAULT_SETTINGS.writingSubfolder,
								inputEl,
							);
							await plugin.saveSettings();
						};
						setting.addText((textItem) => {
							textItem.setValue(plugin.settings.writingSubfolder.toString());
							textItem.setPlaceholder(DEFAULT_SETTINGS.writingSubfolder.toString());
							textItem.inputEl.addEventListener('blur', () => {
								void saveWritingFolder(textItem.getValue(), textItem.inputEl);
							});
							textItem.inputEl.addEventListener('keypress', (ev: KeyboardEvent) => {
								if (ev.key === 'Enter') void saveWritingFolder(textItem.getValue(), textItem.inputEl);
							});
						});
					},
				},
				{
					id: 'drawing-subfolder',
					name: 'Drawing files subfolder',
					aliases: ['folder', 'path', 'drawing'],
					visible: () => plugin.settings.customAttachmentFolders,
					cls: 'ddc_ink_setting ddc_ink_input-medium',
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						const saveDrawingFolder = async (enteredValue: string, inputEl: HTMLInputElement | null) => {
							plugin.settings.drawingSubfolder = await applyFolderValue(
								enteredValue,
								DEFAULT_SETTINGS.drawingSubfolder,
								inputEl,
							);
							await plugin.saveSettings();
						};
						setting.addText((textItem) => {
							textItem.setValue(plugin.settings.drawingSubfolder.toString());
							textItem.setPlaceholder(DEFAULT_SETTINGS.drawingSubfolder.toString());
							textItem.inputEl.addEventListener('blur', () => {
								void saveDrawingFolder(textItem.getValue(), textItem.inputEl);
							});
							textItem.inputEl.addEventListener('keypress', (ev: KeyboardEvent) => {
								if (ev.key === 'Enter') void saveDrawingFolder(textItem.getValue(), textItem.inputEl);
							});
						});
					},
				},
			],
		},
		{
			id: 'reset-settings',
			name: 'Reset settings',
			desc: 'Revert Ink plugin settings back to defaults.',
			aliases: ['defaults', 'restore'],
			cls: 'ddc_ink_bare-setting',
			render: (setting) => {
				callbacks.ensureTabReady(setting.settingEl);
				setting.addButton((button) => {
					button.setButtonText('Reset settings…');
					button.onClick(() => {
						new ConfirmationModal({
							plugin,
							title: 'Please confirm',
							message: 'Revert to default settings for Ink plugin?',
							confirmLabel: 'Reset settings',
							confirmAction: () => {
								void plugin.resetSettings().then(() => {
									callbacks.refreshTab();
								});
							},
						}).open();
					});
				});
			},
		},
		{
			type: 'group',
			heading: 'Experimental changes',
			cls: 'ddc_ink_settings-card-group',
			items: [
				{
					id: 'boox-companion-app',
					name: 'Enable Boox companion app',
					desc: 'Connects to the Boox companion app for passing through smoother pen strokes on supported tablets.',
					aliases: ['boox', 'eink', 'e-ink', 'bridge', 'stylus', 'android', 'tablet'],
					cls: 'ddc_ink_setting',
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						setting.addToggle((toggle) => {
							toggle.setValue(getBooxConnectionEnabled());
							toggle.onChange((value: boolean) => {
								setBooxConnectionEnabled(value);
								plugin.booxConnection.onSettingsChanged();
							});
						});
					},
				},
				{
					id: 'stylus-side-button-eraser',
					name: 'Side button temporary eraser',
					desc: 'While held, the pen barrel button (button 2) erases instead of panning. May conflict with right-click pan on some setups.',
					aliases: ['stylus', 'pen', 'barrel', 'eraser', 'button'],
					cls: 'ddc_ink_setting',
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						setting.addToggle((toggle) => {
							toggle.setValue(getStylusSideButtonTemporaryEraseEnabled());
							toggle.onChange((value: boolean) => {
								setStylusSideButtonTemporaryEraseEnabled(value);
							});
						});
					},
				},
			],
		},
		{
			type: 'group',
			heading: 'This plugin is in beta',
			cls: 'ddc_ink_settings-card-group',
			items: [
				{
					id: 'debug-logging',
					name: 'Enable debug logging',
					desc: 'When enabled, debug information is written to an ink-debug.md file in your vault root. Always keep backups of your data while using beta builds.',
					aliases: ['debug', 'logs', 'beta', 'ink-debug', 'backup'],
					cls: 'ddc_ink_setting',
					render: (setting) => {
						callbacks.ensureTabReady(setting.settingEl);
						setting.addToggle((toggle) => {
							toggle.setValue(plugin.settings.debugLoggingEnabled);
							toggle.onChange(async (value: boolean) => {
								plugin.settings.debugLoggingEnabled = value;
								await plugin.saveSettings();
							});
						});
					},
				},
			],
		},
		{
			id: 'plugin-development',
			name: 'Plugin development',
			desc: 'Release notes, roadmap, feature demos, and issue tracker for Ink.',
			aliases: ['roadmap', 'github', 'bug', 'feature request', 'changelog'],
			cls: 'ddc_ink_custom-card-slot',
			render: (setting) => {
				renderCustomCardSlot(setting, (slotEl) => {
					callbacks.insertPluginDevelopmentCard(slotEl);
				});
			},
		},
		{
			id: 'support-links',
			name: 'Support Ink',
			desc: 'Follow Ink updates and support development.',
			aliases: ['kofi', 'ko-fi', 'donate', 'social', 'bluesky', 'mastodon'],
			cls: 'ddc_ink_custom-card-slot',
			render: (setting) => {
				renderCustomCardSlot(setting, (slotEl) => {
					createSupportButtonSet(slotEl);
				});
			},
		},
	];
}
