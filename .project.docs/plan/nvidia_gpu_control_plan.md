# NVIDIA GPU Control & Thermal Limiting Architecture Plan

> [!WARNING]
> **STATUS: NOT COMPLETED / IN PLANNING (TODO)**  
> This feature is currently in the planning and proposal stage. No code implementation or binary modifications have been applied yet.

---

## 1. Context & Motivation

### Hardware Characteristics & Problem Statement
* **Target Hardware**: HP Victus & Omen laptops (e.g., AMD Ryzen 5 8645HS / 5600H paired with NVIDIA GeForce RTX 3050 / 4050 / 4060 Mobile).
* **Power Constraints**: Many Victus units ship with a **120W to 135W power adapter**. Subtracting ~20–25W for the motherboard, display, RAM, SSD, and Wi-Fi leaves only ~95–100W of total power budget split between the CPU and GPU.
* **Thermal Design Constraint**:
  * The HP Victus cooling system uses a **shared heatpipe topology** spanning across both the CPU and the discrete GPU before reaching the heatsink fins and exhaust fans.
  * In stock configuration, aggressive boosting from both the Zen 4 CPU (drawing 45W–54W at 5.0 GHz) and the RTX 3050 (drawing 50W–60W+ at high boost voltages) saturates the copper heatpipes.
  * Heat transfers between both chips, resulting in thermal throttling: CPU reaching **90°C–95°C+** and GPU reaching **84°C–87°C**.

### Target Thermal & Operational Goals
* **GPU Temperature**: Maintain between **70°C and 75°C** under sustained gaming/compute load.
* **CPU Temperature**: Maintain between **80°C and 85°C max**.
* **Acoustics & Longevity**: Eliminate thermal throttling stutters, reduce fan wear, and prolong silicon and power component lifespans without sacrificing frame pacing.

---

## 2. Technical Investigation & Feasibility

### A. Why Desktop Direct Wattage Sliders (`-pl`) Do Not Work
* Desktop GPUs accept direct wattage limits via `nvidia-smi -pl <watts>` or NVAPI power targets.
* Mobile laptop GPUs (GeForce RTX Mobile) have hardcoded VBIOS power limits. Calling `nvidia-smi -pl` returns:
  `"Changing power management limit is not supported for this GPU."`

### B. The 3 Control Vectors Available for Mobile NVIDIA GPUs

#### 1. GPU Core Clock Clamping (`nvidia-smi -lgc <min,max>`) — *Primary Control Vector*
* Power draw scales quadratically with voltage and linearly with frequency:  
  $$P \approx C \cdot V^2 \cdot f$$
* Stock RTX 3050 boosts up to ~1800–1950 MHz, requiring high voltage (0.95V–1.05V) and drawing 50W–60W+.
* Clamping the maximum core clock to **1400 MHz – 1475 MHz** forces the GPU to operate at its voltage efficiency floor (~0.75V), dropping power draw to **~32W–35W**.
* **Result**: Lowers GPU temps by **12°C–15°C** (down to ~68°C–73°C) with negligible real-world FPS loss (~2–4 FPS), while delivering substantially flatter frame times.
* Reset command: `nvidia-smi -rgc` restores stock factory boost behavior.

#### 2. HP Embedded Controller (EC) WMI TGP Policies — *Secondary Vector*
* Present in [OmenHwCtl.ps1](file:///d:/Projects/UTILITY%20SOFT/Victus/victus-deck/src-tauri/resources/OmenHwCtl.ps1):
  * `-MinGpuPower`: Base TGP only (disables Dynamic Boost / PPAB).
  * `-MedGpuPower`: Configurable TGP (cTGP) without PPAB.
  * `-MaxGpuPower`: Configurable TGP with PPAB (+10W to +15W boost).
* Setting `-MedGpuPower` or `-MinGpuPower` stops the EC from dumping extra dynamic wattage into the GPU during shared load.

#### 3. Dual-Sensor Fan Curve Coupling — *Thermal Evacuation Vector*
* Current [fan.rs](file:///d:/Projects/UTILITY%20SOFT/Victus/victus-deck/src-tauri/src/core/fan.rs) logic only evaluates `CPU Core Temp` and `APU Skin Temp`.
* Expanding the algorithm to incorporate `dGPU Core Temp`:
  $$\text{Effective Temp} = \max(\text{CPU Temp}, \text{GPU Temp})$$
  ensures fans proactively spin up to intermediate speeds (Levels 24–29, ~3600–4200 RPM) before the shared copper heatpipes heat-soak both chips.

---

## 3. Implementation Roadmap (TODO Checklist)

### Phase 1: Rust Backend Service (`src-tauri/src/core/`)
- [ ] **[NEW] `src-tauri/src/core/gpu.rs`**:
  - Implement `detect_nvidia_gpu() -> bool` (queries `where.exe nvidia-smi` or registry driver class).
  - Implement `get_gpu_telemetry() -> GpuTelemetry`:
    - Core Temperature (°C)
    - Hotspot / Memory Temperature (°C)
    - Power Consumption (W)
    - Core Clock & Memory Clock (MHz)
    - GPU & Memory Utilization (%)
    - Current Clock Lock status
  - Implement `set_gpu_clock_limit(min_mhz: u32, max_mhz: u32) -> Result<(), String>`:
    - Executes `nvidia-smi -lgc <min>,<max>` with hidden console window creation flags (`0x08000000`).
  - Implement `reset_gpu_clock_limit() -> Result<(), String>`:
    - Executes `nvidia-smi -rgc`.
  - Implement `set_gpu_tgp_mode(mode: &str) -> Result<(), String>`:
    - Interfaces with `OmenHwCtl.ps1` via `ps_session` (`-MinGpuPower`, `-MedGpuPower`, `-MaxGpuPower`).

### Phase 2: Fan Controller Integration (`src-tauri/src/core/fan.rs`)
- [ ] Extend `SmartFanConfig` and `SmartFanState` to accept an optional `gpu_temp: f64`.
- [ ] Add dual-trigger mode: Allow user to configure whether the curve drives off CPU, GPU, or `max(CPU, GPU)`.
- [ ] Add safety override trigger if GPU temperature reaches $\ge 84^\circ\text{C}$ (forces Level 34+).

### Phase 3: Tauri Commands & App State (`src-tauri/src/lib.rs`)
- [ ] Register new Tauri IPC handlers:
  - `get_gpu_telemetry`
  - `set_gpu_clock_limit`
  - `reset_gpu_clock_limit`
  - `set_gpu_tgp_mode`
- [ ] Update `AppConfig` struct to persist:
  - `gpu_clock_limit_enabled: bool`
  - `gpu_max_clock_mhz: u32`
  - `gpu_tgp_mode: String`
- [ ] Apply saved GPU clock and TGP limits during boot / fast-init sequence.

### Phase 4: Frontend Service & Types (`src/app/`)
- [ ] **[NEW] `src/app/gpu.service.ts`**:
  - Wrap Tauri IPC commands for GPU telemetry and clock clamping.
  - Expose reactive RxJS / Signal state for real-time telemetry polling.
- [ ] Update `src/app/presets.config.ts`:
  - Add "Cool Gaming" preset:
    - CPU TDP: `26W` (Temp limit: `82°C`)
    - GPU Clock Cap: `1425 MHz`
    - Fan Level: `28:28` or Smart Curve

### Phase 5: UI Components
- [ ] **GPU Power / Limiter Card** (in `cpu-power-panel` or dedicated hardware section):
  - Toggle: "GPU Frequency / Power Clamp"
  - Slider: Core Clock Limit (Range: `1100 MHz` to `1800 MHz`, default sweet spot: `1425 MHz`)
  - Mode selector: "Min TGP (Base)" / "Medium TGP" / "Max TGP (Dynamic Boost)"
  - Telemetry Pill: Live GPU Temp (°C), Live Power (W), Live Clock (MHz)
- [ ] **Monitor Strip & Widget Updates**:
  - Display live GPU temperature and wattage next to CPU stats.
- [ ] **Fan Curve Panel**:
  - Add toggle for "Coupled GPU Thermal Source".

---

## 4. Safety & Verification Plan

1. **Failure Tolerance**:
   - If `nvidia-smi` is not installed or execution fails (e.g. non-NVIDIA machine, Intel Arc, or Radeon dGPU), the backend must gracefully disable the module and report structured status without crashing or panicking.
2. **Crash & Shutdown Recovery**:
   - Register shutdown hook in `src-tauri/src/lib.rs` to invoke `nvidia-smi -rgc` on clean application exit so the GPU is not left stuck in a low clock state if the user uninstalls or disables the app.
3. **Thermal Validation**:
   - Stress test using Heaven / FurMark alongside CPU load to verify:
     - GPU max temperature stays $\le 75^\circ\text{C}$.
     - CPU max temperature stays $\le 85^\circ\text{C}$.
     - No system instability or driver resets.
