import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-selectable-card',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div
      (click)="select()"
      class="selectable-card cursor-pointer transition-all duration-150 ease-in-out border border-[#222] select-none text-left"
      [ngClass]="active ? 'bg-[#141e2a] border-l-2 border-l-accent-blue rounded-r-[4px] rounded-l-none' : 'bg-[#1a1a1a] rounded-[4px]'"
    >
      <ng-content></ng-content>
    </div>
  `,
  styles:[`.selectable-card{min-width:0;overflow:hidden;border:1px solid var(--ntk-color-border)!important;border-radius:var(--ntk-radius-md)!important;background:var(--ntk-color-surface-inset)!important;color:var(--ntk-color-text-primary);transition:background var(--ntk-duration-fast),border-color var(--ntk-duration-fast),box-shadow var(--ntk-duration-fast)!important}
.selectable-card:hover{border-color:var(--ntk-color-border-strong)!important;background:var(--ntk-color-surface-raised)!important}.selectable-card.bg-\\[\\#141e2a\\]{border-color:rgb(59 130 246 / 38%)!important;border-left:3px solid var(--ntk-color-accent)!important;background:var(--ntk-color-accent-soft)!important;border-radius:var(--ntk-radius-md)!important;box-shadow:inset 0 0 0 1px rgb(59 130 246 / 8%)}.selectable-card:focus-within{outline:2px solid var(--ntk-color-focus);outline-offset:2px}
@media(prefers-reduced-motion:reduce){.selectable-card{transition:none!important}}`]
})
export class SelectableCardComponent {
  @Input() active: boolean = false;
  @Output() cardClick = new EventEmitter<void>();

  select() {
    this.cardClick.emit();
  }
}
