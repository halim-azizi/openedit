import { ErrorHandler, Injectable, inject } from '@angular/core';
import { NotificationService } from '../services/notification.service';

@Injectable({ providedIn: 'root' })
export class GlobalErrorHandler implements ErrorHandler {
  private readonly notifications = inject(NotificationService);

  handleError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    const details = error instanceof Error ? (error.stack ?? error.message) : String(error);

    // Keep diagnostics strictly local to browser console; never transmit anywhere.
    console.error('[OpenEdit Error]', error);

    // Avoid flooding user with harmless ResizeObserver notifications
    if (message.includes('ResizeObserver loop')) {
      return;
    }

    this.notifications.error(
      'An unexpected error occurred',
      'Your current document remains in memory. You may continue editing or export a backup copy.',
      details,
    );
  }
}
