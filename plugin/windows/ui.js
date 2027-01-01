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

	/**
	 * In the desktop app on Linux, a mouse click takes the focus from the window
	 * for a moment. That closes the list of a select before it is visible (#14),
	 * so the list is part of the page there.
	 */
	function selectLists() {
		let open = null;

		function hide() {
			if (!open) return;
			open.list.remove();
			open.select.removeEventListener('change', mark);
			open = null;
		}

		function mark() {
			Array.from(open.list.children).forEach(function (row, i) { row.setAttribute('aria-selected', String(i === open.select.selectedIndex)); });
			const row = open.list.children[open.select.selectedIndex];
			if (row) row.scrollIntoView({ block: 'nearest' });
		}

		function choose(index) {
			const select = open.select;
			const changed = select.selectedIndex !== index;
			select.selectedIndex = index;
			hide();
			if (!changed) return;
			select.dispatchEvent(new Event('input', { bubbles: true }));
			select.dispatchEvent(new Event('change', { bubbles: true }));
		}

		function show(select) {
			const list = el('div', { class: 'select-list', role: 'listbox' }, Array.from(select.options).map(function (option, i) {
				return el('div', { role: 'option', text: option.text, onclick: function () { choose(i); } });
			}));
			const box = select.getBoundingClientRect();
			const below = window.innerHeight - box.bottom - 8;
			const up = below < 160 && box.top - 8 > below;
			list.style.left = box.left + 'px';
			list.style.width = box.width + 'px';
			list.style.maxHeight = Math.min(260, up ? box.top - 8 : below) + 'px';
			if (up) list.style.bottom = window.innerHeight - box.top + 2 + 'px';
			else list.style.top = box.bottom + 2 + 'px';
			document.body.append(list);
			open = { select: select, list: list };
			select.addEventListener('change', mark);
			mark();
		}

		document.addEventListener('mousedown', function (e) {
			// The focus stays in the select, so that the arrow keys work.
			if (open && open.list.contains(e.target)) { e.preventDefault(); return; }
			const last = open && open.select;
			hide();
			const select = e.target.closest('select');
			if (!select || select.disabled || e.button) return;
			e.preventDefault();
			select.focus();
			if (select !== last) show(select);
		}, true);
		document.addEventListener('keydown', function (e) {
			if (!open || (e.key.indexOf('Arrow') === 0 && !e.altKey)) return;
			if (['Escape', 'Enter', ' ', 'ArrowUp', 'ArrowDown'].indexOf(e.key) >= 0) { e.preventDefault(); e.stopPropagation(); }
			if (e.key.length > 1 || e.key === ' ') hide();
		}, true);
		// Only when the focus really leaves; the select stays active when just the window loses it.
		document.addEventListener('focusout', function () { if (open && document.activeElement !== open.select) hide(); });
		window.addEventListener('blur', function () { setTimeout(function () { if (!document.hasFocus()) hide(); }, 200); });
		document.addEventListener('scroll', function (e) { if (open && e.target !== open.list) hide(); }, true);
		window.addEventListener('resize', hide);
	}
	if (/AscDesktopEditor/.test(navigator.userAgent)) selectLists();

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
