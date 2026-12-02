import { Injectable } from '@angular/core';

export interface BrowserCapabilities {
  indexedDb: boolean;
  webWorkers: boolean;
  serviceWorker: boolean;
  fileSystemAccess: boolean;
  clipboardRead: boolean;
  clipboardWrite: boolean;
  offscreenCanvas: boolean;
  fullscreen: boolean;
  persistentStorage: boolean;
  webCrypto: boolean;
}

@Injectable({ providedIn: 'root' })
export class CapabilityService {
  readonly capabilities: BrowserCapabilities;

  constructor() {
    const hasWindow = typeof window !== 'undefined';
    const hasNav = typeof navigator !== 'undefined';
    const hasDoc = typeof document !== 'undefined';

    this.capabilities = {
      indexedDb: typeof indexedDB !== 'undefined',
      webWorkers: typeof Worker !== 'undefined',
      serviceWorker: hasNav && 'serviceWorker' in navigator,
      fileSystemAccess: hasWindow && 'showSaveFilePicker' in window,
      clipboardRead: hasNav && Boolean(navigator.clipboard?.read),
      clipboardWrite: hasNav && Boolean(navigator.clipboard?.writeText),
      offscreenCanvas: typeof OffscreenCanvas !== 'undefined',
      fullscreen: hasDoc && Boolean(document.documentElement?.requestFullscreen),
      persistentStorage: hasNav && Boolean(navigator.storage?.persist),
      webCrypto: typeof crypto !== 'undefined' && Boolean(crypto.subtle),
    };
  }
}
