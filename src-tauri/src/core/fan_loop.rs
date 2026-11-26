//! Backend-owned fan control loop.
//!
//! The smart fan used to be evaluated inside the `get_cpu_status` command, so it
//! only ran when (and as often as) the frontend polled — and every open window
//! (main, widget, fan-curve page) triggered its own RyzenAdj spawn + fan tick.
//!
//! Now a single background thread owns the control loop. It reads RyzenAdj once
//! per tick, evaluates the fan, and caches the snapshot. `get_cpu_status` serves
//! that cache while it is fresh, so UI polling no longer spawns extra processes.
//!
//! Cadence (kept deliberately light):
//! - Smart fan on  → 1 s (fast enough for the power-lead curve to beat the heat)
//! - Manual level  → 2 s (only the temperature safety override needs watching)
//! - No fan mode   → never idle: level 0 is not a valid state, so the loop
//!                   engages Smart Auto (see core::fan_guard)
//! - GPU telemetry → every 3rd sampling tick (nvidia-smi is the heaviest call)

use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager};

use crate::core::fan::{ensure_fan_running, process_smart_fan};
use crate::core::fan_guard::{self, SafeFanLevel};
use crate::core::gpu::{self, GpuTelemetry};
use crate::core::ryzen_adj::{self, RyzenAdjResponse};
use crate::AppState;

const SMART_INTERVAL: Duration = Duration::from_millis(1000);
const MANUAL_INTERVAL: Duration = Duration::from_millis(2000);
const IDLE_INTERVAL: Duration = Duration::from_millis(2000);
const ERROR_BACKOFF: Duration = Duration::from_millis(5000);
const GPU_EVERY_N_TICKS: u64 = 3;
/// Manual-mode safety override must be clear for this many ticks before restoring.
const SAFETY_RESTORE_TICKS: u32 = 10;
/// A cached snapshot older than this is ignored and the UI query goes live.
pub const CACHE_MAX_AGE: Duration = Duration::from_millis(2500);

/// Fan decision exposed to the UI alongside the CPU telemetry.
#[derive(Debug, Clone, Default)]
pub struct FanStatus {
    pub smart_enabled: bool,
    pub active_level: u32,
    pub decision_temp: f64,
    pub is_instant: bool,
    pub source: &'static str,
    pub power_watts: f64,
    pub power_avg_watts: f64,
    pub power_level: u32,
    pub power_instant: bool,
}

#[derive(Debug, Clone)]
pub struct TelemetrySnapshot {
    pub at: Instant,
    pub cpu: RyzenAdjResponse,
    pub gpu: GpuTelemetry,
    pub fan: FanStatus,
}

fn num(data: &Option<serde_json::Value>, key: &str) -> f64 {
    data.as_ref()
        .and_then(|d| d.get(key))
        .and_then(|v| v.as_f64())
        .unwrap_or(0.0)
}

pub fn spawn(app: AppHandle) {
    if crate::core::system_info::is_intel_cpu() {
        // No RyzenAdj telemetry on Intel; nothing for the loop to drive.
        return;
    }
    let _ = std::thread::Builder::new()
        .name("fan-control".into())
        .spawn(move || run(app));
}

fn run(app: AppHandle) {
    let gpu_present = gpu::detect_nvidia_gpu();
    let mut gpu = GpuTelemetry::default();
    let mut tick: u64 = 0;
    // Manual-mode safety override tracking: (manual level it applies to, override level)
    let mut manual_override: Option<(u32, u32)> = None;
    let mut override_clear_ticks: u32 = 0;

    loop {
        let state = app.state::<AppState>();
        let (mut smart_on, manual_level) = match state.smart_fan.lock() {
            Ok(sf) => (sf.config.enabled, sf.last_applied_level),
            Err(_) => (false, 0),
        };

        if !smart_on && manual_level == 0 {
            // No fan mode in effect. Level 0 is never a valid state (it used to mean
            // "BIOS owns the fan" and silenced the safety override), so engage Smart
            // Auto: the app keeps control and the floor + safety checks keep running.
            match state.smart_fan.lock() {
                Ok(mut sf) => {
                    if !sf.config.enabled && sf.last_applied_level == 0 {
                        sf.config.enabled = true;
                        sf.reset_runtime();
                        crate::core::logger::add_log(
                            "[FanGuard] No fan mode active; engaging Smart Auto (fan level 0 is never allowed)",
                        );
                    }
                    smart_on = sf.config.enabled;
                }
                Err(_) => {
                    std::thread::sleep(IDLE_INTERVAL);
                    continue;
                }
            }
            manual_override = None;
        }

        let started = Instant::now();
        let cpu = ryzen_adj::get_cpu_status();
        if gpu_present && tick % GPU_EVERY_N_TICKS == 0 {
            gpu = gpu::get_gpu_telemetry();
        }
        tick = tick.wrapping_add(1);

        if !cpu.success {
            // Not elevated / driver missing: don't hammer RyzenAdj. Smart Auto can't
            // decide without readings, so make sure the fan is not left stopped.
            if smart_on {
                if let Ok(mut sf) = state.smart_fan.lock() {
                    ensure_fan_running(&mut sf);
                }
            }
            std::thread::sleep(ERROR_BACKOFF);
            continue;
        }

        let temp = num(&cpu.data, "tctl_value");
        let skin = num(&cpu.data, "apu_skin_value");
        let watts = num(&cpu.data, "fast_value");
        let gpu_temp = if gpu.available { gpu.temperature_c } else { 0.0 };

        let fan = if smart_on {
            manual_override = None;
            match state.smart_fan.lock() {
                Ok(mut sf) => {
                    let t = process_smart_fan(temp, skin, gpu_temp, watts, &mut sf);
                    FanStatus {
                        smart_enabled: true,
                        active_level: t.level,
                        decision_temp: t.decision_temp,
                        is_instant: t.is_instant,
                        source: t.source,
                        power_watts: watts,
                        power_avg_watts: t.power_avg_watts,
                        power_level: t.power_level,
                        power_instant: t.power_instant,
                    }
                }
                Err(_) => FanStatus::default(),
            }
        } else {
            // Manual level: enforce the temperature safety override, and restore the
            // user's level once it has been clear for a while.
            if matches!(manual_override, Some((lvl, _)) if lvl != manual_level) {
                manual_override = None; // user picked a new level
            }
            let (target, overridden) = crate::apply_gpu_fan_safety(temp, skin, gpu_temp, manual_level);
            let mut active = manual_level;
            if overridden && target > manual_level {
                override_clear_ticks = 0;
                if manual_override.map(|(_, o)| o) != Some(target) {
                    fan_guard::apply(SafeFanLevel::new(target));
                    manual_override = Some((manual_level, target));
                }
                active = target;
            } else if let Some((_, o)) = manual_override {
                override_clear_ticks += 1;
                if override_clear_ticks >= SAFETY_RESTORE_TICKS {
                    fan_guard::apply(SafeFanLevel::new(manual_level));
                    manual_override = None;
                } else {
                    active = o;
                }
            }
            FanStatus {
                smart_enabled: false,
                active_level: active,
                source: if manual_override.is_some() { "safety" } else { "manual" },
                power_watts: watts,
                ..Default::default()
            }
        };

        if let Ok(mut cache) = state.telemetry.lock() {
            *cache = Some(TelemetrySnapshot { at: Instant::now(), cpu, gpu: gpu.clone(), fan });
        }

        let interval = if smart_on { SMART_INTERVAL } else { MANUAL_INTERVAL };
        std::thread::sleep(interval.saturating_sub(started.elapsed()));
    }
}
