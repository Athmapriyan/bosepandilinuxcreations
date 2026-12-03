"""
GTK4 User Interface for G-Helper Linux.
Presents a sleek, responsive native control center matching G-Helper's
compact styling and instant toggles.
"""

import gi
gi.require_version('Gtk', '4.0')
gi.require_version('GLib', '2.0')
from gi.repository import Gtk, GLib, Gdk
from typing import Optional

from ghelper.hardware import AsusHardware, THERMAL_MODES
from ghelper.config import ConfigManager
from ghelper.notify import NotificationHelper
from ghelper.color_profile import ColorProfileManager, COLOR_PROFILES
from ghelper.overlay import TopBarOverlay

CSS_STYLING = """
window {
    background-color: #1a1a22;
    color: #e4e4ed;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
}

/* Custom smooth dark scrollbar */
scrollbar {
    background-color: transparent;
    transition: all 200ms ease;
}
scrollbar slider {
    min-width: 6px;
    min-height: 24px;
    border-radius: 10px;
    background-color: rgba(255, 255, 255, 0.15);
}
scrollbar slider:hover {
    background-color: rgba(255, 255, 255, 0.3);
}

.header-box {
    padding: 16px 20px;
    background: linear-gradient(180deg, #252532 0%, #1e1e28 100%);
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}
.title-label {
    font-size: 1.15rem;
    font-weight: 700;
    letter-spacing: -0.01em;
    color: #ffffff;
}
.subtitle-label {
    font-size: 0.8rem;
    color: #9396ab;
    margin-top: 2px;
}

.section-card {
    background-color: #23232f;
    border-radius: 12px;
    padding: 14px 16px;
    margin: 8px 16px;
    border: 1px solid rgba(255, 255, 255, 0.06);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
}
.section-title {
    font-size: 0.78rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: #9aa3c4;
    margin-bottom: 10px;
}

.mode-btn {
    padding: 9px 12px;
    border-radius: 8px;
    font-size: 0.85rem;
    font-weight: 600;
    border: 1px solid rgba(255, 255, 255, 0.08);
    background-color: #2c2c3b;
    color: #cfd2e3;
    transition: all 150ms ease;
}
.mode-btn:hover {
    background-color: #38384b;
    color: #ffffff;
    border-color: rgba(255, 255, 255, 0.18);
}
.mode-btn:active {
    transform: scale(0.98);
}

.mode-btn-active-silent {
    background: linear-gradient(180deg, #1f7d59 0%, #165b40 100%);
    color: #ffffff;
    border: 1px solid #2bc48d;
    box-shadow: 0 0 12px rgba(43, 196, 141, 0.35);
}
.mode-btn-active-balanced {
    background: linear-gradient(180deg, #256bb2 0%, #1c4e82 100%);
    color: #ffffff;
    border: 1px solid #3b8fe3;
    box-shadow: 0 0 12px rgba(59, 143, 227, 0.35);
}
.mode-btn-active-turbo {
    background: linear-gradient(180deg, #b83333 0%, #872323 100%);
    color: #ffffff;
    border: 1px solid #e84d4d;
    box-shadow: 0 0 12px rgba(232, 77, 77, 0.35);
}

.stat-label {
    font-size: 0.85rem;
    color: #a8aaba;
}
.stat-value {
    font-weight: 700;
    font-size: 1.05rem;
    color: #ffffff;
}
.stat-unit {
    font-size: 0.76rem;
    color: #8c8fa6;
    line-height: 1.4;
}

scale trough {
    background-color: #2f2f40;
    border-radius: 6px;
    min-height: 8px;
}
scale highlight {
    background: linear-gradient(90deg, #3b8fe3 0%, #68b0f7 100%);
    border-radius: 6px;
    min-height: 8px;
}
scale slider {
    background-color: #ffffff;
    border-radius: 50%;
    min-width: 18px;
    min-height: 18px;
    margin: -5px;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.4);
}
scale slider:hover {
    transform: scale(1.12);
}
"""

class GHelperWindow(Gtk.ApplicationWindow):
    def __init__(self, app: Gtk.Application, hardware: AsusHardware, config: ConfigManager):
        super().__init__(application=app, title="G-Helper Linux")
        self.hw = hardware
        self.config = config
        self.notifier = NotificationHelper()
        self.color_mgr = ColorProfileManager()
        self.overlay_win: Optional[TopBarOverlay] = None
        self.last_ac_state: Optional[bool] = None
        self.set_default_size(430, 680)
        self.set_resizable(True)

        self._load_css()
        self._build_ui()

        # Polling timer for sensors and auto-switching
        GLib.timeout_add_seconds(self.config.get("polling_interval_sec", 3), self._on_tick)
        self._update_telemetry()

    def _load_css(self):
        provider = Gtk.CssProvider()
        provider.load_from_data(CSS_STYLING.encode("utf-8"))
        display = Gdk.Display.get_default()
        if display:
            Gtk.StyleContext.add_provider_for_display(
                display, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION
            )

    def _build_ui(self):
        # Outer wrapper
        outer_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        self.set_child(outer_box)

        # Header (Fixed at top)
        header = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2)
        header.add_css_class("header-box")
        title = Gtk.Label(label="G-Helper", xalign=0)
        title.add_css_class("title-label")
        subtitle = Gtk.Label(label=f"{self.hw.dmi_product} • {self.hw.dmi_bios}", xalign=0)
        subtitle.add_css_class("subtitle-label")
        header.append(title)
        header.append(subtitle)
        outer_box.append(header)

        # ScrolledWindow container for responsive high-DPI and laptop screen scaling
        scrolled = Gtk.ScrolledWindow()
        scrolled.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        scrolled.set_vexpand(True)
        scrolled.set_hexpand(True)
        outer_box.append(scrolled)

        main_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
        main_box.set_margin_top(8)
        main_box.set_margin_bottom(12)
        scrolled.set_child(main_box)

        # 1. Performance / Thermal Modes
        perf_card = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        perf_card.add_css_class("section-card")
        perf_title = Gtk.Label(label="PERFORMANCE MODES", xalign=0)
        perf_title.add_css_class("section-title")
        perf_card.append(perf_title)

        mode_box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        mode_box.set_homogeneous(True)

        self.btn_silent = Gtk.Button(label="Silent")
        self.btn_silent.add_css_class("mode-btn")
        self.btn_silent.connect("clicked", lambda b: self._set_mode(2))

        self.btn_balanced = Gtk.Button(label="Balanced")
        self.btn_balanced.add_css_class("mode-btn")
        self.btn_balanced.connect("clicked", lambda b: self._set_mode(0))

        self.btn_turbo = Gtk.Button(label="Turbo")
        self.btn_turbo.add_css_class("mode-btn")
        self.btn_turbo.connect("clicked", lambda b: self._set_mode(1))

        mode_box.append(self.btn_silent)
        mode_box.append(self.btn_balanced)
        mode_box.append(self.btn_turbo)
        perf_card.append(mode_box)
        main_box.append(perf_card)

        # 2. Hardware Live Telemetry (Sensors)
        tele_card = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        tele_card.add_css_class("section-card")
        tele_title = Gtk.Label(label="LIVE SENSORS", xalign=0)
        tele_title.add_css_class("section-title")
        tele_card.append(tele_title)

        grid = Gtk.Grid()
        grid.set_column_spacing(24)
        grid.set_row_spacing(6)

        # Temp
        lbl_temp_name = Gtk.Label(label="CPU Temp", xalign=0)
        lbl_temp_name.add_css_class("stat-label")
        self.lbl_temp_val = Gtk.Label(label="-- °C", xalign=1)
        self.lbl_temp_val.add_css_class("stat-value")
        grid.attach(lbl_temp_name, 0, 0, 1, 1)
        grid.attach(self.lbl_temp_val, 1, 0, 1, 1)

        # Fan 1
        lbl_fan1_name = Gtk.Label(label="CPU Fan", xalign=0)
        lbl_fan1_name.add_css_class("stat-label")
        self.lbl_fan1_val = Gtk.Label(label="-- RPM", xalign=1)
        self.lbl_fan1_val.add_css_class("stat-value")
        grid.attach(lbl_fan1_name, 0, 1, 1, 1)
        grid.attach(self.lbl_fan1_val, 1, 1, 1, 1)

        # Fan 2
        lbl_fan2_name = Gtk.Label(label="GPU/Aux Fan", xalign=0)
        lbl_fan2_name.add_css_class("stat-label")
        self.lbl_fan2_val = Gtk.Label(label="-- RPM", xalign=1)
        self.lbl_fan2_val.add_css_class("stat-value")
        grid.attach(lbl_fan2_name, 0, 2, 1, 1)
        grid.attach(self.lbl_fan2_val, 1, 2, 1, 1)

        tele_card.append(grid)
        main_box.append(tele_card)

        # 3. Battery Health & Limit
        bat_card = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        bat_card.add_css_class("section-card")
        bat_title = Gtk.Label(label="BATTERY HEALTH & CHARGE LIMIT", xalign=0)
        bat_title.add_css_class("section-title")
        bat_card.append(bat_title)

        bat_status_box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=12)
        self.lbl_battery = Gtk.Label(label="Battery: --%", xalign=0)
        self.lbl_battery.set_hexpand(True)
        bat_status_box.append(self.lbl_battery)
        bat_card.append(bat_status_box)

        # Battery Health metrics line
        self.lbl_health = Gtk.Label(label="Health: --% | Capacity: -- / -- Wh | Cycles: --", xalign=0)
        self.lbl_health.add_css_class("stat-unit")
        bat_card.append(self.lbl_health)

        # Limit Buttons: 60%, 80%, 100%
        limit_box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        limit_box.set_homogeneous(True)
        self.btn_limit_60 = Gtk.Button(label="60%")
        self.btn_limit_60.add_css_class("mode-btn")
        self.btn_limit_60.connect("clicked", lambda b: self._set_charge_limit(60))

        self.btn_limit_80 = Gtk.Button(label="80%")
        self.btn_limit_80.add_css_class("mode-btn")
        self.btn_limit_80.connect("clicked", lambda b: self._set_charge_limit(80))

        self.btn_limit_100 = Gtk.Button(label="100%")
        self.btn_limit_100.add_css_class("mode-btn")
        self.btn_limit_100.connect("clicked", lambda b: self._set_charge_limit(100))

        limit_box.append(self.btn_limit_60)
        limit_box.append(self.btn_limit_80)
        limit_box.append(self.btn_limit_100)
        bat_card.append(limit_box)
        main_box.append(bat_card)

        # 4. Color Gamut / Profile Switcher
        color_card = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        color_card.add_css_class("section-card")
        color_title = Gtk.Label(label="DISPLAY COLOR PROFILE (OLED / GAMUT)", xalign=0)
        color_title.add_css_class("section-title")
        color_card.append(color_title)

        color_box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        color_box.set_homogeneous(True)

        self.btn_prof_oled = Gtk.Button(label="Native OLED")
        self.btn_prof_oled.add_css_class("mode-btn")
        self.btn_prof_oled.connect("clicked", lambda b: self._set_color_profile("native"))

        self.btn_prof_p3 = Gtk.Button(label="Display-P3")
        self.btn_prof_p3.add_css_class("mode-btn")
        self.btn_prof_p3.connect("clicked", lambda b: self._set_color_profile("display-p3"))

        self.btn_prof_web = Gtk.Button(label="sRGB / Web")
        self.btn_prof_web.add_css_class("mode-btn")
        self.btn_prof_web.connect("clicked", lambda b: self._set_color_profile("srgb"))

        color_box.append(self.btn_prof_oled)
        color_box.append(self.btn_prof_p3)
        color_box.append(self.btn_prof_web)
        color_card.append(color_box)
        main_box.append(color_card)

        # 4. Keyboard Backlight
        kbd_card = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        kbd_card.add_css_class("section-card")
        kbd_title = Gtk.Label(label="KEYBOARD BACKLIGHT", xalign=0)
        kbd_title.add_css_class("section-title")
        kbd_card.append(kbd_title)

        kbd_box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        kbd_box.set_homogeneous(True)
        for lvl in range(4):
            btn = Gtk.Button(label=f"Level {lvl}" if lvl > 0 else "Off")
            btn.add_css_class("mode-btn")
            btn.connect("clicked", lambda b, l=lvl: self._set_kbd_backlight(l))
            kbd_box.append(btn)
        kbd_card.append(kbd_box)
        main_box.append(kbd_card)

        # 5. Display Brightness Slider
        disp_card = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        disp_card.add_css_class("section-card")
        disp_title = Gtk.Label(label="SCREEN BRIGHTNESS", xalign=0)
        disp_title.add_css_class("section-title")
        disp_card.append(disp_title)

        sensors = self.hw.get_sensors()
        cur_pct = int((sensors.screen_brightness / max(1, sensors.screen_max_brightness)) * 100)
        self.slider_bright = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 10, 100, 5)
        self.slider_bright.set_value(cur_pct)
        self.slider_bright.set_draw_value(True)
        self.slider_bright.connect("value-changed", self._on_screen_slider_changed)
        disp_card.append(self.slider_bright)
        main_box.append(disp_card)

        # 6. Automatic AC / Battery Profile Switching Toggle
        auto_card = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        auto_card.add_css_class("section-card")
        auto_title = Gtk.Label(label="AUTOMATION & OVERLAY", xalign=0)
        auto_title.add_css_class("section-title")
        auto_card.append(auto_title)

        auto_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=12)
        auto_lbl = Gtk.Label(label="Auto-switch mode on AC / Battery", xalign=0)
        auto_lbl.set_hexpand(True)
        self.switch_auto = Gtk.Switch()
        self.switch_auto.set_active(self.config.get("auto_switch_modes", True))
        self.switch_auto.connect("notify::active", self._on_auto_switch_toggled)
        auto_row.append(auto_lbl)
        auto_row.append(self.switch_auto)
        auto_card.append(auto_row)

        overlay_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=12)
        overlay_lbl = Gtk.Label(label="Top Bar Floating Overlay", xalign=0)
        overlay_lbl.set_hexpand(True)
        self.switch_overlay = Gtk.Switch()
        self.switch_overlay.set_active(self.config.get("enable_overlay", False))
        self.switch_overlay.connect("notify::active", self._on_overlay_toggled)
        overlay_row.append(overlay_lbl)
        overlay_row.append(self.switch_overlay)
        auto_card.append(overlay_row)

        main_box.append(auto_card)

    def _set_mode(self, mode: int, notify: bool = False):
        self.hw.set_thermal_policy(mode)
        self.config.set("performance_mode", mode)
        self._update_telemetry()
        if notify:
            mode_name = THERMAL_MODES.get(mode, "Unknown")
            self.notifier.send_notification("G-Helper Profile", f"Switched to {mode_name} Mode")

    def _set_charge_limit(self, limit: int):
        self.hw.set_battery_charge_limit(limit)
        self.config.set("charge_limit", limit)
        self._update_telemetry()
        self.notifier.send_notification("Battery Charge Limit", f"Charge threshold set to {limit}%")

    def _set_kbd_backlight(self, level: int):
        self.hw.set_keyboard_backlight(level)
        self.config.set("keyboard_brightness", level)
        self._update_telemetry()

    def _on_screen_slider_changed(self, scale: Gtk.Scale):
        val = int(scale.get_value())
        self.hw.set_screen_brightness(val)

    def _set_color_profile(self, profile_key: str):
        self.color_mgr.apply_profile(profile_key)
        self.config.set("color_profile", profile_key)
        self._update_telemetry()
        prof_name = COLOR_PROFILES.get(profile_key, profile_key)
        self.notifier.send_notification("Color Profile", f"Applied: {prof_name}")

    def _on_overlay_toggled(self, switch: Gtk.Switch, param):
        enabled = switch.get_active()
        self.config.set("enable_overlay", enabled)
        if enabled:
            if not self.overlay_win:
                self.overlay_win = TopBarOverlay(self.hw, self.config, on_open_main=self.present)
            self.overlay_win.present()
        else:
            if self.overlay_win:
                self.overlay_win.hide()

    def _on_auto_switch_toggled(self, switch: Gtk.Switch, param):
        self.config.set("auto_switch_modes", switch.get_active())

    def _update_telemetry(self):
        s = self.hw.get_sensors()

        # Update Thermal Buttons
        self.btn_silent.remove_css_class("mode-btn-active-silent")
        self.btn_balanced.remove_css_class("mode-btn-active-balanced")
        self.btn_turbo.remove_css_class("mode-btn-active-turbo")

        if s.thermal_policy == 2:
            self.btn_silent.add_css_class("mode-btn-active-silent")
        elif s.thermal_policy == 0:
            self.btn_balanced.add_css_class("mode-btn-active-balanced")
        elif s.thermal_policy == 1:
            self.btn_turbo.add_css_class("mode-btn-active-turbo")

        # Telemetry
        self.lbl_temp_val.set_label(f"{s.cpu_temp_c}°C" if s.cpu_temp_c else "-- °C")
        self.lbl_fan1_val.set_label(f"{s.fan1_rpm} RPM" if s.fan1_rpm is not None else "-- RPM")
        self.lbl_fan2_val.set_label(f"{s.fan2_rpm} RPM" if s.fan2_rpm is not None else "-- RPM")

        # Battery
        ac_str = "Plugged In (AC)" if s.is_ac_online else "On Battery"
        self.lbl_battery.set_label(f"Battery: {s.battery_percentage}% ({s.battery_status}, {ac_str}) | Limit: {s.charge_limit}%")

        # Battery Health metrics
        health_str = f"{s.battery_health_percentage}%" if s.battery_health_percentage else "--%"
        wh_str = f"{s.battery_energy_full_wh} / {s.battery_energy_design_wh} Wh" if s.battery_energy_full_wh else "-- Wh"
        cycle_str = str(s.battery_cycle_count) if s.battery_cycle_count is not None else "--"
        self.lbl_health.set_label(f"Health: {health_str} • Capacity: {wh_str} • Cycles: {cycle_str}")

        # Highlight charge limit button
        for btn, val in [(self.btn_limit_60, 60), (self.btn_limit_80, 80), (self.btn_limit_100, 100)]:
            btn.remove_css_class("mode-btn-active-balanced")
            if s.charge_limit == val:
                btn.add_css_class("mode-btn-active-balanced")

        # Highlight active color profile button
        current_prof = self.config.get("color_profile", "native")
        self.btn_prof_oled.remove_css_class("mode-btn-active-balanced")
        self.btn_prof_p3.remove_css_class("mode-btn-active-balanced")
        self.btn_prof_web.remove_css_class("mode-btn-active-balanced")

        if current_prof == "native":
            self.btn_prof_oled.add_css_class("mode-btn-active-balanced")
        elif current_prof == "display-p3":
            self.btn_prof_p3.add_css_class("mode-btn-active-balanced")
        elif current_prof == "srgb":
            self.btn_prof_web.add_css_class("mode-btn-active-balanced")

    def _on_tick(self) -> bool:
        s = self.hw.get_sensors()

        # Handle AC / Battery auto-switching like G-Helper Windows
        if self.config.get("auto_switch_modes", True):
            if self.last_ac_state is not None and self.last_ac_state != s.is_ac_online:
                target_mode = self.config.get("ac_mode", 1) if s.is_ac_online else self.config.get("battery_mode", 2)
                self._set_mode(target_mode, notify=True)
            self.last_ac_state = s.is_ac_online

        self._update_telemetry()
        return True

