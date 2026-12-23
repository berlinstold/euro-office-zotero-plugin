/* Turns the HTML from Zotero/citeproc into simple pieces of text with markup. */
(function (window) {
	'use strict';

	const TAGS = { I: 'i', EM: 'i', B: 'b', STRONG: 'b', U: 'u', SUP: 'sup', SUB: 'sub', SC: 'sc' };

	function marksOf(node, marks) {
		const next = Object.assign({}, marks);
		const tag = node.tagName;
		if (TAGS[tag]) next[TAGS[tag]] = true;
		if (tag === 'SUP') delete next.sub;
		if (tag === 'SUB') delete next.sup;
		const style = (node.getAttribute('style') || '').toLowerCase().replace(/\s+/g, '');
		if (style.includes('font-style:italic')) next.i = true;
		if (style.includes('font-style:normal')) delete next.i;
		if (style.includes('font-weight:bold')) next.b = true;
		if (style.includes('font-weight:normal')) delete next.b;
		if (style.includes('font-variant:small-caps')) next.sc = true;
		if (style.includes('font-variant:normal')) delete next.sc;
		if (style.includes('text-decoration:underline')) next.u = true;
		if (style.includes('text-decoration:none')) delete next.u;
		if (style.includes('vertical-align:super')) next.sup = true;
		if (style.includes('vertical-align:sub')) next.sub = true;
		return next;
	}

	function push(runs, text, marks) {
		if (!text) return;
		const last = runs[runs.length - 1];
		const key = Object.keys(marks).sort().join();
		if (last && last.key === key) last.text += text;
		else runs.push({ text: text, key: key, marks: Object.assign({}, marks) });
	}

	function walk(node, runs, marks) {
		node.childNodes.forEach(function (child) {
			if (child.nodeType === 3) {
				// Line breaks in the source are just white space; non-breaking spaces stay.
				push(runs, child.nodeValue.replace(/[ \t\r\n]+/g, ' '), marks);
				return;
			}
			if (child.nodeType !== 1) return;
			if (child.tagName === 'BR') return push(runs, '\n', marks);
			const block = /csl-(block|indent)/.test(child.className || '');
			if (block && runs.length) push(runs, '\n', {});
			walk(child, runs, marksOf(child, marks));
			if (/csl-left-margin/.test(child.className || '')) {
				trimEnd(runs);
				push(runs, '\t', {});
			}
		});
	}

	function trimStart(runs) {
		while (runs.length) {
			runs[0].text = runs[0].text.replace(/^[ \n]+/, '');
			if (runs[0].text) break;
			runs.shift();
		}
	}

	function trimEnd(runs) {
		while (runs.length) {
			const last = runs[runs.length - 1];
			last.text = last.text.replace(/[ \n]+$/, '');
			if (last.text) break;
			runs.pop();
		}
	}

	function clean(runs) {
		return runs.map(function (run) {
			return { text: run.text, marks: Object.keys(run.marks) };
		});
	}

	function parse(html) {
		return new DOMParser().parseFromString('<body>' + html + '</body>', 'text/html').body;
	}

	/** A citation in the text: [{text, marks}] */
	function inline(html) {
		const runs = [];
		walk(parse(html), runs, {});
		return clean(runs);
	}

	/** A bibliography: one entry per paragraph. */
	function entries(html) {
		const body = parse(html);
		let nodes = Array.from(body.querySelectorAll('.csl-entry'));
		if (!nodes.length) nodes = [body];
		return nodes.map(function (node) {
			const runs = [];
			walk(node, runs, {});
			trimStart(runs);
			trimEnd(runs);
			// A space after the tab would shift the indent.
			runs.forEach(function (run, i) {
				if (i && /\t$/.test(runs[i - 1].text)) run.text = run.text.replace(/^ +/, '');
			});
			return clean(runs.filter(function (run) { return run.text; }));
		}).filter(function (runs) { return runs.length; });
	}

	function plain(runs) {
		return runs.map(function (run) { return run.text; }).join('');
	}

	window.RichText = { inline: inline, entries: entries, plain: plain };
})(window);
