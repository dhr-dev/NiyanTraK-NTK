#[derive(Debug)]
pub struct Profile {
    pub name: &'static str,
    pub power_limit_w: u32,
    pub temp_limit_c: u32,
}

pub fn get_profile(name: &str) -> Option<Profile> {
    match name {
        "battery" => Some(Profile {
            name: "battery",
            power_limit_w: 12,
            temp_limit_c: 70,
        }),
        "laptop" => Some(Profile {
            name: "laptop",
            power_limit_w: 25,
            temp_limit_c: 70,
        }),
        "table" => Some(Profile {
            name: "table",
            power_limit_w: 35,
            temp_limit_c: 80,
        }),
        "performance" => Some(Profile {
            name: "performance",
            power_limit_w: 45,
            temp_limit_c: 90,
        }),
        "extreme" => Some(Profile {
            name: "extreme",
            power_limit_w: 55,
            temp_limit_c: 90,
        }),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::get_profile;

    #[test]
    fn standard_profiles_match_frontend_power_and_temperature_limits() {
        let expected = [
            ("battery", 12, 70),
            ("laptop", 25, 70),
            ("table", 35, 80),
            ("performance", 45, 90),
            ("extreme", 55, 90),
        ];

        for (name, power, temperature) in expected {
            let profile = get_profile(name).expect("standard profile should exist");
            assert_eq!(profile.power_limit_w, power);
            assert_eq!(profile.temp_limit_c, temperature);
        }
    }

    #[test]
    fn unknown_profiles_are_rejected() {
        assert!(get_profile("unknown").is_none());
    }
}
