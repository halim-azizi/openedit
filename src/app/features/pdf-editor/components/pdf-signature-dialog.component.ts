import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { IconComponent } from '../../../shared/components/icon.component';

export interface PdfSignatureDialogResult {
  dataUrl: string;
  mimeType: 'image/png' | 'image/jpeg';
  aspectRatio: number;
}

@Component({
  selector: 'oe-pdf-signature-dialog',
  standalone: true,
  imports: [MatDialogModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .dialog-wrap {
        padding: 20px;
        min-width: min(520px, 90vw);
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .tabs {
        display: flex;
        gap: 6px;
      }
      .notice {
        padding: 10px 12px;
        border-radius: var(--oe-radius-sm);
        background: var(--oe-warning-soft);
        color: var(--oe-text);
        font-size: 12.5px;
      }
      .draw-canvas {
        width: 100%;
        height: 170px;
        border: 1px solid var(--oe-border);
        border-radius: var(--oe-radius-sm);
        background: #ffffff;
        touch-action: none;
        cursor: crosshair;
      }
      .type-preview {
        padding: 18px;
        border: 1px solid var(--oe-border);
        border-radius: var(--oe-radius-sm);
        background: #ffffff;
        color: #0f172a;
        text-align: center;
        font-size: 34px;
        font-style: italic;
        font-family: Georgia, 'Times New Roman', serif;
        min-height: 82px;
      }
      .footer {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
      }
    `,
  ],
  template: `
    <div class="dialog-wrap">
      <div class="header">
        <h2 style="margin: 0; font-size: 18px;">Create Visual Signature</h2>
        <button
          type="button"
          class="oe-btn oe-btn--ghost oe-btn--icon"
          aria-label="Close signature dialog"
          (click)="dialogRef.close()"
        >
          <oe-icon name="close" [size]="18" />
        </button>
      </div>

      <div class="notice" role="note">
        <strong>Notice:</strong> Visual signatures inserted by OpenEdit are graphic marks only —
        they are <strong>not</strong> cryptographic PKI digital signatures and are not saved across
        sessions unless you explicitly keep them in the document.
      </div>

      <div class="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          class="oe-btn oe-btn--sm"
          [class.oe-btn--active]="mode() === 'draw'"
          (click)="mode.set('draw')"
        >
          Draw
        </button>
        <button
          type="button"
          role="tab"
          class="oe-btn oe-btn--sm"
          [class.oe-btn--active]="mode() === 'type'"
          (click)="mode.set('type')"
        >
          Type
        </button>
        <button
          type="button"
          role="tab"
          class="oe-btn oe-btn--sm"
          [class.oe-btn--active]="mode() === 'upload'"
          (click)="mode.set('upload')"
        >
          Upload Image
        </button>
      </div>

      @if (mode() === 'draw') {
        <canvas
          #sigCanvas
          width="480"
          height="170"
          class="draw-canvas"
          aria-label="Signature drawing pad"
          (pointerdown)="onDown($event)"
          (pointermove)="onMove($event)"
          (pointerup)="onUp()"
          (pointerleave)="onUp()"
        ></canvas>
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <label style="display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px;">
            Ink color:
            <input
              type="color"
              [value]="inkColor()"
              (input)="inkColor.set($any($event.target).value)"
            />
          </label>
          <button type="button" class="oe-btn oe-btn--sm" (click)="clearCanvas()">Clear pad</button>
        </div>
      }

      @if (mode() === 'type') {
        <input
          type="text"
          class="oe-input"
          placeholder="Type your signature name..."
          aria-label="Typed signature text"
          [value]="typedText()"
          (input)="typedText.set($any($event.target).value)"
        />
        <div class="type-preview" [style.color]="inkColor()">
          {{ typedText() || 'Your Signature' }}
        </div>
      }

      @if (mode() === 'upload') {
        <input
          type="file"
          accept="image/png,image/jpeg"
          aria-label="Upload signature image"
          (change)="onUpload($event)"
        />
        @if (uploadedDataUrl()) {
          <img
            [src]="uploadedDataUrl()"
            alt="Uploaded signature preview"
            style="max-height: 120px; object-fit: contain; border: 1px solid var(--oe-border); background: #fff; padding: 8px;"
          />
        }
      }

      <div class="footer">
        <button type="button" class="oe-btn" (click)="dialogRef.close()">Cancel</button>
        <button type="button" class="oe-btn oe-btn--primary" (click)="insert()">
          Insert Visual Signature
        </button>
      </div>
    </div>
  `,
})
export class PdfSignatureDialogComponent implements AfterViewInit {
  readonly dialogRef = inject(MatDialogRef<PdfSignatureDialogComponent>);
  private readonly sigCanvasRef = viewChild<ElementRef<HTMLCanvasElement>>('sigCanvas');

  readonly mode = signal<'draw' | 'type' | 'upload'>('draw');
  readonly inkColor = signal('#0f172a');
  readonly typedText = signal('Alex Rivera');
  readonly uploadedDataUrl = signal<string>('');
  readonly uploadedMime = signal<'image/png' | 'image/jpeg'>('image/png');
  readonly uploadedAspect = signal<number>(3);

  private drawing = false;
  private hasDrawn = false;

  ngAfterViewInit(): void {
    this.clearCanvas();
  }

  onDown(event: PointerEvent): void {
    const canvas = this.sigCanvasRef()?.nativeElement;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((event.clientY - rect.top) / rect.height) * canvas.height;
    this.drawing = true;
    this.hasDrawn = true;
    ctx.strokeStyle = this.inkColor();
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
  }

  onMove(event: PointerEvent): void {
    if (!this.drawing) return;
    const canvas = this.sigCanvasRef()?.nativeElement;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((event.clientY - rect.top) / rect.height) * canvas.height;
    ctx.lineTo(x, y);
    ctx.stroke();
  }

  onUp(): void {
    this.drawing = false;
  }

  clearCanvas(): void {
    const canvas = this.sigCanvasRef()?.nativeElement;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    this.hasDrawn = false;
  }

  onUpload(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      this.uploadedDataUrl.set(dataUrl);
      this.uploadedMime.set(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png');
      const img = new Image();
      img.onload = () => {
        if (img.naturalHeight > 0) {
          this.uploadedAspect.set(img.naturalWidth / img.naturalHeight);
        }
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  }

  insert(): void {
    if (this.mode() === 'draw') {
      const canvas = this.sigCanvasRef()?.nativeElement;
      if (!canvas || !this.hasDrawn) {
        return;
      }
      this.dialogRef.close({
        dataUrl: canvas.toDataURL('image/png'),
        mimeType: 'image/png',
        aspectRatio: canvas.width / canvas.height,
      } satisfies PdfSignatureDialogResult);
      return;
    }

    if (this.mode() === 'type') {
      const text = this.typedText().trim() || 'Signature';
      const c = document.createElement('canvas');
      c.width = 480;
      c.height = 140;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = this.inkColor();
        ctx.font = 'italic 46px Georgia, "Times New Roman", serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, c.width / 2, c.height / 2);
      }
      this.dialogRef.close({
        dataUrl: c.toDataURL('image/png'),
        mimeType: 'image/png',
        aspectRatio: c.width / c.height,
      } satisfies PdfSignatureDialogResult);
      return;
    }

    if (this.uploadedDataUrl()) {
      this.dialogRef.close({
        dataUrl: this.uploadedDataUrl(),
        mimeType: this.uploadedMime(),
        aspectRatio: this.uploadedAspect(),
      } satisfies PdfSignatureDialogResult);
    }
  }
}
