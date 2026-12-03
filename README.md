# G-Helper Linux

A lightweight, native control center for ASUS laptops on Linux, inspired by and ported from the popular Windows application [G-Helper](https://github.com/seerge/g-helper).

## Features

- **Performance / Thermal Profiles**: Seamless toggling between **Silent** (Quiet), **Balanced** (Standard), and **Turbo** (High Performance) via kernel sysfs (`/sys/devices/platform/asus-nb-wmi/throttle_thermal_policy` and ACPI `platform_profile`).
- **Live Hardware Sensors**: Real-time reading of CPU temperature, CPU fan RPM, GPU/Aux fan RPM.
- **Battery Health & Charge Threshold**: Control maximum charging capacity (60%, 80%, 100%) to preserve battery lifespan (`charge_control_end_threshold`).
- **Battery Health Diagnostics**: Live display of battery health percentage (e.g. 92.2%), full vs design capacity in Watt-hours (Wh), and total battery cycle count.
- **Top Bar Floating Overlay**: Non-intrusive floating stats bar displaying CPU temperature, fan speeds, active mode, and battery levels directly on screen with instant cycle toggles.
- **Display Color Profile Gamut Switcher**: Rapid toggle between **Native OLED** (unclipped wide gamut), **Display-P3** (vibrant DCI-P3 gamut), and **sRGB / Web** color profiles.
- **Keyboard Backlight**: Direct brightness level adjustment (Levels 0 through 3).
- **Screen Brightness Slider**: Smooth brightness control for integrated laptop display (`intel_backlight` / ACPI backlight).
- **Automation / Power State Management**: Automatic switching between profiles when transitioning between AC power (Turbo/Balanced) and Battery (Silent), matching G-Helper Windows behavior.
- **Desktop System Notifications**: Native FreeDesktop D-Bus notifications on profile switches and charge limit updates.
- **Modern GTK4 Interface**: Fast, responsive dark UI styled like G-Helper.
- **CLI Support**: Scriptable command-line interface for automation or keybinding shortcuts.

---

## Architecture & Hardware Compatibility

Unlike the original Windows application which relies on proprietary Windows drivers (`\\.\ATKACPI`, WMI, WinForms), this Linux edition communicates directly with the upstream Linux kernel:
- **ASUS WMI Driver**: `asus-nb-wmi` / `asus-wmi`
- **Power Supply Subsystem**: `/sys/class/power_supply/` (BAT0, AC0)
- **Hwmon Subsystem**: `/sys/class/hwmon/`

Tested and functional on ASUS laptops including Zenbook, ROG Zephyrus, TUF, and Vivobook series.

---

## How to Run

### 1. Launch the GUI
```bash
./linux/run.py
```
Or with python directly:
```bash
python3 linux/run.py
```

### 2. Command Line Usage
Check live sensor status:
```bash
./linux/run.py --status
```

Set thermal mode:
```bash
./linux/run.py --mode silent
./linux/run.py --mode balanced
./linux/run.py --mode turbo
```

Set battery charge limit:
```bash
./linux/run.py --limit 80
```

Set display color profile:
```bash
./linux/run.py --profile native        # Native OLED
./linux/run.py --profile display-p3    # Display-P3
./linux/run.py --profile webp          # sRGB / Web
```

Launch directly with Top Bar Overlay enabled:
```bash
./linux/run.py --overlay
```

---

## Optional: Desktop Shortcut Installation
To add G-Helper to your system application menu:
```bash
cp linux/g-helper.desktop ~/.local/share/applications/
update-desktop-database ~/.local/share/applications/ 2>/dev/null
```

---

## Optional: Permission Setup (Passwordless Control)
To change thermal modes and battery thresholds without requiring `sudo`/`pkexec` password prompts, install the included udev rules:
```bash
sudo cp linux/99-ghelper.rules /etc/udev/rules.d/
sudo udevadm control --reload-rules && sudo udevadm trigger
```

---

## Optional: Autostart Background Overlay with Systemd User Service
To automatically launch the top bar overlay on login:
```bash
mkdir -p ~/.config/systemd/user/
cp linux/ghelper.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now ghelper.service
```

