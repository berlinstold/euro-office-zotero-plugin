/* Side panel with all citations in document order. */
UI.ready.panel = true;
UI.ready(function () {
	const plugin = window.Asc.plugin;
	const box = UI.$('outline');
	let shown = '';

	function row(entry, number) {
		const label = entry.kind === 'bibl' ? T('Edit bibliography') : T('Edit citation');
		return UI.el('div', { class: 'outline-row', 'data-id': entry.id }, [
			UI.el('button', {
				class: 'edit', title: label, 'aria-label': label + ': ' + entry.text,
				onclick: function () { mark(entry.id); plugin.sendToPlugin('onEdit', { id: entry.id, kind: entry.kind }); },
			}, [UI.icon('pencil', 15)]),
			UI.el('button', {
				class: 'go', title: entry.text,
				onclick: function () { mark(entry.id); plugin.sendToPlugin('onGoto', entry.id); },
			}, [
				UI.el('span', { class: 'number', text: number || '' }),
				UI.el('span', { class: 'what' }, [
					UI.el('span', { class: 'citation', text: entry.text }),
					entry.titles.length ? UI.el('span', { class: 'titles', text: entry.titles.join('; ') }) : null,
				]),
			]),
		]);
	}

	function mark(id) {
		box.querySelectorAll('.outline-row').forEach(function (node) {
			if (node.dataset.id === id) node.setAttribute('aria-current', 'true');
			else node.removeAttribute('aria-current');
		});
	}

	plugin.attachEvent('onList', function (data) {
		const now = JSON.stringify([data.entries, data.canImport]);
		if (now !== shown) {
			shown = now;
			// When rebuilding, keep the scroll position and the focus.
			const top = box.scrollTop;
			const active = document.activeElement;
			const focused = active && active.closest('.outline-row');
			let number = 0;
			box.replaceChildren.apply(box, data.entries.map(function (entry) {
				return row(entry, entry.kind === 'item' ? String(++number) : '');
			}));
			if (data.canImport) {
				box.append(UI.el('div', { class: 'note' }, [UI.el('button', {
					class: 'import-citations', text: T('Import existing Zotero citations'), onclick: function () { plugin.sendToPlugin('onImport', {}); },
				})]));
			}
			else if (!data.entries.length) box.append(UI.el('p', { class: 'note', text: T('There are no citations in this document yet.') }));
			box.scrollTop = top;
			if (focused) box.querySelectorAll('.outline-row').forEach(function (node) {
				if (node.dataset.id === focused.dataset.id) node.querySelector(active.matches('.edit') ? '.edit' : '.go').focus();
			});
			UI.$('count').hidden = !number;
			UI.$('count').textContent = number === 1 ? T('1 citation') : T('{count} citations', { count: number });
		}
		mark(data.current);
		const current = box.querySelector('[aria-current]');
		if (current) current.scrollIntoView({ block: 'nearest' });
	});
});
