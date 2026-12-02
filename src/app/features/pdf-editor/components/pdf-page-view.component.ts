import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { RenderTask } from 'pdfjs-dist';
import {
  NormalizedPoint,
  NormalizedRect,
  PdfAnnotation,
  PdfDetectedTextLine,
  PdfFormFieldModel,
  PdfInlineTextEditAnnotation,
  PdfPageModel,
  PdfSearchMatch,
  PdfTool,
} from '../models/pdf.models';
import { PdfDocumentService, RenderedTextSpan } from '../services/pdf-document.service';
import { clamp01, getVisualPageSizePt } from '../utilities/pdf-coords';

@Component({
  selector: 'oe-pdf-page-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        align-items: center;
        margin: 14px auto;
      }
      .page-frame {
        position: relative;
        background: #ffffff;
        box-shadow: var(--oe-shadow-page);
        border: 1px solid rgba(15, 23, 42, 0.12);
        overflow: hidden;
        user-select: none;
      }
      .page-canvas {
        display: block;
      }
      .page-placeholder {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        color: #64748b;
        font-size: 13px;
        background: #f8fafc;
      }
      .search-layer,
      .overlay-svg,
      .annot-dom-layer,
      .inline-text-hit-layer,
      .form-layer {
        position: absolute;
        inset: 0;
        pointer-events: none;
      }
      .inline-text-hit {
        position: absolute;
        pointer-events: auto;
        cursor: text;
        background: transparent;
        border: 1px solid transparent;
        border-radius: 2px;
        padding: 0;
        transition:
          background 100ms ease,
          border-color 100ms ease;

        &:hover,
        &:focus-visible {
          background: rgba(29, 78, 216, 0.08);
          border-color: rgba(29, 78, 216, 0.55);
          outline: none;
        }
      }
      .inline-edit-surface {
        position: relative;
        min-width: 100%;
        height: 100%;
        display: flex;
        align-items: center;
        box-sizing: border-box;
        cursor: text;
      }
      .inline-edit-display {
        white-space: pre;
        line-height: 1.1;
        padding: 0 2px;
        min-width: 100%;
        min-height: 100%;
        display: flex;
        align-items: center;
        border-radius: 2px;
        border: 1px solid transparent;
        cursor: text;
        text-align: left;

        &.edit-mode-hover:hover {
          border-color: rgba(29, 78, 216, 0.55);
        }
      }
      .inline-edit-input {
        width: 100%;
        min-width: 100%;
        height: 100%;
        border: none;
        outline: 1.5px solid #1d4ed8;
        border-radius: 2px;
        padding: 0 2px;
        margin: 0;
        line-height: 1.1;
        box-sizing: border-box;
        box-shadow: 0 2px 8px rgba(15, 23, 42, 0.14);
      }
      .overlay-svg {
        width: 100%;
        height: 100%;
      }
      .interaction-capture {
        position: absolute;
        inset: 0;
        z-index: 15;
        cursor: crosshair;
      }
      .annot-item {
        position: absolute;
        pointer-events: auto;
        box-sizing: border-box;
        cursor: move;

        &.selected {
          outline: 2px solid #1d4ed8;
          outline-offset: 1px;
        }
      }
      .resize-handle {
        position: absolute;
        right: -5px;
        bottom: -5px;
        width: 10px;
        height: 10px;
        background: #1d4ed8;
        border: 1.5px solid #ffffff;
        border-radius: 2px;
        cursor: nwse-resize;
      }
      .form-widget {
        position: absolute;
        pointer-events: auto;
        z-index: 12;
        box-sizing: border-box;
      }
      .form-input {
        width: 100%;
        height: 100%;
        font-size: 12px;
        border: 1px solid rgba(29, 78, 216, 0.45);
        background: rgba(219, 234, 254, 0.42);
        color: #0f172a;
        padding: 2px 4px;
        border-radius: 2px;
        &:focus {
          outline: 2px solid #1d4ed8;
          background: rgba(255, 255, 255, 0.95);
        }
      }
      .search-box {
        position: absolute;
        background: rgba(250, 204, 21, 0.42);
        border: 1px solid rgba(202, 138, 4, 0.7);
        border-radius: 2px;
        &.active {
          background: rgba(249, 115, 22, 0.52);
          border-color: #ea580c;
        }
      }
      .page-label {
        margin-top: 6px;
        font-size: 11.5px;
        color: var(--oe-text-muted);
      }
    `,
  ],
  template: `
    <div
      #pageContainer
      class="page-frame"
      [style.width.px]="displayWidth()"
      [style.height.px]="displayHeight()"
      [attr.data-page-id]="page().id"
      [attr.data-page-index]="pageIndex()"
    >
      <canvas #pdfCanvas class="page-canvas"></canvas>

      @if (!isRendered()) {
        <div class="page-placeholder">Rendering page {{ pageIndex() + 1 }}...</div>
      }

      <!-- Selectable Text Layer -->
      <div
        class="oe-pdf-text-layer"
        [style.pointer-events]="isTextSelectionTool() ? 'auto' : 'none'"
        [style.z-index]="isTextSelectionTool() ? 18 : 5"
        (mouseup)="onTextLayerMouseUp()"
        (dblclick)="onTextLayerDblClick($event)"
      >
        @for (span of textSpans(); track $index) {
          <span
            [style.left.%]="span.leftPct"
            [style.top.%]="span.topPct"
            [style.font-size.px]="span.fontSizePx"
            >{{ span.str }}</span
          >
        }
      </div>

      <!-- Search Match Highlights -->
      <div class="search-layer" style="z-index: 8;">
        @for (m of searchMatches(); track m.id) {
          <div
            class="search-box"
            [class.active]="m.id === activeMatchId()"
            [style.left.%]="m.rect.x * 100"
            [style.top.%]="m.rect.y * 100"
            [style.width.%]="m.rect.w * 100"
            [style.height.%]="m.rect.h * 100"
          ></div>
        }
      </div>

      <!-- Vector SVG Layer for Markups, Freehand Drawing, Shapes, and Lines -->
      <svg
        class="overlay-svg"
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        style="z-index: 10;"
      >
        @for (a of annotations(); track a.id) {
          @if (a.kind === 'highlight') {
            @for (r of a.rects; track $index) {
              <rect
                [attr.x]="r.x * 1000"
                [attr.y]="r.y * 1000"
                [attr.width]="r.w * 1000"
                [attr.height]="r.h * 1000"
                [attr.fill]="a.color"
                [attr.fill-opacity]="a.opacity"
              />
            }
          }
          @if (a.kind === 'underline') {
            @for (r of a.rects; track $index) {
              <line
                [attr.x1]="r.x * 1000"
                [attr.y1]="(r.y + r.h) * 1000"
                [attr.x2]="(r.x + r.w) * 1000"
                [attr.y2]="(r.y + r.h) * 1000"
                [attr.stroke]="a.color"
                stroke-width="3"
              />
            }
          }
          @if (a.kind === 'strike') {
            @for (r of a.rects; track $index) {
              <line
                [attr.x1]="r.x * 1000"
                [attr.y1]="(r.y + r.h / 2) * 1000"
                [attr.x2]="(r.x + r.w) * 1000"
                [attr.y2]="(r.y + r.h / 2) * 1000"
                [attr.stroke]="a.color"
                stroke-width="3"
              />
            }
          }
          @if (a.kind === 'draw' && a.points.length > 1) {
            <polyline
              fill="none"
              [attr.points]="toSvgPoints(a.points)"
              [attr.stroke]="a.strokeColor"
              [attr.stroke-width]="a.strokeWidth * 2"
              [attr.stroke-opacity]="a.opacity"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          }
          @if (a.kind === 'rect') {
            <rect
              [attr.x]="a.rect.x * 1000"
              [attr.y]="a.rect.y * 1000"
              [attr.width]="a.rect.w * 1000"
              [attr.height]="a.rect.h * 1000"
              [attr.stroke]="a.strokeColor"
              [attr.stroke-width]="a.strokeWidth * 2"
              [attr.fill]="a.fillColor === 'transparent' ? 'none' : a.fillColor"
              [attr.opacity]="a.opacity"
            />
          }
          @if (a.kind === 'ellipse') {
            <ellipse
              [attr.cx]="(a.rect.x + a.rect.w / 2) * 1000"
              [attr.cy]="(a.rect.y + a.rect.h / 2) * 1000"
              [attr.rx]="(a.rect.w / 2) * 1000"
              [attr.ry]="(a.rect.h / 2) * 1000"
              [attr.stroke]="a.strokeColor"
              [attr.stroke-width]="a.strokeWidth * 2"
              [attr.fill]="a.fillColor === 'transparent' ? 'none' : a.fillColor"
              [attr.opacity]="a.opacity"
            />
          }
          @if (a.kind === 'line' || a.kind === 'arrow') {
            <line
              [attr.x1]="(a.x1 ?? a.rect.x) * 1000"
              [attr.y1]="(a.y1 ?? a.rect.y) * 1000"
              [attr.x2]="(a.x2 ?? a.rect.x + a.rect.w) * 1000"
              [attr.y2]="(a.y2 ?? a.rect.y + a.rect.h) * 1000"
              [attr.stroke]="a.strokeColor"
              [attr.stroke-width]="a.strokeWidth * 2.2"
              [attr.opacity]="a.opacity"
            />
          }
        }

        @if (draftDrawPoints().length > 1) {
          <polyline
            fill="none"
            [attr.points]="toSvgPoints(draftDrawPoints())"
            stroke="#dc2626"
            stroke-width="4"
            stroke-linecap="round"
          />
        }

        @if (draftRect(); as dr) {
          <rect
            [attr.x]="dr.x * 1000"
            [attr.y]="dr.y * 1000"
            [attr.width]="dr.w * 1000"
            [attr.height]="dr.h * 1000"
            [attr.fill]="
              activeTool() === 'redact'
                ? 'rgba(0,0,0,0.65)'
                : activeTool() === 'highlight'
                  ? 'rgba(250,204,21,0.4)'
                  : 'rgba(29,78,216,0.12)'
            "
            [attr.stroke]="activeTool() === 'redact' ? '#ef4444' : '#1d4ed8'"
            stroke-width="3"
            stroke-dasharray="8 6"
          />
        }
      </svg>

      <!-- Interactive AcroForm Overlay -->
      <div class="form-layer">
        @for (field of formFields(); track field.id) {
          <div
            class="form-widget"
            [style.left.%]="field.rect.x * 100"
            [style.top.%]="field.rect.y * 100"
            [style.width.%]="field.rect.w * 100"
            [style.height.%]="field.rect.h * 100"
          >
            @if (field.kind === 'text') {
              <input
                type="text"
                class="form-input"
                [attr.aria-label]="field.name"
                [attr.data-form-field]="field.name"
                [disabled]="field.readOnly"
                [value]="formValues()[field.name] ?? field.value"
                (input)="
                  formFieldChange.emit({ name: field.name, value: $any($event.target).value })
                "
              />
            } @else if (field.kind === 'multiline') {
              <textarea
                class="form-input"
                [attr.aria-label]="field.name"
                [attr.data-form-field]="field.name"
                [disabled]="field.readOnly"
                [value]="formValues()[field.name] ?? field.value"
                (input)="
                  formFieldChange.emit({ name: field.name, value: $any($event.target).value })
                "
              ></textarea>
            } @else if (field.kind === 'checkbox') {
              <input
                type="checkbox"
                style="width: 100%; height: 100%; margin: 0; cursor: pointer;"
                [attr.aria-label]="field.name"
                [attr.data-form-field]="field.name"
                [disabled]="field.readOnly"
                [checked]="!!(formValues()[field.name] ?? field.value)"
                (change)="
                  formFieldChange.emit({ name: field.name, value: $any($event.target).checked })
                "
              />
            } @else if (
              field.kind === 'dropdown' || field.kind === 'listbox' || field.kind === 'radio'
            ) {
              <select
                class="form-input"
                [attr.aria-label]="field.name"
                [attr.data-form-field]="field.name"
                [disabled]="field.readOnly"
                [value]="formValues()[field.name] ?? field.value"
                (change)="
                  formFieldChange.emit({ name: field.name, value: $any($event.target).value })
                "
              >
                @for (opt of field.options ?? []; track opt) {
                  <option [value]="opt">{{ opt }}</option>
                }
              </select>
            }
          </div>
        }
      </div>

      <!-- Direct Click-to-Edit Detected Text Layer -->
      @if (activeTool() === 'edit-text') {
        <div class="inline-text-hit-layer" style="z-index: 16;">
          @for (line of uneditedTextLines(); track line.id) {
            <button
              type="button"
              class="inline-text-hit"
              [attr.data-testid]="'pdf-inline-line'"
              [attr.data-line-text]="line.text"
              [attr.aria-label]="'Edit PDF text: ' + line.text"
              [title]="'Click to edit: ' + line.text"
              [style.left.%]="line.rect.x * 100"
              [style.top.%]="line.rect.y * 100"
              [style.width.%]="line.rect.w * 100"
              [style.height.%]="line.rect.h * 100"
              (click)="onClickDetectedLine(line)"
            ></button>
          }
        </div>
      }

      <!-- DOM Annotations Layer (Selectable, Draggable, Resizable, Inline Text Edits) -->
      <div class="annot-dom-layer" [style.z-index]="activeTool() === 'edit-text' ? 19 : 14">
        @for (a of annotations(); track a.id) {
          <div
            class="annot-item"
            [class.selected]="a.id === selectedAnnotationId() && a.kind !== 'inline-edit'"
            [attr.data-annotation-id]="a.id"
            [attr.data-annotation-kind]="a.kind"
            [style.left.%]="a.rect.x * 100"
            [style.top.%]="a.rect.y * 100"
            [style.width.%]="a.kind === 'inline-edit' ? null : a.rect.w * 100"
            [style.min-width.%]="a.kind === 'inline-edit' ? a.rect.w * 100 : null"
            [style.height.%]="a.rect.h * 100"
            [style.opacity]="a.opacity"
            [style.transform]="a.rotation ? 'rotate(' + a.rotation + 'deg)' : null"
            [style.cursor]="a.kind === 'inline-edit' ? 'text' : 'move'"
            (pointerdown)="onAnnotationPointerDown($event, a)"
          >
            @if (a.kind === 'inline-edit') {
              <div class="inline-edit-surface" [style.background]="a.backgroundColor">
                @if (activeInlineEditId() === a.id) {
                  <input
                    type="text"
                    class="inline-edit-input"
                    data-testid="pdf-inline-text-input"
                    [attr.aria-label]="'Edit text line'"
                    [value]="a.text"
                    [size]="Math.max(4, a.text.length + 2)"
                    [style.background]="a.backgroundColor"
                    [style.color]="a.textColor"
                    [style.font-size.px]="a.fontSize * zoom()"
                    [style.font-weight]="a.bold ? '700' : '400'"
                    [style.font-style]="a.italic ? 'italic' : 'normal'"
                    [style.font-family]="fontCssFamily(a.fontFamily)"
                    (pointerdown)="$event.stopPropagation()"
                    (input)="onInlineInputChange(a, $any($event.target).value)"
                    (keydown)="onInlineInputKeydown($event)"
                    (blur)="inlineTextBlur.emit(a.id)"
                  />
                } @else {
                  <button
                    type="button"
                    class="inline-edit-display"
                    [class.edit-mode-hover]="activeTool() === 'edit-text'"
                    data-testid="pdf-inline-text-display"
                    [attr.aria-label]="'Edit PDF text: ' + (a.text || 'empty line')"
                    [style.background]="a.backgroundColor"
                    [style.color]="a.textColor"
                    [style.font-size.px]="a.fontSize * zoom()"
                    [style.font-weight]="a.bold ? '700' : '400'"
                    [style.font-style]="a.italic ? 'italic' : 'normal'"
                    [style.font-family]="fontCssFamily(a.fontFamily)"
                    (click)="onClickInlineEdit($event, a)"
                  >
                    {{ a.text }}
                  </button>
                }
              </div>
            } @else if (a.kind === 'text') {
              <div
                style="width: 100%; height: 100%; padding: 2px 4px; white-space: pre-wrap; overflow: hidden;"
                [style.color]="a.color"
                [style.font-size.px]="a.fontSize * zoom()"
                [style.font-weight]="a.bold ? '700' : '400'"
                [style.font-style]="a.italic ? 'italic' : 'normal'"
                [style.text-align]="a.align"
                [style.font-family]="
                  a.fontFamily === 'TimesRoman'
                    ? 'Georgia, serif'
                    : a.fontFamily === 'Courier'
                      ? 'monospace'
                      : 'sans-serif'
                "
              >
                {{ a.text }}
              </div>
            } @else if (a.kind === 'cover-replace') {
              <div
                style="width: 100%; height: 100%; padding: 2px 4px; white-space: pre-wrap; overflow: hidden; border: 1px dashed rgba(29,78,216,0.5);"
                [style.background]="a.backgroundColor"
                [style.color]="a.textColor"
                [style.font-size.px]="a.fontSize * zoom()"
                title="Cover-and-replace visual edit (not secure redaction)"
              >
                {{ a.replacementText }}
              </div>
            } @else if (a.kind === 'redact') {
              <div
                style="width: 100%; height: 100%; background: rgba(0, 0, 0, 0.88); border: 2px solid #ef4444; color: #fca5a5; font-size: 10px; font-weight: 700; display: flex; align-items: center; justify-content: center; letter-spacing: 0.05em;"
                title="Marked for True Secure Redaction"
              >
                REDACT
              </div>
            } @else if (a.kind === 'note') {
              <div
                style="width: 100%; height: 100%; padding: 5px 7px; border-radius: 4px; border: 1px solid #ca8a04; color: #1e293b; font-size: 11.5px; overflow: auto; box-shadow: 0 2px 6px rgba(0,0,0,0.15);"
                [style.background]="a.color"
              >
                <strong>Note:</strong> {{ a.content }}
              </div>
            } @else if (a.kind === 'stamp') {
              <div
                style="width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; border: 2.5px solid; border-radius: 4px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase;"
                [style.border-color]="a.color"
                [style.color]="a.color"
                [style.font-size.px]="Math.max(11, a.rect.h * displayHeight() * 0.44)"
              >
                {{ a.label }}
              </div>
            } @else if (a.kind === 'image' || a.kind === 'signature') {
              <img
                [src]="a.dataUrl"
                [alt]="a.kind === 'signature' ? 'Visual signature' : 'Inserted image'"
                style="width: 100%; height: 100%; object-fit: contain; pointer-events: none;"
              />
            }

            @if (a.id === selectedAnnotationId() && a.kind !== 'inline-edit') {
              <div
                class="resize-handle"
                title="Drag to resize"
                (pointerdown)="onResizePointerDown($event, a)"
              ></div>
            }
          </div>
        }
      </div>

      <!-- Tool Drawing/Creation Capture Surface -->
      @if (isCanvasDrawTool()) {
        <div
          class="interaction-capture"
          [attr.data-testid]="'pdf-page-capture-' + pageIndex()"
          (pointerdown)="onCreatePointerDown($event)"
          (pointermove)="onCreatePointerMove($event)"
          (pointerup)="onCreatePointerUp($event)"
        ></div>
      }
    </div>
    <div class="page-label">Page {{ pageIndex() + 1 }}</div>
  `,
})
export class PdfPageViewComponent implements AfterViewInit, OnChanges, OnDestroy {
  private readonly pdfService = inject(PdfDocumentService);
  private readonly pageContainerRef = viewChild<ElementRef<HTMLDivElement>>('pageContainer');
  private readonly canvasRef = viewChild<ElementRef<HTMLCanvasElement>>('pdfCanvas');

  readonly Math = Math;

  readonly page = input.required<PdfPageModel>();
  readonly pageIndex = input.required<number>();
  readonly zoom = input.required<number>();
  readonly activeTool = input.required<PdfTool>();
  readonly annotations = input<PdfAnnotation[]>([]);
  readonly selectedAnnotationId = input<string | null>(null);
  readonly activeInlineEditId = input<string | null>(null);
  readonly formFields = input<PdfFormFieldModel[]>([]);
  readonly formValues = input<Record<string, string | boolean>>({});
  readonly searchMatches = input<PdfSearchMatch[]>([]);
  readonly activeMatchId = input<string | null>(null);

  readonly becameVisible = output<number>();
  readonly selectAnnotation = output<string | null>();
  readonly beginInlineTextEdit = output<{
    pageId: string;
    line: PdfDetectedTextLine;
    backgroundColor: string;
    textColor: string;
  }>();
  readonly focusInlineTextEdit = output<string>();
  readonly inlineTextChange = output<{ id: string; text: string }>();
  readonly inlineTextBlur = output<string>();
  readonly createRectAnnotation = output<{
    pageId: string;
    tool: PdfTool;
    rect: NormalizedRect;
    x1?: number;
    y1?: number;
    x2?: number;
    y2?: number;
    selectedText?: string;
    multiRects?: NormalizedRect[];
  }>();
  readonly createFreehand = output<{ pageId: string; points: NormalizedPoint[] }>();
  readonly updateAnnotationRect = output<{ id: string; rect: NormalizedRect }>();
  readonly formFieldChange = output<{ name: string; value: string | boolean }>();

  readonly isRendered = signal(false);
  readonly textSpans = signal<RenderedTextSpan[]>([]);
  readonly detectedTextLines = signal<PdfDetectedTextLine[]>([]);
  readonly draftRect = signal<NormalizedRect | null>(null);
  readonly draftDrawPoints = signal<NormalizedPoint[]>([]);

  readonly uneditedTextLines = computed(() => {
    const editedLineIds = new Set(
      this.annotations()
        .filter((a): a is PdfInlineTextEditAnnotation => a.kind === 'inline-edit')
        .map((a) => a.lineId),
    );
    return this.detectedTextLines().filter((line) => !editedLineIds.has(line.id));
  });

  constructor() {
    effect(() => {
      const activeId = this.activeInlineEditId();
      if (!activeId) return;
      const onThisPage = this.annotations().some(
        (a) => a.id === activeId && a.kind === 'inline-edit',
      );
      if (!onThisPage) return;
      queueMicrotask(() => {
        const host = this.pageContainerRef()?.nativeElement;
        const inputEl = host?.querySelector<HTMLInputElement>(
          `[data-annotation-id="${activeId}"] input.inline-edit-input`,
        );
        if (inputEl && document.activeElement !== inputEl) {
          inputEl.focus();
          const len = inputEl.value.length;
          inputEl.setSelectionRange(len, len);
        }
      });
    });
  }

  readonly displayWidth = computed(() => {
    const size = getVisualPageSizePt(this.page());
    return Math.round(size.width * this.zoom());
  });

  readonly displayHeight = computed(() => {
    const size = getVisualPageSizePt(this.page());
    return Math.round(size.height * this.zoom());
  });

  readonly isTextSelectionTool = computed(() => {
    const t = this.activeTool();
    return (
      t === 'select' ||
      t === 'highlight' ||
      t === 'underline' ||
      t === 'strike' ||
      t === 'cover-replace' ||
      t === 'redact'
    );
  });

  readonly isCanvasDrawTool = computed(() => {
    const t = this.activeTool();
    return (
      t === 'text' ||
      t === 'draw' ||
      t === 'rect' ||
      t === 'ellipse' ||
      t === 'line' ||
      t === 'arrow' ||
      t === 'note' ||
      t === 'stamp' ||
      t === 'cover-replace' ||
      t === 'redact' ||
      t === 'highlight' ||
      t === 'underline' ||
      t === 'strike'
    );
  });

  private observer: IntersectionObserver | null = null;
  private isIntersecting = false;
  private currentTask: RenderTask | null = null;
  private dragStart: NormalizedPoint | null = null;
  private moveState: {
    mode: 'move' | 'resize';
    annotId: string;
    startClientX: number;
    startClientY: number;
    origRect: NormalizedRect;
  } | null = null;

  ngAfterViewInit(): void {
    const el = this.pageContainerRef()?.nativeElement;
    if (!el || typeof IntersectionObserver === 'undefined') {
      this.isIntersecting = true;
      void this.renderNow();
      return;
    }

    this.observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          this.isIntersecting = entry.isIntersecting;
          if (entry.isIntersecting) {
            this.becameVisible.emit(this.pageIndex());
            void this.renderNow();
          } else {
            this.releaseOffscreenCanvas();
          }
        }
      },
      { rootMargin: '450px 0px' },
    );
    this.observer.observe(el);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if ((changes['page'] || changes['zoom']) && this.isIntersecting) {
      void this.renderNow();
    }
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    this.cancelRender();
    this.releaseOffscreenCanvas();
  }

  private cancelRender(): void {
    if (this.currentTask) {
      try {
        this.currentTask.cancel();
      } catch {
        // ignore cancel race
      }
      this.currentTask = null;
    }
  }

  private releaseOffscreenCanvas(): void {
    this.cancelRender();
    const canvas = this.canvasRef()?.nativeElement;
    if (canvas) {
      canvas.width = 1;
      canvas.height = 1;
    }
    this.isRendered.set(false);
  }

  private async renderNow(): Promise<void> {
    const canvas = this.canvasRef()?.nativeElement;
    if (!canvas) return;
    this.cancelRender();

    try {
      const { task } = await this.pdfService.renderPageToCanvas(this.page(), canvas, this.zoom());
      this.currentTask = task;
      if (task) {
        await task.promise;
      }
      this.currentTask = null;
      this.isRendered.set(true);

      const [spans, lines] = await Promise.all([
        this.pdfService.extractTextSpans(this.page(), this.zoom()),
        this.pdfService.extractEditableTextLines(this.page()),
      ]);
      this.textSpans.set(spans);
      this.detectedTextLines.set(lines);
    } catch (err) {
      // Expected when zoom or scroll cancels an in-flight render task
      if (err instanceof Error && err.name === 'RenderingCancelledException') {
        return;
      }
    }
  }

  onTextLayerMouseUp(): void {
    const tool = this.activeTool();
    if (
      tool !== 'highlight' &&
      tool !== 'underline' &&
      tool !== 'strike' &&
      tool !== 'redact' &&
      tool !== 'cover-replace'
    ) {
      return;
    }
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const text = sel.toString().trim();
    if (!text) return;

    const container = this.pageContainerRef()?.nativeElement;
    if (!container) return;
    const containerRect = container.getBoundingClientRect();
    const range = sel.getRangeAt(0);
    const clientRects = Array.from(range.getClientRects()).filter(
      (r) => r.width > 1 && r.height > 1,
    );
    if (clientRects.length === 0) return;

    const normRects: NormalizedRect[] = clientRects.map((r) => ({
      x: clamp01((r.left - containerRect.left) / containerRect.width),
      y: clamp01((r.top - containerRect.top) / containerRect.height),
      w: clamp01(r.width / containerRect.width),
      h: clamp01(r.height / containerRect.height),
    }));

    const minX = Math.min(...normRects.map((r) => r.x));
    const minY = Math.min(...normRects.map((r) => r.y));
    const maxX = Math.max(...normRects.map((r) => r.x + r.w));
    const maxY = Math.max(...normRects.map((r) => r.y + r.h));

    sel.removeAllRanges();
    this.createRectAnnotation.emit({
      pageId: this.page().id,
      tool,
      rect: { x: minX, y: minY, w: Math.max(0.02, maxX - minX), h: Math.max(0.015, maxY - minY) },
      multiRects: normRects,
      selectedText: text,
    });
  }

  private toNormalizedPoint(event: PointerEvent): NormalizedPoint {
    const container = this.pageContainerRef()?.nativeElement;
    if (!container) return { x: 0, y: 0 };
    const box = container.getBoundingClientRect();
    return {
      x: clamp01((event.clientX - box.left) / box.width),
      y: clamp01((event.clientY - box.top) / box.height),
    };
  }

  onCreatePointerDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    const pt = this.toNormalizedPoint(event);
    const tool = this.activeTool();

    if (tool === 'text' || tool === 'note' || tool === 'stamp') {
      const defaultW = tool === 'note' ? 0.24 : tool === 'stamp' ? 0.26 : 0.28;
      const defaultH = tool === 'note' ? 0.1 : tool === 'stamp' ? 0.065 : 0.055;
      this.createRectAnnotation.emit({
        pageId: this.page().id,
        tool,
        rect: {
          x: clamp01(Math.min(pt.x, 1 - defaultW)),
          y: clamp01(Math.min(pt.y, 1 - defaultH)),
          w: defaultW,
          h: defaultH,
        },
      });
      return;
    }

    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.dragStart = pt;

    if (tool === 'draw') {
      this.draftDrawPoints.set([pt]);
    } else {
      this.draftRect.set({ x: pt.x, y: pt.y, w: 0.001, h: 0.001 });
    }
  }

  onCreatePointerMove(event: PointerEvent): void {
    if (!this.dragStart) return;
    const pt = this.toNormalizedPoint(event);
    if (this.activeTool() === 'draw') {
      this.draftDrawPoints.update((pts) => [...pts, pt]);
    } else {
      const x = Math.min(this.dragStart.x, pt.x);
      const y = Math.min(this.dragStart.y, pt.y);
      const w = Math.abs(pt.x - this.dragStart.x);
      const h = Math.abs(pt.y - this.dragStart.y);
      this.draftRect.set({ x, y, w, h });
    }
  }

  onCreatePointerUp(event: PointerEvent): void {
    if (!this.dragStart) return;
    const start = this.dragStart;
    const end = this.toNormalizedPoint(event);
    this.dragStart = null;
    const tool = this.activeTool();

    if (tool === 'draw') {
      const pts = this.draftDrawPoints();
      this.draftDrawPoints.set([]);
      if (pts.length >= 2) {
        this.createFreehand.emit({ pageId: this.page().id, points: pts });
      }
      return;
    }

    const rect = this.draftRect();
    this.draftRect.set(null);
    if (!rect || (rect.w < 0.008 && rect.h < 0.008)) return;

    this.createRectAnnotation.emit({
      pageId: this.page().id,
      tool,
      rect: {
        x: rect.x,
        y: rect.y,
        w: Math.max(0.015, rect.w),
        h: Math.max(0.015, rect.h),
      },
      x1: start.x,
      y1: start.y,
      x2: end.x,
      y2: end.y,
    });
  }

  onAnnotationPointerDown(event: PointerEvent, annot: PdfAnnotation): void {
    event.stopPropagation();
    if (annot.kind === 'inline-edit') {
      this.selectAnnotation.emit(annot.id);
      return;
    }
    this.selectAnnotation.emit(annot.id);
    if (this.activeTool() !== 'select') return;

    this.moveState = {
      mode: 'move',
      annotId: annot.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      origRect: { ...annot.rect },
    };
    const onMove = (e: PointerEvent) => this.handleMoveOrResize(e);
    const onUp = () => {
      this.moveState = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  onResizePointerDown(event: PointerEvent, annot: PdfAnnotation): void {
    event.stopPropagation();
    this.moveState = {
      mode: 'resize',
      annotId: annot.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      origRect: { ...annot.rect },
    };
    const onMove = (e: PointerEvent) => this.handleMoveOrResize(e);
    const onUp = () => {
      this.moveState = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  private handleMoveOrResize(event: PointerEvent): void {
    if (!this.moveState) return;
    const container = this.pageContainerRef()?.nativeElement;
    if (!container) return;
    const box = container.getBoundingClientRect();
    const dx = (event.clientX - this.moveState.startClientX) / box.width;
    const dy = (event.clientY - this.moveState.startClientY) / box.height;
    const orig = this.moveState.origRect;

    const nextRect: NormalizedRect =
      this.moveState.mode === 'move'
        ? {
            x: clamp01(Math.min(orig.x + dx, 1 - orig.w)),
            y: clamp01(Math.min(orig.y + dy, 1 - orig.h)),
            w: orig.w,
            h: orig.h,
          }
        : {
            x: orig.x,
            y: orig.y,
            w: Math.max(0.02, Math.min(1 - orig.x, orig.w + dx)),
            h: Math.max(0.015, Math.min(1 - orig.y, orig.h + dy)),
          };

    this.updateAnnotationRect.emit({ id: this.moveState.annotId, rect: nextRect });
  }

  toSvgPoints(points: NormalizedPoint[]): string {
    return points.map((p) => `${(p.x * 1000).toFixed(1)},${(p.y * 1000).toFixed(1)}`).join(' ');
  }

  fontCssFamily(family: 'Helvetica' | 'TimesRoman' | 'Courier'): string {
    if (family === 'TimesRoman') return 'Georgia, "Times New Roman", serif';
    if (family === 'Courier') return '"Courier New", Courier, monospace';
    return 'Helvetica, Arial, sans-serif';
  }

  onClickDetectedLine(line: PdfDetectedTextLine): void {
    const colors = this.sampleLineColors(line.rect);
    this.beginInlineTextEdit.emit({
      pageId: this.page().id,
      line,
      backgroundColor: colors.backgroundColor,
      textColor: colors.textColor,
    });
  }

  onTextLayerDblClick(event: MouseEvent): void {
    if (this.activeTool() !== 'select') return;
    const container = this.pageContainerRef()?.nativeElement;
    if (!container) return;
    const box = container.getBoundingClientRect();
    const nx = clamp01((event.clientX - box.left) / box.width);
    const ny = clamp01((event.clientY - box.top) / box.height);

    // Check existing inline edits first
    const existing = this.annotations().find(
      (a): a is PdfInlineTextEditAnnotation =>
        a.kind === 'inline-edit' &&
        nx >= a.rect.x - 0.01 &&
        nx <= a.rect.x + a.rect.w + 0.01 &&
        ny >= a.rect.y - 0.01 &&
        ny <= a.rect.y + a.rect.h + 0.01,
    );
    if (existing) {
      window.getSelection()?.removeAllRanges();
      this.focusInlineTextEdit.emit(existing.id);
      return;
    }

    const hit = this.uneditedTextLines().find(
      (line) =>
        nx >= line.rect.x - 0.01 &&
        nx <= line.rect.x + line.rect.w + 0.01 &&
        ny >= line.rect.y - 0.01 &&
        ny <= line.rect.y + line.rect.h + 0.01,
    );
    if (hit) {
      window.getSelection()?.removeAllRanges();
      this.onClickDetectedLine(hit);
    }
  }

  onClickInlineEdit(event: MouseEvent, annot: PdfInlineTextEditAnnotation): void {
    event.stopPropagation();
    this.focusInlineTextEdit.emit(annot.id);
  }

  onInlineInputChange(annot: PdfInlineTextEditAnnotation, value: string): void {
    this.inlineTextChange.emit({ id: annot.id, text: value });
  }

  onInlineInputKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' || event.key === 'Enter') {
      event.preventDefault();
      (event.target as HTMLInputElement).blur();
    }
  }

  private sampleLineColors(rect: NormalizedRect): { backgroundColor: string; textColor: string } {
    const fallback = { backgroundColor: '#ffffff', textColor: '#0f172a' };
    const canvas = this.canvasRef()?.nativeElement;
    if (!canvas || canvas.width < 4 || canvas.height < 4) return fallback;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return fallback;

    const cw = canvas.width;
    const ch = canvas.height;
    const x0 = Math.max(0, Math.floor(rect.x * cw));
    const y0 = Math.max(0, Math.floor(rect.y * ch));
    const x1 = Math.min(cw - 1, Math.ceil((rect.x + rect.w) * cw));
    const y1 = Math.min(ch - 1, Math.ceil((rect.y + rect.h) * ch));
    const bw = Math.max(1, x1 - x0);
    const bh = Math.max(1, y1 - y0);

    const pad = Math.max(2, Math.round(cw * 0.004));
    const sx0 = Math.max(0, x0 - pad);
    const sy0 = Math.max(0, y0 - pad);
    const sx1 = Math.min(cw, x1 + pad);
    const sy1 = Math.min(ch, y1 + pad);
    const sw = Math.max(1, sx1 - sx0);
    const sh = Math.max(1, sy1 - sy0);

    let data: Uint8ClampedArray;
    try {
      data = ctx.getImageData(sx0, sy0, sw, sh).data;
    } catch {
      return fallback;
    }

    const bgR: number[] = [];
    const bgG: number[] = [];
    const bgB: number[] = [];
    const insidePixels: [number, number, number][] = [];

    const relX0 = x0 - sx0;
    const relY0 = y0 - sy0;
    const relX1 = relX0 + bw;
    const relY1 = relY0 + bh;

    const step = Math.max(1, Math.floor(Math.max(sw, sh) / 64));
    for (let py = 0; py < sh; py += step) {
      for (let px = 0; px < sw; px += step) {
        const idx = (py * sw + px) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const isBorder = px < relX0 || px >= relX1 || py < relY0 || py >= relY1;
        if (isBorder) {
          bgR.push(r);
          bgG.push(g);
          bgB.push(b);
        } else {
          insidePixels.push([r, g, b]);
        }
      }
    }

    const median = (arr: number[], def: number): number => {
      if (arr.length === 0) return def;
      const sorted = [...arr].sort((a, b) => a - b);
      return sorted[Math.floor(sorted.length / 2)];
    };

    const bR = median(bgR, 255);
    const bG = median(bgG, 255);
    const bB = median(bgB, 255);
    const backgroundColor = this.rgbToHex(bR, bG, bB);

    const ranked = insidePixels
      .map(([r, g, b]) => ({
        r,
        g,
        b,
        dist: Math.hypot(r - bR, g - bG, b - bB),
      }))
      .filter((p) => p.dist > 35)
      .sort((a, b) => b.dist - a.dist);

    if (ranked.length === 0) {
      const lum = 0.2126 * bR + 0.7152 * bG + 0.0722 * bB;
      return { backgroundColor, textColor: lum < 128 ? '#ffffff' : '#0f172a' };
    }

    const topCount = Math.max(1, Math.ceil(ranked.length * 0.25));
    const top = ranked.slice(0, topCount);
    const fR = median(
      top.map((p) => p.r),
      15,
    );
    const fG = median(
      top.map((p) => p.g),
      23,
    );
    const fB = median(
      top.map((p) => p.b),
      42,
    );
    return { backgroundColor, textColor: this.rgbToHex(fR, fG, fB) };
  }

  private rgbToHex(r: number, g: number, b: number): string {
    const hex = (v: number) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, '0');
    return `#${hex(r)}${hex(g)}${hex(b)}`;
  }
}
