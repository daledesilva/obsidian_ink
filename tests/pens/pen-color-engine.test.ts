import { describe, expect, test } from '@jest/globals';
import {
	PEN_COLOR_PALETTE,
	PEN_MIN_PLAIN_CONTRAST,
	measurePenDominance,
	measurePenPlainContrast,
	resolvePenColor,
	resolvePenContrastForPreviewMode,
	type PenDominanceMode,
} from 'src/pens/pen-color-engine';
import {
	PEN_COLOR_IDS,
	type PenColorId,
} from 'src/pens/pen-types';

const CHROMATIC_COLORS: PenColorId[] = PEN_COLOR_IDS.filter((id) => id !== 'neutral');
const ALL_MODES: PenDominanceMode[] = ['light', 'dark', 'darkP3', 'grayscaleLight', 'grayscaleDark'];

// How closely a solved shade must land on its rung (APCA Lc units; 8-bit rounding adds ~1).
const RUNG_TOLERANCE = 1.5;

describe('pen-color-engine', () => {
	test('dominance rungs follow the shared colour order with clear steps', () => {
		// Colours must never swap rank between modes (docs/pen-colour-hierarchy.md).
		const rungs = CHROMATIC_COLORS.map((colorId) => PEN_COLOR_PALETTE[colorId].dominance);
		for (let i = 1; i < rungs.length; i++) {
			expect(rungs[i - 1] - rungs[i]).toBeGreaterThanOrEqual(8);
		}
	});

	test('every colour lands on its dominance rung in every mode', () => {
		for (const colorId of CHROMATIC_COLORS) {
			const rung = PEN_COLOR_PALETTE[colorId].dominance;
			for (const mode of ALL_MODES) {
				expect(Math.abs(measurePenDominance(colorId, mode) - rung)).toBeLessThan(RUNG_TOLERANCE);
			}
		}
	});

	test('perceived order is identical across Light, Dark, and Grayscale modes', () => {
		for (const mode of ALL_MODES) {
			const dominances = CHROMATIC_COLORS.map((colorId) => measurePenDominance(colorId, mode));
			for (let i = 1; i < dominances.length; i++) {
				expect(dominances[i - 1]).toBeGreaterThan(dominances[i]);
			}
		}
		for (const mode of ['light', 'dark', 'grayscale'] as const) {
			const contrasts = PEN_COLOR_IDS.map((colorId) =>
				resolvePenContrastForPreviewMode({ colorId }, mode),
			);
			for (let i = 1; i < contrasts.length; i++) {
				expect(contrasts[i - 1]).toBeGreaterThan(contrasts[i]);
			}
		}
	});

	test('grayscale levels stay far enough apart to tell pens apart on e-ink', () => {
		const lightLStars = CHROMATIC_COLORS.map((colorId) => resolvePenColor(colorId).lightGrayscaleLStar);
		const darkLStars = CHROMATIC_COLORS.map((colorId) => resolvePenColor(colorId).darkGrayscaleLStar);
		for (let i = 1; i < CHROMATIC_COLORS.length; i++) {
			expect(lightLStars[i] - lightLStars[i - 1]).toBeGreaterThan(5);
			expect(darkLStars[i - 1] - darkLStars[i]).toBeGreaterThan(5);
		}
	});

	test('coloured strokes keep a readable plain contrast even where saturation does the work', () => {
		for (const colorId of CHROMATIC_COLORS) {
			expect(measurePenPlainContrast(colorId, 'light')).toBeGreaterThanOrEqual(PEN_MIN_PLAIN_CONTRAST - 1);
			expect(measurePenPlainContrast(colorId, 'dark')).toBeGreaterThanOrEqual(PEN_MIN_PLAIN_CONTRAST - 1);
		}
	});

	test('wide-gamut dark colours are valid Display P3 CSS', () => {
		for (const colorId of CHROMATIC_COLORS) {
			expect(resolvePenColor(colorId).darkP3Css).toMatch(/^color\(display-p3 [\d.]+ [\d.]+ [\d.]+\)$/);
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
