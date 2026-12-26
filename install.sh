#!/bin/bash
# Zotero for Euro-Office: install, update, remove.
#   ./install.sh [install|update|remove] [container]
set -euo pipefail

ACTION="${1:-install}"
CONTAINER="${2:-eurooffice-documentserver}"
NAME="euro-office-zotero"
HERE="$(cd "$(dirname "$0")" && pwd)"
# Lets the embedded editor talk to Zotero on the user's own computer.
OLD='clipboard-write;'
NEW='clipboard-write; loopback-network;'
# Versions up to 1.0.1 allowed more than necessary.
WIDE='clipboard-write; local-network-access; local-network; loopback-network;'

die() { echo "Error: $*" >&2; exit 1; }
inside() { docker exec -u 0 "$CONTAINER" sh -c "$1"; }

case "$ACTION" in install|update|remove) ;; *) die "Usage: ./install.sh [install|update|remove] [container]" ;; esac
command -v docker >/dev/null || die "docker was not found."
[ "$(docker inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null)" = "true" ] || die "The container '$CONTAINER' is not running. Pass its name as the second argument."

ROOT="$(inside 'for d in /var/www/euro-office/documentserver /var/www/*/documentserver; do [ -d "$d/sdkjs-plugins" ] && echo "$d" && break; done' || true)"
[ -n "$ROOT" ] || die "No Euro-Office found in '$CONTAINER'."
PLUGIN="$ROOT/sdkjs-plugins/$NAME"
API="$ROOT/web-apps/apps/api/documents/api.js"

if [ "$ACTION" = "remove" ]; then
	inside "rm -rf '$PLUGIN'; for f in '$API' '$API.tpl'; do [ -f \"\$f\" ] && sed -i 's/$WIDE/$OLD/; s/$NEW/$OLD/' \"\$f\"; done; rm -f '$API.gz'"
	echo "Plugin removed."
else
	[ -f "$HERE/plugin/config.json" ] || die "The folder 'plugin' is missing next to install.sh."
	# Releases contain the extension. A copy of the repository has to build it.
	if [ ! -f "$HERE/plugin/zotero-bridge.xpi" ]; then
		if command -v zip >/dev/null; then (cd "$HERE/zotero-bridge" && zip -q -X -r ../plugin/zotero-bridge.xpi manifest.json bootstrap.js icon.svg)
		else echo "Note: zip is not installed, so the Zotero extension cannot be downloaded from the plugin."; fi
	fi
	# Copy everything first, then swap: a half-finished version is never active.
	inside "rm -rf '$PLUGIN.new'"
	docker cp "$HERE/plugin" "$CONTAINER:$PLUGIN.new"
	inside "chown -R \$(stat -c '%u:%g' '$ROOT/sdkjs-plugins') '$PLUGIN.new' \
		&& find '$PLUGIN.new' -type d -exec chmod 755 {} + && find '$PLUGIN.new' -type f -exec chmod 644 {} + \
		&& find '$PLUGIN.new' -type f \( -name '*.js' -o -name '*.json' -o -name '*.html' -o -name '*.css' -o -name '*.svg' \) -exec gzip -kf9 {} + \
		&& rm -rf '$PLUGIN' && mv '$PLUGIN.new' '$PLUGIN'"
	inside "for f in '$API' '$API.tpl'; do [ -f \"\$f\" ] || continue; sed -i 's/$WIDE/$NEW/' \"\$f\"; grep -q loopback-network \"\$f\" || sed -i 's/$OLD/$NEW/' \"\$f\"; done; rm -f '$API.gz'"
	inside "grep -q loopback-network '$API'" || echo "Note: api.js looks different than expected. Chrome and similar browsers then connect to the Zotero app through a small window, as Safari does."
	echo "Installed: Zotero for Euro-Office $(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$HERE/plugin/config.json" | head -1)"
fi

# Euro-Office lets browsers keep all files for a year. Only a new cache tag
# makes them load the new version.
if inside 'command -v documentserver-flush-cache.sh >/dev/null'; then
	inside 'documentserver-flush-cache.sh -r true' >/dev/null || echo "Note: the browser cache could not be renewed. Please restart the container."
else
	echo "Note: please clear the browser cache if the plugin does not appear."
fi
echo "Done. Please reload open documents."
