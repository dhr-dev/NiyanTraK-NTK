import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { GpuTelemetry } from '../../gpu.service';

@Component({
  selector: 'app-gpu-power-panel',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="card" [class.container-busy]="busy" [class.skeleton-active]="loading" [class.card--disabled]="!available">
      <div class="card-header">
        <div class="header-stack">
          <h2 class="section-title">GPU Power &amp; Clamp</h2>
          <span class="gpu-name" *ngIf="telemetry?.name">{{ telemetry?.name }}</span>
        </div>
        <button class="apply-btn-inline" (click)="apply.emit()" [disabled]="!available">Apply</button>
      </div>

      <div *ngIf="!available" class="notice-banner">
        <span class="notice-icon">ℹ</span>
        <span>{{ telemetry?.message || 'NVIDIA GPU / nvidia-smi not detected. GPU clamp controls are unavailable.' }}</span>
      </div>

      <div class="telemetry-pills" *ngIf="available">
        <div class="pill">
          <span class="pill-lbl">TEMP</span>
          <span class="pill-val">{{ (telemetry?.temperature_c || 0) | number:'1.0-0' }}°C</span>
        </div>
        <div class="pill">
          <span class="pill-lbl">POWER</span>
          <span class="pill-val">{{ (telemetry?.power_w || 0) | number:'1.0-0' }}W</span>
        </div>
        <div class="pill">
          <span class="pill-lbl">CLOCK</span>
          <span class="pill-val">{{ telemetry?.core_clock_mhz || 0 }} MHz</span>
        </div>
      </div>

      <div class="tdp-section" [class.disabled-section]="!available">
        <div class="tdp-display-row">
          <div class="tdp-mode-stack">
            <label class="toggle-row">
              <input type="checkbox" class="native-checkbox" [ngModel]="clockLimitEnabled" (ngModelChange)="onEnabledChange($event)" [disabled]="!available" />
              <span class="tdp-mode-badge">FREQ CLAMP</span>
            </label>
            <span class="tdp-mode-sub">{{ clockLimitEnabled ? 'Max core clock locked' : 'Stock boost unlocked' }}</span>
          </div>
          <span class="tdp-value">{{ clockLimitMhz }} MHz</span>
        </div>
        <input type="range" class="range-slider" id="gpu-clock-slider"
          min="1100" max="1800" step="25"
          [disabled]="!available || !clockLimitEnabled"
          [ngModel]="clockLimitMhz"
          (ngModelChange)="onClockChange($event)"
          [ngStyle]="{'--fill-pct': clockSliderFill}"/>
        <div class="tdp-range-labels">
          <span>1100 MHz</span><span>1425 sweet</span><span>1800 MHz</span>
        </div>
      </div>

      <div class="tdp-section" [class.disabled-section]="!available || !isHp">
        <div class="tdp-display-row">
          <div class="tdp-mode-stack">
            <span class="tdp-mode-badge tgp-badge">EC TGP</span>
            <span class="tdp-mode-sub">{{ isHp ? 'HP dynamic boost policy' : 'HP WMI not available' }}</span>
          </div>
        </div>
        <div class="tgp-row">
          <button class="tgp-btn" [class.tgp-btn--on]="tgpMode === 'min'" (click)="onTgpChange('min')" [disabled]="!available || !isHp">Min</button>
          <button class="tgp-btn" [class.tgp-btn--on]="tgpMode === 'med'" (click)="onTgpChange('med')" [disabled]="!available || !isHp">Med</button>
          <button class="tgp-btn" [class.tgp-btn--on]="tgpMode === 'max'" (click)="onTgpChange('max')" [disabled]="!available || !isHp">Max</button>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .card {
      position: relative;
      z-index: 1;
      background: rgba(255, 255, 255, 0.04);
      backdrop-filter: blur(28px) brightness(1.08) saturate(160%);
      -webkit-backdrop-filter: blur(28px) brightness(1.08) saturate(160%);
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 14px;
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      height: 100%;
      min-height: 220px;
      box-sizing: border-box;
      box-shadow:
        0 8px 32px 0 rgba(0, 0, 0, 0.5),
        inset 0 1px 0 rgba(255, 255, 255, 0.12),
        inset 0 -1px 0 rgba(0, 0, 0, 0.2);
      overflow: hidden;
    }
    .card::before {
      content: '';
      position: absolute;
      inset: 0;
      border-radius: inherit;
      background: linear-gradient(135deg, rgba(255,255,255,0.07) 0%, rgba(255,255,255,0.01) 40%, rgba(255,255,255,0) 60%);
      pointer-events: none;
      z-index: 0;
    }
    .card > * { position: relative; z-index: 1; }
    .card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
      margin-bottom: 2px;
    }
    .header-stack { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .section-title { margin: 0; font-size: 12px; letter-spacing: 0.04em; text-transform: uppercase; color: #d1d5db; }
    .gpu-name { font-size: 10px; color: #76b900; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 220px; }
    .apply-btn-inline {
      background: rgba(59, 130, 246, 0.16);
      color: #93c5fd;
      border: 1px solid rgba(59, 130, 246, 0.35);
      border-radius: 8px;
      padding: 4px 10px;
      font-size: 11px;
      font-weight: 600;
    }
    .apply-btn-inline:hover { background: rgba(59, 130, 246, 0.28); }
    .apply-btn-inline:disabled { opacity: 0.4; cursor: not-allowed; }
    .notice-banner {
      display: flex; align-items: center; gap: 8px;
      padding: 8px 10px; border-radius: 8px;
      background: rgba(59, 130, 246, 0.12);
      border: 1px solid rgba(59, 130, 246, 0.25);
      color: #93c5fd; font-size: 11px; line-height: 1.3;
    }
    .telemetry-pills { display: flex; gap: 8px; }
    .pill {
      flex: 1;
      background: rgba(0,0,0,0.22);
      border: 1px solid rgba(255,255,255,0.06);
      border-radius: 8px;
      padding: 6px 8px;
      display: flex; flex-direction: column; gap: 2px;
    }
    .pill-lbl { font-size: 9px; letter-spacing: 0.08em; color: #888; font-weight: 700; }
    .pill-val { font-size: 14px; font-weight: 600; color: #fff; }
    .tdp-section { display: flex; flex-direction: column; gap: 4px; }
    .tdp-display-row { display: flex; align-items: center; justify-content: space-between; }
    .tdp-mode-stack { display: flex; flex-direction: column; gap: 1px; }
    .toggle-row { display: flex; align-items: center; gap: 6px; }
    .native-checkbox { accent-color: #76b900; width: 13px; height: 13px; margin: 0; }
    .tdp-mode-badge {
      font-size: 10px; font-weight: 700; color: #76b900;
      background: rgba(118, 185, 0, 0.12);
      padding: 2px 6px; border-radius: 4px; text-transform: uppercase; letter-spacing: 0.08em;
      display: inline-block; width: fit-content;
    }
    .tgp-badge { color: #3b82f6; background: rgba(59, 130, 246, 0.1); }
    .tdp-mode-sub { font-size: 11px; color: #aaa; font-style: italic; }
    .tdp-value { font-size: 18px; font-weight: 600; color: #fff; }
    .tdp-range-labels { display: flex; justify-content: space-between; font-size: 11px; color: #bbb; }
    .range-slider {
      -webkit-appearance: none; appearance: none; width: 100%; height: 6px; border-radius: 999px;
      background: linear-gradient(to right, #76b900 var(--fill-pct, 0%), rgba(255,255,255,0.12) var(--fill-pct, 0%));
      outline: none;
    }
    .range-slider::-webkit-slider-thumb {
      -webkit-appearance: none; width: 18px; height: 18px; border-radius: 50%;
      background: #fff; border: 2px solid #76b900; cursor: pointer;
    }
    .range-slider:disabled { opacity: 0.4; cursor: not-allowed; }
    .tgp-row { display: flex; gap: 8px; }
    .tgp-btn {
      flex: 1; padding: 7px 0; border-radius: 8px; font-size: 11px; font-weight: 700;
      color: #bbb; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08);
    }
    .tgp-btn--on { color: #93c5fd; border-color: rgba(59,130,246,0.45); background: rgba(59,130,246,0.16); }
    .tgp-btn:disabled { opacity: 0.4; cursor: not-allowed; }
    .disabled-section { opacity: 0.45; pointer-events: none; }
    .container-busy { pointer-events: none !important; opacity: 0.65 !important; cursor: wait !important; }
    @keyframes shimmer {
      0% { background-position: 200% 0; }
      100% { background-position: -200% 0; }
    }
    .skeleton-active .section-title,
    .skeleton-active .apply-btn-inline,
    .skeleton-active .tdp-mode-badge,
    .skeleton-active .tdp-value,
    .skeleton-active .pill-val {
      color: transparent !important;
      background: linear-gradient(90deg, rgba(35,35,42,0.6) 25%, rgba(70,70,85,0.7) 50%, rgba(35,35,42,0.6) 75%) !important;
      background-size: 200% 100% !important;
      animation: shimmer 1.4s infinite linear !important;
      border-radius: 4px !important;
    }
  `]
})
export class GpuPowerPanelComponent {
  @Input() loading = false;
  @Input() busy = false;
  @Input() available = false;
  @Input() isHp = true;
  @Input() telemetry: GpuTelemetry | null = null;
  @Input() clockLimitEnabled = false;
  @Input() clockLimitMhz = 1425;
  @Input() tgpMode: '' | 'min' | 'med' | 'max' = '';
  @Output() clockLimitEnabledChange = new EventEmitter<boolean>();
  @Output() clockLimitMhzChange = new EventEmitter<number>();
  @Output() tgpModeChange = new EventEmitter<'min' | 'med' | 'max'>();
  @Output() apply = new EventEmitter<void>();

  get clockSliderFill(): string {
    return `${((this.clockLimitMhz - 1100) / 700) * 100}%`;
  }

  onEnabledChange(val: boolean) {
    this.clockLimitEnabledChange.emit(val);
  }

  onClockChange(val: number) {
    this.clockLimitMhzChange.emit(Number(val));
  }

  onTgpChange(mode: 'min' | 'med' | 'max') {
    this.tgpModeChange.emit(mode);
  }
}
