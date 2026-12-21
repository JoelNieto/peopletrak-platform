import { HttpClient } from '@angular/common/http';
import {
  Component,
  computed,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { CompanyDetail, Envelope } from '../core/api.types';
import { CompanyLogos } from '../core/company-logos';
import { toUserFacing } from '../core/session.store';
import { FieldError } from '../ui/field-error';
import { Icon } from '../ui/icon';

const TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_BYTES = 1024 * 1024;

/**
 * The company's logo (FR-EMP-12): it is printed on payslips. It saves on its
 * own, apart from the company form. The image comes from `CompanyLogos`,
 * shared with the sidebar's company selector.
 */
@Component({
  selector: 'pt-empresa-logo',
  imports: [FieldError, Icon],
  template: `
    <section class="pt-card logo-card" aria-labelledby="logo-title">
      <div class="frame" [class.empty]="!src()">
        @if (src(); as url) {
          <img [src]="url" [alt]="'Logo de ' + companyName()" />
        } @else if (image().status === 'loading') {
          <span class="pt-hint" aria-busy="true">Cargando…</span>
        } @else {
          <pt-icon name="building" [size]="28" />
        }
      </div>
      <div class="body">
        <h2 class="pt-card-title" id="logo-title">Logo</h2>
        @if (uploads()) {
          <p class="pt-hint" id="logo-hint">
            Aparece en los comprobantes de pago. PNG, JPG o WebP, hasta 1 MB;
            mejor horizontal y con fondo transparente.
          </p>
          <div class="actions">
            <input
              #picker
              id="logo"
              class="file"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              tabindex="-1"
              aria-hidden="true"
              (change)="onPick($event)"
            />
            <button
              type="button"
              class="pt-btn pt-btn-secondary pt-btn-sm"
              [disabled]="busy()"
              [attr.aria-describedby]="error() ? 'logo-error' : 'logo-hint'"
              (click)="picker.click()"
            >
              <pt-icon name="upload" />
              {{
                busy() === 'subiendo'
                  ? 'Subiendo…'
                  : version()
                    ? 'Cambiar logo'
                    : 'Subir logo'
              }}
            </button>
            @if (version()) {
              <button
                type="button"
                class="pt-btn pt-btn-ghost pt-btn-sm"
                [disabled]="busy()"
                (click)="remove()"
              >
                {{ busy() === 'quitando' ? 'Quitando…' : 'Quitar logo' }}
              </button>
            }
          </div>
          @if (error(); as m) {
            <pt-field-error id="logo-error" [message]="m" />
          }
        } @else {
          <p class="pt-hint" id="logo-hint">
            Para subir el logo, el servidor necesita almacenamiento de archivos.
            Pídelo a quien administra Peopletrak.
          </p>
        }
      </div>
    </section>
  `,
  styles: `
    :host {
      display: block;
      max-width: var(--page-form);
    }
    .logo-card {
      display: flex;
      gap: var(--space-5);
      align-items: center;
    }
    .frame {
      flex: none;
      width: 176px;
      height: 88px;
      display: grid;
      place-items: center;
      box-sizing: border-box;
      overflow: hidden;
      border: 1px solid var(--line);
      border-radius: var(--radius-md);
      background: var(--surface);
      padding: var(--space-2);
      color: var(--ink-muted);
    }
    .frame.empty {
      border-style: dashed;
      background: var(--surface-sunken);
    }
    /* Fills the frame and scales inside it: square, tall or wide logos fit. */
    .frame img {
      display: block;
      width: 100%;
      height: 100%;
      min-height: 0;
      object-fit: contain;
    }
    .body {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      min-width: 0;
    }
    .body .pt-hint {
      margin: 0;
      max-width: 56ch;
    }
    .actions {
      display: flex;
      gap: var(--space-2);
      flex-wrap: wrap;
      margin-top: var(--space-1);
    }
    .file {
      position: absolute;
      width: 1px;
      height: 1px;
      opacity: 0;
      pointer-events: none;
    }
    @media (max-width: 560px) {
      .logo-card {
        flex-direction: column;
        align-items: flex-start;
      }
    }
  `,
})
export class EmpresaLogo {
  private readonly http = inject(HttpClient);

  readonly companyId = input.required<string>();
  readonly companyName = input.required<string>();
  readonly version = input.required<string | null>();
  readonly uploads = input.required<boolean>();
  /** The company after a change, so the page can refresh. */
  readonly changed = output<CompanyDetail>();

  private readonly logos = inject(CompanyLogos);

  protected readonly busy = signal<'subiendo' | 'quitando' | null>(null);
  protected readonly error = signal<string | null>(null);
  private readonly ref = computed(() => {
    const id = this.companyId();
    const v = this.version();
    return untracked(() => this.logos.image(id, v));
  });
  protected readonly image = computed(() => this.ref()());
  protected readonly src = computed(() => this.image().url);
  private readonly url = computed(
    () => `/api/v1/companies/${this.companyId()}/logo`,
  );

  protected async onPick(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.error.set(null);
    if (!TYPES.includes(file.type)) {
      this.error.set('Usa una imagen PNG, JPG o WebP.');
      return;
    }
    if (file.size > MAX_BYTES) {
      this.error.set('El logo pesa más de 1 MB. Usa uno más liviano.');
      return;
    }
    const body = new FormData();
    body.append('logo', file, file.name);
    await this.send('subiendo', () =>
      firstValueFrom(this.http.post<Envelope<CompanyDetail>>(this.url(), body)),
    );
  }

  protected async remove() {
    this.error.set(null);
    await this.send('quitando', () =>
      firstValueFrom(this.http.delete<Envelope<CompanyDetail>>(this.url())),
    );
  }

  private async send(
    what: 'subiendo' | 'quitando',
    call: () => Promise<Envelope<CompanyDetail>>,
  ) {
    this.busy.set(what);
    try {
      this.changed.emit((await call()).data);
    } catch (err) {
      const e = toUserFacing(err);
      this.error.set(e.fields['logo'] ?? e.message);
    } finally {
      this.busy.set(null);
    }
  }
}
