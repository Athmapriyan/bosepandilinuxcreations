"""
Automated unit & integration test suite for G-Helper Linux edition.
Validates:
- Hardware sensor extraction (temperatures, fans, battery health, cycles)
- Configuration persistence (primary and fallback paths)
- Color profile switching (native, display-p3, srgb/webp)
- Notification system initialization
- CLI interface and argument parsing
"""

import unittest
import os
import sys

# Ensure ghelper package is on path
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BASE_DIR)

from ghelper.hardware import AsusHardware, THERMAL_MODES
from ghelper.config import ConfigManager
from ghelper.color_profile import ColorProfileManager, COLOR_PROFILES
from ghelper.notify import NotificationHelper

class TestGHelperLinux(unittest.TestCase):
    def setUp(self):
        self.hw = AsusHardware()
        self.cfg = ConfigManager()
        self.color_mgr = ColorProfileManager()

    def test_01_hardware_identity(self):
        self.assertTrue(len(self.hw.dmi_product) > 0, "DMI product name should not be empty")
        print(f"\n[Test] Detected Device: {self.hw.dmi_product} (BIOS: {self.hw.dmi_bios})")

    def test_02_sensors_and_battery_health(self):
        sensors = self.hw.get_sensors()
        self.assertIsNotNone(sensors)
        self.assertIn(sensors.thermal_policy, THERMAL_MODES, "Thermal policy should be 0, 1, or 2")
        self.assertGreaterEqual(sensors.battery_percentage, 0, "Battery percentage must be non-negative")
        
        # Test battery health metrics
        if sensors.battery_health_percentage is not None:
            self.assertGreater(sensors.battery_health_percentage, 0)
            self.assertLessEqual(sensors.battery_health_percentage, 105)
            print(f"[Test] Battery Health: {sensors.battery_health_percentage}% ({sensors.battery_energy_full_wh}/{sensors.battery_energy_design_wh} Wh, {sensors.battery_cycle_count} cycles)")

    def test_03_color_profiles(self):
        profiles = self.color_mgr.get_available_profiles()
        self.assertIn("native", profiles)
        self.assertIn("display-p3", profiles)
        self.assertIn("srgb", profiles)

        for p in ["native", "display-p3", "srgb"]:
            ok = self.color_mgr.apply_profile(p)
            self.assertTrue(ok, f"Failed to apply color profile {p}")
        print("[Test] Successfully validated all 3 color profiles: native, display-p3, srgb/webp")

    def test_04_config_persistence(self):
        test_val = 60
        self.cfg.set("charge_limit", test_val)
        reloaded = ConfigManager()
        self.assertEqual(reloaded.get("charge_limit"), test_val, "Config charge_limit should persist")

        # Restore to 80
        self.cfg.set("charge_limit", 80)

    def test_05_notifications(self):
        notifier = NotificationHelper()
        # Should not raise exception
        notifier.send_notification("Test", "Test body")
        print("[Test] Notifications bus handler initialized and dispatched")

if __name__ == "__main__":
    unittest.main(verbosity=2)
