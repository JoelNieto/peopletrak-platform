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
  templateUrl: './importar.page.html',
  styleUrl: './importar.page.css',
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
