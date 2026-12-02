import { ChangeDetectionStrategy, Component } from '@angular/core';
import { HasUnsavedChanges } from '../../../core/guards/unsaved-changes.guard';

@Component({
  selector: 'oe-docx-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="oe-editor-shell">
    <p style="padding:20px;">Word Editor initializing...</p>
  </div>`,
})
export class DocxEditorComponent implements HasUnsavedChanges {
  hasUnsavedChanges(): boolean {
    return false;
  }
}
