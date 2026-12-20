import { HttpClient, httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { BANKS } from '@peopletrak/catalogs';
import { firstValueFrom } from 'rxjs';
import type {
  EmployeeDetail,
  EmployeeSensitive,
  Envelope,
  SalaryHistoryEntry,
} from '../core/api.types';
import { seniority, todayInPanama } from '../core/dates';
import { fmtBalboas, fmtDate } from '../core/format';
import { SessionStore, toUserFacing } from '../core/session.store';
import { Icon } from '../ui/icon';

const SEX: Record<string, string> = { F: 'Femenino', M: 'Masculino' };
const ACCOUNT: Record<string, string> = {
  ahorros: 'Ahorros',
  corriente: 'Corriente',
};

/** Employee profile (expediente), FRD-02 FR-COL-15/16 and the salary history (FR-COL-14). */
@Component({
  selector: 'pt-expediente',
  imports: [RouterLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './expediente.page.html',
  styleUrl: './expediente.page.css',
})
export class ExpedientePage {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionStore);

  /** Route parameter `:id`. */
  readonly id = input.required<string>();
  /** `?editado=1` after saving the edit form. */
  readonly editado = input<string>();
  /** `?salario=1&reabiertas=N` after a salary change. */
  readonly salario = input<string>();
  readonly reabiertas = input<string>();

  protected readonly fmtDate = fmtDate;
  protected readonly fmtBalboas = fmtBalboas;
  protected readonly sexLabel = SEX;
  protected readonly accountLabel = ACCOUNT;

  protected readonly company = this.session.activeCompany;
  protected readonly canManage = computed(() =>
    this.session.can('colaboradores.gestionar'),
  );
  protected readonly canReveal = computed(() =>
    this.session.can('datos_sensibles.ver'),
  );
  protected readonly showSalary = computed(() =>
    this.session.can('salarios.ver'),
  );

  private readonly base = computed(() => {
    const company = this.company();
    return company
      ? `/api/v1/companies/${company.id}/employees/${this.id()}`
      : undefined;
  });
  protected readonly employee = httpResource<Envelope<EmployeeDetail>>(() =>
    this.base(),
  );
  protected readonly history = httpResource<Envelope<SalaryHistoryEntry[]>>(
    () => {
      const base = this.base();
      return base && this.showSalary() ? `${base}/salary-history` : undefined;
    },
  );

  protected readonly e = computed(() =>
    this.employee.hasValue() ? this.employee.value().data : null,
  );
  protected readonly loadError = computed(() => {
    const err = this.employee.error();
    if (!err) return null;
    return (err as { status?: number }).status === 404
      ? 'No encontramos ese colaborador en esta empresa.'
      : 'No pudimos cargar el expediente. Intenta de nuevo.';
  });

  protected readonly fullName = computed(() => {
    const e = this.e();
    return e ? `${e.firstName} ${e.lastName}` : '';
  });
  protected readonly initials = computed(() => {
    const e = this.e();
    return e ? `${e.firstName.charAt(0)}${e.lastName.charAt(0)}` : '';
  });
  protected readonly since = computed(() => {
    const e = this.e();
    if (!e) return '';
    return seniority(e.hireDate, e.terminationDate ?? todayInPanama());
  });
  protected readonly bankName = computed(() => {
    const code = this.e()?.bankCode;
    return BANKS.find((b) => b.code === code)?.name ?? code ?? null;
  });
  protected readonly active = computed(() => this.e()?.status === 'activo');

  /** Most recent first, each with its change against the one before it. */
  protected readonly salaryRows = computed(() => {
    if (!this.history.hasValue()) return [];
    const rows = this.history.value().data;
    return rows.map((row, i) => {
      const previous = rows[i + 1];
      const change = previous
        ? (Number(row.monthlySalary) / Number(previous.monthlySalary) - 1) * 100
        : null;
      return {
        ...row,
        positionChanged: previous ? previous.position !== row.position : false,
        change:
          change === null || change === 0
            ? null
            : `${change > 0 ? '+' : '−'}${Math.abs(change).toFixed(1)}%`,
        up: (change ?? 0) > 0,
      };
    });
  });

  protected readonly notice = computed(() => {
    if (this.editado()) return 'Guardamos los cambios del colaborador.';
    if (!this.salario()) return null;
    const reopened = Number(this.reabiertas() ?? 0);
    return reopened > 0
      ? `Guardamos el cambio de salario. ${reopened === 1 ? 'Una planilla que lo usaba volvió' : `${reopened} planillas que lo usaban volvieron`} a borrador para recalcularla.`
      : 'Guardamos el cambio de salario.';
  });

  protected readonly sensitive = signal<EmployeeSensitive | null>(null);
  protected readonly revealing = signal(false);
  protected readonly revealError = signal<string | null>(null);

  /** Shows the full cédula and account; the API audits every reveal. */
  protected async reveal() {
    const base = this.base();
    if (!base) return;
    this.revealing.set(true);
    this.revealError.set(null);
    try {
      const res = await firstValueFrom(
        this.http.get<Envelope<EmployeeSensitive>>(`${base}/sensitive`),
      );
      this.sensitive.set(res.data);
    } catch (err) {
      this.revealError.set(toUserFacing(err).message);
    } finally {
      this.revealing.set(false);
    }
  }

  protected hide() {
    this.sensitive.set(null);
  }
}
