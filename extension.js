// extension.js - Touchscreen Toggle GNOME Extension
// Compatible with GNOME Shell 45, 46, 47, 48, 49, and 50 (Wayland & X11)

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import { Extension, gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as QuickSettings from 'resource:///org/gnome/shell/ui/quickSettings.js';

// D-Bus Interface for external CLI or custom scripts
const TouchscreenToggleIface = `
<node>
  <interface name="org.gnome.Shell.Extensions.TouchscreenToggle">
    <method name="Toggle">
      <arg type="b" direction="out" name="enabled"/>
    </method>
    <method name="SetEnabled">
      <arg type="b" direction="in" name="enabled"/>
    </method>
    <method name="GetStatus">
      <arg type="b" direction="out" name="enabled"/>
      <arg type="s" direction="out" name="deviceName"/>
    </method>
    <signal name="StateChanged">
      <arg type="b" name="enabled"/>
    </signal>
  </interface>
</node>`;

// Quick Settings Toggle Tile
const TouchscreenQuickToggle = GObject.registerClass(
class TouchscreenQuickToggle extends QuickSettings.QuickMenuToggle {
    _init(extension) {
        super._init({
            title: _('Touchscreen'),
            subtitle: _('Enabled'),
            icon_name: 'input-touchscreen-symbolic',
            toggle_mode: true,
        });

        this._extension = extension;

        this.menu.setHeader('input-touchscreen-symbolic', _('Touchscreen'), '');

        // Hardware info item
        this._deviceInfoItem = new PopupMenu.PopupMenuItem(_('Hardware: Detecting…'), {
            reactive: false,
            style_class: 'touchscreen-device-info-label',
        });
        this.menu.addMenuItem(this._deviceInfoItem);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // Block finger touch switch
        this._fingerTouchSwitch = new PopupMenu.PopupSwitchMenuItem(_('Block Finger Touch'), true);
        this._fingerTouchSwitch.connect('toggled', (item, state) => {
            this._extension.settings.set_boolean('block-touch', state);
        });
        this.menu.addMenuItem(this._fingerTouchSwitch);

        // Block stylus switch
        this._stylusSwitch = new PopupMenu.PopupSwitchMenuItem(_('Block Stylus / Pen'), false);
        this._stylusSwitch.connect('toggled', (item, state) => {
            this._extension.settings.set_boolean('block-stylus', state);
        });
        this.menu.addMenuItem(this._stylusSwitch);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // Preferences item
        const prefsItem = new PopupMenu.PopupMenuItem(_('Touchscreen Settings…'));
        prefsItem.connect('activate', () => {
            this._extension.openPreferences();
        });
        this.menu.addMenuItem(prefsItem);

        // Clicking toggle button
        this.connect('clicked', () => {
            this._extension.toggle();
        });
    }

    updateState(enabled, blockTouch, blockStylus, deviceName, icon) {
        this.checked = enabled;
        this.subtitle = enabled ? _('Enabled') : _('Disabled');
        if (icon) {
            this.gicon = icon;
        } else {
            this.icon_name = enabled ? 'touchscreen-enabled-symbolic' : 'touchscreen-disabled-symbolic';
        }

        if (this._deviceInfoItem) {
            this._deviceInfoItem.label.text = deviceName
                ? _('Hardware: %s').format(deviceName)
                : _('Hardware: Direct Touchscreen');
        }

        if (this._fingerTouchSwitch) {
            this._fingerTouchSwitch.setToggleState(blockTouch);
        }

        if (this._stylusSwitch) {
            this._stylusSwitch.setToggleState(blockStylus);
        }
    }
});

// Quick Settings System Indicator Wrapper
const TouchscreenIndicator = GObject.registerClass(
class TouchscreenIndicator extends QuickSettings.SystemIndicator {
    _init(extension) {
        super._init();
        this._extension = extension;

        this.quickToggle = new TouchscreenQuickToggle(extension);
        this.quickSettingsItems.push(this.quickToggle);
    }
});

// Standalone Top Bar Panel Button (1-Click Toggle)
const TouchscreenPanelButton = GObject.registerClass(
class TouchscreenPanelButton extends PanelMenu.Button {
    _init(extension) {
        super._init(0.0, 'Touchscreen Toggle', false);
        this._extension = extension;

        this._icon = new St.Icon({
            icon_name: 'input-touchscreen-symbolic',
            style_class: 'system-status-icon touchscreen-toggle-indicator-icon',
        });
        this.add_child(this._icon);

        this.connect('button-press-event', (actor, event) => {
            const button = event.get_button();
            if (button === 1) { // Left-click: Toggle
                this._extension.toggle();
                return Clutter.EVENT_STOP;
            } else if (button === 3) { // Right-click: Preferences
                this._extension.openPreferences();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
    }

    updateState(touchscreenEnabled, showIndicator, alwaysShow, icon) {
        if (!showIndicator) {
            this.visible = false;
            return;
        }

        if (icon) {
            this._icon.gicon = icon;
        } else {
            this._icon.icon_name = touchscreenEnabled
                ? 'touchscreen-enabled-symbolic'
                : 'touchscreen-disabled-symbolic';
        }

        if (alwaysShow) {
            this.visible = true;
        } else {
            // Show only when disabled as a warning/indicator
            this.visible = !touchscreenEnabled;
        }
    }
});

export default class TouchscreenToggleExtension extends Extension {
    enable() {
        this.settings = this.getSettings();

        this._filterId = 0;
        this._detectedTouchscreenName = '';
        this._touchDeviceNodes = new Set();
        this._stylusDeviceNodes = new Set();

        this._initIcons();
        this._detectHardwareDevices();
        this._setupClutterFilter();
        this._setupKeybinding();
        this._setupDBus();

        // Setup Quick Settings indicator
        if (QuickSettings && Main.panel.statusArea.quickSettings?.addExternalIndicator) {
            this._indicator = new TouchscreenIndicator(this);
            Main.panel.statusArea.quickSettings.addExternalIndicator(this._indicator);
        }

        // Setup Standalone Panel Button
        this._panelButton = new TouchscreenPanelButton(this);
        Main.panel.addToStatusArea('touchscreen-toggle', this._panelButton, 1, 'right');

        // Watch settings changes
        this._settingsSignals = [];
        const watchKey = (key, callback) => {
            const id = this.settings.connect(`changed::${key}`, callback);
            this._settingsSignals.push(id);
        };

        watchKey('touchscreen-enabled', () => this._syncState(true));
        watchKey('block-touch', () => this._syncState(false));
        watchKey('block-stylus', () => this._syncState(false));
        watchKey('show-quick-toggle', () => this._syncVisibility());
        watchKey('show-panel-indicator', () => this._syncState(false));
        watchKey('panel-indicator-always', () => this._syncState(false));
        watchKey('toggle-shortcut', () => {
            this._setupKeybinding();
        });

        // Watch seat device add/remove
        const seat = Clutter.get_default_backend()?.get_default_seat?.();
        if (seat) {
            seat.connectObject(
                'device-added', () => this._detectHardwareDevices(),
                'device-removed', () => this._detectHardwareDevices(),
                this
            );
        }

        // Initial state sync
        this._syncState(false);
        this._syncVisibility();
    }

    disable() {
        // Remove Clutter event filter
        if (this._filterId) {
            try {
                Clutter.event_remove_filter(this._filterId);
            } catch (e) {
                console.error('[TouchscreenToggle] Error removing event filter:', e);
            }
            this._filterId = 0;
        }

        // Disconnect stage and seat objects
        global.stage?.disconnectObject(this);
        const seat = Clutter.get_default_backend()?.get_default_seat?.();
        seat?.disconnectObject(this);

        // Remove keybindings
        try {
            Main.wm.removeKeybinding('toggle-shortcut');
        } catch (e) {
            // ignore if not registered
        }

        // Unexport DBus
        if (this._dbusImpl) {
            try {
                this._dbusImpl.unexport();
            } catch (e) {
                console.error('[TouchscreenToggle] Error unexporting DBus:', e);
            }
            this._dbusImpl = null;
        }

        // Clean up UI widgets
        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }

        if (this._panelButton) {
            this._panelButton.destroy();
            this._panelButton = null;
        }

        // Disconnect settings
        if (this._settingsSignals) {
            for (const id of this._settingsSignals) {
                this.settings.disconnect(id);
            }
            this._settingsSignals = [];
        }

        this.settings = null;
        this._touchDeviceNodes.clear();
        this._stylusDeviceNodes.clear();
    }

    toggle() {
        const current = this.settings.get_boolean('touchscreen-enabled');
        this.settings.set_boolean('touchscreen-enabled', !current);
    }

    setEnabled(enabled) {
        this.settings.set_boolean('touchscreen-enabled', !!enabled);
    }

    getStatus() {
        return [
            this.settings.get_boolean('touchscreen-enabled'),
            this._detectedTouchscreenName || 'Touchscreen'
        ];
    }

    _initIcons() {
        try {
            const iconsPath = GLib.build_filenamev([this.path, 'icons']);
            const theme = St.IconTheme?.get_for_display?.(global.display);
            if (theme?.add_search_path) {
                theme.add_search_path(iconsPath);
            }

            const enabledSvg = GLib.build_filenamev([this.path, 'icons', 'hicolor', 'scalable', 'status', 'touchscreen-enabled-symbolic.svg']);
            const disabledSvg = GLib.build_filenamev([this.path, 'icons', 'hicolor', 'scalable', 'status', 'touchscreen-disabled-symbolic.svg']);

            this._iconEnabled = Gio.FileIcon.new(Gio.File.new_for_path(enabledSvg));
            this._iconDisabled = Gio.FileIcon.new(Gio.File.new_for_path(disabledSvg));
        } catch (e) {
            console.error('[TouchscreenToggle] Icon initialization error:', e);
            this._iconEnabled = null;
            this._iconDisabled = null;
        }
    }

    _detectHardwareDevices() {
        this._touchDeviceNodes.clear();
        this._stylusDeviceNodes.clear();
        this._detectedTouchscreenName = '';

        // 1. Inspect Clutter input devices
        const seat = Clutter.get_default_backend()?.get_default_seat?.();
        const devices = seat?.list_devices?.() || [];

        for (const dev of devices) {
            const type = dev.get_device_type();
            const name = dev.get_device_name() || '';
            const node = dev.get_device_node?.() || '';
            const lower = name.toLowerCase();

            // Ignore standard keyboards and touchpads
            if (type === Clutter.InputDeviceType.TOUCHPAD_DEVICE ||
                type === Clutter.InputDeviceType.KEYBOARD_DEVICE ||
                lower.includes('touchpad') || lower.includes('trackpoint')) {
                continue;
            }

            if (type === Clutter.InputDeviceType.TOUCHSCREEN_DEVICE ||
                lower.includes('touchscreen') || lower.includes('touch screen') ||
                lower.includes('2575:092e') || lower.includes('wdht1f01')) {
                if (lower.includes('stylus') || lower.includes('pen') || type === Clutter.InputDeviceType.PEN_DEVICE) {
                    if (node) this._stylusDeviceNodes.add(node);
                } else {
                    if (node) this._touchDeviceNodes.add(node);
                    if (!this._detectedTouchscreenName)
                        this._detectedTouchscreenName = name;
                }
            } else if (type === Clutter.InputDeviceType.PEN_DEVICE ||
                       type === Clutter.InputDeviceType.TABLET_DEVICE ||
                       lower.includes('stylus') || lower.includes('pen')) {
                if (node) this._stylusDeviceNodes.add(node);
            }
        }

        // 2. Parse /proc/bus/input/devices for exact Linux input nodes if needed
        try {
            const [ok, contents] = GLib.file_get_contents('/proc/bus/input/devices');
            if (ok) {
                const text = new TextDecoder().decode(contents);
                const blocks = text.split('\n\n');
                for (const block of blocks) {
                    if (!block.trim()) continue;
                    const lines = block.split('\n');
                    let name = '';
                    let handlers = '';
                    let isDirect = false;

                    for (const line of lines) {
                        if (line.startsWith('N: Name=')) {
                            name = line.substring(8).replace(/"/g, '').trim();
                        } else if (line.startsWith('H: Handlers=')) {
                            handlers = line.substring(12).trim();
                        } else if (line.startsWith('B: PROP=')) {
                            const val = parseInt(line.substring(8).trim(), 16);
                            if (val & 2) isDirect = true;
                        }
                    }

                    const lower = name.toLowerCase();
                    if (lower.includes('touchpad') || lower.includes('keyboard'))
                        continue;

                    const isStylus = lower.includes('stylus') || lower.includes('pen');
                    const isTouch = isDirect || lower.includes('touchscreen') || lower.includes('touch screen') ||
                                    lower.includes('2575:092e') || lower.includes('wdht1f01');

                    if (isTouch || isStylus) {
                        const eventMatch = handlers.match(/event\d+/);
                        const devNode = eventMatch ? `/dev/input/${eventMatch[0]}` : '';

                        if (isStylus) {
                            if (devNode) this._stylusDeviceNodes.add(devNode);
                        } else {
                            if (devNode) this._touchDeviceNodes.add(devNode);
                            if (!this._detectedTouchscreenName)
                                this._detectedTouchscreenName = name;
                        }
                    }
                }
            }
        } catch (e) {
            // procfs fallback
        }
    }

    _setupClutterFilter() {
        if (this._filterId) return;

        // Native Clutter event filter - captures raw events before Clutter routes them
        this._filterId = Clutter.event_add_filter(null, (event) => {
            try {
                const enabled = this.settings?.get_boolean('touchscreen-enabled') ?? true;
                if (enabled) {
                    return Clutter.EVENT_PROPAGATE;
                }
                return this._filterEvent(event);
            } catch (e) {
                console.error('[TouchscreenToggle] Filter exception:', e);
                return Clutter.EVENT_PROPAGATE;
            }
        });

        // Stage captured-event as secondary layer
        global.stage.connectObject('captured-event', (actor, event) => {
            const enabled = this.settings?.get_boolean('touchscreen-enabled') ?? true;
            if (!enabled && this._filterEvent(event) === Clutter.EVENT_STOP) {
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        }, this);
    }

    _filterEvent(event) {
        const type = event.type();
        const blockTouch = this.settings?.get_boolean('block-touch') ?? true;
        const blockStylus = this.settings?.get_boolean('block-stylus') ?? false;

        // 1. Direct touch sequence events
        if (type === Clutter.EventType.TOUCH_BEGIN ||
            type === Clutter.EventType.TOUCH_UPDATE ||
            type === Clutter.EventType.TOUCH_END ||
            type === Clutter.EventType.TOUCH_CANCEL) {
            if (blockTouch)
                return Clutter.EVENT_STOP;
        }

        // 2. Query source device and event device
        const srcDev = event.get_source_device?.();
        const dev = event.get_device?.();

        if (blockTouch) {
            if (this._isTouchDevice(srcDev) || this._isTouchDevice(dev)) {
                return Clutter.EVENT_STOP;
            }
        }

        if (blockStylus) {
            if (this._isStylusDevice(srcDev) || this._isStylusDevice(dev)) {
                return Clutter.EVENT_STOP;
            }
        }

        return Clutter.EVENT_PROPAGATE;
    }

    _isTouchDevice(dev) {
        if (!dev) return false;

        const type = dev.get_device_type?.();

        // Never filter touchpad, mouse, or keyboard
        if (type === Clutter.InputDeviceType.TOUCHPAD_DEVICE ||
            type === Clutter.InputDeviceType.KEYBOARD_DEVICE) {
            return false;
        }

        const name = (dev.get_device_name?.() || '').toLowerCase();
        if (name.includes('touchpad') || name.includes('trackpoint') || name.includes('mouse')) {
            return false;
        }

        // Touchscreen classification
        if (type === Clutter.InputDeviceType.TOUCHSCREEN_DEVICE) {
            return true;
        }

        const node = dev.get_device_node?.();
        if (node && this._touchDeviceNodes.has(node)) {
            return true;
        }

        if (name.includes('touchscreen') || name.includes('touch screen') ||
            name.includes('2575:092e') || name.includes('wdht1f01')) {
            if (name.includes('stylus') || name.includes('pen')) {
                return false;
            }
            return true;
        }

        return false;
    }

    _isStylusDevice(dev) {
        if (!dev) return false;

        const type = dev.get_device_type?.();
        if (type === Clutter.InputDeviceType.PEN_DEVICE ||
            type === Clutter.InputDeviceType.ERASER_DEVICE ||
            type === Clutter.InputDeviceType.TABLET_DEVICE) {
            return true;
        }

        const node = dev.get_device_node?.();
        if (node && this._stylusDeviceNodes.has(node)) {
            return true;
        }

        const name = (dev.get_device_name?.() || '').toLowerCase();
        if (name.includes('stylus') || name.includes('pen') || name.includes('wacom')) {
            return true;
        }

        return false;
    }

    _setupKeybinding() {
        try {
            Main.wm.removeKeybinding('toggle-shortcut');
        } catch (e) {
            // ignore
        }

        const shortcuts = this.settings.get_strv('toggle-shortcut');
        if (shortcuts && shortcuts.length > 0 && shortcuts[0]) {
            Main.wm.addKeybinding(
                'toggle-shortcut',
                this.settings,
                Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
                Shell.ActionMode.ALL,
                () => this.toggle()
            );
        }
    }

    _setupDBus() {
        try {
            const ifaceInfo = Gio.DBusNodeInfo.new_for_xml(TouchscreenToggleIface).interfaces[0];
            this._dbusImpl = Gio.DBusExportedObject.wrapJSObject(ifaceInfo, this);
            this._dbusImpl.export(Gio.DBus.session, '/org/gnome/Shell/Extensions/TouchscreenToggle');
        } catch (e) {
            console.error('[TouchscreenToggle] DBus setup error:', e);
            this._dbusImpl = null;
        }
    }

    _syncState(userTriggered = false) {
        if (!this.settings) return;

        const enabled = this.settings.get_boolean('touchscreen-enabled');
        const blockTouch = this.settings.get_boolean('block-touch');
        const blockStylus = this.settings.get_boolean('block-stylus');
        const showIndicator = this.settings.get_boolean('show-panel-indicator');
        const alwaysShow = this.settings.get_boolean('panel-indicator-always');

        const activeIcon = enabled ? this._iconEnabled : this._iconDisabled;

        // Update Quick Settings
        this._indicator?.quickToggle?.updateState(
            enabled,
            blockTouch,
            blockStylus,
            this._detectedTouchscreenName,
            activeIcon
        );

        // Update Standalone Panel Button
        this._panelButton?.updateState(
            enabled,
            showIndicator,
            alwaysShow,
            activeIcon
        );

        // Emit DBus signal
        if (this._dbusImpl) {
            try {
                this._dbusImpl.emit_signal('StateChanged', new GLib.Variant('(b)', [enabled]));
            } catch (e) {
                // ignore
            }
        }

        // Show OSD notification when state changed by user action
        if (userTriggered) {
            this._showOsd(enabled);
        }
    }

    _syncVisibility() {
        if (!this.settings) return;
        const showQuick = this.settings.get_boolean('show-quick-toggle');
        if (this._indicator?.quickToggle) {
            this._indicator.quickToggle.visible = showQuick;
        }
    }

    _showOsd(enabled) {
        if (!this.settings?.get_boolean('show-osd'))
            return;

        try {
            const icon = enabled ? this._iconEnabled : this._iconDisabled;
            const iconToUse = icon || Gio.ThemedIcon.new_with_default_fallbacks(
                enabled ? 'input-touchscreen-symbolic' : 'touch-disabled-symbolic'
            );
            const label = enabled ? _('Touchscreen On') : _('Touchscreen Off');

            if (Main.osdWindowManager?.showAll) {
                Main.osdWindowManager.showAll(iconToUse, label, null, null);
            } else if (Main.osdWindowManager?.show) {
                Main.osdWindowManager.show(-1, iconToUse, label);
            }
        } catch (e) {
            console.error('[TouchscreenToggle] OSD display error:', e);
        }
    }

    // DBus interface methods called remotely:
    Toggle() {
        this.toggle();
        return this.settings.get_boolean('touchscreen-enabled');
    }

    SetEnabled(enabled) {
        this.setEnabled(enabled);
    }

    GetStatus() {
        return this.getStatus();
    }
}

