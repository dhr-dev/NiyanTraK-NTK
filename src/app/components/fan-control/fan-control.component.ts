import { Component, Input, Output, EventEmitter, inject, OnDestroy, OnInit, DoCheck, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { FanCurveService } from '../../fan-curve.service';

@Component({
  selector: 'app-fan-control',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <section class="card fan-card" [class.container-busy]="busy" [class.skeleton-active]="loading">
      <!-- HEADER: Title & Unified Apply Button -->
      <div class="card-header">
        <div class="header-stack">
          <h2 class="section-title">Fan Control</h2>
        </div>
        <button class="apply-btn-inline" (click)="apply.emit()" [disabled]="mode !== 'manual'">Apply</button>
      </div>

      <div *ngIf="!isHp" class="non-hp-banner">
        <span class="non-hp-icon">ℹ</span>
        <span>HP WMI interface not detected.</span>
      </div>

      <!-- COCKPIT: DIAL ONLY (LEFT) + VERTICAL TABS & SAFETY (RIGHT) -->
      <div class="fan-cockpit" [class.fan-cockpit--disabled]="mode !== 'manual' && mode !== 'smart-auto'">
        
        <!-- LEFT: ELEGANT CIRCULAR DIAL WITH EDGE NUDGE BUTTONS -->
        <div class="dial-zone">
          <button class="nudge-btn"
            [disabled]="mode !== 'manual' || level <= minLevel"
            (click)="nudge(-1)"
            title="Step Down (−1)">−</button>

          <div class="dial-outer"
            #dialContainer
            (mousedown)="onDialStart($event)"
            (touchstart)="onDialTouchStart($event)"
            (wheel)="onDialWheel($event)"
            [class.dial-interactive]="mode === 'manual'"
            title="{{ mode === 'manual' ? 'Drag along arc or scroll wheel to adjust fan speed' : '' }}">

            <svg #dialSvg class="dial-svg" viewBox="0 0 140 140">
              <defs>
                <linearGradient id="fanDialGrad" x1="0" y1="1" x2="1" y2="0">
                  <stop offset="0%" stop-color="#3b82f6"/>
                  <stop offset="50%" stop-color="#06b6d4"/>
                  <stop offset="100%" stop-color="#10b981"/>
                </linearGradient>
                <filter id="thumbGlow" x="-50%" y="-50%" width="200%" height="200%">
                  <feGaussianBlur stdDeviation="2" result="blur"/>
                  <feMerge>
                    <feMergeNode in="blur"/>
                    <feMergeNode in="SourceGraphic"/>
                  </feMerge>
                </filter>
              </defs>

              <!-- Track (270 deg) -->
              <circle cx="70" cy="70" r="54"
                class="dial-track"
                fill="none"
                stroke="rgba(255, 255, 255, 0.08)"
                stroke-width="6.5"
                stroke-linecap="round"
                stroke-dasharray="254.47 339.29"
                transform="rotate(135 70 70)"/>

              <!-- Progress Arc -->
              <circle cx="70" cy="70" r="54"
                class="dial-progress"
                fill="none"
                stroke="url(#fanDialGrad)"
                stroke-width="6.5"
                stroke-linecap="round"
                stroke-dasharray="254.47 339.29"
                [attr.stroke-dashoffset]="dashOffset"
                transform="rotate(135 70 70)"/>

              <!-- Thumb Pointer -->
              <circle *ngIf="mode === 'manual' || mode === 'smart-auto'"
                [attr.cx]="thumbCoord.x"
                [attr.cy]="thumbCoord.y"
                r="5"
                class="dial-thumb"
                fill="#ffffff"
                stroke="#06b6d4"
                stroke-width="2"
                filter="url(#thumbGlow)"/>
            </svg>

            <!-- Center Readout -->
            <div class="dial-center">
              <svg class="fan-icon-spin" [class.fan-stopped]="isFanStopped" [style.animation-duration]="fanSpinDuration" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 11a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm0-9a1 1 0 0 0-1 1v4.07a5.002 5.002 0 0 0-3.57 3.57H3.36a1 1 0 0 0 0 2h4.07a5.002 5.002 0 0 0 3.57 3.57v4.07a1 1 0 1 0 2 0v-4.07a5.002 5.002 0 0 0 3.57-3.57h4.07a1 1 0 1 0 0-2h-4.07a5.002 5.002 0 0 0-3.57-3.57V3a1 1 0 0 0-1-1z"/>
              </svg>
              <div class="center-rpm-stack">
                <span class="center-rpm-val">{{ mode === 'hp-auto' ? 'Auto' : getRpm(level) }}</span>
                <span class="center-rpm-unit" *ngIf="mode !== 'hp-auto'">RPM</span>
              </div>
              <span class="center-sub-tag">{{ mode === 'hp-auto' ? 'HP Managed' : (mode === 'smart-auto' ? 'Smart · L' + level : 'Manual · L' + level) }}</span>
            </div>
          </div>

          <button class="nudge-btn"
            [disabled]="mode !== 'manual' || level >= 39"
            (click)="nudge(1)"
            title="Step Up (+1)">+</button>
        </div>

        <!-- RIGHT: VERTICAL TABS & SAFETY (NO SLIDER) -->
        <div class="controls-zone">
          <div class="v-tabs-stack">
            <!-- 1. HP Auto Tab -->
            <button class="v-tab" [class.v-tab--active]="mode === 'hp-auto'" [disabled]="!isHp" (click)="setMode('hp-auto')">
              <div class="v-tab-icon-row">
                <span class="v-tab-dot v-tab-dot--amber"></span>
                <span class="v-tab-name">HP Auto</span>
              </div>
              <span class="v-tab-hint">Thermal managed</span>
            </button>

            <!-- 2. Smart Curve Tab with Earlier Gear Setting Icon next to it -->
            <div class="smart-tab-group" [class.smart-tab-group--active]="mode === 'smart-auto'">
              <button class="v-tab v-tab--smart" [class.v-tab--active]="mode === 'smart-auto'" [disabled]="!isHp" (click)="setMode('smart-auto')">
                <div class="v-tab-icon-row">
                  <span class="v-tab-dot v-tab-dot--green"></span>
                  <span class="v-tab-name">Smart Curve</span>
                </div>
                <span class="v-tab-hint">Adaptive sensor curve</span>
              </button>
              <button class="gear-config-btn" (click)="configureCurve.emit()" title="Configure Smart Fan Curve">
                <svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14">
                  <path fill-rule="evenodd" d="M11.078 2.25c-.77 0-1.365.628-1.395 1.398-.031.786-.05 1.573-.058 2.36l-.001.077c-.504.053-1.002.138-1.492.256-.474-.474-.954-.94-1.427-1.408-.56-.554-1.464-.537-1.996.064l-.999 1.13c-.504.57-.468 1.455.074 1.993.473.468.952.94 1.43 1.408a8.318 8.318 0 0 0-.256 1.493l-.077.001c-.787.008-1.574.027-2.36.058a1.4 1.4 0 0 0-1.399 1.395l-.001 1.503c0 .77.628 1.366 1.398 1.396.786.03 1.573.05 2.36.058l.077.001c.053.504.138 1.002.256 1.492-.474.474-.94.954-1.408 1.427a1.402 1.402 0 0 0 .064 1.996l1.13.999c.57.504 1.455.468 1.993-.074.468-.473.94-.952 1.408-1.43.49.118.988.203 1.492.256l.001.077c.008.787.027 1.574.058 2.36a1.4 1.4 0 0 0 1.395 1.399l1.503.001c.77 0 1.366-.628 1.396-1.398.03-.786.05-1.573.058-2.36l.001-.077c.504-.053 1.002-.138 1.492-.256.474.474.954.94 1.427 1.408.56.554 1.464.537 1.996-.064l.999-1.13c.504-.57.468-1.455-.074-1.993-.473-.468-.952-.94-1.43-1.408.118-.49.203-.988.256-1.492l.077-.001c.787-.008 1.574-.027 2.36-.058a1.4 1.4 0 0 0 1.399-1.395l.001-1.503c0-.77-.628-1.366-1.398-1.396-.786-.03-1.573-.05-2.36-.058l-.077-.001a8.318 8.318 0 0 0-.256-1.492c.474-.474.94-.954 1.408-1.427a1.402 1.402 0 0 0-.064-1.996l-1.13-.999c-.57-.504-1.455-.468-1.993.074-.468.473-.94.952-1.408 1.43a8.306 8.306 0 0 0-1.492-.256l-.001-.077c-.008-.787-.027-1.574-.058-2.36A1.4 1.4 0 0 0 12.583 2.25l-1.505-.001Zm-1.578 9.75a2.5 2.5 0 1 1 5 0 2.5 2.5 0 0 1-5 0Z" clip-rule="evenodd"/>
                </svg>
              </button>
            </div>

            <!-- 3. Manual Tab -->
            <button class="v-tab" [class.v-tab--active]="mode === 'manual'" [disabled]="!isHp" (click)="setMode('manual')">
              <div class="v-tab-icon-row">
                <span class="v-tab-dot v-tab-dot--cyan"></span>
                <span class="v-tab-name">Manual Tuning</span>
              </div>
              <span class="v-tab-hint">Direct RPM control</span>
            </button>
          </div>

          <!-- Zero RPM Safety Toggle -->
          <div class="zero-rpm-row">
            <div class="zero-rpm-wrapper" (click)="toggleZeroRpm()" role="button" tabindex="0" title="Unlock 0 RPM (Turns off fans completely)">
              <div class="custom-switch custom-switch--danger" [class.custom-switch--on]="advanced">
                <div class="switch-knob"></div>
              </div>
              <span class="zero-rpm-text" [class.zero-rpm-text--danger]="advanced">0 RPM Mode (Safety)</span>
              <span *ngIf="advanced" class="danger-warn-icon">⚠️</span>
            </div>
          </div>
        </div>

      </div>
    </section>

    <!-- FULLSCREEN WARNING OVERLAY -->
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
    .card {
      position: relative;
      z-index: 1;
      background: rgba(255, 255, 255, 0.04);
      backdrop-filter: blur(28px) brightness(1.08) saturate(160%);
      -webkit-backdrop-filter: blur(28px) brightness(1.08) saturate(160%);
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 14px;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      height: 100%;
      min-height: 200px;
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
      background: linear-gradient(135deg, rgba(255, 255, 255, 0.07) 0%, rgba(255, 255, 255, 0.01) 40%, rgba(255, 255, 255, 0.00) 60%);
      pointer-events: none;
      z-index: 0;
    }
    .card > * { position: relative; z-index: 1; }
    .fan-card { flex: 1; }

    /* ─── HEADER (Matching CPU & GPU Cards) ─── */
    .card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
      margin-bottom: 2px;
    }
    .header-stack { display: flex; flex-direction: column; gap: 2px; }
    .section-title { margin: 0; font-size: 11.5px; letter-spacing: 0.03em; text-transform: uppercase; color: #d1d5db; }

    /* Unified Apply Button */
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
      background: rgba(6, 182, 212, 0.22);
      border-color: rgba(6, 182, 212, 0.6);
      color: #38bdf8;
      box-shadow: 0 0 12px rgba(6, 182, 212, 0.35);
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

    .non-hp-banner {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 4px 8px;
      border-radius: 8px;
      background: rgba(245, 158, 11, 0.12);
      border: 1px solid rgba(245, 158, 11, 0.25);
      color: #fde047;
      font-size: 10px;
      line-height: 1.2;
    }
    .non-hp-icon { font-weight: bold; font-size: 11px; }

    /* ─── DUAL-ZONE HORIZONTAL COCKPIT ─── */
    .fan-cockpit {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      width: 100%;
      flex: 1;
      min-height: 0;
    }
    .fan-cockpit--disabled {
      opacity: 0.92;
    }

    /* ─── ZONE 1: DIAL GAUGE WITH EDGE NUDGE BUTTONS ─── */
    .dial-zone {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    .dial-outer {
      position: relative;
      width: 130px;
      height: 130px;
      display: flex;
      align-items: center;
      justify-content: center;
      user-select: none;
    }
    .dial-outer.dial-interactive {
      cursor: grab;
    }
    .dial-outer.dial-interactive:active {
      cursor: grabbing;
    }
    .dial-svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
    }
    .dial-progress {
      transition: stroke-dashoffset 80ms linear;
    }
    .dial-thumb {
      transition: cx 80ms linear, cy 80ms linear;
    }

    /* Dial Center Gauge Content */
    .dial-center {
      position: relative;
      z-index: 2;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      gap: 1px;
    }
    /* Continuous spin and dynamic drop-shadow removed to avoid continuous GPU compositor repaints & wake-locks */
    /* @keyframes spin-fan {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    } */
    .fan-icon-spin {
      width: 16px;
      height: 16px;
      color: #38bdf8;
      /* animation: spin-fan 1.5s linear infinite; */
      /* filter: drop-shadow(0 0 5px rgba(56, 189, 248, 0.5)); */
      opacity: 0.95;
    }
    .fan-icon-spin.fan-stopped {
      animation: none !important;
      color: #64748b !important;
      filter: none !important;
      opacity: 0.45;
    }
    .center-rpm-stack {
      display: flex;
      align-items: baseline;
      gap: 2px;
      margin-top: 1px;
    }
    .center-rpm-val {
      font-size: 17px;
      font-weight: 700;
      color: #ffffff;
      line-height: 1;
      letter-spacing: -0.02em;
    }
    .center-rpm-unit {
      font-size: 8.5px;
      font-weight: 600;
      color: #94a3b8;
    }
    .center-sub-tag {
      font-size: 8.5px;
      font-weight: 600;
      color: #38bdf8;
      margin-top: 1px;
      letter-spacing: 0.02em;
    }

    /* Flanking Nudge Buttons on Circle Edge */
    .nudge-btn {
      width: 22px;
      height: 22px;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.12);
      color: #cbd5e1;
      font-size: 13px;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: all 150ms ease;
      flex-shrink: 0;
    }
    .nudge-btn:hover:not(:disabled) {
      background: rgba(56, 189, 248, 0.22);
      border-color: rgba(56, 189, 248, 0.5);
      color: #ffffff;
      transform: scale(1.08);
    }
    .nudge-btn:disabled {
      opacity: 0.25;
      cursor: not-allowed;
    }

    /* ─── ZONE 2: VERTICAL TABS & SAFETY ─── */
    .controls-zone {
      flex: 1;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 8px;
      min-width: 0;
    }
    .v-tabs-stack {
      display: flex;
      flex-direction: column;
      gap: 5px;
      width: 100%;
    }
    .v-tab {
      width: 100%;
      padding: 6px 10px;
      border-radius: 8px;
      background: rgba(0, 0, 0, 0.25);
      border: 1px solid rgba(255, 255, 255, 0.08);
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 1px;
      cursor: pointer;
      transition: all 160ms ease;
      text-align: left;
    }
    .v-tab:hover:not(:disabled) {
      background: rgba(255, 255, 255, 0.05);
      border-color: rgba(255, 255, 255, 0.15);
    }
    .v-tab-icon-row {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .v-tab-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #64748b;
      transition: all 160ms ease;
    }
    .v-tab-dot--amber { background: #f59e0b; }
    .v-tab-dot--green { background: #10b981; }
    .v-tab-dot--cyan { background: #06b6d4; }
    .v-tab-name {
      font-size: 10px;
      font-weight: 600;
      color: #cbd5e1;
      letter-spacing: 0.02em;
    }
    .v-tab-hint {
      font-size: 8px;
      color: #888;
      padding-left: 12px;
    }

    /* Active States for Vertical Tabs */
    .v-tab--active {
      font-weight: 700 !important;
    }
    .v-tab:nth-child(1).v-tab--active {
      background: rgba(245, 158, 11, 0.15) !important;
      border-color: rgba(245, 158, 11, 0.45) !important;
      box-shadow: 0 0 10px rgba(245, 158, 11, 0.15);
    }
    .v-tab:nth-child(1).v-tab--active .v-tab-name { color: #fde047; }
    .v-tab:nth-child(1).v-tab--active .v-tab-dot { box-shadow: 0 0 6px #f59e0b; }

    .smart-tab-group {
      display: flex;
      gap: 4px;
      width: 100%;
      align-items: stretch;
    }
    .smart-tab-group .v-tab--smart {
      flex: 1;
    }
    .smart-tab-group--active .v-tab--smart {
      background: rgba(16, 185, 129, 0.15) !important;
      border-color: rgba(16, 185, 129, 0.45) !important;
      box-shadow: 0 0 10px rgba(16, 185, 129, 0.15);
    }
    .smart-tab-group--active .v-tab--smart .v-tab-name { color: #10b981; }
    .smart-tab-group--active .v-tab--smart .v-tab-dot { box-shadow: 0 0 6px #10b981; }

    /* Gear Config Button next to Smart Curve */
    .gear-config-btn {
      width: 32px;
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.1);
      color: #94a3b8;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: all 180ms ease;
      flex-shrink: 0;
    }
    .gear-config-btn:hover {
      color: #10b981;
      background: rgba(16, 185, 129, 0.2);
      border-color: rgba(16, 185, 129, 0.5);
      transform: rotate(35deg);
      box-shadow: 0 0 10px rgba(16, 185, 129, 0.25);
    }
    .smart-tab-group--active .gear-config-btn {
      border-color: rgba(16, 185, 129, 0.35);
      color: #10b981;
    }

    .v-tabs-stack > .v-tab:nth-child(3).v-tab--active {
      background: rgba(6, 182, 212, 0.15) !important;
      border-color: rgba(6, 182, 212, 0.45) !important;
      box-shadow: 0 0 10px rgba(6, 182, 212, 0.15);
    }
    .v-tabs-stack > .v-tab:nth-child(3).v-tab--active .v-tab-name { color: #38bdf8; }
    .v-tabs-stack > .v-tab:nth-child(3).v-tab--active .v-tab-dot { box-shadow: 0 0 6px #06b6d4; }

    .v-tab:disabled {
      opacity: 0.35;
      cursor: not-allowed;
    }

    /* Zero RPM Row */
    .zero-rpm-row {
      display: flex;
      align-items: center;
      padding-top: 2px;
    }
    .zero-rpm-wrapper {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      user-select: none;
      outline: none;
    }
    .custom-switch {
      width: 28px;
      height: 16px;
      background: rgba(255, 255, 255, 0.12);
      border: 1px solid rgba(255, 255, 255, 0.2);
      border-radius: 9999px;
      position: relative;
      transition: all 180ms ease;
    }
    .custom-switch--danger.custom-switch--on {
      background: #ef4444;
      border-color: #ef4444;
      box-shadow: 0 0 8px rgba(239, 68, 68, 0.5);
    }
    .switch-knob {
      width: 12px;
      height: 12px;
      background: #ffffff;
      border-radius: 50%;
      position: absolute;
      top: 1px;
      left: 1px;
      transition: transform 180ms cubic-bezier(0.4, 0, 0.2, 1);
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
    }
    .custom-switch--on .switch-knob {
      transform: translateX(12px);
    }
    .zero-rpm-text {
      font-size: 8.5px;
      font-weight: 600;
      color: #94a3b8;
      transition: all 150ms ease;
    }
    .zero-rpm-text--danger {
      color: #ef4444 !important;
      font-weight: 700 !important;
    }
    .danger-warn-icon {
      font-size: 8.5px;
    }

    /* ─── WARNING OVERLAY ─── */
    .warning-overlay {
      position: fixed;
      top: 0; left: 0; right: 0; bottom: 0;
      background: rgba(0, 0, 0, 0.6);
      backdrop-filter: blur(8px);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 9999;
      animation: fadeIn 200ms ease-out;
    }
    @keyframes fadeIn {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    .warning-modal {
      background: #17171a;
      border: 1px solid rgba(239, 68, 68, 0.25);
      border-radius: 16px;
      padding: 30px;
      width: 320px;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.6), 0 0 30px rgba(239, 68, 68, 0.1);
      animation: scaleIn 250ms cubic-bezier(0.34, 1.56, 0.64, 1);
    }
    @keyframes scaleIn {
      from { transform: scale(0.9); opacity: 0; }
      to { transform: scale(1); opacity: 1; }
    }
    .warning-icon-large {
      font-size: 56px;
      margin-bottom: 16px;
      display: inline-block;
      filter: drop-shadow(0 0 10px rgba(239, 68, 68, 0.5));
    }
    .warning-modal-title {
      font-size: 16px;
      font-weight: 700;
      color: #ef4444;
      margin-bottom: 8px;
      letter-spacing: 0.02em;
    }
    .warning-modal-text {
      font-size: 12.5px;
      color: #ccc;
      line-height: 1.5;
      margin-bottom: 20px;
    }
    .warning-modal-btn {
      background: rgba(239, 68, 68, 0.15);
      border: 1px solid rgba(239, 68, 68, 0.4);
      color: #ef4444;
      border-radius: 8px;
      padding: 8px 24px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: all 150ms ease;
    }
    .warning-modal-btn:hover:not(:disabled) {
      background: rgba(239, 68, 68, 0.25);
      border-color: rgba(239, 68, 68, 0.6);
      box-shadow: 0 0 12px rgba(239, 68, 68, 0.2);
    }
    .warning-modal-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
      background: rgba(255, 255, 255, 0.08) !important;
      border-color: rgba(255, 255, 255, 0.08) !important;
      color: #64748b !important;
      box-shadow: none !important;
    }

    .container-busy {
      pointer-events: none !important;
      opacity: 0.65 !important;
      cursor: wait !important;
    }

    @keyframes shimmer {
      0% { background-position: 200% 0; }
      100% { background-position: -200% 0; }
    }
    .skeleton-active .section-title,
    .skeleton-active .center-rpm-val,
    .skeleton-active .center-sub-tag,
    .skeleton-active .apply-btn-inline,
    .skeleton-active .v-tab {
      color: transparent !important;
      background: linear-gradient(90deg, rgba(35, 35, 42, 0.6) 25%, rgba(70, 70, 85, 0.7) 50%, rgba(35, 35, 42, 0.6) 75%) !important;
      background-size: 200% 100% !important;
      animation: shimmer 1.4s infinite linear !important;
      border-radius: 4px !important;
      border-color: transparent !important;
      box-shadow: none !important;
    }
  `]
})
export class FanControlComponent implements OnInit, OnDestroy, DoCheck {
  @Input() loading: boolean = false;
  @Input() busy: boolean = false;
  @Input() isHp: boolean = true;
  @Input() mode: 'hp-auto' | 'smart-auto' | 'manual' = 'manual';
  @Input() level: number = 30;
  @Output() modeChange = new EventEmitter<'hp-auto' | 'smart-auto' | 'manual'>();
  @Output() levelChange = new EventEmitter<number>();
  @Output() apply = new EventEmitter<void>();
  @Output() configureCurve = new EventEmitter<void>();

  @ViewChild('dialSvg') dialSvg!: ElementRef<SVGSVGElement>;

  private fanCurveService = inject(FanCurveService);

  showAdvancedWarning = false;
  countdown = 3;
  timer: any = null;
  localAdvanced = false;
  private isDragging = false;
  private moveListener: any = null;
  private upListener: any = null;
  private touchMoveListener: any = null;
  private touchEndListener: any = null;

  get advanced(): boolean {
    return this.localAdvanced;
  }

  get minLevel(): number {
    return this.advanced ? 0 : 8;
  }

  get fanPercentage(): number {
    const minVal = this.minLevel;
    return Math.max(0, Math.min(1, (this.level - minVal) / (39 - minVal)));
  }

  get dashOffset(): number {
    // 270 deg arc length on radius 54 is 254.47 (2 * PI * 54 * 270 / 360)
    return 254.47 * (1 - this.fanPercentage);
  }

  get thumbCoord(): { x: number; y: number } {
    const angleDeg = 135 + 270 * this.fanPercentage;
    const rad = (angleDeg * Math.PI) / 180;
    return {
      x: +(70 + 54 * Math.cos(rad)).toFixed(2),
      y: +(70 + 54 * Math.sin(rad)).toFixed(2)
    };
  }

  get isFanStopped(): boolean {
    return this.mode === 'manual' && this.level === 0;
  }

  get fanSpinDuration(): string {
    if (this.mode === 'hp-auto') return '2.5s';
    if (this.level === 0) return '0s';
    const minVal = this.minLevel;
    const pct = Math.max(0, Math.min(1, (this.level - minVal) / (39 - minVal)));
    const sec = 2.2 - pct * 1.8;
    return `${Math.max(0.35, sec).toFixed(2)}s`;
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
    this.mode = newMode;
    this.modeChange.emit(newMode);
  }

  nudge(delta: number) {
    if (this.mode !== 'manual') return;
    const minVal = this.minLevel;
    const next = Math.max(minVal, Math.min(39, this.level + delta));
    if (next !== this.level) {
      this.level = next;
      this.levelChange.emit(this.level);
    }
  }

  onDialWheel(e: WheelEvent) {
    if (this.mode !== 'manual') return;
    e.preventDefault();
    this.nudge(e.deltaY < 0 ? 1 : -1);
  }

  onDialStart(e: MouseEvent) {
    if (this.mode !== 'manual') return;
    e.preventDefault();
    this.isDragging = true;
    this.updateLevelFromPointer(e.clientX, e.clientY);

    this.moveListener = (ev: MouseEvent) => {
      if (this.isDragging) {
        this.updateLevelFromPointer(ev.clientX, ev.clientY);
      }
    };
    this.upListener = () => {
      this.isDragging = false;
      this.cleanupPointerListeners();
    };
    window.addEventListener('mousemove', this.moveListener);
    window.addEventListener('mouseup', this.upListener);
  }

  onDialTouchStart(e: TouchEvent) {
    if (this.mode !== 'manual' || !e.touches[0]) return;
    const t = e.touches[0];
    this.isDragging = true;
    this.updateLevelFromPointer(t.clientX, t.clientY);

    this.touchMoveListener = (ev: TouchEvent) => {
      if (this.isDragging && ev.touches[0]) {
        this.updateLevelFromPointer(ev.touches[0].clientX, ev.touches[0].clientY);
      }
    };
    this.touchEndListener = () => {
      this.isDragging = false;
      this.cleanupPointerListeners();
    };
    window.addEventListener('touchmove', this.touchMoveListener);
    window.addEventListener('touchend', this.touchEndListener);
  }

  private updateLevelFromPointer(clientX: number, clientY: number) {
    if (!this.dialSvg) return;
    const rect = this.dialSvg.nativeElement.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (angle < 0) angle += 360;

    let sweepAngle = angle - 135;
    if (sweepAngle < 0) sweepAngle += 360;

    if (sweepAngle > 270) {
      sweepAngle = (sweepAngle - 270 < 45) ? 270 : 0;
    }
    const pct = sweepAngle / 270;
    const minVal = this.minLevel;
    const newLevel = Math.round(minVal + pct * (39 - minVal));
    if (newLevel !== this.level) {
      this.level = Math.max(minVal, Math.min(39, newLevel));
      this.levelChange.emit(this.level);
    }
  }

  private cleanupPointerListeners() {
    if (this.moveListener) {
      window.removeEventListener('mousemove', this.moveListener);
      this.moveListener = null;
    }
    if (this.upListener) {
      window.removeEventListener('mouseup', this.upListener);
      this.upListener = null;
    }
    if (this.touchMoveListener) {
      window.removeEventListener('touchmove', this.touchMoveListener);
      this.touchMoveListener = null;
    }
    if (this.touchEndListener) {
      window.removeEventListener('touchend', this.touchEndListener);
      this.touchEndListener = null;
    }
  }

  toggleZeroRpm() {
    this.onAdvancedChange(!this.localAdvanced);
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
    this.cleanupPointerListeners();
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
