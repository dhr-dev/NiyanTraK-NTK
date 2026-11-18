import { Injectable } from '@angular/core';

@Injectable({
  providedIn: 'root'
})
export class ActionOverlayService {
  active = false;
  message = '';
  private timer: any = null;

  show(message: string) {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.message = message;
    this.active = true;
  }

  async hide(minDurationMs = 300): Promise<void> {
    if (minDurationMs > 0) {
      await new Promise(r => {
        this.timer = setTimeout(r, minDurationMs);
      });
    }
    this.active = false;
    this.message = '';
    this.timer = null;
  }
}
