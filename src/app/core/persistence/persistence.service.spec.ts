import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { DocumentSession } from '../models/document.models';
import { PersistenceService } from './persistence.service';

describe('PersistenceService', () => {
  let service: PersistenceService;

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(PersistenceService);
    await service.initialize();
    await service.clearAllDocumentData();
    await service.updateSettings({ sessionOnlyMode: false, recentDocumentsEnabled: true });
  });

  it('persists, recovers, and deletes document sessions and binary blobs', async () => {
    const session: DocumentSession = {
      id: 'sess-1',
      schemaVersion: 1,
      type: 'pdf',
      fileName: 'contract.pdf',
      originalFileName: 'contract.pdf',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      fileSize: 128,
      isSessionOnly: false,
      hasUnsavedChanges: true,
      metadata: { fileSize: 128, pageCount: 3 },
      editorStateJson: JSON.stringify({ zoom: 1.25 }),
      binaryAssetKeys: ['sess-1:source'],
      revision: 1,
    };

    const raw = new Uint8Array([37, 80, 68, 70]).buffer;
    const saved = await service.saveSession(session, [
      {
        key: 'sess-1:source',
        sessionId: 'sess-1',
        mimeType: 'application/pdf',
        data: raw,
        updatedAt: Date.now(),
      },
    ]);
    expect(saved).toBe(true);
    expect(service.recentDocuments().length).toBe(1);

    // Stale revision must not overwrite newer revision
    const staleSaved = await service.saveSession({
      ...session,
      fileName: 'stale.pdf',
      revision: 0,
    });
    expect(staleSaved).toBe(false);

    const loaded = await service.loadSession('sess-1');
    expect(loaded).not.toBeNull();
    expect(loaded!.session.fileName).toBe('contract.pdf');
    expect(loaded!.blobs.get('sess-1:source')?.data.byteLength).toBe(4);

    await service.deleteSession('sess-1');
    expect(await service.loadSession('sess-1')).toBeNull();
    expect(service.recentDocuments().length).toBe(0);
  });

  it('respects session-only mode by not persisting document data', async () => {
    await service.updateSettings({ sessionOnlyMode: true });
    const saved = await service.saveSession({
      id: 'sess-private',
      schemaVersion: 1,
      type: 'docx',
      fileName: 'secret.docx',
      originalFileName: 'secret.docx',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      fileSize: 10,
      isSessionOnly: false,
      hasUnsavedChanges: true,
      metadata: { fileSize: 10 },
      editorStateJson: '{}',
      binaryAssetKeys: [],
      revision: 1,
    });
    expect(saved).toBe(false);
    expect(await service.loadSession('sess-private')).toBeNull();
  });
});
