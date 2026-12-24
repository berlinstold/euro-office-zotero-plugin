# Zotero for Euro-Office

A Zotero plugin for the text editor of **Euro-Office 9.3**, modelled on the Zotero plugin for Word:

- **Libraries and collections:** browse your Zotero library as a tree instead of searching for everything
- **Works with the Zotero app:** use Zotero's own citation window, just like in Word
- **Works without the app:** connect zotero.org on devices where Zotero is not installed
- **Proper bibliography:** one real paragraph per entry, so justified text and hanging indents work
- **Citation list:** a side panel with all citations in reading order; click one to jump to it
- **Safari:** connects to the Zotero app as well, through a small helper window

The interface is available in **English and German** and follows the language of Euro-Office.

<p><img src="docs/images/picker.png" alt="Window for choosing citations, with libraries, collections and items" width="760"></p>
<p>
  <img src="docs/images/citation-list.png" alt="Citation list in the side panel" width="240">
  <img src="docs/images/citation-list-dark.png" alt="Citation list, dark theme" width="240">
</p>
<p>
  <img src="docs/images/style.png" alt="Choosing the citation style" width="370">
  <img src="docs/images/bibliography.png" alt="Editing the bibliography" width="370">
</p>

> This is a community project. It is not affiliated with Euro-Office, Zotero or Ascensio System SIA.

> **Written with Claude:** [Claude](https://claude.ai) (Anthropic) wrote the code, installer and documentation
> in dialogue. The idea, requirements, tests on a real Euro-Office installation and feedback come from
> [berlinstold](https://github.com/berlinstold).

**Deutsche Kurzfassung:** Zotero-Plugin für den Texteditor von Euro-Office 9.3, angelehnt an das Word-Plugin. Es
zeigt Bibliotheken und Sammlungen, arbeitet mit der Zotero-App zusammen und läuft ohne App über zotero.org. Das
Literaturverzeichnis besteht aus echten Absätzen, Blocksatz und hängender Einzug funktionieren also. Die Oberfläche
ist auf Deutsch und Englisch verfügbar und folgt der Sprache von Euro-Office.

## Compatibility

| Component | Version |
|---|---|
| Euro-Office | 9.3, tested as a Docker container on Unraid, embedded in Seafile 13 |
| Zotero app | 9 or later (optional) |
| Browsers | Chromium-based browsers and Safari. Firefox should work but has not been tested. |

Only text documents are supported. ONLYOFFICE has not been tested.

## Features

| Button | What it does |
|---|---|
| **Citation** | Insert a citation, or edit the citation at the cursor. Several items, page numbers, text before and after, without name. |
| **Bibliography** | Insert the bibliography, or edit it if there already is one. |
| **Citation list** | Open the side panel with all citations, including those in footnotes. |
| **Refresh** | Update citations and bibliography with the current data in Zotero. |
| **Citation style** | Change style and language, also between in-text citations, footnotes and endnotes. |
| **Unlink** | Turn all citations into plain text, for example before submitting. Best done in a copy. |
| **Connection** | Connect the Zotero app or zotero.org. |

- "Edit citation" and "Edit bibliography" are also in the context menu.
- Citations changed by hand are not overwritten without asking.
- Fields are stored in the same format as those of the Zotero plugin for Word.
- Around 30 citation styles are included, all others are loaded from zotero.org when needed.
- Light and dark theme follow Euro-Office.

---

## Installation on the server

You need shell access to the machine that runs the Euro-Office container. The example is for **Unraid**; on other
systems only the folder differs.

### 1. Download the latest release

```bash
cd /mnt/user/appdata
wget -O euro-office-zotero.zip https://github.com/berlinstold/euro-office-zotero-plugin/releases/latest/download/euro-office-zotero-plugin.zip
unzip -q -o euro-office-zotero.zip && rm euro-office-zotero.zip
```

### 2. Run the installer

Find the name of your container with `docker ps --format '{{.Names}}\t{{.Image}}'`, then:

```bash
cd /mnt/user/appdata/euro-office-zotero-plugin
./install.sh install eurooffice-documentserver      # replace with the name of your container
```

The installer

1. copies the plugin into the container,
2. allows the embedded editor in `api.js` to reach apps on the user's own computer (needed by Chromium-based browsers),
3. renews the cache tag so that browsers load the new files.

### 3. Reload

Reload open documents. The tab **Zotero** appears in the toolbar.

> **The plugin lives inside the container.** If the container is created anew, for example after an image update, run
> the installer again. Running it several times does no harm.

### Update and removal

```bash
./install.sh update eurooffice-documentserver    # after downloading a new release (step 1)
./install.sh remove eurooffice-documentserver
```

---

## Connecting Zotero

Every user does this once per browser, under **Connection**.

<p><img src="docs/images/connect.png" alt="Window for connecting Zotero" width="420"></p>

### With the Zotero app

1. Download `zotero-bridge.xpi`, either from the link in the **Connection** window or from the
   [latest release](https://github.com/berlinstold/euro-office-zotero-plugin/releases/latest). In Firefox, right-click
   and choose "Save Link As".
2. In Zotero, open **Tools → Plugins**, click the gear and choose **Install Plugin From File**.
3. In Euro-Office, open **Zotero → Connection** and click **Connect**. Allow the question of the browser and then the one in Zotero.

Under **Choose citations** you decide whether citations are picked in the Zotero window, as in Word, or in the browser.

**Why is an extension necessary?** Zotero does not accept requests from web pages. The "Euro-Office Bridge" only lets
addresses through that you have explicitly allowed in Zotero. To revoke this, delete the value
`extensions.zotero.eurooffice.origins` in Zotero under Settings → Advanced → Config Editor.

### Without the app

Create a key at zotero.org (the window has a link) and paste it. The key is stored in this browser only, never in the
document. If the Zotero app is set up but not running, the plugin switches to zotero.org by itself.

### Safari

Safari does not allow encrypted pages to reach apps on the same computer. A small window served by Zotero itself passes
the requests on instead. Keep it open while citing; it closes together with the document. If Safari blocks it, allow
pop-ups for the address of Euro-Office. On iPhone and iPad only zotero.org is available.

---

## Formatting the bibliography

Every entry is a paragraph with the style "Bibliography". Set alignment, indent and spacing in that style or directly on
the bibliography; both survive updates. Direct formatting is taken from the first entry. After changing the citation
style, the indent and spacing of the new style apply.

Bibliographies created by the ONLYOFFICE plugin as one single paragraph are split into real paragraphs by **Refresh**.

## Limitations

- "Unfiled items" is only available with the Zotero app.
- Rewriting single entries of the bibliography, or adding items that are not cited, is only possible in the window of
  the Zotero app.
- The plugin lives inside the container and has to be installed again when the container is recreated.

## Troubleshooting

**The tab "Zotero" does not appear**
- Reload the page without cache: Ctrl + F5, on a Mac Cmd + Option + R.
- Run `./install.sh update <container>` again and check its output.

**"Zotero does not respond"**
- Zotero has to be running and the extension has to be installed under Tools → Plugins.
- Chromium-based browsers ask for access to apps on this device. If you have denied that, allow it again in the settings
  for the page.
- Chromium-based browsers also need the change to `api.js` made by the installer. It is lost when the container is recreated.

**"Zotero is still busy with another document"**
- Look for an open Zotero window, possibly behind the browser, and close it.

**A bibliography no longer updates**
- Click into one of its entries. If **Bibliography** inserts a second one instead of opening the edit window, delete the
  old one and insert it again. The citations stay as they are.

---

## Contents of the repository

| Path | Purpose |
|---|---|
| `plugin/` | The plugin for the Euro-Office server |
| `plugin/translations/` | Translations of the interface |
| `zotero-bridge/` | Source of the Zotero extension "Euro-Office Bridge" |
| `install.sh` | Installs, updates and removes the plugin |
| `build.sh` | Builds the package and the extension into `dist/` |
| `tools/check-translations.mjs` | Checks that no translation is missing |
| `.github/workflows/release.yml` | Publishes releases automatically |

### Adding a language

Copy `plugin/translations/de.js` to, for example, `fr.js`, change `'de'` in its first line of code to `'fr'` and
translate the texts on the right. Then add the file next to `translations/de.js` in `plugin/index.html` and all
`plugin/window-*.html`. `node tools/check-translations.mjs` reports missing texts.

## Versions and releases

The project uses [Semantic Versioning](https://semver.org/). Every version is published as a
[release](https://github.com/berlinstold/euro-office-zotero-plugin/releases) with a list of changes and the finished
package. `main` may contain unfinished changes between releases, so use a release on your server.

Releases are created by GitHub Actions:

1. Set the new number in `plugin/config.json`.
2. Add a section `## <number>` to `CHANGELOG.md`.
3. If the Zotero extension has changed, raise its version in `zotero-bridge/manifest.json` and enter version and
   download link in `zotero-bridge/updates.json`. Zotero then updates it automatically.
4. Push to `main`.

Versions with a suffix such as `1.1.0-dev` count as work in progress and are not released.

To test the current state of `main` on the server:

```bash
cd /mnt/user/appdata
wget -O main.zip https://github.com/berlinstold/euro-office-zotero-plugin/archive/refs/heads/main.zip
unzip -q -o main.zip && rm main.zip
cd euro-office-zotero-plugin-main && ./install.sh update <container>
```

## License

[AGPL-3.0-or-later](LICENSE). Contains [citeproc-js](https://github.com/Juris-M/citeproc-js) (CPAL-1.0 or AGPL-3.0),
`plugins.js` by Ascensio System SIA from
[Euro-Office/plugins](https://github.com/Euro-Office/plugins) ([Apache-2.0](plugin/vendor/plugins.LICENSE.txt)) as well as citation styles and locales of the
[CSL project](https://citationstyles.org/) (CC BY-SA 3.0).

Bug reports and suggestions are welcome under *Issues*.
