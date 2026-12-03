"""
Hardware interaction backend for G-Helper on Linux.
Reads/writes ASUS ACPI parameters via /sys/devices/platform/asus-nb-wmi/
and kernel power supply / hwmon interfaces.
"""

import os
import glob
from dataclasses import dataclass
from typing import Optional, Dict, Any, List

ASUS_NB_WMI = "/sys/devices/platform/asus-nb-wmi"
PLATFORM_PROFILE = "/sys/firmware/acpi/platform_profile"
POWER_SUPPLY = "/sys/class/power_supply"
LEDS_DIR = "/sys/class/leds"
BACKLIGHT_DIR = "/sys/class/backlight"
DMI_ID = "/sys/devices/virtual/dmi/id"

# Performance modes mapped to throttle_thermal_policy & platform_profile
# 0 = Balanced / Standard
# 1 = Turbo / Performance
# 2 = Silent / Quiet
THERMAL_MODES = {
    0: "Balanced",
    1: "Turbo",
    2: "Silent"
}

PROFILE_NAME_MAP = {
    0: "balanced",
    1: "performance",
    2: "quiet"
}

@dataclass
class HardwareSensors:
    battery_percentage: int = 0
    battery_status: str = "Unknown"
    is_ac_online: bool = False
    charge_limit: int = 100
    battery_health_percentage: Optional[float] = None
    battery_energy_full_wh: Optional[float] = None
    battery_energy_design_wh: Optional[float] = None
    battery_cycle_count: Optional[int] = None
    cpu_temp_c: Optional[float] = None
    fan1_rpm: Optional[int] = None
    fan2_rpm: Optional[int] = None
    kbd_brightness: int = 0
    kbd_max_brightness: int = 3
    screen_brightness: int = 0
    screen_max_brightness: int = 100
    thermal_policy: int = 0
    thermal_policy_name: str = "Balanced"

class AsusHardware:
    def __init__(self):
        self.dmi_product = self._read_text(f"{DMI_ID}/product_name", default="ASUS Device")
        self.dmi_board = self._read_text(f"{DMI_ID}/board_name", default="")
        self.dmi_bios = self._read_text(f"{DMI_ID}/bios_version", default="")
        self.hwmon_path = self._find_asus_hwmon()

    def _find_asus_hwmon(self) -> Optional[str]:
        direct = glob.glob(f"{ASUS_NB_WMI}/hwmon/hwmon*")
        if direct:
            return direct[0]
        # Search all hwmon for asus
        for path in glob.glob("/sys/class/hwmon/hwmon*"):
            name = self._read_text(f"{path}/name", default="")
            if "asus" in name.lower():
                return path
        return None

    def _read_text(self, path: str, default: str = "") -> str:
        try:
            if os.path.exists(path):
                with open(path, "r", encoding="utf-8") as f:
                    return f.read().strip()
        except Exception:
            pass
        return default

    def _read_int(self, path: str, default: int = 0) -> int:
        txt = self._read_text(path, "")
        try:
            return int(txt)
        except ValueError:
            return default

    def _write_text(self, path: str, value: str) -> bool:
        # First attempt direct file write
        try:
            with open(path, "w", encoding="utf-8") as f:
                f.write(str(value).strip() + "\n")
            return True
        except Exception:
            pass

        # Try privileged write via pkexec / tee
        try:
            import subprocess
            cmd = f"echo '{str(value).strip()}' | pkexec tee {path}"
            res = subprocess.run(["pkexec", "tee", path], input=f"{str(value).strip()}\n".encode(), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return res.returncode == 0
        except Exception:
            return False

    def get_sensors(self) -> HardwareSensors:
        sensors = HardwareSensors()

        # Battery & AC
        bat_capacity = self._read_int(f"{POWER_SUPPLY}/BAT0/capacity", -1)
        if bat_capacity >= 0:
            sensors.battery_percentage = bat_capacity
            sensors.battery_status = self._read_text(f"{POWER_SUPPLY}/BAT0/status", "Discharging")
            sensors.charge_limit = self._read_int(f"{POWER_SUPPLY}/BAT0/charge_control_end_threshold", 100)

            # Battery Health (full vs design capacity & cycle count)
            energy_full = self._read_int(f"{POWER_SUPPLY}/BAT0/energy_full", -1)
            energy_design = self._read_int(f"{POWER_SUPPLY}/BAT0/energy_full_design", -1)
            if energy_full > 0 and energy_design > 0:
                sensors.battery_energy_full_wh = round(energy_full / 1000000.0, 1)
                sensors.battery_energy_design_wh = round(energy_design / 1000000.0, 1)
                sensors.battery_health_percentage = round((energy_full / float(energy_design)) * 100.0, 1)

            cycles = self._read_int(f"{POWER_SUPPLY}/BAT0/cycle_count", -1)
            if cycles >= 0:
                sensors.battery_cycle_count = cycles

        # Check AC status
        ac_online = self._read_int(f"{POWER_SUPPLY}/AC0/online", -1)
        if ac_online == -1:
            ac_online = self._read_int(f"{POWER_SUPPLY}/ADP0/online", 0)
        sensors.is_ac_online = (ac_online == 1)

        # Thermal mode
        policy = self._read_int(f"{ASUS_NB_WMI}/throttle_thermal_policy", 0)
        sensors.thermal_policy = policy
        sensors.thermal_policy_name = THERMAL_MODES.get(policy, "Unknown")

        # Fans
        if self.hwmon_path:
            f1 = self._read_int(f"{self.hwmon_path}/fan1_input", -1)
            f2 = self._read_int(f"{self.hwmon_path}/fan2_input", -1)
            sensors.fan1_rpm = f1 if f1 >= 0 else None
            sensors.fan2_rpm = f2 if f2 >= 0 else None

        # Temperature (check coretemp or asus hwmon)
        temp_c = None
        for temp_input in glob.glob("/sys/class/hwmon/hwmon*/temp*_input"):
            val = self._read_int(temp_input, 0)
            if 20000 <= val <= 115000:
                temp_c = round(val / 1000.0, 1)
                break
        sensors.cpu_temp_c = temp_c

        # Keyboard backlight
        kbd_path = f"{LEDS_DIR}/asus::kbd_backlight"
        if os.path.exists(kbd_path):
            sensors.kbd_brightness = self._read_int(f"{kbd_path}/brightness", 0)
            sensors.kbd_max_brightness = self._read_int(f"{kbd_path}/max_brightness", 3)

        # Screen backlight
        for bl in glob.glob(f"{BACKLIGHT_DIR}/*"):
            max_b = self._read_int(f"{bl}/max_brightness", 0)
            cur_b = self._read_int(f"{bl}/brightness", 0)
            if max_b > 0:
                sensors.screen_max_brightness = max_b
                sensors.screen_brightness = cur_b
                break

        return sensors

    def set_thermal_policy(self, mode: int) -> bool:
        """
        mode: 0 (Balanced), 1 (Turbo), 2 (Silent)
        """
        if mode not in THERMAL_MODES:
            return False
        
        # Try throttle_thermal_policy first
        path = f"{ASUS_NB_WMI}/throttle_thermal_policy"
        ok = self._write_text(path, str(mode))

        # Also sync ACPI platform_profile if supported
        prof_name = PROFILE_NAME_MAP.get(mode)
        if prof_name and os.path.exists(PLATFORM_PROFILE):
            self._write_text(PLATFORM_PROFILE, prof_name)

        return ok

    def set_battery_charge_limit(self, limit: int) -> bool:
        """
        limit: e.g. 60, 80, 100
        """
        limit = max(20, min(100, int(limit)))
        path = f"{POWER_SUPPLY}/BAT0/charge_control_end_threshold"
        return self._write_text(path, str(limit))

    def set_keyboard_backlight(self, level: int) -> bool:
        kbd_path = f"{LEDS_DIR}/asus::kbd_backlight"
        max_b = self._read_int(f"{kbd_path}/max_brightness", 3)
        level = max(0, min(max_b, int(level)))
        return self._write_text(f"{kbd_path}/brightness", str(level))

    def set_screen_brightness(self, percent: int) -> bool:
        percent = max(5, min(100, int(percent)))
        for bl in glob.glob(f"{BACKLIGHT_DIR}/*"):
            max_b = self._read_int(f"{bl}/max_brightness", 0)
            if max_b > 0:
                target_val = int((percent / 100.0) * max_b)
                return self._write_text(f"{bl}/brightness", str(target_val))
        return False

    def get_gpu_mode(self) -> str:
        # Check supergfxctl if available
        try:
            import subprocess
            out = subprocess.check_output(["supergfxctl", "-g"], stderr=subprocess.DEVNULL, timeout=1).decode().strip()
            return out
        except Exception:
            pass
        return "Dedicated / Hybrid"
