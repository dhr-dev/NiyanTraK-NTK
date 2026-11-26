mod core;

use crate::core::fan::{SmartFanState, SmartFanConfig};
use crate::core::fan_guard::{self, SafeFanLevel};
use crate::core::fan_loop::{self, TelemetrySnapshot};
use crate::core::gpu::{self, GpuCommandResponse, GpuTelemetry};
use crate::core::profile_apply::{AppliedProfile, ProfileFanBinding};
use core::ryzen_adj::{RyzenAdjResponse, set_performance_mode, set_balanced_mode, set_silent_mode, set_custom_limits, get_cpu_status as query_cpu_status};
use core::stress::{start_cpu_stress, stop_cpu_stress, get_stress_status};

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager};

#[derive(Default)]
pub struct AppState {
    pub minimize_to_tray: AtomicBool,
    pub smart_fan: Mutex<SmartFanState>,
    pub export_on_shutdown: AtomicBool,
    /// Latest snapshot from the background fan-control loop (served to UI polls).
    pub telemetry: Mutex<Option<TelemetrySnapshot>>,
}

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct WidgetConfig {
    pub show_temp: bool,
    pub show_tdp: bool,
    pub show_fan: bool,
    pub show_profiles: bool,
}

impl Default for WidgetConfig {
    fn default() -> Self {
        Self {
            show_temp: true,
            show_tdp: true,
            show_fan: true,
            show_profiles: true,
        }
    }
}

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub minimize_to_tray: bool,
    pub start_on_startup: bool,
    pub log_export_schedule: String,
    pub custom_log_export_hours: u32,
    pub export_on_shutdown: bool,
    pub active_profile_name: String,
    pub custom_tdp: u32,
    pub custom_temp_limit: u32,
    pub custom_skin_temp_limit: u32,
    pub fan_level: u32,
    pub fan_enabled: bool,
    pub smart_fan_config: SmartFanConfig,
    pub widget: WidgetConfig,
    #[serde(default)]
    pub gpu_clock_limit_enabled: bool,
    #[serde(default = "default_gpu_max_clock")]
    pub gpu_max_clock_mhz: u32,
    #[serde(default)]
    pub gpu_tgp_mode: String,
    #[serde(default)]
    pub ac_dc_auto_switch: bool,
    #[serde(default = "default_ac_profile")]
    pub ac_profile_name: String,
    #[serde(default = "default_battery_profile")]
    pub battery_profile_name: String,
    #[serde(default)]
    pub charge_limit_enabled: bool,
    #[serde(default)]
    pub profile_fan_bindings: HashMap<String, ProfileFanBinding>,
}

fn default_gpu_max_clock() -> u32 {
    1425
}

fn default_ac_profile() -> String {
    "table".to_string()
}

fn default_battery_profile() -> String {
    "battery".to_string()
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            minimize_to_tray: false,
            start_on_startup: false,
            log_export_schedule: "disabled".to_string(),
            custom_log_export_hours: 1,
            export_on_shutdown: false,
            active_profile_name: "laptop".to_string(),
            custom_tdp: 35,
            custom_temp_limit: 80,
            custom_skin_temp_limit: 56,
            fan_level: 30,
            fan_enabled: false,
            smart_fan_config: SmartFanConfig::default(),
            widget: WidgetConfig::default(),
            gpu_clock_limit_enabled: false,
            gpu_max_clock_mhz: default_gpu_max_clock(),
            gpu_tgp_mode: String::new(),
            ac_dc_auto_switch: false,
            ac_profile_name: default_ac_profile(),
            battery_profile_name: default_battery_profile(),
            charge_limit_enabled: false,
            profile_fan_bindings: HashMap::new(),
        }
    }
}

fn get_standalone_config_path() -> Option<std::path::PathBuf> {
    #[cfg(target_os = "windows")]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            let path = std::path::PathBuf::from(&appdata).join("com.dhrdev.niyantrak").join("app_config.toml");
            if path.exists() {
                return Some(path);
            }
            let legacy_path = std::path::PathBuf::from(&appdata).join("com.dhruvil.niyantrak").join("app_config.toml");
            if legacy_path.exists() {
                return Some(legacy_path);
            }
            let older_legacy = std::path::PathBuf::from(&appdata).join("niyantrak").join("app_config.toml");
            if older_legacy.exists() {
                return Some(older_legacy);
            }
        }
    }
    None
}

fn load_standalone_config() -> AppConfig {
    if let Some(path) = get_standalone_config_path() {
        if let Ok(content) = std::fs::read_to_string(&path) {
            if let Ok(config) = toml::from_str::<AppConfig>(&content) {
                return config;
            }
        }
    }
    AppConfig::default()
}

pub fn apply_boot_hardware_limits(config: &mut AppConfig) {
    println!("[Fast-Init] Applying instant hardware protection on startup...");

    if config.charge_limit_enabled {
        match core::power::set_battery_health_mode(true) {
            Ok(status) => println!(
                "[Fast-Init] Battery health manager: supported={}, healthMode={}",
                status.supported, status.health_mode
            ),
            Err(e) => println!("[Fast-Init] Battery health manager skipped: {}", e),
        }
    }

    let profile_name = if config.ac_dc_auto_switch {
        if core::power::is_on_ac() {
            config.ac_profile_name.clone()
        } else {
            config.battery_profile_name.clone()
        }
    } else {
        config.active_profile_name.clone()
    };

    if !profile_name.is_empty() && profile_name != "custom" {
        match core::profile_apply::resolve_profile(&profile_name, &config.profile_fan_bindings) {
            Ok(resolved) => {
                let applied = core::profile_apply::apply_resolved(&resolved, &mut config.smart_fan_config);
                config.active_profile_name = applied.name.clone();
                config.custom_tdp = applied.power_limit;
                config.custom_temp_limit = applied.temp_limit;
                config.custom_skin_temp_limit = applied.skin_temp_limit;
                config.fan_level = applied.fan_level;
                config.fan_enabled = applied.fan_enabled;
                println!(
                    "[Fast-Init] Profile '{}' applied ({}W, curves core={} skin={} power={})",
                    applied.name, applied.power_limit, applied.core_curve, applied.skin_curve, applied.power_curve
                );
            }
            Err(e) => {
                let res = set_custom_limits(config.custom_tdp, config.custom_temp_limit, Some(config.custom_skin_temp_limit));
                println!("[Fast-Init] Profile '{}' resolve failed ({}). Fallback TDP success={}", profile_name, e, res.success);
            }
        }
    } else {
        let res = set_custom_limits(config.custom_tdp, config.custom_temp_limit, Some(config.custom_skin_temp_limit));
        println!("[Fast-Init] Custom limits applied: Success = {}", res.success);

        if !config.smart_fan_config.enabled {
            if config.fan_enabled && config.fan_level > 0 {
                let lvl = SafeFanLevel::new(config.fan_level);
                config.fan_level = lvl.get();
                let res_fan = fan_guard::apply(lvl);
                println!("[Fast-Init] Manual Fan Level applied: {}", res_fan.trim());
            } else {
                // "Auto" in this app is Smart Auto; level 0 is never sent to the BIOS.
                config.smart_fan_config.enabled = true;
                config.fan_enabled = true;
                let seed = SafeFanLevel::new(core::profile_apply::seed_level(&config.smart_fan_config));
                config.fan_level = seed.get();
                fan_guard::apply(seed);
                println!("[Fast-Init] Fan set to Smart Auto (seed L{})", seed.get());
            }
        }
    }

    gpu::apply_saved_gpu_limits(
        config.gpu_clock_limit_enabled,
        config.gpu_max_clock_mhz,
        &config.gpu_tgp_mode,
    );
}

fn get_config_path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let app_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&app_dir).map_err(|e| format!("Failed to create AppData folder: {}", e))?;
    Ok(app_dir.join("app_config.toml"))
}

fn load_config_internal(app: &tauri::AppHandle) -> AppConfig {
    if let Ok(path) = get_config_path(app) {
        if path.exists() {
            if let Ok(content) = std::fs::read_to_string(&path) {
                if let Ok(config) = toml::from_str::<AppConfig>(&content) {
                    return config;
                }
            }
        }
    }
    AppConfig::default()
}

fn save_config_internal(app: &tauri::AppHandle, config: &AppConfig) -> Result<(), String> {
    let path = get_config_path(app)?;
    let content = toml::to_string_pretty(config).map_err(|e| e.to_string())?;
    std::fs::write(&path, content).map_err(|e| format!("Failed to write config: {}", e))?;
    Ok(())
}

fn apply_named_profile_internal(
    app: &tauri::AppHandle,
    state: &AppState,
    name: &str,
    remember_for_power_source: bool,
    source: &str,
) -> Result<AppliedProfile, String> {
    let mut config = load_config_internal(app);
    let resolved = core::profile_apply::resolve_profile(name, &config.profile_fan_bindings)?;
    let mut smart = config.smart_fan_config.clone();
    let mut applied = core::profile_apply::apply_resolved(&resolved, &mut smart);
    applied.source = source.to_string();
    applied.on_ac = core::power::is_on_ac();

    config.smart_fan_config = smart.clone();
    config.active_profile_name = applied.name.clone();
    config.custom_tdp = applied.power_limit;
    config.custom_temp_limit = applied.temp_limit;
    config.custom_skin_temp_limit = applied.skin_temp_limit;
    config.fan_level = applied.fan_level;
    config.fan_enabled = applied.fan_enabled;
    if remember_for_power_source && config.ac_dc_auto_switch {
        if applied.on_ac {
            config.ac_profile_name = applied.name.clone();
        } else {
            config.battery_profile_name = applied.name.clone();
        }
    }

    if let Ok(mut sf) = state.smart_fan.lock() {
        sf.config = smart;
        sf.reset_runtime();
        sf.last_applied_level = applied.fan_level;
    }
    save_config_internal(app, &config)?;
    let _ = app.emit("profile_applied", &applied);
    Ok(applied)
}

fn spawn_power_source_watcher(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        let mut last = core::power::is_on_ac();
        loop {
            std::thread::sleep(std::time::Duration::from_millis(1500));
            let now = core::power::is_on_ac();
            if now == last {
                continue;
            }
            last = now;
            let status = core::power::get_power_status();
            let _ = app.emit("power_source_changed", &status);
            let config = load_config_internal(&app);
            if !config.ac_dc_auto_switch {
                continue;
            }
            let target = if now {
                config.ac_profile_name.clone()
            } else {
                config.battery_profile_name.clone()
            };
            if target.is_empty() || target == config.active_profile_name {
                continue;
            }
            let state = app.state::<AppState>();
            match apply_named_profile_internal(&app, &*state, &target, false, "power-source") {
                Ok(applied) => {
                    crate::core::logger::add_log(&format!(
                        "AC/DC auto-switch -> {} ({})",
                        applied.label,
                        if now { "AC" } else { "Battery" }
                    ));
                }
                Err(e) => {
                    crate::core::logger::add_log(&format!("AC/DC auto-switch failed: {}", e));
                }
            }
        }
    });
}

#[tauri::command]
fn get_app_config(app: tauri::AppHandle) -> AppConfig {
    load_config_internal(&app)
}

#[tauri::command]
fn save_app_config(app: tauri::AppHandle, state: tauri::State<'_, AppState>, config: AppConfig) -> Result<(), String> {
    state.minimize_to_tray.store(config.minimize_to_tray, Ordering::Relaxed);
    state.export_on_shutdown.store(config.export_on_shutdown, Ordering::Relaxed);
    if let Ok(mut smart_fan) = state.smart_fan.lock() {
        smart_fan.config = config.smart_fan_config.clone();
    }
    save_config_internal(&app, &config)
}

#[tauri::command]
fn set_minimize_to_tray(state: tauri::State<'_, AppState>, enabled: bool) {
    state.minimize_to_tray.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn get_minimize_to_tray(state: tauri::State<'_, AppState>) -> bool {
    state.minimize_to_tray.load(Ordering::Relaxed)
}

#[tauri::command]
fn set_export_on_shutdown(state: tauri::State<'_, AppState>, enabled: bool) {
    state.export_on_shutdown.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn run_profile(app: tauri::AppHandle, state: tauri::State<'_, AppState>, profile: String) -> Result<String, String> {
    let applied = apply_named_profile_internal(&app, &state, &profile, true, "user")?;
    Ok(format!("Applied profile: {}", applied.label))
}

#[tauri::command]
fn apply_named_profile(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    name: String,
    remember_for_power_source: Option<bool>,
    source: Option<String>,
) -> Result<AppliedProfile, String> {
    apply_named_profile_internal(
        &app,
        &state,
        &name,
        remember_for_power_source.unwrap_or(true),
        source.as_deref().unwrap_or("user"),
    )
}

#[tauri::command]
fn get_power_status() -> core::power::PowerStatus {
    core::power::get_power_status()
}

#[tauri::command]
fn get_battery_health_status() -> core::power::BatteryHealthStatus {
    core::power::probe_battery_health()
}

#[tauri::command]
fn set_battery_health_mode(
    app: tauri::AppHandle,
    enabled: bool,
) -> Result<core::power::BatteryHealthStatus, String> {
    let status = core::power::set_battery_health_mode(enabled)?;
    if status.supported {
        let mut config = load_config_internal(&app);
        config.charge_limit_enabled = enabled && status.health_mode;
        save_config_internal(&app, &config)?;
    }
    Ok(status)
}

/// Set the fan from a UI mode string. A named / numeric level runs as a manual level
/// (clamped to the hard floor); "auto", "0:0" or anything unrecognised engages Smart
/// Auto. Level 0 is never sent to the hardware (see core::fan_guard).
#[tauri::command]
fn set_fan_mode(app: tauri::AppHandle, state: tauri::State<'_, AppState>, mode: String) -> String {
    let manual = core::fan::parse_manual_level(&mode).map(SafeFanLevel::new);
    let level = match manual {
        Some(lvl) => {
            if let Ok(mut smart_fan) = state.smart_fan.lock() {
                if smart_fan.config.enabled {
                    smart_fan.config.enabled = false;
                    smart_fan.reset_runtime();
                }
                smart_fan.last_applied_level = lvl.get();
            }
            lvl
        }
        None => engage_smart_auto(&state),
    };

    let mut config = load_config_internal(&app);
    config.smart_fan_config.enabled = manual.is_none();
    config.fan_enabled = true;
    if manual.is_some() {
        config.fan_level = level.get();
    }
    let _ = save_config_internal(&app, &config);

    fan_guard::apply(level)
}

/// Turn on Smart Auto and return its seed level; the fan-control loop corrects it
/// on the next tick.
fn engage_smart_auto(state: &AppState) -> SafeFanLevel {
    match state.smart_fan.lock() {
        Ok(mut sf) => {
            sf.config.enabled = true;
            sf.reset_runtime();
            let seed = SafeFanLevel::new(core::profile_apply::seed_level(&sf.config));
            sf.last_applied_level = seed.get();
            sf.last_applied_time = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs();
            seed
        }
        Err(_) => SafeFanLevel::new(core::fan::NO_TELEMETRY_LEVEL),
    }
}

#[tauri::command]
fn set_smart_fan_config(state: tauri::State<'_, AppState>, config: SmartFanConfig) -> Result<(), String> {
    let mut smart_fan = state.smart_fan.lock().map_err(|e| e.to_string())?;
    if !config.enabled && smart_fan.config.enabled {
        // Leaving Smart Auto: hold the current level as a manual level until the user
        // picks one. Never drop to 0 (that used to silence the safety override).
        let current = smart_fan.last_applied_level;
        let hold = SafeFanLevel::new(if current > 0 {
            current
        } else {
            core::profile_apply::seed_level(&smart_fan.config)
        });
        smart_fan.last_applied_level = hold.get();
        smart_fan.reset_runtime();
        if current == 0 {
            fan_guard::apply(hold);
        }
    }
    smart_fan.config = config;
    Ok(())
}

#[tauri::command]
fn get_smart_fan_config(state: tauri::State<'_, AppState>) -> Result<SmartFanConfig, String> {
    let smart_fan = state.smart_fan.lock().map_err(|e| e.to_string())?;
    Ok(smart_fan.config.clone())
}


#[tauri::command]
async fn set_cpu_mode(mode: String) -> RyzenAdjResponse {
    match mode.as_str() {
        "performance" => set_performance_mode(),
        "balanced" | "bed" => set_balanced_mode(),
        "silent" => set_silent_mode(),
        _ => RyzenAdjResponse {
            success: false,
            message: format!("Unknown CPU mode: {}", mode),
            data: None,
        }
    }
}

#[tauri::command]
async fn set_cpu_tdp(value: u32, temp_limit: Option<u32>, skin_temp_limit: Option<u32>) -> RyzenAdjResponse {
    let t_limit = temp_limit.unwrap_or(90);
    set_custom_limits(value, t_limit, skin_temp_limit)
}

#[tauri::command]
async fn save_custom_presets(app: tauri::AppHandle, presets: String) -> Result<String, String> {
    let app_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&app_dir).map_err(|e| format!("Failed to create AppData folder: {}", e))?;
    let presets_path = app_dir.join("custom_presets.json");
    std::fs::write(&presets_path, presets)
        .map_err(|e| format!("Failed to write preset config: {}", e))?;
    Ok("Custom presets saved successfully.".to_string())
}

#[tauri::command]
async fn load_custom_presets(app: tauri::AppHandle) -> Result<String, String> {
    let app_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let presets_path = app_dir.join("custom_presets.json");
    if !presets_path.exists() {
        return Ok("[]".to_string());
    }
    let content = std::fs::read_to_string(&presets_path)
        .map_err(|e| format!("Failed to read preset config: {}", e))?;
    Ok(content)
}

#[tauri::command]
async fn save_fan_curves(app: tauri::AppHandle, curves: String) -> Result<String, String> {
    let app_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&app_dir).map_err(|e| format!("Failed to create AppData folder: {}", e))?;
    let curves_path = app_dir.join("fan_curves.json");
    std::fs::write(&curves_path, curves)
        .map_err(|e| format!("Failed to write fan curves: {}", e))?;
    Ok("Fan curves saved successfully.".to_string())
}

#[tauri::command]
async fn load_fan_curves(app: tauri::AppHandle) -> Result<String, String> {
    let app_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let curves_path = app_dir.join("fan_curves.json");
    if !curves_path.exists() {
        return Ok("{}".to_string());
    }
    let content = std::fs::read_to_string(&curves_path)
        .map_err(|e| format!("Failed to read fan curves: {}", e))?;
    Ok(content)
}

fn attach_gpu_telemetry(data: &mut Option<serde_json::Value>, gpu: &GpuTelemetry) {
    let gpu_value = serde_json::to_value(gpu).unwrap_or(serde_json::Value::Null);
    match data {
        Some(serde_json::Value::Object(obj)) => {
            obj.insert("gpu".to_string(), gpu_value);
        }
        Some(_) | None => {
            *data = Some(serde_json::json!({ "gpu": gpu_value }));
        }
    }
}

fn apply_gpu_fan_safety(temp_val: f64, skin_val: f64, gpu_temp: f64, current_level: u32) -> (u32, bool) {
    let mut target_level = current_level;
    let mut override_applied = false;

    if temp_val >= 95.0 || skin_val >= 56.0 || gpu_temp >= 90.0 {
        target_level = target_level.max(39);
        override_applied = true;
    } else if temp_val >= 90.0 || skin_val >= 52.0 || gpu_temp >= 84.0 {
        target_level = target_level.max(if gpu_temp >= 84.0 { 34 } else { 30 });
        override_applied = true;
    }

    (target_level, override_applied)
}

#[tauri::command]
fn get_cpu_status(state: tauri::State<'_, AppState>) -> RyzenAdjResponse {
    // Serve the background fan loop's snapshot while fresh; it already paid for the
    // RyzenAdj / nvidia-smi spawns. Fall back to a live query when the loop is idle
    // (HP auto) or hasn't produced a sample yet. Fan control never runs here.
    let cached = state
        .telemetry
        .lock()
        .ok()
        .and_then(|c| c.clone())
        .filter(|snap| snap.at.elapsed() < fan_loop::CACHE_MAX_AGE);

    let (mut res, gpu, fan) = match cached {
        Some(snap) => (snap.cpu, snap.gpu, Some(snap.fan)),
        None => (query_cpu_status(), gpu::get_gpu_telemetry(), None),
    };
    let fan = fan.unwrap_or_else(|| {
        let (enabled, level) = state
            .smart_fan
            .lock()
            .map(|sf| (sf.config.enabled, sf.last_applied_level))
            .unwrap_or((false, 0));
        fan_loop::FanStatus { smart_enabled: enabled, active_level: level, source: "core", ..Default::default() }
    });

    attach_gpu_telemetry(&mut res.data, &gpu);

    // GPU telemetry must be available even when RyzenAdj status fails (e.g. not elevated).
    if res.data.is_none() {
        res.data = Some(serde_json::json!({}));
    }
    if let Some(obj) = res.data.as_mut().and_then(|d| d.as_object_mut()) {
        if !obj.contains_key("dgpu_brand") {
            obj.insert(
                "dgpu_brand".to_string(),
                serde_json::Value::String(crate::core::ryzen_adj::get_dgpu_brand().to_string()),
            );
        }
        let ps = core::power::get_power_status();
        obj.insert("on_ac".to_string(), serde_json::Value::Bool(ps.on_ac));
        obj.insert(
            "battery_percent".to_string(),
            serde_json::Value::Number(serde_json::Number::from(ps.battery_percent)),
        );
        obj.insert(
            "power_source_label".to_string(),
            serde_json::Value::String(ps.source_label.clone()),
        );

        let f64_val = |v: f64| {
            serde_json::Value::Number(serde_json::Number::from_f64(v).unwrap_or(serde_json::Number::from(0)))
        };
        obj.insert("smart_fan_enabled".to_string(), serde_json::Value::Bool(fan.smart_enabled));
        obj.insert(
            "smart_fan_active_level".to_string(),
            serde_json::Value::Number(serde_json::Number::from(fan.active_level)),
        );
        obj.insert("smart_fan_source".to_string(), serde_json::Value::String(fan.source.to_string()));
        if fan.smart_enabled {
            obj.insert("smart_fan_decision_temp".to_string(), f64_val(fan.decision_temp));
            obj.insert("smart_fan_is_instant".to_string(), serde_json::Value::Bool(fan.is_instant));
            obj.insert("smart_fan_power_watts".to_string(), f64_val(fan.power_watts));
            obj.insert("smart_fan_power_avg_watts".to_string(), f64_val(fan.power_avg_watts));
            obj.insert("smart_fan_power_instant".to_string(), serde_json::Value::Bool(fan.power_instant));
            obj.insert(
                "smart_fan_power_level".to_string(),
                serde_json::Value::Number(serde_json::Number::from(fan.power_level)),
            );
        }
    }
    res
}

#[tauri::command]
fn get_gpu_telemetry() -> GpuTelemetry {
    gpu::get_gpu_telemetry()
}

#[tauri::command]
fn set_gpu_clock_limit(max_mhz: u32) -> Result<GpuCommandResponse, String> {
    gpu::set_gpu_clock_limit(max_mhz)
}

#[tauri::command]
fn reset_gpu_clock_limit() -> Result<GpuCommandResponse, String> {
    gpu::reset_gpu_clock_limit()
}

#[tauri::command]
fn set_gpu_tgp_mode(mode: String) -> Result<GpuCommandResponse, String> {
    gpu::set_gpu_tgp_mode(&mode)
}


#[cfg(target_os = "windows")]
#[repr(C)]
#[derive(Default)]
#[allow(non_snake_case)]
struct SYSTEMTIME {
    wYear: u16,
    wMonth: u16,
    wDayOfWeek: u16,
    wDay: u16,
    wHour: u16,
    wMinute: u16,
    wSecond: u16,
    wMilliseconds: u16,
}

#[cfg(target_os = "windows")]
extern "system" {
    fn GetLocalTime(lpSystemTime: *mut SYSTEMTIME);
}

fn get_local_timestamp() -> String {
    #[cfg(target_os = "windows")]
    {
        let mut st = SYSTEMTIME::default();
        unsafe {
            GetLocalTime(&mut st);
        }
        format!(
            "{:04}{:02}{:02}_{:02}{:02}{:02}",
            st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute, st.wSecond
        )
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs().to_string())
            .unwrap_or_else(|_| "unknown".to_string())
    }
}



#[tauri::command]
fn export_debug_logs(app: tauri::AppHandle, is_scheduled: bool, timestamp: String) -> Result<String, String> {
    let logs = core::logger::get_recent_logs();
    if let Ok(mut doc_dir) = app.path().document_dir() {
        doc_dir.push("NTK");
        if is_scheduled {
            doc_dir.push("Scheduled");
        }
        if let Err(e) = std::fs::create_dir_all(&doc_dir) {
            return Err(format!("Failed to create directory: {}", e));
        }

        let filename = if is_scheduled {
            format!("scheduled_logs_{}.txt", timestamp)
        } else {
            format!("debug_logs_{}.txt", timestamp)
        };

        let log_file = doc_dir.join(filename);
        if let Err(e) = std::fs::write(&log_file, &logs) {
            return Err(format!("Failed to write debug log: {}", e));
        }
        return Ok(log_file.to_string_lossy().to_string());
    }
    Err("Failed to resolve Documents directory".to_string())
}

#[tauri::command]
async fn set_autostart(enabled: bool) -> Result<(), String> {
    // Clean up legacy registry key that might still show in Task Manager
    let mut reg_cmd = std::process::Command::new("reg");
    reg_cmd.args(&["delete", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", "NiyanTraK", "/f"]);
    #[cfg(windows)]
    reg_cmd.creation_flags(0x08000000);
    let _ = reg_cmd.status();

    if enabled {
        core::autostart::enable()?;
    } else {
        core::autostart::disable();
    }
    Ok(())
}

#[tauri::command]
async fn get_autostart() -> Result<bool, String> {
    Ok(core::autostart::is_registered())
}

/// Bring the main window to the front (restoring it from the tray or a minimize).
fn show_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}



pub use core::system_info::SystemHardwareInfo as SystemInfo;

#[tauri::command]
fn get_system_info() -> SystemInfo {
    core::system_info::get_system_hardware_info()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let args: Vec<String> = std::env::args().collect();
    let is_fast_init = args.contains(&"--fast-init".to_string()) || args.contains(&"--autostart".to_string());
    
    // FAST-INIT (sign-in task only): enforce hardware safety limits in < 50ms, before
    // Tauri / WebView2 start. Manual launches apply them in setup(), after the
    // single-instance check, so opening the app again can't override the running copy.
    if is_fast_init {
        let mut boot_config = load_standalone_config();
        apply_boot_hardware_limits(&mut boot_config);
    }

    if is_fast_init && args.contains(&"--exit-after-init".to_string()) {
        println!("[Fast-Init] Hardware limits applied successfully. Exiting.");
        return;
    }

    match tauri::Builder::default()
        // Must be registered first: a second launch (Start menu, desktop icon, sign-in task
        // while already running) hands over to the running copy and exits immediately.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            run_profile,
            set_fan_mode,
            set_cpu_mode,
            set_cpu_tdp,
            get_cpu_status,
            start_cpu_stress,
            stop_cpu_stress,
            get_stress_status,
            save_custom_presets,
            load_custom_presets,
            set_minimize_to_tray,
            get_minimize_to_tray,
            set_smart_fan_config,
            get_smart_fan_config,
            export_debug_logs,
            set_autostart,
            get_autostart,
            set_export_on_shutdown,
            get_app_config,
            save_app_config,
            get_system_info,
            save_fan_curves,
            load_fan_curves,
            get_gpu_telemetry,
            set_gpu_clock_limit,
            reset_gpu_clock_limit,
            set_gpu_tgp_mode,
            apply_named_profile,
            get_power_status,
            get_battery_health_status,
            set_battery_health_mode
        ])
        .setup(|app| {
            // Load and reapply settings immediately on boot
            let mut config = load_config_internal(app.app_handle());
            
            // 1. Sync AppState parameters
            let state = app.state::<AppState>();
            state.minimize_to_tray.store(config.minimize_to_tray, Ordering::Relaxed);
            state.export_on_shutdown.store(config.export_on_shutdown, Ordering::Relaxed);
            if let Ok(mut smart_fan) = state.smart_fan.lock() {
                smart_fan.config = config.smart_fan_config.clone();
            }

            // Self-heal the sign-in task: re-register it when missing, when it still has the
            // old Task Scheduler defaults (no start on battery, killed on unplug / after 72 h),
            // or when the app was reinstalled to a different path.
            if config.start_on_startup {
                std::thread::spawn(|| {
                    if !core::autostart::is_current() {
                        match core::autostart::enable() {
                            Ok(()) => core::logger::add_log("Autostart task re-registered with current settings"),
                            Err(e) => core::logger::add_log(&format!("Autostart task repair failed: {}", e)),
                        }
                    }
                });
            }

            // 2. Reapply hardware settings (TDP / Temp limits / Fan speed / GPU)
            println!("[Boot Config] Reapplying stored profile settings...");
            apply_boot_hardware_limits(&mut config);
            if let Ok(mut smart_fan) = state.smart_fan.lock() {
                smart_fan.config = config.smart_fan_config.clone();
                if !config.smart_fan_config.enabled {
                    // Manual level: seed the loop so its safety override watches it.
                    smart_fan.last_applied_level = SafeFanLevel::new(config.fan_level).get();
                }
            }
            let _ = save_config_internal(app.app_handle(), &config);

            spawn_power_source_watcher(app.handle().clone());
            fan_loop::spawn(app.handle().clone());

            // NVIDIA driver may not be ready at logon; retry GPU limits after a short delay.
            let gpu_enabled = config.gpu_clock_limit_enabled;
            let gpu_mhz = config.gpu_max_clock_mhz;
            let gpu_tgp = config.gpu_tgp_mode.clone();
            if gpu_enabled || !gpu_tgp.is_empty() {
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(10));
                    println!("[GPU] Delayed reapply after driver init...");
                    gpu::apply_saved_gpu_limits(gpu_enabled, gpu_mhz, &gpu_tgp);
                });
            }

            // Check command line arguments
            let args: Vec<String> = std::env::args().collect();
            let launch_as_widget = args.contains(&"--widget".to_string());
            let launch_minimized = args.contains(&"--minimized".to_string()) || args.contains(&"--autostart".to_string());

            if launch_as_widget {
                // Spawn widget window
                let _widget_window = tauri::WebviewWindowBuilder::new(
                    app,
                    "widget",
                    tauri::WebviewUrl::App("index.html?window=widget".into()),
                )
                .title("NiyanTraK Widget")
                .inner_size(210.0, 188.0) // default size
                .decorations(false)
                .always_on_top(true)
                .resizable(false)
                .transparent(true)
                .skip_taskbar(true)
                .build()?;
            } else {
                // Show the main window
                if !launch_minimized {
                    if let Some(main_window) = app.get_webview_window("main") {
                        let _ = main_window.show();
                    }
                }
            }

            // Create System Tray context menu
            let tray_menu = Menu::with_items(
                app,
                &[
                    &MenuItem::with_id(app, "show_app", "Show App", true, None::<&str>)?,
                    &MenuItem::with_id(app, "toggle_widget", "Toggle Widget", true, None::<&str>)?,
                    &MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?,
                ],
            )?;

            // Build Tray Icon
            let _tray = TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("NiyanTraK")
                .menu(&tray_menu)
                // Left click opens the app; the menu stays on right click.
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show_app" => show_main_window(app),
                    "toggle_widget" => {
                        if let Some(widget) = app.get_webview_window("widget") {
                            let _ = widget.close();
                        } else {
                            let _ = tauri::WebviewWindowBuilder::new(
                                app,
                                "widget",
                                tauri::WebviewUrl::App("index.html?window=widget".into()),
                            )
                            .title("NiyanTraK Widget")
                            .inner_size(210.0, 188.0)
                            .decorations(false)
                            .always_on_top(true)
                            .resizable(false)
                            .transparent(true)
                            .skip_taskbar(true)
                            .build();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    // Tauri reports a press and a release for every click (and a separate
                    // DoubleClick). Acting on all of them toggled the window open and shut
                    // within one click. Only the left-button release opens the window; it
                    // never hides it, so single and double clicks both end with it shown.
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                })
                .build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Resized(_) = event {
                if let Ok(true) = window.is_minimized() {
                    let state = window.state::<AppState>();
                    if state.minimize_to_tray.load(Ordering::Relaxed) {
                        let _ = window.hide();
                    }
                }
            }
        })
        .build(tauri::generate_context!())
    {
        Ok(app) => {
            app.run(|app_handle, event| {
                if let tauri::RunEvent::Exit = event {
                    let state = app_handle.state::<AppState>();
                    if state.export_on_shutdown.load(Ordering::Relaxed) {
                        let logs = core::logger::get_recent_logs();
                        if let Ok(mut doc_dir) = app_handle.path().document_dir() {
                            doc_dir.push("NTK");
                            let _ = std::fs::create_dir_all(&doc_dir);
                            let timestamp_str = get_local_timestamp();
                            let log_file = doc_dir.join(format!("shutdown_debug_logs_{}.txt", timestamp_str));
                            let _ = std::fs::write(&log_file, &logs);
                        }
                    }
                }
            });
        }
        Err(e) => {
            eprintln!("Tauri build error: {:?}", e);
        }
    }
}