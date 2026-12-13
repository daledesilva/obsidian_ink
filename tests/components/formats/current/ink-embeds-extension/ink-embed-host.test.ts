jest.mock('obsidian', () => {
	const { StateField } = jest.requireActual('@codemirror/state');
	return {
		MarkdownView: class {},
		TFile: class {},
		normalizePath: (path: string) => path.replace(/\\/g, '/').replace(/^\/+/, ''),
		editorLivePreviewField: StateField.define({
			create: () => true,
			update: (value: boolean) => value,
		}),
		editorInfoField: StateField.define({
			create: () => null,
			update: (value: unknown) => value,
		}),
	};
});

import { EditorState } from '@codemirror/state';
import { editorInfoField, editorLivePreviewField, MarkdownView } from 'obsidian';
import {
	getInkEmbedHost,
	inkEmbedSourcePathFacet,
} from 'src/components/formats/current/ink-embeds-extension/ink-embed-host';
import type InkPlugin from 'src/main';

function makePlugin(activeView: unknown = null) {
	const getActiveViewOfType = jest.fn(() => activeView);
	const plugin = {
		app: {
			vault: {
				getFileByPath: (path: string) => (path === 'Cards/Card.md' ? { path } : null),
			},
			metadataCache: {
				getFirstLinkpathDest: (linkpath: string) =>
					linkpath === 'Cards/Card' ? { path: 'Cards/Card.md' } : null,
			},
			workspace: { getActiveViewOfType },
		},
	} as unknown as InkPlugin;
	return { plugin, getActiveViewOfType };
}

describe('getInkEmbedHost', () => {
	it('uses the source path and own live preview state of an editor outside a MarkdownView', () => {
		const { plugin, getActiveViewOfType } = makePlugin();
		const state = EditorState.create({
			extensions: [inkEmbedSourcePathFacet.of('Cards/Card.md'), editorLivePreviewField],
		});

		expect(getInkEmbedHost(plugin, state)).toEqual({
			mdFile: { path: 'Cards/Card.md' },
			isLivePreview: true,
		});
		expect(getActiveViewOfType).not.toHaveBeenCalled();
	});

	it('normalizes the source path and falls back to link resolution', () => {
		const { plugin } = makePlugin();
		const host = (path: string) =>
			getInkEmbedHost(plugin, EditorState.create({ extensions: [inkEmbedSourcePathFacet.of(path)] })).mdFile;

		expect(host('/Cards/Card.md')).toEqual({ path: 'Cards/Card.md' });
		expect(host('Cards\\Card.md')).toEqual({ path: 'Cards/Card.md' });
		expect(host('Cards/Card')).toEqual({ path: 'Cards/Card.md' });
	});

	it('returns no file when the source path does not resolve', () => {
		const { plugin } = makePlugin();
		const state = EditorState.create({
			extensions: [inkEmbedSourcePathFacet.of('Missing.md'), editorLivePreviewField],
		});

		expect(getInkEmbedHost(plugin, state).mdFile).toBeNull();
	});

	it('treats an editor without the live preview field as source mode instead of throwing', () => {
		const { plugin } = makePlugin();
		const state = EditorState.create({
			extensions: [inkEmbedSourcePathFacet.of('Cards/Card.md')],
		});

		expect(getInkEmbedHost(plugin, state).isLivePreview).toBe(false);
		expect(getInkEmbedHost(plugin, EditorState.create()).isLivePreview).toBe(false);
	});

	it('uses the editor info file when no source path is set (e.g. Canvas cards)', () => {
		const { plugin, getActiveViewOfType } = makePlugin();
		const file = { path: 'Canvas/Card.md' };
		const state = EditorState.create({
			extensions: [editorLivePreviewField, editorInfoField.init(() => ({ file }) as never)],
		});

		expect(getInkEmbedHost(plugin, state)).toEqual({ mdFile: file, isLivePreview: true });
		expect(getActiveViewOfType).not.toHaveBeenCalled();
	});

	it('falls back to the active MarkdownView file when there is no source path or editor info', () => {
		const activeView = { file: { path: 'Notes/Note.md' } };
		const { plugin, getActiveViewOfType } = makePlugin(activeView);
		const state = EditorState.create({ extensions: [editorLivePreviewField.init(() => false)] });

		expect(getInkEmbedHost(plugin, state)).toEqual({ mdFile: activeView.file, isLivePreview: false });
		expect(getActiveViewOfType).toHaveBeenCalledWith(MarkdownView);
	});

	it('returns no file without a source path, editor info or active MarkdownView', () => {
		const { plugin } = makePlugin(null);

		expect(getInkEmbedHost(plugin, EditorState.create()).mdFile).toBeNull();
	});
});
