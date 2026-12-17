#!/bin/bash
# install.sh – Build Rust backend and install SysMon Lite v2.0.0
set -e

EXT_UUID="sysmon@athmapriyan"
SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
DEST_DIR="$HOME/.local/share/gnome-shell/extensions/$EXT_UUID"

# Make sure cargo is found if installed via rustup
if [ -d "$HOME/.rustup/toolchains/stable-x86_64-unknown-linux-gnu/bin" ]; then
    export PATH="$HOME/.rustup/toolchains/stable-x86_64-unknown-linux-gnu/bin:$PATH"
fi
if [ -d "$HOME/.cargo/bin" ]; then
    export PATH="$HOME/.cargo/bin:$PATH"
fi

echo "Building Rust telemetry core (sysmon-core)..."
if command -v cargo >/dev/null 2>&1; then
    (cd "$SRC_DIR/rust" && cargo build --release)
    mkdir -p "$SRC_DIR/bin"
    cp "$SRC_DIR/rust/target/release/sysmon-core" "$SRC_DIR/bin/sysmon-core"
elif [ ! -x "$SRC_DIR/bin/sysmon-core" ]; then
    echo "Error: cargo not found and no prebuilt bin/sysmon-core present." >&2
    exit 1
fi

echo "Installing SysMon Lite v2.0.0..."
mkdir -p "$DEST_DIR/schemas" "$DEST_DIR/bin"
cp "$SRC_DIR/metadata.json"   "$DEST_DIR/"
cp "$SRC_DIR/extension.js"    "$DEST_DIR/"
cp "$SRC_DIR/stylesheet.css"  "$DEST_DIR/"
cp "$SRC_DIR/prefs.js"        "$DEST_DIR/"
cp "$SRC_DIR/bin/sysmon-core" "$DEST_DIR/bin/"
chmod +x "$DEST_DIR/bin/sysmon-core"
cp "$SRC_DIR/schemas/"*.xml   "$DEST_DIR/schemas/"

echo "Compiling GSettings schema..."
glib-compile-schemas "$DEST_DIR/schemas/"

gnome-extensions enable "$EXT_UUID" 2>/dev/null || true

echo "SysMon Lite v2.0.0 installed to $DEST_DIR"
echo "Log out and back in (Wayland) or press Alt+F2 -> r (X11) to reload."
echo "Preferences: gnome-extensions prefs $EXT_UUID"
