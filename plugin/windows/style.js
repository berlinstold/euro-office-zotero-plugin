UI.ready(async function (data) {
	const BASE = 'http://www.zotero.org/styles/';
	const NAMES = new Intl.DisplayNames([I18n.language], { type: 'language', languageDisplay: 'standard' });
	const LANGUAGES = [['', T('Default of the style')]].concat(['de-DE', 'de-AT', 'de-CH', 'en-GB', 'en-US', 'es-ES', 'fr-FR', 'it-IT',
		'la', 'nl-NL', 'pl-PL', 'pt-PT', 'ru-RU', 'tr-TR', 'uk-UA'].map(function (code) {
		// The country only matters where there is a choice.
		return [code, NAMES.of(/^(de|en)-/.test(code) ? code : code.split('-')[0])];
	}));
	let selected = String(data.style || '').replace(BASE, '');
	const index = await (await fetch('csl/index.json')).json();

	LANGUAGES.forEach(function (l) { UI.$('locale').append(UI.el('option', { value: l[0], text: l[1] })); });
	if (data.locale && !LANGUAGES.some(function (l) { return l[0] === data.locale; })) {
		UI.$('locale').append(UI.el('option', { value: data.locale, text: data.locale }));
	}
	// New documents start with the language of the editor.
	const same = function (l) { return l[0] && l[0].split('-')[0] === I18n.editor.split('-')[0]; };
	const suggested = (LANGUAGES.filter(function (l) { return l[0] === I18n.editor; })[0]
		|| (/^en/.test(I18n.editor) ? ['en-US'] : LANGUAGES.filter(same)[0]) || ['en-US'])[0];
	UI.$('locale').value = data.style ? data.locale : suggested;
	UI.$('noteType').value = String(data.noteType || 1);

	function isNote() {
		const style = index.styles.filter(function (s) { return s[0] === selected; })[0];
		return !!style && !!style[2];
	}

	function update() {
		UI.$('notes').hidden = !isNote();
		UI.$('ok').disabled = !selected;
		document.querySelectorAll('#styles button').forEach(function (b) { b.setAttribute('aria-selected', b.dataset.name === selected); });
	}

	function show() {
		const words = UI.$('search').value.toLowerCase().split(/\s+/).filter(Boolean);
		let list = index.styles.filter(function (s) {
			const text = (s[1] + ' ' + s[0]).toLowerCase();
			return words.length ? words.every(function (w) { return text.indexOf(w) >= 0; }) : index.bundled.indexOf(s[0]) >= 0 || s[0] === selected;
		});
		if (words.length) {
			// Bundled styles and short names first: searching for "APA" usually means APA.
			const rank = function (s) { return (index.bundled.indexOf(s[0]) >= 0 ? 0 : 1000) + s[1].length; };
			list = list.sort(function (a, b) { return rank(a) - rank(b); }).slice(0, 200);
		}
		UI.$('styles').replaceChildren.apply(UI.$('styles'), list.map(function (s) {
			return UI.el('button', { role: 'option', 'data-name': s[0], text: s[1], onclick: function () { selected = s[0]; update(); }, ondblclick: submit });
		}));
		if (!list.length) UI.$('styles').append(UI.el('p', { class: 'note', text: T('No style matches your search.') }));
		update();
	}

	function submit() {
		if (!selected) return;
		UI.close({ style: BASE + selected, locale: UI.$('locale').value, noteType: isNote() ? parseInt(UI.$('noteType').value) : 0 });
	}

	UI.$('search').oninput = show;
	UI.$('cancel').onclick = function () { UI.close(null); };
	UI.$('ok').onclick = submit;
	show();
	const current = document.querySelector('#styles [aria-selected="true"]');
	if (current) current.scrollIntoView({ block: 'center' });
	UI.$('search').focus();
});
