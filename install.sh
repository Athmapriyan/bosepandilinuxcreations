#!/usr/bin/env bash
# install.sh - Installer for Touchscreen Toggle GNOME Extension

set -e

UUID="touchscreen-toggle@athmapriyan"
EXTENSIONS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions"
TARGET_DIR="$EXTENSIONS_DIR/$UUID"
LOCAL_BIN="${XDG_BIN_HOME:-$HOME/.local/bin}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
BOLD='\033[1m'
NC='\033[0m'

echo -e "${BLUE}${BOLD}==> Installing Touchscreen Toggle GNOME Extension...${NC}"

# 1. Compile schemas locally
echo "• Compiling GSettings schemas..."
glib-compile-schemas "$SCRIPT_DIR/schemas"

# 2. Create target directory
echo "• Preparing installation directory: $TARGET_DIR"
mkdir -p "$TARGET_DIR"

# 3. Copy files
echo "• Copying extension files..."
cp -r "$SCRIPT_DIR/metadata.json" "$TARGET_DIR/"
cp -r "$SCRIPT_DIR/extension.js" "$TARGET_DIR/"
cp -r "$SCRIPT_DIR/prefs.js" "$TARGET_DIR/"
cp -r "$SCRIPT_DIR/stylesheet.css" "$TARGET_DIR/"
cp -r "$SCRIPT_DIR/schemas" "$TARGET_DIR/"
cp -r "$SCRIPT_DIR/icons" "$TARGET_DIR/"

# 4. Compile schemas in destination
glib-compile-schemas "$TARGET_DIR/schemas"

# 5. Optional: install schema to user glib schemas so gsettings CLI works globally
USER_SCHEMA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/glib-2.0/schemas"
mkdir -p "$USER_SCHEMA_DIR" 2>/dev/null || true
if [ -d "$USER_SCHEMA_DIR" ]; then
    cp "$SCRIPT_DIR/schemas/org.gnome.shell.extensions.touchscreen-toggle.gschema.xml" "$USER_SCHEMA_DIR/" 2>/dev/null || true
    glib-compile-schemas "$USER_SCHEMA_DIR" 2>/dev/null || true
fi

# 6. Install CLI helper to ~/.local/bin
mkdir -p "$LOCAL_BIN" 2>/dev/null || true
if [ -d "$LOCAL_BIN" ]; then
    cp "$SCRIPT_DIR/touchscreen-toggle" "$LOCAL_BIN/touchscreen-toggle"
    chmod +x "$LOCAL_BIN/touchscreen-toggle"
    echo "• Installed CLI tool to $LOCAL_BIN/touchscreen-toggle"
fi

# 7. Enable extension via gnome-extensions CLI if possible
echo "• Registering extension with GNOME Shell..."
if command -v gnome-extensions >/dev/null 2>&1; then
    gnome-extensions enable "$UUID" 2>/dev/null || true
fi

echo -e "\n${GREEN}${BOLD}✓ Installation successful!${NC}\n"
echo -e "${BOLD}Next steps:${NC}"
echo "1. On Wayland, log out and log back in (or restart your session) for GNOME Shell to discover new extensions."
echo "   (On X11, you can simply press Alt+F2, type 'r', and press Enter)."
echo "2. Check GNOME 'Extensions' app or 'Extension Manager' to verify that 'Touchscreen Toggle' is turned ON."
echo "3. Use the toggle tile in the Quick Settings menu, top bar panel icon, or press Super+Alt+T."
echo "4. CLI command: 'touchscreen-toggle status' or 'touchscreen-toggle toggle'."

