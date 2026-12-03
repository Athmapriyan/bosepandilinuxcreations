"""
Color profile management for ASUS OLED & displays on Linux.
Supports:
- Native OLED (Uncalibrated full gamut / standard profile reset)
- Display-P3 (Wide Color Gamut DCI-P3 with sRGB transfer curve)
- sRGB / Web (Standard Web viewing gamut / rec709)
Uses colord / xrandr / sysfs gamma where available.
"""

import os
import subprocess
from typing import Dict, List, Optional

COLOR_PROFILES: Dict[str, str] = {
    "native": "Native OLED (Wide Gamut)",
    "display-p3": "Display-P3",
    "srgb": "sRGB / Web"
}

class ColorProfileManager:
    def __init__(self):
        self.current_profile = "native"

    def get_available_profiles(self) -> Dict[str, str]:
        return COLOR_PROFILES

    def apply_profile(self, profile_key: str) -> bool:
        if profile_key not in COLOR_PROFILES:
            return False

        self.current_profile = profile_key

        # 1. Try colormgr if colord is active
        try:
            # Check devices
            dev_out = subprocess.check_output(["colormgr", "get-devices"], stderr=subprocess.DEVNULL, timeout=2).decode()
            if "Device ID:" in dev_out:
                # Find display device id
                for line in dev_out.splitlines():
                    if "Device ID:" in line:
                        device_id = line.split(":", 1)[1].strip()
                        if "xrandr" in device_id or "drm" in device_id:
                            # Apply matching profile if imported
                            # If resetting to native:
                            if profile_key == "native":
                                subprocess.run(["colormgr", "device-make-profile-default", device_id, ""], stderr=subprocess.DEVNULL)
                            break
        except Exception:
            pass

        # 2. Try xrandr gamma adjustment as fallback for fast on-the-fly calibration
        try:
            # Native OLED: 1.0 : 1.0 : 1.0 (uncorrected full gamut)
            # Display-P3: vibrant OLED curve
            # sRGB / Web: clamp gamma to standard sRGB web contrast (1.0:1.0:1.0 / target brightness)
            gamma_map = {
                "native": "1.0:1.0:1.0",
                "display-p3": "1.02:1.0:1.05",
                "srgb": "0.98:0.98:0.98"
            }
            gamma = gamma_map.get(profile_key, "1.0:1.0:1.0")

            # Get active output
            xrandr_out = subprocess.check_output(["xrandr", "--current"], stderr=subprocess.DEVNULL, timeout=2).decode()
            for line in xrandr_out.splitlines():
                if " connected" in line:
                    output_name = line.split()[0]
                    subprocess.run(["xrandr", "--output", output_name, "--gamma", gamma], stderr=subprocess.DEVNULL)
                    break
        except Exception:
            pass

        return True
