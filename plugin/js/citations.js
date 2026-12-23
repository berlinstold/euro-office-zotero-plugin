/* Citations and bibliography without the Zotero app, in the format of the Word plugin. */
(function (window) {
	'use strict';

	const SCHEMA = 'https://github.com/citation-style-language/schema/raw/master/csl-citation.json';

	function jsonIn(code) {
		const start = code.indexOf('{');
		if (start < 0) return {};
		try { return JSON.parse(code.substring(start, code.lastIndexOf('}') + 1)); }
		catch (e) { return null; }
	}

	function squeeze(text) {
		return String(text || '').replace(/[\s\u200b]+/g, ' ').trim();
	}

	function hasMarkup(formatted) {
		return /<\w|\\[a-z]/.test(formatted || '');
	}

	class Citations {
		constructor(editor) {
			this.editor = editor;
		}

		/** Summary of all citations in document order. */
		static outline(fields) {
			return fields.filter(function (field) { return field.kind !== 'temp'; }).map(function (field) {
				if (field.kind === 'bibl') return { id: field.id, kind: 'bibl', text: T('Bibliography'), titles: [] };
				const json = jsonIn(field.code);
				const items = json && Array.isArray(json.citationItems) ? json.citationItems : [];
				return {
					id: field.id, kind: 'item', text: squeeze(field.text) || T('(no text)'),
					titles: items.map(function (item) { return item.itemData && item.itemData.title || ''; }).filter(Boolean),
				};
			});
		}

		async read() {
			this.data = DocData.parse(await this.editor.getData());
			this.fields = await this.editor.fields();
			this.citations = [];
			this.bibliographies = [];
			this.items = {};
			const seen = {};
			for (const field of this.fields) {
				if (field.kind === 'bibl') {
					field.json = Object.assign({ uncited: [], omitted: [], custom: [] }, jsonIn(field.code));
					this.bibliographies.push(field);
				}
				if (field.kind !== 'item') continue;
				const json = jsonIn(field.code);
				// Leave unreadable fields alone instead of destroying them.
				if (!json || !Array.isArray(json.citationItems)) continue;
				json.properties = json.properties || {};
				if (!json.citationID || seen[json.citationID]) json.citationID = DocData.random(8);
				seen[json.citationID] = true;
				json.citationItems.forEach(this.remember, this);
				field.json = json;
				this.citations.push(field);
			}
			return this;
		}

		/** Identifies an item uniquely, also in documents that come from Word. */
		remember(item) {
			const uri = (item.uris || item.uri || [])[0];
			const key = uri || 'id:' + item.id;
			item.key = key;
			if (item.itemData && !this.items[key]) this.items[key] = Object.assign({}, item.itemData, { id: key });
			return key;
		}

		cited() {
			const result = [];
			const seen = {};
			this.citations.forEach(function (field) {
				field.json.citationItems.forEach(function (item) {
					if (seen[item.key] || !this.items[item.key]) return;
					seen[item.key] = true;
					result.push(this.light(item.key));
				}, this);
			}, this);
			return result;
		}

		light(key) {
			const data = this.items[key];
			const names = data.author || data.editor || data.translator || [];
			const name = function (n) { return n.family || n.literal || n.given || ''; };
			let creator = names.slice(0, 2).map(name).join(' ' + T('and') + ' ');
			if (names.length > 2) creator = name(names[0]) + ' et al.';
			const parts = data.issued && data.issued['date-parts'] && data.issued['date-parts'][0];
			return {
				uri: key, title: data.title || '', creator: creator,
				year: parts && parts[0] ? String(parts[0]) : '', csl: data,
				publication: data['container-title'] || data.publisher || '',
			};
		}

		/** Fetches current item data from the library into the document. */
		async pull(library) {
			const uris = Object.keys(this.items).filter(function (key) { return /^https?:/.test(key); });
			(this.bibliographies[0] ? this.bibliographies[0].json.uncited : []).forEach(function (entry) {
				if (entry[0] && uris.indexOf(entry[0]) < 0) uris.push(entry[0]);
			});
			if (!uris.length) return 0;
			const fresh = await library.csl(uris);
			Object.keys(fresh).forEach(function (uri) {
				this.items[uri] = Object.assign({}, fresh[uri], { id: uri });
			}, this);
			return Object.keys(fresh).length;
		}

		async build() {
			this.style = await Styles.load(this.data.style.id);
			this.engine = await Styles.engine(this.style, this.data.style.locale, this.items);
			return this;
		}

		noteType() {
			return this.style.note ? this.data.prefs.noteType || 1 : 0;
		}

		code(field) {
			const json = field.json;
			const abstracts = this.style.abstracts;
			return 'ITEM CSL_CITATION ' + JSON.stringify({
				citationID: json.citationID,
				properties: json.properties,
				citationItems: json.citationItems.map(function (item) {
					const copy = Object.assign({}, item);
					delete copy.key;
					const data = Object.assign({}, this.items[item.key] || item.itemData, { id: item.id });
					if (!abstracts) delete data.abstract;
					copy.itemData = data;
					return copy;
				}, this),
				schema: SCHEMA,
			});
		}

		/**
		 * Citations whose text somebody has changed by hand in the document.
		 */
		edited() {
			return this.citations.filter(function (field) {
				const p = field.json.properties;
				return p.plainCitation && !p.dontUpdate && squeeze(p.plainCitation) !== squeeze(field.text);
			});
		}

		/** Passes all citations to the formatter in document order. */
		async process() {
			const self = this;
			await this.editor.locate(this.citations);
			const usable = this.usable = this.citations.filter(function (field) {
				return field.json.citationItems.length
					&& field.json.citationItems.every(function (item) { return self.items[item.key]; });
			});
			const list = usable.map(function (field) {
				return {
					citationID: field.json.citationID,
					citationItems: field.json.citationItems.map(function (item) {
						const copy = { id: item.key };
						['locator', 'label', 'prefix', 'suffix', 'suppress-author', 'author-only'].forEach(function (name) {
							if (item[name]) copy[name] = item[name];
						});
						return copy;
					}),
					properties: { noteIndex: field.noteIndex, unsorted: !!field.json.properties.unsorted },
				};
			});
			const texts = this.texts = {};
			this.engine.rebuildProcessorState(list, 'html', []).forEach(function (row) { texts[row[0]] = row[2]; });
		}

		/**
		 * Formats all citations and writes only what has changed.
		 * @param {{bibliography?: boolean, only?: Object}} options
		 */
		async write(options) {
			options = options || {};
			const self = this;
			const editor = this.editor;
			await this.process();
			const usable = this.usable;
			const texts = this.texts;

			const updates = [];
			usable.forEach(function (field) {
				if (options.only && options.only !== field) return;
				const p = field.json.properties;
				const formatted = p.custom || texts[field.json.citationID];
				const runs = RichText.inline(formatted);
				const plain = RichText.plain(runs);
				const update = { id: field.id };
				if (!p.dontUpdate) {
					const same = squeeze(field.text) === squeeze(plain) && p.formattedCitation === formatted;
					if (!same) {
						update.runs = runs;
						update.clear = hasMarkup(p.formattedCitation);
					}
					p.formattedCitation = formatted;
					p.plainCitation = plain;
				}
				p.noteIndex = field.noteIndex;
				const code = self.code(field);
				if (code !== field.code) update.code = field.code = code;
				if (update.runs || update.code) updates.push(update);
			});
			await editor.update(updates);
			if (options.bibliography !== false) {
				for (const field of this.bibliographies) await this.writeBibliography(field, options.force);
			}
			await editor.setData(DocData.serialize(this.data));
		}

		/* ---------- Bibliography ---------- */

		makeBibliography(json) {
			const items = this.items;
			const uncited = json.uncited.map(function (entry) { return entry[0]; }).filter(function (key) { return items[key]; });
			this.engine.updateUncitedItems(uncited);
			const result = this.engine.makeBibliography();
			if (!result) return null;
			const omitted = json.omitted.map(function (entry) { return entry[0]; });
			const custom = {};
			json.custom.forEach(function (entry) { if (entry[0]) custom[entry[0][0]] = entry[1]; });
			const entries = [];
			const keys = [];
			result[0].entry_ids.forEach(function (ids, i) {
				if (ids.length && ids.every(function (id) { return omitted.indexOf(id) >= 0; })) return;
				keys.push(ids[0]);
				// Entries edited by hand in Word are stored as RTF and cannot be
				// shown here; the text produced by the style is used instead.
				const own = ids.length === 1 && custom[ids[0]];
				entries.push(own && !/\\[a-z]/.test(own) ? own : result[1][i]);
			});
			return { params: result[0], entries: entries, keys: keys };
		}

		/** Measurements from the style in twips, calculated the way Zotero does for Word. */
		static format(params) {
			const format = {
				indent: 0, firstLineIndent: 0, tabStops: [],
				lineSpacing: Math.max(240, 240 * (parseInt(params.linespacing) || 1)),
				entrySpacing: 240 * (parseInt(params.entryspacing) || 0),
			};
			if (params.hangingindent) {
				format.indent = 720;
				format.firstLineIndent = -720;
			}
			else if (params['second-field-align']) {
				const at = 24 + (parseInt(params.maxoffset) || 0) * 120;
				format.firstLineIndent = -at;
				format.indent = params['second-field-align'] === 'margin' ? 0 : at;
				format.tabStops = [params['second-field-align'] === 'margin' ? 0 : at];
			}
			return format;
		}

		async writeBibliography(field, force) {
			const json = field.json || { uncited: [], omitted: [], custom: [] };
			const result = this.makeBibliography(json);
			const code = 'BIBL ' + JSON.stringify(json) + ' CSL_BIBLIOGRAPHY';
			let entries = [];
			if (result) result.entries.forEach(function (html) { entries = entries.concat(RichText.entries(html)); });
			if (!result) entries = [[{ text: T('The selected citation style does not provide a bibliography.'), marks: [] }]];
			else if (!entries.length) entries = [[{ text: T('The bibliography will appear here as soon as something is cited.'), marks: [] }]];

			if (result && !this.data.style.bibliographyStyleHasBeenSet) {
				await this.editor.setBibliographyStyle(Citations.format(result.params));
				this.data.style.bibliographyStyleHasBeenSet = true;
			}
			const written = await this.editor.writeBibliography(field.id || null, code, entries, force);
			if (written) field.id = written.id;
			return field;
		}
	}

	window.Citations = Citations;
})(window);
