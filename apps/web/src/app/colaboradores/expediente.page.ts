import { HttpClient, httpResource } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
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
import { Descuentos } from './descuentos';

const SEX: Record<string, string> = { F: 'Femenino', M: 'Masculino' };
const ACCOUNT: Record<string, string> = {
  ahorros: 'Ahorros',
  corriente: 'Corriente',
};

/** Employee profile (expediente), FRD-02 FR-COL-15/16 and the salary history (FR-COL-14). */
@Component({
  selector: 'pt-expediente',
  imports: [RouterLink, Icon, Descuentos],
  template: `
    <nav aria-label="Ruta" class="breadcrumb">
      <a routerLink="/colaboradores">Colaboradores</a> /
      {{ fullName() || 'Expediente' }}
    </nav>

    @if (loadError(); as message) {
      <div class="pt-alert pt-alert-danger" role="alert">
        <pt-icon name="warning" />
        <p class="pt-alert-text">
          {{ message }}
          <a routerLink="/colaboradores">Volver a colaboradores</a>
        </p>
      </div>
    } @else if (e(); as e) {
      <header class="profile-head">
        <span class="avatar" aria-hidden="true">{{ initials() }}</span>
        <div class="profile-id">
          <div class="profile-title">
            <h1 class="pt-page-title">{{ fullName() }}</h1>
            @if (e.status === 'inactivo') {
              <span class="pt-badge">Inactivo</span>
            } @else if (!e.bankAccount) {
              <span class="pt-badge pt-badge-warning">Sin cuenta bancaria</span>
            } @else {
              <span class="pt-badge pt-badge-success">Activo</span>
            }
          </div>
          <p class="pt-page-subtitle">
            {{ e.position }}
            @if (e.department) {
              · {{ e.department }}
            }
            · desde <span class="pt-num">{{ fmtDate(e.hireDate) }}</span> ({{
              since()
            }})
          </p>
        </div>
        @if (canManage() && active()) {
          <div class="profile-actions">
            <a class="pt-btn pt-btn-secondary" [routerLink]="['salario']"
              >Cambiar salario</a
            >
            <a class="pt-btn pt-btn-secondary" [routerLink]="['editar']"
              >Editar</a
            >
          </div>
        }
      </header>

      @if (notice(); as n) {
        <div class="pt-alert pt-alert-success" role="status">
          <pt-icon name="check" />
          <p class="pt-alert-text">{{ n }}</p>
        </div>
      }

      <div class="profile-grid">
        <div class="profile-main">
          <section class="pt-card" aria-labelledby="personal-title">
            <div class="card-head">
              <h2 id="personal-title" class="card-title">Datos personales</h2>
              @if (canReveal()) {
                @if (sensitive()) {
                  <button
                    type="button"
                    class="pt-btn pt-btn-ghost pt-btn-sm"
                    (click)="hide()"
                  >
                    Ocultar datos
                  </button>
                } @else {
                  <button
                    type="button"
                    class="pt-btn pt-btn-ghost pt-btn-sm"
                    [disabled]="revealing()"
                    (click)="reveal()"
                  >
                    {{ revealing() ? 'Mostrando…' : 'Mostrar cédula y cuenta' }}
                  </button>
                }
              }
            </div>
            @if (revealError(); as m) {
              <p class="pt-error" role="alert">{{ m }}</p>
            }
            <dl class="facts">
              <div>
                <dt>
                  {{ e.idDocumentType === 'cedula' ? 'Cédula' : 'Pasaporte' }}
                </dt>
                <dd class="pt-code">
                  {{ sensitive()?.idDocument ?? e.idDocument }}
                </dd>
              </div>
              <div>
                <dt>Seguro Social</dt>
                <dd class="pt-code">{{ e.socialSecurityNumber ?? '—' }}</dd>
              </div>
              <div>
                <dt>Fecha de nacimiento</dt>
                <dd class="pt-num">
                  {{ e.birthDate ? fmtDate(e.birthDate) : '—' }}
                </dd>
              </div>
              <div>
                <dt>Sexo</dt>
                <dd>{{ e.sex ? sexLabel[e.sex] : '—' }}</dd>
              </div>
              <div>
                <dt>Nacionalidad</dt>
                <dd>{{ e.nationality ?? '—' }}</dd>
              </div>
            </dl>
          </section>

          <section class="pt-card" aria-labelledby="contract-title">
            <h2 id="contract-title" class="card-title">Contrato</h2>
            <dl class="facts">
              <div>
                <dt>Tipo de contrato</dt>
                <dd>Tiempo indefinido</dd>
              </div>
              <div>
                <dt>Fecha de ingreso</dt>
                <dd class="pt-num">{{ fmtDate(e.hireDate) }}</dd>
              </div>
              <div>
                <dt>Cargo</dt>
                <dd>{{ e.position }}</dd>
              </div>
              <div>
                <dt>Departamento</dt>
                <dd>{{ e.department ?? '—' }}</dd>
              </div>
              <div>
                <dt>Jornada</dt>
                <dd>
                  <span class="pt-num">{{ e.weeklyHours }}</span> h semanales
                </dd>
              </div>
              @if (showSalary() && e.monthlySalary) {
                <div>
                  <dt>Salario mensual</dt>
                  <dd>
                    <span class="pt-num">{{
                      fmtBalboas(e.monthlySalary)
                    }}</span>
                    @if (e.salarySince) {
                      <span class="fact-sub"
                        >desde {{ fmtDate(e.salarySince) }}</span
                      >
                    }
                  </dd>
                </div>
              }
              @if (e.terminationDate) {
                <div>
                  <dt>Fecha de salida</dt>
                  <dd class="pt-num">{{ fmtDate(e.terminationDate) }}</dd>
                </div>
              }
            </dl>
          </section>

          <section class="pt-card" aria-labelledby="pay-title">
            <h2 id="pay-title" class="card-title">Pago</h2>
            @if (e.bankAccount) {
              <dl class="facts">
                <div>
                  <dt>Banco</dt>
                  <dd>{{ bankName() }}</dd>
                </div>
                <div>
                  <dt>
                    Cuenta
                    {{
                      e.bankAccountType
                        ? accountLabel[e.bankAccountType].toLowerCase()
                        : ''
                    }}
                  </dt>
                  <dd class="pt-code">
                    {{ sensitive()?.bankAccount ?? e.bankAccount }}
                  </dd>
                </div>
              </dl>
            } @else {
              <p class="pt-hint">
                Sin cuenta bancaria: no entrará en el archivo ACH hasta que la
                agregues.
              </p>
            }
          </section>
        </div>

        @if (showSalary()) {
          <div class="profile-side">
            <section class="pt-card salary-card" aria-labelledby="salary-title">
              <h2 id="salary-title" class="card-title">Historial de salario</h2>
              @if (history.isLoading()) {
                <p class="pt-hint">Cargando…</p>
              } @else if (history.error()) {
                <p class="pt-error" role="alert">
                  No pudimos cargar el historial.
                </p>
              } @else {
                <ol class="salary-list">
                  @for (row of salaryRows(); track row.id) {
                    <li>
                      <div class="salary-line">
                        <span class="pt-num salary-amount">{{
                          fmtBalboas(row.monthlySalary)
                        }}</span>
                        @if (row.change; as c) {
                          <span
                            class="salary-change pt-num"
                            [class.up]="row.up"
                            >{{ c }}</span
                          >
                        }
                      </div>
                      <span class="fact-sub"
                        ><span class="pt-num">{{
                          fmtDate(row.validFrom)
                        }}</span>
                        @if (row.reason) {
                          · {{ row.reason }}
                        }
                      </span>
                      @if (row.positionChanged) {
                        <span class="fact-sub">Cargo: {{ row.position }}</span>
                      }
                    </li>
                  }
                </ol>
              }
            </section>

            <pt-descuentos
              [companyId]="company()!.id"
              [employeeId]="id()"
              [hireDate]="e.hireDate"
              [active]="e.status === 'activo'"
              [canManage]="canManage()"
            />
          </div>
        }
      </div>
    } @else {
      <p class="pt-hint" aria-busy="true">Cargando expediente…</p>
    }
  `,
  styles: `
    .profile-head {
      display: flex;
      align-items: center;
      gap: var(--space-4);
      margin-bottom: var(--space-6);
    }
    .avatar {
      flex: none;
      width: 56px;
      height: 56px;
      border-radius: var(--radius-full);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: var(--surface-sunken);
      color: var(--secondary);
      font: var(--text-subheading);
    }
    .profile-id {
      flex: 1;
      min-width: 0;
    }
    .profile-title {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      flex-wrap: wrap;
    }
    .profile-title .pt-page-title {
      margin: 0;
    }
    .profile-id .pt-page-subtitle {
      margin: var(--space-1) 0 0;
    }
    .profile-actions {
      display: flex;
      gap: var(--space-2);
      flex: none;
    }

    .pt-alert {
      margin-bottom: var(--space-6);
    }

    .profile-grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(280px, 360px);
      gap: var(--space-6);
      align-items: start;
    }
    .profile-main,
    .profile-side {
      display: flex;
      flex-direction: column;
      gap: var(--space-6);
    }

    .card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3);
    }
    .card-title {
      margin: 0 0 var(--space-4);
      font: var(--text-subheading);
      color: var(--ink);
    }
    .card-head .card-title {
      margin: 0;
    }
    .card-head + .pt-error,
    .card-head + .facts {
      margin-top: var(--space-4);
    }

    .facts {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
      gap: var(--space-4) var(--space-6);
      margin: 0;
    }
    .facts dt {
      font: var(--text-caption-strong);
      color: var(--ink-muted);
      margin-bottom: var(--space-1);
    }
    .facts dd {
      margin: 0;
      font: var(--text-body);
      color: var(--ink);
    }
    .facts dd.pt-num,
    .facts .pt-num {
      font-variant-numeric: tabular-nums;
    }
    .fact-sub {
      display: block;
      font: var(--text-small);
      color: var(--ink-muted);
    }

    .salary-list {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .salary-list li {
      padding: var(--space-3) 0;
      border-top: 1px solid var(--line);
    }
    .salary-list li:first-child {
      border-top: 0;
      padding-top: 0;
    }
    .salary-line {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--space-2);
    }
    .salary-amount {
      font: var(--text-body-strong);
      font-variant-numeric: tabular-nums;
    }
    .salary-change {
      font: var(--text-caption-strong);
      font-variant-numeric: tabular-nums;
      color: var(--ink-muted);
    }
    .salary-change.up {
      color: var(--success);
    }

    @media (max-width: 959px) {
      .profile-grid {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    @media (max-width: 599px) {
      .profile-head {
        flex-wrap: wrap;
      }
      .profile-actions {
        width: 100%;
      }
      .profile-actions .pt-btn {
        flex: 1;
      }
    }
  `,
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
    const saved = this.editado()
      ? 'Guardamos los cambios del colaborador.'
      : this.salario()
        ? 'Guardamos el cambio de salario.'
        : null;
    if (!saved) return null;
    const reopened = Number(this.reabiertas() ?? 0);
    if (reopened === 1)
      return `${saved} Una planilla calculada volvió a borrador para recalcularla.`;
    if (reopened > 1)
      return `${saved} ${reopened} planillas calculadas volvieron a borrador para recalcularlas.`;
    return saved;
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
