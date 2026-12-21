import { HttpClient, httpResource } from '@angular/common/http';
import {
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type {
  Envelope,
  PayrollRunListMeta,
  PayrollRunSummary,
} from '../core/api.types';
import { addDays, clampDate, todayInPanama } from '../core/dates';
import { fmtDate } from '../core/format';
import {
  type Period,
  nextPeriod,
  periodContaining,
  periodName,
  periodRange,
  previousPeriod,
} from '../core/payroll';
import { SessionStore, toUserFacing } from '../core/session.store';
import { DateField } from '../ui/date-field';
import { FieldError } from '../ui/field-error';
import { Icon } from '../ui/icon';

/** How far back and ahead the period list goes, counted in periods. */
const BACK = 6;
const AHEAD = 3;

/** New draft payroll run for a period of the active company: FRD-05 FR-CIC-01. */
@Component({
  selector: 'pt-nueva-planilla',
  imports: [ReactiveFormsModule, RouterLink, DateField, FieldError, Icon],
  template: `
    <nav aria-label="Ruta" class="breadcrumb">
      <a routerLink="/planillas">Planillas</a> / Nueva planilla
    </nav>
    <header>
      <h1 class="pt-page-title">Nueva planilla</h1>
      @if (company(); as c) {
        <p class="pt-page-subtitle">
          {{ c.legalName }} · pago
          {{ frequency() === 'quincenal' ? 'quincenal' : 'mensual' }}
        </p>
      }
    </header>

    <form
      class="pt-card pt-form form-card"
      [formGroup]="form"
      (ngSubmit)="submit()"
      novalidate
    >
      @if (error()) {
        <div class="pt-alert pt-alert-danger" role="alert">
          <p class="pt-alert-text">{{ error() }}</p>
        </div>
      }
      <p class="pt-hint">
        Se crea en borrador. Al calcularla toma a los colaboradores activos en
        el período con su salario vigente.
      </p>

      <div class="pt-form-grid">
        <div class="pt-field">
          <label class="pt-label pt-required" for="periodStart">Período</label>
          <span class="pt-select-wrap">
            <select
              id="periodStart"
              class="pt-select"
              formControlName="periodStart"
              [attr.aria-invalid]="!!err('periodStart')"
              [attr.aria-describedby]="
                err('periodStart') ? 'periodStart-error' : 'periodStart-hint'
              "
            >
              @for (p of periods(); track p.start) {
                <option [value]="p.start" [disabled]="p.taken">
                  {{ p.name }}{{ p.taken ? ' · ya existe' : '' }}
                </option>
              }
            </select>
            <pt-icon name="chevronDown" />
          </span>
          @if (err('periodStart'); as m) {
            <pt-field-error id="periodStart-error" [message]="m" />
          } @else {
            <span class="pt-hint" id="periodStart-hint">
              @if (selected(); as p) {
                Del <span class="pt-num">{{ p.range }}</span>.
              }
              Solo puede haber una planilla regular por período.
            </span>
          }
        </div>
        <div class="pt-field">
          <label class="pt-label pt-required" for="payDate"
            >Fecha de pago</label
          >
          <pt-date-field
            inputId="payDate"
            label="Fecha de pago"
            formControlName="payDate"
            [min]="selected()?.start ?? null"
            [error]="err('payDate')"
          />
        </div>
        <div class="pt-field">
          <label class="pt-label pt-required" for="cutoffDate"
            >Fecha de corte</label
          >
          <pt-date-field
            inputId="cutoffDate"
            label="Fecha de corte"
            formControlName="cutoffDate"
            [min]="selected()?.start ?? null"
            [max]="cutoffMax()"
            [error]="err('cutoffDate')"
            [hint]="cutoffHint()"
          />
        </div>
      </div>

      <div class="pt-form-actions">
        <a class="pt-btn pt-btn-secondary" routerLink="/planillas">Cancelar</a>
        <button
          class="pt-btn pt-btn-primary"
          type="submit"
          [disabled]="busy() || !periods().length"
        >
          {{ busy() ? 'Creando…' : 'Crear borrador' }}
        </button>
      </div>
    </form>
  `,
  styles: `
    .form-card {
      max-width: 720px;
    }
  `,
})
export class NuevaPlanillaPage {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly session = inject(SessionStore);

  protected readonly fmtDate = fmtDate;
  protected readonly company = this.session.activeCompany;
  protected readonly frequency = computed(
    () => this.company()?.payFrequency ?? 'quincenal',
  );
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly fieldErrors = signal<Record<string, string>>({});

  /** The latest runs, to suggest the next period and mark the ones taken. */
  private readonly existing = httpResource<
    Envelope<PayrollRunSummary[], PayrollRunListMeta>
  >(() => {
    const company = this.company();
    return company
      ? {
          url: `/api/v1/companies/${company.id}/payroll-runs`,
          params: { pageSize: 100 },
        }
      : undefined;
  });
  private readonly regular = computed(() =>
    this.existing.hasValue()
      ? this.existing.value().data.filter((r) => r.kind === 'regular')
      : [],
  );

  /** The period after the latest run, or the current one when there is none. */
  private readonly suggested = computed<Period>(() => {
    const f = this.frequency();
    const latest = this.regular()[0];
    return latest
      ? nextPeriod(f, { start: latest.periodStart, end: latest.periodEnd })
      : periodContaining(f, todayInPanama());
  });

  protected readonly periods = computed(() => {
    if (!this.existing.hasValue()) return [];
    const f = this.frequency();
    const taken = new Set(this.regular().map((r) => r.periodStart));
    const today = periodContaining(f, todayInPanama());
    const suggested = this.suggested();
    // From BACK periods before today to AHEAD after, always including the suggestion.
    let first = today;
    for (let i = 0; i < BACK; i++) first = previousPeriod(f, first);
    if (suggested.start < first.start) first = suggested;
    let last = today;
    for (let i = 0; i < AHEAD; i++) last = nextPeriod(f, last);
    if (suggested.start > last.start) last = suggested;
    const list: Period[] = [];
    for (let p = last; p.start >= first.start; p = previousPeriod(f, p)) {
      list.push(p);
    }
    return list.map((p) => ({
      ...p,
      name: periodName(f, p.start),
      range: periodRange(p.start, p.end),
      taken: taken.has(p.start),
    }));
  });

  protected readonly form = inject(NonNullableFormBuilder).group({
    periodStart: [''],
    payDate: [''],
    cutoffDate: [''],
  });
  private readonly periodStart = signal('');
  private readonly payDate = signal('');
  /** The cut-off follows the company's default until someone changes it. */
  private lastDefaultCutoff = '';
  protected readonly cutoffMax = computed(() => {
    const end = this.selected()?.end ?? null;
    const pay = this.payDate();
    return end && pay && pay < end ? pay : end;
  });
  protected readonly cutoffHint = computed(() => {
    const days = this.company()?.cutoffDays ?? 0;
    return `Las horas extra hasta este día entran en esta planilla; las siguientes, en la próxima. ${
      days === 0
        ? 'La empresa corta el día de pago, o el fin del período si se paga después.'
        : `La empresa corta ${days === 1 ? '1 día' : `${days} días`} antes del pago.`
    }`;
  });
  protected readonly selected = computed(
    () => this.periods().find((p) => p.start === this.periodStart()) ?? null,
  );

  constructor() {
    // Once the runs load, preselect the suggestion and pay on its last day.
    effect(() => {
      const periods = this.periods();
      if (!periods.length) return;
      untracked(() => {
        if (this.form.controls.periodStart.value) return;
        const s = this.suggested();
        this.periodStart.set(s.start);
        this.payDate.set(s.end);
        this.lastDefaultCutoff = this.defaultCutoff();
        this.form.setValue({
          periodStart: s.start,
          payDate: s.end,
          cutoffDate: this.lastDefaultCutoff,
        });
      });
    });
    this.form.controls.payDate.valueChanges.subscribe((pay) => {
      this.payDate.set(pay);
      this.followDefaultCutoff();
    });
    // Moving the period moves the pay date with it, to the new period's last day.
    this.form.controls.periodStart.valueChanges.subscribe((start) => {
      const previous = this.selected();
      this.periodStart.set(start);
      const next = this.selected();
      const payDate = this.form.controls.payDate;
      if (next && (!payDate.value || payDate.value === previous?.end)) {
        payDate.setValue(next.end);
      }
      this.followDefaultCutoff();
    });
  }

  /** `cutoffDays` before the pay date, inside the period (as the API does). */
  private defaultCutoff(): string {
    const period = this.selected();
    const pay = this.payDate();
    if (!period || !pay) return '';
    return clampDate(
      addDays(pay, -(this.company()?.cutoffDays ?? 0)),
      period.start,
      period.end,
    );
  }

  private followDefaultCutoff() {
    const control = this.form.controls.cutoffDate;
    const next = this.defaultCutoff();
    if (!control.value || control.value === this.lastDefaultCutoff)
      control.setValue(next);
    this.lastDefaultCutoff = next;
  }

  protected err(field: string): string | null {
    return this.fieldErrors()[field] ?? null;
  }

  protected async submit() {
    const v = this.form.getRawValue();
    const errors: Record<string, string> = {};
    if (!v.periodStart) errors['periodStart'] = 'Elige el período.';
    const dateProblem = this.form.controls.payDate.errors?.['date'];
    if (dateProblem) errors['payDate'] = dateProblem;
    else if (!v.payDate) errors['payDate'] = 'Elige la fecha de pago.';
    const cutoffProblem = this.form.controls.cutoffDate.errors?.['date'];
    if (cutoffProblem) errors['cutoffDate'] = cutoffProblem;
    else if (!v.cutoffDate) errors['cutoffDate'] = 'Elige la fecha de corte.';
    this.fieldErrors.set(errors);
    if (Object.keys(errors).length) {
      this.error.set('Revisa los datos marcados.');
      return;
    }
    const company = this.company();
    if (!company) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const res = await firstValueFrom(
        this.http.post<Envelope<PayrollRunSummary>>(
          `/api/v1/companies/${company.id}/payroll-runs`,
          {
            periodStart: v.periodStart,
            payDate: v.payDate,
            cutoffDate: v.cutoffDate,
          },
        ),
      );
      await this.router.navigate(['/planillas', res.data.id], {
        queryParams: { creada: 1 },
      });
    } catch (err) {
      const e = toUserFacing(err);
      this.error.set(e.message);
      this.fieldErrors.set(e.fields);
    } finally {
      this.busy.set(false);
    }
  }
}
