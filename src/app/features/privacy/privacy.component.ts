import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { I18nService } from '../../core/i18n/i18n.service';
import { PersistenceService, StorageUsageInfo } from '../../core/persistence/persistence.service';
import { NotificationService } from '../../core/services/notification.service';
import { IconComponent } from '../../shared/components/icon.component';

@Component({
  selector: 'oe-privacy',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .page-wrap {
        max-width: 920px;
        width: 100%;
        margin: 0 auto;
        padding: 32px 20px 60px;
        display: flex;
        flex-direction: column;
        gap: 24px;
      }
      .card {
        background: var(--oe-surface);
        border: 1px solid var(--oe-border-subtle);
        border-radius: var(--oe-radius-lg);
        padding: 22px;
        box-shadow: var(--oe-shadow-sm);
      }
      h1 {
        margin: 0 0 8px;
        font-size: 28px;
      }
      h2 {
        margin: 0 0 10px;
        font-size: 18px;
      }
      p,
      li {
        color: var(--oe-text-secondary);
        font-size: 14px;
        line-height: 1.6;
      }
      ul {
        padding-left: 20px;
        margin: 8px 0 0;
      }
      .storage-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
        gap: 12px;
        margin: 14px 0;
      }
      .stat-box {
        padding: 12px;
        border-radius: var(--oe-radius-sm);
        background: var(--oe-bg-subtle);
      }
      .stat-label {
        font-size: 12px;
        color: var(--oe-text-muted);
      }
      .stat-value {
        font-size: 18px;
        font-weight: 700;
        color: var(--oe-text);
      }
      .controls-stack {
        display: flex;
        flex-direction: column;
        gap: 12px;
        margin-top: 12px;
      }
      .toggle-label {
        display: flex;
        align-items: center;
        gap: 10px;
        cursor: pointer;
        font-size: 14px;
      }
      .actions-row {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        margin-top: 8px;
      }
    `,
  ],
  template: `
    <div class="page-wrap">
      <header>
        <h1>Privacy & Local Processing</h1>
        <p>
          OpenEdit is engineered from the ground up to edit PDF, Word (DOCX), and PowerPoint (PPTX)
          files strictly inside your browser with zero backend servers.
        </p>
      </header>

      <section class="card">
        <h2>How OpenEdit Handles Your Documents</h2>
        <ul>
          <li>
            <strong>100% Client-Side Execution:</strong> Opening, parsing, rendering, annotating,
            editing, redacting, and exporting all execute locally in your browser. OpenEdit never
            uploads your files or document contents to any remote server.
          </li>
          <li>
            <strong>No Accounts, No Tracking, No Analytics:</strong> OpenEdit has no sign-in, no
            advertising scripts, no behavioral analytics, no fingerprinting, and no telemetry SDKs.
          </li>
          <li>
            <strong>Static Asset Hosting:</strong> When you first load OpenEdit from a web host,
            your browser makes normal HTTP requests to download the static application code and
            locally bundled worker/font assets. Standard hosting access logs may record those static
            page requests, never your documents.
          </li>
          <li>
            <strong>External Links & Linked Media:</strong> OpenEdit never automatically fetches
            externally linked images or opens document hyperlinks without explicit user interaction.
          </li>
          <li>
            <strong>Offline Operation:</strong> Once required application assets are cached by the
            Service Worker, all three editors work completely offline.
          </li>
        </ul>
      </section>

      <section class="card">
        <h2>Browser Storage & Autosave Transparency</h2>
        <p>
          To protect against accidental tab closure or browser refresh, OpenEdit can save editing
          sessions in your browser's local <strong>IndexedDB</strong> database. Browser storage is
          not permanent backup storage—it can be cleared by you or evicted by the browser under low
          disk space. Always export/download your modified document to retain a permanent copy.
        </p>

        <div class="storage-grid">
          <div class="stat-box">
            <div class="stat-label">Saved Sessions</div>
            <div class="stat-value" data-testid="privacy-session-count">
              {{ usage().sessionCount }}
            </div>
          </div>
          <div class="stat-box">
            <div class="stat-label">Stored Binary Assets</div>
            <div class="stat-value">{{ usage().blobCount }}</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">Estimated Browser Usage</div>
            <div class="stat-value">
              {{ usage().supported ? i18n.formatFileSize(usage().usageBytes) : 'Unavailable' }}
            </div>
          </div>
          <div class="stat-box">
            <div class="stat-label">Estimated Quota</div>
            <div class="stat-value">
              {{ usage().supported ? i18n.formatFileSize(usage().quotaBytes) : 'Unavailable' }}
            </div>
          </div>
        </div>

        <div class="controls-stack">
          <label class="toggle-label">
            <input
              type="checkbox"
              [checked]="persistence.settings().sessionOnlyMode"
              (change)="setSessionOnly($any($event.target).checked)"
            />
            <span>
              <strong>Session-only mode:</strong> Keep documents strictly in RAM (disable IndexedDB
              autosave persistence).
            </span>
          </label>

          <label class="toggle-label">
            <input
              type="checkbox"
              [checked]="persistence.settings().recentDocumentsEnabled"
              (change)="setRecentEnabled($any($event.target).checked)"
            />
            <span>Show recent local sessions on the Home screen.</span>
          </label>
        </div>

        <div class="actions-row">
          <button
            type="button"
            class="oe-btn oe-btn--danger"
            data-testid="privacy-clear-all-btn"
            (click)="clearAll()"
          >
            <oe-icon name="trash" [size]="15" />
            Clear all locally stored documents
          </button>
          <button type="button" class="oe-btn" (click)="refreshUsage()">
            Refresh storage usage
          </button>
        </div>
      </section>
    </div>
  `,
})
export class PrivacyComponent implements OnInit {
  readonly i18n = inject(I18nService);
  readonly persistence = inject(PersistenceService);
  private readonly notifications = inject(NotificationService);

  readonly usage = signal<StorageUsageInfo>({
    supported: false,
    usageBytes: 0,
    quotaBytes: 0,
    sessionCount: 0,
    blobCount: 0,
  });

  ngOnInit(): void {
    void this.refreshUsage();
  }

  async refreshUsage(): Promise<void> {
    this.usage.set(await this.persistence.getStorageUsage());
  }

  async setSessionOnly(enabled: boolean): Promise<void> {
    await this.persistence.updateSettings({ sessionOnlyMode: enabled });
    this.notifications.info(enabled ? 'Session-only mode enabled' : 'Persistent autosave enabled');
  }

  async setRecentEnabled(enabled: boolean): Promise<void> {
    await this.persistence.updateSettings({ recentDocumentsEnabled: enabled });
    await this.persistence.refreshRecentDocuments();
  }

  async clearAll(): Promise<void> {
    await this.persistence.clearAllDocumentData();
    await this.refreshUsage();
    this.notifications.success(
      'Local storage cleared',
      'All saved OpenEdit sessions and binary assets have been deleted from this browser.',
    );
  }
}
