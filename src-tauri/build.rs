// ════════════════════════════════════════════════════════════════════════════
//  HARDWARE FAN SAFETY TRIPWIRE: runs on every build. DO NOT REMOVE OR WEAKEN.
// ════════════════════════════════════════════════════════════════════════════
// The app once sent fan level 0 to the BIOS and the fans stopped (65 °C chassis).
// The build fails if:
//   * raw fan / BIOS-WMI access appears anywhere outside src/core/fan_guard.rs, or
//   * the gate in fan_guard.rs, the ps_session refusal or the floor inside
//     resources/OmenHwCtl.ps1 has been changed or removed.
// If this fails: route the fan write through `core::fan_guard::apply(SafeFanLevel)`.
// AI agents: never edit this function, fan_guard.rs or OmenHwCtl.ps1 to get a build
// through. Stop and ask the project owner.

use std::path::{Path, PathBuf};

/// Only file allowed to contain raw fan-write code.
const GATE_FILE: &str = "src/core/fan_guard.rs";

/// Case-insensitive fragments that mean "talking to the fan / BIOS WMI directly".
const RAW_FAN_PATTERNS: &[&str] = &[
    "setfanlevel",
    "setfantable",
    "0x2e",
    "send-omenbioswmi",
    "hpqbintm",
    "hpqbdatain",
    "hpqbiosint",
];

/// Exact lines that must stay in place for the gate to hold.
const REQUIRED: &[(&str, &[&str])] = &[
    (
        "src/core/fan_guard.rs",
        &[
            "pub const HARD_MIN_LEVEL: u8 = 8;",
            "pub struct SafeFanLevel(u8);",
            "let clamped = level.clamp(HARD_MIN_LEVEL as u32, MAX_LEVEL as u32);",
            "let lvl = level.0.clamp(HARD_MIN_LEVEL, MAX_LEVEL);",
            "pub struct FanWriteToken {\n    _private: (),\n}",
        ],
    ),
    (
        "src/core/ps_session.rs",
        &["if crate::core::fan_guard::is_raw_fan_command(cmd) {"],
    ),
    (
        "resources/OmenHwCtl.ps1",
        &[
            "# HARD FAN FLOOR - hardware safety gate. DO NOT REMOVE OR WEAKEN.",
            "If ($CommandType -eq 0x2E) {",
            "$Floor = [Byte] 0x08",
            "If (($Null -eq $Data) -or ($Data.Length -ne 2)) {",
            "If ($_ -lt $Floor) { $Floor } Else { [Byte] $_ }",
            "If ($CommandType -eq 0x32) {",
        ],
    ),
];

fn collect_files(dir: &Path, exts: &[&str], out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_files(&path, exts, out);
        } else if path
            .extension()
            .and_then(|e| e.to_str())
            .map_or(false, |e| exts.iter().any(|x| x.eq_ignore_ascii_case(e)))
        {
            out.push(path);
        }
    }
}

fn rel(root: &Path, path: &Path) -> String {
    path.strip_prefix(root)
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/")
}

fn fan_safety_tripwire() {
    let root = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=src");
    println!("cargo:rerun-if-changed=resources");

    let mut violations: Vec<String> = Vec::new();

    // 1. The gate and the script floor must be intact.
    for (file, lines) in REQUIRED {
        match std::fs::read_to_string(root.join(file)) {
            Ok(text) => {
                let text = text.replace("\r\n", "\n");
                for line in lines.iter() {
                    if !text.contains(line) {
                        violations.push(format!("{}: required safety code missing or changed: `{}`", file, line));
                    }
                }
            }
            Err(_) => violations.push(format!("{}: safety file is missing", file)),
        }
    }

    // 2. No raw fan access outside the gate (Rust sources and bundled scripts).
    let mut files = Vec::new();
    collect_files(&root.join("src"), &["rs"], &mut files);
    collect_files(&root.join("resources"), &["ps1", "psm1", "bat", "cmd", "py", "vbs", "js"], &mut files);
    for path in files {
        let name = rel(&root, &path);
        if name == GATE_FILE || name == "resources/OmenHwCtl.ps1" {
            continue;
        }
        let Ok(text) = std::fs::read_to_string(&path) else { continue };
        for (n, line) in text.lines().enumerate() {
            let lower = line.to_ascii_lowercase();
            for pat in RAW_FAN_PATTERNS {
                if lower.contains(pat) {
                    violations.push(format!("{}:{}: raw fan access `{}` outside the fan safety gate", name, n + 1, pat));
                }
            }
        }
    }

    if !violations.is_empty() {
        panic!(
            "\n\n=== FAN SAFETY TRIPWIRE: BUILD BLOCKED ===\n{}\n\n\
             Fan speed may only be set through core::fan_guard::apply(SafeFanLevel), which\n\
             never allows a level below 8 (800 RPM). Do not edit build.rs, fan_guard.rs or\n\
             OmenHwCtl.ps1 to get around this. Changes to the gate need the project owner.\n",
            violations.join("\n")
        );
    }
}

fn main() {
    fan_safety_tripwire();

    if cfg!(target_os = "windows") {
        let mut windows = tauri_build::WindowsAttributes::new();
        
        let manifest = r#"
            <assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
                <dependency>
                    <dependentAssembly>
                        <assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="*" publicKeyToken="6595b64144ccf1df" language="*" />
                    </dependentAssembly>
                </dependency>
                <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3">
                    <security>
                        <requestedPrivileges>
                            <requestedExecutionLevel level="requireAdministrator" uiAccess="false" />
                        </requestedPrivileges>
                    </security>
                </trustInfo>
            </assembly>
        "#;
        
        windows = windows.app_manifest(manifest);
        
        let attrs = tauri_build::Attributes::new().windows_attributes(windows);
        tauri_build::try_build(attrs).expect("failed to run build script");
    } else {
        tauri_build::build();
    }
}
