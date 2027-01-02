/* Citation styles and languages for use without the Zotero app. */
(function (window) {
	'use strict';

	const BASE_ID = 'http://www.zotero.org/styles/';
	const cache = {};
	const locales = {};
	let index = null;

	async function text(url) {
		const response = await fetch(url);
		if (!response.ok) throw new Error(url + ': ' + response.status);
		return response.text();
	}

	async function list() {
		if (!index) index = JSON.parse(await text('./csl/index.json'));
		return index;
	}

	function nameOf(styleID) {
		return String(styleID).replace(/^https?:\/\/(www\.)?zotero\.org\/styles\//, '');
	}

	async function source(name) {
		const info = await list();
		if (info.bundled.indexOf(name) >= 0) return text('./csl/styles/' + name + '.csl');
		return text('https://www.zotero.org/styles/' + encodeURIComponent(name));
	}

	/** @returns {Promise<{id, title, xml, note: boolean, locale: string, bibliography: boolean, abstracts: boolean}>} */
	async function load(styleID) {
		const name = nameOf(styleID);
		if (cache[name]) return cache[name];
		if (/^https?:/.test(name)) throw new Error(T('The citation style “{name}” is not available at zotero.org. Please choose another style.', { name: name }));
		let xml;
		try { xml = await source(name); }
		catch (e) { throw new Error(T('The citation style “{name}” could not be loaded.', { name: name })); }
		let doc = new DOMParser().parseFromString(xml, 'application/xml');
		const title = doc.querySelector('info > title');
		const locale = doc.documentElement.getAttribute('default-locale') || '';
		const parent = doc.querySelector('link[rel="independent-parent"]');
		if (parent) {
			xml = await source(nameOf(parent.getAttribute('href')));
			doc = new DOMParser().parseFromString(xml, 'application/xml');
		}
		if (doc.querySelector('parsererror') || doc.documentElement.localName !== 'style') {
			throw new Error(T('The citation style “{name}” is damaged.', { name: name }));
		}
		return cache[name] = {
			id: BASE_ID + name,
			title: title ? title.textContent : name,
			xml: xml,
			note: doc.documentElement.getAttribute('class') === 'note',
			locale: locale || doc.documentElement.getAttribute('default-locale') || '',
			bibliography: !!doc.getElementsByTagName('bibliography').length,
			abstracts: /variable="[^"]*\babstract\b/.test(xml),
		};
	}

	const FALLBACK = { de: 'de-DE', en: 'en-US', fr: 'fr-FR', es: 'es-ES', it: 'it-IT', pt: 'pt-PT' };

	async function loadLocale(lang) {
		if (!lang || locales[lang]) return;
		try { locales[lang] = await text('./csl/locales/locales-' + lang + '.xml'); }
		catch (e) {
			const base = FALLBACK[lang.split('-')[0]];
			if (base && base !== lang) {
				await loadLocale(base);
				locales[lang] = locales[base];
			}
		}
	}

	/** Creates the formatter for a style. items: id → CSL data. */
	async function engine(style, locale, items) {
		// Like Zotero: without a language in the document or style, the language of the interface counts.
		const lang = locale || style.locale || I18n.editor || 'en-US';
		await Promise.all(['en-US', lang].map(loadLocale));
		return new CSL.Engine({
			retrieveLocale: function (name) { return locales[name] || (name === lang ? locales['en-US'] : false); },
			retrieveItem: function (id) { return items[id]; },
		}, style.xml, lang, true);
	}

	window.Styles = { list: list, load: load, engine: engine, nameOf: nameOf, BASE_ID: BASE_ID };
})(window);
