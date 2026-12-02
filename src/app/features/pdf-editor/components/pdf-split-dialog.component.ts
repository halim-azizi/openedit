import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { IconComponent } from '../../../shared/components/icon.component';

export interface PdfSplitDialogData {
  totalPages: number;
  selectedIndices: number[];
}

export type PdfSplitDialogResult =
  | { mode: 'extract-selected' }
  | { mode: 'ranges'; expression: string }
  | { mode: 'interval'; interval: number }
  | { mode: 'individual' };

@Component({
  selector: 'oe-pdf-split-dialog',
  standalone: true,
  imports: [MatDialogModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .wrap {
        padding: 20px;
        min-width: min(460px, 90vw);
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .option {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 10px 12px;
        border: 1px solid var(--oe-border-subtle);
        border-radius: var(--oe-radius-sm);
      }
      label {
        display: flex;
        align-items: center;
        gap: 8px;
        font-weight: 500;
        cursor: pointer;
      }
      .footer {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
      }
    `,
  ],
  template: `
    <div class="wrap">
      <div style="display: flex; justify-content: space-between; align-items: center;">
        <h2 style="margin: 0; font-size: 18px;">Split or Extract PDF Pages</h2>
        <button
          type="button"
          class="oe-btn oe-btn--ghost oe-btn--icon"
          aria-label="Close split dialog"
          (click)="dialogRef.close()"
        >
          <oe-icon name="close" [size]="18" />
        </button>
      </div>

      <p style="margin: 0; font-size: 13px; color: var(--oe-text-secondary);">
        Document has {{ data.totalPages }} page(s). Currently selected:
        {{ data.selectedIndices.length }} page(s).
      </p>

      <div class="option">
        <label>
          <input
            type="radio"
            name="splitMode"
            [checked]="mode() === 'extract-selected'"
            [disabled]="data.selectedIndices.length === 0"
            (change)="mode.set('extract-selected')"
          />
          Extract selected pages into one PDF ({{ data.selectedIndices.length }} selected)
        </label>
      </div>

      <div class="option">
        <label>
          <input
            type="radio"
            name="splitMode"
            [checked]="mode() === 'ranges'"
            (change)="mode.set('ranges')"
          />
          Split by page ranges (downloads ZIP)
        </label>
        <input
          type="text"
          class="oe-input"
          placeholder="e.g. 1-2, 3"
          aria-label="Page ranges"
          [value]="rangeExpr()"
          (input)="rangeExpr.set($any($event.target).value); mode.set('ranges')"
        />
      </div>

      <div class="option">
        <label>
          <input
            type="radio"
            name="splitMode"
            [checked]="mode() === 'interval'"
            (change)="mode.set('interval')"
          />
          Split every N pages (downloads ZIP)
        </label>
        <input
          type="number"
          min="1"
          [max]="data.totalPages"
          class="oe-input"
          aria-label="Pages per split file"
          [value]="interval()"
          (input)="interval.set(+$any($event.target).value || 1); mode.set('interval')"
        />
      </div>

      <div class="option">
        <label>
          <input
            type="radio"
            name="splitMode"
            [checked]="mode() === 'individual'"
            (change)="mode.set('individual')"
          />
          Split into individual single-page PDFs (downloads ZIP)
        </label>
      </div>

      <div class="footer">
        <button type="button" class="oe-btn" (click)="dialogRef.close()">Cancel</button>
        <button type="button" class="oe-btn oe-btn--primary" (click)="confirm()">
          <oe-icon name="split" [size]="15" />
          Export Split Files
        </button>
      </div>
    </div>
  `,
})
export class PdfSplitDialogComponent {
  readonly dialogRef = inject(MatDialogRef<PdfSplitDialogComponent>);
  readonly data = inject<PdfSplitDialogData>(MAT_DIALOG_DATA);

  readonly mode = signal<'extract-selected' | 'ranges' | 'interval' | 'individual'>(
    this.data.selectedIndices.length > 0 ? 'extract-selected' : 'ranges',
  );
  readonly rangeExpr = signal(`1-${Math.min(1, this.data.totalPages)}`);
  readonly interval = signal(1);

  confirm(): void {
    const m = this.mode();
    if (m === 'extract-selected') {
      this.dialogRef.close({ mode: 'extract-selected' } satisfies PdfSplitDialogResult);
    } else if (m === 'ranges') {
      this.dialogRef.close({
        mode: 'ranges',
        expression: this.rangeExpr(),
      } satisfies PdfSplitDialogResult);
    } else if (m === 'interval') {
      this.dialogRef.close({
        mode: 'interval',
        interval: Math.max(1, this.interval()),
      } satisfies PdfSplitDialogResult);
    } else {
      this.dialogRef.close({ mode: 'individual' } satisfies PdfSplitDialogResult);
    }
  }
}
