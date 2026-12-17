use std::env;
use std::fs;
use std::io::{self, BufRead, Write};
use std::path::Path;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::thread;
use std::time::{Duration, Instant};

struct Config {
    interval_secs: u64,
    temp_path: String,
    gpu_path: String,
    fan_path: String,
    bat_path: String,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            interval_secs: 3,
            temp_path: "auto".to_string(),
            gpu_path: "auto".to_string(),
            fan_path: "auto".to_string(),
            bat_path: "/sys/class/power_supply/BAT0".to_string(),
        }
    }
}

enum Command {
    SetInterval(u64),
    SetTempPath(String),
    SetGpuPath(String),
    SetFanPath(String),
    SetBatPath(String),
    Refresh,
    Quit,
}

#[derive(Default, Clone, Copy)]
struct CpuSample {
    idle: u64,
    total: u64,
}

#[derive(Default, Clone, Copy)]
struct NetSample {
    rx_bytes: u64,
    tx_bytes: u64,
    at: Option<Instant>,
}

struct TelemetryState {
    prev_cpu: CpuSample,
    prev_net: NetSample,
    resolved_temp: Option<String>,
    resolved_gpu: Option<String>,
    resolved_fan: Option<String>,
}

impl TelemetryState {
    fn new() -> Self {
        let mut s = Self {
            prev_cpu: CpuSample::default(),
            prev_net: NetSample::default(),
            resolved_temp: None,
            resolved_gpu: None,
            resolved_fan: None,
        };
        // Prime initial CPU and network baselines
        let _ = s.read_cpu_percent();
        let _ = s.read_net_speed();
        s
    }

    fn invalidate_paths(&mut self) {
        self.resolved_temp = None;
        self.resolved_gpu = None;
        self.resolved_fan = None;
    }

    fn read_cpu_percent(&mut self) -> i32 {
        let content = match fs::read_to_string("/proc/stat") {
            Ok(c) => c,
            Err(_) => return -1,
        };
        let first_line = match content.lines().next() {
            Some(l) => l,
            None => return -1,
        };
        let mut vals = first_line.split_whitespace().skip(1).filter_map(|s| s.parse::<u64>().ok());
        let user = vals.next().unwrap_or(0);
        let nice = vals.next().unwrap_or(0);
        let system = vals.next().unwrap_or(0);
        let idle = vals.next().unwrap_or(0);
        let iowait = vals.next().unwrap_or(0);
        let irq = vals.next().unwrap_or(0);
        let softirq = vals.next().unwrap_or(0);
        let steal = vals.next().unwrap_or(0);

        let idle_all = idle + iowait;
        let total = user + nice + system + idle_all + irq + softirq + steal;

        let d_idle = idle_all.saturating_sub(self.prev_cpu.idle);
        let d_total = total.saturating_sub(self.prev_cpu.total);

        self.prev_cpu = CpuSample { idle: idle_all, total };

        if d_total == 0 {
            0
        } else {
            (((d_total.saturating_sub(d_idle)) as f64 / d_total as f64) * 100.0).round() as i32
        }
    }

    fn read_ram_info(&self) -> (i32, u64, u64) {
        let content = match fs::read_to_string("/proc/meminfo") {
            Ok(c) => c,
            Err(_) => return (-1, 0, 0),
        };
        let mut total_kb: u64 = 0;
        let mut avail_kb: u64 = 0;
        for line in content.lines() {
            if let Some(rest) = line.strip_prefix("MemTotal:") {
                total_kb = rest.split_whitespace().next().and_then(|s| s.parse().ok()).unwrap_or(0);
            } else if let Some(rest) = line.strip_prefix("MemAvailable:") {
                avail_kb = rest.split_whitespace().next().and_then(|s| s.parse().ok()).unwrap_or(0);
            }
            if total_kb > 0 && avail_kb > 0 {
                break;
            }
        }
        if total_kb == 0 {
            return (0, 0, 0);
        }
        let used_kb = total_kb.saturating_sub(avail_kb);
        let pct = ((used_kb as f64 / total_kb as f64) * 100.0).round() as i32;
        (pct, used_kb / 1024, total_kb / 1024)
    }

    fn read_net_speed(&mut self) -> (u64, u64, String) {
        let content = match fs::read_to_string("/proc/net/dev") {
            Ok(c) => c,
            Err(_) => return (0, 0, String::new()),
        };

        let now = Instant::now();
        let mut total_rx: u64 = 0;
        let mut total_tx: u64 = 0;
        let mut primary_iface = String::new();
        let mut max_traffic: u64 = 0;

        for line in content.lines().skip(2) {
            let parts: Vec<&str> = line.split(':').collect();
            if parts.len() != 2 {
                continue;
            }
            let iface = parts[0].trim();
            if iface == "lo"
                || iface.starts_with("veth")
                || iface.starts_with("docker")
                || iface.starts_with("br-")
                || iface.starts_with("virbr")
            {
                continue;
            }
            let nums: Vec<u64> = parts[1]
                .split_whitespace()
                .filter_map(|s| s.parse::<u64>().ok())
                .collect();
            if nums.len() < 9 {
                continue;
            }
            let rx = nums[0];
            let tx = nums[8];
            total_rx = total_rx.saturating_add(rx);
            total_tx = total_tx.saturating_add(tx);

            let combined = rx.saturating_add(tx);
            if primary_iface.is_empty() || combined > max_traffic {
                max_traffic = combined;
                primary_iface = iface.to_string();
            }
        }

        let (rx_bps, tx_bps) = if let Some(prev_at) = self.prev_net.at {
            let elapsed = now.duration_since(prev_at).as_secs_f64();
            if elapsed > 0.05 {
                let drx = total_rx.saturating_sub(self.prev_net.rx_bytes) as f64 / elapsed;
                let dtx = total_tx.saturating_sub(self.prev_net.tx_bytes) as f64 / elapsed;
                (drx.round() as u64, dtx.round() as u64)
            } else {
                (0, 0)
            }
        } else {
            (0, 0)
        };

        self.prev_net = NetSample {
            rx_bytes: total_rx,
            tx_bytes: total_tx,
            at: Some(now),
        };

        (rx_bps, tx_bps, primary_iface)
    }

    fn resolve_gpu_path(&mut self, cfg_path: &str) -> Option<String> {
        if cfg_path != "auto" && !cfg_path.is_empty() {
            return Some(cfg_path.to_string());
        }
        if let Some(ref cached) = self.resolved_gpu {
            return Some(cached.clone());
        }
        for card in ["card1", "card0", "card2"] {
            let act = format!("/sys/class/drm/{card}/gt_act_freq_mhz");
            if Path::new(&act).exists() {
                self.resolved_gpu = Some(act.clone());
                return Some(act);
            }
            let cur = format!("/sys/class/drm/{card}/gt_cur_freq_mhz");
            if Path::new(&cur).exists() {
                self.resolved_gpu = Some(cur.clone());
                return Some(cur);
            }
        }
        None
    }

    fn read_gpu_info(&mut self, cfg_path: &str) -> (i64, i64) {
        let freq_path = match self.resolve_gpu_path(cfg_path) {
            Some(p) => p,
            None => return (-1, -1),
        };
        let dir = Path::new(&freq_path)
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default();

        let act_path = format!("{dir}/gt_act_freq_mhz");
        let cur = read_i64(&act_path)
            .or_else(|| read_i64(&freq_path))
            .unwrap_or(-1);
        let max = read_i64(&format!("{dir}/gt_max_freq_mhz")).unwrap_or(-1);
        (cur, max)
    }

    fn resolve_temp_path(&mut self, cfg_path: &str) -> String {
        if cfg_path != "auto" && !cfg_path.is_empty() {
            return cfg_path.to_string();
        }
        if let Some(ref cached) = self.resolved_temp {
            return cached.clone();
        }
        if let Ok(entries) = fs::read_dir("/sys/class/hwmon") {
            for entry in entries.flatten() {
                let base = entry.path();
                if read_trimmed(base.join("name")).as_deref() == Some("coretemp") {
                    let p = base.join("temp1_input");
                    if p.exists() {
                        let s = p.to_string_lossy().to_string();
                        self.resolved_temp = Some(s.clone());
                        return s;
                    }
                }
            }
        }
        for preferred in ["x86_pkg_temp", "TCPU", "TCPU_PCI", "acpitz"] {
            for i in 0..20 {
                let tz_type = format!("/sys/class/thermal/thermal_zone{i}/type");
                if read_trimmed(&tz_type).as_deref() == Some(preferred) {
                    let tz_temp = format!("/sys/class/thermal/thermal_zone{i}/temp");
                    if Path::new(&tz_temp).exists() {
                        self.resolved_temp = Some(tz_temp.clone());
                        return tz_temp;
                    }
                }
            }
        }
        let fallback = "/sys/class/thermal/thermal_zone0/temp".to_string();
        self.resolved_temp = Some(fallback.clone());
        fallback
    }

    fn read_temp_c(&mut self, cfg_path: &str) -> i32 {
        let path = self.resolve_temp_path(cfg_path);
        match read_i64(&path) {
            Some(v) if v > 1000 => ((v as f64) / 1000.0).round() as i32,
            Some(v) if v > 0 && v < 150 => v as i32,
            _ => -1,
        }
    }

    fn resolve_fan_path(&mut self, cfg_path: &str) -> Option<String> {
        if cfg_path != "auto" && !cfg_path.is_empty() {
            return Some(cfg_path.to_string());
        }
        if let Some(ref cached) = self.resolved_fan {
            return Some(cached.clone());
        }
        if let Ok(entries) = fs::read_dir("/sys/class/hwmon") {
            let mut fallback: Option<String> = None;
            for entry in entries.flatten() {
                let base = entry.path();
                let name = read_trimmed(base.join("name")).unwrap_or_default();
                if name == "asus" || name == "asus-nb-wmi" {
                    let s = base.to_string_lossy().to_string();
                    self.resolved_fan = Some(s.clone());
                    return Some(s);
                }
                if fallback.is_none() && base.join("fan1_input").exists() {
                    fallback = Some(base.to_string_lossy().to_string());
                }
            }
            if let Some(fb) = fallback {
                self.resolved_fan = Some(fb.clone());
                return Some(fb);
            }
        }
        None
    }

    fn read_fan_info(&mut self, cfg_path: &str) -> (i32, String, i32, String) {
        let base = match self.resolve_fan_path(cfg_path) {
            Some(p) => p,
            None => return (-1, String::new(), -1, String::new()),
        };
        let f1 = read_i64(&format!("{base}/fan1_input")).map(|v| v as i32).unwrap_or(-1);
        let f1_lbl = read_trimmed(&format!("{base}/fan1_label")).unwrap_or_else(|| "fan1".to_string());
        let f2 = read_i64(&format!("{base}/fan2_input")).map(|v| v as i32).unwrap_or(-1);
        let f2_lbl = read_trimmed(&format!("{base}/fan2_label")).unwrap_or_else(|| "fan2".to_string());
        (f1, f1_lbl, f2, f2_lbl)
    }

    fn read_battery_info(&self, bat_path: &str) -> (i32, String, String, f64, f64, f64) {
        let status = read_trimmed(format!("{bat_path}/status")).unwrap_or_else(|| "Unknown".to_string());
        let cap = read_i64(&format!("{bat_path}/capacity")).map(|v| v as i32).unwrap_or(-1);
        let energy_now = read_i64(&format!("{bat_path}/energy_now")).unwrap_or(0) as f64;
        let energy_full = read_i64(&format!("{bat_path}/energy_full")).unwrap_or(0) as f64;
        let mut power_now = read_i64(&format!("{bat_path}/power_now")).unwrap_or(0) as f64;

        if power_now <= 0.0 {
            let cur = read_i64(&format!("{bat_path}/current_now")).unwrap_or(0) as f64;
            let volt = read_i64(&format!("{bat_path}/voltage_now")).unwrap_or(0) as f64;
            if cur > 0.0 && volt > 0.0 {
                power_now = (cur * volt) / 1_000_000.0;
            }
        }

        let mut time_str = String::new();
        if status == "Discharging" && power_now > 0.0 {
            let h = energy_now / power_now;
            let hours = h.floor() as u64;
            let mins = ((h - h.floor()) * 60.0).round() as u64;
            let (hours, mins) = if mins == 60 { (hours + 1, 0) } else { (hours, mins) };
            time_str = format!("{hours}h{mins:02}m");
        } else if status == "Charging" && power_now > 0.0 {
            let rem = energy_full - energy_now;
            if rem > 0.0 {
                let h = rem / power_now;
                let hours = h.floor() as u64;
                let mins = ((h - h.floor()) * 60.0).round() as u64;
                let (hours, mins) = if mins == 60 { (hours + 1, 0) } else { (hours, mins) };
                time_str = format!("+{hours}h{mins:02}m");
            } else {
                time_str = "Full".to_string();
            }
        } else if status == "Full" || status == "Not charging" {
            time_str = "Full".to_string();
        }

        let watts = if power_now > 0.0 { power_now / 1_000_000.0 } else { 0.0 };
        let wh_now = energy_now / 1_000_000.0;
        let wh_full = energy_full / 1_000_000.0;
        (cap, status, time_str, watts, wh_now, wh_full)
    }

    fn emit_json(&mut self, cfg: &Config) -> String {
        let cpu = self.read_cpu_percent();
        let (ram_pct, ram_used_mb, ram_total_mb) = self.read_ram_info();
        let (gpu_cur, gpu_max) = self.read_gpu_info(&cfg.gpu_path);
        let temp_c = self.read_temp_c(&cfg.temp_path);
        let (fan1, fan1_lbl, fan2, fan2_lbl) = self.read_fan_info(&cfg.fan_path);
        let (bat_pct, bat_status, bat_time, watts, wh_now, wh_full) = self.read_battery_info(&cfg.bat_path);
        let (net_rx, net_tx, net_iface) = self.read_net_speed();
        let profile = read_trimmed("/sys/firmware/acpi/platform_profile").unwrap_or_default();
        let choices_raw = read_trimmed("/sys/firmware/acpi/platform_profile_choices").unwrap_or_default();
        let choices_json: Vec<String> = choices_raw
            .split_whitespace()
            .map(|c| format!("\"{}\"", json_escape(c)))
            .collect();

        format!(
            "{{\"cpu\":{},\"ram_pct\":{},\"ram_used_mb\":{},\"ram_total_mb\":{},\"gpu_cur\":{},\"gpu_max\":{},\"temp_c\":{},\"fan1\":{},\"fan1_label\":\"{}\",\"fan2\":{},\"fan2_label\":\"{}\",\"watts\":{:.1},\"bat_pct\":{},\"bat_status\":\"{}\",\"bat_time\":\"{}\",\"wh_now\":{:.1},\"wh_full\":{:.1},\"net_rx\":{},\"net_tx\":{},\"net_iface\":\"{}\",\"profile\":\"{}\",\"profiles\":[{}]}}",
            cpu,
            ram_pct,
            ram_used_mb,
            ram_total_mb,
            gpu_cur,
            gpu_max,
            temp_c,
            fan1,
            json_escape(&fan1_lbl),
            fan2,
            json_escape(&fan2_lbl),
            watts,
            bat_pct,
            json_escape(&bat_status),
            json_escape(&bat_time),
            wh_now,
            wh_full,
            net_rx,
            net_tx,
            json_escape(&net_iface),
            json_escape(&profile),
            choices_json.join(",")
        )
    }
}

fn read_trimmed<P: AsRef<Path>>(path: P) -> Option<String> {
    fs::read_to_string(path).ok().map(|s| s.trim().to_string())
}

fn read_i64(path: &str) -> Option<i64> {
    read_trimmed(path)?.parse::<i64>().ok()
}

fn json_escape(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c => out.push(c),
        }
    }
    out
}

fn main() {
    let args: Vec<String> = env::args().collect();
    let mut once = false;
    let mut cfg = Config::default();

    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--once" => once = true,
            "--interval" if i + 1 < args.len() => {
                cfg.interval_secs = args[i + 1].parse::<u64>().unwrap_or(3).clamp(1, 60);
                i += 1;
            }
            "--temp" if i + 1 < args.len() => {
                cfg.temp_path = args[i + 1].clone();
                i += 1;
            }
            "--gpu" if i + 1 < args.len() => {
                cfg.gpu_path = args[i + 1].clone();
                i += 1;
            }
            "--fan" if i + 1 < args.len() => {
                cfg.fan_path = args[i + 1].clone();
                i += 1;
            }
            "--bat" if i + 1 < args.len() => {
                cfg.bat_path = args[i + 1].clone();
                i += 1;
            }
            _ => {}
        }
        i += 1;
    }

    let mut state = TelemetryState::new();

    if once {
        thread::sleep(Duration::from_millis(150));
        println!("{}", state.emit_json(&cfg));
        return;
    }

    let (tx, rx) = mpsc::channel::<Command>();
    thread::spawn(move || {
        let stdin = io::stdin();
        for line in stdin.lock().lines().map_while(Result::ok) {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if trimmed == "quit" {
                let _ = tx.send(Command::Quit);
                break;
            } else if trimmed == "refresh" {
                let _ = tx.send(Command::Refresh);
            } else if let Some(rest) = trimmed.strip_prefix("interval ") {
                if let Ok(sec) = rest.trim().parse::<u64>() {
                    let _ = tx.send(Command::SetInterval(sec.clamp(1, 60)));
                }
            } else if let Some(rest) = trimmed.strip_prefix("temp ") {
                let _ = tx.send(Command::SetTempPath(rest.trim().to_string()));
            } else if let Some(rest) = trimmed.strip_prefix("gpu ") {
                let _ = tx.send(Command::SetGpuPath(rest.trim().to_string()));
            } else if let Some(rest) = trimmed.strip_prefix("fan ") {
                let _ = tx.send(Command::SetFanPath(rest.trim().to_string()));
            } else if let Some(rest) = trimmed.strip_prefix("bat ") {
                let _ = tx.send(Command::SetBatPath(rest.trim().to_string()));
            }
        }
    });

    // Brief prime pause so the very first emission has meaningful CPU & network rates
    thread::sleep(Duration::from_millis(200));

    let mut stdout = io::BufWriter::new(io::stdout().lock());
    loop {
        let line = state.emit_json(&cfg);
        if writeln!(stdout, "{line}").is_err() || stdout.flush().is_err() {
            break;
        }

        match rx.recv_timeout(Duration::from_secs(cfg.interval_secs)) {
            Ok(cmd) => match cmd {
                Command::SetInterval(s) => cfg.interval_secs = s,
                Command::SetTempPath(p) => {
                    cfg.temp_path = p;
                    state.invalidate_paths();
                }
                Command::SetGpuPath(p) => {
                    cfg.gpu_path = p;
                    state.invalidate_paths();
                }
                Command::SetFanPath(p) => {
                    cfg.fan_path = p;
                    state.invalidate_paths();
                }
                Command::SetBatPath(p) => {
                    cfg.bat_path = p;
                }
                Command::Refresh => {}
                Command::Quit => break,
            },
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }
}
