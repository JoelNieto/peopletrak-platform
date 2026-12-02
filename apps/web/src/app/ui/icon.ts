import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';

/**
 * Stroke icons, 20px, 1.75 stroke, currentColor (design system: Iconography).
 * Paths follow the key-page mockups. Replace with lucide-angular once it
 * supports Angular 22.
 */
const ICONS = {
  home: ['M4 11l8-7 8 7v9H4z', 'M10 20v-6h4v6'],
  users: [
    'M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6',
    'M16 4.5a3.5 3.5 0 0 1 0 7M18 14c2 .8 3 2.8 3 6',
  ],
  payroll: [],
  calendar: ['M4 10h16M9 3v4M15 3v4'],
  scale: [
    'M12 4v16M7 20h10M5 8h14M5 8l-3 6a3 3 0 0 0 6 0zM19 8l-3 6a3 3 0 0 0 6 0z',
  ],
  file: ['M7 3h7l5 5v13H7z', 'M14 3v5h5M10 13h6M10 17h6'],
  settings: [
    'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4',
  ],
  bell: ['M6 16V11a6 6 0 0 1 12 0v5l2 2H4z', 'M10 20h4'],
  chevronDown: ['M6 9l6 6 6-6'],
  plus: ['M12 5v14M5 12h14'],
  upload: ['M12 4v12M7 9l5-5 5 5M5 20h14'],
  building: [
    'M4 20V6l8-3 8 3v14',
    'M9 20v-4h6v4M8 9h.01M12 9h.01M16 9h.01M8 13h.01M12 13h.01M16 13h.01',
  ],
  warning: ['M12 4l9 16H3z', 'M12 10v4M12 17h.01'],
  check: ['M5 12l5 5L20 7'],
  menu: ['M4 6h16M4 12h16M4 18h16'],
  search: ['M16 16l4 4'],
  download: ['M12 4v12M7 11l5 5 5-5M5 20h14'],
  chevronLeft: ['M15 6l-6 6 6 6'],
  chevronRight: ['M9 6l6 6-6 6'],
  logout: [
    'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3',
    'M10 17l-5-5 5-5M5 12h11',
  ],
  shield: [
    'M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z',
    'M9 12l2 2 4-4',
  ],
} as const satisfies Record<string, readonly string[]>;

/** Extra shapes that are not plain paths. */
const SHAPES: Partial<
  Record<
    IconName,
    {
      circles?: [number, number, number][];
      rects?: [number, number, number, number, number][];
    }
  >
> = {
  users: { circles: [[9, 8, 3.5]] },
  payroll: { rects: [[3, 6, 18, 12, 2]], circles: [[12, 12, 2.5]] },
  calendar: { rects: [[4, 5, 16, 15, 2]] },
  settings: { circles: [[12, 12, 3]] },
  search: { circles: [[11, 11, 6.5]] },
};

export type IconName = keyof typeof ICONS;

@Component({
  selector: 'pt-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display:inline-flex;flex:none' },
  template: `
    <svg
      class="pt-icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      [style.width.px]="size()"
      [style.height.px]="size()"
    >
      @for (d of paths(); track $index) {
        <path [attr.d]="d" />
      }
      @for (c of shapes().circles ?? []; track $index) {
        <circle [attr.cx]="c[0]" [attr.cy]="c[1]" [attr.r]="c[2]" />
      }
      @for (r of shapes().rects ?? []; track $index) {
        <rect
          [attr.x]="r[0]"
          [attr.y]="r[1]"
          [attr.width]="r[2]"
          [attr.height]="r[3]"
          [attr.rx]="r[4]"
        />
      }
    </svg>
  `,
})
export class Icon {
  readonly name = input.required<IconName>();
  readonly size = input(20);
  protected readonly paths = computed(() => ICONS[this.name()]);
  protected readonly shapes = computed(() => SHAPES[this.name()] ?? {});
}
