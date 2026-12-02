import { HttpClient, httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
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
  imports: [ReactiveFormsModule, Icon, FieldError, TitleCasePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './usuarios.page.html',
  styleUrl: './usuarios.page.css',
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
