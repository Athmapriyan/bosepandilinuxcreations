"""
Floating Top Bar / Overlay for G-Helper Linux.
Presents a compact, non-intrusive floating bar at the top of the screen
displaying real-time CPU temp, Fans, Mode, Battery % and quick toggles.
"""

import gi
gi.require_version('Gtk', '4.0')
gi.require_version('GLib', '2.0')
from gi.repository import Gtk, GLib, Gdk

from ghelper.hardware import AsusHardware
from ghelper.config import ConfigManager

OVERLAY_CSS = """
window {
    background-color: transparent;
}
.overlay-bar {
    background: rgba(22, 22, 30, 0.94);
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: 14px;
    padding: 6px 16px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
    margin-top: 6px;
}
.overlay-badge {
    font-size: 0.72rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    padding: 3px 8px;
    border-radius: 6px;
    background: linear-gradient(135deg, #e83e3e 0%, #aa1a1a 100%);
    color: #ffffff;
}
.overlay-item {
    padding: 0 4px;
}
.overlay-label {
    font-size: 0.68rem;
    font-weight: 600;
    color: #8c8fa8;
    text-transform: uppercase;
}
.overlay-text {
    font-size: 0.82rem;
    font-weight: 600;
    color: #ffffff;
}
.overlay-temp {
    color: #ff9452;
}
.overlay-bat {
    color: #4ade80;
}
.overlay-btn {
    padding: 4px 10px;
    border-radius: 7px;
    font-size: 0.75rem;
    font-weight: 600;
    background-color: #2e2e42;
    color: #e2e4f0;
    border: 1px solid rgba(255, 255, 255, 0.1);
    transition: all 120ms ease;
}
.overlay-btn:hover {
    background-color: #3f3f58;
    color: #ffffff;
    border-color: rgba(255, 255, 255, 0.25);
}
.overlay-btn:active {
    transform: scale(0.96);
}
"""

class TopBarOverlay(Gtk.Window):
    def __init__(self, hardware: AsusHardware, config: ConfigManager, on_open_main=None):
        super().__init__()
        self.hw = hardware
        self.config = config
        self.on_open_main = on_open_main

        self.set_title("G-Helper Overlay")
        self.set_decorated(False)
        self.set_resizable(False)

        # Center horizontally at the top
        self.set_valign(Gtk.Align.START)
        self.set_halign(Gtk.Align.CENTER)

        self._load_css()
        self._build_ui()

        # Update loop every 2 seconds
        GLib.timeout_add_seconds(2, self._update_overlay)
        self._update_overlay()

    def _load_css(self):
        provider = Gtk.CssProvider()
        provider.load_from_data(OVERLAY_CSS.encode("utf-8"))
        display = Gdk.Display.get_default()
        if display:
            Gtk.StyleContext.add_provider_for_display(
                display, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION
            )

    def _build_ui(self):
        container = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=14)
        container.add_css_class("overlay-bar")
        self.set_child(container)

        # Brand badge
        brand_lbl = Gtk.Label(label="ROG")
        brand_lbl.add_css_class("overlay-badge")
        container.append(brand_lbl)

        # Mode item
        item_mode = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=1)
        item_mode.add_css_class("overlay-item")
        lbl_mode_title = Gtk.Label(label="MODE", xalign=0)
        lbl_mode_title.add_css_class("overlay-label")
        self.lbl_mode = Gtk.Label(label="--", xalign=0)
        self.lbl_mode.add_css_class("overlay-text")
        item_mode.append(lbl_mode_title)
        item_mode.append(self.lbl_mode)
        container.append(item_mode)

        # CPU Temp item
        item_temp = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=1)
        item_temp.add_css_class("overlay-item")
        lbl_temp_title = Gtk.Label(label="CPU TEMP", xalign=0)
        lbl_temp_title.add_css_class("overlay-label")
        self.lbl_temp = Gtk.Label(label="--°C", xalign=0)
        self.lbl_temp.add_css_class("overlay-text")
        self.lbl_temp.add_css_class("overlay-temp")
        item_temp.append(lbl_temp_title)
        item_temp.append(self.lbl_temp)
        container.append(item_temp)

        # Fan item
        item_fan = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=1)
        item_fan.add_css_class("overlay-item")
        lbl_fan_title = Gtk.Label(label="FAN", xalign=0)
        lbl_fan_title.add_css_class("overlay-label")
        self.lbl_fan = Gtk.Label(label="-- RPM", xalign=0)
        self.lbl_fan.add_css_class("overlay-text")
        item_fan.append(lbl_fan_title)
        item_fan.append(self.lbl_fan)
        container.append(item_fan)

        # Battery item
        item_bat = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=1)
        item_bat.add_css_class("overlay-item")
        lbl_bat_title = Gtk.Label(label="BATTERY", xalign=0)
        lbl_bat_title.add_css_class("overlay-label")
        self.lbl_bat = Gtk.Label(label="--%", xalign=0)
        self.lbl_bat.add_css_class("overlay-text")
        self.lbl_bat.add_css_class("overlay-bat")
        item_bat.append(lbl_bat_title)
        item_bat.append(self.lbl_bat)
        container.append(item_bat)

        # Quick Mode Toggle Button
        btn_mode = Gtk.Button(label="Cycle Mode")
        btn_mode.add_css_class("overlay-btn")
        btn_mode.set_valign(Gtk.Align.CENTER)
        btn_mode.connect("clicked", self._cycle_mode)
        container.append(btn_mode)

        # Open Control Center
        if self.on_open_main:
            btn_open = Gtk.Button(label="Open Panel")
            btn_open.add_css_class("overlay-btn")
            btn_open.set_valign(Gtk.Align.CENTER)
            btn_open.connect("clicked", lambda b: self.on_open_main())
            container.append(btn_open)

    def _cycle_mode(self, btn):
        s = self.hw.get_sensors()
        next_mode = {0: 1, 1: 2, 2: 0}.get(s.thermal_policy, 0)
        self.hw.set_thermal_policy(next_mode)
        self._update_overlay()

    def _update_overlay(self) -> bool:
        s = self.hw.get_sensors()
        self.lbl_mode.set_label(f"{s.thermal_policy_name}")
        self.lbl_temp.set_label(f"{s.cpu_temp_c}°C" if s.cpu_temp_c else "--°C")
        self.lbl_fan.set_label(f"{s.fan1_rpm} RPM" if s.fan1_rpm is not None else "0 RPM")
        ac_mark = " ⚡" if s.is_ac_online else ""
        self.lbl_bat.set_label(f"{s.battery_percentage}%{ac_mark}")
        return True

