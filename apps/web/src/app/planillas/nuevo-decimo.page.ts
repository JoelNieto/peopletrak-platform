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
import { todayInPanama } from '../core/dates';
import { fmtDate } from '../core/format';
import { decimoName, decimoPartidas, periodRange } from '../core/payroll';
import { SessionStore, toUserFacing } from '../core/session.store';
import { DateField } from '../ui/date-field';
import { FieldError } from '../ui/field-error';
import { Icon } from '../ui/icon';

/** New draft décimo tercer mes run for a partida: FRD-05 FR-DTM-01. */
@Component({
  selector: 'pt-nuevo-decimo',
  imports: [ReactiveFormsModule, RouterLink, DateField, FieldError, Icon],
  template: `
    <nav aria-label="Ruta" class="breadcrumb">
      <a routerLink="/planillas">Planillas</a> /
      <a routerLink="/planillas/decimo">Décimo tercer mes</a> / Nueva planilla
    </nav>
    <header>
      <h1 class="pt-page-title">Planilla de décimo tercer mes</h1>
      @if (company(); as c) {
        <p class="pt-page-subtitle">{{ c.legalName }}</p>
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
        Se crea en borrador. Al calcularla toma los ingresos computables de las
        planillas aprobadas de la partida (salario, horas extra y
        bonificaciones), los divide entre 12 y aplica la CSS del décimo e ISR,
        sin Seguro Educativo.
      </p>

      <div class="pt-form-grid">
        <div class="pt-field">
          <label class="pt-label pt-required" for="partida">Partida</label>
          <span class="pt-select-wrap">
            <select
              id="partida"
              class="pt-select"
              formControlName="partida"
              [attr.aria-invalid]="!!err('partida')"
              [attr.aria-describedby]="
                err('partida') ? 'partida-error' : 'partida-hint'
              "
            >
              @for (p of partidas(); track p.key) {
                <option [value]="p.key" [disabled]="p.taken">
                  {{ p.name }}{{ p.taken ? ' · ya existe' : '' }}
                </option>
              }
            </select>
            <pt-icon name="chevronDown" />
          </span>
          @if (err('partida'); as m) {
            <pt-field-error id="partida-error" [message]="m" />
          } @else {
            <span class="pt-hint" id="partida-hint">
              @if (selected(); as p) {
                Ingresos del
                <span class="pt-num">{{ p.range }}</span>.
              }
              Solo puede haber una planilla por partida.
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
            [min]="selected()?.end ?? null"
            [error]="err('payDate')"
            [hint]="
              selected()
                ? 'La ley la fija el ' + fmtDate(selected()!.payDate) + '.'
                : null
            "
          />
        </div>
      </div>

      <div class="pt-form-actions">
        <a class="pt-btn pt-btn-secondary" routerLink="/planillas/decimo"
          >Cancelar</a
        >
        <button
          class="pt-btn pt-btn-primary"
          type="submit"
          [disabled]="busy() || !partidas().length"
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
export class NuevoDecimoPage {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly session = inject(SessionStore);

  protected readonly fmtDate = fmtDate;
  protected readonly company = this.session.activeCompany;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly fieldErrors = signal<Record<string, string>>({});

  /** The latest runs, to mark the partidas that already have one. */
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

  /** Last year's, this year's and next year's partidas, newest first. */
  protected readonly partidas = computed(() => {
    if (!this.existing.hasValue()) return [];
    const taken = new Set(
      this.existing
        .value()
        .data.filter((r) => r.kind === 'decimo')
        .map((r) => r.periodStart),
    );
    const year = Number(todayInPanama().slice(0, 4));
    return [year + 1, year, year - 1]
      .flatMap((y) => decimoPartidas(y).reverse())
      .map((p) => ({
        ...p,
        key: `${p.year}-${p.partida}`,
        name: decimoName(p),
        range: periodRange(p.start, p.end),
        taken: taken.has(p.start),
      }));
  });

  /** The next partida to pay that has no run yet, or the latest free one. */
  private readonly suggested = computed(() => {
    const today = todayInPanama();
    const free = this.partidas().filter((p) => !p.taken);
    const upcoming = free.filter((p) => p.payDate >= today);
    return upcoming[upcoming.length - 1] ?? free[0] ?? null;
  });

  protected readonly form = inject(NonNullableFormBuilder).group({
    partida: [''],
    payDate: [''],
  });
  private readonly key = signal('');
  protected readonly selected = computed(
    () => this.partidas().find((p) => p.key === this.key()) ?? null,
  );

  constructor() {
    effect(() => {
      const s = this.suggested();
      if (!s) return;
      untracked(() => {
        if (this.form.controls.partida.value) return;
        this.key.set(s.key);
        this.form.setValue({ partida: s.key, payDate: s.payDate });
      });
    });
    // A new partida moves the pay date with it, unless someone changed it.
    this.form.controls.partida.valueChanges.subscribe((key) => {
      const previous = this.selected();
      this.key.set(key);
      const next = this.selected();
      const payDate = this.form.controls.payDate;
      if (next && (!payDate.value || payDate.value === previous?.payDate))
        payDate.setValue(next.payDate);
    });
  }

  protected err(field: string): string | null {
    return this.fieldErrors()[field] ?? null;
  }

  protected async submit() {
    const v = this.form.getRawValue();
    const p = this.selected();
    const errors: Record<string, string> = {};
    if (!p) errors['partida'] = 'Elige la partida.';
    const dateProblem = this.form.controls.payDate.errors?.['date'];
    if (dateProblem) errors['payDate'] = dateProblem;
    else if (!v.payDate) errors['payDate'] = 'Elige la fecha de pago.';
    this.fieldErrors.set(errors);
    const company = this.company();
    if (Object.keys(errors).length || !p || !company) {
      this.error.set('Revisa los datos marcados.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const res = await firstValueFrom(
        this.http.post<Envelope<PayrollRunSummary>>(
          `/api/v1/companies/${company.id}/payroll-runs`,
          {
            kind: 'decimo',
            year: p.year,
            partida: p.partida,
            payDate: v.payDate,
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
