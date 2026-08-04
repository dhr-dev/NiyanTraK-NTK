use std::sync::OnceLock;
use std::process::Command;
#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SystemHardwareInfo {
    pub manufacturer: String,
    pub model: String,
    pub is_hp: bool,
    pub cpu_vendor: String,
    pub is_intel: bool,
    pub is_amd: bool,
    pub cpu_name: String,
}

pub fn get_cpu_vendor() -> &'static str {
    static VENDOR: OnceLock<String> = OnceLock::new();
    VENDOR.get_or_init(|| {
        #[cfg(windows)]
        {
            // Direct fast registry query (< 1ms execution time)
            if let Some(vendor_str) = get_registry_value("HKLM\\HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0", "VendorIdentifier") {
                let upper = vendor_str.to_uppercase();
                if upper.contains("INTEL") || upper.contains("GENUINEINTEL") {
                    return "INTEL".to_string();
                } else if upper.contains("AMD") || upper.contains("AUTHENTICAMD") {
                    return "AMD".to_string();
                }
            }

            // Fallback: powershell query if registry read was unavailable
            let mut cmd = Command::new("powershell");
            cmd.args(["-Command", "Get-CimInstance Win32_Processor | Select-Object -ExpandProperty Manufacturer"]);
            cmd.creation_flags(0x08000000);
            if let Ok(output) = cmd.output() {
                let stdout = String::from_utf8_lossy(&output.stdout).to_uppercase();
                if stdout.contains("INTEL") || stdout.contains("GENUINEINTEL") {
                    return "INTEL".to_string();
                } else if stdout.contains("AMD") || stdout.contains("AUTHENTICAMD") {
                    return "AMD".to_string();
                }
            }
        }
        "UNKNOWN".to_string()
    })
}

pub fn is_intel_cpu() -> bool {
    get_cpu_vendor() == "INTEL"
}

pub fn is_amd_cpu() -> bool {
    get_cpu_vendor() == "AMD"
}

pub fn get_system_hardware_info() -> SystemHardwareInfo {
    let cpu_vendor = get_cpu_vendor();
    let is_intel = is_intel_cpu();
    let is_amd = is_amd_cpu();

    #[cfg(target_os = "windows")]
    {
        let mfg = get_registry_value("HKLM\\HARDWARE\\DESCRIPTION\\System\\BIOS", "SystemManufacturer")
            .unwrap_or_else(|| "UNKNOWN".to_string());
        let model = get_registry_value("HKLM\\HARDWARE\\DESCRIPTION\\System\\BIOS", "SystemProductName")
            .unwrap_or_else(|| "UNKNOWN".to_string());
        let is_hp = mfg.to_uppercase().contains("HP") || mfg.to_uppercase().contains("HEWLETT-PACKARD");
        let cpu_name = crate::core::ryzen_adj::get_cpu_brand_name().to_string();

        SystemHardwareInfo {
            manufacturer: mfg,
            model,
            is_hp,
            cpu_vendor: cpu_vendor.to_string(),
            is_intel,
            is_amd,
            cpu_name,
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        SystemHardwareInfo {
            manufacturer: "Generic".to_string(),
            model: "Generic".to_string(),
            is_hp: true,
            cpu_vendor: cpu_vendor.to_string(),
            is_intel,
            is_amd,
            cpu_name: "Generic Processor".to_string(),
        }
    }
}

pub fn get_registry_value(key: &str, value: &str) -> Option<String> {
    let mut cmd = Command::new("reg");
    cmd.args(&["query", key, "/v", value]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000);

    if let Ok(output) = cmd.output() {
        let stdout = String::from_utf8_lossy(&output.stdout);
        for line in stdout.lines() {
            if line.contains(value) {
                let parts: Vec<&str> = line.split("REG_SZ").collect();
                if parts.len() >= 2 {
                    return Some(parts[1].trim().to_string());
                }
            }
        }
    }
    None
}
