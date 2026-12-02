import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'oe-not-found',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .wrap {
        max-width: 520px;
        margin: 80px auto;
        padding: 28px;
        text-align: center;
        background: var(--oe-surface);
        border: 1px solid var(--oe-border-subtle);
        border-radius: var(--oe-radius-lg);
      }
      h1 {
        margin: 0 0 8px;
        font-size: 36px;
      }
      p {
        color: var(--oe-text-secondary);
        margin: 0 0 18px;
      }
    `,
  ],
  template: `
    <div class="wrap">
      <h1>404</h1>
      <p>The page you requested does not exist in OpenEdit.</p>
      <a routerLink="/" class="oe-btn oe-btn--primary">Back to Home</a>
    </div>
  `,
})
export class NotFoundComponent {}
