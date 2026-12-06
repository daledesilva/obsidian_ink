/**
 * Cross-window safe DOM type guards.
 * Pop-out windows and separate settings/mobile documents have their own global
 * constructors, so plain `node instanceof HTMLElement` returns false from the
 * main plugin realm, and Obsidian 1.16 deprecates `Node.prototype.instanceOf`.
 */

export function createDetachedDiv(doc: Document): HTMLDivElement {
	const targetWin = doc.defaultView as (Window & { createDiv?: typeof createDiv }) | null;
	if (typeof targetWin?.createDiv === 'function') {
		return targetWin.createDiv();
	}
	return createDiv();
}

export function isElement(node: unknown): node is Element {
	if (!node || typeof node !== 'object') return false;
	const doc = (node as { ownerDocument?: Document | null }).ownerDocument;
	const win = doc?.defaultView;
	if (win?.Element) return node instanceof win.Element;
	return typeof Element !== 'undefined' && node instanceof Element;
}

export function isHtmlElement(node: unknown): node is HTMLElement {
	if (!node || typeof node !== 'object') return false;
	const doc = (node as { ownerDocument?: Document | null }).ownerDocument;
	const win = doc?.defaultView;
	if (win?.HTMLElement) return node instanceof win.HTMLElement;
	return typeof HTMLElement !== 'undefined' && node instanceof HTMLElement;
}

export function isHtmlImageElement(node: unknown): node is HTMLImageElement {
	if (!node || typeof node !== 'object') return false;
	const doc = (node as { ownerDocument?: Document | null }).ownerDocument;
	const win = doc?.defaultView;
	if (win?.HTMLImageElement) return node instanceof win.HTMLImageElement;
	return typeof HTMLImageElement !== 'undefined' && node instanceof HTMLImageElement;
}

export function isSvgElement(node: unknown): node is SVGElement {
	if (!node || typeof node !== 'object') return false;
	const doc = (node as { ownerDocument?: Document | null }).ownerDocument;
	const win = doc?.defaultView;
	if (win?.SVGElement) return node instanceof win.SVGElement;
	return typeof SVGElement !== 'undefined' && node instanceof SVGElement;
}
