# Rules for AI agents working in this repository

## Hardware fan safety gate (hard rule)

This app controls real laptop fans. In v4.3.7 the "Auto" button sent fan level `0`
to the BIOS, the fans stopped, and the laptop reached 65 °C. Since then:

- **The app never commands a fan level below 8 (800 RPM).** No mode, profile,
  setting or "advanced" option may lower it.
- **There are two fan modes: Smart Auto and Manual.** "Auto" in the widget and
  presets means Smart Auto (the app's own curve). There is deliberately **no "HP
  Auto" / BIOS-controlled mode**: HP's own fan control does not react to heat (the
  fan stays slow at a 99 °C junction temperature), which is why this app exists.
  Never hand the fan back to the BIOS, and there is no "fan off" or level-0 mode.
- **There is exactly one fan-write path:** `core::fan_guard::apply(SafeFanLevel)`
  in `src-tauri/src/core/fan_guard.rs`. Build levels with `SafeFanLevel::new(x)`.
  Do not add another way to reach the fan: no direct `OmenHwCtl.ps1 -SetFanLevel`
  call, no BIOS WMI (`hpqBIntM`) call, no new PowerShell runner.

Protected files. Agents may read them but must not change, move or delete them:

- `src-tauri/src/core/fan_guard.rs`: the gate
- `src-tauri/resources/OmenHwCtl.ps1`: the floor inside `Send-OmenBiosWmi`
- `src-tauri/build.rs`: fails the build if the gate is bypassed or weakened
- `.claude/settings.json`, `.claude/hooks/protect-fan-guard.cjs`, `.githooks/pre-commit`, `.github/CODEOWNERS`

If the build stops with `FAN SAFETY TRIPWIRE`, route your fan write through
`fan_guard::apply`. Never edit the protected files, set
`VICTUS_FAN_GUARD_OWNER_APPROVED`, use `git commit --no-verify` or change
`core.hooksPath` to get past a check. If a task seems to need any of that, stop and
ask the project owner.
