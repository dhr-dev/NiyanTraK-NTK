# Hardware backend security status

## Removed legacy backend

The previous bundled RyzenAdj Windows distribution relied on WinRing0 and InpOut-related components. WinRing0 is affected by CVE-2020-14979 and is detected by Microsoft Defender as a vulnerable driver. NiyanTraK no longer bundles or launches those components.

Do not restore WinRing0, create antivirus exclusions, disable Memory Integrity, or ask users to weaken Windows security controls.

## PawnIO replacement

CPU access now uses the official signed PawnIO driver and the signed RyzenSMU.bin module from PawnIO.Modules release 0.2.12. The module is staged during Windows CI from the pinned upstream release archive; the archive SHA-256 is verified before extraction. The matching Pawn source file and LGPL-2.1 license are included alongside the binary.

NiyanTraK does not install the PawnIO kernel driver automatically. Users must install the official signed edition from https://pawnio.eu and consent to its driver installation separately. The unsigned unrestricted edition is not supported.

The Rust backend communicates through PawnIO's module IOCTL interface, serializes access using the shared Global Access_PCI mutex, reads the AMD PM table, and uses CPU-family-specific MP1/PSMU mailbox addresses for supported RyzenAdj power-limit commands. The PawnIO module remains loaded for the application lifetime rather than reloading on every telemetry poll.

## Runtime safety

- CPU power tuning is exposed only for recognized CPU code names and reports success only after PM-table readback confirms the adjustable limits. On Hawk Point, STAPM may be firmware-controlled; Fast PPT, Slow PPT, and Tctl are verified independently, and the fixed STAPM ceiling is reported rather than treated as a failed write.
- CPU telemetry is rejected when the PM-table version is unknown or required sensor values are invalid.
- Smart Auto is enabled only when live CPU temperature telemetry is available. If telemetry is lost while Smart Auto is running, Smart Auto stops and the fan controller requests maximum fan speed as a fail-safe.
- Stress testing requires valid CPU temperature telemetry, stops at its thermal thresholds, and stops immediately if telemetry is lost.
- Manual HP fan control remains independent through OmenHwCtl.

## Validation still required

CI can validate compilation, unit tests, resource staging, and installer packaging. It cannot validate the PawnIO driver on a real HP laptop or prove every firmware's mailbox behavior. Do not treat this replacement as production-validated until the packaged application is tested on supported Ryzen hardware with PawnIO installed and telemetry and applied limits independently checked.
