UI.ready(function (data) {
	UI.$('text').textContent = data.text;
	data.buttons.forEach(function (button, i) {
		UI.$('buttons').append(UI.el('button', { text: button[0], class: i ? '' : 'primary', onclick: function () {
			// Browsers only open windows directly from the click.
			if (button[2] === 'zotero-window') Bridge.shared().open();
			UI.close(button[1]);
		} }));
	});
	UI.$('buttons').firstChild.focus();
});
