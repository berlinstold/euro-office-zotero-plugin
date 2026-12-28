/* "Zotero" tab, commands and windows. */
(function (window) {
	'use strict';

	const APP_COMMANDS = {
		cite: 'addEditCitation', bibliography: 'addEditBibliography', refresh: 'refresh',
		style: 'setDocPrefs', unlink: 'removeCodes',
	};
	window.isZoteroMain = true;
	const plugin = window.Asc.plugin;
	const editor = new Editor();
	const integration = new Integration(editor, showAlert);
	const windows = {};
	const docId = 'euro-office-' + DocData.random(10);
	let busy = false;

	/* ---------- User interface in Euro-Office ---------- */

	function icon(name) { return 'icons/%theme-type%(light|dark)/' + name + '.svg'; }

	function addToolbar() {
		const button = function (id, text, hint, separator) {
			return {
				id: id, type: 'big-button', text: text, hint: hint, icons: icon(id),
				lockInViewMode: true, enableToggle: false, separator: !!separator,
			};
		};
		plugin.executeMethod('AddToolbarMenuItem', [{
			guid: plugin.guid,
			tabs: [{
				id: 'zotero',
				text: 'Zotero',
				items: [
					button('cite', T('Citation'), T('Insert a citation or edit the citation at the cursor')),
					button('bibliography', T('Bibliography (button)'), T('Insert or edit the bibliography')),
					button('list', T('Citation list'), T('All citations of the document in order; click one to jump to it')),
					button('refresh', T('Refresh'), T('Update citations and bibliography with the data in Zotero'), true),
					button('style', T('Citation style'), T('Citation style and language of this document'), true),
					button('unlink', T('Unlink'), T('Turn citations into plain text, for example before submitting')),
					button('connect', T('Connection'), T('Connect the Zotero app or zotero.org'), true),
				],
			}],
		}]);
	}

	plugin.event_onToolbarMenuClick = function (id) { start(id); };

	/*
	 * Euro-Office does not open the context menu until every plugin has answered,
	 * so there has to be an answer in any case, and quickly.
	 */
	plugin.event_onContextMenuShow = async function (options) {
		let items = [];
		if (!busy && options && (options.type === 'Target' || options.type === 'Selection')) {
			const patience = new Promise(function (resolve) { setTimeout(resolve, 400, null); });
			const field = await Promise.race([editor.current().catch(function () { return null; }), patience]);
			if (field && field.kind === 'item') items = [{ id: 'cite', text: T('Edit citation') }];
			if (field && field.kind === 'bibl') items = [{ id: 'bibliography', text: T('Edit bibliography') }];
		}
		plugin.executeMethod('AddContextMenuItem', [{ guid: plugin.guid, items: items }]);
	};
	plugin.event_onContextMenuClick = function (id) { start(String(id).split('_oo_sep_')[0]); };

	/* ---------- Windows ---------- */

	/** Opens a window and returns what was confirmed there (otherwise null). */
	function openWindow(page, title, size, data) {
		return new Promise(function (resolve) {
			const win = new window.Asc.PluginWindow();
			let done = false;
			const finish = function (result) {
				if (done) return;
				done = true;
				delete windows[win.id];
				win.close();
				resolve(result === undefined ? null : result);
			};
			windows[win.id] = finish;
			win.attachEvent('onReady', function () { win.command('onData', data); });
			win.attachEvent('onResult', finish);
			win.show({
				url: 'window-' + page + '.html', description: title, isVisual: true, isModal: true,
				isInsideMode: false, isViewer: false, EditorsSupport: ['word'], size: size, buttons: [],
			});
		});
	}

	plugin.button = function (id, windowId) {
		if (windowId && windows[windowId]) windows[windowId](null);
	};

	/** Questions from the app; buttons and return values as defined by Zotero. */
	function showAlert(text, iconType, buttons) {
		const sets = [
			[['OK', 1]],
			[['OK', 1], [T('Cancel'), 0]],
			[[T('Yes'), 1], [T('No'), 0]],
			[[T('Yes'), 2], [T('No'), 1], [T('Cancel'), 0]],
		];
		return ask(text, sets[buttons] || sets[0]).then(function (value) { return value === null ? (buttons ? 0 : 1) : value; });
	}

	function ask(text, buttons) {
		const lines = String(text).split('\n').reduce(function (sum, line) { return sum + Math.ceil((line.length + 1) / 58); }, 0);
		return openWindow('message', 'Zotero', [440, Math.min(420, 96 + lines * 20)], { text: String(text), buttons: buttons });
	}

	/* ---------- Citation list in the side panel ---------- */

	const list = { win: null, sent: '', timer: 0 };

	async function openList() {
		if (list.win) {
			// Another panel may be in front of it.
			plugin.executeMethod('ActivateWindow', [list.win.id]);
			return refreshList();
		}
		const win = list.win = new window.Asc.PluginWindow();
		list.sent = '';
		windows[win.id] = function () {
			delete windows[win.id];
			list.win = null;
			clearTimeout(list.timer);
			win.close();
		};
		win.attachEvent('onReady', async function () {
			win.command('onData', null);
			if (!busy) await editor.settled();
			await refreshList();
		});
		win.attachEvent('onGoto', goTo);
		win.attachEvent('onEdit', edit);
		win.attachEvent('onImport', offerImport);
		win.show({
			url: 'window-list.html', description: T('Citations in this document'), isVisual: true, isModal: false, type: 'panel',
			isViewer: false, EditorsSupport: ['word'], size: [300, 600], icons: icon('list'), buttons: [],
		});
	}

	/** Sends the list again if something has changed. */
	async function refreshList() {
		clearTimeout(list.timer);
		if (!list.win) return;
		// Euro-Office returns the fields in reading order, including those in footnotes.
		const entries = Citations.outline(await editor.fields());
		const current = await editor.current();
		const data = { entries: entries, current: current ? current.id : '', canImport: !!pendingImport && !entries.length && Odt.currentPath() === pendingImport.path };
		const now = JSON.stringify(data);
		if (!list.win || now === list.sent) return;
		list.sent = now;
		list.win.command('onList', data);
	}

	/** After cursor movements and while typing, but only once there is a pause. */
	plugin.event_onTargetPositionChanged = function () {
		if (!list.win) return;
		clearTimeout(list.timer);
		list.timer = setTimeout(function () {
			if (!busy) refreshList().catch(function () {});
		}, 900);
	};

	async function goTo(id) {
		if (busy) return;
		busy = true;
		try {
			await editor.goTo(id);
			await refreshList();
		}
		catch (e) { console.error('Zotero:', e); }
		finally {
			busy = false;
			plugin.executeMethod('FocusEditor', []);
		}
	}

	/** Edits an entry of the list, as if its button had been clicked with the cursor in it. */
	async function edit(entry) {
		if (!busy) {
			busy = true;
			let current = null;
			try {
				if (await editor.goTo(entry.id) !== false) current = await editor.current();
			}
			catch (e) { console.error('Zotero:', e); }
			finally { busy = false; }
			// Without the cursor in the entry, the command would insert a new one.
			if (!current || current.id !== entry.id) return refreshList();
		}
		return start(entry.kind === 'bibl' ? 'bibliography' : 'cite');
	}

	function status(text) {
		if (status.text) plugin.executeMethod('EndAction', ['Information', status.text]);
		status.text = text;
		if (text) plugin.executeMethod('StartAction', ['Information', text]);
	}

	/* ---------- Commands ---------- */

	async function start(name) {
		if (name === 'list') return openList();
		if (name !== 'connect' && !APP_COMMANDS[name]) return;
		if (busy) {
			// Zotero brings its open window to the front when clicked again.
			if (integration.transaction && APP_COMMANDS[name]) {
				Bridge.post('exec', { command: APP_COMMANDS[name], docId: docId }, 3000).catch(function () {});
			}
			return;
		}
		busy = true;
		try {
			if (name === 'connect') await connect();
			else await execute(name);
		}
		catch (e) {
			console.error('Zotero:', e);
			await ask(messageFor(e), [['OK', 1]]);
		}
		finally {
			status('');
			busy = false;
			refreshList().catch(function () {});
			plugin.executeMethod('FocusEditor', []);
		}
	}

	function messageFor(e) {
		if (e.reason === 'busy') return T('Zotero is still busy with another document. Please close the open Zotero window first.');
		if (e.reason === 'offline') return T('The connection to the Zotero app was lost. Is Zotero still running?');
		if (e.reason === 'not-authorized') return T('Zotero did not allow access. You can try again under “Connection”.');
		return e.message || String(e);
	}

	function connect(reason) {
		return openWindow('connect', T('Connect Zotero'), [520, 550], { reason: reason || '' });
	}

	/** Browsers only open the window to Zotero on a click. */
	let withoutWindow = false;
	async function askForWindow(hasKey) {
		const buttons = [[T('Open Zotero window'), 1, 'zotero-window']];
		if (hasKey) buttons.push([T('Use zotero.org'), 2]);
		buttons.push([T('Cancel'), 0]);
		const answer = await ask(T('This browser can only reach the Zotero app through a small separate window. Keep it open while you write.'), buttons);
		if (answer !== 1) return answer;
		if (await Bridge.relay.opened()) return 1;
		throw new Error(T('The Zotero window did not respond. Is Zotero running, and is the extension “Euro-Office Bridge” installed in version 0.2.0 or later? The browser may also be blocking pop-ups for this page.'));
	}

	/** Chooses the way: the Zotero app if it is running, otherwise zotero.org. */
	async function route() {
		for (let round = 0; round < 2; round++) {
			const settings = Settings.read();
			let app = null;
			if (settings.useApp && settings.configured) {
				app = await Bridge.status(4000);
				if (app.state === 'window' && !withoutWindow) {
					const answer = await askForWindow(!!settings.apiKey);
					if (!answer) return null;
					if (answer === 2) withoutWindow = true;
					else app = await Bridge.status(4000);
				}
				if (app.state === 'ready') {
					return settings.dialog === 'zotero' ? { app: true } : { library: new Library.App() };
				}
			}
			if (settings.apiKey) return { library: new Library.Web(settings) };
			if (round) break;
			const reason = !settings.configured ? '' : !app ? 'none'
				: app.state === 'offline' || app.state === 'window' ? 'offline' : 'not-authorized';
			if (!(await connect(reason))) break;
		}
		return null;
	}

	// Both citation dialogs ultimately write ADDIN fields. Desktop drops their
	// metadata on ODT export, so warn before routing or changing the document.
	let acceptedOdt = '';
	async function confirmOdt() {
		const path = Odt.currentPath();
		if (!path || path === acceptedOdt) return true;
		const advice = pendingImport && pendingImport.path === path
			? T('To keep the existing citations editable, cancel and use Zotero → Citation list → Import existing Zotero citations. Add new citations in the DOCX copy.')
			: T('To keep citations editable, cancel and save the document as DOCX before adding citations.');
		const answer = await ask(T('Saving as ODT in Euro-Office turns Zotero citations and the bibliography into plain text. You will lose the links to Zotero.') + '\n\n' + advice,
			[[T('Cancel'), 0], [T('Continue in ODT'), 1]]);
		if (answer !== 1) return false;
		acceptedOdt = path;
		return true;
	}

	async function execute(name) {
		if ((name === 'cite' || name === 'bibliography') && !(await confirmOdt())) return;
		const way = await route();
		if (!way) return;
		await editor.settled();
		await editor.cleanUp();
		if (way.app) {
			status(T('Continue in the Zotero window'));
			return integration.run(APP_COMMANDS[name], docId);
		}
		try { await COMMANDS[name](way.library); }
		finally { await editor.restoreCursor(); }
	}

	/* ---------- Commands without the app's windows ---------- */

	async function ensureStyle(citations) {
		if (citations.data.style.id) return true;
		return chooseStyle(citations);
	}

	async function chooseStyle(citations) {
		const result = await openWindow('style', T('Citation style'), [520, 420], {
			style: citations.data.style.id, locale: citations.data.style.locale, noteType: citations.data.prefs.noteType,
		});
		if (!result) return false;
		const data = citations.data;
		if (data.style.id !== result.style) data.style.bibliographyStyleHasBeenSet = false;
		data.style.id = result.style;
		data.style.locale = result.locale;
		data.prefs.noteType = result.noteType;
		await editor.setData(DocData.serialize(data));
		return true;
	}

	/** Do not silently overwrite citations that were changed by hand. */
	async function respectEdits(citations) {
		const edited = citations.edited();
		if (!edited.length) return true;
		const examples = edited.slice(0, 3).map(function (field) { return T('“{text}”', { text: field.text.trim() }); }).join('\n');
		const answer = await ask(
			(edited.length === 1 ? T('One citation was changed by hand:')
				: T('{count} citations were changed by hand:', { count: edited.length }))
			+ '\n\n' + examples + '\n\n'
			+ T('Do you want to keep the changed text? Zotero will then no longer update these citations.'),
			[[T('Keep text'), 1], [T('Reset'), 2], [T('Cancel'), 0]]);
		if (!answer) return false;
		edited.forEach(function (field) {
			if (answer === 1) field.json.properties.dontUpdate = true;
		});
		return true;
	}

	const COMMANDS = {
		cite: async function (library) {
			let citations = await new Citations(editor).read();
			if (!(await ensureStyle(citations))) return;
			const current = await editor.current();
			if (current && current.kind === 'bibl') {
				throw new Error(T('A citation cannot be inserted inside the bibliography. Place the cursor in the text.'));
			}
			const field = current && citations.citations.filter(function (f) { return f.id === current.id; })[0];
			if (current && !field) throw new Error(T('This citation is damaged and cannot be edited.'));
			const result = await openWindow('picker', field ? T('Edit citation') : T('Insert citation'), [820, 560], {
				source: library.source,
				cited: citations.cited(),
				selected: field ? field.json.citationItems.filter(function (item) { return citations.items[item.key]; }).map(function (item) {
					return Object.assign({}, citations.light(item.key), {
						locator: item.locator || '', label: item.label || 'page', prefix: item.prefix || '',
						suffix: item.suffix || '', suppressAuthor: !!item['suppress-author'],
					});
				}) : [],
			});
			if (!result) return;

			const list = result.items.map(function (item) {
				const entry = { id: item.csl.id || item.uri, uris: [item.uri], itemData: item.csl };
				if (item.locator) { entry.locator = item.locator; entry.label = item.label || 'page'; }
				if (item.prefix) entry.prefix = item.prefix;
				if (item.suffix) entry.suffix = item.suffix;
				if (item.suppressAuthor) entry['suppress-author'] = true;
				return entry;
			});
			let id;
			if (field) {
				if (!list.length) {
					await editor.remove(field.id);
					editor.cursor = null;
					citations = await (await new Citations(editor).read()).build();
					return citations.write();
				}
				id = field.json.citationID;
				field.json.citationItems = list;
				field.json.properties = { noteIndex: 0 };
				await editor.update([{ id: field.id, code: 'ITEM CSL_CITATION ' + JSON.stringify(field.json) }]);
				editor.cursor = { id: field.id };
			}
			else {
				if (!list.length) return;
				id = DocData.random(8);
				await citations.build();
				await editor.insertField('ITEM CSL_CITATION ' + JSON.stringify({
					citationID: id, properties: { noteIndex: 0 }, citationItems: list,
				}), '…', citations.noteType());
			}
			await editor.settled();
			citations = await new Citations(editor).read();
			// Items that were just selected carry the most recent data.
			result.items.forEach(function (item) { citations.items[item.uri] = Object.assign({}, item.csl, { id: item.uri }); });
			await citations.build();
			const own = citations.citations.filter(function (f) { return f.json.citationID === id; })[0];
			if (!(await respectEdits(citations))) return citations.write({ only: own, bibliography: false });
			const delayed = citations.data.prefs.delayCitationUpdates;
			await citations.write(delayed ? { only: own, bibliography: false } : {});
		},

		bibliography: async function () {
			const citations = await new Citations(editor).read();
			if (!(await ensureStyle(citations))) return;
			await citations.build();
			const existing = citations.bibliographies[0];
			if (!existing) {
				if (!citations.style.bibliography) throw new Error(T('The style “{style}” does not provide a bibliography.', { style: citations.style.title }));
				if (await editor.currentNote()) throw new Error(T('A bibliography cannot be placed in a footnote or endnote.'));
				const current = await editor.current();
				if (current) {
					await editor.method('SelectAddinField', [current.id]);
					await editor.run(function () { Api.GetDocument().MoveCursorRight(1); }, null, false);
				}
				await citations.process();
				await citations.writeBibliography({ json: { uncited: [], omitted: [], custom: [] } });
				return editor.setData(DocData.serialize(citations.data));
			}
			const omitted = existing.json.omitted.map(function (entry) { return entry[0]; });
			const result = await openWindow('bibliography', T('Edit bibliography'), [560, 480], {
				entries: citations.cited().sort(function (a, b) { return a.creator.localeCompare(b.creator, I18n.language); }).map(function (item) {
					return { uri: item.uri, title: item.title, creator: item.creator, year: item.year, shown: omitted.indexOf(item.uri) < 0 };
				}),
			});
			if (!result) return;
			existing.json.omitted = result.omitted.map(function (uri) { return [uri]; });
			await citations.process();
			await citations.writeBibliography(existing);
			await editor.setData(DocData.serialize(citations.data));
		},

		refresh: async function (library) {
			const citations = await new Citations(editor).read();
			if (!citations.citations.length && !citations.bibliographies.length) {
				throw new Error(T('There are no citations in this document yet.'));
			}
			if (!(await ensureStyle(citations)) || !(await respectEdits(citations))) return;
			status(T('Updating citations'));
			await citations.pull(library);
			await citations.build();
			await citations.write();
		},

		style: async function () {
			let citations = await new Citations(editor).read();
			if (!(await chooseStyle(citations))) return;
			if (!citations.citations.length && !citations.bibliographies.length) return;
			if (!(await respectEdits(citations))) return;
			status(T('Converting citations'));
			await citations.build();
			const target = citations.noteType();
			await editor.locate(citations.citations);
			let moved = false;
			for (const field of citations.citations) {
				if ((field.noteType > 0) === (target > 0) && (!target || field.noteType === target)) continue;
				await editor.move(field, target);
				moved = true;
			}
			if (moved) await editor.settled();
			if (moved) citations = await (await new Citations(editor).read()).build();
			await citations.write();
		},

		unlink: async function () {
			const fields = await editor.fields();
			if (!fields.length) throw new Error(T('There are no Zotero links in this document.'));
			const answer = await ask(T('All citations and the bibliography become plain text. Zotero cannot update them afterwards.\n\nIt is best to do this in a copy of the document.'),
				[[T('Unlink'), 1], [T('Cancel'), 0]]);
			if (!answer) return;
			for (const field of fields.reverse()) await editor.unlink(field.id);
		},
	};

	/* ---------- Import from LibreOffice ---------- */

	let pendingImport = null;

	async function offerImport() {
		if (busy || !pendingImport) return;
		busy = true;
		try {
			if ((await editor.fields()).length) return;
			const count = pendingImport.count;
			const found = count === 1 ? T('1 citation') : T('{count} citations', { count: count });
			const answer = await openWindow('message', T('Import existing Zotero citations?'), [460, 202], {
				summary: T('This ODT contains {found}.', { found: found }),
				infoLabel: T('Why use DOCX?'),
				info: T('Euro-Office only partially supports Zotero ReferenceMarks in ODT files. Use “Create DOCX copy” here to keep citations editable. “Save As” alone loses the Zotero links.'),
				text: Odt.canOpenCopy()
					? T('Choose where to save the DOCX copy. It will open automatically with editable citations. The saved ODT stays unchanged.')
					: T('Create a DOCX copy from the saved ODT, then open the copy to edit your citations. The original file stays unchanged.'),
				buttons: [[T('Create DOCX copy'), 1], [T('Not now'), 0]],
			});
			if (!answer) return;
			status(T('Importing Zotero citations'));
			await Odt.save(pendingImport);
		}
		catch (e) {
			console.error('Zotero:', e);
			await ask(T('Could not import the Zotero citations.') + '\n' + e.message, [['OK', 1]]);
		}
		finally {
			status('');
			busy = false;
		}
	}

	async function checkOdt() {
		pendingImport = await Odt.scan();
		if (!pendingImport) return;
		await refreshList();
		await offerImport();
	}

	/* ---------- Start ---------- */

	plugin.init = function () {
		if (plugin.init.done) return;
		plugin.init.done = true;
		I18n.loaded.then(addToolbar).then(checkOdt).catch(function (e) { console.error('Zotero:', e); });
	};

	window.addEventListener('pagehide', function () {
		if (integration.transaction) Bridge.abandon(integration.transaction);
		Bridge.relay.close();
	});
})(window);
