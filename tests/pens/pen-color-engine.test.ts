import { describe, expect, test } from '@jest/globals';
import {
	hexContrastRatio,
	resolvePenColor,
	resolvePenContrastForPreviewMode,
} from 'src/pens/pen-color-engine';
import {
	PEN_COLOR_IDS,
	type PenColorId,
} from 'src/pens/pen-types';

const CHROMATIC_COLORS: PenColorId[] = PEN_COLOR_IDS.filter((id) => id !== 'neutral');

describe('pen-color-engine', () => {
	test('chromatic palette has wide, optically spaced grayscale lightness steps in light mode', () => {
		const luminances = CHROMATIC_COLORS.map((colorId) => ({
			colorId,
			lStar: resolvePenColor(colorId).lightGrayscaleLStar,
		}));

		for (let i = 1; i < luminances.length; i++) {
			const prev = luminances[i - 1];
			const curr = luminances[i];
			expect(curr.lStar).toBeGreaterThan(prev.lStar + 6.5);
		}
	});

	test('all 6 colours have wide, optically spaced grayscale lightness steps in dark mode (same contrast order)', () => {
		// In dark mode, brighter L* = higher contrast, so order descends from Default -> Blue -> ... -> Yellow.
		const luminances = PEN_COLOR_IDS.map((colorId) => ({
			colorId,
			lStar: resolvePenColor(colorId).darkGrayscaleLStar,
		}));

		for (let i = 1; i < luminances.length; i++) {
			const prev = luminances[i - 1];
			const curr = luminances[i];
			expect(prev.lStar).toBeGreaterThan(curr.lStar + 5.5);
		}
	});

	test('contrast order is identical across Light, Dark, and Grayscale modes', () => {
		for (const mode of ['light', 'dark', 'grayscale'] as const) {
			// Colours must never swap rank between modes (docs/pen-colour-hierarchy.md).
			const contrasts = PEN_COLOR_IDS.map((colorId) =>
				resolvePenContrastForPreviewMode({ colorId }, mode),
			);
			for (let i = 1; i < contrasts.length; i++) {
				expect(contrasts[i - 1]).toBeGreaterThan(contrasts[i]);
			}
		}
	});

	test('wide-gamut dark colours keep the shared order and stay legible', () => {
		const darkBgLuminance = 0.0129; // #1e1e1e
		const luminances = PEN_COLOR_IDS.map((colorId) => resolvePenColor(colorId).darkP3Luminance);
		for (let i = 1; i < luminances.length; i++) {
			expect(luminances[i - 1]).toBeGreaterThan(luminances[i]);
		}
		for (const colorId of CHROMATIC_COLORS) {
			const resolved = resolvePenColor(colorId);
			expect(resolved.darkP3Css).toMatch(/^color\(display-p3 [\d.]+ [\d.]+ [\d.]+\)$/);
			expect((resolved.darkP3Luminance + 0.05) / (darkBgLuminance + 0.05)).toBeGreaterThan(3.5);
		}
	});

	test('all light-mode paper colours and dark-mode adapted colours stay legible against their page backgrounds', () => {
		for (const colorId of CHROMATIC_COLORS) {
			const resolved = resolvePenColor(colorId);
			expect(hexContrastRatio(resolved.paperHex, '#ffffff')).toBeGreaterThan(2.0);
			expect(hexContrastRatio(resolved.darkCss, '#1e1e1e')).toBeGreaterThan(3.5);
		}
	});

	test('Default ink uses Obsidian text variable and print-safe black paper hex', () => {
		const resolved = resolvePenColor('neutral');
		expect(resolved.paperHex).toBe('#000000');
		expect(resolved.lightCss).toBe('var(--text-normal)');
		expect(resolved.darkCss).toBe('var(--text-normal)');
		expect(resolved.grayscaleLightHex).toBe('#000000');
		expect(resolved.grayscaleDarkHex).toBe('#ffffff');
	});
});
