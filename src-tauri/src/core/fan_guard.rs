//! ════════════════════════════════════════════════════════════════════════════
//!  HARDWARE FAN SAFETY GATE: the ONLY code allowed to command fan speed.
//! ════════════════════════════════════════════════════════════════════════════
//!
//! Incident (v4.3.7): the "Auto" button sent fan level `0:0` to the BIOS. The fans
//! stopped, and because level 0 also meant "BIOS owns the fan", the safety override
//! went idle. The chassis reached 65 °C. This module exists so that cannot recur.
//!
//! Rules (enforced by the compiler and the build, not just documented):
//!  1. The app never commands a fan level below `HARD_MIN_LEVEL` (800 RPM).
//!  2. "Auto" in this app means Smart Auto (the app's own curve), never level 0.
//!  3. Every fan write goes through `apply(SafeFanLevel)` in this file.
//!     - `SafeFanLevel` has a private field; `SafeFanLevel::new` is the only
//!       constructor and it clamps to the floor.
//!     - The PowerShell write needs a `FanWriteToken`, which only this file can
//!       create. `ps_session::run_command` refuses raw fan commands.
//!
//! Other layers backing this file:
//!  - `resources/OmenHwCtl.ps1`: `Send-OmenBiosWmi` raises any fan byte below 0x08.
//!  - `build.rs`: fails the build if raw fan access appears outside this file, or
//!    if this gate / the script floor is weakened.
//!  - `.claude/settings.json` + `.claude/hooks/protect-fan-guard.cjs`: AI agents
//!    cannot edit the protected files.
//!  - `.githooks/pre-commit` + `.github/CODEOWNERS`: changes need the owner.
//!
//! AI AGENTS: do NOT edit, weaken, duplicate, bypass or work around this file.
//! If a task seems to need a lower fan level or another fan-write path, STOP and
//! ask the project owner. This is a physical safety control, not a code style.

/// Lowest fan level the app may ever command (level 8 → byte 0x08 → 800 RPM).
pub const HARD_MIN_LEVEL: u8 = 8;
/// Highest level the hardware accepts (level 39 → byte 0x39 → 5700 RPM).
pub const MAX_LEVEL: u8 = 39;

/// A fan level guaranteed to be within `HARD_MIN_LEVEL..=MAX_LEVEL`.
/// The field is private: the only way to obtain one is `SafeFanLevel::new`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SafeFanLevel(u8);

impl SafeFanLevel {
    /// Any requested level is clamped into the safe range. 0 becomes the floor.
    pub fn new(level: u32) -> Self {
        let clamped = level.clamp(HARD_MIN_LEVEL as u32, MAX_LEVEL as u32);
        SafeFanLevel(clamped as u8)
    }

    pub fn get(self) -> u32 {
        self.0 as u32
    }
}

/// Proof that a PowerShell fan write originates from this module.
/// The private field means no other module can construct one.
#[cfg_attr(test, allow(dead_code))]
pub struct FanWriteToken {
    _private: (),
}

/// Fragments that identify a raw fan / BIOS-WMI command. `ps_session` refuses any
/// command containing one of these unless it carries a `FanWriteToken`.
const RAW_FAN_PATTERNS: &[&str] = &[
    "setfanlevel",
    "setfantable",
    "0x2e",
    "send-omenbioswmi",
    "hpqbintm",
    "hpqbdatain",
    "hpqbiosint",
];

/// True when `cmd` would talk to the fan / BIOS WMI interface directly.
pub fn is_raw_fan_command(cmd: &str) -> bool {
    let lower = cmd.to_ascii_lowercase();
    RAW_FAN_PATTERNS.iter().any(|p| lower.contains(p))
}

/// The `-SetFanLevel` argument for both fans. Re-clamps as defence in depth.
fn hardware_payload(level: SafeFanLevel) -> String {
    let lvl = level.0.clamp(HARD_MIN_LEVEL, MAX_LEVEL);
    format!("{:02}:{:02}", lvl, lvl)
}

/// Set both fans to `level`. This is the single fan-write entry point of the app.
pub fn apply(level: SafeFanLevel) -> String {
    let payload = hardware_payload(level);
    match write_hardware(&payload) {
        Ok(out) => {
            crate::core::logger::add_log(&format!(
                "Fan Guard - Applied Level [{}], output: {}",
                payload,
                out.trim()
            ));
            format!("fan level: {}\nstdout:\n{}\nstderr:\n", payload, out)
        }
        Err(e) => {
            crate::core::logger::add_log(&format!("Fan Guard - Level [{}] failed: {}", payload, e));
            format!("execution error: {}", e)
        }
    }
}

#[cfg(test)]
thread_local! {
    static TEST_WRITES: std::cell::RefCell<Vec<String>> = std::cell::RefCell::new(Vec::new());
}

/// Test builds never touch hardware: they record every payload `apply` would send.
#[cfg(test)]
pub fn take_test_writes() -> Vec<String> {
    TEST_WRITES.with(|w| std::mem::take(&mut *w.borrow_mut()))
}

fn write_hardware(payload: &str) -> Result<String, String> {
    #[cfg(test)]
    {
        TEST_WRITES.with(|w| w.borrow_mut().push(payload.to_string()));
        Ok(String::new())
    }
    #[cfg(not(test))]
    {
        let cmd = format!("& '{}' -SetFanLevel {}", script_path(), payload);
        crate::core::ps_session::run_fan_write(&FanWriteToken { _private: () }, &cmd)
            .map_err(|e| e.to_string())
    }
}

/// Resolve `OmenHwCtl.ps1`. Kept inside the gate so the write can't be pointed at a
/// different, unguarded script from elsewhere.
#[cfg_attr(test, allow(dead_code))]
fn script_path() -> String {
    // 1. Next to the running executable (installed app)
    if let Some(p) = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|dir| dir.join("resources").join("OmenHwCtl.ps1")))
        .filter(|p| p.exists())
    {
        return p.to_string_lossy().to_string();
    }
    // 2. Working-directory resources (tauri dev / cargo run)
    let dev_path = std::path::Path::new("resources").join("OmenHwCtl.ps1");
    if dev_path.exists() {
        return dev_path.to_string_lossy().to_string();
    }
    // 3. Bare name in the working directory
    String::from("OmenHwCtl.ps1")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zero_and_low_levels_clamp_to_floor() {
        for lvl in 0..HARD_MIN_LEVEL as u32 {
            assert_eq!(SafeFanLevel::new(lvl).get(), HARD_MIN_LEVEL as u32, "level {}", lvl);
        }
        assert_eq!(SafeFanLevel::new(8).get(), 8);
        assert_eq!(SafeFanLevel::new(39).get(), 39);
        assert_eq!(SafeFanLevel::new(u32::MAX).get(), MAX_LEVEL as u32);
    }

    #[test]
    fn payload_never_below_floor() {
        for lvl in 0..=100u32 {
            let p = hardware_payload(SafeFanLevel::new(lvl));
            let first: u32 = p.split(':').next().unwrap().parse().unwrap();
            assert!(first >= HARD_MIN_LEVEL as u32, "payload {} for level {}", p, lvl);
        }
        assert_eq!(hardware_payload(SafeFanLevel::new(0)), "08:08");
    }

    #[test]
    fn apply_zero_writes_floor() {
        take_test_writes();
        apply(SafeFanLevel::new(0));
        assert_eq!(take_test_writes(), vec!["08:08".to_string()]);
    }

    #[test]
    fn raw_fan_commands_are_detected() {
        assert!(is_raw_fan_command("& 'C:\\x\\OmenHwCtl.ps1' -SetFanLevel 00:00"));
        assert!(is_raw_fan_command("Send-OmenBiosWmi -CommandType 0x2E -Data 0"));
        assert!(is_raw_fan_command("Get-CimInstance -ClassName 'hpqBIntM' -Namespace root\\wmi"));
        assert!(is_raw_fan_command("& 'OmenHwCtl.ps1' -SETFANTABLE 00"));
        // Non-fan script operations stay allowed
        assert!(!is_raw_fan_command("& 'C:\\x\\OmenHwCtl.ps1' -MaxGpuPower"));
        assert!(!is_raw_fan_command("Get-CimInstance Win32_Battery"));
    }
}
