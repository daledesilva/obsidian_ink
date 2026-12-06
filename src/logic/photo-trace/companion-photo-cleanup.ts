import { TAbstractFile, TFile } from 'obsidian';
import type InkPlugin from 'src/main';
import { parseFilepath } from 'src/logic/utils/parseFilepath';
import {
	buildWritingPhotoJpegVaultPath,
	resolveWritingSourceImageVaultPath,
} from './writing-photo-paths';

/////////
/////////

/**
 * Tracks companion photo vault paths for ink SVGs seen during this session
 * (covers custom or legacy `source-image` / `transcript-image` paths even after
 * the SVG has already been removed from disk by Obsidian).
 */
const companionPhotoPathsBySvgPath = new Map<string, Set<string>>();

/** Records any companion photo paths referenced by an ink SVG's metadata. */
export function rememberInkCompanionPhotoPaths(
	svgVaultPath: string,
	relativePaths: Array<string | null | undefined>,
): void {
	const resolved = new Set<string>();
	for (const relative of relativePaths) {
		if (!relative) continue;
		resolved.add(resolveWritingSourceImageVaultPath(svgVaultPath, relative));
	}
	if (resolved.size === 0) {
		companionPhotoPathsBySvgPath.delete(svgVaultPath);
		return;
	}
	companionPhotoPathsBySvgPath.set(svgVaultPath, resolved);
}

/**
 * Registers vault listeners so deleting an ink `.svg` outside Ink's own remove modal
 * (for example via Obsidian 1.12+ automatic unused-attachment cleanup or File Explorer)
 * also trashes its companion Photo-to-Handwriting JPEG.
 */
export function registerInkCompanionPhotoCleanup(plugin: InkPlugin): void {
	plugin.registerEvent(
		plugin.app.vault.on('rename', (file: TAbstractFile, oldPath: string) => {
			if (!oldPath.toLowerCase().endsWith('.svg')) return;
			const tracked = companionPhotoPathsBySvgPath.get(oldPath);
			if (!tracked) return;
			companionPhotoPathsBySvgPath.delete(oldPath);
			companionPhotoPathsBySvgPath.set(file.path, tracked);
		}),
	);

	plugin.registerEvent(
		plugin.app.vault.on('delete', (file: TAbstractFile) => {
			if (!file.path.toLowerCase().endsWith('.svg')) return;
			void trashCompanionPhotosForDeletedSvg(plugin, file.path);
		}),
	);
}

/** Trashes companion photo JPEGs for a deleted ink SVG unless linked elsewhere in the vault. */
export async function trashCompanionPhotosForDeletedSvg(
	plugin: InkPlugin,
	deletedSvgPath: string,
): Promise<void> {
	const candidates = collectCandidateCompanionPhotoPaths(deletedSvgPath);
	companionPhotoPathsBySvgPath.delete(deletedSvgPath);

	for (const jpegPath of candidates) {
		const candidateFile = plugin.app.vault.getAbstractFileByPath(jpegPath);
		if (!(candidateFile instanceof TFile)) continue;
		if (isFileLinkedFromAnyNote(plugin, jpegPath)) continue;
		try {
			await plugin.app.fileManager.trashFile(candidateFile);
		} catch {
			// Best-effort cleanup; never surface errors during Obsidian's own delete flow.
		}
	}
}

function collectCandidateCompanionPhotoPaths(svgVaultPath: string): Set<string> {
	const candidates = new Set<string>(companionPhotoPathsBySvgPath.get(svgVaultPath) ?? []);
	const { basename } = parseFilepath(svgVaultPath);
	const stem = basename.replace(/\.svg$/i, '');
	if (stem) {
		candidates.add(buildWritingPhotoJpegVaultPath(svgVaultPath, `${stem}.jpg`));
	}
	return candidates;
}

function isFileLinkedFromAnyNote(plugin: InkPlugin, targetPath: string): boolean {
	const resolvedLinks = plugin.app.metadataCache?.resolvedLinks;
	if (!resolvedLinks) return false;
	for (const links of Object.values(resolvedLinks)) {
		if (links && targetPath in links) return true;
	}
	return false;
}
