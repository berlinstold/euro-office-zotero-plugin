/* Settings per browser (not stored in the document). */
(function (window) {
	'use strict';
	const KEY = 'euro-office-zotero';
	const DEFAULTS = {
		configured: false,
		useApp: true,          // use the desktop app if it is running
		dialog: 'editor',      // 'zotero' = window of the app, 'editor' = window in the browser
		apiKey: '', userID: '', username: '',
	};

	function read() {
		let stored = {};
		try { stored = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { /* blocked */ }
		const result = Object.assign({}, DEFAULTS, stored);
		if (!result.apiKey) {
			// Keep using the access set up in the previous OnlyOffice plugin.
			try {
				const key = localStorage.getItem('zoteroApiKey');
				const user = localStorage.getItem('zoteroUserId');
				if (key && user) { result.apiKey = key; result.userID = user; }
			} catch (e) { /* blocked */ }
		}
		return result;
	}

	function write(changes) {
		const next = Object.assign(read(), changes);
		try { localStorage.setItem(KEY, JSON.stringify(next)); } catch (e) { return false; }
		return true;
	}

	/** Documents whose note about lost citations should not appear again. */
	function isHidden(id) { return (read().hidden || []).indexOf(id) >= 0; }
	function hide(id) { return write({ hidden: (read().hidden || []).concat(id).slice(-200) }); }

	window.Settings = { read: read, write: write, isHidden: isHidden, hide: hide };
})(window);
