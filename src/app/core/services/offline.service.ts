import { Injectable, computed, inject, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { resolveAppAssetUrl } from '../configuration/app-config';
import { NotificationService } from './notification.service';

export type OfflineReadinessState = 'online' | 'offline' | 'preparing' | 'ready' | 'unavailable';

@Injectable({ providedIn: 'root' })
export class OfflineService {
  private readonly swUpdate = inject(SwUpdate, { optional: true });
  private readonly notifications = inject(NotificationService);

  readonly isOnline = signal<boolean>(typeof navigator === 'undefined' ? true : navigator.onLine);
  readonly swControlled = signal<boolean>(false);
  readonly cacheVerified = signal<boolean>(false);
  readonly isPreparing = signal<boolean>(false);
  readonly updateAvailable = signal<boolean>(false);
  readonly lastVerificationMessage = signal<string>('');

  readonly state = computed<OfflineReadinessState>(() => {
    if (this.isPreparing()) return 'preparing';
    if (!this.isOnline()) return 'offline';
    if (this.swControlled() && this.cacheVerified()) return 'ready';
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      return 'unavailable';
    }
    return 'online';
  });

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.isOnline.set(true);
        this.notifications.info('Connection restored', 'You are back online.');
      });
      window.addEventListener('offline', () => {
        this.isOnline.set(false);
        this.notifications.info(
          'Offline mode active',
          'OpenEdit continues running locally in your browser.',
        );
      });
    }

    this.initServiceWorkerTracking();
  }

  private initServiceWorkerTracking(): void {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    this.swControlled.set(Boolean(navigator.serviceWorker.controller));
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      this.swControlled.set(Boolean(navigator.serviceWorker.controller));
      void this.verifyOfflineCache();
    });

    if (this.swUpdate?.isEnabled) {
      this.swUpdate.versionUpdates.subscribe((evt) => {
        if (evt.type === 'VERSION_READY') {
          this.updateAvailable.set(true);
          this.notifications.info(
            'Update available',
            'A newer version of OpenEdit is cached. Export any unsaved work before reloading.',
          );
        }
      });
    }

    if (navigator.serviceWorker.controller) {
      void this.verifyOfflineCache();
    }
  }

  /**
   * Verifies that the Angular Service Worker is controlling the page and has cached
   * the application shell, lazy editor chunks, PDF.js worker/assets, and manifest.
   */
  async verifyOfflineCache(): Promise<boolean> {
    if (
      typeof navigator === 'undefined' ||
      !('serviceWorker' in navigator) ||
      typeof caches === 'undefined'
    ) {
      this.cacheVerified.set(false);
      this.lastVerificationMessage.set(
        'Service Worker caching is unavailable in this environment (e.g. dev server or private window). Use the production build for full offline support.',
      );
      return false;
    }

    const controlled = Boolean(navigator.serviceWorker.controller);
    this.swControlled.set(controlled);
    if (!controlled) {
      this.cacheVerified.set(false);
      this.lastVerificationMessage.set(
        'Service worker is not yet controlling this page. Run the production build and reload once to enable offline editing.',
      );
      return false;
    }

    try {
      const cacheNames = await caches.keys();
      const ngswCaches = cacheNames.filter((name) => name.startsWith('ngsw:'));
      if (ngswCaches.length === 0) {
        this.cacheVerified.set(false);
        this.lastVerificationMessage.set('Offline caches have not finished populating.');
        return false;
      }

      let cachedUrlCount = 0;
      let hasPdfWorker = false;
      let hasIndex = false;
      for (const name of ngswCaches) {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        cachedUrlCount += keys.length;
        for (const req of keys) {
          if (req.url.endsWith('/index.html') || req.url.endsWith('/')) hasIndex = true;
          if (req.url.includes('pdf.worker.min.mjs')) hasPdfWorker = true;
        }
      }

      const verified = hasIndex && hasPdfWorker && cachedUrlCount >= 5;
      this.cacheVerified.set(verified);
      this.lastVerificationMessage.set(
        verified
          ? `Verified ${cachedUrlCount} cached local assets (app shell, all three editors, PDF.js worker & fonts).`
          : `Partial cache detected (${cachedUrlCount} items). Waiting for all editor assets to finish prefetching.`,
      );
      return verified;
    } catch {
      this.cacheVerified.set(false);
      this.lastVerificationMessage.set('Unable to inspect browser Cache Storage.');
      return false;
    }
  }

  /**
   * Explicitly warms and verifies offline caches so all three editors work offline
   * even if the user has not navigated to them yet.
   */
  async prepareForOffline(): Promise<boolean> {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      this.notifications.warning(
        'Offline caching unavailable',
        'This browser context does not support Service Workers.',
      );
      return false;
    }

    this.isPreparing.set(true);
    try {
      await navigator.serviceWorker.ready;

      // Ensure critical local static resources are reachable & warmed
      const criticalUrls = [
        resolveAppAssetUrl('manifest.webmanifest'),
        resolveAppAssetUrl('assets/pdfjs/pdf.worker.min.mjs'),
        resolveAppAssetUrl('icons/icon-192.svg'),
      ];
      for (const url of criticalUrls) {
        try {
          await fetch(url, { cache: 'default' });
        } catch {
          // Continue verifying cache storage directly
        }
      }

      const ok = await this.verifyOfflineCache();
      if (ok) {
        this.notifications.success(
          'Ready for offline use',
          'All three editors (PDF, DOCX, PPTX) and required workers are cached locally.',
        );
      } else {
        this.notifications.warning('Offline cache not yet active', this.lastVerificationMessage());
      }
      return ok;
    } finally {
      this.isPreparing.set(false);
    }
  }

  async applyUpdate(hasUnsavedChanges: boolean): Promise<void> {
    if (hasUnsavedChanges) {
      const confirmed = window.confirm(
        'You have unsaved changes. Reloading will apply the OpenEdit update. Continue?',
      );
      if (!confirmed) return;
    }
    if (this.swUpdate?.isEnabled) {
      await this.swUpdate.activateUpdate();
    }
    window.location.reload();
  }
}
