import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-cpu-power-panel',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="card">
      <div *ngIf="!supported" class="feature-notice">CPU tuning requires a supported Ryzen CPU, the official signed PawnIO driver, and a compatible firmware PM table.</div>
      <div class="card-header" style="display: flex; align-items: center; justify-content: space-between; width: 100%; margin-bottom: 4px;">
        <h2 class="section-title" style="margin: 0;">CPU Power & Limits</h2>
        <button class="apply-btn-inline" [disabled]="!supported" (click)="apply.emit()">Apply</button>
      </div>
      <div class="tdp-section">
        <div class="tdp-display-row">
          <div class="tdp-mode-stack">
            <span class="tdp-mode-badge">{{ mode === 'bed' ? 'BED' : mode.toUpperCase() }}</span>
            <span class="tdp-mode-sub">Active Profile</span>
          </div>
          <span class="tdp-value">{{ tdp }}W</span>
        </div>
        <input type="range" class="range-slider" id="tdp-slider"
          min="8" max="55" step="1" [disabled]="!supported"
          [(ngModel)]="tdp"
          (ngModelChange)="onTdpChange($event)"
          [ngStyle]="{'--fill-pct': tdpSliderFill}"/>
        <div class="tdp-range-labels">
          <span>8W</span><span>55W</span>
        </div>
      </div>

      <div class="tdp-section" style="margin-top: 16px;">
        <div class="tdp-display-row">
          <div class="tdp-mode-stack">
            <span class="tdp-mode-badge">TEMP TARGET</span>
            <span class="tdp-mode-sub">Thermal Limit</span>
          </div>
          <span class="tdp-value">{{ tempLimit }}°C</span>
        </div>
        <input type="range" class="range-slider" id="temp-slider"
          min="50" max="95" step="1" [disabled]="!supported"
          [(ngModel)]="tempLimit"
          (ngModelChange)="onTempLimitChange($event)"
          [ngStyle]="{'--fill-pct': tempSliderFill}"/>
        <div class="tdp-range-labels">
          <span>50°C</span><span>95°C</span>
        </div>
      </div>
    </div>
  `,
  styles: [`
.card{display:flex;flex-direction:column;gap:18px;height:100%;min-width:0;padding:20px;border:1px solid var(--ntk-color-border);border-radius:var(--ntk-radius-lg);background:var(--ntk-color-surface);box-shadow:var(--ntk-shadow-surface)}.card::before{display:none}.card>*{position:relative;z-index:1}.feature-notice{padding:11px 12px;border:1px solid rgb(245 158 11 / 25%);border-radius:var(--ntk-radius-md);background:rgb(245 158 11 / 7%);color:var(--ntk-color-warning);font-size:var(--ntk-text-xs);line-height:1.55}.card-header{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;margin:0!important}.section-title{margin:0;color:var(--ntk-color-text-primary);font-size:var(--ntk-text-base);font-weight:650}.apply-btn-inline{min-height:34px;padding:0 14px;border:1px solid rgb(59 130 246 / 28%);border-radius:var(--ntk-radius-md);background:var(--ntk-color-accent-soft);color:var(--ntk-color-accent-hover);font-size:var(--ntk-text-xs);font-weight:650;cursor:pointer}.apply-btn-inline:hover:not(:disabled){border-color:var(--ntk-color-accent);background:var(--ntk-color-accent-soft)}.apply-btn-inline:disabled{opacity:.4;cursor:not-allowed}.tdp-section{display:flex;flex-direction:column;gap:11px;margin:0!important;padding:14px;border:1px solid var(--ntk-color-border);border-radius:var(--ntk-radius-md);background:var(--ntk-color-surface-inset)}.tdp-display-row{display:flex;align-items:center;justify-content:space-between;gap:12px}.tdp-mode-stack{display:flex;flex-direction:column;gap:5px}.tdp-mode-badge{width:fit-content;padding:3px 7px;border:1px solid rgb(59 130 246 / 22%);border-radius:5px;background:var(--ntk-color-accent-soft);color:var(--ntk-color-accent-hover);font-size:9px;font-weight:750;letter-spacing:.1em}.tdp-mode-sub{color:var(--ntk-color-text-secondary);font-size:var(--ntk-text-xs)}.tdp-value{color:var(--ntk-color-text-primary);font-family:var(--ntk-font-mono);font-size:28px;font-weight:650;font-variant-numeric:tabular-nums;letter-spacing:-.045em}.range-slider{appearance:none;width:100%;height:5px;margin:5px 0;border-radius:999px;background:linear-gradient(to right,var(--ntk-color-accent) var(--fill-pct,0%),var(--ntk-color-border-strong) var(--fill-pct,0%));cursor:pointer}.range-slider::-webkit-slider-thumb{appearance:none;width:17px;height:17px;border:3px solid var(--ntk-color-accent);border-radius:50%;background:var(--ntk-color-text-primary);box-shadow:0 0 0 3px var(--ntk-color-accent-soft);cursor:pointer}.range-slider::-moz-range-thumb{width:12px;height:12px;border:3px solid var(--ntk-color-accent);border-radius:50%;background:var(--ntk-color-text-primary);cursor:pointer}.range-slider:disabled{opacity:.4;cursor:not-allowed}.tdp-range-labels{display:flex;justify-content:space-between;color:var(--ntk-color-text-muted);font-size:var(--ntk-text-xs)}@media(max-width:750px){.card{padding:15px}.tdp-value{font-size:23px}}
  `]
})
export class CPUPowerPanelComponent {
  @Input() supported = false;
  @Input() mode: string = 'bed';
  @Input() tdp: number = 35;
  @Input() tempLimit: number = 90;
  @Output() tdpChange = new EventEmitter<number>();
  @Output() tempLimitChange = new EventEmitter<number>();
  @Output() apply = new EventEmitter<void>();

  get tdpSliderFill(): string {
    return `${((this.tdp - 8) / 47) * 100}%`;
  }

  get tempSliderFill(): string {
    return `${((this.tempLimit - 50) / 45) * 100}%`;
  }

  onTdpChange(val: number) {
    this.tdpChange.emit(val);
  }

  onTempLimitChange(val: number) {
    this.tempLimitChange.emit(val);
  }
}
