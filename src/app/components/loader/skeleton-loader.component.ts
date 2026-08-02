import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-skeleton-loader',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="skeleton-container" [ngClass]="'skeleton-container--' + type">
      <!-- Monitor Strip Telemetry Skeleton -->
      <ng-container *ngIf="type === 'monitor-strip'">
        <div class="skeleton-seg skeleton-seg--full">
          <div class="skeleton-row">
            <div class="skeleton-bar skeleton-bar--title"></div>
            <div class="skeleton-bar skeleton-bar--pill"></div>
          </div>
          <div class="skeleton-row" style="margin-top: 8px;">
            <div class="skeleton-bar skeleton-bar--val-big"></div>
            <div class="skeleton-bar skeleton-bar--graph"></div>
            <div class="skeleton-col">
              <div class="skeleton-bar skeleton-bar--mini"></div>
              <div class="skeleton-bar skeleton-bar--mini"></div>
              <div class="skeleton-bar skeleton-bar--mini"></div>
            </div>
          </div>
        </div>
      </ng-container>

      <!-- Fan Control Card Skeleton -->
      <ng-container *ngIf="type === 'fan-control'">
        <div class="skeleton-card">
          <div class="skeleton-row">
            <div class="skeleton-bar skeleton-bar--header"></div>
            <div class="skeleton-bar skeleton-bar--pill-group"></div>
          </div>
          <div class="skeleton-bar skeleton-bar--slider" style="margin-top: 14px;"></div>
          <div class="skeleton-row" style="margin-top: 12px;">
            <div class="skeleton-bar skeleton-bar--val-med"></div>
            <div class="skeleton-bar skeleton-bar--gear"></div>
          </div>
          <div class="skeleton-bar skeleton-bar--btn" style="margin-top: 16px;"></div>
        </div>
      </ng-container>

      <!-- CPU Power Panel Card Skeleton -->
      <ng-container *ngIf="type === 'cpu-power'">
        <div class="skeleton-card">
          <div class="skeleton-row">
            <div class="skeleton-bar skeleton-bar--header"></div>
            <div class="skeleton-bar skeleton-bar--pill"></div>
          </div>
          <div class="skeleton-bar skeleton-bar--val-med" style="margin-top: 10px;"></div>
          <div class="skeleton-bar skeleton-bar--slider" style="margin-top: 8px;"></div>
          <div class="skeleton-bar skeleton-bar--val-med" style="margin-top: 14px;"></div>
          <div class="skeleton-bar skeleton-bar--slider" style="margin-top: 8px;"></div>
        </div>
      </ng-container>

      <!-- Profiles Drawer Skeleton -->
      <ng-container *ngIf="type === 'profiles-drawer'">
        <div class="skeleton-drawer">
          <div class="skeleton-bar skeleton-bar--pill" *ngFor="let item of [1, 2, 3, 4, 5, 6]"></div>
        </div>
      </ng-container>

      <!-- Generic Card Skeleton -->
      <ng-container *ngIf="type === 'card'">
        <div class="skeleton-card">
          <div class="skeleton-bar skeleton-bar--header"></div>
          <div class="skeleton-bar skeleton-bar--body"></div>
          <div class="skeleton-bar skeleton-bar--footer"></div>
        </div>
      </ng-container>
    </div>
  `,
  styles: [`
    .skeleton-container {
      width: 100%;
      user-select: none;
      pointer-events: none;
    }

    /* ── Shimmer Base Animation ── */
    .skeleton-bar {
      background: linear-gradient(90deg, rgba(30, 30, 35, 0.4) 25%, rgba(50, 50, 60, 0.5) 50%, rgba(30, 30, 35, 0.4) 75%);
      background-size: 200% 100%;
      animation: shimmer 1.4s infinite linear;
      border-radius: 6px;
    }

    @keyframes shimmer {
      0% { background-position: 200% 0; }
      100% { background-position: -200% 0; }
    }

    /* ── Containers ── */
    .skeleton-card {
      width: 100%;
      height: 100%;
      min-height: 180px;
      padding: 16px;
      background: rgba(20, 20, 24, 0.5);
      border: 1px solid rgba(255, 255, 255, 0.06);
      border-radius: 14px;
      backdrop-filter: blur(16px);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }

    .skeleton-seg {
      width: 100%;
      padding: 12px 16px;
      background: rgba(20, 20, 24, 0.5);
      border: 1px solid rgba(255, 255, 255, 0.06);
      border-radius: 12px;
      backdrop-filter: blur(16px);
      display: flex;
      flex-direction: column;
    }

    .skeleton-drawer {
      display: flex;
      gap: 10px;
      padding: 8px 12px;
      background: rgba(20, 20, 24, 0.5);
      border: 1px solid rgba(255, 255, 255, 0.06);
      border-radius: 10px;
      overflow: hidden;
    }

    .skeleton-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
      gap: 12px;
    }

    .skeleton-col {
      display: flex;
      flex-direction: column;
      gap: 6px;
      width: 90px;
    }

    /* ── Sizes ── */
    .skeleton-bar--header   { width: 110px; height: 16px; }
    .skeleton-bar--title    { width: 130px; height: 14px; }
    .skeleton-bar--pill     { width: 70px; height: 22px; border-radius: 9999px; }
    .skeleton-bar--pill-group { width: 140px; height: 24px; border-radius: 8px; }
    .skeleton-bar--val-big  { width: 90px; height: 32px; }
    .skeleton-bar--val-med  { width: 120px; height: 24px; }
    .skeleton-bar--graph    { flex: 1; height: 48px; border-radius: 8px; }
    .skeleton-bar--mini     { width: 100%; height: 12px; }
    .skeleton-bar--slider   { width: 100%; height: 10px; border-radius: 9999px; }
    .skeleton-bar--gear     { width: 28px; height: 28px; border-radius: 50%; }
    .skeleton-bar--btn      { width: 100%; height: 32px; border-radius: 8px; }
    .skeleton-bar--body     { width: 100%; height: 90px; }
    .skeleton-bar--footer   { width: 80px; height: 20px; align-self: flex-end; }
  `]
})
export class SkeletonLoaderComponent {
  @Input() type: 'monitor-strip' | 'fan-control' | 'cpu-power' | 'profiles-drawer' | 'card' = 'card';
}
