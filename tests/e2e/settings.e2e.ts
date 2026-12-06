import { browser, expect } from "@wdio/globals";
import { obsidianPage } from "wdio-obsidian-service";
import { dismissBlockingPopups } from "./helpers/dismiss-popups";
import {
	closeInkSettingsWindow,
	openInkSettingsWindow,
	type OpenSettingsSession,
} from "./helpers/open-ink-settings";

////////
// Helpers

async function waitForPluginReady() {
	await browser.waitUntil(
		async () =>
			browser.executeObsidian(({ app }) => !!(app.plugins.plugins as any)["ink"]),
		{ timeout: 15000 }
	);
}

let activeSettingsSession: OpenSettingsSession | null = null;

async function openInkSettingsTab() {
	activeSettingsSession = await openInkSettingsWindow();
}

async function closeSettings() {
	if (!activeSettingsSession) return;
	await closeInkSettingsWindow(activeSettingsSession);
	activeSettingsSession = null;
}

async function setWritingLineHeight(value: number) {
	await browser.execute((v: number) => {
		(window as any).__inkTestLineHeight = v;
	}, value);
	await browser.executeObsidian(async ({ app }) => {
		const plugin = (app.plugins.plugins as any)["ink"];
		if (plugin) {
			plugin.settings.writingLineHeight = (window as any).__inkTestLineHeight;
			await plugin.saveSettings();
		}
	});
}

////////
////////

describe("Ink Settings", function () {
  before(async function () {
    await dismissBlockingPopups();
  });

  it("can open settings and Ink plugin is loaded", async function () {
    const session = await openInkSettingsWindow();

    const inkSettingsRoot = await $(".ddc_ink_settings");
    await expect(inkSettingsRoot).toExist();

    await closeInkSettingsWindow(session);

    const pluginLoaded = await browser.executeObsidian(({ app }) => {
      return !!app.plugins.plugins["ink"];
    });
    expect(pluginLoaded).toBe(true);
  });

  it("exposes Ink settings in Obsidian global Settings search", async function () {
    const session = await openInkSettingsWindow();

    const searchInput = await browser.$(
      "input[type='search'], .settings-search-input, .search-input-container input",
    );
    const hasSearch = await searchInput.isExisting();
    let sidebarText = "";
    if (hasSearch) {
      await searchInput.click();
      await searchInput.setValue("Boox");
      await browser.pause(500);
      sidebarText = await browser.execute(() => {
        return document.querySelector(".vertical-tab-header")?.textContent ?? "";
      });
    }

    await closeInkSettingsWindow(session);
    // Only assert when running on Obsidian 1.13+ with a Settings search box
    if (hasSearch) {
      expect(sidebarText).toContain("Enable Boox companion app");
    }
  });
});

////////
////////

describe("Writing Line Height — Settings", function () {
	before(async function () {
		await browser.reloadObsidian({ vault: "qa-test-vault" });
		await waitForPluginReady();
		await dismissBlockingPopups();
		// Reset to default before each suite
		await setWritingLineHeight(150);
	});

	after(async function () {
		await setWritingLineHeight(150);
	});

	it("default writingLineHeight setting is 150", async function () {
		const value = await browser.executeObsidian(({ app }) => {
			const plugin = (app.plugins.plugins as any)["ink"];
			return plugin?.settings?.writingLineHeight ?? null;
		});
		expect(value).toBe(150);
	});

	it("line height setting appears in the Ink settings tab", async function () {
		await openInkSettingsTab();

		const settingExists = await browser.execute(() => {
			const names = document.querySelectorAll(".setting-item-name");
			for (const name of names) {
				if (name.textContent?.toLowerCase().includes("line height")) return true;
			}
			return false;
		});
		expect(settingExists).toBe(true);

		await closeSettings();
	});

	it("settings tab contains a slider for line height", async function () {
		await openInkSettingsTab();

		const sliderExists = await browser.execute(() => {
			// Look for an input[type=range] inside the Ink settings pane
			const sliders = document.querySelectorAll(".vertical-tab-content input[type='range']");
			return sliders.length > 0;
		});
		expect(sliderExists).toBe(true);

		await closeSettings();
	});

	it("changing writingLineHeight via plugin API persists after save", async function () {
		await setWritingLineHeight(200);

		const saved = await browser.executeObsidian(({ app }) => {
			const plugin = (app.plugins.plugins as any)["ink"];
			return plugin?.settings?.writingLineHeight ?? null;
		});
		expect(saved).toBe(200);
	});

	it("writingLineHeight can be set to minimum (50) and maximum (400)", async function () {
		await setWritingLineHeight(50);
		const min = await browser.executeObsidian(({ app }) => {
			return (app.plugins.plugins as any)["ink"]?.settings?.writingLineHeight ?? null;
		});
		expect(min).toBe(50);

		await setWritingLineHeight(400);
		const max = await browser.executeObsidian(({ app }) => {
			return (app.plugins.plugins as any)["ink"]?.settings?.writingLineHeight ?? null;
		});
		expect(max).toBe(400);
	});

	it("writingLineHeight setting persists across plugin reload", async function () {
		await setWritingLineHeight(300);

		await obsidianPage.disablePlugin("ink");
		await obsidianPage.enablePlugin("ink");
		await waitForPluginReady();

		const persisted = await browser.executeObsidian(({ app }) => {
			return (app.plugins.plugins as any)["ink"]?.settings?.writingLineHeight ?? null;
		});
		expect(persisted).toBe(300);
	});
});

