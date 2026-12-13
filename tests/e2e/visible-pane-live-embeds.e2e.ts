import { browser, expect } from "@wdio/globals";
import { obsidianPage } from "wdio-obsidian-service";
import { dismissBlockingPopups } from "./helpers/dismiss-popups";

const WRITING_NOTE = "01 - Basic Embeds/Single Writing Embed.md";
const DRAWING_NOTE = "01 - Basic Embeds/Single Drawing Embed.md";
const MIXED_NOTE = "01 - Basic Embeds/Mixed Writing and Drawing.md";

type LeafProbe = {
	path: string | null;
	widgets: number;
	visible: boolean;
	active: boolean;
};

/**
 * Restores a [writing | drawing] split plus a hidden Mixed tab behind the drawing pane via
 * changeLayout, with vault reads of the active note delayed so the restore finishes while
 * another leaf is still loading. Returns after the layout is restored.
 */
async function restoreSkewedLayout() {
	await browser.executeObsidian(({ app }) => {
		app.workspace.detachLeavesOfType("markdown");
	});
	await obsidianPage.openFile(WRITING_NOTE);
	await browser.executeObsidian(async ({ app }, drawingNote, mixedNote) => {
		const { TFile } = require("obsidian");
		const left = app.workspace.getMostRecentLeaf()!;
		const right = app.workspace.createLeafBySplit(left, "vertical");
		await right.openFile(app.vault.getAbstractFileByPath(drawingNote) as InstanceType<typeof TFile>);
		const hiddenTab = app.workspace.createLeafInParent(right.parent, -1);
		await hiddenTab.openFile(app.vault.getAbstractFileByPath(mixedNote) as InstanceType<typeof TFile>);
		// Leave the drawing tab on top and the left leaf active.
		app.workspace.revealLeaf(right);
		app.workspace.setActiveLeaf(left, { focus: true });
	}, DRAWING_NOTE, MIXED_NOTE);
	await browser.pause(1500);

	await browser.executeObsidian(async ({ app }, writingNote) => {
		const layout = app.workspace.getLayout();
		const vault = app.vault as any;
		const origRead = vault.read.bind(vault);
		const origCachedRead = vault.cachedRead.bind(vault);
		const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
		const slow = (orig: (f: any) => Promise<string>) => async (file: any) => {
			if (file?.path === writingNote) await delay(250);
			return orig(file);
		};
		vault.read = slow(origRead);
		vault.cachedRead = slow(origCachedRead);
		(window as any).__inkTestRestoreVault = () => {
			vault.read = origRead;
			vault.cachedRead = origCachedRead;
		};
		await app.workspace.changeLayout(layout);
	}, WRITING_NOTE);
}

async function probeLeaves(): Promise<LeafProbe[]> {
	return browser.executeObsidian(({ app }) => {
		const out: LeafProbe[] = [];
		app.workspace.iterateRootLeaves((leaf: any) => {
			const view = leaf.view;
			if (view?.getViewType?.() !== "markdown") return;
			const el = view.containerEl as HTMLElement;
			out.push({
				path: view.file?.path ?? null,
				widgets: el.querySelectorAll(".ddc_ink_widget-root").length,
				visible: el.isConnected && el.offsetParent !== null,
				active: app.workspace.activeLeaf === leaf,
			});
		});
		return out;
	});
}

function byPath(probes: LeafProbe[], path: string): LeafProbe {
	const probe = probes.find((p) => p.path === path);
	if (!probe) throw new Error(`No leaf for ${path}: ${JSON.stringify(probes)}`);
	return probe;
}

describe("Live embeds in visible, non-active panes", function () {
	before(async function () {
		await dismissBlockingPopups();
	});

	afterEach(async function () {
		await browser.execute(() => (window as any).__inkTestRestoreVault?.());
	});

	it("upgrades embeds in every visible pane after a layout restore, but not in hidden tabs", async function () {
		await restoreSkewedLayout();

		for (const sampleMs of [600, 1400, 3000]) {
			await browser.pause(sampleMs);
			console.log(`[probe +${sampleMs}ms]`, JSON.stringify(await probeLeaves()));
		}

		const probes = await probeLeaves();
		const writing = byPath(probes, WRITING_NOTE);
		const drawing = byPath(probes, DRAWING_NOTE);

		expect(writing.visible).toBe(true);
		expect(writing.widgets).toBeGreaterThan(0);

		expect(drawing.visible).toBe(true);
		expect(drawing.active).toBe(false);
		expect(drawing.widgets).toBeGreaterThan(0);

		// Hidden background tabs must stay lazy (eInk latency / startup cost).
		for (const hidden of probes.filter((p) => !p.visible)) {
			expect(hidden.widgets).toBe(0);
		}
	});
});
