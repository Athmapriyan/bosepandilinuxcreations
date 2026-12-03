"""
Configuration management for G-Helper Linux.
Stores user settings in ~/.config/ghelper/config.json
compatible with standard key-value conventions.
"""

import json
import os
from typing import Any, Dict

# Workspace config fallback if ~/.config is read-only
WORKSPACE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PRIMARY_CONFIG = os.path.expanduser("~/.config/ghelper/config.json")
FALLBACK_CONFIG = os.path.join(WORKSPACE_DIR, "config.json")

DEFAULT_CONFIG: Dict[str, Any] = {
    "performance_mode": 0,          # 0: Balanced, 1: Turbo, 2: Silent
    "charge_limit": 80,             # 60, 80, 100
    "keyboard_brightness": 1,       # 0..3
    "auto_switch_modes": True,      # Auto switch mode on AC plug/unplug
    "ac_mode": 1,                   # Turbo when plugged in
    "battery_mode": 2,              # Silent when on battery
    "polling_interval_sec": 3,
    "color_profile": "native",      # native, display-p3, srgb
    "enable_overlay": False
}

class ConfigManager:
    def __init__(self, path: str = PRIMARY_CONFIG):
        self.path = path
        self.data: Dict[str, Any] = dict(DEFAULT_CONFIG)
        self.load()

    def load(self):
        # Try loading fallback first if it has local modifications, then primary
        paths_to_try = [FALLBACK_CONFIG, self.path] if os.path.exists(FALLBACK_CONFIG) else [self.path, FALLBACK_CONFIG]
        for p in paths_to_try:
            if os.path.exists(p):
                try:
                    with open(p, "r", encoding="utf-8") as f:
                        loaded = json.load(f)
                        self.data.update(loaded)
                        break
                except Exception:
                    pass

    def save(self):
        # Try saving to primary path, otherwise save to fallback
        for p in [self.path, FALLBACK_CONFIG]:
            try:
                os.makedirs(os.path.dirname(p), exist_ok=True)
                with open(p, "w", encoding="utf-8") as f:
                    json.dump(self.data, f, indent=4)
                return
            except Exception:
                continue

    def get(self, key: str, default: Any = None) -> Any:
        return self.data.get(key, default)

    def set(self, key: str, value: Any):
        self.data[key] = value
        self.save()

