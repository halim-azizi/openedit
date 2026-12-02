import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { I18nService } from '../../core/i18n/i18n.service';
import { DocumentHandoffService } from '../../core/services/document-handoff.service';
import { OfflineService } from '../../core/services/offline.service';
import { ThemeService } from '../../core/services/theme.service';
import { IconComponent } from '../../shared/components/icon.component';
import { NotificationsHostComponent } from '../../shared/components/notifications-host.component';
import { ShortcutsDialogComponent } from '../../shared/components/shortcuts-dialog.component';

@Component({
  selector: 'oe-app-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent, NotificationsHostComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .shell {
        min-height: 100vh;
        min-height: 100dvh;
        display: flex;
        flex-direction: column;
        background: var(--oe-bg);
      }
      .skip-link {
        position: absolute;
        left: -9999px;
        top: 8px;
        z-index: 2000;
        padding: 8px 14px;
        background: var(--oe-primary);
        color: var(--oe-primary-contrast);
        border-radius: var(--oe-radius-sm);
        text-decoration: none;
        font-weight: 600;
        &:focus {
          left: 12px;
        }
      }
      .top-header {
        height: var(--oe-header-height);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 0 16px;
        background: var(--oe-surface);
        border-bottom: 1px solid var(--oe-border-subtle);
        position: sticky;
        top: 0;
        z-index: 50;
      }
      .brand-group {
        display: flex;
        align-items: center;
        gap: 16px;
        min-width: 0;
      }
      .brand-link {
        display: inline-flex;
        align-items: center;
        gap: 9px;
        text-decoration: none;
        color: var(--oe-text);
        font-weight: 700;
        font-size: 16px;
        letter-spacing: -0.02em;
      }
      .nav-links {
        display: flex;
        align-items: center;
        gap: 4px;
        @media (max-width: 820px) {
          display: none;
        }
      }
      .nav-link {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 6px 10px;
        border-radius: var(--oe-radius-sm);
        text-decoration: none;
        color: var(--oe-text-secondary);
        font-size: 13px;
        font-weight: 500;
        transition: background-color var(--oe-transition-fast);
        &:hover {
          background: var(--oe-surface-hover);
          color: var(--oe-text);
        }
        &.active {
          background: var(--oe-primary-soft);
          color: var(--oe-primary);
          font-weight: 600;
        }
      }
      .header-actions {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .mobile-menu-btn {
        display: none;
        @media (max-width: 820px) {
          display: inline-flex;
        }
      }
      .mobile-drawer {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 10px 16px;
        background: var(--oe-surface);
        border-bottom: 1px solid var(--oe-border);
      }
      .update-bar {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 12px;
        padding: 6px 14px;
        background: var(--oe-primary-soft);
        color: var(--oe-text);
        font-size: 13px;
        border-bottom: 1px solid var(--oe-border-subtle);
      }
      .main-content {
        flex: 1 1 auto;
        display: flex;
        flex-direction: column;
        min-height: 0;
      }
      .status-pill-text {
        @media (max-width: 600px) {
          display: none;
        }
      }
    `,
  ],
  template: `
    <div class="shell">
      <a class="skip-link" href="#main-workspace">Skip to main content</a>

      @if (offline.updateAvailable()) {
        <div class="update-bar" role="status">
          <span>{{ i18n.t('offline.updateAvailable') }}</span>
          <button type="button" class="oe-btn oe-btn--primary oe-btn--sm" (click)="applyUpdate()">
            {{ i18n.t('offline.updateAction') }}
          </button>
        </div>
      }

      <header class="top-header">
        <div class="brand-group">
          <a routerLink="/" class="brand-link" aria-label="OpenEdit Home">
            <oe-icon name="logo" [size]="28" />
            <span>OpenEdit</span>
          </a>

          <nav class="nav-links" aria-label="Primary navigation">
            <a
              routerLink="/"
              routerLinkActive="active"
              [routerLinkActiveOptions]="{ exact: true }"
              class="nav-link"
            >
              {{ i18n.t('nav.home') }}
            </a>
            <a routerLink="/pdf" routerLinkActive="active" class="nav-link">
              <oe-icon name="pdf" [size]="15" />
              {{ i18n.t('nav.pdf') }}
            </a>
            <a routerLink="/docx" routerLinkActive="active" class="nav-link">
              <oe-icon name="docx" [size]="15" />
              {{ i18n.t('nav.docx') }}
            </a>
            <a routerLink="/pptx" routerLinkActive="active" class="nav-link">
              <oe-icon name="pptx" [size]="15" />
              {{ i18n.t('nav.pptx') }}
            </a>
            <a routerLink="/privacy" routerLinkActive="active" class="nav-link">
              {{ i18n.t('nav.privacy') }}
            </a>
            <a routerLink="/help" routerLinkActive="active" class="nav-link">
              {{ i18n.t('nav.help') }}
            </a>
          </nav>
        </div>

        <div class="header-actions">
          <span
            class="oe-badge"
            [class.oe-badge--success]="offline.state() === 'ready'"
            [class.oe-badge--warning]="offline.state() === 'offline'"
            [class.oe-badge--info]="offline.state() === 'preparing'"
            [class.oe-badge--neutral]="
              offline.state() === 'online' || offline.state() === 'unavailable'
            "
            [title]="offline.lastVerificationMessage() || 'Local client-side processing'"
            data-testid="offline-status-badge"
          >
            <oe-icon [name]="offline.isOnline() ? 'online' : 'offline'" [size]="13" />
            <span class="status-pill-text">{{ offlineLabel() }}</span>
          </span>

          <button
            type="button"
            class="oe-btn oe-btn--ghost oe-btn--icon"
            [attr.aria-label]="'Switch theme (current: ' + theme.preference() + ')'"
            [title]="'Theme: ' + theme.preference()"
            data-testid="theme-toggle-btn"
            (click)="theme.cycleTheme()"
          >
            <oe-icon
              [name]="
                theme.preference() === 'dark'
                  ? 'moon'
                  : theme.preference() === 'light'
                    ? 'sun'
                    : 'monitor'
              "
              [size]="18"
            />
          </button>

          <button
            type="button"
            class="oe-btn oe-btn--ghost oe-btn--icon"
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts"
            (click)="openShortcuts()"
          >
            <oe-icon name="keyboard" [size]="18" />
          </button>

          <button
            type="button"
            class="oe-btn oe-btn--ghost oe-btn--icon mobile-menu-btn"
            [attr.aria-expanded]="mobileMenuOpen()"
            aria-label="Toggle navigation menu"
            (click)="mobileMenuOpen.set(!mobileMenuOpen())"
          >
            <oe-icon [name]="mobileMenuOpen() ? 'close' : 'menu'" [size]="18" />
          </button>
        </div>
      </header>

      @if (mobileMenuOpen()) {
        <nav class="mobile-drawer" aria-label="Mobile navigation">
          <a routerLink="/" class="nav-link" (click)="mobileMenuOpen.set(false)">Home</a>
          <a routerLink="/pdf" class="nav-link" (click)="mobileMenuOpen.set(false)">PDF Editor</a>
          <a routerLink="/docx" class="nav-link" (click)="mobileMenuOpen.set(false)">Word (DOCX)</a>
          <a routerLink="/pptx" class="nav-link" (click)="mobileMenuOpen.set(false)"
            >PowerPoint (PPTX)</a
          >
          <a routerLink="/privacy" class="nav-link" (click)="mobileMenuOpen.set(false)">Privacy</a>
          <a routerLink="/help" class="nav-link" (click)="mobileMenuOpen.set(false)">Help</a>
        </nav>
      }

      <main id="main-workspace" class="main-content">
        <router-outlet />
      </main>

      <oe-notifications-host />
    </div>
  `,
})
export class AppShellComponent {
  readonly i18n = inject(I18nService);
  readonly theme = inject(ThemeService);
  readonly offline = inject(OfflineService);
  private readonly handoff = inject(DocumentHandoffService);
  private readonly dialog = inject(MatDialog);

  readonly mobileMenuOpen = signal(false);

  offlineLabel(): string {
    switch (this.offline.state()) {
      case 'ready':
        return this.i18n.t('offline.ready');
      case 'offline':
        return this.i18n.t('offline.offline');
      case 'preparing':
        return this.i18n.t('offline.preparing');
      case 'unavailable':
        return this.i18n.t('offline.online');
      default:
        return this.i18n.t('offline.online');
    }
  }

  openShortcuts(): void {
    this.dialog.open(ShortcutsDialogComponent, {
      autoFocus: 'first-tabbable',
    });
  }

  applyUpdate(): void {
    void this.offline.applyUpdate(Boolean(this.handoff.activeUnsavedEditor()));
  }
}
