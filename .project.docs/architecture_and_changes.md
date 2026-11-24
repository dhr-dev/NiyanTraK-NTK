# NiyanTraK System Architecture Documentation

Welcome to the **NiyanTraK** architecture documentation. This document outlines the system components, data flows, and design decisions of the hardware control suite.

---

## 1. System Architecture Overview

NiyanTraK is a hybrid desktop application designed to control hardware settings (specifically fan speeds and power limits) on HP Victus series laptops. It is built using the following technologies:
- **Frontend**: Angular 20 (Standalone Component structure)
- **Desktop Runtime**: Tauri v2
- **Backend / System Interface**: Rust (with a safe execution layer interfacing with PowerShell scripts and low-level system binaries)

```mermaid
graph TD
    A[Angular 20 Frontend] <-->|Tauri IPC Invoke| B[Tauri Rust Core]
    B -->|Safe Command Execution| C[Powershell Core Script]
    C -->|HP WMI Commands| D[Victus Hardware Fan/Power Control]
    B -->|Direct File-Descriptor Spawning| E[RyzenAdj.exe]
    E -->|WinRing0x64.sys Driver| F[AMD MSR / PCI Config Registers]
```

---

## 2. Key Subsystems & Mechanisms

### 2.1 Fan Control Mode
- **Powershell Script Path**: `C:\Program Files\fanControl\omen-hub-but-better\OmenHwCtl.ps1`
- **Execution Argument**: `-SetFanLevel`
- **Format**: `left_fan:right_fan` (e.g. `30:30` represents both fans set to level 30).
- **Manual Control Switch**: A toggle control enables manual override of the fan cycle.
  - **Manual Off**: Disables input sliders and sends `0:0` (System Auto / Fan Off) to reset native thermal curves.
  - **Manual On**: Enables custom range slider to apply exact duty cycle inputs between levels `19` and `39`.
- **Level & RPM Calibration**:
  - **Minimum Bounds**: Level `8` maps to `800 RPM` (leftmost position, zero-padded as `08:08` inside manual control command arguments).
  - **Maximum Bounds**: Level `39` maps to `5700 RPM` (maximum physical duty cycle).
  - **Range Calibrations**:
    - **Idle State (Level 8)**: Returns exactly `800 RPM` (formatted as `08:08`).
    - **Intermediate Step (Level 9)**: Returns `1200 RPM`.
    - **Lower Range (Levels 10 to 19)**: Starts at `1600 RPM` and increments linearly by `100 RPM` per step up to Level `19` (`2500 RPM`). Formula: `RPM = 1600 + (level - 10) * 100`.
    - **Transition Jump 1 (Level 19 to 20)**: Jumps from `2500 RPM` (level 19) to `3200 RPM` (level 20), representing a sudden `700 RPM` jump.
    - **Middle Range (Levels 20 to 29)**: Starts at `3200 RPM` and increments linearly by `100 RPM` per step up to Level `28` (`4000 RPM`). Level `29` maps to `4200 RPM`. Formula: `RPM = 3200 + (level - 20) * 100`.
    - **Transition Jump 2 (Level 29 to 30)**: Jumps from `4200 RPM` (level 29) to `4800 RPM` (level 30), representing a sudden `600 RPM` jump.
    - **Upper Range (Levels 30 to 39)**: Starts at `4800 RPM` and increments linearly by `100 RPM` per step up to Level `39` (`5700 RPM`). Formula: `RPM = 4800 + (level - 30) * 100`.
- **System Profile Mappings (Tauri Backend)**:
  - `silent` / `battery` => level `19:19` (`2500 RPM`)
  - `balanced` / `bed` / `medium` / `laptop` / `table` => level `30:30` (`4800 RPM`)
  - `high` / `turbo` / `performance` => level `34:34` (`5200 RPM`)
  - `max` / `extreme` => level `39:39` (`5700 RPM`)

### 2.2 System Profiles
Profiles are predefined system configurations designed for specific power and acoustic profiles:
- **battery**: 12W power limit, Silent fan speed (`19:19`).
- **laptop**: 25W power limit, Balanced fan speed (`30:30`).
- **table**: 35W power limit, Medium fan speed (`30:30`).
- **performance**: 45W power limit, High fan speed (`34:34` / turbo).
- **extreme**: 55W power limit, Max fan speed (`34:34` / turbo).

---

## 3. RyzenAdj CPU Control Subsystem

- **Execution Binary**: `src-tauri/resources/ryzenadj-win64/ryzenadj.exe` (with `./bin/ryzenadj.exe` and system PATH as fallbacks).
- **Execution Mode**: Non-blocking `async fn` commands executed on Tauri’s Tokio worker thread pool to prevent blocking the UI event loop.
- **Privileged Access Handling**: Since RyzenAdj modifies low-level hardware control tables, it requires elevated Administrator/root permissions. If lacking privileges, the backend command catches execution and permission failures (`os_access` errors) gracefully and passes structured error packets back to the frontend instead of causing a panic or application crash.
- **CPU Architecture Vendor Detection & Intel Restriction**:
  - Implemented decoupled system hardware detection module `src-tauri/src/core/system_info.rs` following Single Responsibility Principle.
  - Queries processor vendor via WMI (`Win32_Processor`) to detect `GenuineIntel` vs `AuthenticAMD`.
  - On Intel processors, RyzenAdj hardware calls are safely restricted at the backend `run_ryzenadj` guard to prevent unnecessary Ring0 driver attempts and invalid status error messages.
  - Frontend components receive structured vendor metadata via `SystemInfoService` (`src/app/system-info.service.ts`) and gracefully disable RyzenAdj power limit controls while displaying a clear notice.
- **HP WMI Hardware Fan Protection**:
  - Checks BIOS system manufacturer metadata (`HKLM\HARDWARE\DESCRIPTION\System\BIOS`).
  - On non-HP systems, Fan Control UI displays an informational notice (*"HP WMI hardware interface not detected"*) and disables Omen WMI fan commands to avoid spawning unnecessary PowerShell calls.
- **Real-Time Polling**: The frontend triggers a background scheduler to poll CPU diagnostics (`get_cpu_status`) every 2 seconds, parsing human-readable table outputs dynamically into active values (`STAPM Limit`, `Fast PPT Limit`, `Slow PPT Limit`, `Temp Throttle Limit`).
- **Telemetry Expansion**:
  - **Sustained & Burst Power (PPT)**: Merges Fast PPT and Slow PPT wattage telemetry. Displays real-time consumption values alongside target limits, and reads out active Slow Time constant values (Slow Time cooling constants).
  - **Sustained Power (STAPM)**: Renders live sustained power usage alongside configured BIOS limits and STAPM Time constant cooling boundaries.
  - **Sensors & Thermals**: Monitors and plots CPU Core Temperature (`THM VALUE CORE`), APU Skin Temperature (`STT VALUE APU`), and dGPU Skin Temperature (`STT VALUE dGPU`) with dynamic brand badging (`NVIDIA` or `RADEON`) and safe threshold boundaries, together with their safety throttle limits.
  - **Hardware Branding & Telemetry Integration**: CPU brand models and discrete GPU brands are fetched from low-level commands, cleaned up dynamically in the Tauri Rust backend, and exposed via IPC to the frontend.
  - **Peak Tracking**: Tracks actual real-time peak values of active wattage consumption and core temperatures dynamically inside Angular.
- **Dynamic Safety Temperature Targets**:
  - Enables user-customizable thermal throttling boundaries ranging from `50°C` to `95°C` setting via the `--tctl-temp` argument.
  - **Core Throttling Telemetry Robustness**: Recognizes both `thm limit core` and modern Hawk Point `Tctl Limit` bios table keys dynamically during parsing. Prevents slider override feedback loops by:
    1. Transitioning the UI dynamically to `'custom'` mode as soon as the user drags the linear sliders.
    2. Suspending hardware polling overwrites on `cpuTempLimit` while the user is actively customizing parameters (`cpuMode === 'custom'`).
    3. Discarding invalid parsed target temperatures below the minimum safety threshold (`50°C`).
- **Standard Presets**:
  - `Silent` $\rightarrow$ 15W TDP / 70°C throttle
  - `Bed Mode` $\rightarrow$ 35W TDP / 80°C throttle
  - `Performance` $\rightarrow$ 55W TDP / 90°C throttle
  - `Custom` $\rightarrow$ 8W to 55W customized slider and custom safety thermal limit slider

### 3.3 CPU Stress Test Subsystem
- **Execution Module**: `src-tauri/src/core/stress.rs`
- **Execution Mode**: Spawns multithreaded OS worker threads matching the system's logical core capacity (via `std::thread::available_parallelism()`).
- **Core Workload**: Executes synthetic math loops (`sqrt().sin().cos()`) utilizing both FPU and ALU execution pipelines to guarantee full, 100% CPU thread saturation.
- **Yielding Safety Design**: To prevent kernel scheduling blockages and interface freezes, each thread cooperatively invokes `thread::yield_now()`. This ensures the Tauri main thread and Windows window manager maintain high responsiveness while maximum thermal/wattage load is placed on the hardware registers.
- **Safety Termination**: If active, the stress test is automatically stopped upon the destruction or shutdown of the Tauri frontend application window, preventing background processor drain.

### 3.4 Persistent Custom Profile Presets
- **State Persistence**: Presets are loaded from and saved to a physical JSON file `custom_presets.json` in the workspace root instead of browser `localStorage`.
- **Tauri IPC Endpoints**: Invokes `load_custom_presets` and `save_custom_presets` Tauri commands for secure disk read/write access.
- **Preset Object Layout**:
  ```json
  [
    {
      "name": "custom_1716301234567",
      "powerLimit": 45,
      "fan": "manual",
      "fanLevel": 34,
      "fanLabel": "5200 RPM",
      "label": "Gaming Balanced",
      "isCustom": true,
      "tempLimit": 85
    }
  ]
  ```
- **In-Place Overwrites**: Entering an existing preset label updates its parameters in place rather than appending duplicate profiles.
- **Preset Deletion**: Custom presets can be deleted in-place with isolated click propagation, dynamically calling the Tauri save command to flush the updated presets list, and resetting active modes accordingly.

### 3.5 Dynamic Island Header Toast Center
- **Capsule Shell Layout**: Replaces standard bottom-fixed toasts with a premium, Apple-like "Dynamic Island" morphing capsule in the horizontal center of the Top Bar.
- **Idle State**: Displays the active performance profile (e.g. `⚡ PERFORMANCE` or `⚡ BED MODE`) with a subtle glowing border.
- **Morphing State**: Upon alert emission, spring-expands smoothly using CSS scale and size transitions, rendering success/error icons and alert messages. Reverts automatically back to the idle active profile capsule after 4.5 seconds.

---

## 4. Build System and Styling Configuration
- **Tailwind CSS version**: v4
- **PostCSS integration**: Configured through `postcss.config.json` (and `postcss.config.js`) in the project root utilizing the new `@tailwindcss/postcss` builder plugin package for v4.
- **Global Stylesheet**: `@import url(...)` for Google Fonts comes first, then `@import "tailwindcss"` — order is required by CSS spec.

## 5. UI Architecture — Standalone Component Decomposition

The user interface has been decomposed from a single monolithic file into a decoupled, modular hierarchy consisting of **11 standalone Angular components** nested under `src/app/components/`. 

The parent `AppComponent` remains the central state orchestrator, managing background polling loops, RyzenService integrations, and Tauri IPC command dispatches. Data is passed down to child elements via `@Input()`, and user interactions are piped back up to the orchestrator via `@Output() / EventEmitter` bindings.

### Component Architecture Map

*   **NavRailComponent (`app-nav-rail`)**: Left-anchored sidebar navigation rail docked underneath the horizontal Top Bar, hosting buttons for Quick Control and Stress Test pages.
*   **TopBarComponent (`app-top-bar`)**: Upper-anchored header spanning the entire width horizontally, displaying the custom brand logo in the top-left corner and the dynamic CPU state status pill on the right.
*   **StressBannerComponent (`app-stress-banner`)**: Floating overlay displaying progress bar and remaining duration capsule while stress workloads are running.
*   **MonitorStripComponent (`app-monitor-strip`)**: Real-time telemetry cards displaying unified power columns, peak values with aligned flex spacing, dynamic brand badges, and safety limits.
*   **ProfilesDrawerComponent (`app-profiles-drawer`)**: Permanent horizontal tray hosting preset performance configuration cards (Battery Saver, Bed Mode, Table Mode, Performance, Extreme, + Custom). Custom presets feature a dynamic `🗑️` button allowing in-place deletions with click isolation.
*   **BezelStripsComponent (`app-bezel-strips`)**: Floating bezel tab ribbon nested on the right edge of the screen, allowing users to trigger stress workloads on any view (narrowed to 58px bezel with Profiles ribbon trigger removed).
*   **FanControlComponent (`app-fan-control`)**: Cooling sub-system card hosting the manual fan speed override toggle, linear level slider, dynamic RPM readout, and Apply controls.
*   **CPUPowerPanelComponent (`app-cpu-power-panel`)**: Power limit card hosting active preset mode badge, exact watt custom TDP slider, and Apply controls.
*   **StressPanelComponent (`app-stress-panel`)**: FPU workload configuration view hosting segmented presets for duration and intensity, along with a 16-thread Core Burn simulator grid.
*   **FooterStripComponent (`app-footer-strip`)**: Bottom-anchored credit and version notice.
*   **AboutPanelComponent (`app-about-panel`)**: General application information view, hosting software credits and safety warnings.

### Scoped Style Encapsulation & Host Layouts
1. **Style Isolation**: All CSS rules are encapsulated locally within each child component's `@Component.styles` attribute block using pure, vanilla CSS to maintain 100% design fidelity.
2. **Width Split (50/50 Layout)**: Custom elements `app-fan-control` and `app-cpu-power-panel` are styled with host flex rules (`flex: 1; display: flex; flex-direction: column;`) to preserve perfect visual column sizing.
3. **Margins & Bezel Peeking**: Layout paddings and absolute overlay coordinate maps leverage the standard `59px` right margin to maintain symmetrical alignment alongside the right edge bezel tabs.
4. **Curved Inner Frame Dock**: The main content wrapper `.main-frame-body` features a `border-top: 1px solid #222`, `border-left: 1px solid #222`, and `border-top-left-radius: 14px`. This creates a premium, smooth rounded border intersection where the top bar and left nav-rail meet, blending the outer `#0d0d0d` visual frame into the inner `#111111` active dashboard workspace.
5. **Unified Spacing Symmetry**: To prevent layout asymmetry under different operational modes, all outer margins (left, right, top bounds) and inner stacked row gaps are calibrated to exactly `16px`. This is achieved dynamically by:
   - Setting the scrollable `.viewport` top padding to `16px` (matching its `16px` left and bottom padding).
   - Calibrating the `.monitor-strip` bottom padding to `0px` so that it seamlessly yields to the viewport's top padding, creating a perfect `16px` gap between telemetries and page contents in both scrolled and unscrolled states.
   - Adjusting active `.profiles-drawer` margins to `16px 59px 0 16px` and active `.stress-banner` margins to `16px 59px 0 16px` (with inactive `border: none` to prevent layout outline leaks) to preserve the perfect spacing balance under all states.

### Visual Design Tokens (enforced)
| Token            | Value     | Usage                          |
|------------------|-----------|--------------------------------|
| Window bg        | `#0f0f0f` | `app-shell` background         |
| Topbar / Rail bg | `#0d0d0d` | `topbar`, `nav-rail`, `monitor-strip` |
| Content area bg  | `#111111` | `main-body`                    |
| Card bg          | `#171717` | `.card`, `.fan-card`           |
| Interactive bg   | `#1e1e1e` | Inputs, seg controls           |
| Separator border | `#222222` | All section dividers           |
| Card border      | `#242424` | Card outlines                  |
| Accent blue      | `#3b82f6` | Active states, toggles, sliders|
| Accent green     | `#22c55e` | Bar fill < 70% of limit        |
| Accent amber     | `#f59e0b` | Bar fill 70–90% of limit       |
| Accent red       | `#ef4444` | Bar fill > 90%, stress state   |

---

## 6. Visual Alignment & Standardized Preset Tuning (2026-05-22)

### 6.1 Spacing Alignment in Thermal Telemetry
- Swapped the visual order inside the CPU CORE sensor column of the `MonitorStripComponent` to display the current temperature first and peak temperature second (matching the package power column layout).
- Appended absolute `"Peak"` suffix to the readout element (e.g. `↑ 90°C Peak`).
- Increased `.monitor-peak` CSS layout boundary spacing `margin-left` to `12px` to guarantee a clean, visual gap from the core temperature metrics display.

### 6.2 Modernized Custom Presets Saving Trigger
- Replaced the low-fidelity emoji (`💾`) inside the `ProfilesDrawerComponent` Header with a vector SVG floppy-disk icon.
- Re-styled `.save-preset-btn` into a glowing glassmorphism button using:
  - Transparent theme color fills (`rgba(59, 130, 246, 0.1)`).
  - Responsive borders (`rgba(59, 130, 246, 0.25)`).
  - Subtle interactive click transition scaling down by `3%` (`transform: scale(0.97)`).

### 6.3 Standardized Built-in Presets to 90°C Target
- Standardized all 5 built-in profiles (Battery Saver, Bed Mode, Table Mode, Performance, Extreme) to default to a 90°C target temperature limit.
- Updated both `profiles` initial state declaration and custom presets dynamic loading logic inside `AppComponent` (`app.component.ts`).
- Upgraded the card specs display string inside `ProfilesDrawerComponent` to show target temperatures directly, matching: `{{ p.powerLimit }}W · {{ p.tempLimit }}°C · {{ p.fanLabel }}`.

### 6.4 Horizontal Slide Navigation & Layout Constraining
- Prevented detailed custom profile specifications from wrapping onto separate rows by increasing card width from `140px` to `160px`, and setting `.drawer-card-spec` to standard CSS ellipsis bounds (`white-space: nowrap; text-overflow: ellipsis; overflow: hidden;`).
- Wrapped cards inside a relative `.drawer-cards-wrapper` element equipped with floating absolute Left and Right circular scroll buttons (`scroll-btn`).
- Built micro-interactive mouse triggers that fade the circular slide buttons into view on hover, utilizing smooth, hardware-accelerated transitions and glow-accented borders.
- Bound slide actions directly to native `.scrollBy({ left: +/-240, behavior: 'smooth' })` API triggers.

### 6.5 Inline Custom Preset Saving Form & Alert Elimination (2026-05-22)
- **Prompt Alerts Bypassed**: Fully eliminated browser-based dialog prompts (`prompt()`) for custom profile naming.
- **Header Button Removal**: Removed the old `"Save Current"` button from the Profiles drawer header entirely to declutter the user interface.
- **Card Morphing Form**: Enabled the `+ Custom` drawer card to dynamically morph into a dedicated inline naming form when active (`currentProfile === 'custom'`).
- **Inline Styling & Event Handlers**:
  - Implemented `.custom-form` flex layout, `.custom-preset-input` text field, and `.custom-save-btn` interactive button nested inside the card.
  - Used `@angular/forms` `FormsModule` standalone integration to enable raw dynamic state synchronization.
  - Isolated click events inside the card utilizing propagation locks (`$event.stopPropagation()`) to prevent state interference.
  - Linked submit events to both Enter keypress and Save button clicks, dispatching custom names directly to parent orchestrator methods.
- **High Legibility Contrast Upgrade**: Improved legibility across all components (Profiles drawer, Monitor strip, Fan control, CPU power panel, Synthetic stress panel, and Ryzen diagnostics panel) by replacing low-contrast dark grey text colors (`#555`, `#444`, `#3a3a3a`) with highly readable `#888` grey text and highlighted active specs with soft glowing blue (`#a3cfff`).

### 6.6 Frosted Glass Theme & Telemetry Contrast Adjustments (2026-05-22)
- **`/limit` Telemetry Legibility**: Replaced the extremely dark `#444` font color for limit thresholds (e.g. `/ 90°C`, `/ 37.5°C`) inside `MonitorStripComponent` (`.limit-val`) with a clean, highly legible `#aaa` grey, and scaled its size to `12px` to make target metrics perfectly readable against dark backdrops without overpowering real-time values.
- **System-Wide Typography Scale-Up**: Banished all hard-to-read, ultra-small text labels (`9px` and `10px` sizes) across the dashboard, and scaled them up to highly comfortable readable bounds (`11px`, `11.5px`, and `12px` styles):
  - **Monitor Strip**: Scaled subtitles `.subrow-title` to `11px`, `.monitor-label` to `11.5px`, and limits grid items `.limit-grid-item` to `11px` with a crisp `#999` color.
  - **Profiles Drawer**: Scaled drawer title to `11.5px`, profile card specs `.drawer-card-spec` to `11px`, inline custom input text to `12px`, and card action buttons to `11.5px`.
  - **Fan Control**: Scaled slider edges `.slider-edge` and status description `.readout-sub` to `11.5px`.
  - **Stress Allocator**: Scaled synthetic grid core `.thread-id` labels to `11px` and threat intensity `.thread-pct` indicators to `11.5px`.
  - **Diagnostics Panel**: Scaled diagnostics card subtitles/limits text to `11px` and header descriptions/graph metadata to `12px` with brighter tones.
- **Unified Glassmorphic Dashboard**: Overhauled both core dashboard card controls—**CPU Power limits Panel** and **Fan Control Panel**—into matching state-of-the-art Frosted Glass components:
  - **Neutral Frosted Acrylic Fill**: Translucent neutral-dark backgrounds (`rgba(20, 20, 25, 0.65)`).
  - **Hardware Blur Refraction**: Saturation-boosted hardware backdrop filters (`backdrop-filter: blur(20px) saturate(130%)`).
  - **Specular Highlights**: Specular double-light highlights (outer white `1px solid rgba(255, 255, 255, 0.08)` border + inner top glowing edge inset `box-shadow`).
  - **Typography Enhancements**: Scaled up slider boundaries `.slider-edge` and readout subtext `.readout-sub` to `12.5px` with a highly readable `#bbb` / `#aaa` color scheme. Also scaled active TDP badges `.tdp-mode-badge` to `12.5px` and throttle subtext `.tdp-mode-sub` to `12px` to guarantee maximum clarity and contrast.
  - **Glass apply-btn**: Custom-morphed standard dark buttons into responsive glowing glass buttons with hover brightness shifts, border overlays, and scaling click animations (`transform: scale(0.98)`).

---

## 7. Desktop Widget & System Tray Integration (2026-05-22)

NiyanTraK now features an ultra-compact desktop companion widget and complete native operating system integration with the Windows system tray.

### 7.1 Compact Floating Telemetry Widget (`app-widget`)
- **Visual Design**: The desktop widget is an ultra-slim, frameless window with rich glassy transparency (`backdrop-filter: blur(20px)`), an subtle outer border, and precise row elements.
- **Draggable Drag Region**: A custom header strip (`32px` high) serves as a drag region (`data-tauri-drag-region`), allowing easy dragging and placement anywhere on the desktop.
- **Always-on-Top Toggle**: A premium toggle allows pinning the widget (`setAlwaysOnTop(true)`) to stay visible above all full-screen applications, or unpinning it to float normally.
- **Dynamic Size Adjuster**: 
  - To minimize the desktop footprint, users can toggle individual rows (Temperature Gauges, TDP Control, Fan control, Pinned Profiles) from the Settings screen.
  - Toggling these rows automatically calculates the exact new widget height and dynamically scales the window size using Tauri's `@tauri-apps/api/dpi` `LogicalSize` APIs.
  - This ensures that there is zero empty space and the window occupies only the pixels it needs.

### 7.2 System Tray Menu & Window Event Hooks
- **Tray Icon**: The app creates a native system tray icon utilizing Tauri's `TrayIconBuilder`.
- **System Tray Menu**: Right-clicking the tray icon presents a context menu:
  - **Show App**: Restores, unminimizes, and focuses the main NiyanTraK window.
  - **Toggle Widget**: Opens the desktop widget if closed, or shuts it down if active.
  - **Quit**: Exits the process.
- **Left-Click Action**: Single left-clicking the tray icon toggles the visibility of the main window (hiding it if visible, restoring it if hidden).
- **Minimize to Tray Event Hook**: 
  - Inside Rust, a custom hook listens for `tauri::WindowEvent::Resized` events.
  - If a resize event corresponds to the window being minimized (`is_minimized() == true`), and the **"Minimize to System Tray"** setting is active, the app intercepts the event and invokes `window.hide()` to keep the app running in the background.

### 7.3 Standalone Widget Launch Mode
- **CLI Startup Flag (`--widget`)**: The Tauri application supports launching only the companion widget without the main dashboard.
- **Execution Workflow**:
  - The Rust backend parses startup arguments. If `--widget` is detected, it skips showing the main `"main"` window and immediately constructs and displays *only* the `"widget"` frameless overlay.
  - Clicking the **"Show App"** tray option or double-clicking the tray icon at any point seamlessly loads the main dashboard layout.

---

## 8. Bug Fixes (2026-05-22)

### 8.1 Companion Widget Development Mode URL Resolution
- **Issue**: In development mode (where the local dev server operates dynamically on `http://localhost:1420/`), relative resolution using the static build target path `'index.html?window=widget'` failed to route correctly or load, preventing the companion widget from spawning or working properly under `npm run tauri dev`.
- **Resolution**: Implemented dynamic dev-mode detection using `window.location.port !== ''` inside both `SettingsPanelComponent` (`settings-panel.component.ts`) and `NavRailComponent` (`nav-rail.component.ts`). When a development environment is detected, the URL is correctly resolved to `?window=widget` (hitting `http://localhost:1420/?window=widget`), and defaults to `'index.html?window=widget'` under production environments.

### 8.2 Profiles Drawer Structural Isolation
- **Issue**: When navigating away from the dashboard ("Quick Control") to other sections like "Settings" or "Stress" via the left Nav Rail, the `<app-profiles-drawer>` element remained present in the main container, leaking borders, margins, and rendering cards in inappropriate views.
- **Resolution**: Wrapped the `<app-profiles-drawer>` declaration inside `app.component.ts` with Angular's structural directive `*ngIf="activePage === 'quick'"`. This ensures the profiles drawer is cleanly destroyed and removed from the DOM on other pages, avoiding layout leaks and keeping the viewport uncluttered.

### 8.3 Frameless Desktop Widget Polishing, Drag-Move, and Dynamic Panel Toggling (2026-05-22)
- **Widget Sizing**: Shrunk overall widget width from `230px` to `210px` for a much narrower, compact look.
- **Telemetry Rings Size**: Compacted the core and skin temp gauges to `32px` width and height, reducing the panel height to `48px`.
- **Selector Buttons Amplification**: Made the borderless 4-stage selectors for TDP and Fan auto-flex (`flex: 1`) with vertical padding `padding: 6px 0` and larger font sizes, allowing them to stretch to fill all available horizontal and vertical space for ease of clicking.
- **Tauri Drag Move Capability**: Added `"core:window:allow-start-dragging"` permission to `default.json` capability profile to authorize JS-based window drags. Implemented a robust manual window dragging system using `win.startDragging()` inside `widget.component.ts` on header `mousedown` to bypass Webview2 native capturing limitations on transparent frames.
- **Interactive Click Isolation**: Segregated the header dragging and button controls by using `(mousedown)="$event.stopPropagation()"` on `.header-controls`. This guarantees 100% responsive header window-dragging while keeping the control buttons perfectly aligned and clickable.
- **Pin (Always-On-Top) Visual Clarity**: Enhanced visual feedback for the Pin (`📌`) button. The unpinned button displays with `opacity: 0.5`, while the pinned/active state shifts to `opacity: 1` with a distinctive sleek blue background glow (`background: rgba(59, 130, 246, 0.15)`) and micro-border.
- **Dynamic Panel Removal (Minus Buttons)**: Implemented subtle, round minus (`-`) buttons on each widget panel. To keep the UI clutter-free, these buttons are hover-activated (hidden by default and fading into view on panel hover). Clicking a minus button hides the panel, updates `localStorage`, and triggers dynamic window resizing.
- **Real-Time Cross-Window Synchronization**: Added a Tauri event-listener for `'layout_changed'` inside the main app's `SettingsPanelComponent` (`settings-panel.component.ts`). If the user removes a panel directly from the widget overlay, the corresponding settings checkbox dynamically unchecks in real-time.
- **Scrollbar Bleed Prevention**: Injected a global stylesheet override (`::ng-deep html, ::ng-deep body { overflow: hidden !important; background: transparent !important; }`) to ensure absolutely no scrollbars are ever rendered in the widget.
- **Ellipsis chip wrapping**: Formatted `.profile-chip` with `flex: 1; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; min-width: 0` for equal flex widths and ellipsis handling when names are long.
- **Universal preset pinning**: Enabled the pin button `📌` for standard presets as well, persisting their states in `localStorage` under `pinned_standard_presets`. The widget automatically fallbacks to showing Battery, Table, and Perf (labeled `"Perf"`) only when there are no custom or standard presets pinned.
- **TDP Selector Highlight Sync**: Stabilized the active TDP selector stage highlight by computing closest limits using `maxTdp` (`limits.fast_limit`) instead of real-time telemetry draw (`cpuTdp` / `limits.fast_value`), preventing the highlighted button from jumping when the CPU is idle.
- **Temp Rings Label Legibility**: Shrunk the font weight of `.ring-val` and `.ring-lbl` inside circular gauges to `400 !important` (Normal weight), ensuring the tiny telemetry text inside the circles is perfectly crisp, non-bold, and easy to read.
- **Dynamic Core Burn Allocator**: Overhauled the Core Burn Allocator grid inside `StressPanelComponent` (`stress-panel.component.ts`) to dynamically query and map exactly the local system's active logical threads utilizing `navigator.hardwareConcurrency` (e.g. rendering exactly 12 thread slots for Hexa-Core Hyperthreaded processors) instead of a hardcoded 16.
- **Centralized Presets Configuration File**: Isolated the default standard profiles from direct TS hardcoding and relocated them into a single centralized configuration file `presets.json` (`src/app/config/presets.json`). Imported this file synchronously across both the main orchestrator (`app.component.ts`) and the overlay widget (`widget.component.ts`), enabling easy pre-build adjustments in a single JSON file.

### 8.4 Bezel Strip Widget Launcher Migration (2026-05-22)
- **Widget Trigger Relocation**: Migrated the companion widget toggle trigger from a simple `+` button in the left Navigation Rail to a highly attractive right-edge "bezel strip" (ribbon) docked vertically alongside the existing red "STRESS" bezel.
- **Unified Ribbon Aesthetics**: Designed the new Widget bezel ribbon with a custom deep blue accent border (`#1e3a5f`), blue indicators (`#2563eb`), and glowing soft-blue hover shadow accents (`box-shadow`), sharing the exact same `58px` width profile, curvature, and sliding transition animations as the Stress ribbon.
- **Decoupled Main Window Spawning**: Cleaned up Tauri window management dependencies inside `NavRailComponent` by completely removing `toggleWidget()` and the unused `@tauri-apps/api/webviewWindow` imports. Spawning logic is now consolidated in the root `AppComponent` using dynamic imports of `@tauri-apps/api/webviewWindow`, triggered seamlessly via an Angular `@Output() toggleWidget` event emitted from `<app-bezel-strips>`.

### 8.5 Native Application Polish: Selection Behavior (2026-05-22)
- **Global Selection Disable**: Applied `user-select: none` globally to all tags to ensure web-based cursor highlights do not leak, preserving a fully polished native Windows shell behavior.
- **Input Field Exclusion**: Explicitly whitelisted interactive text components (`input`, `textarea`, `[contenteditable="true"]`) to allow normal user-focus, editability, and cursor text selections where expected.

---

## 9. Sliding Debug Log Buffer & Easter Egg (2026-05-23)

### 9.1 Sliding Debug Log Buffer
- **Thread-Safe Memory Buffer**: Implemented inside `src-tauri/src/core/logger.rs` using a thread-safe `OnceLock<Mutex<Vec<LogEntry>>>` memory layout.
- **2-Minute Sliding Time Window**: Keeps only entries generated within the last **2 minutes (120 seconds)**. The buffer dynamically drops older entries upon new log insertions or log fetch requests utilizing an in-place `buffer.retain(...)` cleanup scan.
- **Application Instrumentation**: Core systems (RyzenAdj power limiters, fan controllers, executor profiles, and stress workload pipelines) invoke `crate::core::logger::add_log(msg)` directly to record telemetry and state adjustments.


## 10. Advanced Mode and Collapsible Points Editor (2026-06-20)

### 10.1 Advanced Fan Mode (Level 0 Unlocked)
- **Advanced Checkbox**: Added a checkbox in the header next to the enable switch labeled "Advanced" with a warning sign (`⚠️`).
- **Icon Animation**: Checking the checkbox triggers a keyframe scale-up and opacity animation (`danger-blink`) that flashes the danger icon exactly 3 times (400ms per blink).
- **BIOS Level 0 Unlocking**:
  - Enabling Advanced mode allows the lowest fan level to be configured to `0` (0 RPM / fan off).
  - Sanitization logic is implemented when disabling Advanced mode: any point configured below level `8` is automatically reverted back to level `8` to prevent invalid states.
  - The SVG Y-axis scale dynamically shifts its baseline to `0` RPM (when advanced is active) or `800` RPM (normally), updating horizontal grid lines reactively.
  - Intermediate invalid BIOS levels (`1` to `7`) are skipped automatically during rounding and dragging, snapping points cleanly between `0` (fan off) and `8` (800 RPM).

### 10.2 Dynamic Points Management & Collapsible Editor
- **Collapsible Layout**: The Steering Coordinate Points editor card is collapsed by default (`pointsCollapsed = true`) and can be expanded by clicking the card header.
- **Remove Points**: A `✕` button is rendered next to each point row when the curve has more than `3` points, letting users delete coordinate points they do not need.
- **Add Points**: An `+ Add Point` button is displayed below the grid when the curve has fewer than `8` points.
- **Gap-Based Point Insertion**: Adding a point automatically calculates the largest temperature gap between any two existing adjacent coordinate points and inserts the new point in the exact center of that gap, averaging both temperature and fan levels to maintain curve continuity.

### 10.3 Premium Form Inputs & Custom Dropdowns (2026-06-21)
- **Settings Custom Dropdown**: Replaced the native HTML `<select>` element for Scheduled Auto-Export with a custom, glassmorphic dropdown UI component. Staged options include Hover effects, double-light specularity highlights, a rotating arrow icon, and document-level click handler hooks using Angular `@HostListener` with `stopPropagation` to handle outside clicks.
- **Responsive Layout & Width Scaling**: Integrated `@media (max-width: 750px)` breakpoint overrides to automatically stack dashboard columns vertically, collapse margins/paddings, and scale down telemetry metrics text/gages.
- **Dynamic Sticky Header Monitor Strip**: Restructured `app.component.ts` layout to dynamically swap the monitor strip outside the viewport (fixed header) when maximized/fullscreen or inside the viewport (naturally scrolling) when window width/height is smaller. Added an `isSticky` input modifier to zero margins/paddings for structural alignment.
- **Refresh Bezel Button**: Relocated peak values reset trigger to a dedicated neon indigo bezel strip on the right side of the window (offset top `10px`). Wired bezel click to reset telemetry peaks or discard unsaved custom curve points when viewing the fancurve screen.
- **Win32 FFI Local Time Log Exporter**: Built FFI system structure definitions for Win32 `SYSTEMTIME` and imported `GetLocalTime` dynamically on Windows backend platforms to output timezone-aware localized timestamps (`YYYYMMDD_HHMMSS`) for manual exports, autostart scheduling, and shutdown handlers.

---

## 11. Core Efficiency and Telemetry Optimizations (2026-06-21)

### 11.1 RyzenAdj Process Priority Tuning
- **Windows Priority Class Override**: Modified `ryzen_adj.rs` process creation flags to combine `CREATE_NO_WINDOW` (`0x08000000`) and `BELOW_NORMAL_PRIORITY_CLASS` (`0x00004000`), yielding `0x08004000`.
- **CPPC Optimization**: This priority downgrade prevents the Windows Collaborative Processor Performance Control (CPPC) scheduler from aggressively boosting CPU clock frequencies when the telemetry polling thread periodically queries `ryzenadj.exe` registers. It mitigates 15-20W CPU clock spikes, ensuring stable idle power consumption (~5W).

### 11.2 Persistent Background PowerShell Session
- **Process Creation Overhead Mitigation**: Spawning `powershell.exe` to run WMI-based fan speed operations via `OmenHwCtl.ps1` previously incurred heavy single-core startup costs (300ms–800ms) due to .NET CLR runtime initialization.
- **In-Memory Shell Daemon (`ps_session.rs`)**:
  - Implemented a persistent, thread-safe background PowerShell process using a global `OnceLock<Mutex<Option<PsSession>>>` structure.
  - The shell is spawned once on-demand using `-NoProfile -NoExit -Command -` args, combined with `BELOW_NORMAL_PRIORITY_CLASS` process flags.
  - Rust pipes command sequences directly to the persistent process's `stdin` and reads responses from its `stdout` via a custom string-sentinel synchronization handshake (`__PS_CMD_DONE__`).
- Completely avoids shell startup overhead during fan level changes, reducing shift latency to sub-20ms and eliminating fan shifting CPU spikes.

---

## 12. Smart Auto Fan Curve Upgrades (v3.4.0) (2026-06-23)

### 12.1 Stepped Lookup Implementation
- **Discrete Step Mapping**: Modified `interpolate_fan_level` and `process_smart_fan` in `fan.rs` to operate strictly on discrete temperature thresholds. Discarded continuous linear interpolation to prevent minor, rapid temperature fluctuations from triggering constant fan speed/pitch changes, enhancing acoustic comfort.
- **Sensor Glitch Filtering**: Filtered out invalid temperature readings (`≤ 20°C`) from rolling average calculations, protecting the system from sudden hardware reporting drops.
- **Instant Spool-Up**: Preserved instant spool-up transitions bypassing the average delay when raw temperatures exceed `90°C` (the configured `instant_spool_temp` threshold) to safeguard CPU under high-thermal workloads.

### 12.2 Graphical and Interface Enhancements
- **Stepped SVG Rendering**: Updated `fan-curve-panel.component.ts` to compute and draw stepped fan curve paths (using horizontal and vertical `L` segments) instead of diagonal line/area segments.
- **Dual Temperature Tracking Indicators**: Added a vertical red line for raw temperature and a yellow line/badge for the decider (average) temperature.
- **Mean Temperature Badge Styling**: The yellow average badge is styled with a distinct overline bar (x̄) and offset vertically (`y="15"`) to prevent overlap with the red raw temperature badge (`y="2"`).
- **Log Transition Indicators**: Log lines explicitly indicate shift directions, outputting `[⚡ Shifted Up]` or `[⚡ Shifted Down]` during threshold crossings.

---

## 13. NSIS Windows Installer Improvements (v3.5.0) (2026-06-23)

### 13.1 Custom Uninstall Prompt
- **Interactive Upgrade Path**: Implemented NSIS installer hooks via `hooks.nsh` and linked them in `tauri.conf.json`.
- **Registry Detection**: The `NSIS_HOOK_PREINSTALL` macro queries the Windows Registry under `HKCU` and `HKLM` at `Software\Microsoft\Windows\CurrentVersion\Uninstall\com.dhruvil.niyantrak` to read `UninstallString` and `InstallLocation`.
- **Uninstallation Dialog**: If an existing version is found, a MessageBox dialog is shown to the user asking whether they wish to uninstall the previous version before continuing.
- **Synchronous Execution**: If the user confirms, the uninstaller is executed synchronously using `ExecWait` with the `_?=` switch (preventing the uninstaller from copying itself and exiting prematurely) before proceeding with the fresh installation.



---

## 14. Public Release Preparation & Safety Safeguards (v4.0.0-beta.1) (2026-07-04)

### 14.1 Rebranding to NiyanTraK
- **NiyanTraK Rebrand**: Renamed all occurrences of `victus-deck` to `niyantrak`/`NiyanTraK` (using the capitalization NTK) to reflect support for HP Pavilion Gaming and HP Omen series laptops.
- **Package Configuration**: Updated `package.json` name to `"niyantrak"`.

### 14.2 Registry BIOS Check & Startup Disclaimers
- **System Information Registry Query**: Implemented `get_system_info` in Rust backend (`lib.rs`) querying `HARDWARE\\DESCRIPTION\\System\\BIOS` registry values (`SystemManufacturer` and `SystemProductName`) to determine if the device is a compatible HP laptop in <5ms.
- **First-Launch Warning Modal**: Introduced a modal dialog on first launch (`AppComponent` lifecycle) showing a strict release of liability disclaimer and compatibility warning. Includes a 5-second countdown timer before the accept button is unlocked to force user awareness.

### 14.3 Thermal Safety Overrides (Safeguards)
- **Safe Clamping Logic**: Modified `process_smart_fan` and `get_cpu_status` in the Rust backend to intercept temperature telemetry.
  - If CPU Temperature $\ge$ 95°C or APU Skin Temperature $\ge$ 56°C: Forces fan speeds to Level 39 (maximum fan speed).
  - If CPU Temperature $\ge$ 90°C or APU Skin Temperature $\ge$ 52°C: Forces fan speeds to *at least* Level 30 (high/balanced fan speed).
- **Manual Mode Coverage**: Applies safeguards to manual fan sliders as well as smart fan curve decisions. Skipped under HP BIOS Auto mode.

### 14.4 UI Stabilization & Advanced limits Toggles
- **Advanced Mode Renaming & Styling**: Renamed "Advanced Mode" to "Disable Safety Limits (Unlock 0 RPM)", styled in bold red font to emphasize danger.
- **Synchronized Checkboxes**: Placed matching checkboxes in both the Fan Curve panel and Main UI Fan card, backed by real-time `localAdvanced` status synchronization and `DoCheck` checks in the Angular frontend.
- **3-Second Countdown Warnings**: Checking either advanced toggle triggers a fullscreen warning overlay with a 3-second button countdown before manual override settings (like Level 0 RPM) are accepted and saved.
- **UI Shift and Jitter Elimination**:
  - Replaced `*ngIf` button/badge footer swaps with static DOM nodes toggled using CSS `[style.display]` to eliminate rendering height jumps.
  - Replaced Range Slider `[disabled]` attribute with `[style.pointer-events]` to bypass browser-specific disabled scrollbar layout height alterations.
  - Added a `1px` transparent border to default segment tab buttons to prevent layout shifting on active border classes.
  - Updated the Reset Defaults button in the fan curve panel to a premium Teal (`#06b6d4`) color.

---

## 15. Splash Overlay & Telemetry Skeleton Subsystem (v4.1.0) (2026-07-31)

### 15.1 Application Startup Splash Overlay (`app-splash-overlay`)
- **Standalone Component**: Built `src/app/components/loader/splash-overlay.component.ts` featuring a modern, dark glassmorphic layout (`rgba(10, 10, 12, 0.92)` backdrop with `backdrop-filter: blur(24px)`).
- **Orbital Ring Animation**: Includes dual-ring counter-rotating SVG spinner (`#3b82f6` and `#22c55e`), glowing brand icon badge, and a smooth linear gradient shimmer progress bar.
- **Dynamic Status Messages**: Updates initialization progress in real-time (`Detecting Hardware Engine...`, `Starting Telemetry & Hardware Drivers...`, `Loading System Profiles & Configuration...`, `Synchronizing Thermal Fan Curves...`).
- **Smooth Fade-Out & Destruction**: Transitions out using a 400ms CSS opacity/visibility curve once all asynchronous backend startup sequence calls complete, automatically cleaning up DOM elements.

### 15.2 Section Skeleton Loaders (`app-skeleton-loader`) & Reopen Hooks
- **Shimmer Placeholders**: Built `src/app/components/loader/skeleton-loader.component.ts` with CSS linear shimmer gradient animations (`#18181c` $\leftrightarrow$ `#26262e`).
- **Window Focus / Reopen Synchronization**: Bound a listener to Tauri's `tauri://focus` event inside `AppComponent` to trigger immediate background telemetry re-sync when restoring or reopening the app from system tray.

### 15.3 Container-Specific Process Skeletons & Interaction Locking
- **Process-Oriented Skeleton Isolation**: Configured granular skeleton loading presets (`fan-control`, `cpu-power`, `monitor-strip`, `profiles-drawer`) so that each UI container displays a skeleton loader only when its specific data/process is unready or initializing.
- **Interaction Locking (`container-busy`)**: Applied `.container-busy` CSS class rules (`pointer-events: none !important; opacity: 0.65 !important; cursor: wait !important;`) to Fan Control, CPU Power, and Profiles Drawer components while native asynchronous backend hardware operations (RyzenAdj, WinRing0, HP Omen WMI) are executing. This eliminates race conditions, accidental double-clicks, or unresponsive control scenarios while hardware commands run.

---

## 16. Fast-Init Logon Hardware Protection & Zero-Overhead Registry Queries (v4.2.0) (2026-08-03)

### 16.1 Instant Pre-GUI Hardware Limit Enforcement (< 50ms Boot Protection)
- **Logon Thermal Spike Prevention**: Solved CPU 100°C thermal spikes during Windows logon by executing `apply_boot_hardware_limits()` on the **very first line of `pub fn run()`** in `src-tauri/src/lib.rs`.
- **Pre-WebView Initialization**: Power limits (`RyzenAdj`) and fan speeds (`OmenHwCtl`) are loaded from `%APPDATA%/com.dhruvil.niyantrak/app_config.toml` and written in native Rust **before** Tauri constructs WebView2, Chromium rendering contexts, or Angular UI windows.
- **Task Scheduler Integration (`--fast-init`)**: `set_autostart()` registers the Windows Task Scheduler task (`NiyanTraK_Autostart`) to launch `niyantrak.exe --autostart --fast-init` at user logon with `/rl highest` privileges.

### 16.2 Zero-Overhead Registry-Based Hardware Queries (2000x Speedup)
- **PowerShell Spawn Latency Elimination**: Replaced heavy `powershell -Command Get-CimInstance Win32_Processor` and `Win32_VideoController` WMI calls (which previously added 1.5–3 seconds of .NET process spawn overhead per query) with direct Windows Registry queries.
- **Registry Query Mappings**:
  - **CPU Vendor (`get_cpu_vendor()`)**: Reads `HKLM\HARDWARE\DESCRIPTION\System\CentralProcessor\0\VendorIdentifier` (< 1ms execution time).
  - **CPU Brand Model (`get_cpu_brand_name()`)**: Reads `HKLM\HARDWARE\DESCRIPTION\System\CentralProcessor\0\ProcessorNameString` (< 1ms execution time).
  - **dGPU Brand (`get_dgpu_brand()`)**: Scans `HKLM\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}` display driver descriptions.
- **Fail-Safe Fallbacks**: Retains original PowerShell WMI commands as automatic fallbacks if registry permissions or keys are modified or unavailable.

---

## 17. APU Skin Temperature Target Controls (v4.3.0) (2026-08-03)

### 17.1 Home UI APU Skin Temperature Slider
- **Home Control Integration**: Added a dedicated **SKIN TEMP TARGET** slider (`min="35°C" max="65°C" step="1"`) inside `CPUPowerPanelComponent` (`src/app/components/cpu-power-panel/cpu-power-panel.component.ts`) alongside TDP (8W–55W) and CPU Core Temp Target (50°C–95°C).
- **Visual Design**: Styled with a distinct emerald badge (`SKIN TEMP TARGET`) and blue telemetry readout value matching the frosted glass design system.

### 17.2 RyzenAdj `--apu-skin-temp` Integration & Configuration Persistence
- **Backend IPC**: Updated `set_custom_limits` in `ryzen_adj.rs` and `set_cpu_tdp` in `lib.rs` to dynamically pass `--apu-skin-temp=<val>` to `ryzenadj.exe`.
- **Config Persistence**: Added `custom_skin_temp_limit` (default `56°C`) to `AppConfig` in `%APPDATA%/com.dhruvil.niyantrak/app_config.toml`, preserving custom skin thermal limits across app restarts, fast-init boots, and profile swaps.

### 17.3 Shimmer-from-Structure Skeleton Strategy (100.00% Exact Height Match & Zero Shift)
- **Direct Element Shimmer Masking**: Refactored skeleton implementation across `MonitorStripComponent`, `FanControlComponent`, and `CPUPowerPanelComponent` to use **Shimmer-from-Structure**. Instead of mounting artificial skeleton shapes or overlay boxes, the actual real DOM elements (`.live-watt-val`, `.telemetry-item`, `.graph-container`, `.tdp-value`, `.readout-big`, `.section-title`, etc.) remain mounted at all times.
- **In-Place CSS Shimmer**: When `loading` is `true`, a `.skeleton-active` class applies a CSS linear shimmer gradient (`rgba(35,35,42,0.6)` $\leftrightarrow$ `rgba(70,70,85,0.7)`) directly onto the real text, badge, button, and graph container elements.
- **Mathematical Height Invariance**: Because the skeleton shimmer uses the exact font sizes, line heights, paddings, margins, and flex dimensions of the live production DOM nodes, the skeleton height is **100.000% identical to the loaded height** ($Height_{skeleton} \equiv Height_{loaded}$), eliminating any possibility of the CPU monitor container shrinking or jumping.
- **350ms Refresh Shimmer Animation**: Bound `resetPeaks()` in `AppComponent` to trigger `isRefreshingTelemetry = true` for 350ms on refresh clicks, displaying a smooth shimmer skeleton animation over telemetry graphs before restoring active metrics.

### 17.4 Side-by-Side Dual Thermal Grid & Unclipped Card Layout
- **Dual Column Thermal Grid**: Re-architected `CPUPowerPanelComponent` layout into a 2-row grid: Row 1 features a full-width `TDP (W)` slider (8W–55W); Row 2 features a 2-column side-by-side grid with `CORE TEMP` target (`50°C–95°C`) on the left and `SKIN TEMP` target (`35°C–65°C`) on the right.
---

## 18. Dual Smart Auto Fan Curve & APU Skin Curve Engine (v4.3.0-beta) (2026-08-04)

### 18.1 Dual Independent Thermal Curve Input & Max Decider
- **Dual Thermal Inputs**: Extended the Smart Auto Fan engine to evaluate two independent thermal curves: **CPU Core Temperature Curve** (30°C–100°C) and **APU Skin Temperature Curve** (35°C–65°C).
- **Max Decider Logic**: When both curves are enabled (`use_core_curve` and `use_skin_curve`), the backend evaluates target fan levels for both curves independently and applies `MAX(Target_Core_Level, Target_Skin_Level)`. This ensures heat is actively flushed out when either the CPU die spikes or the laptop chassis suffers long-term heat soak.
- **Selective Live Scanning Gating**: Structural `*ngIf` conditions gate live scanning lines and telemetry badges so they only render when their respective curve checkbox is enabled.

### 18.2 External JSON Configuration (`default-fan-curve.json`)
- **De-hardcoded Defaults**: Created `src/app/config/default-fan-curve.json` to store all default fan curve points and parameters externally, eliminating hardcoded point arrays inside TypeScript and Rust source files.
- **Consistent Linear Curves**: Initialized default points as clean linear ramps:
  - **Core Curve (40°C $\rightarrow$ 90°C)**: 40°C/1200 RPM, 50°C/2000 RPM, 60°C/2500 RPM, 70°C/3600 RPM, 80°C/4200 RPM, 90°C/5700 RPM.
  - **Skin Curve (35°C $\rightarrow$ 52°C Peak)**: 35°C/800 RPM (L8), 40°C/2000 RPM (L14), 44°C/3200 RPM (L20), 48°C/3900 RPM (L27), 50°C/5100 RPM (L33), 52°C/5700 RPM (L39 Peak). Any temperature above 52°C automatically clamps to 5700 RPM.

### 18.3 UI Ergonomics, 5700 RPM Peak Line & Responsive Flex Stacking
- **Explicit 5700 RPM Peak Line**: Added Y-axis calculation for 5700 RPM (`y = 15px`) styled with electric cyan highlight (`#38bdf8`).
- **Responsive Flex Stacking & Static Order**: Added `flex-wrap: wrap` to `.dual-graph-row` with a responsive breakpoint at 960px. Preserved static DOM ordering (`Core Curve` first, `APU Skin Curve` second) across both desktop side-by-side and mobile stacked layouts regardless of active/inactive states.
- **Interactive Header Controls**: Moved presets, save slots, and source checkboxes into graph headers with enlarged buttons (14px font) and high-contrast badges.


---

## 19. Startup Hardware Limits Fix & Unification (v4.3.3-beta) (2026-08-21)

### 19.1 Executor Stub Resolution
- **Issue**: Standard profiles applied at startup or via `run_profile` were bypassing RyzenAdj and Fan control due to a placeholder (`echo NiyanTraK profile applied`) in `executor.rs::apply_profile()`.
- **Fix**: Replaced the stub in `executor.rs` with explicit calls to `set_custom_limits` and `apply_fan_mode`. The executor now reads `power_limit_w` and `fan_mode` from the profile definition, infers `temp_limit` (90°C for extreme/performance, 80°C for table/laptop, 70°C for others) and `skin_limit` (56°C, 48°C, 40°C), and actually applies the hardware parameters directly to the system.

### 19.2 Boot Limit Unification
- **Issue**: `apply_boot_hardware_limits` and the Tauri `setup()` block both contained duplicated logic for applying limits at boot.
- **Fix**: Deduplicated hardware application inside `setup()` by calling `apply_boot_hardware_limits(&config)`. With `apply_profile()` fixed, both standard and custom profiles now correctly apply hardware protections within < 50ms of Fast-Init.

### 19.3 Windows Defender Exclusion in Installer
- **Issue**: Microsoft Defender often flags or quarantines `WinRing0x64.sys` during installation, preventing hardware access.
- **Fix**: Updated `hooks.nsh` to execute `Add-MpPreference -ExclusionPath '$INSTDIR'` during `NSIS_HOOK_PREINSTALL` so Defender does not block or quarantine driver binaries during extraction, and `Remove-MpPreference -ExclusionPath '$INSTDIR'` during `NSIS_HOOK_POSTUNINSTALL` for clean uninstallation.


---

## 20. NVIDIA GPU Clock Clamp & TGP Control (v4.3.4-beta)

### 20.1 Why wattage sliders are not used
Mobile RTX GPUs reject `nvidia-smi -pl`. NiyanTraK therefore clamps **maximum core clock** (`nvidia-smi -lgc <hw_min>,<max>`) so the GPU stays on a lower voltage curve, and optionally sets HP EC TGP via OmenHwCtl (`-MinGpuPower` / `-MedGpuPower` / `-MaxGpuPower`).

### 20.2 Backend module (`src-tauri/src/core/gpu.rs`)
- Detects NVIDIA from the existing display-adapter registry brand, then locates `nvidia-smi`.
- Telemetry (temp, power, clocks, util, lock state) is queried with `CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY_CLASS` and attached to the existing `get_cpu_status` poll.
- Clock clamp stores **max only** (1100–1800 MHz, default 1425). Min clock is the hardware floor so idle downclock still works.
- Saved clamp + optional TGP are applied in `apply_boot_hardware_limits` and retried 10s later in case the NVIDIA driver is not ready at logon.
- Uninstall (`hooks.nsh`) runs `nvidia-smi -rgc`. Clocks are **not** reset on every app exit, so thermal protection survives closing the UI.

### 20.3 Fan coupling
- `SmartFanConfig.use_gpu_temp` feeds `max(CPU core, GPU core)` into the existing core curve.
- Safety override: GPU ≥ 84°C → at least level 34; GPU ≥ 90°C → level 39.

### 20.4 UI
- Dedicated **GPU Power & Clamp** card under CPU Power on Quick Control (hidden on non-NVIDIA machines).
- Monitor strip shows live GPU core temp + watts next to CPU thermals.
- Fan Curve panel adds a **Couple GPU** checkbox on the core-curve header.


---

## 21. AC/DC Auto-Switch, Charge Limit, and Profile Graph Binding (v4.3.5-beta)

### 21.1 AC / battery auto-switch
- Settings toggle **Auto-switch on plug / unplug** with separate AC and battery profile pickers (built-in + custom).
- Rust watches `GetSystemPowerStatus` every 1.5s. On AC line change it applies the assigned profile through the same path as clicking a profile card (TDP, temp/skin limits, static fan **or** bound smart-fan graphs).
- Fast-init / logon uses the profile that matches the current power source when auto-switch is on.
- Manual profile clicks while auto-switch is on update the assignment for the **current** source (last-used-on-AC / last-used-on-battery).

### 21.2 80% battery charge limit
- Probes `root/hp/instrumentedBIOS` `HP_BIOSEnumeration` for Battery Health Manager / Adaptive Battery Optimizer / similar names.
- If the BIOS exposes it, Settings can set the conservative **Maximize battery health** value (~80%).
- If the BIOS does not expose it (typical on many Victus/Omen consumer units), the toggle stays disabled with an explicit reason. There is no software fake of an EC charge gate.

### 21.3 Profile ↔ named fan graph binding
- Each saved named core/skin graph can be bound to a profile from the Fan Curve page.
- Applying that profile loads those slots into Smart Auto and enables it. Unbound profiles apply their static fan level from `presets.json`.
- Profile cards show the bound graph name(s) in place of the generic fan label.

### 21.5 Settings dropdown stacking fix
- Fixed `custom-select-dropdown` in settings-panel rendering behind subsequent cards (such as Battery Health) by elevating `.settings-card` with `position: relative` and `z-index: 50` when a dropdown is open (`:has(.custom-select-dropdown)`, `.card-has-dropdown`), and added max-height and custom scrollbar styling to the dropdown list.

### 21.4 Temp → wattage and watt → fan (designed, not in this pass)
These belong in the same MAX-decider family as the dual fan curves:

1. **Temp → TDP derate** (safety, never a boost): points of `(temp_C, max_watts)` evaluated in the 2s poll. Applied as `min(profile_tdp, curve_watts)`. The selected profile is the ceiling; heat only lowers wattage. GPU clamp stays independent.
2. **Watt → fan** (lead the heat): package power (and optionally GPU watts) as a third MAX() input so fans spool when the 35–45W step hits, before the heatpipe soaks. Same stepped lookup as the temp curves, with cooldown so pitch does not chatter.

Do **not** let the three loops fight: watt→fan only raises fan floor; temp→watt only lowers TDP; temp→fan remains the acoustic curve. Enable independently, like core/skin/GPU checkboxes.

Suggested extra features after that: per-app profiles, adapter-watt lockout of Extreme, session thermal graph.

---

## 22. 3-Column Command Center & Integrated Rotary Cockpit (v4.3.6-beta)

### 22.1 Elimination of Viewport Vertical Scrolling & Width Rebalancing
- **Side-by-Side 3-Column Architecture:** The Quick Control page displays all three core subsystems simultaneously side-by-side (`[ Fan Control ] [ CPU Power ] [ GPU Clamp ]`), completely eliminating vertical stacking and tab switching.
- **Generous Fan Card Width Share:** Fan card width expanded (`flex: 1.1; min-width: 250px; max-width: 380px`), providing ample room for a large 154px circular dial, while CPU and GPU panels remain compact and balanced (`min-width: 200px`).
- **Compact Vertical Sizing (~205–215px):** All 3 cards are locked to ~205–215px height, fitting comfortably inside the viewport without vertical scrolling.
- **Windowed Mode Sticky Monitor Integration:** `isStickyMonitor` remains active in windowed mode when window height >= 500px or width > 720px, keeping Monitor Strip and Profiles Drawer docked sticky at top.

### 22.2 Integrated "Inside-the-Dial" Fan Cockpit (`app-fan-control`)
- Rather than consuming separate vertical lines outside the dial for mode switchers, apply buttons, and safety checkboxes, all controls were moved directly inside the enlarged 154px circular dial:
  - **Upper Hub:** Compact 3-segment mode pills (`Auto`, `Smart`, `Manual`).
  - **Center Hub:** Proportional spinning fan animation + large bold RPM readout (`4200 RPM` / `Auto Thermal`).
  - **Lower Hub:** Embedded capsule action button (`APPLY` in manual mode) or active status pill (`● SMART ACTIVE` / `● HP MANAGED`).
  - **Arc Notch Cutout:** The 90° opening at the bottom of the 270° dial nests the `0 RPM Mode` safety toggle, and the arc terminal endpoints house the `−` and `+` step nudge buttons.
  - **Interaction:** Pointer drag, mouse wheel rotation (`onDialWheel`), and discrete step buttons with zero interference with inner button clicks via stopPropagation.

---

## 23. Dual-Zone Fan Cockpit, Ryzen Palette, Unified Buttons & GPU Graphs (v4.3.7-beta)

### 23.1 Fan Control Card: Pure Dial Cockpit with Vertical Tabs & Edge Steppers
- **Unified Card Header:** Title on left (`FAN CONTROL`) and standardized 24px frosted glass `[ Apply ]` button on right, matching header symmetry with CPU & GPU panels.
- **Pure Circular Dial (Left Zone, 130px):** Clean, high-precision circular instrument with 270° gradient progress arc (`#3b82f6` → `#06b6d4` → `#10b981`), glowing thumb indicator, animated spinning turbine blade icon, bold live RPM readout (`4200 RPM` / `Auto`), and active mode status tag. All redundant linear sliders removed.
- **Edge Nudge Buttons:** Stepper buttons `[ − ]` and `[ + ]` positioned directly on the left and right outer perimeter edge of the circular dial for immediate discrete fine-tuning.
- **Vertical Mode Tabs Stack (Right Zone):**
  - Vertically stacked frosted mode tabs with active color-coded status dots: `HP Auto` (amber), `Smart Curve` (emerald), and `Manual Tuning` (cyan).
  - Inline gear icon button `[⚙]` directly next to the `Smart Curve` tab for 1-click access to the Smart Curve configuration drawer.
  - Symmetrical `0 RPM Mode (Safety)` toggle switch at the bottom of the column.

### 23.2 CPU Power Card: Authentic Ryzen / AMD Palette
- **Brand Colors:** Replaced generic blue (`#3b82f6`) with AMD Ryzen warm orange and crimson gradient (`#f97316` → `#ef4444`) on TDP slider fill, slider thumb, active profile badges, and glow effects.
- **Thermal Sliders:** Enhanced thermal target slider with amber-crimson gradient (`#f59e0b` → `#ef4444`) and skin temp slider with cyan-emerald gradient (`#06b6d4` → `#10b981`).
- **Unified Apply Button:** Standardized height (24px), font styling (10.5px bold uppercase), and frosted glass aesthetic matching the GPU card.

### 23.3 GPU Power Card: Evident Frequency Clamp, Subtitle Preservation & Redundancy Removal
- **Evident Freq Clamp Toggle:** Replaced native 12px checkbox with a prominent glowing custom toggle switch (`#76b900` when enabled) with animated sliding knob and highlighted badge.
- **Redundancy Removal:** Removed redundant telemetry boxes (`TEMP`, `POWER`, `CLOCK`) from the GPU control card; real-time telemetry and dual-line plotting are now cleanly consolidated inside the dedicated NVIDIA GPU graph in the Monitor Strip.
- **Strict Subtitle Preservation:** Preserved and enhanced the GPU hardware model subtitle (`.gpu-name`, e.g. "NVIDIA GeForce RTX 3050 Laptop GPU") in the card header with `#76b900` green styling, flex expansion, ellipsis truncation, and tooltip hover.
- **Unified Apply Button:** Exact matching dimensions and glass styling as CPU, with NVIDIA green glowing hover state.

### 23.4 Monitor Strip: 3-Column Bottom Row with Dedicated NVIDIA GPU Graph
- **Restructured Bottom Row Order:** `[ 1. Thermals (CPU) ]` `[ 2. Active Fan Speed ]` `[ 3. NVIDIA GPU ]`
- **Thermals Card (`flex: 1.1`):** Removed unnecessary `PWR: AC/DC 100%` item and decoupled GPU telemetry to focus strictly on CPU Core, APU Skin, and dGPU Skin sensors.
- **Fan Speed Card (`flex: 0.8`):** Shrunken horizontally to release space for the GPU graph while maintaining full RPM resolution.
- **Dedicated NVIDIA GPU Card (`flex: 1.1`):** Created full-fidelity 3rd graph segment matching the Thermals and Fan cards:
  - Header with `GEFORCE` badging and `60s` / `2min` / custom time-window controls.
  - Live telemetry: `GPU` (temp with green toggle dot), `PWR` (watts with cyan toggle dot), `CLK` (core clock in MHz).
  - Real-time SVG graph with gradient fill (`#76b900`), dual-line plotting for temp and power, Y-axis ticks, and rolling average readout (`gpuMidLabel`).
  - Added support to Compact Mode as well.

---

## 24. Profile Management, Thermal Curve Resolution & Async UI Polish

### 24.1 AppData Identifier Synchronization (`com.dhrdev.niyantrak`)
- **Root Cause Fixed:** The app bundle identifier in `tauri.conf.json` is `com.dhrdev.niyantrak`. However, `profile_apply::app_data_dir()` and `lib::get_standalone_config_path()` hardcoded the legacy path `com.dhruvil.niyantrak`. When the legacy folder was present on the user's computer, Rust read outdated custom presets and boot configs, failing to resolve new custom profiles during AC/DC auto-switch (`Unknown profile 'custom_...'`).
- **Fix Applied:** Both Rust path resolvers now prioritize `com.dhrdev.niyantrak` before checking legacy fallbacks.

### 24.2 Custom Preset Fan Mode Preservation & Smart Fan Curve Activation
- **Preset Fan Mode Saving:** `saveCustomPreset()` now captures the user's active `fanMode` (`smart-auto` -> `smart`, `hp-auto` -> `auto`, `manual` -> `manual`) and descriptive `fanLabel` on both new and re-saved presets instead of hardcoding `fan: 'manual'`.
- **Backend Smart Mode Support:** In `profile_apply::apply_resolved()`, profiles with `fan_mode == "smart"` or `"smart-auto"` maintain `smart_fan.enabled = true` even without external curve slot bindings, keeping adaptive fan curves running smoothly.

### 24.3 Config Cleanup on Preset & Curve Deletion
- **Dangling Reference Purge:** Deleting a preset in `deleteCustomPreset()` now checks and resets `acProfileName` (to `'table'`), `batteryProfileName` (to `'battery'`), `activeProfileName`, and purges any bindings in `profileFanBindings` before saving to backend.
- **Curve Slot Deletion Cleanup:** Deleting a curve slot in `FanCurvePanelComponent` unbinds it from `profileFanBindings` to prevent missing slot warnings.

### 24.4 UI Process Feedback & Custom Themed Dropdowns
- **`ActionOverlayService` & `ActionOverlayComponent`:** Provides visual feedback with a frosted HUD card and dual orbital rings during async hardware operations (profile applying, auto-switch toggle, battery health updates) to prevent unresponsiveness and double-clicks.
- **`ConfirmDialogComponent`:** Replaced native browser `confirm()` with a custom glassmorphic modal matching the app's aesthetic.
- **Themed Curve Selection:** Replaced raw HTML `<select>` elements in the Fan Curve Panel with custom glassmorphic dropdowns (`custom-select-container`) matching the Settings panel.

### 24.5 Version Bump (v4.3.6-beta / 4.3.6)
- Bumped patch version across `package.json` (`4.3.6-beta`), `src-tauri/Cargo.toml` (`4.3.6`), `src-tauri/Cargo.lock` (`4.3.6`), and `src-tauri/tauri.conf.json` (`4.3.6`).

---

## 25. GPU Power Efficiency & Integrated Adapter Enforcement (v4.3.7-beta / 4.3.7)

### 25.1 Discrete GPU (RTX 3050) Wake-Lock & Power Drain Resolution
- **Issue:** On hybrid-graphics laptops (AMD Ryzen iGPU + NVIDIA dGPU), Windows and the NVIDIA display driver were defaulting the WebView2 DirectX adapter to the high-performance dedicated NVIDIA RTX 3050. The dGPU was pinned at ~10-12% utilization continuously even when idling or minimized, preventing it from entering deep sleep (`D3Cold` / 0W) and draining battery.
- **Optimus Driver Opt-Out Export:** In `src-tauri/src/main.rs`, exported the native driver-level symbols:
  ```rust
  #[no_mangle]
  pub static NvOptimusEnablement: u32 = 0x00000000;
  #[no_mangle]
  pub static AmdPowerXpressRequestHighPerformance: i32 = 0;
  ```
  This instructs the NVIDIA display driver to route NiyanTraK to the power-saving integrated GPU (AMD Radeon) instead of the dGPU.
- **WebView2 Browser Arguments:** Configured `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` prior to Tauri runtime initialization with `--gpu-preference=low-power` (forces DXGI to select the minimum-power integrated GPU) and `--enable-features=CalculateNativeWinOcclusion` (suspends rendering when the window is occluded or minimized).

### 25.2 UI Compositor De-escalation (Fan Icon Infinite Spin & Filter Removal)
- **Root Cause:** In `fan-control.component.ts`, `.fan-icon-spin` had an infinite continuous CSS animation (`animation: spin-fan 1.5s linear infinite`) combined with `filter: drop-shadow(...)` inside a card containing `backdrop-filter: blur(28px)`. This forced Chromium's Skia/D3D11 compositor to re-rasterize the SVG drop shadow and re-execute a 28px Gaussian blur shader across the card layer every single frame at 144 FPS.
- **Fix:** Commented out the continuous `spin-fan` keyframe rotation and dynamic SVG drop-shadow filter, turning the fan glyph into a crisp, static indicator with opacity transitions for stopped vs active states. This eliminates 100% of continuous GPU paint and compositor invalidations on the primary dashboard.

### 25.3 Version Bump (v4.3.7-beta / 4.3.7)
- Bumped patch version across `package.json` (`4.3.7-beta`), `src-tauri/Cargo.toml` (`4.3.7`), and `src-tauri/tauri.conf.json` (`4.3.7`).


