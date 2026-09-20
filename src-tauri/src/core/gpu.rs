use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::process::Command;
use std::sync::{Mutex, OnceLock};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

const CREATE_NO_WINDOW: u32 = 0x08000000;
const BELOW_NORMAL_PRIORITY: u32 = 0x00004000;
const HIDDEN_BELOW_NORMAL: u32 = CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY;

const CLOCK_MIN_MHZ: u32 = 1100;
const CLOCK_MAX_MHZ: u32 = 1800;
const DEFAULT_HW_MIN_CLOCK: u32 = 210;

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct GpuTelemetry {
    pub available: bool,
    pub name: String,
    pub temperature_c: f64,
    pub hotspot_c: Option<f64>,
    pub power_w: f64,
    pub core_clock_mhz: u32,
    pub memory_clock_mhz: u32,
    pub gpu_util_pct: f64,
    pub mem_util_pct: f64,
    pub clock_locked: bool,
    pub locked_max_mhz: Option<u32>,
    pub message: String,
}

impl Default for GpuTelemetry {
    fn default() -> Self {
        Self {
            available: false,
            name: String::new(),
            temperature_c: 0.0,
            hotspot_c: None,
            power_w: 0.0,
            core_clock_mhz: 0,
            memory_clock_mhz: 0,
            gpu_util_pct: 0.0,
            mem_util_pct: 0.0,
            clock_locked: false,
            locked_max_mhz: None,
            message: "No NVIDIA GPU detected.".to_string(),
        }
    }
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct GpuCommandResponse {
    pub success: bool,
    pub message: String,
    pub data: Option<GpuTelemetry>,
}

struct ClockLockState {
    locked: bool,
    max_mhz: u32,
}

fn clock_lock_state() -> &'static Mutex<ClockLockState> {
    static STATE: OnceLock<Mutex<ClockLockState>> = OnceLock::new();
    STATE.get_or_init(|| Mutex::new(ClockLockState { locked: false, max_mhz: 0 }))
}

fn set_lock_state(locked: bool, max_mhz: u32) {
    if let Ok(mut state) = clock_lock_state().lock() {
        state.locked = locked;
        state.max_mhz = if locked { max_mhz } else { 0 };
    }
}

fn current_lock_state() -> (bool, Option<u32>) {
    clock_lock_state()
        .lock()
        .ok()
        .map(|s| {
            if s.locked {
                (true, Some(s.max_mhz))
            } else {
                (false, None)
            }
        })
        .unwrap_or((false, None))
}

fn find_nvidia_smi() -> Option<PathBuf> {
    static FOUND: OnceLock<PathBuf> = OnceLock::new();
    if let Some(path) = FOUND.get() {
        return Some(path.clone());
    }

    let candidates = [
        PathBuf::from(r"C:\Windows\System32\nvidia-smi.exe"),
        PathBuf::from(r"C:\Program Files\NVIDIA Corporation\NVSMI\nvidia-smi.exe"),
    ];
    for path in candidates {
        if path.exists() {
            let _ = FOUND.set(path.clone());
            return Some(path);
        }
    }

    #[cfg(windows)]
    {
        let mut cmd = Command::new("where");
        cmd.arg("nvidia-smi");
        cmd.creation_flags(CREATE_NO_WINDOW);
        if let Ok(output) = cmd.output() {
            if output.status.success() {
                if let Some(line) = String::from_utf8_lossy(&output.stdout).lines().next() {
                    let trimmed = line.trim();
                    if !trimmed.is_empty() {
                        let path = PathBuf::from(trimmed);
                        if path.exists() {
                            let _ = FOUND.set(path.clone());
                            return Some(path);
                        }
                    }
                }
            }
        }
    }

    None
}

fn parse_numeric<T: std::str::FromStr>(raw: &str) -> Option<T> {
    let trimmed = raw.trim().trim_matches('"');
    if trimmed.is_empty()
        || trimmed.eq_ignore_ascii_case("n/a")
        || trimmed.eq_ignore_ascii_case("[n/a]")
        || trimmed.eq_ignore_ascii_case("[not supported]")
    {
        return None;
    }
    trimmed.parse().ok()
}

fn run_nvidia_smi(args: &[&str]) -> Result<String, String> {
    let smi = find_nvidia_smi().ok_or_else(|| {
        "nvidia-smi was not found. Install or repair the NVIDIA display driver.".to_string()
    })?;

    let mut cmd = Command::new(&smi);
    cmd.args(args);
    #[cfg(windows)]
    cmd.creation_flags(HIDDEN_BELOW_NORMAL);

    let output = cmd
        .output()
        .map_err(|e| format!("Failed to execute nvidia-smi: {}", e))?;
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    let combined = if stderr.is_empty() {
        stdout.clone()
    } else {
        format!("{}\n{}", stdout, stderr)
    };

    if !output.status.success() {
        return Err(if combined.is_empty() {
            format!(
                "nvidia-smi exited with status {}",
                output.status.code().unwrap_or(-1)
            )
        } else {
            combined
        });
    }

    let lower = combined.to_lowercase();
    if lower.contains("not supported for this gpu")
        || lower.contains("insufficient permissions")
        || lower.contains("was not found")
        || lower.contains("no devices were found")
    {
        return Err(combined);
    }

    Ok(stdout)
}

fn omen_script_path() -> String {
    let mut resolved = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|dir| dir.join("resources").join("OmenHwCtl.ps1")))
        .filter(|p| p.exists())
        .map(|p| p.to_string_lossy().to_string());

    if resolved.is_none() {
        let dev_path = std::path::Path::new("resources").join("OmenHwCtl.ps1");
        if dev_path.exists() {
            resolved = Some(dev_path.to_string_lossy().to_string());
        }
    }

    resolved.unwrap_or_else(|| String::from("OmenHwCtl.ps1"))
}

fn clamp_max_clock(max_mhz: u32) -> u32 {
    max_mhz.clamp(CLOCK_MIN_MHZ, CLOCK_MAX_MHZ)
}

fn cached_hw_min_clock() -> u32 {
    static MIN_CLOCK: OnceLock<u32> = OnceLock::new();
    *MIN_CLOCK.get_or_init(|| {
        match run_nvidia_smi(&[
            "--query-gpu=clocks.min.graphics",
            "--format=csv,noheader,nounits",
        ]) {
            Ok(raw) => parse_numeric::<u32>(&raw).filter(|v| *v > 0 && *v < CLOCK_MIN_MHZ).unwrap_or(DEFAULT_HW_MIN_CLOCK),
            Err(_) => DEFAULT_HW_MIN_CLOCK,
        }
    })
}

pub fn detect_nvidia_gpu() -> bool {
    crate::core::ryzen_adj::get_dgpu_brand() == "NVIDIA" || find_nvidia_smi().is_some()
}

pub fn get_gpu_telemetry() -> GpuTelemetry {
    if crate::core::ryzen_adj::get_dgpu_brand() != "NVIDIA" && find_nvidia_smi().is_none() {
        return GpuTelemetry::default();
    }

    if find_nvidia_smi().is_none() {
        return GpuTelemetry {
            available: false,
            name: "NVIDIA".to_string(),
            message: "NVIDIA GPU detected, but nvidia-smi is not available.".to_string(),
            ..GpuTelemetry::default()
        };
    }

    let query = run_nvidia_smi(&[
        "--query-gpu=temperature.gpu,power.draw,clocks.current.graphics,clocks.current.memory,utilization.gpu,utilization.memory,name",
        "--format=csv,noheader,nounits",
    ]);

    let line = match query {
        Ok(line) => line,
        Err(err) => {
            return GpuTelemetry {
                available: false,
                name: "NVIDIA".to_string(),
                message: if err.is_empty() {
                    "Failed to query NVIDIA GPU telemetry.".to_string()
                } else {
                    err
                },
                ..GpuTelemetry::default()
            };
        }
    };

    let first_line = line.lines().next().unwrap_or("").trim();
    let mut parts: Vec<&str> = first_line.split(',').map(|s| s.trim()).collect();
    if parts.len() < 6 {
        return GpuTelemetry {
            available: false,
            name: "NVIDIA".to_string(),
            message: format!("Unexpected nvidia-smi telemetry format: {}", first_line),
            ..GpuTelemetry::default()
        };
    }

    let temperature_c = parse_numeric::<f64>(parts[0]).unwrap_or(0.0);
    let power_w = parse_numeric::<f64>(parts[1]).unwrap_or(0.0);
    let core_clock_mhz = parse_numeric::<u32>(parts[2]).unwrap_or(0);
    let memory_clock_mhz = parse_numeric::<u32>(parts[3]).unwrap_or(0);
    let gpu_util_pct = parse_numeric::<f64>(parts[4]).unwrap_or(0.0);
    let mem_util_pct = parse_numeric::<f64>(parts[5]).unwrap_or(0.0);
    let name = if parts.len() > 6 {
        parts.drain(6..).collect::<Vec<_>>().join(", ")
    } else {
        "NVIDIA GPU".to_string()
    };

    let (clock_locked, locked_max_mhz) = current_lock_state();

    GpuTelemetry {
        available: true,
        name,
        temperature_c,
        hotspot_c: None,
        power_w,
        core_clock_mhz,
        memory_clock_mhz,
        gpu_util_pct,
        mem_util_pct,
        clock_locked,
        locked_max_mhz,
        message: if clock_locked {
            format!(
                "Clock clamp active at {} MHz.",
                locked_max_mhz.unwrap_or(0)
            )
        } else {
            "NVIDIA GPU telemetry OK.".to_string()
        },
    }
}

pub fn set_gpu_clock_limit(max_mhz: u32) -> Result<GpuCommandResponse, String> {
    if !detect_nvidia_gpu() {
        return Err("No NVIDIA GPU detected.".to_string());
    }

    let max_mhz = clamp_max_clock(max_mhz);
    let min_mhz = cached_hw_min_clock().min(max_mhz);
    let spec = format!("{},{}", min_mhz, max_mhz);

    match run_nvidia_smi(&["-lgc", &spec]) {
        Ok(stdout) => {
            set_lock_state(true, max_mhz);
            crate::core::logger::add_log(&format!(
                "GPU clock clamp applied: min={} max={} MHz",
                min_mhz, max_mhz
            ));
            Ok(GpuCommandResponse {
                success: true,
                message: if stdout.is_empty() {
                    format!("GPU max clock clamped to {} MHz.", max_mhz)
                } else {
                    stdout
                },
                data: Some(get_gpu_telemetry()),
            })
        }
        Err(e) => {
            crate::core::logger::add_log(&format!("GPU clock clamp failed: {}", e));
            Err(e)
        }
    }
}

pub fn reset_gpu_clock_limit() -> Result<GpuCommandResponse, String> {
    if find_nvidia_smi().is_none() {
        return Err("nvidia-smi was not found.".to_string());
    }

    match run_nvidia_smi(&["-rgc"]) {
        Ok(stdout) => {
            set_lock_state(false, 0);
            crate::core::logger::add_log("GPU clock clamp reset (nvidia-smi -rgc)");
            Ok(GpuCommandResponse {
                success: true,
                message: if stdout.is_empty() {
                    "GPU clock clamp reset to stock boost.".to_string()
                } else {
                    stdout
                },
                data: Some(get_gpu_telemetry()),
            })
        }
        Err(e) => {
            crate::core::logger::add_log(&format!("GPU clock reset failed: {}", e));
            Err(e)
        }
    }
}

pub fn set_gpu_tgp_mode(mode: &str) -> Result<GpuCommandResponse, String> {
    let info = crate::core::system_info::get_system_hardware_info();
    if !info.is_hp {
        return Err("HP WMI GPU TGP policies are only available on HP systems.".to_string());
    }

    let flag = match mode {
        "min" => "-MinGpuPower",
        "med" => "-MedGpuPower",
        "max" => "-MaxGpuPower",
        _ => {
            return Err(format!(
                "Unknown GPU TGP mode '{}'. Use min, med, or max.",
                mode
            ))
        }
    };

    let script_path = omen_script_path();
    let full_command = format!("& '{}' {}", script_path, flag);
    match crate::core::ps_session::run_command(&full_command) {
        Ok(output_str) => {
            crate::core::logger::add_log(&format!(
                "GPU TGP mode '{}' applied via {}: {}",
                mode,
                flag,
                output_str.trim()
            ));
            Ok(GpuCommandResponse {
                success: true,
                message: format!("GPU TGP mode set to {}.", mode),
                data: Some(get_gpu_telemetry()),
            })
        }
        Err(e) => {
            let msg = format!("Failed to set GPU TGP mode: {}", e);
            crate::core::logger::add_log(&msg);
            Err(msg)
        }
    }
}

pub fn apply_saved_gpu_limits(enabled: bool, max_mhz: u32, tgp_mode: &str) {
    if enabled {
        match set_gpu_clock_limit(max_mhz) {
            Ok(res) => println!("[GPU] Clock clamp applied: {}", res.message.trim()),
            Err(e) => println!("[GPU] Clock clamp skipped: {}", e),
        }
    }

    if !tgp_mode.is_empty() {
        match set_gpu_tgp_mode(tgp_mode) {
            Ok(res) => println!("[GPU] TGP mode applied: {}", res.message.trim()),
            Err(e) => println!("[GPU] TGP mode skipped: {}", e),
        }
    }
}
