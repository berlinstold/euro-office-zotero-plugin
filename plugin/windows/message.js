UI.ready(function (data) {
	const body = UI.$('text');
	if (data.info) {
		const tip = UI.el('div', { class: 'tip', id: 'info-tip', role: 'tooltip', text: data.info });
		const info = UI.el('button', {
			class: 'info', 'aria-label': data.infoLabel, 'aria-describedby': tip.id,
		}, [UI.icon('info', 18)]);
		body.append(UI.el('div', { class: 'with-tip' }, [UI.el('strong', { text: data.summary }), info, tip]));
		// Escape dismisses the tooltip before it dismisses the dialog.
		document.addEventListener('keydown', function (e) {
			if (e.key !== 'Escape' || !tip.offsetHeight) return;
			e.stopPropagation();
			tip.hidden = true;
		}, true);
		info.onmouseenter = info.onfocus = info.onclick = function () { tip.hidden = false; };
	}
	body.append(data.text);
	data.buttons.forEach(function (button, i) {
		UI.$('buttons').append(UI.el('button', { text: button[0], class: i ? '' : 'primary', onclick: function () {
			// Browsers only open windows directly from the click.
			if (button[2] === 'zotero-window') Bridge.shared().open();
			UI.close(button[1]);
		} }));
	});
	UI.$('buttons').firstChild.focus();
});
