import { CdkDragDrop, DragDropModule, moveItemInArray } from '@angular/cdk/drag-drop';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import {
  PERSISTENCE_SCHEMA_VERSION,
  resolveAppAssetUrl,
} from '../../../core/configuration/app-config';
import { HasUnsavedChanges } from '../../../core/guards/unsaved-changes.guard';
import { I18nService } from '../../../core/i18n/i18n.service';
import {
  BinaryAssetRecord,
  DocumentCapabilities,
  DocumentMetadata,
  DocumentSession,
} from '../../../core/models/document.models';
import { PersistenceService } from '../../../core/persistence/persistence.service';
import { FileValidatorService } from '../../../core/security/file-validator.service';
import { AutosaveService } from '../../../core/services/autosave.service';
import { DocumentHandoffService } from '../../../core/services/document-handoff.service';
import { ExportService } from '../../../core/services/export.service';
import { KeyboardShortcutService } from '../../../core/services/keyboard-shortcut.service';
import { NotificationService } from '../../../core/services/notification.service';
import { DocumentHistoryStack, UndoRedoService } from '../../../core/services/undo-redo.service';
import { IconComponent } from '../../../shared/components/icon.component';
import {
  NormalizedPoint,
  NormalizedRect,
  PdfAnnotation,
  PdfDetectedTextLine,
  PdfFormFieldModel,
  PdfInlineTextEditAnnotation,
  PdfPageModel,
  PdfRedactAnnotation,
  PdfSearchMatch,
  PdfSerializedState,
  PdfTool,
} from '../models/pdf.models';
import { PdfDocumentService } from '../services/pdf-document.service';
import { PdfExportService } from '../services/pdf-export.service';
import { getVisualPageSizePt } from '../utilities/pdf-coords';
import { PdfPageViewComponent } from './pdf-page-view.component';
import { PdfRedactDialogComponent, PdfRedactDialogResult } from './pdf-redact-dialog.component';
import {
  PdfSignatureDialogComponent,
  PdfSignatureDialogResult,
} from './pdf-signature-dialog.component';
import { PdfSplitDialogComponent, PdfSplitDialogResult } from './pdf-split-dialog.component';

@Component({
  selector: 'oe-pdf-editor',
  standalone: true,
  imports: [DragDropModule, IconComponent, PdfPageViewComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pdf-editor.component.html',
  styleUrl: './pdf-editor.component.scss',
})
export class PdfEditorComponent implements OnInit, OnDestroy, HasUnsavedChanges {
  readonly Math = Math;

  readonly i18n = inject(I18nService);
  readonly autosave = inject(AutosaveService);
  private readonly pdfDocService = inject(PdfDocumentService);
  private readonly pdfExport = inject(PdfExportService);
  private readonly exportService = inject(ExportService);
  private readonly persistence = inject(PersistenceService);
  private readonly handoff = inject(DocumentHandoffService);
  private readonly validator = inject(FileValidatorService);
  private readonly undoService = inject(UndoRedoService);
  private readonly shortcuts = inject(KeyboardShortcutService);
  private readonly notifications = inject(NotificationService);
  private readonly dialog = inject(MatDialog);

  private readonly workspaceScrollRef = viewChild<ElementRef<HTMLDivElement>>('workspaceScroll');

  readonly sessionId = signal<string>(`pdf_${Date.now()}`);
  readonly fileName = signal<string>('document.pdf');
  readonly originalFileName = signal<string>('document.pdf');
  readonly pages = signal<PdfPageModel[]>([]);
  readonly annotations = signal<PdfAnnotation[]>([]);
  readonly formFields = signal<PdfFormFieldModel[]>([]);
  readonly formValues = signal<Record<string, string | boolean>>({});
  readonly metadata = signal<DocumentMetadata | null>(null);
  readonly capabilities = signal<DocumentCapabilities | null>(null);

  readonly activeTool = signal<PdfTool>('select');
  readonly activeColor = signal<string>('#dc2626');
  readonly activeStrokeWidth = signal<number>(2);
  readonly activeStampLabel = signal<string>('APPROVED');
  readonly flattenFormsOnExport = signal<boolean>(false);

  readonly zoom = signal<number>(1);
  readonly viewMode = signal<'continuous' | 'single'>('continuous');
  readonly sidebarOpen = signal<boolean>(true);
  readonly activePageIndex = signal<number>(0);
  readonly selectedPageIds = signal<Set<string>>(new Set());
  readonly selectedAnnotationId = signal<string | null>(null);
  readonly activeInlineEditId = signal<string | null>(null);

  readonly searchOpen = signal<boolean>(false);
  readonly searchQuery = signal<string>('');
  readonly searchCaseSensitive = signal<boolean>(false);
  readonly searchWholeWord = signal<boolean>(false);
  readonly searchMatches = signal<PdfSearchMatch[]>([]);
  readonly activeMatchIndex = signal<number>(0);
  readonly searchExecuted = signal<boolean>(false);

  readonly isBusy = signal<boolean>(false);
  readonly busyMessage = signal<string>('');
  readonly busyProgress = signal<number>(0);
  readonly dirty = signal<boolean>(false);

  readonly hasDocument = computed(() => this.pages().length > 0);
  readonly history = computed<DocumentHistoryStack>(() =>
    this.undoService.getStack(this.sessionId()),
  );
  readonly redactionCount = computed(
    () => this.annotations().filter((a) => a.kind === 'redact').length,
  );
  readonly selectedAnnotation = computed(
    () => this.annotations().find((a) => a.id === this.selectedAnnotationId()) ?? null,
  );
  readonly activeMatch = computed(() => {
    const list = this.searchMatches();
    const idx = this.activeMatchIndex();
    return list[idx] ?? null;
  });

  readonly visiblePages = computed(() => {
    const all = this.pages();
    if (this.viewMode() === 'single') {
      const idx = Math.max(0, Math.min(this.activePageIndex(), all.length - 1));
      return all[idx] ? [{ page: all[idx], index: idx }] : [];
    }
    return all.map((page, index) => ({ page, index }));
  });

  private sourceDocIds = new Set<string>();
  private zCounter = 1;
  private searchAbort: AbortController | null = null;
  private unregisterShortcuts: Array<() => void> = [];
  private pendingInlineBaseSnapshot = new Map<string, PdfAnnotation[]>();

  ngOnInit(): void {
    this.registerShortcuts();
    const pending = this.handoff.consumePending('pdf');
    if (pending) {
      if (pending.kind === 'file' && pending.bytes && pending.fileName) {
        void this.openPdfBytes(pending.bytes, pending.fileName);
      } else if (pending.kind === 'blank') {
        void this.createBlankPdf();
      } else if (pending.kind === 'session' && pending.sessionId) {
        void this.restoreSession(pending.sessionId);
      } else if (pending.kind === 'sample' && pending.sampleUrl) {
        void this.loadFromUrl(pending.sampleUrl, pending.fileName ?? 'sample-report.pdf');
      }
    }
  }

  ngOnDestroy(): void {
    this.searchAbort?.abort();
    this.autosave.cancelPending();
    this.handoff.setUnsavedState(null);
    for (const unsub of this.unregisterShortcuts) unsub();
    void this.pdfDocService.disposeAll();
  }

  hasUnsavedChanges(): boolean {
    return this.dirty() && this.hasDocument();
  }

  private registerShortcuts(): void {
    this.unregisterShortcuts.push(
      this.shortcuts.register({
        id: 'pdf-undo',
        keys: 'Mod+Z',
        description: 'Undo PDF edit',
        category: 'PDF',
        handler: () => this.undo(),
      }),
      this.shortcuts.register({
        id: 'pdf-redo',
        keys: 'Mod+Shift+Z',
        description: 'Redo PDF edit',
        category: 'PDF',
        handler: () => this.redo(),
      }),
      this.shortcuts.register({
        id: 'pdf-redo-y',
        keys: 'Mod+Y',
        description: 'Redo PDF edit',
        category: 'PDF',
        handler: () => this.redo(),
      }),
      this.shortcuts.register({
        id: 'pdf-find',
        keys: 'Mod+F',
        description: 'Find in PDF',
        category: 'PDF',
        allowInInput: true,
        handler: () => this.toggleSearch(),
      }),
      this.shortcuts.register({
        id: 'pdf-save',
        keys: 'Mod+S',
        description: 'Save PDF session locally',
        category: 'PDF',
        allowInInput: true,
        handler: () => void this.saveToBrowserNow(),
      }),
      this.shortcuts.register({
        id: 'pdf-export',
        keys: 'Mod+Shift+S',
        description: 'Export PDF',
        category: 'PDF',
        allowInInput: true,
        handler: () => void this.exportNormalPdf(),
      }),
      this.shortcuts.register({
        id: 'pdf-delete',
        keys: 'Delete',
        description: 'Delete selected PDF annotation',
        category: 'PDF',
        handler: () => this.deleteSelected(),
      }),
      this.shortcuts.register({
        id: 'pdf-escape',
        keys: 'Escape',
        description: 'Clear selection and switch to Select tool',
        category: 'PDF',
        allowInInput: true,
        handler: () => {
          this.selectedAnnotationId.set(null);
          this.activeTool.set('select');
        },
      }),
    );
  }

  async onFileInput(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    await this.openLocalFile(file);
  }

  async onDropFile(event: DragEvent): Promise<void> {
    event.preventDefault();
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    await this.openLocalFile(file);
  }

  private async openLocalFile(file: File): Promise<void> {
    const validated = await this.validator.validateFile(file);
    if (!validated.valid || validated.type !== 'pdf' || !validated.bytes) {
      this.notifications.error(
        validated.errorTitle ?? 'Invalid PDF file',
        validated.errorMessage ?? 'Please select a valid .pdf file.',
      );
      return;
    }
    await this.openPdfBytes(validated.bytes, validated.fileName);
  }

  async createBlankPdf(): Promise<void> {
    const bytes = await this.pdfDocService.createBlankPdfBytes();
    await this.openPdfBytes(bytes, 'untitled.pdf');
    this.notifications.success('Created blank PDF', 'Ready for local annotations and editing.');
  }

  async loadSamplePdf(): Promise<void> {
    await this.loadFromUrl(
      resolveAppAssetUrl('assets/samples/sample-report.pdf'),
      'sample-report.pdf',
    );
  }

  private async loadFromUrl(url: string, name: string): Promise<void> {
    this.setBusy(true, `Loading ${name}...`);
    try {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`Failed to fetch sample (${resp.status})`);
      const buf = await resp.arrayBuffer();
      await this.openPdfBytes(buf, name);
    } catch (err) {
      this.notifications.error(
        'Could not load sample PDF',
        err instanceof Error ? err.message : 'Unable to fetch sample PDF.',
      );
    } finally {
      this.setBusy(false);
    }
  }

  private async openPdfBytes(bytes: ArrayBuffer | Uint8Array, name: string): Promise<void> {
    this.setBusy(true, `Opening ${name}...`);
    try {
      await this.pdfDocService.disposeAll();
      this.sourceDocIds.clear();
      this.autosave.reset();

      const loaded = await this.pdfDocService.loadPdf(bytes, name, {
        passwordProvider: async (isRetry) =>
          window.prompt(
            isRetry
              ? 'Incorrect password. Enter the PDF password to open:'
              : 'This PDF is password-protected. Enter the password:',
          ),
      });

      const newSessionId = `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      this.sessionId.set(newSessionId);
      this.fileName.set(name);
      this.originalFileName.set(name);
      this.sourceDocIds.add(loaded.sourceDocId);
      this.pages.set(loaded.pages);
      this.annotations.set([]);
      this.formFields.set(loaded.formFields);
      const initialFormValues: Record<string, string | boolean> = {};
      for (const ff of loaded.formFields) {
        initialFormValues[ff.name] = ff.value;
      }
      this.formValues.set(initialFormValues);
      this.metadata.set(loaded.metadata);
      this.capabilities.set(loaded.capabilities);
      this.activePageIndex.set(0);
      this.selectedPageIds.set(new Set());
      this.selectedAnnotationId.set(null);
      this.searchMatches.set([]);
      this.searchExecuted.set(false);
      this.dirty.set(false);
      this.handoff.setUnsavedState(null);

      // Save initial session snapshot locally so recovery works immediately
      await this.saveToBrowserNow(true);
    } catch (err) {
      this.notifications.error(
        'Unable to open PDF',
        err instanceof Error ? err.message : 'The PDF could not be parsed.',
      );
    } finally {
      this.setBusy(false);
    }
  }

  private async restoreSession(sessionId: string): Promise<void> {
    this.setBusy(true, 'Restoring local PDF session...');
    try {
      const recovered = await this.persistence.loadSession(sessionId);
      if (!recovered) {
        this.notifications.error('Session not found', 'This local PDF session no longer exists.');
        return;
      }
      const { session, blobs } = recovered;
      const state = JSON.parse(session.editorStateJson) as PdfSerializedState;

      await this.pdfDocService.disposeAll();
      this.sourceDocIds.clear();

      for (const [key, blobRec] of blobs.entries()) {
        const srcId = key.replace(`${session.id}:`, '');
        await this.pdfDocService.loadPdf(blobRec.data, session.fileName, { sourceDocId: srcId });
        this.sourceDocIds.add(srcId);
      }

      const firstSrcId = Array.from(this.sourceDocIds)[0];
      const firstSrc = firstSrcId ? this.pdfDocService.getSource(firstSrcId) : undefined;

      this.sessionId.set(session.id);
      this.fileName.set(session.fileName);
      this.originalFileName.set(session.originalFileName);
      this.pages.set(state.pages);
      this.annotations.set(state.annotations);
      this.formFields.set(firstSrc?.formFields ?? []);
      this.formValues.set(state.formValues ?? {});
      this.metadata.set(session.metadata);
      this.capabilities.set(firstSrc?.capabilities ?? null);
      this.zoom.set(state.zoom || 1);
      this.viewMode.set(state.viewMode || 'continuous');
      this.activePageIndex.set(state.activePageIndex || 0);
      this.dirty.set(false);
      this.notifications.success(
        'Session restored',
        `Recovered "${session.fileName}" from browser storage.`,
      );
    } catch (err) {
      this.notifications.error(
        'Session recovery failed',
        err instanceof Error ? err.message : 'Could not restore saved PDF session.',
      );
    } finally {
      this.setBusy(false);
    }
  }

  annotationsForPage(pageId: string): PdfAnnotation[] {
    return this.annotations().filter((a) => a.pageId === pageId);
  }

  formFieldsForPage(pageId: string): PdfFormFieldModel[] {
    return this.formFields().filter((f) => f.pageId === pageId);
  }

  matchesForPage(pageId: string): PdfSearchMatch[] {
    return this.searchMatches().filter((m) => m.pageId === pageId);
  }

  onPageVisible(index: number): void {
    if (this.viewMode() === 'continuous') {
      this.activePageIndex.set(index);
    }
  }

  goToPage(index: number): void {
    const clamped = Math.max(0, Math.min(index, this.pages().length - 1));
    this.activePageIndex.set(clamped);
    if (this.viewMode() === 'continuous') {
      const container = this.workspaceScrollRef()?.nativeElement;
      const target = container?.querySelector(
        `[data-page-index="${clamped}"]`,
      ) as HTMLElement | null;
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  adjustZoom(delta: number): void {
    const next = Math.max(0.4, Math.min(3, Math.round((this.zoom() + delta) * 100) / 100));
    this.zoom.set(next);
  }

  fitWidth(): void {
    const container = this.workspaceScrollRef()?.nativeElement;
    const page = this.pages()[this.activePageIndex()];
    if (!container || !page) return;
    const size = getVisualPageSizePt(page);
    const available = Math.max(300, container.clientWidth - 48);
    this.zoom.set(Math.max(0.5, Math.min(2.5, Math.round((available / size.width) * 100) / 100)));
  }

  // ==========================================================
  // ANNOTATIONS & UNDOABLE COMMANDS
  // ==========================================================

  private commitAnnotationChange(
    label: string,
    nextList: PdfAnnotation[],
    coalesceKey?: string,
  ): void {
    const prevList = this.annotations();
    const targetList = nextList;
    this.history().execute({
      id: `annot_${Date.now()}_${Math.random()}`,
      label,
      timestamp: Date.now(),
      coalesceKey,
      execute: () => {
        this.annotations.set(targetList);
        this.markDirty();
      },
      undo: () => {
        this.annotations.set(prevList);
        this.markDirty();
      },
    });
  }

  onCreateRectAnnotation(evt: {
    pageId: string;
    tool: PdfTool;
    rect: NormalizedRect;
    x1?: number;
    y1?: number;
    x2?: number;
    y2?: number;
    selectedText?: string;
    multiRects?: NormalizedRect[];
  }): void {
    const id = `a_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    this.zCounter += 1;
    let created: PdfAnnotation | null = null;

    switch (evt.tool) {
      case 'text':
        created = {
          id,
          pageId: evt.pageId,
          kind: 'text',
          zIndex: this.zCounter,
          rect: evt.rect,
          opacity: 1,
          rotation: 0,
          text: 'Text annotation',
          fontFamily: 'Helvetica',
          fontSize: 14,
          color: this.activeColor(),
          bold: false,
          italic: false,
          align: 'left',
        };
        break;
      case 'highlight':
      case 'underline':
      case 'strike':
        created = {
          id,
          pageId: evt.pageId,
          kind: evt.tool,
          zIndex: this.zCounter,
          rect: evt.rect,
          rects: evt.multiRects && evt.multiRects.length > 0 ? evt.multiRects : [evt.rect],
          color: evt.tool === 'highlight' ? '#facc15' : this.activeColor(),
          opacity: evt.tool === 'highlight' ? 0.35 : 1,
          rotation: 0,
          isTextBased: Boolean(evt.selectedText),
        };
        break;
      case 'rect':
      case 'ellipse':
      case 'line':
      case 'arrow':
        created = {
          id,
          pageId: evt.pageId,
          kind: evt.tool,
          zIndex: this.zCounter,
          rect: evt.rect,
          strokeColor: this.activeColor(),
          fillColor: 'transparent',
          strokeWidth: this.activeStrokeWidth(),
          opacity: 1,
          rotation: 0,
          x1: evt.x1,
          y1: evt.y1,
          x2: evt.x2,
          y2: evt.y2,
        };
        break;
      case 'note':
        created = {
          id,
          pageId: evt.pageId,
          kind: 'note',
          zIndex: this.zCounter,
          rect: evt.rect,
          content: 'Sticky note comment',
          color: '#fef08a',
          open: true,
          opacity: 1,
          rotation: 0,
        };
        break;
      case 'stamp':
        created = {
          id,
          pageId: evt.pageId,
          kind: 'stamp',
          zIndex: this.zCounter,
          rect: evt.rect,
          label: this.activeStampLabel(),
          color: this.activeColor(),
          opacity: 0.9,
          rotation: -8,
        };
        break;
      case 'cover-replace':
        created = {
          id,
          pageId: evt.pageId,
          kind: 'cover-replace',
          zIndex: this.zCounter,
          rect: evt.rect,
          originalText: evt.selectedText ?? '',
          replacementText: evt.selectedText ? `${evt.selectedText} (edited)` : 'Replacement text',
          backgroundColor: '#ffffff',
          textColor: '#0f172a',
          fontFamily: 'Helvetica',
          fontSize: 12,
          opacity: 1,
          rotation: 0,
        };
        break;
      case 'redact':
        created = {
          id,
          pageId: evt.pageId,
          kind: 'redact',
          zIndex: this.zCounter,
          rect: evt.rect,
          opacity: 1,
          rotation: 0,
          reason: 'Sensitive data',
        };
        break;
    }

    if (created) {
      this.commitAnnotationChange(`Add ${created.kind}`, [...this.annotations(), created]);
      this.selectedAnnotationId.set(created.id);
      if (created.kind === 'text' || created.kind === 'note' || created.kind === 'cover-replace') {
        this.activeTool.set('select');
      }
    }
  }

  onCreateFreehand(evt: { pageId: string; points: NormalizedPoint[] }): void {
    const xs = evt.points.map((p) => p.x);
    const ys = evt.points.map((p) => p.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const maxX = Math.max(...xs);
    const maxY = Math.max(...ys);

    this.zCounter += 1;
    const annot: PdfAnnotation = {
      id: `draw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      pageId: evt.pageId,
      kind: 'draw',
      zIndex: this.zCounter,
      rect: {
        x: minX,
        y: minY,
        w: Math.max(0.01, maxX - minX),
        h: Math.max(0.01, maxY - minY),
      },
      points: evt.points,
      strokeColor: this.activeColor(),
      strokeWidth: this.activeStrokeWidth(),
      opacity: 1,
      rotation: 0,
    };

    this.commitAnnotationChange('Freehand drawing', [...this.annotations(), annot]);
    this.selectedAnnotationId.set(annot.id);
  }

  onUpdateAnnotationRect(evt: { id: string; rect: NormalizedRect }): void {
    const next = this.annotations().map((a) => (a.id === evt.id ? { ...a, rect: evt.rect } : a));
    this.commitAnnotationChange('Move/Resize annotation', next, `rect:${evt.id}`);
  }

  onBeginInlineTextEdit(evt: {
    pageId: string;
    line: PdfDetectedTextLine;
    backgroundColor: string;
    textColor: string;
  }): void {
    const existing = this.annotations().find(
      (a): a is PdfInlineTextEditAnnotation =>
        a.kind === 'inline-edit' && a.pageId === evt.pageId && a.lineId === evt.line.id,
    );
    if (existing) {
      this.selectedAnnotationId.set(existing.id);
      this.activeInlineEditId.set(existing.id);
      return;
    }

    const prevList = this.annotations();
    const id = `inline_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    this.zCounter += 1;
    const created: PdfInlineTextEditAnnotation = {
      id,
      pageId: evt.pageId,
      kind: 'inline-edit',
      zIndex: this.zCounter,
      lineId: evt.line.id,
      originalText: evt.line.text,
      text: evt.line.text,
      originalRect: { ...evt.line.rect },
      rect: { ...evt.line.rect },
      pdfBox: { ...evt.line.pdfBox },
      backgroundColor: evt.backgroundColor,
      textColor: evt.textColor,
      fontFamily: evt.line.fontFamily,
      fontSize: evt.line.fontSizePt,
      bold: evt.line.bold,
      italic: evt.line.italic,
      opacity: 1,
      rotation: 0,
    };

    // Defer history entry until actual text change so clicking without editing leaves no clutter
    this.pendingInlineBaseSnapshot.set(id, prevList);
    this.annotations.set([...prevList, created]);
    this.selectedAnnotationId.set(id);
    this.activeInlineEditId.set(id);
  }

  onFocusInlineTextEdit(id: string): void {
    this.selectedAnnotationId.set(id);
    this.activeInlineEditId.set(id);
  }

  onInlineTextChange(evt: { id: string; text: string }): void {
    const current = this.annotations();
    const target = current.find(
      (a): a is PdfInlineTextEditAnnotation => a.id === evt.id && a.kind === 'inline-edit',
    );
    if (!target) return;

    const next = current.map((a) => (a.id === evt.id ? { ...a, text: evt.text } : a));
    const baseSnapshot = this.pendingInlineBaseSnapshot.get(evt.id);

    if (baseSnapshot) {
      this.pendingInlineBaseSnapshot.delete(evt.id);
      this.history().execute({
        id: `inline_${Date.now()}_${Math.random()}`,
        label: 'Edit PDF text',
        timestamp: Date.now(),
        coalesceKey: `inline:${evt.id}`,
        execute: () => {
          this.annotations.set(next);
          this.markDirty();
        },
        undo: () => {
          this.annotations.set(baseSnapshot);
          this.activeInlineEditId.set(null);
          this.markDirty();
        },
      });
    } else {
      this.commitAnnotationChange('Edit PDF text', next, `inline:${evt.id}`);
    }
  }

  onInlineTextBlur(id: string): void {
    if (this.activeInlineEditId() === id) {
      this.activeInlineEditId.set(null);
    }
    const baseSnapshot = this.pendingInlineBaseSnapshot.get(id);
    if (baseSnapshot) {
      // User clicked a text line and closed without changing anything -> restore untouched state
      this.pendingInlineBaseSnapshot.delete(id);
      this.annotations.set(baseSnapshot);
      if (this.selectedAnnotationId() === id) {
        this.selectedAnnotationId.set(null);
      }
    }
  }

  revertInlineEdit(id: string): void {
    const next = this.annotations().filter((a) => a.id !== id);
    this.commitAnnotationChange('Revert PDF text edit', next);
    if (this.selectedAnnotationId() === id) {
      this.selectedAnnotationId.set(null);
    }
    if (this.activeInlineEditId() === id) {
      this.activeInlineEditId.set(null);
    }
  }

  patchSelected(patch: Record<string, unknown>): void {
    const sel = this.selectedAnnotation();
    if (!sel) return;
    const next = this.annotations().map((a) =>
      a.id === sel.id ? ({ ...a, ...patch } as PdfAnnotation) : a,
    );
    this.commitAnnotationChange(`Edit ${sel.kind}`, next, `patch:${sel.id}`);
  }

  duplicateSelected(): void {
    const sel = this.selectedAnnotation();
    if (!sel) return;
    this.zCounter += 1;
    const copy: PdfAnnotation = {
      ...sel,
      id: `dup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      zIndex: this.zCounter,
      rect: {
        ...sel.rect,
        x: Math.min(1 - sel.rect.w, sel.rect.x + 0.03),
        y: Math.min(1 - sel.rect.h, sel.rect.y + 0.03),
      },
    };
    this.commitAnnotationChange('Duplicate annotation', [...this.annotations(), copy]);
    this.selectedAnnotationId.set(copy.id);
  }

  deleteSelected(): void {
    const id = this.selectedAnnotationId();
    if (!id) return;
    const next = this.annotations().filter((a) => a.id !== id);
    this.commitAnnotationChange('Delete annotation', next);
    this.selectedAnnotationId.set(null);
  }

  onInsertImageFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    const currentPage = this.pages()[this.activePageIndex()];
    if (!file || !currentPage) return;

    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        // Convert WebP or arbitrary supported image to PNG for universal pdf-lib embedding
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || 300;
        canvas.height = img.naturalHeight || 200;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0);
        const isJpeg = file.type === 'image/jpeg';
        const dataUrl = isJpeg
          ? canvas.toDataURL('image/jpeg', 0.92)
          : canvas.toDataURL('image/png');
        const ratio = canvas.width / Math.max(1, canvas.height);
        const w = 0.28;
        const h = Math.min(0.4, w / ratio);

        this.zCounter += 1;
        const annot: PdfAnnotation = {
          id: `img_${Date.now()}`,
          pageId: currentPage.id,
          kind: 'image',
          zIndex: this.zCounter,
          rect: { x: 0.15, y: 0.2, w, h },
          dataUrl,
          mimeType: isJpeg ? 'image/jpeg' : 'image/png',
          aspectRatio: ratio,
          opacity: 1,
          rotation: 0,
        };
        this.commitAnnotationChange('Insert image', [...this.annotations(), annot]);
        this.selectedAnnotationId.set(annot.id);
        this.activeTool.set('select');
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  }

  openSignatureDialog(): void {
    const currentPage = this.pages()[this.activePageIndex()];
    if (!currentPage) return;
    const ref = this.dialog.open(PdfSignatureDialogComponent, { autoFocus: 'first-tabbable' });
    ref.afterClosed().subscribe((result: PdfSignatureDialogResult | undefined) => {
      if (!result) return;
      this.zCounter += 1;
      const w = 0.28;
      const h = Math.max(0.05, Math.min(0.2, w / Math.max(0.5, result.aspectRatio)));
      const annot: PdfAnnotation = {
        id: `sig_${Date.now()}`,
        pageId: currentPage.id,
        kind: 'signature',
        zIndex: this.zCounter,
        rect: { x: 0.18, y: 0.65, w, h },
        dataUrl: result.dataUrl,
        mimeType: result.mimeType,
        aspectRatio: result.aspectRatio,
        opacity: 1,
        rotation: 0,
      };
      this.commitAnnotationChange('Insert visual signature', [...this.annotations(), annot]);
      this.selectedAnnotationId.set(annot.id);
      this.activeTool.set('select');
    });
  }

  // ==========================================================
  // ACROFORM HANDLING
  // ==========================================================

  onFormFieldChange(evt: { name: string; value: string | boolean }): void {
    const prev = this.formValues();
    const next = { ...prev, [evt.name]: evt.value };
    this.history().execute({
      id: `form_${Date.now()}`,
      label: `Edit field "${evt.name}"`,
      timestamp: Date.now(),
      coalesceKey: `form:${evt.name}`,
      execute: () => {
        this.formValues.set(next);
        this.markDirty();
      },
      undo: () => {
        this.formValues.set(prev);
        this.markDirty();
      },
    });
  }

  resetFormFields(): void {
    const prev = this.formValues();
    const reset: Record<string, string | boolean> = {};
    for (const f of this.formFields()) {
      reset[f.name] = f.defaultValue;
    }
    this.history().execute({
      id: `form_reset_${Date.now()}`,
      label: 'Reset form fields',
      timestamp: Date.now(),
      execute: () => {
        this.formValues.set(reset);
        this.markDirty();
      },
      undo: () => {
        this.formValues.set(prev);
        this.markDirty();
      },
    });
  }

  // ==========================================================
  // PAGE MANAGEMENT (REORDER, ROTATE, DELETE, DUPLICATE, BLANK, MERGE, SPLIT)
  // ==========================================================

  private commitPageChange(label: string, nextPages: PdfPageModel[]): void {
    const prevPages = this.pages();
    this.history().execute({
      id: `pages_${Date.now()}_${Math.random()}`,
      label,
      timestamp: Date.now(),
      execute: () => {
        this.pages.set(nextPages);
        this.activePageIndex.set(
          Math.min(this.activePageIndex(), Math.max(0, nextPages.length - 1)),
        );
        this.markDirty();
      },
      undo: () => {
        this.pages.set(prevPages);
        this.activePageIndex.set(
          Math.min(this.activePageIndex(), Math.max(0, prevPages.length - 1)),
        );
        this.markDirty();
      },
    });
  }

  togglePageSelection(pageId: string, checked: boolean): void {
    this.selectedPageIds.update((prev) => {
      const next = new Set(prev);
      if (checked) next.add(pageId);
      else next.delete(pageId);
      return next;
    });
  }

  onPageDrop(event: CdkDragDrop<PdfPageModel[]>): void {
    if (event.previousIndex === event.currentIndex) return;
    this.movePage(event.previousIndex, event.currentIndex);
  }

  movePage(fromIndex: number, toIndex: number): void {
    const copy = [...this.pages()];
    if (toIndex < 0 || toIndex >= copy.length) return;
    moveItemInArray(copy, fromIndex, toIndex);
    this.commitPageChange('Reorder pages', copy);
    this.activePageIndex.set(toIndex);
  }

  rotateSelectedPages(deltaDeg: number): void {
    const selected = this.selectedPageIds();
    const activePage = this.pages()[this.activePageIndex()];
    const targetIds =
      selected.size > 0 ? selected : activePage ? new Set([activePage.id]) : new Set<string>();
    const next = this.pages().map((p) =>
      targetIds.has(p.id)
        ? { ...p, addedRotation: (((p.addedRotation + deltaDeg) % 360) + 360) % 360 }
        : p,
    );
    this.commitPageChange(`Rotate page(s) ${deltaDeg}°`, next);
  }

  insertBlankPage(): void {
    const insertAt = this.activePageIndex() + 1;
    const blank: PdfPageModel = {
      id: `blank_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sourceDocId: 'blank',
      sourcePageIndex: -1,
      widthPt: 612,
      heightPt: 792,
      originalRotation: 0,
      addedRotation: 0,
    };
    const next = [...this.pages()];
    next.splice(insertAt, 0, blank);
    this.commitPageChange('Insert blank page', next);
    this.activePageIndex.set(insertAt);
  }

  duplicateCurrentPage(): void {
    const idx = this.activePageIndex();
    const cur = this.pages()[idx];
    if (!cur) return;
    const dup: PdfPageModel = {
      ...cur,
      id: `dup_page_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    };
    const next = [...this.pages()];
    next.splice(idx + 1, 0, dup);
    this.commitPageChange('Duplicate page', next);
    this.activePageIndex.set(idx + 1);
  }

  deleteSelectedPages(): void {
    const selected = this.selectedPageIds();
    const activePage = this.pages()[this.activePageIndex()];
    const targetIds =
      selected.size > 0 ? selected : activePage ? new Set([activePage.id]) : new Set<string>();
    const remaining = this.pages().filter((p) => !targetIds.has(p.id));
    if (remaining.length === 0) {
      this.notifications.warning('Cannot delete all pages', 'A PDF must retain at least 1 page.');
      return;
    }
    this.selectedPageIds.set(new Set());
    this.commitPageChange('Delete page(s)', remaining);
  }

  async onMergePdfFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    const validated = await this.validator.validateFile(file);
    if (!validated.valid || validated.type !== 'pdf' || !validated.bytes) {
      this.notifications.error('Invalid PDF for merge', validated.errorMessage);
      return;
    }

    this.setBusy(true, `Merging ${file.name}...`);
    try {
      const loaded = await this.pdfDocService.loadPdf(validated.bytes, file.name);
      this.sourceDocIds.add(loaded.sourceDocId);
      const next = [...this.pages(), ...loaded.pages];
      this.commitPageChange(`Merge ${file.name}`, next);
      this.notifications.success(
        'PDF Merged',
        `Appended ${loaded.pages.length} page(s) from "${file.name}".`,
      );
    } catch (err) {
      this.notifications.error(
        'Merge failed',
        err instanceof Error ? err.message : 'Unable to merge PDF.',
      );
    } finally {
      this.setBusy(false);
    }
  }

  openSplitDialog(): void {
    const selectedIndices = this.pages()
      .map((p, idx) => (this.selectedPageIds().has(p.id) ? idx : -1))
      .filter((idx) => idx >= 0);

    const ref = this.dialog.open(PdfSplitDialogComponent, {
      data: { totalPages: this.pages().length, selectedIndices },
    });

    ref.afterClosed().subscribe((result: PdfSplitDialogResult | undefined) => {
      if (!result) return;
      void this.executeSplit(result, selectedIndices);
    });
  }

  private async executeSplit(
    result: PdfSplitDialogResult,
    selectedIndices: number[],
  ): Promise<void> {
    this.setBusy(true, 'Generating split PDF files...');
    try {
      const exportInput = this.buildNormalExportInput();
      const baseName = this.fileName().replace(/\.pdf$/i, '');

      if (result.mode === 'extract-selected') {
        const bytes = await this.pdfExport.extractPages(exportInput, selectedIndices);
        await this.exportService.exportBytes(bytes, {
          fileName: `${baseName}-extracted.pdf`,
          mimeType: 'application/pdf',
        });
        this.notifications.success('Extracted pages downloaded');
        return;
      }

      let groups: Array<{ name: string; pageIndices: number[] }> = [];
      if (result.mode === 'ranges') {
        const parsed = this.pdfExport.parsePageRanges(result.expression, this.pages().length);
        groups = parsed.map((indices, i) => ({
          name: `${baseName}-part-${i + 1}.pdf`,
          pageIndices: indices,
        }));
      } else if (result.mode === 'interval') {
        for (let i = 0; i < this.pages().length; i += result.interval) {
          const indices: number[] = [];
          for (let j = i; j < Math.min(this.pages().length, i + result.interval); j++) {
            indices.push(j);
          }
          groups.push({ name: `${baseName}-part-${groups.length + 1}.pdf`, pageIndices: indices });
        }
      } else {
        groups = this.pages().map((_, i) => ({
          name: `${baseName}-page-${i + 1}.pdf`,
          pageIndices: [i],
        }));
      }

      if (groups.length === 0) {
        this.notifications.warning('No valid page ranges specified');
        return;
      }

      const zipBytes = await this.pdfExport.splitToZip(exportInput, groups);
      await this.exportService.exportBytes(zipBytes, {
        fileName: `${baseName}-split.zip`,
        mimeType: 'application/zip',
      });
      this.notifications.success(
        'Split archive downloaded',
        `Packaged ${groups.length} PDF file(s) into a local ZIP archive.`,
      );
    } catch (err) {
      this.notifications.error(
        'Split failed',
        err instanceof Error ? err.message : 'Unable to split PDF.',
      );
    } finally {
      this.setBusy(false);
    }
  }

  // ==========================================================
  // FULL-DOCUMENT SEARCH
  // ==========================================================

  toggleSearch(): void {
    this.searchOpen.set(!this.searchOpen());
  }

  async runSearch(): Promise<void> {
    this.searchAbort?.abort();
    const controller = new AbortController();
    this.searchAbort = controller;

    try {
      const { matches, scannedPageCount } = await this.pdfDocService.searchDocument(
        this.pages(),
        this.searchQuery(),
        {
          caseSensitive: this.searchCaseSensitive(),
          wholeWord: this.searchWholeWord(),
          signal: controller.signal,
        },
      );
      this.searchMatches.set(matches);
      this.activeMatchIndex.set(0);
      this.searchExecuted.set(true);

      if (matches.length > 0) {
        this.goToPage(matches[0].pageIndex);
      } else if (scannedPageCount > 0) {
        this.notifications.info(
          'No text matches found',
          `${scannedPageCount} page(s) appear to contain scanned imagery without embedded searchable text.`,
        );
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      this.notifications.error('Search failed', err instanceof Error ? err.message : 'Error');
    }
  }

  stepMatch(delta: number): void {
    const list = this.searchMatches();
    if (list.length === 0) return;
    const next = (this.activeMatchIndex() + delta + list.length) % list.length;
    this.activeMatchIndex.set(next);
    this.goToPage(list[next].pageIndex);
  }

  markSearchMatchesForRedaction(): void {
    const matches = this.searchMatches();
    if (matches.length === 0) return;
    const added: PdfRedactAnnotation[] = matches.map((m) => {
      this.zCounter += 1;
      return {
        id: `redact_match_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        pageId: m.pageId,
        kind: 'redact',
        zIndex: this.zCounter,
        rect: m.rect,
        opacity: 1,
        rotation: 0,
        reason: `Search match`,
      };
    });
    this.commitAnnotationChange(`Mark ${added.length} matches for redaction`, [
      ...this.annotations(),
      ...added,
    ]);
    this.activeTool.set('redact');
    this.notifications.info(
      `Marked ${added.length} region(s) for redaction`,
      'Review them on the pages, then click Secure Redact Export to permanently remove underlying data.',
    );
  }

  // ==========================================================
  // EXPORT & TRUE SECURE REDACTION
  // ==========================================================

  private buildNormalExportInput() {
    const sourceBytesByDocId = new Map<string, Uint8Array>();
    for (const id of this.sourceDocIds) {
      const b = this.pdfDocService.getSourceBytes(id);
      if (b) sourceBytesByDocId.set(id, b);
    }
    return {
      pages: this.pages(),
      sourceBytesByDocId,
      annotations: this.annotations(),
      formValues: this.formValues(),
      flattenForms: this.flattenFormsOnExport(),
      title: this.fileName().replace(/\.pdf$/i, ''),
    };
  }

  async exportNormalPdf(): Promise<void> {
    if (!this.hasDocument()) return;
    if (this.redactionCount() > 0) {
      this.notifications.warning(
        'Pending redactions not applied in normal export',
        'Normal PDF export preserves underlying text streams and omits redaction boxes. Use "Secure Redact Export" to permanently redact sensitive content.',
      );
    }

    this.setBusy(true, 'Exporting modified PDF...');
    try {
      const bytes = await this.pdfExport.exportNormalPdf(this.buildNormalExportInput());
      const result = await this.exportService.exportBytes(bytes, {
        fileName: this.fileName(),
        mimeType: 'application/pdf',
      });
      if (result.success) {
        this.dirty.set(false);
        this.handoff.setUnsavedState(null);
        this.autosave.markDownloaded();
        this.notifications.success(
          'PDF exported',
          `Downloaded "${result.fileName}" (${this.i18n.formatFileSize(result.byteLength)}).`,
        );
      }
    } catch (err) {
      this.notifications.error(
        'PDF export failed',
        'Your document in memory has been preserved.',
        err instanceof Error ? (err.stack ?? err.message) : String(err),
      );
    } finally {
      this.setBusy(false);
    }
  }

  openSecureRedactExport(): void {
    const ref = this.dialog.open(PdfRedactDialogComponent, {
      data: {
        redactionCount: this.redactionCount(),
        pageCount: this.pages().length,
      },
    });
    ref.afterClosed().subscribe((result: PdfRedactDialogResult | undefined) => {
      if (!result) return;
      void this.executeSecureRedaction(result);
    });
  }

  private async executeSecureRedaction(options: PdfRedactDialogResult): Promise<void> {
    this.setBusy(true, 'Running True Secure Redaction pipeline...', 5);
    try {
      const bytes = await this.pdfExport.exportSecureRedactedPdf({
        pages: this.pages(),
        annotations: this.annotations(),
        dpi: options.dpi,
        onProgress: (pct, msg) => {
          this.busyProgress.set(pct);
          this.busyMessage.set(msg);
        },
        renderPageToDataUrl: async (pageModel, redactions, otherAnnots, dpi) => {
          const scale = dpi / 72;
          const offscreen = document.createElement('canvas');
          const { task } = await this.pdfDocService.renderPageToCanvas(
            pageModel,
            offscreen,
            scale,
            1,
          );
          if (task) await task.promise;

          const ctx = offscreen.getContext('2d');
          if (ctx) {
            const w = offscreen.width;
            const h = offscreen.height;

            // Paint any non-redaction visual cover/annotations if present
            for (const a of otherAnnots) {
              if (a.kind === 'highlight') {
                ctx.save();
                ctx.globalAlpha = a.opacity ?? 0.35;
                ctx.fillStyle = a.color;
                for (const r of a.rects) {
                  ctx.fillRect(r.x * w, r.y * h, r.w * w, r.h * h);
                }
                ctx.restore();
              } else if (a.kind === 'inline-edit') {
                ctx.save();
                ctx.fillStyle = a.backgroundColor;
                ctx.fillRect(
                  a.originalRect.x * w,
                  a.originalRect.y * h,
                  a.originalRect.w * w,
                  a.originalRect.h * h,
                );
                if (a.text.length > 0) {
                  ctx.fillStyle = a.textColor;
                  ctx.font = `${a.italic ? 'italic ' : ''}${a.bold ? 'bold ' : ''}${a.fontSize * scale}px ${
                    a.fontFamily === 'TimesRoman'
                      ? 'Georgia, serif'
                      : a.fontFamily === 'Courier'
                        ? 'monospace'
                        : 'Helvetica, Arial, sans-serif'
                  }`;
                  ctx.fillText(a.text, a.rect.x * w, a.rect.y * h + a.fontSize * scale);
                }
                ctx.restore();
              } else if (a.kind === 'text') {
                ctx.save();
                ctx.fillStyle = a.color;
                ctx.font = `${a.bold ? 'bold ' : ''}${a.fontSize * scale}px sans-serif`;
                ctx.fillText(a.text, a.rect.x * w, a.rect.y * h + a.fontSize * scale);
                ctx.restore();
              }
            }

            // Permanently burn opaque solid black over every redaction box on pixel buffer
            ctx.save();
            ctx.globalAlpha = 1;
            ctx.fillStyle = '#000000';
            for (const r of redactions) {
              ctx.fillRect(
                Math.floor(r.rect.x * w),
                Math.floor(r.rect.y * h),
                Math.ceil(r.rect.w * w),
                Math.ceil(r.rect.h * h),
              );
            }
            ctx.restore();
          }

          const dataUrl = offscreen.toDataURL('image/png');
          const b64 = dataUrl.split(',')[1];
          const bin = atob(b64);
          const pngBytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) pngBytes[i] = bin.charCodeAt(i);

          // Free canvas immediately
          offscreen.width = 1;
          offscreen.height = 1;

          const size = getVisualPageSizePt(pageModel);
          return { pngBytes, widthPt: size.width, heightPt: size.height };
        },
      });

      const base = this.fileName().replace(/\.pdf$/i, '');
      const result = await this.exportService.exportBytes(bytes, {
        fileName: `${base}-redacted.pdf`,
        mimeType: 'application/pdf',
      });

      if (result.success) {
        if (options.deleteLocalSessionAfterExport) {
          await this.persistence.deleteSession(this.sessionId());
        }
        this.dirty.set(false);
        this.handoff.setUnsavedState(null);
        this.autosave.markDownloaded();
        this.notifications.success(
          'Secure Redacted PDF exported',
          `Sanitized "${result.fileName}" exported with all original streams, text, metadata, forms, and attachments removed.`,
        );
      }
    } catch (err) {
      this.notifications.error(
        'Secure redaction export failed',
        err instanceof Error ? err.message : 'Unable to generate redacted PDF.',
      );
    } finally {
      this.setBusy(false);
    }
  }

  // ==========================================================
  // UNDO / REDO & AUTOSAVE
  // ==========================================================

  undo(): void {
    this.history().undo();
  }

  redo(): void {
    this.history().redo();
  }

  private markDirty(): void {
    this.dirty.set(true);
    this.handoff.setUnsavedState({ type: 'pdf', fileName: this.fileName() });
    this.scheduleAutosave();
  }

  scheduleAutosave(): void {
    this.autosave.schedule(() => this.buildAutosavePayload(false));
  }

  async saveToBrowserNow(includeBlobs = true): Promise<void> {
    await this.autosave.flushNow(() => this.buildAutosavePayload(includeBlobs));
  }

  private buildAutosavePayload(includeBlobs: boolean) {
    if (!this.hasDocument()) return null;
    const state: PdfSerializedState = {
      pages: this.pages(),
      annotations: this.annotations(),
      formValues: this.formValues(),
      zoom: this.zoom(),
      viewMode: this.viewMode(),
      activePageIndex: this.activePageIndex(),
    };

    const assetKeys: string[] = [];
    const assets: BinaryAssetRecord[] = [];
    for (const srcId of this.sourceDocIds) {
      const key = `${this.sessionId()}:${srcId}`;
      assetKeys.push(key);
      if (includeBlobs) {
        const bytes = this.pdfDocService.getSourceBytes(srcId);
        if (bytes) {
          assets.push({
            key,
            sessionId: this.sessionId(),
            mimeType: 'application/pdf',
            data: bytes.slice().buffer,
            updatedAt: Date.now(),
          });
        }
      }
    }

    const session: DocumentSession = {
      id: this.sessionId(),
      schemaVersion: PERSISTENCE_SCHEMA_VERSION,
      type: 'pdf',
      fileName: this.fileName(),
      originalFileName: this.originalFileName(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      fileSize: this.metadata()?.fileSize ?? 0,
      isSessionOnly: this.persistence.settings().sessionOnlyMode,
      hasUnsavedChanges: this.dirty(),
      metadata: { ...(this.metadata() ?? { fileSize: 0 }), pageCount: this.pages().length },
      editorStateJson: JSON.stringify(state),
      binaryAssetKeys: assetKeys,
      revision: this.autosave.nextRevision(),
    };

    return { session, assets: includeBlobs ? assets : undefined };
  }

  private setBusy(busy: boolean, message = '', progress = 0): void {
    this.isBusy.set(busy);
    this.busyMessage.set(message);
    this.busyProgress.set(progress);
  }
}
