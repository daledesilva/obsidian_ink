import type { PluginSettingTab, Setting } from 'obsidian';

/**
 * Minimal structural typings for Obsidian 1.13+'s declarative Settings API.
 * `package.json` still pins `obsidian` ^1.7.2, which predates these declarations.
 */

export interface SettingDefinitionItem {
	id?: string;
	name?: string;
	desc?: string | DocumentFragment;
	aliases?: string[];
	cls?: string;
	visible?: () => boolean;
	disabled?: () => boolean;
	render?: (setting: Setting) => void;
}

export interface SettingDefinitionGroup {
	type: 'group';
	heading?: string;
	cls?: string;
	visible?: () => boolean;
	items: SettingDefinition[];
}

export type SettingDefinition = SettingDefinitionItem | SettingDefinitionGroup;

export interface PluginSettingTabWithDefinitions extends PluginSettingTab {
	getSettingDefinitions?(): SettingDefinition[];
	update?(): void;
	refreshDomState?(): void;
}
