mod core;

use crate::core::fan::{
    apply_fan_mode, process_smart_fan, validate_smart_fan_config, SmartFanConfig, SmartFanState,
};
use core::executor::apply_profile;
use core::profiles::get_profile;
use core::ryzen_adj::{
    get_cpu_status as query_cpu_status, set_balanced_mode, set_custom_limits, set_performance_mode,
    set_silent_mode, RyzenAdjResponse,
};
use core::stress::{get_stress_status, start_cpu_stress, stop_cpu_stress};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{TrayIconBuilder, TrayIconEvent};
use tauri::Manager;

#[derive(Default)]
pub struct AppState {
    pub minimize_to_tray: AtomicBool,
    pub smart_fan: Mutex<SmartFanState>,
    pub export_on_shutdown: AtomicBool,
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
    pub fan_level: u32,
    pub fan_enabled: bool,
    pub smart_fan_config: SmartFanConfig,
    pub widget: WidgetConfig,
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
            fan_level: 30,
            fan_enabled: false,
            smart_fan_config: SmartFanConfig::default(),
            widget: WidgetConfig::default(),
        }
    }
}

fn get_config_path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let app_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&app_dir)
        .map_err(|e| format!("Failed to create AppData folder: {}", e))?;
    Ok(app_dir.join("app_config.toml"))
}

fn preserve_invalid_config(path: &std::path::Path) -> Result<std::path::PathBuf, String> {
    let timestamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let backup_path = path.with_file_name(format!("app_config.toml.invalid-{}", timestamp));

    std::fs::copy(path, &backup_path).map_err(|error| {
        format!(
            "Failed to preserve invalid configuration at {}: {}",
            path.display(),
            error
        )
    })?;

    Ok(backup_path)
}

fn load_config_internal(app: &tauri::AppHandle) -> AppConfig {
    let path = match get_config_path(app) {
        Ok(path) => path,
        Err(error) => {
            crate::core::logger::add_log(&format!(
                "Failed to locate application configuration; using safe defaults: {}",
                error
            ));
            return AppConfig::default();
        }
    };

    if !path.exists() {
        return AppConfig::default();
    }

    let content = match std::fs::read_to_string(&path) {
        Ok(content) => content,
        Err(error) => {
            let message = format!(
                "Failed to read application configuration at {}: {}",
                path.display(),
                error
            );
            crate::core::logger::add_log(&message);
            eprintln!("[Config] {}", message);
            return AppConfig::default();
        }
    };

    let mut config = match toml::from_str::<AppConfig>(&content) {
        Ok(config) => config,
        Err(error) => {
            let message = format!(
                "Invalid TOML in application configuration at {}: {}",
                path.display(),
                error
            );
            crate::core::logger::add_log(&message);
            eprintln!("[Config] {}", message);

            match preserve_invalid_config(&path) {
                Ok(backup_path) => {
                    let preserved = format!(
                        "Invalid configuration preserved at {}. Using safe defaults.",
                        backup_path.display()
                    );
                    crate::core::logger::add_log(&preserved);
                    eprintln!("[Config] {}", preserved);
                }
                Err(preserve_error) => {
                    crate::core::logger::add_log(&preserve_error);
                    eprintln!("[Config] {}", preserve_error);
                }
            }

            return AppConfig::default();
        }
    };

    if let Err(error) = validate_smart_fan_config(&config.smart_fan_config) {
        crate::core::logger::add_log(&format!(
            "Invalid saved fan curve configuration; using safe fan-curve defaults: {}",
            error
        ));
        config.smart_fan_config = SmartFanConfig::default();
    }
    config
}

fn save_config_internal(app: &tauri::AppHandle, config: &AppConfig) -> Result<(), String> {
    let path = get_config_path(app)?;
    let content = toml::to_string_pretty(config).map_err(|e| e.to_string())?;
    std::fs::write(&path, content).map_err(|e| format!("Failed to write config: {}", e))?;
    Ok(())
}

#[tauri::command]
fn get_app_config(app: tauri::AppHandle) -> AppConfig {
    load_config_internal(&app)
}

#[tauri::command]
fn save_app_config(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    config: AppConfig,
) -> Result<(), String> {
    validate_smart_fan_config(&config.smart_fan_config)?;
    state
        .minimize_to_tray
        .store(config.minimize_to_tray, Ordering::Relaxed);
    state
        .export_on_shutdown
        .store(config.export_on_shutdown, Ordering::Relaxed);
    // Smart Fan hardware state is changed only through set_smart_fan_config.
    // App-config writes must not reactivate a saved fan curve implicitly.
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
fn run_profile(profile: String) -> Result<String, String> {
    let selected = get_profile(&profile).ok_or_else(|| format!("Unknown profile: {}", profile))?;
    apply_profile(selected)
}

#[tauri::command]
fn set_fan_mode(state: tauri::State<'_, AppState>, mode: String) -> Result<String, String> {
    let (normalized_mode, parsed_level) = crate::core::fan::parse_fan_mode(&mode)?;
    let mut smart_fan = state.smart_fan.lock().map_err(|e| e.to_string())?;

    // Only update controller state after the BIOS confirms the requested fan level.
    let output = apply_fan_mode(&normalized_mode)?;
    if smart_fan.config.enabled {
        smart_fan.config.enabled = false;
        smart_fan.temp_history.clear();
    }
    smart_fan.last_applied_level = parsed_level;
    smart_fan.manual_target_level = parsed_level;
    smart_fan.last_applied_time = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    smart_fan.has_applied = true;

    Ok(output)
}

fn require_cpu_telemetry() -> Result<(), String> {
    let status = crate::core::ryzen_adj::get_cpu_status();
    let valid_temperature = status
        .data
        .as_ref()
        .and_then(|data| data.get("tctl_value"))
        .and_then(serde_json::Value::as_f64)
        .map(|value| value.is_finite() && value > 0.0 && value <= 150.0)
        .unwrap_or(false);
    if !status.success || !valid_temperature {
        return Err(format!(
            "Smart Auto requires live PawnIO CPU temperature telemetry: {}",
            status.message
        ));
    }
    Ok(())
}

#[tauri::command]
fn set_smart_fan_config(
    state: tauri::State<'_, AppState>,
    config: SmartFanConfig,
) -> Result<(), String> {
    if config.enabled {
        require_cpu_telemetry()?;
    }
    validate_smart_fan_config(&config)?;
    let mut smart_fan = state.smart_fan.lock().map_err(|e| e.to_string())?;
    if config.enabled != smart_fan.config.enabled {
        smart_fan.temp_history.clear();
        smart_fan.has_applied = false;
        if !config.enabled {
            smart_fan.last_applied_level = 0;
            smart_fan.manual_target_level = 0;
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
        },
    }
}

#[tauri::command]
async fn set_cpu_tdp(value: u32, temp_limit: Option<u32>) -> RyzenAdjResponse {
    let t_limit = temp_limit.unwrap_or(90);
    set_custom_limits(value, t_limit)
}

fn validate_custom_presets(presets_json: &str) -> Result<(), String> {
    if presets_json.len() > 64 * 1024 {
        return Err("Custom preset data exceeds the 64 KB limit.".to_string());
    }

    let presets: serde_json::Value = serde_json::from_str(presets_json)
        .map_err(|error| format!("Invalid custom preset JSON: {}", error))?;
    let presets = presets
        .as_array()
        .ok_or_else(|| "Custom presets must be a JSON array.".to_string())?;

    if presets.len() > 50 {
        return Err("A maximum of 50 custom presets is supported.".to_string());
    }

    let mut ids = std::collections::HashSet::new();
    for (index, preset) in presets.iter().enumerate() {
        let field_error = |field: &str, reason: &str| {
            format!(
                "Custom preset {} has an invalid {}: {}.",
                index + 1,
                field,
                reason
            )
        };

        let object = preset
            .as_object()
            .ok_or_else(|| field_error("entry", "expected an object"))?;

        let name = object
            .get("name")
            .and_then(serde_json::Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty() && value.len() <= 64)
            .ok_or_else(|| {
                field_error(
                    "name",
                    "must be a non-empty string of at most 64 characters",
                )
            })?;

        if !ids.insert(name.to_lowercase()) {
            return Err(field_error("name", "duplicate preset ID"));
        }

        let label = object
            .get("label")
            .and_then(serde_json::Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty() && value.len() <= 40)
            .ok_or_else(|| {
                field_error(
                    "label",
                    "must be a non-empty string of at most 40 characters",
                )
            })?;

        let _ = label;

        let power = object
            .get("powerLimit")
            .and_then(serde_json::Value::as_f64)
            .filter(|value| value.is_finite() && (8.0..=55.0).contains(value))
            .ok_or_else(|| field_error("powerLimit", "must be between 8 and 55 watts"))?;

        let _ = power;

        object
            .get("tempLimit")
            .and_then(serde_json::Value::as_f64)
            .filter(|value| value.is_finite() && (50.0..=95.0).contains(value))
            .ok_or_else(|| field_error("tempLimit", "must be between 50 and 95 degrees Celsius"))?;

        object
            .get("fanLevel")
            .and_then(serde_json::Value::as_u64)
            .filter(|value| *value <= 39)
            .ok_or_else(|| field_error("fanLevel", "must be an integer between 0 and 39"))?;

        let fan = object
            .get("fan")
            .and_then(serde_json::Value::as_str)
            .ok_or_else(|| field_error("fan", "must be a string"))?;
        if fan != "manual" {
            return Err(field_error(
                "fan",
                "custom presets must use manual fan control",
            ));
        }

        object
            .get("fanLabel")
            .and_then(serde_json::Value::as_str)
            .filter(|value| !value.trim().is_empty() && value.len() <= 32)
            .ok_or_else(|| {
                field_error(
                    "fanLabel",
                    "must be a non-empty string of at most 32 characters",
                )
            })?;

        if object.get("isCustom").and_then(serde_json::Value::as_bool) != Some(true) {
            return Err(field_error("isCustom", "must be true"));
        }

        if let Some(is_pinned) = object.get("isPinned") {
            if !is_pinned.is_boolean() {
                return Err(field_error("isPinned", "must be a boolean when provided"));
            }
        }
    }

    Ok(())
}

#[tauri::command]
async fn save_custom_presets(app: tauri::AppHandle, presets: String) -> Result<String, String> {
    validate_custom_presets(&presets)?;

    let app_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&app_dir)
        .map_err(|e| format!("Failed to create AppData folder: {}", e))?;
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
    validate_custom_presets(&content).map_err(|error| {
        format!(
            "Saved custom presets are invalid ({}). The preset file was left unchanged.",
            error
        )
    })?;
    Ok(content)
}

#[cfg(test)]
mod custom_preset_validation_tests {
    use super::validate_custom_presets;

    const VALID_PRESET: &str = r#"[
        {
            "name": "custom_123",
            "powerLimit": 35,
            "fan": "manual",
            "fanLevel": 20,
            "fanLabel": "1200 RPM",
            "label": "Quiet Work",
            "isCustom": true,
            "tempLimit": 80
        }
    ]"#;

    #[test]
    fn accepts_valid_custom_presets_and_empty_list() {
        assert!(validate_custom_presets(VALID_PRESET).is_ok());
        assert!(validate_custom_presets("[]").is_ok());
    }

    #[test]
    fn rejects_invalid_json_and_non_array_data() {
        assert!(validate_custom_presets("{").is_err());
        assert!(validate_custom_presets(r#"{"name":"custom_1"}"#).is_err());
    }

    #[test]
    fn rejects_missing_fields_and_out_of_range_values() {
        assert!(validate_custom_presets(r#"[{"name":"custom_1"}]"#).is_err());

        let invalid_power = VALID_PRESET.replace(r#""powerLimit": 35"#, r#""powerLimit": 100"#);
        assert!(validate_custom_presets(&invalid_power).is_err());

        let invalid_temp = VALID_PRESET.replace(r#""tempLimit": 80"#, r#""tempLimit": 110"#);
        assert!(validate_custom_presets(&invalid_temp).is_err());

        let invalid_fan = VALID_PRESET.replace(r#""fanLevel": 20"#, r#""fanLevel": 50"#);
        assert!(validate_custom_presets(&invalid_fan).is_err());
    }

    #[test]
    fn rejects_duplicate_ids_and_invalid_metadata() {
        let duplicate = VALID_PRESET.replace(
            r#"        }
    ]"#,
            r#"        },
        {
            "name": "CUSTOM_123",
            "powerLimit": 30,
            "fan": "manual",
            "fanLevel": 18,
            "fanLabel": "1000 RPM",
            "label": "Another",
            "isCustom": true,
            "tempLimit": 75
        }
    ]"#,
        );
        assert!(validate_custom_presets(&duplicate).is_err());

        let invalid_pin = VALID_PRESET.replace(
            r#""tempLimit": 80"#,
            r#""tempLimit": 80,
            "isPinned": "yes""#,
        );
        assert!(validate_custom_presets(&invalid_pin).is_err());
    }
}

#[tauri::command]
fn get_cpu_status(state: tauri::State<'_, AppState>) -> RyzenAdjResponse {
    let mut res = query_cpu_status();
    if res.success {
        if let Some(ref mut data) = res.data {
            if let Some(obj) = data.as_object_mut() {
                let mut active_level = 0;
                let mut is_enabled = false;
                let mut decision_temp = 0.0;
                let mut is_instant = false;

                if let Ok(mut smart_fan) = state.smart_fan.lock() {
                    is_enabled = smart_fan.config.enabled;
                    let temp_val = obj
                        .get("tctl_value")
                        .and_then(|v| v.as_f64())
                        .unwrap_or(0.0);
                    let skin_val = obj
                        .get("apu_skin_value")
                        .and_then(|v| v.as_f64())
                        .unwrap_or(0.0);

                    if is_enabled {
                        let (applied_level, d_temp, was_instant, _changed) =
                            process_smart_fan(temp_val, skin_val, &mut smart_fan);
                        active_level = applied_level;
                        decision_temp = d_temp;
                        is_instant = was_instant;
                    } else {
                        let manual_level = smart_fan.manual_target_level;
                        if manual_level > 0 {
                            let mut target_level = manual_level;
                            if temp_val >= 95.0 || skin_val >= 56.0 {
                                target_level = target_level.max(39);
                            } else if temp_val >= 90.0 || skin_val >= 52.0 {
                                target_level = target_level.max(30);
                            }

                            // Apply both emergency increases and the return to the user's
                            // requested level, but never claim a level that was not confirmed.
                            if target_level != smart_fan.last_applied_level {
                                let padded = format!("{:02}", target_level);
                                match apply_fan_mode(&format!("{}:{}", padded, padded)) {
                                    Ok(_) => {
                                        smart_fan.last_applied_level = target_level;
                                        smart_fan.last_applied_time = std::time::SystemTime::now()
                                            .duration_since(std::time::UNIX_EPOCH)
                                            .unwrap_or_default()
                                            .as_secs();
                                        smart_fan.has_applied = true;
                                    }
                                    Err(error) => crate::core::logger::add_log(&format!(
                                        "Manual Fan Safety Override - Failed to apply level {}: {}",
                                        target_level, error
                                    )),
                                }
                            }
                            active_level = smart_fan.last_applied_level;
                        } else {
                            active_level = 0;
                        }
                    }
                }

                obj.insert(
                    "smart_fan_enabled".to_string(),
                    serde_json::Value::Bool(is_enabled),
                );
                obj.insert(
                    "smart_fan_active_level".to_string(),
                    serde_json::Value::Number(serde_json::Number::from(active_level)),
                );
                if is_enabled {
                    obj.insert(
                        "smart_fan_decision_temp".to_string(),
                        serde_json::Value::Number(
                            serde_json::Number::from_f64(decision_temp)
                                .unwrap_or(serde_json::Number::from(0)),
                        ),
                    );
                    obj.insert(
                        "smart_fan_is_instant".to_string(),
                        serde_json::Value::Bool(is_instant),
                    );
                }
            }
        }
    } else if let Ok(mut smart_fan) = state.smart_fan.lock() {
        if smart_fan.config.enabled {
            smart_fan.config.enabled = false;
            smart_fan.temp_history.clear();
            match apply_fan_mode("39:39") {
                Ok(_) => {
                    smart_fan.last_applied_level = 39;
                    smart_fan.manual_target_level = 39;
                    smart_fan.has_applied = true;
                    smart_fan.last_applied_time = std::time::SystemTime::now()
                        .duration_since(std::time::UNIX_EPOCH)
                        .unwrap_or_default()
                        .as_secs();
                    crate::core::logger::add_log("Smart Fan stopped: CPU telemetry was lost; fans were set to maximum as a safety fallback.");
                }
                Err(error) => crate::core::logger::add_log(&format!(
                    "Smart Fan stopped after CPU telemetry loss, but maximum fan fallback failed: {error}"
                )),
            }
        }
    }
    res
}

#[cfg(target_os = "windows")]
#[repr(C)]
#[derive(Default)]
#[allow(non_snake_case)]
struct SystemTime {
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
    fn GetLocalTime(lpSystemTime: *mut SystemTime);
}

fn get_local_timestamp() -> String {
    #[cfg(target_os = "windows")]
    {
        let mut st = SystemTime::default();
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
fn export_debug_logs(
    app: tauri::AppHandle,
    is_scheduled: bool,
    timestamp: String,
) -> Result<String, String> {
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
fn set_autostart(enabled: bool) -> Result<(), String> {
    let exe_path = std::env::current_exe()
        .map_err(|e| format!("Failed to get current executable path: {}", e))?;
    let exe_str = exe_path
        .to_str()
        .ok_or_else(|| "Invalid path encoding".to_string())?;

    if enabled {
        let mut cmd = std::process::Command::new("schtasks");
        cmd.args([
            "/create",
            "/tn",
            "NiyanTraK_Autostart",
            "/tr",
            &format!("\"{}\" --autostart", exe_str),
            "/sc",
            "onlogon",
            "/rl",
            "highest",
            "/f",
        ]);
        #[cfg(windows)]
        cmd.creation_flags(0x08000000);

        let status = cmd
            .status()
            .map_err(|e| format!("Failed to execute schtasks command: {}", e))?;

        if !status.success() {
            return Err("schtasks command exited with error status".to_string());
        }
    } else {
        let mut cmd = std::process::Command::new("schtasks");
        cmd.args(["/delete", "/tn", "NiyanTraK_Autostart", "/f"]);
        #[cfg(windows)]
        cmd.creation_flags(0x08000000);

        let _ = cmd.status();
    }
    Ok(())
}

#[tauri::command]
fn get_autostart() -> Result<bool, String> {
    let mut cmd = std::process::Command::new("schtasks");
    cmd.args(["/query", "/tn", "NiyanTraK_Autostart"]);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);

    let output = cmd
        .output()
        .map_err(|e| format!("Failed to execute schtasks query: {}", e))?;

    Ok(output.status.success())
}

fn get_registry_value(key: &str, value: &str) -> Option<String> {
    let mut cmd = std::process::Command::new("reg");
    cmd.args(["query", key, "/v", value]);
    #[cfg(target_os = "windows")]
    use std::os::windows::process::CommandExt;
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW

    if let Ok(output) = cmd.output() {
        let stdout = String::from_utf8_lossy(&output.stdout);
        for line in stdout.lines() {
            if line.contains(value) {
                let parts: Vec<&str> = line.split("REG_SZ").collect();
                if parts.len() >= 2 {
                    return Some(parts[1].trim().to_string());
                }
            }
        }
    }
    None
}

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SystemInfo {
    pub manufacturer: String,
    pub model: String,
    pub is_hp: bool,
}

#[tauri::command]
fn get_system_info() -> SystemInfo {
    #[cfg(target_os = "windows")]
    {
        let mfg = get_registry_value(
            "HKLM\\HARDWARE\\DESCRIPTION\\System\\BIOS",
            "SystemManufacturer",
        )
        .unwrap_or_else(|| "UNKNOWN".to_string());
        let model = get_registry_value(
            "HKLM\\HARDWARE\\DESCRIPTION\\System\\BIOS",
            "SystemProductName",
        )
        .unwrap_or_else(|| "UNKNOWN".to_string());
        let is_hp =
            mfg.to_uppercase().contains("HP") || mfg.to_uppercase().contains("HEWLETT-PACKARD");

        SystemInfo {
            manufacturer: mfg,
            model,
            is_hp,
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        SystemInfo {
            manufacturer: "Generic".to_string(),
            model: "Generic".to_string(),
            is_hp: true,
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    match tauri::Builder::default()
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
            get_system_info
        ])
        .setup(|app| {
            // Load saved preferences for the UI, but keep hardware untouched at startup.
            let config = load_config_internal(app.app_handle());

            // 1. Sync AppState parameters
            let state = app.state::<AppState>();
            state.minimize_to_tray.store(config.minimize_to_tray, Ordering::Relaxed);
            state.export_on_shutdown.store(config.export_on_shutdown, Ordering::Relaxed);
            if let Ok(mut smart_fan) = state.smart_fan.lock() {
                smart_fan.config = config.smart_fan_config.clone();
            }

            // Startup is intentionally monitor-first. Saved CPU profiles, manual fan
            // levels, and Smart Auto preferences are displayed but never applied here.
            // Firmware retains control until the user explicitly changes a control.
            if let Ok(mut smart_fan) = state.smart_fan.lock() {
                smart_fan.config.enabled = false;
                smart_fan.manual_target_level = 0;
                smart_fan.last_applied_level = 0;
                smart_fan.has_applied = false;
                smart_fan.temp_history.clear();
            }
            if config.smart_fan_config.enabled || config.fan_enabled {
                crate::core::logger::add_log(
                    "[Boot Config] Saved fan preferences loaded for display; fan hardware left under firmware control."
                );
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
                .menu(&tray_menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show_app" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.unminimize();
                            let _ = window.set_focus();
                        }
                    }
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
                    if let TrayIconEvent::Click { .. } = event {
                        let app = tray.app_handle();
                        if let Some(window) = app.get_webview_window("main") {
                            if window.is_visible().unwrap_or(false) {
                                let _ = window.hide();
                            } else {
                                let _ = window.show();
                                  let _ = window.unminimize();
                                let _ = window.set_focus();
                            }
                        }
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
