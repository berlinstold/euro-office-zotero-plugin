/* Connection to the Zotero app on this computer (through the "Euro-Office Bridge" extension). */
(function (window) {
	'use strict';

	const BASE = 'http://127.0.0.1:23119/eurooffice/';
	const isDesktop = location.protocol === 'file:';
	const desktopSession = isDesktop
		? Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
		: '';

	class BridgeError extends Error {
		constructor(reason, message) {
			super(message || reason);
			this.reason = reason; // 'offline' | 'not-authorized' | 'busy' | 'failed'
		}
	}

	/* ---------- Relay window ---------- */

	/*
	 * Safari forbids encrypted pages any access to the local computer, and Chromium
	 * does so if the page around the editor does not pass the permission on. A separate
	 * window served by Zotero itself is allowed to, so it passes the requests on.
	 * Browsers only open windows on a click, which is why relay.open() has to be
	 * called directly from a click.
	 */
	const ORIGIN = 'http://127.0.0.1:23119';
	const relay = {
		win: null, ready: false, count: 0, waiting: new Map(),

		alive: function () { return !!relay.win && !relay.win.closed && relay.ready; },

		open: function () {
			if (relay.alive()) return true;
			relay.ready = false;
			relay.win = window.open(BASE + 'window', 'euro-office-zotero', 'popup,width=400,height=190');
			return !!relay.win;
		},

		/** Waits for the window; if it does not report back, it is closed. */
		opened: async function (timeout) {
			const end = Date.now() + (timeout || 8000);
			while (relay.win && !relay.win.closed && !relay.ready && Date.now() < end) {
				await new Promise(function (resolve) { setTimeout(resolve, 100); });
			}
			if (relay.alive()) return true;
			relay.close();
			return false;
		},

		close: function () {
			if (!relay.win) return;
			try {
				if (relay.ready) relay.win.postMessage({ type: 'euro-office', path: 'close' }, ORIGIN);
				else relay.win.close();
			} catch (e) { /* already closed */ }
			relay.win = null;
			relay.ready = false;
		},

		post: function (path, data, timeout) {
			return new Promise(function (resolve, reject) {
				const id = ++relay.count;
				const start = Date.now();
				const finish = function (answer) {
					clearInterval(watch);
					relay.waiting.delete(id);
					if (answer && answer.status) resolve(answer);
					else reject(new BridgeError('offline'));
				};
				const watch = setInterval(function () {
					if (!relay.alive() || (timeout && Date.now() - start > timeout)) finish(null);
				}, 250);
				relay.waiting.set(id, finish);
				relay.win.postMessage({ type: 'euro-office', id: id, path: path, data: data || {} }, ORIGIN);
			});
		},
	};
	window.addEventListener('message', function (event) {
		if (event.origin !== ORIGIN || !relay.win || event.source !== relay.win) return;
		const message = event.data;
		if (!message || message.type !== 'euro-office') return;
		if (message.ready && !relay.ready) {
			relay.ready = true;
			relay.win.postMessage({ type: 'euro-office', path: 'hello', language: I18n.language }, ORIGIN);
		}
		const finish = relay.waiting.get(message.id);
		if (finish) finish(message);
	});

	/**
	 * The window belongs to the plugin page that stays loaded. Dialogs share
	 * that page's connection.
	 */
	function sharedBridge() {
		if (window.isZoteroMain) return window.Bridge;
		try {
			for (let i = 0; i < window.parent.frames.length; i++) {
				try {
					const frame = window.parent.frames[i];
					if (frame.isZoteroMain) return frame.Bridge;
				} catch (e) { /* foreign page */ }
			}
		} catch (e) { /* no access */ }
		return window.Bridge;
	}

	function shared() { return sharedBridge().relay; }

	/** Safari on the Mac; on iPhone and iPad there is no Zotero app with a server. */
	function isSafari() {
		return location.protocol === 'https:' && /^Apple/.test(navigator.vendor || '') && !(navigator.maxTouchPoints > 1);
	}

	/**
	 * Chromium only asks the user if the page that embeds the editor allows it
	 * (allow="loopback-network"). Up to version 144 the permission had another name.
	 */
	function isBlocked() {
		const policy = document.permissionsPolicy || document.featurePolicy;
		if (!policy || !policy.features) return false;
		const known = policy.features();
		const name = ['loopback-network', 'local-network-access'].filter(function (n) { return known.indexOf(n) >= 0; })[0];
		return !!name && !policy.allowsFeature(name);
	}

	function needsWindow() { return !isDesktop && (isSafari() || isBlocked()); }

	/* ---------- Requests ---------- */

	function requestBody(data) {
		return JSON.stringify(isDesktop ? { ...data, desktopSession } : data || {});
	}

	async function request(path, data, timeout) {
		if (!isDesktop && shared().alive()) return shared().post(path, data, timeout);
		const controller = new AbortController();
		const timer = timeout && setTimeout(function () { controller.abort(); }, timeout);
		try {
			// text/plain keeps the browser from sending a preflight request, which
			// Zotero answers without the necessary permission.
			const response = await fetch(BASE + path, {
				method: 'POST',
				headers: { 'Content-Type': 'text/plain' },
				body: requestBody(data),
				signal: controller.signal,
				credentials: 'omit',
			});
			return { status: response.status, body: await response.text() };
		}
		catch (e) {
			throw new BridgeError('offline');
		}
		finally {
			clearTimeout(timer);
		}
	}

	async function post(path, data, timeout) {
		// Desktop dialogs use the session held by the editor's background plugin.
		const owner = isDesktop ? sharedBridge() : window.Bridge;
		if (owner !== window.Bridge) return owner.post(path, data, timeout);
		const response = await request(path, data, timeout);
		let result = null;
		try { result = JSON.parse(response.body); } catch (e) { /* empty */ }
		if (response.status >= 200 && response.status < 300) return result;
		if (response.status === 403) throw new BridgeError('not-authorized');
		if (response.status === 503) throw new BridgeError('busy');
		throw new BridgeError('failed', result && result.message);
	}

	/** @returns {Promise<{state: 'ready'|'not-authorized'|'offline'|'window', zotero?: string}>} */
	async function status(timeout) {
		try {
			const info = await post('ping', {}, timeout || 3000);
			return { state: info.authorized ? 'ready' : 'not-authorized', zotero: info.zotero };
		}
		catch (e) {
			return { state: needsWindow() && !shared().alive() ? 'window' : 'offline' };
		}
	}

	function abandon(transaction) {
		// When the tab is closed; has to work without an answer. The relay
		// window cancels by itself when it closes.
		if (relay.alive()) return;
		try {
			navigator.sendBeacon(BASE + 'cancel', new Blob([requestBody({ transaction: transaction })], { type: 'text/plain' }));
		} catch (e) { /* does not matter */ }
	}

	window.Bridge = { post: post, status: status, abandon: abandon, BridgeError: BridgeError,
		relay: relay, shared: shared, needsWindow: needsWindow };
})(window);
