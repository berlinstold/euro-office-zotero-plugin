# Zotero for Euro-Office

This is an unofficial community-made Zotero plugin for the text editor of **Euro-Office 9.3** with extended functionality:

- **Libraries and collections:** browse your Zotero library as a tree instead of searching for everything
- **Works with the Zotero app:** use Zotero's own citation window, just like in Word (the installer alters Euro-Office's api.js for this, so proceed with caution; the `.plugin` file does not)
- **Works without the app:** connect your account on zotero.org on devices where Zotero is not installed
- **Proper bibliography:** one real paragraph per entry, so justified text and hanging indents work
- **Citation list:** a side panel with all citations in reading order; click one to jump to it

Made for the Euro-Office document-server. The [desktop app](#installation-in-the-desktop-app-experimental) is supported experimentally since v1.2.0.

The official Zotero plugin can be found [here](https://github.com/Euro-Office/plugins/tree/main/sdkjs-plugins/content/zotero). It is taken from ONLYOFFICE and is missing most of the functionality listed above.

<img width="1512" height="802" alt="screenshot_libraries" src="https://github.com/user-attachments/assets/7079f695-3b0b-483e-ab9f-806ac0559ca2" />

> This is a community project (not affiliated with Euro-Office or Zotero).

> **Written with Claude:** [Claude](https://claude.ai) (Anthropic) (Opus 5.6) was used to write the code and installer. The plugin was tested on a real Euro-Office installation on Seafile 13. Nextcloud was not tested, but should work, too. Tested in Chrome & Safari. Firefox was not tested. The desktop editor was tested on MacOS and Linux.

## Compatibility

| Component | Version |
|---|---|
| Euro-Office | 9.3, tested as a Docker container on Unraid, embedded in Seafile 13 |
| Euro-Office desktop app | Experimental, tested on macOS and Linux |
| Zotero app | 9 or later (optional), Tested with v. 10 |
| Browsers | Chromium-based browsers and Safari. Firefox should work but has not been tested. |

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

### Documents from LibreOffice

Euro-Office drops Zotero citations when it opens an ODT file. To keep them editable:

1. In LibreOffice, save a copy as `.docx`.
2. In that copy, open Zotero's *Document Preferences*, choose *Switch to a Different Word Processor…* and save.
3. Open the copy in Euro-Office. The plugin offers to restore the citations.

---

## Installation on the document server

There are two ways to install the plugin. Use one of them, not both.

| | [Installer](#installer-docker) | [`.plugin` file](#plugin-file) |
|---|---|---|
| Works with | Docker | every installation of the document server |
| Changes `api.js` | yes | no |
| Zotero app in Chrome and similar browsers | direct connection | through a small window, as in [Safari](#safari) |

### Installer (Docker)

You need shell access to the machine that runs the Euro-Office container.

#### 1. Download the latest release

```bash
wget -O euro-office-zotero.zip https://github.com/berlinstold/euro-office-zotero-plugin/releases/latest/download/euro-office-zotero-plugin.zip
unzip -q -o euro-office-zotero.zip && rm euro-office-zotero.zip
```

#### 2. Run the installer

```bash
cd euro-office-zotero-plugin
./install.sh install <container>      # name of your Euro-Office container
```

The installer

1. copies the plugin into the container,
2. allows the embedded editor in `api.js` to reach apps on the user's own computer (needed by Chromium-based browsers),
3. renews the cache tag so that browsers load the new files.

#### 3. Reload

Reload open documents. The tab **Zotero** appears in the toolbar.

> **The plugin lives inside the container.** If the container is created anew, for example after an image update, run
> the installer again. Running it several times does no harm.

#### Update and removal

```bash
./install.sh update <container>    # after downloading a new release (step 1)
./install.sh remove <container>
```

### .plugin file

`zotero.plugin` is a zip file with the plugin folder. It belongs into its own folder under `sdkjs-plugins` in the document
server:

```bash
wget https://github.com/berlinstold/euro-office-zotero-plugin/releases/latest/download/zotero.plugin
unzip -o zotero.plugin -d /var/www/euro-office/documentserver/sdkjs-plugins/zotero
```

Then restart the document server and reload open documents.

**Docker:** unpack the file into a folder on the host and mount that folder to the path above. The plugin then stays
installed when the container is recreated.

**Update:** unpack the new version into the same folder and run `documentserver-flush-cache.sh` in the document server.

**Removal:** delete the folder (or the mount) and restart the document server.

Euro-Office is working on a plugin manager that installs `.plugin` files directly. It is not part of 9.3.9 yet.

---

## Installation in the desktop app (experimental)

1. Close Euro-Office. Download `zotero.plugin` from the
   [latest release](https://github.com/berlinstold/euro-office-zotero-plugin/releases/latest) and unpack it (it is a zip
   file) into a folder named `{7E0B5B2C-61C4-4A52-9E1D-2C8F0D3A9B41}`, including the braces, here:

   | System | Folder |
   |---|---|
   | macOS | `~/Library/Application Support/asc.euro-office.Euro-Office/data/sdkjs-plugins/` |
   | Linux | `~/.local/share/euro-office/desktopeditors/sdkjs-plugins/` |
   | Windows (not tested) | `%LOCALAPPDATA%\Euro-Office\DesktopEditors\data\sdkjs-plugins\` |

2. Open a document and switch on **Zotero** once among the background plugins in the **Plugins** tab.
3. Connect Zotero as described below. "Euro-Office Bridge" 1.1.0 or later is required. Zotero asks for permission again
   every time the app is started.

This works for documents stored on the computer. Documents opened from a server inside the desktop app cannot connect to
the Zotero app yet.

---

## Connecting Zotero

Every user does this once per browser, under **Connection**.

<p><img src="docs/images/connect.png" alt="Window for connecting Zotero" width="420"></p>

### With the Zotero app

1. Download `zotero-bridge.xpi`, either from the link in the **Connection** window or from the
   [latest release](https://github.com/berlinstold/euro-office-zotero-plugin/releases/latest).
2. In Zotero, open **Tools → Plugins**, click the gear and choose **Install Plugin From File**.
3. In Euro-Office, open **Zotero → Connection** and click **Connect**. Allow the question of the browser and then the one in Zotero.

Under **Choose citations** you decide whether citations are picked in the Zotero window, as in Word, or in Euro-Office.

**Why is an extension necessary?** Zotero does not accept requests from web pages. The "Euro-Office Bridge" only lets
addresses through that you have explicitly allowed in Zotero. To revoke this, delete the value
`extensions.zotero.eurooffice.origins` in Zotero under Settings → Advanced → Config Editor.

### Without the app

Create a key at zotero.org (the window has a link) and paste it. The key is stored in this browser only, never in the
document. If the Zotero app is set up but not running, the plugin switches to zotero.org by itself.

### Safari

Safari does not allow encrypted pages to reach apps on the same computer. A small window served by Zotero itself passes
the requests on instead. Keep it open while citing; it closes together with the document. If Safari blocks it, allow
pop-ups for the address of Euro-Office. This doesn't work on iPhone and iPad, though.

Chrome and similar browsers use the same window if `api.js` has not been changed by the installer.

### Services the plugin contacts

- **Zotero app** on the user's own computer (`127.0.0.1:23119`), only after it has been connected
- **api.zotero.org**, only if a key has been entered
- **www.zotero.org**, to load citation styles that are not included

---

## Formatting the bibliography

The original Zotero plugin generates the bibliography as one single paragraph, which is frankly stupid, as it makes it very hard to format according to scientific standards. This plugin solves that issue:

Every entry is a paragraph with the style "Bibliography". Set alignment, indent and spacing in that style or directly on
the bibliography; both survive updates. Direct formatting is taken from the first entry. After changing the citation
style, the indent and spacing of the new style apply.

Bibliographies created by the ONLYOFFICE plugin as one single paragraph are split into real paragraphs by **Refresh**.

Old bibliographies might not be detected correctly. You may need to delete them and generate a new bibliography. Proceed with caution and test this only in a copy of your document.

## Limitations

- "Unfiled items" is only available with the Zotero app.
- Rewriting single entries of the bibliography, or adding items that are not cited, is only possible in the window of
  the Zotero app.
- Installed with the installer, the plugin lives inside the container and has to be installed again when the container is recreated.
- The plugin loads automatically once you open a document. It utilizes a separate tab and doesn't use the "plugin" tab. This is not adhering to official Euro-Office plugin guidelines. This would need to be changed before deploying it as an official plugin. Right now, it's a community plugin not affiliated with the official Euro-Office repo.
- English is the standard language. There is a German translation. All other languages are missing right now.


### Adding a language

Copy `plugin/translations/de-DE.json` to, for example, `fr-FR.json` and translate the texts on the right. Then add
`"fr-FR"` to `plugin/translations/langs.json`. `node tools/check-translations.mjs` reports missing texts.

## Versions and releases

The project uses [Semantic Versioning](https://semver.org/). Every version is published as a
[release](https://github.com/berlinstold/euro-office-zotero-plugin/releases) with a list of changes and the finished
package. `main` may contain unfinished changes between releases, so use a release on your server.

Releases are created by GitHub Actions:

Versions with a suffix such as `1.1.0-dev` count as work in progress and are not released.

To test the current state of `main` on the server:

```bash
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
