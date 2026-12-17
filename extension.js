/**
 * SysMon Lite v6 (v2.0.0) – Rust-backed GNOME Shell top-bar monitor
 *
 * All telemetry (/proc, /sys polling & deltas) runs asynchronously inside the
 * native Rust binary `bin/sysmon-core` over a persistent stdin/stdout pipe.
 * This GJS module renders the clean monochrome top bar and compact dropdown.
 */

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

const METRICS = [
    { key: 'cpu',   title: 'CPU',         short: 'C',   long: 'CPU' },
    { key: 'ram',   title: 'Memory',      short: 'R',   long: 'RAM' },
    { key: 'gpu',   title: 'GPU',         short: 'G',   long: 'GPU' },
    { key: 'temp',  title: 'Temperature', short: 'T',   long: 'TEMP' },
    { key: 'fan',   title: 'Fans',        short: 'F',   long: 'FAN' },
    { key: 'watts', title: 'Power',       short: 'W',   long: 'PWR' },
    { key: 'net',   title: 'Network',     short: 'N',   long: 'NET' },
    { key: 'bat',   title: 'Battery',     short: 'B',   long: 'BAT' },
];

function formatRate(bytesPerSec, compact) {
    if (!Number.isFinite(bytesPerSec) || bytesPerSec < 0)
        return compact ? '0K' : '0 KB/s';
    if (bytesPerSec < 1024)
        return compact ? `${bytesPerSec}B` : `${bytesPerSec} B/s`;
    const kb = bytesPerSec / 1024;
    if (kb < 1024)
        return compact ? `${kb.toFixed(kb < 10 ? 1 : 0)}K` : `${kb.toFixed(1)} KB/s`;
    const mb = kb / 1024;
    if (mb < 1024)
        return compact ? `${mb.toFixed(1)}M` : `${mb.toFixed(2)} MB/s`;
    const gb = mb / 1024;
    return compact ? `${gb.toFixed(1)}G` : `${gb.toFixed(2)} GB/s`;
}

function formatTemp(tempC, unit) {
    if (tempC < 0)
        return '--';
    if (unit === 'F')
        return `${Math.round((tempC * 9) / 5 + 32)}°F`;
    return `${tempC}°C`;
}

function setProfile(profile) {
    try {
        const proc = Gio.Subprocess.new(
            ['pkexec', 'bash', '-c', `echo "${profile}" > /sys/firmware/acpi/platform_profile`],
            Gio.SubprocessFlags.NONE
        );
        proc.wait_async(null, null);
    } catch (e) {
        log(`SysMon Lite: failed to set profile: ${e.message}`);
    }
}

export default class SysMonLiteExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._isDestroyed = false;
        this._lastData = null;
        this._labels = {};
        this._fallbackLabel = null;
        this._dropdownRows = {};
        this._profileBtns = {};
        this._profileBuilt = false;
        this._settingSignals = [];
        this._proc = null;
        this._stdinStream = null;
        this._stdoutStream = null;
        this._cancellable = null;

        this._buildUI();
        this._connectSettings();
        this._startWorker();
    }

    _buildUI() {
        this._indicator = new PanelMenu.Button(0.0, 'SysMon Lite', false);

        const box = new St.BoxLayout({ style_class: 'panel-status-menu-box sysmon-container' });
        for (const m of METRICS) {
            const lbl = new St.Label({
                y_align: Clutter.ActorAlign.CENTER,
                style_class: 'sysmon-label',
                visible: false,
            });
            this._labels[m.key] = lbl;
            box.add_child(lbl);
        }

        this._fallbackLabel = new St.Label({
            text: 'SysMon',
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'sysmon-label',
            visible: false,
        });
        box.add_child(this._fallbackLabel);

        this._indicator.add_child(box);

        // Build compact dropdown
        const menu = this._indicator.menu;

        const headerItem = new PopupMenu.PopupBaseMenuItem({ reactive: false, can_focus: false });
        headerItem.add_child(new St.Label({
            text: 'System Stats',
            style_class: 'sysmon-popup-header',
            x_expand: true,
        }));
        menu.addMenuItem(headerItem);
        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        for (const m of METRICS) {
            const row = new PopupMenu.PopupBaseMenuItem({ reactive: false, can_focus: false });
            const lbl = new St.Label({
                text: m.title,
                style_class: 'sysmon-popup-row-label',
                x_expand: true,
                y_align: Clutter.ActorAlign.CENTER,
            });
            const val = new St.Label({
                text: '--',
                style_class: 'sysmon-popup-row-value',
                y_align: Clutter.ActorAlign.CENTER,
            });
            row.add_child(lbl);
            row.add_child(val);
            menu.addMenuItem(row);
            this._dropdownRows[m.key] = { row, val };
        }

        // Performance profile section (shown only when choices exist)
        this._profileSep = new PopupMenu.PopupSeparatorMenuItem();
        menu.addMenuItem(this._profileSep);

        this._profileHeader = new PopupMenu.PopupBaseMenuItem({ reactive: false, can_focus: false });
        this._profileHeader.add_child(new St.Label({
            text: 'Power Profile',
            style_class: 'sysmon-popup-section',
            x_expand: true,
        }));
        menu.addMenuItem(this._profileHeader);

        this._profileRow = new PopupMenu.PopupBaseMenuItem({ reactive: false, can_focus: false });
        this._profileBox = new St.BoxLayout({ style_class: 'sysmon-profile-box', x_expand: true });
        this._profileRow.add_child(this._profileBox);
        menu.addMenuItem(this._profileRow);

        this._profileSep.hide();
        this._profileHeader.hide();
        this._profileRow.hide();

        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // Compact Display Options submenu for marking Top Bar & Dropdown items
        const displayMenu = new PopupMenu.PopupSubMenuMenuItem('Configure Visibility');
        this._visibilitySwitches = {};
        for (const m of METRICS) {
            const topKey = `topbar-${m.key}`;
            const dropKey = `dropdown-${m.key}`;

            const topSwitch = new PopupMenu.PopupSwitchMenuItem(
                `Top Bar: ${m.title}`,
                this._settings.get_boolean(topKey)
            );
            topSwitch.connect('toggled', (_item, state) => {
                this._settings.set_boolean(topKey, state);
            });
            displayMenu.menu.addMenuItem(topSwitch);

            const dropSwitch = new PopupMenu.PopupSwitchMenuItem(
                `Dropdown: ${m.title}`,
                this._settings.get_boolean(dropKey)
            );
            dropSwitch.connect('toggled', (_item, state) => {
                this._settings.set_boolean(dropKey, state);
            });
            displayMenu.menu.addMenuItem(dropSwitch);

            this._visibilitySwitches[topKey] = topSwitch;
            this._visibilitySwitches[dropKey] = dropSwitch;
        }
        menu.addMenuItem(displayMenu);

        const prefsItem = new PopupMenu.PopupMenuItem('Preferences...');
        prefsItem.connect('activate', () => this.openPreferences());
        menu.addMenuItem(prefsItem);

        this._addToPanel();
        this._applyFontSize();
    }

    _addToPanel() {
        const pos = this._settings.get_string('panel-position');
        const order = this._settings.get_int('panel-order');
        Main.panel.addToStatusArea('sysmon-lite', this._indicator, order, pos);
    }

    _repositionPanel() {
        if (!this._indicator)
            return;
        const container = this._indicator.container;
        const parent = container.get_parent();
        if (parent)
            parent.remove_child(container);

        const pos = this._settings.get_string('panel-position');
        const order = this._settings.get_int('panel-order');
        const boxes = {
            left: Main.panel._leftBox,
            center: Main.panel._centerBox,
            right: Main.panel._rightBox,
        };
        const target = boxes[pos] || Main.panel._centerBox;
        const clamped = Math.max(0, Math.min(order, target.get_n_children()));
        target.insert_child_at_index(container, clamped);
    }

    _connectSettings() {
        const onRenderSetting = () => {
            this._applyFontSize();
            this._syncVisibilitySwitches();
            if (this._lastData)
                this._render(this._lastData);
        };

        for (const m of METRICS) {
            this._settingSignals.push(
                this._settings.connect(`changed::topbar-${m.key}`, onRenderSetting),
                this._settings.connect(`changed::dropdown-${m.key}`, onRenderSetting)
            );
        }

        for (const key of ['compact-mode', 'font-size', 'temp-unit']) {
            this._settingSignals.push(
                this._settings.connect(`changed::${key}`, onRenderSetting)
            );
        }

        for (const key of ['panel-position', 'panel-order']) {
            this._settingSignals.push(
                this._settings.connect(`changed::${key}`, () => this._repositionPanel())
            );
        }

        const sendCmd = (prefix, key, isInt = false) => {
            this._settingSignals.push(
                this._settings.connect(`changed::${key}`, () => {
                    const v = isInt ? this._settings.get_int(key) : this._settings.get_string(key);
                    this._sendWorkerCommand(`${prefix} ${v}\nrefresh\n`);
                })
            );
        };

        sendCmd('interval', 'update-interval', true);
        sendCmd('temp', 'temp-sensor-path');
        sendCmd('gpu', 'gpu-freq-path');
        sendCmd('fan', 'fan-hwmon-path');
        sendCmd('bat', 'battery-path');
    }

    _syncVisibilitySwitches() {
        for (const [key, sw] of Object.entries(this._visibilitySwitches || {})) {
            const want = this._settings.get_boolean(key);
            if (sw.state !== want)
                sw.setToggleState(want);
        }
    }

    _applyFontSize() {
        const fs = this._settings.get_int('font-size');
        const style = `font-size: ${fs}px;`;
        for (const lbl of Object.values(this._labels))
            lbl.set_style(style);
        if (this._fallbackLabel)
            this._fallbackLabel.set_style(style);
    }

    _resolveBinaryPath() {
        const bundled = `${this.path}/bin/sysmon-core`;
        if (GLib.file_test(bundled, GLib.FileTest.IS_EXECUTABLE))
            return bundled;
        const userBin = `${GLib.get_home_dir()}/.local/bin/sysmon-core`;
        if (GLib.file_test(userBin, GLib.FileTest.IS_EXECUTABLE))
            return userBin;
        return 'sysmon-core';
    }

    _startWorker() {
        const bin = this._resolveBinaryPath();
        const interval = Math.max(1, this._settings.get_int('update-interval'));
        const argv = [
            bin,
            '--interval', `${interval}`,
            '--temp', this._settings.get_string('temp-sensor-path'),
            '--gpu', this._settings.get_string('gpu-freq-path'),
            '--fan', this._settings.get_string('fan-hwmon-path'),
            '--bat', this._settings.get_string('battery-path'),
        ];

        try {
            this._cancellable = new Gio.Cancellable();
            this._proc = Gio.Subprocess.new(
                argv,
                Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE
            );
            this._stdinStream = this._proc.get_stdin_pipe();
            this._stdoutStream = new Gio.DataInputStream({
                base_stream: this._proc.get_stdout_pipe(),
            });
            this._readNextLine();
        } catch (e) {
            log(`SysMon Lite: failed to start Rust worker (${bin}): ${e.message}`);
            if (this._fallbackLabel) {
                this._fallbackLabel.set_text('SysMon (err)');
                this._fallbackLabel.show();
            }
        }
    }

    _sendWorkerCommand(cmdText) {
        if (!this._stdinStream || this._isDestroyed)
            return;
        try {
            const bytes = new TextEncoder().encode(cmdText);
            this._stdinStream.write_all_async(bytes, GLib.PRIORITY_DEFAULT, this._cancellable, null);
        } catch (_) {}
    }

    _readNextLine() {
        if (!this._stdoutStream || this._isDestroyed)
            return;

        this._stdoutStream.read_line_async(
            GLib.PRIORITY_DEFAULT,
            this._cancellable,
            (stream, res) => {
                if (this._isDestroyed)
                    return;
                try {
                    const [line] = stream.read_line_finish_utf8(res);
                    if (line === null)
                        return;
                    if (line.trim().length > 0) {
                        const data = JSON.parse(line);
                        this._lastData = data;
                        this._render(data);
                    }
                    this._readNextLine();
                } catch (e) {
                    if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        log(`SysMon Lite: worker read error: ${e.message}`);
                }
            }
        );
    }

    _render(data) {
        const s = this._settings;
        const compact = s.get_boolean('compact-mode');
        const unit = s.get_string('temp-unit');

        const topTexts = {
            cpu: `${compact ? 'C' : 'CPU'} ${data.cpu >= 0 ? data.cpu + '%' : '--'}`,
            ram: `${compact ? 'R' : 'RAM'} ${data.ram_pct >= 0 ? data.ram_pct + '%' : '--'}`,
            gpu: `${compact ? 'G' : 'GPU'} ${data.gpu_cur >= 0 ? data.gpu_cur + 'M' : '--'}`,
            temp: formatTemp(data.temp_c, unit),
            fan: `${compact ? 'F' : 'FAN'} ${Math.max(data.fan1, data.fan2) >= 0 ? Math.max(data.fan1, data.fan2) : '--'}`,
            watts: `${data.watts.toFixed(1)}W`,
            net: `${compact ? '' : 'NET '}↓${formatRate(data.net_rx, true)} ↑${formatRate(data.net_tx, true)}`,
            bat: `${compact ? '' : 'BAT '}${data.bat_pct >= 0 ? data.bat_pct + '%' : '--'}${data.bat_time ? ' ' + data.bat_time : ''}`,
        };

        let anyVisible = false;
        for (const m of METRICS) {
            const showTop = s.get_boolean(`topbar-${m.key}`);
            const lbl = this._labels[m.key];
            if (showTop) {
                lbl.set_text(topTexts[m.key]);
                lbl.show();
                anyVisible = true;
            } else {
                lbl.hide();
            }
        }
        this._fallbackLabel.visible = !anyVisible;

        // Detailed dropdown values
        const ramUsedGB = (data.ram_used_mb / 1024).toFixed(1);
        const ramTotalGB = (data.ram_total_mb / 1024).toFixed(1);

        let fanDetail = '--';
        if (data.fan1 >= 0 || data.fan2 >= 0) {
            const parts = [];
            if (data.fan1 >= 0) parts.push(`${data.fan1_label}: ${data.fan1}`);
            if (data.fan2 >= 0) parts.push(`${data.fan2_label}: ${data.fan2}`);
            fanDetail = `${parts.join('  ')} RPM`;
        }

        let batDetail = data.bat_pct >= 0 ? `${data.bat_pct}% ${data.bat_status}` : '--';
        if (data.bat_time)
            batDetail += ` · ${data.bat_time}`;
        if (data.wh_full > 0)
            batDetail += ` (${data.wh_now.toFixed(1)}/${data.wh_full.toFixed(1)} Wh)`;

        const netIface = data.net_iface ? ` (${data.net_iface})` : '';
        const dropTexts = {
            cpu: data.cpu >= 0 ? `${data.cpu}%` : '--',
            ram: data.ram_pct >= 0 ? `${ramUsedGB} / ${ramTotalGB} GB (${data.ram_pct}%)` : '--',
            gpu: data.gpu_cur >= 0 ? `${data.gpu_cur} / ${data.gpu_max} MHz` : '--',
            temp: formatTemp(data.temp_c, unit),
            fan: fanDetail,
            watts: `${data.watts.toFixed(1)} W`,
            net: `↓ ${formatRate(data.net_rx, false)}  ↑ ${formatRate(data.net_tx, false)}${netIface}`,
            bat: batDetail,
        };

        for (const m of METRICS) {
            const entry = this._dropdownRows[m.key];
            if (!entry)
                continue;
            if (s.get_boolean(`dropdown-${m.key}`)) {
                entry.val.set_text(dropTexts[m.key]);
                entry.row.show();
            } else {
                entry.row.hide();
            }
        }

        // Power profile buttons
        if (Array.isArray(data.profiles) && data.profiles.length > 0) {
            if (!this._profileBuilt) {
                this._buildProfileButtons(data.profiles);
                this._profileBuilt = true;
            }
            this._profileSep.show();
            this._profileHeader.show();
            this._profileRow.show();
            for (const [name, btn] of Object.entries(this._profileBtns)) {
                btn.style_class = name === data.profile
                    ? 'sysmon-profile-btn sysmon-profile-btn-active'
                    : 'sysmon-profile-btn sysmon-profile-btn-inactive';
            }
        } else {
            this._profileSep.hide();
            this._profileHeader.hide();
            this._profileRow.hide();
        }
    }

    _buildProfileButtons(choices) {
        this._profileBox.destroy_all_children();
        this._profileBtns = {};
        for (const profile of choices) {
            const btn = new St.Button({
                label: profile,
                style_class: 'sysmon-profile-btn sysmon-profile-btn-inactive',
                can_focus: true,
                x_expand: true,
            });
            btn.connect('clicked', () => {
                setProfile(profile);
                GLib.timeout_add(GLib.PRIORITY_DEFAULT, 600, () => {
                    if (!this._isDestroyed)
                        this._sendWorkerCommand('refresh\n');
                    return GLib.SOURCE_REMOVE;
                });
            });
            this._profileBox.add_child(btn);
            this._profileBtns[profile] = btn;
        }
    }

    disable() {
        this._isDestroyed = true;

        for (const id of this._settingSignals) {
            try { this._settings.disconnect(id); } catch (_) {}
        }
        this._settingSignals = [];

        if (this._stdinStream) {
            try {
                this._stdinStream.write_all(new TextEncoder().encode('quit\n'), null);
                this._stdinStream.close(null);
            } catch (_) {}
            this._stdinStream = null;
        }

        if (this._cancellable) {
            this._cancellable.cancel();
            this._cancellable = null;
        }

        if (this._stdoutStream) {
            try { this._stdoutStream.close(null); } catch (_) {}
            this._stdoutStream = null;
        }

        if (this._proc) {
            try { this._proc.force_exit(); } catch (_) {}
            this._proc = null;
        }

        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }

        this._labels = {};
        this._fallbackLabel = null;
        this._dropdownRows = {};
        this._profileBtns = {};
        this._visibilitySwitches = {};
        this._lastData = null;
        this._settings = null;
    }
}
