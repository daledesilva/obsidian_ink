import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entry = path.join(repoRoot, 'scripts', 'pen-calibration', 'pen-calibration-sheet.ts');
const outFile = path.join(repoRoot, 'dist', 'pen-calibration.html');

/**
 * Bundles the pen calibration sheet (real palette solver + tuning UI) into one self-contained
 * HTML file under dist/ (git-ignored). Open it in a browser to tune pen colour rungs and hues.
 */
const result = await esbuild.build({
	entryPoints: [entry],
	bundle: true,
	format: 'iife',
	target: 'es2020',
	write: false,
	logLevel: 'silent',
});
const script = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pen calibration</title>
<style>
	:root { color-scheme: dark; --chrome: var(--background, #2b2b2b); --chrome-2: var(--secondary, #353535); --text: var(--foreground, #e8e8e8); --muted: var(--muted-foreground, #a8a8a8); }
	* { box-sizing: border-box; }
	body { margin: 0; background: var(--chrome); color: var(--text); font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
	header { padding: 16px 16px 8px; }
	h1 { margin: 0 0 4px; font-size: 18px; }
	.hint { margin: 0 0 10px; color: var(--muted); max-width: 900px; }
	.toolbar { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
	button { background: var(--chrome-2); color: var(--text); border: 1px solid var(--border, #4a4a4a); border-radius: 6px; padding: 5px 10px; cursor: pointer; font: inherit; }
	button:hover { background: #404040; }
	.warning { margin: 0 16px 8px; padding: 8px 10px; border-radius: 6px; background: #5a3a14; color: #ffd9a8; }
	.warning[hidden] { display: none; }
	.controls-wrap { padding: 0 16px 12px; overflow-x: auto; }
	table.controls { border-collapse: collapse; min-width: 760px; }
	.controls th { text-align: left; font-weight: 600; color: var(--muted); padding: 4px 8px; }
	.controls td { padding: 4px 8px; white-space: nowrap; }
	.controls input[type=range] { width: 110px; vertical-align: middle; }
	.readout { display: inline-block; width: 44px; text-align: right; color: var(--muted); font-variant-numeric: tabular-nums; }
	.swatch-cell span:last-child { margin-left: 6px; }
	.swatch { display: inline-block; width: 14px; height: 14px; border-radius: 50%; vertical-align: middle; margin-right: 2px; border: 1px solid #0006; }
	.panels { display: grid; grid-template-columns: repeat(auto-fill, minmax(560px, 1fr)); gap: 12px; padding: 0 16px 16px; }
	.panel { border-radius: 10px; padding: 12px 14px; overflow-x: auto; }
	.panel-title { margin: 0 0 8px; font-size: 13px; font-weight: 600; }
	.ladder { display: flex; gap: 4px; margin-bottom: 10px; }
	.rows { display: flex; flex-direction: column; gap: 2px; margin-bottom: 12px; }
	.row { display: flex; align-items: center; gap: 4px; }
	.row-label { width: 56px; flex-shrink: 0; font-size: 12px; }
	.row-value { width: 28px; text-align: right; font-size: 11px; font-variant-numeric: tabular-nums; }
	.note { display: flex; flex-direction: column; }
	.note-line { display: flex; }
	svg { display: block; flex-shrink: 0; }
	@media (max-width: 620px) { .panels { grid-template-columns: 1fr; padding: 0 8px 16px; } }
</style>
</head>
<body>
<div id="app"></div>
<script>${script}</script>
</body>
</html>
`;

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, html);
console.log(`Wrote ${path.relative(repoRoot, outFile)}`);
