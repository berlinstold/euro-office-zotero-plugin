/*
 * Texts of the user interface. English is built in, other languages live in
 * translations/ in the format of Euro-Office: langs.json lists the files.
 */
(function (window) {
	'use strict';

	// Euro-Office passes the language of its own interface to every plugin page.
	const editor = new URLSearchParams(window.location.search).get('lang') || navigator.language || 'en';
	const wanted = editor.split('-')[0].toLowerCase();
	let texts = {};

	const I18n = {
		/** Language of the editor, for example "de-DE". */
		editor: editor,
		/** Language the plugin is shown in. */
		language: 'en',
	};

	async function read(name) {
		const response = await fetch('translations/' + name + '.json');
		if (!response.ok) throw new Error(name + '.json: ' + response.status);
		return response.json();
	}

	async function load() {
		if (wanted === 'en') return;
		const available = await read('langs');
		const code = available.filter(function (l) { return l === editor; })[0]
			|| available.filter(function (l) { return l.split('-')[0] === wanted; })[0];
		if (!code) return;
		texts = await read(code);
		I18n.language = wanted;
	}

	/** Settles once T() can be used; without a translation the texts stay English. */
	I18n.loaded = load().catch(function (e) { console.error('Zotero:', e); });

	/** Translates a text; {name} is replaced by the value of the same name. */
	function T(text, values) {
		// "(button)" and the like only tell apart texts that are the same in English.
		const result = Object.prototype.hasOwnProperty.call(texts, text) ? texts[text] : text.replace(/ \(button\)$/, '');
		return result.replace(/\{(\w+)\}/g, function (all, name) {
			return values && Object.prototype.hasOwnProperty.call(values, name) ? values[name] : all;
		});
	}

	/** Translates the texts that are part of the HTML page. */
	I18n.page = function () {
		document.documentElement.lang = I18n.language;
		if (document.title) document.title = T(document.title);
		const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		while (walker.nextNode()) {
			const text = walker.currentNode.data.trim();
			if (text) walker.currentNode.data = walker.currentNode.data.replace(text, function () { return T(text); });
		}
		document.querySelectorAll('[placeholder], [aria-label], [title]').forEach(function (node) {
			['placeholder', 'aria-label', 'title'].forEach(function (name) {
				if (node.getAttribute(name)) node.setAttribute(name, T(node.getAttribute(name)));
			});
		});
	};

	window.I18n = I18n;
	window.T = T;
})(window);
