/* Side panel with all citations in document order. */
UI.ready.panel = true;
UI.ready(function () {
	const plugin = window.Asc.plugin;
	const box = UI.$('outline');
	let shown = '';

	function row(entry, number) {
		return UI.el('button', {
			class: 'outline-row', 'data-id': entry.id, title: entry.text,
			onclick: function () { mark(entry.id); plugin.sendToPlugin('onGoto', entry.id); },
		}, [
			UI.el('span', { class: 'number', text: number || '' }),
			UI.el('span', { class: 'what' }, [
				UI.el('span', { class: 'citation', text: entry.text }),
				entry.titles.length ? UI.el('span', { class: 'titles', text: entry.titles.join('; ') }) : null,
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
		const now = JSON.stringify(data.entries);
		if (now !== shown) {
			shown = now;
			// When rebuilding, keep the scroll position and the focus.
			const top = box.scrollTop;
			const active = document.activeElement && document.activeElement.dataset.id;
			let number = 0;
			box.replaceChildren.apply(box, data.entries.map(function (entry) {
				return row(entry, entry.kind === 'item' ? String(++number) : '');
			}));
			if (!data.entries.length) box.append(UI.el('p', { class: 'note', text: T('There are no citations in this document yet.') }));
			box.scrollTop = top;
			if (active) box.querySelectorAll('.outline-row').forEach(function (node) { if (node.dataset.id === active) node.focus(); });
			UI.$('count').hidden = !number;
			UI.$('count').textContent = number === 1 ? T('1 citation') : T('{count} citations', { count: number });
		}
		mark(data.current);
		const current = box.querySelector('[aria-current]');
		if (current) current.scrollIntoView({ block: 'nearest' });
	});
});
