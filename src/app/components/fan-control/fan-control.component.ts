import { Component, Input, Output, EventEmitter, inject, OnDestroy, OnInit, DoCheck } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { FanCurveService } from '../../fan-curve.service';

@Component({
  selector: 'app-fan-control',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <section class="card fan-card">
      <div class="card-header">
        <h2 class="section-title">Fan Control</h2>
        <div class="mode-segments">
          <button class="segment-btn" [class.segment-btn--active]="mode === 'hp-auto'" (click)="setMode('hp-auto')">HP Auto</button>
          <button class="segment-btn" [disabled]="!smartFanSupported" [class.segment-btn--active]="mode === 'smart-auto'" (click)="setMode('smart-auto')" title="Requires safe CPU temperature telemetry">Smart Auto</button>
          <button class="segment-btn" [class.segment-btn--active]="mode === 'manual'" (click)="setMode('manual')">Manual</button>
        </div>
      </div>



      <div class="slider-block" [class.slider-block--disabled]="mode !== 'manual' && mode !== 'smart-auto'">
        <div class="slider-labels">
          <span class="slider-edge">Silent</span>
          <span class="slider-edge">Max</span>
        </div>
        <input type="range" class="range-slider" id="fan-slider"
          [min]="advanced ? 0 : 8" max="39" step="1"
          [(ngModel)]="level"
          (ngModelChange)="levelChange.emit($event)"
          [disabled]="mode !== 'manual'"
          [ngStyle]="{'--fill-pct': fanSliderFill}"/>
        <div class="fan-readout-row">
          <div class="fan-readout">
            <span class="readout-big">{{ mode === 'hp-auto' ? 'Auto (HP)' : getRpm(level) + ' RPM' }}</span>
            <span class="readout-sub">{{ mode === 'hp-auto' ? 'Thermal policy' : (mode === 'smart-auto' ? 'Smart Auto · L' + level : 'Manual · L' + level) }}</span>
          </div>
          <button class="config-gear-btn"
            [style.visibility]="mode === 'smart-auto' ? 'visible' : 'hidden'"
            [style.opacity]="mode === 'smart-auto' ? '1' : '0'"
            [style.pointer-events]="mode === 'smart-auto' ? 'auto' : 'none'"
            (click)="configureCurve.emit()" title="Configure Curve">
            <svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18">
              <path fill-rule="evenodd" d="M11.078 2.25c-.77 0-1.365.628-1.395 1.398-.031.786-.05 1.573-.058 2.36l-.001.077c-.504.053-1.002.138-1.492.256-.474-.474-.954-.94-1.427-1.408-.56-.554-1.464-.537-1.996.064l-.999 1.13c-.504.57-.468 1.455.074 1.993.473.468.952.94 1.43 1.408a8.318 8.318 0 0 0-.256 1.493l-.077.001c-.787.008-1.574.027-2.36.058a1.4 1.4 0 0 0-1.399 1.395l-.001 1.503c0 .77.628 1.366 1.398 1.396.786.03 1.573.05 2.36.058l.077.001c.053.504.138 1.002.256 1.492-.474.474-.94.954-1.408 1.427a1.402 1.402 0 0 0 .064 1.996l1.13.999c.57.504 1.455.468 1.993-.074.468-.473.94-.952 1.408-1.43.49.118.988.203 1.492.256l.001.077c.008.787.027 1.574.058 2.36a1.4 1.4 0 0 0 1.395 1.399l1.503.001c.77 0 1.366-.628 1.396-1.398.03-.786.05-1.573.058-2.36l.001-.077c.504-.053 1.002-.138 1.492-.256.474.474.954.94 1.427 1.408.56.554 1.464.537 1.996-.064l.999-1.13c.504-.57.468-1.455-.074-1.993-.473-.468-.952-.94-1.43-1.408.118-.49.203-.988.256-1.492l.077-.001c.787-.008 1.574-.027 2.36-.058a1.4 1.4 0 0 0 1.399-1.395l.001-1.503c0-.77-.628-1.366-1.398-1.396-.786-.03-1.573-.05-2.36-.058l-.077-.001a8.318 8.318 0 0 0-.256-1.492c.474-.474.94-.954 1.408-1.427a1.402 1.402 0 0 0-.064-1.996l-1.13-.999c-.57-.504-1.455-.468-1.993.074-.468.473-.94.952-1.408 1.43a8.306 8.306 0 0 0-1.492-.256l-.001-.077c-.008-.787-.027-1.574-.058-2.36a1.4 1.4 0 0 0-1.425-.001l-1.505-.001Zm-1.578 9.75a2.5 2.5 0 1 1 5 0 2.5 2.5 0 0 1-5 0Z" clip-rule="evenodd"/>
            </svg>
          </button>
        </div>
      </div>

      <!-- Safety Limits Checkbox Footer -->
      <div class="safety-limits-row">
        <label class="advanced-checkbox-label">
          <input type="checkbox" [ngModel]="advanced" (ngModelChange)="onAdvancedChange($event)" class="adv-checkbox" />
          <span class="adv-text adv-text--danger">Disable Safety Limits (Unlock 0 RPM)</span>
          <span *ngIf="advanced" class="danger-icon">⚠️</span>
        </label>
      </div>

      <!-- Footer Action & Status Slot -->
      <div style="position: relative; height: 34px; width: 100%;">
        <button class="apply-btn" 
          [style.display]="mode === 'manual' ? 'flex' : 'none'" 
          (click)="apply.emit()">
          Apply Fan
        </button>
        <div class="active-badge" 
          [style.display]="mode === 'smart-auto' ? 'flex' : 'none'">
          Smart Fan Active
        </div>
        <div class="active-badge inactive" 
          [style.display]="mode === 'hp-auto' ? 'flex' : 'none'">
          System Managed
        </div>
      </div>
    </section>

    <!-- Fullscreen Warning Overlay -->
    <div class="warning-overlay" *ngIf="showAdvancedWarning" (click)="cancelAdvanced()">
      <div class="warning-modal" (click)="$event.stopPropagation()">
        <span class="warning-icon-large">⚠️</span>
        <h3 class="warning-modal-title">WARNING</h3>
        <p class="warning-modal-text">Fan turn-off at 0 RPM unlocked. Proceed with caution.</p>
        <div style="display: flex; gap: 12px; justify-content: center; width: 100%;">
          <button class="warning-modal-btn" style="background: transparent; border: 1px solid rgba(255, 255, 255, 0.15); color: #cbd5e1;" (click)="cancelAdvanced()">Cancel</button>
          <button class="warning-modal-btn" [disabled]="countdown > 0" (click)="acceptAdvanced()">
            {{ countdown > 0 ? 'I Understand (' + countdown + 's)' : 'I Understand' }}
          </button>
        </div>
      </div>
    </div>
  `,
  styles: [`
.card{position:relative;display:flex;flex-direction:column;gap:18px;height:100%;min-width:0;padding:20px;border:1px solid var(--ntk-color-border);border-radius:var(--ntk-radius-lg);background:var(--ntk-color-surface);box-shadow:var(--ntk-shadow-surface);overflow:hidden}.card::before{display:none}.card>*{position:relative;z-index:1}.fan-card{flex:1}.card-header{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}.section-title{margin:0;color:var(--ntk-color-text-primary);font-size:var(--ntk-text-base);font-weight:650;letter-spacing:-.02em}.mode-segments{display:flex;gap:3px;padding:3px;border:1px solid var(--ntk-color-border);border-radius:var(--ntk-radius-md);background:var(--ntk-color-surface-inset)}.segment-btn{padding:7px 11px;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--ntk-color-text-secondary);font-size:11px;font-weight:600;cursor:pointer;transition:all var(--ntk-duration-fast)}.segment-btn:hover:not(:disabled){color:var(--ntk-color-text-primary);background:var(--ntk-color-surface-raised)}.segment-btn--active{border-color:rgb(59 130 246 / 24%);background:var(--ntk-color-accent-soft);color:var(--ntk-color-accent-hover)}.segment-btn:disabled{opacity:.38;cursor:not-allowed}.slider-block{display:flex;flex-direction:column;gap:12px;padding:14px;border:1px solid var(--ntk-color-border);border-radius:var(--ntk-radius-md);background:var(--ntk-color-surface-inset)}.slider-block--disabled{opacity:.55}.slider-labels{display:flex;justify-content:space-between}.slider-edge,.tdp-range-labels{color:var(--ntk-color-text-muted);font-size:var(--ntk-text-xs)}.range-slider{appearance:none;width:100%;height:5px;margin:5px 0;border-radius:999px;background:linear-gradient(to right,var(--ntk-color-accent) var(--fill-pct,0%),var(--ntk-color-border-strong) var(--fill-pct,0%));cursor:pointer}.range-slider::-webkit-slider-thumb{appearance:none;width:17px;height:17px;border:3px solid var(--ntk-color-accent);border-radius:50%;background:var(--ntk-color-text-primary);box-shadow:0 0 0 3px var(--ntk-color-accent-soft);cursor:pointer}.range-slider::-moz-range-thumb{width:12px;height:12px;border:3px solid var(--ntk-color-accent);border-radius:50%;background:var(--ntk-color-text-primary);cursor:pointer}.range-slider:disabled{opacity:.4;cursor:not--allowed}.fan-readout-row{display:flex;align-items:center;justify-content:space-between;gap:12px}.fan-readout{display:flex;flex-direction:column;gap:4px}.readout-big,.tdp-value{color:var(--ntk-color-text-primary);font-family:var(--ntk-font-mono);font-variant-numeric:tabular-nums;letter-spacing:-.04em}.readout-big{font-size:26px;font-weight:650;line-height:1.1}.readout-sub,.tdp-mode-sub{color:var(--ntk-color-text-secondary);font-size:var(--ntk-text-xs)}.config-gear-btn{display:flex;align-items:center;justify-content:center;width:36px;height:36px;border:1px solid var(--ntk-color-border-strong);border-radius:var(--ntk-radius-md);background:var(--ntk-color-surface-raised);color:var(--ntk-color-text-secondary);cursor:pointer}.config-gear-btn:hover{border-color:var(--ntk-color-accent);color:var(--ntk-color-accent-hover)}.apply-btn,.active-badge{display:flex;align-items:center;justify-content:center;width:100%;height:38px;border:1px solid rgb(59 130 246 / 28%);border-radius:var(--ntk-radius-md);background:var(--ntk-color-accent-soft);color:var(--ntk-color-accent-hover);font-size:var(--ntk-text-xs);font-weight:650;cursor:pointer}.active-badge{border-color:rgb(34 197 94 / 25%);background:rgb(34 197 94 / 8%);color:var(--ntk-color-success);cursor:default}.active-badge.inactive{border-color:rgb(245 158 11 / 25%);background:rgb(245 158 11 / 8%);color:var(--ntk-color-warning)}.apply-btn:hover{background:var(--ntk-color-accent-soft)}.safety-limits-row{display:flex;justify-content:flex-start;margin-top:auto;padding-top:14px;border-top:1px solid var(--ntk-color-border)}.advanced-checkbox-label{display:flex;align-items:center;gap:8px;padding:8px 10px;border:1px solid rgb(239 68 68 / 25%);border-radius:var(--ntk-radius-md);background:rgb(239 68 68 / 6%);cursor:pointer}.adv-checkbox{width:14px;height:14px;accent-color:var(--ntk-color-danger)}.adv-text--danger{color:var(--ntk-color-danger);font-size:var(--ntk-text-xs);font-weight:650}.danger-icon{font-size:12px}.warning-overlay{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;background:rgb(0 0 0 / 65%);backdrop-filter:blur(8px)}.warning-modal{display:flex;flex-direction:column;align-items:center;width:min(380px,100%);padding:28px;border:1px solid rgb(239 68 68 / 30%);border-radius:var(--ntk-radius-xl);background:var(--ntk-color-surface-raised);text-align:center;box-shadow:var(--ntk-shadow-raised)}.warning-icon-large{font-size:38px}.warning-modal-title{margin:12px 0 0;color:var(--ntk-color-danger);font-size:var(--ntk-text-lg)}.warning-modal-text{color:var(--ntk-color-text-secondary);font-size:var(--ntk-text-sm);line-height:1.55}.warning-modal-btn{min-height:36px;padding:0 14px;border:1px solid rgb(239 68 68 / 35%);border-radius:var(--ntk-radius-md);background:rgb(239 68 68 / 10%);color:var(--ntk-color-danger);cursor:pointer}.warning-modal-btn:disabled{opacity:.4;cursor:not-allowed}@media(max-width:750px){.card{padding:15px}.card-header{align-items:flex-start}.readout-big{font-size:21px}.segment-btn{padding:7px 8px;font-size:10px}}
  `]
})
export class FanControlComponent implements OnInit, OnDestroy, DoCheck {
  @Input() smartFanSupported = false;
  @Input() mode: 'hp-auto' | 'smart-auto' | 'manual' = 'manual';
  @Input() level: number = 30;
  @Output() modeChange = new EventEmitter<'hp-auto' | 'smart-auto' | 'manual'>();
  @Output() levelChange = new EventEmitter<number>();
  @Output() apply = new EventEmitter<void>();
  @Output() configureCurve = new EventEmitter<void>();

  private fanCurveService = inject(FanCurveService);

  showAdvancedWarning = false;
  countdown = 3;
  timer: any = null;
  localAdvanced = false;

  get advanced(): boolean {
    return this.localAdvanced;
  }

  get fanSliderFill(): string {
    const minVal = this.advanced ? 0 : 8;
    const range = this.advanced ? 39 : 31;
    return `${((this.level - minVal) / range) * 100}%`;
  }

  ngOnInit() {
    this.localAdvanced = this.fanCurveService.config.advanced;
  }

  ngDoCheck() {
    if (this.localAdvanced !== this.fanCurveService.config.advanced && !this.showAdvancedWarning) {
      this.localAdvanced = this.fanCurveService.config.advanced;
    }
  }

  setMode(newMode: 'hp-auto' | 'smart-auto' | 'manual') {
    if (newMode === 'smart-auto' && !this.smartFanSupported) return;
    this.mode = newMode;
    this.modeChange.emit(newMode);
  }

  onAdvancedChange(checked: boolean) {
    if (checked) {
      this.localAdvanced = true;
      this.showAdvancedWarning = true;
      this.countdown = 3;
      if (this.timer) clearInterval(this.timer);
      this.timer = setInterval(() => {
        if (this.countdown > 0) {
          this.countdown--;
        } else {
          clearInterval(this.timer);
          this.timer = null;
        }
      }, 1000);
    } else {
      this.localAdvanced = false;
      const config = { ...this.fanCurveService.config, advanced: false };
      this.fanCurveService.saveConfig(config);
      
      if (this.level < 8) {
        this.level = 8;
        this.levelChange.emit(8);
      }
    }
  }

  acceptAdvanced() {
    const config = { ...this.fanCurveService.config, advanced: true };
    this.fanCurveService.saveConfig(config);
    this.localAdvanced = true;
    this.showAdvancedWarning = false;
  }

  cancelAdvanced() {
    this.localAdvanced = false;
    this.showAdvancedWarning = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  getRpm(level: number): number {
    if (level === 0)                return 0;
    if (level === 8)                return 800;
    if (level === 9)                return 1200;
    if (level >= 10 && level <= 19) return 1600 + (level - 10) * 100;
    if (level === 29)               return 4200;
    if (level >= 20 && level <= 28) return 3200 + (level - 20) * 100;
    if (level >= 30)                return 4800 + (level - 30) * 100;
    return 800;
  }

  ngOnDestroy() {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }
}
