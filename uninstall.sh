#!/usr/bin/env bash
# uninstall.sh - Uninstaller for Touchscreen Toggle GNOME Extension

set -e

UUID="touchscreen-toggle@athmapriyan"
EXTENSIONS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions"
TARGET_DIR="$EXTENSIONS_DIR/$UUID"
LOCAL_BIN="${XDG_BIN_HOME:-$HOME/.local/bin}"
USER_SCHEMA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/glib-2.0/schemas"

GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
BOLD='\033[1m'
NC='\033[0m'

echo -e "${BLUE}${BOLD}==> Uninstalling Touchscreen Toggle GNOME Extension...${NC}"

if command -v gnome-extensions >/dev/null 2>&1; then
    gnome-extensions disable "$UUID" 2>/dev/null || true
fi

if [ -d "$TARGET_DIR" ]; then
    rm -rf "$TARGET_DIR"
    echo "• Removed extension directory: $TARGET_DIR"
fi

if [ -f "$USER_SCHEMA_DIR/org.gnome.shell.extensions.touchscreen-toggle.gschema.xml" ]; then
    rm -f "$USER_SCHEMA_DIR/org.gnome.shell.extensions.touchscreen-toggle.gschema.xml"
    glib-compile-schemas "$USER_SCHEMA_DIR" 2>/dev/null || true
    echo "• Removed user GSettings schema"
fi

if [ -f "$LOCAL_BIN/touchscreen-toggle" ]; then
    rm -f "$LOCAL_BIN/touchscreen-toggle"
    echo "• Removed CLI tool from $LOCAL_BIN/touchscreen-toggle"
fi

echo -e "\n${GREEN}${BOLD}✓ Uninstallation complete!${NC}\n"

