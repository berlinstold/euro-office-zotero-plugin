/* Reads the Zotero library: from the app on this computer or from zotero.org. */
(function (window) {
	'use strict';

	const API = 'https://api.zotero.org';

	class AppLibrary {
		constructor() { this.source = 'app'; this.canUnfiled = true; }
		libraries() { return Bridge.post('libraries', {}, 15000); }
		collections(library) { return Bridge.post('collections', { library: library }, 30000); }
		async items(query) {
			const items = await Bridge.post('items', query, 60000);
			return { items: sortItems(items, query.sort, query.descending), more: null };
		}
		csl(uris) { return Bridge.post('csl', { uris: uris }, 60000); }
	}

	// The language is only known once the translation has been loaded.
	let collator;
	I18n.loaded.then(function () { collator = new Intl.Collator(I18n.language, { sensitivity: 'base', numeric: true }); });

	function sortItems(items, field, descending) {
		const sign = descending ? -1 : 1;
		return items.slice().sort(function (a, b) {
			const x = a[field] || '';
			const y = b[field] || '';
			// Empty values always go last.
			if (!x || !y) return x ? -1 : y ? 1 : collator.compare(a.title, b.title);
			return sign * collator.compare(x, y) || collator.compare(a.title, b.title);
		});
	}

	class WebLibrary {
		constructor(settings) {
			this.source = 'web';
			this.canUnfiled = false;
			this.key = settings.apiKey;
			this.userID = settings.userID;
		}

		static async check(apiKey) {
			const response = await fetch(API + '/keys/current', { headers: { 'Zotero-API-Version': '3', 'Zotero-API-Key': apiKey } });
			if (response.status === 403 || response.status === 404) throw new Error(T('This key is not valid.'));
			if (!response.ok) throw new Error(T('zotero.org is not responding ({status}).', { status: response.status }));
			const info = await response.json();
			if (!info.access || !info.access.user || !info.access.user.library) {
				throw new Error(T('This key may not read your library. Please tick “Allow library access”.'));
			}
			return { userID: String(info.userID), username: info.username };
		}

		async get(path, params) {
			const url = new URL(API + path);
			Object.keys(params || {}).forEach(function (name) {
				if (params[name] !== undefined && params[name] !== '') url.searchParams.set(name, params[name]);
			});
			for (let attempt = 0; ; attempt++) {
				const response = await fetch(url, { headers: { 'Zotero-API-Version': '3', 'Zotero-API-Key': this.key } });
				if ((response.status === 429 || response.status === 503) && attempt < 4) {
					const wait = parseInt(response.headers.get('Retry-After') || response.headers.get('Backoff')) || 3;
					await new Promise(function (resolve) { setTimeout(resolve, Math.min(wait, 30) * 1000); });
					continue;
				}
				if (response.status === 403) throw new Error(T('zotero.org denies access. Please check the key under “Connection”.'));
				if (!response.ok) throw new Error(T('zotero.org is not responding ({status}).', { status: response.status }));
				return { data: await response.json(), total: parseInt(response.headers.get('Total-Results')) || 0 };
			}
		}

		async all(path, params) {
			let result = [];
			for (;;) {
				const page = await this.get(path, Object.assign({ limit: 100, start: result.length }, params));
				result = result.concat(page.data);
				if (!page.data.length || result.length >= page.total) return result;
			}
		}

		path(library) {
			const group = /^group:(\d+)$/.exec(library);
			return group ? '/groups/' + group[1] : '/users/' + this.userID;
		}

		async libraries() {
			const groups = await this.all('/users/' + this.userID + '/groups');
			return [{ id: 'user', name: T('My Library') }].concat(groups.map(function (group) {
				return { id: 'group:' + group.id, name: group.data.name };
			}));
		}

		async collections(library) {
			const list = await this.all(this.path(library) + '/collections');
			return list.map(function (c) {
				return { key: c.key, name: c.data.name, parent: c.data.parentCollection || null };
			});
		}

		async items(query) {
			const self = this;
			const base = this.path(query.library);
			const sort = { title: 'title', creator: 'creator', year: 'date', added: 'dateAdded', publication: 'publicationTitle' }[query.sort] || 'title';
			const params = {
				limit: 100, sort: sort, direction: query.descending ? 'desc' : 'asc',
				itemType: '-attachment || note', q: query.query || '',
			};
			const path = base + (query.collection ? '/collections/' + query.collection : '') + '/items/top';
			async function page(start) {
				const result = await self.get(path, Object.assign({ start: start }, params));
				const next = start + result.data.length;
				return {
					items: result.data.filter(function (i) { return !/^(attachment|note|annotation)$/.test(i.data.itemType); })
						.map(function (i) { return self.light(i, base); }),
					more: result.data.length && next < result.total ? function () { return page(next); } : null,
				};
			}
			return page(0);
		}

		light(item, base) {
			const data = item.data;
			const year = /\b(1[0-9]{3}|20[0-9]{2})\b/.exec((item.meta && item.meta.parsedDate) || data.date || '');
			return {
				uri: 'http://zotero.org' + base + '/items/' + item.key,
				title: data.title || data.caseName || data.nameOfAct || data.subject || '',
				creator: (item.meta && item.meta.creatorSummary) || '',
				year: year ? year[1] : '',
				type: data.itemType,
				publication: data.publicationTitle || data.publisher || '',
				added: data.dateAdded,
			};
		}

		async csl(uris) {
			const groups = {};
			uris.forEach(function (uri) {
				const match = /^https?:\/\/zotero\.org(\/(?:users|groups)\/\d+)\/items\/([A-Z0-9]{8})$/.exec(uri);
				if (match) (groups[match[1]] = groups[match[1]] || []).push({ key: match[2], uri: uri });
			});
			const result = {};
			for (const base of Object.keys(groups)) {
				for (let i = 0; i < groups[base].length; i += 50) {
					const part = groups[base].slice(i, i + 50);
					let page;
					try {
						page = await this.get(base + '/items', {
							itemKey: part.map(function (p) { return p.key; }).join(','),
							format: 'json', include: 'csljson', limit: 50,
						});
					}
					catch (e) {
						// Items from other people's libraries: the stored data stays valid.
						continue;
					}
					page.data.forEach(function (item) {
						const entry = part.filter(function (p) { return p.key === item.key; })[0];
						if (entry && item.csljson) result[entry.uri] = item.csljson;
					});
				}
			}
			return result;
		}
	}

	window.Library = { App: AppLibrary, Web: WebLibrary, sortItems: sortItems };
})(window);
