import {
	PEN_COLOR_PALETTE,
	PEN_DOMINANCE_PAGE_HEX,
	solvePenColorEntry,
	type PenColorPaletteEntry,
	type ResolvedPenColors,
} from 'src/pens/pen-color-engine';
import { hexToLinearSrgb, perceivedDominance, type LinearRgb, type RgbSpace } from 'src/pens/pen-dominance';
import { PEN_COLOR_IDS, type PenColorId } from 'src/pens/pen-types';

////////
////////

/**
 * Pen colour calibration sheet. Runs the real palette solver in the browser so rungs, hues and
 * maximum chroma can be tuned while watching handwriting-like strokes in every mode at once.
 * Built by `npm run pen-calibration` into `dist/pen-calibration.html`.
 */

type ChromaticId = Exclude<PenColorId, 'neutral'>;

const CHROMATIC_IDS = PEN_COLOR_IDS.filter((id): id is ChromaticId => id !== 'neutral');
const STORAGE_KEY = 'ink-pen-calibration-v1';

// Obsidian's default theme text colours, standing in for `var(--text-normal)`.
const DEFAULT_INK = { light: '#222222', dark: '#dadada', grayscaleLight: '#000000', grayscaleDark: '#ffffff' } as const;

// Real default pen thicknesses (Comment, Body, Bold, Heading 1).
const STROKE_SIZES = [3.5, 4, 6.5, 10.5] as const;

type PanelId = 'light' | 'dark' | 'darkP3' | 'grayscaleLight' | 'grayscaleDark';

interface PanelSpec {
	id: PanelId;
	title: string;
	page: string;
	defaultInk: string;
	strokeFor: (resolved: ResolvedPenColors) => string;
	dominanceFor: (resolved: ResolvedPenColors) => number;
}

function parseDisplayP3(css: string): LinearRgb {
	const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
	const [r, g, b] = (css.match(/[\d.]+/g) ?? []).slice(1).map((value) => toLinear(Number(value)));
	return { r: r ?? 0, g: g ?? 0, b: b ?? 0 };
}

function dominanceOf(rgb: LinearRgb, space: RgbSpace, page: string): number {
	return perceivedDominance(rgb, space, page);
}

const PANELS: readonly PanelSpec[] = [
	{
		id: 'light',
		title: 'Light',
		page: PEN_DOMINANCE_PAGE_HEX.light,
		defaultInk: DEFAULT_INK.light,
		strokeFor: (r) => r.lightCss,
		dominanceFor: (r) => dominanceOf(hexToLinearSrgb(r.lightCss), 'srgb', PEN_DOMINANCE_PAGE_HEX.light),
	},
	{
		id: 'dark',
		title: 'Dark (sRGB)',
		page: PEN_DOMINANCE_PAGE_HEX.dark,
		defaultInk: DEFAULT_INK.dark,
		strokeFor: (r) => r.darkCss,
		dominanceFor: (r) => dominanceOf(hexToLinearSrgb(r.darkCss), 'srgb', PEN_DOMINANCE_PAGE_HEX.dark),
	},
	{
		id: 'darkP3',
		title: 'Dark (wide gamut)',
		page: PEN_DOMINANCE_PAGE_HEX.dark,
		defaultInk: DEFAULT_INK.dark,
		strokeFor: (r) => r.darkP3Css,
		dominanceFor: (r) => dominanceOf(parseDisplayP3(r.darkP3Css), 'display-p3', PEN_DOMINANCE_PAGE_HEX.dark),
	},
	{
		id: 'grayscaleLight',
		title: 'E-ink (light)',
		page: PEN_DOMINANCE_PAGE_HEX.light,
		defaultInk: DEFAULT_INK.grayscaleLight,
		strokeFor: (r) => r.grayscaleLightHex,
		dominanceFor: (r) => dominanceOf(hexToLinearSrgb(r.grayscaleLightHex), 'srgb', PEN_DOMINANCE_PAGE_HEX.light),
	},
	{
		id: 'grayscaleDark',
		title: 'E-ink (dark)',
		page: PEN_DOMINANCE_PAGE_HEX.dark,
		defaultInk: DEFAULT_INK.grayscaleDark,
		strokeFor: (r) => r.grayscaleDarkHex,
		dominanceFor: (r) => dominanceOf(hexToLinearSrgb(r.grayscaleDarkHex), 'srgb', PEN_DOMINANCE_PAGE_HEX.dark),
	},
];

type TunableKey = 'dominance' | 'lightHueDeg' | 'darkHueDeg' | 'lightChroma' | 'darkChroma';

const TUNABLES: ReadonlyArray<{ key: TunableKey; label: string; min: number; max: number; step: number }> = [
	{ key: 'dominance', label: 'Rung', min: 15, max: 90, step: 1 },
	{ key: 'lightHueDeg', label: 'Light hue', min: 0, max: 360, step: 1 },
	{ key: 'darkHueDeg', label: 'Dark hue', min: 0, max: 360, step: 1 },
	{ key: 'lightChroma', label: 'Light max chroma', min: 0, max: 0.37, step: 0.005 },
	{ key: 'darkChroma', label: 'Dark max chroma', min: 0, max: 0.37, step: 0.005 },
];

// State
///////////////////////////

function cloneShippedPalette(): Record<ChromaticId, PenColorPaletteEntry> {
	const palette = {} as Record<ChromaticId, PenColorPaletteEntry>;
	for (const id of CHROMATIC_IDS) palette[id] = { ...PEN_COLOR_PALETTE[id] };
	return palette;
}

function loadPalette(): Record<ChromaticId, PenColorPaletteEntry> {
	const palette = cloneShippedPalette();
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (!raw) return palette;
		const saved = JSON.parse(raw) as Partial<Record<ChromaticId, Partial<PenColorPaletteEntry>>>;
		for (const id of CHROMATIC_IDS) {
			for (const { key } of TUNABLES) {
				const value = saved[id]?.[key];
				if (typeof value === 'number' && Number.isFinite(value)) palette[id][key] = value;
			}
		}
	} catch {
		// Storage can be unavailable (private window, preview); the shipped palette still works.
	}
	return palette;
}

function savePalette(): void {
	try {
		window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.palette));
	} catch {
		// Non-essential convenience only.
	}
}

const state = {
	palette: loadPalette(),
	resolved: {} as Record<ChromaticId, ResolvedPenColors>,
	strokeScale: 1,
};

function resolveAll(): void {
	for (const id of CHROMATIC_IDS) state.resolved[id] = solvePenColorEntry(state.palette[id]);
}

// Handwriting-like strokes
///////////////////////////

/** Seeded PRNG so each colour keeps the same "word" shape between renders. */
function seededRandom(seed: number): () => number {
	let value = seed;
	return () => {
		value = (value * 16807) % 2147483647;
		return (value - 1) / 2147483646;
	};
}

/** A prolate-cycloid line that loops at the top of each letter (like a cursive "e"), with varied heights. */
function cursivePath(seed: number, width: number, baseline: number, xHeight: number): string {
	const random = seededRandom(seed);
	const points: string[] = [];
	let x = 6;
	let t = 0;
	let letterHeight = xHeight;
	while (x < width - 6) {
		if (t % (Math.PI * 2) < 0.2) {
			// New letter: occasionally an ascender, sometimes a word gap.
			letterHeight = random() < 0.22 ? xHeight * 1.9 : xHeight * (0.85 + random() * 0.3);
			if (random() < 0.06 && points.length > 0) {
				x += xHeight * 1.4;
				points.push(`M ${x.toFixed(1)} ${baseline.toFixed(1)}`);
			}
		}
		const loopX = x + letterHeight * 0.42 * Math.sin(t);
		const loopY = baseline - (letterHeight / 2) * (1 - Math.cos(t));
		points.push(`${points.length === 0 ? 'M' : 'L'} ${loopX.toFixed(1)} ${loopY.toFixed(1)}`);
		t += 0.22;
		x += xHeight * 0.055;
	}
	return points.join(' ');
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function strokeSvg(color: string, size: number, seed: number, width: number, height: number): SVGSVGElement {
	const svg = document.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
	svg.setAttribute('width', String(width));
	svg.setAttribute('height', String(height));
	const path = document.createElementNS(SVG_NS, 'path');
	path.setAttribute('d', cursivePath(seed, width, height * 0.72, height * 0.32));
	path.setAttribute('fill', 'none');
	path.setAttribute('stroke-linecap', 'round');
	path.setAttribute('stroke-linejoin', 'round');
	path.setAttribute('stroke-width', String(size * 0.6 * state.strokeScale));
	path.style.stroke = color;
	svg.append(path);
	return svg;
}

// Rendering
///////////////////////////

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

function renderPanels(container: HTMLElement): void {
	container.replaceChildren();
	for (const panel of PANELS) {
		const panelEl = el('section', 'panel');
		panelEl.style.background = panel.page;
		const isDarkPage = panel.page === PEN_DOMINANCE_PAGE_HEX.dark;
		panelEl.style.color = isDarkPage ? '#9a9a9a' : '#6a6a6a';
		panelEl.append(el('h2', 'panel-title', panel.title));

		// Ladder strip: every colour at Body thickness, side by side, for a direct rank check.
		const strip = el('div', 'ladder');
		strip.append(strokeSvg(panel.defaultInk, 4, 101, 70, 44));
		for (const id of CHROMATIC_IDS) strip.append(strokeSvg(panel.strokeFor(state.resolved[id]), 4, 101, 70, 44));
		panelEl.append(strip);

		// One row per colour at the real pen thicknesses.
		const rows = el('div', 'rows');
		const defaultRow = el('div', 'row');
		defaultRow.append(el('span', 'row-label', 'Default'));
		for (const size of STROKE_SIZES) defaultRow.append(strokeSvg(panel.defaultInk, size, 7, 120, 40));
		rows.append(defaultRow);
		for (const id of CHROMATIC_IDS) {
			const resolved = state.resolved[id];
			const row = el('div', 'row');
			const label = el('span', 'row-label', PEN_COLOR_PALETTE[id].label);
			const measured = panel.dominanceFor(resolved);
			label.title = `${panel.strokeFor(resolved)} · dominance ${measured.toFixed(1)}`;
			row.append(label);
			for (const size of STROKE_SIZES) row.append(strokeSvg(panel.strokeFor(resolved), size, 13 + id.length * 7, 120, 40));
			const value = el('span', 'row-value', measured.toFixed(0));
			row.append(value);
			rows.append(row);
		}
		panelEl.append(rows);

		// In context: lines of Default writing with one coloured phrase each.
		const note = el('div', 'note');
		CHROMATIC_IDS.forEach((id, index) => {
			const line = el('div', 'note-line');
			line.append(strokeSvg(panel.defaultInk, 4, 300 + index, 110, 34));
			line.append(strokeSvg(panel.strokeFor(state.resolved[id]), 4, 400 + index, 90, 34));
			line.append(strokeSvg(panel.defaultInk, 4, 500 + index, 80, 34));
			note.append(line);
		});
		panelEl.append(note);
		container.append(panelEl);
	}
}

function renderControls(container: HTMLElement, onChange: () => void): void {
	container.replaceChildren();
	const table = el('table', 'controls');
	const head = el('tr');
	head.append(el('th', undefined, 'Colour'));
	for (const tunable of TUNABLES) head.append(el('th', undefined, tunable.label));
	table.append(head);

	for (const id of CHROMATIC_IDS) {
		const row = el('tr');
		const swatch = el('td', 'swatch-cell');
		const dot = el('span', 'swatch');
		dot.style.background = state.resolved[id].lightCss;
		const darkDot = el('span', 'swatch');
		darkDot.style.background = state.resolved[id].darkCss;
		swatch.append(dot, darkDot, el('span', undefined, PEN_COLOR_PALETTE[id].label));
		row.append(swatch);

		for (const tunable of TUNABLES) {
			const cell = el('td');
			const input = el('input');
			input.type = 'range';
			input.min = String(tunable.min);
			input.max = String(tunable.max);
			input.step = String(tunable.step);
			input.value = String(state.palette[id][tunable.key]);
			const readout = el('span', 'readout', formatValue(state.palette[id][tunable.key], tunable.step));
			input.addEventListener('input', () => {
				state.palette[id][tunable.key] = Number(input.value);
				readout.textContent = formatValue(state.palette[id][tunable.key], tunable.step);
				onChange();
			});
			cell.append(input, readout);
			row.append(cell);
		}
		table.append(row);
	}
	container.append(table);
}

function formatValue(value: number, step: number): string {
	return step < 1 ? value.toFixed(3) : value.toFixed(0);
}

function orderWarning(): string | null {
	const rungs = CHROMATIC_IDS.map((id) => state.palette[id].dominance);
	for (let i = 1; i < rungs.length; i++) {
		if (rungs[i - 1] - rungs[i] < 8) {
			return `${PEN_COLOR_PALETTE[CHROMATIC_IDS[i - 1]].label} and ${PEN_COLOR_PALETTE[CHROMATIC_IDS[i]].label} are fewer than 8 apart (the tests require 8 and keep this order).`;
		}
	}
	return null;
}

function paletteSnippet(): string {
	return CHROMATIC_IDS.map((id) => {
		const e = state.palette[id];
		return `${id}: dominance ${e.dominance}, lightHueDeg ${e.lightHueDeg}, darkHueDeg ${e.darkHueDeg}, lightChroma ${e.lightChroma}, darkChroma ${e.darkChroma}`;
	}).join('\n');
}

function main(): void {
	const app = document.getElementById('app');
	if (!app) return;

	const header = el('header');
	header.append(el('h1', undefined, 'Pen colour calibration'));
	header.append(el('p', 'hint', 'Each colour should feel equally dominant, relative to the others, in every panel. Hover a row label for its shade. Numbers are measured dominance; they should match the rung.'));

	const toolbar = el('div', 'toolbar');
	const scaleLabel = el('label', undefined, 'Stroke scale ');
	const scaleInput = el('input');
	scaleInput.type = 'range';
	scaleInput.min = '0.5';
	scaleInput.max = '2.5';
	scaleInput.step = '0.1';
	scaleInput.value = '1';
	scaleLabel.append(scaleInput);
	const copyBtn = el('button', undefined, 'Copy values');
	const resetBtn = el('button', undefined, 'Reset to shipped');
	toolbar.append(scaleLabel, copyBtn, resetBtn);
	header.append(toolbar);

	const warning = el('p', 'warning');
	const controls = el('div', 'controls-wrap');
	const panels = el('div', 'panels');
	app.append(header, warning, controls, panels);

	const rerender = () => {
		resolveAll();
		renderPanels(panels);
		const message = orderWarning();
		warning.textContent = message ?? '';
		warning.hidden = !message;
		savePalette();
	};
	const rerenderAll = () => {
		rerender();
		renderControls(controls, rerender);
	};

	scaleInput.addEventListener('input', () => {
		state.strokeScale = Number(scaleInput.value);
		renderPanels(panels);
	});
	copyBtn.addEventListener('click', () => {
		void navigator.clipboard?.writeText(paletteSnippet()).then(() => {
			copyBtn.textContent = 'Copied';
			window.setTimeout(() => { copyBtn.textContent = 'Copy values'; }, 1200);
		});
	});
	resetBtn.addEventListener('click', () => {
		state.palette = cloneShippedPalette();
		rerenderAll();
	});

	rerenderAll();
}

main();
