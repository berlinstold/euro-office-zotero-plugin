# Changelog

## 1.2.2

- Fixed: shifted italics in citations with several sources (reported by @bs443 in #19)
- Fixed: German terms such as "Bd." or "übers. von" in citations when neither the document nor the style sets a language

## 1.2.1

- Fixed: wrong "Ibid.", short and full citations after inserting a footnote or endnote between existing ones (reported by @bs443 in #13)
- Fixed: missing italics and error messages for citations in endnotes
- Fixed: drop-down lists did not open on click in the desktop app on Linux (reported by @bs443 in #14)

## 1.2.0

- Experimental: connection to the Zotero app in the Euro-Office desktop app, for documents stored on the computer (by @drcelsobat in #1)
- Citations from LibreOffice and other word processors can be taken over with Zotero's "Switch to a Different Word Processor…" (suggested by @drcelsobat in #2)
- Warning when a document is opened whose LibreOffice citations Euro-Office has turned into plain text
- Warning before citing in ODT files, because Euro-Office saves citations there as plain text
- "Connection" window: "in Euro-Office" instead of "in the browser"

## 1.1.0

- Citation list: edit citations and the bibliography directly from the list
- Connection to the Zotero app in Chrome also without the change to `api.js`, through the small Zotero window
- Installer only allows access to apps on the same computer (`loopback-network`), no longer to the local network
- Background plugin instead of system plugin, can be switched off in the "Plugins" tab
- Translations in the format of Euro-Office (`langs.json`, `de-DE.json`)
- Releases contain `zotero.plugin`, the package format of Euro-Office
- "Connection" window: clearer descriptions, version and link to the GitHub project
- Citations are chosen in the browser by default instead of the Zotero window

## 1.0.1

- `plugins.js` now comes from Euro-Office/plugins and is licensed under Apache-2.0, without additional license terms
- `LICENSE` is now the unmodified text of the AGPL-3.0
- The Zotero extension has a new internal id.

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
