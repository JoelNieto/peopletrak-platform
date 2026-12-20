import { HttpClient, httpResource } from '@angular/common/http';
import {
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { TitleCasePipe } from '@angular/common';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import {
  type Envelope,
  type Invitation,
  type Member,
  type Role,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
} from '../core/api.types';
import { fmtDate } from '../core/format';
import { SessionStore, toUserFacing } from '../core/session.store';
import { FieldError } from '../ui/field-error';
import { SettingsNav } from '../configuracion/settings-nav';
import { Icon } from '../ui/icon';

const ROLES: Role[] = ['admin_org', 'rrhh', 'consulta'];
const STATUS_BADGE: Record<Invitation['status'], string> = {
  pendiente: 'pt-badge-info',
  aceptada: 'pt-badge-success',
  vencida: '',
  revocada: '',
};

@Component({
  selector: 'pt-usuarios',
  imports: [ReactiveFormsModule, Icon, FieldError, TitleCasePipe, SettingsNav],
  template: `
    <pt-settings-nav />
    <header class="page-header">
      <div>
        <h1 class="pt-page-title">Usuarios y permisos</h1>
        <p class="pt-page-subtitle">
          Quién entra a {{ session.membership()?.organizationName }} y qué puede
          hacer.
        </p>
      </div>
      @if (!inviting()) {
        <button
          type="button"
          class="pt-btn pt-btn-primary"
          (click)="startInvite()"
        >
          <pt-icon name="plus" />Invitar usuario
        </button>
      }
    </header>

    @if (notice(); as n) {
      <div
        class="pt-alert"
        [class.pt-alert-success]="n.kind === 'success'"
        [class.pt-alert-danger]="n.kind === 'danger'"
        role="status"
      >
        <p class="pt-alert-text">{{ n.text }}</p>
      </div>
    }
    @if (created(); as inv) {
      <section class="pt-card created" aria-labelledby="created-title">
        @if (inv.emailSent) {
          <h2 class="pt-card-title" id="created-title">
            Enviamos la invitación a {{ inv.email }}
          </h2>
          <p class="muted">
            Le llegará un correo con el enlace para unirse; vence el
            {{ fmtDate(inv.expiresAt) }}. Si no lo encuentra, copia el enlace y
            envíaselo tú. Por seguridad solo lo verás ahora; si lo pierdes, usa
            «Reenviar».
          </p>
        } @else {
          <h2 class="pt-card-title" id="created-title">
            Invitación lista para {{ inv.email }}
          </h2>
          <div class="pt-alert pt-alert-warning" role="status">
            <p class="pt-alert-text">
              No pudimos enviar el correo. Copia el enlace y envíaselo por
              correo o WhatsApp; vence el {{ fmtDate(inv.expiresAt) }}. Por
              seguridad solo lo verás ahora.
            </p>
          </div>
        }
        <div class="link-row">
          <label class="pt-visually-hidden" for="invite-link"
            >Enlace de invitación</label
          >
          <input
            id="invite-link"
            class="pt-input pt-code"
            readonly
            [value]="inv.url"
            (focus)="$any($event.target).select()"
          />
          <button
            type="button"
            class="pt-btn pt-btn-primary"
            (click)="copyLink()"
          >
            {{ copied() ? 'Copiado' : 'Copiar enlace' }}
          </button>
        </div>
        <div class="pt-form-actions">
          <button
            type="button"
            class="pt-btn pt-btn-ghost"
            (click)="created.set(null)"
          >
            Listo
          </button>
        </div>
      </section>
    }
    @if (inviting()) {
      <form
        class="pt-card pt-form invite-form"
        [formGroup]="form"
        (ngSubmit)="invite()"
        novalidate
        aria-labelledby="invite-title"
      >
        <h2 class="pt-card-title" id="invite-title">Invitar usuario</h2>
        @if (inviteError()) {
          <div class="pt-alert pt-alert-danger" role="alert">
            <p class="pt-alert-text">{{ inviteError() }}</p>
          </div>
        }
        <div class="pt-field">
          <label class="pt-label pt-required" for="invite-email">Correo</label>
          <input
            id="invite-email"
            class="pt-input"
            type="email"
            formControlName="email"
            autocomplete="off"
            [attr.aria-invalid]="!!inviteFields()['email']"
            [attr.aria-describedby]="
              inviteFields()['email'] ? 'email-error' : null
            "
          />
          @if (inviteFields()['email']; as m) {
            <pt-field-error id="email-error" [message]="m" />
          }
        </div>
        <fieldset class="pt-fieldset">
          <legend>Rol</legend>
          @for (r of roles; track r) {
            <label class="pt-choice">
              <input type="radio" formControlName="role" [value]="r" />
              <span
                >{{ roleLabels[r]
                }}<span class="pt-choice-sub">{{
                  roleDescriptions[r]
                }}</span></span
              >
            </label>
          }
          @if (inviteFields()['role']; as m) {
            <pt-field-error id="role-error" [message]="m" />
          }
        </fieldset>
        @if (role() !== 'admin_org' && companies().length > 1) {
          <fieldset class="pt-fieldset">
            <legend>Empresas</legend>
            <label class="pt-choice"
              ><input type="checkbox" formControlName="allCompanies" /> Todas,
              también las que agregues después</label
            >
            @if (!allCompanies()) {
              @for (c of companies(); track c.id) {
                <label class="pt-choice nested">
                  <input
                    type="checkbox"
                    [checked]="form.controls.companyIds.value.includes(c.id)"
                    (change)="toggleCompany(c.id, $any($event.target).checked)"
                  />
                  {{ c.legalName }}
                </label>
              }
            }
            @if (inviteFields()['companyIds']; as m) {
              <pt-field-error id="companies-error" [message]="m" />
            }
          </fieldset>
        }
        <div class="pt-form-actions">
          <button
            type="button"
            class="pt-btn pt-btn-secondary"
            (click)="inviting.set(false)"
          >
            Cancelar
          </button>
          <button
            type="submit"
            class="pt-btn pt-btn-primary"
            [disabled]="busy()"
          >
            {{ busy() ? 'Creando…' : 'Crear invitación' }}
          </button>
        </div>
      </form>
    }

    <section aria-labelledby="members-title" class="section">
      <h2 class="section-title" id="members-title">Miembros</h2>
      @if (members.error()) {
        <div class="pt-alert pt-alert-danger" role="alert">
          <p class="pt-alert-text">No pudimos cargar los miembros.</p>
          <button
            type="button"
            class="pt-btn pt-btn-secondary pt-btn-sm retry"
            (click)="members.reload()"
          >
            Reintentar
          </button>
        </div>
      } @else if (!members.hasValue()) {
        <div class="pt-table-wrap" aria-busy="true">
          <table class="pt-table">
            <tbody>
              @for (i of [1, 2]; track i) {
                <tr>
                  <td>
                    <span
                      class="pt-skeleton pt-skeleton-text"
                      style="width: 200px"
                    ></span>
                  </td>
                  <td>
                    <span
                      class="pt-skeleton pt-skeleton-text"
                      style="width: 120px"
                    ></span>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <div class="pt-table-wrap">
          <table class="pt-table">
            <thead>
              <tr>
                <th scope="col">Usuario</th>
                <th scope="col">Rol</th>
                <th scope="col">Empresas</th>
                <th scope="col">Dos pasos</th>
                <th scope="col">
                  <span class="pt-visually-hidden">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              @for (m of members.value().data; track m.userId) {
                <tr>
                  <td>
                    <strong>{{ m.name }}</strong>
                    @if (isSelf(m)) {
                      <span class="you">(tú)</span>
                    }
                    <span class="pt-cell-sub">{{ m.email }}</span>
                  </td>
                  <td>
                    <span class="pt-select-wrap role-select">
                      <label
                        class="pt-visually-hidden"
                        [for]="'role-' + m.userId"
                        >Rol de {{ m.name }}</label
                      >
                      <select
                        #sel
                        class="pt-select"
                        [id]="'role-' + m.userId"
                        (change)="changeRole(m, $any(sel.value), sel)"
                      >
                        @for (r of roles; track r) {
                          <option [value]="r" [selected]="r === m.role">
                            {{ roleLabels[r] }}
                          </option>
                        }
                      </select>
                      <pt-icon name="chevronDown" />
                    </span>
                  </td>
                  <td>{{ companyNames(m.companyIds) }}</td>
                  <td>
                    @if (m.twoFactorEnabled) {
                      <span class="pt-badge pt-badge-success">Activa</span>
                    } @else if (m.role === 'admin_org') {
                      <span class="pt-badge pt-badge-warning">Pendiente</span>
                    } @else {
                      <span class="pt-badge">No activa</span>
                    }
                  </td>
                  <td class="actions">
                    @if (!isSelf(m)) {
                      <button
                        type="button"
                        class="pt-btn pt-btn-ghost pt-btn-sm danger"
                        (click)="askRemove(m)"
                      >
                        Quitar acceso
                      </button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    <section aria-labelledby="inv-title" class="section">
      <h2 class="section-title" id="inv-title">Invitaciones</h2>
      @if (
        invitations.hasValue() && pending().length === 0 && past().length === 0
      ) {
        <p class="muted">
          Aún no has invitado a nadie. Invita a quien lleva la planilla o a tu
          contador.
        </p>
      }
      @if (pending().length > 0 || past().length > 0) {
        <div class="pt-table-wrap">
          <table class="pt-table">
            <thead>
              <tr>
                <th scope="col">Correo</th>
                <th scope="col">Rol</th>
                <th scope="col">Estado</th>
                <th scope="col">Vence</th>
                <th scope="col">
                  <span class="pt-visually-hidden">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              @for (inv of pending().concat(past()); track inv.id) {
                <tr>
                  <td>
                    {{ inv.email
                    }}<span class="pt-cell-sub"
                      >Invitó {{ inv.invitedBy }}</span
                    >
                  </td>
                  <td>{{ roleLabels[inv.role] }}</td>
                  <td>
                    <span
                      class="pt-badge"
                      [class]="'pt-badge ' + statusBadge[inv.status]"
                      >{{ inv.status | titlecase }}</span
                    >
                  </td>
                  <td class="pt-num">
                    {{
                      inv.status === 'pendiente' ? fmtDate(inv.expiresAt) : '—'
                    }}
                  </td>
                  <td class="actions">
                    @if (
                      inv.status === 'pendiente' || inv.status === 'vencida'
                    ) {
                      <button
                        type="button"
                        class="pt-btn pt-btn-ghost pt-btn-sm"
                        (click)="resend(inv)"
                      >
                        Reenviar
                      </button>
                      <button
                        type="button"
                        class="pt-btn pt-btn-ghost pt-btn-sm"
                        (click)="revoke(inv)"
                      >
                        Cancelar
                      </button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    <dialog
      #removeDialog
      class="pt-dialog"
      aria-labelledby="remove-title"
      (close)="toRemove.set(null)"
    >
      @if (toRemove(); as m) {
        <div class="pt-dialog-header">
          <h2 class="pt-dialog-title" id="remove-title">
            ¿Quitar el acceso de {{ m.name }}?
          </h2>
        </div>
        <p class="pt-dialog-body">
          Dejará de entrar a {{ session.membership()?.organizationName }} de
          inmediato. Su historial en la bitácora se conserva. Puedes invitarle
          de nuevo cuando quieras.
        </p>
        <div class="pt-dialog-footer">
          <button
            type="button"
            class="pt-btn pt-btn-secondary"
            (click)="closeRemove()"
          >
            Cancelar
          </button>
          <button
            type="button"
            class="pt-btn pt-btn-danger"
            (click)="confirmRemove()"
          >
            Quitar acceso
          </button>
        </div>
      }
    </dialog>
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
    .section {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }
    .section-title {
      margin: 0;
      font: var(--text-subheading);
      color: var(--secondary);
    }
    .muted {
      margin: 0;
      color: var(--ink-muted);
    }
    .created,
    .invite-form {
      max-width: 720px;
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }
    .invite-form {
      margin-top: 0;
    }
    .link-row {
      display: flex;
      gap: var(--space-3);
      flex-wrap: wrap;
    }
    .link-row .pt-input {
      flex: 1 1 320px;
      font: var(--text-small);
      font-family: var(--font-mono);
    }
    .nested {
      margin-left: var(--space-6);
    }
    .role-select {
      min-width: 180px;
    }
    .you {
      margin-left: var(--space-1);
      color: var(--ink-muted);
      font-weight: 400;
    }
    .actions {
      text-align: right;
    }
    .danger {
      color: var(--danger);
    }
    .danger:hover {
      background: var(--danger-soft);
    }
    .retry {
      margin-left: auto;
    }
    dialog.pt-dialog::backdrop {
      background: var(--scrim);
    }
  `,
})
export class UsuariosPage {
  private readonly http = inject(HttpClient);
  protected readonly session = inject(SessionStore);

  protected readonly roles = ROLES;
  protected readonly roleLabels = ROLE_LABELS;
  protected readonly roleDescriptions = ROLE_DESCRIPTIONS;
  protected readonly statusBadge = STATUS_BADGE;
  protected readonly fmtDate = (iso: string) => fmtDate(iso.slice(0, 10));

  protected readonly members = httpResource<Envelope<Member[]>>(
    () => '/api/v1/members',
  );
  protected readonly invitations = httpResource<Envelope<Invitation[]>>(
    () => '/api/v1/invitations',
  );
  protected readonly companies = computed(() => this.session.companies() ?? []);
  protected readonly pending = computed(() =>
    (this.invitations.hasValue() ? this.invitations.value().data : []).filter(
      (i) => i.status === 'pendiente',
    ),
  );
  protected readonly past = computed(() =>
    (this.invitations.hasValue() ? this.invitations.value().data : [])
      .filter((i) => i.status !== 'pendiente')
      .slice(0, 10),
  );

  protected readonly notice = signal<{
    kind: 'success' | 'danger';
    text: string;
  } | null>(null);
  protected readonly inviting = signal(false);
  protected readonly busy = signal(false);
  protected readonly inviteError = signal<string | null>(null);
  protected readonly inviteFields = signal<Record<string, string>>({});
  protected readonly created = signal<Invitation | null>(null);
  protected readonly copied = signal(false);
  protected readonly toRemove = signal<Member | null>(null);
  private readonly removeDialog =
    viewChild<ElementRef<HTMLDialogElement>>('removeDialog');

  protected readonly form = inject(NonNullableFormBuilder).group({
    email: [''],
    role: ['rrhh' as Role],
    allCompanies: [true],
    companyIds: [[] as string[]],
  });
  protected readonly role = signal<Role>('rrhh');
  protected readonly allCompanies = signal(true);

  constructor() {
    void this.session.loadCompanies().catch(() => undefined);
    this.form.controls.role.valueChanges.subscribe((r) => this.role.set(r));
    this.form.controls.allCompanies.valueChanges.subscribe((v) =>
      this.allCompanies.set(v),
    );
  }

  protected companyNames(ids: string[] | null): string {
    if (!ids) return 'Todas';
    const names = this.companies()
      .filter((c) => ids.includes(c.id))
      .map((c) => c.legalName);
    return names.length ? names.join(', ') : `${ids.length} empresa(s)`;
  }

  protected isSelf(m: Member): boolean {
    return m.userId === this.session.me()?.user.id;
  }

  // ── Invite ──────────────────────────────────────────────────────────────
  protected startInvite() {
    this.inviting.set(true);
    this.created.set(null);
    this.inviteError.set(null);
    this.inviteFields.set({});
    this.form.reset({
      email: '',
      role: 'rrhh',
      allCompanies: true,
      companyIds: [],
    });
    setTimeout(() => document.getElementById('invite-email')?.focus());
  }

  protected toggleCompany(id: string, checked: boolean) {
    const current = this.form.controls.companyIds.value;
    this.form.controls.companyIds.setValue(
      checked ? [...current, id] : current.filter((c) => c !== id),
    );
  }

  protected async invite() {
    const v = this.form.getRawValue();
    const body = {
      email: v.email,
      role: v.role,
      companyIds:
        v.role === 'admin_org' || v.allCompanies ? null : v.companyIds,
    };
    this.busy.set(true);
    this.inviteError.set(null);
    this.inviteFields.set({});
    try {
      const res = await firstValueFrom(
        this.http.post<Envelope<Invitation>>('/api/v1/invitations', body),
      );
      this.created.set(res.data);
      this.copied.set(false);
      this.inviting.set(false);
      this.invitations.reload();
    } catch (err) {
      const e = toUserFacing(err);
      this.inviteError.set(e.message);
      this.inviteFields.set(e.fields);
    } finally {
      this.busy.set(false);
    }
  }

  protected async copyLink() {
    const url = this.created()?.url;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      this.copied.set(true);
    } catch {
      (
        document.getElementById('invite-link') as HTMLInputElement | null
      )?.select();
    }
  }

  /** New link and email; the previous link stops working. */
  protected async resend(inv: Invitation) {
    this.notice.set(null);
    try {
      const res = await firstValueFrom(
        this.http.post<Envelope<Invitation>>(
          `/api/v1/invitations/${inv.id}/resend`,
          {},
        ),
      );
      this.created.set(res.data);
      this.copied.set(false);
      this.invitations.reload();
    } catch (err) {
      this.notice.set({ kind: 'danger', text: toUserFacing(err).message });
    }
  }

  protected async revoke(inv: Invitation) {
    await this.mutate(
      () => firstValueFrom(this.http.delete(`/api/v1/invitations/${inv.id}`)),
      `Cancelamos la invitación de ${inv.email}.`,
    );
    this.invitations.reload();
  }

  // ── Members ─────────────────────────────────────────────────────────────
  protected async changeRole(m: Member, role: Role, select: HTMLSelectElement) {
    const ok = await this.mutate(
      () =>
        firstValueFrom(
          this.http.patch(`/api/v1/members/${m.userId}`, {
            role,
            companyIds: role === 'admin_org' ? null : m.companyIds,
          }),
        ),
      `${m.name} ahora es ${ROLE_LABELS[role]}.`,
    );
    if (!ok) select.value = m.role;
    this.members.reload();
    if (ok && this.isSelf(m)) await this.session.loadMe(true);
  }

  protected askRemove(m: Member) {
    this.toRemove.set(m);
    this.removeDialog()?.nativeElement.showModal();
  }

  protected closeRemove() {
    this.removeDialog()?.nativeElement.close();
    this.toRemove.set(null);
  }

  protected async confirmRemove() {
    const m = this.toRemove();
    if (!m) return;
    this.closeRemove();
    await this.mutate(
      () => firstValueFrom(this.http.delete(`/api/v1/members/${m.userId}`)),
      `${m.name} ya no tiene acceso a la organización.`,
    );
    this.members.reload();
  }

  private async mutate(
    fn: () => Promise<unknown>,
    success: string,
  ): Promise<boolean> {
    this.notice.set(null);
    try {
      await fn();
      this.notice.set({ kind: 'success', text: success });
      return true;
    } catch (err) {
      this.notice.set({ kind: 'danger', text: toUserFacing(err).message });
      return false;
    }
  }
}
