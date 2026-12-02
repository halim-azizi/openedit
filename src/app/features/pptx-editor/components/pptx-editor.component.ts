import { ChangeDetectionStrategy, Component } from '@angular/core';
import { HasUnsavedChanges } from '../../../core/guards/unsaved-changes.guard';

@Component({
  selector: 'oe-pptx-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="oe-editor-shell">
    <p style="padding:20px;">PowerPoint Editor initializing...</p>
  </div>`,
})
export class PptxEditorComponent implements HasUnsavedChanges {
  hasUnsavedChanges(): boolean {
    return false;
  }
}
