import { Injectable, inject, signal } from '@angular/core';
import { SECURITY_LIMITS } from '../configuration/app-config';
import { BinaryAssetRecord, DocumentSession, SaveStatus } from '../models/document.models';
import { PersistenceService } from '../persistence/persistence.service';

export interface AutosavePayload {
  session: DocumentSession;
  assets?: BinaryAssetRecord[];
}

@Injectable({ providedIn: 'root' })
export class AutosaveService {
  private readonly persistence = inject(PersistenceService);

  readonly status = signal<SaveStatus>('idle');
  readonly lastSavedAt = signal<number | null>(null);
  readonly lastError = signal<string | null>(null);

  private timer: ReturnType<typeof setTimeout> | null = null;
  private pendingProducer: (() => AutosavePayload | null) | null = null;
  private revisionCounter = 0;
  private mutationSeq = 0;

  markUnsaved(): void {
    this.mutationSeq += 1;
    if (this.persistence.settings().sessionOnlyMode) {
      this.status.set('session-only');
    } else {
      this.status.set('unsaved');
    }
  }

  markDownloaded(): void {
    this.status.set('downloaded');
  }

  nextRevision(): number {
    this.revisionCounter += 1;
    return this.revisionCounter;
  }

  schedule(
    producer: () => AutosavePayload | null,
    debounceMs = SECURITY_LIMITS.autosaveDebounceMs,
  ): void {
    this.mutationSeq += 1;
    this.pendingProducer = producer;
    if (this.persistence.settings().sessionOnlyMode) {
      this.status.set('session-only');
      return;
    }
    this.status.set('unsaved');
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flushNow();
    }, debounceMs);
  }

  async flushNow(explicitProducer?: () => AutosavePayload | null): Promise<boolean> {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const producer = explicitProducer ?? this.pendingProducer;
    this.pendingProducer = null;

    if (!producer) return false;
    if (this.persistence.settings().sessionOnlyMode) {
      this.status.set('session-only');
      return false;
    }

    const payload = producer();
    if (!payload) return false;

    const capturedSeq = this.mutationSeq;
    this.status.set('saving');
    this.lastError.set(null);

    try {
      const saved = await this.persistence.saveSession(payload.session, payload.assets);
      // Only mark saved-browser if no newer edit occurred while this async save was in flight
      if (this.mutationSeq === capturedSeq && this.timer === null) {
        if (saved) {
          this.lastSavedAt.set(Date.now());
          this.status.set('saved-browser');
        } else {
          this.status.set('session-only');
        }
      }
      return saved;
    } catch (err) {
      const message =
        err instanceof DOMException && err.name === 'QuotaExceededError'
          ? 'Browser storage quota exceeded. Export your document to disk and clear unused sessions.'
          : err instanceof Error
            ? err.message
            : 'Unable to save session to browser storage.';
      this.lastError.set(message);
      this.status.set('error');
      return false;
    }
  }

  cancelPending(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pendingProducer = null;
  }

  reset(): void {
    this.cancelPending();
    this.status.set('idle');
    this.lastSavedAt.set(null);
    this.lastError.set(null);
  }
}
