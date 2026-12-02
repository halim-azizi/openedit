import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  computed,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import Konva from 'konva';
import { SlideModel, SlideObject } from '../models/pptx.models';
import { canvasPxToInches, inchesToCanvasPx, snapInches } from '../utilities/pptx-units';

@Component({
  selector: 'oe-pptx-canvas',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .stage-shell {
        position: relative;
        box-shadow: var(--oe-shadow-page);
        border: 1px solid rgba(15, 23, 42, 0.16);
        background: #ffffff;
        overflow: hidden;
      }
      .inline-editor {
        position: absolute;
        z-index: 30;
        border: 2px solid #1d4ed8;
        background: rgba(255, 255, 255, 0.94);
        resize: none;
        outline: none;
        padding: 4px;
        margin: 0;
        box-sizing: border-box;
        overflow: auto;
      }
    `,
  ],
  template: `
    <div
      class="stage-shell"
      [style.width.px]="stageWidthPx()"
      [style.height.px]="stageHeightPx()"
      data-testid="pptx-stage-shell"
    >
      <div #stageHost data-testid="pptx-konva-host"></div>

      @if (editingObject(); as ed) {
        <textarea
          #inlineTextarea
          class="inline-editor"
          aria-label="Inline slide text editor"
          data-testid="pptx-inline-text-editor"
          [style.left.px]="inchesToCanvasPx(ed.xIn, zoom())"
          [style.top.px]="inchesToCanvasPx(ed.yIn, zoom())"
          [style.width.px]="Math.max(60, inchesToCanvasPx(ed.wIn, zoom()))"
          [style.height.px]="Math.max(36, inchesToCanvasPx(ed.hIn, zoom()))"
          [style.font-family]="ed.fontFamily || 'Arial, sans-serif'"
          [style.font-size.px]="(ed.fontSizePt || 18) * 1.333 * zoom()"
          [style.font-weight]="ed.bold ? '700' : '400'"
          [style.font-style]="ed.italic ? 'italic' : 'normal'"
          [style.text-decoration]="ed.underline ? 'underline' : 'none'"
          [style.color]="ed.color || '#0f172a'"
          [style.text-align]="ed.align || 'left'"
          [style.transform]="ed.rotation ? 'rotate(' + ed.rotation + 'deg)' : null"
          [value]="inlineTextDraft()"
          (input)="inlineTextDraft.set($any($event.target).value)"
          (blur)="commitInlineEdit()"
          (keydown.escape)="cancelInlineEdit()"
        ></textarea>
      }
    </div>
  `,
})
export class PptxCanvasComponent implements AfterViewInit, OnChanges, OnDestroy {
  readonly Math = Math;
  readonly inchesToCanvasPx = inchesToCanvasPx;

  private readonly stageHostRef = viewChild<ElementRef<HTMLDivElement>>('stageHost');
  private readonly inlineTextareaRef = viewChild<ElementRef<HTMLTextAreaElement>>('inlineTextarea');

  readonly slide = input.required<SlideModel>();
  readonly slideWidthIn = input.required<number>();
  readonly slideHeightIn = input.required<number>();
  readonly zoom = input<number>(1);
  readonly showGrid = input<boolean>(false);
  readonly snapToGrid = input<boolean>(false);
  readonly selectedIds = input<Set<string>>(new Set());
  readonly readOnly = input<boolean>(false);

  readonly selectionChange = output<Set<string>>();
  readonly objectTransform = output<{
    id: string;
    xIn: number;
    yIn: number;
    wIn: number;
    hIn: number;
    rotation: number;
  }>();
  readonly objectTextCommit = output<{ id: string; text: string }>();

  readonly editingObjectId = signal<string | null>(null);
  readonly inlineTextDraft = signal<string>('');

  readonly editingObject = computed(() => {
    const id = this.editingObjectId();
    if (!id) return null;
    return this.slide().objects.find((o) => o.id === id) ?? null;
  });

  readonly stageWidthPx = computed(() =>
    Math.round(inchesToCanvasPx(this.slideWidthIn(), this.zoom())),
  );
  readonly stageHeightPx = computed(() =>
    Math.round(inchesToCanvasPx(this.slideHeightIn(), this.zoom())),
  );

  private stage: Konva.Stage | null = null;
  private bgLayer: Konva.Layer | null = null;
  private objectLayer: Konva.Layer | null = null;
  private guideLayer: Konva.Layer | null = null;
  private transformer: Konva.Transformer | null = null;
  private readonly imageCache = new Map<string, HTMLImageElement>();

  ngAfterViewInit(): void {
    this.initStage();
    this.renderSlide();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!this.stage) return;
    if (changes['slideWidthIn'] || changes['slideHeightIn'] || changes['zoom']) {
      this.stage.width(this.stageWidthPx());
      this.stage.height(this.stageHeightPx());
    }
    this.renderSlide();
  }

  ngOnDestroy(): void {
    this.stage?.destroy();
    this.stage = null;
    this.imageCache.clear();
  }

  startInlineEdit(objectId: string): void {
    if (this.readOnly()) return;
    const obj = this.slide().objects.find((o) => o.id === objectId);
    if (!obj || obj.locked || obj.kind === 'image' || obj.kind === 'unsupported') return;
    this.editingObjectId.set(obj.id);
    this.inlineTextDraft.set(obj.text ?? '');
    setTimeout(() => {
      const ta = this.inlineTextareaRef()?.nativeElement;
      ta?.focus();
      ta?.select();
    }, 0);
  }

  commitInlineEdit(): void {
    const id = this.editingObjectId();
    if (!id) return;
    const text = this.inlineTextDraft();
    this.editingObjectId.set(null);
    this.objectTextCommit.emit({ id, text });
  }

  cancelInlineEdit(): void {
    this.editingObjectId.set(null);
  }

  private initStage(): void {
    const host = this.stageHostRef()?.nativeElement;
    if (!host) return;

    this.stage = new Konva.Stage({
      container: host,
      width: this.stageWidthPx(),
      height: this.stageHeightPx(),
    });

    this.bgLayer = new Konva.Layer();
    this.objectLayer = new Konva.Layer();
    this.guideLayer = new Konva.Layer();

    this.transformer = new Konva.Transformer({
      rotateEnabled: true,
      keepRatio: false,
      anchorSize: 9,
      borderStroke: '#1d4ed8',
      anchorStroke: '#1d4ed8',
      anchorFill: '#ffffff',
      boundBoxFunc: (oldBox, newBox) => {
        if (Math.abs(newBox.width) < 16 || Math.abs(newBox.height) < 16) {
          return oldBox;
        }
        return newBox;
      },
    });
    this.objectLayer.add(this.transformer);

    this.stage.add(this.bgLayer);
    this.stage.add(this.objectLayer);
    this.stage.add(this.guideLayer);

    this.stage.on('mousedown touchstart', (evt) => {
      if (this.readOnly()) return;
      if (evt.target === this.stage || evt.target.name() === 'slide-bg') {
        this.selectionChange.emit(new Set());
      }
    });
  }

  private renderSlide(): void {
    if (
      !this.stage ||
      !this.bgLayer ||
      !this.objectLayer ||
      !this.guideLayer ||
      !this.transformer
    ) {
      return;
    }

    const slide = this.slide();
    const zoom = this.zoom();
    const stageW = this.stageWidthPx();
    const stageH = this.stageHeightPx();

    // 1. Background & optional grid
    this.bgLayer.destroyChildren();
    this.bgLayer.add(
      new Konva.Rect({
        name: 'slide-bg',
        x: 0,
        y: 0,
        width: stageW,
        height: stageH,
        fill: slide.backgroundColor || '#ffffff',
      }),
    );

    if (slide.backgroundImageDataUrl) {
      this.loadImage(slide.backgroundImageDataUrl, (img) => {
        if (!this.bgLayer) return;
        this.bgLayer.add(
          new Konva.Image({
            name: 'slide-bg',
            x: 0,
            y: 0,
            width: stageW,
            height: stageH,
            image: img,
          }),
        );
        this.bgLayer.batchDraw();
      });
    }

    if (this.showGrid() && !this.readOnly()) {
      const stepPx = inchesToCanvasPx(0.5, zoom);
      for (let gx = stepPx; gx < stageW; gx += stepPx) {
        this.bgLayer.add(
          new Konva.Line({
            points: [gx, 0, gx, stageH],
            stroke: 'rgba(100,116,139,0.22)',
            strokeWidth: 1,
            listening: false,
          }),
        );
      }
      for (let gy = stepPx; gy < stageH; gy += stepPx) {
        this.bgLayer.add(
          new Konva.Line({
            points: [0, gy, stageW, gy],
            stroke: 'rgba(100,116,139,0.22)',
            strokeWidth: 1,
            listening: false,
          }),
        );
      }
    }
    this.bgLayer.batchDraw();

    // 2. Objects in z-index order
    for (const child of [...this.objectLayer.getChildren()]) {
      if (child !== this.transformer) {
        child.destroy();
      }
    }

    const sorted = [...slide.objects].sort((a, b) => a.zIndex - b.zIndex);
    const selectedNodes: Konva.Node[] = [];
    const selIds = this.selectedIds();

    for (const obj of sorted) {
      const node = this.buildKonvaNode(obj, zoom);
      this.objectLayer.add(node);
      if (!this.readOnly() && selIds.has(obj.id) && !obj.locked) {
        selectedNodes.push(node);
      }
    }

    this.transformer.moveToTop();
    this.transformer.nodes(selectedNodes);
    this.objectLayer.batchDraw();
  }

  private buildKonvaNode(obj: SlideObject, zoom: number): Konva.Group {
    const x = inchesToCanvasPx(obj.xIn, zoom);
    const y = inchesToCanvasPx(obj.yIn, zoom);
    const w = Math.max(12, inchesToCanvasPx(obj.wIn, zoom));
    const h = Math.max(12, inchesToCanvasPx(obj.hIn, zoom));

    const group = new Konva.Group({
      id: obj.id,
      x,
      y,
      width: w,
      height: h,
      rotation: obj.rotation || 0,
      opacity: obj.opacity ?? 1,
      draggable: !this.readOnly() && !obj.locked,
    });

    if (obj.kind === 'text') {
      const formattedText = this.formatListText(obj.text ?? '', obj.listType);
      group.add(
        new Konva.Rect({
          x: 0,
          y: 0,
          width: w,
          height: h,
          fill: 'rgba(0,0,0,0)',
        }),
      );
      group.add(
        new Konva.Text({
          x: 2,
          y: 2,
          width: Math.max(10, w - 4),
          height: Math.max(10, h - 4),
          text: formattedText,
          fontFamily: obj.fontFamily || 'Arial',
          fontSize: Math.max(8, (obj.fontSizePt || 18) * 1.333 * zoom),
          fontStyle: `${obj.bold ? 'bold ' : ''}${obj.italic ? 'italic' : ''}`.trim() || 'normal',
          textDecoration: obj.underline ? 'underline' : '',
          fill: obj.color || '#0f172a',
          align: obj.align || 'left',
          verticalAlign: obj.valign || 'top',
          lineHeight: obj.lineHeight || 1.25,
          wrap: 'word',
        }),
      );
    } else if (obj.kind === 'image' && obj.dataUrl) {
      const placeholder = new Konva.Rect({
        x: 0,
        y: 0,
        width: w,
        height: h,
        fill: '#f1f5f9',
        stroke: '#cbd5e1',
      });
      group.add(placeholder);
      this.loadImage(obj.dataUrl, (img) => {
        if (!group.getLayer()) return;
        placeholder.destroy();
        group.add(
          new Konva.Image({
            x: 0,
            y: 0,
            width: w,
            height: h,
            image: img,
          }),
        );
        this.objectLayer?.batchDraw();
      });
    } else if (obj.kind === 'unsupported') {
      group.add(
        new Konva.Rect({
          x: 0,
          y: 0,
          width: w,
          height: h,
          fill: '#fef3c7',
          stroke: '#d97706',
          strokeWidth: 2,
          dash: [6, 4],
        }),
      );
      group.add(
        new Konva.Text({
          x: 6,
          y: 6,
          width: Math.max(10, w - 12),
          height: Math.max(10, h - 12),
          text: obj.unsupportedLabel || 'Unsupported Element',
          fontSize: Math.max(11, 13 * zoom),
          fill: '#92400e',
          align: 'center',
          verticalAlign: 'middle',
        }),
      );
    } else {
      const fill = obj.fillColor && obj.fillColor !== 'transparent' ? obj.fillColor : undefined;
      const stroke =
        obj.strokeColor && obj.strokeColor !== 'transparent' ? obj.strokeColor : undefined;
      const strokeWidth = (obj.strokeWidthPt ?? 1.5) * zoom;

      if (obj.kind === 'rect' || obj.kind === 'roundRect') {
        group.add(
          new Konva.Rect({
            x: 0,
            y: 0,
            width: w,
            height: h,
            cornerRadius: obj.kind === 'roundRect' ? Math.min(18 * zoom, Math.min(w, h) * 0.25) : 0,
            fill,
            stroke,
            strokeWidth,
          }),
        );
      } else if (obj.kind === 'ellipse') {
        group.add(
          new Konva.Ellipse({
            x: w / 2,
            y: h / 2,
            radiusX: w / 2,
            radiusY: h / 2,
            fill,
            stroke,
            strokeWidth,
          }),
        );
      } else if (obj.kind === 'triangle') {
        group.add(
          new Konva.Line({
            points: [w / 2, 0, w, h, 0, h],
            closed: true,
            fill,
            stroke,
            strokeWidth,
          }),
        );
      } else if (obj.kind === 'line') {
        group.add(
          new Konva.Line({
            points: [0, h / 2, w, h / 2],
            stroke: stroke || '#0f172a',
            strokeWidth: Math.max(2, strokeWidth),
          }),
        );
      } else if (obj.kind === 'arrow') {
        group.add(
          new Konva.Arrow({
            points: [0, h / 2, w, h / 2],
            stroke: stroke || '#1d4ed8',
            fill: stroke || '#1d4ed8',
            strokeWidth: Math.max(2, strokeWidth),
            pointerLength: Math.max(8, 12 * zoom),
            pointerWidth: Math.max(8, 12 * zoom),
          }),
        );
      }

      if (obj.text?.trim()) {
        group.add(
          new Konva.Text({
            x: 4,
            y: 4,
            width: Math.max(10, w - 8),
            height: Math.max(10, h - 8),
            text: obj.text,
            fontFamily: obj.fontFamily || 'Arial',
            fontSize: Math.max(10, (obj.fontSizePt || 15) * 1.333 * zoom),
            fill: obj.color || '#0f172a',
            align: 'center',
            verticalAlign: 'middle',
          }),
        );
      }
    }

    if (!this.readOnly()) {
      group.on('mousedown tap', (evt) => {
        evt.cancelBubble = true;
        const shift = Boolean((evt.evt as MouseEvent).shiftKey);
        if (shift) {
          const next = new Set(this.selectedIds());
          if (next.has(obj.id)) next.delete(obj.id);
          else next.add(obj.id);
          this.selectionChange.emit(next);
        } else {
          this.selectionChange.emit(new Set([obj.id]));
        }
      });

      group.on('dblclick dbltap', (evt) => {
        evt.cancelBubble = true;
        this.startInlineEdit(obj.id);
      });

      group.on('dragmove', () => {
        this.drawCenterGuides(group);
      });

      group.on('dragend', () => {
        this.clearGuides();
        let nextX = canvasPxToInches(group.x(), zoom);
        let nextY = canvasPxToInches(group.y(), zoom);
        if (this.snapToGrid()) {
          nextX = snapInches(nextX, 0.25);
          nextY = snapInches(nextY, 0.25);
        }
        this.objectTransform.emit({
          id: obj.id,
          xIn: nextX,
          yIn: nextY,
          wIn: obj.wIn,
          hIn: obj.hIn,
          rotation: Math.round(group.rotation() * 10) / 10,
        });
      });

      group.on('transformend', () => {
        const scaleX = group.scaleX();
        const scaleY = group.scaleY();
        group.scaleX(1);
        group.scaleY(1);
        const nextW = Math.max(0.2, Math.round(obj.wIn * scaleX * 1000) / 1000);
        const nextH = Math.max(0.2, Math.round(obj.hIn * scaleY * 1000) / 1000);
        this.objectTransform.emit({
          id: obj.id,
          xIn: canvasPxToInches(group.x(), zoom),
          yIn: canvasPxToInches(group.y(), zoom),
          wIn: nextW,
          hIn: nextH,
          rotation: Math.round(group.rotation() * 10) / 10,
        });
      });
    }

    return group;
  }

  private drawCenterGuides(group: Konva.Group): void {
    if (!this.guideLayer) return;
    this.guideLayer.destroyChildren();
    const midX = this.stageWidthPx() / 2;
    const midY = this.stageHeightPx() / 2;
    const objMidX = group.x() + group.width() / 2;
    const objMidY = group.y() + group.height() / 2;

    if (Math.abs(objMidX - midX) < 8) {
      group.x(midX - group.width() / 2);
      this.guideLayer.add(
        new Konva.Line({
          points: [midX, 0, midX, this.stageHeightPx()],
          stroke: '#ef4444',
          strokeWidth: 1,
          dash: [4, 4],
        }),
      );
    }
    if (Math.abs(objMidY - midY) < 8) {
      group.y(midY - group.height() / 2);
      this.guideLayer.add(
        new Konva.Line({
          points: [0, midY, this.stageWidthPx(), midY],
          stroke: '#ef4444',
          strokeWidth: 1,
          dash: [4, 4],
        }),
      );
    }
    this.guideLayer.batchDraw();
  }

  private clearGuides(): void {
    this.guideLayer?.destroyChildren();
    this.guideLayer?.batchDraw();
  }

  private formatListText(text: string, listType?: 'none' | 'bullet' | 'number'): string {
    if (!listType || listType === 'none') return text;
    return text
      .split(/\r?\n/)
      .map((line, i) =>
        line.trim() ? (listType === 'bullet' ? `• ${line}` : `${i + 1}. ${line}`) : line,
      )
      .join('\n');
  }

  private loadImage(src: string, onReady: (img: HTMLImageElement) => void): void {
    const cached = this.imageCache.get(src);
    if (cached && cached.complete) {
      onReady(cached);
      return;
    }
    const img = new Image();
    img.onload = () => {
      this.imageCache.set(src, img);
      onReady(img);
    };
    img.src = src;
  }
}
