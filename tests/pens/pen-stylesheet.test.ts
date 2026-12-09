import { afterEach, describe, expect, test } from '@jest/globals';
import {
	applyInkPenStylesheet,
	buildInkPenStylesheetCss,
	removeInkPenStylesheet,
} from 'src/pens/pen-stylesheet';
import { cloneDefaultInkPens, type InkPenDefinition } from 'src/pens/pen-types';

describe('pen-stylesheet', () => {
	afterEach(() => {
		removeInkPenStylesheet();
	});

	test('buildInkPenStylesheetCss emits fallback rules and pen-specific rules across all theme modes', () => {
		const pens = cloneDefaultInkPens();
		const css = buildInkPenStylesheetCss(pens);

		// Fallback palette rules
		expect(css).toContain('path.ink-pen-color-blue');
		expect(css).toContain('body.theme-dark :is(.ddc_ink_writing-embed-preview, .ddc_ink_drawing-embed-preview, .ink-svg-canvas) path.ink-pen-color-green');
		expect(css).toContain('body.ddc_ink_style-for-grayscale-screen');
		expect(css).toContain('body.theme-dark.ddc_ink_style-for-grayscale-screen');

		// Higher-specificity active pen ID rules
		expect(css).toContain('path.ink-type-stroke.ink-color-primary.ink-pen-body');
		expect(css).toContain('path.ink-type-stroke.ink-color-primary.ink-pen-heading-1');
		expect(css).toContain('path.ink-type-stroke.ink-color-primary.ink-pen-comment');

		// Toolbar swatch CSS custom properties (background + contrasting foreground)
		expect(css).toContain('--ddc-ink-pen-swatch-heading-1:');
		expect(css).toContain('--ddc-ink-pen-swatch-fg-heading-1:');
		expect(css).toContain('--ddc-ink-pen-swatch-body: var(--text-normal);');
		expect(css).toContain('--ddc-ink-pen-swatch-fg-body: var(--background-primary);');

		// Wide-gamut dark overrides come last and never touch grayscale selectors
		const p3Block = css.slice(css.indexOf('@media (color-gamut: p3)'));
		expect(p3Block).toContain('color(display-p3 ');
		expect(p3Block).not.toContain('ddc_ink_style-for-grayscale-screen');
	});

	test('applyInkPenStylesheet mounts via adoptedStyleSheets, updates in place, and detaches cleanly', () => {
		class MockCSSStyleSheet {
			cssText = '';
			replaceSync(text: string): void {
				this.cssText = text;
			}
		}

		const mockDoc = {
			defaultView: {
				closed: false,
				CSSStyleSheet: MockCSSStyleSheet,
			},
			adoptedStyleSheets: [] as MockCSSStyleSheet[],
		} as unknown as Document;

		const initialPens = cloneDefaultInkPens();
		applyInkPenStylesheet(initialPens, mockDoc);
		expect(mockDoc.adoptedStyleSheets).toHaveLength(1);
		expect((mockDoc.adoptedStyleSheets[0] as unknown as MockCSSStyleSheet).cssText).toContain('.ink-pen-heading-1');

		const customPen: InkPenDefinition = {
			id: 'pen-custom-1',
			display: 'C',
			name: 'Custom',
			colorId: 'red',
			size: 5,
		};
		applyInkPenStylesheet([...initialPens, customPen], mockDoc);
		expect(mockDoc.adoptedStyleSheets).toHaveLength(1);
		expect((mockDoc.adoptedStyleSheets[0] as unknown as MockCSSStyleSheet).cssText).toContain('.ink-pen-pen-custom-1');

		removeInkPenStylesheet(mockDoc);
		expect(mockDoc.adoptedStyleSheets).toHaveLength(0);
	});
});
