use crate::core::profiles::Profile;
use crate::core::ryzen_adj::set_custom_limits;

pub fn apply_profile(profile: Profile) -> Result<String, String> {
    let log_msg = format!(
        "Profile Swap - Target: [{}], Limit: [{}W], Temperature: [{}°C]",
        profile.name, profile.power_limit_w, profile.temp_limit_c
    );
    crate::core::logger::add_log(&log_msg);

    let response = set_custom_limits(profile.power_limit_w, profile.temp_limit_c);
    if !response.success {
        let message = format!(
            "Failed to apply '{}' profile CPU limits: {}",
            profile.name, response.message
        );
        crate::core::logger::add_log(&message);
        return Err(message);
    }

    let result = format!("Profile '{}' applied: {}", profile.name, response.message);
    crate::core::logger::add_log(&result);
    Ok(result)
}
