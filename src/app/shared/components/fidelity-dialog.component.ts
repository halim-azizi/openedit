import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { FidelityReport, FidelityStatus } from '../../core/models/document.models';
import { ExportService } from '../../core/services/export.service';
import { IconComponent } from './icon.component';

@Component({
  selector: 'oe-fidelity-dialog',
  standalone: true,
  imports: [MatDialogModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .dialog-wrap {
        padding: 20px;
        min-width: min(720px, 92vw);
        max-width: 820px;
        max-height: 86vh;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .dialog-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      .dialog-title {
        display: flex;
        align-items: center;
        gap: 8px;
        margin: 0;
        font-size: 18px;
      }
      .summary-banner {
        padding: 12px;
        border-radius: var(--oe-radius-md);
        background: var(--oe-bg-subtle);
        border: 1px solid var(--oe-border-subtle);
        font-size: 13px;
      }
      .summary-pills {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      .items-scroll {
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 10px;
        max-height: 400px;
      }
      .fidelity-card {
        padding: 12px;
        border: 1px solid var(--oe-border-subtle);
        border-radius: var(--oe-radius-sm);
        background: var(--oe-surface);
      }
      .fidelity-card-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 6px;
      }
      .feature-name {
        font-weight: 600;
        font-size: 14px;
      }
      .meta-line {
        font-size: 12px;
        color: var(--oe-text-muted);
        margin: 2px 0;
      }
      .dialog-footer {
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
        padding-top: 8px;
        border-top: 1px solid var(--oe-border-subtle);
      }
    `,
  ],
  template: `
    <div class="dialog-wrap">
      <div class="dialog-header">
        <h2 class="dialog-title">
          <oe-icon name="report" [size]="20" />
          Document Fidelity Report — {{ report.fileName }}
        </h2>
        <button
          type="button"
          class="oe-btn oe-btn--ghost oe-btn--icon"
          aria-label="Close fidelity report"
          (click)="dialogRef.close()"
        >
          <oe-icon name="close" [size]="18" />
        </button>
      </div>

      <div class="summary-banner"><strong>Overview:</strong> {{ report.overallMessage }}</div>

      <div class="summary-pills" role="group" aria-label="Filter by fidelity status">
        <button
          type="button"
          class="oe-btn oe-btn--sm"
          [class.oe-btn--active]="filter() === 'all'"
          (click)="filter.set('all')"
        >
          All ({{ report.items.length }})
        </button>
        <button
          type="button"
          class="oe-btn oe-btn--sm"
          [class.oe-btn--active]="filter() === 'unsupported'"
          (click)="filter.set('unsupported')"
        >
          Unsupported ({{ report.summary.unsupported }})
        </button>
        <button
          type="button"
          class="oe-btn oe-btn--sm"
          [class.oe-btn--active]="filter() === 'flattened'"
          (click)="filter.set('flattened')"
        >
          Flattened ({{ report.summary.flattened }})
        </button>
        <button
          type="button"
          class="oe-btn oe-btn--sm"
          [class.oe-btn--active]="filter() === 'approximated'"
          (click)="filter.set('approximated')"
        >
          Approximated ({{ report.summary.approximated }})
        </button>
        <button
          type="button"
          class="oe-btn oe-btn--sm"
          [class.oe-btn--active]="filter() === 'preserved'"
          (click)="filter.set('preserved')"
        >
          Preserved ({{ report.summary.preserved }})
        </button>
      </div>

      <div class="items-scroll">
        @for (item of filteredItems(); track item.id) {
          <div class="fidelity-card">
            <div class="fidelity-card-top">
              <span class="feature-name">{{ item.feature }} ({{ item.count }})</span>
              <span
                class="oe-badge"
                [class.oe-badge--success]="item.status === 'preserved'"
                [class.oe-badge--warning]="
                  item.status === 'approximated' || item.status === 'flattened'
                "
                [class.oe-badge--danger]="item.status === 'unsupported'"
                [class.oe-badge--neutral]="item.status === 'not-verified'"
              >
                {{ item.status }}
              </span>
            </div>
            <p class="meta-line"><strong>Explanation:</strong> {{ item.explanation }}</p>
            <p class="meta-line"><strong>Export effect:</strong> {{ item.exportEffect }}</p>
            @if (item.locations.length > 0) {
              <p class="meta-line">
                <strong>Locations:</strong> {{ item.locations.slice(0, 6).join(', ') }}
              </p>
            }
            @if (item.workaround) {
              <p class="meta-line"><strong>Workaround:</strong> {{ item.workaround }}</p>
            }
          </div>
        } @empty {
          <p class="meta-line">No fidelity items match the selected filter.</p>
        }
      </div>

      <div class="dialog-footer">
        <button type="button" class="oe-btn" (click)="downloadReport()">
          <oe-icon name="download" [size]="15" />
          Download JSON report
        </button>
        <button type="button" class="oe-btn oe-btn--primary" (click)="dialogRef.close()">
          Done
        </button>
      </div>
    </div>
  `,
})
export class FidelityDialogComponent {
  readonly dialogRef = inject(MatDialogRef<FidelityDialogComponent>);
  readonly report = inject<FidelityReport>(MAT_DIALOG_DATA);
  private readonly exporter = inject(ExportService);

  readonly filter = signal<'all' | FidelityStatus>('all');

  readonly filteredItems = computed(() => {
    const f = this.filter();
    if (f === 'all') return this.report.items;
    return this.report.items.filter((i) => i.status === f);
  });

  async downloadReport(): Promise<void> {
    const json = JSON.stringify(this.report, null, 2);
    const bytes = new TextEncoder().encode(json);
    await this.exporter.exportBytes(bytes, {
      fileName: `${this.report.fileName}.fidelity-report.json`,
      mimeType: 'application/json',
    });
  }
}
