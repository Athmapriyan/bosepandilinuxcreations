"""
G-Helper Linux Main Entry Point.
Runs the GTK4 application or launches CLI commands.
"""

import sys
import os
import argparse
import gi
gi.require_version('Gtk', '4.0')
from gi.repository import Gtk

from ghelper.hardware import AsusHardware
from ghelper.config import ConfigManager
from ghelper.ui import GHelperWindow

class GHelperApplication(Gtk.Application):
    def __init__(self):
        super().__init__(application_id="com.ghelper.linux")
        self.hardware = AsusHardware()
        self.config = ConfigManager()

    def do_activate(self):
        win = GHelperWindow(self, self.hardware, self.config)
        win.present()

def main():
    parser = argparse.ArgumentParser(description="G-Helper Linux Control Tool")
    parser.add_argument("--mode", choices=["silent", "balanced", "turbo"], help="Set thermal performance mode")
    parser.add_argument("--limit", type=int, choices=[60, 80, 100], help="Set battery charge limit percentage")
    parser.add_argument("--profile", choices=["native", "display-p3", "srgb", "webp"], help="Set display color profile (native, display-p3, srgb/webp)")
    parser.add_argument("--overlay", action="store_true", help="Launch top bar floating overlay directly")
    parser.add_argument("--status", action="store_true", help="Print current hardware sensors and exit")

    args = parser.parse_args()
    hw = AsusHardware()
    cfg = ConfigManager()

    if args.status:
        s = hw.get_sensors()
        print(f"Device: {hw.dmi_product} ({hw.dmi_bios})")
        print(f"Thermal Mode: {s.thermal_policy_name} (policy id: {s.thermal_policy})")
        print(f"Battery: {s.battery_percentage}% ({s.battery_status}, AC: {s.is_ac_online})")
        print(f"Charge Limit: {s.charge_limit}%")
        print(f"Battery Health: {s.battery_health_percentage}% ({s.battery_energy_full_wh} / {s.battery_energy_design_wh} Wh, Cycles: {s.battery_cycle_count})")
        print(f"CPU Temp: {s.cpu_temp_c}°C")
        print(f"Fans: Fan1={s.fan1_rpm} RPM, Fan2={s.fan2_rpm} RPM")
        print(f"Keyboard Backlight: {s.kbd_brightness}/{s.kbd_max_brightness}")
        print(f"Screen Brightness: {s.screen_brightness}/{s.screen_max_brightness}")
        print(f"Color Profile: {cfg.get('color_profile', 'native')}")
        return 0

    if args.mode:
        mapping = {"balanced": 0, "turbo": 1, "silent": 2}
        m = mapping[args.mode]
        success = hw.set_thermal_policy(m)
        cfg.set("performance_mode", m)
        print(f"Thermal mode set to {args.mode.capitalize()} (success: {success})")
        return 0 if success else 1

    if args.limit:
        success = hw.set_battery_charge_limit(args.limit)
        cfg.set("charge_limit", args.limit)
        print(f"Battery charge limit set to {args.limit}% (success: {success})")
        return 0 if success else 1

    if args.profile:
        from ghelper.color_profile import ColorProfileManager
        cm = ColorProfileManager()
        prof_key = "srgb" if args.profile == "webp" else args.profile
        success = cm.apply_profile(prof_key)
        cfg.set("color_profile", prof_key)
        cfg.save()
        print(f"Display color profile set to {prof_key} (success: {success})")
        return 0 if success else 1

    # Otherwise launch GTK4 GUI
    app = GHelperApplication()
    return app.run(sys.argv)

if __name__ == "__main__":
    sys.exit(main())

