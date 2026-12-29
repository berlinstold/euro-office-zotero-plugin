/*
 * Documents that Zotero has prepared for another word processor, for example in
 * LibreOffice. Every citation is a link to zotero.org with its field code as the
 * text, the settings are in a link at the end, and a marker is at the beginning.
 */
(function (window) {
	'use strict';

	const MARKERS = ['ZOTERO_TRANSFER_DOCUMENT', 'ZOTERO_EXPORTED_DOCUMENT'];
	const LINK = 'https://www.zotero.org/';
	const ITEM = 'ITEM CSL_CITATION ';
	const BIBL = 'BIBL ';
	const SETTINGS = 'DOCUMENT_PREFERENCES ';

	/** End of the JSON object that begins at the given position, or -1. */
	function endOfObject(text, start) {
		let depth = 0;
		let quoted = false;
		for (let i = start; i < text.length; i++) {
			const c = text[i];
			if (quoted) {
				if (c === '\\') i++;
				else if (c === '"') quoted = false;
			}
			else if (c === '"') quoted = true;
			else if (c === '{') depth++;
			else if (c === '}' && !--depth) return i + 1;
		}
		return -1;
	}

	/** Splits the text of a link into field codes; adjacent citations share one link. */
	function split(text) {
		const codes = [];
		let rest = text.trim();
		while (rest) {
			const start = rest.indexOf('{');
			const end = start < 0 ? -1 : endOfObject(rest, start);
			if (end < 0 || (rest.indexOf(ITEM) !== 0 && rest.indexOf(BIBL) !== 0)) return null;
			let code = rest.slice(0, end);
			let json;
			try { json = JSON.parse(rest.slice(start, end)); }
			catch (e) { return null; }
			rest = rest.slice(end);
			let label = T('{Citation}');
			if (code.indexOf(BIBL) === 0) {
				const tail = /^\s*CSL_BIBLIOGRAPHY/.exec(rest);
				if (tail) rest = rest.slice(tail[0].length);
				code += ' CSL_BIBLIOGRAPHY';
				label = T('{Bibliography}');
			}
			else if (json.properties && json.properties.plainCitation) label = json.properties.plainCitation;
			codes.push({ code: code, text: label });
			rest = rest.trim();
		}
		return codes.length ? codes : null;
	}

	/**
	 * Runs in the editor. Returns the links of the transfer in document order. A long
	 * link can arrive in several pieces, these count as one.
	 */
	function walk(scope) {
		var doc = Api.GetDocument();
		var paragraphs = doc.GetAllParagraphs();
		var seen = {};
		paragraphs.forEach(function (p) { seen[p.GetInternalId()] = true; });
		doc.GetFootnotesFirstParagraphs().concat(doc.GetEndNotesFirstParagraphs()).forEach(function (p) {
			for (; p && !seen[p.GetInternalId()]; p = p.GetNext()) {
				seen[p.GetInternalId()] = true;
				paragraphs.push(p);
			}
		});
		var links = [];
		paragraphs.forEach(function (p) {
			var open = null;
			for (var i = 0; i < p.GetElementsCount(); i++) {
				var element = p.GetElement(i);
				var type = element && element.GetClassType();
				if (type === 'hyperlink' && String(element.GetLinkedText()).indexOf(scope.link.slice(0, -1)) === 0) {
					var text = element.GetDisplayedText();
					if (open) { open.text += text; open.pieces.push(element); }
					else if (scope.prefixes.some(function (prefix) { return text.trim().indexOf(prefix.trim()) === 0; })) {
						open = { paragraph: p, at: i, pieces: [element], text: text };
						links.push(open);
					}
				}
				else if (!(type === 'run' && !element.GetText())) open = null;
			}
		});
		if (scope.list) return links.map(function (link) { return link.text; });

		// Replace one link, or only insert before it, and select the new text.
		var link = links[scope.index];
		if (!link || link.text !== scope.text) return false;
		var run = Api.CreateRun();
		run.AddText('\u2026');
		// The look of the link should not remain, but the font set by hand should.
		var source = link.pieces[0].GetElement(0);
		var look = source ? JSON.parse(source.GetTextPr().ToJSON()) : {};
		var font = look.rFonts && look.rFonts.ascii && (look.rFonts.ascii.name || look.rFonts.ascii);
		if (typeof font === 'string') run.SetFontFamily(font);
		if (look.sz) run.SetFontSize(look.sz);
		link.paragraph.AddElement(run, link.at);
		if (!scope.keep) {
			link.pieces.forEach(function (piece) {
				for (var i = 0; i < piece.GetElementsCount(); i++) piece.GetElement(i).ClearContent();
			});
			// Removing an element can move the others, so look again every time.
			for (var i = 0; i < link.paragraph.GetElementsCount(); i++) {
				var rest = link.paragraph.GetElement(i);
				if (!rest || rest.GetClassType() !== 'hyperlink' || rest.GetDisplayedText()) continue;
				link.paragraph.RemoveElement(i);
				i = -1;
			}
		}
		return run.Select() !== false;
	}

	const SCOPE = { link: LINK, prefixes: [ITEM, BIBL] };

	const Transfer = {
		MARKER: MARKERS[0],

		/** Is this a document in Zotero's transfer format that has not been converted yet? */
		detect: function (editor) {
			return editor.run(function (markers) {
				var first = Api.GetDocument().GetElement(0);
				return !!first && first.GetClassType() === 'paragraph' && markers.indexOf(first.GetText().trim()) >= 0;
			}, MARKERS, false);
		},

		/**
		 * Turns the links into fields and restores the settings of the document. The
		 * marker goes last, so that an interrupted conversion can be continued.
		 * @returns {Promise<{found: boolean, unreadable: number}>}
		 */
		run: async function (editor) {
			const list = function (prefixes) { return editor.run(walk, { link: LINK, prefixes: prefixes, list: true }, false); };
			const settings = (await list([SETTINGS])).pop();
			if (!settings) return { found: false, unreadable: 0 };

			const done = {};
			let index = 0;
			for (const text of await list(SCOPE.prefixes)) {
				const codes = split(text);
				// Leave unreadable links in the text instead of losing them.
				if (!codes) { index++; continue; }
				for (let i = 0; i < codes.length; i++) {
					const selected = await editor.run(walk, Object.assign({ index: index, text: text, keep: i < codes.length - 1 }, SCOPE), false);
					if (!selected) throw new Error(T('The citations could not be converted. Please reload the document without saving it.'));
					const code = codes[i].code;
					await editor.addField('ZOTERO_' + code, codes[i].text, done[code] || 0);
					done[code] = (done[code] || 0) + 1;
				}
			}
			await editor.setData(DocData.fromTransfer(settings.trim().slice(SETTINGS.length)));
			await editor.run(function (scope) {
				var doc = Api.GetDocument();
				function text(i) {
					var element = doc.GetElement(i);
					return element && element.GetClassType() === 'paragraph' ? element.GetText().trim() : null;
				}
				for (var i = doc.GetElementsCount() - 1; i > 0; i--) {
					if ((text(i) || '').indexOf(scope.settings) !== 0) continue;
					doc.RemoveElement(i);
					break;
				}
				// Marker, empty line, instructions, empty line
				var count = text(1) === '' && text(2) && text(3) === '' ? 4 : 1;
				while (count--) doc.RemoveElement(0);
				return true;
			}, { settings: SETTINGS.trim() });
			await editor.settled();
			return { found: true, unreadable: index };
		},
	};

	window.Transfer = Transfer;
})(window);
