pub fn apply_fan_mode(mode: &str) -> String {
    // 1. Resolve relative to the current running executable (works in production installations)
    let mut resolved_script = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|dir| dir.join("resources").join("OmenHwCtl.ps1")))
        .filter(|p| p.exists())
        .map(|p| p.to_string_lossy().to_string());

    // 2. Fallback: check current working directory resources directory (standard for tauri dev and cargo runs)
    if resolved_script.is_none() {
        let dev_path = std::path::Path::new("resources").join("OmenHwCtl.ps1");
        if dev_path.exists() {
            resolved_script = Some(dev_path.to_string_lossy().to_string());
        }
    }

    // 3. Fallback: default to local script name in current working directory
    let script_path = resolved_script.unwrap_or_else(|| String::from("OmenHwCtl.ps1"));

    let level = match mode {
        "silent" => "19:19",
        "balanced" | "bed" => "30:30",
        "medium" => "30:30",
        "high" => "34:34",
        "turbo" => "34:34",
        "max" => "39:39",
        custom if custom.contains(':') => custom,
        _ => "30:30",
    };

    let full_command = format!("& '{}' -SetFanLevel {}", script_path, level);

    match crate::core::ps_session::run_command(&full_command) {
        Ok(output_str) => {
            let log_msg = format!("Fan Mode - Applied Level [{}], Mode [{}], output: {}", level, mode, output_str.trim());
            crate::core::logger::add_log(&log_msg);

            format!(
                "fan mode: {}\nlevel: {}\nstdout:\n{}\nstderr:\n",
                mode, level, output_str
            )
        }
        Err(e) => {
            let log_msg = format!("Fan Mode - Applied Level [{}], Mode [{}], Error: {}", level, mode, e);
            crate::core::logger::add_log(&log_msg);
            format!("execution error: {}", e)
        }
    }
}

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
pub struct FanCurvePoint {
    pub temp: f64,
    pub level: u32,
}

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
pub struct SmartFanConfig {
    pub enabled: bool,
    pub points: Vec<FanCurvePoint>,           // core temp curve points (up to 10)
    pub skin_points: Vec<FanCurvePoint>,      // APU skin temp curve points (up to 10)
    pub use_core_curve: bool,                  // enable core temp as fan input
    pub use_skin_curve: bool,                  // enable skin temp as fan input
    #[serde(default)]
    pub use_gpu_temp: bool,                    // couple dGPU core temp into the core curve via max(cpu, gpu)
    // Removed hysteresis_temp per user request as lower markings act as shift down
    // pub hysteresis_temp: f64,
    pub instant_spool_temp: f64,
    pub average_poll_size: u32,
    pub cooldown_secs: u64,
    pub advanced: bool,
    // ── Power-lead curve: CPU package watts (PPT FAST) → fan level ──
    // Watts move the instant load changes, so this curve gets the fans moving before
    // heat reaches the sensors. Two paths:
    //  * average path  — rolling average of watts over `power_avg_secs` picks the slot
    //                    (ignores the constant small wattage jitter)
    //  * instant path  — a raw sample >= `power_instant_watts` spools immediately and
    //                    holds for one averaging window, then hands back to the average
    // The power level only ever raises the fan floor; the temperature curves still
    // decide how quiet it gets once the load is gone.
    #[serde(default = "default_use_power_curve")]
    pub use_power_curve: bool,
    /// 5–6 key points; `temp` holds watts (reuses `FanCurvePoint`).
    #[serde(default = "default_power_points")]
    pub power_points: Vec<FanCurvePoint>,
    /// Averaging window for the general wattage trend (seconds ≈ samples at the 1 s loop).
    #[serde(default = "default_power_avg_secs")]
    pub power_avg_secs: u64,
    /// Raw wattage that bypasses the average and spools the fan immediately.
    #[serde(default = "default_power_instant_watts")]
    pub power_instant_watts: f64,
}

/// Max number of points kept on the power curve.
pub const MAX_POWER_POINTS: usize = 6;
/// The averaged watts must fall this far below a slot's threshold before the slot is
/// left — stops an average that sits right on a boundary from flipping levels.
pub const POWER_SLOT_DEADBAND_W: f64 = 1.5;

fn default_use_power_curve() -> bool { true }
fn default_power_avg_secs() -> u64 { 10 }
fn default_power_instant_watts() -> f64 { 40.0 }

/// Tuned for lower/mid-range Ryzen laptops (8–55 W): gentle up to 30 W, then steep —
/// 5000 RPM (L32) at 35 W and 5200 RPM (L34) from 40 W.
pub fn default_power_points() -> Vec<FanCurvePoint> {
    vec![
        FanCurvePoint { temp: 10.0, level: 8 },  //  800 RPM
        FanCurvePoint { temp: 20.0, level: 14 }, // 2000 RPM
        FanCurvePoint { temp: 30.0, level: 20 }, // 3200 RPM
        FanCurvePoint { temp: 35.0, level: 32 }, // 5000 RPM
        FanCurvePoint { temp: 40.0, level: 34 }, // 5200 RPM
        FanCurvePoint { temp: 50.0, level: 39 }, // 5700 RPM
    ]
}

impl Default for SmartFanConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            points: vec![
                FanCurvePoint { temp: 40.0, level: 9 },  // 1200 RPM
                FanCurvePoint { temp: 50.0, level: 14 }, // 2000 RPM
                FanCurvePoint { temp: 60.0, level: 19 }, // 2500 RPM
                FanCurvePoint { temp: 70.0, level: 24 }, // 3600 RPM
                FanCurvePoint { temp: 80.0, level: 29 }, // 4200 RPM
                FanCurvePoint { temp: 90.0, level: 39 }, // 5700 RPM
            ],
            skin_points: vec![
                FanCurvePoint { temp: 35.0, level: 8 },  // 800 RPM
                FanCurvePoint { temp: 40.0, level: 14 }, // 2000 RPM
                FanCurvePoint { temp: 44.0, level: 20 }, // 3200 RPM
                FanCurvePoint { temp: 48.0, level: 27 }, // 3900 RPM
                FanCurvePoint { temp: 50.0, level: 33 }, // 5100 RPM
                FanCurvePoint { temp: 52.0, level: 39 }, // 5700 RPM Peak
            ],
            use_core_curve: true,
            use_skin_curve: false,
            use_gpu_temp: false,
            // hysteresis_temp: 3.0,
            instant_spool_temp: 85.0,
            average_poll_size: 3,
            cooldown_secs: 10,
            advanced: false,
            use_power_curve: default_use_power_curve(),
            power_points: default_power_points(),
            power_avg_secs: default_power_avg_secs(),
            power_instant_watts: default_power_instant_watts(),
        }
    }
}

pub struct SmartFanState {
    pub config: SmartFanConfig,
    pub temp_history: Vec<f64>,
    pub last_applied_level: u32,
    pub last_applied_time: u64,
    /// Current fan floor requested by the power curve (0 = none).
    pub power_floor: u32,
    /// Timestamped raw watt samples inside the averaging window.
    pub power_history: Vec<(std::time::Instant, f64)>,
    /// Slot level currently chosen by the averaged watts.
    pub power_avg_level: u32,
    /// Instant-spool level and when its hold expires.
    pub power_instant_level: u32,
    pub power_instant_until: Option<std::time::Instant>,
    /// Last computed average (for telemetry).
    pub power_avg_watts: f64,
}

impl Default for SmartFanState {
    fn default() -> Self {
        Self {
            config: SmartFanConfig::default(),
            temp_history: Vec::new(),
            last_applied_level: 0,
            last_applied_time: 0,
            power_floor: 0,
            power_history: Vec::new(),
            power_avg_level: 0,
            power_instant_level: 0,
            power_instant_until: None,
            power_avg_watts: 0.0,
        }
    }
}

impl SmartFanState {
    /// Clear runtime history (temp averaging + power floor). Config is kept.
    pub fn reset_runtime(&mut self) {
        self.temp_history.clear();
        self.reset_power();
    }
}

/// Result of one smart-fan evaluation.
#[derive(Debug, Clone, Default)]
pub struct SmartFanTick {
    pub level: u32,
    pub decision_temp: f64,
    pub is_instant: bool,
    /// Which input set the level: "core" | "skin" | "power" | "safety".
    pub source: &'static str,
    pub power_level: u32,
    /// Power instant-spool hold is active.
    pub power_instant: bool,
    pub power_avg_watts: f64,
}

fn is_valid_watts(w: f64) -> bool {
    w > 0.5 && w < 150.0
}

/// Slot level for averaged watts, with a small deadband before dropping to a lower slot.
fn power_slot_level(avg: f64, current: u32, points: &[FanCurvePoint], min_lvl: u32) -> u32 {
    let up = interpolate_fan_level(avg, points).clamp(min_lvl, 39);
    if up >= current {
        return up;
    }
    // Only leave the current slot once clearly below its threshold.
    interpolate_fan_level(avg + POWER_SLOT_DEADBAND_W, points)
        .clamp(min_lvl, 39)
        .max(up)
}

/// Update the power-driven fan floor from the latest package-power sample.
pub fn update_power_floor(state: &mut SmartFanState, watts: f64, min_lvl: u32) -> u32 {
    update_power_floor_at(state, watts, min_lvl, std::time::Instant::now())
}

pub fn update_power_floor_at(
    state: &mut SmartFanState,
    watts: f64,
    min_lvl: u32,
    now: std::time::Instant,
) -> u32 {
    if !state.config.use_power_curve || state.config.power_points.is_empty() {
        state.reset_power();
        return 0;
    }
    if !is_valid_watts(watts) {
        // Glitched sample: hold the current floor rather than dropping it.
        return state.power_floor;
    }

    let window = std::time::Duration::from_secs(state.config.power_avg_secs.max(1));
    let mut points = state.config.power_points.clone();
    points.sort_by(|a, b| a.temp.partial_cmp(&b.temp).unwrap_or(std::cmp::Ordering::Equal));
    points.truncate(MAX_POWER_POINTS);

    // ── Average path: general wattage trend over the window ──
    state.power_history.push((now, watts));
    state.power_history.retain(|(t, _)| now.duration_since(*t) <= window);
    let avg = state.power_history.iter().map(|(_, w)| w).sum::<f64>() / state.power_history.len() as f64;
    state.power_avg_watts = avg;
    state.power_avg_level = power_slot_level(avg, state.power_avg_level, &points, min_lvl);

    // ── Instant path: big spike spools now, held for one averaging window ──
    let instant_at = state.config.power_instant_watts;
    if instant_at > 0.0 && watts >= instant_at {
        let lvl = interpolate_fan_level(watts, &points).clamp(min_lvl, 39);
        let holding = state.power_instant_until.map_or(false, |t| now < t);
        state.power_instant_level = if holding { state.power_instant_level.max(lvl) } else { lvl };
        state.power_instant_until = Some(now + window);
    } else if state.power_instant_until.map_or(false, |t| now >= t) {
        // Hold expired: settle on whatever slot the new average lands in.
        state.power_instant_level = 0;
        state.power_instant_until = None;
    }

    state.power_floor = state.power_avg_level.max(state.power_instant_level);
    state.power_floor
}

impl SmartFanState {
    fn reset_power(&mut self) {
        self.power_floor = 0;
        self.power_history.clear();
        self.power_avg_level = 0;
        self.power_instant_level = 0;
        self.power_instant_until = None;
        self.power_avg_watts = 0.0;
    }

    pub fn power_instant_active(&self) -> bool {
        self.power_instant_level > 0 && self.power_instant_level >= self.power_avg_level
    }
}

pub fn interpolate_fan_level(temp: f64, points: &[FanCurvePoint]) -> u32 {
    if points.is_empty() {
        return 30; // default fallback
    }

    let mut sorted_points = points.to_vec();
    sorted_points.sort_by(|a, b| a.temp.partial_cmp(&b.temp).unwrap_or(std::cmp::Ordering::Equal));

    // If temp is below the first point's temperature, run at the first point's level
    if temp < sorted_points[0].temp {
        return sorted_points[0].level;
    }

    // Find the highest point whose temperature threshold is met
    let mut selected_level = sorted_points[0].level;
    for pt in &sorted_points {
        if temp >= pt.temp {
            selected_level = pt.level;
        } else {
            break;
        }
    }

    selected_level
}

pub fn process_smart_fan(temp: f64, skin_temp: f64, gpu_temp: f64, cpu_watts: f64, state: &mut SmartFanState) -> SmartFanTick {
    if !state.config.enabled {
        return SmartFanTick { source: "core", ..Default::default() };
    }

    let use_core = state.config.use_core_curve;
    let use_skin = state.config.use_skin_curve;
    let gpu_valid = gpu_temp > 20.0 && gpu_temp <= 110.0;
    let core_input = if state.config.use_gpu_temp && gpu_valid {
        temp.max(gpu_temp)
    } else {
        temp
    };

    // If neither curve is enabled, fall through to safety overrides only
    // (treat as if core curve is the fallback to avoid silent no-op)
    let effective_core = use_core || (!use_core && !use_skin);

    // Ignore invalid/glitched core temperature readings (e.g. <= 20°C or > 120°C)
    if effective_core && (core_input <= 20.0 || core_input > 120.0) {
        let last_valid_decision = if state.temp_history.is_empty() {
            core_input
        } else {
            state.temp_history.iter().sum::<f64>() / state.temp_history.len() as f64
        };
        return SmartFanTick {
            level: state.last_applied_level,
            decision_temp: last_valid_decision,
            source: "core",
            power_level: state.power_floor,
            power_avg_watts: state.power_avg_watts,
            ..Default::default()
        };
    }

    let min_lvl = if state.config.advanced { 0 } else { 8 };

    // ── CORE TEMP CURVE (with rolling average + instant spool) ──
    let (core_level, decision_temp, is_instant) = if effective_core {
        // Add temp to rolling queue
        state.temp_history.push(core_input);
        let poll_size = state.config.average_poll_size.max(1) as usize;
        while state.temp_history.len() > poll_size {
            state.temp_history.remove(0);
        }
        let rolling_avg_temp = if state.temp_history.is_empty() {
            core_input
        } else {
            let sum: f64 = state.temp_history.iter().sum();
            sum / state.temp_history.len() as f64
        };
        // Instant spool check
        let raw_level = interpolate_fan_level(core_input, &state.config.points).clamp(min_lvl, 39);
        let instant = core_input > state.config.instant_spool_temp && raw_level > state.last_applied_level;
        let decision = if instant { core_input } else { rolling_avg_temp };
        let lvl = interpolate_fan_level(decision, &state.config.points).clamp(min_lvl, 39);
        (lvl, decision, instant)
    } else {
        (min_lvl, core_input, false)
    };

    // ── SKIN TEMP CURVE (direct, no rolling average — skin temp is already slow) ──
    let skin_curve_level = if use_skin && skin_temp > 20.0 && skin_temp <= 80.0 {
        interpolate_fan_level(skin_temp, &state.config.skin_points).clamp(min_lvl, 39)
    } else {
        min_lvl
    };

    // ── POWER LEAD CURVE (package watts → fan floor, leads the heat) ──
    let power_level = update_power_floor(state, cpu_watts, min_lvl);

    // OR condition: higher demand wins
    let mut target_level = core_level.max(skin_curve_level).max(power_level);
    let mut source = if power_level > core_level && power_level > skin_curve_level {
        "power"
    } else if skin_curve_level > core_level {
        "skin"
    } else {
        "core"
    };

    // Safety overrides: force higher fan levels if temperatures get dangerously high
    let before_safety = target_level;
    if temp >= 95.0 || skin_temp >= 56.0 || gpu_temp >= 90.0 {
        target_level = target_level.max(39);
    } else if temp >= 90.0 || skin_temp >= 52.0 || gpu_temp >= 84.0 {
        target_level = target_level.max(if gpu_temp >= 84.0 { 34 } else { 30 });
    }
    if target_level > before_safety {
        source = "safety";
    }

    let current_time = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();


    if state.last_applied_level == 0 {
        state.last_applied_level = target_level;
        state.last_applied_time = current_time;
        let padded = format!("{:02}", target_level);
        apply_fan_mode(&format!("{}:{}", padded, padded));
    } else if target_level > state.last_applied_level {
        state.last_applied_level = target_level;
        state.last_applied_time = current_time;
        let padded = format!("{:02}", target_level);
        apply_fan_mode(&format!("{}:{}", padded, padded));
    } else if target_level < state.last_applied_level {
        if current_time - state.last_applied_time >= state.config.cooldown_secs {
            state.last_applied_level = target_level;
            state.last_applied_time = current_time;
            let padded = format!("{:02}", target_level);
            apply_fan_mode(&format!("{}:{}", padded, padded));
        }
    }

    SmartFanTick {
        level: state.last_applied_level,
        decision_temp,
        is_instant,
        source,
        power_level,
        power_instant: state.power_instant_active(),
        power_avg_watts: state.power_avg_watts,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    fn state_with_power() -> SmartFanState {
        let mut st = SmartFanState::default();
        st.config.use_power_curve = true;
        st.config.power_avg_secs = 10;
        st.config.power_instant_watts = 40.0;
        st
    }

    /// Feed one sample per second starting at `t0 + start` seconds; return the last floor.
    fn feed(st: &mut SmartFanState, t0: Instant, start: u64, watts: &[f64]) -> u32 {
        let mut floor = 0;
        for (i, w) in watts.iter().enumerate() {
            floor = update_power_floor_at(st, *w, 8, t0 + Duration::from_secs(start + i as u64));
        }
        floor
    }

    #[test]
    fn default_power_curve_meets_targets() {
        let pts = default_power_points();
        assert!(pts.len() <= MAX_POWER_POINTS);
        assert_eq!(interpolate_fan_level(30.0, &pts), 20);
        assert_eq!(interpolate_fan_level(35.0, &pts), 32, "35 W → 5000 RPM");
        assert!(interpolate_fan_level(40.0, &pts) >= 32, "40 W must reach 5000 RPM");
    }

    #[test]
    fn small_spikes_are_averaged_out() {
        let mut st = state_with_power();
        let t0 = Instant::now();
        // Idle ~12 W with brief 30–36 W blips (below the instant point)
        let f = feed(&mut st, t0, 0, &[12.0, 12.0, 36.0, 12.0, 13.0, 30.0, 12.0, 12.0, 12.0, 12.0]);
        assert_eq!(f, 8, "average ~15 W stays in the 10 W slot");
    }

    #[test]
    fn instant_spike_spools_then_settles_on_average() {
        let mut st = state_with_power();
        let t0 = Instant::now();
        feed(&mut st, t0, 0, &[15.0; 10]);
        // 45 W spike → instant, no waiting for the average
        let f = feed(&mut st, t0, 10, &[45.0]);
        assert_eq!(f, 34);
        assert!(st.power_instant_active());
        // Load drops back to ~25 W; instant held for one window (10 s)…
        let f = feed(&mut st, t0, 11, &[25.0; 5]);
        assert_eq!(f, 34, "still inside the instant hold");
        // …then settles on the new average slot, below the instant level
        let f = feed(&mut st, t0, 16, &[25.0; 10]);
        assert_eq!(f, 14, "average ~25 W → 20 W slot");
        assert!(!st.power_instant_active());
    }

    #[test]
    fn sustained_load_tracks_average_slot() {
        let mut st = state_with_power();
        let t0 = Instant::now();
        let f = feed(&mut st, t0, 0, &[36.0; 12]);
        assert_eq!(f, 32, "sustained 36 W → 35 W slot (5000 RPM) without instant");
    }

    #[test]
    fn deadband_prevents_boundary_flapping() {
        let mut st = state_with_power();
        st.config.power_avg_secs = 1;
        let t0 = Instant::now();
        assert_eq!(feed(&mut st, t0, 0, &[35.5, 35.5]), 32);
        // Average dips just under 35 W — stays in the 35 W slot
        assert_eq!(feed(&mut st, t0, 2, &[34.0, 34.0]), 32);
        // Clearly below → drops
        assert_eq!(feed(&mut st, t0, 4, &[32.0, 32.0]), 20);
    }

    #[test]
    fn glitch_holds_floor_and_disable_clears_it() {
        let mut st = state_with_power();
        let t0 = Instant::now();
        assert_eq!(feed(&mut st, t0, 0, &[45.0]), 34);
        assert_eq!(update_power_floor_at(&mut st, 0.0, 8, t0 + Duration::from_secs(1)), 34);
        st.config.use_power_curve = false;
        assert_eq!(update_power_floor_at(&mut st, 45.0, 8, t0 + Duration::from_secs(2)), 0);
    }
}
