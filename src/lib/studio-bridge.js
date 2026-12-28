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
 *    visible text of the element, or an image's alt text and address. The
 *    Studio uses it to start a request like: On the home page, change "See my
 *    work" to ..., or to offer a replacement photo.
 *
 * 3. What the person typed over a piece of text, when the Studio turned
 *    point-and-edit on with `edit: true` (`corelabs:edited`): the words before
 *    and after. The Studio saves that as a draft; nothing here saves anything.
 *
 * 4. Which layout button the person pressed, when the Studio turned
 *    point-and-edit on with `style: true` (`corelabs:styled`). While text is
 *    being typed over, a small bar under it offers Smaller, Larger and three
 *    alignments. A press that is plainly one step of the element's own classes
 *    (`text-xl` to `text-2xl`, `text-[18px]` to `text-[20px]`, adding
 *    `text-center`) is shown at once and reported with the classes before and
 *    after; the Studio saves it to the draft. Anything else is reported as a
 *    request for the Studio to hand to its assistant, and the bar says so
 *    before the press.
 *
 * It also shows one piece of text, one picture, or one element's size and
 * alignment in place of another when the Studio asks (`corelabs:apply`), so a
 * draft's edits can be seen on a page that was built before them. Text is set
 * as text, never as markup; a picture is only ever a web address or a path on
 * this site; a restyle only ever swaps size and alignment classes.
 *
 * Outside an iframe every function here does nothing. Messages are only
 * accepted from the embedding window, and what is sent is text a visitor can
 * already read on the page or has just typed into it.
 */

const PREVIEW_PATH = 'corelabs:preview-path';
const PICK = 'corelabs:pick';
const PICKED = 'corelabs:picked';
const PICK_CANCELLED = 'corelabs:pick-cancelled';
const EDITED = 'corelabs:edited';
const APPLY = 'corelabs:apply';
const STYLED = 'corelabs:styled';

const MARK = 'data-corelabs-pick';
const EDITING = 'data-corelabs-editing';
const STYLE_ID = 'corelabs-pick-style';
const BAR_ID = 'corelabs-style-bar';
// Longer than this is a wall of copy: too much to quote back in a request.
const MAX_TEXT = 300;
const MAX_SRC = 500;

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
	if (embedded())
		tell({
			type: PREVIEW_PATH,
			path: location.pathname,
			pick: true,
			edit: true,
			image: true,
			style: true
		});
}

/** @param {string|null|undefined} value */
const oneLine = (value) => (value || '').replace(/\s+/g, ' ').trim();

/**
 * The text node to type over, when an element's words are one plain run of
 * text: a heading, a button, a paragraph with no links or bold inside it.
 * Anything richer is not edited in place; a click on it starts a request.
 * @param {Element} element
 * @returns {Text|null}
 */
function plainText(element) {
	const texts = [...element.childNodes].filter(
		(child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim()
	);
	if (texts.length !== 1) return null;
	if ([...element.children].some((child) => child.textContent?.trim())) return null;
	return /** @type {Text} */ (texts[0]);
}

/**
 * Where a piece of text sits, so the same words in the page body and in the
 * footer, or in a heading and in a sentence, can be told apart: the element's
 * tag, and the headers, navs, footers and asides around it, outermost first
 * ('' for none, 'footer nav' for a link in the footer's menu).
 * @param {Element} element
 */
function whereIs(element) {
	/** @type {string[]} */
	const regions = [];
	for (let node = element.parentElement; node; node = node.parentElement) {
		const tag = node.tagName.toLowerCase();
		if (['header', 'nav', 'footer', 'aside'].includes(tag)) regions.unshift(tag);
	}
	return { tag: element.tagName.toLowerCase(), landmark: regions.join(' ') };
}

/**
 * Every plain piece of text on the page that reads `text`, optionally only
 * those with a given tag and region (null for any).
 * @param {string} text @param {string|null} [tag] @param {string|null} [landmark]
 * @returns {Text[]}
 */
function findText(text, tag = null, landmark = null) {
	/** @type {Text[]} */
	const found = [];
	if (!text || !document.body) return found;
	const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		const parent = node.parentElement;
		if (!parent || oneLine(node.textContent) !== text || plainText(parent) !== node) continue;
		if (parent.closest(`#${BAR_ID}`)) continue;
		const where = whereIs(parent);
		if (tag !== null && where.tag !== tag) continue;
		if (landmark !== null && where.landmark !== landmark) continue;
		found.push(/** @type {Text} */ (node));
	}
	return found;
}

// --- size and alignment steps -------------------------------------------------
// The same rules the Studio applies to the site's source. Keep them in step
// with `src/lib/cms/style-steps.js` in the Studio.

/** Tailwind's type scale, smallest first: name, size in px, line height. */
const SIZE_STEPS = [
	'xs',
	'sm',
	'base',
	'lg',
	'xl',
	'2xl',
	'3xl',
	'4xl',
	'5xl',
	'6xl',
	'7xl',
	'8xl',
	'9xl'
];
const SIZE_PX = [12, 14, 16, 18, 20, 24, 30, 36, 48, 60, 72, 96, 128];
const SIZE_LEADING = [
	'16px',
	'20px',
	'24px',
	'28px',
	'28px',
	'32px',
	'36px',
	'40px',
	'1',
	'1',
	'1',
	'1',
	'1'
];
const SCREENS = { sm: 640, md: 768, lg: 1024, xl: 1280, '2xl': 1536 };
const SCREEN_PREFIX = /^(?:max-)?(?:sm|md|lg|xl|2xl)$/;
const SCALE_CLASS = new RegExp(`^text-(${SIZE_STEPS.join('|')})$`);
const LENGTH_CLASS = /^text-\[(\d*\.?\d+)(px|rem)\]$/;
const OTHER_SIZE_CLASS =
	/^text-\[(?:length:)?[^\]]*(?:clamp|calc|min|max|var|vw|vh|em|%|pt)[^\]]*\]$/;
const ALIGN_CLASS = /^text-(left|center|right|justify|start|end)$/;

/** @param {string} classes */
const tokensOf = (classes) => (classes || '').split(/\s+/).filter(Boolean);

/** @param {string} token @returns {{ prefixes: string[], core: string }} */
function splitToken(token) {
	// A colon inside brackets belongs to the value.
	const parts = token.split(/:(?![^[]*\])/);
	return { prefixes: parts.slice(0, -1), core: parts[parts.length - 1] };
}

/** @param {string} core */
const isSize = (core) => SCALE_CLASS.test(core) || LENGTH_CLASS.test(core);

/** @param {string} core @param {number} direction */
function stepSize(core, direction) {
	const scale = core.match(SCALE_CLASS);
	if (scale) {
		const next = SIZE_STEPS[SIZE_STEPS.indexOf(scale[1]) + direction];
		return next ? `text-${next}` : core;
	}
	const length = core.match(LENGTH_CLASS);
	if (!length) return core;
	const perUnit = length[2] === 'rem' ? 16 : 1;
	const px = Number(length[1]) * perUnit;
	const next =
		direction > 0
			? SIZE_PX.find((rung) => rung > px)
			: [...SIZE_PX].reverse().find((rung) => rung < px);
	return next ? `text-[${Number((next / perUnit).toFixed(4))}${length[2]}]` : core;
}

/**
 * A layout button applied to a class list: the new list, or why this element
 * cannot take the step directly ('limit' and 'same' mean there is nothing to do).
 * @param {string} classes
 * @param {{ size?: number, align?: string }} change
 * @returns {{ classes: string } | { refused: 'other'|'limit'|'same' }}
 */
function stepClasses(classes, change) {
	const tokens = tokensOf(classes);
	const parsed = tokens.map(splitToken);
	if (change.size) {
		if (parsed.some(({ core }) => !LENGTH_CLASS.test(core) && OTHER_SIZE_CLASS.test(core)))
			return { refused: 'other' };
		const sized = parsed.filter(({ core }) => isSize(core));
		if (!sized.length) return { refused: 'other' };
		if (!sized.every(({ prefixes }) => prefixes.every((prefix) => SCREEN_PREFIX.test(prefix))))
			return { refused: 'other' };
		const next = parsed
			.map(({ prefixes, core }) =>
				[
					...prefixes,
					isSize(core) ? stepSize(core, /** @type {number} */ (change.size)) : core
				].join(':')
			)
			.join(' ');
		return next === tokens.join(' ') ? { refused: 'limit' } : { classes: next };
	}
	const aligned = parsed.filter(({ core }) => ALIGN_CLASS.test(core));
	if (aligned.some(({ prefixes }) => prefixes.length)) return { refused: 'other' };
	const wanted = `text-${change.align}`;
	if (aligned.length === 1 && aligned[0].core === wanted) return { refused: 'same' };
	let placed = false;
	const next = tokens.flatMap((token) => {
		if (!ALIGN_CLASS.test(token)) return [token];
		if (placed) return [];
		placed = true;
		return [wanted];
	});
	if (!placed) next.push(wanted);
	return { classes: next.join(' ') };
}

/**
 * Show an element with one class list in place of another. The classes are
 * swapped, and the size and alignment are also set on the element itself: the
 * page's stylesheet was built before this change and may not hold the new class.
 * @param {HTMLElement} element @param {string} from @param {string} to
 */
function showClasses(element, from, to) {
	const before = tokensOf(from);
	const after = tokensOf(to);
	if (tokensOf(element.getAttribute('class') || '').join(' ') === before.join(' ')) {
		// The usual case: the list is written whole, in the order the source will have it.
		element.setAttribute('class', after.join(' '));
	} else {
		for (const token of before) if (!after.includes(token)) element.classList.remove(token);
		for (const token of after) if (!before.includes(token)) element.classList.add(token);
	}

	// The size class that applies at this width: the widest matching screen wins.
	let best = -1;
	let size = '';
	let leading = '';
	const root = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
	for (const { prefixes, core } of after.map(splitToken)) {
		if (!isSize(core) || prefixes.some((prefix) => prefix.startsWith('max-'))) continue;
		const width = Math.max(
			0,
			...prefixes.map((prefix) => SCREENS[/** @type {keyof typeof SCREENS} */ (prefix)] ?? 0)
		);
		if (width < best || window.innerWidth < width) continue;
		best = width;
		const scale = core.match(SCALE_CLASS);
		const length = core.match(LENGTH_CLASS);
		if (scale) {
			const at = SIZE_STEPS.indexOf(scale[1]);
			size = `${(SIZE_PX[at] / 16) * root}px`;
			leading = SIZE_LEADING[at].endsWith('px')
				? `${(parseFloat(SIZE_LEADING[at]) / 16) * root}px`
				: SIZE_LEADING[at];
		} else if (length) {
			size = length[2] === 'rem' ? `${Number(length[1]) * root}px` : `${length[1]}px`;
			leading = '';
		}
	}
	element.style.fontSize = size;
	// An element with its own line spacing keeps it.
	element.style.lineHeight = after.some((token) => /(^|:)leading-/.test(token)) ? '' : leading;
	const align = after
		.map(splitToken)
		.find(({ prefixes, core }) => !prefixes.length && ALIGN_CLASS.test(core));
	element.style.textAlign = align ? align.core.slice('text-'.length) : '';
}

/**
 * What a click on this node would start a request about, or null when it is
 * nothing a person could name (empty space, a whole section).
 * @param {EventTarget|null} node
 * @returns {{ element: Element, kind: 'text'|'image', text: string, src?: string }|null}
 */
function describe(node) {
	if (!(node instanceof Element) || node.closest(`#${BAR_ID}`)) return null;
	const image = node.closest('img, picture');
	if (image) {
		const img = image instanceof HTMLImageElement ? image : image.querySelector('img');
		return {
			element: image,
			kind: 'image',
			text: (img?.alt || '').trim(),
			// The address as the page wrote it, which is how the Studio finds the
			// image in the site's files.
			src: (img?.getAttribute('src') || '').slice(0, MAX_SRC)
		};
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
	// Whether a click on plain text edits it in place (the Studio decides).
	let editing = false;
	// Whether text being edited also gets the size and alignment bar.
	let styling = false;
	/** @type {HTMLElement|null} */
	let bar = null;
	/** Elements shown restyled, and the classes they were given: redone when the frame is resized. */
	/** @type {Map<HTMLElement, { from: string, to: string }>} */
	const restyled = new Map();
	/** @type {Element|null} */
	let marked = null;
	/** @type {{ element: HTMLElement, node: Text, raw: string, before: string, where: { tag: string, landmark: string, count: number }, stop: () => void }|null} */
	let active = null;

	/** @param {Element|null} element */
	const mark = (element) => {
		if (marked === element) return;
		marked?.removeAttribute(MARK);
		marked = element;
		marked?.setAttribute(MARK, '');
	};

	/** @param {MouseEvent} event */
	const onOver = (event) => {
		if (!active) mark(describe(event.target)?.element ?? null);
	};

	/**
	 * Finish typing: keep the new words and tell the Studio, or put the old
	 * ones back.
	 * @param {boolean} keep
	 */
	function finishEdit(keep) {
		if (!active) return;
		const { element, node, raw, before, where, stop } = active;
		active = null;
		stop();
		closeBar();
		element.removeAttribute('contenteditable');
		element.removeAttribute(EDITING);
		const after = oneLine(element.textContent);
		if (!keep || !after || after === before) {
			if (node.isConnected) node.textContent = raw;
			else element.textContent = raw;
			return;
		}
		tell({ type: EDITED, kind: 'text', before, after, path: location.pathname, ...where });
	}

	function closeBar() {
		bar?.remove();
		bar = null;
		window.removeEventListener('scroll', placeBar, true);
		window.removeEventListener('resize', placeBar);
	}

	/** Keep the bar just under the text being edited, inside the frame. */
	function placeBar() {
		if (!bar || !active) return;
		const box = active.element.getBoundingClientRect();
		const height = bar.offsetHeight || 34;
		const below = box.bottom + 8;
		const top = below + height > window.innerHeight ? Math.max(4, box.top - height - 8) : below;
		const left = Math.min(
			Math.max(4, box.left),
			Math.max(4, window.innerWidth - bar.offsetWidth - 4)
		);
		bar.style.top = `${top}px`;
		bar.style.left = `${left}px`;
	}

	/**
	 * Whether one line of text has no room to move in its box, so an alignment
	 * would change nothing a person could see.
	 * @param {HTMLElement} element
	 */
	function noRoomToAlign(element) {
		const style = getComputedStyle(element);
		// Text in an inline, flex or grid box is only as wide as its words.
		if (/^inline|flex|grid/.test(style.display)) return true;
		const range = document.createRange();
		range.selectNodeContents(element);
		const lines = range.getClientRects();
		if (lines.length !== 1) return false;
		const room =
			element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
		return room - lines[0].width < 8;
	}

	/** Draw the bar's buttons for the element being edited, as it is now. */
	function drawBar() {
		if (!bar || !active) return;
		const element = active.element;
		const classes = element.getAttribute('class') || '';
		const larger = stepClasses(classes, { size: 1 });
		const smaller = stepClasses(classes, { size: -1 });
		// A step this bridge cannot take is a request to the Studio's assistant.
		const sizeAsks = 'refused' in larger && larger.refused === 'other';
		const alignAsks =
			noRoomToAlign(element) ||
			['left', 'center', 'right'].some((align) => {
				const step = stepClasses(classes, { align });
				return 'refused' in step && step.refused === 'other';
			});
		const now = getComputedStyle(element).textAlign;
		const lines = {
			left: 'M2 3h12M2 6.5h8M2 10h12M2 13.5h8',
			center: 'M2 3h12M4 6.5h8M2 10h12M4 13.5h8',
			right: 'M2 3h12M6 6.5h8M2 10h12M6 13.5h8'
		};
		const button =
			'all:unset;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;min-width:28px;height:26px;padding:0 6px;border-radius:5px;cursor:pointer;font:600 12px/1 system-ui,sans-serif;color:#fff';
		const label = 'font:500 11px/1 system-ui,sans-serif;color:#a1a1aa;padding:0 4px 0 6px';
		const asks =
			'<span style="font:500 11px/1 system-ui,sans-serif;color:#c4b5fd;padding:0 6px 0 2px">asks Sven</span>';
		/** @param {string} press @param {string} name @param {string} inner @param {boolean} off @param {boolean} on */
		const make = (press, name, inner, off = false, on = false) =>
			`<button type="button" data-press="${press}" aria-label="${name}" title="${name}"${off ? ' disabled' : ''} style="${button}${on ? ';background:#7c3aed' : ''}${off ? ';opacity:.35;cursor:default' : ''}">${inner}</button>`;
		const icon = (/** @type {keyof typeof lines} */ align) =>
			`<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="${lines[align]}"/></svg>`;
		bar.innerHTML =
			`<span style="${label}">Size</span>` +
			make('smaller', 'Smaller', 'A−', 'refused' in smaller && smaller.refused === 'limit') +
			make('larger', 'Larger', 'A+', 'refused' in larger && larger.refused === 'limit') +
			(sizeAsks ? asks : '') +
			'<span style="width:1px;height:16px;background:#3f3f46;margin:0 4px"></span>' +
			`<span style="${label}">Align</span>` +
			make(
				'left',
				'Align left',
				icon('left'),
				false,
				!alignAsks && (now === 'left' || now === 'start')
			) +
			make('center', 'Center', icon('center'), false, !alignAsks && now === 'center') +
			make(
				'right',
				'Align right',
				icon('right'),
				false,
				!alignAsks && (now === 'right' || now === 'end')
			) +
			(alignAsks ? asks : '');
		placeBar();
	}

	function openBar() {
		closeBar();
		bar = document.createElement('div');
		bar.id = BAR_ID;
		bar.setAttribute('role', 'toolbar');
		bar.setAttribute('aria-label', 'Size and alignment');
		bar.style.cssText =
			'position:fixed;z-index:2147483647;display:flex;align-items:center;gap:2px;padding:4px;border-radius:8px;background:#18181b;border:1px solid #3f3f46;white-space:nowrap;user-select:none';
		// A press must not take the cursor out of the text being edited.
		bar.addEventListener('mousedown', (event) => event.preventDefault());
		document.body.append(bar);
		window.addEventListener('scroll', placeBar, true);
		window.addEventListener('resize', placeBar);
		drawBar();
	}

	/**
	 * A layout button was pressed for the text being edited.
	 * @param {string} press
	 */
	function onPress(press) {
		if (!active) return;
		const element = active.element;
		// Words typed so far are saved first, so the restyle is found by them.
		const typed = oneLine(element.textContent);
		if (typed && typed !== active.before) {
			tell({
				type: EDITED,
				kind: 'text',
				before: active.before,
				after: typed,
				path: location.pathname,
				...active.where
			});
			active.before = typed;
			active.raw = element.textContent || '';
			active.where = {
				...active.where,
				count: findText(typed, active.where.tag, active.where.landmark).length
			};
		}
		const change =
			press === 'larger' ? { size: 1 } : press === 'smaller' ? { size: -1 } : { align: press };
		const from = element.getAttribute('class') || '';
		const step = stepClasses(from, change);
		const report = {
			type: STYLED,
			change,
			text: active.before,
			path: location.pathname,
			...active.where
		};
		if ('refused' in step && step.refused !== 'other') return;
		if ('refused' in step || (change.align && noRoomToAlign(element))) {
			// Not a plain step: the Studio hands it on as a request.
			finishEdit(true);
			tell({ ...report, direct: false });
			setPicking(false);
			return;
		}
		showClasses(element, from, step.classes);
		restyled.set(element, { from, to: step.classes });
		tell({ ...report, direct: true, from, to: step.classes });
		drawBar();
	}

	/** A resized frame may cross a screen width: sizes shown by hand follow. */
	const onResize = () => {
		for (const [element, { from, to }] of restyled) {
			if (element.isConnected) showClasses(element, from, to);
			else restyled.delete(element);
		}
	};

	/**
	 * Let the person type over an element's text, in place.
	 * @param {HTMLElement} element @param {Text} node
	 */
	function startEdit(element, node) {
		finishEdit(true);
		mark(null);
		const raw = node.textContent || '';
		const before = oneLine(raw);
		const place = whereIs(element);
		// Counted now, before typing changes what the page says.
		const where = { ...place, count: findText(before, place.tag, place.landmark).length };

		/** @param {KeyboardEvent} event */
		const onEditKey = (event) => {
			if (event.key === 'Enter' && !event.shiftKey) {
				event.preventDefault();
				finishEdit(true);
				element.blur();
			} else if (event.key === ' ' && element.closest('button, summary')) {
				// A button reads Space as a press. Here it is a space.
				event.preventDefault();
				document.execCommand('insertText', false, ' ');
			}
		};
		const onBlur = () => finishEdit(true);
		element.addEventListener('keydown', onEditKey);
		element.addEventListener('blur', onBlur);
		active = {
			element,
			node,
			raw,
			before,
			where,
			stop: () => {
				element.removeEventListener('keydown', onEditKey);
				element.removeEventListener('blur', onBlur);
			}
		};

		element.setAttribute('contenteditable', 'plaintext-only');
		// Older browsers do not know plaintext-only and read it as off.
		if (!element.isContentEditable) element.setAttribute('contenteditable', 'true');
		element.setAttribute(EDITING, '');
		element.focus();
		const range = document.createRange();
		range.selectNodeContents(node);
		const selection = window.getSelection();
		selection?.removeAllRanges();
		selection?.addRange(range);
		if (styling) openBar();
	}

	/** @param {MouseEvent} event */
	const onClick = (event) => {
		// While picking, a click chooses. It never follows a link or submits a form.
		event.preventDefault();
		event.stopPropagation();
		if (bar && event.target instanceof Element && bar.contains(event.target)) {
			const press = event.target.closest('button')?.getAttribute('data-press');
			if (press) onPress(press);
			return;
		}
		// A click inside the text being typed over only moves the cursor.
		if (active?.element.contains(/** @type {Node} */ (event.target))) return;
		finishEdit(true);
		const target = describe(event.target);
		if (!target) return;
		if (editing && target.kind === 'text' && target.element instanceof HTMLElement) {
			const node = plainText(target.element);
			if (node) return startEdit(target.element, node);
		}
		tell({
			type: PICKED,
			kind: target.kind,
			text: target.text,
			path: location.pathname,
			...(target.src ? { src: target.src } : {})
		});
		setPicking(false);
	};

	/** @param {KeyboardEvent} event */
	const onKey = (event) => {
		if (event.key !== 'Escape') return;
		// The first Escape drops what is being typed; the next one stops editing.
		if (active) return finishEdit(false);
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
			style.textContent =
				`[${MARK}]{outline:2px solid #7c3aed!important;outline-offset:2px!important;cursor:pointer!important}` +
				`[${EDITING}]{outline:2px solid #7c3aed!important;outline-offset:2px!important;cursor:text!important}`;
			document.head.append(style);
		} else {
			finishEdit(true);
			mark(null);
			document.getElementById(STYLE_ID)?.remove();
		}
	}

	/**
	 * Show one piece of plain text in place of another: everywhere it appears,
	 * or only in the kind of element and region the Studio names.
	 * @param {string} find @param {string} replace
	 * @param {string|null} tag @param {string|null} landmark
	 */
	function applyText(find, replace, tag, landmark) {
		if (!replace) return;
		for (const node of findText(find, tag, landmark)) {
			if (node.parentElement !== active?.element) node.textContent = replace;
		}
	}

	/**
	 * Show another picture in place of one on the page. Only a web address or a
	 * path on this site is ever shown.
	 * @param {string} find the image's address as the page wrote it
	 * @param {string} replace
	 */
	function applyImage(find, replace) {
		if (!find || !/^(https:\/\/|\/(?!\/))/.test(replace)) return;
		for (const img of document.querySelectorAll('img')) {
			if (img.getAttribute('src') !== find) continue;
			for (const source of img.closest('picture')?.querySelectorAll('source') ?? [])
				source.remove();
			img.removeAttribute('srcset');
			img.setAttribute('src', replace);
		}
	}

	/**
	 * Show an element with one class list in place of another, wherever its
	 * words appear in the named kind of element and region. Only an element
	 * that still has the old classes is touched: a page built after the change
	 * already shows it. Only size and alignment classes are ever swapped.
	 * @param {string} find @param {string|null} tag @param {string|null} landmark
	 * @param {string} from @param {string} to
	 */
	function applyStyle(find, tag, landmark, from, to) {
		const before = tokensOf(from);
		const after = tokensOf(to);
		const gone = before.filter((token) => !after.includes(token));
		const added = after.filter((token) => !before.includes(token));
		const restyles = (/** @type {string} */ token) => {
			const { core } = splitToken(token);
			return isSize(core) || ALIGN_CLASS.test(core);
		};
		if (![...gone, ...added].every(restyles) || !(gone.length || added.length)) return;
		for (const node of findText(find, tag, landmark)) {
			const element = node.parentElement;
			if (!element) continue;
			const has = (/** @type {string} */ token) => element.classList.contains(token);
			if (!gone.every(has) || (added.length && added.every(has))) continue;
			showClasses(element, from, to);
			restyled.set(element, { from, to });
		}
		drawBar();
	}

	/** @param {MessageEvent} event */
	const onMessage = (event) => {
		if (event.source !== window.parent) return;
		const data = event.data;
		if (data?.type === PICK) {
			editing = data.on === true && data.edit === true;
			styling = editing && data.style === true;
			setPicking(data.on === true);
		} else if (data?.type === APPLY && data.kind === 'text') {
			if (typeof data.find === 'string' && typeof data.replace === 'string') {
				applyText(
					oneLine(data.find),
					oneLine(data.replace),
					typeof data.tag === 'string' ? data.tag : null,
					typeof data.landmark === 'string' ? data.landmark : null
				);
			}
		} else if (data?.type === APPLY && data.kind === 'style') {
			if ([data.find, data.from, data.to].every((value) => typeof value === 'string')) {
				applyStyle(
					oneLine(data.find),
					typeof data.tag === 'string' ? data.tag : null,
					typeof data.landmark === 'string' ? data.landmark : null,
					data.from,
					data.to
				);
			}
		} else if (data?.type === APPLY && data.kind === 'image') {
			if (typeof data.find === 'string' && typeof data.replace === 'string') {
				applyImage(data.find, data.replace);
			}
		}
	};

	window.addEventListener('message', onMessage);
	window.addEventListener('resize', onResize);
	return () => {
		window.removeEventListener('message', onMessage);
		window.removeEventListener('resize', onResize);
		setPicking(false);
	};
}
