UI.ready(function (data) {
	if (!data.entries.length) UI.$('entries').append(UI.el('p', { class: 'note', text: T('Nothing has been cited yet.') }));
	data.entries.forEach(function (entry) {
		const box = UI.el('input', { type: 'checkbox', value: entry.uri });
		box.checked = entry.shown;
		UI.$('entries').append(UI.el('label', { class: 'entry' }, [box, UI.el('span', {}, [
			UI.el('span', { text: entry.title || T('Untitled') }), UI.el('br'),
			UI.el('span', { class: 'muted', text: [entry.creator, entry.year].filter(Boolean).join(', ') }),
		])]));
	});
	UI.$('cancel').onclick = function () { UI.close(null); };
	UI.$('ok').onclick = function () {
		UI.close({ omitted: Array.from(document.querySelectorAll('#entries input:not(:checked)'), function (box) { return box.value; }) });
	};
});
