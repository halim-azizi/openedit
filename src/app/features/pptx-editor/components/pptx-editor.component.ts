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
  DocumentMetadata,
  DocumentSession,
  FidelityReport,
} from '../../../core/models/document.models';
import { PersistenceService } from '../../../core/persistence/persistence.service';
import { FileValidatorService } from '../../../core/security/file-validator.service';
import { AutosaveService } from '../../../core/services/autosave.service';
import { DocumentHandoffService } from '../../../core/services/document-handoff.service';
import { ExportService } from '../../../core/services/export.service';
import { KeyboardShortcutService } from '../../../core/services/keyboard-shortcut.service';
import { NotificationService } from '../../../core/services/notification.service';
import { DocumentHistoryStack, UndoRedoService } from '../../../core/services/undo-redo.service';
import { FidelityDialogComponent } from '../../../shared/components/fidelity-dialog.component';
import { IconComponent } from '../../../shared/components/icon.component';
import {
  PptxSerializedState,
  PresentationModel,
  SlideLayoutPreset,
  SlideModel,
  SlideObject,
  SlideObjectKind,
} from '../models/pptx.models';
import { PptxExportService } from '../services/pptx-export.service';
import { PptxImportService } from '../services/pptx-import.service';
import {
  alignSlideObjects,
  createSlideFromPreset,
  distributeSlideObjects,
} from '../utilities/pptx-units';
import { PptxCanvasComponent } from './pptx-canvas.component';

@Component({
  selector: 'oe-pptx-editor',
  standalone: true,
  imports: [DragDropModule, IconComponent, PptxCanvasComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pptx-editor.component.html',
  styleUrl: './pptx-editor.component.scss',
})
export class PptxEditorComponent implements OnInit, OnDestroy, HasUnsavedChanges {
  readonly Math = Math;

  readonly i18n = inject(I18nService);
  readonly autosave = inject(AutosaveService);
  private readonly pptxImport = inject(PptxImportService);
  private readonly pptxExport = inject(PptxExportService);
  private readonly exportService = inject(ExportService);
  private readonly persistence = inject(PersistenceService);
  private readonly handoff = inject(DocumentHandoffService);
  private readonly validator = inject(FileValidatorService);
  private readonly undoService = inject(UndoRedoService);
  private readonly shortcuts = inject(KeyboardShortcutService);
  private readonly notifications = inject(NotificationService);
  private readonly dialog = inject(MatDialog);

  private readonly slideCanvasRef = viewChild<PptxCanvasComponent>('slideCanvas');
  private readonly presenterOverlayRef = viewChild<ElementRef<HTMLDivElement>>('presenterOverlay');

  readonly sessionId = signal<string>(`pptx_${Date.now()}`);
  readonly fileName = signal<string>('presentation.pptx');
  readonly originalFileName = signal<string>('presentation.pptx');
  readonly presentation = signal<PresentationModel>({
    title: 'Untitled Presentation',
    slideWidthIn: 10,
    slideHeightIn: 5.625,
    slides: [],
  });
  readonly metadata = signal<DocumentMetadata>({ fileSize: 0 });
  readonly fidelityReport = signal<FidelityReport | null>(null);

  readonly activeSlideIndex = signal<number>(0);
  readonly selectedIds = signal<Set<string>>(new Set());
  readonly selectedLayoutPreset = signal<SlideLayoutPreset>('title-content');
  readonly zoom = signal<number>(0.85);
  readonly showGrid = signal<boolean>(false);
  readonly snapToGrid = signal<boolean>(false);
  readonly isPresenting = signal<boolean>(false);
  readonly dirty = signal<boolean>(false);

  readonly hasDeck = computed(() => this.presentation().slides.length > 0);
  readonly history = computed<DocumentHistoryStack>(() =>
    this.undoService.getStack(this.sessionId()),
  );
  readonly activeSlide = computed<SlideModel | null>(
    () => this.presentation().slides[this.activeSlideIndex()] ?? null,
  );
  readonly primarySelectedObject = computed<SlideObject | null>(() => {
    const slide = this.activeSlide();
    const ids = this.selectedIds();
    if (!slide || ids.size === 0) return null;
    const firstId = Array.from(ids)[0];
    return slide.objects.find((o) => o.id === firstId) ?? null;
  });
  readonly aspectRatioKey = computed(() =>
    Math.abs(this.presentation().slideHeightIn - 7.5) < 0.2 ? '4:3' : '16:9',
  );
  readonly presenterZoom = computed(() => {
    if (typeof window === 'undefined') return 1;
    const maxW = window.innerWidth - 60;
    const maxH = window.innerHeight - 110;
    const zW = maxW / (this.presentation().slideWidthIn * 96);
    const zH = maxH / (this.presentation().slideHeightIn * 96);
    return Math.max(0.4, Math.min(2, Math.min(zW, zH)));
  });

  private unregisterShortcuts: Array<() => void> = [];
  private clipboardObjects: SlideObject[] = [];

  ngOnInit(): void {
    this.registerShortcuts();
    const pending = this.handoff.consumePending('pptx');
    if (pending) {
      if (pending.kind === 'file' && pending.bytes && pending.fileName) {
        void this.openPptxBytes(pending.bytes, pending.fileName);
      } else if (pending.kind === 'blank') {
        this.createBlankDeck();
      } else if (pending.kind === 'session' && pending.sessionId) {
        void this.restoreSession(pending.sessionId);
      } else if (pending.kind === 'sample' && pending.sampleUrl) {
        void this.loadFromUrl(pending.sampleUrl, pending.fileName ?? 'sample-deck.pptx');
      }
    }
  }

  ngOnDestroy(): void {
    this.autosave.cancelPending();
    this.handoff.setUnsavedState(null);
    for (const u of this.unregisterShortcuts) u();
  }

  hasUnsavedChanges(): boolean {
    return this.dirty() && this.hasDeck();
  }

  private registerShortcuts(): void {
    this.unregisterShortcuts.push(
      this.shortcuts.register({
        id: 'pptx-undo',
        keys: 'Mod+Z',
        description: 'Undo slide edit',
        category: 'PowerPoint (PPTX)',
        handler: () => this.undo(),
      }),
      this.shortcuts.register({
        id: 'pptx-redo',
        keys: 'Mod+Shift+Z',
        description: 'Redo slide edit',
        category: 'PowerPoint (PPTX)',
        handler: () => this.redo(),
      }),
      this.shortcuts.register({
        id: 'pptx-redo-y',
        keys: 'Mod+Y',
        description: 'Redo slide edit',
        category: 'PowerPoint (PPTX)',
        handler: () => this.redo(),
      }),
      this.shortcuts.register({
        id: 'pptx-copy',
        keys: 'Mod+C',
        description: 'Copy selected slide objects',
        category: 'PowerPoint (PPTX)',
        handler: () => this.copySelected(),
      }),
      this.shortcuts.register({
        id: 'pptx-paste',
        keys: 'Mod+V',
        description: 'Paste copied slide objects',
        category: 'PowerPoint (PPTX)',
        handler: () => this.pasteCopied(),
      }),
      this.shortcuts.register({
        id: 'pptx-delete',
        keys: 'Delete',
        description: 'Delete selected objects',
        category: 'PowerPoint (PPTX)',
        handler: () => this.deleteSelected(),
      }),
      this.shortcuts.register({
        id: 'pptx-save',
        keys: 'Mod+S',
        description: 'Save presentation session locally',
        category: 'PowerPoint (PPTX)',
        allowInInput: true,
        handler: () => void this.saveToBrowserNow(),
      }),
      this.shortcuts.register({
        id: 'pptx-escape',
        keys: 'Escape',
        description: 'Exit presentation mode or deselect',
        category: 'PowerPoint (PPTX)',
        allowInInput: true,
        handler: () => {
          if (this.isPresenting()) this.exitPresentation();
          else this.selectedIds.set(new Set());
        },
      }),
      this.shortcuts.register({
        id: 'pptx-arrow-right',
        keys: 'ArrowRight',
        description: 'Nudge object right or next slide in presentation mode',
        category: 'PowerPoint (PPTX)',
        handler: () => {
          if (this.isPresenting()) this.stepPresentation(1);
          else this.nudgeSelected(0.1, 0);
        },
      }),
      this.shortcuts.register({
        id: 'pptx-arrow-left',
        keys: 'ArrowLeft',
        description: 'Nudge object left or previous slide in presentation mode',
        category: 'PowerPoint (PPTX)',
        handler: () => {
          if (this.isPresenting()) this.stepPresentation(-1);
          else this.nudgeSelected(-0.1, 0);
        },
      }),
      this.shortcuts.register({
        id: 'pptx-arrow-up',
        keys: 'ArrowUp',
        description: 'Nudge object up',
        category: 'PowerPoint (PPTX)',
        handler: () => this.nudgeSelected(0, -0.1),
      }),
      this.shortcuts.register({
        id: 'pptx-arrow-down',
        keys: 'ArrowDown',
        description: 'Nudge object down',
        category: 'PowerPoint (PPTX)',
        handler: () => this.nudgeSelected(0, 0.1),
      }),
      this.shortcuts.register({
        id: 'pptx-space-present',
        keys: 'Space',
        description: 'Next slide in presentation mode',
        category: 'PowerPoint (PPTX)',
        handler: () => {
          if (this.isPresenting()) this.stepPresentation(1);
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
    if (!validated.valid || validated.type !== 'pptx' || !validated.bytes) {
      this.notifications.error(
        validated.errorTitle ?? 'Invalid PPTX file',
        validated.errorMessage ?? 'Please select a valid .pptx presentation.',
      );
      return;
    }
    await this.openPptxBytes(validated.bytes, validated.fileName);
  }

  async loadSamplePptx(): Promise<void> {
    await this.loadFromUrl(
      resolveAppAssetUrl('assets/samples/sample-deck.pptx'),
      'sample-deck.pptx',
    );
  }

  private async loadFromUrl(url: string, name: string): Promise<void> {
    try {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const buf = await resp.arrayBuffer();
      await this.openPptxBytes(buf, name);
    } catch (err) {
      this.notifications.error(
        'Could not load sample PPTX',
        err instanceof Error ? err.message : 'Unable to fetch sample deck.',
      );
    }
  }

  createBlankDeck(): void {
    this.sessionId.set(`pptx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
    this.fileName.set('untitled-presentation.pptx');
    this.originalFileName.set('untitled-presentation.pptx');
    const titleSlide = createSlideFromPreset('title', 10, 5.625);
    this.presentation.set({
      title: 'Untitled Presentation',
      slideWidthIn: 10,
      slideHeightIn: 5.625,
      slides: [titleSlide],
    });
    this.metadata.set({ title: 'Untitled Presentation', slideCount: 1, fileSize: 0 });
    this.fidelityReport.set(null);
    this.activeSlideIndex.set(0);
    this.selectedIds.set(new Set());
    this.dirty.set(false);
    this.autosave.reset();
    void this.saveToBrowserNow();
  }

  private async openPptxBytes(bytes: ArrayBuffer, name: string): Promise<void> {
    try {
      const imported = await this.pptxImport.importPptx(bytes.slice(0), name);
      this.sessionId.set(`pptx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      this.fileName.set(name);
      this.originalFileName.set(name);
      this.presentation.set(imported.presentation);
      this.metadata.set(imported.metadata);
      this.fidelityReport.set(imported.fidelityReport);
      this.activeSlideIndex.set(0);
      this.selectedIds.set(new Set());
      this.dirty.set(false);
      this.autosave.reset();

      if (imported.fidelityReport.hasCriticalLoss) {
        this.notifications.warning(
          'Unsupported PPTX features detected',
          imported.fidelityReport.overallMessage,
        );
      }

      await this.saveToBrowserNow();
    } catch (err) {
      this.notifications.error(
        'Unable to open PPTX',
        err instanceof Error ? err.message : 'Could not parse this PowerPoint package.',
      );
    }
  }

  private async restoreSession(sessionId: string): Promise<void> {
    const recovered = await this.persistence.loadSession(sessionId);
    if (!recovered) {
      this.notifications.error('Session not found', 'Saved presentation session not found.');
      return;
    }
    const { session } = recovered;
    const state = JSON.parse(session.editorStateJson) as PptxSerializedState;
    this.sessionId.set(session.id);
    this.fileName.set(session.fileName);
    this.originalFileName.set(session.originalFileName);
    this.presentation.set(state.presentation);
    this.activeSlideIndex.set(state.activeSlideIndex || 0);
    this.zoom.set(state.zoom || 0.85);
    this.metadata.set(session.metadata);
    this.fidelityReport.set(session.fidelityReport ?? null);
    this.selectedIds.set(new Set());
    this.dirty.set(false);
    this.notifications.success('Presentation restored', `Recovered "${session.fileName}".`);
  }

  // Undoable state mutation helper
  private commitPresentation(label: string, next: PresentationModel, coalesceKey?: string): void {
    const prev = this.presentation();
    this.history().execute({
      id: `pptx_${Date.now()}_${Math.random()}`,
      label,
      timestamp: Date.now(),
      coalesceKey,
      execute: () => {
        this.presentation.set(next);
        this.markDirty();
      },
      undo: () => {
        this.presentation.set(prev);
        this.activeSlideIndex.set(
          Math.min(this.activeSlideIndex(), Math.max(0, prev.slides.length - 1)),
        );
        this.markDirty();
      },
    });
  }

  private mutateActiveSlide(
    label: string,
    updater: (slide: SlideModel) => SlideModel,
    coalesceKey?: string,
  ): void {
    const pres = this.presentation();
    const idx = this.activeSlideIndex();
    const cur = pres.slides[idx];
    if (!cur) return;
    const nextSlides = pres.slides.map((s, i) => (i === idx ? updater(s) : s));
    this.commitPresentation(label, { ...pres, slides: nextSlides }, coalesceKey);
  }

  // Slide Management
  selectSlide(index: number): void {
    this.activeSlideIndex.set(index);
    this.selectedIds.set(new Set());
  }

  addSlide(): void {
    const pres = this.presentation();
    const newSlide = createSlideFromPreset(
      this.selectedLayoutPreset(),
      pres.slideWidthIn,
      pres.slideHeightIn,
    );
    const insertAt = this.activeSlideIndex() + 1;
    const nextSlides = [...pres.slides];
    nextSlides.splice(insertAt, 0, newSlide);
    this.commitPresentation('Add slide', { ...pres, slides: nextSlides });
    this.activeSlideIndex.set(insertAt);
    this.selectedIds.set(new Set());
  }

  duplicateCurrentSlide(): void {
    const pres = this.presentation();
    const cur = this.activeSlide();
    if (!cur) return;
    const copy: SlideModel = {
      ...structuredClone(cur),
      id: `slide_dup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      objects: cur.objects.map((o) => ({
        ...structuredClone(o),
        id: `obj_dup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      })),
    };
    const insertAt = this.activeSlideIndex() + 1;
    const nextSlides = [...pres.slides];
    nextSlides.splice(insertAt, 0, copy);
    this.commitPresentation('Duplicate slide', { ...pres, slides: nextSlides });
    this.activeSlideIndex.set(insertAt);
  }

  deleteCurrentSlide(): void {
    const pres = this.presentation();
    if (pres.slides.length <= 1) return;
    const idx = this.activeSlideIndex();
    const nextSlides = pres.slides.filter((_, i) => i !== idx);
    this.commitPresentation('Delete slide', { ...pres, slides: nextSlides });
    this.activeSlideIndex.set(Math.min(idx, nextSlides.length - 1));
    this.selectedIds.set(new Set());
  }

  onSlideDrop(event: CdkDragDrop<SlideModel[]>): void {
    if (event.previousIndex === event.currentIndex) return;
    this.moveSlide(event.previousIndex, event.currentIndex);
  }

  moveSlide(fromIndex: number, toIndex: number): void {
    const pres = this.presentation();
    if (toIndex < 0 || toIndex >= pres.slides.length) return;
    const nextSlides = [...pres.slides];
    moveItemInArray(nextSlides, fromIndex, toIndex);
    this.commitPresentation('Reorder slides', { ...pres, slides: nextSlides });
    this.activeSlideIndex.set(toIndex);
  }

  updateSlideBackground(color: string): void {
    this.mutateActiveSlide(
      'Change slide background',
      (s) => ({ ...s, backgroundColor: color }),
      'bg',
    );
  }

  updateSlideNotes(notes: string): void {
    this.mutateActiveSlide(
      'Edit speaker notes',
      (s) => ({ ...s, notes }),
      `notes:${this.activeSlideIndex()}`,
    );
  }

  setSlideSize(ratio: string): void {
    const pres = this.presentation();
    const next =
      ratio === '4:3'
        ? { ...pres, slideWidthIn: 10, slideHeightIn: 7.5 }
        : { ...pres, slideWidthIn: 10, slideHeightIn: 5.625 };
    this.commitPresentation(`Change slide ratio to ${ratio}`, next);
  }

  slidePreviewTitle(slide: SlideModel): string {
    const firstText = slide.objects.find((o) => o.text?.trim())?.text?.trim();
    return firstText ? firstText.slice(0, 34) : 'Empty slide';
  }

  thumbTextColor(hexBg: string): string {
    const cleaned = (hexBg || '#ffffff').replace('#', '').trim();
    const full =
      cleaned.length === 3
        ? cleaned
            .split('')
            .map((c) => c + c)
            .join('')
        : cleaned.padEnd(6, 'f').slice(0, 6);
    const num = Number.parseInt(full, 16);
    if (Number.isNaN(num)) return '#0f172a';
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return luminance < 0.5 ? '#f8fafc' : '#0f172a';
  }

  // Object Editing
  insertObject(kind: SlideObjectKind): void {
    const slide = this.activeSlide();
    if (!slide) return;
    const maxZ = slide.objects.reduce((m, o) => Math.max(m, o.zIndex), 0);
    const id = `obj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const obj: SlideObject = {
      id,
      kind,
      name: `${kind.charAt(0).toUpperCase() + kind.slice(1)} ${slide.objects.length + 1}`,
      xIn: 1.2 + (slide.objects.length % 4) * 0.25,
      yIn: 1.2 + (slide.objects.length % 4) * 0.25,
      wIn: kind === 'text' ? 4.2 : kind === 'line' || kind === 'arrow' ? 3 : 2.2,
      hIn: kind === 'text' ? 1.1 : kind === 'line' || kind === 'arrow' ? 0.35 : 1.4,
      rotation: 0,
      zIndex: maxZ + 1,
      opacity: 1,
      locked: false,
      text: kind === 'text' ? 'Double-click to edit text' : undefined,
      fontFamily: 'Arial',
      fontSizePt: 20,
      color: '#0f172a',
      align: 'left',
      valign: 'top',
      listType: 'none',
      fillColor: kind === 'text' || kind === 'line' || kind === 'arrow' ? 'transparent' : '#dbeafe',
      strokeColor: kind === 'text' ? 'transparent' : '#1d4ed8',
      strokeWidthPt: kind === 'text' ? 0 : 2,
    };

    this.mutateActiveSlide(`Insert ${kind}`, (s) => ({ ...s, objects: [...s.objects, obj] }));
    this.selectedIds.set(new Set([id]));
  }

  onInsertImage(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    const slide = this.activeSlide();
    if (!file || !slide) return;

    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || 320;
        canvas.height = img.naturalHeight || 200;
        canvas.getContext('2d')?.drawImage(img, 0, 0);
        const isJpg = file.type === 'image/jpeg';
        const dataUrl = isJpg
          ? canvas.toDataURL('image/jpeg', 0.92)
          : canvas.toDataURL('image/png');
        const ratio = canvas.width / Math.max(1, canvas.height);
        const wIn = 3.4;
        const hIn = Math.max(0.5, Math.min(4.2, wIn / ratio));
        const maxZ = slide.objects.reduce((m, o) => Math.max(m, o.zIndex), 0);
        const id = `img_${Date.now()}`;

        const obj: SlideObject = {
          id,
          kind: 'image',
          name: file.name,
          xIn: 1.5,
          yIn: 1.2,
          wIn,
          hIn,
          rotation: 0,
          zIndex: maxZ + 1,
          opacity: 1,
          locked: false,
          dataUrl,
          mimeType: isJpg ? 'image/jpeg' : 'image/png',
          aspectRatio: ratio,
          aspectLocked: true,
          altText: file.name,
        };
        this.mutateActiveSlide('Insert image', (s) => ({ ...s, objects: [...s.objects, obj] }));
        this.selectedIds.set(new Set([id]));
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  }

  selectObjectById(id: string): void {
    this.selectedIds.set(new Set([id]));
  }

  editSelectedInline(): void {
    const obj = this.primarySelectedObject();
    if (!obj) return;
    this.slideCanvasRef()?.startInlineEdit(obj.id);
  }

  onObjectTransform(evt: {
    id: string;
    xIn: number;
    yIn: number;
    wIn: number;
    hIn: number;
    rotation: number;
  }): void {
    this.mutateActiveSlide(
      'Transform object',
      (s) => ({
        ...s,
        objects: s.objects.map((o) =>
          o.id === evt.id
            ? {
                ...o,
                xIn: evt.xIn,
                yIn: evt.yIn,
                wIn: evt.wIn,
                hIn: evt.hIn,
                rotation: evt.rotation,
              }
            : o,
        ),
      }),
      `xform:${evt.id}`,
    );
  }

  onObjectTextCommit(evt: { id: string; text: string }): void {
    this.mutateActiveSlide('Edit slide text', (s) => ({
      ...s,
      objects: s.objects.map((o) => (o.id === evt.id ? { ...o, text: evt.text } : o)),
    }));
  }

  patchSelectedObject(patch: Partial<SlideObject>): void {
    const sel = this.primarySelectedObject();
    if (!sel) return;
    this.mutateActiveSlide(
      `Edit ${sel.name}`,
      (s) => ({
        ...s,
        objects: s.objects.map((o) => (o.id === sel.id ? { ...o, ...patch } : o)),
      }),
      `prop:${sel.id}`,
    );
  }

  nudgeSelected(dxIn: number, dyIn: number): void {
    const ids = this.selectedIds();
    if (ids.size === 0) return;
    this.mutateActiveSlide(
      'Move object',
      (s) => ({
        ...s,
        objects: s.objects.map((o) =>
          ids.has(o.id) && !o.locked
            ? {
                ...o,
                xIn: Math.round((o.xIn + dxIn) * 1000) / 1000,
                yIn: Math.round((o.yIn + dyIn) * 1000) / 1000,
              }
            : o,
        ),
      }),
      'nudge',
    );
  }

  changeZOrder(direction: 'front' | 'back'): void {
    const ids = this.selectedIds();
    if (ids.size === 0) return;
    this.mutateActiveSlide(`Send to ${direction}`, (s) => {
      const zs = s.objects.map((o) => o.zIndex);
      const maxZ = zs.length ? Math.max(...zs) : 1;
      const minZ = zs.length ? Math.min(...zs) : 1;
      return {
        ...s,
        objects: s.objects.map((o) =>
          ids.has(o.id) ? { ...o, zIndex: direction === 'front' ? maxZ + 1 : minZ - 1 } : o,
        ),
      };
    });
  }

  alignSelected(mode: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'): void {
    const ids = this.selectedIds();
    if (ids.size === 0) return;
    const pres = this.presentation();
    this.mutateActiveSlide(`Align ${mode}`, (s) => ({
      ...s,
      objects: alignSlideObjects(s.objects, ids, mode, pres.slideWidthIn, pres.slideHeightIn),
    }));
  }

  distributeSelected(axis: 'horizontal' | 'vertical'): void {
    const ids = this.selectedIds();
    if (ids.size < 3) return;
    this.mutateActiveSlide(`Distribute ${axis}`, (s) => ({
      ...s,
      objects: distributeSlideObjects(s.objects, ids, axis),
    }));
  }

  copySelected(): void {
    const slide = this.activeSlide();
    const ids = this.selectedIds();
    if (!slide || ids.size === 0) return;
    this.clipboardObjects = slide.objects
      .filter((o) => ids.has(o.id))
      .map((o) => structuredClone(o));
  }

  pasteCopied(): void {
    if (this.clipboardObjects.length === 0) return;
    const slide = this.activeSlide();
    if (!slide) return;
    let z = slide.objects.reduce((m, o) => Math.max(m, o.zIndex), 0);
    const created = this.clipboardObjects.map((o) => {
      z += 1;
      return {
        ...structuredClone(o),
        id: `paste_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        xIn: o.xIn + 0.25,
        yIn: o.yIn + 0.25,
        zIndex: z,
      };
    });
    this.mutateActiveSlide('Paste objects', (s) => ({ ...s, objects: [...s.objects, ...created] }));
    this.selectedIds.set(new Set(created.map((c) => c.id)));
  }

  duplicateSelected(): void {
    this.copySelected();
    this.pasteCopied();
  }

  deleteSelected(): void {
    const ids = this.selectedIds();
    if (ids.size === 0) return;
    this.mutateActiveSlide('Delete object(s)', (s) => ({
      ...s,
      objects: s.objects.filter((o) => !ids.has(o.id)),
    }));
    this.selectedIds.set(new Set());
  }

  adjustZoom(delta: number): void {
    this.zoom.set(Math.max(0.4, Math.min(2, Math.round((this.zoom() + delta) * 100) / 100)));
  }

  openFidelityReport(): void {
    const rep = this.fidelityReport();
    if (!rep) return;
    this.dialog.open(FidelityDialogComponent, { data: rep });
  }

  // Presentation Mode
  startPresentation(fromFirst: boolean): void {
    if (fromFirst) this.activeSlideIndex.set(0);
    this.selectedIds.set(new Set());
    this.isPresenting.set(true);
    setTimeout(() => {
      const el = this.presenterOverlayRef()?.nativeElement;
      if (el && typeof el.requestFullscreen === 'function') {
        void el.requestFullscreen().catch(() => {
          // Graceful non-fullscreen fallback
        });
      }
    }, 0);
  }

  stepPresentation(delta: number): void {
    const total = this.presentation().slides.length;
    const next = Math.max(0, Math.min(total - 1, this.activeSlideIndex() + delta));
    this.activeSlideIndex.set(next);
  }

  exitPresentation(): void {
    this.isPresenting.set(false);
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
  }

  // Exports
  async exportPptx(): Promise<void> {
    if (!this.hasDeck()) return;
    try {
      const bytes = await this.pptxExport.exportToPptx(this.presentation());
      const res = await this.exportService.exportBytes(bytes, {
        fileName: this.fileName().endsWith('.pptx') ? this.fileName() : `${this.fileName()}.pptx`,
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      });
      if (res.success) {
        this.dirty.set(false);
        this.handoff.setUnsavedState(null);
        this.autosave.markDownloaded();
        this.notifications.success(
          'PPTX exported',
          `Downloaded "${res.fileName}" (${this.i18n.formatFileSize(res.byteLength)}).`,
        );
      }
    } catch (err) {
      this.notifications.error(
        'PPTX export failed',
        err instanceof Error ? err.message : 'Unable to export PPTX.',
      );
    }
  }

  async exportPdf(): Promise<void> {
    if (!this.hasDeck()) return;
    try {
      const bytes = await this.pptxExport.exportToPdf(this.presentation());
      const base = this.fileName().replace(/\.pptx$/i, '');
      const res = await this.exportService.exportBytes(bytes, {
        fileName: `${base}.pdf`,
        mimeType: 'application/pdf',
      });
      if (res.success) {
        this.notifications.success('Presentation PDF exported', `Downloaded "${res.fileName}".`);
      }
    } catch (err) {
      this.notifications.error(
        'PDF export failed',
        err instanceof Error ? err.message : 'Unable to export slides to PDF.',
      );
    }
  }

  // Undo / Redo & Autosave
  undo(): void {
    this.history().undo();
  }

  redo(): void {
    this.history().redo();
  }

  private markDirty(): void {
    this.dirty.set(true);
    this.handoff.setUnsavedState({ type: 'pptx', fileName: this.fileName() });
    this.scheduleAutosave();
  }

  scheduleAutosave(): void {
    this.autosave.schedule(() => this.buildAutosavePayload());
  }

  async saveToBrowserNow(): Promise<void> {
    await this.autosave.flushNow(() => this.buildAutosavePayload());
  }

  private buildAutosavePayload() {
    if (!this.hasDeck()) return null;
    const state: PptxSerializedState = {
      presentation: this.presentation(),
      activeSlideIndex: this.activeSlideIndex(),
      zoom: this.zoom(),
    };
    const json = JSON.stringify(state);
    const session: DocumentSession = {
      id: this.sessionId(),
      schemaVersion: PERSISTENCE_SCHEMA_VERSION,
      type: 'pptx',
      fileName: this.fileName(),
      originalFileName: this.originalFileName(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      fileSize: this.metadata().fileSize || json.length,
      isSessionOnly: this.persistence.settings().sessionOnlyMode,
      hasUnsavedChanges: this.dirty(),
      metadata: { ...this.metadata(), slideCount: this.presentation().slides.length },
      editorStateJson: json,
      fidelityReport: this.fidelityReport() ?? undefined,
      binaryAssetKeys: [],
      revision: this.autosave.nextRevision(),
    };
    return { session };
  }
}
