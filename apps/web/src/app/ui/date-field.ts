import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  forwardRef,
  inject,
  Injector,
  input,
  signal,
  untracked,
} from '@angular/core';
import {
  ControlValueAccessor,
  NG_VALIDATORS,
  NG_VALUE_ACCESSOR,
  ValidationErrors,
  Validator,
} from '@angular/forms';
import {
  addDays,
  addMonths,
  addYears,
  clampDate,
  DATE_MESSAGES,
  formatTyping,
  isoToDisplay,
  longDate,
  MONTH_NAMES,
  monthGrid,
  parseDate,
  rangeProblem,
  todayInPanama,
  WEEKDAY_NAMES,
  WEEKDAYS,
  weekday,
} from '../core/dates';
import { FieldError } from './field-error';
import { Icon } from './icon';

/** Space between the field and its calendar, and from it to the window's edge. */
const GAP = 4;
const MARGIN = 8;

/**
 * Date field (FRD-09): types and shows DD/MM/AAAA in any browser, with a
 * Monday-first calendar. The form value is always `AAAA-MM-DD` or empty.
 *
 *   <pt-date-field inputId="hireDate" label="Fecha de ingreso"
 *     formControlName="hireDate" [min]="…" [max]="…" [error]="err('hireDate')" />
 *
 * The <label for> on the page points at `inputId`. A date that is incomplete,
 * impossible or out of range leaves the value empty and fails validation with
 * `{ date: message }`; the message shows when the person leaves the field.
 */
@Component({
  selector: 'pt-date-field',
  imports: [FieldError, Icon],
  template: `
    <div class="df-input">
      <input
        #field
        [id]="inputId()"
        class="pt-input df-text"
        type="text"
        inputmode="numeric"
        autocomplete="off"
        placeholder="DD/MM/AAAA"
        maxlength="10"
        [value]="text()"
        [disabled]="disabled()"
        [attr.aria-invalid]="message() ? true : null"
        [attr.aria-describedby]="describedBy()"
        (input)="onInput(field)"
        (blur)="onBlur()"
        (keydown)="onFieldKey($event)"
      />
      <button
        type="button"
        class="pt-icon-btn df-trigger"
        aria-label="Abrir calendario"
        aria-haspopup="dialog"
        [attr.aria-expanded]="open()"
        [disabled]="disabled()"
        (click)="toggle()"
      >
        <pt-icon name="calendar" />
      </button>
    </div>
    <span class="pt-visually-hidden" [id]="inputId() + '-format'"
      >Formato DD/MM/AAAA</span
    >
    @if (message(); as m) {
      <pt-field-error [id]="inputId() + '-error'" [message]="m" />
    } @else if (hint(); as h) {
      <span class="pt-hint" [id]="inputId() + '-hint'">{{ h }}</span>
    }
    @if (open()) {
      <div class="df-backdrop" aria-hidden="true"></div>
      <div
        class="df-pop"
        popover="manual"
        role="dialog"
        aria-modal="true"
        [attr.aria-label]="dialogLabel()"
        (keydown)="onDialogKey($event)"
      >
        <span class="df-handle" aria-hidden="true"></span>
        <p class="df-sheet-title" aria-hidden="true">{{ label() }}</p>
        <div class="df-head">
          <button
            type="button"
            class="pt-icon-btn"
            aria-label="Mes anterior"
            [disabled]="!canPrev()"
            (click)="shiftMonth(-1)"
          >
            <pt-icon name="chevronLeft" />
          </button>
          <div class="df-selects">
            <span class="df-select-wrap">
              <select
                class="df-select"
                aria-label="Mes"
                (change)="pickMonth($any($event.target).value)"
              >
                @for (m of months; track $index) {
                  <option
                    [value]="$index + 1"
                    [selected]="$index + 1 === viewMonth()"
                  >
                    {{ m }}
                  </option>
                }
              </select>
              <pt-icon name="chevronDown" [size]="16" />
            </span>
            <span class="df-select-wrap">
              <select
                class="df-select"
                aria-label="Año"
                (change)="pickYear($any($event.target).value)"
              >
                @for (y of years(); track y) {
                  <option [value]="y" [selected]="y === viewYear()">
                    {{ y }}
                  </option>
                }
              </select>
              <pt-icon name="chevronDown" [size]="16" />
            </span>
          </div>
          <button
            type="button"
            class="pt-icon-btn"
            aria-label="Mes siguiente"
            [disabled]="!canNext()"
            (click)="shiftMonth(1)"
          >
            <pt-icon name="chevronRight" />
          </button>
        </div>
        <p class="pt-visually-hidden" aria-live="polite">{{ monthTitle() }}</p>
        <div class="df-grid" role="grid" [attr.aria-label]="monthTitle()">
          <div class="df-row" role="row">
            @for (w of weekdays; track $index) {
              <span
                class="df-dow"
                role="columnheader"
                [attr.aria-label]="weekdayNames[$index]"
                >{{ w }}</span
              >
            }
          </div>
          @for (week of weeks(); track week[0].iso) {
            <div class="df-row" role="row">
              @for (day of week; track day.iso) {
                <span
                  role="gridcell"
                  [attr.aria-selected]="isSelected(day.iso)"
                >
                  <button
                    type="button"
                    class="df-day"
                    [class.df-out]="!day.inMonth"
                    [class.df-today]="day.iso === today"
                    [class.df-selected]="isSelected(day.iso)"
                    [attr.aria-current]="day.iso === today ? 'date' : null"
                    [attr.aria-disabled]="allowed(day.iso) ? null : true"
                    [attr.aria-label]="dayLabel(day.iso)"
                    [tabindex]="day.iso === active() ? 0 : -1"
                    (click)="select(day.iso)"
                  >
                    {{ day.day }}
                  </button>
                </span>
              }
            </div>
          }
        </div>
        <div class="df-foot">
          @if (todayAllowed()) {
            <button
              type="button"
              class="pt-btn pt-btn-ghost pt-btn-sm"
              (click)="select(today)"
            >
              Hoy
            </button>
          } @else {
            <span class="df-note">Hoy está fuera del rango</span>
          }
          <button
            type="button"
            class="pt-btn pt-btn-ghost pt-btn-sm"
            (click)="close()"
          >
            Cancelar
          </button>
        </div>
      </div>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: block;
    }

    .df-input {
      position: relative;
      display: flex;
    }
    .df-text {
      flex: 1;
      min-width: 0;
      padding-right: 44px;
      font-variant-numeric: tabular-nums;
    }
    .df-trigger {
      position: absolute;
      top: 2px;
      right: 2px;
    }

    /* The scrim behind the mobile sheet; desktop has none. */
    .df-backdrop {
      display: none;
    }

    /* A popover: in the top layer, no dialog or scrolling box clips it. */
    .df-pop {
      position: fixed;
      inset: var(--df-top, 0) auto auto var(--df-left, 0);
      margin: 0;
      width: 312px;
      max-height: 100dvh;
      overflow: auto;
      box-sizing: border-box;
      padding: var(--space-3);
      background: var(--surface-raised);
      color: var(--ink);
      border: 1px solid var(--line);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-md);
    }
    @media (prefers-reduced-motion: no-preference) {
      .df-pop {
        animation: df-in 120ms ease-out;
      }
    }
    @keyframes df-in {
      from {
        opacity: 0;
        transform: translateY(-4px);
      }
    }

    .df-handle,
    .df-sheet-title {
      display: none;
    }

    .df-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-1);
      margin-bottom: var(--space-2);
    }
    .df-selects {
      display: flex;
      gap: var(--space-1);
    }
    .df-select-wrap {
      position: relative;
      display: inline-flex;
      align-items: center;
    }
    .df-select {
      appearance: none;
      border: 0;
      border-radius: var(--radius-md);
      background: transparent;
      color: var(--ink);
      font: var(--text-body-strong);
      font-variant-numeric: tabular-nums;
      padding: 6px 26px 6px 8px;
      cursor: pointer;
    }
    .df-select:hover {
      background: var(--surface-sunken);
    }
    .df-select:focus-visible {
      outline: none;
      box-shadow: 0 0 0 2px var(--focus);
    }
    .df-select-wrap pt-icon {
      position: absolute;
      right: 6px;
      pointer-events: none;
      color: var(--ink-muted);
    }

    .df-grid {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .df-row {
      display: grid;
      grid-template-columns: repeat(7, 1fr);
      gap: 2px;
    }
    .df-row > [role='gridcell'] {
      display: flex;
    }
    .df-dow {
      height: 28px;
      display: flex;
      align-items: center;
      justify-content: center;
      font: var(--text-caption-strong);
      color: var(--ink-muted);
    }
    .df-day {
      flex: 1;
      height: 38px;
      border: 0;
      border-radius: var(--radius-sm);
      background: transparent;
      color: var(--ink);
      font: var(--text-body);
      font-variant-numeric: tabular-nums;
      cursor: pointer;
    }
    .df-day:hover {
      background: var(--surface-sunken);
    }
    .df-day:focus-visible {
      outline: none;
      box-shadow:
        0 0 0 2px var(--surface-raised),
        0 0 0 4px var(--focus);
    }
    .df-out {
      color: var(--ink-muted);
    }
    .df-today {
      box-shadow: inset 0 0 0 1px var(--ink-muted);
      font-weight: 600;
    }
    .df-selected,
    .df-selected:hover {
      background: var(--primary);
      color: var(--on-primary);
      font-weight: 600;
    }
    .df-day[aria-disabled='true'] {
      opacity: 0.4;
      cursor: not-allowed;
      background: transparent;
    }

    .df-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-top: var(--space-2);
      padding-top: var(--space-2);
      border-top: 1px solid var(--line);
    }
    .df-note {
      font: var(--text-caption);
      color: var(--ink-muted);
    }

    /* Mobile: a full-width bottom sheet with 44px days (FR-FEC-11). */
    @media (max-width: 599px) {
      .df-backdrop {
        display: block;
        position: fixed;
        inset: 0;
        z-index: 40;
        background: var(--scrim);
      }
      .df-pop {
        inset: auto 0 0;
        width: auto;
        padding: var(--space-2) var(--space-4) var(--space-6);
        border: 0;
        border-radius: var(--radius-lg) var(--radius-lg) 0 0;
        box-shadow: var(--shadow-lg);
      }
      .df-handle {
        display: block;
        width: 36px;
        height: 4px;
        margin: 0 auto var(--space-3);
        border-radius: 2px;
        background: var(--line);
      }
      .df-sheet-title {
        display: block;
        margin: 0 0 var(--space-2);
        font: var(--text-subheading);
      }
      .df-day {
        height: 44px;
        font: var(--text-body-lg);
        font-variant-numeric: tabular-nums;
      }
    }
  `,
  host: {
    class: 'pt-date-field',
    '(document:pointerdown)': 'onPointerDown($event)',
  },
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => DateField),
      multi: true,
    },
    {
      provide: NG_VALIDATORS,
      useExisting: forwardRef(() => DateField),
      multi: true,
    },
  ],
})
export class DateField implements ControlValueAccessor, Validator {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly inputId = input.required<string>();
  /** The field's label, as on the page: names the calendar («Elegir fecha de ingreso»). */
  readonly label = input.required<string>();
  /** Earliest allowed date, `AAAA-MM-DD`. */
  readonly min = input<string | null>(null);
  /** Latest allowed date, `AAAA-MM-DD`. */
  readonly max = input<string | null>(null);
  /** An error from the page (required, server); the field's own wins. */
  readonly error = input<string | null>(null);
  /** Help below the field, replaced by the error when there is one. */
  readonly hint = input<string | null>(null);

  protected readonly weekdays = WEEKDAYS;
  protected readonly weekdayNames = WEEKDAY_NAMES;
  protected readonly months = MONTH_NAMES;
  protected readonly today = todayInPanama();

  protected readonly text = signal('');
  protected readonly disabled = signal(false);
  /** The person left the field: its own problem may show. */
  private readonly left = signal(false);
  private readonly value = signal('');

  protected readonly open = signal(false);
  /** The day with keyboard focus in the calendar (roving tabindex). */
  protected readonly active = signal(this.today);

  /** What is wrong with the text, whether shown yet or not. */
  private readonly problem = computed(() => {
    const parsed = parseDate(this.text());
    if (!parsed) return null;
    if ('problem' in parsed) return DATE_MESSAGES[parsed.problem];
    return rangeProblem(parsed.iso, this.min(), this.max());
  });
  protected readonly message = computed(
    () => (this.left() ? this.problem() : null) ?? this.error(),
  );
  protected readonly describedBy = computed(() =>
    [
      `${this.inputId()}-format`,
      this.message()
        ? `${this.inputId()}-error`
        : this.hint()
          ? `${this.inputId()}-hint`
          : null,
    ]
      .filter(Boolean)
      .join(' '),
  );

  protected readonly dialogLabel = computed(() => {
    const l = this.label();
    return `Elegir ${l.charAt(0).toLowerCase()}${l.slice(1)}`;
  });
  private readonly view = computed(() => {
    const [y, m] = this.active().split('-').map(Number);
    return { year: y, month: m };
  });
  protected readonly viewYear = computed(() => this.view().year);
  protected readonly viewMonth = computed(() => this.view().month);
  protected readonly monthTitle = computed(
    () => `${MONTH_NAMES[this.viewMonth() - 1]} ${this.viewYear()}`,
  );
  protected readonly weeks = computed(() =>
    monthGrid(this.viewYear(), this.viewMonth()),
  );
  protected readonly years = computed(() => {
    const now = Number(this.today.slice(0, 4));
    const from = Number(this.min()?.slice(0, 4) ?? now - 100);
    const to = Number(this.max()?.slice(0, 4) ?? now + 10);
    return Array.from({ length: to - from + 1 }, (_, i) => to - i);
  });
  protected readonly canPrev = computed(() => {
    const min = this.min();
    return !min || `${this.monthKey()}-01` > min;
  });
  protected readonly canNext = computed(() => {
    const max = this.max();
    return !max || addMonths(`${this.monthKey()}-01`, 1) <= max;
  });
  protected readonly todayAllowed = computed(() => this.allowed(this.today));

  private onChange: (v: string) => void = () => undefined;
  private onTouched: () => void = () => undefined;
  private onValidatorChange: () => void = () => undefined;
  /**
   * A new min or max can make the same date valid or not (the period moved
   * with it): the form checks it again instead of keeping the old verdict.
   */
  private readonly revalidate = effect(() => {
    this.min();
    this.max();
    untracked(() => this.onValidatorChange());
  });

  /** Keeps the calendar by its field while the page, or a dialog, scrolls. */
  private readonly follow = effect((onCleanup) => {
    if (!this.open()) return;
    const place = () => this.place();
    // Captured: a scroll inside a dialog does not bubble.
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    onCleanup(() => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    });
  });

  // ControlValueAccessor
  writeValue(iso: string | null): void {
    this.value.set(iso ?? '');
    this.text.set(iso ? isoToDisplay(iso) : '');
    this.left.set(false);
  }
  registerOnChange(fn: (v: string) => void): void {
    this.onChange = fn;
  }
  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }
  setDisabledState(disabled: boolean): void {
    this.disabled.set(disabled);
    if (disabled) this.open.set(false);
  }

  // Validator
  validate(): ValidationErrors | null {
    const p = this.problem();
    return p ? { date: p } : null;
  }
  registerOnValidatorChange(fn: () => void): void {
    this.onValidatorChange = fn;
  }

  protected allowed(iso: string): boolean {
    const min = this.min();
    const max = this.max();
    return (!min || iso >= min) && (!max || iso <= max);
  }
  protected isSelected(iso: string): boolean {
    return iso === this.value();
  }

  protected onInput(el: HTMLInputElement) {
    const formatted = formatTyping(el.value);
    if (formatted !== el.value) el.value = formatted;
    this.text.set(formatted);
    this.left.set(false);
    this.emit();
  }

  protected onBlur() {
    const parsed = parseDate(this.text());
    if (parsed && 'iso' in parsed) this.text.set(isoToDisplay(parsed.iso));
    this.left.set(true);
    this.onTouched();
  }

  /** Alt + ↓ opens the calendar from the field, as in native pickers; Escape closes it. */
  protected onFieldKey(event: KeyboardEvent) {
    if (event.altKey && event.key === 'ArrowDown') {
      event.preventDefault();
      this.openCalendar();
    } else if (event.key === 'Escape' && this.open()) {
      event.preventDefault();
      this.close();
    }
  }

  protected toggle() {
    if (this.open()) this.close();
    else this.openCalendar();
  }

  protected openCalendar() {
    const parsed = parseDate(this.text());
    const start = parsed && 'iso' in parsed ? parsed.iso : this.today;
    this.active.set(clampDate(start, this.min(), this.max()));
    this.open.set(true);
    this.showCalendar(true, true);
  }

  protected close(refocus = true) {
    this.open.set(false);
    if (refocus) this.field()?.focus();
  }

  /** A press outside the calendar and the field closes it, leaving focus where it went. */
  protected onPointerDown(event: Event) {
    if (!this.open()) return;
    const target = event.target as Element | null;
    if (target?.closest('.df-pop, .df-input')) return;
    this.close(false);
  }

  protected select(iso: string) {
    if (!this.allowed(iso)) return;
    this.text.set(isoToDisplay(iso));
    this.left.set(true);
    this.emit();
    this.onTouched();
    this.close();
  }

  protected shiftMonth(by: number) {
    this.moveTo(addMonths(this.active(), by), false);
  }
  protected pickMonth(month: string) {
    const [y, , d] = this.active().split('-');
    this.moveTo(addMonths(`${y}-01-${d}`, Number(month) - 1), false);
  }
  protected pickYear(year: string) {
    const [y] = this.active().split('-').map(Number);
    this.moveTo(addYears(this.active(), Number(year) - y), false);
  }

  /** WAI-ARIA date picker keys on the grid (FR-FEC-09). */
  private onGridKey(event: KeyboardEvent) {
    const a = this.active();
    const moves: Record<string, () => string> = {
      ArrowLeft: () => addDays(a, -1),
      ArrowRight: () => addDays(a, 1),
      ArrowUp: () => addDays(a, -7),
      ArrowDown: () => addDays(a, 7),
      PageUp: () => (event.shiftKey ? addYears(a, -1) : addMonths(a, -1)),
      PageDown: () => (event.shiftKey ? addYears(a, 1) : addMonths(a, 1)),
      Home: () => addDays(a, -weekday(a)),
      End: () => addDays(a, 6 - weekday(a)),
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    this.moveTo(move(), true);
  }

  /** Escape closes; Tab stays inside the dialog. */
  protected onDialogKey(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close();
      return;
    }
    if ((event.target as Element).classList.contains('df-day')) {
      this.onGridKey(event);
      if (event.defaultPrevented) return;
    }
    if (event.key !== 'Tab') return;
    const dialog = event.currentTarget as HTMLElement;
    const items = [
      ...dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]):not([tabindex="-1"]), select',
      ),
    ];
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  protected dayLabel(iso: string): string {
    return longDate(iso);
  }

  private monthKey(): string {
    return `${this.viewYear()}-${String(this.viewMonth()).padStart(2, '0')}`;
  }

  private moveTo(iso: string, focus: boolean) {
    this.active.set(clampDate(iso, this.min(), this.max()));
    this.showCalendar(focus);
  }

  /** Once rendered: a month may have more weeks than the last, so it is placed again. */
  private showCalendar(focus: boolean, opening = false) {
    afterNextRender(
      () => {
        const pop = this.pop();
        if (!pop) return;
        // Without popover support it still shows, as a plain fixed box.
        if (opening) pop.showPopover?.();
        this.place();
        if (focus)
          pop
            .querySelector<HTMLElement>('.df-day[tabindex="0"]')
            ?.focus({ preventScroll: true });
      },
      { injector: this.injector },
    );
  }

  /** Below the field, or above it when only there it fits; always inside the window. */
  private place() {
    const pop = this.pop();
    const field = this.field()?.getBoundingClientRect();
    if (!pop || !field) return;
    const { offsetWidth: width, offsetHeight: height } = pop;
    const below = field.bottom + GAP;
    const above = field.top - GAP - height;
    const lastTop = window.innerHeight - height - MARGIN;
    const top = below > lastTop && above >= MARGIN ? above : below;
    const inside = (at: number, last: number) =>
      Math.max(MARGIN, Math.min(at, last));
    pop.style.setProperty('--df-top', `${inside(top, lastTop)}px`);
    pop.style.setProperty(
      '--df-left',
      `${inside(field.left, document.documentElement.clientWidth - width - MARGIN)}px`,
    );
  }

  private pop(): HTMLElement | null {
    return this.host.nativeElement.querySelector('.df-pop');
  }

  private field(): HTMLInputElement | null {
    return this.host.nativeElement.querySelector('input');
  }

  private emit() {
    const parsed = parseDate(this.text());
    const iso =
      parsed && 'iso' in parsed && this.allowed(parsed.iso) ? parsed.iso : '';
    this.value.set(iso);
    this.onChange(iso);
    this.onValidatorChange();
  }
}
