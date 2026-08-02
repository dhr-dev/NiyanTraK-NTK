import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-splash-overlay',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="splash-backdrop" [class.splash-backdrop--hidden]="!active" [class.splash-backdrop--destroyed]="destroyed">
      <div class="splash-card">
        <!-- Logo Badge with Glowing Orbital Ring -->
        <div class="logo-wrapper">
          <div class="orbital-ring"></div>
          <div class="orbital-ring orbital-ring--reverse"></div>
          <div class="logo-circle">
            <svg viewBox="0 0 24 24" fill="none" class="logo-icon">
              <path d="M12 2L2 7L12 12L22 7L12 2Z" stroke="#3b82f6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="M2 17L12 22L22 17" stroke="#22c55e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="M2 12L12 17L22 12" stroke="#3b82f6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </div>
        </div>

        <!-- Branding Title & Subtitle -->
        <h1 class="splash-title">Niyan<span class="highlight">TraK</span></h1>
        <p class="splash-subtitle">Hardware Tuning & Telemetry Suite</p>

        <!-- Status Message & Loading Bar -->
        <div class="status-box">
          <div class="spinner-bar">
            <div class="spinner-bar-fill"></div>
          </div>
          <span class="status-text">{{ statusText || 'Initializing System Engine...' }}</span>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .splash-backdrop {
      position: fixed;
      top: 0;
      left: 0;
      width: 100vw;
      height: 100vh;
      z-index: 99999;
      background: rgba(10, 10, 12, 0.92);
      backdrop-filter: blur(24px) saturate(140%);
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 1;
      visibility: visible;
      transition: opacity 400ms cubic-bezier(0.4, 0, 0.2, 1), visibility 400ms cubic-bezier(0.4, 0, 0.2, 1);
      user-select: none;
    }

    .splash-backdrop--hidden {
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
    }

    .splash-backdrop--destroyed {
      display: none !important;
    }

    .splash-card {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      padding: 40px 48px;
      background: rgba(20, 20, 24, 0.6);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 20px;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.1);
      animation: splash-pop 500ms cubic-bezier(0.16, 1, 0.3, 1);
    }

    @keyframes splash-pop {
      from { opacity: 0; transform: scale(0.92) translateY(10px); }
      to { opacity: 1; transform: scale(1) translateY(0); }
    }

    /* ── Logo & Orbital Animation ── */
    .logo-wrapper {
      position: relative;
      width: 72px;
      height: 72px;
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 20px;
    }

    .logo-circle {
      width: 54px;
      height: 54px;
      border-radius: 50%;
      background: radial-gradient(circle at 30% 30%, rgba(59, 130, 246, 0.2), rgba(15, 15, 18, 0.9));
      border: 1px solid rgba(59, 130, 246, 0.3);
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 0 20px rgba(59, 130, 246, 0.2);
    }

    .logo-icon {
      width: 28px;
      height: 28px;
    }

    .orbital-ring {
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      border-radius: 50%;
      border: 2px solid transparent;
      border-top-color: #3b82f6;
      border-right-color: rgba(59, 130, 246, 0.2);
      animation: orbit-spin 1.4s linear infinite;
    }

    .orbital-ring--reverse {
      border-top-color: transparent;
      border-bottom-color: #22c55e;
      border-left-color: rgba(34, 197, 94, 0.2);
      animation: orbit-spin 2s linear infinite reverse;
    }

    @keyframes orbit-spin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }

    /* ── Typography ── */
    .splash-title {
      font-size: 24px;
      font-weight: 800;
      letter-spacing: -0.03em;
      color: #ffffff;
      margin-bottom: 4px;
    }

    .splash-title .highlight {
      color: #3b82f6;
    }

    .splash-subtitle {
      font-size: 12px;
      font-weight: 500;
      color: #888888;
      margin-bottom: 24px;
      letter-spacing: 0.02em;
    }

    /* ── Status & Shimmer Progress Bar ── */
    .status-box {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      width: 220px;
    }

    .spinner-bar {
      width: 100%;
      height: 3px;
      background: rgba(255, 255, 255, 0.08);
      border-radius: 9999px;
      overflow: hidden;
      position: relative;
    }

    .spinner-bar-fill {
      position: absolute;
      top: 0;
      left: -50%;
      width: 50%;
      height: 100%;
      background: linear-gradient(90deg, transparent, #3b82f6, #22c55e, transparent);
      border-radius: 9999px;
      animation: shimmer-slide 1.2s infinite ease-in-out;
    }

    @keyframes shimmer-slide {
      0% { left: -50%; }
      100% { left: 100%; }
    }

    .status-text {
      font-size: 11.5px;
      font-weight: 500;
      color: #aaa;
      letter-spacing: 0.01em;
    }
  `]
})
export class SplashOverlayComponent {
  @Input() active = true;
  @Input() statusText = 'Initializing System Engine...';

  destroyed = false;

  ngOnChanges() {
    if (!this.active) {
      // Clean up DOM after fade out transition finishes (400ms)
      setTimeout(() => {
        if (!this.active) {
          this.destroyed = true;
        }
      }, 450);
    } else {
      this.destroyed = false;
    }
  }
}
