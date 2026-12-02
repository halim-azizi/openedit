import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { KeyboardShortcutService } from '../../core/services/keyboard-shortcut.service';
import { IconComponent } from './icon.component';

interface StaticShortcutItem {
  keys: string;
  description: string;
  category: string;
}

const REFERENCE_SHORTCUTS: StaticShortcutItem[] = [
  { keys: 'Mod+O', description: 'Open local document', category: 'General' },
  { keys: 'Mod+S', description: 'Save session to browser storage', category: 'General' },
  { keys: 'Mod+Shift+S', description: 'Export / Download document', category: 'General' },
  { keys: 'Mod+Z', description: 'Undo last edit', category: 'Editing' },
  { keys: 'Mod+Shift+Z', description: 'Redo edit', category: 'Editing' },
  { keys: 'Mod+Y', description: 'Redo edit (Windows/Linux)', category: 'Editing' },
  { keys: 'Mod+F', description: 'Find text in document', category: 'Editing' },
  { keys: 'Mod+H', description: 'Find and replace (Word editor)', category: 'Word (DOCX)' },
  { keys: 'Mod+B', description: 'Bold text', category: 'Word (DOCX)' },
  { keys: 'Mod+I', description: 'Italic text', category: 'Word (DOCX)' },
  { keys: 'Mod+U', description: 'Underline text', category: 'Word (DOCX)' },
  { keys: 'Mod+C / Mod+X / Mod+V', description: 'Copy / Cut / Paste', category: 'Editing' },
  {
    keys: 'Delete / Backspace',
    description: 'Delete selected object or annotation',
    category: 'Editing',
  },
  {
    keys: 'Arrow keys',
    description: 'Move selected object by 1 unit (Shift for 10)',
    category: 'PowerPoint (PPTX)',
  },
  {
    keys: 'Escape',
    description: 'Clear selection, close tool, or exit Presentation mode',
    category: 'General',
  },
  {
    keys: 'Space / ArrowRight',
    description: 'Next slide in Presentation mode',
    category: 'PowerPoint (PPTX)',
  },
];

@Component({
  selector: 'oe-shortcuts-dialog',
  standalone: true,
  imports: [MatDialogModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .dialog-wrap {
        padding: 20px;
        min-width: min(560px, 88vw);
        max-height: 82vh;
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
      .shortcut-list {
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 6px;
        max-height: 440px;
      }
      .shortcut-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 8px 10px;
        border-radius: var(--oe-radius-sm);
        background: var(--oe-bg-subtle);
      }
      .shortcut-cat {
        font-size: 11px;
        font-weight: 600;
        color: var(--oe-text-muted);
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
      kbd {
        display: inline-block;
        padding: 3px 8px;
        border-radius: 5px;
        border: 1px solid var(--oe-border);
        background: var(--oe-surface);
        font-family: var(--oe-font-mono);
        font-size: 12px;
        font-weight: 600;
        white-space: nowrap;
      }
    `,
  ],
  template: `
    <div class="dialog-wrap">
      <div class="dialog-header">
        <h2 class="dialog-title">
          <oe-icon name="keyboard" [size]="20" />
          Keyboard Shortcuts
        </h2>
        <button
          type="button"
          class="oe-btn oe-btn--ghost oe-btn--icon"
          aria-label="Close shortcuts dialog"
          (click)="dialogRef.close()"
        >
          <oe-icon name="close" [size]="18" />
        </button>
      </div>

      <input
        type="search"
        class="oe-input"
        placeholder="Filter shortcuts (e.g. undo, bold, slide, export)..."
        aria-label="Filter keyboard shortcuts"
        [value]="query()"
        (input)="query.set($any($event.target).value)"
      />

      <div class="shortcut-list">
        @for (item of filtered(); track item.keys + item.description) {
          <div class="shortcut-row">
            <div>
              <div class="shortcut-cat">{{ item.category }}</div>
              <div>{{ item.description }}</div>
            </div>
            <kbd>{{ shortcutService.formatKeys(item.keys) }}</kbd>
          </div>
        } @empty {
          <p>No matching keyboard shortcuts found.</p>
        }
      </div>
    </div>
  `,
})
export class ShortcutsDialogComponent {
  readonly dialogRef = inject(MatDialogRef<ShortcutsDialogComponent>);
  readonly shortcutService = inject(KeyboardShortcutService);
  readonly query = signal('');

  readonly filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (!q) return REFERENCE_SHORTCUTS;
    return REFERENCE_SHORTCUTS.filter(
      (s) =>
        s.description.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        s.keys.toLowerCase().includes(q),
    );
  });
}
