import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-cpu-power-panel',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="card" [class.container-busy]="busy" [class.skeleton-active]="loading">
      <div class="card-header" style="display: flex; align-items: center; justify-content: space-between; width: 100%; margin-bottom: 4px;">
        <h2 class="section-title" style="margin: 0;">CPU Power & Limits</h2>
        <button class="apply-btn-inline" (click)="apply.emit()" [disabled]="isIntel">Apply</button>
      </div>

      <div *ngIf="isIntel" class="intel-banner">
        <span class="intel-icon">ℹ</span>
        <span>Intel CPU detected. CPU power limit tuning via RyzenAdj is AMD-only.</span>
      </div>

      <!-- TOP ROW: TDP POWER LIMIT -->
      <div class="tdp-section" [class.disabled-section]="isIntel">
        <div class="tdp-display-row">
          <div class="tdp-mode-stack">
            <span class="tdp-mode-badge">{{ mode === 'bed' ? 'BED' : mode.toUpperCase() }}</span>
            <span class="tdp-mode-sub">Active Profile</span>
          </div>
          <span class="tdp-value">{{ isIntel ? '--' : tdp + 'W' }}</span>
        </div>
        <input type="range" class="range-slider" id="tdp-slider"
          min="8" max="55" step="1"
          [disabled]="isIntel"
          [(ngModel)]="tdp"
          (ngModelChange)="onTdpChange($event)"
          [ngStyle]="{'--fill-pct': tdpSliderFill}"/>
        <div class="tdp-range-labels">
          <span>8W</span><span>55W</span>
        </div>
      </div>

      <!-- BOTTOM ROW: DUAL THERMAL TARGETS (Compact rows that never wrap or balloon) -->
      <div class="thermal-compact-container" [class.disabled-section]="isIntel">
        <div class="tdp-section thermal-item">
          <div class="tdp-display-row">
            <span class="tdp-mode-badge thermal-badge">TEMP TARGET</span>
            <span class="thermal-value">{{ isIntel ? '--' : tempLimit + '°C' }}</span>
          </div>
          <input type="range" class="range-slider" id="temp-slider"
            min="50" max="95" step="1"
            [disabled]="isIntel"
            [(ngModel)]="tempLimit"
            (ngModelChange)="onTempLimitChange($event)"
            [ngStyle]="{'--fill-pct': tempSliderFill}"/>
          <div class="tdp-range-labels">
            <span>50°C</span><span>95°C</span>
          </div>
        </div>

        <div class="tdp-section thermal-item">
          <div class="tdp-display-row">
            <span class="tdp-mode-badge thermal-badge skin-badge">SKIN TEMP</span>
            <span class="thermal-value skin-val">{{ isIntel ? '--' : skinTempLimit + '°C' }}</span>
          </div>
          <input type="range" class="range-slider" id="skin-temp-slider"
            min="35" max="65" step="1"
            [disabled]="isIntel"
            [(ngModel)]="skinTempLimit"
            (ngModelChange)="onSkinTempLimitChange($event)"
            [ngStyle]="{'--fill-pct': skinTempSliderFill}"/>
          <div class="tdp-range-labels">
            <span>35°C</span><span>65°C</span>
          </div>
        </div>
      </div>
    </div>
  `,
  styles: [`
    /* ─── CARD (Frosted Glass via brightness+saturate + ::before sheen) ─── */
    .card {
      position: relative;
      z-index: 1;
      background: rgba(255, 255, 255, 0.04);
      backdrop-filter: blur(28px) brightness(1.08) saturate(160%);
      -webkit-backdrop-filter: blur(28px) brightness(1.08) saturate(160%);
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 14px;
      padding: 8px 10px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      height: 100%;
      min-height: 200px;
      box-sizing: border-box;
      box-shadow:
        0 8px 32px 0 rgba(0, 0, 0, 0.5),
        inset 0 1px 0 rgba(255, 255, 255, 0.12),
        inset 0 -1px 0 rgba(0, 0, 0, 0.2);
      overflow: hidden;
    }

    /* ─── SHIMMER FROM STRUCTURE SKELETON RULES ─── */
    @keyframes shimmer {
      0% { background-position: 200% 0; }
      100% { background-position: -200% 0; }
    }
    .skeleton-active .section-title,
    .skeleton-active .apply-btn-inline,
    .skeleton-active .tdp-mode-badge,
    .skeleton-active .tdp-mode-sub,
    .skeleton-active .tdp-value,
    .skeleton-active .tdp-range-labels span {
      color: transparent !important;
      background: linear-gradient(90deg, rgba(35, 35, 42, 0.6) 25%, rgba(70, 70, 85, 0.7) 50%, rgba(35, 35, 42, 0.6) 75%) !important;
      background-size: 200% 100% !important;
      animation: shimmer 1.4s infinite linear !important;
      border-radius: 4px !important;
      border-color: transparent !important;
      box-shadow: none !important;
      user-select: none !important;
      pointer-events: none !important;
    }
    .skeleton-active .range-slider {
      opacity: 0.35 !important;
      pointer-events: none !important;
    }
    /* Specular glass-surface sheen via ::before */
    .card::before {
      content: '';
      position: absolute;
      inset: 0;
      border-radius: inherit;
      background: linear-gradient(
        135deg,
        rgba(255, 255, 255, 0.07) 0%,
        rgba(255, 255, 255, 0.01) 40%,
        rgba(255, 255, 255, 0.00) 60%
      );
      pointer-events: none;
      z-index: 0;
    }
    /* All direct children sit above the ::before sheen */
    .card > * { position: relative; z-index: 1; }
    .section-title { font-size: 13px; font-weight: 600; color: #fff; letter-spacing: 0.02em; }

    /* ─── APPLY BUTTON (Unified with GPU panel) ─── */
    .apply-btn-inline {
      height: 24px;
      padding: 0 12px;
      border-radius: 6px;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      transition: all 180ms cubic-bezier(0.4, 0, 0.2, 1);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(255, 255, 255, 0.06);
      color: #e2e8f0;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.25);
    }
    .apply-btn-inline:hover:not(:disabled) {
      background: rgba(249, 115, 22, 0.22);
      border-color: rgba(249, 115, 22, 0.6);
      color: #f97316;
      box-shadow: 0 0 12px rgba(249, 115, 22, 0.35);
      transform: translateY(-1px);
    }
    .apply-btn-inline:active:not(:disabled) {
      transform: translateY(0) scale(0.96);
    }
    .apply-btn-inline:disabled {
      opacity: 0.35;
      cursor: not-allowed;
      pointer-events: none;
    }

    /* ─── SLIDER (Ryzen / AMD warm orange-crimson) ─── */
    .range-slider {
      -webkit-appearance: none;
      appearance: none;
      width: 100%;
      height: 5px;
      border-radius: 9999px;
      background: linear-gradient(
        to right,
        #f97316 0%,
        #ef4444 var(--fill-pct, 0%),
        rgba(255, 255, 255, 0.08) var(--fill-pct, 0%)
      );
      box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.4);
      outline: none;
      cursor: pointer;
      display: block;
    }
    .range-slider::-webkit-slider-thumb {
      -webkit-appearance: none;
      appearance: none;
      width: 18px; height: 18px;
      border-radius: 50%;
      background: #fff;
      border: 2px solid #f97316;
      cursor: pointer;
      transition: transform 150ms ease, box-shadow 150ms ease;
      position: relative;
      z-index: 1;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.5), 0 0 0 0 rgba(249, 115, 22, 0.35);
    }
    .range-slider::-webkit-slider-thumb:hover {
      transform: scale(1.15);
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5), 0 0 0 4px rgba(249, 115, 22, 0.25);
    }
    .range-slider::-moz-range-thumb {
      width: 18px; height: 18px;
      border-radius: 50%;
      background: #fff;
      border: 2px solid #f97316;
      cursor: pointer;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.5);
    }
    .range-slider:disabled { opacity: 0.4; cursor: not-allowed; }

    .intel-banner {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 10px;
      border-radius: 8px;
      background: rgba(59, 130, 246, 0.12);
      border: 1px solid rgba(59, 130, 246, 0.25);
      color: #93c5fd;
      font-size: 11px;
      line-height: 1.3;
    }
    .intel-icon {
      font-weight: bold;
      font-size: 12px;
    }
    .disabled-section {
      opacity: 0.45;
      pointer-events: none;
    }

    .tdp-section { display: flex; flex-direction: column; gap: 3px; }
    .tdp-display-row { display: flex; align-items: center; justify-content: space-between; }
    .tdp-mode-stack { display: flex; flex-direction: column; gap: 1px; }
    .tdp-mode-badge { font-size: 9.5px; font-weight: 700; color: #f97316; background: rgba(249, 115, 22, 0.12); border: 1px solid rgba(249, 115, 22, 0.25); padding: 2px 6px; border-radius: 4px; text-transform: uppercase; letter-spacing: 0.08em; display: inline-block; width: fit-content; }
    .tdp-mode-sub { font-size: 10px; color: #aaa; font-style: italic; }
    .tdp-value { font-size: 17px; font-weight: 600; color: #fff; line-height: 1; text-shadow: 0 0 12px rgba(249, 115, 22, 0.35); }
    .tdp-range-labels { display: flex; justify-content: space-between; font-size: 9.5px; color: #bbb; }

    /* ─── COMPACT THERMAL DUAL ROW ─── */
    .thermal-compact-container {
      display: flex;
      flex-direction: column;
      gap: 5px;
      margin-top: 1px;
      background: rgba(0, 0, 0, 0.18);
      border: 1px solid rgba(255, 255, 255, 0.05);
      border-radius: 8px;
      padding: 5px 8px;
    }
    .thermal-badge {
      font-size: 8.5px;
      padding: 1px 5px;
      color: #ef4444;
      background: rgba(239, 68, 68, 0.12);
      border-color: rgba(239, 68, 68, 0.25);
    }
    #temp-slider {
      background: linear-gradient(
        to right,
        #f59e0b 0%,
        #ef4444 var(--fill-pct, 0%),
        rgba(255, 255, 255, 0.08) var(--fill-pct, 0%)
      );
    }
    #temp-slider::-webkit-slider-thumb {
      border-color: #ef4444;
    }
    .skin-badge {
      background: rgba(16, 185, 129, 0.12);
      color: #10b981;
      border-color: rgba(16, 185, 129, 0.25);
    }
    #skin-temp-slider {
      background: linear-gradient(
        to right,
        #06b6d4 0%,
        #10b981 var(--fill-pct, 0%),
        rgba(255, 255, 255, 0.08) var(--fill-pct, 0%)
      );
    }
    #skin-temp-slider::-webkit-slider-thumb {
      border-color: #10b981;
    }
    .thermal-value {
      font-size: 13px;
      font-weight: 600;
      color: #fff;
    }
    .skin-val {
      color: #6ea8fe;
      text-shadow: 0 0 10px rgba(16, 185, 129, 0.25);
    }
    .container-busy {
      pointer-events: none !important;
      opacity: 0.65 !important;
      cursor: wait !important;
    }
    @media (max-width: 750px) {
      .tdp-value { font-size: 17px !important; }
      .tdp-mode-sub { font-size: 9.5px !important; }
      .section-title { font-size: 11px !important; }
      .apply-btn-inline { font-size: 9.5px !important; height: 22px !important; padding: 0 8px !important; }
    }
  `]
})
export class CPUPowerPanelComponent {
  @Input() loading: boolean = false;
  @Input() busy: boolean = false;
  @Input() isIntel: boolean = false;
  @Input() mode: string = 'bed';
  @Input() tdp: number = 35;
  @Input() tempLimit: number = 90;
  @Input() skinTempLimit: number = 56;
  @Output() tdpChange = new EventEmitter<number>();
  @Output() tempLimitChange = new EventEmitter<number>();
  @Output() skinTempLimitChange = new EventEmitter<number>();
  @Output() apply = new EventEmitter<void>();

  get tdpSliderFill(): string {
    return `${((this.tdp - 8) / 47) * 100}%`;
  }

  get tempSliderFill(): string {
    return `${((this.tempLimit - 50) / 45) * 100}%`;
  }

  get skinTempSliderFill(): string {
    return `${((this.skinTempLimit - 35) / 30) * 100}%`;
  }

  onTdpChange(val: number) {
    this.tdpChange.emit(val);
  }

  onTempLimitChange(val: number) {
    this.tempLimitChange.emit(val);
  }

  onSkinTempLimitChange(val: number) {
    this.skinTempLimitChange.emit(val);
  }
}
