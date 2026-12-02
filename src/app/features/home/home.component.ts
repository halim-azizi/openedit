import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { resolveAppAssetUrl } from '../../core/configuration/app-config';
import { I18nService } from '../../core/i18n/i18n.service';
import { DocumentType } from '../../core/models/document.models';
import { PersistenceService } from '../../core/persistence/persistence.service';
import { DocumentHandoffService } from '../../core/services/document-handoff.service';
import { NotificationService } from '../../core/services/notification.service';
import { OfflineService } from '../../core/services/offline.service';
import { IconComponent } from '../../shared/components/icon.component';

@Component({
  selector: 'oe-home',
  standalone: true,
  imports: [RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .home-container {
        max-width: 1180px;
        width: 100%;
        margin: 0 auto;
        padding: 32px 20px 56px;
        display: flex;
        flex-direction: column;
        gap: 32px;
      }
      .hero {
        display: grid;
        grid-template-columns: 1.15fr 1fr;
        gap: 28px;
        align-items: center;
        @media (max-width: 900px) {
          grid-template-columns: 1fr;
        }
      }
      .privacy-pill {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 5px 12px;
        border-radius: var(--oe-radius-full);
        background: var(--oe-accent-soft);
        color: var(--oe-accent);
        font-size: 12.5px;
        font-weight: 600;
        margin-bottom: 14px;
      }
      .hero-title {
        margin: 0 0 12px;
        font-size: clamp(26px, 3.6vw, 40px);
        line-height: 1.16;
        letter-spacing: -0.025em;
        color: var(--oe-text);
      }
      .hero-sub {
        margin: 0 0 18px;
        font-size: 15.5px;
        color: var(--oe-text-secondary);
        max-width: 58ch;
      }
      .hero-links {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        align-items: center;
      }
      .dropzone {
        border: 2px dashed var(--oe-border-strong);
        border-radius: var(--oe-radius-lg);
        background: var(--oe-surface);
        padding: 36px 24px;
        text-align: center;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 12px;
        transition:
          border-color var(--oe-transition-fast),
          background-color var(--oe-transition-fast),
          box-shadow var(--oe-transition-fast);
        cursor: pointer;
        box-shadow: var(--oe-shadow-sm);

        &:hover,
        &.drag-over {
          border-color: var(--oe-primary);
          background: var(--oe-primary-soft);
          box-shadow: var(--oe-shadow-md);
        }
      }
      .dropzone-icon {
        width: 52px;
        height: 52px;
        border-radius: 14px;
        background: var(--oe-primary-soft);
        color: var(--oe-primary);
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .dropzone-title {
        margin: 0;
        font-size: 16px;
        font-weight: 600;
      }
      .dropzone-sub {
        margin: 0;
        font-size: 13px;
        color: var(--oe-text-muted);
      }
      .section-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 10px;
        margin-bottom: 14px;
        h2 {
          margin: 0;
          font-size: 18px;
          font-weight: 700;
          letter-spacing: -0.015em;
        }
      }
      .cards-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 18px;
        @media (max-width: 900px) {
          grid-template-columns: 1fr;
        }
      }
      .editor-card {
        background: var(--oe-surface);
        border: 1px solid var(--oe-border-subtle);
        border-radius: var(--oe-radius-lg);
        padding: 20px;
        display: flex;
        flex-direction: column;
        gap: 12px;
        box-shadow: var(--oe-shadow-sm);
      }
      .editor-card-head {
        display: flex;
        align-items: center;
        gap: 12px;
      }
      .editor-badge {
        width: 42px;
        height: 42px;
        border-radius: 10px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        &--pdf {
          background: var(--oe-pdf-soft);
          color: var(--oe-pdf);
        }
        &--docx {
          background: var(--oe-docx-soft);
          color: var(--oe-docx);
        }
        &--pptx {
          background: var(--oe-pptx-soft);
          color: var(--oe-pptx);
        }
      }
      .editor-card h3 {
        margin: 0;
        font-size: 16px;
      }
      .editor-card p {
        margin: 0;
        font-size: 13.5px;
        color: var(--oe-text-secondary);
        flex: 1 1 auto;
      }
      .card-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 4px;
      }
      .samples-row {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
      }
      .recent-panel,
      .offline-panel {
        background: var(--oe-surface);
        border: 1px solid var(--oe-border-subtle);
        border-radius: var(--oe-radius-lg);
        padding: 20px;
        box-shadow: var(--oe-shadow-sm);
      }
      .recent-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
        margin-top: 12px;
      }
      .recent-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 10px 12px;
        border-radius: var(--oe-radius-sm);
        background: var(--oe-bg-subtle);
        flex-wrap: wrap;
      }
      .recent-meta {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }
      .recent-name {
        font-weight: 600;
        font-size: 13.5px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        max-width: 340px;
      }
      .recent-sub {
        font-size: 12px;
        color: var(--oe-text-muted);
      }
      .notice-text {
        font-size: 12.5px;
        color: var(--oe-text-muted);
        margin: 8px 0 0;
      }
      .toggle-row {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        font-size: 13px;
        color: var(--oe-text-secondary);
        cursor: pointer;
      }
      .offline-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 14px;
      }
    `,
  ],
  template: `
    <div class="home-container">
      <section class="hero" aria-labelledby="hero-heading">
        <div>
          <div class="privacy-pill">
            <oe-icon name="shield" [size]="15" />
            <span>{{ i18n.t('app.privacyBadge') }}</span>
          </div>
          <h1 id="hero-heading" class="hero-title">{{ i18n.t('home.heroTitle') }}</h1>
          <p class="hero-sub">{{ i18n.t('home.heroSubtitle') }}</p>
          <div class="hero-links">
            <a routerLink="/privacy" class="oe-btn oe-btn--ghost">
              <oe-icon name="shield" [size]="15" />
              Privacy & Local Storage
            </a>
            <a routerLink="/help" class="oe-btn oe-btn--ghost">
              <oe-icon name="help" [size]="15" />
              User Guide & Limitations
            </a>
          </div>
        </div>

        <div
          class="dropzone"
          [class.drag-over]="isDragging()"
          data-testid="home-dropzone"
          (dragover)="onDragOver($event)"
          (dragleave)="isDragging.set(false)"
          (drop)="onDrop($event)"
        >
          <div class="dropzone-icon">
            <oe-icon name="upload" [size]="26" />
          </div>
          <p class="dropzone-title">{{ i18n.t('home.dropzoneTitle') }}</p>
          <p class="dropzone-sub">{{ i18n.t('home.dropzoneSubtitle') }}</p>
          <button type="button" class="oe-btn oe-btn--primary" (click)="fileInput.click()">
            <oe-icon name="folder" [size]="16" />
            {{ i18n.t('home.browseFiles') }}
          </button>
          <p class="dropzone-sub">{{ i18n.t('home.supportedFormats') }}</p>
          <input
            #fileInput
            type="file"
            class="sr-only"
            tabindex="-1"
            aria-label="Choose a PDF, DOCX, or PPTX file"
            data-testid="home-file-input"
            accept=".pdf,.docx,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation"
            (change)="onFileSelected($event)"
          />
        </div>
      </section>

      <section aria-labelledby="editors-heading">
        <div class="section-header">
          <h2 id="editors-heading">{{ i18n.t('home.editorsHeading') }}</h2>
        </div>

        <div class="cards-grid">
          <article class="editor-card" data-testid="card-pdf">
            <div class="editor-card-head">
              <div class="editor-badge editor-badge--pdf">
                <oe-icon name="pdf" [size]="22" />
              </div>
              <h3>PDF Editor</h3>
            </div>
            <p>{{ i18n.t('home.pdfCardDesc') }}</p>
            <div class="card-actions">
              <a routerLink="/pdf" class="oe-btn oe-btn--primary">Open PDF Editor</a>
              <button type="button" class="oe-btn" (click)="createBlank('pdf')">
                <oe-icon name="file-plus" [size]="15" />
                Blank PDF
              </button>
            </div>
          </article>

          <article class="editor-card" data-testid="card-docx">
            <div class="editor-card-head">
              <div class="editor-badge editor-badge--docx">
                <oe-icon name="docx" [size]="22" />
              </div>
              <h3>Word (DOCX) Editor</h3>
            </div>
            <p>{{ i18n.t('home.docxCardDesc') }}</p>
            <div class="card-actions">
              <a routerLink="/docx" class="oe-btn oe-btn--primary">Open Word Editor</a>
              <button type="button" class="oe-btn" (click)="createBlank('docx')">
                <oe-icon name="file-plus" [size]="15" />
                Blank Document
              </button>
            </div>
          </article>

          <article class="editor-card" data-testid="card-pptx">
            <div class="editor-card-head">
              <div class="editor-badge editor-badge--pptx">
                <oe-icon name="pptx" [size]="22" />
              </div>
              <h3>PowerPoint (PPTX) Editor</h3>
            </div>
            <p>{{ i18n.t('home.pptxCardDesc') }}</p>
            <div class="card-actions">
              <a routerLink="/pptx" class="oe-btn oe-btn--primary">Open Slides Editor</a>
              <button type="button" class="oe-btn" (click)="createBlank('pptx')">
                <oe-icon name="file-plus" [size]="15" />
                Blank Presentation
              </button>
            </div>
          </article>
        </div>
      </section>

      <section aria-labelledby="samples-heading">
        <div class="section-header">
          <h2 id="samples-heading">{{ i18n.t('home.samplesHeading') }}</h2>
        </div>
        <div class="samples-row">
          <button
            type="button"
            class="oe-btn"
            data-testid="sample-pdf-btn"
            (click)="openSample('pdf', 'assets/samples/sample-report.pdf', 'sample-report.pdf')"
          >
            <oe-icon name="pdf" [size]="16" />
            {{ i18n.t('home.samplePdf') }}
          </button>
          <button
            type="button"
            class="oe-btn"
            data-testid="sample-docx-btn"
            (click)="
              openSample('docx', 'assets/samples/sample-document.docx', 'sample-document.docx')
            "
          >
            <oe-icon name="docx" [size]="16" />
            {{ i18n.t('home.sampleDocx') }}
          </button>
          <button
            type="button"
            class="oe-btn"
            data-testid="sample-pptx-btn"
            (click)="openSample('pptx', 'assets/samples/sample-deck.pptx', 'sample-deck.pptx')"
          >
            <oe-icon name="pptx" [size]="16" />
            {{ i18n.t('home.samplePptx') }}
          </button>
        </div>
      </section>

      <section class="recent-panel" aria-labelledby="recent-heading">
        <div class="section-header">
          <h2 id="recent-heading">{{ i18n.t('home.recentHeading') }}</h2>
          <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
            <label class="toggle-row">
              <input
                type="checkbox"
                [checked]="persistence.settings().sessionOnlyMode"
                (change)="toggleSessionOnly($any($event.target).checked)"
              />
              <span>{{ i18n.t('home.sessionOnlyLabel') }}</span>
            </label>
            @if (persistence.recentDocuments().length > 0) {
              <button
                type="button"
                class="oe-btn oe-btn--sm"
                data-testid="clear-all-sessions-btn"
                (click)="clearAllSessions()"
              >
                <oe-icon name="trash" [size]="14" />
                {{ i18n.t('home.clearAllRecent') }}
              </button>
            }
          </div>
        </div>

        <p class="notice-text">{{ i18n.t('home.recentNotice') }}</p>

        @if (persistence.recentDocuments().length === 0) {
          <p class="notice-text" data-testid="recent-empty">{{ i18n.t('home.recentEmpty') }}</p>
        } @else {
          <div class="recent-list" data-testid="recent-list">
            @for (doc of persistence.recentDocuments(); track doc.id) {
              <div class="recent-item">
                <div class="recent-meta">
                  <oe-icon [name]="doc.type" [size]="18" />
                  <div>
                    <div class="recent-name">{{ doc.fileName }}</div>
                    <div class="recent-sub">
                      {{ doc.type.toUpperCase() }}
                      @if (doc.countLabel) {
                        · {{ doc.countLabel }}
                      }
                      · {{ i18n.formatFileSize(doc.fileSize) }} · Saved
                      {{ i18n.formatRelativeTime(doc.updatedAt) }}
                    </div>
                  </div>
                </div>
                <div style="display: flex; gap: 6px;">
                  <button
                    type="button"
                    class="oe-btn oe-btn--primary oe-btn--sm"
                    (click)="resumeSession(doc.id, doc.type)"
                  >
                    {{ i18n.t('home.resume') }}
                  </button>
                  <button
                    type="button"
                    class="oe-btn oe-btn--sm"
                    [attr.aria-label]="'Remove ' + doc.fileName"
                    (click)="removeSession(doc.id)"
                  >
                    <oe-icon name="trash" [size]="14" />
                    {{ i18n.t('home.remove') }}
                  </button>
                </div>
              </div>
            }
          </div>
        }
      </section>

      <section class="offline-panel" aria-labelledby="offline-heading">
        <div class="offline-row">
          <div>
            <h2 id="offline-heading" style="margin: 0 0 4px; font-size: 16px;">
              Offline Readiness
            </h2>
            <p class="notice-text" style="margin: 0;">
              {{
                offline.lastVerificationMessage() ||
                  'Cache all three editors and PDF.js worker assets locally so OpenEdit works without internet.'
              }}
            </p>
          </div>
          <button
            type="button"
            class="oe-btn"
            data-testid="prepare-offline-btn"
            [disabled]="offline.isPreparing()"
            (click)="offline.prepareForOffline()"
          >
            <oe-icon name="offline" [size]="16" />
            {{
              offline.isPreparing() ? i18n.t('offline.preparing') : i18n.t('offline.prepareButton')
            }}
          </button>
        </div>
      </section>
    </div>
  `,
})
export class HomeComponent {
  readonly i18n = inject(I18nService);
  readonly persistence = inject(PersistenceService);
  readonly offline = inject(OfflineService);
  private readonly handoff = inject(DocumentHandoffService);
  private readonly notifications = inject(NotificationService);

  readonly isDragging = signal(false);

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(true);
  }

  async onDrop(event: DragEvent): Promise<void> {
    event.preventDefault();
    this.isDragging.set(false);
    const files = event.dataTransfer?.files;
    if (!files || files.length === 0) return;
    if (files.length > 1) {
      this.notifications.info(
        'Multiple files dropped',
        `Opening "${files[0].name}". To merge multiple PDFs, open the PDF editor and use Merge PDFs.`,
      );
    }
    await this.handoff.openLocalFile(files[0]);
  }

  async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    await this.handoff.openLocalFile(file);
  }

  createBlank(type: DocumentType): void {
    void this.handoff.createBlank(type);
  }

  openSample(type: DocumentType, url: string, name: string): void {
    void this.handoff.openSample(type, resolveAppAssetUrl(url), name);
  }

  resumeSession(id: string, type: DocumentType): void {
    void this.handoff.openSession(id, type);
  }

  async removeSession(id: string): Promise<void> {
    await this.persistence.deleteSession(id);
    this.notifications.info('Session removed', 'Deleted local browser session.');
  }

  async clearAllSessions(): Promise<void> {
    await this.persistence.clearAllDocumentData();
    this.notifications.success(
      'Local document data cleared',
      'All autosaved sessions were removed.',
    );
  }

  async toggleSessionOnly(enabled: boolean): Promise<void> {
    await this.persistence.updateSettings({ sessionOnlyMode: enabled });
    this.notifications.info(
      enabled ? 'Session-only mode enabled' : 'Local autosave enabled',
      enabled
        ? 'Documents will remain only in memory and will not be written to IndexedDB.'
        : 'Edits will automatically save locally to IndexedDB for recovery.',
    );
  }
}
