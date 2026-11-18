import { Component, OnInit, OnDestroy, Output, EventEmitter, HostListener, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { invoke } from '@tauri-apps/api/core';
import { WebviewWindow, getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import DEFAULT_PROFILES from '../../config/presets.json';
import { ActionOverlayService } from '../../action-overlay.service';

export interface WidgetSettings {
  showTemp: boolean;
  showTdp: boolean;
  showFan: boolean;
  showProfiles: boolean;
}

export interface AppSettings {
  minimizeToTray: boolean;
  startOnStartup: boolean;
  logExportSchedule: 'disabled' | '1h' | '6h' | '24h' | 'custom';
  customLogExportHours: number;
  exportOnShutdown: boolean;
  widget: WidgetSettings;
  acDcAutoSwitch: boolean;
  acProfileName: string;
  batteryProfileName: string;
  chargeLimitEnabled: boolean;
}

@Component({
  selector: 'app-settings-panel',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="settings-container">
      <div class="settings-header">
        <h2 class="settings-title">System Settings</h2>
        <p class="settings-subtitle">AC/battery detection, charge limit, tray behavior, logs, and widget layout. Power controls are the first cards below.</p>
      </div>

      <div class="settings-grid">
        <!-- AC / BATTERY AUTO-SWITCH -->
        <section class="settings-card" [class.card-has-dropdown]="profileDropdown === 'ac' || profileDropdown === 'dc'">
          <h3 class="card-title">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="card-icon">
              <path stroke-linecap="round" stroke-linejoin="round" d="M3.75 13.5l10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75z" />
            </svg>
            Power Source Profiles
            <span class="power-pill" [class.power-pill--ac]="onAc" [class.power-pill--dc]="!onAc">{{ onAc ? 'AC' : 'Battery' }}</span>
          </h3>

          <div class="power-live-bar" [class.power-live-bar--ac]="onAc" [class.power-live-bar--dc]="!onAc">
            <span class="power-live-icon">{{ onAc ? '⚡' : '🔋' }}</span>
            <div class="power-live-text">
              <span class="power-live-main">{{ powerSourceLabel }}</span>
              <span class="power-live-sub" *ngIf="batteryPercent <= 100">Pack {{ batteryPercent }}% · Windows AC line detector</span>
              <span class="power-live-sub" *ngIf="batteryPercent > 100">Windows AC line detector (battery % unavailable)</span>
            </div>
          </div>

          <div class="setting-item">
            <div class="setting-info">
              <span class="setting-label">Auto-switch on plug / unplug</span>
              <span class="setting-desc">Apply the assigned AC or battery profile automatically when the adapter is connected or removed. Manual profile clicks update the assignment for the current power source.</span>
            </div>
            <label class="switch-container">
              <input type="checkbox" [(ngModel)]="settings.acDcAutoSwitch" (change)="onAutoSwitchToggle()">
              <span class="switch-slider"></span>
            </label>
          </div>

          <div class="setting-divider"></div>

          <div class="setting-item" [class.setting-item--active-dropdown]="profileDropdown === 'ac'">
            <div class="setting-info">
              <span class="setting-label">Plugged-in (AC) profile</span>
              <span class="setting-desc">Used while the charger is connected.</span>
            </div>
            <div class="custom-select-container" [class.is-open]="profileDropdown === 'ac'" (click)="$event.stopPropagation()">
              <div class="custom-select-trigger" (click)="toggleProfileDropdown('ac')" [class.active]="profileDropdown === 'ac'">
                <span>{{ profileLabel(settings.acProfileName) }}</span>
                <svg class="custom-select-arrow" [class.open]="profileDropdown === 'ac'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <polyline points="6 9 12 15 18 9"></polyline>
                </svg>
              </div>
              <div class="custom-select-dropdown" *ngIf="profileDropdown === 'ac'">
                <div class="custom-select-option"
                     *ngFor="let p of profileOptions"
                     [class.selected]="settings.acProfileName === p.name"
                     (click)="selectPowerProfile('ac', p.name)">
                  {{ p.label }}
                </div>
              </div>
            </div>
          </div>

          <div class="setting-item" [class.setting-item--active-dropdown]="profileDropdown === 'dc'">
            <div class="setting-info">
              <span class="setting-label">On battery profile</span>
              <span class="setting-desc">Used when running from the pack. Keep this conservative (12–25W).</span>
            </div>
            <div class="custom-select-container" [class.is-open]="profileDropdown === 'dc'" (click)="$event.stopPropagation()">
              <div class="custom-select-trigger" (click)="toggleProfileDropdown('dc')" [class.active]="profileDropdown === 'dc'">
                <span>{{ profileLabel(settings.batteryProfileName) }}</span>
                <svg class="custom-select-arrow" [class.open]="profileDropdown === 'dc'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <polyline points="6 9 12 15 18 9"></polyline>
                </svg>
              </div>
              <div class="custom-select-dropdown" *ngIf="profileDropdown === 'dc'">
                <div class="custom-select-option"
                     *ngFor="let p of profileOptions"
                     [class.selected]="settings.batteryProfileName === p.name"
                     (click)="selectPowerProfile('dc', p.name)">
                  {{ p.label }}
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- BATTERY CHARGE LIMIT -->
        <section class="settings-card">
          <h3 class="card-title">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="card-icon">
              <rect x="2" y="7" width="18" height="10" rx="2"></rect>
              <line x1="22" y1="11" x2="22" y2="13"></line>
            </svg>
            Battery Health
          </h3>

          <div class="setting-item">
            <div class="setting-info">
              <span class="setting-label">Limit charge to 80%</span>
              <span class="setting-desc" *ngIf="batteryHealth.supported">Uses HP Battery Health Manager ({{ batteryHealth.settingName }}). Current BIOS value: {{ batteryHealth.currentValue || 'unknown' }}.</span>
              <span class="setting-desc" *ngIf="!batteryHealth.supported && !batteryHealth.loading">{{ batteryHealth.reason || 'This BIOS does not expose a charge-limit setting. Common on Victus/Omen consumer units.' }}</span>
              <span class="setting-desc" *ngIf="batteryHealth.loading">Probing HP BIOS WMI for Battery Health Manager…</span>
            </div>
            <label class="switch-container" [class.switch-disabled]="!batteryHealth.supported || batteryHealth.loading">
              <input type="checkbox"
                [ngModel]="batteryHealth.healthMode"
                (ngModelChange)="onChargeLimitToggle($event)"
                [disabled]="!batteryHealth.supported || batteryHealth.loading">
              <span class="switch-slider"></span>
            </label>
          </div>
        </section>

        <!-- WINDOW & TRAY OPTIONS -->
        <section class="settings-card">
          <h3 class="card-title">
            <svg viewBox="0 0 24 24" fill="currentColor" class="card-icon">
              <path d="M12 2.25a.75.75 0 0 1 .75.75v2.25a.75.75 0 0 1-1.5 0V3a.75.75 0 0 1 .75-.75ZM6.16 5.1a.75.75 0 0 1 1.06 0l1.59 1.59a.75.75 0 1 1-1.06 1.06L6.16 6.16a.75.75 0 0 1 0-1.06ZM17.84 5.1a.75.75 0 0 1 0 1.06l-1.59 1.59a.75.75 0 1 1-1.06-1.06l1.59-1.59a.75.75 0 0 1 1.06 0ZM3 12a.75.75 0 0 1 .75-.75h2.25a.75.75 0 0 1 0 1.5H3.75A.75.75 0 0 1 3 12ZM17.25 12a.75.75 0 0 1 .75-.75h2.25a.75.75 0 0 1 0 1.5H18a.75.75 0 0 1-.75-.75ZM7.75 16.25a.75.75 0 0 1 .53.22l1.59 1.59a.75.75 0 1 1-1.06 1.06l-1.59-1.59a.75.75 0 0 1 .53-1.28ZM16.25 16.25a.75.75 0 0 1 1.06 0l1.59 1.59a.75.75 0 1 1-1.06 1.06l-1.59-1.59a.75.75 0 0 1 0-1.06ZM12 17.25a.75.75 0 0 1 .75.75v2.25a.75.75 0 0 1-1.5 0V18a.75.75 0 0 1 .75-.75Z" />
            </svg>
            System Integration
          </h3>

          <div class="setting-item">
            <div class="setting-info">
              <span class="setting-label">Minimize to System Tray</span>
              <span class="setting-desc">Hide the main window in the system tray instead of closing or minimizing to the taskbar.</span>
            </div>
            <label class="switch-container">
              <input type="checkbox" [(ngModel)]="settings.minimizeToTray" (change)="saveSettings()">
              <span class="switch-slider"></span>
            </label>
          </div>

          <div class="setting-divider"></div>

          <div class="setting-item">
            <div class="setting-info">
              <span class="setting-label">Start NiyanTraK on OS Startup</span>
              <span class="setting-desc">Launch the application hidden in the system tray automatically when your computer starts.</span>
            </div>
            <label class="switch-container">
              <input type="checkbox" [(ngModel)]="settings.startOnStartup" (change)="toggleAutostart()">
              <span class="switch-slider"></span>
            </label>
          </div>
        </section>

        <!-- DIAGNOSTIC LOGS OPTIONS -->
        <section class="settings-card" [class.card-has-dropdown]="dropdownOpen">
          <h3 class="card-title">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" class="card-icon" style="stroke-linecap: round; stroke-linejoin: round;">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
              <polyline points="14 2 14 8 20 8"></polyline>
              <line x1="16" y1="13" x2="8" y2="13"></line>
              <line x1="16" y1="17" x2="8" y2="17"></line>
              <polyline points="10 9 9 9 8 9"></polyline>
            </svg>
            Diagnostic Logs
          </h3>

          <div class="setting-item">
            <div class="setting-info">
              <span class="setting-label">Export Debug Logs</span>
              <span class="setting-desc">Generate a debug log file in Documents/NTK folder and copy its path to your clipboard.</span>
            </div>
            <button class="btn-launch-widget" (click)="exportDebugLogs()">
              Export Now
            </button>
          </div>

          <div class="setting-divider"></div>

          <div class="setting-item" [class.setting-item--active-dropdown]="dropdownOpen">
            <div class="setting-info">
              <span class="setting-label">Scheduled Auto-Export</span>
              <span class="setting-desc">Automatically export debug logs periodically. Logs will be stored in Documents/NTK/Scheduled.</span>
            </div>
            <div class="custom-select-container" [class.is-open]="dropdownOpen" (click)="$event.stopPropagation()">
              <div class="custom-select-trigger" (click)="toggleDropdown()" [class.active]="dropdownOpen">
                <span>{{ getSelectedLabel() }}</span>
                <svg class="custom-select-arrow" [class.open]="dropdownOpen" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <polyline points="6 9 12 15 18 9"></polyline>
                </svg>
              </div>
              <div class="custom-select-dropdown" *ngIf="dropdownOpen">
                <div class="custom-select-option" 
                     *ngFor="let opt of dropdownOptions" 
                     [class.selected]="settings.logExportSchedule === opt.value"
                     (click)="selectOption(opt.value)">
                  {{ opt.label }}
                </div>
              </div>
            </div>
          </div>

          <div class="setting-item" *ngIf="settings.logExportSchedule === 'custom'">
            <div class="setting-info">
              <span class="setting-label">Custom Schedule Duration</span>
              <span class="setting-desc">Specify the interval in hours between automatic log exports.</span>
            </div>
            <div class="input-container">
              <input type="number" min="1" max="168" [(ngModel)]="settings.customLogExportHours" (change)="onCustomHoursChange()" class="settings-input-num" />
              <span class="unit-label">hours</span>
            </div>
          </div>

          <ng-container *ngIf="settings.logExportSchedule !== 'disabled'">
            <div class="setting-divider"></div>
            <div class="setting-item">
              <div class="setting-info">
                <span class="setting-label">Last Scheduled Export</span>
                <span class="setting-desc">The timestamp of the most recent automatic log save.</span>
              </div>
              <span class="unit-label" style="font-weight: 600; color: #fff;">{{ lastExportTimeLabel }}</span>
            </div>
          </ng-container>

          <div class="setting-divider"></div>

          <div class="setting-item">
            <div class="setting-info">
              <span class="setting-label">Export Logs on Shutdown</span>
              <span class="setting-desc">Automatically export debug logs to Documents/NTK on application close or OS shutdown.</span>
            </div>
            <label class="switch-container">
              <input type="checkbox" [(ngModel)]="settings.exportOnShutdown" (change)="toggleExportOnShutdown()">
              <span class="switch-slider"></span>
            </label>
          </div>
        </section>

        <!-- WIDGET GLOBAL CONTROLS -->
        <section class="settings-card">
          <h3 class="card-title">
            <svg viewBox="0 0 24 24" fill="currentColor" class="card-icon">
              <path d="M12.75 3a.75.75 0 0 0-1.5 0v8.25H3a.75.75 0 0 0 0 1.5h8.25V21a.75.75 0 0 0 1.5 0v-8.25H21a.75.75 0 0 0 0-1.5h-8.25V3Z" />
            </svg>
            Desktop Companion Widget
          </h3>

          <div class="setting-item">
            <div class="setting-info">
              <span class="setting-label">Launch Floating Widget</span>
              <span class="setting-desc">Spawn or dismiss the ultra-compact, frameless desktop telemetry overlay.</span>
            </div>
            <button class="btn-launch-widget" (click)="toggleWidget()">
              {{ isWidgetRunning ? 'Dismiss Widget' : 'Launch Widget' }}
            </button>
          </div>

          <div class="setting-divider"></div>

          <h4 class="settings-section-subtitle">Customize Widget Layout</h4>
          <p class="settings-section-desc">Toggle specific rows to make the widget as slim and compact as possible.</p>

          <div class="setting-item">
            <div class="setting-info">
              <span class="setting-label">Temperature Circles</span>
              <span class="setting-desc">Show circular gauges for core CPU temp, chassis skin temp, and limits.</span>
            </div>
            <label class="switch-container">
              <input type="checkbox" [(ngModel)]="settings.widget.showTemp" (change)="saveSettings(); updateWidgetLayout()">
              <span class="switch-slider"></span>
            </label>
          </div>

          <div class="setting-item">
            <div class="setting-info">
              <span class="setting-label">TDP Selector Row</span>
              <span class="setting-desc">Show real-time wattage draw and 1, 2, 3, 4 points (12W to 45W).</span>
            </div>
            <label class="switch-container">
              <input type="checkbox" [(ngModel)]="settings.widget.showTdp" (change)="saveSettings(); updateWidgetLayout()">
              <span class="switch-slider"></span>
            </label>
          </div>

          <div class="setting-item">
            <div class="setting-info">
              <span class="setting-label">Fan Speed Row</span>
              <span class="setting-desc">Show RPM speed and 1, 2, 3, 4 points (Auto to L3 cooling).</span>
            </div>
            <label class="switch-container">
              <input type="checkbox" [(ngModel)]="settings.widget.showFan" (change)="saveSettings(); updateWidgetLayout()">
              <span class="switch-slider"></span>
            </label>
          </div>

          <div class="setting-item">
            <div class="setting-info">
              <span class="setting-label">Pinned Profiles Row</span>
              <span class="setting-desc">Show quick-action shortcut pills for all your pinned custom presets.</span>
            </div>
            <label class="switch-container">
              <input type="checkbox" [(ngModel)]="settings.widget.showProfiles" (change)="saveSettings(); updateWidgetLayout()">
              <span class="switch-slider"></span>
            </label>
          </div>
        </section>
      </div>
    </div>
  `,
  styles: [`
    .settings-container {
      display: flex;
      flex-direction: column;
      gap: 20px;
      color: #e0e0e0;
      animation: fade-in 250ms ease-out;
    }
    @keyframes fade-in {
      from { opacity: 0; transform: translateY(4px); }
      to { opacity: 1; transform: translateY(0); }
    }
    .settings-header {
      border-bottom: 1px solid rgba(255, 255, 255, 0.05);
      padding-bottom: 16px;
    }
    .settings-title {
      font-size: 20px;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: #ffffff;
      margin-bottom: 4px;
    }
    .settings-subtitle {
      font-size: 12px;
      color: #888888;
    }
    .settings-grid {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .settings-card {
      position: relative;
      z-index: 1;
      background: rgba(30, 30, 32, 0.4);
      border: 1px solid rgba(255, 255, 255, 0.05);
      border-radius: 12px;
      padding: 16px;
      backdrop-filter: blur(16px);
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
    }
    .settings-card:has(.custom-select-dropdown),
    .settings-card.card-has-dropdown {
      z-index: 50;
    }
    .card-title {
      font-size: 14px;
      font-weight: 600;
      color: #ffffff;
      margin-bottom: 16px;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .card-icon {
      width: 16px;
      height: 16px;
      color: #3b82f6;
    }
    .power-pill {
      margin-left: auto;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.06em;
      padding: 3px 8px;
      border-radius: 999px;
      border: 1px solid rgba(255,255,255,0.08);
    }
    .power-pill--ac {
      color: #22c55e;
      background: rgba(34, 197, 94, 0.12);
      border-color: rgba(34, 197, 94, 0.35);
    }
    .power-pill--dc {
      color: #f59e0b;
      background: rgba(245, 158, 11, 0.12);
      border-color: rgba(245, 158, 11, 0.35);
    }
    .power-live-bar {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 10px 12px;
      margin-bottom: 14px;
      border-radius: 8px;
      border: 1px solid rgba(255,255,255,0.06);
      background: #141414;
    }
    .power-live-bar--ac {
      border-color: rgba(34, 197, 94, 0.25);
      background: rgba(34, 197, 94, 0.06);
    }
    .power-live-bar--dc {
      border-color: rgba(245, 158, 11, 0.25);
      background: rgba(245, 158, 11, 0.06);
    }
    .power-live-icon { font-size: 18px; line-height: 1.2; }
    .power-live-text { display: flex; flex-direction: column; gap: 2px; }
    .power-live-main { font-size: 14px; font-weight: 600; color: #fff; }
    .power-live-sub { font-size: 11px; color: #888; }
    .switch-disabled {
      opacity: 0.4;
      pointer-events: none;
    }
    .setting-item {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 10px 0;
      gap: 24px;
      position: relative;
      z-index: 1;
    }
    .setting-item.setting-item--active-dropdown,
    .setting-item:has(.custom-select-container.is-open) {
      z-index: 100;
    }
    .setting-info {
      display: flex;
      flex-direction: column;
      gap: 2px;
      flex: 1;
    }
    .setting-label {
      font-size: 13px;
      font-weight: 500;
      color: #e0e0e0;
    }
    .setting-desc {
      font-size: 11px;
      color: #777777;
      line-height: 1.4;
    }
    .setting-divider {
      height: 1px;
      background: rgba(255, 255, 255, 0.05);
      margin: 14px 0;
    }
    .settings-section-subtitle {
      font-size: 12px;
      font-weight: 600;
      color: #3b82f6;
      margin-bottom: 2px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .settings-section-desc {
      font-size: 11px;
      color: #888888;
      margin-bottom: 12px;
    }

    /* PREMIUM BUTTON */
    .btn-launch-widget {
      background: #1a2a3a;
      border: 1px solid rgba(59, 130, 246, 0.3);
      color: #3b82f6;
      border-radius: 6px;
      padding: 6px 12px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: all 150ms ease;
    }
    .btn-launch-widget:hover {
      background: #1e3040;
      border-color: #3b82f6;
      box-shadow: 0 0 10px rgba(59, 130, 246, 0.15);
    }

    /* PREMIUM SWITCH SLIDER */
    .switch-container {
      position: relative;
      display: inline-block;
      width: 36px;
      height: 20px;
      flex-shrink: 0;
    }
    .switch-container input {
      opacity: 0;
      width: 0;
      height: 0;
    }
    .switch-slider {
      position: absolute;
      cursor: pointer;
      top: 0; left: 0; right: 0; bottom: 0;
      background-color: #2a2a2a;
      transition: .2s;
      border-radius: 20px;
      border: 1px solid rgba(255, 255, 255, 0.05);
    }
    .switch-slider:before {
      position: absolute;
      content: "";
      height: 14px;
      width: 14px;
      left: 2px;
      bottom: 2px;
      background-color: #777777;
      transition: .2s;
      border-radius: 50%;
    }
    input:checked + .switch-slider {
      background-color: #1a2a3a;
      border-color: rgba(59, 130, 246, 0.3);
    }
    input:checked + .switch-slider:before {
      transform: translateX(16px);
      background-color: #3b82f6;
    }
    .custom-select-container {
      position: relative;
      width: 150px;
      user-select: none;
      z-index: 2;
    }
    .custom-select-container.is-open {
      z-index: 150;
    }
    .custom-select-trigger {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #18181a;
      padding: 6px 12px;
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 8px;
      color: #e0e0e0;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: all 200ms ease;
      box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.5);
    }
    .custom-select-trigger:hover {
      border-color: rgba(59, 130, 246, 0.4);
      background-color: #1f1f22;
      box-shadow: 0 0 8px rgba(59, 130, 246, 0.1);
    }
    .custom-select-trigger.active {
      border-color: #3b82f6;
      background-color: #1f1f22;
      box-shadow: 0 0 12px rgba(59, 130, 246, 0.25);
    }
    .custom-select-arrow {
      width: 14px;
      height: 14px;
      color: #888888;
      transition: transform 200ms ease;
    }
    .custom-select-arrow.open {
      transform: rotate(180deg);
      color: #3b82f6;
    }
    .custom-select-dropdown {
      position: absolute;
      top: calc(100% + 4px);
      left: 0;
      right: 0;
      background: rgba(24, 24, 26, 0.98);
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 8px;
      padding: 4px;
      z-index: 200;
      max-height: 220px;
      overflow-y: auto;
      backdrop-filter: blur(16px);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.7), inset 0 1px 0 rgba(255, 255, 255, 0.05);
      animation: dropdown-fade-in 150ms ease-out;
    }
    .custom-select-dropdown::-webkit-scrollbar {
      width: 4px;
    }
    .custom-select-dropdown::-webkit-scrollbar-thumb {
      background: rgba(255, 255, 255, 0.15);
      border-radius: 4px;
    }
    @keyframes dropdown-fade-in {
      from { opacity: 0; transform: translateY(-4px); }
      to { opacity: 1; transform: translateY(0); }
    }
    .custom-select-option {
      padding: 6px 10px;
      border-radius: 6px;
      color: #aaaaaa;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      transition: all 150ms ease;
    }
    .custom-select-option:hover {
      background: rgba(59, 130, 246, 0.15);
      color: #ffffff;
    }
    .custom-select-option.selected {
      background: #1a2a3a;
      color: #3b82f6;
      font-weight: 600;
      border: 1px solid rgba(59, 130, 246, 0.2);
    }
    .settings-input-num {
      background: transparent;
      border: none;
      color: #3b82f6;
      padding: 4px 6px;
      font-size: 12px;
      font-weight: 700;
      width: 48px;
      text-align: center;
      outline: none;
      box-shadow: none;
    }
    .settings-input-num::-webkit-outer-spin-button,
    .settings-input-num::-webkit-inner-spin-button {
      -webkit-appearance: none;
      margin: 0;
    }
    .settings-input-num[type=number] {
      -moz-appearance: textfield;
    }
    .input-container {
      display: flex;
      align-items: center;
      background: #18181a;
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 8px;
      padding: 2px 10px 2px 2px;
      gap: 6px;
      transition: all 200ms ease;
      box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.5);
    }
    .input-container:hover {
      border-color: rgba(59, 130, 246, 0.4);
      box-shadow: 0 0 8px rgba(59, 130, 246, 0.1);
    }
    .input-container:focus-within {
      border-color: #3b82f6;
      box-shadow: 0 0 12px rgba(59, 130, 246, 0.25);
    }
    .unit-label {
      font-size: 10px;
      color: #666;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
  `]
})
export class SettingsPanelComponent implements OnInit, OnDestroy {
  private powerPollTimer: ReturnType<typeof setInterval> | null = null;
  private actionOverlay = inject(ActionOverlayService);
  @Output() showToast = new EventEmitter<{ message: string; type: 'success' | 'error' | 'info' }>();

  settings: AppSettings = {
    minimizeToTray: false,
    startOnStartup: false,
    logExportSchedule: 'disabled',
    customLogExportHours: 1,
    exportOnShutdown: false,
    widget: {
      showTemp: true,
      showTdp: true,
      showFan: true,
      showProfiles: true
    },
    acDcAutoSwitch: false,
    acProfileName: 'table',
    batteryProfileName: 'battery',
    chargeLimitEnabled: false
  };

  isWidgetRunning = false;
  lastExportTimeLabel = 'Never';
  onAc = true;
  batteryPercent = 255;
  powerSourceLabel = 'Detecting…';
  profileDropdown: 'ac' | 'dc' | null = null;
  profileOptions: { name: string; label: string }[] = [...DEFAULT_PROFILES.map((p: any) => ({ name: p.name, label: p.label }))];
  batteryHealth: {
    supported: boolean;
    healthMode: boolean;
    settingName: string;
    currentValue: string;
    reason: string;
    loading: boolean;
  } = {
    supported: false,
    healthMode: false,
    settingName: '',
    currentValue: '',
    reason: '',
    loading: true
  };

  dropdownOpen = false;
  dropdownOptions: { value: AppSettings['logExportSchedule']; label: string }[] = [
    { value: 'disabled', label: 'Disabled' },
    { value: '1h', label: 'Every 1 Hour' },
    { value: '6h', label: 'Every 6 Hours' },
    { value: '24h', label: 'Every 24 Hours' },
    { value: 'custom', label: 'Custom Hours' }
  ];

  toggleDropdown() {
    this.dropdownOpen = !this.dropdownOpen;
  }

  selectOption(value: AppSettings['logExportSchedule']) {
    this.settings.logExportSchedule = value;
    this.dropdownOpen = false;
    this.onLogScheduleChange();
  }

  getSelectedLabel(): string {
    const found = this.dropdownOptions.find(opt => opt.value === this.settings.logExportSchedule);
    return found ? found.label : 'Disabled';
  }

  @HostListener('document:click')
  onDocumentClick() {
    this.dropdownOpen = false;
    this.profileDropdown = null;
  }

  async ngOnInit() {
    await this.loadSettings();
    this.checkWidgetStatus();
    this.updateLastExportTimeLabel();
    await this.loadProfileOptions();
    await this.refreshPowerStatus();
    await this.refreshBatteryHealth();
    this.powerPollTimer = setInterval(() => void this.refreshPowerStatus(), 3000);

    // Sync autostart status with OS registry
    try {
      this.settings.startOnStartup = await invoke<boolean>('get_autostart');
    } catch (e) {
      console.error('Failed to get autostart status from OS', e);
    }

    // Listen to manual or scheduled export refresh times
    window.addEventListener('refresh_last_export_time', () => {
      this.updateLastExportTimeLabel();
    });
    
    // Listen to layout changes in real-time (e.g. when widget panels are hidden)
    try {
      const win = getCurrentWebviewWindow();
      await win.listen<WidgetSettings>('layout_changed', (event) => {
        this.settings.widget = event.payload;
      });
      await win.listen<{ onAc?: boolean; batteryPercent?: number; sourceLabel?: string }>('power_source_changed', (event) => {
        this.applyPowerPayload(event.payload);
      });
      await win.listen<{ onAc?: boolean }>('profile_applied', (event) => {
        if (typeof event.payload?.onAc === 'boolean') {
          this.onAc = event.payload.onAc;
        }
      });
    } catch (e) {
      console.error('Failed to listen to layout_changed in settings panel', e);
    }
  }

  ngOnDestroy() {
    if (this.powerPollTimer) {
      clearInterval(this.powerPollTimer);
      this.powerPollTimer = null;
    }
  }

  private applyPowerPayload(payload: { onAc?: boolean; batteryPercent?: number; sourceLabel?: string } | null | undefined) {
    if (!payload) return;
    if (typeof payload.onAc === 'boolean') {
      this.onAc = payload.onAc;
    }
    if (payload.batteryPercent !== undefined && payload.batteryPercent !== null) {
      this.batteryPercent = Number(payload.batteryPercent);
    }
    if (payload.sourceLabel) {
      this.powerSourceLabel = payload.sourceLabel;
    } else if (typeof payload.onAc === 'boolean') {
      this.powerSourceLabel = payload.onAc ? 'AC power (adapter)' : 'On battery';
    }
  }

  async loadSettings() {
    try {
      const config = await invoke<AppSettings>('get_app_config');
      if (config) {
        // Map widget config fields if present
        this.settings.minimizeToTray = config.minimizeToTray ?? false;
        this.settings.startOnStartup = config.startOnStartup ?? false;
        this.settings.logExportSchedule = config.logExportSchedule ?? 'disabled';
        this.settings.customLogExportHours = config.customLogExportHours ?? 1;
        this.settings.exportOnShutdown = config.exportOnShutdown ?? false;
        this.settings.acDcAutoSwitch = (config as any).acDcAutoSwitch ?? false;
        this.settings.acProfileName = (config as any).acProfileName || 'table';
        this.settings.batteryProfileName = (config as any).batteryProfileName || 'battery';
        this.settings.chargeLimitEnabled = (config as any).chargeLimitEnabled ?? false;
        if (config.widget) {
          this.settings.widget = {
            showTemp: config.widget.showTemp ?? true,
            showTdp: config.widget.showTdp ?? true,
            showFan: config.widget.showFan ?? true,
            showProfiles: config.widget.showProfiles ?? true
          };
        }
      }
    } catch (e) {
      console.error('Failed to load settings from backend', e);
    }
  }

  async saveSettings() {
    try {
      // Get the complete AppConfig structure from backend first, merge our settings panel updates, and save it
      const currentConfig = await invoke<any>('get_app_config');
      const mergedConfig = {
        ...currentConfig,
        minimizeToTray: this.settings.minimizeToTray,
        startOnStartup: this.settings.startOnStartup,
        logExportSchedule: this.settings.logExportSchedule,
        customLogExportHours: this.settings.customLogExportHours,
        exportOnShutdown: this.settings.exportOnShutdown,
        acDcAutoSwitch: this.settings.acDcAutoSwitch,
        acProfileName: this.settings.acProfileName,
        batteryProfileName: this.settings.batteryProfileName,
        chargeLimitEnabled: this.settings.chargeLimitEnabled,
        widget: {
          showTemp: this.settings.widget.showTemp,
          showTdp: this.settings.widget.showTdp,
          showFan: this.settings.widget.showFan,
          showProfiles: this.settings.widget.showProfiles
        }
      };
      await invoke('save_app_config', { config: mergedConfig });
    } catch (e) {
      console.error('Failed to save settings to backend', e);
    }
  }

  profileLabel(name: string): string {
    return this.profileOptions.find(p => p.name === name)?.label || name || 'Select profile';
  }

  toggleProfileDropdown(which: 'ac' | 'dc') {
    this.profileDropdown = this.profileDropdown === which ? null : which;
    this.dropdownOpen = false;
  }

  async loadProfileOptions() {
    const options = [...DEFAULT_PROFILES.map((p: any) => ({ name: p.name, label: p.label }))];
    try {
      const raw = await invoke<string>('load_custom_presets');
      const custom = JSON.parse(raw || '[]');
      if (Array.isArray(custom)) {
        for (const p of custom) {
          if (p?.name) options.push({ name: p.name, label: p.label || p.name });
        }
      }
    } catch (e) {
      console.error('Failed to load custom presets for power-source picker', e);
    }
    this.profileOptions = options;
  }

  async refreshPowerStatus() {
    try {
      const status = await invoke<{
        onAc: boolean;
        batteryPercent?: number;
        sourceLabel?: string;
      }>('get_power_status');
      this.applyPowerPayload(status);
    } catch (e) {
      console.error('Failed to read AC line status', e);
    }
  }

  private invokeWithTimeout<T>(cmd: string, args?: Record<string, unknown>, ms = 8000): Promise<T> {
    return Promise.race([
      invoke<T>(cmd, args),
      new Promise<T>((_, reject) =>
        setTimeout(() => reject(new Error(`${cmd} timed out after ${ms}ms`)), ms)
      )
    ]);
  }

  async refreshBatteryHealth() {
    this.batteryHealth.loading = true;
    try {
      const status = await this.invokeWithTimeout<any>('get_battery_health_status');
      this.batteryHealth = {
        supported: !!status?.supported,
        healthMode: !!status?.healthMode,
        settingName: status?.settingName || '',
        currentValue: status?.currentValue || '',
        reason: status?.reason || '',
        loading: false
      };
      this.settings.chargeLimitEnabled = this.batteryHealth.healthMode;
    } catch (e) {
      this.batteryHealth = {
        supported: false,
        healthMode: false,
        settingName: '',
        currentValue: '',
        reason: String(e),
        loading: false
      };
    }
  }

  async onAutoSwitchToggle() {
    this.actionOverlay.show(this.settings.acDcAutoSwitch ? 'Enabling AC/DC auto-switch...' : 'Disabling AC/DC auto-switch...');
    try {
      await this.saveSettings();
      this.showToast.emit({
        message: this.settings.acDcAutoSwitch ? 'AC/battery auto-switch enabled' : 'AC/battery auto-switch disabled',
        type: 'success'
      });
      if (this.settings.acDcAutoSwitch) {
        const name = this.onAc ? this.settings.acProfileName : this.settings.batteryProfileName;
        try {
          await invoke('apply_named_profile', { name, rememberForPowerSource: false, source: 'power-source' });
        } catch (e) {
          this.showToast.emit({ message: 'Failed to apply power-source profile: ' + e, type: 'error' });
        }
      }
    } finally {
      await this.actionOverlay.hide(250);
    }
  }

  async selectPowerProfile(which: 'ac' | 'dc', name: string) {
    this.profileDropdown = null;
    if (which === 'ac') this.settings.acProfileName = name;
    else this.settings.batteryProfileName = name;
    this.actionOverlay.show(`Setting ${which === 'ac' ? 'AC' : 'Battery'} profile to ${this.profileLabel(name)}...`);
    try {
      await this.saveSettings();
      const shouldApply = this.settings.acDcAutoSwitch && ((which === 'ac') === this.onAc);
      this.showToast.emit({
        message: `${which === 'ac' ? 'AC' : 'Battery'} profile set to ${this.profileLabel(name)}`,
        type: 'success'
      });
      if (shouldApply) {
        try {
          await invoke('apply_named_profile', { name, rememberForPowerSource: false, source: 'power-source' });
        } catch (e) {
          this.showToast.emit({ message: 'Failed to apply profile: ' + e, type: 'error' });
        }
      }
    } finally {
      await this.actionOverlay.hide(250);
    }
  }

  async onChargeLimitToggle(enabled: boolean) {
    if (!this.batteryHealth.supported) return;
    this.batteryHealth.loading = true;
    this.actionOverlay.show('Updating Battery Health Manager...');
    try {
      const status = await invoke<any>('set_battery_health_mode', { enabled });
      this.batteryHealth = {
        supported: !!status?.supported,
        healthMode: !!status?.healthMode,
        settingName: status?.settingName || this.batteryHealth.settingName,
        currentValue: status?.currentValue || '',
        reason: status?.reason || '',
        loading: false
      };
      this.settings.chargeLimitEnabled = this.batteryHealth.healthMode;
      this.showToast.emit({
        message: this.batteryHealth.healthMode ? 'Charge limit set to ~80%' : 'Charge limit released (BIOS default)',
        type: 'success'
      });
    } catch (e) {
      this.batteryHealth.loading = false;
      this.batteryHealth.healthMode = !enabled;
      this.showToast.emit({ message: 'Could not change Battery Health Manager: ' + e, type: 'error' });
    } finally {
      await this.actionOverlay.hide(250);
    }
  }

  async toggleAutostart() {
    try {
      await invoke('set_autostart', { enabled: this.settings.startOnStartup });
      this.saveSettings();
      this.showToast.emit({ message: this.settings.startOnStartup ? 'Autostart enabled!' : 'Autostart disabled!', type: 'success' });
    } catch (e) {
      this.showToast.emit({ message: 'Failed to update autostart: ' + e, type: 'error' });
      this.settings.startOnStartup = !this.settings.startOnStartup;
    }
  }

  getFormattedTimestamp(): string {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  }

  async exportDebugLogs() {
    try {
      this.showToast.emit({ message: 'Exporting debug logs...', type: 'info' });
      const timestampStr = this.getFormattedTimestamp();
      const path = await invoke<string>('export_debug_logs', { isScheduled: false, timestamp: timestampStr });
      
      try {
        await navigator.clipboard.writeText(path);
        this.showToast.emit({ message: `Logs exported & path copied to clipboard: ${path}`, type: 'success' });
      } catch (err) {
        this.showToast.emit({ message: `Logs successfully exported to ${path}`, type: 'success' });
      }
    } catch (e) {
      this.showToast.emit({ message: 'Failed to export debug logs: ' + e, type: 'error' });
    }
  }

  onLogScheduleChange() {
    this.saveSettings();
    window.dispatchEvent(new Event('sync_log_schedule'));
    this.showToast.emit({ message: 'Scheduled log export updated!', type: 'success' });
  }

  onCustomHoursChange() {
    this.saveSettings();
    window.dispatchEvent(new Event('sync_log_schedule'));
    this.showToast.emit({ message: 'Schedule custom interval updated!', type: 'success' });
  }

  async toggleExportOnShutdown() {
    try {
      this.saveSettings();
      await invoke('set_export_on_shutdown', { enabled: this.settings.exportOnShutdown });
      this.showToast.emit({ message: this.settings.exportOnShutdown ? 'Export on shutdown enabled!' : 'Export on shutdown disabled!', type: 'success' });
    } catch (e) {
      this.showToast.emit({ message: 'Failed to sync shutdown setting: ' + e, type: 'error' });
      this.settings.exportOnShutdown = !this.settings.exportOnShutdown;
      this.saveSettings();
    }
  }

  updateLastExportTimeLabel() {
    const val = localStorage.getItem('last_scheduled_export_time');
    if (val) {
      const ts = parseInt(val, 10);
      if (!isNaN(ts) && ts > 0) {
        this.lastExportTimeLabel = new Date(ts).toLocaleString();
        return;
      }
    }
    this.lastExportTimeLabel = 'Never';
  }

  async checkWidgetStatus() {
    try {
      const widgetWin = await WebviewWindow.getByLabel('widget');
      this.isWidgetRunning = widgetWin !== null;
    } catch (e) {
      this.isWidgetRunning = false;
    }
  }

  async toggleWidget() {
    try {
      const label = 'widget';
      const widgetWin = await WebviewWindow.getByLabel(label);
      if (widgetWin) {
        await widgetWin.close();
        this.isWidgetRunning = false;
      } else {
        // Calculate initial height based on enabled panels
        const height = this.calculateWidgetHeight();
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
        this.isWidgetRunning = true;
      }
    } catch (e) {
      console.error('Failed to toggle widget window', e);
    }
  }

  calculateWidgetHeight(): number {
    let height = 32; // Header
    if (this.settings.widget.showTemp) height += 48;
    if (this.settings.widget.showTdp) height += 36;
    if (this.settings.widget.showFan) height += 36;
    if (this.settings.widget.showProfiles) height += 36;
    return height;
  }

  async updateWidgetLayout() {
    // Notify the widget window if it is running to adjust its height
    try {
      const widgetWin = await WebviewWindow.getByLabel('widget');
      if (widgetWin) {
        // Emit layout change event
        await widgetWin.emit('layout_changed', this.settings.widget);
      }
    } catch (e) {
      console.error('Failed to notify widget layout change', e);
    }
  }
}
