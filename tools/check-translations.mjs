// Checks that every text of the user interface has an entry in each file under
// plugin/translations, and that no entry is left over or loses a placeholder.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'plugin');
const used = new Set();

for (const folder of ['js', 'windows']) {
	for (const name of fs.readdirSync(path.join(root, folder))) {
		const code = fs.readFileSync(path.join(root, folder, name), 'utf8');
		for (const match of code.matchAll(/\bT\(('(?:[^'\\]|\\.)*')/g)) used.add(vm.runInNewContext(match[1]));
	}
}
for (const name of fs.readdirSync(root).filter((file) => /^window-.*\.html$/.test(file))) {
	const html = fs.readFileSync(path.join(root, name), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '');
	for (const match of html.matchAll(/>([^<>]+)</g)) if (match[1].trim()) used.add(match[1].trim());
	for (const match of html.matchAll(/(?:placeholder|aria-label|title)="([^"]+)"/g)) used.add(match[1]);
}
// Names stay the same in every language.
['Zotero', 'zotero.org'].forEach((name) => used.delete(name));

const placeholders = (text) => (text.match(/\{\w+\}/g) || []).sort().join();
let problems = 0;
const report = (file, message) => { problems++; console.error(`${file}: ${message}`); };

const folder = path.join(root, 'translations');
const languages = JSON.parse(fs.readFileSync(path.join(folder, 'langs.json'), 'utf8'));
for (const file of fs.readdirSync(folder)) {
	if (file !== 'langs.json' && !languages.includes(file.replace(/\.json$/, ''))) report('langs.json', `does not list ${file}`);
}
for (const language of languages) {
	const file = `${language}.json`;
	const texts = JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'));
	for (const text of used) if (!(text in texts)) report(file, `missing: ${text}`);
	for (const text of Object.keys(texts)) {
		if (!used.has(text)) report(file, `not used: ${text}`);
		else if (!/^\{(Citation|Bibliography)\}$/.test(text) && placeholders(text) !== placeholders(texts[text])) report(file, `placeholders differ: ${text}`);
	}
	console.log(`${file}: ${Object.keys(texts).length} texts`);
}
process.exit(problems ? 1 : 0);
