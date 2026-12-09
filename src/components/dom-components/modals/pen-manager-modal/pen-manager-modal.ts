import './pen-manager-modal.scss';
import { Modal } from 'obsidian';
import Sortable from 'sortablejs';
import type InkPlugin from 'src/main';
import {
	PEN_COLOR_PALETTE_LIST,
	resolvePenPreviewHexes,
	type PenPreviewThemeMode,
} from 'src/pens/pen-color-engine';
import { PEN_DISPLAY_ICON_DEFS } from 'src/pens/pen-display-icons';
import {
	getActiveInkPenId,
	getInkPens,
	saveInkPens,
	setActiveInkPenId,
} from 'src/pens/pen-store';
import {
	DEFAULT_BODY_PEN_ID,
	PEN_DISPLAY_ICON_IDS,
	PEN_DISPLAY_MAX_LENGTH,
	PEN_MAX_SIZE,
	PEN_MIN_SIZE,
	PEN_SIZE_STEP,
	PRESET_PEN_TEMPLATES,
	clampInkPenSize,
	cloneDefaultInkPens,
	createUniqueInkPenId,
	makePenDisplayIconToken,
	parsePenDisplayIconId,
	type InkPenDefinition,
	type PenColorId,
	type PenDisplayIconId,
} from 'src/pens/pen-types';

////////
////////

export type PenManagerModalInitialView = 'create' | 'manage' | 'edit';

export interface PenManagerModalOptions {
	initialView?: PenManagerModalInitialView;
	/** Pen to select when opening in edit mode. */
	editPenId?: string;
	/** Called when the user selects, updates, or creates a pen from an editor toolbar. */
	onPenSelected?: (pen: InkPenDefinition) => void;
}

const HORIZONTAL_SQUIGGLE_PATH = 'M 7 12 C 14 6, 22 18, 32 12 C 42 6, 50 18, 57 12';
const DEFAULT_NEW_PEN_NAME = 'Pen';
const DEFAULT_NEW_PEN_DISPLAY = 'P';

const PREVIEW_MODE_OPTIONS: ReadonlyArray<{ mode: PenPreviewThemeMode; label: string }> = [
	{ mode: 'light', label: 'Light' },
	{ mode: 'dark', label: 'Dark' },
	{ mode: 'grayscale', label: 'Grayscale' },
];

const DISPLAY_OPTIONS: ReadonlyArray<{ iconId?: PenDisplayIconId; label: string }> = [
	{ label: 'None' },
	...PEN_DISPLAY_ICON_IDS.map((iconId) => ({ iconId, label: PEN_DISPLAY_ICON_DEFS[iconId].label })),
];

interface ComboOption {
	label: string;
	/** Spans two grid slots in a grid list. */
	wide?: boolean;
	render: (el: HTMLElement) => void;
	onPick: () => void;
}

interface ComboInputConfig {
	value: string;
	placeholder: string;
	ariaLabel: string;
	inputCls: string;
	/** Shows the options as a grid instead of a vertical list. */
	grid?: boolean;
	maxLength?: number;
	options: readonly ComboOption[];
	renderLeading?: (el: HTMLElement) => void;
}

/** A text input with a chevron (separated by a line) that opens a list of suggestions. */
function createComboInput(parentEl: HTMLElement, config: ComboInputConfig): { inputEl: HTMLInputElement } {
	const comboEl = parentEl.createDiv({ cls: 'ddc_ink_pen-combo' });
	if (config.renderLeading) {
		config.renderLeading(comboEl.createSpan({ cls: 'ddc_ink_pen-combo-leading' }));
	}
	const inputEl = comboEl.createEl('input', {
		cls: `ddc_ink_pen-combo-input ${config.inputCls}`,
		type: 'text',
		placeholder: config.placeholder,
		value: config.value,
		attr: {
			'aria-label': config.ariaLabel,
			...(config.maxLength ? { maxlength: String(config.maxLength) } : {}),
		},
	});
	const chevronBtn = comboEl.createEl('button', {
		cls: 'ddc_ink_pen-combo-chevron',
		attr: { type: 'button', 'aria-label': `${config.ariaLabel} options`, 'aria-haspopup': 'listbox' },
	});
	const chevronSvg = chevronBtn.createSvg('svg', {
		attr: {
			viewBox: '0 0 24 24',
			fill: 'none',
			stroke: 'currentColor',
			'stroke-width': '2.4',
			'stroke-linecap': 'round',
			'stroke-linejoin': 'round',
			'aria-hidden': 'true',
		},
	});
	chevronSvg.createSvg('path', { attr: { d: 'M6 9l6 6 6-6' } });

	let listEl: HTMLElement | null = null;
	const closeList = () => {
		listEl?.remove();
		listEl = null;
		activeDocument.removeEventListener('pointerdown', onOutsidePointerDown, true);
	};
	const onOutsidePointerDown = (event: Event) => {
		if (!comboEl.contains(event.target as Node)) closeList();
	};
	chevronBtn.addEventListener('click', () => {
		if (listEl) {
			closeList();
			return;
		}
		listEl = comboEl.createDiv({ cls: `ddc_ink_pen-combo-list${config.grid ? ' ddc_ink_pen-combo-list--grid' : ''}`, attr: { role: 'listbox' } });
		for (const option of config.options) {
			const optionBtn = listEl.createEl('button', {
				cls: `ddc_ink_pen-combo-option${option.wide ? ' is-wide' : ''}`,
				attr: { type: 'button', role: 'option', 'aria-label': option.label, title: option.label },
			});
			option.render(optionBtn);
			optionBtn.addEventListener('click', () => {
				closeList();
				option.onPick();
			});
		}
		activeDocument.addEventListener('pointerdown', onOutsidePointerDown, true);
	});
	inputEl.addEventListener('keydown', (event) => {
		if (event.key === 'Escape' && listEl) {
			event.stopPropagation();
			closeList();
		}
	});
	return { inputEl };
}

function detectInitialPreviewMode(): PenPreviewThemeMode {
	if (typeof document === 'undefined' || !document.body) return 'light';
	if (document.body.classList.contains('ddc_ink_style-for-grayscale-screen')) return 'grayscale';
	if (document.body.classList.contains('theme-dark')) return 'dark';
	return 'light';
}

function thicknessToPreviewStrokeWidth(size: number): number {
	return Math.max(1.8, Math.min(10, size * 0.78));
}

function renderHorizontalSquiggleSvg(
	parentEl: HTMLElement,
	strokeColor: string,
	strokeSize: number,
	cssClass: string,
): SVGSVGElement {
	const svgEl = parentEl.createSvg('svg', {
		cls: cssClass,
		attr: { viewBox: '0 0 64 24', 'aria-hidden': 'true' },
	});
	svgEl.createSvg('path', {
		attr: {
			d: HORIZONTAL_SQUIGGLE_PATH,
			fill: 'none',
			stroke: strokeColor,
			'stroke-width': thicknessToPreviewStrokeWidth(strokeSize).toFixed(2),
			'stroke-linecap': 'round',
			'stroke-linejoin': 'round',
		},
	});
	return svgEl;
}

function renderDragHandleSvg(parentEl: HTMLElement): void {
	const svgEl = parentEl.createSvg('svg', {
		attr: {
			viewBox: '0 0 24 24',
			fill: 'currentColor',
			'aria-hidden': 'true',
		},
	});
	const dotPositions: ReadonlyArray<[number, number]> = [
		[9, 5], [15, 5],
		[9, 12], [15, 12],
		[9, 19], [15, 19],
	];
	for (const [cx, cy] of dotPositions) {
		svgEl.createSvg('circle', {
			attr: { cx: String(cx), cy: String(cy), r: '1.6' },
		});
	}
}

function renderDisplayIconSvg(parentEl: HTMLElement, iconId: PenDisplayIconId): void {
	const def = PEN_DISPLAY_ICON_DEFS[iconId];
	const svgEl = parentEl.createSvg('svg', {
		attr: {
			viewBox: '0 0 24 24',
			fill: def.filled ? 'currentColor' : 'none',
			stroke: def.filled ? 'none' : 'currentColor',
			'stroke-width': '2.4',
			'stroke-linecap': 'round',
			'stroke-linejoin': 'round',
			'aria-hidden': 'true',
		},
	});
	for (const d of def.paths) {
		svgEl.createSvg('path', { attr: { d } });
	}
}

function isWideGamutScreen(): boolean {
	return window.matchMedia?.('(color-gamut: p3)').matches ?? false;
}

function resolvePreviewStrokeColor(colorId: PenColorId, mode: PenPreviewThemeMode): string {
	const hexes = resolvePenPreviewHexes({ colorId });
	if (mode === 'dark') return isWideGamutScreen() ? hexes.darkP3Css : hexes.darkHex;
	if (mode === 'grayscale') return hexes.grayscaleLightHex;
	return hexes.lightHex;
}

export class PenManagerModal extends Modal {
	private readonly plugin: InkPlugin;
	private readonly options: PenManagerModalOptions;
	private previewMode: PenPreviewThemeMode;
	private selectedPenId: string;
	private pendingSaveTimerId: number | null = null;
	private pendingPatch: Partial<Pick<InkPenDefinition, 'display' | 'name' | 'colorId' | 'size'>> | null = null;
	private shouldFocusNameInput = false;
	private sortableInstance: Sortable | null = null;

	constructor(plugin: InkPlugin, options: PenManagerModalOptions = {}) {
		super(plugin.app);
		this.plugin = plugin;
		this.options = options;
		this.previewMode = detectInitialPreviewMode();

		const existingPens = getInkPens();
		const editTarget = options.editPenId
			? existingPens.find((pen) => pen.id === options.editPenId)
			: undefined;

		if (options.initialView === 'edit' && editTarget) {
			this.selectedPenId = editTarget.id;
		} else {
			const activeId = getActiveInkPenId();
			const activePen = existingPens.find((pen) => pen.id === activeId) ?? existingPens[0];
			this.selectedPenId = activePen?.id ?? DEFAULT_BODY_PEN_ID;
		}
	}

	onOpen(): void {
		this.modalEl.addClass('ddc_ink_modal', 'ddc_ink_pen-modal-shell');
		this.contentEl.addClass('ddc_ink_pen-modal');
		this.render();
	}

	onClose(): void {
		this.destroySortable();
		if (this.pendingSaveTimerId !== null) {
			window.clearTimeout(this.pendingSaveTimerId);
			this.pendingSaveTimerId = null;
			void this.persistSelectedPenNow();
		}
		this.modalEl.removeClass('ddc_ink_pen-modal-shell');
		this.contentEl.empty();
	}

	private destroySortable(): void {
		this.sortableInstance?.destroy();
		this.sortableInstance = null;
	}

	private getSelectedPen(pens: readonly InkPenDefinition[]): InkPenDefinition {
		return pens.find((pen) => pen.id === this.selectedPenId) ?? pens[0];
	}

	private render(): void {
		this.destroySortable();
		const { contentEl } = this;
		contentEl.empty();

		const pens = getInkPens();
		const selectedPen = this.getSelectedPen(pens);
		if (!selectedPen) return;
		this.selectedPenId = selectedPen.id;

		this.titleEl.setText('Pens');

		const columnsEl = contentEl.createDiv({ cls: 'ddc_ink_pen-editor-columns' });

		// Left column: user-ordered, drag-reorderable pen preview list + Add new pen button
		const previewColumnEl = columnsEl.createDiv({ cls: 'ddc_ink_pen-preview-column' });
		const previewHeaderEl = previewColumnEl.createDiv({ cls: 'ddc_ink_pen-preview-header' });

		const modeToggleEl = previewHeaderEl.createDiv({
			cls: 'ddc_ink_pen-preview-mode-toggle',
			attr: { role: 'group', 'aria-label': 'Preview theme mode' },
		});
		for (const option of PREVIEW_MODE_OPTIONS) {
			const isActive = this.previewMode === option.mode;
			const modeBtn = modeToggleEl.createEl('button', {
				cls: `ddc_ink_pen-preview-mode-btn${isActive ? ' is-active' : ''}`,
				text: option.label,
				attr: {
					type: 'button',
					'aria-pressed': String(isActive),
				},
			});
			modeBtn.addEventListener('click', () => {
				if (this.previewMode === option.mode) return;
				this.previewMode = option.mode;
				this.render();
			});
		}

		const previewBlockEl = previewColumnEl.createDiv({
			cls: `ddc_ink_pen-preview-block ddc_ink_pen-preview-block--${this.previewMode}`,
		});

		let currentPreviewPathEl: SVGPathElement | null = null;
		let currentPreviewNameEl: HTMLElement | null = null;

		for (const pen of pens) {
			const isCurrent = pen.id === selectedPen.id;
			const rowEl = previewBlockEl.createDiv({
				cls: `ddc_ink_pen-preview-row${isCurrent ? ' is-current' : ''}`,
				attr: {
					role: 'button',
					tabindex: '0',
					'aria-pressed': String(isCurrent),
					'data-pen-id': pen.id,
				},
			});

			const dragHandleEl = rowEl.createSpan({
				cls: 'ddc_ink_pen-preview-drag-handle',
				attr: { 'aria-hidden': 'true' },
			});
			renderDragHandleSvg(dragHandleEl);

			const nameEl = rowEl.createSpan({
				cls: 'ddc_ink_pen-preview-name',
				text: pen.name,
			});

			const strokeColor = resolvePreviewStrokeColor(pen.colorId, this.previewMode);
			const svgEl = renderHorizontalSquiggleSvg(
				rowEl,
				strokeColor,
				pen.size,
				'ddc_ink_pen-preview-squiggle',
			);

			if (isCurrent) {
				currentPreviewPathEl = svgEl.querySelector('path');
				currentPreviewNameEl = nameEl;
			}

			const selectRow = () => {
				if (pen.id === this.selectedPenId) return;
				void this.flushPendingSave().then(() => {
					this.selectedPenId = pen.id;
					this.render();
				});
			};

			rowEl.addEventListener('click', selectRow);
			rowEl.addEventListener('keydown', (event) => {
				if (event.key === 'Enter' || event.key === ' ') {
					event.preventDefault();
					selectRow();
				}
			});
		}

		this.sortableInstance = Sortable.create(previewBlockEl, {
			draggable: '.ddc_ink_pen-preview-row',
			animation: 150,
			delay: 150,
			delayOnTouchOnly: true,
			fallbackTolerance: 3,
			ghostClass: 'ddc_ink_pen-preview-row--ghost',
			onEnd: (event) => {
				const { oldIndex, newIndex } = event;
				if (oldIndex === undefined || newIndex === undefined || oldIndex === newIndex) return;
				void this.reorderPens(oldIndex, newIndex);
			},
		});

		const addNewBtn = previewColumnEl.createEl('button', {
			cls: 'ddc_ink_pen-add-new-btn',
			text: 'Add new pen',
			attr: { type: 'button' },
		});
		addNewBtn.addEventListener('click', () => {
			void this.createNewPenImmediately();
		});

		// Right column: Pen settings (Display + Pen name + presets, Colour, Thickness)
		const settingsColumnEl = columnsEl.createDiv({ cls: 'ddc_ink_pen-settings-column' });

		// Icon (first) + Pen name (second) side by side, each a typeable input with a dropdown of suggestions
		const identityRowEl = settingsColumnEl.createDiv({ cls: 'ddc_ink_pen-identity-row' });

		const activeDisplayIconId = parsePenDisplayIconId(selectedPen.display);
		const iconFieldEl = identityRowEl.createDiv({ cls: 'ddc_ink_pen-field' });
		const iconHeaderEl = iconFieldEl.createDiv({ cls: 'ddc_ink_pen-field-header' });
		iconHeaderEl.createSpan({ cls: 'ddc_ink_pen-field-label', text: 'Icon' });
		const iconCombo = createComboInput(iconFieldEl, {
			value: activeDisplayIconId ? '' : selectedPen.display,
			placeholder: activeDisplayIconId ? '' : 'None',
			ariaLabel: 'Icon',
			maxLength: PEN_DISPLAY_MAX_LENGTH,
			grid: true,
			inputCls: 'ddc_ink_pen-display-input',
			renderLeading: activeDisplayIconId
				? (el) => renderDisplayIconSvg(el, activeDisplayIconId)
				: undefined,
			options: DISPLAY_OPTIONS.map((option) => ({
				label: option.label,
				wide: !option.iconId,
				render: (el) => {
					if (option.iconId) {
						renderDisplayIconSvg(el, option.iconId);
					} else {
						el.setText(option.label);
					}
				},
				onPick: () => {
					void this.updateSelectedPenImmediate({
						display: option.iconId ? makePenDisplayIconToken(option.iconId) : '',
					});
				},
			})),
		});
		iconCombo.inputEl.addEventListener('input', () => {
			this.updateSelectedPenLive({ display: iconCombo.inputEl.value.trim().slice(0, PEN_DISPLAY_MAX_LENGTH) }, false);
		});

		const nameFieldEl = identityRowEl.createDiv({ cls: 'ddc_ink_pen-field' });
		const nameHeaderEl = nameFieldEl.createDiv({ cls: 'ddc_ink_pen-field-header' });
		nameHeaderEl.createSpan({ cls: 'ddc_ink_pen-field-label', text: 'Pen name' });

		// Suggested names also apply their matching icon — never colour or thickness.
		const nameCombo = createComboInput(nameFieldEl, {
			value: selectedPen.name,
			placeholder: 'Enter a pen name',
			ariaLabel: 'Pen name',
			inputCls: 'ddc_ink_pen-name-input',
			options: PRESET_PEN_TEMPLATES.map((template) => ({
				label: template.name,
				render: (el) => el.setText(template.name),
				onPick: () => {
					void this.updateSelectedPenImmediate({ name: template.name, display: template.display });
				},
			})),
		});
		const nameInput = nameCombo.inputEl;
		nameInput.addEventListener('input', () => {
			const nextName = nameInput.value.trim() || DEFAULT_NEW_PEN_NAME;
			if (currentPreviewNameEl) {
				currentPreviewNameEl.setText(nextName);
			}
			this.updateSelectedPenLive({ name: nextName }, false);
		});
		nameInput.addEventListener('keydown', (event) => {
			if (event.key === 'Enter') {
				event.preventDefault();
				void this.useSelectedPenAndClose();
			}
		});

		if (this.shouldFocusNameInput) {
			this.shouldFocusNameInput = false;
			window.requestAnimationFrame(() => {
				nameInput.focus();
				nameInput.select();
			});
		}

		// 6-colour swatch row (no labels)
		const colorFieldEl = settingsColumnEl.createDiv({ cls: 'ddc_ink_pen-field' });
		const colorHeaderEl = colorFieldEl.createDiv({ cls: 'ddc_ink_pen-field-header' });
		colorHeaderEl.createSpan({ cls: 'ddc_ink_pen-field-label', text: 'Colour' });

		const colorRowEl = colorFieldEl.createDiv({ cls: 'ddc_ink_pen-color-row' });
		const isDarkUi = document.body.classList.contains('theme-dark');
		for (const paletteEntry of PEN_COLOR_PALETTE_LIST) {
			const isSelected = selectedPen.colorId === paletteEntry.id;
			const swatchHexes = resolvePenPreviewHexes({ colorId: paletteEntry.id });
			const swatchBtn = colorRowEl.createEl('button', {
				cls: `ddc_ink_pen-color-swatch${isSelected ? ' is-selected' : ''}`,
				attr: {
					type: 'button',
					title: paletteEntry.label,
					'aria-label': paletteEntry.label,
					'aria-pressed': String(isSelected),
				},
			});
			const circleEl = swatchBtn.createDiv({ cls: 'ddc_ink_pen-color-circle' });
			circleEl.style.backgroundColor = isDarkUi ? swatchHexes.darkHex : swatchHexes.lightHex;
			if (isDarkUi && isWideGamutScreen()) {
				circleEl.style.backgroundColor = swatchHexes.darkP3Css;
			}

			swatchBtn.addEventListener('click', () => {
				void this.updateSelectedPenImmediate({ colorId: paletteEntry.id });
			});
		}

		// Thickness slider
		const thicknessFieldEl = settingsColumnEl.createDiv({ cls: 'ddc_ink_pen-field' });
		const thicknessHeaderEl = thicknessFieldEl.createDiv({ cls: 'ddc_ink_pen-field-header' });
		thicknessHeaderEl.createSpan({ cls: 'ddc_ink_pen-field-label', text: 'Thickness' });
		const thicknessValueEl = thicknessHeaderEl.createSpan({
			cls: 'ddc_ink_pen-field-hint',
			text: `${selectedPen.size}`,
		});

		const sliderRowEl = thicknessFieldEl.createDiv({ cls: 'ddc_ink_pen-thickness-row' });
		const sliderEl = sliderRowEl.createEl('input', {
			cls: 'ddc_ink_pen-thickness-slider',
			type: 'range',
			attr: {
				min: String(PEN_MIN_SIZE),
				max: String(PEN_MAX_SIZE),
				step: String(PEN_SIZE_STEP),
				value: String(selectedPen.size),
				'aria-label': 'Pen thickness',
			},
		});
		sliderEl.value = String(selectedPen.size);
		sliderEl.addEventListener('input', () => {
			// Update preview in place so dragging the range slider never loses pointer capture.
			const nextSize = clampInkPenSize(Number.parseFloat(sliderEl.value));
			thicknessValueEl.setText(`${nextSize}`);
			if (currentPreviewPathEl) {
				currentPreviewPathEl.setAttribute(
					'stroke-width',
					thicknessToPreviewStrokeWidth(nextSize).toFixed(2),
				);
			}
			this.updateSelectedPenLive({ size: nextSize }, false);
		});

		// Footer buttons: Reset defaults + Delete pen on left, Close + Use pen on right
		const footerEl = contentEl.createDiv({ cls: 'ddc_ink_pen-modal-footer' });
		const leftEl = footerEl.createDiv({ cls: 'ddc_ink_pen-modal-footer-left' });

		const resetBtn = leftEl.createEl('button', {
			text: 'Reset defaults',
			attr: { type: 'button' },
		});
		resetBtn.addEventListener('click', () => {
			void this.resetDefaultPens();
		});

		const deleteBtn = leftEl.createEl('button', {
			cls: 'mod-warning',
			text: 'Delete pen',
			attr: { type: 'button' },
		});
		deleteBtn.disabled = pens.length <= 1;
		deleteBtn.addEventListener('click', () => {
			void this.deletePen(selectedPen.id);
		});

		const rightEl = footerEl.createDiv({ cls: 'ddc_ink_pen-modal-footer-right' });
		const closeBtn = rightEl.createEl('button', {
			text: 'Close',
			attr: { type: 'button' },
		});
		closeBtn.addEventListener('click', () => this.close());

		const usePenBtn = rightEl.createEl('button', {
			cls: 'mod-cta',
			text: 'Use pen',
			attr: { type: 'button' },
		});
		usePenBtn.addEventListener('click', () => {
			void this.useSelectedPenAndClose();
		});
	}

	private updateSelectedPenLive(
		patch: Partial<Pick<InkPenDefinition, 'display' | 'name' | 'colorId' | 'size'>>,
		shouldRerender: boolean,
	): void {
		this.pendingPatch = { ...(this.pendingPatch ?? {}), ...patch };
		if (this.pendingSaveTimerId !== null) {
			window.clearTimeout(this.pendingSaveTimerId);
		}
		this.pendingSaveTimerId = window.setTimeout(() => {
			this.pendingSaveTimerId = null;
			void this.persistSelectedPenNow().then(() => {
				if (shouldRerender) this.render();
			});
		}, 120);
	}

	private flushPendingSave(): Promise<void> {
		if (this.pendingSaveTimerId !== null) {
			window.clearTimeout(this.pendingSaveTimerId);
			this.pendingSaveTimerId = null;
			return this.persistSelectedPenNow(this.selectedPenId);
		}
		return Promise.resolve();
	}

	private async persistSelectedPenNow(targetPenId: string = this.selectedPenId): Promise<void> {
		const patch = this.pendingPatch;
		this.pendingPatch = null;
		if (!patch) return;

		const pens = getInkPens();
		const nextPens = pens.map((pen) => (
			pen.id === targetPenId
				? {
					...pen,
					...patch,
					display: (patch.display ?? pen.display).trim(),
					name: (patch.name ?? pen.name).trim() || DEFAULT_NEW_PEN_NAME,
					size: clampInkPenSize(patch.size ?? pen.size),
				}
				: pen
		));
		const saved = await saveInkPens(this.plugin, nextPens);
		const updated = saved.pens.find((pen) => pen.id === targetPenId);
		if (updated && saved.activePenId === updated.id) {
			this.options.onPenSelected?.(updated);
		}
	}

	private async updateSelectedPenImmediate(
		patch: Partial<Pick<InkPenDefinition, 'display' | 'name' | 'colorId' | 'size'>>,
	): Promise<void> {
		if (this.pendingSaveTimerId !== null) {
			window.clearTimeout(this.pendingSaveTimerId);
			this.pendingSaveTimerId = null;
		}
		this.pendingPatch = { ...(this.pendingPatch ?? {}), ...patch };
		await this.persistSelectedPenNow();
		this.render();
	}

	private async reorderPens(oldIndex: number, newIndex: number): Promise<void> {
		await this.flushPendingSave();
		const nextPens = [...getInkPens()];
		if (oldIndex < 0 || newIndex < 0 || oldIndex >= nextPens.length || newIndex >= nextPens.length) {
			return;
		}
		const [moved] = nextPens.splice(oldIndex, 1);
		nextPens.splice(newIndex, 0, moved);
		await saveInkPens(this.plugin, nextPens);
		this.render();
	}

	private async createNewPenImmediately(): Promise<void> {
		await this.flushPendingSave();
		const existingPens = getInkPens();
		const existingIds = new Set(existingPens.map((pen) => pen.id));
		const newPen: InkPenDefinition = {
			id: createUniqueInkPenId(DEFAULT_NEW_PEN_NAME, existingIds),
			display: DEFAULT_NEW_PEN_DISPLAY,
			name: DEFAULT_NEW_PEN_NAME,
			colorId: 'red',
			size: 4.5,
		};
		const nextPens = [...existingPens, newPen];
		await saveInkPens(this.plugin, nextPens);
		this.selectedPenId = newPen.id;
		this.shouldFocusNameInput = true;
		this.render();
	}

	private async useSelectedPenAndClose(): Promise<void> {
		await this.flushPendingSave();

		const pens = getInkPens();
		const selected = this.getSelectedPen(pens);
		if (selected) {
			setActiveInkPenId(selected.id, this.plugin);
			this.options.onPenSelected?.(selected);
		}
		this.close();
	}

	private async deletePen(penId: string): Promise<void> {
		await this.flushPendingSave();
		const existingPens = getInkPens();
		if (existingPens.length <= 1) return;
		const nextPens = existingPens.filter((pen) => pen.id !== penId);
		const saved = await saveInkPens(this.plugin, nextPens);
		const nextSelected = saved.pens.find((pen) => pen.id === saved.activePenId) ?? saved.pens[0];
		if (nextSelected) {
			this.selectedPenId = nextSelected.id;
			this.options.onPenSelected?.(nextSelected);
		}
		this.render();
	}

	private async resetDefaultPens(): Promise<void> {
		await this.flushPendingSave();
		const defaults = cloneDefaultInkPens();
		const saved = await saveInkPens(this.plugin, defaults, defaults[0]?.id);
		const nextSelected = saved.pens.find((pen) => pen.id === saved.activePenId) ?? saved.pens[0];
		if (nextSelected) {
			this.selectedPenId = nextSelected.id;
			this.options.onPenSelected?.(nextSelected);
		}
		this.render();
	}
}
