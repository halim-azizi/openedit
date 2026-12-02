import { Injectable, signal } from '@angular/core';
import { EN_MESSAGES } from './en.messages';

@Injectable({ providedIn: 'root' })
export class I18nService {
  readonly locale = signal<string>(
    typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en-US',
  );
  readonly direction = signal<'ltr' | 'rtl'>('ltr');

  private readonly catalogs = new Map<string, Record<string, string>>([['en', EN_MESSAGES]]);

  registerCatalog(langPrefix: string, catalog: Record<string, string>): void {
    this.catalogs.set(langPrefix.toLowerCase(), catalog);
  }

  t(key: string, params?: Record<string, string | number>): string {
    const langPrefix = this.locale().split('-')[0].toLowerCase();
    const activeCatalog = this.catalogs.get(langPrefix) ?? EN_MESSAGES;
    let template = activeCatalog[key] ?? EN_MESSAGES[key] ?? key;
    if (params) {
      for (const [paramKey, value] of Object.entries(params)) {
        template = template.replaceAll(`{${paramKey}}`, String(value));
      }
    }
    return template;
  }

  formatFileSize(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    const units = ['KB', 'MB', 'GB'];
    let value = bytes / 1024;
    let unitIndex = 0;
    while (value >= 1024 && unitIndex < units.length - 1) {
      value /= 1024;
      unitIndex += 1;
    }
    return `${this.formatNumber(value, value < 10 ? 1 : 0)} ${units[unitIndex]}`;
  }

  formatNumber(value: number, maxFractionDigits = 0): string {
    return new Intl.NumberFormat(this.locale(), {
      maximumFractionDigits: maxFractionDigits,
    }).format(value);
  }

  formatPercent(ratio: number): string {
    return new Intl.NumberFormat(this.locale(), {
      style: 'percent',
      maximumFractionDigits: 0,
    }).format(ratio);
  }

  formatDateTime(timestamp: number | Date): string {
    const date = timestamp instanceof Date ? timestamp : new Date(timestamp);
    return new Intl.DateTimeFormat(this.locale(), {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  }

  formatRelativeTime(timestamp: number): string {
    const diffSeconds = Math.round((timestamp - Date.now()) / 1000);
    const abs = Math.abs(diffSeconds);
    if (abs < 45) return 'Just now';
    const rtf = new Intl.RelativeTimeFormat(this.locale(), { numeric: 'auto' });
    if (abs < 3600) return rtf.format(Math.round(diffSeconds / 60), 'minute');
    if (abs < 86400) return rtf.format(Math.round(diffSeconds / 3600), 'hour');
    return rtf.format(Math.round(diffSeconds / 86400), 'day');
  }
}
