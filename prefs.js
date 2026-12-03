/**
 * SysMon Lite v5 – Preferences dialog (GNOME 45+ ESM).
 *
 * Tabs:
 *   • General       – refresh, position, appearance
 *   • Metrics       – toggle + thresholds for CPU, RAM, GPU, Temp, Fan, Watts, Battery
 *   • Transparency  – balanced dynamic blur & transparency controls
 *   • Trackpad      – pointer & scroll speed calibration slider + natural scroll toggle
 *   • Sensors       – pick temp sensor, GPU path, fan hwmon, battery path
 */

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

// ── Sensor discovery helpers ──────────────────────────────────────────────

function discoverThermalSensors() {
    const sensors = [{ path: 'auto', label: 'Auto (best available)' }];
    try {
        const dir = Gio.File.new_for_path('/sys/class/thermal');
        const en = dir.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
        let info;
        while ((info = en.next_file(null)) !== null) {
            const name = info.get_name();
            if (!name.startsWith('thermal_zone')) continue;
            try {
                const [, tb] = GLib.file_get_contents(`/sys/class/thermal/${name}/type`);
                const [, vb] = GLib.file_get_contents(`/sys/class/thermal/${name}/temp`);
                const typeName = new TextDecoder().decode(tb).trim();
                const raw = parseInt(new TextDecoder().decode(vb).trim(), 10);
                if (raw > 0) {
                    const tempC = raw > 1000 ? Math.round(raw / 1000) : raw;
                    sensors.push({ path: `/sys/class/thermal/${name}/temp`, label: `${typeName} (${name}) — ${tempC}°C` });
                }
            } catch (_) {}
        }
    } catch (_) {}
    // hwmon
    try {
        const hwmonDir = Gio.File.new_for_path('/sys/class/hwmon');
        const hEnum = hwmonDir.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
        let hInfo;
        while ((hInfo = hEnum.next_file(null)) !== null) {
            const hwName = hInfo.get_name();
            const basePath = `/sys/class/hwmon/${hwName}`;
            let chipName = '';
            try { const [, nb] = GLib.file_get_contents(`${basePath}/name`); chipName = new TextDecoder().decode(nb).trim(); } catch (_) { continue; }
            try {
                const hDir = Gio.File.new_for_path(basePath);
                const fEnum = hDir.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
                let fInfo;
                while ((fInfo = fEnum.next_file(null)) !== null) {
                    const fn = fInfo.get_name();
                    if (!fn.match(/^temp\d+_input$/)) continue;
                    const inputPath = `${basePath}/${fn}`;
                    let label = '';
                    try { const [, lb] = GLib.file_get_contents(inputPath.replace('_input', '_label')); label = new TextDecoder().decode(lb).trim(); } catch (_) {}
                    try {
                        const [, vb] = GLib.file_get_contents(inputPath);
                        const raw = parseInt(new TextDecoder().decode(vb).trim(), 10);
                        const tempC = raw > 1000 ? Math.round(raw / 1000) : raw;
                        const displayLabel = label ? `${chipName} → ${label} (${hwName}/${fn}) — ${tempC}°C` : `${chipName} (${hwName}/${fn}) — ${tempC}°C`;
                        sensors.push({ path: inputPath, label: displayLabel });
                    } catch (_) {}
                }
            } catch (_) {}
        }
    } catch (_) {}
    return sensors;
}

function discoverBatteries() {
    const bats = [];
    try {
        const dir = Gio.File.new_for_path('/sys/class/power_supply');
        const en = dir.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
        let info;
        while ((info = en.next_file(null)) !== null) {
            const name = info.get_name();
            try {
                const [, tb] = GLib.file_get_contents(`/sys/class/power_supply/${name}/type`);
                if (new TextDecoder().decode(tb).trim() === 'Battery')
                    bats.push({ path: `/sys/class/power_supply/${name}`, label: name });
            } catch (_) {}
        }
    } catch (_) {}
    if (bats.length === 0) bats.push({ path: '/sys/class/power_supply/BAT0', label: 'BAT0 (default)' });
    return bats;
}

function discoverGpuFreqPaths() {
    const paths = [{ path: 'auto', label: 'Auto (detect Intel/AMD)' }];
    for (const card of ['card0', 'card1', 'card2']) {
        const p = `/sys/class/drm/${card}/gt_cur_freq_mhz`;
        try {
            const [, vb] = GLib.file_get_contents(p);
            const freq = new TextDecoder().decode(vb).trim();
            paths.push({ path: p, label: `${card} — ${freq} MHz` });
        } catch (_) {}
    }
    return paths;
}

function discoverFanHwmons() {
    const fans = [{ path: 'auto', label: 'Auto (detect ASUS hwmon)' }];
    try {
        const hwmonDir = Gio.File.new_for_path('/sys/class/hwmon');
        const hEnum = hwmonDir.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
        let hInfo;
        while ((hInfo = hEnum.next_file(null)) !== null) {
            const hwName = hInfo.get_name();
            const basePath = `/sys/class/hwmon/${hwName}`;
            try {
                const [, nb] = GLib.file_get_contents(`${basePath}/name`);
                const chipName = new TextDecoder().decode(nb).trim();
                if (GLib.file_test(`${basePath}/fan1_input`, GLib.FileTest.EXISTS)) {
                    let rpm = '';
                    try { const [, vb] = GLib.file_get_contents(`${basePath}/fan1_input`); rpm = new TextDecoder().decode(vb).trim(); } catch (_) {}
                    fans.push({ path: basePath, label: `${chipName} (${hwName}) — ${rpm} RPM` });
                }
            } catch (_) {}
        }
    } catch (_) {}
    return fans;
}

// ══════════════════════════════════════════════════════════════════════════
// Preferences window
// ══════════════════════════════════════════════════════════════════════════

export default class SysMonLitePreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        // ━━ GENERAL PAGE ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        const generalPage = new Adw.PreferencesPage({ title: 'General', icon_name: 'preferences-system-symbolic' });
        window.add(generalPage);

        const refreshGroup = new Adw.PreferencesGroup({ title: 'Refresh' });
        generalPage.add(refreshGroup);
        const intervalRow = new Adw.SpinRow({
            title: 'Update interval', subtitle: 'Seconds between refreshes (1–30)',
            adjustment: new Gtk.Adjustment({ lower: 1, upper: 30, step_increment: 1, page_increment: 5, value: settings.get_int('update-interval') }),
        });
        settings.bind('update-interval', intervalRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        refreshGroup.add(intervalRow);

        const posGroup = new Adw.PreferencesGroup({ title: 'Position' });
        generalPage.add(posGroup);
        const posModel = new Gtk.StringList(); ['left', 'center', 'right'].forEach(p => posModel.append(p));
        const posIdx = Math.max(0, ['left', 'center', 'right'].indexOf(settings.get_string('panel-position')));
        const posRow = new Adw.ComboRow({ title: 'Panel position', model: posModel, selected: posIdx });
        posRow.connect('notify::selected', () => settings.set_string('panel-position', ['left', 'center', 'right'][posRow.selected]));
        posGroup.add(posRow);
        const orderRow = new Adw.SpinRow({
            title: 'Position index', subtitle: '0 = leftmost within the chosen box',
            adjustment: new Gtk.Adjustment({ lower: 0, upper: 20, step_increment: 1, value: settings.get_int('panel-order') }),
        });
        settings.bind('panel-order', orderRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        posGroup.add(orderRow);

        const appearGroup = new Adw.PreferencesGroup({ title: 'Appearance' });
        generalPage.add(appearGroup);
        const fontRow = new Adw.SpinRow({
            title: 'Font size', subtitle: 'Label font size in pixels',
            adjustment: new Gtk.Adjustment({ lower: 8, upper: 24, step_increment: 1, value: settings.get_int('font-size') }),
        });
        settings.bind('font-size', fontRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        appearGroup.add(fontRow);
        const iconRow = new Adw.SwitchRow({ title: 'Use icons', subtitle: 'Show emoji prefixes (🖥 🧠 🌡 🔋 ⚡ 🎮 🌀)' });
        settings.bind('use-icons', iconRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        appearGroup.add(iconRow);
        const compactRow = new Adw.SwitchRow({ title: 'Compact mode', subtitle: 'Shorter labels — "C 23%" instead of "CPU 23%"' });
        settings.bind('compact-mode', compactRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        appearGroup.add(compactRow);

        // ━━ METRICS PAGE ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        const metricsPage = new Adw.PreferencesPage({ title: 'Metrics', icon_name: 'utilities-system-monitor-symbolic' });
        window.add(metricsPage);

        // CPU
        const cpuGrp = new Adw.PreferencesGroup({ title: 'CPU' });
        metricsPage.add(cpuGrp);
        const cpuTgl = new Adw.SwitchRow({ title: 'Show CPU usage' });
        settings.bind('show-cpu', cpuTgl, 'active', Gio.SettingsBindFlags.DEFAULT);
        cpuGrp.add(cpuTgl);
        const cpuWrn = new Adw.SpinRow({ title: 'Warning threshold (%)', adjustment: new Gtk.Adjustment({ lower: 50, upper: 100, step_increment: 5, value: settings.get_int('cpu-warn-threshold') }) });
        settings.bind('cpu-warn-threshold', cpuWrn, 'value', Gio.SettingsBindFlags.DEFAULT);
        cpuGrp.add(cpuWrn);

        // RAM
        const ramGrp = new Adw.PreferencesGroup({ title: 'RAM' });
        metricsPage.add(ramGrp);
        const ramTgl = new Adw.SwitchRow({ title: 'Show RAM usage' });
        settings.bind('show-ram', ramTgl, 'active', Gio.SettingsBindFlags.DEFAULT);
        ramGrp.add(ramTgl);
        const ramWrn = new Adw.SpinRow({ title: 'Warning threshold (%)', adjustment: new Gtk.Adjustment({ lower: 50, upper: 100, step_increment: 5, value: settings.get_int('ram-warn-threshold') }) });
        settings.bind('ram-warn-threshold', ramWrn, 'value', Gio.SettingsBindFlags.DEFAULT);
        ramGrp.add(ramWrn);

        // GPU
        const gpuGrp = new Adw.PreferencesGroup({ title: 'GPU' });
        metricsPage.add(gpuGrp);
        const gpuTgl = new Adw.SwitchRow({ title: 'Show GPU frequency' });
        settings.bind('show-gpu', gpuTgl, 'active', Gio.SettingsBindFlags.DEFAULT);
        gpuGrp.add(gpuTgl);

        // Temperature
        const tempGrp = new Adw.PreferencesGroup({ title: 'Temperature' });
        metricsPage.add(tempGrp);
        const tempTgl = new Adw.SwitchRow({ title: 'Show temperature' });
        settings.bind('show-temp', tempTgl, 'active', Gio.SettingsBindFlags.DEFAULT);
        tempGrp.add(tempTgl);
        const tempWrn = new Adw.SpinRow({ title: 'Warning threshold (°C)', adjustment: new Gtk.Adjustment({ lower: 50, upper: 110, step_increment: 5, value: settings.get_int('temp-warn-threshold') }) });
        settings.bind('temp-warn-threshold', tempWrn, 'value', Gio.SettingsBindFlags.DEFAULT);
        tempGrp.add(tempWrn);
        const unitModel = new Gtk.StringList(); ['Celsius (°C)', 'Fahrenheit (°F)'].forEach(u => unitModel.append(u));
        const unitRow = new Adw.ComboRow({ title: 'Temperature unit', model: unitModel, selected: settings.get_string('temp-unit') === 'F' ? 1 : 0 });
        unitRow.connect('notify::selected', () => settings.set_string('temp-unit', unitRow.selected === 1 ? 'F' : 'C'));
        tempGrp.add(unitRow);

        // Fan
        const fanGrp = new Adw.PreferencesGroup({ title: 'Fans' });
        metricsPage.add(fanGrp);
        const fanTgl = new Adw.SwitchRow({ title: 'Show fan speed' });
        settings.bind('show-fan', fanTgl, 'active', Gio.SettingsBindFlags.DEFAULT);
        fanGrp.add(fanTgl);

        // Watts & Power Consumption
        const wattsGrp = new Adw.PreferencesGroup({ title: 'Power Consumption (Watts)' });
        metricsPage.add(wattsGrp);
        const wattsTgl = new Adw.SwitchRow({ title: 'Show real-time Watts' });
        settings.bind('show-watts', wattsTgl, 'active', Gio.SettingsBindFlags.DEFAULT);
        wattsGrp.add(wattsTgl);
        const wattsWrn = new Adw.SpinRow({
            title: 'High Wattage threshold (W)',
            subtitle: 'Label turns red above this power draw',
            adjustment: new Gtk.Adjustment({ lower: 10.0, upper: 120.0, step_increment: 5.0, value: settings.get_double('watts-warn-threshold') }),
        });
        settings.bind('watts-warn-threshold', wattsWrn, 'value', Gio.SettingsBindFlags.DEFAULT);
        wattsGrp.add(wattsWrn);

        // Battery
        const batGrp = new Adw.PreferencesGroup({ title: 'Battery' });
        metricsPage.add(batGrp);
        const batTgl = new Adw.SwitchRow({ title: 'Show battery info' });
        settings.bind('show-battery', batTgl, 'active', Gio.SettingsBindFlags.DEFAULT);
        batGrp.add(batTgl);
        const batLow = new Adw.SpinRow({ title: 'Low battery threshold (%)', adjustment: new Gtk.Adjustment({ lower: 5, upper: 50, step_increment: 5, value: settings.get_int('battery-low-threshold') }) });
        settings.bind('battery-low-threshold', batLow, 'value', Gio.SettingsBindFlags.DEFAULT);
        batGrp.add(batLow);

        // ━━ TRANSPARENCY & DYNAMIC BLUR PAGE ━━━━━━━━━━━━━━━━━━━━━━━━━━━
        const blurPage = new Adw.PreferencesPage({ title: 'Transparency & Blur', icon_name: 'view-reveal-symbolic' });
        window.add(blurPage);

        const blurGrp = new Adw.PreferencesGroup({
            title: 'Balanced Dynamic Blur & Transparency',
            description: 'Apply high-end translucent glassmorphism with dynamic background blur across the GNOME top bar and menus while keeping text sharp and legible.',
        });
        blurPage.add(blurGrp);

        const blurTgl = new Adw.SwitchRow({
            title: 'Enable Balanced Dynamic Blur',
            subtitle: 'Toggle full-system top-bar transparency and dynamic blur effect',
        });
        settings.bind('enable-transparency-blur', blurTgl, 'active', Gio.SettingsBindFlags.DEFAULT);
        blurGrp.add(blurTgl);

        const radiusRow = new Adw.SpinRow({
            title: 'Blur Radius (px)',
            subtitle: 'Gaussian blur spread (10px to 60px)',
            adjustment: new Gtk.Adjustment({ lower: 10, upper: 80, step_increment: 5, value: settings.get_int('blur-radius') }),
        });
        settings.bind('blur-radius', radiusRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        blurGrp.add(radiusRow);

        const opacityRow = new Adw.ActionRow({
            title: 'Transparency Opacity',
            subtitle: 'Balance between transparency and readability',
        });
        const opacityAdj = new Gtk.Adjustment({
            lower: 0.2, upper: 0.95, step_increment: 0.05, value: settings.get_double('transparency-opacity'),
        });
        const opacityScale = new Gtk.Scale({
            orientation: Gtk.Orientation.HORIZONTAL,
            adjustment: opacityAdj,
            hexpand: true,
            draw_value: true,
            digits: 2,
            value_pos: Gtk.PositionType.RIGHT,
        });
        opacityScale.set_size_request(180, -1);
        opacityScale.connect('value-changed', () => {
            settings.set_double('transparency-opacity', parseFloat(opacityScale.get_value().toFixed(2)));
        });
        opacityRow.add_suffix(opacityScale);
        blurGrp.add(opacityRow);

        const brightRow = new Adw.ActionRow({
            title: 'Blur Brightness Factor',
            subtitle: 'Compensates light/dark wallpaper behind translucent elements',
        });
        const brightAdj = new Gtk.Adjustment({
            lower: 0.4, upper: 1.0, step_increment: 0.05, value: settings.get_double('blur-brightness'),
        });
        const brightScale = new Gtk.Scale({
            orientation: Gtk.Orientation.HORIZONTAL,
            adjustment: brightAdj,
            hexpand: true,
            draw_value: true,
            digits: 2,
            value_pos: Gtk.PositionType.RIGHT,
        });
        brightScale.set_size_request(180, -1);
        brightScale.connect('value-changed', () => {
            settings.set_double('blur-brightness', parseFloat(brightScale.get_value().toFixed(2)));
        });
        brightRow.add_suffix(brightScale);
        blurGrp.add(brightRow);

        // ━━ TRACKPAD CALIBRATION PAGE ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        const trackpadPage = new Adw.PreferencesPage({ title: 'Trackpad', icon_name: 'input-touchpad-symbolic' });
        window.add(trackpadPage);

        const calGroup = new Adw.PreferencesGroup({
            title: 'Trackpad & Scroll Speed Calibration',
            description: 'Calibrate your touchpad scroll and pointer responsiveness. Synchronized directly with GNOME system settings.',
        });
        trackpadPage.add(calGroup);

        let gnomeTouchpadSettings = null;
        try {
            gnomeTouchpadSettings = new Gio.Settings({ schema_id: 'org.gnome.desktop.peripherals.touchpad' });
        } catch (_) {}

        const currentSpeed = gnomeTouchpadSettings ? gnomeTouchpadSettings.get_double('speed') : settings.get_double('trackpad-speed');

        const speedScaleRow = new Adw.ActionRow({
            title: 'Touchpad & Scroll Speed',
            subtitle: `Calibration: ${currentSpeed.toFixed(2)} (-1.0 slow to +1.0 fast)`,
        });

        const scaleAdjustment = new Gtk.Adjustment({
            lower: -1.0,
            upper: 1.0,
            step_increment: 0.05,
            page_increment: 0.2,
            value: currentSpeed,
        });

        const scale = new Gtk.Scale({
            orientation: Gtk.Orientation.HORIZONTAL,
            adjustment: scaleAdjustment,
            hexpand: true,
            draw_value: true,
            digits: 2,
            value_pos: Gtk.PositionType.RIGHT,
        });
        scale.set_size_request(200, -1);
        scale.add_mark(0.0, Gtk.PositionType.BOTTOM, 'Default');
        scale.add_mark(-1.0, Gtk.PositionType.BOTTOM, 'Slow');
        scale.add_mark(1.0, Gtk.PositionType.BOTTOM, 'Fast');

        scale.connect('value-changed', () => {
            const val = parseFloat(scale.get_value().toFixed(2));
            speedScaleRow.set_subtitle(`Calibration: ${val.toFixed(2)}`);
            settings.set_double('trackpad-speed', val);
            if (gnomeTouchpadSettings) {
                gnomeTouchpadSettings.set_double('speed', val);
            }
        });

        speedScaleRow.add_suffix(scale);
        calGroup.add(speedScaleRow);

        const naturalRow = new Adw.SwitchRow({
            title: 'Natural Scrolling',
            subtitle: 'Content moves in direction of fingers',
        });
        if (gnomeTouchpadSettings) {
            gnomeTouchpadSettings.bind('natural-scroll', naturalRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        } else {
            settings.bind('trackpad-natural-scroll', naturalRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        }
        calGroup.add(naturalRow);

        if (gnomeTouchpadSettings) {
            const tapRow = new Adw.SwitchRow({
                title: 'Tap to Click',
                subtitle: 'Enable single finger tap as click',
            });
            gnomeTouchpadSettings.bind('tap-to-click', tapRow, 'active', Gio.SettingsBindFlags.DEFAULT);
            calGroup.add(tapRow);

            const twoFingerRow = new Adw.SwitchRow({
                title: 'Two-Finger Scrolling',
                subtitle: 'Scroll by moving two fingers',
            });
            gnomeTouchpadSettings.bind('two-finger-scrolling-enabled', twoFingerRow, 'active', Gio.SettingsBindFlags.DEFAULT);
            calGroup.add(twoFingerRow);
        }

        // ━━ SENSORS PAGE ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
        const sensorsPage = new Adw.PreferencesPage({ title: 'Sensors', icon_name: 'dialog-information-symbolic' });
        window.add(sensorsPage);

        // Temperature sensor picker
        const tSensorGrp = new Adw.PreferencesGroup({ title: 'Temperature sensor', description: 'Pick which hardware sensor to display.' });
        sensorsPage.add(tSensorGrp);
        const sensors = discoverThermalSensors();
        const sensorModel = new Gtk.StringList();
        let selSensorIdx = 0;
        const curSensorPath = settings.get_string('temp-sensor-path');
        sensors.forEach((s, i) => { sensorModel.append(s.label); if (s.path === curSensorPath) selSensorIdx = i; });
        const sensorRow = new Adw.ComboRow({ title: 'Sensor source', model: sensorModel, selected: selSensorIdx });
        sensorRow.connect('notify::selected', () => { const sel = sensors[sensorRow.selected]; if (sel) settings.set_string('temp-sensor-path', sel.path); });
        tSensorGrp.add(sensorRow);

        // GPU freq path picker
        const gpuPathGrp = new Adw.PreferencesGroup({ title: 'GPU frequency source' });
        sensorsPage.add(gpuPathGrp);
        const gpuPaths = discoverGpuFreqPaths();
        const gpuModel = new Gtk.StringList();
        let selGpuIdx = 0;
        const curGpuPath = settings.get_string('gpu-freq-path');
        gpuPaths.forEach((g, i) => { gpuModel.append(g.label); if (g.path === curGpuPath) selGpuIdx = i; });
        const gpuPathRow = new Adw.ComboRow({ title: 'GPU source', model: gpuModel, selected: selGpuIdx });
        gpuPathRow.connect('notify::selected', () => { const sel = gpuPaths[gpuPathRow.selected]; if (sel) settings.set_string('gpu-freq-path', sel.path); });
        gpuPathGrp.add(gpuPathRow);

        // Fan hwmon picker
        const fanPathGrp = new Adw.PreferencesGroup({ title: 'Fan speed source' });
        sensorsPage.add(fanPathGrp);
        const fanHwmons = discoverFanHwmons();
        const fanModel = new Gtk.StringList();
        let selFanIdx = 0;
        const curFanPath = settings.get_string('fan-hwmon-path');
        fanHwmons.forEach((f, i) => { fanModel.append(f.label); if (f.path === curFanPath) selFanIdx = i; });
        const fanPathRow = new Adw.ComboRow({ title: 'Fan source', model: fanModel, selected: selFanIdx });
        fanPathRow.connect('notify::selected', () => { const sel = fanHwmons[fanPathRow.selected]; if (sel) settings.set_string('fan-hwmon-path', sel.path); });
        fanPathGrp.add(fanPathRow);

        // Battery path picker
        const batPathGrp = new Adw.PreferencesGroup({ title: 'Battery source' });
        sensorsPage.add(batPathGrp);
        const batteries = discoverBatteries();
        const batModel = new Gtk.StringList();
        let selBatIdx = 0;
        const curBatPath = settings.get_string('battery-path');
        batteries.forEach((b, i) => { batModel.append(b.label); if (b.path === curBatPath) selBatIdx = i; });
        const batPathRow = new Adw.ComboRow({ title: 'Battery', model: batModel, selected: selBatIdx });
        batPathRow.connect('notify::selected', () => { const sel = batteries[batPathRow.selected]; if (sel) settings.set_string('battery-path', sel.path); });
        batPathGrp.add(batPathRow);

        // Info
        const infoGrp = new Adw.PreferencesGroup({ title: 'Tips' });
        sensorsPage.add(infoGrp);
        const infoRow = new Adw.ActionRow({ title: 'Changes apply live', subtitle: 'Settings are re-read every refresh cycle. You can also toggle metrics, transparency blur, and calibrate trackpad directly from the popup menu.' });
        infoGrp.add(infoRow);
    }
}
