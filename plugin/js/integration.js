/*
 * Carries out commands of the Zotero app. The app shows its own windows and
 * then sends step by step what to do in the document, the same way it works
 * with Google Docs.
 */
(function (window) {
	'use strict';

	class Integration {
		/**
		 * @param {Editor} editor
		 * @param {(text: string, icon: number, buttons: number) => Promise<number>} alert
		 */
		constructor(editor, alert) {
			this.editor = editor;
			this.alert = alert;
			this.transaction = null;
		}

		/**
		 * @param {boolean} [transfer] the document comes from another word processor.
		 *   Zotero then asks whether to convert it instead of running the command.
		 */
		async run(command, docId, transfer) {
			this.transfer = !!transfer;
			this.transaction = DocData.random(12);
			this.pending = new Map();
			this.codes = {};
			this.aliases = {};
			try {
				let request = await Bridge.post('exec', { command: command, docId: docId, transaction: this.transaction });
				while (request && request.command) {
					if (request.command === 'Document.complete') break;
					let payload;
					try {
						payload = await this.handle(request.command, request.arguments || []);
						if (payload === undefined) payload = null;
					}
					catch (e) {
						console.error('Zotero:', request.command, e);
						payload = { error: 'Alert', message: 'Euro-Office: ' + (e && e.message || e), stack: '' };
					}
					request = await Bridge.post('respond', { payload: payload });
				}
				await this.flush();
			}
			catch (e) {
				if (e.reason !== 'busy') Bridge.post('cancel', { transaction: this.transaction }, 3000).catch(function () {});
				throw e;
			}
			finally {
				this.transaction = null;
				await this.editor.restoreCursor();
			}
		}

		async handle(name, args) {
			if (name === 'Application.getActiveDocument') {
				return {
					documentID: 'euro-office', outputFormat: 'html', processorName: 'Euro-Office',
					supportedNotes: ['footnotes', 'endnotes'], supportsImportExport: this.transfer,
					supportsTextInsertion: true, supportsCitationMerging: false,
				};
			}
			const parts = name.split('.');
			const handler = this[parts[0].toLowerCase() + '_' + parts[1]];
			if (!handler) throw new Error('Unknown command ' + name);
			// The first argument is always the document id.
			return handler.apply(this, args.slice(1));
		}

		id(id) {
			while (this.aliases[id]) id = this.aliases[id];
			return id;
		}

		toApp(field) {
			let text = field.text;
			this.codes[field.id] = field.code;
			// Zotero compares the text with the stored one and asks about every
			// difference. Differences in white space alone are not a change.
			if (field.kind === 'item') {
				const match = /"plainCitation":("(?:[^"\\]|\\.)*")/.exec(field.code);
				if (match) {
					try {
						const plain = JSON.parse(match[1]);
						if (plain.replace(/\s+/g, ' ').trim() === text.replace(/\s+/g, ' ').trim()) text = plain;
					} catch (e) { /* text as read */ }
				}
			}
			// If a bibliography is reported as empty, Zotero turns it into plain text.
			if (field.kind === 'bibl' && !text.trim()) text = T('{Bibliography}');
			return { id: field.id, code: field.code, text: text, noteIndex: field.noteIndex || 0, adjacent: false };
		}

		/* Collect writes and run them together: Zotero sends two separate commands
		   for each citation, which means hundreds in long texts. */

		stage(id, change) {
			id = this.id(id);
			this.pending.set(id, Object.assign(this.pending.get(id) || {}, change));
			return null;
		}

		async flush() {
			if (!this.pending.size) return;
			const pending = this.pending;
			this.pending = new Map();
			const citations = [];
			const bibliographies = [];
			for (const [id, change] of pending) {
				let code = change.code;
				if (code !== undefined) this.codes[id] = code;
				if (code === undefined && change.html !== undefined) {
					code = this.codes[id];
				}
				if (/^BIBL/.test(code || '')) bibliographies.push({ id: id, code: code, html: change.html });
				else {
					const entry = { id: id };
					if (change.code !== undefined) entry.code = change.code;
					if (change.html !== undefined) { entry.runs = RichText.inline(change.html); entry.clear = true; }
					citations.push(entry);
				}
			}
			await this.editor.update(citations);
			for (const entry of bibliographies) {
				if (entry.html === undefined) { await this.editor.update([{ id: entry.id, code: entry.code }]); continue; }
				const written = await this.editor.writeBibliography(entry.id, entry.code, RichText.entries(entry.html));
				if (written && written.id !== entry.id) {
					this.aliases[entry.id] = written.id;
					this.codes[written.id] = entry.code;
				}
			}
		}

		/* ---------- Document ---------- */

		document_displayAlert(text, icon, buttons) { return this.alert(text, icon, buttons); }
		document_activate() { window.focus(); return null; }
		document_canInsertField() { return true; }

		async document_getDocumentData() {
			if (this.transfer) return Transfer.MARKER;
			return DocData.toApp(await this.editor.getData());
		}

		async document_importDocument() {
			const result = await Transfer.run(this.editor);
			this.transfer = false;
			this.unreadable = result.unreadable;
			return result.found;
		}

		async document_setDocumentData(data) {
			await this.flush();
			await this.editor.setData(DocData.fromApp(data));
			return null;
		}

		async document_cursorInField() {
			await this.flush();
			const field = await this.editor.current();
			if (!field) return null;
			await this.editor.locate([field]);
			return this.toApp(field);
		}

		async document_insertField(fieldType, noteType) {
			await this.flush();
			const field = await this.editor.insertField('TEMP', T('{Citation}'), parseInt(noteType) || 0);
			await this.editor.locate([field]);
			return this.toApp(field);
		}

		async document_getFields() {
			await this.flush();
			await this.editor.settled();
			const fields = await this.editor.locate(await this.editor.fields());
			return fields.map(this.toApp, this);
		}

		async document_convert(ids, fieldType, noteTypes) {
			await this.flush();
			await this.editor.settled();
			const fields = await this.editor.locate(await this.editor.fields());
			for (let i = 0; i < ids.length; i++) {
				const id = this.id(ids[i]);
				const field = fields.filter(function (f) { return f.id === id; })[0];
				if (!field) continue;
				const moved = await this.editor.move(field, parseInt(Array.isArray(noteTypes) ? noteTypes[i] : noteTypes) || 0);
				if (moved.id !== id) this.aliases[ids[i]] = moved.id;
			}
			return null;
		}

		async document_setBibliographyStyle(firstLineIndent, indent, lineSpacing, entrySpacing, tabStops) {
			await this.editor.setBibliographyStyle({
				firstLineIndent: firstLineIndent, indent: indent, lineSpacing: lineSpacing,
				entrySpacing: entrySpacing, tabStops: tabStops || [],
			});
			return null;
		}

		async document_insertText(html) {
			await this.flush();
			await this.editor.insertHtml(html);
			return null;
		}

		document_convertPlaceholdersToFields() {
			throw new Error(T('This function is not available in Euro-Office yet.'));
		}

		/* ---------- Field ---------- */

		field_setText(id, html) { return this.stage(id, { html: html }); }
		field_setCode(id, code) { return this.stage(id, { code: code }); }

		async field_select(id) {
			await this.flush();
			await this.editor.select(this.id(id));
			return null;
		}

		async field_delete(id) {
			id = this.id(id);
			this.pending.delete(id);
			await this.flush();
			const own = this.editor.cursor && this.editor.cursor.id === id;
			await this.editor.remove(id);
			// After cancelling, the cursor is already in the right place.
			if (own) this.editor.cursor = null;
			return null;
		}

		async field_removeCode(id) {
			await this.flush();
			await this.editor.unlink(this.id(id));
			return null;
		}
	}

	window.Integration = Integration;
})(window);
