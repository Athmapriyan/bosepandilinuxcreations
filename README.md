# SysMon Lite (v2.0.0)

A lightweight, monochrome GNOME Shell (46–50) system monitor backed by a zero-dependency compiled **Rust** telemetry daemon (`sysmon-core`) reading directly from `/proc` and `/sys`.

## What's New in v2.0.0
- **Rust Telemetry Engine (`sysmon-core`)**: All `/proc` and `/sys` parsing and delta calculations run asynchronously in a persistent, zero-dependency Rust binary (~405 KB) communicating over a non-blocking pipe.
- **Clean Monochrome Compact UI**: Removed all custom colors, emojis, blur/transparency effects, and trackpad controls.
- **Network Speed**: Live download/upload throughput from `/proc/net/dev` (`↓ / ↑`) alongside CPU, RAM, GPU frequency, temperature, fan RPM, live wattage, and battery remaining time.
- **Compact Dropdown + Granular Visibility**: Mark independently which stats appear in the **Top Bar** and which appear in the **Dropdown** (via the `Configure Visibility` submenu or `Preferences`).

## Requirements
- `rustc` / `cargo` (to compile `rust/sysmon-core` during install)
- `glib-compile-schemas`
- GNOME Shell 46–50

## Install
```bash
./install.sh
```
Then log out and back in (Wayland) or press `Alt+F2` -> `r` (X11).
