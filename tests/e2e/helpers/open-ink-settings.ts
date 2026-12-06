import { browser } from "@wdio/globals";

export interface OpenSettingsSession {
	mainHandle: string;
	settingsHandle: string | null;
}

/**
 * Opens Obsidian Settings (switching to its separate window on Obsidian 1.13+
 * or waiting for the inline modal on older versions) and selects Ink's tab.
 */
export async function openInkSettingsWindow(): Promise<OpenSettingsSession> {
	const mainHandle = await browser.getWindowHandle();
	const handlesBefore = await browser.getWindowHandles();

	await browser.executeObsidian(({ app }) => {
		const setting = (app as any).setting;
		setting?.open();
		setting?.openTabById("ink");
	});
	await browser.pause(600);

	const handlesAfter = await browser.getWindowHandles();
	const settingsHandle = handlesAfter.find((h) => !handlesBefore.includes(h)) ?? null;

	if (settingsHandle) {
		await browser.switchToWindow(settingsHandle);
	} else {
		const modal = await browser.$(".modal-container");
		await modal.waitForExist({ timeout: 5000 });
	}

	const inkRoot = await browser.$(".ddc_ink_settings");
	await inkRoot.waitForExist({ timeout: 5000 });
	return { mainHandle, settingsHandle };
}

/** Closes Settings and returns WebDriver focus to the main workspace window. */
export async function closeInkSettingsWindow(session: OpenSettingsSession): Promise<void> {
	if (session.settingsHandle) {
		await browser.closeWindow();
		await browser.switchToWindow(session.mainHandle);
		await browser.pause(300);
		return;
	}
	await browser.keys(["Escape"]);
	await browser.pause(300);
}
