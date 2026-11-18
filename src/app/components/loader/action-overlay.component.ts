import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-action-overlay',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="action-overlay-backdrop" [class.action-overlay-backdrop--visible]="active" role="status" aria-live="polite">
      <div class="action-card" *ngIf="active">
        <!-- Dual Glowing Orbital Rings -->
        <div class="spinner-container">
          <div class="orbital-ring ring-outer"></div>
          <div class="orbital-ring ring-inner"></div>
          <div class="center-core">
            <svg class="core-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
          </div>
        </div>

        <!-- Laser Sweep Scanning Line -->
        <div class="scan-bar">
          <div class="scan-glow"></div>
        </div>

        <!-- Status Message & Animated Pill -->
        <div class="status-content">
          <div class="status-indicator">
            <span class="pulse-dot"></span>
            <span class="status-title">PROCESSING</span>
          </div>
          <p class="status-text">{{ message || 'Applying hardware changes...' }}</p>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .action-overlay-backdrop {
      position: fixed;
      inset: 0;
      z-index: 99990;
      background: rgba(6, 7, 10, 0.68);
      backdrop-filter: blur(10px) saturate(130%);
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
      transition: opacity 180ms ease, visibility 180ms ease;
      user-select: none;
    }

    .action-overlay-backdrop--visible {
      opacity: 1;
      visibility: visible;
      pointer-events: all;
    }

    .action-card {
      position: relative;
      width: 320px;
      padding: 24px 20px 20px;
      background: rgba(18, 20, 26, 0.95);
      border: 1px solid rgba(59, 130, 246, 0.25);
      border-radius: 14px;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.8),
                  0 0 30px rgba(59, 130, 246, 0.12),
                  inset 0 1px 0 rgba(255, 255, 255, 0.08);
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      overflow: hidden;
      animation: action-pop 200ms cubic-bezier(0.16, 1, 0.3, 1);
    }

    @keyframes action-pop {
      from { opacity: 0; transform: scale(0.92) translateY(8px); }
      to { opacity: 1; transform: scale(1) translateY(0); }
    }

    .spinner-container {
      position: relative;
      width: 56px;
      height: 56px;
      margin-bottom: 16px;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .orbital-ring {
      position: absolute;
      border-radius: 50%;
      border-style: solid;
    }

    .ring-outer {
      inset: 0;
      border-width: 2.5px;
      border-color: rgba(59, 130, 246, 0.85) transparent rgba(59, 130, 246, 0.2) transparent;
      animation: spin 1.1s linear infinite;
    }

    .ring-inner {
      inset: 6px;
      border-width: 2px;
      border-color: transparent rgba(16, 185, 129, 0.85) transparent rgba(16, 185, 129, 0.2);
      animation: spin-reverse 0.85s linear infinite;
    }

    .center-core {
      width: 26px;
      height: 26px;
      border-radius: 50%;
      background: rgba(59, 130, 246, 0.15);
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .core-icon {
      width: 14px;
      height: 14px;
      color: #3b82f6;
      filter: drop-shadow(0 0 6px #3b82f6);
    }

    @keyframes spin {
      100% { transform: rotate(360deg); }
    }

    @keyframes spin-reverse {
      100% { transform: rotate(-360deg); }
    }

    .scan-bar {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 2px;
      background: rgba(255, 255, 255, 0.05);
      overflow: hidden;
    }

    .scan-glow {
      position: absolute;
      width: 40%;
      height: 100%;
      background: linear-gradient(90deg, transparent, #3b82f6, #10b981, transparent);
      animation: scan-pulse 1.4s ease-in-out infinite;
    }

    @keyframes scan-pulse {
      0% { transform: translateX(-100%); }
      100% { transform: translateX(350%); }
    }

    .status-content {
      width: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
    }

    .status-indicator {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 2px 10px;
      background: rgba(59, 130, 246, 0.1);
      border: 1px solid rgba(59, 130, 246, 0.25);
      border-radius: 999px;
    }

    .pulse-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #10b981;
      box-shadow: 0 0 6px #10b981;
      animation: pulse-glow 1.2s ease-in-out infinite;
    }

    @keyframes pulse-glow {
      0%, 100% { opacity: 0.4; transform: scale(0.9); }
      50% { opacity: 1; transform: scale(1.15); }
    }

    .status-title {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.1em;
      color: #93c5fd;
    }

    .status-text {
      margin: 4px 0 0;
      font-size: 13px;
      font-weight: 600;
      color: #f1f5f9;
      line-height: 1.4;
      max-width: 280px;
      word-break: break-word;
    }
  `]
})
export class ActionOverlayComponent {
  @Input() active = false;
  @Input() message = '';
}
