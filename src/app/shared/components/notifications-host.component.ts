import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NotificationService } from '../../core/services/notification.service';
import { IconComponent } from './icon.component';

@Component({
  selector: 'oe-notifications-host',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .toast-stack {
        position: fixed;
        right: 16px;
        bottom: 16px;
        z-index: 1200;
        display: flex;
        flex-direction: column;
        gap: 10px;
        max-width: min(420px, calc(100vw - 32px));
        pointer-events: none;
      }
      .toast {
        pointer-events: auto;
        display: flex;
        align-items: flex-start;
        gap: 10px;
        padding: 12px 14px;
        border-radius: var(--oe-radius-md);
        background: var(--oe-surface-elevated);
        border: 1px solid var(--oe-border);
        border-left-width: 4px;
        box-shadow: var(--oe-shadow-lg);
        color: var(--oe-text);
      }
      .toast--info {
        border-left-color: var(--oe-info);
      }
      .toast--success {
        border-left-color: var(--oe-success);
      }
      .toast--warning {
        border-left-color: var(--oe-warning);
      }
      .toast--error {
        border-left-color: var(--oe-danger);
      }
      .toast-body {
        flex: 1 1 auto;
        min-width: 0;
      }
      .toast-title {
        font-weight: 600;
        font-size: 13px;
        margin: 0;
      }
      .toast-msg {
        margin: 3px 0 0;
        font-size: 12.5px;
        color: var(--oe-text-secondary);
        word-break: break-word;
      }
      .toast-details {
        margin-top: 8px;
        padding: 8px;
        border-radius: var(--oe-radius-sm);
        background: var(--oe-bg-subtle);
        font-family: var(--oe-font-mono);
        font-size: 11px;
        max-height: 120px;
        overflow: auto;
        white-space: pre-wrap;
        word-break: break-all;
      }
      .details-toggle {
        margin-top: 6px;
        background: none;
        border: none;
        padding: 0;
        color: var(--oe-primary);
        font-size: 12px;
        cursor: pointer;
        text-decoration: underline;
      }
    `,
  ],
  template: `
    <div class="toast-stack" role="region" aria-label="Notifications" aria-live="polite">
      @for (item of notifications.notifications(); track item.id) {
        <div
          class="toast"
          [class]="'toast toast--' + item.severity"
          [attr.role]="item.severity === 'error' ? 'alert' : 'status'"
        >
          <oe-icon
            [name]="
              item.severity === 'success'
                ? 'check'
                : item.severity === 'warning' || item.severity === 'error'
                  ? 'warning'
                  : 'info'
            "
            [size]="18"
          />
          <div class="toast-body">
            <p class="toast-title">{{ item.title }}</p>
            @if (item.message) {
              <p class="toast-msg">{{ item.message }}</p>
            }
            @if (item.technicalDetails) {
              <button type="button" class="details-toggle" (click)="toggleDetails(item.id)">
                {{
                  expandedIds().has(item.id) ? 'Hide technical details' : 'Show technical details'
                }}
              </button>
              @if (expandedIds().has(item.id)) {
                <pre class="toast-details">{{ item.technicalDetails }}</pre>
              }
            }
          </div>
          <button
            type="button"
            class="oe-btn oe-btn--ghost oe-btn--icon oe-btn--sm"
            aria-label="Dismiss notification"
            (click)="notifications.dismiss(item.id)"
          >
            <oe-icon name="close" [size]="14" />
          </button>
        </div>
      }
    </div>
  `,
})
export class NotificationsHostComponent {
  readonly notifications = inject(NotificationService);
  readonly expandedIds = signal<Set<string>>(new Set());

  toggleDetails(id: string): void {
    this.expandedIds.update((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
}
