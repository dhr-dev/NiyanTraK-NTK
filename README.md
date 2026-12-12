# NiyanTraK (NTK) (Only Ryzen CPU support for now)

> [!WARNING]
> **SAFETY & LIABILITY DISCLAIMER:** NiyanTraK uses the signed PawnIO RyzenSMU module for AMD CPU access. Install the official signed PawnIO driver separately; unsupported CPUs or unavailable telemetry keep dependent features disabled. Use hardware controls responsibly; the developer is not responsible for hardware damage or data loss.

NiyanTraK is an open-source Windows hardware utility for HP Victus, Omen, and Pavilion Gaming laptops. Manual HP fan control, AMD CPU telemetry, and supported Ryzen power tuning use separate hardware backends.

> [!NOTE]
> **SECURITY NOTICE:** The legacy WinRing0/InpOut driver has been removed. AMD CPU access now uses the signed PawnIO RyzenSMU module; install the official signed PawnIO driver separately from https://pawnio.eu. NiyanTraK does not install a kernel driver automatically. CPU features remain unavailable when PawnIO, a supported CPU family, or valid telemetry is missing. Do not restore or whitelist WinRing0.


> [!IMPORTANT]
> **ADMINISTRATOR ELEVATION REQUIRED:** NiyanTraK requires Administrator permissions for HP Embedded Controller fan-control operations through `OmenHwCtl.ps1`. CPU power tuning requires the official signed PawnIO driver.

---

## Preview & Screenshots

<div align="center">
  <img src="docs/screenshots/dashboard.png" alt="NiyanTraK Dashboard" width="48%"/>
  <img src="docs/screenshots/fancurve.png" alt="NiyanTraK Fan Curve" width="48%"/>
</div>

---

## Project Status: Beta Rollout
NiyanTraK is currently in an active **Beta** stage. While it has been extensively tested, low-level hardware communication can behave differently across BIOS revisions. Please monitor your system telemetry when applying custom settings.

### Tested & Verified Hardware
The utility has been successfully tested on the following laptop models:
- **HP Victus 15 / 16** (AMD Ryzen 5 5600H)
- **HP Pavilion Gaming** (AMD Ryzen 5 5600H)
- **HP Victus 15 / 16** (AMD Ryzen 5 8645HS)

*The listed models were tested with earlier hardware-backend versions. The PawnIO replacement still requires fresh validation on each model/BIOS combination before it can be considered verified.*

---

## Telemetry & Debug Logs

Application diagnostic logs and exported reports are saved in your user profile's standard documents folder:

* **Log Export Directory:** `%USERPROFILE%\Documents\NTK\` (`C:\Users\<YourUsername>\Documents\NTK\`)

### Log Types Generated
- **Manual Diagnostics:** Created when clicking "Export Logs" on the Fan Curve screen.
  - File: `debug_logs_[timestamp].txt`
- **Scheduled Auto-Export:** Created automatically if auto-export is enabled in settings.
  - File: `Scheduled/scheduled_logs_[timestamp].txt`
- **Shutdown Logs:** Written automatically upon system shutdown/app close to record runtime boundaries.
  - File: `shutdown_debug_logs_[timestamp].txt`


---

## Key Features

- **Manual Fan Control**: Set HP fan levels through the supported OmenHwCtl Embedded Controller interface.
- **CPU Power Tuning & Telemetry**: Uses the signed PawnIO RyzenSMU module; supported AMD families are detected at runtime and writes are checked against live PM-table readback.
- **Smart Auto Fan Curves & Stress Testing**: Enabled only when PawnIO provides valid live CPU temperature telemetry; stress tests stop automatically if telemetry is lost or thermal limits are reached.
- **Persistent PowerShell Daemon**: Low-latency Embedded Controller writes bypass startup overheads (<20ms delay).
- **First-Boot Verification**: Automatic Windows Registry queries check BIOS compatibility.

---

## Getting Started

### Prerequisites

To compile NiyanTraK from source, make sure you have the following installed:
1. **Node.js** (v18+)
2. **Rust & Cargo** (v1.75+)
3. **C++ Build Tools** (via Visual Studio Installer)

### Installation & Build

1. Clone the repository:
   ```bash
   git clone https://github.com/dhr-dev/niyantrak.git
   cd niyantrak
   ```

2. Install frontend dependencies:
   ```bash
   npm install
   ```

3. Stage the signed RyzenSMU module and its pinned upstream release:
   ```powershell
   powershell -ExecutionPolicy Bypass -File ./scripts/fetch-pawnio-module.ps1
   ```
   Install the official signed PawnIO driver separately from https://pawnio.eu if you want CPU telemetry and tuning.

4. Run in Development Mode:
   To simplify setup and handle the required Administrator elevation automatically, we provide a bootstrap script:
   ```bash
   npm run dev-up
   ```
   *This executes `dev-up.ps1` under the hood, which will prompt a Windows User Account Control (UAC) dialog for elevation and launch the elevated development server.*

5. Build Production Bundle Installer:
   ```bash
   powershell -ExecutionPolicy Bypass -File ./scripts/fetch-pawnio-module.ps1
   npm run tauri build
   ```
   The compiled `.msi` and `.exe` installers will be generated under `src-tauri/target/release/bundle/`.

---

## License

This project is licensed under the [GPL-3.0 License](LICENSE) - see the LICENSE file for details.

---

## Credits & Acknowledgements

NiyanTraK relies on and is inspired by the following open-source hardware projects:

- **[PawnIO](https://pawnio.eu/)** and **[PawnIO.Modules](https://github.com/namazso/PawnIO.Modules)**: Signed Windows hardware-access driver and official RyzenSMU module used for AMD SMU communication.
- **[RyzenAdj](https://github.com/FlyGoat/RyzenAdj)**: Reference for AMD power-limit commands and PM-table telemetry offsets; its WinRing0-based Windows access layer is not used.
- **[OmenHwCtl](https://github.com/GeographicCone/OmenHwCtl)** (`https://github.com/GeographicCone/OmenHwCtl`): Developed by GeographicCone and contributors. It provides the underlying HP BIOS WMI Embedded Controller commands (`OmenHwCtl.ps1`) for fan control operations.
- **[fanControl](https://github.com/Giacomix02/fanControl)** (`https://github.com/Giacomix02/fanControl`): Developed by Giacomix02. This project served as the initial reference and introduced us to utilizing OmenHwCtl Embedded Controller command mappings.

Many thanks to the developers of these projects for their contribution to the PC hardware customization community!
