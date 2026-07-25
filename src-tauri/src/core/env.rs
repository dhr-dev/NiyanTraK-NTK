use std::sync::OnceLock;
use std::collections::HashMap;
use std::path::Path;

fn get_env_map() -> &'static HashMap<String, String> {
    static MAP: OnceLock<HashMap<String, String>> = OnceLock::new();
    MAP.get_or_init(|| {
        let mut map = HashMap::new();
        // Check root .env file and src-tauri/.env file
        let candidate_paths = [
            Path::new(".env"),
            Path::new("../.env"),
            Path::new("src-tauri/.env"),
        ];

        for path in &candidate_paths {
            if path.exists() {
                if let Ok(content) = std::fs::read_to_string(path) {
                    for line in content.lines() {
                        let trimmed = line.trim();
                        if trimmed.is_empty() || trimmed.starts_with('#') {
                            continue;
                        }
                        if let Some((k, v)) = trimmed.split_once('=') {
                            let key = k.trim().to_string();
                            let val = v.trim().trim_matches('"').trim_matches('\'').to_string();
                            map.insert(key, val);
                        }
                    }
                }
            }
        }
        map
    })
}

pub fn get_env_var(key: &str) -> Option<String> {
    // 1. Check process environment first
    if let Ok(val) = std::env::var(key) {
        return Some(val);
    }
    // 2. Fallback to .env file mapping
    get_env_map().get(key).cloned()
}

pub fn is_poll_logs_disabled() -> bool {
    let check = |val: &str| val == "1" || val.eq_ignore_ascii_case("true");
    if let Some(v) = get_env_var("DISABLE_POLL_LOGS") {
        if check(&v) { return true; }
    }
    if let Some(v) = get_env_var("NTK_DISABLE_POLL_LOGS") {
        if check(&v) { return true; }
    }
    false
}
