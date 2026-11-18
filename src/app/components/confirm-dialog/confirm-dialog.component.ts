import { Component, Input, Output, EventEmitter, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-confirm-dialog',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="confirm-backdrop" *ngIf="isOpen" (click)="onCancel()" role="dialog" aria-modal="true">
      <div class="confirm-card" [class.confirm-card--danger]="danger" (click)="$event.stopPropagation()">
        
        <!-- Header with Glowing Icon -->
        <div class="confirm-header">
          <div class="icon-bubble" [class.icon-bubble--danger]="danger">
            <svg *ngIf="danger" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="dialog-icon">
              <path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
            <svg *ngIf="!danger" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="dialog-icon">
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="12" y1="8" x2="12" y2="12"></line>
              <line x1="12" y1="16" x2="12.01" y2="16"></line>
            </svg>
          </div>
          <div class="header-text">
            <h3 class="dialog-title">{{ title || 'Confirmation' }}</h3>
            <span class="dialog-subtitle" *ngIf="danger">Destructive Action</span>
          </div>
        </div>

        <!-- Body Message -->
        <div class="confirm-body">
          <p class="dialog-message">{{ message }}</p>
        </div>

        <!-- Footer Actions -->
        <div class="confirm-footer">
          <button type="button" class="btn btn-cancel" (click)="onCancel()">
            {{ cancelText || 'Cancel' }}
          </button>
          <button type="button" class="btn btn-confirm" [class.btn-danger]="danger" (click)="onConfirm()">
            {{ confirmText || 'Confirm' }}
          </button>
        </div>

      </div>
    </div>
  `,
  styles: [`
    .confirm-backdrop {
      position: fixed;
      inset: 0;
      z-index: 99995;
      background: rgba(8, 8, 12, 0.76);
      backdrop-filter: blur(14px) saturate(120%);
      display: flex;
      align-items: center;
      justify-content: center;
      animation: backdrop-fade 150ms ease-out;
      user-select: none;
    }

    @keyframes backdrop-fade {
      from { opacity: 0; }
      to { opacity: 1; }
    }

    .confirm-card {
      position: relative;
      width: 400px;
      max-width: 90vw;
      background: rgba(20, 22, 28, 0.96);
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 14px;
      padding: 22px 24px 20px;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.85),
                  0 0 1px 1px rgba(255, 255, 255, 0.05);
      animation: card-pop 180ms cubic-bezier(0.16, 1, 0.3, 1);
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    .confirm-card--danger {
      border-color: rgba(239, 68, 68, 0.35);
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.85),
                  0 0 24px rgba(239, 68, 68, 0.15);
    }

    @keyframes card-pop {
      from { opacity: 0; transform: scale(0.92) translateY(10px); }
      to { opacity: 1; transform: scale(1) translateY(0); }
    }

    .confirm-header {
      display: flex;
      align-items: center;
      gap: 14px;
    }

    .icon-bubble {
      width: 40px;
      height: 40px;
      border-radius: 10px;
      background: rgba(59, 130, 246, 0.15);
      border: 1px solid rgba(59, 130, 246, 0.3);
      display: flex;
      align-items: center;
      justify-content: center;
      color: #60a5fa;
      flex-shrink: 0;
    }

    .icon-bubble--danger {
      background: rgba(239, 68, 68, 0.15);
      border-color: rgba(239, 68, 68, 0.35);
      color: #ef4444;
      box-shadow: 0 0 14px rgba(239, 68, 68, 0.2);
    }

    .dialog-icon {
      width: 20px;
      height: 20px;
    }

    .header-text {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .dialog-title {
      margin: 0;
      font-size: 16px;
      font-weight: 700;
      color: #ffffff;
      letter-spacing: -0.01em;
    }

    .dialog-subtitle {
      font-size: 11px;
      font-weight: 600;
      color: #f87171;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .confirm-body {
      padding: 2px 0 6px;
    }

    .dialog-message {
      margin: 0;
      font-size: 13.5px;
      color: #cbd5e1;
      line-height: 1.5;
    }

    .confirm-footer {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 10px;
      padding-top: 4px;
    }

    .btn {
      padding: 8px 16px;
      border-radius: 8px;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      transition: all 150ms ease;
      border: 1px solid transparent;
      outline: none;
    }

    .btn-cancel {
      background: rgba(255, 255, 255, 0.06);
      color: #94a3b8;
      border-color: rgba(255, 255, 255, 0.1);
    }

    .btn-cancel:hover {
      background: rgba(255, 255, 255, 0.12);
      color: #ffffff;
    }

    .btn-confirm {
      background: #2563eb;
      color: #ffffff;
      box-shadow: 0 4px 14px rgba(37, 99, 235, 0.35);
    }

    .btn-confirm:hover {
      background: #1d4ed8;
      box-shadow: 0 4px 18px rgba(37, 99, 235, 0.5);
    }

    .btn-danger {
      background: #dc2626;
      box-shadow: 0 4px 14px rgba(220, 38, 38, 0.35);
    }

    .btn-danger:hover {
      background: #b91c1c;
      box-shadow: 0 4px 18px rgba(220, 38, 38, 0.5);
    }
  `]
})
export class ConfirmDialogComponent {
  @Input() isOpen = false;
  @Input() title = 'Confirmation';
  @Input() message = '';
  @Input() confirmText = 'Confirm';
  @Input() cancelText = 'Cancel';
  @Input() danger = false;

  @Output() confirmed = new EventEmitter<void>();
  @Output() cancelled = new EventEmitter<void>();

  onConfirm() {
    this.confirmed.emit();
  }

  onCancel() {
    this.cancelled.emit();
  }

  @HostListener('window:keydown.escape')
  onEscape() {
    if (this.isOpen) {
      this.onCancel();
    }
  }

  @HostListener('window:keydown.enter')
  onEnter() {
    if (this.isOpen) {
      this.onConfirm();
    }
  }
}
