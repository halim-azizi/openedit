import { DBSchema, IDBPDatabase, openDB } from 'idb';
import { PERSISTENCE_DB_NAME, PERSISTENCE_SCHEMA_VERSION } from '../configuration/app-config';
import { AppSettings, BinaryAssetRecord, DocumentSession } from '../models/document.models';

export interface OpenEditDbSchema extends DBSchema {
  sessions: {
    key: string;
    value: DocumentSession;
    indexes: {
      'by-updatedAt': number;
      'by-type': string;
    };
  };
  blobs: {
    key: string;
    value: BinaryAssetRecord;
    indexes: {
      'by-sessionId': string;
    };
  };
  settings: {
    key: string;
    value: AppSettings;
  };
}

export async function openOpenEditDatabase(
  dbName = PERSISTENCE_DB_NAME,
): Promise<IDBPDatabase<OpenEditDbSchema>> {
  return openDB<OpenEditDbSchema>(dbName, PERSISTENCE_SCHEMA_VERSION, {
    upgrade(db, oldVersion) {
      // Schema v1 initial creation & forward-compatible migration path
      if (oldVersion < 1) {
        const sessionStore = db.createObjectStore('sessions', { keyPath: 'id' });
        sessionStore.createIndex('by-updatedAt', 'updatedAt');
        sessionStore.createIndex('by-type', 'type');

        const blobStore = db.createObjectStore('blobs', { keyPath: 'key' });
        blobStore.createIndex('by-sessionId', 'sessionId');

        db.createObjectStore('settings');
      }
    },
  });
}
