import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';

type AppPage = 'quick' | 'monitoring' | 'fancurve' | 'stress' | 'settings' | 'about';

@Component({
  selector: 'app-nav-rail',
  standalone: true,
  imports: [CommonModule],
  template: `
    <aside class="sidebar">
      <div class="sidebar-brand">
        <img src="assets/icons/Workmark-transparent-2.png" alt="NiyanTraK" />
        <div class="brand-copy">
          <span class="brand-name">NIYANTRAK</span>
          <span class="brand-caption">HARDWARE CONTROL</span>
        </div>
      </div>

      <div class="nav-section-label">WORKSPACE</div>
      <nav class="nav-list" aria-label="Main navigation">
        <button type="button" class="nav-item" [class.active]="activePage === 'quick'" [attr.aria-current]="activePage === 'quick' ? 'page' : null" (click)="setPage('quick')">
          <svg class="nav-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><path d="M13 4v6M7 14v6" /></svg>
          <span>Overview</span>
        </button>
        <button type="button" class="nav-item" [class.active]="activePage === 'monitoring'" [attr.aria-current]="activePage === 'monitoring' ? 'page' : null" (click)="setPage('monitoring')">
          <svg class="nav-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 12h4l3-8 4 16 3-8h4" /></svg>
          <span>Monitoring</span>
        </button>
        <button type="button" class="nav-item" [class.active]="activePage === 'fancurve'" [attr.aria-current]="activePage === 'fancurve' ? 'page' : null" (click)="setPage('fancurve')">
          <svg class="nav-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="2" /><path d="M12 10c-1-3-1-6 1-7 2-1 4 2 3 5-.5 1.5-1.5 2-2 2M14 12c3-1 6-1 7 1 1 2-2 4-5 3-1.5-.5-2-1.5-2-2M12 14c1 3 1 6-1 7-2 1-4-2-3-5 .5-1.5 1.5-2 2-2M10 12c-3 1-6 1-7-1-1-2 2-4 5-3 1.5.5 2 1.5 2 2" /></svg>
          <span>Cooling</span>
        </button>
        <button type="button" class="nav-item" [class.active]="activePage === 'stress'" [attr.aria-current]="activePage === 'stress' ? 'page' : null" (click)="setPage('stress')">
          <svg class="nav-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9" /><path d="M12 7v5l4 2M16 3h5v5" /></svg>
          <span>Stress Test</span>
          <span *ngIf="stressActive" class="nav-indicator" aria-label="Stress test running"></span>
        </button>
      </nav>

      <div class="sidebar-spacer"></div>

      <div class="nav-section-label">APPLICATION</div>
      <nav class="nav-list" aria-label="Application navigation">
        <button type="button" class="nav-item" [class.active]="activePage === 'settings'" [attr.aria-current]="activePage === 'settings' ? 'page' : null" (click)="setPage('settings')">
          <svg class="nav-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" /><path d="m19.4 15 .1.1a1.8 1.8 0 1 1-2.5 2.5l-.1-.1a1.8 1.8 0 0 0-3 .9v.2a1.8 1.8 0 1 1-3.6 0v-.2a1.8 1.8 0 0 0-3-.9l-.1.1a1.8 1.8 0 1 1-2.5-2.5l.1-.1a1.8 1.8 0 0 0-.9-3h-.2a1.8 1.8 0 1 1 0-3.6h.2a1.8 1.8 0 0 0 .9-3l-.1-.1a1.8 1.8 0 1 1 2.5-2.5l.1.1a1.8 1.8 0 0 0 3-.9v-.2a1.8 1.8 0 1 1 3.6 0v.2a1.8 1.8 0 0 0 3 .9l.1-.1a1.8 1.8 0 1 1 2.5 2.5l-.1.1a1.8 1.8 0 0 0 .9 3h.2a1.8 1.8 0 1 1 0 3.6h-.2a1.8 1.8 0 0 0-.9 3Z" /></svg>
          <span>Settings</span>
        </button>
        <button type="button" class="nav-item" [class.active]="activePage === 'about'" [attr.aria-current]="activePage === 'about' ? 'page' : null" (click)="setPage('about')">
          <svg class="nav-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg>
          <span>About</span>
        </button>
      </nav>

      <div class="sidebar-bottom">
        <button type="button" class="widget-action" (click)="toggleWidget.emit()" title="Toggle desktop companion widget" aria-label="Toggle desktop companion widget">
          <svg class="nav-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3.5" y="4" width="17" height="13" rx="2" /><path d="M8 21h8M12 17v4M8 9h8M8 12h4" /></svg>
          <span>Desktop widget</span>
          <svg class="external-mark" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6 3h7v7M13 3 5 11" /></svg>
        </button>
      </div>
    </aside>
  `,
  styles: [`
    :host{display:block;flex:0 0 224px;min-width:224px;height:100%;min-height:0}
    .sidebar{display:flex;flex-direction:column;width:100%;height:100%;min-height:0;padding:22px 14px 14px;border-right:1px solid var(--ntk-color-border);background:var(--ntk-color-surface)}
    .sidebar-brand{display:flex;align-items:center;gap:10px;min-height:48px;margin:0 8px 34px}
    .sidebar-brand img{width:38px;height:38px;flex:0 0 auto;object-fit:contain}
    .brand-copy{display:flex;flex-direction:column;gap:3px;min-width:0}
    .brand-name{color:var(--ntk-color-text-primary);font-size:13px;font-weight:750;letter-spacing:.18em}
    .brand-caption{color:var(--ntk-color-text-muted);font-size:8px;font-weight:650;letter-spacing:.13em}
    .nav-section-label{margin:0 10px 10px;color:var(--ntk-color-text-muted);font-size:9px;font-weight:700;letter-spacing:.14em}
    .nav-list{display:flex;flex-direction:column;gap:4px}
    .nav-item,.widget-action{display:flex;align-items:center;gap:12px;width:100%;min-height:42px;padding:0 11px;border:1px solid transparent;border-radius:var(--ntk-radius-md);background:transparent;color:var(--ntk-color-text-secondary);font:inherit;font-size:12px;font-weight:550;text-align:left;cursor:pointer;transition:background var(--ntk-duration-fast),color var(--ntk-duration-fast),border-color var(--ntk-duration-fast)}
    .nav-icon{width:18px;height:18px;flex:0 0 18px;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
    .nav-item:hover,.widget-action:hover{background:var(--ntk-color-surface-raised);color:var(--ntk-color-text-primary)}
    .nav-item.active{border-color:rgb(59 130 246 / 20%);background:var(--ntk-color-accent-soft);color:var(--ntk-color-accent-hover);font-weight:650}
    .nav-indicator{width:7px;height:7px;margin-left:auto;border-radius:50%;background:var(--ntk-color-warning)}
    .sidebar-spacer{flex:1;min-height:28px}
    .sidebar-bottom{margin-top:18px;padding-top:12px;border-top:1px solid var(--ntk-color-border)}
    .widget-action{min-height:40px;font-size:11px}
    .external-mark{width:14px;height:14px;margin-left:auto;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round;color:var(--ntk-color-text-muted)}
    .sidebar button:focus-visible{outline:2px solid var(--ntk-color-focus);outline-offset:2px}
    @media(max-width:850px){:host{flex-basis:68px;min-width:68px}.sidebar{align-items:center;padding:14px 7px}.sidebar-brand{justify-content:center;margin:0 0 28px}.sidebar-brand img{width:38px}.brand-copy,.nav-section-label,.nav-item>span:not(.nav-indicator),.widget-action>span{display:none}.nav-list{width:100%}.nav-item,.widget-action{justify-content:center;padding:0}.sidebar-bottom{width:100%}}
    @media(max-height:560px){.sidebar{padding-top:12px;padding-bottom:10px}.sidebar-brand{margin-bottom:18px}.nav-item{min-height:38px}.sidebar-spacer{min-height:12px}.sidebar-bottom{margin-top:10px;padding-top:8px}}
  `]
})
export class NavRailComponent {
  @Input() activePage: AppPage = 'quick';
  @Input() stressActive = false;

  @Output() pageChange = new EventEmitter<AppPage>();
  @Output() toggleWidget = new EventEmitter<void>();

  setPage(page: AppPage): void {
    this.activePage = page;
    this.pageChange.emit(page);
  }
}
