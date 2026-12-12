import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-toggle',
  standalone: true,
  imports: [CommonModule],
  template: `
    <button
      type="button"
      (click)="toggle()"
      class="toggle-container relative inline-flex h-[14px] w-[28px] shrink-0 cursor-pointer rounded-full border-transparent transition-colors duration-150 ease-in-out focus:outline-none"
      [ngClass]="on ? 'bg-accent-blue' : 'bg-[#2a2a2a]'"
    >
      <span
        class="pointer-events-none inline-block h-[10px] w-[10px] transform rounded-full bg-white transition duration-150 ease-in-out"
        [ngClass]="on ? 'translate-x-[16px]' : 'translate-x-[2px]'"
        style="margin-top: 2px;"
      ></span>
    </button>
  `,
  styles:[`.toggle-container{width:38px!important;height:22px!important;min-width:38px;align-items:center;border:1px solid var(--ntk-color-border-strong)!important;background:var(--ntk-color-surface-inset)!important;transition:background var(--ntk-duration-fast),border-color var(--ntk-duration-fast)!important}.toggle-container.bg-accent-blue{border-color:var(--ntk-color-accent)!important;background:var(--ntk-color-accent)!important}.toggle-container span{width:14px!important;height:14px!important;margin-top:0!important;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgb(0 0 0 / 28%);transition:translate var(--ntk-duration-fast)!important}.toggle-container span.translate-x-\\[2px\\]{transform:translateX(3px)!important}.toggle-container span.translate-x-\\[16px\\]{transform:translateX(19px)!important}.toggle-container:focus-visible{outline:2px solid var(--ntk-color-focus)!important;outline-offset:3px}
@media(prefers-reduced-motion:reduce){.toggle-container,.toggle-container span{transition:none!important}}`]
})
export class ToggleComponent {
  @Input() on: boolean = false;
  @Output() onChange = new EventEmitter<boolean>();

  toggle() {
    this.onChange.emit(!this.on);
  }
}
