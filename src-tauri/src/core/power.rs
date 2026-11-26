use serde::{Deserialize, Serialize};
use std::process::Command;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

const CREATE_NO_WINDOW: u32 = 0x08000000;
const BELOW_NORMAL_PRIORITY: u32 = 0x00004000;
const HIDDEN_BELOW_NORMAL: u32 = CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY;

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PowerStatus {
    pub on_ac: bool,
    pub battery_percent: u32,
    /// 0 = on battery, 1 = AC, 255 = unknown (Windows API)
    pub ac_line_raw: u8,
    pub source_label: String,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BatteryHealthStatus {
    pub supported: bool,
    pub health_mode: bool,
    pub setting_name: String,
    pub current_value: String,
    pub possible_values: Vec<String>,
    pub health_value: String,
    pub normal_value: String,
    pub reason: String,
}

impl Default for PowerStatus {
    fn default() -> Self {
        Self {
            on_ac: true,
            battery_percent: 255,
            ac_line_raw: 255,
            source_label: "Unknown".to_string(),
        }
    }
}

#[cfg(target_os = "windows")]
#[repr(C)]
struct SystemPowerStatus {
    ac_line_status: u8,
    battery_flag: u8,
    battery_life_percent: u8,
    system_status_flag: u8,
    battery_life_time: u32,
    battery_full_life_time: u32,
}

#[cfg(target_os = "windows")]
extern "system" {
    fn GetSystemPowerStatus(status: *mut SystemPowerStatus) -> i32;
}

pub fn get_power_status() -> PowerStatus {
    #[cfg(target_os = "windows")]
    {
        let mut status = SystemPowerStatus {
            ac_line_status: 255,
            battery_flag: 0,
            battery_life_percent: 255,
            system_status_flag: 0,
            battery_life_time: 0,
            battery_full_life_time: 0,
        };
        let ok = unsafe { GetSystemPowerStatus(&mut status) } != 0;
        if ok {
            let on_ac = match status.ac_line_status {
                1 => true,
                0 => false,
                _ => true,
            };
            let source_label = match status.ac_line_status {
                1 => "AC",
                0 => "Battery",
                _ => "Unknown",
            }
            .to_string();
            let battery_percent = if status.battery_life_percent <= 100 {
                status.battery_life_percent as u32
            } else {
                255
            };
            return PowerStatus {
                on_ac,
                battery_percent,
                ac_line_raw: status.ac_line_status,
                source_label,
            };
        }
    }
    PowerStatus::default()
}

pub fn is_on_ac() -> bool {
    get_power_status().on_ac
}

fn run_hidden_powershell(script: &str) -> Result<String, String> {
    // Fan speed may only be set through core::fan_guard::apply.
    if crate::core::fan_guard::is_raw_fan_command(script) {
        return Err("raw fan commands are blocked; use core::fan_guard::apply".to_string());
    }
    let dir = std::env::temp_dir();
    let path = dir.join("ntk_battery_health.ps1");
    std::fs::write(&path, script).map_err(|e| format!("Failed to write battery probe script: {}", e))?;

    let mut cmd = Command::new("powershell");
    cmd.args([
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        &path.to_string_lossy(),
    ]);
    #[cfg(windows)]
    cmd.creation_flags(HIDDEN_BELOW_NORMAL);

    let output = cmd
        .output()
        .map_err(|e| format!("Failed to run battery health probe: {}", e))?;
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if stdout.is_empty() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        if !stderr.is_empty() {
            return Err(stderr);
        }
        return Err("Battery health probe returned no output".to_string());
    }
    Ok(stdout)
}

fn parse_health_status(raw: &str) -> Result<BatteryHealthStatus, String> {
    let line = raw
        .lines()
        .rev()
        .find(|l| l.trim().starts_with('{'))
        .unwrap_or(raw);
    serde_json::from_str(line).map_err(|e| format!("Failed to parse battery health status: {} ({})", e, line))
}

pub fn probe_battery_health() -> BatteryHealthStatus {
    let script = r#"
$ErrorActionPreference = 'Stop'
function Emit($h) { $h | ConvertTo-Json -Compress }

$unsupported = @{
  supported = $false
  healthMode = $false
  settingName = ''
  currentValue = ''
  possibleValues = @()
  healthValue = ''
  normalValue = ''
  reason = 'HP BIOS WMI is not available. Victus/Omen consumer BIOS often omits Battery Health Manager.'
}

try {
  $ns = 'root/hp/instrumentedBIOS'
  $enums = @(Get-CimInstance -Namespace $ns -ClassName HP_BIOSEnumeration -ErrorAction Stop)
} catch {
  Emit $unsupported
  exit 0
}

$hit = $null
$names = @(
  'Battery Health Manager',
  'Battery Care Manager',
  'Adaptive Battery Optimizer',
  'Adaptive Battery Optimization',
  'Battery Health',
  'Charge Threshold'
)
foreach ($n in $names) {
  $hit = $enums | Where-Object { $_.Name -eq $n } | Select-Object -First 1
  if ($hit) { break }
}
if (-not $hit) {
  $hit = $enums | Where-Object { $_.Name -match 'Battery Health|Battery Care|Adaptive Battery|Charge Limit|Conservation' } | Select-Object -First 1
}
if (-not $hit) {
  $unsupported.reason = 'No battery charge-limit BIOS setting on this machine (typical on Victus/Omen).'
  Emit $unsupported
  exit 0
}

$vals = @()
if ($hit.PossibleValues) { $vals = @($hit.PossibleValues) | ForEach-Object { [string]$_ } }
$cur = [string]$hit.CurrentValue
$healthVal = ($vals | Where-Object { $_ -match '(?i)maximize my battery.?s? health|maximize battery health|conservation|80' } | Select-Object -First 1)
if (-not $healthVal) { $healthVal = ($vals | Where-Object { $_ -match '(?i)health' } | Select-Object -First 1) }
$normalVal = ($vals | Where-Object { $_ -match '(?i)let HP manage|duration|maximize my battery charging|100' } | Select-Object -First 1)
if (-not $normalVal) { $normalVal = ($vals | Where-Object { $_ -ne $healthVal } | Select-Object -First 1) }

$healthMode = $false
if ($healthVal -and $cur -eq $healthVal) { $healthMode = $true }
elseif ($cur -match '(?i)maximize my battery.?s? health|maximize battery health|conservation') { $healthMode = $true }

Emit @{
  supported = $true
  healthMode = [bool]$healthMode
  settingName = [string]$hit.Name
  currentValue = $cur
  possibleValues = $vals
  healthValue = [string]$healthVal
  normalValue = [string]$normalVal
  reason = ''
}
"#;

    match run_hidden_powershell(script) {
        Ok(raw) => parse_health_status(&raw).unwrap_or_else(|e| BatteryHealthStatus {
            supported: false,
            health_mode: false,
            setting_name: String::new(),
            current_value: String::new(),
            possible_values: vec![],
            health_value: String::new(),
            normal_value: String::new(),
            reason: e,
        }),
        Err(e) => BatteryHealthStatus {
            supported: false,
            health_mode: false,
            setting_name: String::new(),
            current_value: String::new(),
            possible_values: vec![],
            health_value: String::new(),
            normal_value: String::new(),
            reason: e,
        },
    }
}

pub fn set_battery_health_mode(enable: bool) -> Result<BatteryHealthStatus, String> {
    let current = probe_battery_health();
    if !current.supported {
        return Ok(current);
    }
    let target = if enable {
        current.health_value.clone()
    } else {
        current.normal_value.clone()
    };
    if target.trim().is_empty() {
        return Err("BIOS did not expose a value to switch Battery Health Manager".to_string());
    }
    if current.current_value == target {
        return Ok(BatteryHealthStatus {
            health_mode: enable,
            ..current
        });
    }

    let escaped_name = current.setting_name.replace('\'', "''");
    let escaped_value = target.replace('\'', "''");
    let script = format!(
        r#"
$ErrorActionPreference = 'Stop'
function Emit($h) {{ $h | ConvertTo-Json -Compress }}
$ns = 'root/hp/instrumentedBIOS'
$name = '{name}'
$value = '{value}'
try {{
  $iface = Get-CimInstance -Namespace $ns -ClassName HP_BIOSSettingInterface -ErrorAction Stop
  $r = Invoke-CimMethod -InputObject $iface -MethodName SetBIOSSetting -Arguments @{{ Name = $name; Value = $value }}
  $code = 0
  if ($null -ne $r.Return) {{ $code = [int]$r.Return }}
  elseif ($null -ne $r.ReturnValue) {{ $code = [int]$r.ReturnValue }}
  if ($code -eq 6) {{
    $r = Invoke-CimMethod -InputObject $iface -MethodName SetBIOSSetting -Arguments @{{ Name = $name; Value = $value; Password = '' }}
    if ($null -ne $r.Return) {{ $code = [int]$r.Return }}
    elseif ($null -ne $r.ReturnValue) {{ $code = [int]$r.ReturnValue }}
  }}
  if ($code -ne 0) {{
    $map = @{{ 1 = 'Not Supported'; 2 = 'Unspecified Error'; 3 = 'Timeout'; 4 = 'Failed'; 5 = 'Invalid Parameter'; 6 = 'Access Denied (BIOS password?)' }}
    $msg = $map[$code]
    if (-not $msg) {{ $msg = "BIOS error $code" }}
    Emit @{{ ok = $false; error = $msg }}
    exit 0
  }}
  Emit @{{ ok = $true; error = '' }}
}} catch {{
  Emit @{{ ok = $false; error = $_.Exception.Message }}
}}
"#,
        name = escaped_name,
        value = escaped_value
    );

    let raw = run_hidden_powershell(&script)?;
    let line = raw
        .lines()
        .rev()
        .find(|l| l.trim().starts_with('{'))
        .unwrap_or(&raw);
    let parsed: serde_json::Value =
        serde_json::from_str(line).map_err(|e| format!("Failed to parse BIOS set result: {}", e))?;
    let ok = parsed.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
    if !ok {
        let err = parsed
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("BIOS refused the Battery Health Manager change");
        return Err(err.to_string());
    }

    let mut updated = probe_battery_health();
    if updated.supported {
        updated.health_mode = enable;
    }
    crate::core::logger::add_log(&format!(
        "Battery Health Manager -> {} ({})",
        if enable { "80% health mode" } else { "normal charging" },
        target
    ));
    Ok(updated)
}
