//! Sign-in autostart via Windows Task Scheduler.
//!
//! The app needs admin rights (RyzenAdj / WinRing0), so a Run-key entry would hit a
//! UAC prompt at every sign-in. A scheduled task with "highest privileges" starts it
//! elevated without a prompt.
//!
//! The task used to be created with `schtasks /create /sc onlogon`, which keeps Task
//! Scheduler's defaults — all wrong for a laptop utility:
//!   * "Start only if on AC power"     → never starts when you sign in on battery
//!   * "Stop if switching to battery"  → killed the moment you unplug
//!   * "Stop if running longer than 3 days" → killed after 72 h of uptime
//!   * Priority 7                      → whole app (and RyzenAdj) at below-normal priority
//! It is now registered from XML with those settings turned off, and an existing task
//! with the old settings is replaced automatically at startup.

#[cfg(windows)]
use std::os::windows::process::CommandExt;

pub const TASK_NAME: &str = "NiyanTraK_Autostart";
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const AUTOSTART_ARGS: &str = "--autostart --fast-init";

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

/// `DOMAIN\user` of the signed-in account, if the environment provides it.
fn current_user() -> Option<String> {
    let user = std::env::var("USERNAME").ok().filter(|u| !u.is_empty())?;
    match std::env::var("USERDOMAIN").ok().filter(|d| !d.is_empty()) {
        Some(domain) => Some(format!("{}\\{}", domain, user)),
        None => Some(user),
    }
}

/// Task Scheduler XML for the sign-in task.
pub fn task_xml(exe: &str, user: Option<&str>) -> String {
    let user_el = |indent: &str| {
        user.map(|u| format!("{}<UserId>{}</UserId>\n", indent, xml_escape(u)))
            .unwrap_or_default()
    };
    format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Starts NiyanTraK in the tray at sign-in and re-applies the saved power and fan settings.</Description>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
{trigger_user}    </LogonTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
{principal_user}      <LogonType>InteractiveToken</LogonType>
      <RunLevel>HighestAvailable</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>false</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings>
      <StopOnIdleEnd>false</StopOnIdleEnd>
      <RestartOnIdle>false</RestartOnIdle>
    </IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>5</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>"{exe}"</Command>
      <Arguments>{args}</Arguments>
    </Exec>
  </Actions>
</Task>
"#,
        trigger_user = user_el("      "),
        principal_user = user_el("      "),
        exe = xml_escape(exe),
        args = AUTOSTART_ARGS,
    )
}

/// True when an exported task definition already has the laptop-safe settings and points
/// at this executable. `schtasks /query /xml` leaves out settings that are at their
/// defaults, so the old task simply lacks these elements.
pub fn task_is_current(exported_xml: &str, exe: &str) -> bool {
    let has = |needle: &str| exported_xml.contains(needle);
    has("<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>")
        && has("<StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>")
        && has("<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>")
        && exported_xml.to_lowercase().contains(&xml_escape(exe).to_lowercase())
}

fn schtasks(args: &[&str]) -> std::io::Result<std::process::Output> {
    let mut cmd = std::process::Command::new("schtasks");
    cmd.args(args);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd.output()
}

fn exe_path() -> Result<String, String> {
    let exe = std::env::current_exe().map_err(|e| format!("Failed to get current executable path: {}", e))?;
    exe.to_str().map(str::to_string).ok_or_else(|| "Invalid path encoding".to_string())
}

/// Exported XML of the registered task, or None when it doesn't exist.
fn exported_task() -> Option<String> {
    let out = schtasks(&["/query", "/tn", TASK_NAME, "/xml"]).ok()?;
    if !out.status.success() {
        return None;
    }
    let bytes = &out.stdout;
    // schtasks writes the console code page when piped, but tolerate UTF-16 too.
    if bytes.len() >= 2 && bytes[0] == 0xFF && bytes[1] == 0xFE {
        let wide: Vec<u16> = bytes[2..].chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        Some(String::from_utf16_lossy(&wide))
    } else {
        Some(String::from_utf8_lossy(bytes).into_owned())
    }
}

pub fn is_registered() -> bool {
    exported_task().is_some()
}

/// Registered *and* using the current settings and executable path.
pub fn is_current() -> bool {
    match (exported_task(), exe_path()) {
        (Some(xml), Ok(exe)) => task_is_current(&xml, &exe),
        _ => false,
    }
}

pub fn enable() -> Result<(), String> {
    let exe = exe_path()?;
    let xml = task_xml(&exe, current_user().as_deref());

    // schtasks reads task XML reliably as UTF-16 LE with a BOM.
    let mut encoded: Vec<u8> = vec![0xFF, 0xFE];
    for unit in xml.encode_utf16() {
        encoded.extend_from_slice(&unit.to_le_bytes());
    }
    let xml_path = std::env::temp_dir().join(format!("niyantrak_autostart_{}.xml", std::process::id()));
    std::fs::write(&xml_path, &encoded).map_err(|e| format!("Failed to write task definition: {}", e))?;

    let xml_arg = xml_path.to_string_lossy().to_string();
    let result = schtasks(&["/create", "/tn", TASK_NAME, "/xml", &xml_arg, "/f"]);
    let _ = std::fs::remove_file(&xml_path);

    let out = result.map_err(|e| format!("Failed to execute schtasks command: {}", e))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if err.is_empty() {
            "schtasks command exited with error status".to_string()
        } else {
            format!("schtasks: {}", err)
        });
    }
    Ok(())
}

pub fn disable() {
    let _ = schtasks(&["/delete", "/tn", TASK_NAME, "/f"]);
}

#[cfg(test)]
mod tests {
    use super::*;

    const EXE: &str = r"C:\Users\me\AppData\Local\NiyanTraK\niyantrak.exe";

    #[test]
    fn xml_turns_off_laptop_hostile_defaults() {
        let xml = task_xml(EXE, Some(r"PC\me"));
        assert!(xml.contains("<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>"));
        assert!(xml.contains("<StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>"));
        assert!(xml.contains("<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>"));
        assert!(xml.contains("<RunLevel>HighestAvailable</RunLevel>"));
        assert!(xml.contains("<Priority>5</Priority>"));
        assert_eq!(xml.matches(r"<UserId>PC\me</UserId>").count(), 2);
        assert!(xml.contains(&format!("<Command>\"{}\"</Command>", EXE)));
    }

    #[test]
    fn xml_escapes_special_characters_and_omits_unknown_user() {
        let xml = task_xml(r"C:\Apps & Tools\niyantrak.exe", None);
        assert!(xml.contains(r"C:\Apps &amp; Tools\niyantrak.exe"));
        assert!(!xml.contains("<UserId>"));
    }

    #[test]
    fn generated_task_counts_as_current() {
        assert!(task_is_current(&task_xml(EXE, None), EXE));
    }

    #[test]
    fn old_schtasks_default_task_is_not_current() {
        // Shape of the task the previous version registered (defaults are omitted).
        let old = format!(
            "<Task><Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy></Settings>\
             <Actions><Exec><Command>\"{}\"</Command><Arguments>--autostart --fast-init</Arguments></Exec></Actions></Task>",
            EXE
        );
        assert!(!task_is_current(&old, EXE));
    }

    #[test]
    fn moved_install_is_not_current() {
        assert!(!task_is_current(&task_xml(r"D:\Old\niyantrak.exe", None), EXE));
    }
}
