////////
////////

/** Curated 6-colour spectrum ordered from darkest to lightest perceptual luminosity. */
export type PenColorId =
	| 'neutral'
	| 'red'
	| 'blue'
	| 'green'
	| 'yellow'
	| 'purple';

export const PEN_COLOR_IDS: readonly PenColorId[] = [
	'neutral',
	'red',
	'blue',
	'green',
	'yellow',
	'purple',
] as const;

export const PEN_DISPLAY_ICON_IDS = [
	'comment',
	'quote',
	'x',
	'tick',
	'question',
	'exclamation',
	'warning',
	'star',
	'heart',
	'flag',
	'bookmark',
	'lightbulb',
	'arrow',
	'circle',
	'underline',
	'edit',
	'plus',
	'minus',
	'eye',
	'list',
	'caret',
	'clock',
] as const;

export type PenDisplayIconId = (typeof PEN_DISPLAY_ICON_IDS)[number];

/** Max characters for a text (non-icon) pen display. */
export const PEN_DISPLAY_MAX_LENGTH = 10;

export const PEN_DISPLAY_ICON_PREFIX = 'icon:';

export function makePenDisplayIconToken(iconId: PenDisplayIconId): string {
	return `${PEN_DISPLAY_ICON_PREFIX}${iconId}`;
}

export function parsePenDisplayIconId(display: string | undefined): PenDisplayIconId | null {
	if (!display) return null;
	return PEN_DISPLAY_ICON_IDS.find((iconId) => display === makePenDisplayIconToken(iconId)) ?? null;
}

export interface InkPenDefinition {
	/** Permanent stable unique identifier persisted on strokes and SVG classes. */
	id: string;
	/** Short toolbar display text (e.g. 'B', 'H1'; empty for none) or icon token ('icon:<id>', see PEN_DISPLAY_ICON_IDS). */
	display: string;
	/** User-editable display name (also recorded on strokes at authoring time). */
	name: string;
	/** Colour from the optically luminance-spaced spectrum. */
	colorId: PenColorId;
	/** Base stroke diameter in canvas units (4 matches the baseline Body pen). */
	size: number;
}

export interface InkPenPresetTemplate {
	name: string;
	display: string;
	colorId: PenColorId;
	size: number;
}

export const DEFAULT_BODY_PEN_ID = 'body';
export const DEFAULT_BODY_PEN_SIZE = 4;

export const PEN_MIN_SIZE = 1.5;
export const PEN_MAX_SIZE = 14;
export const PEN_SIZE_STEP = 0.5;

/**
 * Default pen types ordered with Body first (default selected), followed by
 * Bold, Heading 1, Heading 2, and Comment.
 */
export const DEFAULT_INK_PENS: readonly InkPenDefinition[] = [
	{
		id: DEFAULT_BODY_PEN_ID,
		display: '',
		name: 'Body',
		colorId: 'neutral',
		size: DEFAULT_BODY_PEN_SIZE,
	},
	{
		id: 'bold',
		display: 'B',
		name: 'Bold',
		colorId: 'neutral',
		size: 6.5,
	},
	{
		id: 'heading-1',
		display: 'H1',
		name: 'Heading 1',
		colorId: 'blue',
		size: 10.5,
	},
	{
		id: 'heading-2',
		display: 'H2',
		name: 'Heading 2',
		colorId: 'purple',
		size: 8,
	},
	{
		id: 'comment',
		display: makePenDisplayIconToken('comment'),
		name: 'Comment',
		colorId: 'green',
		size: 3.5,
	},
];

/**
 * Curated semantic preset names and their short toolbar display tokens.
 */
export const PRESET_PEN_TEMPLATES: readonly InkPenPresetTemplate[] = [
	{ name: 'Body', display: '', colorId: 'neutral', size: 4 },
	{ name: 'Bold', display: 'B', colorId: 'neutral', size: 6.5 },
	{ name: 'Heading 1', display: 'H1', colorId: 'blue', size: 10.5 },
	{ name: 'Heading 2', display: 'H2', colorId: 'purple', size: 8 },
	{ name: 'Heading 3', display: 'H3', colorId: 'green', size: 7 },
	{ name: 'Comment', display: makePenDisplayIconToken('comment'), colorId: 'green', size: 3.5 },
	{ name: 'Quote', display: makePenDisplayIconToken('quote'), colorId: 'purple', size: 4 },
	{ name: 'Correction', display: makePenDisplayIconToken('x'), colorId: 'red', size: 3.5 },
];

export function isPenColorId(candidate: unknown): candidate is PenColorId {
	return typeof candidate === 'string' && (PEN_COLOR_IDS as readonly string[]).includes(candidate);
}

export function clampInkPenSize(size: number): number {
	if (!Number.isFinite(size)) return DEFAULT_BODY_PEN_SIZE;
	const clamped = Math.min(PEN_MAX_SIZE, Math.max(PEN_MIN_SIZE, size));
	return Math.round(clamped / PEN_SIZE_STEP) * PEN_SIZE_STEP;
}

/** Converts any pen ID into a safe, stable CSS class suffix (`[a-z0-9_-]`). */
export function sanitizeInkPenClassToken(penId: string): string {
	const cleaned = penId
		.toLowerCase()
		.replace(/[^a-z0-9_-]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return cleaned || DEFAULT_BODY_PEN_ID;
}

export function getInkPenClassName(penId: string): string {
	return `ink-pen-${sanitizeInkPenClassToken(penId)}`;
}

export function getInkPenColorClassName(colorId: PenColorId): string {
	return `ink-pen-color-${colorId}`;
}

export function getInkPenSwatchCssVarName(penId: string): string {
	return `--ddc-ink-pen-swatch-${sanitizeInkPenClassToken(penId)}`;
}

export function getInkPenSwatchFgCssVarName(penId: string): string {
	return `--ddc-ink-pen-swatch-fg-${sanitizeInkPenClassToken(penId)}`;
}

function generateShortPenIdSuffix(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
		const bytes = new Uint8Array(6);
		crypto.getRandomValues(bytes);
		return Array.from(bytes, (byte) => (byte % 36).toString(36)).join('');
	}
	return Math.random().toString(36).slice(2, 8).padEnd(6, '0');
}

/** Generates a permanent unique pen ID that will never collide with existing IDs. */
export function createUniqueInkPenId(name: string, existingIds: ReadonlySet<string>): string {
	const slug = name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 18);
	const prefix = slug ? `pen-${slug}` : 'pen';
	for (let attempt = 0; attempt < 10; attempt++) {
		const suffix = generateShortPenIdSuffix();
		const candidate = `${prefix}-${suffix}`;
		if (!existingIds.has(candidate)) {
			return candidate;
		}
	}
	return `${prefix}-${Date.now().toString(36)}`;
}

export function cloneDefaultInkPens(): InkPenDefinition[] {
	return DEFAULT_INK_PENS.map((pen) => ({ ...pen }));
}

export function resolveDefaultDisplayForPen(penId: string, name: string): string {
	const byId = DEFAULT_INK_PENS.find((pen) => pen.id === penId);
	if (byId) return byId.display;
	const normalized = name.trim().toLowerCase();
	const byPreset = PRESET_PEN_TEMPLATES.find((template) => template.name.toLowerCase() === normalized);
	if (byPreset) return byPreset.display;
	const trimmed = name.trim();
	return trimmed ? trimmed.slice(0, 2).toUpperCase() : 'P';
}

function normalizePenDisplay(rawDisplay: unknown, penId: string, name: string): string {
	if (typeof rawDisplay === 'string') {
		const trimmed = rawDisplay.trim();
		if (parsePenDisplayIconId(trimmed)) return trimmed;
		// An empty display is valid: the toolbar swatch then shows no text or icon.
		return trimmed.slice(0, PEN_DISPLAY_MAX_LENGTH);
	}
	return resolveDefaultDisplayForPen(penId, name);
}

function resolveLegacyOrValidColorId(rawColorId: unknown, penId: string): PenColorId {
	if (isPenColorId(rawColorId)) return rawColorId;
	if (rawColorId === 'teal') return penId === 'heading-2' ? 'purple' : 'green';
	if (rawColorId === 'magenta') return 'red';
	if (rawColorId === 'orange') return penId === 'comment' ? 'green' : 'yellow';
	return 'neutral';
}

/**
 * Validates a raw settings array of pens, dropping malformed entries and falling back
 * to the default pen set if no valid pens exist.
 */
export function normalizeInkPens(rawPens: unknown): InkPenDefinition[] {
	if (!Array.isArray(rawPens)) return cloneDefaultInkPens();
	const seenIds = new Set<string>();
	const validPens: InkPenDefinition[] = [];

	for (const entry of rawPens) {
		if (!entry || typeof entry !== 'object') continue;
		const record = entry as Record<string, unknown>;
		const rawId = typeof record.id === 'string' ? record.id.trim() : '';
		const rawName = typeof record.name === 'string' ? record.name.trim() : '';
		if (!rawId || !rawName) continue;
		const safeId = sanitizeInkPenClassToken(rawId);
		if (seenIds.has(safeId)) continue;
		seenIds.add(safeId);

		validPens.push({
			id: safeId,
			display: normalizePenDisplay(record.display, safeId, rawName),
			name: rawName,
			colorId: resolveLegacyOrValidColorId(record.colorId, safeId),
			size: clampInkPenSize(typeof record.size === 'number' ? record.size : DEFAULT_BODY_PEN_SIZE),
		});
	}

	return validPens.length > 0 ? validPens : cloneDefaultInkPens();
}

/** Resolves the active pen ID safely, preferring Body if the requested ID was removed. */
export function resolveActiveInkPenId(
	pens: readonly InkPenDefinition[],
	preferredId: string | undefined,
): string {
	if (preferredId && pens.some((pen) => pen.id === preferredId)) {
		return preferredId;
	}
	if (pens.some((pen) => pen.id === DEFAULT_BODY_PEN_ID)) {
		return DEFAULT_BODY_PEN_ID;
	}
	return pens[0]?.id ?? DEFAULT_BODY_PEN_ID;
}
