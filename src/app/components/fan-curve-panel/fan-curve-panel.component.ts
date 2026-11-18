import { Component, OnInit, OnDestroy, DoCheck, inject, ElementRef, ViewChild, Output, EventEmitter, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { FanCurveService, SavedCurveSlot } from '../../fan-curve.service';
import { RyzenService, FanCurvePoint } from '../../ryzen.service';
import { invoke } from '@tauri-apps/api/core';
import DEFAULT_PROFILES from '../../config/presets.json';
import { ActionOverlayService } from '../../action-overlay.service';

@Component({
  selector: 'app-fan-curve-panel',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="card fancurve-card">

      <!-- ── CARD HEADER ── -->
      <div class="card-header">
        <div class="header-left">
          <h2 class="section-title">Smart Auto Fan Curve</h2>
          <span class="source-or-badge" *ngIf="config.use_core_curve && config.use_skin_curve">DUAL AUTO (MAX DECIDER)</span>
          <span class="source-or-badge gpu-badge" *ngIf="config.use_gpu_temp">GPU COUPLED</span>
        </div>
        <div class="header-actions">
          <!-- Advanced Checkbox with Danger Sign -->
          <label class="source-label source-label--danger" [class.source-label--active]="config.advanced">
            <input type="checkbox" [(ngModel)]="config.advanced" (change)="onAdvancedChange()" class="native-checkbox" />
            <span class="source-text adv-text--danger">Disable Safety Limits</span>
            <span *ngIf="config.advanced" class="danger-icon" [class.blink-danger]="shouldBlinkDanger">⚠️</span>
          </label>
          <button class="reset-btn" (click)="resetToDefault()">Reset Defaults</button>
          <button class="pill-toggle" [class.pill-toggle--on]="config.enabled"
            (click)="toggleSmartAuto()" role="switch" [attr.aria-checked]="config.enabled">
            <span class="pill-thumb"></span>
          </button>
        </div>
      </div>

      <!-- ── DUAL GRAPH ROW ── -->
      <div class="dual-graph-row">

        <!-- CORE CURVE GRAPH -->
        <div class="graph-col" [class.graph-col--inactive]="!config.use_core_curve">
          <div class="graph-col-header">
            <div class="graph-col-left">
              <label class="source-label source-label--core" [class.source-label--active]="config.use_core_curve">
                <input type="checkbox" [(ngModel)]="config.use_core_curve" (change)="onSourceChange()" class="native-checkbox" />
                <span class="graph-col-title">CORE TEMP CURVE</span>
              </label>
              <label class="source-label source-label--gpu" [class.source-label--active]="config.use_gpu_temp">
                <input type="checkbox" [(ngModel)]="config.use_gpu_temp" (change)="onSourceChange()" class="native-checkbox" />
                <span class="source-text">Couple GPU</span>
              </label>
              <span class="axis-range">30°C – 100°C</span>
            </div>
            <!-- Saved Core Curves Slots in Graph Header Right -->
            <div class="saved-curves-row">
              <span class="saved-lbl">Presets:</span>
              <div class="saved-curves-slots">
                <div *ngFor="let slot of fanCurveService.savedCurves.core" class="curve-slot">
                  <button class="slot-load-btn" (click)="loadCoreCurve(slot)" [title]="'Load: ' + slot.name">{{ slot.name }}</button>
                  <button class="slot-del-btn" (click)="deleteCoreCurve(slot.name)" title="Delete">×</button>
                </div>
                <div class="slot-save-wrap" *ngIf="fanCurveService.savedCurves.core.length < 4">
                  <ng-container *ngIf="!showCoreSaveInput">
                    <button class="slot-save-btn" (click)="showCoreSaveInput = true">+ Save</button>
                  </ng-container>
                  <ng-container *ngIf="showCoreSaveInput">
                    <input class="slot-name-input" [(ngModel)]="newCurveNameCore" placeholder="Name..."
                      (keydown.enter)="saveCoreCurve()" (keydown.escape)="showCoreSaveInput = false" autofocus />
                    <button class="slot-save-btn slot-save-btn--confirm" (click)="saveCoreCurve()">✓</button>
                    <button class="slot-del-btn" (click)="showCoreSaveInput = false; newCurveNameCore = ''">×</button>
                  </ng-container>
                </div>
              </div>
            </div>
          </div>

          <div class="curve-bind-row">
            <span class="saved-lbl">Bind core graph to profile:</span>
            <div class="custom-select-container bind-select-container" [class.is-open]="coreDropdownOpen" [class.is-disabled]="!activeCoreSlotName" (click)="$event.stopPropagation()">
              <div class="custom-select-trigger" [class.active]="coreDropdownOpen" [class.disabled]="!activeCoreSlotName" (click)="toggleCoreDropdown($event)">
                <span>{{ getProfileLabel(coreBoundProfile) }}</span>
                <svg class="custom-select-arrow" [class.open]="coreDropdownOpen" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <polyline points="6 9 12 15 18 9"></polyline>
                </svg>
              </div>
              <div class="custom-select-dropdown" *ngIf="coreDropdownOpen">
                <div class="custom-select-option"
                     [class.selected]="!coreBoundProfile"
                     (click)="selectCoreBound('')">
                  None
                </div>
                <div class="custom-select-option"
                     *ngFor="let p of profileOptions"
                     [class.selected]="coreBoundProfile === p.name"
                     (click)="selectCoreBound(p.name)">
                  {{ p.label }}
                </div>
              </div>
            </div>
            <span class="bind-hint" *ngIf="!activeCoreSlotName">Save or load a named graph first</span>
            <span class="bind-hint bind-hint--ok" *ngIf="activeCoreSlotName">Active: {{ activeCoreSlotName }}</span>
          </div>

          <div class="graph-container">
            <svg #coreSvgEl class="curve-svg" viewBox="0 0 500 230"
              (mousemove)="onCoreDrag($event)"
              (mouseup)="endDrag()"
              (mouseleave)="endDrag()"
              (dblclick)="onCoreSvgDoubleClick($event)">
              <defs>
                <linearGradient id="core-area-grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.25"/>
                  <stop offset="100%" stop-color="#3b82f6" stop-opacity="0.00"/>
                </linearGradient>
                <linearGradient id="core-curve-grad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stop-color="#3b82f6"/>
                  <stop offset="50%" stop-color="#60a5fa"/>
                  <stop offset="100%" stop-color="#ef4444"/>
                </linearGradient>
                <radialGradient id="core-point-glow">
                  <stop offset="0%" stop-color="#fff" stop-opacity="1"/>
                  <stop offset="40%" stop-color="#3b82f6" stop-opacity="0.8"/>
                  <stop offset="100%" stop-color="#3b82f6" stop-opacity="0"/>
                </radialGradient>
              </defs>

              <!-- Horizontal RPM grid -->
              <line *ngFor="let grid of yGridLines" x1="48" [attr.y1]="grid.y" x2="480" [attr.y2]="grid.y" stroke="rgba(255,255,255,0.08)" stroke-dasharray="3 3" />
              <text *ngFor="let grid of yGridLines" x="43" [attr.y]="grid.y + 3.5" class="grid-text text-right" [class.grid-text--peak]="grid.label === '5700'">{{ grid.label }}</text>

              <!-- Vertical core temp grid -->
              <line *ngFor="let grid of xGridLines" [attr.x1]="grid.x" y1="15" [attr.x2]="grid.x" y2="200" stroke="rgba(255,255,255,0.06)" stroke-dasharray="3 3" />
              <text *ngFor="let grid of xGridLines" [attr.x]="grid.x" y="216" class="grid-text text-center">{{ grid.label }}°C</text>

              <!-- Area + line -->
              <path [attr.d]="coreAreaPath" fill="url(#core-area-grad)" />
              <path [attr.d]="coreLinePath" fill="none" stroke="url(#core-curve-grad)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />

              <!-- Core control points -->
              <g *ngFor="let pt of config.points; let i = index" class="point-handle"
                (mousedown)="startCoreDrag($event, i)"
                (dblclick)="onCorePointDoubleClick($event, i)"
                (contextmenu)="onCorePointRightClick($event, i)"
                (mouseenter)="hoveredCoreIndex = i"
                (mouseleave)="hoveredCoreIndex = null">
                <circle [attr.cx]="getSvgX(pt.temp)" [attr.cy]="getSvgY(pt.level)" r="11" fill="url(#core-point-glow)" class="glow-ring" />
                <circle [attr.cx]="getSvgX(pt.temp)" [attr.cy]="getSvgY(pt.level)" r="5.5" fill="#fff" stroke="#2563eb" stroke-width="2" />
              </g>

              <!-- Live raw core temp (red) -->
              <g *ngIf="config.use_core_curve && currentTemp > 30">
                <line [attr.x1]="coreTempX" y1="15" [attr.x2]="coreTempX" y2="200" stroke="rgba(239, 68, 68, 0.7)" stroke-width="2" stroke-dasharray="3 3" />
                <circle [attr.cx]="coreTempX" [attr.cy]="coreTempY" r="6.5" fill="#ef4444" stroke="#fff" stroke-width="2" class="live-temp-node" />
                <rect [attr.x]="coreTempX - 32" y="-2" width="64" height="19" rx="5" fill="rgba(239, 68, 68, 0.95)" stroke="#fff" stroke-width="1.2" />
                <text [attr.x]="coreTempX" y="12" class="live-temp-text text-center" fill="#ffffff" font-size="12" font-weight="800">{{ currentTemp }}°C</text>
              </g>

              <!-- Rolling average bar (yellow decider) -->
              <g *ngIf="config.use_core_curve && decisionTemp > 30">
                <line [attr.x1]="avgX" y1="15" [attr.x2]="avgX" y2="200" stroke="#facc15" stroke-width="2.2" stroke-dasharray="4 3" />
                <circle [attr.cx]="avgX" [attr.cy]="avgY" r="7" fill="#facc15" stroke="#0f172a" stroke-width="2" class="live-temp-node-avg" />
                
                <!-- Decision Temp Badge (Positioned at y=20 so mean text/line are clean) -->
                <rect [attr.x]="avgX - 44" y="20" width="88" height="19" rx="5" fill="rgba(15, 23, 42, 0.95)" stroke="#facc15" stroke-width="1.4" />
                <text [attr.x]="avgX" y="34" class="live-temp-text text-center" fill="#facc15" font-size="11.5" font-weight="800">AVG {{ decisionTemp | number:'1.0-1' }}°C</text>
                
                <!-- High-contrast RPM Callout Box -->
                <rect [attr.x]="avgX + 8" [attr.y]="avgY - 22" width="124" height="23" rx="5" fill="rgba(15, 23, 42, 0.95)" stroke="rgba(250, 204, 21, 0.75)" stroke-width="1.2" />
                <text [attr.x]="avgX + 16" [attr.y]="avgY - 6" fill="#facc15" font-size="12" font-weight="800" font-family="inherit">{{ getRpm(getLevelFromY(avgY)) }} RPM</text>
                <text [attr.x]="avgX + 88" [attr.y]="avgY - 6" fill="#cbd5e1" font-size="10.5" font-weight="700" font-family="inherit">(L{{ getLevelFromY(avgY) }})</text>
              </g>

              <!-- Core drag tooltip -->
              <g *ngIf="activeCoreTooltipIndex !== null && activeCoreTooltipPoint" class="drag-tooltip" style="pointer-events: none;">
                <rect [attr.x]="activeCoreTooltipX - 54" [attr.y]="activeCoreTooltipY - 38" width="108" height="30" rx="6"
                  fill="rgba(15, 23, 42, 0.95)" stroke="rgba(59, 130, 246, 0.8)" stroke-width="1.2" class="tooltip-box" />
                <polygon [attr.points]="(activeCoreTooltipX-5)+','+(activeCoreTooltipY-8)+' '+(activeCoreTooltipX+5)+','+(activeCoreTooltipY-8)+' '+activeCoreTooltipX+','+(activeCoreTooltipY-3)"
                  fill="rgba(15, 23, 42, 0.95)" stroke="rgba(59, 130, 246, 0.8)" stroke-width="1.2" />
                <line [attr.x1]="activeCoreTooltipX-4" [attr.y1]="activeCoreTooltipY-8.5" [attr.x2]="activeCoreTooltipX+4" [attr.y2]="activeCoreTooltipY-8.5"
                  stroke="rgba(15, 23, 42, 0.95)" stroke-width="1.5" />
                <text [attr.x]="activeCoreTooltipX" [attr.y]="activeCoreTooltipY-25" fill="#fff" font-size="9.5" font-weight="800" font-family="inherit" text-anchor="middle">
                  {{ activeCoreTooltipPoint.temp }}°C &middot; {{ getRpm(activeCoreTooltipPoint.level) }} RPM
                </text>
                <text [attr.x]="activeCoreTooltipX" [attr.y]="activeCoreTooltipY-13" fill="#60a5fa" font-size="8.5" font-weight="700" font-family="inherit" text-anchor="middle">
                  Level {{ activeCoreTooltipPoint.level }}
                </text>
              </g>
            </svg>
            <div class="graph-instructions">
              <div class="instruction-line">> DBL-CLICK SPACE TO ADD &bull; DBL-CLICK / RIGHT-CLICK POINT TO REMOVE</div>
              <div class="graph-inline-legend">
                <span class="leg-item"><span class="leg-dash leg-dash--raw"></span> Raw</span>
                <span class="leg-item"><span class="leg-dash leg-dash--avg"></span> Avg</span>
              </div>
            </div>
          </div>
        </div>

        <!-- SKIN CURVE GRAPH -->
        <div class="graph-col" [class.graph-col--inactive]="!config.use_skin_curve">
          <div class="graph-col-header">
            <div class="graph-col-left">
              <label class="source-label source-label--skin" [class.source-label--active]="config.use_skin_curve">
                <input type="checkbox" [(ngModel)]="config.use_skin_curve" (change)="onSourceChange()" class="native-checkbox" />
                <span class="graph-col-title graph-col-title--skin">APU SKIN CURVE</span>
              </label>
              <span class="axis-range">35°C – 65°C</span>
            </div>
            <!-- Saved Skin Curves Slots in Graph Header Right -->
            <div class="saved-curves-row">
              <span class="saved-lbl">Presets:</span>
              <div class="saved-curves-slots">
                <div *ngFor="let slot of fanCurveService.savedCurves.skin" class="curve-slot">
                  <button class="slot-load-btn slot-load-btn--skin" (click)="loadSkinCurve(slot)" [title]="'Load: ' + slot.name">{{ slot.name }}</button>
                  <button class="slot-del-btn" (click)="deleteSkinCurve(slot.name)" title="Delete">×</button>
                </div>
                <div class="slot-save-wrap" *ngIf="fanCurveService.savedCurves.skin.length < 4">
                  <ng-container *ngIf="!showSkinSaveInput">
                    <button class="slot-save-btn slot-save-btn--skin" (click)="showSkinSaveInput = true">+ Save</button>
                  </ng-container>
                  <ng-container *ngIf="showSkinSaveInput">
                    <input class="slot-name-input slot-name-input--skin" [(ngModel)]="newCurveNameSkin" placeholder="Name..."
                      (keydown.enter)="saveSkinCurve()" (keydown.escape)="showSkinSaveInput = false" autofocus />
                    <button class="slot-save-btn slot-save-btn--skin slot-save-btn--confirm" (click)="saveSkinCurve()">✓</button>
                    <button class="slot-del-btn" (click)="showSkinSaveInput = false; newCurveNameSkin = ''">×</button>
                  </ng-container>
                </div>
              </div>
            </div>
          </div>

          <div class="curve-bind-row">
            <span class="saved-lbl">Bind skin graph to profile:</span>
            <div class="custom-select-container bind-select-container bind-select-container--skin" [class.is-open]="skinDropdownOpen" [class.is-disabled]="!activeSkinSlotName" (click)="$event.stopPropagation()">
              <div class="custom-select-trigger custom-select-trigger--skin" [class.active]="skinDropdownOpen" [class.disabled]="!activeSkinSlotName" (click)="toggleSkinDropdown($event)">
                <span>{{ getProfileLabel(skinBoundProfile) }}</span>
                <svg class="custom-select-arrow" [class.open]="skinDropdownOpen" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <polyline points="6 9 12 15 18 9"></polyline>
                </svg>
              </div>
              <div class="custom-select-dropdown custom-select-dropdown--skin" *ngIf="skinDropdownOpen">
                <div class="custom-select-option"
                     [class.selected]="!skinBoundProfile"
                     (click)="selectSkinBound('')">
                  None
                </div>
                <div class="custom-select-option"
                     *ngFor="let p of profileOptions"
                     [class.selected]="skinBoundProfile === p.name"
                     (click)="selectSkinBound(p.name)">
                  {{ p.label }}
                </div>
              </div>
            </div>
            <span class="bind-hint" *ngIf="!activeSkinSlotName">Save or load a named graph first</span>
            <span class="bind-hint bind-hint--ok skin-hint--ok" *ngIf="activeSkinSlotName">Active: {{ activeSkinSlotName }}</span>
          </div>

          <div class="graph-container graph-container--skin">
            <svg #skinSvgEl class="curve-svg" viewBox="0 0 500 230"
              (mousemove)="onSkinDrag($event)"
              (mouseup)="endDrag()"
              (mouseleave)="endDrag()"
              (dblclick)="onSkinSvgDoubleClick($event)">
              <defs>
                <linearGradient id="skin-area-grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#10b981" stop-opacity="0.25"/>
                  <stop offset="100%" stop-color="#10b981" stop-opacity="0.00"/>
                </linearGradient>
                <linearGradient id="skin-curve-grad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stop-color="#10b981"/>
                  <stop offset="50%" stop-color="#34d399"/>
                  <stop offset="100%" stop-color="#f59e0b"/>
                </linearGradient>
                <radialGradient id="skin-point-glow">
                  <stop offset="0%" stop-color="#fff" stop-opacity="1"/>
                  <stop offset="40%" stop-color="#10b981" stop-opacity="0.8"/>
                  <stop offset="100%" stop-color="#10b981" stop-opacity="0"/>
                </radialGradient>
              </defs>

              <!-- Horizontal RPM grid (shared Y scale) -->
              <line *ngFor="let grid of yGridLines" x1="48" [attr.y1]="grid.y" x2="480" [attr.y2]="grid.y" stroke="rgba(255,255,255,0.08)" stroke-dasharray="3 3" />
              <text *ngFor="let grid of yGridLines" x="43" [attr.y]="grid.y + 3.5" class="grid-text text-right" [class.grid-text--peak]="grid.label === '5700'">{{ grid.label }}</text>

              <!-- Vertical skin temp grid (35–65°C) -->
              <line *ngFor="let grid of skinXGridLines" [attr.x1]="grid.x" y1="15" [attr.x2]="grid.x" y2="200" stroke="rgba(255,255,255,0.06)" stroke-dasharray="3 3" />
              <text *ngFor="let grid of skinXGridLines" [attr.x]="grid.x" y="216" class="grid-text text-center">{{ grid.label }}°C</text>

              <!-- Skin area + line -->
              <path [attr.d]="skinAreaPath" fill="url(#skin-area-grad)" />
              <path [attr.d]="skinLinePath" fill="none" stroke="url(#skin-curve-grad)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />

              <!-- Skin control points -->
              <g *ngFor="let pt of config.skin_points; let i = index" class="point-handle skin-handle"
                (mousedown)="startSkinDrag($event, i)"
                (dblclick)="onSkinPointDoubleClick($event, i)"
                (contextmenu)="onSkinPointRightClick($event, i)"
                (mouseenter)="hoveredSkinIndex = i"
                (mouseleave)="hoveredSkinIndex = null">
                <circle [attr.cx]="getSkinSvgX(pt.temp)" [attr.cy]="getSvgY(pt.level)" r="11" fill="url(#skin-point-glow)" class="glow-ring" />
                <circle [attr.cx]="getSkinSvgX(pt.temp)" [attr.cy]="getSvgY(pt.level)" r="5.5" fill="#fff" stroke="#059669" stroke-width="2" />
              </g>

              <!-- Live APU skin temp scanning bar (Ultra High-Contrast Dark Box + Vibrant Emerald Text) -->
              <g *ngIf="config.use_skin_curve && currentSkinTemp > 30">
                <line [attr.x1]="skinLiveX" y1="15" [attr.x2]="skinLiveX" y2="200" stroke="rgba(16, 185, 129, 0.7)" stroke-width="2" stroke-dasharray="3 3" />
                <circle [attr.cx]="skinLiveX" [attr.cy]="skinLiveY" r="6.5" fill="#10b981" stroke="#fff" stroke-width="2" class="live-skin-node" />
                <rect [attr.x]="skinLiveX - 32" y="-2" width="64" height="19" rx="5" fill="rgba(15, 23, 42, 0.95)" stroke="#10b981" stroke-width="1.2" />
                <text [attr.x]="skinLiveX" y="12" class="live-temp-text text-center" fill="#34d399" font-size="12" font-weight="800">{{ currentSkinTemp | number:'1.0-1' }}°C</text>
              </g>

              <!-- Skin drag tooltip -->
              <g *ngIf="activeSkinTooltipIndex !== null && activeSkinTooltipPoint" class="drag-tooltip" style="pointer-events: none;">
                <rect [attr.x]="activeSkinTooltipX - 54" [attr.y]="activeSkinTooltipY - 38" width="108" height="30" rx="6"
                  fill="rgba(15, 23, 42, 0.95)" stroke="rgba(16, 185, 129, 0.8)" stroke-width="1.2" class="tooltip-box" />
                <polygon [attr.points]="(activeSkinTooltipX-5)+','+(activeSkinTooltipY-8)+' '+(activeSkinTooltipX+5)+','+(activeSkinTooltipY-8)+' '+activeSkinTooltipX+','+(activeSkinTooltipY-3)"
                  fill="rgba(15, 23, 42, 0.95)" stroke="rgba(16, 185, 129, 0.8)" stroke-width="1.2" />
                <line [attr.x1]="activeSkinTooltipX-4" [attr.y1]="activeSkinTooltipY-8.5" [attr.x2]="activeSkinTooltipX+4" [attr.y2]="activeSkinTooltipY-8.5"
                  stroke="rgba(15, 23, 42, 0.95)" stroke-width="1.5" />
                <text [attr.x]="activeSkinTooltipX" [attr.y]="activeSkinTooltipY-25" fill="#fff" font-size="9.5" font-weight="800" font-family="inherit" text-anchor="middle">
                  {{ activeSkinTooltipPoint.temp }}°C &middot; {{ getRpm(activeSkinTooltipPoint.level) }} RPM
                </text>
                <text [attr.x]="activeSkinTooltipX" [attr.y]="activeSkinTooltipY-13" fill="#34d399" font-size="8.5" font-weight="700" font-family="inherit" text-anchor="middle">
                  Level {{ activeSkinTooltipPoint.level }}
                </text>
              </g>
            </svg>
            <div class="graph-instructions">
              <div class="instruction-line">> DBL-CLICK SPACE TO ADD &bull; DBL-CLICK / RIGHT-CLICK POINT TO REMOVE</div>
              <div class="graph-inline-legend">
                <span class="leg-item"><span class="leg-dash leg-dash--skin"></span> Raw</span>
                <span class="leg-item"><span class="leg-dash leg-dash--avg"></span> Avg</span>
              </div>
            </div>
          </div>
        </div>

      </div><!-- /dual-graph-row -->

      <!-- ── CONFIG & PARAMETER SLIDERS ── -->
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

        <!-- Core Points Editor -->
        <div class="points-editor">
          <div class="editor-header" (click)="corePointsCollapsed = !corePointsCollapsed">
            <h3 class="subsection-title">Core Curve Points ({{ config.points.length }}/10)</h3>
            <span class="collapse-icon">{{ corePointsCollapsed ? '▼ Expand' : '▲ Collapse' }}</span>
          </div>
          <div *ngIf="!corePointsCollapsed" class="editor-body">
            <div class="grid-inputs">
              <div *ngFor="let pt of config.points; let i = index" class="point-row">
                <span class="point-num">#{{ i + 1 }}</span>
                <div class="input-group">
                  <input type="number" min="30" max="100" [(ngModel)]="pt.temp" (ngModelChange)="onCorePointManualChange()" class="point-input" />
                  <span class="unit">°C</span>
                </div>
                <div class="input-group">
                  <input type="number" [min]="config.advanced ? 0 : 8" max="39" [(ngModel)]="pt.level" (ngModelChange)="onCorePointManualChange()" class="point-input" />
                  <span class="unit">Lvl</span>
                </div>
                <span class="rpm-label">{{ getRpm(pt.level) }} RPM</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Skin Points Editor -->
        <div class="points-editor points-editor--skin">
          <div class="editor-header" (click)="skinPointsCollapsed = !skinPointsCollapsed">
            <h3 class="subsection-title skin-title">Skin Curve Points ({{ config.skin_points.length }}/10)</h3>
            <span class="collapse-icon">{{ skinPointsCollapsed ? '▼ Expand' : '▲ Collapse' }}</span>
          </div>
          <div *ngIf="!skinPointsCollapsed" class="editor-body">
            <div class="grid-inputs">
              <div *ngFor="let pt of config.skin_points; let i = index" class="point-row">
                <span class="point-num skin-num">#{{ i + 1 }}</span>
                <div class="input-group">
                  <input type="number" min="35" max="65" [(ngModel)]="pt.temp" (ngModelChange)="onSkinPointManualChange()" class="point-input" />
                  <span class="unit">°C</span>
                </div>
                <div class="input-group">
                  <input type="number" [min]="config.advanced ? 0 : 8" max="39" [(ngModel)]="pt.level" (ngModelChange)="onSkinPointManualChange()" class="point-input" />
                  <span class="unit">Lvl</span>
                </div>
                <span class="rpm-label skin-rpm">{{ getRpm(pt.level) }} RPM</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Decision Logger -->
        <div class="logger-editor">
          <div class="editor-header" (click)="toggleLogger()">
            <h3 class="subsection-title" style="display: flex; align-items: center; gap: 6px;">
              <span>Smart Fan Decision Logs</span>
              <span *ngIf="config.enabled && pollHistory.length > 0" class="live-pulse-dot"></span>
            </h3>
            <span class="collapse-icon">{{ loggerCollapsed ? '▼ Expand' : '▲ Collapse' }}</span>
          </div>

          <div *ngIf="!loggerCollapsed" class="editor-body">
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
                <span class="sum-lbl">Skin Temp</span>
                <span class="sum-val" style="color: #10b981;">{{ currentSkinTemp | number:'1.0-1' }}°C</span>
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
                  {{ (pollHistory.length > 0 && pollHistory[pollHistory.length - 1].isInstant) ? 'Instant Spool' : 'Rolling Avg' }}
                </span>
              </div>
            </div>

            <div class="log-toolbar">
              <span class="toolbar-info">Logs (Last 2 Min)</span>
              <button class="log-action-btn" (click)="onLogButtonClick($event)" title="Click to export logs, double-click to copy">
                <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 4px; display: inline-block; vertical-align: middle;"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                Export Logs <span class="btn-subtext">(Double-click to Copy)</span>
              </button>
            </div>

            <div #logTerminalEl class="log-terminal">
              <div *ngIf="pollHistory.length === 0" class="log-empty">Waiting for telemetry polling data...</div>
              <div *ngFor="let log of pollHistory; let last = last" class="log-line"
                [class.log-line--last]="last"
                [class.log-line--triggered]="log.isTriggered">
                <span class="log-time">[{{ log.timestamp }}]</span>
                <span class="log-stat">Raw: <strong style="color: #ccc;">{{ log.temp }}°C</strong></span>
                <span class="log-separator">|</span>
                <span class="log-stat">Decider:
                  <strong [style.color]="log.isInstant ? '#ef4444' : '#3b82f6'">{{ log.decisionTemp }}°C</strong>
                  <span class="log-mode-pill" [class.log-mode-pill--instant]="log.isInstant">{{ log.isInstant ? 'Instant' : 'Avg' }}</span>
                  <span class="avg-sources-text" *ngIf="!log.isInstant && log.avgSources && log.avgSources.length > 0">({{ log.avgSources.join(', ') }}°C)</span>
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

        <button class="save-apply-btn" (click)="saveAndApply()">Save &amp; Apply Curve</button>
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
    .fancurve-card {
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      background: rgba(255, 255, 255, 0.04);
      backdrop-filter: blur(28px) brightness(1.08) saturate(160%);
      -webkit-backdrop-filter: blur(28px) brightness(1.08) saturate(160%);
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 14px;
      color: #fff;
    }

    /* ── HEADER ── */
    .card-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid rgba(255,255,255,0.06);
      padding-bottom: 8px;
    }
    .header-left {
      display: flex;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .section-title { font-size: 13px; font-weight: 600; color: #fff; letter-spacing: 0.02em; }
    .header-actions { display: flex; align-items: center; gap: 8px; }

    /* ── SVG INLINE LEGEND OVERLAY (INSIDE GRAPH CANVAS) ── */
    .svg-inline-legend {
      pointer-events: none;
      user-select: none;
    }

    /* ── GRAPH COL HEADER (TITLE + PRESET SLOTS) ── */
    .graph-col-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      min-height: 26px;
    }
    .graph-col-left {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .graph-col-title {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.06em;
      color: #60a5fa;
    }
    .graph-col-title--skin {
      color: #34d399;
    }

    /* ── UNIFIED GLASS CONTROL TAGS & CHECKBOXES ── */
    .source-selectors {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .source-label {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      user-select: none;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 6px;
      padding: 4px 9px;
      height: 24px;
      box-sizing: border-box;
      transition: all 150ms cubic-bezier(0.4, 0, 0.2, 1);
      opacity: 0.6;
    }
    .source-label:hover {
      background: rgba(255, 255, 255, 0.07);
      border-color: rgba(255, 255, 255, 0.14);
      opacity: 0.85;
    }
    .source-label--active {
      opacity: 1;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
    }
    .source-label--core.source-label--active {
      border-color: rgba(59, 130, 246, 0.45);
      background: rgba(59, 130, 246, 0.12);
    }
    .source-label--skin.source-label--active {
      border-color: rgba(16, 185, 129, 0.45);
      background: rgba(16, 185, 129, 0.12);
    }
    .source-label--gpu.source-label--active {
      border-color: rgba(118, 185, 0, 0.5);
      background: rgba(118, 185, 0, 0.12);
    }
    .source-label--danger.source-label--active {
      border-color: rgba(239, 68, 68, 0.45);
      background: rgba(239, 68, 68, 0.12);
    }

    /* Native Checkbox */
    .native-checkbox {
      accent-color: #3b82f6;
      width: 13px;
      height: 13px;
      cursor: pointer;
      margin: 0;
    }
    .source-label--skin .native-checkbox {
      accent-color: #10b981;
    }
    .source-label--gpu .native-checkbox {
      accent-color: #76b900;
    }
    .source-label--danger .native-checkbox {
      accent-color: #ef4444;
    }

    /* Custom Checkbox */
    .custom-chk {
      width: 11px;
      height: 11px;
      border-radius: 3px;
      border: 1.5px solid rgba(255, 255, 255, 0.3);
      background: rgba(0, 0, 0, 0.2);
      box-sizing: border-box;
      position: relative;
      transition: all 150ms ease;
      flex-shrink: 0;
    }
    .source-label--core.source-label--active .custom-chk {
      background: #3b82f6;
      border-color: #3b82f6;
      box-shadow: 0 0 6px rgba(59, 130, 246, 0.5);
    }
    .source-label--skin.source-label--active .custom-chk {
      background: #10b981;
      border-color: #10b981;
      box-shadow: 0 0 6px rgba(16, 185, 129, 0.5);
    }
    .source-label--danger.source-label--active .custom-chk--danger {
      background: #ef4444;
      border-color: #ef4444;
      box-shadow: 0 0 6px rgba(239, 68, 68, 0.5);
    }

    /* Inner checkmark dot */
    .source-label--active .custom-chk::after {
      content: '';
      position: absolute;
      top: 2px; left: 2px;
      width: 4px; height: 4px;
      border-radius: 1px;
      background: #fff;
    }

    .source-text { font-size: 10px; font-weight: 600; color: #d1d5db; line-height: 1; }
    .source-or-badge {
      font-size: 8.5px;
      font-weight: 700;
      color: #f59e0b;
      background: rgba(245, 158, 11, 0.12);
      border: 1px solid rgba(245, 158, 11, 0.25);
      border-radius: 4px;
      padding: 2px 7px;
      letter-spacing: 0.04em;
    }
    .source-or-badge.gpu-badge {
      color: #76b900;
      background: rgba(118, 185, 0, 0.12);
      border-color: rgba(118, 185, 0, 0.28);
    }

    .grid-text--peak {
      fill: #38bdf8 !important;
      font-weight: 800 !important;
    }

    .adv-text--danger { color: #f87171 !important; font-weight: 600 !important; }
    .danger-icon { font-size: 11px; margin-left: 2px; display: inline-block; }
    .blink-danger { animation: danger-blink 400ms ease-in-out 3; }
    @keyframes danger-blink {
      0%, 100% { transform: scale(1); opacity: 1; }
      50% { transform: scale(1.2); opacity: 0.3; }
    }

    /* ── UNIFIED GLASS BUTTONS (Concept 3: Tactile Action Buttons) ── */
    .reset-btn {
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 6px; color: #9ca3af;
      font-size: 10px; font-weight: 600;
      padding: 0 10px;
      height: 24px;
      transition: all 150ms ease;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
    }
    .reset-btn:hover { background: rgba(6, 182, 212, 0.12); border-color: rgba(6, 182, 212, 0.4); color: #22d3ee; }

    /* ── PILL TOGGLE ── */
    .pill-toggle {
      position: relative; width: 38px; height: 22px;
      border-radius: 9999px; background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.12); cursor: pointer;
      box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.4);
      transition: background 200ms ease, border-color 200ms ease;
      padding: 0;
      flex-shrink: 0;
    }
    .pill-toggle--on { background: rgba(59, 130, 246, 0.85); border-color: rgba(59, 130, 246, 0.6); box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.3), 0 0 10px rgba(59, 130, 246, 0.35); }
    .pill-thumb {
      position: absolute; top: 2px; left: 2px;
      width: 16px; height: 16px; border-radius: 50%;
      background: #fff; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.5);
      transition: transform 200ms cubic-bezier(0.4, 0, 0.2, 1);
    }
    .pill-toggle--on .pill-thumb { transform: translateX(16px); }

    /* ── DUAL GRAPH ROW ── */
    .dual-graph-row {
      display: flex;
      flex-wrap: wrap;
      gap: 20px;
    }
    .graph-col {
      flex: 1 1 450px;
      min-width: 340px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      transition: opacity 200ms ease;
    }
    .graph-col--inactive {
      opacity: 0.45;
    }
    .graph-col--inactive .graph-container {
      pointer-events: none;
    }

    @media (max-width: 960px) {
      .dual-graph-row {
        flex-direction: column;
      }
      .graph-col {
        flex: 1 1 100%;
        min-width: 100%;
      }
    }
    .graph-col-label {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .graph-col-label--core { color: #60a5fa; }
    .graph-col-label--skin { color: #34d399; }
    .axis-range {
      font-size: 9px;
      font-weight: 500;
      color: #71717a;
      text-transform: none;
      letter-spacing: 0;
    }

    /* ── GRAPH CONTAINER ── */
    .graph-container {
      background: rgba(0, 0, 0, 0.28);
      border: 1px solid rgba(255, 255, 255, 0.07);
      border-radius: 10px;
      padding: 28px 8px 8px 8px;
      position: relative;
      margin-bottom: 0;
    }
    .graph-container--skin {
      border-color: rgba(16, 185, 129, 0.15);
    }
    .graph-instructions {
      position: absolute;
      left: 12px;
      right: 12px;
      top: 6px;
      pointer-events: none;
      font-family: 'JetBrains Mono', -apple-system, BlinkMacSystemFont, monospace;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .instruction-line {
      font-size: 8.5px;
      color: rgba(255, 255, 255, 0.55);
      letter-spacing: 0.02em;
      font-weight: 500;
    }
    .graph-inline-legend {
      display: flex;
      align-items: center;
      gap: 12px;
      background: rgba(15, 23, 42, 0.7);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 4px;
      padding: 3px 10px;
    }
    .leg-item {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11px;
      font-weight: 600;
      color: #cbd5e1;
    }
    .leg-dash {
      width: 12px;
      height: 2.5px;
      border-radius: 1px;
    }
    .leg-dash--raw { background: #ef4444; }
    .leg-dash--skin { background: #10b981; }
    .leg-dash--avg { background: #facc15; }
    .leg-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #fff;
      border: 1.5px solid #3b82f6;
    }
    .leg-dot--skin {
      border-color: #10b981;
    }
    .leg-item--peak {
      color: #38bdf8;
      font-weight: 800;
    }
    .curve-svg { width: 100%; height: auto; display: block; overflow: visible; }
    .grid-text { font-size: 9.5px; fill: #94a3b8; font-weight: 600; font-family: inherit; }
    .text-right { text-anchor: end; }
    .text-center { text-anchor: middle; }
    .point-handle { cursor: grab; }
    .point-handle:active { cursor: grabbing; }
    .skin-handle { cursor: grab; }
    .glow-ring { opacity: 0; transition: opacity 150ms ease; }
    .point-handle:hover .glow-ring { opacity: 1; }
    .live-temp-text { font-size: 11.5px; font-weight: 800; }
    .live-temp-node { filter: drop-shadow(0 0 6px #ef4444); }
    .live-skin-node { filter: drop-shadow(0 0 6px #10b981); }
    .tooltip-box { filter: drop-shadow(0 4px 12px rgba(0, 0, 0, 0.6)); }

    /* ── SAVED CURVES ROW (PRESET & SAVE BUTTONS) ── */
    .saved-curves-row {
      display: flex;
      align-items: center;
      gap: 6px;
      min-height: 26px;
    }
    .saved-lbl {
      font-size: 11px;
      font-weight: 700;
      color: #888;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      flex-shrink: 0;
    }
    .curve-bind-row {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 0 4px 8px;
      flex-wrap: wrap;
    }
    .bind-select-container {
      position: relative;
      min-width: 155px;
    }
    .bind-select-container.is-disabled {
      opacity: 0.45;
      pointer-events: none;
    }
    .custom-select-trigger {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      background: rgba(24, 26, 32, 0.95);
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 7px;
      padding: 5px 10px;
      font-size: 11.5px;
      font-weight: 600;
      color: #e2e8f0;
      cursor: pointer;
      transition: all 150ms ease;
    }
    .custom-select-trigger:hover:not(.disabled) {
      border-color: rgba(59, 130, 246, 0.5);
      background: rgba(30, 34, 42, 0.98);
    }
    .custom-select-trigger.active {
      border-color: #3b82f6;
      box-shadow: 0 0 8px rgba(59, 130, 246, 0.25);
    }
    .custom-select-trigger--skin.active {
      border-color: #10b981;
      box-shadow: 0 0 8px rgba(16, 185, 129, 0.25);
    }
    .custom-select-trigger.disabled {
      cursor: not-allowed;
    }
    .custom-select-arrow {
      width: 13px;
      height: 13px;
      color: #94a3b8;
      transition: transform 150ms ease;
      flex-shrink: 0;
    }
    .custom-select-arrow.open {
      transform: rotate(180deg);
      color: #3b82f6;
    }
    .custom-select-trigger--skin .custom-select-arrow.open {
      color: #10b981;
    }
    .custom-select-dropdown {
      position: absolute;
      top: calc(100% + 4px);
      left: 0;
      min-width: 165px;
      background: rgba(20, 22, 28, 0.98);
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 8px;
      padding: 4px;
      z-index: 200;
      max-height: 200px;
      overflow-y: auto;
      backdrop-filter: blur(16px);
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.05);
      animation: dropdown-fade-in 140ms ease-out;
    }
    @keyframes dropdown-fade-in {
      from { opacity: 0; transform: translateY(-4px); }
      to { opacity: 1; transform: translateY(0); }
    }
    .custom-select-dropdown::-webkit-scrollbar {
      width: 4px;
    }
    .custom-select-dropdown::-webkit-scrollbar-thumb {
      background: rgba(255, 255, 255, 0.15);
      border-radius: 4px;
    }
    .custom-select-option {
      padding: 5px 9px;
      border-radius: 5px;
      color: #94a3b8;
      font-size: 11.5px;
      font-weight: 500;
      cursor: pointer;
      transition: all 120ms ease;
    }
    .custom-select-option:hover {
      background: rgba(59, 130, 246, 0.15);
      color: #ffffff;
    }
    .custom-select-dropdown--skin .custom-select-option:hover {
      background: rgba(16, 185, 129, 0.15);
    }
    .custom-select-option.selected {
      background: #1a2a3a;
      color: #3b82f6;
      font-weight: 600;
      border: 1px solid rgba(59, 130, 246, 0.25);
    }
    .custom-select-dropdown--skin .custom-select-option.selected {
      background: #132a24;
      color: #10b981;
      border-color: rgba(16, 185, 129, 0.25);
    }
    .bind-hint {
      font-size: 11px;
      color: #777;
    }
    .bind-hint--ok {
      color: #93c5fd;
      font-weight: 600;
    }
    .skin-hint--ok {
      color: #6ee7b7;
      font-weight: 600;
    }
    .saved-curves-slots {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      align-items: center;
    }
    .curve-slot {
      display: flex;
      align-items: center;
    }
    .slot-load-btn {
      background: rgba(59, 130, 246, 0.12);
      border: 1px solid rgba(59, 130, 246, 0.35);
      border-radius: 5px 0 0 5px;
      color: #60a5fa;
      font-size: 14px;
      font-weight: 600;
      padding: 3px 10px;
      cursor: pointer;
      transition: all 120ms ease;
      max-width: 120px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .slot-load-btn:hover {
      background: rgba(59, 130, 246, 0.25);
      border-color: rgba(59, 130, 246, 0.6);
      color: #93c5fd;
    }
    .slot-load-btn--skin {
      background: rgba(16, 185, 129, 0.12);
      border-color: rgba(16, 185, 129, 0.35);
      color: #34d399;
    }
    .slot-load-btn--skin:hover {
      background: rgba(16, 185, 129, 0.25);
      border-color: rgba(16, 185, 129, 0.6);
      color: #6ee7b7;
    }
    .slot-del-btn {
      background: rgba(239, 68, 68, 0.1);
      border: 1px solid rgba(239, 68, 68, 0.25);
      border-left: none;
      border-radius: 0 5px 5px 0;
      color: #aaa;
      font-size: 14px;
      font-weight: 700;
      padding: 3px 8px;
      cursor: pointer;
      line-height: 1;
      transition: all 120ms ease;
    }
    .slot-del-btn:hover { color: #ef4444; background: rgba(239, 68, 68, 0.2); border-color: rgba(239,68,68,0.4); }
    .slot-save-wrap { display: flex; align-items: center; gap: 3px; }
    .slot-save-btn {
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 5px;
      color: #d1d5db;
      font-size: 14px;
      font-weight: 600;
      padding: 3px 10px;
      cursor: pointer;
      transition: all 120ms ease;
    }
    .slot-save-btn:hover { background: rgba(59, 130, 246, 0.15); border-color: rgba(59, 130, 246, 0.4); color: #60a5fa; }
    .slot-save-btn--skin:hover { background: rgba(16, 185, 129, 0.15); border-color: rgba(16, 185, 129, 0.4); color: #34d399; }
    .slot-save-btn--confirm { color: #22c55e; border-color: rgba(34, 197, 94, 0.4); }
    .slot-save-btn--confirm:hover { background: rgba(34, 197, 94, 0.2); }
    .slot-name-input {
      background: rgba(0, 0, 0, 0.4);
      border: 1px solid rgba(59, 130, 246, 0.5);
      border-radius: 5px;
      color: #f3f4f6;
      font-size: 13px;
      padding: 3px 8px;
      width: 100px;
      outline: none;
    }
    .slot-name-input--skin { border-color: rgba(16, 185, 129, 0.4); }

    /* ── RESET BTN ── */
    .reset-btn {
      background: rgba(6, 182, 212, 0.1);
      border: 1px solid rgba(6, 182, 212, 0.35);
      border-radius: 6px; color: #06b6d4;
      font-size: 10px; font-weight: 600;
      padding: 4px 10px;
      transition: all 200ms ease;
      cursor: pointer;
    }
    .reset-btn:hover { background: rgba(6, 182, 212, 0.2); border-color: rgba(6, 182, 212, 0.5); color: #22d3ee; }

    /* ── CONTROLS ── */
    .controls-section { display: flex; flex-direction: column; gap: 10px; }
    .row { display: flex; gap: 12px; }
    .control-box {
      flex: 1; background: rgba(255, 255, 255, 0.02);
      border: 1px solid rgba(255, 255, 255, 0.05);
      border-radius: 8px; padding: 8px 10px;
      display: flex; flex-direction: column; gap: 2px;
    }
    .control-label { font-size: 13px; font-weight: 600; color: #eee; }
    .slider-row { display: flex; align-items: center; gap: 8px; }
    .param-slider {
      flex: 1; -webkit-appearance: none; appearance: none;
      height: 3px; border-radius: 9999px; background: rgba(255,255,255,0.08);
      outline: none; cursor: pointer;
    }
    .param-slider::-webkit-slider-thumb {
      -webkit-appearance: none; appearance: none;
      width: 10px; height: 10px; border-radius: 50%;
      background: #3b82f6; cursor: pointer;
    }
    .param-value { font-size: 13px; font-weight: 700; color: #3b82f6; min-width: 24px; }
    .control-desc { font-size: 11px; color: #aaa; }

    /* ── POINTS EDITORS ── */
    .points-editor {
      background: rgba(255, 255, 255, 0.01);
      border: 1px solid rgba(255, 255, 255, 0.04);
      border-radius: 8px; padding: 10px;
      display: flex;
      flex-direction: column;
    }
    .points-editor--skin {
      border-color: rgba(16, 185, 129, 0.1);
    }
    .editor-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      cursor: pointer;
      user-select: none;
    }
    .subsection-title { font-size: 11px; font-weight: 600; color: #ccc; margin: 0; }
    .skin-title { color: #34d399; }
    .collapse-icon { font-size: 10px; color: #777; font-weight: 600; }
    .editor-body { margin-top: 10px; display: flex; flex-direction: column; }
    .grid-inputs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
    .point-row {
      display: flex; align-items: center; gap: 4px;
      background: rgba(0,0,0,0.15); border: 1px solid rgba(255,255,255,0.03);
      padding: 4px 6px; border-radius: 6px;
    }
    .point-num { font-size: 9px; font-weight: 700; color: #444; }
    .skin-num { color: #059669; }
    .input-group {
      display: flex; align-items: center; background: rgba(255,255,255,0.04);
      border: 1px solid rgba(255,255,255,0.07); border-radius: 4px;
      padding: 1px 3px; width: 38px;
    }
    .point-input {
      background: none; border: none; color: #fff; width: 100%;
      font-size: 9px; font-weight: 600; text-align: center; outline: none;
      -moz-appearance: textfield;
    }
    .point-input::-webkit-outer-spin-button,
    .point-input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
    .unit { font-size: 7.5px; color: #555; font-weight: 600; margin-left: 1px; }
    .rpm-label { font-size: 8px; color: #777; font-weight: 500; margin-left: auto; white-space: nowrap; }
    .skin-rpm { color: #059669; }

    /* ── SAVE APPLY ── */
    .save-apply-btn {
      width: 100%; height: 30px;
      background: rgba(59, 130, 246, 0.12);
      border: 1px solid rgba(59, 130, 246, 0.35);
      border-radius: 8px; color: #3b82f6;
      font-size: 11px; font-weight: 600;
      transition: all 200ms ease;
      cursor: pointer;
    }
    .save-apply-btn:hover {
      background: rgba(59, 130, 246, 0.22);
      border-color: rgba(59, 130, 246, 0.5);
      color: #60a5fa;
      box-shadow: 0 4px 16px rgba(59, 130, 246, 0.25);
    }

    /* ── LOGGER BOX ── */
    .logger-editor {
      background: rgba(255, 255, 255, 0.01);
      border: 1px solid rgba(255, 255, 255, 0.04);
      border-radius: 8px; padding: 10px;
      display: flex;
      flex-direction: column;
      margin-top: 8px;
    }
    .live-pulse-dot {
      width: 6px; height: 6px; border-radius: 50%;
      background: #10b981; box-shadow: 0 0 6px #10b981;
      animation: live-pulse-glow 1.5s infinite alternate;
      display: inline-block;
    }
    @keyframes live-pulse-glow { from { opacity: 0.4; } to { opacity: 1; } }
    .log-summary {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 8px;
      background: rgba(0, 0, 0, 0.15);
      border: 1px solid rgba(255, 255, 255, 0.02);
      border-radius: 6px;
      padding: 8px 10px;
      margin-top: 10px;
      margin-bottom: 8px;
    }
    .summary-item { display: flex; flex-direction: column; gap: 2px; }
    .sum-lbl { font-size: 8px; font-weight: 600; color: #555; text-transform: uppercase; letter-spacing: 0.05em; }
    .sum-val { font-size: 10.5px; font-weight: 600; color: #bbb; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sum-val--active { color: #10b981; }
    .log-toolbar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; padding: 0 2px; margin-top: 2px; }
    .toolbar-info { font-size: 8.5px; color: #666; font-weight: 500; }
    .log-action-btn {
      background: rgba(255, 255, 255, 0.03);
      border: 1px solid rgba(255, 255, 255, 0.08);
      color: #ccc; font-size: 8.5px; font-weight: 600;
      padding: 4px 10px; border-radius: 4px; cursor: pointer;
      display: flex; align-items: center; transition: all 150ms ease; user-select: none;
    }
    .log-action-btn:hover { background: rgba(255, 255, 255, 0.08); border-color: rgba(255, 255, 255, 0.15); color: #fff; }
    .log-action-btn:active { transform: scale(0.97); }
    .btn-subtext { color: #888; font-weight: 400; margin-left: 4px; font-size: 7.5px; }
    .log-terminal {
      background: rgba(0, 0, 0, 0.4);
      border: 1px solid rgba(255, 255, 255, 0.03);
      border-radius: 6px; padding: 8px; max-height: 150px;
      overflow-y: auto; font-family: 'JetBrains Mono', 'Courier New', monospace;
      display: flex; flex-direction: column; gap: 4px;
    }
    .log-terminal::-webkit-scrollbar { width: 4px; }
    .log-terminal::-webkit-scrollbar-track { background: transparent; }
    .log-terminal::-webkit-scrollbar-thumb { background: #2a2a2a; border-radius: 9999px; }
    .log-empty { font-size: 9px; color: #555; text-align: center; padding: 10px 0; }
    .log-line {
      font-size: 9px; color: #888; display: flex; align-items: center; gap: 6px;
      line-height: 1.4; border-bottom: 1px solid rgba(255, 255, 255, 0.01);
      padding-bottom: 2px; border-left: 2px solid transparent; padding-left: 2px;
    }
    .log-line--triggered { background: rgba(245, 158, 11, 0.05); border-left: 2px solid #f59e0b; padding-left: 4px; }
    .log-line--last { border-bottom: none; padding-bottom: 0; }
    .log-time { color: #555; }
    .log-stat { display: flex; align-items: center; gap: 3px; }
    .log-separator { color: #333; font-weight: 300; }
    .log-mode-pill {
      font-size: 7.5px; font-weight: 700; padding: 0.5px 3px; border-radius: 3px;
      background: rgba(59, 130, 246, 0.1); border: 1px solid rgba(59, 130, 246, 0.15);
      color: #3b82f6; text-transform: uppercase; letter-spacing: 0.02em;
    }
    .log-mode-pill--instant { background: rgba(239, 68, 68, 0.1); border-color: rgba(239, 68, 68, 0.15); color: #ef4444; }
    .avg-sources-text { font-size: 7.5px; color: #555; }
    .level-lbl { font-size: 8px; color: #666; font-weight: 500; }
    .trigger-badge {
      font-size: 7px; font-weight: 700; color: #f59e0b;
      background: rgba(245, 158, 11, 0.15); border: 1px solid rgba(245, 158, 11, 0.3);
      border-radius: 3px; padding: 0.5px 3px; margin-left: auto;
      text-transform: uppercase; letter-spacing: 0.02em;
    }

    /* ── WARNING OVERLAY ── */
    .warning-overlay {
      position: fixed; top: 0; left: 0; right: 0; bottom: 0;
      background: rgba(0, 0, 0, 0.6); backdrop-filter: blur(8px);
      display: flex; align-items: center; justify-content: center;
      z-index: 9999; animation: fadeIn 200ms ease-out;
    }
    @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
    .warning-modal {
      background: #17171a; border: 1px solid rgba(239, 68, 68, 0.25);
      border-radius: 16px; padding: 30px; width: 320px;
      display: flex; flex-direction: column; align-items: center; text-align: center;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.6), 0 0 30px rgba(239, 68, 68, 0.1);
      animation: scaleIn 250ms cubic-bezier(0.34, 1.56, 0.64, 1);
    }
    @keyframes scaleIn { from { transform: scale(0.9); opacity: 0; } to { transform: scale(1); opacity: 1; } }
    .warning-icon-large {
      font-size: 56px; margin-bottom: 16px; display: inline-block;
      filter: drop-shadow(0 0 10px rgba(239, 68, 68, 0.5));
      animation: modal-danger-blink 500ms ease-in-out 3;
    }
    @keyframes modal-danger-blink {
      0%, 100% { transform: scale(1); opacity: 1; filter: drop-shadow(0 0 10px rgba(239, 68, 68, 0.6)); }
      50% { transform: scale(1.15); opacity: 0.2; filter: drop-shadow(0 0 2px rgba(239, 68, 68, 0.1)); }
    }
    .warning-modal-title { font-size: 16px; font-weight: 700; color: #ef4444; margin-bottom: 8px; letter-spacing: 0.02em; }
    .warning-modal-text { font-size: 12.5px; color: #ccc; line-height: 1.5; margin-bottom: 20px; }
    .warning-modal-btn {
      background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.4);
      color: #ef4444; border-radius: 8px; padding: 8px 24px;
      font-size: 12px; font-weight: 600; cursor: pointer; transition: all 150ms ease;
    }
    .warning-modal-btn:hover:not(:disabled) { background: rgba(239, 68, 68, 0.25); border-color: rgba(239, 68, 68, 0.6); box-shadow: 0 0 12px rgba(239, 68, 68, 0.2); }
    .warning-modal-btn:disabled {
      opacity: 0.45; cursor: not-allowed;
      background: rgba(255, 255, 255, 0.08) !important;
      border-color: rgba(255, 255, 255, 0.08) !important;
      color: #64748b !important; box-shadow: none !important;
    }
  `]
})
export class FanCurvePanelComponent implements OnInit, OnDestroy, DoCheck {
  fanCurveService = inject(FanCurveService);
  private ryzenService = inject(RyzenService);

  @ViewChild('coreSvgEl', { static: false }) coreSvgEl!: ElementRef<SVGElement>;
  @ViewChild('skinSvgEl', { static: false }) skinSvgEl!: ElementRef<SVGElement>;
  @ViewChild('logTerminalEl', { static: false }) logTerminalEl!: ElementRef<HTMLDivElement>;

  config = {
    ...this.fanCurveService.config,
    points: this.fanCurveService.config.points.map(p => ({ ...p })),
    skin_points: this.fanCurveService.config.skin_points.map(p => ({ ...p }))
  };

  // Drag state — tracks which graph + which point index is active
  activeDragGraph: 'core' | 'skin' | null = null;
  activeDragIndex: number | null = null;
  hoveredCoreIndex: number | null = null;
  hoveredSkinIndex: number | null = null;

  // Live temps
  currentTemp = 0;
  currentSkinTemp = 0;
  decisionTemp = 0;

  // UI collapse state
  corePointsCollapsed = true;
  skinPointsCollapsed = true;
  loggerCollapsed = true;
  shouldBlinkDanger = false;
  showAdvancedWarning = false;
  countdown = 3;
  timer: any = null;

  // Saved curves UI state
  showCoreSaveInput = false;
  showSkinSaveInput = false;
  newCurveNameCore = '';
  newCurveNameSkin = '';
  activeCoreSlotName = '';
  activeSkinSlotName = '';
  coreBoundProfile = '';
  skinBoundProfile = '';
  coreDropdownOpen = false;
  skinDropdownOpen = false;
  profileOptions: { name: string; label: string }[] = [...DEFAULT_PROFILES.map((p: any) => ({ name: p.name, label: p.label }))];
  private profileFanBindings: Record<string, { coreCurve?: string; skinCurve?: string }> = {};
  private actionOverlay = inject(ActionOverlayService);

  @Output() showToast = new EventEmitter<{ message: string; type: 'success' | 'error' | 'info' }>();
  @Output() unsavedChanges = new EventEmitter<boolean>();
  private lastDirtyState = false;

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

  // ── Dirty Check ──

  hasUnsavedChanges(): boolean {
    const saved = this.fanCurveService.config;
    const current = this.config;
    if (saved.enabled !== current.enabled) return true;
    if (saved.advanced !== current.advanced) return true;
    if (saved.use_core_curve !== current.use_core_curve) return true;
    if (saved.use_skin_curve !== current.use_skin_curve) return true;
    if (saved.use_gpu_temp !== current.use_gpu_temp) return true;
    if (saved.instant_spool_temp !== current.instant_spool_temp) return true;
    if (saved.average_poll_size !== current.average_poll_size) return true;
    if (saved.cooldown_secs !== current.cooldown_secs) return true;
    if (saved.points.length !== current.points.length) return true;
    for (let i = 0; i < saved.points.length; i++) {
      if (saved.points[i].temp !== current.points[i].temp) return true;
      if (saved.points[i].level !== current.points[i].level) return true;
    }
    if (saved.skin_points.length !== current.skin_points.length) return true;
    for (let i = 0; i < saved.skin_points.length; i++) {
      if (saved.skin_points[i].temp !== current.skin_points[i].temp) return true;
      if (saved.skin_points[i].level !== current.skin_points[i].level) return true;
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
      points: this.fanCurveService.config.points.map(p => ({ ...p })),
      skin_points: this.fanCurveService.config.skin_points.map(p => ({ ...p }))
    };
    this.showToast.emit({ message: 'Unsaved fan curve changes discarded!', type: 'info' });
  }

  // ── Lifecycle ──

  ngOnInit() {
    this.config = {
      ...this.fanCurveService.config,
      points: this.fanCurveService.config.points.map(p => ({ ...p })),
      skin_points: this.fanCurveService.config.skin_points.map(p => ({ ...p }))
    };
    this.updateLiveTemp();
    this.pollInterval = setInterval(() => this.updateLiveTemp(), 2000);
    this.loadProfileBindOptions();
  }

  ngOnDestroy() {
    if (this.pollInterval) clearInterval(this.pollInterval);
    if (this.timer) clearInterval(this.timer);
    this.unsavedChanges.emit(false);
  }

  // ── Live Temp Update ──

  updateLiveTemp() {
    const limits = this.ryzenService.latestLimits;
    if (limits && limits.tctl_value !== undefined) {
      this.currentTemp = Math.round(limits.tctl_value);
      this.currentSkinTemp = limits.apu_skin_value !== undefined ? Math.round(limits.apu_skin_value * 10) / 10 : 0;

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
      const timestamp = now.toTimeString().split(' ')[0];

      const lastEntry = this.pollHistory[this.pollHistory.length - 1];
      if (lastEntry && lastEntry.timestamp === timestamp) return;

      const isTriggered = lastEntry
        ? (lastEntry.targetLevel !== targetLevel || lastEntry.isSmartActive !== isSmartActive)
        : false;

      let shiftType: 'up' | 'down' | null = null;
      if (lastEntry && lastEntry.isSmartActive && isSmartActive) {
        if (targetLevel > lastEntry.targetLevel) shiftType = 'up';
        else if (targetLevel < lastEntry.targetLevel) shiftType = 'down';
      }

      const sampleSize = Math.max(1, this.config.average_poll_size || 3);
      const avgSources = this.pollHistory.slice(-(sampleSize - 1)).map(h => h.temp);
      avgSources.push(this.currentTemp);

      const timeMs = Date.now();
      this.pollHistory.push({ timeMs, timestamp, temp: this.currentTemp, decisionTemp: Number(this.decisionTemp.toFixed(1)), isInstant, targetLevel, targetRpm, isSmartActive, avgSources, isTriggered, shiftType });

      const cutoff = Date.now() - 120000;
      this.pollHistory = this.pollHistory.filter(h => h.timeMs >= cutoff);

      if (!this.loggerCollapsed) setTimeout(() => this.scrollToBottom());
    }
  }

  // ── Grid Lines ──

  get xGridLines() {
    return ['30', '40', '50', '60', '70', '80', '90', '100'].map(l => ({ label: l, x: this.getSvgX(Number(l)) }));
  }

  get skinXGridLines() {
    return ['35', '40', '45', '50', '55', '60', '65'].map(l => ({ label: l, x: this.getSkinSvgX(Number(l)) }));
  }

  get yGridLines() {
    if (this.config.advanced) {
      return [
        { label: '0', y: this.getSvgYFromRpm(0) },
        { label: '1000', y: this.getSvgYFromRpm(1000) },
        { label: '2000', y: this.getSvgYFromRpm(2000) },
        { label: '3000', y: this.getSvgYFromRpm(3000) },
        { label: '4000', y: this.getSvgYFromRpm(4000) },
        { label: '5000', y: this.getSvgYFromRpm(5000) },
        { label: '5700', y: this.getSvgYFromRpm(5700) }
      ];
    } else {
      return [
        { label: '1000', y: this.getSvgYFromRpm(1000) },
        { label: '2000', y: this.getSvgYFromRpm(2000) },
        { label: '3000', y: this.getSvgYFromRpm(3000) },
        { label: '4000', y: this.getSvgYFromRpm(4000) },
        { label: '5000', y: this.getSvgYFromRpm(5000) },
        { label: '5700', y: this.getSvgYFromRpm(5700) }
      ];
    }
  }

  // ── Source & Advanced Checkbox Toggles ──

  toggleAdvancedCheck(event?: MouseEvent) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    this.config.advanced = !this.config.advanced;
    this.onAdvancedChange();
  }

  toggleCoreCheck(event?: MouseEvent) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    // Guard: if currently true, only allow unchecking if skin curve is currently active
    if (this.config.use_core_curve) {
      if (!this.config.use_skin_curve) return; // Cannot turn off if it's the only active curve
      this.config.use_core_curve = false;
    } else {
      this.config.use_core_curve = true;
    }
    this.onSourceChange();
  }

  toggleSkinCheck(event?: MouseEvent) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    // Guard: if currently true, only allow unchecking if core curve is currently active
    if (this.config.use_skin_curve) {
      if (!this.config.use_core_curve) return; // Cannot turn off if it's the only active curve
      this.config.use_skin_curve = false;
    } else {
      this.config.use_skin_curve = true;
    }
    this.onSourceChange();
  }

  onSourceChange() {
    // Guard: prevent both being unchecked simultaneously
    if (!this.config.use_core_curve && !this.config.use_skin_curve) {
      this.config.use_core_curve = true;
    }
  }

  // ── Core Curve SVG Coordinate Converters ──

  getSvgX(temp: number): number {
    const pct = (temp - 30) / 70;
    return 40 + pct * 440;
  }

  getSvgY(level: number): number {
    return this.getSvgYFromRpm(this.getRpm(level));
  }

  getSvgYFromRpm(rpm: number): number {
    const minRpm = this.config.advanced ? 0 : 800;
    const maxRpm = 5700;
    const pct = (rpm - minRpm) / (maxRpm - minRpm);
    return 200 - pct * 185;
  }

  getTempFromX(x: number): number {
    const pct = (x - 40) / 440;
    return Math.round(Math.max(30, Math.min(100, 30 + pct * 70)));
  }

  // ── Skin Curve SVG Coordinate Converters (35–65°C) ──

  getSkinSvgX(temp: number): number {
    const pct = (temp - 35) / 30;
    return 40 + pct * 440;
  }

  getSkinTempFromX(x: number): number {
    const pct = (x - 40) / 440;
    return Math.round(Math.max(35, Math.min(65, 35 + pct * 30)));
  }

  // ── Shared Level/RPM Converters ──

  getLevelFromRpm(rpm: number): number {
    const startLvl = this.config.advanced ? 0 : 8;
    let closest = startLvl;
    let minDiff = Infinity;
    for (let l = startLvl; l <= 39; l++) {
      if (this.config.advanced && l > 0 && l < 8) continue;
      const diff = Math.abs(this.getRpm(l) - rpm);
      if (diff < minDiff) { minDiff = diff; closest = l; }
    }
    return closest;
  }

  getLevelFromY(y: number): number {
    const minRpm = this.config.advanced ? 0 : 800;
    const maxRpm = 5700;
    const pct = 1 - (y - 15) / 185;
    return this.getLevelFromRpm(minRpm + pct * (maxRpm - minRpm));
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

  // ── Core Curve Paths ──

  get coreLinePath(): string {
    const pts = this.config.points;
    if (pts.length === 0) return '';
    const sorted = [...pts].sort((a, b) => a.temp - b.temp);
    let path = `M ${this.getSvgX(sorted[0].temp)} ${this.getSvgY(sorted[0].level)}`;
    for (let i = 0; i < sorted.length - 1; i++) {
      const nx = this.getSvgX(sorted[i + 1].temp);
      const ny = this.getSvgY(sorted[i + 1].level);
      path += ` L ${nx} ${this.getSvgY(sorted[i].level)} L ${nx} ${ny}`;
    }
    return path;
  }

  get coreAreaPath(): string {
    const pts = this.config.points;
    if (pts.length === 0) return '';
    const sorted = [...pts].sort((a, b) => a.temp - b.temp);
    const startX = this.getSvgX(sorted[0].temp);
    const endX = this.getSvgX(sorted[sorted.length - 1].temp);
    let lineParts = '';
    for (let i = 0; i < sorted.length - 1; i++) {
      const nx = this.getSvgX(sorted[i + 1].temp);
      const ny = this.getSvgY(sorted[i + 1].level);
      lineParts += ` L ${nx} ${this.getSvgY(sorted[i].level)} L ${nx} ${ny}`;
    }
    return `M ${startX} 200 L ${startX} ${this.getSvgY(sorted[0].level)}${lineParts} L ${endX} 200 Z`;
  }

  // ── Skin Curve Paths ──

  get skinLinePath(): string {
    const pts = this.config.skin_points;
    if (pts.length === 0) return '';
    const sorted = [...pts].sort((a, b) => a.temp - b.temp);
    let path = `M ${this.getSkinSvgX(sorted[0].temp)} ${this.getSvgY(sorted[0].level)}`;
    for (let i = 0; i < sorted.length - 1; i++) {
      const nx = this.getSkinSvgX(sorted[i + 1].temp);
      const ny = this.getSvgY(sorted[i + 1].level);
      path += ` L ${nx} ${this.getSvgY(sorted[i].level)} L ${nx} ${ny}`;
    }
    return path;
  }

  get skinAreaPath(): string {
    const pts = this.config.skin_points;
    if (pts.length === 0) return '';
    const sorted = [...pts].sort((a, b) => a.temp - b.temp);
    const startX = this.getSkinSvgX(sorted[0].temp);
    const endX = this.getSkinSvgX(sorted[sorted.length - 1].temp);
    let lineParts = '';
    for (let i = 0; i < sorted.length - 1; i++) {
      const nx = this.getSkinSvgX(sorted[i + 1].temp);
      const ny = this.getSvgY(sorted[i + 1].level);
      lineParts += ` L ${nx} ${this.getSvgY(sorted[i].level)} L ${nx} ${ny}`;
    }
    return `M ${startX} 200 L ${startX} ${this.getSvgY(sorted[0].level)}${lineParts} L ${endX} 200 Z`;
  }

  // ── Live Indicator Positions ──

  get coreTempX(): number { return this.getSvgX(this.currentTemp); }

  get coreTempY(): number {
    const sorted = [...this.config.points].sort((a, b) => a.temp - b.temp);
    if (sorted.length === 0) return 200;
    if (this.currentTemp < sorted[0].temp) return this.getSvgY(sorted[0].level);
    let lvl = sorted[0].level;
    for (const pt of sorted) { if (this.currentTemp >= pt.temp) lvl = pt.level; else break; }
    return this.getSvgY(lvl);
  }

  get avgX(): number { return this.getSvgX(this.decisionTemp); }

  get avgY(): number {
    const sorted = [...this.config.points].sort((a, b) => a.temp - b.temp);
    if (sorted.length === 0) return 200;
    if (this.decisionTemp < sorted[0].temp) return this.getSvgY(sorted[0].level);
    let lvl = sorted[0].level;
    for (const pt of sorted) { if (this.decisionTemp >= pt.temp) lvl = pt.level; else break; }
    return this.getSvgY(lvl);
  }

  get skinLiveX(): number {
    return this.getSkinSvgX(Math.max(35, Math.min(65, this.currentSkinTemp)));
  }

  get skinLiveY(): number {
    const sorted = [...this.config.skin_points].sort((a, b) => a.temp - b.temp);
    if (sorted.length === 0) return 200;
    if (this.currentSkinTemp < sorted[0].temp) return this.getSvgY(sorted[0].level);
    let lvl = sorted[0].level;
    for (const pt of sorted) { if (this.currentSkinTemp >= pt.temp) lvl = pt.level; else break; }
    return this.getSvgY(lvl);
  }

  // ── Live Fan Level ──

  get activeFanLevel(): number { return this.ryzenService.latestLimits?.smart_fan_active_level ?? 0; }
  get activeFanRpm(): number { return this.getRpm(this.activeFanLevel); }

  // ── Core Tooltip ──

  get activeCoreTooltipIndex(): number | null {
    return this.activeDragGraph === 'core' ? this.activeDragIndex : this.hoveredCoreIndex;
  }
  get activeCoreTooltipPoint(): FanCurvePoint | null {
    const idx = this.activeCoreTooltipIndex;
    return idx !== null ? (this.config.points[idx] ?? null) : null;
  }
  get activeCoreTooltipX(): number {
    const pt = this.activeCoreTooltipPoint;
    return pt ? this.getSvgX(pt.temp) : 0;
  }
  get activeCoreTooltipY(): number {
    const pt = this.activeCoreTooltipPoint;
    return pt ? this.getSvgY(pt.level) : 0;
  }

  // ── Skin Tooltip ──

  get activeSkinTooltipIndex(): number | null {
    return this.activeDragGraph === 'skin' ? this.activeDragIndex : this.hoveredSkinIndex;
  }
  get activeSkinTooltipPoint(): FanCurvePoint | null {
    const idx = this.activeSkinTooltipIndex;
    return idx !== null ? (this.config.skin_points[idx] ?? null) : null;
  }
  get activeSkinTooltipX(): number {
    const pt = this.activeSkinTooltipPoint;
    return pt ? this.getSkinSvgX(pt.temp) : 0;
  }
  get activeSkinTooltipY(): number {
    const pt = this.activeSkinTooltipPoint;
    return pt ? this.getSvgY(pt.level) : 0;
  }

  // ── Advanced Mode ──

  onAdvancedChange() {
    if (this.config.advanced) {
      this.showAdvancedWarning = true;
      this.shouldBlinkDanger = true;
      setTimeout(() => { this.shouldBlinkDanger = false; }, 1200);
      this.countdown = 3;
      if (this.timer) clearInterval(this.timer);
      this.timer = setInterval(() => {
        if (this.countdown > 0) { this.countdown--; } else { clearInterval(this.timer); this.timer = null; }
      }, 1000);
    } else {
      let modified = false;
      for (const pt of this.config.points) { if (pt.level < 8) { pt.level = 8; modified = true; } }
      for (const pt of this.config.skin_points) { if (pt.level < 8) { pt.level = 8; modified = true; } }
      if (modified) { this.onCorePointManualChange(); this.onSkinPointManualChange(); }
    }
  }

  acceptAdvanced() { this.config.advanced = true; this.showAdvancedWarning = false; }
  cancelAdvanced() {
    this.config.advanced = false;
    this.showAdvancedWarning = false;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  // ── Core Graph Drag ──

  startCoreDrag(event: MouseEvent, index: number) {
    event.preventDefault();
    this.activeDragGraph = 'core';
    this.activeDragIndex = index;
  }

  onCoreDrag(event: MouseEvent) {
    if (this.activeDragGraph !== 'core' || this.activeDragIndex === null) return;
    const rect = this.coreSvgEl.nativeElement.getBoundingClientRect();
    const svgX = ((event.clientX - rect.left) / rect.width) * 500;
    const svgY = ((event.clientY - rect.top) / rect.height) * 230;
    const newTemp = this.getTempFromX(svgX);
    const newLevel = this.getLevelFromY(svgY);
    const pts = this.config.points;
    const idx = this.activeDragIndex;
    const minT = idx > 0 ? pts[idx - 1].temp + 1 : 30;
    const maxT = idx < pts.length - 1 ? pts[idx + 1].temp - 1 : 100;
    const minLvl = this.config.advanced ? 0 : 8;
    pts[idx].temp = Math.max(minT, Math.min(maxT, newTemp));
    pts[idx].level = Math.max(minLvl, Math.min(39, newLevel));
  }

  onCorePointDoubleClick(event: MouseEvent, index: number) {
    event.stopPropagation();
    event.preventDefault();
    this.removeCorePoint(index);
  }
  onCorePointRightClick(event: MouseEvent, index: number) {
    event.stopPropagation();
    event.preventDefault();
    this.removeCorePoint(index);
  }
  removeCorePoint(index: number) {
    if (this.config.points.length <= 3) return;
    this.config.points.splice(index, 1);
    this.onCorePointManualChange();
  }
  onCorePointManualChange() { this.config.points.sort((a, b) => a.temp - b.temp); }

  onCoreSvgDoubleClick(event: MouseEvent) {
    if (this.config.points.length >= 10) return;
    const rect = this.coreSvgEl.nativeElement.getBoundingClientRect();
    const svgX = ((event.clientX - rect.left) / rect.width) * 500;
    const svgY = ((event.clientY - rect.top) / rect.height) * 230;
    const newTemp = this.getTempFromX(svgX);
    const newLevel = this.getLevelFromY(svgY);
    if (this.config.points.some(pt => pt.temp === newTemp)) return;
    this.config.points.push({ temp: newTemp, level: newLevel });
    this.onCorePointManualChange();
  }

  // ── Skin Graph Drag ──

  startSkinDrag(event: MouseEvent, index: number) {
    event.preventDefault();
    this.activeDragGraph = 'skin';
    this.activeDragIndex = index;
  }

  onSkinDrag(event: MouseEvent) {
    if (this.activeDragGraph !== 'skin' || this.activeDragIndex === null) return;
    const rect = this.skinSvgEl.nativeElement.getBoundingClientRect();
    const svgX = ((event.clientX - rect.left) / rect.width) * 500;
    const svgY = ((event.clientY - rect.top) / rect.height) * 230;
    const newTemp = this.getSkinTempFromX(svgX);
    const newLevel = this.getLevelFromY(svgY);
    const pts = this.config.skin_points;
    const idx = this.activeDragIndex;
    const minT = idx > 0 ? pts[idx - 1].temp + 1 : 35;
    const maxT = idx < pts.length - 1 ? pts[idx + 1].temp - 1 : 65;
    const minLvl = this.config.advanced ? 0 : 8;
    pts[idx].temp = Math.max(minT, Math.min(maxT, newTemp));
    pts[idx].level = Math.max(minLvl, Math.min(39, newLevel));
  }

  onSkinPointDoubleClick(event: MouseEvent, index: number) {
    event.stopPropagation();
    event.preventDefault();
    this.removeSkinPoint(index);
  }
  onSkinPointRightClick(event: MouseEvent, index: number) {
    event.stopPropagation();
    event.preventDefault();
    this.removeSkinPoint(index);
  }
  removeSkinPoint(index: number) {
    if (this.config.skin_points.length <= 3) return;
    this.config.skin_points.splice(index, 1);
    this.onSkinPointManualChange();
  }
  onSkinPointManualChange() { this.config.skin_points.sort((a, b) => a.temp - b.temp); }

  onSkinSvgDoubleClick(event: MouseEvent) {
    if (this.config.skin_points.length >= 10) return;
    const rect = this.skinSvgEl.nativeElement.getBoundingClientRect();
    const svgX = ((event.clientX - rect.left) / rect.width) * 500;
    const svgY = ((event.clientY - rect.top) / rect.height) * 230;
    const newTemp = this.getSkinTempFromX(svgX);
    const newLevel = this.getLevelFromY(svgY);
    if (this.config.skin_points.some(pt => pt.temp === newTemp)) return;
    this.config.skin_points.push({ temp: newTemp, level: newLevel });
    this.onSkinPointManualChange();
  }

  // ── Shared End Drag ──

  endDrag() {
    this.activeDragGraph = null;
    this.activeDragIndex = null;
  }

  // ── Reset ──

  resetToDefault() {
    this.config = {
      ...this.config,
      points: this.fanCurveService.getDefaultPoints(),
      skin_points: this.fanCurveService.getDefaultSkinPoints(),
      instant_spool_temp: 85,
      average_poll_size: 3,
      cooldown_secs: 10,
      advanced: false
    };
  }

  toggleSmartAuto() { this.config.enabled = !this.config.enabled; }

  // ── Saved Curves ──

  async saveCoreCurve() {
    const name = this.newCurveNameCore.trim();
    if (!name) return;
    try {
      await this.fanCurveService.saveCoreCurveSlot(name, this.config.points);
      this.activeCoreSlotName = name;
      this.refreshBoundProfileSelectors();
      this.showToast.emit({ message: `Core curve '${name}' saved!`, type: 'success' });
    } catch { this.showToast.emit({ message: 'Failed to save core curve.', type: 'error' }); }
    this.newCurveNameCore = '';
    this.showCoreSaveInput = false;
  }

  loadCoreCurve(slot: SavedCurveSlot) {
    this.config.points = slot.points.map(p => ({ ...p }));
    this.activeCoreSlotName = slot.name;
    this.refreshBoundProfileSelectors();
    this.onCorePointManualChange();
    this.showToast.emit({ message: `Core curve '${slot.name}' loaded!`, type: 'info' });
  }

  async deleteCoreCurve(name: string) {
    try {
      await this.fanCurveService.deleteCurveSlot('core', name);
      await this.unbindDeletedCurve('core', name);
      if (this.activeCoreSlotName === name) this.activeCoreSlotName = '';
      this.refreshBoundProfileSelectors();
      this.showToast.emit({ message: `Core curve '${name}' deleted.`, type: 'info' });
    } catch { this.showToast.emit({ message: 'Failed to delete core curve.', type: 'error' }); }
  }

  async saveSkinCurve() {
    const name = this.newCurveNameSkin.trim();
    if (!name) return;
    try {
      await this.fanCurveService.saveSkinCurveSlot(name, this.config.skin_points);
      this.activeSkinSlotName = name;
      this.refreshBoundProfileSelectors();
      this.showToast.emit({ message: `Skin curve '${name}' saved!`, type: 'success' });
    } catch { this.showToast.emit({ message: 'Failed to save skin curve.', type: 'error' }); }
    this.newCurveNameSkin = '';
    this.showSkinSaveInput = false;
  }

  loadSkinCurve(slot: SavedCurveSlot) {
    this.config.skin_points = slot.points.map(p => ({ ...p }));
    this.activeSkinSlotName = slot.name;
    this.refreshBoundProfileSelectors();
    this.onSkinPointManualChange();
    this.showToast.emit({ message: `Skin curve '${slot.name}' loaded!`, type: 'info' });
  }

  async deleteSkinCurve(name: string) {
    try {
      await this.fanCurveService.deleteCurveSlot('skin', name);
      await this.unbindDeletedCurve('skin', name);
      if (this.activeSkinSlotName === name) this.activeSkinSlotName = '';
      this.refreshBoundProfileSelectors();
      this.showToast.emit({ message: `Skin curve '${name}' deleted.`, type: 'info' });
    } catch { this.showToast.emit({ message: 'Failed to delete skin curve.', type: 'error' }); }
  }

  async loadProfileBindOptions() {
    const options = [...DEFAULT_PROFILES.map((p: any) => ({ name: p.name, label: p.label }))];
    try {
      const raw = await invoke<string>('load_custom_presets');
      const custom = JSON.parse(raw || '[]');
      if (Array.isArray(custom)) {
        for (const p of custom) {
          if (p?.name) options.push({ name: p.name, label: p.label || p.name });
        }
      }
      const config = await invoke<any>('get_app_config');
      this.profileFanBindings = config?.profileFanBindings || {};
    } catch (e) {
      console.error('Failed to load profile bind options', e);
    }
    this.profileOptions = options;
    this.refreshBoundProfileSelectors();
  }

  refreshBoundProfileSelectors() {
    this.coreBoundProfile = '';
    this.skinBoundProfile = '';
    for (const [name, binding] of Object.entries(this.profileFanBindings || {})) {
      if (this.activeCoreSlotName && binding?.coreCurve === this.activeCoreSlotName) {
        this.coreBoundProfile = name;
      }
      if (this.activeSkinSlotName && binding?.skinCurve === this.activeSkinSlotName) {
        this.skinBoundProfile = name;
      }
    }
  }

  async persistBindings() {
    const currentConfig = await invoke<any>('get_app_config');
    await invoke('save_app_config', {
      config: {
        ...currentConfig,
        profileFanBindings: this.profileFanBindings
      }
    });
  }

  getProfileLabel(profileName: string): string {
    if (!profileName) return 'None';
    const found = this.profileOptions.find(p => p.name === profileName);
    return found ? found.label : profileName;
  }

  toggleCoreDropdown(event?: Event) {
    if (event) event.stopPropagation();
    if (!this.activeCoreSlotName) return;
    this.coreDropdownOpen = !this.coreDropdownOpen;
    this.skinDropdownOpen = false;
  }

  toggleSkinDropdown(event?: Event) {
    if (event) event.stopPropagation();
    if (!this.activeSkinSlotName) return;
    this.skinDropdownOpen = !this.skinDropdownOpen;
    this.coreDropdownOpen = false;
  }

  selectCoreBound(profileName: string) {
    this.coreDropdownOpen = false;
    this.bindCoreToProfile(profileName);
  }

  selectSkinBound(profileName: string) {
    this.skinDropdownOpen = false;
    this.bindSkinToProfile(profileName);
  }

  @HostListener('document:click')
  closeDropdowns() {
    this.coreDropdownOpen = false;
    this.skinDropdownOpen = false;
  }

  async bindCoreToProfile(profileName: string) {
    if (!this.activeCoreSlotName) return;
    const previous = this.coreBoundProfile;
    this.coreBoundProfile = profileName;
    if (profileName) {
      this.profileFanBindings[profileName] = {
        ...(this.profileFanBindings[profileName] || {}),
        coreCurve: this.activeCoreSlotName
      };
    } else if (previous) {
      this.profileFanBindings[previous] = { ...this.profileFanBindings[previous], coreCurve: '' };
    }
    this.actionOverlay.show(profileName ? `Binding '${this.activeCoreSlotName}' to ${this.getProfileLabel(profileName)}...` : `Unbinding '${this.activeCoreSlotName}'...`);
    try {
      await this.persistBindings();
      this.showToast.emit({
        message: profileName
          ? `Core graph '${this.activeCoreSlotName}' bound to ${this.profileOptions.find(p => p.name === profileName)?.label || profileName}`
          : `Core graph '${this.activeCoreSlotName}' unbound`,
        type: 'success'
      });
    } catch {
      this.showToast.emit({ message: 'Failed to save profile graph binding.', type: 'error' });
    } finally {
      await this.actionOverlay.hide(200);
    }
  }

  async bindSkinToProfile(profileName: string) {
    if (!this.activeSkinSlotName) return;
    const previous = this.skinBoundProfile;
    this.skinBoundProfile = profileName;
    if (profileName) {
      this.profileFanBindings[profileName] = {
        ...(this.profileFanBindings[profileName] || {}),
        skinCurve: this.activeSkinSlotName
      };
    } else if (previous) {
      this.profileFanBindings[previous] = { ...this.profileFanBindings[previous], skinCurve: '' };
    }
    this.actionOverlay.show(profileName ? `Binding '${this.activeSkinSlotName}' to ${this.getProfileLabel(profileName)}...` : `Unbinding '${this.activeSkinSlotName}'...`);
    try {
      await this.persistBindings();
      this.showToast.emit({
        message: profileName
          ? `Skin graph '${this.activeSkinSlotName}' bound to ${this.profileOptions.find(p => p.name === profileName)?.label || profileName}`
          : `Skin graph '${this.activeSkinSlotName}' unbound`,
        type: 'success'
      });
    } catch {
      this.showToast.emit({ message: 'Failed to save profile graph binding.', type: 'error' });
    } finally {
      await this.actionOverlay.hide(200);
    }
  }

  async unbindDeletedCurve(type: 'core' | 'skin', name: string) {
    let changed = false;
    for (const key of Object.keys(this.profileFanBindings)) {
      if (type === 'core' && this.profileFanBindings[key]?.coreCurve === name) {
        this.profileFanBindings[key] = { ...this.profileFanBindings[key], coreCurve: '' };
        changed = true;
      }
      if (type === 'skin' && this.profileFanBindings[key]?.skinCurve === name) {
        this.profileFanBindings[key] = { ...this.profileFanBindings[key], skinCurve: '' };
        changed = true;
      }
    }
    if (changed) {
      await this.persistBindings();
    }
  }

  // ── Logger ──

  private logClickTimeout: any = null;

  onLogButtonClick(event: MouseEvent) {
    event.stopPropagation();
    event.preventDefault();
    if (this.logClickTimeout) {
      clearTimeout(this.logClickTimeout);
      this.logClickTimeout = null;
      this.copyLogs();
    } else {
      this.logClickTimeout = setTimeout(() => { this.logClickTimeout = null; this.exportLogs(); }, 250);
    }
  }

  getFormattedLogs(): string {
    const coreStr = this.config.points.map((p, i) => `  #${i + 1}: ${p.temp}°C -> Level ${p.level} (${this.getRpm(p.level)} RPM)`).join('\n');
    const skinStr = this.config.skin_points.map((p, i) => `  #${i + 1}: ${p.temp}°C -> Level ${p.level} (${this.getRpm(p.level)} RPM)`).join('\n');
    const lines = [
      `=========================================`,
      `NiyanTraK Smart Fan Decision Logs (Last 2 Mins)`,
      `Exported at: ${new Date().toLocaleString()}`,
      `=========================================`,
      `[CONFIGURATION]`,
      `- Smart Auto Fan: ${this.config.enabled ? 'Enabled' : 'Disabled'}`,
      `- Core Curve Active: ${this.config.use_core_curve}`,
      `- Skin Curve Active: ${this.config.use_skin_curve}`,
      `- GPU Temp Coupled: ${this.config.use_gpu_temp}`,
      `- Instant Spool Threshold: ${this.config.instant_spool_temp}°C`,
      `- Rolling Average Size: ${this.config.average_poll_size} samples`,
      `- Cooldown Delay: ${this.config.cooldown_secs}s`,
      `- Advanced Mode: ${this.config.advanced ? 'Enabled' : 'Disabled'}`,
      `- Core Curve Points:\n${coreStr}`,
      `- Skin Curve Points:\n${skinStr}`,
      `=========================================`, ``
    ];
    for (const log of this.pollHistory) {
      const mode = log.isInstant ? 'Instant Spool' : 'Rolling Average';
      const avgStr = (!log.isInstant && log.avgSources && log.avgSources.length > 0) ? ` (${log.avgSources.join(', ')}°C)` : '';
      const targetStr = log.isSmartActive ? (log.targetRpm > 0 ? `${log.targetRpm} RPM (Lvl ${log.targetLevel})` : '0 RPM (Off)') : 'Auto (HP)';
      const shiftStr = log.isTriggered ? (log.shiftType === 'up' ? ' [⚡ Shifted Up]' : log.shiftType === 'down' ? ' [⚡ Shifted Down]' : ' [⚡ Shifted]') : '';
      lines.push(`[${log.timestamp}] Raw: ${log.temp}°C | Decider: ${log.decisionTemp}°C (${mode}${avgStr}) | Target: ${targetStr}${shiftStr}`);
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
    if (!this.loggerCollapsed) setTimeout(() => this.scrollToBottom(), 50);
  }

  scrollToBottom() {
    if (this.logTerminalEl) {
      const el = this.logTerminalEl.nativeElement;
      el.scrollTop = el.scrollHeight;
    }
  }

  // ── Save & Apply ──

  async saveAndApply() {
    const messages = [
      'Whispering to the fans...',
      'Optimizing wind tunnels...',
      'Calibrating thermal thrusters...',
      'Spooling up wind pipes...',
      'Aligning cooling vectors...'
    ];
    this.showToast.emit({ message: messages[Math.floor(Math.random() * messages.length)], type: 'info' });
    try {
      await this.fanCurveService.saveConfig(this.config);
      await new Promise(resolve => setTimeout(resolve, 1300));
      this.showToast.emit({ message: 'Smart Auto Fan Curve settings successfully applied!', type: 'success' });
    } catch (err) {
      this.showToast.emit({ message: 'Failed to save settings: ' + err, type: 'error' });
    }
  }
}

