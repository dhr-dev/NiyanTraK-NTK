use crate::core::profiles::Profile;

#[allow(dead_code)]
pub fn apply_profile(profile: Profile) -> String {

    let mut log = String::new();

    log.push_str(&format!("Applying profile: {}\n", profile.name));
    log.push_str(&format!("Power limit: {}W\n", profile.power_limit_w));
    log.push_str(&format!("Fan mode: {}\n", profile.fan_mode));

    let log_msg = format!("Profile Swap - Target: [{}], Limit: [{}W], Fan: [{}]", profile.name, profile.power_limit_w, profile.fan_mode);
    crate::core::logger::add_log(&log_msg);

    // ----------------------------
    // SAFE EXECUTION LAYER (BASE)
    // ----------------------------

    let temp_limit = match profile.name {
        "extreme" | "performance" => 90,
        "table" | "laptop" => 80,
        _ => 70,
    };

    let skin_limit = match profile.name {
        "extreme" | "performance" => 56,
        "table" | "laptop" => 48,
        _ => 40,
    };

    let res = crate::core::ryzen_adj::set_custom_limits(profile.power_limit_w, temp_limit, Some(skin_limit));
    log.push_str(&format!("System layer executed (CPU): Success={}\n", res.success));

    // Handle Fan
    let parsed_level = match profile.fan_mode {
        "silent" => 19,
        "balanced" | "medium" => 30,
        "high" | "turbo" => 34,
        "max" => 39,
        "auto" => 0,
        custom if custom.contains(':') => {
            custom.split(':').next().and_then(|s| s.parse::<u32>().ok()).unwrap_or(0)
        }
        _ => 0,
    };

    let fan_cmd = if parsed_level == 0 {
        "0:0".to_string()
    } else {
        let padded = format!("{:02}", parsed_level);
        format!("{}:{}", padded, padded)
    };

    let fan_res = crate::core::fan::apply_fan_mode(&fan_cmd);
    log.push_str(&format!("System layer executed (Fan): {}\n", fan_res.trim()));

    log
}