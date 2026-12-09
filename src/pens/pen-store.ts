import { atom, getDefaultStore, useAtomValue } from 'jotai';
import type InkPlugin from 'src/main';
import { INK_SVG_STROKE_PATH_CLASS } from 'src/default-content-colours';
import type { InkStrokeStyle } from 'src/ink-canvas/types';
import { resolvePenPaperColorHex } from './pen-color-engine';
import { applyInkPenStylesheet } from './pen-stylesheet';
import {
	DEFAULT_BODY_PEN_ID,
	cloneDefaultInkPens,
	getInkPenClassName,
	getInkPenColorClassName,
	normalizeInkPens,
	resolveActiveInkPenId,
	type InkPenDefinition,
} from './pen-types';

////////
////////

export const inkPensAtom = atom<InkPenDefinition[]>(cloneDefaultInkPens());
export const activeInkPenIdAtom = atom<string>(DEFAULT_BODY_PEN_ID);

const inkPenStore = getDefaultStore();

/** Syncs the global pen store and injected theme stylesheet from plugin settings. */
export function syncInkPensFromSettings(
	rawPens: unknown,
	preferredActivePenId?: string,
): { pens: InkPenDefinition[]; activePenId: string } {
	const pens = normalizeInkPens(rawPens);
	const activePenId = resolveActiveInkPenId(pens, preferredActivePenId);
	inkPenStore.set(inkPensAtom, pens);
	inkPenStore.set(activeInkPenIdAtom, activePenId);
	applyInkPenStylesheet(pens);
	return { pens, activePenId };
}

export function getInkPens(): InkPenDefinition[] {
	return inkPenStore.get(inkPensAtom);
}

export function getActiveInkPenId(): string {
	const pens = inkPenStore.get(inkPensAtom);
	return resolveActiveInkPenId(pens, inkPenStore.get(activeInkPenIdAtom));
}

export function getActiveInkPen(): InkPenDefinition {
	const pens = inkPenStore.get(inkPensAtom);
	const activeId = resolveActiveInkPenId(pens, inkPenStore.get(activeInkPenIdAtom));
	return pens.find((pen) => pen.id === activeId) ?? pens[0] ?? cloneDefaultInkPens()[0];
}

export function setActiveInkPenId(penId: string, plugin?: InkPlugin): void {
	const pens = inkPenStore.get(inkPensAtom);
	const resolvedId = resolveActiveInkPenId(pens, penId);
	inkPenStore.set(activeInkPenIdAtom, resolvedId);
	if (plugin?.settings) {
		plugin.settings.activePenId = resolvedId;
		void plugin.saveSettings();
	}
}

/** Persists an updated pen list to plugin settings, refreshes the live stylesheet, and updates state. */
export async function saveInkPens(
	plugin: InkPlugin,
	nextPens: readonly InkPenDefinition[],
	preferredActivePenId?: string,
): Promise<{ pens: InkPenDefinition[]; activePenId: string }> {
	const normalized = normalizeInkPens(nextPens);
	const currentActive = preferredActivePenId ?? inkPenStore.get(activeInkPenIdAtom);
	const activePenId = resolveActiveInkPenId(normalized, currentActive);

	inkPenStore.set(inkPensAtom, normalized);
	inkPenStore.set(activeInkPenIdAtom, activePenId);
	applyInkPenStylesheet(normalized);

	plugin.settings.pens = normalized.map((pen) => ({ ...pen }));
	plugin.settings.activePenId = activePenId;
	await plugin.saveSettings();

	return { pens: normalized, activePenId };
}

/** Reads the global pen definitions from the default Jotai store. */
export function useInkPens(): InkPenDefinition[] {
	return useAtomValue(inkPensAtom, { store: inkPenStore });
}

/** Reads the globally active pen ID from the default Jotai store. */
export function useActiveInkPenId(): string {
	const pens = useInkPens();
	const rawId = useAtomValue(activeInkPenIdAtom, { store: inkPenStore });
	return resolveActiveInkPenId(pens, rawId);
}

/** Reads the resolved active pen definition from the default Jotai store. */
export function useActiveInkPen(): InkPenDefinition {
	const pens = useInkPens();
	const activeId = useActiveInkPenId();
	return pens.find((pen) => pen.id === activeId) ?? pens[0] ?? cloneDefaultInkPens()[0];
}

/** Builds the partial `InkStrokeStyle` applied to an editor when a pen is selected. */
export function buildInkStrokeStylePartialForPen(pen: InkPenDefinition): Partial<InkStrokeStyle> {
	return {
		size: pen.size,
		color: resolvePenPaperColorHex(pen),
		penId: pen.id,
		penName: pen.name,
		penColorId: pen.colorId,
	};
}

/**
 * Computes the SVG `<path>` class list for a stroke.
 * Legacy strokes (no pen metadata) keep the exact `ink-type-stroke ink-color-primary` string.
 * Strokes authored with a pen add the fallback colour class plus the stable pen ID class.
 */
export function buildInkStrokeSvgClassName(
	style: Pick<InkStrokeStyle, 'penId' | 'penColorId'>,
): string {
	const classes: string[] = [INK_SVG_STROKE_PATH_CLASS];
	if (style.penColorId) {
		classes.push(getInkPenColorClassName(style.penColorId));
	}
	if (style.penId) {
		classes.push(getInkPenClassName(style.penId));
	}
	return classes.join(' ');
}
