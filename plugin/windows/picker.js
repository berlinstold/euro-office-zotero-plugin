UI.ready(async function (data) {
	const el = UI.el;
	const $ = UI.$;
	const LABELS = [['page', T('Page')], ['chapter', T('Chapter')], ['section', T('Section')], ['paragraph', T('Paragraph')], ['verse', T('Verse')], ['line', T('Line')],
		['figure', T('Figure')], ['folio', T('Folio')], ['column', T('Column')], ['volume', T('Volume')], ['issue', T('Issue')], ['part', T('Part')], ['book', T('Book')],
		['note', T('Note')], ['opus', T('Opus')], ['sub-verbo', T('Sub verbo')]];
	const COLUMNS = [['title', T('Title')], ['creator', T('Name')], ['year', T('Year')]];
	const library = data.source === 'app' ? new Library.App() : new Library.Web(Settings.read());

	let sort = { field: 'creator', descending: false };
	try { sort = JSON.parse(localStorage.getItem('euro-office-zotero-sort')) || sort; } catch (e) { /* does not matter */ }
	let place = null;          // { library, collection } or { document: true }
	let shown = [];
	let active = -1;
	let more = null;
	let request = 0;
	const chosen = data.selected.slice();
	let editing = chosen.length === 1 ? 0 : -1;
	const csl = {};
	data.cited.concat(data.selected).forEach(function (item) { csl[item.uri] = item.csl; });

	$('source').textContent = data.source === 'app' ? T('From the Zotero app') : T('From zotero.org');
	if (chosen.length) $('ok').textContent = T('Apply');

	/* ---------- Tree on the left ---------- */

	function node(options) {
		const button = el('button', {
			class: 'node' + (options.library ? ' library' : '') + (options.leaf ? ' leaf' : ''), role: 'treeitem',
			style: '--depth:' + options.depth, title: options.name, 'aria-selected': 'false',
			'aria-expanded': options.leaf ? null : String(!!options.open),
		}, [UI.icon('twist', 14, 'twist'), UI.icon(options.icon, 16), el('span', { class: 'name', text: options.name })]);
		button.addEventListener('click', function (e) {
			const twist = e.target.closest('.twist');
			if (!options.leaf && (twist || !button.nextSibling || button.nextSibling.hidden)) toggle(button);
			if (!twist) choose(button, options.place);
		});
		button.addEventListener('keydown', function (e) {
			const open = button.getAttribute('aria-expanded') === 'true';
			if ((e.key === 'ArrowRight' && !open || e.key === 'ArrowLeft' && open) && !options.leaf) { toggle(button); e.preventDefault(); }
			if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
				const all = Array.from($('tree').querySelectorAll('.node')).filter(function (n) { return n.offsetParent; });
				const next = all[all.indexOf(button) + (e.key === 'ArrowDown' ? 1 : -1)];
				if (next) next.focus();
				e.preventDefault();
			}
		});
		return button;
	}

	function toggle(button) {
		const group = button.nextSibling;
		if (!group || !group.classList.contains('group')) return;
		const open = group.hidden;
		group.hidden = !open;
		button.setAttribute('aria-expanded', String(open));
		if (open && group.load) group.load();
	}

	function choose(button, next) {
		$('tree').querySelectorAll('[aria-selected="true"]').forEach(function (n) { n.setAttribute('aria-selected', 'false'); });
		button.setAttribute('aria-selected', 'true');
		place = next;
		try { localStorage.setItem('euro-office-zotero-place', JSON.stringify(next)); } catch (e) { /* does not matter */ }
		load();
	}

	const nodes = {};
	const placeKey = function (p) { return p.document ? 'document' : p.library + '/' + (p.collection || ''); };

	function addNode(parent, options) {
		const button = node(options);
		nodes[placeKey(options.place)] = button;
		parent.append(button);
		if (options.leaf) return null;
		const group = el('div', { class: 'group', role: 'group', hidden: !options.open });
		parent.append(group);
		return group;
	}

	async function loadCollections(id, group) {
		group.load = null;
		const hint = el('p', { class: 'muted', style: 'padding:2px 30px', text: T('Loading') });
		group.append(hint);
		try {
			const list = await library.collections(id);
			hint.remove();
			const children = {};
			list.forEach(function (c) { (children[c.parent || ''] = children[c.parent || ''] || []).push(c); });
			(function build(parent, container, depth) {
				(children[parent] || []).sort(function (a, b) { return a.name.localeCompare(b.name, I18n.language, { numeric: true, sensitivity: 'base' }); }).forEach(function (c) {
					const inner = addNode(container, { name: c.name, icon: 'folder', depth: depth, leaf: !children[c.key], place: { library: id, collection: c.key } });
					if (inner) build(c.key, inner, depth + 1);
				});
			})('', group, 1);
			if (library.canUnfiled) addNode(group, { name: T('Unfiled items'), icon: 'folder', depth: 1, leaf: true, place: { library: id, collection: 'unfiled' } });
		}
		catch (e) {
			hint.textContent = T('Collections could not be loaded');
			group.load = function () { group.replaceChildren(); loadCollections(id, group); };
		}
	}

	/* ---------- List on the right ---------- */

	function note(text, action) {
		$('rows').replaceChildren(el('div', { class: 'note' }, [el('p', { text: text }), action]));
	}

	function columns() {
		$('columns').replaceChildren.apply($('columns'), COLUMNS.map(function (c) {
			const on = sort.field === c[0];
			return el('button', {
				text: c[1] + (on ? (sort.descending ? ' ↓' : ' ↑') : ''), title: T('Sort by {column}', { column: c[1] }),
				'aria-sort': on ? (sort.descending ? 'descending' : 'ascending') : null,
				onclick: function () {
					sort = { field: c[0], descending: on ? !sort.descending : c[0] === 'year' };
					try { localStorage.setItem('euro-office-zotero-sort', JSON.stringify(sort)); } catch (e) { /* does not matter */ }
					columns();
					load();
				},
			});
		}));
	}

	function matches(item, query) {
		const text = (item.title + ' ' + item.creator + ' ' + item.year).toLowerCase();
		return query.toLowerCase().split(/\s+/).every(function (word) { return text.indexOf(word) >= 0; });
	}

	async function load() {
		const id = ++request;
		const query = $('search').value.trim();
		more = null;
		if (place.document) {
			const list = data.cited.filter(function (item) { return !query || matches(item, query); });
			render(Library.sortItems(list, sort.field, sort.descending));
			if (!list.length) note(query ? T('Nothing found.') : T('Nothing has been cited in this document yet.'));
			return;
		}
		const timer = setTimeout(function () { if (id === request) note(T('Loading items')); }, 200);
		try {
			const page = await library.items({
				library: place.library, collection: place.collection || '', query: query, sort: sort.field, descending: sort.descending,
			});
			if (id !== request) return;
			render(page.items);
			more = page.more;
			if (!page.items.length) note(query ? T('Nothing here matches your search. Select the whole library on the left to search everywhere.') : T('This collection is empty.'));
		}
		catch (e) {
			if (id !== request) return;
			note(e.reason === 'offline' ? T('The Zotero app has stopped responding.') : e instanceof TypeError ? T('zotero.org cannot be reached.') : e.message,
				el('button', { text: T('Try again'), onclick: load }));
		}
		finally { clearTimeout(timer); }
	}

	const isChosen = function (uri) { return chosen.some(function (c) { return c.uri === uri; }); };

	function row(item) {
		return el('div', { class: 'row' + (isChosen(item.uri) ? ' chosen' : ''), role: 'option', 'aria-selected': String(isChosen(item.uri)), 'data-uri': item.uri }, [
			el('span', { class: 'title', text: item.title || T('Untitled'), title: [item.title, item.publication].filter(Boolean).join('\n') }),
			el('span', { class: 'creator', text: item.creator, title: item.creator }),
			el('span', { class: 'year', text: item.year }),
			el('span', { class: 'check' }, [UI.icon('check', 18)]),
		]);
	}

	/** Draw large libraries in chunks, otherwise the window stutters. */
	const CHUNK = 150;
	function render(items) {
		shown = items;
		active = -1;
		$('rows').scrollTop = 0;
		$('rows').replaceChildren.apply($('rows'), items.slice(0, CHUNK).map(row));
	}
	function append(count) {
		const drawn = $('rows').querySelectorAll('.row').length;
		$('rows').append.apply($('rows'), shown.slice(drawn, drawn + count).map(row));
	}
	let fetching = false;
	async function extend() {
		if ($('rows').scrollTop + $('rows').clientHeight < $('rows').scrollHeight - 300) return;
		if ($('rows').querySelectorAll('.row').length < shown.length) return append(CHUNK);
		if (!more || fetching) return;
		const id = request;
		fetching = true;
		try {
			const page = await more();
			if (id === request) {
				shown = shown.concat(page.items);
				more = page.more;
				append(CHUNK);
			}
		} catch (e) { /* try again on the next scroll */ }
		fetching = false;
	}

	function setActive(index) {
		if (index < 0 || index >= shown.length) return;
		while ($('rows').querySelectorAll('.row').length <= index) append(CHUNK);
		const rows = $('rows').querySelectorAll('.row');
		if (rows[active]) rows[active].classList.remove('active');
		active = index;
		rows[active].classList.add('active');
		rows[active].scrollIntoView({ block: 'nearest' });
		if (active > shown.length - 20) extend();
	}

	/* ---------- Selection at the bottom ---------- */

	function toggleItem(item) {
		const at = chosen.findIndex(function (c) { return c.uri === item.uri; });
		if (at >= 0) {
			chosen.splice(at, 1);
			editing = -1;
		}
		else {
			chosen.push(Object.assign({ locator: '', label: 'page', prefix: '', suffix: '', suppressAuthor: false }, item));
			editing = chosen.length - 1;
		}
		bar();
	}

	function short(item) {
		let text = [item.creator || item.title || T('Untitled'), item.year].filter(Boolean).join(' ');
		if (item.locator) text += ', ' + (item.label === 'page' ? T('p.') : LABELS.filter(function (l) { return l[0] === item.label; })[0][1]) + ' ' + item.locator;
		return (item.prefix ? item.prefix + ' ' : '') + text;
	}

	function bar() {
		$('chips').replaceChildren.apply($('chips'), chosen.map(function (item, i) {
			return el('span', { class: 'chip', 'aria-current': String(i === editing) }, [
				el('button', { text: short(item), title: item.title, onclick: function () { editing = i === editing ? -1 : i; bar(); if (editing >= 0) $('locator').focus(); } }),
				el('button', { class: 'remove', 'aria-label': T('Remove {item}', { item: short(item) }), onclick: function () { chosen.splice(i, 1); editing = -1; bar(); } }, [UI.icon('close', 14)]),
			]);
		}));
		if (!chosen.length) $('chips').append(el('span', { class: 'muted', text: T('Select one or more items above.') }));
		$('ok').disabled = !chosen.length && !data.selected.length;
		$('details').hidden = editing < 0;
		if (editing >= 0) {
			const item = chosen[editing];
			$('label').value = item.label;
			$('locator').value = item.locator;
			$('prefix').value = item.prefix;
			$('suffix').value = item.suffix;
			$('suppress').checked = item.suppressAuthor;
		}
		$('rows').querySelectorAll('.row').forEach(function (r) {
			const on = isChosen(r.dataset.uri);
			r.classList.toggle('chosen', on);
			r.setAttribute('aria-selected', String(on));
		});
	}

	LABELS.forEach(function (l) { $('label').append(el('option', { value: l[0], text: l[1] })); });
	[['label', 'label'], ['locator', 'locator'], ['prefix', 'prefix'], ['suffix', 'suffix']].forEach(function (pair) {
		$(pair[0]).addEventListener('input', function () {
			chosen[editing][pair[1]] = this.value;
			$('chips').children[editing].firstChild.textContent = short(chosen[editing]);
		});
	});
	$('suppress').addEventListener('change', function () { chosen[editing].suppressAuthor = this.checked; });

	/* ---------- Confirm ---------- */

	async function submit() {
		if ($('ok').disabled) return;
		$('ok').disabled = true;
		const missing = chosen.filter(function (item) { return !csl[item.uri]; }).map(function (item) { return item.uri; });
		try {
			if (missing.length) Object.assign(csl, await library.csl(missing));
			const lost = chosen.filter(function (item) { return !csl[item.uri]; });
			if (lost.length) throw new Error(T('“{title}” could not be loaded.', { title: lost[0].title || T('Untitled') }));
		}
		catch (e) {
			$('source').textContent = e.message && e.reason !== 'offline' ? e.message : T('Zotero cannot be reached.');
			$('ok').disabled = false;
			return;
		}
		UI.close({ items: chosen.map(function (item) {
			return {
				uri: item.uri, csl: csl[item.uri], locator: item.locator.trim(), label: item.label,
				// There has to be a space between affix and citation, which is easily forgotten.
				prefix: item.prefix.trim() ? item.prefix.trim() + ' ' : '',
				suffix: item.suffix.trim() ? (/^[,.;:)]/.test(item.suffix.trim()) ? '' : ' ') + item.suffix.trim() : '',
				suppressAuthor: item.suppressAuthor,
			};
		}) });
	}
	chosen.forEach(function (item) { item.prefix = item.prefix.trim(); item.suffix = item.suffix.trim(); });

	$('ok').onclick = submit;
	$('cancel').onclick = function () { UI.close(null); };
	$('rows').addEventListener('scroll', extend);
	$('rows').addEventListener('click', function (e) {
		const target = e.target.closest('.row');
		if (!target) return;
		setActive(Array.from($('rows').querySelectorAll('.row')).indexOf(target));
		toggleItem(shown[active]);
	});
	let typing;
	$('search').addEventListener('input', function () { clearTimeout(typing); typing = setTimeout(load, data.source === 'app' ? 200 : 400); });
	document.addEventListener('keydown', function (e) {
		if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); return submit(); }
		if (e.target.closest('.details')) { if (e.key === 'Enter') submit(); return; }
		if (e.target !== $('search')) return;
		if (e.key === 'ArrowDown') { setActive(active + 1); e.preventDefault(); }
		if (e.key === 'ArrowUp') { setActive(active - 1); e.preventDefault(); }
		if (e.key === 'Enter') {
			if (active < 0 && shown.length === 1) setActive(0);
			if (active >= 0) { toggleItem(shown[active]); if (editing >= 0) $('locator').focus(); }
		}
	});

	columns();
	bar();
	if (data.cited.length) addNode($('tree'), { name: T('In this document'), icon: 'document', depth: 0, leaf: true, library: true, place: { document: true } });
	$('search').focus();
	let libraries;
	try { libraries = await library.libraries(); }
	catch (e) {
		note(e.reason === 'offline' ? T('The Zotero app does not respond.') : e instanceof TypeError ? T('zotero.org cannot be reached.') : e.message);
		return;
	}
	for (const lib of libraries) {
		const own = lib.id === 'user';
		const group = addNode($('tree'), { name: lib.name, icon: 'library', depth: 0, library: true, open: own, place: { library: lib.id } });
		group.load = function () { loadCollections(lib.id, group); };
		if (own) await loadCollections(lib.id, group);
	}
	// Continue where the last search happened.
	let last = null;
	try { last = JSON.parse(localStorage.getItem('euro-office-zotero-place')); } catch (e) { /* does not matter */ }
	const start = last && nodes[placeKey(last)] ? last : { library: 'user' };
	const button = nodes[placeKey(start)];
	for (let g = button.parentNode; g && g !== $('tree'); g = g.parentNode) {
		if (g.classList.contains('group') && g.hidden) toggle(g.previousSibling);
	}
	choose(button, start);
	button.scrollIntoView({ block: 'nearest' });
});
