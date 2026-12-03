#!/bin/bash
# install.sh – Install Face Unlock HUD Animation extension
set -e

EXT_UUID="face-scan@athmapriyan"
SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
DEST_DIR="$HOME/.local/share/gnome-shell/extensions/$EXT_UUID"

echo "📦 Installing Face Unlock HUD Animation..."
mkdir -p "$DEST_DIR"
cp "$SRC_DIR/metadata.json" "$DEST_DIR/"
cp "$SRC_DIR/extension.js" "$DEST_DIR/"
cp "$SRC_DIR/stylesheet.css" "$DEST_DIR/"

echo "✅ Files copied to $DEST_DIR"
echo ""
echo "Enabling extension..."
gnome-extensions enable "$EXT_UUID" 2>/dev/null || true
echo ""
echo "🎉 Face Unlock HUD installed and enabled!"
echo "Lock your screen with Super + L to test it!"
