import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { Envelope, ImportPreview } from '../core/api.types';
import { fmtBalboas, fmtInt } from '../core/format';
import { SessionStore, toUserFacing } from '../core/session.store';
import { Icon } from '../ui/icon';

const MAX_BYTES = 5 * 1024 * 1024;

/** Importar desde Excel: template → upload → per-row validation → import valid rows. */
@Component({
  selector: 'pt-importar',
  imports: [RouterLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav aria-label="Ruta" class="breadcrumb">
      <a routerLink="/colaboradores">Colaboradores</a> / Importar
    </nav>
    <header>
      <h1 class="pt-page-title">Importar desde Excel</h1>
      <p class="pt-page-subtitle">
        Trae a tu equipo con sus salarios, cuentas y fechas de ingreso.
      </p>
    </header>

    @if (error()) {
      <div class="pt-alert pt-alert-danger" role="alert">
        <pt-icon name="warning" />
        <div>
          <p class="pt-alert-text">{{ error() }}</p>
        </div>
      </div>
    }
    @if (result(); as r) {
      <section class="pt-card done" aria-live="polite">
        <span class="pt-empty-icon done-icon"
          ><pt-icon name="check" [size]="24"
        /></span>
        <h2 class="pt-card-title">
          Importamos {{ fmtInt(r.imported ?? 0) }} colaboradores
        </h2>
        @if (r.errors.length > 0) {
          <p class="muted">
            {{ fmtInt(r.errors.length) }}
            {{
              r.errors.length === 1
                ? 'fila quedó fuera'
                : 'filas quedaron fuera'
            }}
            por errores. Corrígelas y vuelve a subir el archivo; las ya
            importadas aparecerán como repetidas y no se duplican.
          </p>
        }
        @if (r.warnings.length > 0) {
          <p class="muted">
            {{ fmtInt(r.warnings.length) }} sin cuenta bancaria: los verás en
            «Datos incompletos».
          </p>
        }
        <div class="pt-form-actions">
          <button
            type="button"
            class="pt-btn pt-btn-secondary"
            (click)="reset()"
          >
            Importar otro archivo
          </button>
          <a class="pt-btn pt-btn-primary" routerLink="/colaboradores"
            >Ver colaboradores</a
          >
        </div>
      </section>
    } @else {
      <ol class="steps">
        <li class="pt-card step">
          <span class="step-number" aria-hidden="true">1</span>
          <div class="step-body">
            <h2 class="pt-card-title">Descarga la plantilla</h2>
            <p class="muted">
              Llena una fila por colaborador. Las columnas con * son
              obligatorias; Banco y Tipo de cuenta tienen una lista para elegir.
            </p>
          </div>
          <button
            type="button"
            class="pt-btn pt-btn-secondary"
            (click)="downloadTemplate()"
            [disabled]="stage() === 'downloading'"
          >
            <pt-icon name="download" />{{
              stage() === 'downloading' ? 'Descargando…' : 'Descargar plantilla'
            }}
          </button>
        </li>
        <li class="pt-card step">
          <span class="step-number" aria-hidden="true">2</span>
          <div class="step-body">
            <h2 class="pt-card-title">Sube tu archivo</h2>
            <p class="muted">
              Excel (.xlsx) o CSV, hasta 1,000 colaboradores. Validamos cada
              fila antes de guardar nada.
            </p>
            <label
              class="dropzone"
              [class.dragging]="dragging()"
              (dragover)="$event.preventDefault(); dragging.set(true)"
              (dragleave)="dragging.set(false)"
              (drop)="onDrop($event)"
            >
              <input
                type="file"
                accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                (change)="onPick($event)"
              />
              <pt-icon name="upload" [size]="24" />
              @if (stage() === 'checking') {
                <span
                  ><strong>Revisando {{ file()?.name }}…</strong></span
                >
              } @else if (file(); as f) {
                <span
                  ><strong>{{ f.name }}</strong> · elige otro archivo para
                  reemplazarlo</span
                >
              } @else {
                <span><strong>Elige un archivo</strong> o arrástralo aquí</span>
              }
            </label>
          </div>
        </li>
      </ol>

      @if (preview(); as p) {
        <section
          class="summary"
          aria-live="polite"
          aria-label="Resultado de la revisión"
        >
          <div class="pt-card tile">
            <span class="tile-label">Listos para importar</span>
            <span class="tile-value pt-num ok">{{ fmtInt(p.validRows) }}</span>
            <span class="tile-meta">de {{ fmtInt(p.totalRows) }} filas</span>
          </div>
          <div class="pt-card tile">
            <span class="tile-label">Con errores</span>
            <span class="tile-value pt-num" [class.bad]="p.errors.length > 0">{{
              fmtInt(p.errors.length)
            }}</span>
            <span class="tile-meta">no se importan</span>
          </div>
          <div class="pt-card tile">
            <span class="tile-label">Salario mensual total</span>
            <span class="tile-value pt-num">{{
              fmtBalboas(p.totalMonthlySalary)
            }}</span>
            <span class="tile-meta">de las filas listas</span>
          </div>
        </section>

        @if (p.errors.length > 0) {
          <section class="issues" aria-labelledby="errors-title">
            <h2 class="section-title" id="errors-title">Filas con errores</h2>
            <div class="pt-table-wrap">
              <table class="pt-table">
                <thead>
                  <tr>
                    <th scope="col" class="pt-col-num">Fila</th>
                    <th scope="col">Colaborador</th>
                    <th scope="col">Columna</th>
                    <th scope="col">Qué corregir</th>
                  </tr>
                </thead>
                <tbody>
                  @for (e of p.errors; track $index) {
                    <tr>
                      <td class="pt-col-num">{{ e.row }}</td>
                      <td>{{ e.name || '—' }}</td>
                      <td>{{ e.field }}</td>
                      <td class="wrap">{{ e.message }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        }
        @if (p.warnings.length > 0) {
          <details class="issues warnings">
            <summary>
              {{ fmtInt(p.warnings.length) }}
              {{
                p.warnings.length === 1 ? 'colaborador' : 'colaboradores'
              }}
              sin cuenta bancaria (se importan igual)
            </summary>
            <ul>
              @for (w of p.warnings; track $index) {
                <li>Fila {{ w.row }} · {{ w.name }}</li>
              }
            </ul>
          </details>
        }

        <div class="pt-alert" role="note">
          <p class="pt-alert-text">
            @if (p.errors.length > 0 && p.validRows > 0) {
              Puedes importar los {{ fmtInt(p.validRows) }} válidos ahora y
              corregir los demás después: al volver a subir el archivo, los ya
              importados no se duplican.
            } @else if (p.validRows === 0) {
              Ninguna fila está lista. Corrige el archivo y vuelve a subirlo.
            } @else {
              Todo listo. Revisa el total y confirma.
            }
          </p>
        </div>

        <div class="pt-form-actions">
          <label class="pt-btn pt-btn-secondary file-btn">
            Corregir y volver a subir
            <input type="file" accept=".xlsx,.csv" (change)="onPick($event)" />
          </label>
          <button
            type="button"
            class="pt-btn pt-btn-primary"
            [disabled]="!canImport()"
            (click)="importValid()"
          >
            {{
              stage() === 'importing'
                ? 'Importando…'
                : 'Importar ' + fmtInt(p.validRows) + ' colaboradores'
            }}
          </button>
        </div>
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-6);
      max-width: var(--page-form);
    }
    .steps {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }
    .step {
      display: flex;
      gap: var(--space-4);
      align-items: flex-start;
      flex-wrap: wrap;
    }
    .step-number {
      flex: none;
      width: 28px;
      height: 28px;
      border: 1px solid var(--input-border);
      border-radius: 50%;
      color: var(--ink);
      display: flex;
      align-items: center;
      justify-content: center;
      font: var(--text-label);
      font-variant-numeric: tabular-nums;
    }
    .step-body {
      flex: 1 1 320px;
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }
    .muted {
      margin: 0;
      color: var(--ink-muted);
    }
    .dropzone {
      position: relative;
      margin-top: var(--space-2);
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-3);
      min-height: 96px;
      padding: var(--space-4);
      border: 1.5px dashed var(--input-border);
      border-radius: var(--radius-md);
      background: var(--surface);
      color: var(--ink);
      text-align: center;
      cursor: pointer;
      transition:
        background-color 150ms ease,
        border-color 150ms ease;
    }
    .dropzone:hover,
    .dropzone.dragging {
      border-color: var(--primary);
      background: var(--primary-soft);
    }
    .dropzone:focus-within {
      box-shadow:
        0 0 0 2px var(--surface-raised),
        0 0 0 4px var(--focus);
    }
    .dropzone input,
    .file-btn input {
      position: absolute;
      inset: 0;
      opacity: 0;
      cursor: pointer;
    }
    .file-btn {
      position: relative;
      overflow: hidden;
    }
    .file-btn:focus-within {
      box-shadow:
        0 0 0 2px var(--surface-raised),
        0 0 0 4px var(--focus);
    }
    .summary {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: var(--space-4);
    }
    .tile {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: var(--space-5);
    }
    .tile-label {
      font: var(--text-caption-strong);
      color: var(--ink-muted);
    }
    .tile-value {
      font: var(--text-figure-lg);
      font-variant-numeric: tabular-nums;
      color: var(--ink);
    }
    .tile-value.ok {
      color: var(--success);
    }
    .tile-value.bad {
      color: var(--danger);
    }
    .tile-meta {
      font: var(--text-small);
      color: var(--ink-muted);
    }
    .issues {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }
    .section-title {
      margin: 0;
      font: var(--text-subheading);
      color: var(--secondary);
    }
    .done-icon {
      color: var(--success);
    }
    .pt-table td.wrap {
      white-space: normal;
      min-width: 240px;
    }
    .warnings summary {
      cursor: pointer;
      color: var(--warning);
      font-weight: 600;
    }
    .warnings ul {
      margin: var(--space-2) 0 0;
      color: var(--ink-muted);
    }
    .done {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: var(--space-3);
    }
    .done .pt-form-actions {
      align-self: stretch;
    }
    @media (prefers-reduced-motion: reduce) {
      .dropzone {
        transition: none;
      }
    }
    /* Keep the title as close to the breadcrumb as on other pages. */
    .breadcrumb {
      margin-bottom: calc(var(--space-2) - var(--space-6));
    }
  `,
})
export class ImportarPage {
  private readonly http = inject(HttpClient);
  protected readonly session = inject(SessionStore);
  protected readonly company = this.session.activeCompany;
  protected readonly fmtBalboas = fmtBalboas;
  protected readonly fmtInt = fmtInt;

  protected readonly file = signal<File | null>(null);
  protected readonly preview = signal<ImportPreview | null>(null);
  protected readonly result = signal<ImportPreview | null>(null);
  protected readonly stage = signal<
    'idle' | 'checking' | 'importing' | 'downloading'
  >('idle');
  protected readonly error = signal<string | null>(null);
  protected readonly dragging = signal(false);
  protected readonly canImport = computed(
    () => (this.preview()?.validRows ?? 0) > 0 && this.stage() === 'idle',
  );

  protected async downloadTemplate() {
    const company = this.company();
    if (!company) return;
    this.stage.set('downloading');
    this.error.set(null);
    try {
      const blob = await firstValueFrom(
        this.http.get(
          `/api/v1/companies/${company.id}/employees/import/template`,
          { responseType: 'blob' },
        ),
      );
      const url = URL.createObjectURL(blob);
      Object.assign(document.createElement('a'), {
        href: url,
        download: 'plantilla-colaboradores-peopletrak.xlsx',
      }).click();
      URL.revokeObjectURL(url);
    } catch (err) {
      this.error.set(toUserFacing(err).message);
    } finally {
      this.stage.set('idle');
    }
  }

  protected onPick(event: Event) {
    const input = event.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (f) void this.check(f);
  }

  protected onDrop(event: DragEvent) {
    event.preventDefault();
    this.dragging.set(false);
    const f = event.dataTransfer?.files?.[0];
    if (f) void this.check(f);
  }

  protected async check(f: File) {
    this.error.set(null);
    this.result.set(null);
    this.preview.set(null);
    if (!/\.(xlsx|csv)$/i.test(f.name)) {
      this.error.set('Sube el archivo como Excel (.xlsx) o CSV.');
      return;
    }
    if (f.size > MAX_BYTES) {
      this.error.set(
        'El archivo pesa más de 5 MB. Divídelo en varios archivos.',
      );
      return;
    }
    this.file.set(f);
    this.stage.set('checking');
    try {
      this.preview.set(await this.send('preview', f));
    } catch (err) {
      this.error.set(toUserFacing(err).message);
      this.file.set(null);
    } finally {
      this.stage.set('idle');
    }
  }

  protected async importValid() {
    const f = this.file();
    if (!f) return;
    this.stage.set('importing');
    this.error.set(null);
    try {
      const res = await this.send('commit', f);
      this.result.set(res);
      this.preview.set(null);
      this.file.set(null);
    } catch (err) {
      this.error.set(toUserFacing(err).message);
    } finally {
      this.stage.set('idle');
    }
  }

  protected reset() {
    this.file.set(null);
    this.preview.set(null);
    this.result.set(null);
    this.error.set(null);
  }

  private async send(
    kind: 'preview' | 'commit',
    f: File,
  ): Promise<ImportPreview> {
    const company = this.company();
    if (!company) throw new Error('Sin empresa');
    const body = new FormData();
    body.append('file', f, f.name);
    const url = `/api/v1/companies/${company.id}/employees/import${kind === 'preview' ? '/preview' : ''}`;
    const res = await firstValueFrom(
      this.http.post<Envelope<ImportPreview>>(url, body),
    );
    return res.data;
  }
}
