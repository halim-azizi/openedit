import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { IconComponent } from '../../../shared/components/icon.component';

export interface PdfRedactDialogData {
  redactionCount: number;
  pageCount: number;
}

export interface PdfRedactDialogResult {
  dpi: number;
  deleteLocalSessionAfterExport: boolean;
}

@Component({
  selector: 'oe-pdf-redact-dialog',
  standalone: true,
  imports: [MatDialogModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .wrap {
        padding: 20px;
        min-width: min(520px, 92vw);
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .danger-box {
        padding: 12px 14px;
        border-radius: var(--oe-radius-sm);
        background: var(--oe-danger-soft);
        border: 1px solid var(--oe-danger);
        color: var(--oe-text);
        font-size: 13px;
      }
      ul {
        margin: 6px 0 0;
        padding-left: 18px;
        font-size: 12.5px;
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
        <h2 style="margin: 0; font-size: 18px; display: flex; align-items: center; gap: 8px;">
          <oe-icon name="redact" [size]="20" />
          Export Secure Redacted PDF
        </h2>
        <button
          type="button"
          class="oe-btn oe-btn--ghost oe-btn--icon"
          aria-label="Close redaction dialog"
          (click)="dialogRef.close()"
        >
          <oe-icon name="close" [size]="18" />
        </button>
      </div>

      <div class="danger-box" role="alert">
        <strong>Irreversible Sanitized Export ({{ data.redactionCount }} region(s) marked):</strong>
        <p style="margin: 6px 0 4px;">
          OpenEdit will rasterize all {{ data.pageCount }} page(s), permanently burn solid black
          over marked redaction regions, and assemble a brand-new PDF from sanitized pixel images.
        </p>
        <ul>
          <li>
            <strong>Guaranteed removal:</strong> Original text layers, hidden streams, metadata,
            attachments, forms, annotations, bookmarks, and scripts are completely stripped.
          </li>
          <li>
            <strong>Trade-off:</strong> Output pages become images — text will no longer be
            selectable or searchable, and links/forms/tags will be removed.
          </li>
          <li>
            <strong>Reminder:</strong> Your original input file on disk still contains unredacted
            data. Delete it separately if required.
          </li>
        </ul>
      </div>

      <label style="display: flex; flex-direction: column; gap: 4px; font-size: 13px;">
        <strong>Output Resolution (DPI):</strong>
        <select class="oe-select" [value]="dpi()" (change)="dpi.set(+$any($event.target).value)">
          <option [value]="150">150 DPI (Smaller file size, faster)</option>
          <option [value]="200">200 DPI (Recommended balanced clarity)</option>
          <option [value]="300">300 DPI (High print clarity, larger file)</option>
        </select>
      </label>

      <label
        style="display: flex; align-items: center; gap: 8px; font-size: 13px; cursor: pointer;"
      >
        <input
          type="checkbox"
          [checked]="deleteSession()"
          (change)="deleteSession.set($any($event.target).checked)"
        />
        <span>Delete this local OpenEdit browser session immediately after secure export</span>
      </label>

      <div class="footer">
        <button type="button" class="oe-btn" (click)="dialogRef.close()">Cancel</button>
        <button
          type="button"
          class="oe-btn oe-btn--danger"
          data-testid="confirm-secure-redact-btn"
          (click)="confirm()"
        >
          <oe-icon name="shield" [size]="15" />
          Apply & Download Redacted PDF
        </button>
      </div>
    </div>
  `,
})
export class PdfRedactDialogComponent {
  readonly dialogRef = inject(MatDialogRef<PdfRedactDialogComponent>);
  readonly data = inject<PdfRedactDialogData>(MAT_DIALOG_DATA);

  readonly dpi = signal(200);
  readonly deleteSession = signal(true);

  confirm(): void {
    this.dialogRef.close({
      dpi: this.dpi(),
      deleteLocalSessionAfterExport: this.deleteSession(),
    } satisfies PdfRedactDialogResult);
  }
}
