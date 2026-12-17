/**
 * SysMon Lite v6 (v2.0.0) – Preferences dialog (GNOME 45+ ESM)
 *
 * Clean monochrome Adwaita UI with 3 pages:
 *   • Visibility – Mark each metric independently for Top Bar & Dropdown
 *   • General    – Update interval, panel position, font size, compact labels, temp unit
 *   • Sensors    – Select hardware thermal, GPU, fan, and battery sysfs paths
 */

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const METRICS = [
    { key: 'cpu',   title: 'CPU Usage',        subtitle: 'Processor utilization percentage' },
    { key: 'ram',   title: 'Memory (RAM)',     subtitle: 'Used and total memory' },
    { key: 'gpu',   title: 'GPU Frequency',    subtitle: 'Active and maximum clock in MHz' },
    { key: 'temp',  title: 'Temperature',      subtitle: 'Hardware thermal sensor reading' },
    { key: 'fan',   title: 'Fan Speed',        subtitle: 'Cooling fan RPM' },
    { key: 'watts', title: 'Power Draw',       subtitle: 'Live system consumption in Watts' },
    { key: 'net',   title: 'Network Speed',    subtitle: 'Download and upload throughput' },
    { key: 'bat',   title: 'Battery',          subtitle: 'Charge percentage and remaining time' },
];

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
                    sensors.push({ path: `/sys/class/thermal/${name}/temp`, label: `${typeName} (${name}) - ${tempC}°C` });
                }
            } catch (_) {}
        }
    } catch (_) {}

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
                        const displayLabel = label
                            ? `${chipName} / ${label} (${hwName}/${fn}) - ${tempC}°C`
                            : `${chipName} (${hwName}/${fn}) - ${tempC}°C`;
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
    if (bats.length === 0)
        bats.push({ path: '/sys/class/power_supply/BAT0', label: 'BAT0 (default)' });
    return bats;
}

function discoverGpuFreqPaths() {
    const paths = [{ path: 'auto', label: 'Auto (detect DRM card)' }];
    for (const card of ['card0', 'card1', 'card2']) {
        const act = `/sys/class/drm/${card}/gt_act_freq_mhz`;
        const cur = `/sys/class/drm/${card}/gt_cur_freq_mhz`;
        const target = GLib.file_test(act, GLib.FileTest.EXISTS) ? act : cur;
        try {
            const [, vb] = GLib.file_get_contents(target);
            const freq = new TextDecoder().decode(vb).trim();
            paths.push({ path: target, label: `${card} - ${freq} MHz` });
        } catch (_) {}
    }
    return paths;
}

function discoverFanHwmons() {
    const fans = [{ path: 'auto', label: 'Auto (detect hwmon)' }];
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
                    fans.push({ path: basePath, label: `${chipName} (${hwName}) - ${rpm} RPM` });
                }
            } catch (_) {}
        }
    } catch (_) {}
    return fans;
}

export default class SysMonLitePreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        // 1. Visibility Page
        const visPage = new Adw.PreferencesPage({
            title: 'Visibility',
            icon_name: 'view-list-symbolic',
        });
        window.add(visPage);

        const visGroup = new Adw.PreferencesGroup({
            title: 'Top Bar & Dropdown Items',
            description: 'Mark which stats appear directly in the top bar and which appear in the compact dropdown menu.',
        });
        visPage.add(visGroup);

        for (const m of METRICS) {
            const row = new Adw.ActionRow({
                title: m.title,
                subtitle: m.subtitle,
            });

            const controls = new Gtk.Box({
                orientation: Gtk.Orientation.HORIZONTAL,
                spacing: 12,
                valign: Gtk.Align.CENTER,
            });

            const topCheck = new Gtk.CheckButton({ label: 'Top Bar' });
            settings.bind(`topbar-${m.key}`, topCheck, 'active', Gio.SettingsBindFlags.DEFAULT);

            const dropCheck = new Gtk.CheckButton({ label: 'Dropdown' });
            settings.bind(`dropdown-${m.key}`, dropCheck, 'active', Gio.SettingsBindFlags.DEFAULT);

            controls.append(topCheck);
            controls.append(dropCheck);
            row.add_suffix(controls);
            visGroup.add(row);
        }

        // 2. General Page
        const generalPage = new Adw.PreferencesPage({
            title: 'General',
            icon_name: 'preferences-system-symbolic',
        });
        window.add(generalPage);

        const refreshGroup = new Adw.PreferencesGroup({ title: 'Polling & Units' });
        generalPage.add(refreshGroup);

        const intervalRow = new Adw.SpinRow({
            title: 'Update interval',
            subtitle: 'Seconds between Rust telemetry polls (1–60)',
            adjustment: new Gtk.Adjustment({
                lower: 1, upper: 60, step_increment: 1, page_increment: 5,
                value: settings.get_int('update-interval'),
            }),
        });
        settings.bind('update-interval', intervalRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        refreshGroup.add(intervalRow);

        const unitModel = new Gtk.StringList();
        ['Celsius (°C)', 'Fahrenheit (°F)'].forEach(u => unitModel.append(u));
        const unitRow = new Adw.ComboRow({
            title: 'Temperature unit',
            model: unitModel,
            selected: settings.get_string('temp-unit') === 'F' ? 1 : 0,
        });
        unitRow.connect('notify::selected', () => {
            settings.set_string('temp-unit', unitRow.selected === 1 ? 'F' : 'C');
        });
        refreshGroup.add(unitRow);

        const panelGroup = new Adw.PreferencesGroup({ title: 'Top Bar Layout' });
        generalPage.add(panelGroup);

        const posModel = new Gtk.StringList();
        ['left', 'center', 'right'].forEach(p => posModel.append(p));
        const posIdx = Math.max(0, ['left', 'center', 'right'].indexOf(settings.get_string('panel-position')));
        const posRow = new Adw.ComboRow({ title: 'Panel position', model: posModel, selected: posIdx });
        posRow.connect('notify::selected', () => {
            settings.set_string('panel-position', ['left', 'center', 'right'][posRow.selected]);
        });
        panelGroup.add(posRow);

        const orderRow = new Adw.SpinRow({
            title: 'Position index',
            subtitle: '0 = leftmost within the chosen panel box',
            adjustment: new Gtk.Adjustment({
                lower: 0, upper: 20, step_increment: 1,
                value: settings.get_int('panel-order'),
            }),
        });
        settings.bind('panel-order', orderRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        panelGroup.add(orderRow);

        const fontRow = new Adw.SpinRow({
            title: 'Font size',
            subtitle: 'Top-bar label font size in pixels',
            adjustment: new Gtk.Adjustment({
                lower: 8, upper: 20, step_increment: 1,
                value: settings.get_int('font-size'),
            }),
        });
        settings.bind('font-size', fontRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        panelGroup.add(fontRow);

        const compactRow = new Adw.SwitchRow({
            title: 'Compact labels',
            subtitle: 'Use shorter prefixes (e.g. "C 18%" instead of "CPU 18%")',
        });
        settings.bind('compact-mode', compactRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        panelGroup.add(compactRow);

        // 3. Sensors Page
        const sensorsPage = new Adw.PreferencesPage({
            title: 'Sensors',
            icon_name: 'utilities-system-monitor-symbolic',
        });
        window.add(sensorsPage);

        const tSensorGrp = new Adw.PreferencesGroup({ title: 'Temperature Sensor' });
        sensorsPage.add(tSensorGrp);
        const sensors = discoverThermalSensors();
        const sensorModel = new Gtk.StringList();
        let selSensorIdx = 0;
        const curSensorPath = settings.get_string('temp-sensor-path');
        sensors.forEach((s, i) => { sensorModel.append(s.label); if (s.path === curSensorPath) selSensorIdx = i; });
        const sensorRow = new Adw.ComboRow({ title: 'Sensor source', model: sensorModel, selected: selSensorIdx });
        sensorRow.connect('notify::selected', () => {
            const sel = sensors[sensorRow.selected];
            if (sel) settings.set_string('temp-sensor-path', sel.path);
        });
        tSensorGrp.add(sensorRow);

        const gpuPathGrp = new Adw.PreferencesGroup({ title: 'GPU Frequency Source' });
        sensorsPage.add(gpuPathGrp);
        const gpuPaths = discoverGpuFreqPaths();
        const gpuModel = new Gtk.StringList();
        let selGpuIdx = 0;
        const curGpuPath = settings.get_string('gpu-freq-path');
        gpuPaths.forEach((g, i) => { gpuModel.append(g.label); if (g.path === curGpuPath) selGpuIdx = i; });
        const gpuPathRow = new Adw.ComboRow({ title: 'GPU source', model: gpuModel, selected: selGpuIdx });
        gpuPathRow.connect('notify::selected', () => {
            const sel = gpuPaths[gpuPathRow.selected];
            if (sel) settings.set_string('gpu-freq-path', sel.path);
        });
        gpuPathGrp.add(gpuPathRow);

        const fanPathGrp = new Adw.PreferencesGroup({ title: 'Fan Speed Source' });
        sensorsPage.add(fanPathGrp);
        const fanHwmons = discoverFanHwmons();
        const fanModel = new Gtk.StringList();
        let selFanIdx = 0;
        const curFanPath = settings.get_string('fan-hwmon-path');
        fanHwmons.forEach((f, i) => { fanModel.append(f.label); if (f.path === curFanPath) selFanIdx = i; });
        const fanPathRow = new Adw.ComboRow({ title: 'Fan source', model: fanModel, selected: selFanIdx });
        fanPathRow.connect('notify::selected', () => {
            const sel = fanHwmons[fanPathRow.selected];
            if (sel) settings.set_string('fan-hwmon-path', sel.path);
        });
        fanPathGrp.add(fanPathRow);

        const batPathGrp = new Adw.PreferencesGroup({ title: 'Battery Source' });
        sensorsPage.add(batPathGrp);
        const batteries = discoverBatteries();
        const batModel = new Gtk.StringList();
        let selBatIdx = 0;
        const curBatPath = settings.get_string('battery-path');
        batteries.forEach((b, i) => { batModel.append(b.label); if (b.path === curBatPath) selBatIdx = i; });
        const batPathRow = new Adw.ComboRow({ title: 'Battery', model: batModel, selected: selBatIdx });
        batPathRow.connect('notify::selected', () => {
            const sel = batteries[batPathRow.selected];
            if (sel) settings.set_string('battery-path', sel.path);
        });
        batPathGrp.add(batPathRow);
    }
}
