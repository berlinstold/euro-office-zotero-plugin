#!/bin/bash
# Builds the Zotero extension and the package for the server into dist/.
set -euo pipefail
cd "$(dirname "$0")"
NAME="euro-office-zotero-plugin"

rm -rf dist plugin/zotero-bridge.xpi
mkdir -p "dist/$NAME"
(cd zotero-bridge && zip -q -X -r ../plugin/zotero-bridge.xpi manifest.json bootstrap.js icon.svg)
cp plugin/zotero-bridge.xpi dist/
cp -r plugin zotero-bridge install.sh README.md CHANGELOG.md LICENSE "dist/$NAME"/
chmod +x "dist/$NAME/install.sh"
(cd dist && zip -q -X -r "$NAME.zip" "$NAME" && rm -r "$NAME")
ls -l dist
