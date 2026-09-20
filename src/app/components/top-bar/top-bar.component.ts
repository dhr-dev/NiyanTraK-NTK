import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-top-bar',
  standalone: true,
  imports: [CommonModule],
  template: `
    <!-- TOP BAR -->
    <header class="topbar" [class.topbar--shifted]="isAboutPage">
      <div class="brand">
        <img class="brand-logo" [class.brand-logo--shifted]="isAboutPage" src="assets/icons/Workmark-transparent-2.png" alt="NiyanTraK">
        <span class="brand-sep" *ngIf="cpuName && !isAboutPage">|</span>
        <span class="brand-sub" *ngIf="cpuName && !isAboutPage">{{ cpuName }}</span>
      </div>

      <!-- DYNAMIC ISLAND CAPSULE -->
      <div class="dynamic-island-container">
        <!-- Main Status Island (morphs to GO BACK button on About page) -->
        <div class="dynamic-island" 
          [class.dynamic-island--active]="activeToast" 
          [class.dynamic-island--success]="activeToast?.type === 'success'" 
          [class.dynamic-island--error]="activeToast?.type === 'error'" 
          [class.dynamic-island--info]="activeToast?.type === 'info'"
          [class.dynamic-island--back]="isAboutPage && !activeToast"
          (click)="isAboutPage && !activeToast ? goBack() : null"
        >
          <ng-container *ngIf="!activeToast; else toastTemplate">
            <ng-container *ngIf="isAboutPage; else idleNormal">
              <span class="island-icon" style="color: #f59e0b; font-size: 16px; font-weight: bold; transition: none;">&lt;-</span>
              <span class="island-label" style="color: #f59e0b; transition: none;">GO BACK</span>
            </ng-container>
            <ng-template #idleNormal>
              <!-- Idle state: displays active profile -->
              <span class="island-icon">⚡</span>
              <span class="island-label">{{ activeProfileLabel ? activeProfileLabel.toUpperCase() : 'MANUAL' }}</span>
            </ng-template>
          </ng-container>
          <ng-template #toastTemplate>
            <!-- Toast morph state -->
            <span class="island-icon-toast">
              <ng-container *ngIf="activeToast.type === 'success'">✓</ng-container>
              <ng-container *ngIf="activeToast.type === 'error'">⚠️</ng-container>
              <ng-container *ngIf="activeToast.type === 'info'">
                <svg class="island-spinner" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" width="10" height="10" style="display: block;">
                  <circle cx="12" cy="12" r="10" stroke="rgba(59, 130, 246, 0.2)"></circle>
                  <path d="M12 2a10 10 0 0 1 10 10" stroke="#3b82f6" stroke-linecap="round"></path>
                </svg>
              </ng-container>
            </span>
            <span class="island-message-toast">{{ activeToast.message }}</span>
          </ng-template>
        </div>

        <!-- Twin Warning Island -->
        <div class="dynamic-island dynamic-island--warning" *ngIf="unsavedChanges">
          <span class="island-icon warning-pulse">⚠️</span>
          <span class="island-label warning-text">UNSAVED CHANGES</span>
        </div>
      </div>

      <div class="topbar-right">
        <div class="status-pill">{{ statusText }}</div>
        <button
          type="button"
          class="power-capsule"
          [class.power-capsule--ac]="powerOnAc"
          [class.power-capsule--dc]="!powerOnAc"
          [title]="powerCapsuleTitle"
          (click)="openPowerSettings()"
        >
          <span class="power-capsule-icon">{{ powerOnAc ? '⚡' : '🔋' }}</span>
          <span class="power-capsule-src">{{ powerOnAc ? 'AC' : 'BAT' }}</span>
          <span class="power-capsule-pct" *ngIf="batteryPercent <= 100">{{ batteryPercent }}%</span>
        </button>
      </div>
    </header>
  `,
  styles: [`
    /* ─── TOPBAR ─── */
    .topbar {
      height: 62px;
      min-height: 62px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 16px 0px 16px;
      background: #0d0d0d;
      border-bottom: none;
      flex-shrink: 0;
      user-select: none;
      position: relative;
      transition: height 300ms cubic-bezier(0.34, 1.56, 0.64, 1), min-height 300ms cubic-bezier(0.34, 1.56, 0.64, 1), padding 300ms cubic-bezier(0.34, 1.56, 0.64, 1);
    }
    .topbar--shifted {
      height: 102px;
      min-height: 102px;
      padding: 12px 16px 4px 16px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .brand-logo {
      height: 102px;
      object-fit: contain;
      display: block;
      margin-left: -16px;
      transform: scale(1);
      transform-origin: left center;
      transition: margin-left 300ms cubic-bezier(0.34, 1.56, 0.64, 1), transform 300ms cubic-bezier(0.34, 1.56, 0.64, 1);
    }
    .brand-logo--shifted {
      margin-left: -16px;
      transform: scale(1.65);
    }
    .brand-sep { color: #333; font-size: 14px; font-weight: 300; margin: 0 -4px; }
    .brand-sub { font-size: 11px; color: #777; font-weight: 600; font-family: inherit; letter-spacing: 0.02em; }
    .topbar-right {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
      z-index: 2;
    }
    .status-pill {
      padding: 4px 12px;
      border-radius: 9999px;
      background: #1e1e1e;
      border: 1px solid #2a2a2a;
      font-size: 11px;
      color: #888;
      white-space: nowrap;
    }
    .power-capsule {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 10px;
      border-radius: 9999px;
      background: #1e1e1e;
      border: 1px solid #2a2a2a;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.04em;
      color: #bbb;
      cursor: pointer;
      white-space: nowrap;
      line-height: 1;
    }
    .power-capsule:hover {
      filter: brightness(1.12);
    }
    .power-capsule--ac {
      border-color: rgba(34, 197, 94, 0.45);
      background: rgba(34, 197, 94, 0.12);
      color: #86efac;
      box-shadow: 0 0 10px rgba(34, 197, 94, 0.12);
    }
    .power-capsule--dc {
      border-color: rgba(245, 158, 11, 0.45);
      background: rgba(245, 158, 11, 0.12);
      color: #fcd34d;
      box-shadow: 0 0 10px rgba(245, 158, 11, 0.12);
    }
    .power-capsule-icon { font-size: 11px; line-height: 1; }
    .power-capsule-pct { font-weight: 600; opacity: 0.9; font-variant-numeric: tabular-nums; }

    /* ─── DYNAMIC ISLAND ─── */
    .dynamic-island-container {
      position: absolute;
      left: 50%;
      top: 15px;
      transform: translateX(-50%);
      display: flex;
      justify-content: center;
      align-items: center;
      z-index: 1000;
      pointer-events: none;
      gap: 12px;
    }
    .dynamic-island {
      pointer-events: auto;
      display: flex;
      align-items: center;
      gap: 8px;
      background: rgba(20, 20, 22, 0.85);
      border: 1.5px solid rgba(59, 130, 246, 0.25);
      backdrop-filter: blur(12px);
      padding: 6px 14px;
      border-radius: 9999px;
      min-width: 140px;
      justify-content: center;
      transition: all 400ms cubic-bezier(0.175, 0.885, 0.32, 1.275);
      box-shadow: 0 4px 12px rgba(0,0,0,0.5), inset 0 1px 1px rgba(255,255,255,0.03), 0 0 10px rgba(59, 130, 246, 0.08);
      color: #999;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.05em;
    }
    .dynamic-island .island-icon {
      font-size: 12px;
      color: #3b82f6;
      transition: transform 300ms ease;
    }
    .dynamic-island:hover .island-icon {
      transform: scale(1.15) rotate(15deg);
    }
    
    /* Active toast state: spring morph expansion */
    .dynamic-island--active {
      min-width: 280px;
      max-width: 450px;
      padding: 8px 20px;
      background: rgba(15, 15, 17, 0.95);
      color: #e0e0e0;
      animation: island-spring 350ms cubic-bezier(0.175, 0.885, 0.32, 1.275);
    }
    
    .dynamic-island--warning {
      border-color: rgba(245, 158, 11, 0.4);
      box-shadow: 0 4px 12px rgba(0,0,0,0.5), inset 0 1px 1px rgba(255,255,255,0.03), 0 0 12px rgba(245, 158, 11, 0.15);
      animation: island-entry 350ms cubic-bezier(0.175, 0.885, 0.32, 1.275);
    }
    .dynamic-island--back {
      border-color: rgba(245, 158, 11, 0.5) !important;
      box-shadow: 0 4px 12px rgba(0,0,0,0.5), inset 0 1px 1px rgba(255,255,255,0.03), 0 0 12px rgba(245, 158, 11, 0.25) !important;
      color: #f59e0b !important;
      cursor: pointer;
      pointer-events: auto;
    }
    .dynamic-island--back .island-icon {
      font-size: 16px !important;
      color: #f59e0b !important;
    }
    .dynamic-island--back:hover {
      background: rgba(245, 158, 11, 0.08) !important;
      border-color: #f59e0b !important;
      box-shadow: 0 4px 12px rgba(0,0,0,0.6), inset 0 1px 1px rgba(255,255,255,0.03), 0 0 16px rgba(245, 158, 11, 0.4) !important;
    }
    
    .warning-pulse {
      color: #f59e0b;
      animation: warning-blink 1.5s infinite ease-in-out;
      display: inline-block;
    }
    
    .warning-text {
      color: #f59e0b;
      font-weight: 700;
    }
    
    @keyframes island-entry {
      0% {
        opacity: 0;
        transform: scale(0.8) translateY(-10px);
      }
      100% {
        opacity: 1;
        transform: scale(1) translateY(0);
      }
    }
    
    @keyframes warning-blink {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.6; transform: scale(1.1); }
    }
    
    .dynamic-island--success {
      border-color: #22c55e;
      box-shadow: 0 0 15px rgba(34, 197, 94, 0.25), 0 8px 32px rgba(0,0,0,0.7);
    }
    .dynamic-island--error {
      border-color: #ef4444;
      box-shadow: 0 0 15px rgba(239, 68, 68, 0.25), 0 8px 32px rgba(0,0,0,0.7);
    }
    .dynamic-island--info {
      border-color: #3b82f6;
      box-shadow: 0 0 15px rgba(59, 130, 246, 0.25), 0 8px 32px rgba(0,0,0,0.7);
    }
    
    .island-icon-toast {
      font-size: 11px;
      font-weight: 700;
      width: 16px;
      height: 16px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    
    .dynamic-island--success .island-icon-toast { background: rgba(34,197,94,0.15); color: #22c55e; }
    .dynamic-island--error .island-icon-toast { background: rgba(239,68,68,0.15); color: #ef4444; }
    .dynamic-island--info .island-icon-toast { background: rgba(59,130,246,0.15); color: #3b82f6; }
    
    .island-spinner {
      animation: spin 1s linear infinite;
    }
    @keyframes spin {
      0% { transform: rotate(0deg); }
      100% { transform: rotate(360deg); }
    }
    
    .island-message-toast {
      font-size: 12px;
      font-weight: 500;
      letter-spacing: normal;
      text-transform: none;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    
    @keyframes island-spring {
      0% { transform: scale(0.9); }
      70% { transform: scale(1.05); }
      100% { transform: scale(1); }
    }
  `]
})
export class TopBarComponent {
  @Input() statusText: string = '';
  @Input() activeProfileLabel: string = '';
  @Input() activeToast: any = null;
  @Input() cpuName: string = '';
  @Input() unsavedChanges: boolean = false;
  @Input() isAboutPage: boolean = false;
  @Input() powerOnAc: boolean = true;
  @Input() batteryPercent: number = 255;
  @Input() powerSourceLabel: string = '';
  @Output() back = new EventEmitter<void>();
  @Output() openSettings = new EventEmitter<void>();

  get powerCapsuleTitle(): string {
    const src = this.powerSourceLabel || (this.powerOnAc ? 'AC power' : 'On battery');
    const bat = this.batteryPercent <= 100 ? ` · ${this.batteryPercent}%` : '';
    return `${src}${bat} — open power settings`;
  }

  goBack() {
    this.back.emit();
  }

  openPowerSettings() {
    this.openSettings.emit();
  }
}
