import { Component, inject, OnInit, OnDestroy, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { RyzenService } from './ryzen.service';
import DEFAULT_PROFILES from './config/presets.json';
import { SystemInfoService, SystemHardwareInfo } from './system-info.service';
import { FanCurveService } from './fan-curve.service';

// Modular Component Imports
import { NavRailComponent } from './components/nav-rail/nav-rail.component';
import { TopBarComponent } from './components/top-bar/top-bar.component';
import { StressBannerComponent } from './components/stress-banner/stress-banner.component';
import { MonitorStripComponent } from './components/monitor-strip/monitor-strip.component';
import { ProfilesDrawerComponent } from './components/profiles-drawer/profiles-drawer.component';
import { BezelStripsComponent } from './components/bezel-strips/bezel-strips.component';
import { FanControlComponent } from './components/fan-control/fan-control.component';
import { CPUPowerPanelComponent } from './components/cpu-power-panel/cpu-power-panel.component';
import { GpuPowerPanelComponent } from './components/gpu-power-panel/gpu-power-panel.component';
import { GpuService, DEFAULT_GPU_TELEMETRY, GpuTelemetry } from './gpu.service';
import { StressPanelComponent } from './components/stress-panel/stress-panel.component';
import { FooterStripComponent } from './components/footer-strip/footer-strip.component';
import { SettingsPanelComponent } from './components/settings-panel/settings-panel.component';
import { WidgetComponent } from './components/widget/widget.component';
import { FanCurvePanelComponent } from './components/fan-curve-panel/fan-curve-panel.component';
import { WarningModalComponent } from './components/warning-modal/warning-modal.component';
import { AboutPanelComponent } from './components/about-panel/about-panel.component';
import { SplashOverlayComponent } from './components/loader/splash-overlay.component';
import { ActionOverlayComponent } from './components/loader/action-overlay.component';
import { ConfirmDialogComponent } from './components/confirm-dialog/confirm-dialog.component';
import { ActionOverlayService } from './action-overlay.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    NavRailComponent,
    TopBarComponent,
    StressBannerComponent,
    MonitorStripComponent,
    ProfilesDrawerComponent,
    BezelStripsComponent,
    FanControlComponent,
    CPUPowerPanelComponent,
    GpuPowerPanelComponent,
    StressPanelComponent,
    FooterStripComponent,
    SettingsPanelComponent,
    WidgetComponent,
    FanCurvePanelComponent,
    WarningModalComponent,
    AboutPanelComponent,
    SplashOverlayComponent,
    ActionOverlayComponent,
    ConfirmDialogComponent
  ],
  template: `
    <ng-container *ngIf="isWidget; else fullAppShell">
      <app-widget></app-widget>
    </ng-container>

    <ng-template #fullAppShell>
      <app-splash-overlay [active]="isInitializing" [statusText]="initStatusText"></app-splash-overlay>

      <app-warning-modal
        *ngIf="showWarningModal"
        [systemInfo]="systemInfo"
        (accepted)="onWarningAccepted()"
        (exit)="onWarningExit()"
      ></app-warning-modal>

      <div class="app-shell">

        <!-- TOP BAR -->
        <app-top-bar 
          [statusText]="statusPillText"
          [activeProfileLabel]="activeProfileLabel"
          [activeToast]="activeToast"
          [cpuName]="cpuName"
          [unsavedChanges]="fanCurveDirty"
          [isAboutPage]="activePage === 'about'"
          [powerOnAc]="powerOnAc"
          [batteryPercent]="batteryPercent"
          [powerSourceLabel]="powerSourceLabel"
          (back)="changePage('quick')"
          (openSettings)="changePage('settings')"
        ></app-top-bar>

        <!-- MAIN CONTAINER -->
        <div class="main-container">

          <!-- LEFT: NAV RAIL -->
          <app-nav-rail *ngIf="activePage !== 'about'" [activePage]="activePage" (pageChange)="changePage($event)"></app-nav-rail>

          <div class="main-frame-body" [class.main-frame-body--blended]="activePage === 'about'">
            <!-- STRESS BANNER -->
            <app-stress-banner
              [active]="stressActive"
              [percent]="stressPercent"
              [remaining]="stressRemaining"
              (stop)="toggleStressTest()"
            ></app-stress-banner>

            <!-- MONITOR STRIP (Sticky Mode, maximized or fullscreen) -->
            <app-monitor-strip *ngIf="isStickyMonitor && activePage !== 'about'"
              [loading]="!cpuLimits || isRefreshingTelemetry"
              [metrics]="monitorMetrics"
              [peakFast]="peakFastPpt"
              [peakSlow]="peakSlowPpt"
              [peakTemp]="peakTemp"
              [dgpuBrand]="dgpuBrand"
              [compactMode]="activePage === 'fancurve' || activePage === 'settings'"
              (reset)="resetPeaks()"
              [isSticky]="true"
            ></app-monitor-strip>

            <!-- PROFILES DRAWER (Sticky Mode, maximized or fullscreen) -->
            <app-profiles-drawer *ngIf="isStickyMonitor && activePage === 'quick'"
              [loading]="!profiles || profiles.length === 0"
              [busy]="isProfilesBusy"
              [open]="profilesOpen"
              [currentProfile]="profileName"
              [profiles]="profiles"
              (selectProfile)="onSelectProfile($event)"
              (savePreset)="saveCustomPreset($event)"
              (deletePreset)="deleteCustomPreset($event)"
              (togglePin)="togglePresetPin($event)"
              [isSticky]="true"
            ></app-profiles-drawer>

            <!-- BEZEL RIBBONS: Profiles + Stress on right edge -->
            <app-bezel-strips
              [stressActive]="stressActive"
              (toggleStress)="toggleStressTest()"
              (toggleWidget)="toggleWidget()"
              (resetPeaks)="resetPeaks()"
            ></app-bezel-strips>

            <!-- VIEWPORT: SCROLLABLE PAGES -->
            <main class="viewport">
              <!-- MONITOR STRIP (Non-Sticky Scrollable Mode, when not maximized) -->
              <app-monitor-strip *ngIf="!isStickyMonitor && activePage !== 'about'"
                [loading]="!cpuLimits || isRefreshingTelemetry"
                [metrics]="monitorMetrics"
                [peakFast]="peakFastPpt"
                [peakSlow]="peakSlowPpt"
                [peakTemp]="peakTemp"
                [dgpuBrand]="dgpuBrand"
                [compactMode]="activePage === 'fancurve' || activePage === 'settings'"
                (reset)="resetPeaks()"
                [isSticky]="false"
                style="margin-bottom: 12px; display: block;"
              ></app-monitor-strip>

              <!-- PROFILES DRAWER (Non-Sticky Scrollable Mode, when not maximized) -->
              <app-profiles-drawer *ngIf="!isStickyMonitor && activePage === 'quick'"
                [loading]="!profiles || profiles.length === 0"
                [busy]="isProfilesBusy"
                [open]="profilesOpen"
                [currentProfile]="profileName"
                [profiles]="profiles"
                (selectProfile)="onSelectProfile($event)"
                (savePreset)="saveCustomPreset($event)"
                (deletePreset)="deleteCustomPreset($event)"
                (togglePin)="togglePresetPin($event)"
                [isSticky]="false"
                style="margin-bottom: 12px; display: block;"
              ></app-profiles-drawer>

              <!-- QUICK CONTROL PAGE: 3-COLUMN SIDE-BY-SIDE LAYOUT -->
              <div *ngIf="activePage === 'quick'" class="page-quick">
                <!-- FAN CONTROL (Column 1) -->
                <div class="quick-col quick-col--fan">
                  <app-fan-control
                    [loading]="isInitializing"
                    [busy]="isFanBusy"
                    [isHp]="systemInfo?.isHp ?? true"
                    [mode]="fanMode"
                    [level]="fanLevel"
                    (modeChange)="setFanMode($event)"
                    (levelChange)="fanLevel = $event"
                    (apply)="applyFan()"
                    (configureCurve)="changePage('fancurve')"
                  ></app-fan-control>
                </div>

                <!-- CPU POWER (Column 2) -->
                <div class="quick-col quick-col--cpu">
                  <app-cpu-power-panel
                    [loading]="isInitializing"
                    [busy]="isPowerBusy"
                    [mode]="cpuMode"
                    [tdp]="cpuTdp"
                    [isIntel]="systemInfo?.isIntel || false"
                    (tdpChange)="cpuTdp = $event; cpuMode = 'custom'; profileName = 'custom'"
                    [tempLimit]="cpuTempLimit"
                    (tempLimitChange)="cpuTempLimit = $event; cpuMode = 'custom'; profileName = 'custom'"
                    [skinTempLimit]="cpuSkinTempLimit"
                    (skinTempLimitChange)="cpuSkinTempLimit = $event; cpuMode = 'custom'; profileName = 'custom'"
                    (apply)="applyCustomTdp()"
                  ></app-cpu-power-panel>
                </div>

                <!-- GPU POWER (Column 3) -->
                <div class="quick-col quick-col--gpu" *ngIf="showGpuPanel">
                  <app-gpu-power-panel
                    [loading]="isInitializing"
                    [busy]="isGpuBusy"
                    [available]="gpuTelemetry.available"
                    [isHp]="systemInfo?.isHp ?? true"
                    [telemetry]="gpuTelemetry"
                    [clockLimitEnabled]="gpuClockLimitEnabled"
                    [clockLimitMhz]="gpuMaxClockMhz"
                    [tgpMode]="gpuTgpMode"
                    (clockLimitEnabledChange)="onGpuClampToggle($event)"
                    (clockLimitMhzChange)="gpuMaxClockMhz = $event"
                    (tgpModeChange)="onGpuTgpMode($event)"
                    (apply)="applyGpuClockLimit()"
                  ></app-gpu-power-panel>
                </div>
              </div>

              <!-- STRESS TEST DETAIL PAGE -->
              <app-stress-panel *ngIf="activePage === 'stress'"
                [stressActive]="stressActive"
                [stressDuration]="stressDuration"
                [stressTotal]="stressTotal"
                [stressSelectedDuration]="stressSelectedDuration"
                [stressSelectedIntensity]="stressSelectedIntensity"
                (selectDuration)="stressSelectedDuration = $event; stressTotal = $event"
                (selectIntensity)="stressSelectedIntensity = $event"
                (toggleStress)="toggleStressTest()"
              ></app-stress-panel>

              <!-- SYSTEM SETTINGS PAGE -->
              <app-settings-panel *ngIf="activePage === 'settings'" (showToast)="showToast($event.message, $event.type)"></app-settings-panel>

               <!-- FAN CURVE PANEL -->
              <app-fan-curve-panel *ngIf="activePage === 'fancurve'" (showToast)="showToast($event.message, $event.type)" (unsavedChanges)="fanCurveDirty = $event"></app-fan-curve-panel>

              <!-- ABOUT PANEL -->
              <app-about-panel *ngIf="activePage === 'about'" (showToast)="showToast($event.message, $event.type)"></app-about-panel>

            </main>

            <!-- FOOTER -->
            <app-footer-strip></app-footer-strip>
          </div>

        </div><!-- /main-container -->

      </div>

      <!-- Action Transitioning Loader Overlay -->
      <app-action-overlay [active]="actionOverlay.active" [message]="actionOverlay.message"></app-action-overlay>

      <!-- Custom Themed Confirmation Modal -->
      <app-confirm-dialog
        [isOpen]="confirmDialog.isOpen"
        [title]="confirmDialog.title"
        [message]="confirmDialog.message"
        [confirmText]="confirmDialog.confirmText"
        [cancelText]="confirmDialog.cancelText"
        [danger]="confirmDialog.danger"
        (confirmed)="onConfirmDialogConfirmed()"
        (cancelled)="onConfirmDialogCancelled()"
      ></app-confirm-dialog>
    </ng-template>
  `,
  styles: [`
    /* ─── RESET ─── */
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    button { font-family: inherit; cursor: pointer; }

    /* ─── ROOT SHELL: top bar + main container underneath ─── */
    .app-shell {
      display: flex;
      flex-direction: column;
      height: 100vh;
      overflow: hidden;
      background: #0f0f0f;
      color: #e0e0e0;
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      font-size: 13px;
    }

    /* ─── MAIN CONTAINER: left rail + main frame body ─── */
    .main-container {
      display: flex;
      flex-direction: row;
      flex: 1;
      min-width: 0;
      overflow: hidden;
      position: relative;
      background: #0d0d0d;
    }

    /* ─── MAIN INNER FRAME PANEL ─── */
    .main-frame-body {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-height: 0;
      background: #111111;
      border-top: 1px solid #222;
      border-left: 1px solid #222;
      border-top-left-radius: 14px;
      overflow: hidden;
      position: relative;
      transition: all 150ms ease;
      will-change: transform;
      transform: translateZ(0);
    }
    .main-frame-body--blended {
      border-top: none !important;
      border-left: none !important;
      border-top-left-radius: 0 !important;
      background: #0d0d0d !important;
    }

    /* ─── VIEWPORT ─── */
    .viewport {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      padding: 12px 48px 12px 14px;
    }
    .viewport::-webkit-scrollbar { width: 4px; }
    .viewport::-webkit-scrollbar-track { background: transparent; }
    .viewport::-webkit-scrollbar-thumb { background: #2a2a2a; border-radius: 9999px; }

    /* ─── QUICK PAGE 3-COLUMN SIDE-BY-SIDE LAYOUT ─── */
    .page-quick { display: flex; flex-direction: row; gap: 12px; align-items: stretch; width: 100%; max-height: 215px; }
    .quick-col { display: flex; flex-direction: column; }
    .quick-col--fan { flex: 1.25 1 0; min-width: 310px; max-width: 450px; }
    .quick-col--cpu { flex: 1 1 0; min-width: 200px; }
    .quick-col--gpu { flex: 1 1 0; min-width: 200px; }
    .quick-col app-fan-control,
    .quick-col app-cpu-power-panel,
    .quick-col app-gpu-power-panel { flex: 1; display: flex; flex-direction: column; height: 100%; }

    /* ─── TOASTER ─── */
    .toaster {
      position: fixed; bottom: 36px; left: 50%;
      transform: translateX(-50%);
      z-index: 1000; display: flex; flex-direction: column;
      gap: 8px; align-items: center; pointer-events: none;
    }
    @keyframes toast-in {
      from { opacity:0; transform: translateY(10px) scale(0.96); }
      to   { opacity:1; transform: translateY(0) scale(1); }
    }
    .toast {
      pointer-events: auto;
      display: flex; align-items: center; gap: 10px;
      background: rgba(22,22,24,0.94);
      border: 1px solid rgba(255,255,255,0.07);
      backdrop-filter: blur(16px);
      padding: 7px 18px; border-radius: 9999px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.5);
      animation: toast-in 0.3s cubic-bezier(0.34,1.56,0.64,1);
      white-space: nowrap;
    }
    .toast-icon {
      font-size: 11px; font-weight: 700;
      width: 16px; height: 16px; border-radius: 50%;
      display: flex; align-items: center; justify-content: center;
    }
    .toast-msg { font-size: 12px; font-weight: 500; color: #e0e0e0; }
    .toast--success .toast-icon { background: rgba(34,197,94,0.15); color: #22c55e; }
    .toast--error   .toast-icon { background: rgba(239,68,68,0.15);  color: #ef4444; }
    .toast--info    .toast-icon { background: rgba(59,130,246,0.15); color: #3b82f6; }

    @media (max-width: 580px) {
      .page-quick {
        flex-direction: column;
        align-items: stretch;
      }
      .quick-col--fan {
        flex: 1 1 auto;
        max-width: none;
        width: 100%;
      }
      .quick-col--cpu,
      .quick-col--gpu {
        min-width: 0;
        width: 100%;
      }
      .viewport {
        padding: 8px 14px 14px 14px;
      }
    }
  `]
})
export class AppComponent implements OnInit, OnDestroy {
  private ryzenService = inject(RyzenService);
  private gpuService = inject(GpuService);
  private fanCurveService = inject(FanCurveService);
  public actionOverlay = inject(ActionOverlayService);

  @ViewChild(FanCurvePanelComponent) fanCurvePanel?: FanCurvePanelComponent;
  @ViewChild(MonitorStripComponent) monitorStrip?: MonitorStripComponent;

  private systemInfoService = inject(SystemInfoService);

  // Custom Confirmation Dialog State
  confirmDialog = {
    isOpen: false,
    title: '',
    message: '',
    confirmText: 'Confirm',
    cancelText: 'Cancel',
    danger: false,
    action: null as (() => Promise<void> | void) | null
  };

  // Initialization & Loading State
  isInitializing = true;
  initStatusText = 'Initializing System Engine...';
  isRefreshingTelemetry = false;
  isFanBusy = false;
  isPowerBusy = false;
  isGpuBusy = false;
  isProfilesBusy = false;

  // Warnings and Compatibility
  showWarningModal = false;
  systemInfo: SystemHardwareInfo | null = null;

  // Navigation
  activePage: 'quick' | 'stress' | 'settings' | 'fancurve' | 'about' = 'quick';
  fanCurveDirty = false;
  isWidget = false;
  profilesOpen = true;
  cpuName = '';
  dgpuBrand = 'UNKNOWN';
  gpuTelemetry: GpuTelemetry = { ...DEFAULT_GPU_TELEMETRY };
  powerOnAc = true;
  batteryPercent = 255;
  powerSourceLabel = 'Unknown';
  acDcAutoSwitchEnabled = false;
  gpuClockLimitEnabled = false;
  gpuMaxClockMhz = 1425;
  gpuTgpMode: '' | 'min' | 'med' | 'max' = '';
  isStickyMonitor = true;

  // Fan state
  fanLevel = 30;
  fanEnabled = true;
  profileFan = 30;

  // Profile
  profileName = '';

  // CPU state
  cpuTdp = 35;
  cpuTempLimit = 90;
  cpuSkinTempLimit = 56;
  cpuMode: 'performance' | 'balanced' | 'silent' | 'custom' | 'bed' = 'bed';
  cpuLimits: any = null;
  cpuErrorMsg = '';

  // Peak tracking for monitor strip
  peakFastPpt = 0;
  peakSlowPpt = 0;
  peakTemp = 0;
  peakStapm = 0;

  // Stress state
  stressActive = false;
  stressDuration = 0;
  stressTotal = 60;
  stressSelectedDuration = 60;
  stressSelectedIntensity = 'Heavy';
  private stressTimerInterval: any = null;

  // Toast
  toasts: { message: string; type: 'success' | 'error' | 'info'; id: number }[] = [];
  activeToast: any = null;
  private toastIdCounter = 0;
  private pollInterval: any;

  readonly durationPresets = [
    { label: '30s', value: 30 },
    { label: '1 min', value: 60 },
    { label: '5 min', value: 300 },
    { label: '10 min', value: 600 },
    { label: '30 min', value: 1800 }
  ];
  readonly intensityPresets = ['Light', 'Medium', 'Heavy', 'Maximum'];
  readonly threadCores = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];

  profiles: any[] = [...DEFAULT_PROFILES.map(p => ({ ...p }))];

  // ── Getters ──

  get monitorMetrics() {
    const limits = this.cpuLimits;
    return {
      fastPpt: limits?.fast_value ?? 0,
      fastPptLimit: limits?.fast_limit ?? 0,
      slowPpt: limits?.slow_value ?? 0,
      slowPptLimit: limits?.slow_limit ?? 0,
      slowTime: limits?.slow_time ?? 0,
      temp: limits?.tctl_value ?? 0,
      tempLimit: limits?.tctl_limit ?? 0,
      stapm: limits?.stapm_value ?? 0,
      stapmLimit: limits?.stapm_limit ?? 0,
      stapmTime: limits?.stapm_time ?? 0,
      apuSkin: limits?.apu_skin_value ?? 0,
      apuSkinLimit: limits?.apu_skin_limit ?? 0,
      dgpuSkin: limits?.dgpu_skin_value ?? 0,
      dgpuSkinLimit: limits?.dgpu_skin_limit ?? 0,
      gpuTemp: this.gpuTelemetry?.temperature_c ?? 0,
      gpuPower: this.gpuTelemetry?.power_w ?? 0,
      gpuClock: this.gpuTelemetry?.core_clock_mhz ?? 0,
      gpuAvailable: this.gpuTelemetry?.available ?? false,
      powerOnAc: this.powerOnAc,
      batteryPercent: this.batteryPercent,
      powerSourceLabel: this.powerSourceLabel,
      activeFanLevel: limits?.smart_fan_active_level ?? 0
    };
  }

  get showGpuPanel(): boolean {
    if (this.dgpuBrand === 'NVIDIA') return true;
    if (this.gpuTelemetry.available) return true;
    if (this.gpuTelemetry.name?.toUpperCase().includes('NVIDIA')) return true;
    if (this.gpuTelemetry.message?.toLowerCase().includes('nvidia')) return true;
    return false;
  }

  get statusPillText(): string {
    const label = this.cpuMode === 'bed' ? 'Bed Mode' : this.cpuMode.toUpperCase();
    const temp = this.cpuLimits?.tctl_value ? `${Math.round(this.cpuLimits.tctl_value)}°C` : '--°C';
    return `${label} · ${this.cpuTdp}W · ${temp}`;
  }

  get activeProfileLabel(): string {
    const p = this.profiles.find(item => item.name === this.profileName);
    if (p) return p.label;
    if (this.profileName === 'custom') return 'Custom';
    return 'Manual';
  }

  get stressPercent(): number {
    if (!this.stressTotal) return 0;
    return Math.min((this.stressDuration / this.stressTotal) * 100, 100);
  }

  get stressRemaining(): string {
    const r = Math.max(this.stressTotal - this.stressDuration, 0);
    const m = Math.floor(r / 60), s = r % 60;
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
  }

  /** Position-based fill for fan slider (level 8–39) */
  get fanSliderFill(): string {
    return `${((this.fanLevel - 8) / 31) * 100}%`;
  }

  /** Position-based fill for TDP slider (8–55W) */
  get tdpSliderFill(): string {
    return `${((this.cpuTdp - 8) / 47) * 100}%`;
  }

  // ── Helpers ──

  changePage(page: 'quick' | 'stress' | 'settings' | 'fancurve' | 'about') {
    this.activePage = page;
    this.fanCurveDirty = false;
    if (page === 'quick') {
      this.applyProfileCurveBindings();
    }
  }

  getFormattedTimestamp(): string {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  }

  private scheduledExportInterval: any = null;

  async initScheduledLogExport() {
    if (this.scheduledExportInterval) {
      clearInterval(this.scheduledExportInterval);
      this.scheduledExportInterval = null;
    }

    try {
      const config = await invoke<any>('get_app_config');
      if (config) {
        const schedule = config.logExportSchedule;
        if (schedule && schedule !== 'disabled') {
          // Check immediately on startup
          await this.checkScheduledLogExport();
          // Then check every 1 minute
          this.scheduledExportInterval = setInterval(async () => {
            await this.checkScheduledLogExport();
          }, 60000);
        }
      }
    } catch (e) {
      console.error('Failed to init scheduled log export:', e);
    }
  }

  async checkScheduledLogExport() {
    try {
      const config = await invoke<any>('get_app_config');
      if (!config) return;
      const schedule = config.logExportSchedule;
      if (!schedule || schedule === 'disabled') return;

      let intervalHours = 1;
      if (schedule === '6h') {
        intervalHours = 6;
      } else if (schedule === '24h') {
        intervalHours = 24;
      } else if (schedule === 'custom') {
        intervalHours = config.customLogExportHours;
        if (intervalHours === undefined || intervalHours === null) {
          intervalHours = 1;
        }
      }

      const ms = intervalHours * 3600000;
      const lastTimeStr = localStorage.getItem('last_scheduled_export_time');
      const lastTime = lastTimeStr ? parseInt(lastTimeStr, 10) : 0;
      const now = Date.now();

      if (now - lastTime >= ms) {
        await this.runScheduledLogExport(now);
      }
    } catch (e) {
      console.error('Failed checking scheduled log export:', e);
    }
  }

  async runScheduledLogExport(timestamp: number) {
    try {
      localStorage.setItem('last_scheduled_export_time', String(timestamp));
      const timestampStr = this.getFormattedTimestamp();
      const res = await invoke<string>('export_debug_logs', { isScheduled: true, timestamp: timestampStr });
      console.log('[Scheduled Exporter] Exported to:', res);
      window.dispatchEvent(new Event('refresh_last_export_time'));
    } catch (e) {
      console.error('[Scheduled Exporter Error]', e);
    }
  }

  async syncSettingsWithRust() {
    try {
      const config = await invoke<any>('get_app_config');
      if (config && config.exportOnShutdown !== undefined) {
        await invoke('set_export_on_shutdown', { enabled: config.exportOnShutdown });
      }
    } catch (e) {
      console.error('Failed to sync settings with Rust on startup', e);
    }
  }

  metricPct(val: number, limit: number): number {
    if (!limit) return 0;
    return Math.min(Math.round((val / limit) * 100), 100);
  }

  metricColor(val: number, limit: number): string {
    const pct = this.metricPct(val, limit);
    if (pct < 70) return '#22c55e';
    if (pct < 90) return '#f59e0b';
    return '#ef4444';
  }

  resetPeaks() {
    this.isRefreshingTelemetry = true;
    this.peakFastPpt = 0;
    this.peakSlowPpt = 0;
    this.peakTemp = 0;
    this.peakStapm = 0;
    this.monitorStrip?.resetGraph();
    if (this.activePage === 'fancurve' && this.fanCurvePanel) {
      this.fanCurvePanel.discardChanges();
    } else {
      this.showToast('Peak telemetry & graph history reset!', 'success');
    }
    setTimeout(() => {
      this.isRefreshingTelemetry = false;
    }, 350);
  }

  // ── Lifecycle ──

  async ngOnInit() {
    const urlParams = new URLSearchParams(window.location.search);
    this.isWidget = urlParams.get('window') === 'widget';

    if (this.isWidget) {
      this.isInitializing = false;
      return;
    }

    const initStartTime = Date.now();

    try {
      this.initStatusText = 'Detecting Hardware Engine & System...';
      this.systemInfo = await this.systemInfoService.getSystemInfo();
      const accepted = localStorage.getItem('ntk_disclaimer_accepted') === 'true';
      this.showWarningModal = !accepted || !this.systemInfo?.isHp;
    } catch (e) {
      console.error('Failed to query system compatibility:', e);
    }

    // Initialize and track sticky behavior based on window state
    this.updateStickyBehavior();
    window.addEventListener('resize', () => {
      this.updateStickyBehavior();
    });

    try {
      const win = getCurrentWebviewWindow();
      win.listen('tauri://resize', () => {
        this.updateStickyBehavior();
      });
      win.listen('tauri://maximize', () => {
        this.updateStickyBehavior();
      });
      win.listen('tauri://unmaximize', () => {
        this.updateStickyBehavior();
      });
      win.listen('tauri://focus', () => {
        this.onWindowFocusReopen();
      });
      win.listen<any>('profile_applied', (event) => {
        this.syncFromAppliedProfile(event.payload, event.payload?.source === 'power-source');
      });
    } catch (e) {
      console.error('Failed to listen to tauri window events', e);
    }

    this.initStatusText = 'Starting Telemetry & Hardware Drivers...';
    await this.refreshGpuDiscovery();
    await this.refreshPowerStatus();
    await this.loadAcDcSettingsFromConfig();
    this.startCpuStatusPolling();
    this.checkStressStatus();

    this.initStatusText = 'Loading System Profiles & Configuration...';
    await this.loadPresets();
    await this.loadBackendConfig();
    await this.syncMinimizeToTray();

    this.initStatusText = 'Synchronizing Thermal Fan Curves...';
    await this.fanCurveService.syncWithBackend();
    await this.syncSettingsWithRust();

    await this.initScheduledLogExport();
    window.addEventListener('sync_log_schedule', async () => {
      await this.initScheduledLogExport();
    });

    // Guarantee a minimum splash duration (450ms) for visual smoothness
    const elapsed = Date.now() - initStartTime;
    const delay = Math.max(0, 450 - elapsed);
    setTimeout(() => {
      this.isInitializing = false;
    }, delay);
  }

  onWindowFocusReopen() {
    // Pre-warm sticky layout synchronously so Angular renders the correct layout
    // immediately on focus, before the async isMaximized() resolves.
    // This eliminates the ~15px downward shift visible on window restore.
    this.isStickyMonitor = window.innerHeight >= 500 || window.innerWidth > 720;
    this.updateStickyBehavior();
    this.isRefreshingTelemetry = true;
    this.pollCpuStatus().finally(() => {
      setTimeout(() => {
        this.isRefreshingTelemetry = false;
      }, 300);
    });
  }

  async loadAcDcSettingsFromConfig() {
    try {
      const config = await invoke<any>('get_app_config');
      this.acDcAutoSwitchEnabled = config?.acDcAutoSwitch ?? false;
    } catch (e) {
      console.error('Failed to load AC/DC settings', e);
    }
  }

  async loadBackendConfig() {
    try {
      const config = await invoke<any>('get_app_config');
      if (config) {
        this.profileName = config.activeProfileName || '';
        this.cpuTdp = config.customTdp ?? 35;
        this.cpuTempLimit = config.customTempLimit ?? 80;
        this.cpuSkinTempLimit = config.customSkinTempLimit ?? 56;
        this.fanLevel = config.fanLevel ?? 30;
        this.fanEnabled = config.fanEnabled ?? false;
        this.gpuClockLimitEnabled = config.gpuClockLimitEnabled ?? false;
        this.gpuMaxClockMhz = config.gpuMaxClockMhz ?? 1425;
        this.gpuTgpMode = config.gpuTgpMode || '';

        this.acDcAutoSwitchEnabled = config.acDcAutoSwitch ?? false;

        // Find if this is a standard profile to align the cpuMode
        const p = this.profiles.find(item => item.name === this.profileName);
        if (p) {
          this.cpuMode = (p.isCustom ? 'custom' : p.name) as any;
        } else if (this.profileName === 'custom') {
          this.cpuMode = 'custom';
        } else if (this.profileName) {
          this.cpuMode = 'custom';
        } else {
          this.cpuMode = 'bed';
        }
      }
    } catch (e) {
      console.error('Failed to load backend config in app component', e);
    }
  }

  async saveActiveProfileConfig() {
    try {
      const currentConfig = await invoke<any>('get_app_config');
      const mergedConfig = {
        ...currentConfig,
        activeProfileName: this.profileName,
        customTdp: this.cpuTdp,
        customTempLimit: this.cpuTempLimit,
        customSkinTempLimit: this.cpuSkinTempLimit,
        fanLevel: this.fanLevel,
        fanEnabled: this.fanEnabled,
        gpuClockLimitEnabled: this.gpuClockLimitEnabled,
        gpuMaxClockMhz: this.gpuMaxClockMhz,
        gpuTgpMode: this.gpuTgpMode
      };
      await invoke('save_app_config', { config: mergedConfig });
    } catch (e) {
      console.error('Failed to save active profile config', e);
    }
  }

  async updateStickyBehavior() {
    try {
      const win = getCurrentWebviewWindow();
      const maximized = await win.isMaximized();
      const fullscreen = await win.isFullscreen();
      this.isStickyMonitor = maximized || fullscreen || window.innerHeight >= 500;
    } catch (e) {
      this.isStickyMonitor = window.innerWidth > 720;
    }
  }

  async syncMinimizeToTray() {
    try {
      const config = await invoke<any>('get_app_config');
      if (config && config.minimizeToTray !== undefined) {
        await invoke('set_minimize_to_tray', { enabled: config.minimizeToTray });
      }
    } catch (e) {
      console.error('Failed to sync minimize to tray on startup', e);
    }
  }

  ngOnDestroy() {
    if (this.pollInterval) clearInterval(this.pollInterval);
    if (this.stressTimerInterval) clearInterval(this.stressTimerInterval);
    if (this.stressActive) this.ryzenService.stopCpuStress();
    if (this.scheduledExportInterval) {
      clearInterval(this.scheduledExportInterval);
    }
  }

  // ── Toast ──

  showToast(message: string, type: 'success' | 'error' | 'info' = 'success') {
    const id = this.toastIdCounter++;
    const toast = { message, type, id };
    this.toasts.push(toast);
    this.activeToast = toast;
    setTimeout(() => {
      this.toasts = this.toasts.filter(t => t.id !== id);
      if (this.activeToast?.id === id) {
        this.activeToast = null;
      }
    }, 4500);
  }

  // ── CPU polling ──

  startCpuStatusPolling() {
    this.pollCpuStatus();
    this.pollInterval = setInterval(() => { this.pollCpuStatus(); }, 2000);
  }

  private applyGpuFieldsFromPoll(data: any) {
    if (!data) return;
    if (data.dgpu_brand !== undefined && data.dgpu_brand !== null) {
      this.dgpuBrand = data.dgpu_brand;
    }
    if (data.gpu) {
      this.gpuTelemetry = { ...DEFAULT_GPU_TELEMETRY, ...data.gpu };
      this.gpuService.latestTelemetry = this.gpuTelemetry;
    }
    this.applyPowerFieldsFromPoll(data);
  }

  private applyPowerFieldsFromPoll(data: any) {
    if (data.on_ac !== undefined && data.on_ac !== null) {
      this.powerOnAc = !!data.on_ac;
    }
    if (data.battery_percent !== undefined && data.battery_percent !== null) {
      this.batteryPercent = Number(data.battery_percent);
    }
    if (data.power_source_label) {
      this.powerSourceLabel = data.power_source_label;
    }
  }

  async refreshPowerStatus() {
    try {
      const status = await invoke<{
        onAc: boolean;
        batteryPercent: number;
        sourceLabel?: string;
      }>('get_power_status');
      if (status) {
        this.powerOnAc = !!status.onAc;
        this.batteryPercent = status.batteryPercent ?? 255;
        if (status.sourceLabel) {
          this.powerSourceLabel = status.sourceLabel;
        } else {
          this.powerSourceLabel = this.powerOnAc ? 'AC' : 'Battery';
        }
      }
    } catch (e) {
      console.error('get_power_status failed', e);
    }
  }

  async refreshGpuDiscovery() {
    try {
      const telemetry = await this.gpuService.getTelemetry();
      this.gpuTelemetry = { ...DEFAULT_GPU_TELEMETRY, ...telemetry };
    } catch (e) {
      console.error('GPU discovery failed', e);
    }
    try {
      const res = await this.ryzenService.getStatus();
      if (res.data) {
        this.applyGpuFieldsFromPoll(res.data);
      }
    } catch (e) {
      console.error('GPU brand probe via get_cpu_status failed', e);
    }
  }

  async pollCpuStatus() {
    const res = await this.ryzenService.getStatus();
    this.applyGpuFieldsFromPoll(res.data);
    if (res.success && res.data) {
      this.cpuLimits = res.data;
      this.cpuErrorMsg = '';
      if (this.cpuLimits.smart_fan_enabled && this.cpuLimits.smart_fan_active_level !== undefined) {
        this.fanLevel = this.cpuLimits.smart_fan_active_level;
        this.fanEnabled = true;
      }
      if (res.data.cpu_name !== undefined && res.data.cpu_name !== null) {
        this.cpuName = res.data.cpu_name;
      }
      // Update peak values from real-time sensors with explicit null guards
      if (this.cpuLimits.fast_value !== undefined && this.cpuLimits.fast_value !== null && this.cpuLimits.fast_value > this.peakFastPpt) {
        this.peakFastPpt = Math.round(this.cpuLimits.fast_value);
      }
      if (this.cpuLimits.slow_value !== undefined && this.cpuLimits.slow_value !== null && this.cpuLimits.slow_value > this.peakSlowPpt) {
        this.peakSlowPpt = Math.round(this.cpuLimits.slow_value);
      }
      if (this.cpuLimits.tctl_value !== undefined && this.cpuLimits.tctl_value !== null && this.cpuLimits.tctl_value > this.peakTemp) {
        this.peakTemp = Math.round(this.cpuLimits.tctl_value);
      }
      if (this.cpuLimits.stapm_value !== undefined && this.cpuLimits.stapm_value !== null && this.cpuLimits.stapm_value > this.peakStapm) {
        this.peakStapm = Math.round(this.cpuLimits.stapm_value);
      }
      // Sync tempLimit from active core throttle target only if not in custom mode
      if (this.cpuMode !== 'custom' && this.cpuLimits.tctl_limit !== undefined && this.cpuLimits.tctl_limit !== null && this.cpuLimits.tctl_limit >= 50) {
        this.cpuTempLimit = Math.round(this.cpuLimits.tctl_limit);
      }
      if (this.cpuMode !== 'custom' && this.cpuLimits.apu_skin_limit !== undefined && this.cpuLimits.apu_skin_limit !== null && this.cpuLimits.apu_skin_limit >= 35) {
        this.cpuSkinTempLimit = Math.round(this.cpuLimits.apu_skin_limit);
      }
    } else {
      this.cpuLimits = null;
      this.cpuErrorMsg = res.message || 'RyzenAdj requires Administrator privileges.';
    }
  }

  // ── CPU mode ──

  async applyCpuMode(mode: 'performance' | 'balanced' | 'silent' | 'bed') {
    const label = mode === 'bed' ? 'Bed Mode' : mode.toUpperCase();
    this.showToast(`Calibrating for ${label}...`, 'info');

    this.isPowerBusy = true;
    this.cpuMode = mode;
    if (mode === 'performance') this.cpuTdp = 55;
    else if (mode === 'balanced' || mode === 'bed') this.cpuTdp = 35;
    else if (mode === 'silent') this.cpuTdp = 15;

    try {
      const res = await this.ryzenService.setMode(mode);
      if (res.success) {
        await new Promise(resolve => setTimeout(resolve, 600));
        this.showToast(`CPU Mode → ${label}`, 'success');
        this.pollCpuStatus();
        await this.saveActiveProfileConfig();
      } else {
        this.showToast(res.message || 'Failed to set CPU mode.', 'error');
      }
    } finally {
      this.isPowerBusy = false;
    }
  }

  async applyCustomTdp() {
    this.showToast('Adjusting thermal limits...', 'info');

    this.isPowerBusy = true;
    this.cpuMode = 'custom';
    if (this.cpuTdp < 8) this.cpuTdp = 8;
    if (this.cpuTdp > 55) this.cpuTdp = 55;
    if (this.cpuTempLimit < 50) this.cpuTempLimit = 50;
    if (this.cpuTempLimit > 95) this.cpuTempLimit = 95;
    if (this.cpuSkinTempLimit < 35) this.cpuSkinTempLimit = 35;
    if (this.cpuSkinTempLimit > 65) this.cpuSkinTempLimit = 65;
    try {
      const res = await this.ryzenService.setTdp(this.cpuTdp, this.cpuTempLimit, this.cpuSkinTempLimit);
      if (res.success) {
        await new Promise(resolve => setTimeout(resolve, 600));
        this.showToast(`Limits set: TDP ${this.cpuTdp}W · Core ${this.cpuTempLimit}°C · Skin ${this.cpuSkinTempLimit}°C`, 'success');
        this.pollCpuStatus();
        await this.saveActiveProfileConfig();
      } else {
        this.showToast(res.message || 'Failed to set limits.', 'error');
      }
    } finally {
      this.isPowerBusy = false;
    }
  }

  async onGpuClampToggle(enabled: boolean) {
    this.gpuClockLimitEnabled = enabled;
    await this.applyGpuClockLimit();
  }

  async applyGpuClockLimit() {
    if (!this.gpuTelemetry.available && this.dgpuBrand !== 'NVIDIA') {
      this.showToast('NVIDIA GPU not available.', 'error');
      return;
    }

    this.isGpuBusy = true;
    try {
      if (this.gpuMaxClockMhz < 1100) this.gpuMaxClockMhz = 1100;
      if (this.gpuMaxClockMhz > 1800) this.gpuMaxClockMhz = 1800;

      const res = this.gpuClockLimitEnabled
        ? await this.gpuService.setClockLimit(this.gpuMaxClockMhz)
        : await this.gpuService.resetClockLimit();

      if (res.success) {
        if (res.data) this.gpuTelemetry = res.data;
        this.showToast(
          this.gpuClockLimitEnabled
            ? `GPU clock clamped to ${this.gpuMaxClockMhz} MHz`
            : 'GPU clock clamp reset to stock boost',
          'success'
        );
        await this.saveActiveProfileConfig();
        this.pollCpuStatus();
      } else {
        this.showToast(res.message || 'Failed to update GPU clock clamp.', 'error');
      }
    } finally {
      this.isGpuBusy = false;
    }
  }

  async onGpuTgpMode(mode: 'min' | 'med' | 'max') {
    this.gpuTgpMode = mode;
    this.isGpuBusy = true;
    try {
      const res = await this.gpuService.setTgpMode(mode);
      if (res.success) {
        if (res.data) this.gpuTelemetry = res.data;
        const label = mode === 'min' ? 'Min (Base TGP)' : mode === 'med' ? 'Med (cTGP)' : 'Max (Dynamic Boost)';
        this.showToast(`GPU TGP → ${label}`, 'success');
        await this.saveActiveProfileConfig();
      } else {
        this.showToast(res.message || 'Failed to set GPU TGP mode.', 'error');
      }
    } finally {
      this.isGpuBusy = false;
    }
  }

  // ── Fan ──

  getRpm(level: number): number {
    if (level === 8) return 800;
    if (level === 9) return 1200;
    if (level >= 10 && level <= 19) return 1600 + (level - 10) * 100;
    if (level === 29) return 4200;
    if (level >= 20 && level <= 28) return 3200 + (level - 20) * 100;
    if (level >= 30) return 4800 + (level - 30) * 100;
    return 800;
  }

  getPercent(level: number): number {
    return Math.round((this.getRpm(level) / 5700) * 100);
  }

  async applyFan() {
    this.showToast(this.fanEnabled ? 'Calibrating fan velocity...' : 'Reverting fan to system control...', 'info');

    this.isFanBusy = true;
    let level: string;
    if (this.fanEnabled) {
      const padded = String(this.fanLevel).padStart(2, '0');
      level = `${padded}:${padded}`;
    } else {
      level = '0:0';
    }
    try {
      const res = await invoke<string>('set_fan_mode', { mode: level });
      console.log(`[Fan] ${res}`);
      await new Promise(resolve => setTimeout(resolve, 600));
      this.showToast(this.fanEnabled ? `Fan → ${this.getRpm(this.fanLevel)} RPM` : 'Fan → Auto', 'success');
      await this.saveActiveProfileConfig();
    } catch (err) {
      this.showToast(`Failed to set fan: ${err}`, 'error');
    } finally {
      this.isFanBusy = false;
    }
  }

  get fanMode(): 'hp-auto' | 'smart-auto' | 'manual' {
    if (this.cpuLimits?.smart_fan_enabled) {
      return 'smart-auto';
    }
    return this.fanEnabled ? 'manual' : 'hp-auto';
  }

  async setFanMode(mode: 'hp-auto' | 'smart-auto' | 'manual') {
    if (mode === 'hp-auto') {
      this.fanEnabled = false;
      await this.fanCurveService.setEnabled(false);
      await this.applyFan();
    } else if (mode === 'smart-auto') {
      this.fanEnabled = true;
      await this.fanCurveService.setEnabled(true);
      await this.saveActiveProfileConfig();
    } else if (mode === 'manual') {
      this.fanEnabled = true;
      await this.fanCurveService.setEnabled(false);
      await this.applyFan();
    }
  }

  async toggleFanControl() {
    if (this.fanMode === 'hp-auto') {
      await this.setFanMode('manual');
    } else {
      await this.setFanMode('hp-auto');
    }
  }

  // ── Profiles ──

  selectProfile(name: string) {
    this.profileName = name;
    const p = this.profiles.find(item => item.name === name);
    if (p) {
      // Sync fan level from profile definition
      this.fanLevel = p.fanLevel;
    }
  }

  async applyProfile() {
    if (!this.profileName) { this.showToast('Please select a profile first.', 'error'); return; }
    try {
      const res = await invoke<string>('run_profile', { profile: this.profileName.toLowerCase() });
      console.log(`[Profile] ${res}`);
      this.showToast(`Profile '${this.profileName}' applied`, 'success');
    } catch (err) {
      this.showToast(`Failed to apply profile: ${err}`, 'error');
    }
  }

  async loadPresets() {
    try {
      const dataStr = await this.ryzenService.loadCustomPresets();
      const custom = JSON.parse(dataStr || '[]');

      const standardPinsStr = localStorage.getItem('pinned_standard_presets');
      const standardPins = JSON.parse(standardPinsStr || '[]');

      this.profiles = [...DEFAULT_PROFILES.map(p => ({ ...p }))];

      for (const p of this.profiles) {
        if (standardPins.includes(p.name)) {
          p.isPinned = true;
        }
      }

      if (Array.isArray(custom)) {
        for (const p of custom) {
          this.profiles.push(p);
        }
      }
      await this.applyProfileCurveBindings();
    } catch (err) {
      console.error('Failed to load custom presets', err);
    }
  }

  openConfirmDialog(opts: {
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    danger?: boolean;
    action: () => Promise<void> | void;
  }) {
    this.confirmDialog = {
      isOpen: true,
      title: opts.title,
      message: opts.message,
      confirmText: opts.confirmText ?? 'Confirm',
      cancelText: opts.cancelText ?? 'Cancel',
      danger: opts.danger ?? false,
      action: opts.action
    };
  }

  async onConfirmDialogConfirmed() {
    const action = this.confirmDialog.action;
    this.confirmDialog.isOpen = false;
    this.confirmDialog.action = null;
    if (action) {
      await action();
    }
  }

  onConfirmDialogCancelled() {
    this.confirmDialog.isOpen = false;
    this.confirmDialog.action = null;
  }

  async saveCustomPreset(name: string) {
    if (!name) return;
    const trimmed = name.trim();
    if (!trimmed) return;

    const activeMode = this.fanMode;
    let fanModeStr = 'manual';
    let fanLabelStr = `${this.getRpm(this.fanLevel)} RPM`;

    if (activeMode === 'smart-auto') {
      fanModeStr = 'smart';
      fanLabelStr = 'Smart Curve';
    } else if (activeMode === 'hp-auto') {
      fanModeStr = 'auto';
      fanLabelStr = 'HP Auto';
    }

    const existingIndex = this.profiles.findIndex(p => p.label.toLowerCase() === trimmed.toLowerCase() && p.isCustom);

    let presetObj: any;
    if (existingIndex !== -1) {
      presetObj = this.profiles[existingIndex];
      presetObj.powerLimit = this.cpuTdp;
      presetObj.fan = fanModeStr;
      presetObj.fanLevel = this.fanLevel;
      presetObj.fanLabel = fanLabelStr;
      presetObj.tempLimit = this.cpuTempLimit;
      presetObj.skinTempLimit = this.cpuSkinTempLimit;
    } else {
      const id = 'custom_' + Date.now();
      presetObj = {
        name: id,
        powerLimit: this.cpuTdp,
        fan: fanModeStr,
        fanLevel: this.fanLevel,
        fanLabel: fanLabelStr,
        label: trimmed,
        isCustom: true,
        tempLimit: this.cpuTempLimit,
        skinTempLimit: this.cpuSkinTempLimit
      };
      this.profiles.push(presetObj);
    }

    const customOnly = this.profiles.filter(p => p.isCustom);
    this.actionOverlay.show(`Saving preset '${trimmed}'...`);
    try {
      await this.ryzenService.saveCustomPresets(JSON.stringify(customOnly));
      this.showToast(`Preset '${trimmed}' saved successfully!`, 'success');
      this.profileName = presetObj.name;
    } catch (err) {
      this.showToast(`Failed to save preset: ${err}`, 'error');
    } finally {
      await this.actionOverlay.hide(250);
    }
  }

  deleteCustomPreset(name: string) {
    const p = this.profiles.find(item => item.name === name);
    if (!p) return;

    this.openConfirmDialog({
      title: 'Delete Custom Preset',
      message: `Are you sure you want to delete '${p.label}'? Any AC/Battery auto-switch rules using this preset will be reset.`,
      confirmText: 'Delete Preset',
      danger: true,
      action: async () => {
        await this.performDeleteCustomPreset(name, p.label);
      }
    });
  }

  async performDeleteCustomPreset(name: string, label: string) {
    this.actionOverlay.show(`Deleting '${label}'...`);
    this.profiles = this.profiles.filter(item => item.name !== name);
    if (this.profileName === name) {
      this.profileName = '';
      this.cpuMode = 'custom';
    }

    const customOnly = this.profiles.filter(p => p.isCustom);
    try {
      await this.ryzenService.saveCustomPresets(JSON.stringify(customOnly));

      // Clean up config if this preset was assigned to AC/DC or active or fan bindings
      try {
        const config = await invoke<any>('get_app_config');
        if (config) {
          let dirty = false;
          if (config.acProfileName === name) {
            config.acProfileName = 'table';
            dirty = true;
          }
          if (config.batteryProfileName === name) {
            config.batteryProfileName = 'battery';
            dirty = true;
          }
          if (config.activeProfileName === name) {
            config.activeProfileName = 'table';
            dirty = true;
          }
          if (config.profileFanBindings && config.profileFanBindings[name]) {
            delete config.profileFanBindings[name];
            dirty = true;
          }
          if (dirty) {
            await invoke('save_app_config', { config });
          }
        }
      } catch (cfgErr) {
        console.error('Failed to clean up app config on preset deletion:', cfgErr);
      }

      this.showToast(`Preset '${label}' deleted successfully!`, 'info');
      try {
        const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
        const widgetWin = await WebviewWindow.getByLabel('widget');
        if (widgetWin) {
          await widgetWin.emit('profiles_changed');
        }
      } catch (e) {
        console.error(e);
      }
    } catch (err) {
      this.showToast(`Failed to delete preset: ${err}`, 'error');
    } finally {
      await this.actionOverlay.hide(250);
    }
  }

  async togglePresetPin(name: string) {
    const p = this.profiles.find(item => item.name === name);
    if (!p) return;
    p.isPinned = !p.isPinned;

    const standardPins = this.profiles.filter(item => !item.isCustom && item.isPinned).map(item => item.name);
    localStorage.setItem('pinned_standard_presets', JSON.stringify(standardPins));

    const customOnly = this.profiles.filter(p => p.isCustom);
    try {
      await this.ryzenService.saveCustomPresets(JSON.stringify(customOnly));
      this.showToast(p.isPinned ? `Preset '${p.label}' pinned to widget` : `Preset '${p.label}' unpinned from widget`, 'success');
      try {
        const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
        const widgetWin = await WebviewWindow.getByLabel('widget');
        if (widgetWin) {
          await widgetWin.emit('profiles_changed');
        }
      } catch (e) {
        console.error(e);
      }
    } catch (err) {
      this.showToast(`Failed to update preset pin: ${err}`, 'error');
    }
  }

  async applyProfileCurveBindings() {
    try {
      const config = await invoke<any>('get_app_config');
      const bindings = config?.profileFanBindings || {};
      for (const p of this.profiles) {
        const b = bindings[p.name] || {};
        p.coreCurve = b.coreCurve || '';
        p.skinCurve = b.skinCurve || '';
        p.powerCurve = b.powerCurve || '';
      }
    } catch (e) {
      console.error('Failed to load profile fan-curve bindings', e);
    }
  }

  syncFromAppliedProfile(applied: any, toast = false) {
    if (!applied?.name) return;
    this.profileName = applied.name;
    this.cpuTdp = applied.powerLimit ?? this.cpuTdp;
    this.cpuTempLimit = applied.tempLimit ?? this.cpuTempLimit;
    this.cpuSkinTempLimit = applied.skinTempLimit ?? this.cpuSkinTempLimit;
    this.fanLevel = applied.fanLevel ?? this.fanLevel;
    this.fanEnabled = applied.fanEnabled ?? this.fanEnabled;
    if (this.cpuLimits) {
      this.cpuLimits.smart_fan_enabled = !!applied.smartFanEnabled;
    }
    const p = this.profiles.find(item => item.name === applied.name);
    this.cpuMode = (p?.isCustom ? 'custom' : (p?.name || 'custom')) as any;
    this.fanCurveService.loadFromStorage();
    if (toast) {
      const src = applied.onAc ? 'AC' : 'battery';
      this.showToast(`Switched to '${applied.label || applied.name}' (${src})`, 'success');
    }
  }

  async onSelectProfile(profileName: string) {
    this.isProfilesBusy = true;
    const p = this.profiles.find(item => item.name === profileName);
    this.actionOverlay.show(`Applying profile '${p?.label || profileName}'...`);
    try {
      if (profileName === 'custom') {
        this.profileName = 'custom';
        this.cpuMode = 'custom';
        this.showToast('Custom TDP ready — adjust and apply.', 'info');
        await this.saveActiveProfileConfig();
        return;
      }

      if (p) {
        try {
          const applied = await invoke<any>('apply_named_profile', {
            name: p.name,
            rememberForPowerSource: true,
            source: 'user'
          });
          this.syncFromAppliedProfile(applied, false);
          const boundCurves = [applied.coreCurve, applied.skinCurve, applied.powerCurve].filter(Boolean);
          const curveNote = boundCurves.length ? ` · curves ${boundCurves.join(' / ')}` : '';
          this.showToast(`Profile '${applied.label || p.label}' applied (${applied.powerLimit}W)${curveNote}`, 'success');
        } catch (err) {
          this.showToast(`Failed to apply profile: ${err}`, 'error');
        }
      }
    } finally {
      this.isProfilesBusy = false;
      await this.actionOverlay.hide(250);
    }
  }

  // ── Stress ──

  async checkStressStatus() {
    const active = await this.ryzenService.getStressStatus();
    this.stressActive = active;
    if (active && !this.stressTimerInterval) {
      this.stressDuration = 0;
      this.stressTimerInterval = setInterval(() => {
        this.stressDuration++;
        if (this.stressDuration >= this.stressTotal) this.toggleStressTest();
      }, 1000);
    }
  }

  async toggleStressTest() {
    if (this.stressActive) {
      const active = await this.ryzenService.stopCpuStress();
      this.stressActive = active;
      if (this.stressTimerInterval) { clearInterval(this.stressTimerInterval); this.stressTimerInterval = null; }
      this.showToast('Stress test terminated.', 'info');
    } else {
      const active = await this.ryzenService.startCpuStress();
      this.stressActive = active;
      if (active) {
        this.stressDuration = 0;
        this.stressTimerInterval = setInterval(() => {
          this.stressDuration++;
          if (this.stressDuration >= this.stressTotal) this.toggleStressTest();
        }, 1000);
        this.showToast(`Stress test started — ${this.stressTotal}s at ${this.stressSelectedIntensity}`, 'success');
      } else {
        this.showToast('Failed to start stress test.', 'error');
      }
    }
  }

  async toggleWidget() {
    try {
      const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
      const label = 'widget';
      const widgetWin = await WebviewWindow.getByLabel(label);
      if (widgetWin) {
        await widgetWin.close();
      } else {
        // Load settings to calculate height
        let height = 188; // Default fully loaded height
        try {
          const stored = localStorage.getItem('niyantrak_settings');
          if (stored) {
            const parsed = JSON.parse(stored);
            if (parsed.widget) {
              height = 32; // Header
              if (parsed.widget.showTemp) height += 48;
              if (parsed.widget.showTdp) height += 36;
              if (parsed.widget.showFan) height += 36;
              if (parsed.widget.showProfiles) height += 36;
            }
          }
        } catch (e) {
          console.error(e);
        }

        const isDev = window.location.port !== '';
        const url = isDev ? '?window=widget' : 'index.html?window=widget';
        await new WebviewWindow(label, {
          url: url,
          width: 210,
          height: height,
          decorations: false,
          alwaysOnTop: true,
          resizable: false,
          transparent: true,
          skipTaskbar: true
        });
      }
    } catch (e) {
      console.error('Failed to toggle widget window', e);
    }
  }

  onWarningAccepted() {
    localStorage.setItem('ntk_disclaimer_accepted', 'true');
    this.showWarningModal = false;
  }

  onWarningExit() {
    this.showWarningModal = false;
  }
}