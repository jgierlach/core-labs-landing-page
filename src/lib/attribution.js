/**
 * Core Labs lead attribution (do not remove).
 *
 * Remembers how a visitor arrived, for the length of one browser tab's
 * session, and sends it with any form they submit. It is what lets the Core
 * Labs monthly report say how many enquiries came from search.
 *
 * What is kept: the path of the first page they saw, the site that linked
 * them here (its origin only), `utm_` campaign tags, and the name of an ad
 * click id if the address had one (never its value). Nothing about the
 * person, and nothing that outlives the tab: it lives in `sessionStorage`.
 *
 * Wiring, already done in this boilerplate:
 *   - `src/routes/+layout.svelte` calls `captureAttribution()` on mount
 *   - every form sends `withAttribution(body)` as its fetch body
 */

const KEY = 'cl_attribution';
const CLICK_IDS = ['gclid', 'gbraid', 'wbraid', 'msclkid', 'fbclid'];
const TAGS = ['utm_source', 'utm_medium', 'utm_campaign'];

/**
 * Records the arrival once per tab session. Call it from the root layout's
 * `onMount`. Later pages in the same session change nothing.
 */
export function captureAttribution() {
	try {
		if (sessionStorage.getItem(KEY)) return;
		const query = new URLSearchParams(location.search);
		/** @type {Record<string, string>} */
		const arrival = { landing_page: location.pathname };
		if (document.referrer) {
			const from = new URL(document.referrer);
			if (from.host !== location.host) arrival.referrer = from.origin;
		}
		for (const tag of TAGS) {
			const value = query.get(tag);
			if (value) arrival[tag] = value.slice(0, 100);
		}
		const clickId = CLICK_IDS.find((name) => query.has(name));
		if (clickId) arrival.click_id = clickId;
		sessionStorage.setItem(KEY, JSON.stringify(arrival));
	} catch {
		// Storage is blocked (private mode, an embedded frame). The form still works.
	}
}

/**
 * Adds the arrival to a form's request body, under the reserved field
 * `_attribution`. Works for both body shapes a form uses:
 *
 *   body: withAttribution(new FormData(form))
 *   body: withAttribution(new URLSearchParams(data))
 *   body: JSON.stringify(withAttribution({ name, email }))
 *
 * Returns the body unchanged when nothing was recorded.
 *
 * @template {FormData | URLSearchParams | Record<string, any>} T
 * @param {T} body
 * @returns {T}
 */
export function withAttribution(body) {
	let arrival = null;
	try {
		arrival = sessionStorage.getItem(KEY);
	} catch {
		return body;
	}
	if (!arrival) return body;
	// FormData and URLSearchParams both carry it as one text field.
	if (typeof (/** @type {any} */ (body).set) === 'function') {
		/** @type {any} */ (body).set('_attribution', arrival);
		return body;
	}
	return /** @type {T} */ ({ ...body, _attribution: JSON.parse(arrival) });
}
