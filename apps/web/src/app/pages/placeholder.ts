import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { EmptyState } from '../ui/empty-state';
import type { IconName } from '../ui/icon';

/** Section not built yet: page header plus an empty state that says what will live here. */
@Component({
  selector: 'pt-placeholder',
  imports: [EmptyState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header>
      <h1 class="pt-page-title">{{ title() }}</h1>
      <p class="pt-page-subtitle">{{ subtitle() }}</p>
    </header>
    <section class="pt-card" style="margin-top: var(--space-6)">
      <pt-empty-state
        [icon]="icon()"
        [title]="emptyTitle()"
        [text]="emptyText()"
      />
    </section>
  `,
})
export class Placeholder {
  // Bound from route data (withComponentInputBinding).
  readonly title = input.required<string>();
  readonly subtitle = input('');
  readonly icon = input.required<IconName>();
  readonly emptyTitle = input.required<string>();
  readonly emptyText = input.required<string>();
}
