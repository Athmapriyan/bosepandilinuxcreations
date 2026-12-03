#!/bin/bash
# install.sh – Install SysMon Lite v3 GNOME Shell extension
set -e

EXT_UUID="sysmon@athmapriyan"
SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
DEST_DIR="$HOME/.local/share/gnome-shell/extensions/$EXT_UUID"

echo "📦 Installing SysMon Lite v3..."

mkdir -p "$DEST_DIR/schemas"
cp "$SRC_DIR/metadata.json"  "$DEST_DIR/"
cp "$SRC_DIR/extension.js"   "$DEST_DIR/"
cp "$SRC_DIR/stylesheet.css" "$DEST_DIR/"
cp "$SRC_DIR/prefs.js"       "$DEST_DIR/"
cp "$SRC_DIR/schemas/"*.xml  "$DEST_DIR/schemas/"

echo "🔧 Compiling GSettings schema..."
glib-compile-schemas "$DEST_DIR/schemas/"

echo "✅ Files installed to $DEST_DIR"

gnome-extensions enable "$EXT_UUID" 2>/dev/null || true

echo ""
echo "🎉 SysMon Lite v3 installed!"
echo ""
echo "What's new:"
echo "  • 🎮 GPU frequency (Intel Arc 130T/140T)"
echo "  • 🌀 Fan speed (CPU + GPU fans)"
echo "  • 🔇⚖️🚀 Performance profile switcher (quiet/balanced/performance)"
echo "  • Toggles in the popup menu — click to show/hide metrics"
echo "  • Cleaner popup layout"
echo ""
echo "To activate:   Log out and back in (or Alt+F2 → r on X11)"
echo "To settings:   gnome-extensions prefs $EXT_UUID"
echo "To uninstall:  gnome-extensions uninstall $EXT_UUID"
