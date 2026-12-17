# Bose Pandi Linux Creations

Welcome to **Bose Pandi Linux Creations** — a collection of lightweight, native Linux applications and GNOME Shell extensions developed by **Athmapriyan** ([`@Athmapriyan`](https://github.com/Athmapriyan)).

This `main` branch serves as the central showcase for all projects. Each application lives on its own dedicated branch so you can browse, clone, or contribute to a specific tool cleanly.

---

## Featured Linux Projects (Branches)

| Project | Branch | Type | Description |
| :--- | :--- | :--- | :--- |
| **SysMon Lite** | [`sysmon-lite`](https://github.com/Athmapriyan/bosepandilinuxcreations/tree/sysmon-lite) | Rust + GNOME Shell Extension (46–50) · **v2.0.0** | Zero-dependency Rust telemetry daemon (`sysmon-core`) with a clean monochrome GNOME top bar and compact dropdown: CPU, RAM, GPU frequency, temperature, fan RPM, live wattage, network speed, and battery time remaining — with independent Top Bar & Dropdown visibility toggles and ASUS power profiles. |
| **Face Unlock HUD** | [`face-unlock-hud`](https://github.com/Athmapriyan/bosepandilinuxcreations/tree/face-unlock-hud) | GNOME Shell Extension (46–50) | Futuristic cybernetic IR face-scanning HUD overlay on the lock screen and top bar during Howdy facial authentication. |
| **Touchscreen Toggle** | [`touchscreen-toggle`](https://github.com/Athmapriyan/bosepandilinuxcreations/tree/touchscreen-toggle) | GNOME Shell Extension & CLI (45–50) | Wayland-native, zero-latency touchscreen toggle with Quick Settings tile, panel indicator, stylus/palm-rejection mode, keyboard shortcut, and CLI helper. |
| **OLED Panel Shift** | [`oled-panel-shift`](https://github.com/Athmapriyan/bosepandilinuxcreations/tree/oled-panel-shift) | GNOME Shell Extension (45–50) | Periodically shifts GNOME top-bar contents by a few pixels to reduce OLED burn-in risk from static UI elements. |
| **G-Helper Linux** | [`g-helper-linux`](https://github.com/Athmapriyan/bosepandilinuxcreations/tree/g-helper-linux) | GTK4 Desktop App & CLI | Native Linux control center for ASUS laptops communicating directly with kernel sysfs (`asus-nb-wmi`, `hwmon`, `power_supply`) for thermal profiles, fans, battery charge limits, display gamut, and keyboard backlight. |

---

## Cloning a Specific Application

To download a specific project branch directly:

```bash
git clone --branch <branch-name> --single-branch https://github.com/Athmapriyan/bosepandilinuxcreations.git
```

For example, to grab **SysMon Lite**:

```bash
git clone --branch sysmon-lite --single-branch https://github.com/Athmapriyan/bosepandilinuxcreations.git
```

---

## Want to Become a Contributor?

Direct push access is **restricted** to approved maintainers. Every contribution must be reviewed before merging, and contributor status is granted only after review or direct approval.

- **Request Contributor Access**: [Open a Contributor Request Issue](https://github.com/Athmapriyan/bosepandilinuxcreations/issues/new?template=contributor-request.md) or email **kannanathu07@gmail.com**
- **Submit Work for Review**: Fork the repository, create a branch off the application branch you want to improve, and open a Pull Request for review by `@Athmapriyan`.

See [CONTRIBUTING.md](./CONTRIBUTING.md) for the full process.
