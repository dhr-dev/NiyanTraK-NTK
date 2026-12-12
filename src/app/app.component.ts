import { Component, inject, OnInit, OnDestroy, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { RyzenService } from './ryzen.service';
import DEFAULT_PROFILES from './config/presets.json';
import { FanCurveService } from './fan-curve.service';

// Modular Component Imports
import { NavRailComponent } from './components/nav-rail/nav-rail.component';
import { TopBarComponent } from './components/top-bar/top-bar.component';
import { StressBannerComponent } from './components/stress-banner/stress-banner.component';
import { MonitorStripComponent } from './components/monitor-strip/monitor-strip.component';
import { ProfilesDrawerComponent } from './components/profiles-drawer/profiles-drawer.component';
import { FanControlComponent } from './components/fan-control/fan-control.component';
import { CPUPowerPanelComponent } from './components/cpu-power-panel/cpu-power-panel.component';
import { StressPanelComponent } from './components/stress-panel/stress-panel.component';
import { SettingsPanelComponent } from './components/settings-panel/settings-panel.component';
import { WidgetComponent } from './components/widget/widget.component';
import { FanCurvePanelComponent } from './components/fan-curve-panel/fan-curve-panel.component';
import { WarningModalComponent } from './components/warning-modal/warning-modal.component';
import { AboutPanelComponent } from './components/about-panel/about-panel.component';
import { DiagnosticsPanelComponent } from './components/diagnostics-panel/diagnostics-panel.component';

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
    FanControlComponent,
    CPUPowerPanelComponent,
    StressPanelComponent,
    SettingsPanelComponent,
    WidgetComponent,
    FanCurvePanelComponent,
    WarningModalComponent,
    AboutPanelComponent,
    DiagnosticsPanelComponent
  ],
  template: `
    <ng-container *ngIf="isWidget; else fullAppShell"><app-widget></app-widget></ng-container>
    <ng-template #fullAppShell>
      <app-warning-modal *ngIf="showWarningModal" [systemInfo]="systemInfo" (accepted)="onWarningAccepted()" (exit)="onWarningExit()"></app-warning-modal>
      <div class="app-shell">
        <app-top-bar [statusText]="statusPillText" [activeProfileLabel]="activeProfileLabel" [activeToast]="activeToast" [cpuName]="cpuName" [unsavedChanges]="fanCurveDirty" [isAboutPage]="activePage === 'about'" (back)="changePage('quick')"></app-top-bar>
        <div class="power-transition-warning" *ngIf="cpuLimits?.applied_limits_match === false">Firmware-reported CPU limits no longer match the last verified settings while on {{ cpuLimits?.power_source === 'battery' ? 'battery power' : cpuLimits?.power_source === 'ac' ? 'AC power' : 'the current power state' }}. No automatic reapplication has been performed.</div>
        <div class="main-container">
          <app-nav-rail [activePage]="activePage" [stressActive]="stressActive" (pageChange)="changePage($event)" (toggleWidget)="toggleWidget()"></app-nav-rail>
          <main class="main-frame-body">
            <app-stress-banner *ngIf="stressActive" [active]="stressActive" [percent]="stressPercent" [remaining]="stressRemaining" (stop)="toggleStressTest()"></app-stress-banner>
            <div class="viewport">
              <ng-container *ngIf="activePage === 'quick'">
                <header class="page-heading"><div><p class="eyebrow">SYSTEM OVERVIEW</p><h1>Overview</h1><p class="page-subtitle">Live hardware status and quick controls for your system.</p></div><div class="page-heading-status" [class.is-running]="stressActive"><span class="status-dot"></span>{{ stressActive ? 'Stress test running' : 'Monitoring active' }}</div></header>
                <section class="overview-section"><div class="section-heading"><div><h2>Live telemetry</h2><p>Real-time power, thermal and cooling behavior.</p></div><button class="text-action" type="button" (click)="changePage('monitoring')">Detailed monitoring →</button></div>
                  <app-monitor-strip [metrics]="monitorMetrics" [peakFast]="peakFastPpt" [peakSlow]="peakSlowPpt" [peakTemp]="peakTemp" [dgpuBrand]="dgpuBrand" [compactMode]="false" [isSticky]="false" (reset)="resetPeaks()"></app-monitor-strip>
                </section>
                <section class="overview-section"><div class="section-heading"><div><h2>Performance profiles</h2><p>Choose a preset or customize your own power behavior.</p></div></div>
                  <app-profiles-drawer [open]="true" [currentProfile]="profileName" [profiles]="profiles" [isSticky]="false" (selectProfile)="onSelectProfile($event)" (savePreset)="saveCustomPreset($event)" (deletePreset)="deleteCustomPreset($event)" (togglePin)="togglePresetPin($event)"></app-profiles-drawer>
                </section>
                <section class="overview-section"><div class="section-heading"><div><h2>Quick controls</h2><p>Adjust cooling behavior and CPU power limits.</p></div></div>
                  <div class="overview-controls">
                    <app-fan-control [mode]="fanMode" [level]="fanLevel" [smartFanSupported]="smartFanSupported" (modeChange)="setFanMode($event)" (levelChange)="fanLevel = $event" (apply)="applyFan()" (configureCurve)="changePage('fancurve')"></app-fan-control>
                    <app-cpu-power-panel [mode]="cpuMode" [tdp]="cpuTdp" [supported]="cpuTuningSupported" (tdpChange)="cpuTdp = $event; cpuMode = 'custom'; profileName = 'custom'" [tempLimit]="cpuTempLimit" (tempLimitChange)="cpuTempLimit = $event; cpuMode = 'custom'; profileName = 'custom'" (apply)="applyCustomTdp()"></app-cpu-power-panel>
                  </div>
                </section>
              </ng-container>
              <ng-container *ngIf="activePage === 'monitoring'">
                <header class="page-heading"><div><p class="eyebrow">HARDWARE TELEMETRY</p><h1>Monitoring</h1><p class="page-subtitle">Detailed sensor readings, power limits and thermal diagnostics.</p></div><button class="secondary-action" type="button" (click)="resetPeaks()">Reset peaks</button></header>
                <app-monitor-strip [metrics]="monitorMetrics" [peakFast]="peakFastPpt" [peakSlow]="peakSlowPpt" [peakTemp]="peakTemp" [dgpuBrand]="dgpuBrand" [compactMode]="false" [isSticky]="false" (reset)="resetPeaks()"></app-monitor-strip>
                <section class="overview-section diagnostics-section"><div class="section-heading"><div><h2>Hardware diagnostics</h2><p>Reported limits and firmware information.</p></div></div><app-diagnostics-panel [data]="cpuLimits"></app-diagnostics-panel></section>
              </ng-container>
              <ng-container *ngIf="activePage === 'fancurve'"><header class="page-heading"><div><p class="eyebrow">THERMAL MANAGEMENT</p><h1>Cooling</h1><p class="page-subtitle">Configure automatic fan behavior and custom fan curves.</p></div></header><app-fan-curve-panel [supported]="smartFanSupported" (showToast)="showToast($event.message, $event.type)" (unsavedChanges)="fanCurveDirty = $event"></app-fan-curve-panel></ng-container>
              <ng-container *ngIf="activePage === 'stress'"><header class="page-heading"><div><p class="eyebrow">STABILITY & THERMALS</p><h1>Stress Test</h1><p class="page-subtitle">Test CPU behavior while monitoring thermal safety.</p></div></header><app-stress-panel [stressActive]="stressActive" [statusKnown]="stressStatusKnown" [statusError]="stressStatusError" [supported]="stressTestingSupported" [stressDuration]="stressDuration" [stressTotal]="stressTotal" [stressSelectedDuration]="stressSelectedDuration" [stressSelectedIntensity]="stressSelectedIntensity" (selectDuration)="stressSelectedDuration = $event; stressTotal = $event" (selectIntensity)="stressSelectedIntensity = $event" (toggleStress)="toggleStressTest()"></app-stress-panel></ng-container>
              <ng-container *ngIf="activePage === 'settings'"><header class="page-heading"><div><p class="eyebrow">PREFERENCES</p><h1>Settings</h1><p class="page-subtitle">Application behavior, startup and system integration.</p></div></header><app-settings-panel (showToast)="showToast($event.message, $event.type)"></app-settings-panel></ng-container>
              <ng-container *ngIf="activePage === 'about'"><app-about-panel (showToast)="showToast($event.message, $event.type)"></app-about-panel></ng-container>
            </div>
          </main>
        </div>
        <div class="toaster" aria-live="polite" aria-atomic="true"><div *ngFor="let toast of toasts" class="toast" [class.toast--success]="toast.type === 'success'" [class.toast--error]="toast.type === 'error'" [class.toast--info]="toast.type === 'info'"><span class="toast-indicator"></span><span>{{ toast.message }}</span></div></div>
      </div>
    </ng-template>
  `,
  styles: [`
    :host{display:block;width:100%;height:100%;min-height:0}
    .app-shell{display:flex;flex-direction:column;width:100%;height:100vh;min-height:0;overflow:hidden;background:var(--ntk-color-canvas);color:var(--ntk-color-text-primary);font-family:var(--ntk-font-sans);font-size:var(--ntk-text-sm)}
    .power-transition-warning{padding:10px 16px;border-bottom:1px solid var(--ntk-color-warning);background:var(--ntk-color-warning-soft);color:var(--ntk-color-text-primary);font-size:var(--ntk-text-xs);line-height:1.5}
    .main-container{display:flex;flex:1;min-height:0;min-width:0;overflow:hidden}
    .main-frame-body{display:flex;flex:1;flex-direction:column;min-width:0;min-height:0;overflow:hidden;background:var(--ntk-color-canvas)}
    .viewport{flex:1;min-height:0;min-width:0;overflow:auto;padding:var(--ntk-space-8);scrollbar-gutter:stable;container-type:inline-size;container-name:app-viewport}
    .page-heading{display:flex;align-items:flex-end;justify-content:space-between;gap:var(--ntk-space-4);margin:0 auto var(--ntk-space-8);max-width:1500px}
    .eyebrow{margin:0 0 var(--ntk-space-2);color:var(--ntk-color-accent-hover);font-size:10px;font-weight:700;letter-spacing:.14em}
    .page-heading h1{margin:0;color:var(--ntk-color-text-primary);font-size:clamp(24px,3vw,32px);font-weight:650;letter-spacing:-.04em;line-height:1.15}
    .page-subtitle{margin:var(--ntk-space-2) 0 0;color:var(--ntk-color-text-secondary);font-size:var(--ntk-text-sm);line-height:1.5}
    .page-heading-status{display:inline-flex;align-items:center;gap:8px;padding:8px 12px;border:1px solid var(--ntk-color-border);border-radius:var(--ntk-radius-pill);background:var(--ntk-color-surface);color:var(--ntk-color-text-secondary);font-size:var(--ntk-text-xs);white-space:nowrap}
    .status-dot{width:7px;height:7px;border-radius:50%;background:var(--ntk-color-success);box-shadow:0 0 10px rgb(34 197 94 / 40%)}
    .page-heading-status.is-running .status-dot{background:var(--ntk-color-warning);box-shadow:0 0 10px rgb(245 158 11 / 40%)}
    .overview-section{max-width:1500px;margin:0 auto var(--ntk-space-8);min-width:0}
    .section-heading{display:flex;align-items:flex-end;justify-content:space-between;gap:var(--ntk-space-4);margin-bottom:var(--ntk-space-3)}
    .section-heading h2{margin:0;color:var(--ntk-color-text-primary);font-size:var(--ntk-text-base);font-weight:600}
    .section-heading p{margin:4px 0 0;color:var(--ntk-color-text-muted);font-size:var(--ntk-text-xs)}
    .text-action,.secondary-action{border:1px solid var(--ntk-color-border-strong);border-radius:var(--ntk-radius-md);background:var(--ntk-color-surface);color:var(--ntk-color-text-secondary);padding:8px 11px;font-size:var(--ntk-text-xs);font-weight:600;cursor:pointer}
    .text-action{border-color:transparent;background:transparent;color:var(--ntk-color-accent-hover)}
    .text-action:hover{color:var(--ntk-color-text-primary);background:var(--ntk-color-accent-soft)}
    .secondary-action:hover{color:var(--ntk-color-text-primary);border-color:var(--ntk-color-accent)}
    .overview-controls{display:grid;grid-template-columns:minmax(0,1fr) minmax(320px,.85fr);gap:var(--ntk-space-4);align-items:stretch}
    .overview-controls>*{min-width:0}
    .diagnostics-section{margin-top:var(--ntk-space-8)}
    .toaster{position:fixed;z-index:var(--ntk-z-toast);right:var(--ntk-space-5);bottom:var(--ntk-space-5);display:flex;flex-direction:column;align-items:flex-end;gap:var(--ntk-space-2);pointer-events:none}
    .toast{display:flex;align-items:center;gap:10px;max-width:min(440px,calc(100vw - 32px));padding:11px 14px;border:1px solid var(--ntk-color-border-strong);border-radius:var(--ntk-radius-md);background:var(--ntk-color-surface-raised);color:var(--ntk-color-text-primary);box-shadow:var(--ntk-shadow-raised);font-size:var(--ntk-text-xs)}
    .toast-indicator{width:7px;height:7px;flex:0 0 auto;border-radius:50%;background:var(--ntk-color-info)}
    .toast--success .toast-indicator{background:var(--ntk-color-success)}.toast--error .toast-indicator{background:var(--ntk-color-danger)}
    @container app-viewport (max-width:850px){.overview-controls{grid-template-columns:minmax(0,1fr)}}
    @container app-viewport (max-width:640px){.page-heading{align-items:flex-start;flex-direction:column}.section-heading{align-items:flex-start;flex-direction:column}.page-heading-status{max-width:100%;white-space:normal}}
    @media(max-width:720px){.viewport{padding:var(--ntk-space-4)}.page-heading{align-items:flex-start;flex-direction:column;margin-bottom:var(--ntk-space-6)}.section-heading{align-items:flex-start;flex-direction:column}.overview-section{margin-bottom:var(--ntk-space-6)}}
  `],})
export class AppComponent implements OnInit, OnDestroy {
  private ryzenService = inject(RyzenService);
  private fanCurveService = inject(FanCurveService);

  @ViewChild(FanCurvePanelComponent) fanCurvePanel?: FanCurvePanelComponent;
  @ViewChild(MonitorStripComponent) monitorStrip?: MonitorStripComponent;

  // Warnings and Compatibility
  showWarningModal = false;
  systemInfo: { manufacturer: string; model: string; isHp: boolean } | null = null;

  // Navigation
  activePage: 'quick' | 'stress' | 'settings' | 'fancurve' | 'monitoring' | 'about' = 'quick';
  fanCurveDirty = false;
  isWidget = false;
  profilesOpen = true;
  cpuName = '';
  dgpuBrand = 'UNKNOWN';
  isStickyMonitor = true;

  // Fan state
  fanLevel = 30;
  fanEnabled = true;
  profileFan = 30;

  // Profile
  profileName = '';
  profileAppliedThisSession = false;

  cpuTuningSupported: boolean = false;
  smartFanSupported: boolean = false;
  stressTestingSupported: boolean = false;

  // CPU state
  cpuTdp = 35;
  cpuTempLimit = 90;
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
  stressStatusKnown = false;
  stressStatusError = '';
  private stressStatusErrorNotified = false;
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
    { label: '30s',    value: 30   },
    { label: '1 min',  value: 60   },
    { label: '5 min',  value: 300  },
    { label: '10 min', value: 600  },
    { label: '30 min', value: 1800 }
  ];
  readonly intensityPresets = ['Light', 'Medium', 'Heavy', 'Maximum'];
  readonly threadCores = [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16];

  profiles: any[] = [...DEFAULT_PROFILES.map(p => ({ ...p }))];

  // ── Getters ──

  get monitorMetrics() {
    const limits = this.cpuLimits;
    return {
      fastPpt:      limits?.fast_value ?? 0,
      fastPptLimit: limits?.fast_limit ?? 0,
      slowPpt:      limits?.slow_value ?? 0,
      slowPptLimit: limits?.slow_limit ?? 0,
      slowTime:     limits?.slow_time ?? 0,
      temp:         limits?.tctl_value ?? 0,
      tempLimit:    limits?.tctl_limit ?? 0,
      stapm:        limits?.stapm_value ?? 0,
      stapmLimit:   limits?.stapm_limit ?? 0,
      stapmBiosControlled: limits?.stapm_bios_controlled ?? false,
      stapmTime:    limits?.stapm_time ?? 0,
      apuSkin:      limits?.apu_skin_value ?? 0,
      apuSkinLimit: limits?.apu_skin_limit ?? 0,
      dgpuSkin:     limits?.dgpu_skin_value ?? 0,
      dgpuSkinLimit: limits?.dgpu_skin_limit ?? 0,
      activeFanLevel: limits?.smart_fan_active_level ?? 0
    };
  }

  get statusPillText(): string {
    if (!this.profileAppliedThisSession) return 'Firmware controlled · no tuning applied';
    const label = this.cpuMode === 'bed' ? 'Bed Mode' : this.cpuMode.toUpperCase();
    const temp = this.cpuLimits?.tctl_value ? `${Math.round(this.cpuLimits.tctl_value)}°C` : '--°C';
    return `${label} · ${this.cpuTdp}W · ${temp}`;
  }

  get activeProfileLabel(): string {
    const p = this.profiles.find(item => item.name === this.profileName);
    const label = p?.label || (this.profileName === 'custom' ? 'Custom' : 'Manual');
    return this.profileAppliedThisSession ? label : `Saved: ${label}`;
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

  changePage(page: 'quick' | 'stress' | 'settings' | 'fancurve' | 'monitoring' | 'about') {
    this.activePage = page;
    this.fanCurveDirty = false;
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
  }

  // ── Lifecycle ──

  async ngOnInit() {
    const urlParams = new URLSearchParams(window.location.search);
    this.isWidget = urlParams.get('window') === 'widget';
    
    if (this.isWidget) {
      return;
    }

    try {
      this.systemInfo = await invoke<any>('get_system_info');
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
    } catch (e) {
      console.error('Failed to listen to tauri://resize', e);
    }

    this.startCpuStatusPolling();
    this.checkStressStatus();
    await this.loadPresets();
    await this.loadBackendConfig();
    await this.syncMinimizeToTray();
    await this.fanCurveService.syncWithBackend();
    await this.syncSettingsWithRust();
    
    await this.initScheduledLogExport();
    window.addEventListener('sync_log_schedule', async () => {
      await this.initScheduledLogExport();
    });
  }

  async loadBackendConfig() {
    try {
      const config = await invoke<any>('get_app_config');
      if (config) {
        this.profileName = config.activeProfileName || '';
        this.cpuTdp = config.customTdp ?? 35;
        this.cpuTempLimit = config.customTempLimit ?? 80;
        this.fanLevel = config.fanLevel ?? 30;
        // Startup is monitor-first: saved fan preferences are not applied to hardware.
        this.fanEnabled = false;
        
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
        fanLevel: this.fanLevel,
        fanEnabled: this.fanEnabled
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
      this.isStickyMonitor = maximized || fullscreen;
    } catch (e) {
      this.isStickyMonitor = window.innerWidth > 750;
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
    if (this.pollInterval)       clearInterval(this.pollInterval);
    if (this.stressTimerInterval) clearInterval(this.stressTimerInterval);
    if (this.stressActive)       this.ryzenService.stopCpuStress();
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

  async pollCpuStatus() {
    const res = await this.ryzenService.getStatus();
    if (res.success && res.data) {
      this.cpuTuningSupported = res.data.power_tuning_supported === true;
      this.smartFanSupported = res.data.cpu_temperature_available === true;
      this.stressTestingSupported = res.data.cpu_temperature_available === true;
      this.cpuLimits = res.data;
      this.cpuErrorMsg = '';
      if (this.cpuLimits.smart_fan_enabled && this.cpuLimits.smart_fan_active_level !== undefined) {
        this.fanLevel = this.cpuLimits.smart_fan_active_level;
        this.fanEnabled = true;
      }
      if (res.data.cpu_name !== undefined && res.data.cpu_name !== null) {
        this.cpuName = res.data.cpu_name;
      }
      if (res.data.dgpu_brand !== undefined && res.data.dgpu_brand !== null) {
        this.dgpuBrand = res.data.dgpu_brand;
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
    } else {
      this.cpuTuningSupported = false;
      this.smartFanSupported = false;
      this.stressTestingSupported = false;
      this.cpuLimits = null;
      this.cpuErrorMsg = res.message || 'Install the official signed PawnIO driver to enable CPU telemetry.';
    }
  }

  // ── CPU mode ──

  async applyCpuMode(mode: 'performance' | 'balanced' | 'silent' | 'bed') {
    if (!this.cpuTuningSupported) {
      this.showToast('CPU power tuning is unavailable until a supported signed PawnIO backend is detected.', 'error');
      return;
    }
    const label = mode === 'bed' ? 'Bed Mode' : mode.toUpperCase();
    this.showToast(`Calibrating for ${label}...`, 'info');

    this.cpuMode = mode;
    if (mode === 'performance')                    this.cpuTdp = 55;
    else if (mode === 'balanced' || mode === 'bed') this.cpuTdp = 35;
    else if (mode === 'silent')                    this.cpuTdp = 15;

    const res = await this.ryzenService.setMode(mode);
    if (res.success) {
      await new Promise(resolve => setTimeout(resolve, 600));
      this.profileAppliedThisSession = true;
      this.showToast(`CPU Mode → ${label}`, 'success');
      this.pollCpuStatus();
      await this.saveActiveProfileConfig();
    } else {
      this.showToast(res.message || 'Failed to set CPU mode.', 'error');
    }
  }

  private async applyCpuLimits(powerLimit: number, temperatureLimit: number, description: string): Promise<boolean> {
    if (!this.cpuTuningSupported) {
      this.profileAppliedThisSession = false;
      this.showToast('CPU power tuning is unavailable until a supported signed PawnIO backend is detected.', 'error');
      return false;
    }

    this.showToast('Applying CPU limits and verifying hardware readback...', 'info');
    const result = await this.ryzenService.setTdp(powerLimit, temperatureLimit);
    this.profileAppliedThisSession = result.success;

    if (!result.success) {
      this.showToast(result.message || `Failed to apply ${description}.`, 'error');
      return false;
    }

    this.pollCpuStatus();
    this.showToast(result.message || `${description} applied and verified.`, 'success');
    return true;
  }

  async applyCustomTdp() {
    this.cpuMode = 'custom';
    this.cpuTdp = Math.min(55, Math.max(8, this.cpuTdp));
    this.cpuTempLimit = Math.min(95, Math.max(50, this.cpuTempLimit));

    const applied = await this.applyCpuLimits(this.cpuTdp, this.cpuTempLimit, 'Custom CPU limits');
    if (applied) {
      try {
        await this.saveActiveProfileConfig();
      } catch (error) {
        console.error('[CPU] Hardware limits applied, but profile persistence failed:', error);
        this.showToast('CPU limits were applied, but the selected profile could not be saved.', 'error');
      }
    }
  }

  // ── Fan ──

  getRpm(level: number): number {
    if (level === 8)                return 800;
    if (level === 9)                return 1200;
    if (level >= 10 && level <= 19) return 1600 + (level - 10) * 100;
    if (level === 29)               return 4200;
    if (level >= 20 && level <= 28) return 3200 + (level - 20) * 100;
    if (level >= 30)                return 4800 + (level - 30) * 100;
    return 800;
  }

  getPercent(level: number): number {
    return Math.round((this.getRpm(level) / 5700) * 100);
  }

  async applyFan(targetEnabled: boolean = this.fanEnabled, targetLevel: number = this.fanLevel): Promise<boolean> {
    this.showToast(targetEnabled ? 'Calibrating fan velocity...' : 'Reverting fan to system control...', 'info');

    const padded = String(targetEnabled ? targetLevel : 0).padStart(2, '0');
    const level = `${padded}:${padded}`;
    try {
      const res = await invoke<string>('set_fan_mode', { mode: level });
      console.log(`[Fan] ${res}`);

      // Commit UI state only after the backend confirms the hardware command.
      this.fanEnabled = targetEnabled;
      if (targetEnabled) this.fanLevel = targetLevel;
      await new Promise(resolve => setTimeout(resolve, 600));
      this.showToast(targetEnabled ? `Fan → ${this.getRpm(targetLevel)} RPM` : 'Fan → Auto', 'success');

      try {
        await this.saveActiveProfileConfig();
      } catch (error) {
        console.error('[Fan] Hardware change succeeded, but profile persistence failed:', error);
        this.showToast('Fan changed, but the active profile could not be saved.', 'error');
      }
      return true;
    } catch (err) {
      this.showToast(`Failed to set fan: ${err}`, 'error');
      return false;
    }
  }

  get fanMode(): 'hp-auto' | 'smart-auto' | 'manual' {
    if (this.cpuLimits?.smart_fan_enabled) {
      return 'smart-auto';
    }
    return this.fanEnabled ? 'manual' : 'hp-auto';
  }

  async setFanMode(mode: 'hp-auto' | 'smart-auto' | 'manual') {
    if (mode === 'smart-auto' && !this.smartFanSupported) {
      this.showToast('Smart Auto requires live CPU temperature telemetry from the signed PawnIO backend.', 'error');
      return;
    }
    const previousSmartFanEnabled = this.fanCurveService.config.enabled;

    if (mode === 'smart-auto') {
      try {
        await this.fanCurveService.setEnabled(true);
        this.fanEnabled = true;
        await this.saveActiveProfileConfig();
      } catch (error) {
        this.showToast(`Failed to enable smart fan control: ${error}`, 'error');
      }
      return;
    }

    try {
      // Disable the curve before issuing a manual/BIOS-auto command.
      await this.fanCurveService.setEnabled(false);
      const targetEnabled = mode === 'manual';
      const applied = await this.applyFan(targetEnabled, this.fanLevel);
      if (!applied) {
        // Restore the previous control mode if the hardware command failed.
        await this.fanCurveService.setEnabled(previousSmartFanEnabled);
      }
    } catch (error) {
      try {
        await this.fanCurveService.setEnabled(previousSmartFanEnabled);
      } catch (restoreError) {
        console.error('[Fan] Failed to restore previous smart fan configuration:', restoreError);
      }
      this.showToast(`Failed to change fan mode: ${error}`, 'error');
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
    const profile = this.profiles.find(item => item.name === this.profileName);
    if (!profile) {
      this.showToast('Please select a valid profile first.', 'error');
      return;
    }

    const temperatureLimit = profile.tempLimit ?? (
      profile.name === 'performance' || profile.name === 'extreme' ? 90 :
      profile.name === 'table' || profile.name === 'laptop' ? 80 : 70
    );
    this.cpuTdp = profile.powerLimit;
    this.cpuTempLimit = temperatureLimit;
    this.cpuMode = (profile.isCustom ? 'custom' : profile.name) as any;

    const applied = await this.applyCpuLimits(profile.powerLimit, temperatureLimit, `Profile '${profile.label}'`);
    if (!applied) return;

    if (this.fanEnabled) {
      const fanApplied = await this.applyFan();
      if (!fanApplied) {
        this.showToast('CPU profile was applied and verified, but its fan setting failed.', 'error');
        return;
      }
    }

    try {
      await this.saveActiveProfileConfig();
    } catch (error) {
      console.error('[Profile] Applied profile could not be persisted:', error);
      this.showToast('CPU profile was applied, but the selected profile could not be saved.', 'error');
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
    } catch (err) {
      console.error('Failed to load custom presets', err);
    }
  }

  async saveCustomPreset(name: string) {
    if (!name) return;
    const trimmed = name.trim();
    if (!trimmed) return;

    const existingIndex = this.profiles.findIndex(p => p.label.toLowerCase() === trimmed.toLowerCase() && p.isCustom);
    
    let presetObj: any;
    if (existingIndex !== -1) {
      presetObj = this.profiles[existingIndex];
      presetObj.powerLimit = this.cpuTdp;
      presetObj.fanLevel = this.fanLevel;
      presetObj.fanLabel = `${this.getRpm(this.fanLevel)} RPM`;
      presetObj.tempLimit = this.cpuTempLimit;
    } else {
      const id = 'custom_' + Date.now();
      presetObj = {
        name: id,
        powerLimit: this.cpuTdp,
        fan: 'manual',
        fanLevel: this.fanLevel,
        fanLabel: `${this.getRpm(this.fanLevel)} RPM`,
        label: trimmed,
        isCustom: true,
        tempLimit: this.cpuTempLimit
      };
      this.profiles.push(presetObj);
    }

    const customOnly = this.profiles.filter(p => p.isCustom);
    try {
      await this.ryzenService.saveCustomPresets(JSON.stringify(customOnly));
      this.showToast(`Preset '${trimmed}' saved successfully!`, 'success');
      this.profileName = presetObj.name;
    } catch (err) {
      this.showToast(`Failed to save preset: ${err}`, 'error');
    }
  }

  async deleteCustomPreset(name: string) {
    const p = this.profiles.find(item => item.name === name);
    if (!p) return;
    const confirmDelete = confirm(`Are you sure you want to delete the custom preset '${p.label}'?`);
    if (!confirmDelete) return;

    this.profiles = this.profiles.filter(item => item.name !== name);
    if (this.profileName === name) {
      this.profileName = '';
      this.cpuMode = 'custom';
    }

    const customOnly = this.profiles.filter(p => p.isCustom);
    try {
      await this.ryzenService.saveCustomPresets(JSON.stringify(customOnly));
      this.showToast(`Preset '${p.label}' deleted successfully!`, 'info');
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

  async onSelectProfile(profileName: string) {
    if (profileName === 'custom') {
      this.profileName = 'custom';
      this.cpuMode = 'custom';
      this.profileAppliedThisSession = false;
      this.showToast('Custom TDP ready — adjust and apply.', 'info');
      await this.saveActiveProfileConfig();
      return;
    }
    
    const p = this.profiles.find(item => item.name === profileName);
    if (p) {
      this.profileName = p.name;
      this.cpuTdp = p.powerLimit;
      this.fanLevel = p.fanLevel;
      
      if (p.tempLimit !== undefined && p.tempLimit !== null) {
        this.cpuTempLimit = p.tempLimit;
      } else {
        if (p.name === 'performance' || p.name === 'extreme') {
          this.cpuTempLimit = 90;
        } else if (p.name === 'table' || p.name === 'laptop') {
          this.cpuTempLimit = 80;
        } else {
          this.cpuTempLimit = 70;
        }
      }
      
      this.cpuMode = (p.isCustom ? 'custom' : p.name) as any;
      
      const applied = await this.applyCpuLimits(this.cpuTdp, this.cpuTempLimit, `Profile '${p.label}'`);

      if (applied && this.fanEnabled) {
        const fanApplied = await this.applyFan();
        if (!fanApplied) {
          this.showToast('CPU profile was applied and verified, but its fan setting failed.', 'error');
        }
      }

      try {
        await this.saveActiveProfileConfig();
      } catch (error) {
        console.error('[Profile] Selected profile could not be persisted:', error);
        this.showToast('Profile selection could not be saved.', 'error');
      }
    }
  }

  // ── Stress ──

  private startStressStatusTimer() {
    if (this.stressTimerInterval) clearInterval(this.stressTimerInterval);
    this.stressTimerInterval = setInterval(async () => {
      try {
        const active = await this.ryzenService.getStressStatus();
        this.stressStatusKnown = true;
        this.stressStatusError = '';
        this.stressStatusErrorNotified = false;
        this.stressActive = active;

        if (active) {
          this.stressDuration++;
        } else if (this.stressTimerInterval) {
          clearInterval(this.stressTimerInterval);
          this.stressTimerInterval = null;
          this.showToast('Stress test finished or was stopped by thermal safety.', 'info');
        }
      } catch (error) {
        this.stressStatusKnown = false;
        this.stressStatusError = String(error);
        if (!this.stressStatusErrorNotified) {
          this.showToast(`Unable to confirm stress-test status. The Stop control remains available: ${String(error)}`, 'error');
          this.stressStatusErrorNotified = true;
        }
        // Preserve the last known active state and keep polling; a query failure
        // is not evidence that the backend stopped the workload.
      }
    }, 1000);
  }

  async checkStressStatus() {
    try {
      const active = await this.ryzenService.getStressStatus();
      this.stressStatusKnown = true;
      this.stressStatusError = '';
      this.stressStatusErrorNotified = false;
      this.stressActive = active;
      if (active && !this.stressTimerInterval) {
        this.stressDuration = 0;
        this.startStressStatusTimer();
      }
    } catch (error) {
      this.stressStatusKnown = false;
      this.stressStatusError = String(error);
      console.error('[Stress Test] Initial status is unknown:', error);
      this.showToast(`Unable to query stress-test status: ${String(error)}`, 'error');
    }
  }

  async toggleStressTest() {
    if (this.stressStatusKnown && !this.stressTestingSupported && !this.stressActive) {
      this.showToast('CPU stress testing requires live CPU temperature telemetry from the signed PawnIO backend.', 'error');
      return;
    }

    if (this.stressActive || !this.stressStatusKnown) {
      try {
        await this.ryzenService.stopCpuStress();
        this.stressActive = false;
        this.stressStatusKnown = true;
        this.stressStatusError = '';
        this.stressStatusErrorNotified = false;
        if (this.stressTimerInterval) { clearInterval(this.stressTimerInterval); this.stressTimerInterval = null; }
        this.showToast('Stress test stopped.', 'info');
      } catch (error) {
        this.stressStatusKnown = false;
        this.stressStatusError = String(error);
        this.showToast(`Failed to stop stress test: ${String(error)}. Its status is unknown; retry Stop.`, 'error');
      }
    } else {
      try {
        const active = await this.ryzenService.startCpuStress(this.stressSelectedDuration, this.stressSelectedIntensity);
        this.stressActive = active;
        this.stressStatusKnown = true;
        this.stressStatusError = '';
        this.stressStatusErrorNotified = false;
        if (active) {
          this.stressDuration = 0;
          this.startStressStatusTimer();
          this.showToast(`Stress test started — ${this.stressTotal}s at ${this.stressSelectedIntensity}`, 'success');
        } else {
          this.showToast('The backend did not start the stress test.', 'error');
        }
      } catch (error) {
        this.stressStatusKnown = false;
        this.stressStatusError = String(error);
        this.showToast(`Failed to start stress test: ${String(error)}`, 'error');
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