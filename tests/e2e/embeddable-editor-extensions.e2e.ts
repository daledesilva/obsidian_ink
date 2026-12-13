import { browser, expect } from "@wdio/globals";
import { obsidianPage } from "wdio-obsidian-service";
import { dismissBlockingPopups } from "./helpers/dismiss-popups";

const SOURCE_PATH = "01 - Basic Embeds/Mixed Writing and Drawing.md";
const DRAWING_SVG_PATH = "Ink/Drawing/simple-shape.svg";

/**
 * Simulates another plugin hosting a Live Preview editor in a Modal (no active MarkdownView)
 * and adding InkPlugin.getEmbeddableEditorExtensions() to it.
 */
async function openEmbeddedEditorModal(sourcePath: string) {
	return browser.executeObsidian(async ({ app, obsidian }, sourcePath) => {
		const ink = (app.plugins.plugins as any)["ink"];
		const extraExts = ink.getEmbeddableEditorExtensions(sourcePath);
		const srcFile = app.vault.getFileByPath(obsidian.normalizePath(sourcePath))!;
		const lines = (await app.vault.read(srcFile)).split("\n");
		const markdown = [
			lines.find((l) => l.includes("type=inkDrawing")) ?? "",
			"",
			lines.find((l) => l.includes("type=inkWriting")) ?? "",
		].join("\n");

		// Obsidian's internal editor class, the usual way plugins build an embeddable editor.
		const dummyEmbed = (app as any).embedRegistry.embedByExtension.md(
			{ app, containerEl: createDiv() },
			srcFile,
			"",
		);
		dummyEmbed.editable = true;
		dummyEmbed.showEditor();
		const ScrollableMarkdownEditor = Object.getPrototypeOf(Object.getPrototypeOf(dummyEmbed.editMode)).constructor;
		dummyEmbed.unload();

		class TestEditor extends ScrollableMarkdownEditor {
			buildLocalExtensions() {
				return [...super.buildLocalExtensions(), ...extraExts];
			}
		}

		class TestModal extends obsidian.Modal {
			editor: any;
			onOpen() {
				this.modalEl.style.width = "760px";
				this.modalEl.style.minHeight = "620px";
				const host = this.contentEl.createDiv({ cls: "embeddable-editor-test-host" });
				this.editor = new TestEditor(app, host, { app, scroll: 0, showLineNumber: false, file: null, hoverPopover: null });
				this.editor.set(markdown);
				this.editor.cm?.dispatch({ selection: { anchor: 0 } });
			}
			onClose() {
				this.editor?.cm?.destroy?.();
				this.editor?.destroy?.();
				this.contentEl.empty();
			}
		}
		const modal = new TestModal(app);
		modal.open();
		(window as any).__embeddableEditorModal = modal;
		return { extensionCount: extraExts.length };
	}, sourcePath);
}

async function closeEmbeddedEditorModal() {
	await browser.execute(() => (window as any).__embeddableEditorModal?.close?.());
}

describe("Embeddable editor extensions (other plugins' editors)", function () {
	before(async function () {
		await browser.waitUntil(
			async () => browser.executeObsidian(({ app }) => !!(app.plugins.plugins as any)["ink"]),
			{ timeout: 15000 },
		);
		await dismissBlockingPopups();
	});

	afterEach(async function () {
		await closeEmbeddedEditorModal();
	});

	it("renders widgets in an editor outside a MarkdownView and saves edits", async function () {
		await browser.executeObsidian(({ app }) => app.workspace.detachLeavesOfType("markdown"));
		const hasActiveMarkdownView = await browser.executeObsidian(({ app, obsidian }) =>
			!!app.workspace.getActiveViewOfType(obsidian.MarkdownView),
		);
		expect(hasActiveMarkdownView).toBe(false);

		const { extensionCount } = await openEmbeddedEditorModal(SOURCE_PATH);
		expect(extensionCount).toBeGreaterThan(0);

		await browser.waitUntil(
			async () =>
				(await browser.execute(
					() => document.querySelectorAll(".embeddable-editor-test-host .ddc_ink_widget-root").length,
				)) >= 2,
			{ timeout: 10000, timeoutMsg: "Expected drawing and writing widgets in the embedded editor" },
		);

		const svgBefore = await browser.executeObsidian(async ({ app }, p) => {
			const f = app.vault.getFileByPath(p);
			return f ? await app.vault.read(f) : "";
		}, DRAWING_SVG_PATH);

		const preview = await browser.$(".embeddable-editor-test-host .ddc_ink_drawing-embed-preview");
		await preview.waitForExist({ timeout: 10000 });
		await preview.click();
		const drawingEditor = await browser.$(".embeddable-editor-test-host .ddc_ink_drawing-editor");
		await drawingEditor.waitForExist({ timeout: 15000 });
		await browser.pause(1000);

		const rect = await browser.execute(() => {
			const el = document.querySelector(".embeddable-editor-test-host .ddc_ink_drawing-editor");
			const r = (el?.querySelector("canvas") ?? el)!.getBoundingClientRect();
			return { x: r.left, y: r.top, width: r.width, height: r.height };
		});
		await browser
			.action("pointer", { parameters: { pointerType: "pen" } })
			.move({ x: Math.round(rect.x + rect.width * 0.25), y: Math.round(rect.y + rect.height * 0.5) })
			.down({ button: 0 })
			.pause(50)
			.move({ x: Math.round(rect.x + rect.width * 0.5), y: Math.round(rect.y + rect.height * 0.35), duration: 150 })
			.move({ x: Math.round(rect.x + rect.width * 0.75), y: Math.round(rect.y + rect.height * 0.65), duration: 150 })
			.up({ button: 0 })
			.perform();
		await browser.pause(800);

		const lockButton = await browser.$(".embeddable-editor-test-host .ink_extended-writing-menu button");
		await lockButton.waitForExist({ timeout: 5000 });
		await lockButton.click();
		await drawingEditor.waitForExist({ reverse: true, timeout: 10000 });
		await browser.pause(1000);

		const svgAfter = await browser.executeObsidian(async ({ app }, p) => {
			const f = app.vault.getFileByPath(p);
			return f ? await app.vault.read(f) : "";
		}, DRAWING_SVG_PATH);
		expect(svgAfter).not.toBe(svgBefore);
	});

	it("accepts a source path with a leading slash", async function () {
		await openEmbeddedEditorModal("/" + SOURCE_PATH);
		await browser.waitUntil(
			async () =>
				(await browser.execute(
					() => document.querySelectorAll(".embeddable-editor-test-host .ddc_ink_widget-root").length,
				)) >= 2,
			{ timeout: 10000, timeoutMsg: "Expected widgets for a normalized source path" },
		);
	});

	it("does not change normal MarkdownView Live Preview and Source mode", async function () {
		await obsidianPage.openFile("01 - Basic Embeds/Single Drawing Embed.md");
		const widgetCount = () =>
			browser.execute(() => document.querySelectorAll(".workspace-leaf.mod-active .ddc_ink_widget-root").length);
		const setSource = (source: boolean) =>
			browser.executeObsidian(async ({ app, obsidian }, source) => {
				const view = app.workspace.getActiveViewOfType(obsidian.MarkdownView)!;
				await view.setState({ ...view.getState(), mode: "source", source }, { history: false } as any);
			}, source);

		await browser.waitUntil(async () => (await widgetCount()) >= 1, { timeout: 10000 });

		// An embedded editor open while the background view is in Source mode still renders widgets.
		await setSource(true);
		await browser.waitUntil(async () => (await widgetCount()) === 0, { timeout: 5000 });
		await openEmbeddedEditorModal(SOURCE_PATH);
		await browser.waitUntil(
			async () =>
				(await browser.execute(
					() => document.querySelectorAll(".embeddable-editor-test-host .ddc_ink_widget-root").length,
				)) >= 1,
			{ timeout: 10000 },
		);
		await closeEmbeddedEditorModal();

		await setSource(false);
		await browser.waitUntil(async () => (await widgetCount()) >= 1, { timeout: 5000 });
	});
});
