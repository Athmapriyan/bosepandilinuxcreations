# Touchscreen Toggle - GNOME Shell Extension

A sleek, modern GNOME Shell extension to instantly toggle your laptop's touchscreen on and off from the **Quick Settings** menu, the **Top Bar panel**, or via a **global keyboard shortcut**.

Built specifically for modern GNOME on **Wayland** (and X11), supporting **GNOME 45, 46, 47, 48, 49, and 50** (including Ubuntu 26.04 LTS on modern hardware such as the **ASUS Zenbook 14 OLED UX3405CA**).

---

## ✨ Features

- **🛡️ 100% Wayland Native (Zero Root/Sudo Required)**:
  Uses Clutter/Mutter's input event filter API to silence touchscreen events at the compositor level. No kernel module unbinding (`modprobe`), no sysfs tampering, no root password prompts, and no risk of driver crashes.
- **⚡ Instant 0ms Latency**:
  Input is suppressed or restored immediately upon clicking or pressing the hotkey.
- **🎯 Precision Hardware Filtering**:
  Blocks only the laptop touchscreen (`TOUCHSCREEN_DEVICE` such as the Zenbook's `WDHT1F01:00 2575:092E`). **Never disables or interferes with your touchpad, keyboard, or external mice.**
- **✏️ Stylus & Palm Rejection Control**:
  Choose whether to block only finger touch (allowing you to draw or take notes with an active pen/stylus while resting your palm comfortably on the glass) or block both touch and stylus.
- **🎛️ Modern Quick Settings Tile**:
  Adds an interactive toggle tile to GNOME's Quick Settings menu with an expandable submenu showing detected hardware device status.
- **📍 Standalone Top Bar Indicator**:
  An indicator icon in the panel. Click it once to toggle the touchscreen; right-click it to open preferences. Configurable to show only when the touchscreen is turned off or always.
- **⌨️ Customizable Keyboard Shortcut**:
  Toggle touchscreen globally from anywhere with <kbd>Super</kbd> + <kbd>Alt</kbd> + <kbd>T</kbd>.
- **🔔 Native OSD Badges**:
  Shows a clean on-screen display badge ("Touchscreen On" / "Touchscreen Off") when toggling.
- **💻 CLI Helper & D-Bus Service**:
  Includes the `touchscreen-toggle` CLI script and exports a D-Bus interface (`org.gnome.Shell.Extensions.TouchscreenToggle`) for scripts and keybind integrations.

---

## 🚀 Installation

### Option 1: Quick Install Script (Recommended)
From this directory, run:
```bash
./install.sh
```
This automatically compiles the GSettings schemas, copies the extension to `~/.local/share/gnome-shell/extensions/touchscreen-toggle@athmapriyan`, installs the `touchscreen-toggle` CLI tool into `~/.local/bin`, and registers it with GNOME Shell.

### Option 2: Using the Pre-packed Extension Bundle
You can install the pre-built `.shell-extension.zip` bundle with:
```bash
gnome-extensions install --force touchscreen-toggle@athmapriyan.shell-extension.zip
```
Or open the **Extension Manager** app, click the menu button, and select **"Install from file..."**.

---

## 🔄 Activating the Extension

After installing for the first time:
1. **Restart GNOME Shell**:
   - **On Wayland**: Log out of your session and log back in.
   - **On X11**: Press <kbd>Alt</kbd> + <kbd>F2</kbd>, type `r`, and hit <kbd>Enter</kbd>.
2. **Enable the Extension**:
   ```bash
   gnome-extensions enable touchscreen-toggle@athmapriyan
   ```
   Or toggle it on using the **Extensions** or **Extension Manager** application.

---

## 🎮 How to Use

### 1. Quick Settings Menu
Click the top-right system indicators (battery/wifi/volume) to open Quick Settings:
- Click the **Touchscreen** tile to toggle touch on/off.
- Click the **arrow (chevron)** next to the tile to view hardware information and toggle finger touch vs. stylus settings.

### 2. Top Bar Panel
- **Left-click** the panel icon to toggle touchscreen directly with a single click.
- **Right-click** the panel icon to open Settings.

### 3. Keyboard Shortcut
Press <kbd>Super</kbd> + <kbd>Alt</kbd> + <kbd>T</kbd> at any time.

### 4. Command Line (CLI)
Use the included helper script:
```bash
# Toggle current state
touchscreen-toggle

# Turn on
touchscreen-toggle on

# Turn off
touchscreen-toggle off

# Check status and detected hardware
touchscreen-toggle status
```

---

## ⚙️ Configuration & Preferences

Open preferences at any time via:
- The Quick Settings submenu ("Touchscreen Settings…")
- Right-clicking the panel icon
- Or via terminal:
  ```bash
  gnome-extensions prefs touchscreen-toggle@athmapriyan
  ```

Settings available:
- **Block Finger Touch**: Block finger taps, pinches, and gestures.
- **Block Pen / Stylus**: Also block stylus inputs (or keep disabled for pen-only drawing).
- **Show in Quick Settings**: Toggle tile visibility in Quick Settings.
- **Show Top Panel Indicator**: Status icon in the top panel.
- **Always Show Panel Icon**: Keep panel icon visible even when touchscreen is active (otherwise appears only when disabled).
- **Show On-Screen Display (OSD)**: Visual badge when toggled.
- **Toggle Shortcut**: Change the global keyboard shortcut.

---

## 🛠️ File Structure

```
├── extension.js          # Core extension logic and Clutter event interceptor
├── prefs.js              # Libadwaita Preferences dialog
├── metadata.json         # Extension metadata and compatibility
├── stylesheet.css        # UI styling
├── touchscreen-toggle   # CLI helper tool
├── install.sh            # One-click installation script
├── uninstall.sh          # Uninstaller script
├── Makefile              # Build and pack automation
├── schemas/              # GSettings schema definition
└── icons/                # High-contrast symbolic SVG icons
```

