# Changelog

## 1.1.0-dev

- Chrome and similar browsers can connect to the Zotero app without the change to `api.js`, through the same small
  window as Safari
- The installer only allows access to apps on the user's own computer (`loopback-network`), no longer to the local
  network. `./install.sh update` corrects existing installations. Chrome 142 to 144 do not know this permission yet and
  use the small window.
- The plugin is now a background plugin and can be switched off in the "Plugins" tab
- Translations use the format of Euro-Office (`langs.json`, `de-DE.json`)
- Releases also contain `zotero.plugin`, the package format of Euro-Office

## 1.0.1

- `plugins.js` now comes from Euro-Office/plugins and is licensed under Apache-2.0, without additional license terms
- `LICENSE` is now the unmodified text of the AGPL-3.0
- The Zotero extension has a new internal id. If you have installed version 1.0.0 or earlier, remove the old
  "Euro-Office Bridge" (or "Euro-Office-Brücke") in Zotero under Tools → Plugins **before** installing the new
  `zotero-bridge.xpi`. Addresses you have allowed are kept.

## 1.0.0

First public release.

- "Zotero" tab with citation, bibliography, citation list, refresh, citation style, unlink and connection
- Libraries, groups and collections as a tree; items sortable by title, name or year
- Connection to the Zotero app through the extension "Euro-Office Bridge"; without the app through zotero.org
- Safari support through a small helper window
- Bibliography with a real paragraph for each entry and the style "Bibliography"; your own formatting is kept
- Citation list in the side panel; a click jumps to the citation
- Footnotes and endnotes, also when switching between citation styles
- Interface in English and German, following the language of Euro-Office
- Same field format as the Zotero plugin for Word

The versions 0.1.0 to 0.2.1 were internal test versions in German.
