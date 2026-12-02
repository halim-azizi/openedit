import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Injectable, inject, signal } from '@angular/core';
import { AppNotification } from '../models/document.models';

@Injectable({ providedIn: 'root' })
export class NotificationService {
  private readonly liveAnnouncer = inject(LiveAnnouncer);
  readonly notifications = signal<AppNotification[]>([]);

  notify(
    severity: AppNotification['severity'],
    title: string,
    message?: string,
    options?: { durationMs?: number; technicalDetails?: string },
  ): string {
    const id = `notif_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const durationMs = options?.durationMs ?? (severity === 'error' ? 9000 : 4500);
    const entry: AppNotification = {
      id,
      severity,
      title,
      message,
      technicalDetails: options?.technicalDetails,
      durationMs,
      timestamp: Date.now(),
    };

    this.notifications.update((list) => [...list.slice(-4), entry]);
    void this.liveAnnouncer.announce(
      message ? `${title}. ${message}` : title,
      severity === 'error' ? 'assertive' : 'polite',
    );

    if (durationMs > 0) {
      setTimeout(() => this.dismiss(id), durationMs);
    }
    return id;
  }

  info(title: string, message?: string): string {
    return this.notify('info', title, message);
  }

  success(title: string, message?: string): string {
    return this.notify('success', title, message);
  }

  warning(title: string, message?: string, technicalDetails?: string): string {
    return this.notify('warning', title, message, { durationMs: 7000, technicalDetails });
  }

  error(title: string, message?: string, technicalDetails?: string): string {
    return this.notify('error', title, message, { durationMs: 10000, technicalDetails });
  }

  dismiss(id: string): void {
    this.notifications.update((list) => list.filter((n) => n.id !== id));
  }

  clearAll(): void {
    this.notifications.set([]);
  }
}
