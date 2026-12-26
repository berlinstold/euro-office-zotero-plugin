UI.ready(function (data) {
	const BANNER = {
		offline: T('The Zotero app cannot be reached right now. Start it or connect zotero.org.'),
		'not-authorized': T('The Zotero app does not know this Euro-Office yet.'),
		none: T('To cite, Euro-Office needs a connection to Zotero.'),
	};
	let settings = Settings.read();
	if (BANNER[data.reason]) { UI.$('banner').textContent = BANNER[data.reason]; UI.$('banner').hidden = false; }

	function state(id, kind, text) {
		UI.$(id).className = 'state ' + kind;
		UI.$(id).querySelector('.text').textContent = text;
	}

	function save(changes) {
		if (!Settings.write(changes)) state('webState', 'problem', T('The browser does not store anything here. Please allow website data.'));
		settings = Settings.read();
	}

	async function checkApp(patient) {
		state('appState', '', T('Looking for Zotero'));
		const info = await Bridge.status(patient ? 60000 : 4000);
		UI.$('appHelp').hidden = info.state !== 'offline';
		if (info.state === 'ready') state('appState', 'ready', T('Connected to Zotero {version}', { version: info.zotero }));
		if (info.state === 'window') state('appState', '', T('This browser needs a small Zotero window for this'));
		if (info.state === 'offline') state('appState', 'problem', T('Zotero does not respond'));
		if (info.state === 'not-authorized') state('appState', '', T('Zotero found, access not allowed yet'));
		return info.state;
	}

	UI.$('dialogInfo').append(UI.icon('info', 18));
	fetch('config.json').then(function (response) { return response.json(); }).catch(function () { return {}; }).then(function (config) {
		UI.$('about').textContent = T('Unofficial community plugin {version} by BerlinStold', { version: config.version || '' });
	});

	UI.$('useApp').checked = settings.useApp;
	UI.$('dialog').value = settings.dialog;
	UI.$('useApp').onchange = function () { save({ useApp: this.checked }); };
	UI.$('dialog').onchange = function () { save({ dialog: this.value }); };

	UI.$('appConnect').onclick = async function () {
		// Has to come before anything else, otherwise the browser blocks the window.
		const relay = Bridge.shared();
		const viaWindow = Bridge.needsWindow() && !relay.alive();
		const opened = viaWindow && relay.open();
		this.disabled = true;
		if (viaWindow) {
			state('appState', '', T('Opening the Zotero window'));
			if (!opened || !(await relay.opened())) {
				state('appState', 'problem', opened ? T('Zotero does not respond') : T('The browser blocked the window. Please allow pop-ups for this page.'));
				UI.$('appHelp').hidden = !opened;
				this.disabled = false;
				return;
			}
		}
		// The first time, the browser asks for permission; that may take a while.
		let result = await checkApp(true);
		if (result === 'not-authorized') {
			state('appState', '', T('Please click “Allow” in Zotero'));
			const answer = await Bridge.post('authorize', {}).catch(function () { return {}; });
			if (answer.authorized) result = await checkApp();
			else state('appState', 'problem', answer.denied ? T('Denied in Zotero. You can try again after restarting Zotero.') : T('Access was not allowed'));
		}
		if (result === 'ready') {
			UI.$('useApp').checked = true;
			save({ useApp: true, configured: true });
		}
		this.disabled = false;
	};

	async function checkWeb(key) {
		state('webState', '', T('Checking the key'));
		try {
			const info = await Library.Web.check(key);
			save({ apiKey: key, userID: info.userID, username: info.username });
			state('webState', 'ready', T('Connected as {name}', { name: info.username }));
			UI.$('apiKey').value = '';
			UI.$('apiKey').placeholder = T('Key is saved');
		}
		catch (e) {
			state('webState', 'problem', e instanceof TypeError ? T('zotero.org cannot be reached') : e.message);
		}
	}
	UI.$('webConnect').onclick = function () {
		const key = UI.$('apiKey').value.trim();
		if (key) checkWeb(key);
		else if (settings.apiKey) checkWeb(settings.apiKey);
		else UI.$('apiKey').focus();
	};
	UI.$('apiKey').onkeydown = function (e) { if (e.key === 'Enter') UI.$('webConnect').click(); };

	if (settings.apiKey) {
		UI.$('apiKey').placeholder = T('Key is saved');
		state('webState', 'ready', settings.username ? T('Connected as {name}', { name: settings.username }) : T('Connected'));
	}
	else state('webState', '', T('Not connected'));

	// Do not look for the app without a click: the browser would ask out of the blue.
	if (settings.configured) checkApp();
	else state('appState', '', T('Not connected yet'));

	UI.$('ok').onclick = function () { UI.close(true); };
});
