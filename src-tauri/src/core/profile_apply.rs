use crate::core::fan::{apply_fan_mode, interpolate_fan_level, FanCurvePoint, SmartFanConfig};
use crate::core::ryzen_adj::set_custom_limits;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Serialize, Deserialize, Debug, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct ProfileFanBinding {
    #[serde(default)]
    pub core_curve: String,
    #[serde(default)]
    pub skin_curve: String,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AppliedProfile {
    pub name: String,
    pub label: String,
    pub power_limit: u32,
    pub temp_limit: u32,
    pub skin_temp_limit: u32,
    pub fan_level: u32,
    pub fan_enabled: bool,
    pub smart_fan_enabled: bool,
    pub core_curve: String,
    pub skin_curve: String,
    pub on_ac: bool,
    pub source: String,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
struct CustomPresetFile {
    name: String,
    #[serde(default)]
    label: String,
    #[serde(default)]
    power_limit: u32,
    #[serde(default)]
    temp_limit: u32,
    #[serde(default)]
    skin_temp_limit: u32,
    #[serde(default)]
    fan: String,
    #[serde(default)]
    fan_level: u32,
}

#[derive(Deserialize, Debug, Clone)]
struct SavedCurveSlotFile {
    name: String,
    #[serde(default)]
    points: Vec<FanCurvePoint>,
}

#[derive(Deserialize, Debug, Default)]
struct SavedCurvesFile {
    #[serde(default)]
    core: Vec<SavedCurveSlotFile>,
    #[serde(default)]
    skin: Vec<SavedCurveSlotFile>,
}

struct BuiltinProfile {
    name: &'static str,
    label: &'static str,
    power_limit: u32,
    temp_limit: u32,
    skin_temp_limit: u32,
    fan_mode: &'static str,
    fan_level: u32,
}

const BUILTIN: &[BuiltinProfile] = &[
    BuiltinProfile {
        name: "battery",
        label: "Battery Saver",
        power_limit: 12,
        temp_limit: 70,
        skin_temp_limit: 48,
        fan_mode: "silent",
        fan_level: 10,
    },
    BuiltinProfile {
        name: "laptop",
        label: "Bed Mode",
        power_limit: 25,
        temp_limit: 70,
        skin_temp_limit: 46,
        fan_mode: "balanced",
        fan_level: 29,
    },
    BuiltinProfile {
        name: "table",
        label: "Table Mode",
        power_limit: 35,
        temp_limit: 80,
        skin_temp_limit: 50,
        fan_mode: "medium",
        fan_level: 30,
    },
    BuiltinProfile {
        name: "performance",
        label: "Performance",
        power_limit: 45,
        temp_limit: 90,
        skin_temp_limit: 53,
        fan_mode: "high",
        fan_level: 34,
    },
    BuiltinProfile {
        name: "extreme",
        label: "Extreme",
        power_limit: 55,
        temp_limit: 90,
        skin_temp_limit: 60,
        fan_mode: "max",
        fan_level: 39,
    },
];

pub fn app_data_dir() -> Option<std::path::PathBuf> {
    #[cfg(target_os = "windows")]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            let primary = std::path::PathBuf::from(&appdata).join("com.dhrdev.niyantrak");
            if primary.exists() {
                return Some(primary);
            }
            let legacy = std::path::PathBuf::from(&appdata).join("com.dhruvil.niyantrak");
            if legacy.exists() {
                return Some(legacy);
            }
            let older_legacy = std::path::PathBuf::from(&appdata).join("niyantrak");
            if older_legacy.exists() {
                return Some(older_legacy);
            }
            return Some(primary);
        }
    }
    None
}

fn read_app_file(name: &str) -> String {
    app_data_dir()
        .and_then(|dir| std::fs::read_to_string(dir.join(name)).ok())
        .unwrap_or_default()
}

pub struct ResolvedProfile {
    pub name: String,
    pub label: String,
    pub power_limit: u32,
    pub temp_limit: u32,
    pub skin_temp_limit: u32,
    pub fan_mode: String,
    pub fan_level: u32,
    pub core_curve_name: String,
    pub skin_curve_name: String,
    pub core_points: Option<Vec<FanCurvePoint>>,
    pub skin_points: Option<Vec<FanCurvePoint>>,
}

pub fn resolve_profile(
    name: &str,
    bindings: &HashMap<String, ProfileFanBinding>,
) -> Result<ResolvedProfile, String> {
    if name.is_empty() || name == "custom" {
        return Err("Cannot auto-apply the unbound custom editor".to_string());
    }

    let mut resolved = if let Some(b) = BUILTIN.iter().find(|p| p.name == name) {
        ResolvedProfile {
            name: b.name.to_string(),
            label: b.label.to_string(),
            power_limit: b.power_limit,
            temp_limit: b.temp_limit,
            skin_temp_limit: b.skin_temp_limit,
            fan_mode: b.fan_mode.to_string(),
            fan_level: b.fan_level,
            core_curve_name: String::new(),
            skin_curve_name: String::new(),
            core_points: None,
            skin_points: None,
        }
    } else {
        let raw = read_app_file("custom_presets.json");
        let presets: Vec<CustomPresetFile> = serde_json::from_str(&raw).unwrap_or_default();
        let p = presets
            .into_iter()
            .find(|p| p.name == name)
            .ok_or_else(|| format!("Unknown profile '{}'", name))?;
        ResolvedProfile {
            name: p.name,
            label: if p.label.is_empty() {
                "Custom".to_string()
            } else {
                p.label
            },
            power_limit: if p.power_limit == 0 { 35 } else { p.power_limit },
            temp_limit: if p.temp_limit == 0 { 80 } else { p.temp_limit },
            skin_temp_limit: if p.skin_temp_limit == 0 {
                56
            } else {
                p.skin_temp_limit
            },
            fan_mode: if p.fan.is_empty() {
                "manual".to_string()
            } else {
                p.fan
            },
            fan_level: p.fan_level,
            core_curve_name: String::new(),
            skin_curve_name: String::new(),
            core_points: None,
            skin_points: None,
        }
    };

    if let Some(binding) = bindings.get(name) {
        resolved.core_curve_name = binding.core_curve.clone();
        resolved.skin_curve_name = binding.skin_curve.clone();
    }

    if !resolved.core_curve_name.is_empty() || !resolved.skin_curve_name.is_empty() {
        let curves: SavedCurvesFile =
            serde_json::from_str(&read_app_file("fan_curves.json")).unwrap_or_default();
        if !resolved.core_curve_name.is_empty() {
            resolved.core_points = curves
                .core
                .iter()
                .find(|s| s.name == resolved.core_curve_name)
                .map(|s| s.points.clone());
            if resolved.core_points.is_none() {
                crate::core::logger::add_log(&format!(
                    "Profile '{}' core curve '{}' was not found in saved slots",
                    name, resolved.core_curve_name
                ));
                resolved.core_curve_name.clear();
            }
        }
        if !resolved.skin_curve_name.is_empty() {
            resolved.skin_points = curves
                .skin
                .iter()
                .find(|s| s.name == resolved.skin_curve_name)
                .map(|s| s.points.clone());
            if resolved.skin_points.is_none() {
                crate::core::logger::add_log(&format!(
                    "Profile '{}' skin curve '{}' was not found in saved slots",
                    name, resolved.skin_curve_name
                ));
                resolved.skin_curve_name.clear();
            }
        }
    }

    Ok(resolved)
}

pub fn apply_resolved(profile: &ResolvedProfile, smart_fan: &mut SmartFanConfig) -> AppliedProfile {
    let tdp_res = set_custom_limits(
        profile.power_limit,
        profile.temp_limit,
        Some(profile.skin_temp_limit),
    );
    crate::core::logger::add_log(&format!(
        "Profile Apply - [{}] {}W / {}°C / skin {}°C, CPU success={}",
        profile.name,
        profile.power_limit,
        profile.temp_limit,
        profile.skin_temp_limit,
        tdp_res.success
    ));

    let has_curve = profile.core_points.is_some() || profile.skin_points.is_some();
    let mut fan_level = profile.fan_level;
    let mut smart_enabled = false;
    let mut fan_enabled = profile.fan_level > 0;

    if has_curve {
        smart_fan.enabled = true;
        if let Some(points) = &profile.core_points {
            smart_fan.points = points.clone();
            smart_fan.use_core_curve = true;
        } else {
            smart_fan.use_core_curve = false;
        }
        if let Some(points) = &profile.skin_points {
            smart_fan.skin_points = points.clone();
            smart_fan.use_skin_curve = true;
        } else {
            smart_fan.use_skin_curve = false;
        }

        let seed_temp = 65.0;
        let mut seed = 8u32;
        if smart_fan.use_core_curve {
            seed = seed.max(interpolate_fan_level(seed_temp, &smart_fan.points));
        }
        if smart_fan.use_skin_curve {
            seed = seed.max(interpolate_fan_level(48.0, &smart_fan.skin_points));
        }
        let padded = format!("{:02}", seed);
        apply_fan_mode(&format!("{}:{}", padded, padded));
        fan_level = seed;
        smart_enabled = true;
        fan_enabled = true;
    } else if profile.fan_mode == "smart" || profile.fan_mode == "smart-auto" {
        smart_fan.enabled = true;
        let seed_temp = 65.0;
        let mut seed = 8u32;
        if smart_fan.use_core_curve && !smart_fan.points.is_empty() {
            seed = seed.max(interpolate_fan_level(seed_temp, &smart_fan.points));
        }
        if smart_fan.use_skin_curve && !smart_fan.skin_points.is_empty() {
            seed = seed.max(interpolate_fan_level(48.0, &smart_fan.skin_points));
        }
        let padded = format!("{:02}", seed);
        apply_fan_mode(&format!("{}:{}", padded, padded));
        fan_level = seed;
        smart_enabled = true;
        fan_enabled = true;
    } else {
        smart_fan.enabled = false;
        let cmd = if profile.fan_level == 0 || profile.fan_mode == "auto" || profile.fan_mode == "hp-auto" {
            fan_enabled = false;
            "0:0".to_string()
        } else {
            let padded = format!("{:02}", profile.fan_level);
            format!("{}:{}", padded, padded)
        };
        apply_fan_mode(&cmd);
    }

    AppliedProfile {
        name: profile.name.clone(),
        label: profile.label.clone(),
        power_limit: profile.power_limit,
        temp_limit: profile.temp_limit,
        skin_temp_limit: profile.skin_temp_limit,
        fan_level,
        fan_enabled,
        smart_fan_enabled: smart_enabled,
        core_curve: profile.core_curve_name.clone(),
        skin_curve: profile.skin_curve_name.clone(),
        on_ac: crate::core::power::is_on_ac(),
        source: String::new(),
    }
}
