import { describe, expect, test } from '@jest/globals';
import {
	DEFAULT_BODY_PEN_ID,
	DEFAULT_BODY_PEN_SIZE,
	DEFAULT_INK_PENS,
	PEN_COLOR_IDS,
	PRESET_PEN_TEMPLATES,
	createUniqueInkPenId,
	normalizeInkPens,
	resolveActiveInkPenId,
} from 'src/pens/pen-types';
import {
	buildInkStrokeStylePartialForPen,
	buildInkStrokeSvgClassName,
	getActiveInkPen,
	syncInkPensFromSettings,
} from 'src/pens/pen-store';

describe('pen-types and pen-store', () => {
	test('palette exposes the 6 curated colours', () => {
		expect(PEN_COLOR_IDS).toEqual(['neutral', 'red', 'blue', 'green', 'yellow', 'purple']);
	});

	test('default pens include Body, Bold, Heading 1, Heading 2, and Comment with requested thickness hierarchy', () => {
		const byId = new Map(DEFAULT_INK_PENS.map((pen) => [pen.id, pen]));
		const body = byId.get('body');
		const bold = byId.get('bold');
		const heading1 = byId.get('heading-1');
		const heading2 = byId.get('heading-2');
		const comment = byId.get('comment');

		expect(body).toBeDefined();
		expect(bold).toBeDefined();
		expect(heading1).toBeDefined();
		expect(heading2).toBeDefined();
		expect(comment).toBeDefined();

		expect(body!.size).toBe(DEFAULT_BODY_PEN_SIZE);
		expect(body!.display).toBe('');
		expect(bold!.display).toBe('B');
		expect(heading1!.display).toBe('H1');
		expect(heading2!.display).toBe('H2');
		expect(comment!.display).toBe('icon:comment');
		expect(heading1!.size).toBeGreaterThan(heading2!.size);
		expect(heading2!.size).toBeGreaterThan(bold!.size);
		expect(bold!.size).toBeGreaterThan(body!.size);
		expect(comment!.size).toBeLessThanOrEqual(body!.size);
	});

	test('preset pen templates include only the curated semantic pen names', () => {
		const presetNames = PRESET_PEN_TEMPLATES.map((template) => template.name);
		expect(presetNames).toEqual([
			'Body',
			'Bold',
			'Heading 1',
			'Heading 2',
			'Heading 3',
			'Comment',
			'Quote',
			'Correction',
		]);
	});

	test('createUniqueInkPenId returns CSS-safe unique identifiers', () => {
		const existing = new Set<string>(['body', 'heading-1']);
		const id1 = createUniqueInkPenId('My Custom Pen!', existing);
		existing.add(id1);
		const id2 = createUniqueInkPenId('My Custom Pen!', existing);

		expect(id1).toMatch(/^[a-z0-9_-]+$/);
		expect(id2).toMatch(/^[a-z0-9_-]+$/);
		expect(id1).not.toBe(id2);
	});

	test('normalizeInkPens recovers defaults and migrates removed legacy colour IDs cleanly', () => {
		expect(normalizeInkPens(undefined)).toHaveLength(DEFAULT_INK_PENS.length);
		expect(normalizeInkPens([])).toHaveLength(DEFAULT_INK_PENS.length);
		expect(normalizeInkPens([{ id: '', name: '' }])).toHaveLength(DEFAULT_INK_PENS.length);

		const migrated = normalizeInkPens([
			{ id: 'heading-2', name: 'Heading 2', colorId: 'teal', size: 7 },
			{ id: 'note', name: 'Note', colorId: 'magenta', size: 4 },
		]);
		expect(migrated[0].colorId).toBe('purple');
		expect(migrated[1].colorId).toBe('red');
	});

	test('resolveActiveInkPenId defaults to Body when preferred pen is missing', () => {
		const pens = normalizeInkPens(undefined);
		expect(resolveActiveInkPenId(pens, 'non-existent')).toBe(DEFAULT_BODY_PEN_ID);
		expect(resolveActiveInkPenId(pens, 'heading-2')).toBe('heading-2');
	});

	test('syncInkPensFromSettings selects Body by default and builds complete stroke style metadata', () => {
		syncInkPensFromSettings(undefined, undefined);
		const active = getActiveInkPen();
		expect(active.id).toBe(DEFAULT_BODY_PEN_ID);

		const h1 = DEFAULT_INK_PENS.find((pen) => pen.id === 'heading-1')!;
		const partial = buildInkStrokeStylePartialForPen(h1);
		expect(partial.penId).toBe('heading-1');
		expect(partial.penName).toBe('Heading 1');
		expect(partial.penColorId).toBe(h1.colorId);
		expect(partial.size).toBe(h1.size);
		expect(partial.color).toMatch(/^#[0-9a-f]{6}$/i);

		const className = buildInkStrokeSvgClassName(partial);
		expect(className).toBe(`ink-type-stroke ink-color-primary ink-pen-color-${h1.colorId} ink-pen-heading-1`);
	});
});
