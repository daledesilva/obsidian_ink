////////
////////

/**
 * Perceived dominance of a stroke colour against a page colour.
 *
 * Plain luminance contrast ignores that saturated colours look brighter than their luminance
 * (the Helmholtz–Kohlrausch effect), and that light-on-dark and dark-on-light contrast are not
 * perceived symmetrically. This combines both corrections into one score, so a pen colour can be
 * solved to feel equally dominant in Light, Dark, and Grayscale modes.
 *
 * 1. Fairchild & Pirrotta (1991) H–K correction turns the colour into the lightness of the gray
 *    that would look equally bright.
 * 2. APCA (the contrast model proposed for WCAG 3) scores that gray against the page, with
 *    separate curves for each polarity.
 *
 * Achromatic colours get no H–K boost, so for grayscale this reduces to plain APCA contrast.
 */

export interface LinearRgb {
	r: number;
	g: number;
	b: number;
}

export type RgbSpace = 'srgb' | 'display-p3';

type Matrix3 = readonly [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]];

const LINEAR_SRGB_TO_XYZ: Matrix3 = [
	[0.4123908, 0.3575843, 0.1804808],
	[0.2126390, 0.7151687, 0.0721923],
	[0.0193308, 0.1191948, 0.9505322],
];

const LINEAR_DISPLAY_P3_TO_XYZ: Matrix3 = [
	[0.4865709, 0.2656677, 0.1982173],
	[0.2289746, 0.6917385, 0.0792869],
	[0.0000000, 0.0451134, 1.0439444],
];

const D65_WHITE = { x: 0.95047, y: 1, z: 1.08883 };

// APCA 0.0.98G constants.
const APCA = {
	blackThreshold: 0.022,
	blackClampExponent: 1.414,
	normalBgExponent: 0.56,
	normalTextExponent: 0.57,
	reverseTextExponent: 0.62,
	reverseBgExponent: 0.65,
	scale: 1.14,
	lowOffset: 0.027,
	lowClip: 0.1,
	minDeltaY: 0.0005,
} as const;

function srgbChannelToLinear(channel: number): number {
	if (channel <= 0.04045) return channel / 12.92;
	return Math.pow((channel + 0.055) / 1.055, 2.4);
}

/** Parses `#rrggbb` into linear sRGB channels (0..1). */
export function hexToLinearSrgb(hex: string): LinearRgb {
	const normalized = hex.replace(/^#/, '');
	return {
		r: srgbChannelToLinear(Number.parseInt(normalized.slice(0, 2), 16) / 255),
		g: srgbChannelToLinear(Number.parseInt(normalized.slice(2, 4), 16) / 255),
		b: srgbChannelToLinear(Number.parseInt(normalized.slice(4, 6), 16) / 255),
	};
}

function linearRgbToXyz(rgb: LinearRgb, space: RgbSpace): { x: number; y: number; z: number } {
	const m = space === 'srgb' ? LINEAR_SRGB_TO_XYZ : LINEAR_DISPLAY_P3_TO_XYZ;
	return {
		x: m[0][0] * rgb.r + m[0][1] * rgb.g + m[0][2] * rgb.b,
		y: m[1][0] * rgb.r + m[1][1] * rgb.g + m[1][2] * rgb.b,
		z: m[2][0] * rgb.r + m[2][1] * rgb.g + m[2][2] * rgb.b,
	};
}

function labF(t: number): number {
	return t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116;
}

/** Relative luminance Y (0..1) of a linear RGB colour. */
export function linearRgbLuminance(rgb: LinearRgb, space: RgbSpace): number {
	return linearRgbToXyz(rgb, space).y;
}

/**
 * Helmholtz–Kohlrausch-corrected lightness (Fairchild & Pirrotta 1991): the CIE L* of the gray
 * that looks as bright as this colour. Equals plain L* for grays.
 */
export function hkCorrectedLightness(rgb: LinearRgb, space: RgbSpace): number {
	const xyz = linearRgbToXyz(rgb, space);
	const fx = labF(xyz.x / D65_WHITE.x);
	const fy = labF(xyz.y / D65_WHITE.y);
	const fz = labF(xyz.z / D65_WHITE.z);
	const lStar = 116 * fy - 16;
	const a = 500 * (fx - fy);
	const b = 200 * (fy - fz);
	const chroma = Math.hypot(a, b);
	const hueDeg = (Math.atan2(b, a) * 180) / Math.PI;
	const hueFactor = 0.116 * Math.abs(Math.sin((((hueDeg - 90) / 2) * Math.PI) / 180)) + 0.085;
	const lightnessFactor = 2.5 - 0.025 * lStar;
	return Math.min(100, lStar + lightnessFactor * hueFactor * chroma);
}

function lStarToLuminance(lStar: number): number {
	if (lStar <= 8) return lStar * (27 / 24389);
	const fy = (lStar + 16) / 116;
	return fy * fy * fy;
}

function softClampBlack(y: number): number {
	return y < APCA.blackThreshold ? y + Math.pow(APCA.blackThreshold - y, APCA.blackClampExponent) : y;
}

/** APCA lightness contrast magnitude (|Lc|, roughly 0..106) of a text luminance on a background. */
export function apcaContrastMagnitude(textY: number, bgY: number): number {
	const text = softClampBlack(Math.max(0, textY));
	const bg = softClampBlack(Math.max(0, bgY));
	if (Math.abs(bg - text) < APCA.minDeltaY) return 0;

	if (bg > text) {
		const sapc = (Math.pow(bg, APCA.normalBgExponent) - Math.pow(text, APCA.normalTextExponent)) * APCA.scale;
		return sapc < APCA.lowClip ? 0 : (sapc - APCA.lowOffset) * 100;
	}
	const sapc = (Math.pow(bg, APCA.reverseBgExponent) - Math.pow(text, APCA.reverseTextExponent)) * APCA.scale;
	return sapc > -APCA.lowClip ? 0 : -(sapc + APCA.lowOffset) * 100;
}

/** Perceived dominance of a stroke colour on a page: APCA contrast of its H–K-equivalent gray. */
export function perceivedDominance(stroke: LinearRgb, space: RgbSpace, pageHex: string): number {
	const equivalentGrayY = lStarToLuminance(hkCorrectedLightness(stroke, space));
	const pageY = linearRgbLuminance(hexToLinearSrgb(pageHex), 'srgb');
	return apcaContrastMagnitude(equivalentGrayY, pageY);
}
