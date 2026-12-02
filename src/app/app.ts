import { ChangeDetectionStrategy, Component } from '@angular/core';
import { AppShellComponent } from './layout/app-shell/app-shell.component';

@Component({
  selector: 'oe-root',
  standalone: true,
  imports: [AppShellComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<oe-app-shell />`,
})
export class App {}
