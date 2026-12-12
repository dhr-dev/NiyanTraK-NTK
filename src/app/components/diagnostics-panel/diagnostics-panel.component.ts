import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';

export interface DiagnosticsData {
  stapm_limit?: number | null;
  fast_limit?: number | null;
  slow_limit?: number | null;
  tctl_limit?: number | null;
  apu_skin_temp?: number;
  stdout?: string;
  stderr?: string;
}

@Component({
  selector: 'app-diagnostics-panel',
  standalone: true,
  imports: [CommonModule],
  template: `
    <section class="diagnostics-panel flex w-full flex-col gap-4">
      <header class="flex flex-wrap items-start justify-between gap-3">
        <div class="flex flex-col gap-1">
          <h2 class="text-sm font-semibold tracking-tight text-white">Hardware limits</h2>
          <p class="text-xs text-[#9299a6]">Values reported by the system diagnostics service</p>
        </div>
        <span class="inline-flex items-center gap-2 rounded-full border border-border-muted bg-card-bg px-3 py-1.5 text-[11px] font-medium text-[#aeb6c4]">
          <span class="h-1.5 w-1.5 rounded-full" [ngClass]="data ? 'bg-accent-green' : 'bg-[#737b89]'"></span>
          {{ data ? 'Data received' : 'Waiting for data' }}
        </span>
      </header>

      <div class="diagnostics-grid">
        <article class="metric-card">
          <div class="metric-heading"><span>Fast PPT</span><span class="metric-unit">POWER LIMIT</span></div>
          <div class="metric-value">{{ formatValue(data?.fast_limit, 'W') }}</div>
          <p class="metric-caption">Short-duration package power</p>
        </article>

        <article class="metric-card">
          <div class="metric-heading"><span>Slow PPT</span><span class="metric-unit">POWER LIMIT</span></div>
          <div class="metric-value">{{ formatValue(data?.slow_limit, 'W') }}</div>
          <p class="metric-caption">Sustained package power</p>
        </article>

        <article class="metric-card">
          <div class="metric-heading"><span>STAPM</span><span class="metric-unit">POWER LIMIT</span></div>
          <div class="metric-value">{{ formatValue(data?.stapm_limit, 'W') }}</div>
          <p class="metric-caption">Skin-temperature aware power limit</p>
        </article>

        <article class="metric-card">
          <div class="metric-heading"><span>Thermal threshold</span><span class="metric-unit">TEMPERATURE</span></div>
          <div class="metric-value">{{ formatValue(data?.tctl_limit, '°C') }}</div>
          <p class="metric-caption">Reported Tctl threshold</p>
        </article>
      </div>

      <div *ngIf="!data" class="empty-state">
        <span class="empty-icon">i</span>
        <div>
          <p class="empty-title">Diagnostics are not available yet</p>
          <p class="empty-copy">Hardware limits will appear here when the diagnostics service provides them.</p>
        </div>
      </div>

      <div *ngIf="data?.apu_skin_temp !== undefined" class="detail-row">
        <span class="detail-label">APU skin temperature</span>
        <span class="detail-value">{{ formatValue(data?.apu_skin_temp, '°C') }}</span>
      </div>
    </section>
  `,
  styles: [`
    :host{display:block;width:100%;min-width:0}
    .diagnostics-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:14px;width:100%;min-width:0}
    .metric-card{display:flex;min-width:0;min-height:132px;flex-direction:column;justify-content:space-between;gap:16px;padding:18px;border:1px solid var(--ntk-color-border,var(--color-border-muted,#303744));border-radius:12px;background:var(--ntk-color-surface,var(--color-card-bg,#171b23))}
    .metric-heading{display:flex;align-items:center;justify-content:space-between;gap:8px;color:#aeb6c4;font-size:12px;font-weight:600}
    .metric-unit{color:#737d8c;font-size:9px;font-weight:700;letter-spacing:.09em}
    .metric-value{color:#f4f6fa;font-size:clamp(23px,3vw,29px);font-weight:650;letter-spacing:-.045em;line-height:1;font-variant-numeric:tabular-nums}
    .metric-caption{margin:0;color:#7f8998;font-size:11px;line-height:1.4}
    .empty-state{display:flex;align-items:flex-start;gap:12px;padding:15px 16px;border:1px dashed var(--ntk-color-border,#303744);border-radius:10px;background:rgb(255 255 255 / 2%)}
    .empty-icon{display:grid;width:20px;height:20px;flex:0 0 auto;place-items:center;border-radius:50%;background:rgb(59 130 246 / 12%);color:#75aaff;font-size:12px;font-weight:700}
    .empty-title{margin:0;color:#dce2eb;font-size:12px;font-weight:600}
    .empty-copy{margin:4px 0 0;color:#8993a2;font-size:11px;line-height:1.5}
    .detail-row{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;padding:12px 15px;border:1px solid var(--ntk-color-border,#303744);border-radius:10px;background:var(--ntk-color-surface,#171b23)}
    .detail-label{color:#9aa4b2;font-size:12px}.detail-value{color:#f1f4f8;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums}
  `]
})
export class DiagnosticsPanelComponent {
  @Input() data: DiagnosticsData | null = null;

  formatValue(value: number | null | undefined, unit: string): string {
    return typeof value === 'number' && Number.isFinite(value)
      ? `${value.toFixed(1)}${unit}`
      : 'Unavailable';
  }
}
