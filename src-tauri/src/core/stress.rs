use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, Instant};

static STRESS_ACTIVE: AtomicBool = AtomicBool::new(false);

const MAX_STRESS_DURATION_SECS: u64 = 30 * 60;
const CPU_ABORT_TEMP_C: f64 = 95.0;
const APU_SKIN_ABORT_TEMP_C: f64 = 56.0;

fn resolve_worker_count(
    duration_secs: u64,
    intensity: &str,
    available_cores: usize,
) -> Result<usize, String> {
    if duration_secs == 0 || duration_secs > MAX_STRESS_DURATION_SECS {
        return Err(format!(
            "Stress-test duration must be between 1 and {} seconds.",
            MAX_STRESS_DURATION_SECS
        ));
    }

    let percent = match intensity {
        "Light" => 25,
        "Medium" => 50,
        "Heavy" => 75,
        "Maximum" => 100,
        _ => return Err("Unsupported stress-test intensity.".to_string()),
    };

    let cores = available_cores.max(1);
    Ok(((cores * percent).div_ceil(100)).max(1))
}

fn read_thermal_status() -> Result<(f64, Option<f64>), String> {
    let response = crate::core::ryzen_adj::get_cpu_status();
    if !response.success {
        return Err(format!(
            "CPU temperature telemetry unavailable: {}",
            response.message
        ));
    }

    let data = response
        .data
        .ok_or_else(|| "CPU temperature telemetry returned no data.".to_string())?;
    let cpu_temp = data
        .get("tctl_value")
        .and_then(serde_json::Value::as_f64)
        .filter(|value| value.is_finite() && *value > 0.0 && *value <= 150.0)
        .ok_or_else(|| "CPU temperature telemetry is missing or invalid.".to_string())?;

    let skin_temp = data
        .get("apu_skin_value")
        .and_then(serde_json::Value::as_f64)
        .filter(|value| value.is_finite() && *value > 0.0 && *value <= 150.0);

    Ok((cpu_temp, skin_temp))
}

fn stop_with_reason(reason: &str) {
    if STRESS_ACTIVE.swap(false, Ordering::SeqCst) {
        let message = format!("Stress Test - Stopped: {}", reason);
        crate::core::logger::add_log(&message);
        println!("[Stress Test] {}", message);
    }
}

#[tauri::command]
pub fn start_cpu_stress(duration_secs: u64, intensity: String) -> Result<bool, String> {
    let num_cores = thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(8);
    let worker_count = resolve_worker_count(duration_secs, &intensity, num_cores)?;

    if STRESS_ACTIVE.load(Ordering::SeqCst) {
        return Ok(true);
    }

    // Do not start a load test unless the safety monitor can read a valid CPU temperature.
    let (cpu_temp, skin_temp) = read_thermal_status()?;
    if cpu_temp >= CPU_ABORT_TEMP_C || skin_temp.is_some_and(|temp| temp >= APU_SKIN_ABORT_TEMP_C) {
        return Err(format!(
            "Stress test cannot start: temperature is already too high (CPU {:.1}°C{}).",
            cpu_temp,
            skin_temp
                .map(|temp| format!(", APU skin {:.1}°C", temp))
                .unwrap_or_default()
        ));
    }

    if STRESS_ACTIVE.swap(true, Ordering::SeqCst) {
        return Ok(true);
    }

    let log_msg = format!(
        "Stress Test - Started: {} threads, {} seconds, {} intensity",
        worker_count, duration_secs, intensity
    );
    crate::core::logger::add_log(&log_msg);
    println!("[Stress Test] {}", log_msg);

    for i in 0..worker_count {
        thread::spawn(move || {
            println!("[Stress Test] Worker {} started", i);
            let mut x: f64 = 1.0001;
            while STRESS_ACTIVE.load(Ordering::Relaxed) {
                for _ in 0..5000 {
                    x = (x + 0.0001).sqrt().sin().cos();
                }
                std::hint::black_box(x);
                thread::yield_now();
            }
            println!("[Stress Test] Worker {} stopped", i);
        });
    }

    thread::spawn(move || {
        let started_at = Instant::now();
        while STRESS_ACTIVE.load(Ordering::SeqCst) {
            if started_at.elapsed() >= Duration::from_secs(duration_secs) {
                stop_with_reason("maximum requested duration reached");
                break;
            }

            match read_thermal_status() {
                Ok((cpu_temp, skin_temp)) => {
                    if cpu_temp >= CPU_ABORT_TEMP_C {
                        stop_with_reason(&format!(
                            "CPU temperature reached {:.1}°C (limit {:.1}°C)",
                            cpu_temp, CPU_ABORT_TEMP_C
                        ));
                        break;
                    }
                    if let Some(temp) = skin_temp {
                        if temp >= APU_SKIN_ABORT_TEMP_C {
                            stop_with_reason(&format!(
                                "APU skin temperature reached {:.1}°C (limit {:.1}°C)",
                                temp, APU_SKIN_ABORT_TEMP_C
                            ));
                            break;
                        }
                    }
                }
                Err(error) => {
                    stop_with_reason(&format!("thermal safety telemetry was lost: {}", error));
                    break;
                }
            }

            if started_at.elapsed() >= Duration::from_secs(duration_secs) {
                stop_with_reason("maximum requested duration reached");
                break;
            }
            thread::sleep(Duration::from_secs(1));
        }
    });

    Ok(true)
}

#[tauri::command]
pub fn stop_cpu_stress() -> bool {
    println!("[Stress Test] Stopping CPU Stress Test");
    let was_active = STRESS_ACTIVE.swap(false, Ordering::SeqCst);
    if was_active {
        crate::core::logger::add_log("Stress Test - Terminated manually");
    }
    false
}

#[tauri::command]
pub fn get_stress_status() -> bool {
    STRESS_ACTIVE.load(Ordering::SeqCst)
}

#[cfg(test)]
mod tests {
    use super::resolve_worker_count;

    #[test]
    fn validates_duration_and_intensity() {
        assert!(resolve_worker_count(0, "Heavy", 8).is_err());
        assert!(resolve_worker_count(1801, "Heavy", 8).is_err());
        assert!(resolve_worker_count(60, "Unknown", 8).is_err());
    }

    #[test]
    fn maps_intensity_to_expected_worker_counts() {
        assert_eq!(resolve_worker_count(60, "Light", 8).unwrap(), 2);
        assert_eq!(resolve_worker_count(60, "Medium", 8).unwrap(), 4);
        assert_eq!(resolve_worker_count(60, "Heavy", 8).unwrap(), 6);
        assert_eq!(resolve_worker_count(60, "Maximum", 8).unwrap(), 8);
    }

    #[test]
    fn always_allocates_at_least_one_worker() {
        assert_eq!(resolve_worker_count(60, "Light", 1).unwrap(), 1);
    }
}
