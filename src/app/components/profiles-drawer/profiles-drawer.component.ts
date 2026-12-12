import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-profiles-drawer',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="profiles-drawer" [class.profiles-drawer--open]="open" [class.profiles-drawer--non-sticky]="!isSticky">
      <div class="drawer-cards-wrapper" (mouseenter)="checkOverflow(cardsContainer)">
        <button *ngIf="hasOverflow" class="scroll-btn scroll-btn--left" (click)="cardsContainer.scrollBy({ left: -240, behavior: 'smooth' })" title="Scroll left">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" width="14" height="14">
            <path stroke-linecap="round" stroke-linejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
          </svg>
        </button>
        <div #cardsContainer class="drawer-cards">
          <div *ngFor="let p of profiles"
            class="drawer-card"
            [class.drawer-card--active]="currentProfile === p.name"
            (click)="selectProfile.emit(p.name)"
          >
            <div class="drawer-card-header">
              <span class="drawer-card-name">{{ p.label }}</span>
              <div class="drawer-card-actions">
                <button class="pin-preset-btn" [class.pin-preset-btn--pinned]="p.isPinned" (click)="onTogglePin($event, p.name)" [title]="p.isPinned ? 'Unpin from Widget' : 'Pin to Widget'">
                  📌
                </button>
                <button *ngIf="p.isCustom" class="delete-preset-btn" (click)="onDelete($event, p.name)" title="Delete custom preset">🗑️</button>
              </div>
            </div>
            <div class="drawer-card-spec">{{ p.powerLimit }}W · {{ p.tempLimit }}°C · {{ p.fanLabel }}</div>
          </div>
          <div class="drawer-card"
            [class.drawer-card--active]="currentProfile === 'custom'"
            (click)="onCustomCardClick()"
          >
            <ng-container *ngIf="currentProfile !== 'custom'; else customInputForm">
              <div class="drawer-card-name">+ Custom</div>
              <div class="drawer-card-spec">Manual</div>
            </ng-container>
            <ng-template #customInputForm>
              <div class="custom-form" (click)="$event.stopPropagation()">
                <input
                  type="text"
                  class="custom-preset-input"
                  placeholder="Preset Name"
                  [(ngModel)]="customPresetName"
                  (keydown.enter)="onSaveCustom()"
                  #customInput
                />
                <button class="custom-save-btn" (click)="onSaveCustom()">
                  Save
                </button>
              </div>
            </ng-template>
          </div>
        </div>
        <button *ngIf="hasOverflow" class="scroll-btn scroll-btn--right" (click)="cardsContainer.scrollBy({ left: 240, behavior: 'smooth' })" title="Scroll right">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" width="14" height="14">
            <path stroke-linecap="round" stroke-linejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
          </svg>
        </button>
      </div>
    </div>
  `,
  styles: [`:host{display:block;width:100%;min-width:0}
.profiles-drawer{width:100%;min-width:0;margin:0!important;padding:0!important;overflow:visible;opacity:1;max-height:none;background:transparent}
.profiles-drawer--open{margin:0!important;padding:0!important}
.drawer-cards-wrapper{position:relative;width:100%;min-width:0}
.drawer-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));grid-auto-flow:row;gap:12px;width:100%;padding:2px 1px 8px;overflow:visible}
.drawer-card{display:flex;min-width:0;min-height:92px;flex-direction:column;justify-content:space-between;gap:13px;padding:13px 14px;border:1px solid var(--ntk-color-border);border-radius:var(--ntk-radius-lg);background:var(--ntk-color-surface);cursor:pointer;transition:border-color var(--ntk-duration-fast),background var(--ntk-duration-fast),transform var(--ntk-duration-fast)}
.drawer-card:hover{border-color:var(--ntk-color-border-strong);background:var(--ntk-color-surface-raised);transform:translateY(-1px)}
.drawer-card--active{border-color:rgb(59 130 246 / 55%);background:var(--ntk-color-accent-soft);box-shadow:inset 0 0 0 1px rgb(59 130 246 / 10%)}
.drawer-card-header{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
.drawer-card-name{overflow:hidden;min-width:0;color:var(--ntk-color-text-primary);font-size:var(--ntk-text-sm);font-weight:650;text-overflow:ellipsis;white-space:nowrap}
.drawer-card-spec{overflow:hidden;margin-top:auto;color:var(--ntk-color-text-muted);font-family:var(--ntk-font-mono);font-size:10px;font-variant-numeric:tabular-nums;text-overflow:ellipsis;white-space:nowrap}
.drawer-card--active .drawer-card-spec{color:var(--ntk-color-accent-hover)}
.drawer-card-actions{display:flex;align-items:center;gap:4px;flex:0 0 auto}
.pin-preset-btn,.delete-preset-btn{display:flex;align-items:center;justify-content:center;width:26px;height:26px;padding:0;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--ntk-color-text-muted);font-size:12px;cursor:pointer;filter:none}
.pin-preset-btn:hover,.pin-preset-btn--pinned{border-color:var(--ntk-color-border);background:var(--ntk-color-surface-raised);color:var(--ntk-color-accent-hover)}
.delete-preset-btn:hover{background:rgb(239 68 68 / 9%);color:var(--ntk-color-danger)}
.custom-form{display:flex;flex-direction:column;gap:7px;width:100%;min-width:0}
.custom-preset-input{width:100%;min-width:0;padding:7px 9px;border:1px solid var(--ntk-color-border-strong);border-radius:var(--ntk-radius-sm);background:var(--ntk-color-surface-inset);color:var(--ntk-color-text-primary);font-size:var(--ntk-text-xs)}
.custom-preset-input:focus{border-color:var(--ntk-color-accent);outline:2px solid var(--ntk-color-accent-soft)}
.custom-save-btn{min-height:28px;border:1px solid rgb(59 130 246 / 25%);border-radius:var(--ntk-radius-sm);background:var(--ntk-color-accent);color:white;font-size:var(--ntk-text-xs);font-weight:650;cursor:pointer}
.scroll-btn{display:none}
@media(max-width:460px){.drawer-cards{grid-template-columns:minmax(0,1fr)}.drawer-card{min-height:82px}}`]
})
export class ProfilesDrawerComponent {
  @Input() open: boolean = false;
  @Input() currentProfile: string = '';
  @Input() profiles: any[] = [];
  @Input() isSticky: boolean = true;
  @Output() selectProfile = new EventEmitter<string>();
  @Output() savePreset = new EventEmitter<string>();
  @Output() deletePreset = new EventEmitter<string>();
  @Output() togglePin = new EventEmitter<string>();

  hasOverflow = false;
  customPresetName: string = '';

  onDelete(event: Event, name: string) {
    event.stopPropagation();
    this.deletePreset.emit(name);
  }

  onTogglePin(event: Event, name: string) {
    event.stopPropagation();
    this.togglePin.emit(name);
  }

  checkOverflow(el: HTMLElement) {
    this.hasOverflow = el.scrollWidth > el.clientWidth;
  }

  onCustomCardClick() {
    if (this.currentProfile !== 'custom') {
      this.selectProfile.emit('custom');
      this.customPresetName = '';
    }
  }

  onSaveCustom() {
    const trimmed = this.customPresetName.trim();
    if (trimmed) {
      this.savePreset.emit(trimmed);
      this.customPresetName = '';
    }
  }
}
