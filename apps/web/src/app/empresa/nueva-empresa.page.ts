import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { SessionStore, toUserFacing } from '../core/session.store';
import { FieldError } from '../ui/field-error';
import { Icon } from '../ui/icon';

/** "Configura tu empresa" — company data (onboarding step 2 of the mockups). */
@Component({
  selector: 'pt-nueva-empresa',
  imports: [ReactiveFormsModule, FieldError, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './nueva-empresa.page.html',
})
export class NuevaEmpresaPage {
  private readonly router = inject(Router);
  protected readonly session = inject(SessionStore);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly fieldErrors = signal<Record<string, string>>({});

  protected readonly activities = [
    'Comercio al por menor',
    'Comercio al por mayor',
    'Servicios',
    'Construcción',
    'Manufactura',
    'Restaurantes y hoteles',
    'Transporte y logística',
    'Otra',
  ];

  protected readonly form = inject(NonNullableFormBuilder).group({
    legalName: [''],
    ruc: [''],
    dv: [''],
    cssEmployerNumber: [''],
    economicActivity: [''],
    riskRate: [''],
    payFrequency: ['quincenal'],
    address: [''],
    phone: [''],
    contactEmail: [''],
  });

  protected err(field: string): string | null {
    return this.fieldErrors()[field] ?? null;
  }

  protected async submit() {
    this.busy.set(true);
    this.error.set(null);
    this.fieldErrors.set({});
    try {
      // Send every field (empty ones included) so the API reports each missing one.
      const raw = this.form.getRawValue();
      const body = { ...raw, riskRate: raw.riskRate.replace('%', '').trim() };
      await this.session.createCompany(body);
      await this.router.navigateByUrl('/colaboradores');
    } catch (err) {
      const e = toUserFacing(err);
      this.error.set(e.message);
      this.fieldErrors.set(e.fields);
      const first = Object.keys(e.fields)[0];
      if (first) setTimeout(() => document.getElementById(first)?.focus());
    } finally {
      this.busy.set(false);
    }
  }
}
