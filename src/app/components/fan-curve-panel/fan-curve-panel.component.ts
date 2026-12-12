import { Component, Input, OnInit, OnDestroy, DoCheck, inject, ElementRef, ViewChild, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { FanCurveService } from '../../fan-curve.service';
import { RyzenService, FanCurvePoint } from '../../ryzen.service';

@Component({
  selector: 'app-fan-curve-panel',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="card fancurve-card" [class.fancurve-card--unavailable]="!supported">
      <div class="card-header">
        <div class="header-text">
          <div style="display: flex; align-items: center; gap: 8px;">
            <h2 class="section-title">Smart Auto Fan Curve</h2>
          </div>
        </div>
        <div class="header-actions">
          <!-- Advanced Checkbox with Danger Sign -->
          <label class="advanced-checkbox-label">
            <input type="checkbox" [disabled]="!supported" [(ngModel)]="config.advanced" (change)="onAdvancedChange()" class="adv-checkbox" />
            <span class="adv-text adv-text--danger">Disable Safety Limits (Unlock 0 RPM)</span>
            <span *ngIf="config.advanced" class="danger-icon" [class.blink-danger]="shouldBlinkDanger">⚠️</span>
          </label>

          <button class="reset-btn" [disabled]="!supported" (click)="resetToDefault()">Reset Defaults</button>
          <button class="pill-toggle" [disabled]="!supported" [class.pill-toggle--on]="config.enabled"
            (click)="toggleSmartAuto()" role="switch" [attr.aria-checked]="config.enabled">
            <span class="pill-thumb"></span>
          </button>
        </div>
      </div>

      <div *ngIf="!supported" class="feature-notice">Smart Auto requires the signed PawnIO driver and supported live CPU temperature telemetry. Manual fan control remains available.</div>

      <!-- Graph Container -->
      <div class="graph-container">
        <svg #svgEl class="curve-svg" viewBox="0 0 500 160"
          (mousemove)="onDrag($event)"
          (mouseup)="endDrag()"
          (mouseleave)="endDrag()"
          (dblclick)="onSvgDoubleClick($event)">
          <defs>
            <!-- Background area gradient -->
            <linearGradient id="area-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.2"/>
              <stop offset="100%" stop-color="#3b82f6" stop-opacity="0.00"/>
            </linearGradient>
            <!-- Curve stroke gradient -->
            <linearGradient id="curve-grad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#3b82f6"/>
              <stop offset="50%" stop-color="#60a5fa"/>
              <stop offset="100%" stop-color="#ef4444"/>
            </linearGradient>
            <!-- Handle point glow -->
            <radialGradient id="point-glow">
              <stop offset="0%" stop-color="#fff" stop-opacity="1"/>
              <stop offset="40%" stop-color="#3b82f6" stop-opacity="0.8"/>
              <stop offset="100%" stop-color="#3b82f6" stop-opacity="0"/>
            </radialGradient>
          </defs>

          <!-- Grid Lines (Horizontal) -->
          <line *ngFor="let grid of yGridLines" x1="40" [attr.y1]="grid.y" x2="480" [attr.y2]="grid.y" stroke="rgba(255,255,255,0.05)" stroke-dasharray="2 2" />
          <text *ngFor="let grid of yGridLines" x="35" [attr.y]="grid.y + 3" class="grid-text text-right">{{ grid.label }}</text>

          <!-- Grid Lines (Vertical) -->
          <line *ngFor="let grid of xGridLines" [attr.x1]="grid.x" y1="15" [attr.x2]="grid.x" y2="140" stroke="rgba(255,255,255,0.05)" stroke-dasharray="2 2" />
          <text *ngFor="let grid of xGridLines" [attr.x]="grid.x" y="152" class="grid-text text-center">{{ grid.label }}°C</text>

          <!-- Area under curve -->
          <path [attr.d]="areaPath" fill="url(#area-grad)" />

          <!-- Curve line -->
          <path [attr.d]="linePath" fill="none" stroke="url(#curve-grad)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />

          <!-- Control Points Handles -->
          <g *ngFor="let pt of config.points; let i = index" class="point-handle"
            (mousedown)="startDrag($event, i)"
            (dblclick)="onPointDoubleClick($event, i)"
            (contextmenu)="onPointRightClick($event, i)"
            (mouseenter)="hoveredIndex = i"
            (mouseleave)="hoveredIndex = null">
            <!-- Glow background -->
            <circle [attr.cx]="getSvgX(pt.temp)" [attr.cy]="getSvgY(pt.level)" r="9" fill="url(#point-glow)" class="glow-ring" />
            <!-- Active circle -->
            <circle [attr.cx]="getSvgX(pt.temp)" [attr.cy]="getSvgY(pt.level)" r="4.5" fill="#fff" stroke="#2563eb" stroke-width="1.5" />
          </g>

          <!-- Live temperature scanning bar (Raw temp in red) -->
          <g *ngIf="currentTemp > 30">
            <line [attr.x1]="tempX" y1="15" [attr.x2]="tempX" y2="140" stroke="rgba(239, 68, 68, 0.35)" stroke-width="1" stroke-dasharray="2 2" />
            <circle [attr.cx]="tempX" [attr.cy]="tempY" r="4.5" fill="#ef4444" stroke="#fff" stroke-width="1" class="live-temp-node" />
            
            <!-- Temperature Badge (Top) -->
            <rect [attr.x]="tempX - 18" y="2" width="36" height="11" rx="2" fill="rgba(239, 68, 68, 0.85)" />
            <text [attr.x]="tempX" y="10" class="live-temp-text text-center">{{ currentTemp }}°C</text>
          </g>

          <!-- Rolling average temperature scanning bar (Decision temp in yellow) -->
          <g *ngIf="decisionTemp > 30">
            <line [attr.x1]="avgX" y1="15" [attr.x2]="avgX" y2="140" stroke="rgba(255, 255, 65, 0.35)" stroke-width="1" stroke-dasharray="2 2" />
            <circle [attr.cx]="avgX" [attr.cy]="avgY" r="4.5" fill="#ffff41" stroke="#fff" stroke-width="1" class="live-temp-node-avg" />
            
            <!-- Avg Temperature Badge (Top, offset vertically to prevent overlap) -->
            <rect [attr.x]="avgX - 18" y="15" width="36" height="11" rx="2" fill="rgba(18, 18, 18, 0.85)" stroke="rgba(255, 255, 65, 0.5)" stroke-width="1" />
            <text [attr.x]="avgX" y="23" class="live-temp-text text-center" fill="#ffff41" font-size="7" font-weight="700" style="text-decoration: overline;">{{ decisionTemp | number:'1.0-1' }}°C</text>
            
            <!-- RPM & Level Badge (Intersection) -->
            <rect [attr.x]="avgX + 6" [attr.y]="avgY - 18" width="82" height="15" rx="3" fill="rgba(15, 23, 42, 0.85)" stroke="rgba(255, 255, 255, 0.08)" stroke-width="1" />
            <text [attr.x]="avgX + 10" [attr.y]="avgY - 8" fill="#ffff41" font-size="7.5" font-weight="700" font-family="inherit">
              {{ getRpm(getLevelFromY(avgY)) }} RPM
            </text>
            <text [attr.x]="avgX + 56" [attr.y]="avgY - 8" fill="#888" font-size="7.5" font-weight="600" font-family="inherit">
              (L{{ getLevelFromY(avgY) }})
            </text>
          </g>

          <!-- Tooltip for the active (hovered/dragged) point with highest z-index -->
          <g *ngIf="activeTooltipIndex !== null && activeTooltipPoint" class="drag-tooltip" style="pointer-events: none;">
            <!-- Semi-transparent dark background card with glow border -->
            <rect [attr.x]="activeTooltipX - 45" [attr.y]="activeTooltipY - 32" width="90" height="24" rx="4"
              fill="rgba(15, 23, 42, 0.95)" stroke="rgba(59, 130, 246, 0.6)" stroke-width="1" class="tooltip-box" />
            <!-- Little downward pointer triangle -->
            <polygon [attr.points]="(activeTooltipX - 4) + ',' + (activeTooltipY - 8) + ' ' + (activeTooltipX + 4) + ',' + (activeTooltipY - 8) + ' ' + activeTooltipX + ',' + (activeTooltipY - 4)"
              fill="rgba(15, 23, 42, 0.95)" stroke="rgba(59, 130, 246, 0.6)" stroke-width="1" />
            <!-- Overlap line to hide the top border of triangle under the box -->
            <line [attr.x1]="activeTooltipX - 3" [attr.y1]="activeTooltipY - 8.5" [attr.x2]="activeTooltipX + 3" [attr.y2]="activeTooltipY - 8.5"
              stroke="rgba(15, 23, 42, 0.95)" stroke-width="1.5" />
            <!-- Tooltip Text -->
            <text [attr.x]="activeTooltipX" [attr.y]="activeTooltipY - 22" fill="#fff" font-size="7.5" font-weight="700" font-family="inherit" text-anchor="middle">
              {{ activeTooltipPoint.temp }}°C &middot; {{ getRpm(activeTooltipPoint.level) }} RPM
            </text>
            <text [attr.x]="activeTooltipX" [attr.y]="activeTooltipY - 12" fill="#3b82f6" font-size="6.5" font-weight="600" font-family="inherit" text-anchor="middle">
              Level {{ activeTooltipPoint.level }}
            </text>
          </g>
        </svg>

        <!-- CLI Overlay instructions inside the graph viewport -->
        <div class="graph-instructions">
          <div class="instruction-line">> DOUBLE-CLICK EMPTY SPACE TO ADD POINT &bull; DOUBLE-CLICK / RIGHT-CLICK POINT TO REMOVE</div>
        </div>
      </div>

      <!-- Config & Parameter Sliders -->
      <div class="controls-section">
        <div class="row">
          <div class="control-box">
            <label class="control-label">Ramp-Down Cooldown</label>
            <div class="slider-row">
              <input type="range" min="5" max="30" step="1" [(ngModel)]="config.cooldown_secs" class="param-slider" />
              <span class="param-value">{{ config.cooldown_secs }}s</span>
            </div>
            <p class="control-desc">Time wait buffer before down-spinning fans to quiet down.</p>
          </div>

          <div class="control-box">
            <label class="control-label">Instant Spool Threshold</label>
            <div class="slider-row">
              <input type="range" min="70" max="95" step="1" [(ngModel)]="config.instant_spool_temp" class="param-slider" />
              <span class="param-value">{{ config.instant_spool_temp }}°C</span>
            </div>
            <p class="control-desc">Core temp above which fan speeds spike instantly (bypass polling average).</p>
          </div>

          <div class="control-box">
            <label class="control-label">Rolling Average Size</label>
            <div class="slider-row">
              <input type="range" min="1" max="10" step="1" [(ngModel)]="config.average_poll_size" class="param-slider" />
              <span class="param-value">{{ config.average_poll_size }}</span>
            </div>
            <p class="control-desc">Number of historical temp poll samples to average for normal fan adjustments.</p>
          </div>
        </div>

        <!-- Collapsible Steering Coordinate Points -->
        <div class="points-editor">
          <div class="editor-header" (click)="pointsCollapsed = !pointsCollapsed">
            <h3 class="subsection-title">Steering Coordinate Points ({{ config.points.length }}/8)</h3>
            <span class="collapse-icon">{{ pointsCollapsed ? '▼ Expand' : '▲ Collapse' }}</span>
          </div>

          <div *ngIf="!pointsCollapsed" class="editor-body">
            <div class="grid-inputs">
              <div *ngFor="let pt of config.points; let i = index" class="point-row">
                <span class="point-num">#{{ i + 1 }}</span>
                <div class="input-group">
                  <input type="number" min="30" max="100" [(ngModel)]="pt.temp" (ngModelChange)="onPointManualChange()" class="point-input" />
                  <span class="unit">°C</span>
                </div>
                <div class="input-group">
                  <input type="number" [min]="config.advanced ? 0 : 8" max="39" [(ngModel)]="pt.level" (ngModelChange)="onPointManualChange()" class="point-input" />
                  <span class="unit">Lvl</span>
                </div>
                <span class="rpm-label">{{ getRpm(pt.level) }} RPM</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Collapsible Logger Box -->
        <div class="logger-editor">
          <div class="editor-header" (click)="toggleLogger()">
            <h3 class="subsection-title" style="display: flex; align-items: center; gap: 6px;">
              <span>Smart Fan Decision Logs</span>
              <span *ngIf="config.enabled && pollHistory.length > 0" class="live-pulse-dot"></span>
            </h3>
            <span class="collapse-icon">{{ loggerCollapsed ? '▼ Expand' : '▲ Collapse' }}</span>
          </div>

          <div *ngIf="!loggerCollapsed" class="editor-body">
            <!-- Summary stats -->
            <div class="log-summary">
              <div class="summary-item">
                <span class="sum-lbl">Status</span>
                <span class="sum-val" [class.sum-val--active]="config.enabled">
                  {{ config.enabled ? 'Active' : 'Inactive' }}
                </span>
              </div>
              <div class="summary-item">
                <span class="sum-lbl">Last Raw Temp</span>
                <span class="sum-val">{{ currentTemp }}°C</span>
              </div>
              <div class="summary-item">
                <span class="sum-lbl">Decider Temp</span>
                <span class="sum-val" style="color: #3b82f6;">
                  {{ pollHistory.length > 0 ? pollHistory[pollHistory.length - 1].decisionTemp : '--' }}°C
                </span>
              </div>
              <div class="summary-item">
                <span class="sum-lbl">Algorithm Mode</span>
                <span class="sum-val" [style.color]="(pollHistory.length > 0 && pollHistory[pollHistory.length - 1].isInstant) ? '#ef4444' : '#60a5fa'">
                  {{ (pollHistory.length > 0 && pollHistory[pollHistory.length - 1].isInstant) ? 'Instant Spool' : 'Rolling Average' }}
                </span>
              </div>
            </div>

            <!-- Toolbar for logs actions -->
            <div class="log-toolbar">
              <span class="toolbar-info">Logs (Last 2 Min)</span>
              <button class="log-action-btn"
                      (click)="onLogButtonClick($event)"
                      title="Click to export logs, double-click to copy">
                <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 4px; display: inline-block; vertical-align: middle;"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                Export Logs <span class="btn-subtext">(Double-click to Copy)</span>
              </button>
            </div>

            <!-- Scrollable logs terminal -->
            <div #logTerminalEl class="log-terminal">
              <div *ngIf="pollHistory.length === 0" class="log-empty">
                Waiting for telemetry polling data...
              </div>
              <div *ngFor="let log of pollHistory; let last = last" class="log-line" 
                [class.log-line--last]="last" 
                [class.log-line--triggered]="log.isTriggered">
                <span class="log-time">[{{ log.timestamp }}]</span>
                <span class="log-stat">Raw: <strong style="color: #ccc;">{{ log.temp }}°C</strong></span>
                <span class="log-separator">|</span>
                <span class="log-stat">Decider: 
                  <strong [style.color]="log.isInstant ? '#ef4444' : '#3b82f6'">{{ log.decisionTemp }}°C</strong>
                  <span class="log-mode-pill" [class.log-mode-pill--instant]="log.isInstant">
                    {{ log.isInstant ? 'Instant' : 'Avg' }}
                  </span>
                  <span class="avg-sources-text" *ngIf="!log.isInstant && log.avgSources && log.avgSources.length > 0">
                    ({{ log.avgSources.join(', ') }}°C)
                  </span>
                </span>
                <span class="log-separator">|</span>
                <span class="log-stat">Target: 
                  <strong style="color: #10b981;">{{ log.isSmartActive ? (log.targetRpm > 0 ? log.targetRpm + ' RPM' : '0 RPM (Off)') : 'Auto (HP)' }}</strong>
                  <span class="level-lbl" *ngIf="log.isSmartActive && log.targetLevel > 0">(L{{ log.targetLevel }})</span>
                </span>
                <span class="trigger-badge" *ngIf="log.isTriggered">
                  {{ log.shiftType === 'up' ? '⚡ Shifted Up' : (log.shiftType === 'down' ? '⚡ Shifted Down' : '⚡ Shifted') }}
                </span>
              </div>
            </div>
          </div>
        </div>

        <button class="save-apply-btn" [disabled]="!supported" (click)="saveAndApply()">Save & Apply Curve</button>
      </div>
    </div>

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
    :host{display:block;min-width:0;color:var(--ntk-color-text-primary)}
    .fancurve-card{display:flex;flex-direction:column;gap:var(--ntk-space-5);min-width:0;padding:clamp(16px,2vw,24px);border:1px solid var(--ntk-color-border);border-radius:var(--ntk-radius-lg);background:var(--ntk-color-surface);box-shadow:var(--ntk-shadow-surface)}
    .fancurve-card--unavailable .graph-container,.fancurve-card--unavailable .controls-section{opacity:.48;pointer-events:none}
    .fancurve-card button:disabled{opacity:.4;cursor:not-allowed}
    .card-header{display:flex;align-items:flex-start;justify-content:space-between;gap:var(--ntk-space-4);flex-wrap:wrap;padding-bottom:var(--ntk-space-4);border-bottom:1px solid var(--ntk-color-border)}
    .header-text{min-width:180px}
    .section-title{margin:0;color:var(--ntk-color-text-primary);font-size:var(--ntk-text-base);font-weight:650;letter-spacing:-.02em}
    .header-actions{display:flex;align-items:center;justify-content:flex-end;gap:var(--ntk-space-2);flex-wrap:wrap}
    .feature-notice{padding:12px 14px;border:1px solid rgb(245 158 11 / 25%);border-radius:var(--ntk-radius-md);background:rgb(245 158 11 / 7%);color:var(--ntk-color-warning);font-size:var(--ntk-text-xs);line-height:1.55}
    .reset-btn,.log-action-btn{min-height:34px;padding:0 11px;border:1px solid var(--ntk-color-border-strong);border-radius:var(--ntk-radius-md);background:var(--ntk-color-surface-raised);color:var(--ntk-color-text-secondary);font-size:var(--ntk-text-xs);font-weight:600;cursor:pointer;transition:background var(--ntk-duration-fast),border-color var(--ntk-duration-fast),color var(--ntk-duration-fast)}
    .reset-btn:hover:not(:disabled),.log-action-btn:hover{border-color:var(--ntk-color-accent);color:var(--ntk-color-accent-hover);background:var(--ntk-color-accent-soft)}
    .advanced-checkbox-label{display:flex;align-items:center;gap:8px;min-height:34px;padding:6px 10px;border:1px solid rgb(239 68 68 / 24%);border-radius:var(--ntk-radius-md);background:rgb(239 68 68 / 5%);cursor:pointer;user-select:none}
    .adv-checkbox{width:14px;height:14px;accent-color:var(--ntk-color-danger);cursor:pointer}
    .adv-text{color:var(--ntk-color-text-secondary);font-size:var(--ntk-text-xs);font-weight:600}
    .adv-text--danger{color:var(--ntk-color-danger)}
    .danger-icon{font-size:12px}
    .blink-danger{animation:danger-blink 400ms ease-in-out 3}
    @keyframes danger-blink{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.15);opacity:.35}}
    .pill-toggle{position:relative;width:42px;height:24px;padding:0;border:1px solid var(--ntk-color-border-strong);border-radius:var(--ntk-radius-pill);background:var(--ntk-color-surface-inset);cursor:pointer;transition:background var(--ntk-duration-fast),border-color var(--ntk-duration-fast)}
    .pill-toggle--on{border-color:var(--ntk-color-accent);background:var(--ntk-color-accent)}
    .pill-thumb{position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:white;box-shadow:0 1px 3px rgb(0 0 0 / 25%);transition:transform var(--ntk-duration-fast)}
    .pill-toggle--on .pill-thumb{transform:translateX(18px)}
    .graph-container{position:relative;min-width:0;padding:34px 12px 12px;border:1px solid var(--ntk-color-border);border-radius:var(--ntk-radius-lg);background:var(--ntk-color-surface-inset);overflow:hidden}
    .graph-instructions{position:absolute;top:12px;left:16px;right:16px;pointer-events:none}
    .instruction-line{color:var(--ntk-color-text-muted);font-family:var(--ntk-font-mono);font-size:10px;line-height:1.5;letter-spacing:.025em}
    .curve-svg{display:block;width:100%;height:auto;overflow:visible;touch-action:pan-y}
    .grid-text{fill:var(--ntk-color-text-muted);font-family:var(--ntk-font-mono);font-size:7px}
    .text-right{text-anchor:end}.text-center{text-anchor:middle}
    .point-handle{cursor:grab}.point-handle:active{cursor:grabbing}
    .glow-ring{opacity:0;transition:opacity var(--ntk-duration-fast)}
    .point-handle:hover .glow-ring{opacity:1}
    .live-temp-text{fill:white;font-size:7px;font-weight:700}
    .live-temp-node{filter:drop-shadow(0 0 4px #ef4444)}
    .tooltip-box{filter:drop-shadow(0 4px 12px rgb(0 0 0 / 35%))}
    .controls-section{display:flex;flex-direction:column;gap:var(--ntk-space-4);min-width:0}
    .row{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--ntk-space-3)}
    .control-box{display:flex;flex-direction:column;gap:8px;min-width:0;padding:14px;border:1px solid var(--ntk-color-border);border-radius:var(--ntk-radius-md);background:var(--ntk-color-surface-raised)}
    .control-label{color:var(--ntk-color-text-primary);font-size:var(--ntk-text-sm);font-weight:600;line-height:1.4}
    .slider-row{display:flex;align-items:center;gap:12px}
    .param-slider{flex:1;min-width:0;height:5px;margin:8px 0;appearance:none;border-radius:var(--ntk-radius-pill);background:var(--ntk-color-border-strong);cursor:pointer}
    .param-slider::-webkit-slider-thumb{width:15px;height:15px;appearance:none;border:3px solid var(--ntk-color-accent);border-radius:50%;background:var(--ntk-color-text-primary);box-shadow:0 0 0 3px var(--ntk-color-accent-soft);cursor:pointer}
    .param-slider::-moz-range-thumb{width:10px;height:10px;border:3px solid var(--ntk-color-accent);border-radius:50%;background:var(--ntk-color-text-primary);cursor:pointer}
    .param-value{min-width:42px;color:var(--ntk-color-accent-hover);font-family:var(--ntk-font-mono);font-size:var(--ntk-text-sm);font-weight:700;text-align:right;font-variant-numeric:tabular-nums}
    .control-desc{margin:0;color:var(--ntk-color-text-muted);font-size:var(--ntk-text-xs);line-height:1.5}
    .points-editor,.logger-editor{display:flex;flex-direction:column;gap:0;min-width:0;padding:14px;border:1px solid var(--ntk-color-border);border-radius:var(--ntk-radius-md);background:var(--ntk-color-surface-raised)}
    .editor-header{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:28px;cursor:pointer;user-select:none}
    .subsection-title{margin:0;color:var(--ntk-color-text-primary);font-size:var(--ntk-text-sm);font-weight:600}
    .collapse-icon{color:var(--ntk-color-accent-hover);font-size:var(--ntk-text-xs);font-weight:600}
    .editor-body{display:flex;flex-direction:column;gap:12px;margin-top:14px;min-width:0}
    .grid-inputs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
    .point-row{display:flex;align-items:center;gap:7px;min-width:0;padding:8px;border:1px solid var(--ntk-color-border);border-radius:var(--ntk-radius-md);background:var(--ntk-color-surface-inset)}
    .point-num{flex:0 0 auto;color:var(--ntk-color-text-muted);font-family:var(--ntk-font-mono);font-size:var(--ntk-text-xs);font-weight:700}
    .input-group{display:flex;align-items:center;gap:2px;min-width:0;width:66px;padding:4px 5px;border:1px solid var(--ntk-color-border-strong);border-radius:6px;background:var(--ntk-color-surface)}
    .point-input{width:100%;min-width:0;border:0;outline:0;background:transparent;color:var(--ntk-color-text-primary);font-family:var(--ntk-font-mono);font-size:var(--ntk-text-xs);font-weight:600;text-align:center;-moz-appearance:textfield}
    .point-input::-webkit-outer-spin-button,.point-input::-webkit-inner-spin-button{margin:0;-webkit-appearance:none}
    .unit{flex:0 0 auto;color:var(--ntk-color-text-muted);font-size:10px}
    .rpm-label{margin-left:auto;color:var(--ntk-color-text-secondary);font-family:var(--ntk-font-mono);font-size:10px;white-space:nowrap;font-variant-numeric:tabular-nums}
    .save-apply-btn{width:100%;min-height:42px;padding:0 16px;border:1px solid rgb(59 130 246 / 35%);border-radius:var(--ntk-radius-md);background:var(--ntk-color-accent);color:white;font-size:var(--ntk-text-sm);font-weight:650;cursor:pointer;transition:filter var(--ntk-duration-fast),transform var(--ntk-duration-fast)}
    .save-apply-btn:hover:not(:disabled){filter:brightness(1.08);transform:translateY(-1px)}
    .save-apply-btn:disabled{opacity:.4;cursor:not-allowed}
    .live-pulse-dot{display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--ntk-color-success);box-shadow:0 0 7px rgb(34 197 94 / 45%);animation:live-pulse-glow 1.5s infinite alternate}
    @keyframes live-pulse-glow{from{opacity:.4}to{opacity:1}}
    .log-summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:0 0 12px;padding:12px;border:1px solid var(--ntk-color-border);border-radius:var(--ntk-radius-md);background:var(--ntk-color-surface-inset)}
    .summary-item{display:flex;flex-direction:column;gap:5px;min-width:0}
    .sum-lbl{color:var(--ntk-color-text-muted);font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.06em}
    .sum-val{overflow:hidden;color:var(--ntk-color-text-primary);font-family:var(--ntk-font-mono);font-size:var(--ntk-text-xs);font-weight:650;text-overflow:ellipsis;white-space:nowrap;font-variant-numeric:tabular-nums}
    .sum-val--active{color:var(--ntk-color-success)}
    .log-toolbar{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 8px}
    .toolbar-info{color:var(--ntk-color-text-muted);font-size:var(--ntk-text-xs)}
    .log-action-btn{min-height:30px;font-size:var(--ntk-text-xs)}
    .btn-subtext{margin-left:4px;color:var(--ntk-color-text-muted);font-size:10px;font-weight:400}
    .log-terminal{display:flex;flex-direction:column;gap:6px;max-height:190px;overflow:auto;padding:10px;border:1px solid var(--ntk-color-border);border-radius:var(--ntk-radius-md);background:var(--ntk-color-surface-inset);font-family:var(--ntk-font-mono)}
    .log-terminal::-webkit-scrollbar{width:5px}.log-terminal::-webkit-scrollbar-thumb{border-radius:99px;background:var(--ntk-color-border-strong)}
    .log-empty{padding:14px 0;color:var(--ntk-color-text-muted);font-size:var(--ntk-text-xs);text-align:center}
    .log-line{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 8px;border-left:2px solid transparent;border-bottom:1px solid var(--ntk-color-border);color:var(--ntk-color-text-secondary);font-size:10px;line-height:1.5}
    .log-line--triggered{border-left-color:var(--ntk-color-warning);background:rgb(245 158 11 / 6%)}
    .log-line--last{border-bottom:0}
    .log-time,.log-separator{color:var(--ntk-color-text-muted)}
    .log-stat{display:flex;align-items:center;gap:4px}
    .trigger-badge{margin-left:auto;padding:2px 5px;border:1px solid rgb(245 158 11 / 25%);border-radius:4px;background:rgb(245 158 11 / 8%);color:var(--ntk-color-warning);font-size:9px;font-weight:700;text-transform:uppercase}
    .avg-sources-text,.level-lbl{color:var(--ntk-color-text-muted);font-size:10px}
    .log-mode-pill{padding:1px 4px;border:1px solid rgb(59 130 246 / 25%);border-radius:4px;background:var(--ntk-color-accent-soft);color:var(--ntk-color-accent-hover);font-size:9px;font-weight:700;text-transform:uppercase}
    .log-mode-pill--instant{border-color:rgb(239 68 68 / 25%);background:rgb(239 68 68 / 8%);color:var(--ntk-color-danger)}
    .warning-overlay{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;background:rgb(0 0 0 / 65%);backdrop-filter:blur(8px)}
    .warning-modal{display:flex;flex-direction:column;align-items:center;width:min(400px,100%);padding:28px;border:1px solid rgb(239 68 68 / 30%);border-radius:var(--ntk-radius-xl);background:var(--ntk-color-surface-raised);text-align:center;box-shadow:var(--ntk-shadow-raised)}
    .warning-icon-large{margin-bottom:10px;font-size:36px}
    .warning-modal-title{margin:8px 0;color:var(--ntk-color-danger);font-size:var(--ntk-text-lg);font-weight:700}
    .warning-modal-text{margin:0 0 20px;color:var(--ntk-color-text-secondary);font-size:var(--ntk-text-sm);line-height:1.55}
    .warning-modal-btn{min-height:38px;padding:0 16px;border:1px solid rgb(239 68 68 / 35%);border-radius:var(--ntk-radius-md);background:rgb(239 68 68 / 10%);color:var(--ntk-color-danger);font-size:var(--ntk-text-xs);font-weight:650;cursor:pointer}
    .warning-modal-btn:disabled{opacity:.4;cursor:not-allowed}
    .fancurve-card button:focus-visible,.fancurve-card input:focus-visible,.editor-header:focus-visible{outline:2px solid var(--ntk-color-accent);outline-offset:2px}
    @media(max-width:1050px){.grid-inputs{grid-template-columns:repeat(2,minmax(0,1fr))}}
    @media(max-width:760px){.fancurve-card{padding:14px}.row{grid-template-columns:1fr}.header-actions{justify-content:flex-start}.graph-container{padding:38px 6px 8px}.instruction-line{font-size:9px}.log-summary{grid-template-columns:repeat(2,minmax(0,1fr))}}
    @media(max-width:480px){.grid-inputs{grid-template-columns:1fr}.point-row{gap:8px}.input-group{width:76px}.rpm-label{font-size:9px}.advanced-checkbox-label{max-width:100%}.adv-text{font-size:10px}.log-line{align-items:flex-start;gap:6px}}
    @media(prefers-reduced-motion:reduce){.fancurve-card *{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important}}
`]
})
export class FanCurvePanelComponent implements OnInit, OnDestroy, DoCheck {
  @Input() supported = false;
  private fanCurveService = inject(FanCurveService);
  private ryzenService = inject(RyzenService);

  @ViewChild('svgEl', { static: false }) svgEl!: ElementRef<SVGElement>;
  @ViewChild('logTerminalEl', { static: false }) logTerminalEl!: ElementRef<HTMLDivElement>;

  config = {
    ...this.fanCurveService.config,
    points: this.fanCurveService.config.points.map(p => ({ ...p }))
  };
  activeDragIndex: number | null = null;
  hoveredIndex: number | null = null;
  currentTemp = 0;
  decisionTemp = 0;
  pointsCollapsed = true; // collapsed by default per user request
  shouldBlinkDanger = false;
  showAdvancedWarning = false;
  countdown = 3;
  timer: any = null;
  @Output() showToast = new EventEmitter<{ message: string; type: 'success' | 'error' | 'info' }>();
  @Output() unsavedChanges = new EventEmitter<boolean>();
  private lastDirtyState = false;

  hasUnsavedChanges(): boolean {
    const saved = this.fanCurveService.config;
    const current = this.config;
    if (saved.enabled !== current.enabled) return true;
    if (saved.advanced !== current.advanced) return true;
    if (saved.instant_spool_temp !== current.instant_spool_temp) return true;
    if (saved.average_poll_size !== current.average_poll_size) return true;
    if (saved.cooldown_secs !== current.cooldown_secs) return true;
    if (saved.points.length !== current.points.length) return true;
    for (let i = 0; i < saved.points.length; i++) {
      if (saved.points[i].temp !== current.points[i].temp) return true;
      if (saved.points[i].level !== current.points[i].level) return true;
    }
    return false;
  }

  ngDoCheck() {
    const isDirty = this.hasUnsavedChanges();
    if (isDirty !== this.lastDirtyState) {
      this.lastDirtyState = isDirty;
      this.unsavedChanges.emit(isDirty);
    }
  }

  discardChanges() {
    this.config = {
      ...this.fanCurveService.config,
      points: this.fanCurveService.config.points.map(p => ({ ...p }))
    };
    this.showToast.emit({ message: 'Unsaved fan curve changes discarded!', type: 'info' });
  }
  loggerCollapsed = true;
  pollHistory: {
    timeMs: number;
    timestamp: string;
    temp: number;
    decisionTemp: number;
    isInstant: boolean;
    targetLevel: number;
    targetRpm: number;
    isSmartActive: boolean;
    avgSources?: number[];
    isTriggered?: boolean;
    shiftType?: 'up' | 'down' | null;
  }[] = [];
  private pollInterval: any;

  // Grid Lines calculations (Vertical core temp)
  get xGridLines() {
    return [
      { label: '30', x: this.getSvgX(30) },
      { label: '40', x: this.getSvgX(40) },
      { label: '50', x: this.getSvgX(50) },
      { label: '60', x: this.getSvgX(60) },
      { label: '70', x: this.getSvgX(70) },
      { label: '80', x: this.getSvgX(80) },
      { label: '90', x: this.getSvgX(90) },
      { label: '100', x: this.getSvgX(100) }
    ];
  }

  // Grid Lines calculations (Horizontal linear RPM)
  get yGridLines() {
    if (this.config.advanced) {
      return [
        { label: '0', y: this.getSvgYFromRpm(0) },
        { label: '1000', y: this.getSvgYFromRpm(1000) },
        { label: '2000', y: this.getSvgYFromRpm(2000) },
        { label: '3000', y: this.getSvgYFromRpm(3000) },
        { label: '4000', y: this.getSvgYFromRpm(4000) },
        { label: '5000', y: this.getSvgYFromRpm(5000) }
      ];
    } else {
      return [
        { label: '1000', y: this.getSvgYFromRpm(1000) },
        { label: '2000', y: this.getSvgYFromRpm(2000) },
        { label: '3000', y: this.getSvgYFromRpm(3000) },
        { label: '4000', y: this.getSvgYFromRpm(4000) },
        { label: '5000', y: this.getSvgYFromRpm(5000) }
      ];
    }
  }

  ngOnInit() {
    this.config = {
      ...this.fanCurveService.config,
      points: this.fanCurveService.config.points.map(p => ({ ...p }))
    };

    // Poll live temperature
    this.updateLiveTemp();
    this.pollInterval = setInterval(() => this.updateLiveTemp(), 2000);
  }

  ngOnDestroy() {
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
    }
    if (this.timer) {
      clearInterval(this.timer);
    }
    this.unsavedChanges.emit(false);
  }

  updateLiveTemp() {
    const limits = this.ryzenService.latestLimits;
    if (limits && limits.tctl_value !== undefined) {
      this.currentTemp = Math.round(limits.tctl_value);

      this.decisionTemp = limits.smart_fan_decision_temp !== undefined
        ? limits.smart_fan_decision_temp
        : this.currentTemp;

      const isInstant = limits.smart_fan_is_instant !== undefined
        ? limits.smart_fan_is_instant
        : (this.config.enabled && this.currentTemp > this.config.instant_spool_temp);

      const targetLevel = this.activeFanLevel;
      const targetRpm = this.activeFanRpm;
      const isSmartActive = this.config.enabled;

      const now = new Date();
      const timestamp = now.toTimeString().split(' ')[0]; // HH:MM:SS

      // Check if we already logged this timestamp to avoid duplicates
      const lastEntry = this.pollHistory[this.pollHistory.length - 1];
      if (lastEntry && lastEntry.timestamp === timestamp) {
        return;
      }

      // Check if this poll triggered a fan speed level or mode shift
      const isTriggered = lastEntry
        ? (lastEntry.targetLevel !== targetLevel || lastEntry.isSmartActive !== isSmartActive)
        : false;

      let shiftType: 'up' | 'down' | null = null;
      if (lastEntry && lastEntry.isSmartActive && isSmartActive) {
        if (targetLevel > lastEntry.targetLevel) {
          shiftType = 'up';
        } else if (targetLevel < lastEntry.targetLevel) {
          shiftType = 'down';
        }
      }

      // Extract the temperatures that contributed to the average
      const sampleSize = Math.max(1, this.config.average_poll_size || 3);
      const avgSources = this.pollHistory
        .slice(- (sampleSize - 1))
        .map(h => h.temp);
      avgSources.push(this.currentTemp);

      const timeMs = Date.now();
      this.pollHistory.push({
        timeMs,
        timestamp,
        temp: this.currentTemp,
        decisionTemp: Number(this.decisionTemp.toFixed(1)),
        isInstant,
        targetLevel,
        targetRpm,
        isSmartActive,
        avgSources,
        isTriggered,
        shiftType
      });

      // Keep only logs from the last 2 minutes (120000 milliseconds)
      const cutoff = Date.now() - 120000;
      this.pollHistory = this.pollHistory.filter(h => h.timeMs >= cutoff);

      if (!this.loggerCollapsed) {
        setTimeout(() => {
          this.scrollToBottom();
        });
      }
    }
  }

  private logClickTimeout: any = null;

  onLogButtonClick(event: MouseEvent) {
    event.stopPropagation();
    event.preventDefault();
    if (this.logClickTimeout) {
      clearTimeout(this.logClickTimeout);
      this.logClickTimeout = null;
      this.copyLogs();
    } else {
      this.logClickTimeout = setTimeout(() => {
        this.logClickTimeout = null;
        this.exportLogs();
      }, 250);
    }
  }

  getFormattedLogs(): string {
    const pointsStr = this.config.points
      .map((p, i) => `  #${i + 1}: ${p.temp}°C -> Level ${p.level} (${this.getRpm(p.level)} RPM)`)
      .join('\n');

    const lines = [
      `=========================================`,
      `NiyanTraK Smart Fan Decision Logs (Last 2 Mins)`,
      `Exported at: ${new Date().toLocaleString()}`,
      `=========================================`,
      `[CONFIGURATION SETTINGS]`,
      `- Smart Auto Fan: ${this.config.enabled ? 'Enabled' : 'Disabled'}`,
      `- Instant Spool Threshold: ${this.config.instant_spool_temp}°C`,
      `- Rolling Average Size: ${this.config.average_poll_size} samples`,
      `- Cooldown Delay: ${this.config.cooldown_secs}s`,
      `- Advanced Mode: ${this.config.advanced ? 'Enabled' : 'Disabled'}`,
      `- Steering Coordinate Points:`,
      pointsStr,
      `=========================================`,
      ``
    ];
    for (const log of this.pollHistory) {
      const mode = log.isInstant ? 'Instant Spool' : 'Rolling Average';
      const avgSourcesStr = (!log.isInstant && log.avgSources && log.avgSources.length > 0)
        ? ` (${log.avgSources.join(', ')}°C)`
        : '';
      const targetStr = log.isSmartActive
        ? (log.targetRpm > 0 ? `${log.targetRpm} RPM (Lvl ${log.targetLevel})` : '0 RPM (Off)')
        : 'Auto (HP)';

      let shiftStr = '';
      if (log.isTriggered) {
        if (log.shiftType === 'up') {
          shiftStr = ' [⚡ Shifted Up]';
        } else if (log.shiftType === 'down') {
          shiftStr = ' [⚡ Shifted Down]';
        } else {
          shiftStr = ' [⚡ Shifted]';
        }
      }

      lines.push(`[${log.timestamp}] Raw: ${log.temp}°C | Decider: ${log.decisionTemp}°C (${mode}${avgSourcesStr}) | Target: ${targetStr}${shiftStr}`);
    }
    return lines.join('\n');
  }

  exportLogs() {
    const text = this.getFormattedLogs();
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `niyantrak_fan_logs_${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    this.showToast.emit({ message: 'Fan logs exported successfully!', type: 'success' });
  }

  copyLogs() {
    const text = this.getFormattedLogs();
    navigator.clipboard.writeText(text).then(() => {
      this.showToast.emit({ message: 'Fan logs copied to clipboard!', type: 'success' });
    }).catch(err => {
      this.showToast.emit({ message: 'Failed to copy logs: ' + err, type: 'error' });
    });
  }

  toggleLogger() {
    this.loggerCollapsed = !this.loggerCollapsed;
    if (!this.loggerCollapsed) {
      setTimeout(() => {
        this.scrollToBottom();
      }, 50);
    }
  }

  scrollToBottom() {
    if (this.logTerminalEl) {
      const el = this.logTerminalEl.nativeElement;
      el.scrollTop = el.scrollHeight;
    }
  }

  // Live indicators
  get activeFanLevel(): number {
    return this.ryzenService.latestLimits?.smart_fan_active_level ?? 0;
  }

  get activeFanRpm(): number {
    return this.getRpm(this.activeFanLevel);
  }

  // Hover & Grab Tooltip Getters
  get activeTooltipIndex(): number | null {
    return this.activeDragIndex !== null ? this.activeDragIndex : this.hoveredIndex;
  }

  get activeTooltipPoint(): FanCurvePoint | null {
    const idx = this.activeTooltipIndex;
    if (idx === null) return null;
    return this.config.points[idx] || null;
  }

  get activeTooltipX(): number {
    const pt = this.activeTooltipPoint;
    return pt ? this.getSvgX(pt.temp) : 0;
  }

  get activeTooltipY(): number {
    const pt = this.activeTooltipPoint;
    return pt ? this.getSvgY(pt.level) : 0;
  }

  onAdvancedChange() {
    if (this.config.advanced) {
      this.showAdvancedWarning = true;
      this.shouldBlinkDanger = true;
      setTimeout(() => {
        this.shouldBlinkDanger = false;
      }, 1200); // 3 * 400ms = 1200ms animation duration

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
      // Revert any levels below 8 back to 8
      let modified = false;
      for (const pt of this.config.points) {
        if (pt.level < 8) {
          pt.level = 8;
          modified = true;
        }
      }
      if (modified) {
        this.onPointManualChange();
      }
    }
  }

  acceptAdvanced() {
    this.config.advanced = true;
    this.showAdvancedWarning = false;
  }

  cancelAdvanced() {
    this.config.advanced = false;
    this.showAdvancedWarning = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  // Coord Converters
  getSvgX(temp: number): number {
    const minTemp = 30;
    const maxTemp = 100;
    const plotWidth = 440; // 480 - 40
    const marginL = 40;
    const pct = (temp - minTemp) / (maxTemp - minTemp);
    return marginL + pct * plotWidth;
  }

  getSvgY(level: number): number {
    return this.getSvgYFromRpm(this.getRpm(level));
  }

  getSvgYFromRpm(rpm: number): number {
    const minRpm = this.config.advanced ? 0 : 800;
    const maxRpm = 5700;
    const plotHeight = 125; // 140 - 15
    const pct = (rpm - minRpm) / (maxRpm - minRpm);
    return 140 - pct * plotHeight;
  }

  getTempFromX(x: number): number {
    const minTemp = 30;
    const maxTemp = 100;
    const plotWidth = 440;
    const marginL = 40;
    const pct = (x - marginL) / plotWidth;
    const temp = minTemp + pct * (maxTemp - minTemp);
    return Math.round(Math.max(minTemp, Math.min(maxTemp, temp)));
  }

  getLevelFromRpm(rpm: number): number {
    const startLvl = this.config.advanced ? 0 : 8;
    let closestLevel = startLvl;
    let minDiff = Infinity;
    for (let l = startLvl; l <= 39; l++) {
      if (this.config.advanced && l > 0 && l < 8) {
        continue; // Skip levels 1 to 7 since BIOS only supports 0 (fan off) or 8-39
      }
      const diff = Math.abs(this.getRpm(l) - rpm);
      if (diff < minDiff) {
        minDiff = diff;
        closestLevel = l;
      }
    }
    return closestLevel;
  }

  getLevelFromY(y: number): number {
    const minRpm = this.config.advanced ? 0 : 800;
    const maxRpm = 5700;
    const plotHeight = 125;
    const marginT = 15;
    const pct = 1 - (y - marginT) / plotHeight;
    const rpm = minRpm + pct * (maxRpm - minRpm);
    return this.getLevelFromRpm(rpm);
  }

  getRpm(level: number): number {
    if (level <= 0) return 0;
    if (level <= 8) return 800;
    if (level === 9) return 1200;
    if (level >= 10 && level <= 19) return 1600 + (level - 10) * 100;
    if (level === 29) return 4200;
    if (level >= 20 && level <= 28) return 3200 + (level - 20) * 100;
    if (level >= 30) return 4800 + (level - 30) * 100;
    return 800;
  }

  // Paths
  get linePath(): string {
    const pts = this.config.points;
    if (pts.length === 0) return '';
    const sorted = [...pts].sort((a, b) => a.temp - b.temp);

    let path = '';
    const startX = this.getSvgX(sorted[0].temp);
    const startY = this.getSvgY(sorted[0].level);
    path += `M ${startX} ${startY}`;

    for (let i = 0; i < sorted.length - 1; i++) {
      const nextX = this.getSvgX(sorted[i + 1].temp);
      const nextY = this.getSvgY(sorted[i + 1].level);
      // Stepped path: horizontal line to the next temperature x-coord at the current level,
      // followed by a vertical line to the next level y-coord.
      path += ` L ${nextX} ${this.getSvgY(sorted[i].level)} L ${nextX} ${nextY}`;
    }
    return path;
  }

  get areaPath(): string {
    const pts = this.config.points;
    if (pts.length === 0) return '';
    const sorted = [...pts].sort((a, b) => a.temp - b.temp);
    const startX = this.getSvgX(sorted[0].temp);
    const endX = this.getSvgX(sorted[sorted.length - 1].temp);

    let lineParts = '';
    for (let i = 0; i < sorted.length - 1; i++) {
      const nextX = this.getSvgX(sorted[i + 1].temp);
      const nextY = this.getSvgY(sorted[i + 1].level);
      lineParts += ` L ${nextX} ${this.getSvgY(sorted[i].level)} L ${nextX} ${nextY}`;
    }

    return `M ${startX} 140 L ${startX} ${this.getSvgY(sorted[0].level)}${lineParts} L ${endX} 140 Z`;
  }

  // Live indicator positions
  get tempX(): number {
    return this.getSvgX(this.currentTemp);
  }

  get tempY(): number {
    const pts = this.config.points;
    if (pts.length === 0) return 140;
    const sorted = [...pts].sort((a, b) => a.temp - b.temp);

    if (this.currentTemp < sorted[0].temp) {
      return this.getSvgY(sorted[0].level);
    }

    let selectedLevel = sorted[0].level;
    for (const pt of sorted) {
      if (this.currentTemp >= pt.temp) {
        selectedLevel = pt.level;
      } else {
        break;
      }
    }
    return this.getSvgY(selectedLevel);
  }

  get avgX(): number {
    return this.getSvgX(this.decisionTemp);
  }

  get avgY(): number {
    const pts = this.config.points;
    if (pts.length === 0) return 140;
    const sorted = [...pts].sort((a, b) => a.temp - b.temp);

    if (this.decisionTemp < sorted[0].temp) {
      return this.getSvgY(sorted[0].level);
    }

    let selectedLevel = sorted[0].level;
    for (const pt of sorted) {
      if (this.decisionTemp >= pt.temp) {
        selectedLevel = pt.level;
      } else {
        break;
      }
    }
    return this.getSvgY(selectedLevel);
  }

  // Dragging logic
  startDrag(event: MouseEvent, index: number) {
    event.preventDefault();
    this.activeDragIndex = index;
  }

  onDrag(event: MouseEvent) {
    if (this.activeDragIndex === null) return;

    const rect = this.svgEl.nativeElement.getBoundingClientRect();
    const mouseX = event.clientX - rect.left;
    const mouseY = event.clientY - rect.top;

    // Scale SVG points mapping (500x160)
    const svgX = (mouseX / rect.width) * 500;
    const svgY = (mouseY / rect.height) * 160;

    const newTemp = this.getTempFromX(svgX);
    const newLevel = this.getLevelFromY(svgY);

    const pts = this.config.points;
    const idx = this.activeDragIndex;

    // Constrain temp movement to keep points sequential
    const minT = idx > 0 ? pts[idx - 1].temp + 1 : 30;
    const maxT = idx < pts.length - 1 ? pts[idx + 1].temp - 1 : 100;

    const minLvl = this.config.advanced ? 0 : 8;

    pts[idx].temp = Math.max(minT, Math.min(maxT, newTemp));
    pts[idx].level = Math.max(minLvl, Math.min(39, newLevel));
  }

  endDrag() {
    this.activeDragIndex = null;
  }

  onPointManualChange() {
    // Sort points after manual numeric entries
    this.config.points.sort((a, b) => a.temp - b.temp);
  }

  toggleSmartAuto() {
    if (!this.supported) return;
    this.config.enabled = !this.config.enabled;
  }

  resetToDefault() {
    const defaults = this.fanCurveService.getDefaultPoints();
    this.config = {
      ...this.config,
      points: defaults.map(p => ({ ...p })),
      instant_spool_temp: 85,
      average_poll_size: 3,
      cooldown_secs: 10,
      advanced: false
    };
  }

  // Graph Double-Click to Add Points
  onSvgDoubleClick(event: MouseEvent) {
    if (this.config.points.length >= 8) return;

    const rect = this.svgEl.nativeElement.getBoundingClientRect();
    const mouseX = event.clientX - rect.left;
    const mouseY = event.clientY - rect.top;

    const svgX = (mouseX / rect.width) * 500;
    const svgY = (mouseY / rect.height) * 160;

    const newTemp = this.getTempFromX(svgX);
    const newLevel = this.getLevelFromY(svgY);

    // Check if a point at this temperature already exists
    const exists = this.config.points.some(pt => pt.temp === newTemp);
    if (exists) return;

    this.config.points.push({ temp: newTemp, level: newLevel });
    this.onPointManualChange();
  }

  // Point Handle Double-Click to Remove
  onPointDoubleClick(event: MouseEvent, index: number) {
    event.stopPropagation();
    event.preventDefault();
    this.removePoint(index);
  }

  // Point Handle Right-Click to Remove
  onPointRightClick(event: MouseEvent, index: number) {
    event.stopPropagation();
    event.preventDefault();
    this.removePoint(index);
  }

  removePoint(index: number) {
    if (this.config.points.length <= 3) return;
    this.config.points.splice(index, 1);
    this.onPointManualChange();
  }

  addPoint() {
    if (this.config.points.length >= 8) return;
    const pts = [...this.config.points].sort((a, b) => a.temp - b.temp);

    let maxGap = 0;
    let insertIndex = 0;
    let insertTemp = 60;
    let insertLevel = 20;

    for (let i = 0; i < pts.length - 1; i++) {
      const gap = pts[i + 1].temp - pts[i].temp;
      if (gap > maxGap) {
        maxGap = gap;
        insertIndex = i;
        insertTemp = Math.round((pts[i].temp + pts[i + 1].temp) / 2);
        insertLevel = Math.round((pts[i].level + pts[i + 1].level) / 2);
      }
    }

    if (maxGap < 5) {
      const last = pts[pts.length - 1];
      insertTemp = Math.min(100, last.temp + 5);
      insertLevel = Math.min(39, last.level + 3);
    }

    this.config.points.push({ temp: insertTemp, level: insertLevel });
    this.onPointManualChange();
  }

  async saveAndApply() {
    if (!this.supported) return;
    const messages = [
      'Whispering to the fans...',
      'Optimizing wind tunnels...',
      'Calibrating thermal thrusters...',
      'Spooling up wind pipes...',
      'Aligning cooling vectors...'
    ];
    const wittyMessage = messages[Math.floor(Math.random() * messages.length)];
    this.showToast.emit({ message: wittyMessage, type: 'info' });

    try {
      await this.fanCurveService.saveConfig(this.config);
      await new Promise(resolve => setTimeout(resolve, 1300));
      this.showToast.emit({ message: 'Smart Auto Fan Curve settings successfully applied!', type: 'success' });
    } catch (err) {
      this.showToast.emit({ message: 'Failed to save settings: ' + err, type: 'error' });
    }
  }
}
