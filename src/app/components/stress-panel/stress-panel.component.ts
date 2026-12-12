import { Component, Input, Output, EventEmitter, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-stress-panel',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="page-stress">
      <div class="page-title-row">
        <h2 class="section-title">Synthetic CPU Stress</h2>
        <span class="page-sub">FPU workload on all logical cores</span>
      </div>

      <div *ngIf="!statusKnown" class="feature-notice">Stress-test status could not be confirmed. Do not assume the workload has stopped. Use the button below to issue a stop command and reset its state. <span *ngIf="statusError">{{ statusError }}</span></div>
      <div *ngIf="!supported" class="feature-notice">Stress testing requires the signed PawnIO driver and supported live CPU temperature telemetry.</div>
      <div class="card stress-config-card">
        <div class="stress-row">
          <span class="field-label">Duration</span>
          <div class="seg-control">
            <button *ngFor="let d of durationPresets" class="seg-btn" [disabled]="!supported"
              [class.seg-btn--active]="stressSelectedDuration === d.value"
              (click)="selectDuration.emit(d.value)">
              {{ d.label }}
            </button>
          </div>
        </div>
        <div class="stress-row">
          <span class="field-label">Intensity</span>
          <div class="seg-control">
            <button *ngFor="let i of intensityPresets" class="seg-btn" [disabled]="!supported"
              [class.seg-btn--active]="stressSelectedIntensity === i"
              (click)="selectIntensity.emit(i)">
              {{ i }}
            </button>
          </div>
        </div>
        <button class="apply-btn" [disabled]="!statusKnown ? false : (!supported && !stressActive)" [class.apply-btn--stop]="stressActive || !statusKnown" (click)="toggleStress.emit()">
          {{ !statusKnown ? 'Issue Stop Command' : (stressActive ? 'Stop Stress Test' : 'Start Stress Test') }}
        </button>
      </div>

      <div class="card thread-grid-card">
        <div class="thread-header">
          <span class="field-label">Core Burn Allocator</span>
          <span *ngIf="stressActive" class="thread-badge">● ACTIVE ({{ stressDuration }}s)</span>
        </div>
        <div class="thread-grid">
          <div *ngFor="let c of threadCores" class="thread-cell" [class.thread-cell--active]="stressActive">
            <span class="thread-id">T{{ c }}</span>
            <span class="thread-pct" [class.thread-pct--on]="stressActive">{{ stressActive ? '100%' : '0%' }}</span>
          </div>
        </div>
      </div>
    </div>
  `,
  styles: [`:host{display:block;width:100%;min-width:0}
.page-stress{display:flex;width:100%;max-width:1040px;min-width:0;margin:0 auto;flex-direction:column;gap:16px}
.page-title-row{display:flex;min-width:0;flex-direction:column;gap:4px}
.section-title{margin:0;color:var(--ntk-color-text-primary,#fff);font-size:15px;font-weight:650;letter-spacing:-.01em}
.page-sub{color:var(--ntk-color-text-muted,#888);font-size:11px;line-height:1.5}
.feature-notice{width:100%;max-width:760px;padding:12px 14px;border:1px solid rgba(245,158,11,.28);border-radius:9px;background:rgba(245,158,11,.08);color:#fbbf24;font-size:11px;line-height:1.55}
.card{display:flex;min-width:0;flex-direction:column;gap:14px;padding:18px;border:1px solid var(--ntk-color-border,#242a34);border-radius:14px;background:var(--ntk-color-surface,#171b23)}
.stress-config-card{width:100%;max-width:760px;gap:16px}
.stress-row{display:flex;min-width:0;flex-direction:column;gap:8px}
.field-label{color:var(--ntk-color-text-muted,#888);font-size:10px;font-weight:650;letter-spacing:.08em;text-transform:uppercase}
.seg-control{display:flex;min-width:0;flex-wrap:wrap;gap:6px;padding:4px;border:1px solid var(--ntk-color-border,#222);border-radius:9px;background:var(--ntk-color-surface-inset,#111)}
.seg-btn{flex:1 1 88px;min-width:0;min-height:34px;padding:7px 10px;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--ntk-color-text-secondary,#888);font-size:11px;font-weight:550;text-align:center;white-space:nowrap;transition:background 150ms,color 150ms,border-color 150ms}
.seg-btn:hover:not(:disabled){color:var(--ntk-color-text-primary,#fff)}
.seg-btn--active{border-color:rgb(59 130 246 / 35%);background:var(--ntk-color-accent-soft,#1a2a3a);color:var(--ntk-color-accent-hover,#75aaff)}
.seg-btn:disabled{opacity:.35;cursor:not-allowed}
.apply-btn{align-self:flex-start;width:min(100%,320px);min-height:38px;margin-top:2px;padding:0 16px;border:1px solid rgb(59 130 246 / 30%);border-radius:8px;background:var(--ntk-color-accent-soft,#1a2a3a);color:var(--ntk-color-accent-hover,#75aaff);font-size:12px;font-weight:650;transition:background 150ms}
.apply-btn:hover:not(:disabled){background:rgb(59 130 246 / 18%)}
.apply-btn:disabled{opacity:.35;cursor:not-allowed}
.apply-btn--stop{border-color:rgb(239 68 68 / 30%);background:rgba(127,29,29,.16);color:#ef7777}
.apply-btn--stop:hover:not(:disabled){background:rgba(127,29,29,.25)}
.thread-grid-card{width:100%;gap:12px}
.thread-header{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding-bottom:10px;border-bottom:1px solid var(--ntk-color-border,#222)}
.thread-badge{color:#ef7777;font-size:11px;font-weight:600}
.thread-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(72px,1fr));gap:8px;width:100%;min-width:0}
.thread-cell{display:flex;min-width:0;min-height:58px;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:9px 7px;border:1px solid var(--ntk-color-border,#222);border-radius:8px;background:var(--ntk-color-surface-raised,#1a1a1a);transition:background 300ms,border-color 300ms}
.thread-cell--active{border-color:rgba(239,68,68,.25);background:rgba(127,29,29,.12)}
.thread-id{color:var(--ntk-color-text-muted,#888);font-size:11px;font-weight:650}
.thread-pct{color:var(--ntk-color-text-muted,#888);font-size:11px;font-variant-numeric:tabular-nums}
.thread-pct--on{color:#ef7777;font-weight:650}
@media(max-width:480px){.card{padding:14px}.thread-grid{grid-template-columns:repeat(auto-fit,minmax(62px,1fr));gap:6px}.seg-btn{flex-basis:76px}}
@media(prefers-reduced-motion:reduce){.page-stress *{transition-duration:.01ms!important;animation-duration:.01ms!important}}`]
})
export class StressPanelComponent implements OnInit {
  @Input() supported = false;
  @Input() stressActive: boolean = false;
  @Input() statusKnown = false;
  @Input() statusError = '';
  @Input() stressDuration: number = 0;
  @Input() stressTotal: number = 60;
  @Input() stressSelectedDuration: number = 60;
  @Input() stressSelectedIntensity: string = 'Heavy';

  @Output() selectDuration = new EventEmitter<number>();
  @Output() selectIntensity = new EventEmitter<string>();
  @Output() toggleStress = new EventEmitter<void>();

  readonly durationPresets = [
    { label: '30s',    value: 30   },
    { label: '1 min',  value: 60   },
    { label: '5 min',  value: 300  },
    { label: '10 min', value: 600  },
    { label: '30 min', value: 1800 }
  ];
  readonly intensityPresets = ['Light', 'Medium', 'Heavy', 'Maximum'];
  threadCores: number[] = [];

  ngOnInit() {
    const coresCount = navigator.hardwareConcurrency || 8;
    this.threadCores = Array.from({ length: coresCount }, (_, i) => i + 1);
  }
}
