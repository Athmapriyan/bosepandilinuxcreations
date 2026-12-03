/**
 * SysMon Lite v5 – GNOME Shell top-bar system monitor
 *
 * Top bar:  CPU% · RAM% · GPU MHz · Temp · Fan RPM · Watts · Battery time
 * Popup:    Clean detail view with per-metric rows, inline toggle
 *           switches to show/hide each metric, ASUS performance profile
 *           switcher (quiet / balanced / performance), trackpad scroll /
 *           speed calibration slider, and full-system balanced transparency
 *           with dynamic background blur toggle.
 *
 * Zero external dependencies — reads /proc, /sys directly.
 */

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import { Slider } from 'resource:///org/gnome/shell/ui/slider.js';

import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

// ═══════════════════════════════════════════════════════════════════════════
// Helpers
// ═══════════════════════════════════════════════════════════════════════════

function readFile(path) {
    try {
        const [ok, contents] = GLib.file_get_contents(path);
        if (ok) return new TextDecoder().decode(contents).trim();
    } catch (_) {}
    return null;
}

// ═══════════════════════════════════════════════════════════════════════════
// CPU
// ═══════════════════════════════════════════════════════════════════════════

let _prevIdle = 0, _prevTotal = 0;

function getCpuPercent() {
    const stat = readFile('/proc/stat');
    if (!stat) return -1;
    const parts = stat.split('\n')[0].split(/\s+/).slice(1).map(Number);
    const idle = parts[3] + (parts[4] || 0);
    const total = parts.reduce((a, b) => a + b, 0);
    const dI = idle - _prevIdle, dT = total - _prevTotal;
    _prevIdle = idle; _prevTotal = total;
    return dT === 0 ? 0 : Math.round(((dT - dI) / dT) * 100);
}

// ═══════════════════════════════════════════════════════════════════════════
// RAM
// ═══════════════════════════════════════════════════════════════════════════

function getRamInfo() {
    const m = readFile('/proc/meminfo');
    if (!m) return { percent: -1, usedMB: 0, totalMB: 0 };
    const g = (k) => { const r = m.match(new RegExp(`${k}:\\s+(\\d+)`)); return r ? parseInt(r[1], 10) : 0; };
    const total = g('MemTotal'), avail = g('MemAvailable'), used = total - avail;
    return { percent: total === 0 ? 0 : Math.round((used / total) * 100), usedMB: Math.round(used / 1024), totalMB: Math.round(total / 1024) };
}

// ═══════════════════════════════════════════════════════════════════════════
// GPU (Intel Arc / i915 / Xe)
// ═══════════════════════════════════════════════════════════════════════════

function autoDetectGpuFreqPath() {
    for (const card of ['card1', 'card0']) {
        const p = `/sys/class/drm/${card}/gt_cur_freq_mhz`;
        if (readFile(p) !== null) return p;
    }
    return null;
}

function getGpuInfo(freqPath) {
    if (!freqPath) return null;
    const base = freqPath.replace('/gt_cur_freq_mhz', '');
    const cur = readFile(freqPath);
    const max = readFile(`${base}/gt_max_freq_mhz`);
    const act = readFile(`${base}/gt_act_freq_mhz`);
    const min = readFile(`${base}/gt_min_freq_mhz`);
    return {
        curMHz: cur ? parseInt(cur, 10) : -1,
        actMHz: act ? parseInt(act, 10) : -1,
        maxMHz: max ? parseInt(max, 10) : -1,
        minMHz: min ? parseInt(min, 10) : -1,
    };
}

// ═══════════════════════════════════════════════════════════════════════════
// Temperature
// ═══════════════════════════════════════════════════════════════════════════

function autoDetectTempSensor() {
    try {
        const hwmonDir = Gio.File.new_for_path('/sys/class/hwmon');
        const hEnum = hwmonDir.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
        let hInfo;
        while ((hInfo = hEnum.next_file(null)) !== null) {
            const hwName = hInfo.get_name();
            const basePath = `/sys/class/hwmon/${hwName}`;
            try {
                const [, nb] = GLib.file_get_contents(`${basePath}/name`);
                if (new TextDecoder().decode(nb).trim() === 'coretemp') {
                    const p = `${basePath}/temp1_input`;
                    if (GLib.file_test(p, GLib.FileTest.EXISTS)) return p;
                }
            } catch (_) {}
        }
    } catch (_) {}
    for (const t of ['x86_pkg_temp', 'TCPU', 'acpitz']) {
        for (let i = 0; i < 15; i++) {
            const tp = readFile(`/sys/class/thermal/thermal_zone${i}/type`);
            if (tp === t) return `/sys/class/thermal/thermal_zone${i}/temp`;
        }
    }
    return '/sys/class/thermal/thermal_zone0/temp';
}

function readTempC(path) {
    const raw = readFile(path);
    if (!raw) return -1;
    const v = parseInt(raw, 10);
    return v > 1000 ? v / 1000 : v;
}

// ═══════════════════════════════════════════════════════════════════════════
// Fan
// ═══════════════════════════════════════════════════════════════════════════

function autoDetectFanHwmon() {
    try {
        const hwmonDir = Gio.File.new_for_path('/sys/class/hwmon');
        const hEnum = hwmonDir.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
        let hInfo;
        while ((hInfo = hEnum.next_file(null)) !== null) {
            const hwName = hInfo.get_name();
            const basePath = `/sys/class/hwmon/${hwName}`;
            try {
                const [, nb] = GLib.file_get_contents(`${basePath}/name`);
                const name = new TextDecoder().decode(nb).trim();
                if (name === 'asus' || name === 'asus-nb-wmi') return basePath;
            } catch (_) {}
        }
    } catch (_) {}
    return null;
}

function getFanInfo(hwmonPath) {
    if (!hwmonPath) return null;
    const fan1 = readFile(`${hwmonPath}/fan1_input`);
    const fan1Label = readFile(`${hwmonPath}/fan1_label`) || 'Fan 1';
    const fan2 = readFile(`${hwmonPath}/fan2_input`);
    const fan2Label = readFile(`${hwmonPath}/fan2_label`) || 'Fan 2';
    return {
        fan1RPM: fan1 ? parseInt(fan1, 10) : -1,
        fan1Label,
        fan2RPM: fan2 ? parseInt(fan2, 10) : -1,
        fan2Label,
    };
}

// ═══════════════════════════════════════════════════════════════════════════
// Platform profile (ASUS quiet / balanced / performance)
// ═══════════════════════════════════════════════════════════════════════════

const PROFILE_PATH = '/sys/firmware/acpi/platform_profile';
const PROFILE_CHOICES_PATH = '/sys/firmware/acpi/platform_profile_choices';

function getProfileChoices() {
    const raw = readFile(PROFILE_CHOICES_PATH);
    return raw ? raw.split(/\s+/) : [];
}

function getCurrentProfile() {
    return readFile(PROFILE_PATH) || '';
}

function setProfile(profile) {
    try {
        const proc = Gio.Subprocess.new(
            ['pkexec', 'bash', '-c', `echo "${profile}" > ${PROFILE_PATH}`],
            Gio.SubprocessFlags.NONE
        );
        proc.wait_async(null, null);
        return true;
    } catch (e) {
        log(`SysMon Lite: failed to set profile: ${e.message}`);
        return false;
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// Battery & Power Consumption (Watts)
// ═══════════════════════════════════════════════════════════════════════════

function getBatteryInfo(batteryPath) {
    const status = readFile(`${batteryPath}/status`);
    const capStr = readFile(`${batteryPath}/capacity`);
    const enStr = readFile(`${batteryPath}/energy_now`);
    const pwStr = readFile(`${batteryPath}/power_now`);
    const efStr = readFile(`${batteryPath}/energy_full`);
    const curStr = readFile(`${batteryPath}/current_now`);
    const voltStr = readFile(`${batteryPath}/voltage_now`);

    const capacity = capStr ? parseInt(capStr, 10) : -1;
    const energyNow = enStr ? parseInt(enStr, 10) : 0;
    let powerNow = pwStr ? parseInt(pwStr, 10) : 0;
    const energyFull = efStr ? parseInt(efStr, 10) : 0;

    // Fallback calculate power = current * voltage if power_now is missing
    if (powerNow <= 0 && curStr && voltStr) {
        const cur = parseInt(curStr, 10);
        const volt = parseInt(voltStr, 10);
        if (cur > 0 && volt > 0) {
            powerNow = Math.round((cur * volt) / 1000000); // uW
        }
    }

    let timeStr = '';
    if (status === 'Discharging' && powerNow > 0) {
        const h = energyNow / powerNow;
        timeStr = `${Math.floor(h)}h${Math.round((h % 1) * 60).toString().padStart(2, '0')}m`;
    } else if (status === 'Charging' && powerNow > 0) {
        const rem = energyFull - energyNow;
        if (rem > 0) { const h = rem / powerNow; timeStr = `⚡${Math.floor(h)}h${Math.round((h % 1) * 60).toString().padStart(2, '0')}m`; }
        else timeStr = '⚡Full';
    } else if (status === 'Full' || status === 'Not charging') {
        timeStr = 'Full';
    }

    const wattsVal = powerNow > 0 ? (powerNow / 1e6) : 0;
    const watts = wattsVal > 0 ? wattsVal.toFixed(1) : '0.0';
    return { capacity, status: status || 'Unknown', timeStr, watts, wattsVal, energyFull, energyNow };
}

// ═══════════════════════════════════════════════════════════════════════════
// Extension
// ═══════════════════════════════════════════════════════════════════════════

export default class SysMonLiteExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        try {
            this._touchpadSettings = new Gio.Settings({ schema_id: 'org.gnome.desktop.peripherals.touchpad' });
        } catch (_) {
            this._touchpadSettings = null;
        }

        this._indicator = null;
        this._timerId = null;
        this._labels = {};
        this._resolvedSensorPath = null;
        this._resolvedGpuPath = null;
        this._resolvedFanPath = null;
        this._popup = {};
        this._blurEffect = null;
        this._origPanelStyle = null;

        this._buildUI();
        getCpuPercent(); // prime delta
        this._startTimer();

        // Connect setting changes for dynamic blur
        this._blurChangedId = this._settings.connect('changed::enable-transparency-blur', () => this._applyTransparencyAndBlur());
        this._blurRadiusId = this._settings.connect('changed::blur-radius', () => this._applyTransparencyAndBlur());
        this._blurBrightId = this._settings.connect('changed::blur-brightness', () => this._applyTransparencyAndBlur());
        this._blurOpacityId = this._settings.connect('changed::transparency-opacity', () => this._applyTransparencyAndBlur());

        this._applyTransparencyAndBlur();
        this._update();
    }

    // ── Build top-bar + popup ─────────────────────────────────────────────

    _buildUI() {
        this._indicator = new PanelMenu.Button(0.0, 'SysMon Lite', false);

        // Top-bar labels
        const box = new St.BoxLayout({ style_class: 'panel-status-menu-box sysmon-container' });
        for (const key of ['cpu', 'ram', 'gpu', 'temp', 'fan', 'watts', 'bat']) {
            this._labels[key] = new St.Label({ y_align: Clutter.ActorAlign.CENTER });
            box.add_child(this._labels[key]);
        }
        this._indicator.add_child(box);

        // ── Popup menu ────────────────────────────────────────────────────
        const menu = this._indicator.menu;

        // Title
        const titleItem = new PopupMenu.PopupBaseMenuItem({ reactive: false, can_focus: false });
        titleItem.add_child(new St.Label({ text: '  SysMon Lite', style_class: 'sysmon-popup-title', x_expand: true }));
        menu.addMenuItem(titleItem);
        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // Metric rows: each has a toggle + value
        this._popup.rows = {};
        const metrics = [
            { key: 'cpu',   label: '🖥  CPU',     setting: 'show-cpu' },
            { key: 'ram',   label: '🧠  RAM',     setting: 'show-ram' },
            { key: 'gpu',   label: '🎮  GPU',     setting: 'show-gpu' },
            { key: 'temp',  label: '🌡  Temp',    setting: 'show-temp' },
            { key: 'fan',   label: '🌀  Fans',    setting: 'show-fan' },
            { key: 'watts', label: '⚡  Power',   setting: 'show-watts' },
            { key: 'bat',   label: '🔋  Battery', setting: 'show-battery' },
        ];

        for (const m of metrics) {
            const item = new PopupMenu.PopupBaseMenuItem({ reactive: false, can_focus: false });

            // Toggle switch
            const toggle = new St.Button({ style_class: 'sysmon-toggle-row', can_focus: true });
            const toggleIcon = new St.Icon({
                icon_size: 16,
                y_align: Clutter.ActorAlign.CENTER,
            });
            toggle.set_child(toggleIcon);
            toggle.connect('clicked', () => {
                const cur = this._settings.get_boolean(m.setting);
                this._settings.set_boolean(m.setting, !cur);
                this._update();
            });

            // Label
            const label = new St.Label({
                text: m.label,
                style_class: 'sysmon-popup-row',
                y_align: Clutter.ActorAlign.CENTER,
                x_expand: true,
            });

            // Value
            const value = new St.Label({
                text: '…',
                style_class: 'sysmon-popup-value',
                y_align: Clutter.ActorAlign.CENTER,
            });

            item.add_child(toggle);
            item.add_child(label);
            item.add_child(value);
            menu.addMenuItem(item);

            this._popup.rows[m.key] = { toggleIcon, value, setting: m.setting };
        }

        // ── Fan profile control ───────────────────────────────────────────
        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const profileHeaderItem = new PopupMenu.PopupBaseMenuItem({ reactive: false, can_focus: false });
        profileHeaderItem.add_child(new St.Label({ text: '  Performance Profile', style_class: 'sysmon-popup-section-label', x_expand: true }));
        menu.addMenuItem(profileHeaderItem);

        const profileItem = new PopupMenu.PopupBaseMenuItem({ reactive: false, can_focus: false });
        this._popup.profileBox = new St.BoxLayout({ style: 'spacing: 6px; padding: 4px 8px;' });
        profileItem.add_child(this._popup.profileBox);
        menu.addMenuItem(profileItem);

        this._buildProfileButtons();

        // ── Trackpad / Scroll Calibration Slider ──────────────────────────
        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const trackpadHeaderItem = new PopupMenu.PopupBaseMenuItem({ reactive: false, can_focus: false });
        trackpadHeaderItem.add_child(new St.Label({ text: '  Trackpad & Scroll Speed', style_class: 'sysmon-popup-section-label', x_expand: true }));
        menu.addMenuItem(trackpadHeaderItem);

        const trackpadItem = new PopupMenu.PopupBaseMenuItem({ reactive: false, can_focus: false });
        const trackpadBox = new St.BoxLayout({
            style_class: 'sysmon-trackpad-box',
            vertical: false,
            x_expand: true,
        });

        const initialSpeed = this._touchpadSettings ? this._touchpadSettings.get_double('speed') : this._settings.get_double('trackpad-speed');
        const sliderNorm = Math.max(0, Math.min(1, (initialSpeed + 1.0) / 2.0));

        this._trackpadSlider = new Slider(sliderNorm);
        const sliderBin = new St.Bin({
            style_class: 'sysmon-slider-bin',
            child: this._trackpadSlider,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._trackpadSpeedLabel = new St.Label({
            text: initialSpeed.toFixed(2),
            style_class: 'sysmon-speed-label',
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._trackpadSlider.connect('notify::value', () => {
            const rawVal = this._trackpadSlider.value;
            const speed = parseFloat(((rawVal * 2.0) - 1.0).toFixed(2));
            this._trackpadSpeedLabel.set_text(speed.toFixed(2));
            this._settings.set_double('trackpad-speed', speed);
            if (this._touchpadSettings) {
                this._touchpadSettings.set_double('speed', speed);
            }
        });

        const naturalBtn = new St.Button({
            label: '🔄 Natural',
            style_class: 'sysmon-profile-btn sysmon-profile-btn-inactive',
            can_focus: true,
        });
        const isNatural = this._touchpadSettings ? this._touchpadSettings.get_boolean('natural-scroll') : this._settings.get_boolean('trackpad-natural-scroll');
        if (isNatural) naturalBtn.style_class = 'sysmon-profile-btn sysmon-profile-btn-active';

        naturalBtn.connect('clicked', () => {
            const cur = this._touchpadSettings ? this._touchpadSettings.get_boolean('natural-scroll') : this._settings.get_boolean('trackpad-natural-scroll');
            const next = !cur;
            if (this._touchpadSettings) this._touchpadSettings.set_boolean('natural-scroll', next);
            this._settings.set_boolean('trackpad-natural-scroll', next);
            naturalBtn.style_class = next ? 'sysmon-profile-btn sysmon-profile-btn-active' : 'sysmon-profile-btn sysmon-profile-btn-inactive';
        });

        trackpadBox.add_child(sliderBin);
        trackpadBox.add_child(this._trackpadSpeedLabel);
        trackpadBox.add_child(naturalBtn);
        trackpadItem.add_child(trackpadBox);
        menu.addMenuItem(trackpadItem);

        // ── Full System Transparency & Dynamic Blur Toggle ──────────────
        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const blurHeaderItem = new PopupMenu.PopupBaseMenuItem({ reactive: false, can_focus: false });
        blurHeaderItem.add_child(new St.Label({ text: '  System Transparency & Dynamic Blur', style_class: 'sysmon-popup-section-label', x_expand: true }));
        menu.addMenuItem(blurHeaderItem);

        const blurItem = new PopupMenu.PopupBaseMenuItem({ reactive: false, can_focus: false });
        const blurBox = new St.BoxLayout({
            style_class: 'sysmon-trackpad-box',
            vertical: false,
            x_expand: true,
        });

        const blurToggleBtn = new St.Button({
            label: '✨ Balanced Dynamic Blur',
            style_class: 'sysmon-profile-btn sysmon-profile-btn-inactive',
            can_focus: true,
            x_expand: true,
        });

        const isBlurEnabled = this._settings.get_boolean('enable-transparency-blur');
        if (isBlurEnabled) blurToggleBtn.style_class = 'sysmon-profile-btn sysmon-profile-btn-active';

        blurToggleBtn.connect('clicked', () => {
            const next = !this._settings.get_boolean('enable-transparency-blur');
            this._settings.set_boolean('enable-transparency-blur', next);
            blurToggleBtn.style_class = next ? 'sysmon-profile-btn sysmon-profile-btn-active' : 'sysmon-profile-btn sysmon-profile-btn-inactive';
            this._applyTransparencyAndBlur();
        });

        blurBox.add_child(blurToggleBtn);
        blurItem.add_child(blurBox);
        menu.addMenuItem(blurItem);

        // ── Prefs shortcut ────────────────────────────────────────────────
        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const prefsItem = new PopupMenu.PopupMenuItem('⚙  Preferences…');
        prefsItem.connect('activate', () => this.openPreferences());
        menu.addMenuItem(prefsItem);

        // Add to panel
        const pos = this._settings.get_string('panel-position');
        const order = this._settings.get_int('panel-order');
        Main.panel.addToStatusArea('sysmon-lite', this._indicator, order, pos);
    }

    _buildProfileButtons() {
        this._popup.profileBox.destroy_all_children();
        this._popup.profileBtns = {};
        const choices = getProfileChoices();
        const icons = { quiet: '🔇', balanced: '⚖️', performance: '🚀' };

        for (const profile of choices) {
            const btn = new St.Button({
                label: `${icons[profile] || ''} ${profile}`,
                style_class: 'sysmon-profile-btn sysmon-profile-btn-inactive',
                can_focus: true,
                x_expand: true,
            });
            btn.connect('clicked', () => {
                setProfile(profile);
                GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
                    this._updateProfileButtons();
                    return GLib.SOURCE_REMOVE;
                });
            });
            this._popup.profileBox.add_child(btn);
            this._popup.profileBtns[profile] = btn;
        }
    }

    _updateProfileButtons() {
        const current = getCurrentProfile();
        for (const [name, btn] of Object.entries(this._popup.profileBtns || {})) {
            if (name === current) {
                btn.style_class = 'sysmon-profile-btn sysmon-profile-btn-active';
            } else {
                btn.style_class = 'sysmon-profile-btn sysmon-profile-btn-inactive';
            }
        }
    }

    // ── Dynamic Blur & Balanced Transparency ──────────────────────────────

    _applyTransparencyAndBlur() {
        if (!this._settings) return;
        const enabled = this._settings.get_boolean('enable-transparency-blur');
        const radius = this._settings.get_int('blur-radius');
        const brightness = this._settings.get_double('blur-brightness');
        const opacity = this._settings.get_double('transparency-opacity');

        const panel = Main.panel;
        if (!panel) return;

        if (enabled) {
            // Apply balanced semi-transparent styling with legible contrast
            const rgba = `rgba(18, 22, 32, ${opacity.toFixed(2)})`;
            panel.set_style(`background-color: ${rgba} !important; box-shadow: 0 4px 20px rgba(0,0,0,0.3); backdrop-filter: blur(${radius}px);`);

            // Apply Shell.BlurEffect directly to panel actor if available
            try {
                if (!this._blurEffect && Shell.BlurEffect) {
                    this._blurEffect = new Shell.BlurEffect({ name: 'sysmon-panel-blur' });
                    this._blurEffect.set_radius(radius);
                    this._blurEffect.set_brightness(brightness);
                    panel.add_effect(this._blurEffect);
                } else if (this._blurEffect) {
                    this._blurEffect.set_radius(radius);
                    this._blurEffect.set_brightness(brightness);
                }
            } catch (_) {}

            // Apply glassmorphism styling to extension popup menu
            if (this._indicator && this._indicator.menu && this._indicator.menu.box) {
                this._indicator.menu.box.set_style(`background-color: rgba(18, 22, 32, 0.78) !important; border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 16px; box-shadow: 0 12px 36px rgba(0,0,0,0.5);`);
            }
        } else {
            // Reset to default
            panel.set_style('');
            if (this._blurEffect) {
                try {
                    panel.remove_effect(this._blurEffect);
                } catch (_) {}
                this._blurEffect = null;
            }
            if (this._indicator && this._indicator.menu && this._indicator.menu.box) {
                this._indicator.menu.box.set_style('');
            }
        }
    }

    // ── Timer ─────────────────────────────────────────────────────────────

    _startTimer() {
        if (this._timerId) { GLib.source_remove(this._timerId); this._timerId = null; }
        const interval = Math.max(1, this._settings.get_int('update-interval'));
        this._timerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT_IDLE, interval, () => {
            this._update();
            const newInterval = Math.max(1, this._settings.get_int('update-interval'));
            if (newInterval !== interval) { this._startTimer(); return GLib.SOURCE_REMOVE; }
            return GLib.SOURCE_CONTINUE;
        });
    }

    // ── Style helper ──────────────────────────────────────────────────────

    _styleLabel(label, baseClass, warn) {
        const fs = this._settings.get_int('font-size');
        label.set_style(`font-size: ${fs}px; font-weight: 500; margin: 0 3px;`);
        label.style_class = `sysmon-label ${warn ? 'sysmon-warn' : baseClass}`;
    }

    // ── Main update ───────────────────────────────────────────────────────

    _update() {
        const s = this._settings;
        const compact = s.get_boolean('compact-mode');
        const icons = s.get_boolean('use-icons');
        const unit = s.get_string('temp-unit');

        // Update toggle icons in popup
        for (const [, row] of Object.entries(this._popup.rows || {})) {
            const on = s.get_boolean(row.setting);
            row.toggleIcon.icon_name = on
                ? 'object-select-symbolic'
                : 'window-close-symbolic';
        }

        // ── CPU ───────────────────────────────────────────────────────────
        const cpu = getCpuPercent();
        const cpuWarn = cpu >= s.get_int('cpu-warn-threshold');
        if (s.get_boolean('show-cpu')) {
            const pfx = icons ? '🖥 ' : (compact ? 'C ' : 'CPU ');
            this._labels.cpu.set_text(`${pfx}${cpu >= 0 ? cpu + '%' : '--'}`);
            this._labels.cpu.show();
            this._styleLabel(this._labels.cpu, 'sysmon-cpu', cpuWarn);
        } else { this._labels.cpu.hide(); }
        if (this._popup.rows.cpu)
            this._popup.rows.cpu.value.set_text(cpu >= 0 ? `${cpu}%` : '--');

        // ── RAM ───────────────────────────────────────────────────────────
        const ram = getRamInfo();
        const ramWarn = ram.percent >= s.get_int('ram-warn-threshold');
        if (s.get_boolean('show-ram')) {
            const pfx = icons ? '🧠 ' : (compact ? 'R ' : 'RAM ');
            this._labels.ram.set_text(`${pfx}${ram.percent >= 0 ? ram.percent + '%' : '--'}`);
            this._labels.ram.show();
            this._styleLabel(this._labels.ram, 'sysmon-ram', ramWarn);
        } else { this._labels.ram.hide(); }
        if (this._popup.rows.ram)
            this._popup.rows.ram.value.set_text(ram.percent >= 0 ? `${ram.usedMB}/${ram.totalMB} MB` : '--');

        // ── GPU ───────────────────────────────────────────────────────────
        if (!this._resolvedGpuPath) {
            const p = s.get_string('gpu-freq-path');
            this._resolvedGpuPath = (p === 'auto') ? autoDetectGpuFreqPath() : p;
        }
        const gpu = getGpuInfo(this._resolvedGpuPath);
        if (s.get_boolean('show-gpu')) {
            if (gpu && gpu.actMHz >= 0) {
                const pfx = icons ? '🎮 ' : (compact ? 'G ' : 'GPU ');
                this._labels.gpu.set_text(`${pfx}${gpu.actMHz} MHz`);
                this._labels.gpu.show();
                this._styleLabel(this._labels.gpu, 'sysmon-gpu', false);
            } else {
                this._labels.gpu.set_text(icons ? '🎮 --' : 'GPU --');
                this._labels.gpu.show();
                this._styleLabel(this._labels.gpu, 'sysmon-gpu', false);
            }
        } else { this._labels.gpu.hide(); }
        if (this._popup.rows.gpu) {
            if (gpu && gpu.actMHz >= 0)
                this._popup.rows.gpu.value.set_text(`${gpu.actMHz}/${gpu.maxMHz} MHz`);
            else
                this._popup.rows.gpu.value.set_text('--');
        }

        // ── Temperature ───────────────────────────────────────────────────
        const tw = s.get_int('temp-warn-threshold');
        if (!this._resolvedSensorPath) {
            const p = s.get_string('temp-sensor-path');
            this._resolvedSensorPath = (p === 'auto') ? autoDetectTempSensor() : p;
        }
        const tempC = Math.round(readTempC(this._resolvedSensorPath));
        const tempWarn = tempC >= tw;
        if (s.get_boolean('show-temp')) {
            let display = '--';
            if (tempC > 0) display = unit === 'F' ? `${Math.round(tempC * 9 / 5 + 32)}°F` : `${tempC}°C`;
            const pfx = icons ? '🌡 ' : '';
            this._labels.temp.set_text(`${pfx}${display}`);
            this._labels.temp.show();
            this._styleLabel(this._labels.temp, 'sysmon-temp', tempWarn);
        } else { this._labels.temp.hide(); }
        if (this._popup.rows.temp) {
            let d = '--';
            if (tempC > 0) d = unit === 'F' ? `${Math.round(tempC * 9 / 5 + 32)}°F` : `${tempC}°C`;
            this._popup.rows.temp.value.set_text(d);
            this._popup.rows.temp.value.style_class = tempWarn ? 'sysmon-popup-value-warn' : 'sysmon-popup-value';
        }

        // ── Fans ──────────────────────────────────────────────────────────
        if (!this._resolvedFanPath) {
            const p = s.get_string('fan-hwmon-path');
            this._resolvedFanPath = (p === 'auto') ? autoDetectFanHwmon() : p;
        }
        const fan = getFanInfo(this._resolvedFanPath);
        if (s.get_boolean('show-fan')) {
            if (fan) {
                const best = Math.max(fan.fan1RPM, fan.fan2RPM);
                const pfx = icons ? '🌀 ' : (compact ? 'F ' : 'Fan ');
                this._labels.fan.set_text(`${pfx}${best} RPM`);
                this._labels.fan.show();
                this._styleLabel(this._labels.fan, 'sysmon-fan', false);
            } else {
                this._labels.fan.set_text(icons ? '🌀 --' : 'Fan --');
                this._labels.fan.show();
                this._styleLabel(this._labels.fan, 'sysmon-fan', false);
            }
        } else { this._labels.fan.hide(); }
        if (this._popup.rows.fan) {
            if (fan)
                this._popup.rows.fan.value.set_text(`${fan.fan1Label}: ${fan.fan1RPM}  ${fan.fan2Label}: ${fan.fan2RPM}`);
            else
                this._popup.rows.fan.value.set_text('--');
        }

        // ── Battery & Wattage ─────────────────────────────────────────────
        const batPath = s.get_string('battery-path');
        const bat = getBatteryInfo(batPath);
        const batLow = bat.capacity >= 0 && bat.capacity <= s.get_int('battery-low-threshold') && bat.status === 'Discharging';

        // Watts metric
        const wattsWarn = bat.wattsVal >= s.get_double('watts-warn-threshold');
        if (s.get_boolean('show-watts')) {
            const pfx = icons ? '⚡' : (compact ? 'W ' : 'PWR ');
            this._labels.watts.set_text(`${pfx}${bat.watts}W`);
            this._labels.watts.show();
            this._styleLabel(this._labels.watts, 'sysmon-watts', wattsWarn);
        } else { this._labels.watts.hide(); }
        if (this._popup.rows.watts) {
            this._popup.rows.watts.value.set_text(`${bat.watts} W`);
            this._popup.rows.watts.value.style_class = wattsWarn ? 'sysmon-popup-value-warn' : 'sysmon-popup-value';
        }

        // Battery metric
        if (s.get_boolean('show-battery')) {
            const pfx = icons ? '🔋' : (compact ? 'B ' : 'BAT ');
            let t = `${pfx}${bat.capacity >= 0 ? bat.capacity + '%' : '--'}`;
            if (bat.timeStr) t += ` ${bat.timeStr}`;
            this._labels.bat.set_text(t);
            this._labels.bat.show();
            this._styleLabel(this._labels.bat, 'sysmon-bat', batLow);
        } else { this._labels.bat.hide(); }
        if (this._popup.rows.bat) {
            let bt = bat.capacity >= 0 ? `${bat.capacity}% ${bat.status}` : '--';
            if (bat.timeStr) bt += ` · ${bat.timeStr}`;
            this._popup.rows.bat.value.set_text(bt);
            this._popup.rows.bat.value.style_class = batLow ? 'sysmon-popup-value-warn' : 'sysmon-popup-value';
        }

        // ── Popup: profile buttons ────────────────────────────────────────
        this._updateProfileButtons();
    }

    // ── Cleanup ───────────────────────────────────────────────────────────

    disable() {
        if (this._timerId) { GLib.source_remove(this._timerId); this._timerId = null; }

        if (this._blurChangedId) { this._settings.disconnect(this._blurChangedId); this._blurChangedId = null; }
        if (this._blurRadiusId) { this._settings.disconnect(this._blurRadiusId); this._blurRadiusId = null; }
        if (this._blurBrightId) { this._settings.disconnect(this._blurBrightId); this._blurBrightId = null; }
        if (this._blurOpacityId) { this._settings.disconnect(this._blurOpacityId); this._blurOpacityId = null; }

        // Remove blur effect and reset panel
        if (Main.panel) {
            Main.panel.set_style('');
            if (this._blurEffect) {
                try { Main.panel.remove_effect(this._blurEffect); } catch (_) {}
                this._blurEffect = null;
            }
        }

        if (this._indicator) { this._indicator.destroy(); this._indicator = null; }
        this._labels = {};
        this._popup = {};
        this._settings = null;
        this._touchpadSettings = null;
        this._resolvedSensorPath = null;
        this._resolvedGpuPath = null;
        this._resolvedFanPath = null;
        _prevIdle = 0; _prevTotal = 0;
    }
}
