/*
 * Euro-Office Bridge for Zotero
 * License: AGPL-3.0-or-later
 *
 * Zotero rejects requests from web pages to its local server. This extension
 * opens a narrow door of its own under /eurooffice/: only addresses that were
 * explicitly allowed in Zotero get through. Citation commands then use the same
 * Zotero interface as Google Docs.
 */
/* global Zotero, Services */

const PREFIX = '/eurooffice/';
const PREF_ORIGINS = 'extensions.zotero.eurooffice.origins';
const FILE_ORIGIN = 'file://';
const FILE_SESSION_PREFIX = 'file-session:';
const FILE_SESSION_IDLE_MS = 60 * 60 * 1000;
const COMMANDS = ['addEditCitation', 'addEditBibliography', 'setDocPrefs', 'refresh', 'removeCodes', 'addNote'];

/** Zotero shows this in its own language; everything but German is English. */
function text(en, de) {
	return /^de/.test(Zotero.locale || '') ? de : en;
}

let bridgeVersion = '0';
let registered = [];
let promptOpen = false;
const deniedOrigins = new Set();
const fileSessions = new Map();
let runningSession = '';

function getOrigins() {
	try {
		let list = JSON.parse(Services.prefs.getStringPref(PREF_ORIGINS, '[]'));
		return Array.isArray(list) ? list : [];
	}
	catch (e) {
		return [];
	}
}

function allowOrigin(origin) {
	let list = getOrigins();
	if (!list.includes(origin)) list.push(origin);
	Services.prefs.setStringPref(PREF_ORIGINS, JSON.stringify(list));
}

function isFileSession(origin) {
	return origin.startsWith(FILE_SESSION_PREFIX);
}

function isAuthorized(origin) {
	if (!isFileSession(origin)) return getOrigins().includes(origin);

	const now = Date.now();
	// The citation window may stay open longer than a session lasts.
	const running = origin === runningSession && Zotero.HTTPIntegrationClient.inProgress;
	if (!running && !(fileSessions.get(origin) > now)) {
		fileSessions.delete(origin);
		return false;
	}
	fileSessions.set(origin, now + FILE_SESSION_IDLE_MS);
	return true;
}

function validOrigin(origin) {
	return typeof origin == 'string' && /^https?:\/\/[^\/\s"'<>]+$/.test(origin);
}

/**
 * Safari does not let web pages connect directly. There, the window
 * /eurooffice/window passes requests on. It comes from this server and states
 * the address of the page it speaks for. That statement only counts from there:
 * other pages can neither forge their own origin nor send the header.
 */
function originOf(request) {
	let origin = request.headers.origin;
	let own = 'http://127.0.0.1:' + (Zotero.Prefs.get('httpServer.port') || 23119);
	return origin === own ? request.headers['x-euro-office-origin'] : origin;
}

function reply(origin, code, data) {
	return [
		code,
		{
			'Content-Type': 'application/json; charset=utf-8',
			'Access-Control-Allow-Origin': isFileSession(origin) ? FILE_ORIGIN : origin,
			Vary: 'Origin',
			'Cache-Control': 'no-store',
		},
		JSON.stringify(data),
	];
}

/**
 * Registers an endpoint. Requests are "simple" POST requests with text/plain
 * because Zotero answers preflight requests (OPTIONS) without a CORS header.
 */
function endpoint(name, handler, { open = false } = {}) {
	let path = PREFIX + name;
	let Endpoint = function () {};
	Endpoint.prototype = {
		supportedMethods: ['POST'],
		supportedDataTypes: ['text/plain'],
		allowRequestsFromUnsafeWebContent: true,
		init: async function (request) {
			let origin = originOf(request);
			const fromLocalFile = request.headers.origin === FILE_ORIGIN;
			if (!fromLocalFile && !validOrigin(origin)) return 403;
			if (!fromLocalFile && !open && !isAuthorized(origin)) {
				return reply(origin, 403, { error: 'not-authorized' });
			}
			let data = {};
			try {
				data = request.data ? JSON.parse(request.data) : {};
			}
			catch (e) {
				return reply(origin, 400, { error: 'bad-request' });
			}
			if (fromLocalFile) {
				const token = data && data.desktopSession;
				if (typeof token !== 'string' || !/^[a-f0-9]{32}$/.test(token)) {
					return reply(FILE_ORIGIN, 403, { error: 'not-authorized' });
				}
				// The file origin is shared. Only the editor session receives a grant.
				origin = FILE_SESSION_PREFIX + token;
				if (!open && !isAuthorized(origin)) {
					return reply(origin, 403, { error: 'not-authorized' });
				}
			}
			try {
				let result = await handler(data, origin);
				if (Array.isArray(result) && result.raw) return result;
				return reply(origin, 200, result === undefined ? null : result);
			}
			catch (e) {
				Zotero.logError(e);
				return reply(origin, 500, { error: 'failed', message: String(e && e.message || e) });
			}
		},
	};
	Zotero.Server.Endpoints[path] = Endpoint;
	registered.push(path);
}

/* ---------- Relay window for Safari ---------- */

const WINDOW_PAGE = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Zotero and Euro-Office</title>
<meta name="viewport" content="width=device-width">
<style>
:root { color-scheme: light dark; }
body { font: 14px/1.5 system-ui, sans-serif; margin: 0; padding: 22px 24px; background: Canvas; color: CanvasText; }
h1 { font-size: 16px; margin: 0 0 8px; }
p { margin: 0 0 8px; }
</style></head><body>
<h1 id="title" role="status">Connecting</h1>
<p id="text">One moment.</p>
<script>
'use strict';
// The language of the editor comes with the first message.
let german = /^de/.test(navigator.language);
let page = null, last = null;
const paths = ['ping', 'authorize', 'exec', 'respond', 'cancel', 'libraries', 'collections', 'items', 'csl'];
function show(title, text) {
	document.getElementById('title').textContent = title;
	document.getElementById('text').textContent = text;
}
function send(path, data, origin, keepalive) {
	return fetch('/eurooffice/' + path, {
		method: 'POST', body: JSON.stringify(data || {}), keepalive: !!keepalive,
		headers: { 'Content-Type': 'text/plain', 'X-Euro-Office-Origin': origin },
	});
}
addEventListener('message', async function (event) {
	const message = event.data;
	if (!opener || event.source !== opener || !message || message.type !== 'euro-office') return;
	if (page && event.origin !== page) return;
	if (!page) {
		page = event.origin;
		if (message.language) german = message.language === 'de';
		if (german) show('Zotero ist verbunden', 'Lass dieses Fenster offen, solange du zitierst. Du kannst es verkleinern oder beiseiteschieben.');
		else show('Zotero is connected', 'Keep this window open while you are citing. You can make it smaller or move it aside.');
	}
	if (message.path === 'close') { close(); return; }
	if (!paths.includes(message.path)) return;
	if (message.path === 'exec') last = message.data && message.data.transaction;
	const answer = { type: 'euro-office', id: message.id, status: 0, body: '' };
	try {
		const response = await send(message.path, message.data, page);
		answer.status = response.status;
		answer.body = await response.text();
	}
	catch (e) { /* Zotero was closed */ }
	if (opener) opener.postMessage(answer, page);
});
// If the window is closed while citing, Zotero must not get stuck.
addEventListener('pagehide', function () {
	if (last) send('cancel', { transaction: last }, page, true).catch(function () {});
});
setInterval(function () {
	if (!opener || opener.closed) {
		if (page) close();
		else if (german) show('Dieses Fenster gehört zu Euro-Office', 'Bitte öffne es dort unter „Verbindung“.');
		else show('This window belongs to Euro-Office', 'Please open it there under “Connection”.');
	}
	else if (!page) opener.postMessage({ type: 'euro-office', ready: true }, '*');
}, 400);
</script></body></html>`;

function windowEndpoint() {
	let path = PREFIX + 'window';
	let Endpoint = function () {};
	Endpoint.prototype = {
		supportedMethods: ['GET'],
		allowRequestsFromUnsafeWebContent: true,
		// The single parameter tells Zotero that the response is returned.
		init: async function (_request) {
			return [200, {
				'Content-Type': 'text/html; charset=utf-8',
				'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
				'X-Frame-Options': 'DENY',
				'Cache-Control': 'no-store',
			}, WINDOW_PAGE];
		},
	};
	Zotero.Server.Endpoints[path] = Endpoint;
	registered.push(path);
}

/* ---------- Connection ---------- */

async function ping(data, origin) {
	return {
		zotero: Zotero.version,
		bridge: bridgeVersion,
		authorized: isAuthorized(origin),
	};
}

async function authorize(data, origin) {
	if (isAuthorized(origin)) return { authorized: true };
	const localFile = isFileSession(origin);
	const denialKey = localFile ? FILE_ORIGIN : origin;
	// A page must not pester the user with questions: only one prompt at a time,
	// and after a no there is silence until Zotero is restarted.
	if (promptOpen || deniedOrigins.has(denialKey)) {
		return { authorized: false, denied: deniedOrigins.has(denialKey) };
	}
	promptOpen = true;
	try {
		await new Promise(resolve => Zotero.getMainWindow().setTimeout(resolve, 50));
		let ps = Services.prompt;
		let win = Zotero.getMainWindow();
		win.focus();
		const message = localFile ? text(
			'A local editor is requesting access to your Zotero library for this session. '
				+ 'Allow this only if you just clicked “Connect” in Euro-Office Desktop.',
			'Ein lokaler Editor möchte für diese Sitzung auf deine Zotero-Bibliothek zugreifen. '
				+ 'Erlaube das nur, wenn du gerade in Euro-Office Desktop auf „Verbinden“ geklickt hast.'
		) : origin + '\n\n' + text(
			'wants to access your Zotero library to insert citations.\n\n'
				+ 'Only allow this if you have just clicked “Connect” in Euro-Office yourself '
				+ 'and this is the address of your Euro-Office server.',
			'möchte auf deine Zotero-Bibliothek zugreifen, um Zitate einzufügen.\n\n'
				+ 'Erlaube das nur, wenn du gerade selbst in Euro-Office auf „Verbinden“ geklickt hast '
				+ 'und die Adresse die deines Euro-Office-Servers ist.'
		);
		let pressed = ps.confirmEx(
			win,
			text('Connect Euro-Office to Zotero?', 'Euro-Office mit Zotero verbinden?'),
			message,
			ps.BUTTON_POS_0 * ps.BUTTON_TITLE_IS_STRING
				+ ps.BUTTON_POS_1 * ps.BUTTON_TITLE_IS_STRING
				+ ps.BUTTON_POS_1_DEFAULT,
			text('Allow', 'Erlauben'), text('Deny', 'Ablehnen'), null, null, {}
		);
		if (pressed === 0) {
			if (localFile) {
				const now = Date.now();
				for (const [session, expires] of fileSessions) {
					if (expires <= now) fileSessions.delete(session);
				}
				fileSessions.set(origin, now + FILE_SESSION_IDLE_MS);
			}
			else allowOrigin(origin);
			return { authorized: true };
		}
		deniedOrigins.add(denialKey);
		return { authorized: false, denied: true };
	}
	finally {
		promptOpen = false;
	}
}

/* ---------- Citation commands (same as the Word plugin) ---------- */

/** Turns Zotero's callback (code, type, text) into a response with a CORS header. */
function nextCommand(origin, start) {
	return new Promise((resolve, reject) => {
		let sendResponse = (code, type, body) => {
			let result;
			if (code === 200) {
				result = [200, reply(origin, 200, null)[1], body];
			}
			else {
				result = reply(origin, code, { error: 'busy', message: String(body || '') });
			}
			result.raw = true;
			resolve(result);
		};
		try {
			start(sendResponse);
		}
		catch (e) {
			reject(e);
		}
	});
}

let transaction = null;

async function exec(data, origin) {
	if (!COMMANDS.includes(data.command)) throw new Error('Unknown command');
	let client = Zotero.HTTPIntegrationClient;
	transaction = String(data.transaction || '');
	if (!client.inProgress) runningSession = origin;
	return nextCommand(origin, (sendResponse) => {
		new Zotero.Server.Endpoints['/connector/document/execCommand']()
			.init({ command: data.command, docId: String(data.docId) }, sendResponse);
		// If a command is already running, Zotero answers with 503 right away.
		void client;
	});
}

async function respond(data, origin) {
	return nextCommand(origin, (sendResponse) => {
		new Zotero.Server.Endpoints['/connector/document/respond']()
			.init(data.payload === undefined ? null : data.payload, sendResponse);
	});
}

/**
 * Cancels a command that got stuck, for example because the browser tab was
 * closed while citing. Otherwise Zotero would stay blocked until restarted.
 */
async function cancel(data) {
	let client = Zotero.HTTPIntegrationClient;
	if (!client.inProgress) return { cancelled: false };
	if (data.transaction && transaction && data.transaction !== transaction) return { cancelled: false };
	let window = Zotero.Integration.currentWindow;
	if (window && !window.closed) window.close();
	client.sendResponse = () => {};
	client.inProgress = false;
	// Reject everything Zotero still wants from the document right away.
	for (let i = 0; i < 20 && Zotero.Integration.currentDoc; i++) {
		if (client.deferredResponse) {
			client.deferredResponse.reject(new Zotero.Exception.UserCancelled('document closed'));
		}
		await new Promise(resolve => Zotero.getMainWindow().setTimeout(resolve, 50));
	}
	client.inProgress = false;
	return { cancelled: true };
}

/* ---------- Reading the library ---------- */

function libraryIDFrom(id) {
	if (id === 'user') return Zotero.Libraries.userLibraryID;
	let match = /^group:(\d+)$/.exec(String(id));
	let libraryID = match && Zotero.Groups.getLibraryIDFromGroupID(parseInt(match[1]));
	if (!libraryID) throw new Error(text('Library not found', 'Bibliothek nicht gefunden'));
	return libraryID;
}

async function libraries() {
	let result = [{ id: 'user', name: Zotero.Libraries.userLibrary.name }];
	for (let group of Zotero.Groups.getAll()) {
		result.push({ id: 'group:' + group.id, name: group.name });
	}
	return result;
}

async function collections(data) {
	let libraryID = libraryIDFrom(data.library);
	return Zotero.Collections.getByLibrary(libraryID, true)
		.filter(c => !c.deleted)
		.map(c => ({ key: c.key, name: c.name, parent: c.parentKey || null }));
}

function lightItem(item) {
	return {
		uri: Zotero.URI.getItemURI(item),
		title: item.getDisplayTitle(),
		creator: item.getField('firstCreator'),
		year: (item.getField('date', true, true) || '').substr(0, 4).replace('0000', ''),
		type: Zotero.ItemTypes.getName(item.itemTypeID),
		publication: item.getField('publicationTitle', false, true) || item.getField('publisher', false, true) || '',
		added: item.dateAdded,
	};
}

async function items(data) {
	let search = new Zotero.Search();
	search.libraryID = libraryIDFrom(data.library);
	search.addCondition('noChildren', 'true');
	search.addCondition('itemType', 'isNot', 'attachment');
	search.addCondition('itemType', 'isNot', 'note');
	if (data.collection === 'unfiled') search.addCondition('unfiled', 'true');
	else if (data.collection) {
		search.addCondition('collection', 'is', String(data.collection));
		if (data.recursive) search.addCondition('recursive', 'true');
	}
	if (data.query) search.addCondition('quicksearch-titleCreatorYear', 'contains', String(data.query));
	let found = await Zotero.Items.getAsync(await search.search());
	await Zotero.Items.loadDataTypes(found);
	return found.filter(i => i.isRegularItem() && !i.deleted).map(lightItem);
}

async function csl(data) {
	let result = {};
	for (let uri of (data.uris || []).slice(0, 2000)) {
		let item = await Zotero.URI.getURIItem(String(uri));
		if (!item || !item.isRegularItem()) continue;
		await item.loadAllData();
		result[uri] = Zotero.Utilities.Item.itemToCSLJSON(item);
	}
	return result;
}

/* ---------- Life cycle ---------- */

function install() {}

async function startup({ version }) {
	bridgeVersion = version;
	await Zotero.initializationPromise;
	windowEndpoint();
	endpoint('ping', ping, { open: true });
	endpoint('authorize', authorize, { open: true });
	endpoint('exec', exec);
	endpoint('respond', respond);
	endpoint('cancel', cancel);
	endpoint('libraries', libraries);
	endpoint('collections', collections);
	endpoint('items', items);
	endpoint('csl', csl);
	Zotero.debug('Euro-Office Bridge ' + version + ' ready');
}

function shutdown() {
	for (let path of registered) delete Zotero.Server.Endpoints[path];
	registered = [];
	fileSessions.clear();
}

function uninstall() {}
