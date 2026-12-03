"""
Desktop integration helper for G-Helper Linux.
Implements org.freedesktop.Notifications via Gio D-Bus.
"""

from typing import Optional
from gi.repository import Gio, GLib

class NotificationHelper:
    def __init__(self):
        self.conn: Optional[Gio.DBusConnection] = None
        try:
            self.conn = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        except Exception:
            pass

    def send_notification(self, title: str, message: str, icon_name: str = "dialog-information"):
        if not self.conn:
            return
        try:
            parameters = GLib.Variant(
                "(susssasa{sv}i)",
                (
                    "G-Helper",                      # app_name
                    0,                               # replaces_id
                    icon_name,                       # app_icon
                    title,                           # summary
                    message,                         # body
                    [],                              # actions
                    {},                              # hints
                    3000                             # timeout (ms)
                )
            )
            self.conn.call_sync(
                "org.freedesktop.Notifications",
                "/org/freedesktop/Notifications",
                "org.freedesktop.Notifications",
                "Notify",
                parameters,
                None,
                Gio.DBusCallFlags.NONE,
                1000,
                None
            )
        except Exception:
            pass

