use serde_json::json;
use std::process::Command;
use std::sync::OnceLock;

#[derive(Clone, Copy)]
struct AppliedCpuLimits {
    watts: u32,
    temperature: u32,
}

static LAST_APPLIED_CPU_LIMITS: OnceLock<std::sync::Mutex<Option<AppliedCpuLimits>>> =
    OnceLock::new();

#[cfg(windows)]
fn current_power_source() -> &'static str {
    #[repr(C)]
    struct SystemPowerStatus {
        ac_line_status: u8,
        battery_flag: u8,
        battery_life_percent: u8,
        system_status_flag: u8,
        battery_life_time: u32,
        battery_full_life_time: u32,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetSystemPowerStatus(status: *mut SystemPowerStatus) -> i32;
    }
    let mut status = SystemPowerStatus {
        ac_line_status: 255,
        battery_flag: 255,
        battery_life_percent: 255,
        system_status_flag: 0,
        battery_life_time: u32::MAX,
        battery_full_life_time: u32::MAX,
    };
    if unsafe { GetSystemPowerStatus(&mut status) } == 0 {
        return "unknown";
    }
    match status.ac_line_status {
        0 => "battery",
        1 => "ac",
        _ => "unknown",
    }
}

#[cfg(not(windows))]
fn current_power_source() -> &'static str {
    "unknown"
}

fn applied_limits_match(data: &serde_json::Value, expected: AppliedCpuLimits) -> bool {
    limit_matches(
        data.get("fast_limit").and_then(serde_json::Value::as_f64),
        expected.watts as f64,
    ) && limit_matches(
        data.get("slow_limit").and_then(serde_json::Value::as_f64),
        expected.watts as f64,
    ) && limit_matches(
        data.get("tctl_limit").and_then(serde_json::Value::as_f64),
        expected.temperature as f64,
    )
}

fn annotate_power_state(data: &mut serde_json::Value) {
    let source = current_power_source();
    let expected = LAST_APPLIED_CPU_LIMITS
        .get_or_init(|| std::sync::Mutex::new(None))
        .lock()
        .ok()
        .and_then(|limits| *limits);
    let matches = expected.map(|limits| applied_limits_match(data, limits));
    if let Some(object) = data.as_object_mut() {
        object.insert(
            "power_source".into(),
            serde_json::Value::String(source.into()),
        );
        object.insert(
            "last_applied_power_limit_w".into(),
            expected
                .map(|limits| serde_json::Value::from(limits.watts))
                .unwrap_or(serde_json::Value::Null),
        );
        object.insert(
            "last_applied_temperature_limit_c".into(),
            expected
                .map(|limits| serde_json::Value::from(limits.temperature))
                .unwrap_or(serde_json::Value::Null),
        );
        object.insert(
            "applied_limits_match".into(),
            matches
                .map(serde_json::Value::Bool)
                .unwrap_or(serde_json::Value::Null),
        );
    }
}

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
pub struct RyzenAdjResponse {
    pub success: bool,
    pub message: String,
    pub data: Option<serde_json::Value>,
}

fn unavailable(message: impl Into<String>) -> RyzenAdjResponse {
    RyzenAdjResponse {
        success: false,
        message: message.into(),
        data: Some(json!({ "telemetry_available": false })),
    }
}

#[derive(Debug)]
struct LimitWriteOutcome {
    stapm_command_succeeded: bool,
    stapm_error: Option<String>,
}

fn limit_matches(actual: Option<f64>, expected: f64) -> bool {
    actual.map(|value| value.is_finite() && (value - expected).abs() <= 1.0) == Some(true)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum StapmWriteStatus {
    Verified,
    Rejected,
    Unverified,
}

fn resolve_stapm_status(
    actual: Option<f64>,
    expected: f64,
    command_succeeded: bool,
) -> StapmWriteStatus {
    if limit_matches(actual, expected) {
        StapmWriteStatus::Verified
    } else if command_succeeded {
        StapmWriteStatus::Unverified
    } else {
        StapmWriteStatus::Rejected
    }
}

fn core_limits_verified(data: &serde_json::Value, watts: u32, temperature: u32) -> bool {
    [
        ("fast_limit", watts as f64),
        ("slow_limit", watts as f64),
        ("tctl_limit", temperature as f64),
    ]
    .iter()
    .all(|(key, expected)| {
        limit_matches(
            data.get(*key).and_then(serde_json::Value::as_f64),
            *expected,
        )
    })
}

#[cfg(test)]
fn has_usable_telemetry(
    cpu_temperature: Option<f64>,
    fast_power: Option<f64>,
    slow_power: Option<f64>,
    stapm_power: Option<f64>,
) -> bool {
    [cpu_temperature, fast_power, slow_power, stapm_power]
        .iter()
        .any(|value| value.map(|v| v.is_finite()).unwrap_or(false))
}

#[cfg(windows)]
mod pawnio {
    use serde_json::json;
    use std::ffi::{c_void, OsStr};
    use std::os::windows::ffi::OsStrExt;
    use std::ptr;
    use std::sync::{Mutex, OnceLock};
    use std::thread;
    use std::time::Duration;

    type Handle = *mut c_void;
    const INVALID_HANDLE_VALUE: Handle = -1isize as Handle;
    const DEVICE_TYPE: u32 = 41394 << 16;
    const IOCTL_LOAD_BINARY: u32 = DEVICE_TYPE | (0x821 << 2);
    const IOCTL_EXECUTE: u32 = DEVICE_TYPE | (0x841 << 2);
    const FUNCTION_NAME_SIZE: usize = 32;
    const MAX_PM_TABLE_QWORDS: usize = 512;

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateFileW(
            file_name: *const u16,
            desired_access: u32,
            share_mode: u32,
            security_attributes: *mut c_void,
            creation_disposition: u32,
            flags_and_attributes: u32,
            template_file: Handle,
        ) -> Handle;
        fn DeviceIoControl(
            device: Handle,
            control_code: u32,
            input: *const c_void,
            input_size: u32,
            output: *mut c_void,
            output_size: u32,
            bytes_returned: *mut u32,
            overlapped: *mut c_void,
        ) -> i32;
        fn CloseHandle(handle: Handle) -> i32;
        fn GetLastError() -> u32;
        fn CreateMutexW(attributes: *mut c_void, initial_owner: i32, name: *const u16) -> Handle;
        fn WaitForSingleObject(handle: Handle, milliseconds: u32) -> u32;
        fn ReleaseMutex(handle: Handle) -> i32;
    }

    fn wide(value: &str) -> Vec<u16> {
        OsStr::new(value).encode_wide().chain(Some(0)).collect()
    }

    fn win_error(context: &str) -> String {
        format!("{context} (Windows error {}).", unsafe { GetLastError() })
    }

    struct PciMutex(Handle);
    impl PciMutex {
        fn acquire() -> Result<Self, String> {
            let name = wide("Global\\Access_PCI");
            let handle = unsafe { CreateMutexW(ptr::null_mut(), 0, name.as_ptr()) };
            if handle.is_null() {
                return Err(win_error("Could not open PawnIO PCI mutex"));
            }
            match unsafe { WaitForSingleObject(handle, 5_000) } {
                0 | 0x80 => Ok(Self(handle)),
                0x102 => {
                    unsafe {
                        CloseHandle(handle);
                    }
                    Err("Timed out waiting for the system-wide PCI hardware mutex.".to_string())
                }
                result => {
                    unsafe {
                        CloseHandle(handle);
                    }
                    Err(format!(
                        "Could not acquire PCI hardware mutex (0x{result:X})."
                    ))
                }
            }
        }
    }
    impl Drop for PciMutex {
        fn drop(&mut self) {
            unsafe {
                ReleaseMutex(self.0);
                CloseHandle(self.0);
            }
        }
    }

    fn module_path() -> Result<std::path::PathBuf, String> {
        let mut paths = Vec::new();
        if let Ok(exe) = std::env::current_exe() {
            if let Some(parent) = exe.parent() {
                paths.push(parent.join("resources/pawnio/RyzenSMU.bin"));
            }
        }
        paths.push(std::path::Path::new("src-tauri/resources/pawnio/RyzenSMU.bin").to_path_buf());
        paths.push(std::path::Path::new("resources/pawnio/RyzenSMU.bin").to_path_buf());
        paths.into_iter().find(|path| path.is_file()).ok_or_else(|| {
            "Signed RyzenSMU module is missing. Run scripts/fetch-pawnio-module.ps1 before building.".to_string()
        })
    }

    pub struct PawnIo {
        handle: Handle,
        code_name: u32,
        smu_version: u32,
    }

    // The handle is accessed only while the singleton mutex is held.
    unsafe impl Send for PawnIo {}

    static PAWNIO_INSTANCE: OnceLock<Mutex<Option<PawnIo>>> = OnceLock::new();

    fn with_instance<T>(
        operation: impl FnOnce(&mut PawnIo) -> Result<T, String>,
    ) -> Result<T, String> {
        let instance_lock = PAWNIO_INSTANCE.get_or_init(|| Mutex::new(None));
        let mut instance = instance_lock
            .lock()
            .map_err(|error| format!("PawnIO instance lock poisoned: {error}"))?;
        let _pci = PciMutex::acquire()?;
        if instance.is_none() {
            *instance = Some(PawnIo::load()?);
        }
        operation(instance.as_mut().expect("PawnIO instance initialized"))
    }
    impl Drop for PawnIo {
        fn drop(&mut self) {
            if !self.handle.is_null() && self.handle != INVALID_HANDLE_VALUE {
                unsafe {
                    CloseHandle(self.handle);
                }
            }
        }
    }

    impl PawnIo {
        pub fn load() -> Result<Self, String> {
            let module = std::fs::read(module_path()?)
                .map_err(|error| format!("Could not read signed RyzenSMU module: {error}"))?;
            if module.is_empty() {
                return Err("Signed RyzenSMU module is empty.".to_string());
            }

            let path = wide(r"\\?\GLOBALROOT\Device\PawnIO");
            let handle = unsafe {
                CreateFileW(
                    path.as_ptr(),
                    0x3,
                    3,
                    ptr::null_mut(),
                    3,
                    0x80,
                    ptr::null_mut(),
                )
            };
            if handle.is_null() || handle == INVALID_HANDLE_VALUE {
                return Err(win_error("PawnIO is not installed or its signed driver is not running. Install the official signed edition from https://pawnio.eu"));
            }

            let mut returned = 0u32;
            let ok = unsafe {
                DeviceIoControl(
                    handle,
                    IOCTL_LOAD_BINARY,
                    module.as_ptr() as *const c_void,
                    module.len() as u32,
                    ptr::null_mut(),
                    0,
                    &mut returned,
                    ptr::null_mut(),
                )
            };
            if ok == 0 {
                let error = win_error("PawnIO rejected the signed RyzenSMU module");
                unsafe {
                    CloseHandle(handle);
                }
                return Err(error);
            }

            let mut instance = Self {
                handle,
                code_name: u32::MAX,
                smu_version: 0,
            };
            instance.code_name = instance
                .execute("ioctl_get_code_name", &[], 1)?
                .first()
                .copied()
                .ok_or_else(|| "PawnIO returned no CPU code name.".to_string())?
                as u32;
            instance.smu_version = instance
                .execute("ioctl_get_smu_version", &[], 1)
                .ok()
                .and_then(|values| values.first().copied())
                .unwrap_or(0) as u32;
            Ok(instance)
        }

        fn execute(
            &mut self,
            name: &str,
            input: &[u64],
            output_count: usize,
        ) -> Result<Vec<u64>, String> {
            if name.len() >= FUNCTION_NAME_SIZE || !name.is_ascii() {
                return Err("Invalid PawnIO module function name.".to_string());
            }
            let mut in_buf = vec![0u8; FUNCTION_NAME_SIZE + input.len() * 8];
            in_buf[..name.len()].copy_from_slice(name.as_bytes());
            for (index, value) in input.iter().enumerate() {
                let start = FUNCTION_NAME_SIZE + index * 8;
                in_buf[start..start + 8].copy_from_slice(&value.to_le_bytes());
            }
            let mut out = vec![0u64; output_count];
            let mut returned = 0u32;
            let out_ptr = if out.is_empty() {
                ptr::null_mut()
            } else {
                out.as_mut_ptr() as *mut c_void
            };
            let ok = unsafe {
                DeviceIoControl(
                    self.handle,
                    IOCTL_EXECUTE,
                    in_buf.as_ptr() as *const c_void,
                    in_buf.len() as u32,
                    out_ptr,
                    (out.len() * 8) as u32,
                    &mut returned,
                    ptr::null_mut(),
                )
            };
            if ok == 0 {
                return Err(win_error(&format!("PawnIO function '{name}' failed")));
            }
            let count = returned as usize / 8;
            if count > out.len() {
                return Err(format!(
                    "PawnIO returned an invalid result length for '{name}'."
                ));
            }
            out.truncate(count);
            Ok(out)
        }

        fn read_register(&mut self, address: u32) -> Result<u32, String> {
            self.execute("ioctl_read_smu_register", &[address as u64], 1)?
                .first()
                .map(|value| *value as u32)
                .ok_or_else(|| "PawnIO returned no SMU register value.".to_string())
        }

        fn write_register(&mut self, address: u32, value: u32) -> Result<(), String> {
            self.execute(
                "ioctl_write_smu_register",
                &[address as u64, value as u64],
                0,
            )?;
            Ok(())
        }

        fn send_mp1(&mut self, command: u32, value: u32) -> Result<(), String> {
            let m = mp1_mailbox(self.code_name).ok_or_else(|| {
                format!(
                    "MP1 mailbox is not mapped for CPU code name {}.",
                    self.code_name
                )
            })?;
            // RyzenAdj's mailbox protocol clears the response register before each request.
            // Do not wait for a non-zero idle response: firmware may leave it at zero.
            self.write_register(m.response, 0)?;
            for i in 0..6 {
                self.write_register(m.arguments + i * 4, if i == 0 { value } else { 0 })?;
            }
            self.write_register(m.message, command)?;
            let mut response = 0;
            for _ in 0..8_096 {
                response = self.read_register(m.response)?;
                if response != 0 {
                    break;
                }
                thread::sleep(Duration::from_micros(50));
            }
            if response != 1 {
                return Err(format!(
                    "MP1 rejected command 0x{command:X} (response 0x{response:X})."
                ));
            }
            Ok(())
        }

        fn send_psmu(&mut self, command: u32, value: u32) -> Result<(), String> {
            let mut input = [0u64; 7];
            input[0] = command as u64;
            input[1] = value as u64;
            self.execute("ioctl_send_smu_command", &input, 6)?;
            Ok(())
        }

        fn power_table(&mut self) -> Result<(u32, Vec<f32>), String> {
            let resolved = self.execute("ioctl_resolve_pm_table", &[], 2)?;
            if resolved.len() != 2 || resolved[0] == 0 || resolved[1] == 0 {
                return Err("PawnIO could not resolve the AMD power-management table.".to_string());
            }
            let version = resolved[0] as u32;
            self.execute("ioctl_update_pm_table", &[], 0)?;
            let words = self.execute("ioctl_read_pm_table", &[], MAX_PM_TABLE_QWORDS)?;
            if words.len() < 32 {
                return Err("PawnIO returned an incomplete AMD power-management table.".to_string());
            }
            let mut values = Vec::with_capacity(words.len() * 2);
            for word in words {
                values.push(f32::from_bits(word as u32));
                values.push(f32::from_bits((word >> 32) as u32));
            }
            Ok((version, values))
        }
    }

    #[derive(Clone, Copy)]
    struct Mailbox {
        message: u32,
        response: u32,
        arguments: u32,
    }

    fn mp1_mailbox(code: u32) -> Option<Mailbox> {
        Some(match code {
            10..=12 | 23..=25 | 30 => Mailbox {
                message: 0x03B10528,
                response: 0x03B10578,
                arguments: 0x03B10998,
            },
            31..=34 => Mailbox {
                message: 0x03B10928,
                response: 0x03B10978,
                arguments: 0x03B10998,
            },
            28 => Mailbox {
                message: 0x03B10530,
                response: 0x03B1057C,
                arguments: 0x03B109C4,
            },
            1 | 2 | 6 | 7 | 13 | 15 | 22 => Mailbox {
                message: 0x03B10528,
                response: 0x03B10564,
                arguments: 0x03B10998,
            },
            _ => return None,
        })
    }

    fn float_at(values: &[f32], offset: usize) -> Option<f64> {
        let value = *values.get(offset / 4)? as f64;
        (value.is_finite() && value >= 0.0).then_some(value)
    }

    fn positive_sensor(value: Option<f64>) -> Option<f64> {
        value.filter(|reading| reading.is_finite() && *reading > 0.0)
    }

    fn power_sensor(value: Option<f64>) -> Option<f64> {
        value.filter(|reading| reading.is_finite())
    }

    fn tctl_offsets(version: u32) -> Option<(usize, usize)> {
        match version {
            0x001E0001 | 0x001E0002 | 0x001E0003 | 0x001E0004 | 0x001E0005 | 0x001E000A
            | 0x001E0101 | 0x0064020C => Some((0x58, 0x5C)),
            0x00540208 => Some((0x28, 0x2C)),
            0x00370000 | 0x00370001 | 0x00370002 | 0x00370003 | 0x00370004 | 0x00370005
            | 0x003F0000 | 0x00400001 | 0x00400002 | 0x00400003 | 0x00400004 | 0x00400005
            | 0x00450004 | 0x00450005 | 0x004C0006 | 0x004C0007 | 0x004C0008 | 0x004C0009
            | 0x005D0008 | 0x005D0009 | 0x005D000B | 0x00650005 => Some((0x40, 0x44)),
            _ => None,
        }
    }

    fn timer_offsets(version: u32) -> Option<(usize, usize)> {
        match version {
            0x00370000 => Some((0x768, 0x76C)),
            0x00370001 => Some((0x858, 0x85C)),
            0x00370002 => Some((0x860, 0x864)),
            0x00370003 | 0x00370004 => Some((0x880, 0x884)),
            0x00370005 => Some((0x89C, 0x8A0)),
            0x00400001 => Some((0x8E4, 0x8E8)),
            0x00400002 => Some((0x8FC, 0x900)),
            0x00400003 => Some((0x920, 0x924)),
            0x00400004 | 0x00400005 | 0x004C0006 | 0x004C0007 | 0x004C0008 | 0x004C0009 => {
                Some((0x918, 0x91C))
            }
            0x005D0008 | 0x005D0009 | 0x005D000B => Some((0x9BC, 0x9C0)),
            0x00650005 => Some((0x90C, 0x910)),
            _ => None,
        }
    }

    pub fn status() -> Result<serde_json::Value, String> {
        with_instance(|io| {
            let code = io.code_name;
            let smu_version = io.smu_version;
            let (version, values) = io.power_table()?;
            // PM-table fields are independently optional. A missing STAPM/PPT sensor
            // must not suppress valid CPU temperature or other power telemetry.
            let read_positive = |offset: usize| positive_sensor(float_at(&values, offset));
            let read_power = |offset: usize| power_sensor(float_at(&values, offset));
            let stapm_limit = read_positive(0x00);
            let stapm_value = read_power(0x04);
            let fast_limit = read_positive(0x08);
            let fast_value = read_power(0x0C);
            let slow_limit = read_positive(0x10);
            let slow_value = read_power(0x14);
            let temperature_offsets = tctl_offsets(version);
            let tctl_limit = temperature_offsets.and_then(|(limit, _)| read_positive(limit));
            let tctl_value = temperature_offsets.and_then(|(_, value)| read_positive(value));
            let cpu_temperature_available = tctl_value.is_some();
            let telemetry_available = cpu_temperature_available
                || fast_value.is_some()
                || slow_value.is_some()
                || stapm_value.is_some();
            let timers = timer_offsets(version)
                .map(|(a, b)| (float_at(&values, a), float_at(&values, b)))
                .unwrap_or((None, None));
            let apu_skin_supported = matches!(version,
            0x00370000..=0x00370005 | 0x003F0000 | 0x00400001..=0x00400005 |
            0x00450004..=0x00450005 | 0x004C0006..=0x004C0009 |
            0x005D0008..=0x005D000B | 0x0064020C);
            let (apu_limit, apu_value) = if apu_skin_supported {
                (float_at(&values, 0x58), float_at(&values, 0x5C))
            } else {
                (None, None)
            };
            let dgpu_offsets = match version {
                0x005D0008 | 0x005D0009 | 0x005D000B => Some((0x68, 0x6C)),
                0x00370000..=0x00370005
                | 0x00400001..=0x00400005
                | 0x00450004..=0x00450005
                | 0x004C0006..=0x004C0009
                | 0x0064020C => Some((0x60, 0x64)),
                _ => None,
            };
            let (dgpu_limit, dgpu_value) = dgpu_offsets
                .map(|(limit, value)| (float_at(&values, limit), float_at(&values, value)))
                .unwrap_or((None, None));

            Ok(json!({
                "stapm_limit": stapm_limit,
                // Firmware ownership is determined by the write/readback result, not CPU family.
                "stapm_bios_controlled": false,
                "stapm_value": stapm_value,
                "fast_limit": fast_limit,
                "fast_value": fast_value,
                "slow_limit": slow_limit,
                "slow_value": slow_value,
                "stapm_time": timers.0,
                "slow_time": timers.1,
                "tctl_limit": tctl_limit,
                "tctl_value": tctl_value,
                "apu_skin_limit": apu_limit,
                "apu_skin_value": apu_value,
                "dgpu_skin_limit": dgpu_limit,
                "dgpu_skin_value": dgpu_value,
                "cpu_name": super::get_cpu_brand_name(),
                "dgpu_brand": super::get_dgpu_brand(),
                "ryzen_smu_module_version": "0.2.12",
                "ryzen_smu_version": smu_version,
                "cpu_code_name": code,
                "power_tuning_supported": matches!(code, 1 | 2 | 6 | 7 | 10 | 12 | 13 | 15 | 22 | 23 | 24 | 25 | 28 | 30 | 31 | 32 | 33),
                "pm_table_version": version,
                "cpu_temperature_available": cpu_temperature_available,
                "telemetry_available": telemetry_available
            }))
        })
    }

    pub fn set_limits(
        watts: u32,
        temperature: u32,
        skin_temperature: u32,
    ) -> Result<super::LimitWriteOutcome, String> {
        with_instance(|io| {
            let code = io.code_name;
            if mp1_mailbox(code).is_none() {
                return Err(format!(
                    "CPU code name {code} is not supported by the PawnIO MP1 backend."
                ));
            }

            let (stapm, fast, slow, tctl, skin) = match code {
                2 | 6 | 7 | 15 => (0x1A, 0x1B, 0x1C, 0x1F, None),
                1 | 13 | 22 => (0x14, 0x15, 0x16, 0x19, Some(0x38)),
                10 | 12 | 23 | 25 | 30 => (0x14, 0x15, 0x16, 0x19, Some(0x33)),
                24 => (0x14, 0x15, 0x16, 0x19, None),
                31..=33 => (0x14, 0x15, 0x16, 0x19, None),
                28 => (0x4F, 0x3E, 0x5F, 0x3F, None),
                _ => {
                    return Err(format!(
                        "CPU code name {code} is not supported for power tuning."
                    ))
                }
            };
            let power = watts * 1_000;
            let stapm_result = match io.send_mp1(stapm, power) {
                Ok(()) => Ok(()),
                Err(mp1_error) if matches!(code, 2 | 6 | 7 | 15 | 28) => {
                    Err(format!("MP1 STAPM write was rejected: {mp1_error}"))
                }
                Err(mp1_error) => match io.send_psmu(0x31, power) {
                    Ok(()) => Ok(()),
                    Err(psmu_error) => Err(format!(
                    "STAPM write failed through MP1 ({mp1_error}) and PSMU fallback ({psmu_error})."
                )),
                },
            };
            let (stapm_command_succeeded, stapm_error) = match stapm_result {
                Ok(()) => (true, None),
                Err(error) => {
                    crate::core::logger::add_log(&format!(
                    "PawnIO: {error} Continuing with independent Fast PPT, Slow PPT, and Tctl writes."
                ));
                    (false, Some(error))
                }
            };
            io.send_mp1(fast, power)?;
            io.send_mp1(slow, power)?;
            io.send_mp1(tctl, temperature)?;
            if let Some(command) = skin {
                io.send_mp1(command, skin_temperature.saturating_mul(256))?;
            }
            Ok(super::LimitWriteOutcome {
                stapm_command_succeeded,
                stapm_error,
            })
        })
    }
    #[cfg(test)]
    mod pawnio_mapping_tests {
        use super::*;

        #[test]
        fn hawk_point_uses_expected_mp1_mailbox() {
            let mailbox = mp1_mailbox(30).unwrap();
            assert_eq!(mailbox.message, 0x03B10528);
            assert_eq!(mailbox.response, 0x03B10578);
            assert_eq!(mailbox.arguments, 0x03B10998);
        }

        #[test]
        fn hawk_point_pm_table_uses_known_temperature_offsets() {
            assert_eq!(tctl_offsets(0x00450004), Some((0x40, 0x44)));
            assert_eq!(tctl_offsets(0x00450005), Some((0x40, 0x44)));
        }

        #[test]
        fn unknown_pm_table_versions_are_rejected() {
            assert_eq!(tctl_offsets(0xDEADBEEF), None);
        }

        #[test]
        fn zero_current_power_is_a_valid_sensor_reading() {
            assert_eq!(float_at(&[0.0], 0), Some(0.0));
            assert_eq!(power_sensor(float_at(&[0.0], 0)), Some(0.0));
        }

        #[test]
        fn missing_optional_sensors_do_not_become_zero_readings() {
            assert_eq!(positive_sensor(None), None);
            assert_eq!(power_sensor(None), None);
            assert_eq!(positive_sensor(float_at(&[0.0], 0)), None);
        }

        #[test]
        fn invalid_sensor_values_are_unavailable() {
            assert_eq!(positive_sensor(Some(f64::NAN)), None);
            assert_eq!(power_sensor(Some(f64::INFINITY)), None);
        }
    }
}

#[cfg(windows)]
fn with_backend<T>(operation: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    static LOCK: OnceLock<std::sync::Mutex<()>> = OnceLock::new();
    let lock = LOCK.get_or_init(|| std::sync::Mutex::new(()));
    let _guard = lock
        .lock()
        .map_err(|error| format!("CPU backend lock poisoned: {error}"))?;
    operation()
}

#[cfg(not(windows))]
fn with_backend<T>(_operation: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    Err("PawnIO CPU hardware access is available only on Windows.".to_string())
}

pub fn set_performance_mode() -> RyzenAdjResponse {
    set_custom_limits(55, 90)
}
pub fn set_balanced_mode() -> RyzenAdjResponse {
    set_custom_limits(35, 80)
}
pub fn set_silent_mode() -> RyzenAdjResponse {
    set_custom_limits(15, 70)
}

pub fn set_custom_limits(watts: u32, temperature: u32) -> RyzenAdjResponse {
    let watts = watts.clamp(8, 55);
    let temperature = temperature.clamp(50, 95);
    let skin = match watts {
        0..=20 => 40,
        21..=40 => 48,
        _ => 56,
    };
    let applied = with_backend(|| {
        #[cfg(windows)]
        {
            pawnio::set_limits(watts, temperature, skin).map(Some)
        }
        #[cfg(not(windows))]
        {
            Err::<Option<LimitWriteOutcome>, String>(
                "PawnIO CPU hardware access is available only on Windows.".to_string(),
            )
        }
    });
    let write_outcome = match applied {
        Ok(Some(outcome)) => outcome,
        Ok(None) => return unavailable("CPU limit write outcome was unavailable."),
        Err(error) => return unavailable(format!("PawnIO could not apply CPU limits: {error}")),
    };

    let status = get_cpu_status();
    if !status.success {
        return RyzenAdjResponse {
            success: false,
            message: format!(
                "CPU settings were sent, but hardware readback could not verify them: {}",
                status.message
            ),
            data: status.data,
        };
    }
    let data = status.data.as_ref().unwrap();
    if !core_limits_verified(data, watts, temperature) {
        return RyzenAdjResponse {
            success: false,
            message: "CPU settings were sent, but Fast PPT, Slow PPT, or Tctl did not match the requested values on hardware readback.".to_string(),
            data: status.data,
        };
    }

    if let Ok(mut last_applied) = LAST_APPLIED_CPU_LIMITS
        .get_or_init(|| std::sync::Mutex::new(None))
        .lock()
    {
        *last_applied = Some(AppliedCpuLimits { watts, temperature });
    }

    let stapm_actual = data.get("stapm_limit").and_then(serde_json::Value::as_f64);
    let stapm_status = match resolve_stapm_status(
        stapm_actual,
        watts as f64,
        write_outcome.stapm_command_succeeded,
    ) {
        StapmWriteStatus::Verified => "verified",
        StapmWriteStatus::Rejected => "rejected",
        StapmWriteStatus::Unverified => "unverified",
    };

    let mut response_data = status.data;
    if let Some(object) = response_data
        .as_mut()
        .and_then(serde_json::Value::as_object_mut)
    {
        object.insert(
            "stapm_write_status".to_string(),
            serde_json::Value::String(stapm_status.to_string()),
        );
        object.insert(
            "stapm_bios_controlled".to_string(),
            serde_json::Value::Bool(stapm_status == "rejected"),
        );
    }

    let message = match stapm_status {
        "verified" => "CPU power and temperature limits, including STAPM, were applied and verified through PawnIO.".to_string(),
        "rejected" => format!(
            "Fast PPT, Slow PPT, and Tctl were applied and verified. The STAPM write was rejected; firmware may be controlling it. Details: {}",
            write_outcome.stapm_error.as_deref().unwrap_or("No additional STAPM error details were returned.")
        ),
        _ => "Fast PPT, Slow PPT, and Tctl were applied and verified. The STAPM write was accepted, but its requested value could not be confirmed by hardware readback.".to_string(),
    };
    RyzenAdjResponse {
        success: true,
        message,
        data: response_data,
    }
}

pub fn get_cpu_status() -> RyzenAdjResponse {
    let result = with_backend(|| {
        #[cfg(windows)]
        {
            pawnio::status()
        }
        #[cfg(not(windows))]
        {
            Err("PawnIO CPU hardware access is available only on Windows.".to_string())
        }
    });
    match result {
        Ok(mut data) => {
            annotate_power_state(&mut data);
            RyzenAdjResponse {
                success: true,
                message: "CPU telemetry retrieved through the signed PawnIO RyzenSMU module."
                    .to_string(),
                data: Some(data),
            }
        }
        Err(error) => unavailable(error),
    }
}

pub fn get_dgpu_brand() -> &'static str {
    static BRAND: OnceLock<String> = OnceLock::new();
    BRAND.get_or_init(|| {
        let mut cmd = Command::new("powershell");
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name",
        ]);
        #[cfg(windows)]
        cmd.creation_flags(0x08000000);
        if let Ok(output) = cmd.output() {
            let names = String::from_utf8_lossy(&output.stdout).to_uppercase();
            if names.contains("NVIDIA")
                || names.contains("GEFORCE")
                || names.contains("RTX")
                || names.contains("GTX")
            {
                "NVIDIA".to_string()
            } else if names.contains("RADEON") || names.contains("AMD") {
                "AMD".to_string()
            } else {
                "UNKNOWN".to_string()
            }
        } else {
            "UNKNOWN".to_string()
        }
    })
}

pub fn get_cpu_brand_name() -> &'static str {
    static CPU_NAME: OnceLock<String> = OnceLock::new();
    CPU_NAME.get_or_init(|| {
        let mut cmd = Command::new("powershell");
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-CimInstance Win32_Processor | Select-Object -ExpandProperty Name",
        ]);
        #[cfg(windows)]
        cmd.creation_flags(0x08000000);
        if let Ok(output) = cmd.output() {
            let raw = String::from_utf8_lossy(&output.stdout).trim().to_string();
            raw.split(" w/")
                .next()
                .unwrap_or(&raw)
                .split(" with")
                .next()
                .unwrap_or(&raw)
                .trim()
                .to_string()
        } else {
            "Unknown CPU".to_string()
        }
    })
}

#[cfg(test)]
mod tests {
    use super::limit_matches;

    #[test]
    fn limit_readback_accepts_values_within_one_unit() {
        assert!(limit_matches(Some(35.5), 35.0));
        assert!(limit_matches(Some(36.0), 35.0));
        assert!(!limit_matches(Some(36.1), 35.0));
    }

    #[test]
    fn missing_non_finite_or_mismatched_readback_fails_verification() {
        assert!(!limit_matches(None, 35.0));
        assert!(!limit_matches(Some(f64::NAN), 35.0));
        assert!(!limit_matches(Some(38.0), 35.0));
    }

    #[test]
    fn applied_limit_comparison_detects_firmware_overrides() {
        let expected = super::AppliedCpuLimits {
            watts: 25,
            temperature: 80,
        };
        let matching =
            serde_json::json!({ "fast_limit": 25.0, "slow_limit": 25.0, "tctl_limit": 80.0 });
        let changed =
            serde_json::json!({ "fast_limit": 15.0, "slow_limit": 15.0, "tctl_limit": 80.0 });
        assert!(super::applied_limits_match(&matching, expected));
        assert!(!super::applied_limits_match(&changed, expected));
    }

    #[test]
    fn stapm_status_distinguishes_verified_rejected_and_unverified() {
        use super::StapmWriteStatus::*;
        assert_eq!(
            super::resolve_stapm_status(Some(25.0), 25.0, true),
            Verified
        );
        assert_eq!(
            super::resolve_stapm_status(Some(10.0), 25.0, false),
            Rejected
        );
        assert_eq!(super::resolve_stapm_status(None, 25.0, true), Unverified);
    }

    #[test]
    fn core_limit_verification_requires_all_three_readbacks() {
        let complete =
            serde_json::json!({ "fast_limit": 25.0, "slow_limit": 25.0, "tctl_limit": 80.0 });
        let missing = serde_json::json!({ "fast_limit": 25.0, "slow_limit": 25.0 });
        let mismatched =
            serde_json::json!({ "fast_limit": 25.0, "slow_limit": 20.0, "tctl_limit": 80.0 });
        assert!(super::core_limits_verified(&complete, 25, 80));
        assert!(!super::core_limits_verified(&missing, 25, 80));
        assert!(!super::core_limits_verified(&mismatched, 25, 80));
    }

    #[test]
    fn telemetry_availability_does_not_require_every_optional_sensor() {
        assert!(super::has_usable_telemetry(Some(62.0), None, None, None));
        assert!(super::has_usable_telemetry(None, Some(18.0), None, None));
        assert!(super::has_usable_telemetry(None, None, None, Some(12.0)));
        assert!(!super::has_usable_telemetry(None, None, None, None));
        assert!(!super::has_usable_telemetry(
            Some(f64::NAN),
            None,
            None,
            None
        ));
    }

    #[test]
    fn preset_power_and_temperature_values_remain_in_safe_ranges() {
        assert_eq!(15u32.clamp(8, 55), 15);
        assert_eq!(55u32.clamp(8, 55), 55);
        assert_eq!(100u32.clamp(8, 55), 55);
        assert_eq!(70u32.clamp(50, 95), 70);
        assert_eq!(110u32.clamp(50, 95), 95);
    }
}
