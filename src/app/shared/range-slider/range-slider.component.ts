import { Component, Input, Output, EventEmitter, OnChanges, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-range-slider',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="slider-container relative w-full h-[28px] flex items-center">
      <!-- Background Track -->
      <div class="absolute left-0 right-0 h-[3px] bg-[#2a2a2a] rounded-[2px] pointer-events-none"></div>
      
      <!-- Blue Fill Left of Thumb -->
      <div 
        class="absolute left-0 h-[3px] bg-accent-blue rounded-[2px] pointer-events-none" 
        [style.width.%]="percent"
      ></div>
      
      <!-- Hidden Range Input for Native Dragging/Events -->
      <input
        type="range"
        [min]="min"
        [max]="max"
        [step]="step"
        [value]="value"
        [disabled]="disabled"
        (input)="onInput($event)"
        class="native-slider absolute w-full h-full cursor-pointer z-20 opacity-0"
        [class.cursor-not-allowed]="disabled"
      />
      
      <!-- Visual Styled Thumb -->
      <div
        class="styled-thumb absolute pointer-events-none w-[12px] h-[12px] bg-accent-blue rounded-full z-10 transition-all duration-100 ease-out"
        [style.left.%]="percent"
        [class.opacity-40]="disabled"
      ></div>
    </div>
  `,
  styles:[`.slider-container{position:relative;min-height:32px;user-select:none}.slider-container>div:first-child{height:4px!important;border-radius:var(--ntk-radius-pill)!important;background:var(--ntk-color-border-strong)!important}.slider-container>div:nth-child(2){height:4px!important;border-radius:var(--ntk-radius-pill)!important;background:var(--ntk-color-accent)!important}
.styled-thumb{width:14px!important;height:14px!important;border:2px solid var(--ntk-color-surface);background:var(--ntk-color-accent)!important;box-shadow:0 0 0 1px rgb(59 130 246 / 35%),0 2px 7px rgb(0 0 0 / 25%);transition:transform var(--ntk-duration-fast),box-shadow var(--ntk-duration-fast)!important}.slider-container:hover .styled-thumb:not(.opacity-40){transform:translate(-50%,-50%) scale(1.12)}.native-slider{height:32px!important;cursor:pointer}.native-slider:focus-visible{outline:none}.native-slider:focus-visible~.styled-thumb{outline:2px solid var(--ntk-color-focus);outline-offset:4px}.native-slider:active~.styled-thumb:not(.opacity-40){transform:translate(-50%,-50%) scale(1.18)}.styled-thumb.opacity-40{box-shadow:none}
@media(prefers-reduced-motion:reduce){.slider-container *{transition-duration:.01ms!important}}`]
})
export class RangeSliderComponent implements OnChanges {
  @Input() min: number = 0;
  @Input() max: number = 100;
  @Input() step: number = 1;
  @Input() value: number = 0;
  @Input() disabled: boolean = false;
  
  @Output() valueChange = new EventEmitter<number>();

  percent: number = 0;

  ngOnChanges(changes: SimpleChanges) {
    this.calculatePercent();
  }

  onInput(event: any) {
    const val = Number(event.target.value);
    this.value = val;
    this.calculatePercent();
    this.valueChange.emit(val);
  }

  private calculatePercent() {
    if (this.max === this.min) {
      this.percent = 0;
      return;
    }
    const safeValue = Math.min(Math.max(this.value, this.min), this.max);
    this.percent = ((safeValue - this.min) / (this.max - this.min)) * 100;
  }
}
