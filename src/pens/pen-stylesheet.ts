import { resolvePenColor } from './pen-color-engine';
import {
	PEN_COLOR_IDS,
	getInkPenClassName,
	getInkPenColorClassName,
	getInkPenSwatchCssVarName,
	getInkPenSwatchFgCssVarName,
	type InkPenDefinition,
} from './pen-types';

////////
////////

const INK_STROKE_SURFACES = ':is(.ddc_ink_writing-embed-preview, .ddc_ink_drawing-embed-preview, .ink-svg-canvas)';

/** Tracks each mounted document's constructable CSSStyleSheet (main window + popout windows). */
const mountedSheetsByDocument = new Map<Document, CSSStyleSheet>();

/**
 * Generates CSS rules for:
 * 1. Palette colour fallbacks (so strokes from deleted pens or shared vaults stay themed).
 * 2. Active user pen IDs (higher specificity so editing a pen updates all matching strokes live).
 * 3. Toolbar swatch custom properties per pen across Light, Dark, and Grayscale screen modes.
 * 4. Display P3 dark-mode overrides for wide-gamut screens (same lightness, richer chroma).
 */
export function buildInkPenStylesheetCss(pens: readonly InkPenDefinition[]): string {
	const lightRules: string[] = [];
	const darkRules: string[] = [];
	const grayscaleLightRules: string[] = [];
	const grayscaleDarkRules: string[] = [];
	// Wide-gamut overrides for dark mode. Grayscale rules stay more specific, so e-ink is unaffected.
	const darkP3Rules: string[] = [];

	// Layer 1: Palette fallback rules for all curated colours.
	for (const colorId of PEN_COLOR_IDS) {
		const colorClass = getInkPenColorClassName(colorId);
		const resolved = resolvePenColor(colorId);
		const selector = `${INK_STROKE_SURFACES} path.${colorClass}`;

		lightRules.push(`${selector} { --ink-stroke-fill: ${resolved.lightCss}; }`);
		darkRules.push(`body.theme-dark ${selector} { --ink-stroke-fill: ${resolved.darkCss}; }`);
		darkP3Rules.push(`body.theme-dark ${selector} { --ink-stroke-fill: ${resolved.darkP3Css}; }`);
		grayscaleLightRules.push(
			`body.ddc_ink_style-for-grayscale-screen ${selector} { --ink-stroke-fill: ${resolved.grayscaleLightHex}; }`,
		);
		grayscaleDarkRules.push(
			`body.theme-dark.ddc_ink_style-for-grayscale-screen ${selector} { --ink-stroke-fill: ${resolved.grayscaleDarkHex}; }`,
		);
	}

	// Layer 2: Active pen ID rules (strictly higher specificity than Layer 1).
	const lightSwatchVars: string[] = [];
	const darkSwatchVars: string[] = [];
	const darkP3SwatchVars: string[] = [];
	const grayscaleLightSwatchVars: string[] = [];
	const grayscaleDarkSwatchVars: string[] = [];

	for (const pen of pens) {
		const penClass = getInkPenClassName(pen.id);
		const swatchVar = getInkPenSwatchCssVarName(pen.id);
		const swatchFgVar = getInkPenSwatchFgCssVarName(pen.id);
		const resolved = resolvePenColor(pen.colorId);
		const selector = `${INK_STROKE_SURFACES} path.ink-type-stroke.ink-color-primary.${penClass}`;

		lightRules.push(`${selector} { --ink-stroke-fill: ${resolved.lightCss}; }`);
		darkRules.push(`body.theme-dark ${selector} { --ink-stroke-fill: ${resolved.darkCss}; }`);
		darkP3Rules.push(`body.theme-dark ${selector} { --ink-stroke-fill: ${resolved.darkP3Css}; }`);
		grayscaleLightRules.push(
			`body.ddc_ink_style-for-grayscale-screen ${selector} { --ink-stroke-fill: ${resolved.grayscaleLightHex}; }`,
		);
		grayscaleDarkRules.push(
			`body.theme-dark.ddc_ink_style-for-grayscale-screen ${selector} { --ink-stroke-fill: ${resolved.grayscaleDarkHex}; }`,
		);

		lightSwatchVars.push(`${swatchVar}: ${resolved.lightCss}; ${swatchFgVar}: ${resolved.lightFgCss};`);
		darkSwatchVars.push(`${swatchVar}: ${resolved.darkCss}; ${swatchFgVar}: ${resolved.darkFgCss};`);
		darkP3SwatchVars.push(`${swatchVar}: ${resolved.darkP3Css};`);
		grayscaleLightSwatchVars.push(`${swatchVar}: ${resolved.grayscaleLightHex}; ${swatchFgVar}: ${resolved.grayscaleLightFgHex};`);
		grayscaleDarkSwatchVars.push(`${swatchVar}: ${resolved.grayscaleDarkHex}; ${swatchFgVar}: ${resolved.grayscaleDarkFgHex};`);
	}

	const swatchBlocks = [
		`:root { ${lightSwatchVars.join(' ')} }`,
		`body.theme-dark { ${darkSwatchVars.join(' ')} }`,
		`body.ddc_ink_style-for-grayscale-screen { ${grayscaleLightSwatchVars.join(' ')} }`,
		`body.theme-dark.ddc_ink_style-for-grayscale-screen { ${grayscaleDarkSwatchVars.join(' ')} }`,
	];

	return [
		...swatchBlocks,
		...lightRules,
		...darkRules,
		...grayscaleLightRules,
		...grayscaleDarkRules,
		`@media (color-gamut: p3) { body.theme-dark { ${darkP3SwatchVars.join(' ')} } ${darkP3Rules.join(' ')} }`,
	].join('\n');
}

function getTargetWindowStyleSheetCtor(targetDoc: Document): (typeof CSSStyleSheet) | null {
	const win = targetDoc.defaultView as (Window & { CSSStyleSheet?: typeof CSSStyleSheet }) | null;
	const ctor = win?.CSSStyleSheet ?? (typeof CSSStyleSheet !== 'undefined' ? CSSStyleSheet : undefined);
	if (!ctor || typeof ctor.prototype?.replaceSync !== 'function') return null;
	if (!Array.isArray(targetDoc.adoptedStyleSheets)) return null;
	return ctor;
}

function upsertStylesheetInDocument(targetDoc: Document, cssText: string): void {
	const StyleSheetCtor = getTargetWindowStyleSheetCtor(targetDoc);
	if (!StyleSheetCtor) return;

	let sheet = mountedSheetsByDocument.get(targetDoc);
	if (!sheet) {
		sheet = new StyleSheetCtor();
		mountedSheetsByDocument.set(targetDoc, sheet);
	}
	sheet.replaceSync(cssText);

	if (!targetDoc.adoptedStyleSheets.includes(sheet)) {
		targetDoc.adoptedStyleSheets = [...targetDoc.adoptedStyleSheets, sheet];
	}
}

/**
 * Mounts or updates the dynamic pen stylesheet via constructable CSSStyleSheets
 * (no `<style>` DOM injection). Safe in environments without `adoptedStyleSheets`.
 */
export function applyInkPenStylesheet(pens: readonly InkPenDefinition[], doc?: Document): void {
	const cssText = buildInkPenStylesheetCss(pens);
	if (doc) {
		upsertStylesheetInDocument(doc, cssText);
		return;
	}

	if (typeof document !== 'undefined' && !mountedSheetsByDocument.has(document)) {
		upsertStylesheetInDocument(document, cssText);
	}

	for (const targetDoc of Array.from(mountedSheetsByDocument.keys())) {
		if (!targetDoc.defaultView || targetDoc.defaultView.closed) {
			mountedSheetsByDocument.delete(targetDoc);
			continue;
		}
		upsertStylesheetInDocument(targetDoc, cssText);
	}
}

/** Removes the plugin's constructable pen stylesheet from a document (or all documents on unload). */
export function removeInkPenStylesheet(doc?: Document): void {
	const detach = (targetDoc: Document) => {
		const sheet = mountedSheetsByDocument.get(targetDoc);
		if (sheet && Array.isArray(targetDoc.adoptedStyleSheets)) {
			targetDoc.adoptedStyleSheets = targetDoc.adoptedStyleSheets.filter((entry) => entry !== sheet);
		}
		mountedSheetsByDocument.delete(targetDoc);
	};

	if (doc) {
		detach(doc);
		return;
	}

	for (const targetDoc of Array.from(mountedSheetsByDocument.keys())) {
		detach(targetDoc);
	}
}
