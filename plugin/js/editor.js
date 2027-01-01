/* Everything that happens in the document. Knows neither Zotero nor citation styles. */
(function (window) {
	'use strict';

	const PREFIX = 'ZOTERO_';
	const CURSOR = 'ZOTERO_CURSOR';
	const BIB_STYLES = ['Bibliography', 'Literaturverzeichnis'];
	const PREF = 'ZOTERO_PREF_';
	const PREF_LENGTH = 255;
	/** How long to wait for a locked document (ms). */
	const PATIENCE = 20000;

	function isMarker(raw) { return !!raw && String(raw.Value).indexOf(CURSOR) === 0; }

	class Editor {
		constructor() {
			this.queue = Promise.resolve();
			/** Where the cursor should go at the end of the command. */
			this.cursor = null;
		}

		/* ---------- Access to Euro-Office ---------- */

		enqueue(task) {
			const result = this.queue.then(task);
			this.queue = result.catch(function () {});
			return result;
		}

		method(name, args) {
			return this.enqueue(function () {
				return new Promise(function (resolve) {
					window.Asc.plugin.executeMethod(name, args || [], resolve);
				});
			});
		}

		/*
		 * While co-editing, the document is locked briefly after every change until
		 * the server confirms it. Whatever arrives in the meantime is discarded by
		 * Euro-Office without an error: methods do nothing, scripts are rolled back.
		 * Every write therefore checks whether it got through and tries again if not.
		 */
		async insist(attempt) {
			const end = Date.now() + PATIENCE;
			for (let wait = 25; ; wait = Math.min(wait * 1.5, 400)) {
				const result = await attempt();
				if (result) return result;
				if (Date.now() > end) {
					throw new Error(T('The document is locked. Someone else may be editing this part right now. Please try again in a moment.'));
				}
				await new Promise(function (resolve) { setTimeout(resolve, wait); });
			}
		}

		/**
		 * Runs a function inside the editor and returns its result. The editor
		 * rejects scripts that contain "import ", even inside a title, so the word
		 * is masked in the data.
		 */
		async run(fn, scope, recalculate) {
			const data = JSON.stringify(scope === undefined ? null : scope)
				.replace(/import/g, '\\u0069mport')
				.replace(/AddCustomFunction/g, '\\u0041ddCustomFunction')
				.replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
			// The answer is always a string. If there is none, the script did not
			// run or was rolled back and may be repeated.
			const code = 'function(){try{var result=(' + fn.toString() + ')(' + data + ');'
				+ 'return JSON.stringify({value:result===undefined?null:result})}'
				+ 'catch(e){return JSON.stringify({error:String(e&&e.message||e)})}}';
			const answer = await this.insist(() => this.enqueue(function () {
				return new Promise(function (resolve) {
					window.Asc.scope = {};
					window.Asc.plugin.callCommand({ toString: function () { return code; } },
						false, recalculate !== false, resolve);
				});
			}));
			const result = JSON.parse(answer);
			if (result.error) throw new Error('Euro-Office: ' + result.error);
			return result.value;
		}

		/**
		 * Creates a field at the writing position.
		 * @param {number} [known] how many fields with this code there are already
		 */
		async addField(value, content, known) {
			const count = async () => (await this.method('GetAllAddinFields') || [])
				.filter(function (raw) { return raw.Value === value; }).length;
			const before = known === undefined ? await count() : known;
			const added = async () => {
				const current = await this.method('GetCurrentAddinField');
				return (current && current.Value === value) || (await count()) > before;
			};
			await this.insist(async () => {
				await this.method('AddAddinField', [{ Value: value, Content: content }]);
				if (await added()) return true;
				// It may be there already and just not laid out yet.
				await this.wake();
				return added();
			});
		}

		/* ---------- Waiting for the page layout ---------- */

		/*
		 * Euro-Office lays out long documents page by page in the background and
		 * does not report fields on pages it has not reached yet. Ignoring that
		 * means missing citations or the bibliography in long texts.
		 */
		async until(check, limit) {
			const end = Date.now() + limit;
			for (;;) {
				const result = await check();
				if (result || Date.now() > end) return result;
				await new Promise(function (resolve) { setTimeout(resolve, 80); });
			}
		}

		/*
		 * If the editor recalculates only the first paragraph of a multi-paragraph
		 * field, for example after formatting an entry, it forgets where the field
		 * ends. The bibliography is still there but no longer reported, and Zotero
		 * would add a second one. A full recalculation restores the field.
		 */
		wake() {
			return this.run(function (names) {
				var doc = Api.GetDocument();
				if (typeof doc.ForceRecalculate === 'function') {
					doc.ForceRecalculate();
					return true;
				}
				// Without that function: touch every entry of the bibliography once,
				// and the editor recalculates them on its own.
				function id(paragraph) { return JSON.parse(paragraph.GetParaPr().ToJSON()).pStyle; }
				var ids = [];
				names.forEach(function (name) {
					var style = doc.GetStyle(name);
					if (!style || style.GetName() !== name) return;
					var probe = Api.CreateParagraph();
					probe.SetStyle(style);
					ids.push(id(probe));
				});
				if (!ids.length) return false;
				doc.GetAllParagraphs().forEach(function (paragraph) {
					if (ids.indexOf(id(paragraph)) < 0) return;
					var pr = paragraph.GetParaPr();
					var keep = JSON.parse(pr.ToJSON()).keepNext === true;
					pr.SetKeepNext(!keep);
					pr.SetKeepNext(keep);
				});
				return false;
			}, BIB_STYLES);
		}

		/** Looks for a field and restores it first if necessary. */
		async find(check, limit) {
			const first = await check();
			if (first) return first;
			await this.wake();
			return this.until(check, limit);
		}

		/** Waits until the number of pages and fields no longer changes. */
		async settled() {
			await this.wake();
			let last = '';
			await this.until(async () => {
				const pages = await this.run(function () { return Api.GetDocument().GetPageCount(); }, null, false);
				const fields = await this.method('GetAllAddinFields');
				const now = pages + '/' + (fields || []).length;
				const same = now === last;
				last = now;
				if (!same) await new Promise(function (resolve) { setTimeout(resolve, 120); });
				return same;
			}, 60000);
		}

		/* ---------- Fields ---------- */

		toField(raw) {
			if (!raw || String(raw.Value).indexOf(PREFIX) !== 0) return null;
			const code = raw.Value.substr(PREFIX.length).trim();
			let kind = 'temp';
			if (/^(ITEM|CITATION)\b/.test(code)) kind = 'item';
			else if (/^BIBL/.test(code)) kind = 'bibl';
			return {
				id: raw.FieldId,
				code: code,
				kind: kind,
				// Paragraphs and line breaks arrive differently depending on the place.
				text: String(raw.Content || '').replace(/\r\n?/g, '\n'),
			};
		}

		async fields() {
			const all = await this.method('GetAllAddinFields');
			const result = [];
			for (const raw of all || []) {
				if (isMarker(raw)) continue;
				const field = this.toField(raw);
				if (field) result.push(field);
			}
			return result;
		}

		async current() {
			const raw = await this.method('GetCurrentAddinField');
			return isMarker(raw) ? null : this.toField(raw);
		}

		async select(id) {
			await this.saveCursor();
			return this.find(() => this.method('SelectAddinField', [id]), 10000);
		}

		/**
		 * Jumps to a field. The cursor ends up inside the field instead of
		 * selecting it: otherwise the next key press would delete the citation.
		 */
		async goTo(id) {
			if (!(await this.find(() => this.method('SelectAddinField', [id]), 10000))) return false;
			return this.run(function () {
				var doc = Api.GetDocument();
				doc.MoveCursorLeft(1);
				doc.MoveCursorRight(1);
				return true;
			}, null, false);
		}

		/** Never overwrite selected text, insert after it instead. */
		async collapse() {
			const text = await this.endnoteText();
			return this.run(function (text) {
				var doc = Api.GetDocument();
				var range = doc.GetRangeBySelect();
				if (text === null ? range && range.GetText() : text) doc.MoveCursorRight(1);
			}, text, false);
		}

		/**
		 * The selected text in an endnote, otherwise null. In endnotes, Euro-Office
		 * looks for the text of a range in the footnotes, so GetText() fails there.
		 */
		async endnoteText() {
			const endnote = await this.run(function () {
				var note = Api.GetDocument().GetCurrentFootEndnote();
				return !!note && note.IsEndnote();
			}, null, false);
			return endnote ? await this.method('GetSelectedText') || '' : null;
		}

		/**
		 * @param {string} code without the prefix ZOTERO_
		 * @param {number} noteType 0 in the text, 1 footnote, 2 endnote
		 * @param {boolean} [here] at the current place instead of the writing position
		 */
		async insertField(code, text, noteType, here) {
			if (!here) await this.returnToCursor();
			await this.collapse();
			let createdNote = false;
			if (noteType) {
				createdNote = await this.run(function (type) {
					var doc = Api.GetDocument();
					if (doc.GetCurrentFootEndnote()) return false;
					return !!(type === 2 ? doc.AddEndnote() : doc.AddFootnote());
				}, noteType);
			}
			await this.addField(PREFIX + code, text || ' ');
			const field = await this.find(() => this.current(), 10000);
			if (!field) throw new Error(T('A citation cannot be inserted here.'));
			this.cursor = { id: field.id, leaveNote: createdNote };
			return field;
		}

		/**
		 * Writes several citations in one go.
		 * @param {Array<{id: string, code?: string, runs?: Array, clear?: boolean}>} list
		 */
		async update(list) {
			const data = [];
			for (const entry of list) {
				const item = { FieldId: entry.id };
				if (entry.code !== undefined) item.Value = PREFIX + entry.code;
				if (entry.runs) item.Content = RichText.plain(entry.runs) || ' ';
				data.push(item);
			}
			if (!data.length) return;
			await this.updateFields(data);
			for (const entry of list) {
				if (!entry.runs) continue;
				const formatted = entry.runs.some(function (run) { return run.marks.length; });
				if (formatted || entry.clear) await this.format(entry.id, entry.runs);
			}
		}

		async updateFields(data) {
			const wanted = {};
			data.forEach(function (item) { wanted[item.FieldId] = item; });
			const squeeze = function (text) { return String(text).replace(/[\s\u200b]+/g, ' ').trim(); };
			const read = async () => (await this.method('GetAllAddinFields') || [])
				.filter(function (raw) { return wanted[raw.FieldId]; });
			let fields = await read();
			if (fields.length < data.length) {
				await this.wake();
				fields = await read();
			}
			if (!fields.length) return;
			const before = JSON.stringify(fields);
			const done = function (fields) {
				// All fields are written in one step: if anything has changed, the
				// whole change got through.
				return JSON.stringify(fields) !== before || fields.every(function (raw) {
					const item = wanted[raw.FieldId];
					return (item.Value === undefined || item.Value === raw.Value)
						&& (item.Content === undefined || squeeze(item.Content) === squeeze(raw.Content));
				});
			};
			if (done(fields)) return;
			await this.insist(async () => {
				await this.method('UpdateAddinFields', [data]);
				return done(await read());
			});
		}

		async format(id, runs) {
			if (!(await this.select(id))) return;
			const endnote = await this.endnoteText() !== null;
			// Removing the old format changes the positions, so it comes first.
			if (endnote) await this.applyFormat(runs, 'clear');
			await this.applyFormat(runs, endnote ? await this.textPosition(id, runs) : null);
		}

		/** @param {number|string|null} start position of the text, null to look for it, 'clear' to only remove the format */
		applyFormat(runs, start) {
			return this.run(function (scope) {
				var runs = scope.runs;
				var start = scope.start;
				var range = Api.GetDocument().GetRangeBySelect();
				if (!range) return false;
				function set(target, marks, value) {
					marks.forEach(function (mark) {
						if (mark === 'i') target.SetItalic(value);
						if (mark === 'b') target.SetBold(value);
						if (mark === 'u') target.SetUnderline(value);
						if (mark === 'sc') target.SetSmallCaps(value);
						if (mark === 'sup') target.SetVertAlign(value && 'superscript');
						if (mark === 'sub') target.SetVertAlign(value && 'subscript');
					});
				}
				if (start === null || start === 'clear') set(range, ['i', 'b', 'u', 'sc', 'sup'], null);
				if (start === 'clear' || !runs.some(function (run) { return run.marks.length; })) return true;
				// Positions include the hidden field code; the visible text is at the
				// end and is searched for from there.
				var text = runs.map(function (run) { return run.text; }).join('');
				var size = Array.from(text).length;
				var end = range.GetEndPos() - range.GetStartPos();
				var base = start === null ? -1 : start;
				for (var pos = end - size; start === null && pos >= 0 && pos > end - size - 40; pos--) {
					var probe = range.GetRange(pos, pos + size);
					if (probe && probe.GetText() === text) { base = pos; break; }
				}
				if (base < 0) return false;
				// From back to front: each format splits the text, which moves all positions after it (#19).
				var position = base + size;
				runs.slice().reverse().forEach(function (run) {
					var stop = position;
					position -= Array.from(run.text).length;
					if (!run.marks.length) return;
					var part = range.GetRange(position, stop);
					if (part) set(part, run.marks, true);
				});
				return true;
			}, { runs: runs, start: start });
		}

		/** Where the visible text starts in a field of an endnote, or -1. Selects the field again. */
		async textPosition(id, runs) {
			const text = runs.map(function (run) { return run.text; }).join('');
			const size = Array.from(text).length;
			let position = -1;
			for (let back = size; back < size + 40 && runs.some(function (run) { return run.marks.length; }); back++) {
				const start = await this.run(function (scope) {
					var range = Api.GetDocument().GetRangeBySelect();
					var start = range ? range.GetEndPos() - range.GetStartPos() - scope.back : -1;
					var probe = start < 0 ? null : range.GetRange(start, start + scope.size);
					if (probe) probe.Select();
					return probe ? start : -1;
				}, { back: back, size: size }, false);
				if (start < 0) break;
				const found = await this.method('GetSelectedText') === text;
				await this.select(id);
				if (found) { position = start; break; }
			}
			return position;
		}

		async remove(id) {
			await this.saveCursor();
			const inNote = await this.noteOf(id);
			if (inNote && await this.aloneInNote(id)) return this.selectNoteReference(true);
			return this.method('RemoveAddinField', [id]);
		}

		unlink(id) {
			return this.insist(async () => {
				await this.method('RemoveFieldWrapper', [id]);
				return !(await this.method('GetAllAddinFields') || []).some(function (raw) { return raw.FieldId === id; });
			});
		}

		/* ---------- Cursor ---------- */

		/**
		 * Remembers the writing position before a command moves it. Euro-Office has
		 * no function for this, so an invisible field marks the place for a moment.
		 */
		async saveCursor() {
			if (this.cursor) return;
			this.cursor = { pending: true };
			const field = await this.current();
			if (field) {
				this.cursor = { id: field.id };
				return;
			}
			await this.collapse();
			const marker = CURSOR + ' ' + Math.random().toString(36).slice(2, 10);
			await this.addField(marker, '\u200b');
			this.cursor = { marker: marker };
		}

		/**
		 * Returns to the writing position before inserting. Zotero often reads all
		 * citations first, and in documents with footnotes that moves the cursor to
		 * the last one. Better to stop than to insert in the wrong place.
		 */
		async returnToCursor() {
			const cursor = this.cursor;
			if (!cursor) return;
			if (cursor.marker) {
				const marker = () => this.method('GetAllAddinFields').then(function (all) {
					return (all || []).filter(function (raw) { return raw.Value === cursor.marker; })[0];
				});
				const field = await this.find(marker, 10000);
				if (!field || !(await this.find(() => this.method('SelectAddinField', [field.FieldId]), 10000))) {
					throw new Error(T('The writing position could not be found again. Nothing was inserted. Please place the cursor again and retry.'));
				}
				// After removal the cursor stays at that place.
				await this.removeMarkers();
				this.cursor = null;
				return;
			}
			await this.restoreCursor();
		}

		async restoreCursor() {
			const cursor = this.cursor;
			this.cursor = null;
			if (!cursor) return;
			if (cursor.id && await this.find(() => this.method('SelectAddinField', [cursor.id]), 1500)) {
				await this.run(function (leaveNote) {
					var doc = Api.GetDocument();
					var note = leaveNote && doc.GetCurrentFootEndnote();
					if (note) note.SelectNoteReference();
					doc.MoveCursorRight(1);
				}, !!cursor.leaveNote);
			}
			if (cursor.marker) await this.until(() => this.removeMarkers(), 15000);
		}

		/**
		 * Clears away markers left behind by an interrupted command without
		 * moving the writing position.
		 */
		async cleanUp() {
			if (!(await this.method('GetAllAddinFields') || []).some(isMarker)) return;
			const current = await this.method('GetCurrentAddinField');
			if (isMarker(current)) {
				// The cursor is inside one itself: remove that one last.
				await this.removeMarkers(current.Value, current.FieldId);
				await this.find(() => this.method('SelectAddinField', [current.FieldId]), 2000);
				await this.removeMarkers();
				return;
			}
			await this.saveCursor();
			const cursor = this.cursor;
			await this.removeMarkers(cursor.marker);
			if (cursor.id) await this.goTo(cursor.id);
			else await this.returnToCursor();
			this.cursor = null;
		}

		/**
		 * Removes the invisible markers.
		 * @param {string} [keep] marker that should stay
		 * @param {string} [keepId] its id, in case several have the same name
		 */
		async removeMarkers(keep, keepId) {
			let found = false;
			// Several rounds: a lock can prevent the removal, and nested fields are
			// only reported one after another.
			for (let round = 0; round < 20; round++) {
				const markers = (await this.method('GetAllAddinFields') || [])
					.filter(function (raw) { return isMarker(raw) && !(keepId ? raw.FieldId === keepId : raw.Value === keep); });
				if (!markers.length) break;
				found = true;
				if (round) await new Promise(function (resolve) { setTimeout(resolve, 100); });
				for (const raw of markers) await this.method('RemoveAddinField', [raw.FieldId]);
			}
			return found;
		}

		/* ---------- Footnotes and endnotes ---------- */

		/**
		 * All notes in the order of the text. Euro-Office lists them in the order
		 * in which they were created (#13), so they are sorted by the position of
		 * their reference. That moves the selection.
		 */
		async notes() {
			const list = (sort) => this.run(function (sort) {
				var doc = Api.GetDocument();
				function id(paragraph) { return paragraph.GetInternalId(); }
				function position(paragraph) {
					paragraph.Select();
					var note = doc.GetCurrentFootEndnote();
					var range = note && note.SelectNoteReference() && doc.GetRangeBySelect();
					return range ? range.GetStartPos() : Infinity;
				}
				function ids(paragraphs) {
					if (!sort || paragraphs.length < 2) return paragraphs.map(id);
					return paragraphs.map(function (paragraph) { return { id: id(paragraph), at: position(paragraph) }; })
						.sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; })
						.map(function (note) { return note.id; });
				}
				return { foot: ids(doc.GetFootnotesFirstParagraphs()), end: ids(doc.GetEndNotesFirstParagraphs()) };
			}, sort, false);
			const notes = await list(false);
			if (!notes || (notes.foot.length < 2 && notes.end.length < 2)) return notes;
			await this.saveCursor();
			return list(true);
		}

		currentNote() {
			return this.run(function () {
				var note = Api.GetDocument().GetCurrentFootEndnote();
				return note ? note.GetElement(0).GetInternalId() : '';
			}, null, false);
		}

		async noteOf(id) {
			if (!(await this.select(id))) return '';
			return (await this.currentNote()) || '';
		}

		/** Adds noteType (0/1/2) and noteIndex to every field. */
		async locate(fields) {
			fields.forEach(function (field) { field.noteType = 0; field.noteIndex = 0; });
			const notes = await this.notes();
			if (!notes || (!notes.foot.length && !notes.end.length)) return fields;
			for (const field of fields) {
				if (field.kind === 'bibl') continue;
				const note = await this.noteOf(field.id);
				if (!note) continue;
				const foot = notes.foot.indexOf(note);
				field.noteType = foot >= 0 ? 1 : 2;
				field.noteIndex = (foot >= 0 ? foot : notes.end.indexOf(note)) + 1;
			}
			return fields;
		}

		/** Does the note contain anything besides the citation? The field must be selected. */
		async aloneInNote(id) {
			await this.method('SelectAddinField', [id]);
			const selected = await this.endnoteText();
			return this.run(function (selected) {
				var doc = Api.GetDocument();
				var note = doc.GetCurrentFootEndnote();
				var range = doc.GetRangeBySelect();
				if (!note || !range) return false;
				var text = '';
				for (var i = 0; i < note.GetElementsCount(); i++) text += note.GetElement(i).GetText();
				function squeeze(value) { return value.replace(/\s+/g, ''); }
				return squeeze(text) === squeeze(selected === null ? range.GetText() : selected);
			}, selected, false);
		}

		/** Selects the note reference in the text and optionally deletes it with its note. */
		selectNoteReference(remove) {
			return this.run(function (remove) {
				var doc = Api.GetDocument();
				var note = doc.GetCurrentFootEndnote();
				if (!note) return false;
				note.SelectNoteReference();
				if (remove) {
					var range = doc.GetRangeBySelect();
					if (range) range.Delete();
				}
				return true;
			}, !!remove);
		}

		/** Moves a citation between text, footnote and endnote. */
		async move(field, noteType) {
			if ((field.noteType || 0) === noteType) return field;
			await this.saveCursor();
			const keep = this.cursor;
			if (field.noteType) {
				// Notes with text of their own stay, otherwise that text would be lost.
				if (!(await this.aloneInNote(field.id))) return field;
				await this.selectNoteReference(true);
			}
			else {
				await this.method('RemoveAddinField', [field.id]);
			}
			const moved = await this.insertField(field.code, field.text, noteType, true);
			this.cursor = keep.id === field.id ? { id: moved.id } : keep;
			moved.noteType = noteType;
			return moved;
		}

		/* ---------- Bibliography ---------- */

		/**
		 * Sets up the paragraph style. Only the first time and after a change of
		 * the citation style, so that the user's own changes to it are kept.
		 * Measurements in twips.
		 */
		setBibliographyStyle(format) {
			this.resetIndent = true;
			return this.run(function (scope) {
				var doc = Api.GetDocument();
				var style = null;
				scope.names.forEach(function (name) {
					var found = style ? null : doc.GetStyle(name);
					if (found && found.GetName() === name) style = found;
				});
				if (!style) style = doc.CreateStyle(scope.names[0], 'paragraph');
				var pr = style.GetParaPr();
				pr.SetIndLeft(scope.format.indent);
				pr.SetIndFirstLine(scope.format.firstLineIndent);
				pr.SetSpacingLine(scope.format.lineSpacing, 'auto');
				pr.SetSpacingBefore(0);
				pr.SetSpacingAfter(scope.format.entrySpacing);
				if (scope.format.tabStops.length) {
					pr.SetTabs(scope.format.tabStops, scope.format.tabStops.map(function () { return 'left'; }));
				}
				return true;
			}, { names: BIB_STYLES, format: format });
		}

		/**
		 * The field, if its content is already right. Leaving it alone preserves the
		 * user's formatting. The number of paragraphs counts as well: older
		 * bibliographies are often one single paragraph.
		 */
		async unchanged(id, entries) {
			const field = (await this.fields()).filter(function (f) { return f.id === id; })[0];
			const squeeze = function (text) { return text.replace(/[\s\u200b]+/g, ' ').trim(); };
			if (!field || squeeze(field.text) !== squeeze(entries.map(RichText.plain).join('\n'))) return null;
			await this.select(id);
			const count = await this.run(function () {
				var range = Api.GetDocument().GetRangeBySelect();
				return range ? range.GetAllParagraphs().length : 0;
			}, null, false);
			return count === entries.length ? field : null;
		}

		/** What was set by hand on the bibliography (alignment, indent, font). */
		readBibliographyFormat() {
			return this.run(function (names) {
				var range = Api.GetDocument().GetRangeBySelect();
				var paragraphs = range ? range.GetAllParagraphs() : [];
				if (!paragraphs.length) return null;
				var first = paragraphs[0];
				var result = { font: null, size: null, style: null };
				var direct = JSON.parse(first.GetParaPr().ToJSON());
				result.jc = direct.jc || null;
				result.ind = direct.ind || null;
				result.spacing = direct.spacing || null;
				// GetStyle() does not return the style reliably; the id in the JSON
				// identifies it unambiguously.
				if (direct.pStyle) {
					Api.GetDocument().GetAllStyles().some(function (style) {
						if (style.GetType() !== 'paragraph') return false;
						var probe = Api.CreateParagraph();
						probe.SetStyle(style);
						if (JSON.parse(probe.GetParaPr().ToJSON()).pStyle !== direct.pStyle) return false;
						if (names.indexOf(style.GetName()) < 0) result.style = style.GetName();
						return true;
					});
				}
				for (var i = 0; i < first.GetElementsCount(); i++) {
					var run = first.GetElement(i);
					if (!run || run.GetClassType() !== 'run' || !run.GetText()) continue;
					var text = run.GetTextPr();
					result.font = text.GetFontFamily() || null;
					result.size = text.GetFontSize() || null;
				}
				return result;
			}, BIB_STYLES, false);
		}

		/**
		 * Writes the bibliography with a real paragraph for each entry.
		 * @param {string|null} id existing field, or null for a new one at the cursor
		 * @param {Array} entries from RichText.entries
		 * @param {boolean} [force] write even if the text has not changed
		 */
		async writeBibliography(id, code, entries, force) {
			let format = null;
			if (id && !force && !this.resetIndent) {
				const field = await this.unchanged(id, entries);
				if (field) {
					if (field.code !== code) await this.update([{ id: id, code: code }]);
					return field;
				}
			}
			if (id) {
				if (!(await this.select(id))) return null;
				format = await this.readBibliographyFormat();
				if (!(await this.find(() => this.method('RemoveAddinField', [id]), 10000))) return null;
			}
			else {
				await this.returnToCursor();
				await this.collapse();
			}
			await this.addField(PREFIX + code, 'X');
			if (!format) {
				format = await this.run(function () {
					// Take over the font set directly at the insertion point.
					var doc = Api.GetDocument();
					doc.MoveCursorLeft(1, true);
					var range = doc.GetRangeBySelect();
					var first = range && range.GetAllParagraphs()[0];
					var result = { font: null, size: null };
					for (var i = 0; first && i < first.GetElementsCount(); i++) {
						var run = first.GetElement(i);
						if (!run || run.GetClassType() !== 'run' || run.GetText() !== 'X') continue;
						result.font = run.GetTextPr().GetFontFamily() || null;
						result.size = run.GetTextPr().GetFontSize() || null;
					}
					doc.MoveCursorRight(1);
					return result;
				}, null, false) || {};
			}
			if (this.resetIndent) {
				format.ind = null;
				format.spacing = null;
			}
			this.resetIndent = false;
			await this.run(function (scope) {
				var doc = Api.GetDocument();
				// The placeholder X is replaced by the first insertion.
				doc.MoveCursorLeft(1, true);
				var paragraphs = scope.entries.map(function (runs) {
					var paragraph = Api.CreateParagraph();
					runs.forEach(function (part) {
						var run = Api.CreateRun();
						part.text.split(/([\t\n])/).forEach(function (piece) {
							if (piece === '\t') run.AddTabStop();
							else if (piece === '\n') run.AddLineBreak();
							else if (piece) run.AddText(piece);
						});
						if (scope.format.font) run.SetFontFamily(scope.format.font);
						if (scope.format.size) run.SetFontSize(scope.format.size);
						part.marks.forEach(function (mark) {
							if (mark === 'i') run.SetItalic(true);
							if (mark === 'b') run.SetBold(true);
							if (mark === 'u') run.SetUnderline(true);
							if (mark === 'sc') run.SetSmallCaps(true);
							if (mark === 'sup') run.SetVertAlign('superscript');
							if (mark === 'sub') run.SetVertAlign('subscript');
						});
						paragraph.AddElement(run);
					});
					return paragraph;
				});
				// Entry by entry with a break in between, as if typed. That way all
				// paragraphs take over the formatting set at this place.
				paragraphs.forEach(function (paragraph, i) {
					if (i) doc.InsertParagraphBreak();
					doc.InsertContent([paragraph], true);
				});
				// Essential: at the end of the script Euro-Office validates the field,
				// but after the breaks it still knows the old positions of its start
				// and end. It then considers the field damaged and deletes its end.
				// Recalculating first brings the positions up to date.
				if (typeof doc.ForceRecalculate === 'function') doc.ForceRecalculate();
				else doc.GetPageCount();
			}, { entries: entries, format: format });

			const field = await this.find(async () => {
				const current = await this.current();
				if (current && current.kind === 'bibl') return current;
				return (await this.fields()).filter(function (f) { return f.code === code; })[0];
			}, 30000);
			if (!field) return null;
			await this.find(() => this.method('SelectAddinField', [field.id]), 10000);
			await this.run(function (scope) {
				var doc = Api.GetDocument();
				var range = doc.GetRangeBySelect();
				if (!range) return;
				var names = scope.format.style ? [scope.format.style] : scope.names;
				var style = null;
				names.forEach(function (name) {
					var found = style ? null : doc.GetStyle(name);
					if (found && found.GetName() === name) style = found;
				});
				range.GetAllParagraphs().forEach(function (paragraph) {
					var pr = paragraph.GetParaPr();
					// Through the same object as the other values, otherwise they would
					// overwrite the style again.
					if (style) pr.SetStyle(style);
					if (scope.format.jc) pr.SetJc(scope.format.jc);
					var ind = scope.format.ind;
					if (ind) {
						if (typeof ind.left === 'number') pr.SetIndLeft(ind.left);
						if (typeof ind.firstLine === 'number') pr.SetIndFirstLine(ind.firstLine);
						if (typeof ind.right === 'number') pr.SetIndRight(ind.right);
					}
					var spacing = scope.format.spacing;
					if (spacing) {
						if (typeof spacing.line === 'number') pr.SetSpacingLine(spacing.line, spacing.lineRule || 'auto');
						if (typeof spacing.before === 'number') pr.SetSpacingBefore(spacing.before);
						if (typeof spacing.after === 'number') pr.SetSpacingAfter(spacing.after);
					}
				});
			}, { names: BIB_STYLES, format: format });
			if (!this.cursor || this.cursor.id === id) this.cursor = { id: field.id };
			return field;
		}

		/* ---------- Document settings (same as the Word plugin) ---------- */

		getData() {
			return this.run(function (name) {
				var properties = Api.GetDocument().GetCustomProperties();
				var data = '';
				for (var i = 1; i < 200; i++) {
					var part = properties.Get(name + i);
					if (!part) break;
					data += part;
				}
				return data;
			}, PREF, false);
		}

		setData(data) {
			const parts = [];
			for (let i = 0; i < data.length; i += PREF_LENGTH) parts.push(data.substr(i, PREF_LENGTH));
			return this.run(function (scope) {
				var properties = Api.GetDocument().GetCustomProperties();
				scope.parts.forEach(function (part, i) { properties.Add(scope.name + (i + 1), part); });
				for (var i = scope.parts.length + 1; properties.Get(scope.name + i); i++) {
					properties.Add(scope.name + i, '');
				}
				return true;
			}, { name: PREF, parts: parts }, false);
		}

		/** Inserts HTML as normal text at the cursor (for Zotero notes). */
		async insertHtml(html) {
			await this.returnToCursor();
			return this.method('PasteHtml', [html]);
		}
	}

	window.Editor = Editor;
})(window);
