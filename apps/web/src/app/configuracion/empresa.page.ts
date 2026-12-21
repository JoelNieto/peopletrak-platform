import { HttpClient, httpResource } from '@angular/common/http';
import {
  Component,
  computed,
  effect,
  type ElementRef,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { CompanyDetail, Envelope } from '../core/api.types';
import { shortDate, todayInPanama } from '../core/dates';
import { fmtInt } from '../core/format';
import { SessionStore, toUserFacing } from '../core/session.store';
import {
  ACTIVITIES,
  companyBody,
  companyForm,
  EmpresaFields,
} from '../empresa/empresa-fields';
import { Icon } from '../ui/icon';
import { EmpresaLogo } from './empresa-logo';
import { SettingsNav } from './settings-nav';

/**
 * One company's settings: logo, data, contact and ACH account
 * (FR-EMP-06..08, 12), and archiving it (FR-EMP-13).
 */
@Component({
  selector: 'pt-empresa',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    Icon,
    SettingsNav,
    EmpresaFields,
    EmpresaLogo,
  ],
  template: `
    <pt-settings-nav />
    <nav aria-label="Ruta" class="breadcrumb">
      <a routerLink="/configuracion/empresas">Empresas</a> /
      {{ company()?.legalName ?? '…' }}
    </nav>

    @if (loadError(); as m) {
      <div class="pt-alert pt-alert-danger" role="alert">
        <pt-icon name="warning" />
        <p class="pt-alert-text">{{ m }}</p>
      </div>
    } @else if (company(); as c) {
      <header>
        <h1 class="pt-page-title">{{ c.legalName }}</h1>
        <p class="pt-page-subtitle">
          <span class="pt-num">{{ fmtInt(c.activeEmployeeCount) }}</span>
          {{
            c.activeEmployeeCount === 1
              ? 'colaborador activo'
              : 'colaboradores activos'
          }}
          ·
          <span class="pt-num">{{ fmtInt(c.payrollRunCount) }}</span>
          {{ c.payrollRunCount === 1 ? 'planilla' : 'planillas' }}
        </p>
      </header>

      @if (notice(); as n) {
        <div class="pt-alert pt-alert-success" role="status">
          <pt-icon name="check" />
          <p class="pt-alert-text">{{ n }}</p>
        </div>
      }

      @if (c.archivedAt) {
        <section class="pt-alert pt-alert-warning archived" id="archivada">
          <pt-icon name="warning" />
          <div>
            <p class="pt-alert-title">
              Archivada el {{ archivedOn(c.archivedAt) }}
            </p>
            <p class="pt-alert-text">
              Solo se puede consultar: no se agregan colaboradores ni planillas,
              ni cambian sus datos. Sus planillas e informes siguen disponibles.
            </p>
            @if (archiveError(); as m) {
              <p class="pt-alert-text error" role="alert">{{ m }}</p>
            }
            <div class="archived-actions">
              <button
                type="button"
                class="pt-btn pt-btn-secondary pt-btn-sm"
                (click)="viewRuns(c.id)"
              >
                Ver sus planillas
              </button>
              <button
                type="button"
                class="pt-btn pt-btn-secondary pt-btn-sm"
                [disabled]="archiving()"
                (click)="unarchive()"
              >
                {{ archiving() ? 'Reactivando…' : 'Reactivar empresa' }}
              </button>
            </div>
          </div>
        </section>
      }

      <pt-empresa-logo
        [companyId]="c.id"
        [companyName]="c.legalName"
        [version]="logoVersion()"
        [uploads]="c.logoUploads && !c.archivedAt"
        (changed)="logoChanged($event)"
      />

      <form
        class="pt-card pt-form form-card"
        [formGroup]="form"
        (ngSubmit)="save()"
        novalidate
      >
        @if (error(); as m) {
          <div class="pt-alert pt-alert-danger" role="alert">
            <p class="pt-alert-text">{{ m }}</p>
          </div>
        }
        <pt-empresa-fields
          [form]="form"
          [errors]="fieldErrors()"
          [frequencyLocked]="c.payrollRunCount > 0"
          [rucLocked]="c.approvedRunCount > 0"
          [currentAccount]="c.bankAccount"
          [activities]="activities()"
        />
        @if (!c.archivedAt) {
          <div class="pt-form-actions">
            <button
              type="button"
              class="pt-btn pt-btn-secondary"
              [disabled]="busy()"
              (click)="fill(c)"
            >
              Descartar cambios
            </button>
            <button
              class="pt-btn pt-btn-primary"
              type="submit"
              [disabled]="busy()"
            >
              {{ busy() ? 'Guardando…' : 'Guardar cambios' }}
            </button>
          </div>
        }
      </form>

      @if (!c.archivedAt) {
        <section class="pt-card archive-card" aria-labelledby="archive-title">
          <h2 class="pt-card-title" id="archive-title">Archivar empresa</h2>
          <p class="pt-hint">
            Para una empresa que ya no opera. Sale del selector de empresas y
            queda de solo lectura; sus planillas e informes siguen disponibles y
            puedes reactivarla cuando quieras.
          </p>
          @if (archiveBlockers(c); as reasons) {
            <ul class="blockers" id="archive-blockers">
              @for (r of reasons; track r) {
                <li>{{ r }}</li>
              }
            </ul>
          }
          @if (archiveError(); as m) {
            <p class="pt-error" role="alert">{{ m }}</p>
          }
          <div>
            <button
              type="button"
              class="pt-btn pt-btn-secondary"
              [disabled]="archiveBlockers(c) !== null"
              [attr.aria-describedby]="
                archiveBlockers(c) ? 'archive-blockers' : null
              "
              (click)="askArchive()"
            >
              Archivar empresa
            </button>
          </div>
        </section>
      }

      <dialog #archiveDialog class="pt-dialog" aria-labelledby="archive-q">
        <div class="pt-dialog-header">
          <h2 class="pt-dialog-title" id="archive-q">
            ¿Archivar {{ c.legalName }}?
          </h2>
        </div>
        <p class="pt-dialog-body">
          Sale del selector de empresas y nadie podrá agregar colaboradores ni
          planillas, ni cambiar sus datos. Sus planillas e informes siguen
          disponibles. Puedes reactivarla cuando quieras.
        </p>
        <div class="pt-dialog-footer">
          <button
            type="button"
            class="pt-btn pt-btn-secondary"
            (click)="closeArchive()"
          >
            Cancelar
          </button>
          <button
            type="button"
            class="pt-btn pt-btn-danger"
            [disabled]="archiving()"
            (click)="archive()"
          >
            {{ archiving() ? 'Archivando…' : 'Archivar empresa' }}
          </button>
        </div>
      </dialog>
    } @else {
      <p class="pt-hint" aria-busy="true">Cargando empresa…</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-6);
    }
    .breadcrumb {
      margin-bottom: calc(-1 * var(--space-4));
    }
    header .pt-page-subtitle {
      margin-bottom: 0;
    }
    /* The page's gap already separates it from the logo card. */
    .form-card {
      margin-top: 0;
    }
    .archive-card {
      max-width: var(--page-form);
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }
    .archive-card .pt-hint {
      margin: 0;
      max-width: 64ch;
    }
    .blockers {
      margin: 0;
      padding-left: var(--space-5);
      font: var(--text-small);
      color: var(--ink);
    }
    .archived-actions {
      display: flex;
      gap: var(--space-2);
      flex-wrap: wrap;
      margin-top: var(--space-3);
    }
    .archived .error {
      color: var(--danger);
    }
  `,
})
export class EmpresaPage {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  private readonly archiveDialog =
    viewChild<ElementRef<HTMLDialogElement>>('archiveDialog');

  /** Route parameter `:id`. */
  readonly id = input.required<string>();
  /** `?creada=1` right after creating it. */
  readonly creada = input<string>();

  protected readonly fmtInt = fmtInt;
  protected readonly form = companyForm(inject(NonNullableFormBuilder));

  private readonly url = computed(() => `/api/v1/companies/${this.id()}`);
  protected readonly detail = httpResource<Envelope<CompanyDetail>>(() =>
    this.url(),
  );
  protected readonly company = computed(() =>
    this.detail.hasValue() ? this.detail.value().data : null,
  );
  protected readonly loadError = computed(() => {
    const err = this.detail.error();
    if (!err) return null;
    return (err as { status?: number }).status === 404
      ? 'No encontramos esa empresa en tu organización.'
      : 'No pudimos cargar la empresa. Intenta de nuevo.';
  });
  /** The list, plus the stored activity if it is not one of them. */
  protected readonly activities = computed(() => {
    const own = this.company()?.economicActivity;
    return own && !ACTIVITIES.includes(own) ? [...ACTIVITIES, own] : ACTIVITIES;
  });

  /** Follows the company, and a logo change without reloading the form. */
  protected readonly logoVersion = linkedSignal(
    () => this.company()?.logoVersion ?? null,
  );
  private readonly logoNotice = signal<string | null>(null);
  private readonly archiveNotice = signal<string | null>(null);
  protected readonly archiving = signal(false);
  protected readonly archiveError = signal<string | null>(null);

  protected readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly fieldErrors = signal<Record<string, string>>({});
  protected readonly notice = computed(() =>
    this.archiveNotice()
      ? this.archiveNotice()
      : this.logoNotice()
        ? this.logoNotice()
        : this.saved()
          ? 'Guardamos los cambios.'
          : this.creada()
            ? 'Creamos la empresa. Ya puedes agregar sus colaboradores.'
            : null,
  );

  constructor() {
    effect(() => {
      const c = this.company();
      if (c) this.fill(c);
    });
  }

  /** Puts the stored data in the form; the account number field starts empty. */
  protected fill(c: CompanyDetail) {
    this.fieldErrors.set({});
    this.error.set(null);
    this.form.reset({
      legalName: c.legalName,
      ruc: c.ruc,
      dv: c.dv,
      cssEmployerNumber: c.cssEmployerNumber,
      economicActivity: c.economicActivity ?? '',
      riskRate: c.riskRate,
      payFrequency: c.payFrequency,
      cutoffDays: String(c.cutoffDays),
      address: c.address ?? '',
      phone: c.phone ?? '',
      contactEmail: c.contactEmail ?? '',
      bankCode: c.bankCode ?? '',
      bankAccountType: c.bankAccountType ?? '',
      bankAccount: '',
    });
    // An archived company is read-only (FR-EMP-13).
    if (c.archivedAt) {
      this.form.disable();
      return;
    }
    this.form.enable();
    const frequency = this.form.controls.payFrequency;
    if (c.payrollRunCount > 0) frequency.disable();
    else frequency.enable();
    for (const key of ['ruc', 'dv'] as const) {
      const control = this.form.controls[key];
      if (c.approvedRunCount > 0) control.disable();
      else control.enable();
    }
  }

  protected archivedOn(at: string): string {
    return shortDate(todayInPanama(new Date(at)));
  }

  /** What stops archiving it, or null when it can be archived. */
  protected archiveBlockers(c: CompanyDetail): string[] | null {
    const reasons = [];
    if (c.activeEmployeeCount > 0)
      reasons.push(
        `Tiene ${c.activeEmployeeCount === 1 ? '1 colaborador activo' : `${fmtInt(c.activeEmployeeCount)} colaboradores activos`}: liquídalos o trasládalos primero.`,
      );
    if (c.unpaidRunCount > 0)
      reasons.push(
        `Tiene ${c.unpaidRunCount === 1 ? '1 planilla sin pagar' : `${fmtInt(c.unpaidRunCount)} planillas sin pagar`}: págalas o elimínalas primero.`,
      );
    return reasons.length ? reasons : null;
  }

  protected askArchive() {
    this.archiveError.set(null);
    this.archiveDialog()?.nativeElement.showModal();
  }

  protected closeArchive() {
    this.archiveDialog()?.nativeElement.close();
  }

  protected archive() {
    return this.setArchived('archive');
  }

  protected unarchive() {
    return this.setArchived('unarchive');
  }

  /** Looks at its runs: the selector shows it while it is the active one. */
  protected async viewRuns(id: string) {
    this.session.selectCompany(id);
    await this.router.navigateByUrl('/planillas');
  }

  private async setArchived(action: 'archive' | 'unarchive') {
    this.archiving.set(true);
    this.archiveError.set(null);
    try {
      await firstValueFrom(
        this.http.post<Envelope<CompanyDetail>>(`${this.url()}/${action}`, {}),
      );
      if (action === 'archive') this.closeArchive();
      this.saved.set(false);
      this.logoNotice.set(null);
      this.archiveNotice.set(
        action === 'archive'
          ? 'Archivamos la empresa. Ya no aparece en el selector.'
          : 'Reactivamos la empresa. Ya puedes hacer cambios.',
      );
      this.detail.reload();
      await this.session.loadCompanies(true).catch(() => undefined);
      // Archiving the company in use moves the app to another one.
      if (
        action === 'archive' &&
        this.session.activeCompany()?.id === this.id()
      ) {
        const next = this.session.activeCompanies()[0];
        if (next) this.session.selectCompany(next.id);
      }
    } catch (err) {
      if (action === 'archive') this.closeArchive();
      this.archiveError.set(toUserFacing(err).message);
      // The counts may have changed since the page loaded.
      this.detail.reload();
    } finally {
      this.archiving.set(false);
    }
  }

  /** The logo saves on its own: the rest of the form keeps what was typed. */
  protected logoChanged(c: CompanyDetail) {
    this.saved.set(false);
    this.archiveNotice.set(null);
    this.logoNotice.set(
      c.logoVersion ? 'Guardamos el logo.' : 'Quitamos el logo.',
    );
    this.logoVersion.set(c.logoVersion);
    // The sidebar's company selector shows it too.
    void this.session.loadCompanies(true).catch(() => undefined);
  }

  protected async save() {
    this.busy.set(true);
    this.logoNotice.set(null);
    this.archiveNotice.set(null);
    this.saved.set(false);
    this.error.set(null);
    this.fieldErrors.set({});
    try {
      await firstValueFrom(
        this.http.patch<Envelope<CompanyDetail>>(
          this.url(),
          companyBody(this.form),
        ),
      );
      this.saved.set(true);
      this.detail.reload();
      // The name and frequency show in the company selector too.
      await this.session.loadCompanies(true).catch(() => undefined);
    } catch (err) {
      const e = toUserFacing(err);
      this.error.set(e.message);
      this.fieldErrors.set(e.fields);
      const field = Object.keys(e.fields)[0];
      if (field) setTimeout(() => document.getElementById(field)?.focus());
    } finally {
      this.busy.set(false);
    }
  }
}
