/* Recover LibreOffice Zotero ReferenceMarks before Desktop flattens them.
 * Conversion and field insertion happen in a separate copy of the saved ODT. */
(function (window) {
	'use strict';

	const TEXT = 'urn:oasis:names:tc:opendocument:xmlns:text:1.0';
	const OFFICE = 'urn:oasis:names:tc:opendocument:xmlns:office:1.0';
	const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
	const DOCX = 65; // Asc.c_oAscFileType.DOCX
	const MAX_BYTES = 128 * 1024 * 1024;

	function elements(parent, ns, name) {
		return Array.from(parent.getElementsByTagNameNS(ns, name));
	}

	function unpack(bytes, onlyContent) {
		let size = 0;
		return fflate.unzipSync(bytes, { filter: function (entry) {
			if (onlyContent && entry.name !== 'content.xml') return false;
			size += entry.originalSize;
			if (size > MAX_BYTES) throw new Error(T('This document is too large to import.'));
			return true;
		} });
	}

	function xml(value) {
		if (/<!DOCTYPE/i.test(value)) throw new Error(T('Cannot read this document.'));
		const doc = new DOMParser().parseFromString(value, 'application/xml');
		if (doc.querySelector('parsererror')) throw new Error(T('Cannot read this document.'));
		return doc;
	}

	function key(text) { return text.replace(/[\s\u00ad\u200b]/g, ''); }

	function mismatch() {
		throw new Error(T('Some citation positions could not be verified. No copy was created.'));
	}

	// Map paragraph text to all occurrences, including paragraphs without citations.
	// Repeated text is safe only when the occurrence counts and order agree.
	function paragraphs(nodes, read) {
		const index = new Map();
		for (const node of nodes) {
			const text = key(read(node));
			if (!index.has(text)) index.set(text, []);
			index.get(text).push(node);
		}
		return index;
	}

	function parseData(code) {
		try {
			const data = JSON.parse(code.slice(code.indexOf('{'), code.lastIndexOf('}') + 1));
			if (data && typeof data === 'object' && !Array.isArray(data)) return data;
		}
		catch (e) { /* report an unreadable marker below */ }
		throw new Error(T('Cannot read this document.'));
	}

	function readMarks(paragraph) {
		const marks = [];
		let start = null;
		let offset = 0;
		const walker = paragraph.ownerDocument.createTreeWalker(paragraph, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
		while (walker.nextNode()) {
			const node = walker.currentNode;
			if (node.nodeType === Node.TEXT_NODE) {
				offset += key(node.data).length;
				continue;
			}
			if (node.namespaceURI !== TEXT) continue;
			const name = node.getAttributeNS(TEXT, 'name') || '';
			if (!name.startsWith('ZOTERO_ITEM ')) continue;
			if (node.localName === 'reference-mark-start') {
				if (start) mismatch();
				start = { name: name, offset: offset };
			}
			if (node.localName === 'reference-mark-end') {
				if (!start || start.name !== name || start.offset === offset) mismatch();
				const code = name.slice(0, name.lastIndexOf('}') + 1);
				const data = parseData(code);
				if (!code.startsWith('ZOTERO_ITEM CSL_CITATION ') || !Array.isArray(data.citationItems) || !data.citationItems.length) mismatch();
				marks.push({ start: start.offset, end: offset, code: code });
				start = null;
			}
		}
		if (start) mismatch();
		return marks;
	}

	// Keep only the count between the scan and the user's decision.
	// Parse citation payloads and run the converter only on explicit approval.
	async function readOdt(path) {
		const bytes = await new Promise(resolve => window.AscDesktopEditor.loadLocalFile(path, resolve));
		if (!bytes || !bytes.length) return null;
		if (bytes.length > MAX_BYTES) throw new Error(T('This document is too large to import.'));
		const content = unpack(bytes, true)['content.xml'];
		if (!content) return null;
		const value = fflate.strFromU8(content);
		if (!value.includes('ZOTERO_ITEM ')) return null;
		const body = elements(xml(value), OFFICE, 'text')[0];
		if (!body) return null;
		const starts = elements(body, TEXT, 'reference-mark-start').filter(function (mark) {
			return (mark.getAttributeNS(TEXT, 'name') || '').startsWith('ZOTERO_ITEM ');
		});
		return starts.length ? { body: body, count: starts.length } : null;
	}

	function sourceData(body, count) {
		const nodes = elements(body, TEXT, '*').filter(node => node.localName === 'p' || node.localName === 'h');
		const groups = paragraphs(nodes, node => node.textContent);
		const fields = [];
		for (const node of nodes) {
			for (const mark of readMarks(node)) fields.push({ node: node, mark: mark });
		}
		if (fields.length !== count) mismatch();
		const sections = elements(body, TEXT, 'section').filter(node => (node.getAttributeNS(TEXT, 'name') || '').startsWith('ZOTERO_BIBL '));
		if (sections.length > 1) mismatch();
		return { groups: groups, fields: fields, bibliography: sections[0] };
	}

	function run(doc, type, code) {
		const result = doc.createElementNS(WORD, 'w:r');
		const child = doc.createElementNS(WORD, code ? 'w:instrText' : 'w:fldChar');
		if (code) {
			child.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
			child.textContent = ' ADDIN ' + code + ' ';
		}
		else child.setAttributeNS(WORD, 'w:fldCharType', type);
		result.append(child);
		return result;
	}

	function wrap(first, last, code) {
		const doc = first.ownerDocument;
		first.before(run(doc, 'begin'), run(doc, 'code', code), run(doc, 'separate'));
		last.after(run(doc, 'end'));
	}

	// A conversion may merge a citation with adjacent prose or split it across
	// styled runs. Split only plain text runs and keep their original properties.
	function boundary(paragraph, offset, end) {
		for (const text of elements(paragraph, WORD, 't')) {
			const value = text.textContent;
			const length = key(value).length;
			if (offset >= length) {
				offset -= length;
				continue;
			}
			const parent = text.parentNode;
			if (parent.localName !== 'r' || parent.parentNode !== paragraph) mismatch();
			let pos = 0;
			for (; pos < value.length; pos++) {
				if (!key(value[pos])) continue;
				if (offset === 0) break;
				offset--;
			}
			if (end) pos++;
			const props = parent.firstElementChild.localName === 'rPr' ? parent.firstElementChild : null;
			if (pos === 0 && text.previousElementSibling === props) return parent;
			if (pos === value.length && !text.nextElementSibling) return parent;

			const right = parent.cloneNode(false);
			if (props) right.append(props.cloneNode(true));
			let next = text.nextSibling;
			if (pos === 0) right.append(text);
			else if (pos < value.length) {
				const tail = text.cloneNode(false);
				tail.textContent = value.slice(pos);
				text.textContent = value.slice(0, pos);
				for (const piece of [text, tail]) piece.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
				right.append(tail);
			}
			while (next) {
				const sibling = next.nextSibling;
				right.append(next);
				next = sibling;
			}
			parent.after(right);
			return end ? parent : right;
		}
		mismatch();
	}

	function restore(source, bytes) {
		const parts = unpack(bytes);
		const doc = xml(fflate.strFromU8(parts['word/document.xml']));
		if (elements(doc, WORD, 'instrText').some(node => /ZOTERO_/.test(node.textContent))) mismatch();
		const nodes = elements(doc, WORD, 'p');
		const groups = paragraphs(nodes, p => elements(p, WORD, 't').map(t => t.textContent).join(''));
		function match(node) {
			const text = key(node.textContent);
			const from = source.groups.get(text);
			const to = groups.get(text);
			if (!text || !from || !to || from.length !== to.length || !from.includes(node)) mismatch();
			return to[from.indexOf(node)];
		}
		let previous = null;
		for (const field of source.fields) {
			const p = match(field.node);
			if (previous && previous !== p && !(previous.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING)) mismatch();
			previous = p;
			const mark = field.mark;
			const first = boundary(p, mark.start, false);
			const last = boundary(p, mark.end - 1, true);
			wrap(first, last, mark.code);
		}
		if (source.bibliography) {
			const section = source.bibliography;
			const entries = elements(section, TEXT, 'p').map(match);
			if (!entries.length || entries.some((p, i) => i && p.previousElementSibling !== entries[i - 1])) mismatch();
			const first = elements(entries[0], WORD, 'r')[0];
			const last = entries[entries.length - 1].lastElementChild;
			if (!first || first.parentNode !== entries[0] || !last || last.localName !== 'r') mismatch();
			const code = section.getAttributeNS(TEXT, 'name').replace(/ RND\w+$/, '');
			parseData(code);
			wrap(first, last, code);
		}
		const serializer = new XMLSerializer();
		parts['word/document.xml'] = fflate.strToU8(serializer.serializeToString(doc));
		if (parts['docProps/custom.xml']) {
			const props = xml(fflate.strFromU8(parts['docProps/custom.xml']));
			const prefs = Array.from(props.documentElement.children).filter(p => /^ZOTERO_PREF_\d+$/.test(p.getAttribute('name')));
			const number = p => Number(p.getAttribute('name').split('_').pop());
			prefs.sort((a, b) => number(a) - number(b));
			const value = prefs.map(p => p.textContent).join('').replace(/ReferenceMark/g, 'Field');
			prefs.forEach(function (p, i) {
				const part = value.slice(i * 255, (i + 1) * 255);
				if (part) p.firstElementChild.textContent = part;
				else p.remove();
			});
			parts['docProps/custom.xml'] = fflate.strToU8(serializer.serializeToString(props));
		}
		return fflate.zipSync(parts, { level: 6 });
	}

	function currentPath() {
		if (location.protocol !== 'file:' || !window.AscDesktopEditor) return '';
		try {
			const path = window.parent.AscDesktopEditor.LocalFileGetSourcePath();
			return /\.odt$/i.test(path) && /^(\/|[a-z]:[\\/])/i.test(path) ? path : '';
		}
		catch (e) { return ''; }
	}

	async function scan() {
		const path = currentPath();
		if (!path || !window.AscDesktopEditor.loadLocalFile || !window.AscDesktopEditor.convertFile) return null;
		const input = await readOdt(path);
		return input && { path: path, count: input.count };
	}

	function canOpenCopy() {
		const desktop = window.AscDesktopEditor;
		return ['SaveFilenameDialog', 'DownloadFiles', 'getLocalFileSize', 'SetDropFiles', 'DropOfficeFiles', 'ClearDropFiles'].every(
			name => typeof desktop[name] === 'function');
	}

	async function saveCopy(name, blob) {
		if (!canOpenCopy()) {
			const link = document.createElement('a');
			link.download = name;
			link.href = URL.createObjectURL(blob);
			link.click();
			setTimeout(function () { URL.revokeObjectURL(link.href); }, 60000);
			return;
		}

		const desktop = window.AscDesktopEditor;
		const path = await new Promise(resolve => desktop.SaveFilenameDialog(name, resolve));
		if (!path) return;
		if (!/\.docx$/i.test(path)) throw new Error(T('Choose a file name ending in .docx.'));
		const url = URL.createObjectURL(blob);
		try {
			await new Promise(resolve => desktop.DownloadFiles([url], [path], resolve));
		}
		finally { URL.revokeObjectURL(url); }
		if (desktop.getLocalFileSize(path) !== blob.size) throw new Error(T('Could not save the DOCX copy.'));
		// Use Desktop's local file handler, just as when dropping a document onto the editor.
		desktop.SetDropFiles([path]);
		try { desktop.DropOfficeFiles(); }
		finally { desktop.ClearDropFiles(); }
	}

	async function save(input) {
		if (currentPath() !== input.path) mismatch();
		const odt = await readOdt(input.path);
		if (!odt || odt.count !== input.count) mismatch();
		const source = sourceData(odt.body, odt.count);
		const file = await new Promise(resolve => window.AscDesktopEditor.convertFile(input.path, DOCX, resolve));
		if (!file) throw new Error(T('Euro-Office could not convert the ODT to DOCX.'));
		let result;
		try { result = restore(source, new Uint8Array(file.get())); }
		finally { file.close(); }
		const name = input.path.split(/[\\/]/).pop().replace(/\.odt$/i, '-Zotero.docx');
		await saveCopy(name, new Blob([result], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
	}

	window.Odt = { scan: scan, save: save, currentPath: currentPath, canOpenCopy: canOpenCopy };
})(window);
