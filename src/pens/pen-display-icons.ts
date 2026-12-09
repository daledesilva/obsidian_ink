import type { PenDisplayIconId } from './pen-types';

////////
////////

export interface PenDisplayIconDef {
	label: string;
	/** SVG path data on a 24x24 viewBox, drawn as round-capped strokes unless `filled`. */
	paths: readonly string[];
	filled?: boolean;
}

/** Icons a pen can show in the toolbar swatch, for annotating, correcting and marking up. */
export const PEN_DISPLAY_ICON_DEFS: Record<PenDisplayIconId, PenDisplayIconDef> = {
	comment: { label: 'Speech bubble', paths: ['M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'] },
	quote: {
		label: 'Quotation marks',
		filled: true,
		paths: ['M10 8H6a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h2v1a2 2 0 0 1-2 2H5v2h1a4 4 0 0 0 4-4V8Zm10 0h-4a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h2v1a2 2 0 0 1-2 2h-1v2h1a4 4 0 0 0 4-4V8Z'],
	},
	x: { label: 'Cross', paths: ['M6 6l12 12M18 6L6 18'] },
	tick: { label: 'Tick', paths: ['M5 12.5l4.5 4.5L19 7.5'] },
	question: { label: 'Question mark', paths: ['M9 9a3 3 0 1 1 4.2 2.7c-.8.4-1.2 1-1.2 1.8', 'M12 18h.01'] },
	exclamation: { label: 'Exclamation mark', paths: ['M12 5v9', 'M12 19h.01'] },
	warning: { label: 'Warning', paths: ['M12 4l9 16H3z', 'M12 10v4', 'M12 17h.01'] },
	star: { label: 'Star', paths: ['M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z'] },
	heart: { label: 'Heart', paths: ['M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z'] },
	flag: { label: 'Flag', paths: ['M5 21V4', 'M5 4h12l-2 4 2 4H5'] },
	bookmark: { label: 'Bookmark', paths: ['M7 4h10v16l-5-4-5 4z'] },
	lightbulb: {
		label: 'Idea',
		paths: ['M9 18h6', 'M10 21h4', 'M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.3 1 2.1h5c0-.8.4-1.6 1-2.1A6 6 0 0 0 12 3z'],
	},
	arrow: { label: 'Arrow', paths: ['M5 12h14', 'M13 6l6 6-6 6'] },
	circle: { label: 'Circle', paths: ['M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z'] },
	underline: { label: 'Underline', paths: ['M7 4v7a5 5 0 0 0 10 0V4', 'M5 20h14'] },
	edit: { label: 'Edit', paths: ['M4 20l1-4L16 5l3 3L8 19z', 'M14 7l3 3'] },
	plus: { label: 'Add', paths: ['M12 5v14M5 12h14'] },
	minus: { label: 'Remove', paths: ['M5 12h14'] },
	eye: {
		label: 'Review',
		paths: ['M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z', 'M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z'],
	},
	list: { label: 'List', paths: ['M9 6h11M9 12h11M9 18h11', 'M4 6h.01M4 12h.01M4 18h.01'] },
	caret: { label: 'Insert', paths: ['M5 17l7-9 7 9'] },
	clock: { label: 'Time', paths: ['M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', 'M12 8v4l3 2'] },
};
