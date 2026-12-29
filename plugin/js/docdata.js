/* Document-wide Zotero settings in the format of the Word plugin. */
(function (window) {
	'use strict';

	function escape(value) {
		return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
	}

	function random(length) {
		const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
		return Array.from(crypto.getRandomValues(new Uint8Array(length)), function (b) { return chars[b % chars.length]; }).join('');
	}

	function empty() {
		return {
			sessionID: random(8),
			style: { id: '', locale: '', hasBibliography: true, bibliographyStyleHasBeenSet: false },
			prefs: { fieldType: 'Field', noteType: 0 },
		};
	}

	function parse(text) {
		const data = empty();
		if (!text) return data;
		if (text[0] === '{') {
			try {
				const json = JSON.parse(text);
				data.sessionID = json.sessionID || data.sessionID;
				Object.assign(data.style, json.style, { id: (json.style || {}).styleID || '' });
				delete data.style.styleID;
				Object.assign(data.prefs, json.prefs);
			} catch (e) { /* unreadable: start afresh */ }
		}
		else {
			const doc = new DOMParser().parseFromString(text, 'application/xml');
			if (doc.querySelector('parsererror')) return data;
			const session = doc.querySelector('session');
			const style = doc.querySelector('style');
			if (session) data.sessionID = session.getAttribute('id') || data.sessionID;
			if (style) {
				data.style.id = style.getAttribute('id') || '';
				data.style.locale = style.getAttribute('locale') || '';
				data.style.hasBibliography = style.getAttribute('hasBibliography') === '1';
				data.style.bibliographyStyleHasBeenSet = style.getAttribute('bibliographyStyleHasBeenSet') === '1';
			}
			doc.querySelectorAll('pref').forEach(function (pref) {
				const value = pref.getAttribute('value');
				data.prefs[pref.getAttribute('name')] = value === 'true' ? true : value === 'false' ? false : value;
			});
		}
		data.prefs.noteType = parseInt(data.prefs.noteType) || 0;
		return data;
	}

	function serialize(data) {
		const prefs = Object.keys(data.prefs).filter(function (name) { return data.prefs[name]; }).map(function (name) {
			return '<pref name="' + escape(name) + '" value="' + escape(data.prefs[name]) + '"/>';
		}).join('');
		return '<data data-version="3" zotero-version="9.0.0"><session id="' + escape(data.sessionID) + '"/>'
			+ '<style id="' + escape(data.style.id) + '" ' + (data.style.locale ? 'locale="' + escape(data.style.locale) + '" ' : '')
			+ 'hasBibliography="' + (data.style.hasBibliography ? 1 : 0) + '" '
			+ 'bibliographyStyleHasBeenSet="' + (data.style.bibliographyStyleHasBeenSet ? 1 : 0) + '"/>'
			+ (prefs ? '<prefs>' + prefs + '</prefs>' : '<prefs/>') + '</data>';
	}

	/** Word stores "Field", the interface of the app expects "Http". */
	function toApp(text) {
		return String(text || '')
			.replace(/(<pref name="fieldType" value=")[^"]*"/, '$1Http"')
			.replace(/("fieldType"\s*:\s*")[^"]*"/, '$1Http"');
	}

	function fromApp(text) {
		return String(text || '')
			.replace(/(<pref name="fieldType" value=")Http"/, '$1Field"')
			.replace(/("fieldType"\s*:\s*")Http"/, '$1Field"');
	}

	/** Other word processors store their own field types, for example "ReferenceMark". */
	function fromTransfer(text) {
		const data = parse(text);
		data.prefs.fieldType = 'Field';
		data.style.bibliographyStyleHasBeenSet = false;
		return serialize(data);
	}

	window.DocData = { parse: parse, serialize: serialize, toApp: toApp, fromApp: fromApp, fromTransfer: fromTransfer, random: random };
})(window);
