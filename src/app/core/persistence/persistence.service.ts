import { Injectable, signal } from '@angular/core';
import { IDBPDatabase } from 'idb';
import {
  DEFAULT_APP_SETTINGS,
  PERSISTENCE_DB_NAME,
  PERSISTENCE_SCHEMA_VERSION,
} from '../configuration/app-config';
import {
  AppSettings,
  BinaryAssetRecord,
  DocumentSession,
  RecentDocument,
} from '../models/document.models';
import { OpenEditDbSchema, openOpenEditDatabase } from './persistence-db';

export interface StorageUsageInfo {
  supported: boolean;
  usageBytes: number;
  quotaBytes: number;
  sessionCount: number;
  blobCount: number;
}

@Injectable({ providedIn: 'root' })
export class PersistenceService {
  readonly settings = signal<AppSettings>({ ...DEFAULT_APP_SETTINGS });
  readonly recentDocuments = signal<RecentDocument[]>([]);
  readonly isAvailable = signal<boolean>(typeof indexedDB !== 'undefined');

  private dbPromise: Promise<IDBPDatabase<OpenEditDbSchema>> | null = null;
  private readonly latestRevisionBySession = new Map<string, number>();

  constructor() {
    if (typeof indexedDB !== 'undefined') {
      void this.initialize();
    }
  }

  private getDb(): Promise<IDBPDatabase<OpenEditDbSchema>> {
    if (!this.dbPromise) {
      this.dbPromise = openOpenEditDatabase(PERSISTENCE_DB_NAME);
    }
    return this.dbPromise;
  }

  async initialize(): Promise<void> {
    if (typeof indexedDB === 'undefined') {
      this.isAvailable.set(false);
      return;
    }
    try {
      const db = await this.getDb();
      const storedSettings = await db.get('settings', 'app-settings');
      if (storedSettings) {
        this.settings.set({ ...DEFAULT_APP_SETTINGS, ...storedSettings });
      }
      await this.refreshRecentDocuments();
      this.isAvailable.set(true);
    } catch {
      this.isAvailable.set(false);
    }
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const merged: AppSettings = { ...this.settings(), ...patch };
    this.settings.set(merged);
    if (typeof indexedDB !== 'undefined') {
      try {
        const db = await this.getDb();
        await db.put('settings', merged, 'app-settings');
      } catch {
        // Keep in-memory settings even if IndexedDB is blocked in private mode
      }
    }
    return merged;
  }

  /**
   * Saves a document session with monotonic revision guard to prevent stale autosave overwrites.
   */
  async saveSession(session: DocumentSession, assets?: BinaryAssetRecord[]): Promise<boolean> {
    if (this.settings().sessionOnlyMode || session.isSessionOnly) {
      return false;
    }
    if (typeof indexedDB === 'undefined') {
      return false;
    }

    const prevRev = this.latestRevisionBySession.get(session.id) ?? -1;
    if (session.revision < prevRev) {
      // Stale autosave write — ignore safely
      return false;
    }
    this.latestRevisionBySession.set(session.id, session.revision);

    const db = await this.getDb();
    const record: DocumentSession = {
      ...session,
      schemaVersion: PERSISTENCE_SCHEMA_VERSION,
      updatedAt: Date.now(),
    };

    const tx = db.transaction(['sessions', 'blobs'], 'readwrite');
    await tx.objectStore('sessions').put(record);

    if (assets && assets.length > 0) {
      const blobStore = tx.objectStore('blobs');
      for (const asset of assets) {
        await blobStore.put({
          ...asset,
          // Clone buffer safely so caller detachment never breaks storage
          data: asset.data.slice(0),
          updatedAt: Date.now(),
        });
      }
    }

    await tx.done;
    await this.refreshRecentDocuments();
    return true;
  }

  async loadSession(
    sessionId: string,
  ): Promise<{ session: DocumentSession; blobs: Map<string, BinaryAssetRecord> } | null> {
    if (typeof indexedDB === 'undefined') return null;
    const db = await this.getDb();
    const session = await db.get('sessions', sessionId);
    if (!session) return null;

    const blobRecords = await db.getAllFromIndex('blobs', 'by-sessionId', sessionId);
    const blobs = new Map<string, BinaryAssetRecord>();
    for (const rec of blobRecords) {
      blobs.set(rec.key, rec);
    }

    this.latestRevisionBySession.set(session.id, session.revision ?? 0);
    return { session, blobs };
  }

  async deleteSession(sessionId: string): Promise<void> {
    this.latestRevisionBySession.delete(sessionId);
    if (typeof indexedDB === 'undefined') return;
    const db = await this.getDb();
    const tx = db.transaction(['sessions', 'blobs'], 'readwrite');
    await tx.objectStore('sessions').delete(sessionId);
    const blobKeys = await tx.objectStore('blobs').index('by-sessionId').getAllKeys(sessionId);
    for (const key of blobKeys) {
      await tx.objectStore('blobs').delete(key);
    }
    await tx.done;
    await this.refreshRecentDocuments();
  }

  async clearAllDocumentData(): Promise<void> {
    this.latestRevisionBySession.clear();
    if (typeof indexedDB === 'undefined') {
      this.recentDocuments.set([]);
      return;
    }
    const db = await this.getDb();
    const tx = db.transaction(['sessions', 'blobs'], 'readwrite');
    await tx.objectStore('sessions').clear();
    await tx.objectStore('blobs').clear();
    await tx.done;
    this.recentDocuments.set([]);
  }

  async refreshRecentDocuments(): Promise<RecentDocument[]> {
    if (!this.settings().recentDocumentsEnabled || typeof indexedDB === 'undefined') {
      this.recentDocuments.set([]);
      return [];
    }
    const db = await this.getDb();
    const sessions = await db.getAllFromIndex('sessions', 'by-updatedAt');
    const recent: RecentDocument[] = sessions
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((s) => ({
        id: s.id,
        type: s.type,
        fileName: s.fileName,
        updatedAt: s.updatedAt,
        fileSize: s.fileSize,
        countLabel:
          s.type === 'pdf' && s.metadata.pageCount
            ? `${s.metadata.pageCount} page${s.metadata.pageCount === 1 ? '' : 's'}`
            : s.type === 'pptx' && s.metadata.slideCount
              ? `${s.metadata.slideCount} slide${s.metadata.slideCount === 1 ? '' : 's'}`
              : s.type === 'docx' && s.metadata.wordCount !== undefined
                ? `${s.metadata.wordCount} words`
                : undefined,
        hasRecoverableSession: true,
      }));
    this.recentDocuments.set(recent);
    return recent;
  }

  async getStorageUsage(): Promise<StorageUsageInfo> {
    let usageBytes = 0;
    let quotaBytes = 0;
    let supported = false;
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      try {
        const est = await navigator.storage.estimate();
        usageBytes = est.usage ?? 0;
        quotaBytes = est.quota ?? 0;
        supported = true;
      } catch {
        supported = false;
      }
    }

    let sessionCount = 0;
    let blobCount = 0;
    if (typeof indexedDB !== 'undefined') {
      try {
        const db = await this.getDb();
        sessionCount = await db.count('sessions');
        blobCount = await db.count('blobs');
      } catch {
        // ignore
      }
    }
    return { supported, usageBytes, quotaBytes, sessionCount, blobCount };
  }
}
