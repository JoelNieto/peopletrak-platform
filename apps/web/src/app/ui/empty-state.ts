import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Icon, type IconName } from './icon';

/** EmptyState: icon, title, one line of help and one next step (projected). */
@Component({
  selector: 'pt-empty-state',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="pt-empty">
      <span class="pt-empty-icon"><pt-icon [name]="icon()" [size]="26" /></span>
      <h2 class="pt-empty-title">{{ title() }}</h2>
      <p class="pt-empty-text">{{ text() }}</p>
      <ng-content />
    </div>
  `,
})
export class EmptyState {
  readonly icon = input.required<IconName>();
  readonly title = input.required<string>();
  readonly text = input.required<string>();
}
