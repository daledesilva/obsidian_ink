import {
	DEFAULT_CONTENT_COLOUR_PRIMARY_STROKE,
} from 'src/default-content-colours';
import {
	apcaContrastMagnitude,
	hexToLinearSrgb,
	linearRgbLuminance,
	perceivedDominance,
	type LinearRgb,
	type RgbSpace,
} from './pen-dominance';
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
	/** Most OKLCH chroma allowed in light mode; the solver uses as much as the rung permits. */
	lightChroma: number;
	/** Most OKLCH chroma allowed in dark mode; the solver uses as much as the rung permits. */
	darkChroma: number;
	/**
	 * Target perceived dominance (see `pen-dominance.ts`) shared by every mode. Each mode's shade
	 * is solved to land on this rung, so a colour feels equally dominant in Light, Dark and Grayscale.
	 */
	dominance: number;
}

/**
 * 6-colour spectrum on one dominance ladder shared by Light, Dark, and Grayscale modes.
 * Colours must never swap rank between modes (see docs/pen-colour-hierarchy.md):
 * Default > Red > Blue > Green > Yellow > Purple.
 *
 * Shades are not hand-picked. For each mode, `resolvePenColor` solves the lightness (and, if
 * needed, reduces chroma) so the colour's perceived dominance against that mode's page equals its
 * rung. Hue and maximum chroma are the only per-colour styling inputs.
 */
export const PEN_COLOR_PALETTE: Record<PenColorId, PenColorPaletteEntry> = {
	neutral: {
		id: 'neutral',
		label: 'Default',
		lightHueDeg: 0,
		darkHueDeg: 0,
		lightChroma: 0,
		darkChroma: 0,
		// Default follows the theme's text colour; this rung is only nominal.
		dominance: 100,
	},
	red: {
		id: 'red',
		label: 'Red',
		lightHueDeg: 25,
		darkHueDeg: 27,
		lightChroma: 0.3,
		darkChroma: 0.3,
		dominance: 68,
	},
	blue: {
		id: 'blue',
		label: 'Blue',
		lightHueDeg: 255,
		darkHueDeg: 240,
		lightChroma: 0.3,
		darkChroma: 0.3,
		dominance: 59,
	},
	green: {
		id: 'green',
		label: 'Green',
		lightHueDeg: 146,
		darkHueDeg: 148,
		lightChroma: 0.3,
		darkChroma: 0.3,
		dominance: 50,
	},
	// Amber-leaning yellow: far richer than olive at the dimmer dark-mode slot.
	yellow: {
		id: 'yellow',
		label: 'Yellow',
		lightHueDeg: 78,
		darkHueDeg: 75,
		lightChroma: 0.3,
		darkChroma: 0.3,
		dominance: 41,
	},
	purple: {
		id: 'purple',
		label: 'Purple',
		lightHueDeg: 300,
		darkHueDeg: 298,
		lightChroma: 0.3,
		darkChroma: 0.3,
		dominance: 32,
	},
};

export const PEN_COLOR_PALETTE_LIST: readonly PenColorPaletteEntry[] = PEN_COLOR_IDS.map(
	(colorId) => PEN_COLOR_PALETTE[colorId],
);

/** Page colours each mode's dominance is solved against. */
export const PEN_DOMINANCE_PAGE_HEX = {
	light: '#ffffff',
	dark: '#1e1e1e',
} as const;

/**
 * Minimum plain APCA contrast (no saturation boost) a coloured stroke must keep, so a colour that
 * only "looks" dominant through saturation still stays readable. Below it, the solver trades
 * chroma for lightness.
 */
export const PEN_MIN_PLAIN_CONTRAST = 25;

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
	 * Wide-gamut (Display P3) dark-mode colour, solved to the same rung with chroma allowed up to the
	 * P3 gamut edge. Used only on screens matching `(color-gamut: p3)`.
	 */
	darkP3Css: string;
	/** Relative luminance (0..1) of `darkP3Css`. */
	darkP3Luminance: number;
	/** Crisp achromatic hex for Light high-contrast grayscale / e-ink mode. */
	grayscaleLightHex: string;
	/** Crisp achromatic hex for Dark high-contrast grayscale / e-ink mode. */
	grayscaleDarkHex: string;
	/** Contrasting foreground hex for swatch text/icons in Light grayscale mode. */
	grayscaleLightFgHex: string;
	/** Contrasting foreground hex for swatch text/icons in Dark grayscale mode. */
	grayscaleDarkFgHex: string;
	/** CIE L* (0-100) of the light grayscale colour. */
	lightGrayscaleLStar: number;
	/** CIE L* (0-100) of the dark grayscale colour. */
	darkGrayscaleLStar: number;
}

const NEUTRAL_DARK_PREVIEW_HEX = '#e6e6e6';

/** Picks either dark ink or white for maximum contrast against a solid swatch background. */
export function pickContrastingForegroundHex(backgroundHex: string): '#111111' | '#ffffff' {
	const whiteContrast = hexContrastRatio(backgroundHex, '#ffffff');
	const darkContrast = hexContrastRatio(backgroundHex, '#111111');
	return darkContrast >= whiteContrast ? '#111111' : '#ffffff';
}

type DominancePolarity = 'light' | 'dark';

interface SolvedShade {
	rgb: LinearRgb;
	space: RgbSpace;
}

function plainContrast(rgb: LinearRgb, space: RgbSpace, pageHex: string): number {
	return apcaContrastMagnitude(
		linearRgbLuminance(rgb, space),
		linearRgbLuminance(hexToLinearSrgb(pageHex), 'srgb'),
	);
}

/**
 * Finds the OKLCH lightness at which a hue/chroma reaches `targetDominance` on a page. Darker is
 * more dominant on a light page and brighter on a dark page, so dominance is monotonic in L.
 */
function solveLightnessForDominance(
	toRgb: (lightness: number) => LinearRgb,
	space: RgbSpace,
	targetDominance: number,
	polarity: DominancePolarity,
): LinearRgb {
	const pageHex = PEN_DOMINANCE_PAGE_HEX[polarity];
	let low = 0.02;
	let high = 0.99;
	for (let step = 0; step < 32; step++) {
		const mid = (low + high) * 0.5;
		const dominance = perceivedDominance(toRgb(mid), space, pageHex);
		const shouldGoLighter = polarity === 'light' ? dominance > targetDominance : dominance < targetDominance;
		if (shouldGoLighter) {
			low = mid;
		} else {
			high = mid;
		}
	}
	return toRgb((low + high) * 0.5);
}

/**
 * Solves the richest shade of a hue that lands on `targetDominance`: starts at the maximum chroma
 * and only gives chroma back if the result would fall below the plain-contrast legibility floor.
 */
function solvePenShade(
	hueDeg: number,
	maxChroma: number,
	targetDominance: number,
	polarity: DominancePolarity,
	space: RgbSpace,
): SolvedShade {
	const pageHex = PEN_DOMINANCE_PAGE_HEX[polarity];
	const chromaStep = 0.005;
	let fallback: LinearRgb | null = null;
	for (let chroma = maxChroma; chroma >= 0; chroma -= chromaStep) {
		const toRgb = (lightness: number): LinearRgb => (
			space === 'srgb'
				? hexToLinearSrgb(oklchToGamutMappedHex(lightness, chroma, hueDeg))
				: oklchToGamutMappedDisplayP3(lightness, chroma, hueDeg).linear
		);
		const rgb = solveLightnessForDominance(toRgb, space, targetDominance, polarity);
		fallback = rgb;
		if (plainContrast(rgb, space, pageHex) >= PEN_MIN_PLAIN_CONTRAST) {
			return { rgb, space };
		}
	}
	return { rgb: fallback ?? { r: 0, g: 0, b: 0 }, space };
}

/** Solves the gray whose plain contrast against the page equals `targetDominance`. */
function solveGrayHexForDominance(targetDominance: number, polarity: DominancePolarity): string {
	const toRgb = (lightness: number): LinearRgb => hexToLinearSrgb(cieLStarToGrayHex(lightness * 100));
	return linearSrgbToHex(solveLightnessForDominance(toRgb, 'srgb', targetDominance, polarity));
}

function linearSrgbToHex(rgb: LinearRgb): string {
	const r = Math.round(linearToSrgbChannel(clamp(rgb.r, 0, 1)) * 255);
	const g = Math.round(linearToSrgbChannel(clamp(rgb.g, 0, 1)) * 255);
	const b = Math.round(linearToSrgbChannel(clamp(rgb.b, 0, 1)) * 255);
	return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

function linearDisplayP3ToCss(rgb: LinearRgb): string {
	// Display P3 shares sRGB's transfer curve, so the same encoding applies.
	const channel = (value: number) => linearToSrgbChannel(clamp(value, 0, 1)).toFixed(4);
	return `color(display-p3 ${channel(rgb.r)} ${channel(rgb.g)} ${channel(rgb.b)})`;
}

const resolvedPenColorCache = new Map<PenColorId, ResolvedPenColors>();

/**
 * Resolves all themed colour representations for a `colorId`, solving each mode's shade onto the
 * colour's dominance rung. Results are cached; the palette is static.
 */
export function resolvePenColor(colorId: PenColorId): ResolvedPenColors {
	const cached = resolvedPenColorCache.get(colorId);
	if (cached) return cached;

	const resolved = colorId === 'neutral' ? resolveNeutralPenColor() : solvePenColorEntry(PEN_COLOR_PALETTE[colorId]);
	resolvedPenColorCache.set(colorId, resolved);
	return resolved;
}

function resolveNeutralPenColor(): ResolvedPenColors {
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

/** Solves every mode's shade for one palette entry (uncached; used by the calibration sheet). */
export function solvePenColorEntry(entry: PenColorPaletteEntry): ResolvedPenColors {
	const light = solvePenShade(entry.lightHueDeg, entry.lightChroma, entry.dominance, 'light', 'srgb');
	const dark = solvePenShade(entry.darkHueDeg, entry.darkChroma, entry.dominance, 'dark', 'srgb');
	const darkP3 = solvePenShade(entry.darkHueDeg, entry.darkChroma, entry.dominance, 'dark', 'display-p3');

	const lightHex = linearSrgbToHex(light.rgb);
	const darkHex = linearSrgbToHex(dark.rgb);
	const grayscaleLightHex = solveGrayHexForDominance(entry.dominance, 'light');
	const grayscaleDarkHex = solveGrayHexForDominance(entry.dominance, 'dark');

	return {
		paperHex: lightHex,
		lightCss: lightHex,
		darkCss: darkHex,
		lightFgCss: pickContrastingForegroundHex(lightHex),
		darkFgCss: pickContrastingForegroundHex(darkHex),
		darkP3Css: linearDisplayP3ToCss(darkP3.rgb),
		darkP3Luminance: linearRgbLuminance(darkP3.rgb, 'display-p3'),
		grayscaleLightHex,
		grayscaleDarkHex,
		grayscaleLightFgHex: pickContrastingForegroundHex(grayscaleLightHex),
		grayscaleDarkFgHex: pickContrastingForegroundHex(grayscaleDarkHex),
		lightGrayscaleLStar: hexToCieLStar(grayscaleLightHex),
		darkGrayscaleLStar: hexToCieLStar(grayscaleDarkHex),
	};
}

export type PenDominanceMode = 'light' | 'dark' | 'darkP3' | 'grayscaleLight' | 'grayscaleDark';

/** Measures a resolved pen colour's perceived dominance in one mode (for tests and tooling). */
export function measurePenDominance(colorId: PenColorId, mode: PenDominanceMode): number {
	const resolved = resolvePenColor(colorId);
	switch (mode) {
		case 'light':
			return perceivedDominance(hexToLinearSrgb(resolved.lightCss), 'srgb', PEN_DOMINANCE_PAGE_HEX.light);
		case 'dark':
			return perceivedDominance(hexToLinearSrgb(resolved.darkCss), 'srgb', PEN_DOMINANCE_PAGE_HEX.dark);
		case 'darkP3':
			return perceivedDominance(parseDisplayP3Css(resolved.darkP3Css), 'display-p3', PEN_DOMINANCE_PAGE_HEX.dark);
		case 'grayscaleLight':
			return perceivedDominance(hexToLinearSrgb(resolved.grayscaleLightHex), 'srgb', PEN_DOMINANCE_PAGE_HEX.light);
		case 'grayscaleDark':
			return perceivedDominance(hexToLinearSrgb(resolved.grayscaleDarkHex), 'srgb', PEN_DOMINANCE_PAGE_HEX.dark);
	}
}

/** Measures a resolved pen colour's plain APCA contrast (no saturation boost) in light or dark mode. */
export function measurePenPlainContrast(colorId: PenColorId, mode: DominancePolarity): number {
	const resolved = resolvePenColor(colorId);
	const hex = mode === 'light' ? resolved.lightCss : resolved.darkCss;
	return plainContrast(hexToLinearSrgb(hex), 'srgb', PEN_DOMINANCE_PAGE_HEX[mode]);
}

function parseDisplayP3Css(css: string): LinearRgb {
	const [r, g, b] = (css.match(/[\d.]+/g) ?? []).slice(1).map((value) => srgbChannelToLinear(Number(value)));
	return { r: r ?? 0, g: g ?? 0, b: b ?? 0 };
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

/** Perceived dominance of a pen against a preview mode's surface (higher = more dominant). */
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
	return perceivedDominance(hexToLinearSrgb(strokeHex), 'srgb', PEN_PREVIEW_BACKGROUND_HEX[mode]);
}


// OKLCH -> sRGB perceptual math (Björn Ottosson's Oklab specification)
///////////////////////////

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
): { css: string; luminance: number; linear: LinearRgb } {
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
		linear: { r, g, b },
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
