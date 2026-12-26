/* Shared by all windows. */
(function (window) {
	'use strict';
	const plugin = window.Asc.plugin;

	function theme(value) {
		const dark = !!value && /dark|night/i.test(String(value.type || value.name || ''));
		document.documentElement.dataset.theme = dark ? 'dark' : 'light';
		if (value && value['background-normal']) document.documentElement.style.setProperty('--bg', value['background-normal']);
	}

	// This script is loaded in the head, the page follows after it. It stays
	// hidden until it is translated, so that no English text flashes up.
	document.documentElement.style.visibility = 'hidden';
	const translated = Promise.all([I18n.loaded, new Promise(function (resolve) {
		document.addEventListener('DOMContentLoaded', resolve);
	})]).then(function () {
		I18n.page();
		document.documentElement.style.visibility = '';
	});

	/** Registers the window and calls open with the data passed to it. */
	function ready(open) {
		plugin.onThemeChanged = theme;
		plugin.init = function () {
			if (ready.done) return;
			ready.done = true;
			theme(plugin.theme);
			plugin.attachEvent('onData', function (data) {
				if (ready.opened) return;
				ready.opened = true;
				open(data);
			});
			translated.then(function () { plugin.sendToPlugin('onReady', {}); });
		};
		document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !ready.panel) close(null); });
	}

	function close(result) { plugin.sendToPlugin('onResult', result === undefined ? null : result); }

	function el(tag, attributes, children) {
		const node = document.createElement(tag);
		Object.keys(attributes || {}).forEach(function (name) {
			const value = attributes[name];
			if (value === undefined || value === null || value === false) return;
			if (name === 'text') node.textContent = value;
			else if (name.indexOf('on') === 0) node.addEventListener(name.substr(2), value);
			else node.setAttribute(name, value === true ? '' : value);
		});
		(children || []).forEach(function (child) { if (child) node.append(child); });
		return node;
	}

	const PATHS = {
		twist: 'M9 6l6 6-6 6', check: 'M5 12l5 5L20 7', close: 'M18 6L6 18M6 6l12 12',
		folder: 'M5 4h4l3 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2',
		library: 'M5 4h3v16H5zM10 4h3v16h-3zM15.500 5l3-.8L22 19l-3 .8z',
		info: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM12 8h.01M11 12h1v4h1',
		pencil: 'M4 20h4L18.500 9.500a2.800 2.800 0 0 0-4-4L4 16v4M13.500 6.500l4 4',
		document: 'M14 3v5h5M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 13h6M9 17h6',
	};
	function icon(name, size, className) {
		const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
		svg.setAttribute('viewBox', '0 0 24 24');
		svg.setAttribute('width', size || 16);
		svg.setAttribute('height', size || 16);
		svg.setAttribute('aria-hidden', 'true');
		if (className) svg.setAttribute('class', className);
		const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
		path.setAttribute('d', PATHS[name]);
		svg.append(path);
		return svg;
	}

	window.UI = { ready: ready, close: close, el: el, icon: icon, $: function (id) { return document.getElementById(id); } };
})(window);
