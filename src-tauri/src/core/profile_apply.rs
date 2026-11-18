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
    #[serde(default)]
    pub power_curve: String,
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
    #[serde(default)]
    pub power_curve: String,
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
    #[serde(default)]
    power: Vec<SavedCurveSlotFile>,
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
    pub power_curve_name: String,
    pub core_points: Option<Vec<FanCurvePoint>>,
    pub skin_points: Option<Vec<FanCurvePoint>>,
    pub power_points: Option<Vec<FanCurvePoint>>,
}

/// Look up a named slot; clears the name (and logs) when the slot no longer exists.
fn find_slot(
    slots: &[SavedCurveSlotFile],
    name: &mut String,
    kind: &str,
    profile: &str,
) -> Option<Vec<FanCurvePoint>> {
    if name.is_empty() {
        return None;
    }
    let found = slots.iter().find(|s| &s.name == name).map(|s| s.points.clone());
    if found.is_none() {
        crate::core::logger::add_log(&format!(
            "Profile '{}' {} curve '{}' was not found in saved slots",
            profile, kind, name
        ));
        name.clear();
    }
    found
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
            power_curve_name: String::new(),
            core_points: None,
            skin_points: None,
            power_points: None,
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
            power_curve_name: String::new(),
            core_points: None,
            skin_points: None,
            power_points: None,
        }
    };

    if let Some(binding) = bindings.get(name) {
        resolved.core_curve_name = binding.core_curve.clone();
        resolved.skin_curve_name = binding.skin_curve.clone();
        resolved.power_curve_name = binding.power_curve.clone();
    }

    if !resolved.core_curve_name.is_empty()
        || !resolved.skin_curve_name.is_empty()
        || !resolved.power_curve_name.is_empty()
    {
        let curves: SavedCurvesFile =
            serde_json::from_str(&read_app_file("fan_curves.json")).unwrap_or_default();
        resolved.core_points = find_slot(&curves.core, &mut resolved.core_curve_name, "core", name);
        resolved.skin_points = find_slot(&curves.skin, &mut resolved.skin_curve_name, "skin", name);
        resolved.power_points = find_slot(&curves.power, &mut resolved.power_curve_name, "power", name);
    }

    Ok(resolved)
}

/// Starting fan level when a profile switches to Smart Auto; the fan-control loop
/// corrects it on its next tick.
fn seed_level(smart_fan: &SmartFanConfig) -> u32 {
    let mut seed = 8u32;
    if smart_fan.use_core_curve && !smart_fan.points.is_empty() {
        seed = seed.max(interpolate_fan_level(65.0, &smart_fan.points));
    }
    if smart_fan.use_skin_curve && !smart_fan.skin_points.is_empty() {
        seed = seed.max(interpolate_fan_level(48.0, &smart_fan.skin_points));
    }
    seed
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

    let has_temp_curve = profile.core_points.is_some() || profile.skin_points.is_some();
    let has_power_curve = profile.power_points.is_some();
    let mut fan_level = profile.fan_level;
    let mut smart_enabled = false;
    let mut fan_enabled = profile.fan_level > 0;

    // A bound power graph is applied on its own: it never changes which temperature
    // curves are active, it only replaces the power points and switches the input on.
    if let Some(points) = &profile.power_points {
        smart_fan.power_points = points.clone();
        smart_fan.use_power_curve = true;
    }

    // Any bound graph (or a preset saved in smart mode) runs the profile on Smart Auto.
    if has_temp_curve || has_power_curve || profile.fan_mode == "smart" || profile.fan_mode == "smart-auto" {
        smart_fan.enabled = true;
        if has_temp_curve {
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
        }

        let seed = seed_level(smart_fan);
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
        power_curve: profile.power_curve_name.clone(),
        on_ac: crate::core::power::is_on_ac(),
        source: String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn slot(name: &str, watts: f64, level: u32) -> SavedCurveSlotFile {
        SavedCurveSlotFile { name: name.to_string(), points: vec![FanCurvePoint { temp: watts, level }] }
    }

    #[test]
    fn find_slot_returns_points_for_bound_name() {
        let slots = vec![slot("quiet", 20.0, 14), slot("gaming", 35.0, 32)];
        let mut name = "gaming".to_string();
        let pts = find_slot(&slots, &mut name, "power", "table").expect("slot should resolve");
        assert_eq!(pts[0].level, 32);
        assert_eq!(name, "gaming");
    }

    #[test]
    fn find_slot_clears_missing_name_and_skips_empty() {
        let slots = vec![slot("quiet", 20.0, 14)];
        let mut missing = "deleted".to_string();
        assert!(find_slot(&slots, &mut missing, "power", "table").is_none());
        assert!(missing.is_empty(), "a dangling binding must not be reported as applied");
        let mut unbound = String::new();
        assert!(find_slot(&slots, &mut unbound, "power", "table").is_none());
    }

    #[test]
    fn binding_without_power_field_still_parses() {
        let b: ProfileFanBinding = serde_json::from_str(r#"{"coreCurve":"a","skinCurve":""}"#).unwrap();
        assert_eq!(b.core_curve, "a");
        assert!(b.power_curve.is_empty());
        let file: SavedCurvesFile = serde_json::from_str(r#"{"core":[],"skin":[]}"#).unwrap();
        assert!(file.power.is_empty());
    }
}
