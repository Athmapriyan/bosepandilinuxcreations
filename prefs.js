// prefs.js - Preferences for Touchscreen Toggle Extension

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import { ExtensionPreferences, gettext as _ } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class TouchscreenTogglePreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        window.set_default_size(640, 520);

        const page = new Adw.PreferencesPage({
            title: _('Settings'),
            icon_name: 'input-touchscreen-symbolic',
        });
        window.add(page);

        // --- Group 1: Input Control ---
        const inputGroup = new Adw.PreferencesGroup({
            title: _('Input Control'),
            description: _('Configure which input hardware features are silenced when the touchscreen is turned off.'),
        });
        page.add(inputGroup);

        const blockTouchRow = new Adw.SwitchRow({
            title: _('Block Finger Touch'),
            subtitle: _('Ignore finger taps, pinches, and multi-touch gestures on the screen'),
        });
        settings.bind('block-touch', blockTouchRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        inputGroup.add(blockTouchRow);

        const blockStylusRow = new Adw.SwitchRow({
            title: _('Block Pen / Stylus'),
            subtitle: _('Also disable stylus/pen inputs when touchscreen is turned off. Keep disabled to draw with pen while resting palm on screen.'),
        });
        settings.bind('block-stylus', blockStylusRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        inputGroup.add(blockStylusRow);

        // --- Group 2: Display & Indicators ---
        const uiGroup = new Adw.PreferencesGroup({
            title: _('Indicators & Feedback'),
            description: _('Customize where toggle controls and status indicators appear in GNOME.'),
        });
        page.add(uiGroup);

        const quickToggleRow = new Adw.SwitchRow({
            title: _('Show in Quick Settings'),
            subtitle: _('Display a Touchscreen toggle tile in the top-right Quick Settings menu'),
        });
        settings.bind('show-quick-toggle', quickToggleRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        uiGroup.add(quickToggleRow);

        const panelIndicatorRow = new Adw.SwitchRow({
            title: _('Show Top Panel Indicator'),
            subtitle: _('Show a touchscreen status icon in the top bar panel'),
        });
        settings.bind('show-panel-indicator', panelIndicatorRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        uiGroup.add(panelIndicatorRow);

        const panelAlwaysRow = new Adw.SwitchRow({
            title: _('Always Show Panel Icon'),
            subtitle: _('Keep the panel icon visible even when touchscreen is active (otherwise only shown when disabled)'),
        });
        settings.bind('panel-indicator-always', panelAlwaysRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        uiGroup.add(panelAlwaysRow);

        // Bind sensitivity of panelAlwaysRow to panelIndicatorRow
        panelIndicatorRow.bind_property(
            'active',
            panelAlwaysRow,
            'sensitive',
            GObject.BindingFlags.SYNC_CREATE
        );

        const osdRow = new Adw.SwitchRow({
            title: _('Show On-Screen Display (OSD)'),
            subtitle: _('Show a centered visual popup notification when the touchscreen state is changed'),
        });
        settings.bind('show-osd', osdRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        uiGroup.add(osdRow);

        // --- Group 3: Keyboard Shortcut ---
        const shortcutGroup = new Adw.PreferencesGroup({
            title: _('Keyboard Shortcut'),
            description: _('Toggle the touchscreen globally using a keyboard hotkey.'),
        });
        page.add(shortcutGroup);

        const shortcutRow = new Adw.ActionRow({
            title: _('Toggle Shortcut'),
            subtitle: _('Current shortcut: Super + Alt + T'),
        });

        const shortcutLabel = new Gtk.ShortcutLabel({
            accelerator: settings.get_strv('toggle-shortcut')[0] || '<Super><Alt>t',
            valign: Gtk.Align.CENTER,
        });

        settings.connect('changed::toggle-shortcut', () => {
            const sc = settings.get_strv('toggle-shortcut')[0] || '';
            shortcutLabel.set_accelerator(sc);
            shortcutRow.set_subtitle(sc ? `Current shortcut: ${sc}` : _('No shortcut assigned'));
        });

        shortcutRow.add_suffix(shortcutLabel);
        shortcutGroup.add(shortcutRow);

        // --- Group 4: Hardware Information ---
        const hwGroup = new Adw.PreferencesGroup({
            title: _('Hardware Detection'),
            description: _('Detected touchscreen devices on your system.'),
        });
        page.add(hwGroup);

        const devices = this._detectInputDevices();
        if (devices.length > 0) {
            for (const d of devices) {
                const row = new Adw.ActionRow({
                    title: d.name,
                    subtitle: d.type ? `${d.type} (${d.handler || 'event'})` : (d.handler || 'Input Device'),
                });
                const icon = new Gtk.Image({
                    icon_name: d.isStylus ? 'accessories-pen-symbolic' : 'input-touchscreen-symbolic',
                    valign: Gtk.Align.CENTER,
                });
                row.add_prefix(icon);
                hwGroup.add(row);
            }
        } else {
            const emptyRow = new Adw.ActionRow({
                title: _('Generic Touchscreen Compatible'),
                subtitle: _('Will intercept standard Wayland/Clutter touch events automatically'),
            });
            hwGroup.add(emptyRow);
        }
    }

    _detectInputDevices() {
        const detected = [];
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
                            if (val & 2) { // INPUT_PROP_DIRECT
                                isDirect = true;
                            }
                        }
                    }

                    const lower = name.toLowerCase();
                    const isStylus = lower.includes('stylus') || lower.includes('pen');
                    const isTouch = isDirect || lower.includes('touchscreen') || lower.includes('touch screen') ||
                                    lower.includes('2575:092e') || lower.includes('wdht1f01');

                    if ((isTouch || isStylus) && !lower.includes('touchpad')) {
                        detected.push({
                            name,
                            handler: handlers,
                            type: isStylus ? _('Stylus / Pen Device') : _('Direct Touchscreen'),
                            isStylus,
                        });
                    }
                }
            }
        } catch (e) {
            console.error('Error parsing /proc/bus/input/devices:', e);
        }
        return detected;
    }
}
