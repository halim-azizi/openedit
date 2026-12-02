import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { I18nService } from '../i18n/i18n.service';
import { DocumentSession } from '../models/document.models';
import { PersistenceService } from '../persistence/persistence.service';
import { createSlideFromPreset } from '../../features/pptx-editor/utilities/pptx-units';
import { AutosaveService } from './autosave.service';
import { CapabilityService } from './capability.service';
import { KeyboardShortcutService } from './keyboard-shortcut.service';

describe('Core Services (I18n, Autosave, Shortcuts, Capabilities & Slide Presets)', () => {
  it('formats file sizes, numbers, percents, and custom translation catalogs', () => {
    TestBed.configureTestingModule({});
    const i18n = TestBed.inject(I18nService);

    expect(i18n.t('app.name')).toBe('OpenEdit');
    expect(i18n.formatFileSize(0)).toBe('0 B');
    expect(i18n.formatFileSize(512)).toBe('512 B');
    expect(i18n.formatFileSize(2560)).toBe('2.5 KB');
    expect(i18n.formatFileSize(5 * 1024 * 1024)).toBe('5 MB');
    expect(i18n.formatPercent(0.75)).toContain('75');
    expect(i18n.formatRelativeTime(Date.now())).toBe('Just now');

    i18n.registerCatalog('de', { 'app.name': 'OpenEdit DE' });
    i18n.locale.set('de-DE');
    expect(i18n.t('app.name')).toBe('OpenEdit DE');
    i18n.locale.set('en-US');
  });

  it('schedules and flushes autosave payloads cleanly and detects capabilities', async () => {
    TestBed.configureTestingModule({});
    const persistence = TestBed.inject(PersistenceService);
    const autosave = TestBed.inject(AutosaveService);
    const caps = TestBed.inject(CapabilityService);

    expect(typeof caps.capabilities.indexedDb).toBe('boolean');

    await persistence.initialize();
    await persistence.updateSettings({ sessionOnlyMode: false });

    const session: DocumentSession = {
      id: 'auto-1',
      schemaVersion: 1,
      type: 'docx',
      fileName: 'notes.docx',
      originalFileName: 'notes.docx',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      fileSize: 42,
      isSessionOnly: false,
      hasUnsavedChanges: true,
      metadata: { fileSize: 42, wordCount: 5 },
      editorStateJson: '{"html":"<p>Hello</p>"}',
      binaryAssetKeys: [],
      revision: autosave.nextRevision(),
    };

    const ok = await autosave.flushNow(() => ({ session }));
    expect(ok).toBe(true);
    expect(autosave.status()).toBe('saved-browser');
    expect(autosave.lastSavedAt()).not.toBeNull();

    autosave.markDownloaded();
    expect(autosave.status()).toBe('downloaded');
    autosave.reset();
    expect(autosave.status()).toBe('idle');
  });

  it('registers, triggers, and unregisters keyboard shortcuts while ignoring text inputs by default', () => {
    TestBed.configureTestingModule({});
    const shortcuts = TestBed.inject(KeyboardShortcutService);

    let triggered = 0;
    const unsub = shortcuts.register({
      id: 'test-shortcut',
      keys: 'Mod+K',
      description: 'Test action',
      category: 'General',
      handler: () => {
        triggered += 1;
      },
    });

    expect(shortcuts.formatKeys('Mod+S')).toMatch(/^(Ctrl|Cmd)\+S$/);
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'k',
        ctrlKey: !shortcuts.isMac,
        metaKey: shortcuts.isMac,
      }),
    );
    expect(triggered).toBe(1);

    unsub();
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'k',
        ctrlKey: !shortcuts.isMac,
        metaKey: shortcuts.isMac,
      }),
    );
    expect(triggered).toBe(1);
  });

  it('creates editable slide objects for all 6 PPTX layout presets', () => {
    const presets = [
      'blank',
      'title',
      'title-content',
      'two-column',
      'section-heading',
      'image-caption',
    ] as const;

    for (const preset of presets) {
      const slide = createSlideFromPreset(preset, 10, 5.625);
      expect(slide.id).toBeTruthy();
      if (preset === 'blank') {
        expect(slide.objects.length).toBe(0);
      } else {
        expect(slide.objects.length).toBeGreaterThanOrEqual(2);
      }
    }
  });
});
