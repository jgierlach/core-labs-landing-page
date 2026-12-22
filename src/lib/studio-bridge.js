/**
 * Core Labs Studio bridge (do not remove).
 *
 * When this site renders inside the Core Labs Studio's preview frame, it tells
 * the Studio two things, and nothing else:
 *
 * 1. Which page the frame is showing (`corelabs:preview-path`), so Studio
 *    tools open scoped to the page being looked at.
 * 2. What the person clicked, but only after the Studio turned point-and-edit
 *    on (`corelabs:pick`) and only for that one click (`corelabs:picked`): the
 *    visible text of the element, or an image's alt text. The Studio uses it
 *    to start a request like: On the home page, change "See my work" to ...
 *
 * Outside an iframe every function here does nothing. Messages are only
 * accepted from the embedding window, and what is sent is text a visitor can
 * already read on the page.
 */

const PREVIEW_PATH = 'corelabs:preview-path';
const PICK = 'corelabs:pick';
const PICKED = 'corelabs:picked';
const PICK_CANCELLED = 'corelabs:pick-cancelled';

const MARK = 'data-corelabs-pick';
const STYLE_ID = 'corelabs-pick-style';
// Longer than this is a wall of copy: too much to quote back in a request.
const MAX_TEXT = 300;

const embedded = () => typeof window !== 'undefined' && window.parent !== window;

/** @param {Record<string, unknown>} message */
function tell(message) {
	try {
		window.parent.postMessage(message, '*');
	} catch {
		// Sandboxed embedder: nothing to report to.
	}
}

/** Report the current page. Call it after every navigation. */
export function announcePage() {
	if (embedded()) tell({ type: PREVIEW_PATH, path: location.pathname, pick: true });
}

/**
 * What a click on this node would start a request about, or null when it is
 * nothing a person could name (empty space, a whole section).
 * @param {EventTarget|null} node
 * @returns {{ element: Element, kind: 'text'|'image', text: string }|null}
 */
function describe(node) {
	if (!(node instanceof Element)) return null;
	const image = node.closest('img, picture');
	if (image) {
		const img = image instanceof HTMLImageElement ? image : image.querySelector('img');
		return { element: image, kind: 'image', text: (img?.alt || '').trim() };
	}
	// Only an element that holds words of its own: a heading, a paragraph, a
	// button. The empty space of a section holds none, so it picks nothing.
	const ownsText = [...node.childNodes].some(
		(child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim()
	);
	if (!ownsText) return null;
	const text = (node instanceof HTMLElement ? node.innerText : node.textContent || '')
		.replace(/\s+/g, ' ')
		.trim();
	if (!text || text.length > MAX_TEXT) return null;
	return { element: node, kind: 'text', text };
}

/**
 * Listen for the Studio turning point-and-edit on. Call once from the root
 * layout's `onMount`; returns the cleanup.
 * @returns {() => void}
 */
export function connectStudio() {
	if (!embedded()) return () => {};

	let picking = false;
	/** @type {Element|null} */
	let marked = null;

	/** @param {Element|null} element */
	const mark = (element) => {
		if (marked === element) return;
		marked?.removeAttribute(MARK);
		marked = element;
		marked?.setAttribute(MARK, '');
	};

	/** @param {MouseEvent} event */
	const onOver = (event) => mark(describe(event.target)?.element ?? null);

	/** @param {MouseEvent} event */
	const onClick = (event) => {
		// While picking, a click chooses. It never follows a link or submits a form.
		event.preventDefault();
		event.stopPropagation();
		const target = describe(event.target);
		if (!target) return;
		tell({ type: PICKED, kind: target.kind, text: target.text, path: location.pathname });
		setPicking(false);
	};

	/** @param {KeyboardEvent} event */
	const onKey = (event) => {
		if (event.key !== 'Escape') return;
		setPicking(false);
		tell({ type: PICK_CANCELLED });
	};

	/** @param {boolean} on */
	function setPicking(on) {
		if (on === picking) return;
		picking = on;
		const change = on ? 'addEventListener' : 'removeEventListener';
		document[change]('mouseover', onOver, true);
		document[change]('click', onClick, true);
		document[change]('keydown', onKey, true);
		if (on) {
			const style = document.createElement('style');
			style.id = STYLE_ID;
			style.textContent = `[${MARK}]{outline:2px solid #7c3aed!important;outline-offset:2px!important;cursor:pointer!important}`;
			document.head.append(style);
		} else {
			mark(null);
			document.getElementById(STYLE_ID)?.remove();
		}
	}

	/** @param {MessageEvent} event */
	const onMessage = (event) => {
		if (event.source !== window.parent || event.data?.type !== PICK) return;
		setPicking(event.data.on === true);
	};

	window.addEventListener('message', onMessage);
	return () => {
		window.removeEventListener('message', onMessage);
		setPicking(false);
	};
}
