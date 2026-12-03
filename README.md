# SysMon Lite

A lightweight GNOME Shell (46–50) top-bar system monitor and laptop control extension reading directly from `/proc` and `/sys`.

## Features
- **Top-Bar Metrics**: CPU %, RAM %, GPU frequency (MHz), CPU/system temperature (°C/°F), fan RPM, live power draw (Watts), and battery percentage with time remaining.
- **Quick Popup Toggles**: Show/hide individual metrics directly from the popup menu.
- **ASUS Performance Profiles**: Switch between `quiet`, `balanced`, and `performance` via ACPI `platform_profile`.
- **Trackpad Calibration**: Adjust touchpad pointer/scroll speed (`-1.0` to `+1.0`) and natural scrolling directly from the popup or preferences.
- **Balanced Transparency & Dynamic Blur**: Toggle GNOME Shell `Shell.BlurEffect` and translucent panel styling with configurable radius, brightness, and opacity.

## Install
```bash
./install.sh
```
Then log out and back in (Wayland) or press `Alt+F2` → `r` (X11).
