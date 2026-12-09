import {
	DEFAULT_CONTENT_COLOUR_PRIMARY_STROKE,
} from 'src/default-content-colours';
import {
	PEN_COLOR_IDS,
	type InkPenDefinition,
	type PenColorId,
} from './pen-types';

////////
////////

export interface PenColorPaletteEntry {
	id: PenColorId;
	label: string;
	/** OKLCH hue angle in light mode (degrees). Ignored for achromatic default ink. */
	lightHueDeg: number;
	/** OKLCH hue angle in dark mode. */
	darkHueDeg: number;
	/** OKLCH chroma in light mode. */
	lightChroma: number;
	/** OKLCH chroma requested in dark mode; gamut mapping caps it at the most vivid in-gamut colour. */
	darkChroma: number;
	/** OKLCH lightness in light mode — optically spaced for maximum grayscale contrast separation. */
	lightL: number;
	/** OKLCH lightness in dark mode — optically spaced while keeping hues vivid and close to light mode. */
	darkL: number;
	/**
	 * Target CIE L* for the achromatic dark e-ink colour. Kept widely spaced (independent of the
	 * tighter coloured `darkL` steps) so grayscale hierarchy stays crisp.
	 */
	darkGrayscaleLStar: number;
}

/**
 * 6-colour spectrum calibrated for maximum optical grayscale contrast separation AND
 * one contrast hierarchy shared by Light, Dark, and Grayscale modes. Colours must never swap
 * rank between modes (see docs/pen-colour-hierarchy.md):
 * Default > Red > Blue > Green > Yellow > Purple.
 *
 * In Light mode, higher contrast = darker (lower CIE L*).
 * In Dark mode, higher contrast = brighter (higher CIE L*), preserving the exact same
 * visual hierarchy. Grayscale e-ink keeps ~6–8 CIE L* separation between adjacent colours, while
 * the coloured dark steps are tighter so each hue stays vivid.
 */
export const PEN_COLOR_PALETTE: Record<PenColorId, PenColorPaletteEntry> = {
	neutral: {
		id: 'neutral',
		label: 'Default',
		lightHueDeg: 0,
		darkHueDeg: 0,
		lightChroma: 0,
		darkChroma: 0,
		lightL: 0,
		darkL: 0.92,
		darkGrayscaleLStar: 91.3,
	},
	red: {
		id: 'red',
		label: 'Red',
		lightHueDeg: 25,
		darkHueDeg: 27,
		lightChroma: 0.2,
		darkChroma: 0.3,
		lightL: 0.533,
		darkL: 0.781,
		darkGrayscaleLStar: 81.6,
	},
	blue: {
		id: 'blue',
		label: 'Blue',
		lightHueDeg: 255,
		darkHueDeg: 240,
		lightChroma: 0.18,
		darkChroma: 0.3,
		lightL: 0.572,
		darkL: 0.727,
		darkGrayscaleLStar: 75.4,
	},
	green: {
		id: 'green',
		label: 'Green',
		lightHueDeg: 146,
		darkHueDeg: 148,
		lightChroma: 0.17,
		darkChroma: 0.3,
		lightL: 0.616,
		darkL: 0.678,
		darkGrayscaleLStar: 69.7,
	},
	// Amber-leaning yellow: far richer than olive at the dimmer dark-mode slot.
	yellow: {
		id: 'yellow',
		label: 'Yellow',
		lightHueDeg: 78,
		darkHueDeg: 75,
		lightChroma: 0.17,
		darkChroma: 0.3,
		lightL: 0.703,
		darkL: 0.671,
		darkGrayscaleLStar: 64.0,
	},
	purple: {
		id: 'purple',
		label: 'Purple',
		lightHueDeg: 300,
		darkHueDeg: 298,
		lightChroma: 0.17,
		darkChroma: 0.3,
		lightL: 0.771,
		darkL: 0.653,
		darkGrayscaleLStar: 58.3,
	},
};

export const PEN_COLOR_PALETTE_LIST: readonly PenColorPaletteEntry[] = PEN_COLOR_IDS.map(
	(colorId) => PEN_COLOR_PALETTE[colorId],
);

export interface ResolvedPenColors {
	/** Baked light-mode paper colour for saved SVGs (print / external viewer safe). */
	paperHex: string;
	/** Live CSS fill colour for Obsidian Light themes. */
	lightCss: string;
	/** Live CSS fill colour for Obsidian Dark themes. */
	darkCss: string;
	/** Contrasting foreground CSS colour for swatch text/icons in Light themes. */
	lightFgCss: string;
	/** Contrasting foreground CSS colour for swatch text/icons in Dark themes. */
	darkFgCss: string;
	/**
	 * Wide-gamut (Display P3) dark-mode colour at the same OKLCH lightness and hue, with chroma
	 * pushed to the P3 gamut edge. Used only on screens matching `(color-gamut: p3)`.
	 */
	darkP3Css: string;
	/** Relative luminance (0..1) of `darkP3Css`, for checking it keeps the shared hierarchy. */
	darkP3Luminance: number;
	/** Crisp achromatic hex for Light high-contrast grayscale / e-ink mode. */
	grayscaleLightHex: string;
	/** Crisp achromatic hex for Dark high-contrast grayscale / e-ink mode. */
	grayscaleDarkHex: string;
	/** Contrasting foreground hex for swatch text/icons in Light grayscale mode. */
	grayscaleLightFgHex: string;
	/** Contrasting foreground hex for swatch text/icons in Dark grayscale mode. */
	grayscaleDarkFgHex: string;
	/** Perceived grayscale lightness (CIE L*, 0-100) of the light-mode colour. */
	lightGrayscaleLStar: number;
	/** Perceived grayscale lightness (CIE L*, 0-100) of the dark-mode colour. */
	darkGrayscaleLStar: number;
}

const NEUTRAL_DARK_PREVIEW_HEX = '#e6e6e6';

/** Picks either dark ink or white for maximum contrast against a solid swatch background. */
export function pickContrastingForegroundHex(backgroundHex: string): '#111111' | '#ffffff' {
	const whiteContrast = hexContrastRatio(backgroundHex, '#ffffff');
	const darkContrast = hexContrastRatio(backgroundHex, '#111111');
	return darkContrast >= whiteContrast ? '#111111' : '#ffffff';
}

/**
 * Resolves all themed colour representations for a `colorId`.
 */
export function resolvePenColor(colorId: PenColorId): ResolvedPenColors {
	if (colorId === 'neutral') {
		return {
			paperHex: DEFAULT_CONTENT_COLOUR_PRIMARY_STROKE,
			lightCss: 'var(--text-normal)',
			darkCss: 'var(--text-normal)',
			lightFgCss: 'var(--background-primary)',
			darkFgCss: 'var(--background-primary)',
			darkP3Css: 'var(--text-normal)',
			darkP3Luminance: hexToRelativeLuminance(NEUTRAL_DARK_PREVIEW_HEX),
			grayscaleLightHex: '#000000',
			grayscaleDarkHex: '#ffffff',
			grayscaleLightFgHex: '#ffffff',
			grayscaleDarkFgHex: '#000000',
			lightGrayscaleLStar: hexToCieLStar(DEFAULT_CONTENT_COLOUR_PRIMARY_STROKE),
			darkGrayscaleLStar: hexToCieLStar(NEUTRAL_DARK_PREVIEW_HEX),
		};
	}

	const entry = PEN_COLOR_PALETTE[colorId];
	const lightHex = oklchToGamutMappedHex(entry.lightL, entry.lightChroma, entry.lightHueDeg);
	const darkHex = oklchToGamutMappedHex(entry.darkL, entry.darkChroma, entry.darkHueDeg);
	const darkP3 = oklchToGamutMappedDisplayP3(entry.darkL, entry.darkChroma, entry.darkHueDeg);

	// Match exact CIE luminance for crisp achromatic e-ink rendering with zero dithering drift.
	const lightLStar = hexToCieLStar(lightHex);
	const grayscaleLightHex = cieLStarToGrayHex(lightLStar);
	const grayscaleDarkHex = cieLStarToGrayHex(entry.darkGrayscaleLStar);

	return {
		paperHex: lightHex,
		lightCss: lightHex,
		darkCss: darkHex,
		lightFgCss: pickContrastingForegroundHex(lightHex),
		darkFgCss: pickContrastingForegroundHex(darkHex),
		darkP3Css: darkP3.css,
		darkP3Luminance: darkP3.luminance,
		grayscaleLightHex,
		grayscaleDarkHex,
		grayscaleLightFgHex: pickContrastingForegroundHex(grayscaleLightHex),
		grayscaleDarkFgHex: pickContrastingForegroundHex(grayscaleDarkHex),
		lightGrayscaleLStar: lightLStar,
		darkGrayscaleLStar: hexToCieLStar(grayscaleDarkHex),
	};
}

/** Resolves concrete preview hexes (suitable for standalone modal preview cards). */
export function resolvePenPreviewHexes(pen: Pick<InkPenDefinition, 'colorId'>): {
	lightHex: string;
	darkHex: string;
	/** Display P3 dark colour, for screens matching `(color-gamut: p3)`. */
	darkP3Css: string;
	grayscaleLightHex: string;
	grayscaleDarkHex: string;
} {
	const resolved = resolvePenColor(pen.colorId);
	if (pen.colorId === 'neutral') {
		return {
			lightHex: resolved.paperHex,
			darkHex: NEUTRAL_DARK_PREVIEW_HEX,
			darkP3Css: NEUTRAL_DARK_PREVIEW_HEX,
			grayscaleLightHex: resolved.grayscaleLightHex,
			grayscaleDarkHex: resolved.grayscaleDarkHex,
		};
	}
	return {
		lightHex: resolved.paperHex,
		darkHex: resolved.darkCss,
		darkP3Css: resolved.darkP3Css,
		grayscaleLightHex: resolved.grayscaleLightHex,
		grayscaleDarkHex: resolved.grayscaleDarkHex,
	};
}

/** Resolves the baked paper-mode hex colour for a pen (stored in saved SVGs). */
export function resolvePenPaperColorHex(pen: Pick<InkPenDefinition, 'colorId'>): string {
	return resolvePenColor(pen.colorId).paperHex;
}

export type PenPreviewThemeMode = 'light' | 'dark' | 'grayscale';

export const PEN_PREVIEW_BACKGROUND_HEX: Record<PenPreviewThemeMode, string> = {
	light: '#ffffff',
	dark: '#1e1e1e',
	grayscale: '#f4f4f4',
};

/** Computes contrast ratio of a pen against a given preview mode's surface (higher = stronger contrast). */
export function resolvePenContrastForPreviewMode(
	pen: Pick<InkPenDefinition, 'colorId'>,
	mode: PenPreviewThemeMode,
): number {
	const hexes = resolvePenPreviewHexes(pen);
	const strokeHex = mode === 'dark'
		? hexes.darkHex
		: mode === 'grayscale'
			? hexes.grayscaleLightHex
			: hexes.lightHex;
	return hexContrastRatio(strokeHex, PEN_PREVIEW_BACKGROUND_HEX[mode]);
}


// OKLCH -> sRGB perceptual math (Björn Ottosson's Oklab specification)
///////////////////////////

interface LinearRgb {
	r: number;
	g: number;
	b: number;
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

function oklchToLinearSrgb(lightness: number, chroma: number, hueDeg: number): LinearRgb {
	const hueRad = (hueDeg * Math.PI) / 180;
	const a = chroma * Math.cos(hueRad);
	const b = chroma * Math.sin(hueRad);

	const lPrime = lightness + 0.3963377774 * a + 0.2158037573 * b;
	const mPrime = lightness - 0.1055613458 * a - 0.0638541728 * b;
	const sPrime = lightness - 0.0894841775 * a - 1.2914855480 * b;

	const l = lPrime * lPrime * lPrime;
	const m = mPrime * mPrime * mPrime;
	const s = sPrime * sPrime * sPrime;

	return {
		r: +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
		g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
		b: -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
	};
}

/** Checks a linear RGB triple sits inside the unit cube (works for sRGB or Display P3 primaries). */
function isWithinSrgbGamut(rgb: LinearRgb): boolean {
	const eps = 1e-6;
	return (
		rgb.r >= -eps && rgb.r <= 1 + eps
		&& rgb.g >= -eps && rgb.g <= 1 + eps
		&& rgb.b >= -eps && rgb.b <= 1 + eps
	);
}

/**
 * Converts OKLCH to an in-gamut sRGB hex colour by reducing chroma along constant
 * lightness and hue if the requested chroma exceeds sRGB bounds.
 */
export function oklchToGamutMappedHex(lightness: number, chroma: number, hueDeg: number): string {
	const clampedL = clamp(lightness, 0, 1);
	const clampedC = Math.max(0, chroma);

	let candidate = oklchToLinearSrgb(clampedL, clampedC, hueDeg);
	if (!isWithinSrgbGamut(candidate) && clampedC > 0) {
		let lowC = 0;
		let highC = clampedC;
		for (let step = 0; step < 18; step++) {
			const midC = (lowC + highC) * 0.5;
			const probe = oklchToLinearSrgb(clampedL, midC, hueDeg);
			if (isWithinSrgbGamut(probe)) {
				lowC = midC;
				candidate = probe;
			} else {
				highC = midC;
			}
		}
		candidate = oklchToLinearSrgb(clampedL, lowC, hueDeg);
	}

	const r = Math.round(linearToSrgbChannel(clamp(candidate.r, 0, 1)) * 255);
	const g = Math.round(linearToSrgbChannel(clamp(candidate.g, 0, 1)) * 255);
	const b = Math.round(linearToSrgbChannel(clamp(candidate.b, 0, 1)) * 255);

	return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

function linearSrgbToLinearDisplayP3(rgb: LinearRgb): LinearRgb {
	return {
		r: 0.8224621 * rgb.r + 0.1775380 * rgb.g,
		g: 0.0331941 * rgb.r + 0.9668058 * rgb.g,
		b: 0.0170827 * rgb.r + 0.0723974 * rgb.g + 0.9105199 * rgb.b,
	};
}

/**
 * Converts OKLCH to an in-gamut Display P3 CSS colour, reducing chroma along constant lightness
 * and hue until it fits the (wider) P3 gamut.
 */
export function oklchToGamutMappedDisplayP3(
	lightness: number,
	chroma: number,
	hueDeg: number,
): { css: string; luminance: number } {
	const clampedL = clamp(lightness, 0, 1);
	const toP3 = (c: number) => linearSrgbToLinearDisplayP3(oklchToLinearSrgb(clampedL, c, hueDeg));

	let candidate = toP3(Math.max(0, chroma));
	if (!isWithinSrgbGamut(candidate) && chroma > 0) {
		let lowC = 0;
		let highC = chroma;
		for (let step = 0; step < 18; step++) {
			const midC = (lowC + highC) * 0.5;
			if (isWithinSrgbGamut(toP3(midC))) {
				lowC = midC;
			} else {
				highC = midC;
			}
		}
		candidate = toP3(lowC);
	}

	const r = clamp(candidate.r, 0, 1);
	const g = clamp(candidate.g, 0, 1);
	const b = clamp(candidate.b, 0, 1);
	const channel = (value: number) => linearToSrgbChannel(value).toFixed(4);
	return {
		// Display P3 shares sRGB's transfer curve, so the same encoding applies.
		css: `color(display-p3 ${channel(r)} ${channel(g)} ${channel(b)})`,
		luminance: 0.2289746 * r + 0.6917385 * g + 0.0792869 * b,
	};
}

function cieLStarToGrayHex(lStar: number): string {
	const clampedLStar = clamp(lStar, 0, 100);
	const fy = (clampedLStar + 16) / 116;
	const linearY = clampedLStar <= 8
		? clampedLStar * (27 / 24389)
		: fy * fy * fy;
	const channel255 = Math.round(linearToSrgbChannel(clamp(linearY, 0, 1)) * 255);
	const byte = toHexByte(channel255);
	return `#${byte}${byte}${byte}`;
}

function linearToSrgbChannel(channel: number): number {
	if (channel <= 0.0031308) return 12.92 * channel;
	return 1.055 * Math.pow(channel, 1 / 2.4) - 0.055;
}

function srgbChannelToLinear(channel: number): number {
	if (channel <= 0.04045) return channel / 12.92;
	return Math.pow((channel + 0.055) / 1.055, 2.4);
}

function toHexByte(channel255: number): string {
	return clamp(Math.round(channel255), 0, 255).toString(16).padStart(2, '0');
}

/** Computes CIE relative luminance Y (0..1) from an sRGB hex colour. */
export function hexToRelativeLuminance(hex: string): number {
	const normalized = hex.replace(/^#/, '');
	const r = srgbChannelToLinear(Number.parseInt(normalized.slice(0, 2), 16) / 255);
	const g = srgbChannelToLinear(Number.parseInt(normalized.slice(2, 4), 16) / 255);
	const b = srgbChannelToLinear(Number.parseInt(normalized.slice(4, 6), 16) / 255);
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Computes CIE perceptual lightness L* (0..100) from an sRGB hex colour. */
export function hexToCieLStar(hex: string): number {
	const y = hexToRelativeLuminance(hex);
	if (y <= 216 / 24389) {
		return y * (24389 / 27);
	}
	return 116 * Math.cbrt(y) - 16;
}

/** Computes WCAG relative contrast ratio between two hex colours (1..21). */
export function hexContrastRatio(hexA: string, hexB: string): number {
	const lumA = hexToRelativeLuminance(hexA);
	const lumB = hexToRelativeLuminance(hexB);
	const lighter = Math.max(lumA, lumB);
	const darker = Math.min(lumA, lumB);
	return (lighter + 0.05) / (darker + 0.05);
}
