import { browser, expect } from "@wdio/globals";
import { obsidianPage } from "wdio-obsidian-service";
import { dismissBlockingPopups } from "./helpers/dismiss-popups";

const REAL_WRITING_A = "Ink/Writing/transcription/short - single paragraph.svg";
const REAL_WRITING_B = "Ink/Writing/transcription/short - bullets.svg";

describe("Canvas dark mode ink embeds", function () {
	before(async function () {
		await dismissBlockingPopups();
	});

	it("renders readable light strokes on Canvas in dark mode (reading, transcribed, and Live Preview editing)", async function () {
		await browser.executeObsidian(({ app }) => {
			(app as any).setTheme?.("obsidian");
			(app.vault as any).setConfig?.("theme", "obsidian");
			document.body.classList.remove("theme-light");
			document.body.classList.add("theme-dark");
		});

		// Hide the left sidebar so the Canvas cards are large and clear.
		await browser.executeObsidian(({ app }) => {
			(app.workspace.leftSplit as any)?.collapse?.();
		});

		const noteEditingPath = "08e - Canvas/Note Being Edited on Canvas.md";
		const noteEditingContent = `# Editing Note Card\n\n ![InkWriting](<${REAL_WRITING_A}>) [Edit Writing](https://youtu.be/2arL1jh8ihA?type=inkWriting)\n`;

		const noteTranscribedPath = "08e - Canvas/Transcribed Ink Note.md";
		const noteTranscribedContent = `# Transcribed Note Card\n\n ![Shopping list and meeting notes](<${REAL_WRITING_B}>) [Edit Writing](https://youtu.be/2arL1jh8ihA?type=inkWriting)\n`;

		const noteReadingPath = "08e - Canvas/Untranscribed Ink Note.md";
		const noteReadingContent = `# Untranscribed Note Card\n\n ![InkWriting](<${REAL_WRITING_A}>) [Edit Writing](https://youtu.be/2arL1jh8ihA?type=inkWriting)\n`;

		const canvasPath = "08e - Canvas/Dark Mode Validation.canvas";
		const canvasJson = JSON.stringify({
			nodes: [
				{
					id: "node-editing",
					type: "file",
					file: noteEditingPath,
					x: -560,
					y: -340,
					width: 520,
					height: 400,
				},
				{
					id: "node-transcribed",
					type: "file",
					file: noteTranscribedPath,
					x: 0,
					y: -340,
					width: 520,
					height: 400,
				},
				{
					id: "node-reading",
					type: "file",
					file: noteReadingPath,
					x: -560,
					y: 100,
					width: 520,
					height: 400,
				},
				{
					id: "node-text-card",
					type: "text",
					text: `# Text Card\n\n ![InkWriting](<${REAL_WRITING_B}>) [Edit Writing](https://youtu.be/2arL1jh8ihA?type=inkWriting)\n`,
					x: 0,
					y: 100,
					width: 520,
					height: 400,
				},
			],
			edges: [],
		}, null, 2);

		await browser.executeObsidian(async ({ app }, files: Array<[string, string]>) => {
			for (const [path, content] of files) {
				const existing = app.vault.getAbstractFileByPath(path);
				if (existing) await app.vault.delete(existing);
				await app.vault.create(path, content);
			}
		}, [
			[noteEditingPath, noteEditingContent],
			[noteTranscribedPath, noteTranscribedContent],
			[noteReadingPath, noteReadingContent],
			[canvasPath, canvasJson],
		]);

		await obsidianPage.openFile(canvasPath);
		await browser.pause(3000);

		await browser.executeObsidian(({ app }) => {
			const leaf = app.workspace.activeLeaf;
			(leaf?.view as any)?.canvas?.zoomToFit?.();
		});
		await browser.pause(1500);

		// Verify all unselected cards render themed light strokes (never baked #000000).
		const overviewFills = await browser.execute(() => {
			return [...document.querySelectorAll(".canvas-node")].map((node) => {
				const label = node.querySelector(".canvas-node-label")?.textContent ?? "Text Card";
				const paths = [...node.querySelectorAll(".ddc_ink_writing-embed-preview path, .ddc_ink_drawing-embed-preview path")];
				return {
					label,
					pathCount: paths.length,
					fills: paths.slice(0, 2).map((p) => getComputedStyle(p).fill),
				};
			});
		});
		expect(overviewFills).toHaveLength(4);
		for (const card of overviewFills) {
			expect(card.pathCount).toBeGreaterThan(0);
			for (const fill of card.fills) {
				expect(fill).not.toBe("rgb(0, 0, 0)");
			}
		}

		// Enter Live Preview edit mode on the first note card ("Note Being Edited on Canvas").
		const firstNode = await browser.$(".canvas-node");
		await firstNode.doubleClick();
		await browser.pause(600);
		const editModeBtn = await browser.$(".canvas-menu button:last-child");
		await editModeBtn.waitForExist({ timeout: 5000 });
		await editModeBtn.click();

		await browser.waitUntil(
			async () => {
				return browser.execute(() => {
					const iframe = document.querySelector<HTMLIFrameElement>(".canvas-node.is-editing iframe.embed-iframe");
					const editDoc = iframe?.contentDocument ?? document;
					return editDoc.querySelectorAll(".cm-editor .ddc_ink_widget-root .ddc_ink_writing-embed-preview path").length > 0;
				});
			},
			{ timeout: 10000, timeoutMsg: "Expected Live Preview ink widget to mount inside Canvas card" },
		);

		const editFills = await browser.execute(() => {
			const iframe = document.querySelector<HTMLIFrameElement>(".canvas-node.is-editing iframe.embed-iframe");
			const editDoc = iframe?.contentDocument ?? document;
			const editWin = editDoc.defaultView ?? window;
			const paths = [...editDoc.querySelectorAll(".cm-editor .ddc_ink_widget-root .ddc_ink_writing-embed-preview path")];
			return paths.slice(0, 5).map((p) => editWin.getComputedStyle(p).fill);
		});
		expect(editFills.length).toBeGreaterThan(0);
		expect(editFills[0]).not.toBe("rgb(0, 0, 0)");
	});
});
