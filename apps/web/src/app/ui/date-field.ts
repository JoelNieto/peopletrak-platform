import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  forwardRef,
  inject,
  Injector,
  input,
  signal,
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
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './date-field.html',
  styleUrl: './date-field.css',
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
      this.message() ? `${this.inputId()}-error` : null,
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
    this.focusActiveDay();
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
    if (focus) this.focusActiveDay();
  }

  private focusActiveDay() {
    afterNextRender(
      () =>
        this.host.nativeElement
          .querySelector<HTMLElement>('.df-day[tabindex="0"]')
          ?.focus(),
      { injector: this.injector },
    );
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
