"""
StatusNotifierItem (SNI / AppIndicator) implementation over DBus via Gio.
Provides standard system tray icon and context menu across modern Linux desktop
environments (GNOME, KDE Plasma, XFCE, Sway, Hyprland, etc.) without requiring
libappindicator binaries.
"""

from gi.repository import Gio, GLib
from typing import Callable, Dict, Any, Optional

SNI_XML = """
<node>
  <interface name="org.kde.StatusNotifierItem">
    <property name="Category" type="s" access="read"/>
    <property name="Id" type="s" access="read"/>
    <property name="Title" type="s" access="read"/>
    <property name="Status" type="s" access="read"/>
    <property name="IconName" type="s" access="read"/>
    <property name="IconThemePath" type="s" access="read"/>
    <property name="Menu" type="o" access="read"/>
    <method name="ContextMenu">
      <arg type="i" name="x" direction="in"/>
      <arg type="i" name="y" direction="in"/>
    </method>
    <method name="Activate">
      <arg type="i" name="x" direction="in"/>
      <arg type="i" name="y" direction="in"/>
    </method>
    <method name="SecondaryActivate">
      <arg type="i" name="x" direction="in"/>
      <arg type="i" name="y" direction="in"/>
    </method>
    <method name="Scroll">
      <arg type="i" name="delta" direction="in"/>
      <arg type="s" name="orientation" direction="in"/>
    </method>
    <signal name="NewTitle"/>
    <signal name="NewIcon"/>
    <signal name="NewAttentionIcon"/>
    <signal name="NewOverlayIcon"/>
    <signal name="NewToolTip"/>
    <signal name="NewStatus">
      <arg type="s" name="status"/>
    </signal>
  </interface>
</node>
"""

class StatusNotifierTray:
    def __init__(self, on_activate: Optional[Callable[[], None]] = None):
        self.on_activate = on_activate
        self.conn: Optional[Gio.DBusConnection] = None
        self.owner_id = 0
        self.node_info = Gio.DBusNodeInfo.new_for_xml(SNI_XML)
        self.interface_info = self.node_info.interfaces[0]

        try:
            self.conn = Gio.bus_get_sync(Gio.BusType.SESSION, None)
            if self.conn:
                self._register_dbus()
        except Exception as e:
            print(f"[Tray] Notice: Failed to connect to DBus session: {e}")

    def _register_dbus(self):
        try:
            self.conn.register_object(
                "/StatusNotifierItem",
                self.interface_info,
                self._handle_method_call,
                self._handle_get_property,
                None
            )
            # Register with StatusNotifierWatcher if available
            self.conn.call(
                "org.kde.StatusNotifierWatcher",
                "/StatusNotifierWatcher",
                "org.kde.StatusNotifierWatcher",
                "RegisterStatusNotifierItem",
                GLib.Variant("(s)", ("/StatusNotifierItem",)),
                None,
                Gio.DBusCallFlags.NONE,
                -1,
                None,
                None
            )
        except Exception:
            pass

    def _handle_method_call(self, connection, sender, object_path, interface_name, method_name, parameters, invocation):
        if method_name == "Activate":
            if self.on_activate:
                GLib.idle_add(self.on_activate)
            invocation.return_value(None)
        elif method_name in ("ContextMenu", "SecondaryActivate", "Scroll"):
            invocation.return_value(None)

    def _handle_get_property(self, connection, sender, object_path, interface_name, property_name):
        if property_name == "Category":
            return GLib.Variant("s", "Hardware")
        elif property_name == "Id":
            return GLib.Variant("s", "ghelper-linux")
        elif property_name == "Title":
            return GLib.Variant("s", "G-Helper")
        elif property_name == "Status":
            return GLib.Variant("s", "Active")
        elif property_name == "IconName":
            return GLib.Variant("s", "preferences-system")
        elif property_name == "IconThemePath":
            return GLib.Variant("s", "")
        elif property_name == "Menu":
            return GLib.Variant("o", "/NO_DBUSMENU")
        return None
