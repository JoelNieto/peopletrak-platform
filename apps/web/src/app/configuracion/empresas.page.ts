import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SessionStore } from '../core/session.store';
import { Icon } from '../ui/icon';
import { SettingsNav } from './settings-nav';

const FREQUENCY = { quincenal: 'Quincenal', mensual: 'Mensual' };

/** «Empresas»: the organization's companies, each with its settings (FR-EMP-06). */
@Component({
  selector: 'pt-empresas',
  imports: [RouterLink, Icon, SettingsNav],
  template: `
    <pt-settings-nav />
    <header class="page-header">
      <div>
        <h1 class="pt-page-title">Empresas</h1>
        <p class="pt-page-subtitle">
          Cada empresa tiene sus colaboradores, sus planillas y su cuenta para
          el archivo ACH.
        </p>
      </div>
      <a class="pt-btn pt-btn-primary" routerLink="/empresa/nueva"
        ><pt-icon name="plus" />Nueva empresa</a
      >
    </header>

    @let list = session.companies();
    @if (list === null) {
      <p class="pt-hint" aria-busy="true">Cargando empresas…</p>
    } @else {
      <div class="pt-table-wrap">
        <table class="pt-table">
          <caption class="pt-visually-hidden">
            Empresas de la organización
          </caption>
          <thead>
            <tr>
              <th scope="col">Razón social</th>
              <th scope="col">RUC</th>
              <th scope="col">Número patronal</th>
              <th scope="col">Frecuencia de pago</th>
              <th scope="col" class="pt-col-num">Riesgos profesionales</th>
            </tr>
          </thead>
          <tbody>
            @for (c of list; track c.id) {
              <tr>
                <td>
                  <a [routerLink]="['/configuracion/empresas', c.id]">{{
                    c.legalName
                  }}</a>
                </td>
                <td class="pt-code">{{ c.ruc }} DV {{ c.dv }}</td>
                <td class="pt-code">{{ c.cssEmployerNumber }}</td>
                <td>{{ frequency[c.payFrequency] }}</td>
                <td class="pt-col-num">{{ c.riskRate }}%</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-6);
    }
    .page-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: var(--space-4);
      flex-wrap: wrap;
    }
    .page-header .pt-page-subtitle {
      margin-bottom: 0;
    }
    td a {
      color: var(--ink);
      font: var(--text-body-strong);
    }
  `,
})
export class EmpresasPage {
  protected readonly session = inject(SessionStore);
  protected readonly frequency = FREQUENCY;

  constructor() {
    // The list may have changed since the session loaded it.
    void this.session.loadCompanies(true).catch(() => undefined);
  }
}
