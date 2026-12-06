import { Notice, TFile } from 'obsidian';
import type InkPlugin from 'src/main';

/**
 * Ensures the active note lives inside an Obsidian vault before creating or inserting Ink files.
 * Guards against Obsidian 1.14+ standalone external Markdown files opened outside a vault.
 */
export function requireActiveVaultNote(plugin: InkPlugin): TFile | null {
	const activeFile = plugin.app.workspace.getActiveFile();
	if (activeFile) return activeFile;
	new Notice('Save this note inside a vault before adding Ink.');
	return null;
}
