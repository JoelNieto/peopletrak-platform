import { Component, computed, inject, input, untracked } from '@angular/core';
import { CompanyLogos } from '../core/company-logos';

/** Up to two initials, skipping «S.A.», «Inc.» and the like. */
export function companyInitials(name: string): string {
  return name
    .replace(/[,.]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !/^(s|sa|inc|corp|ltd|srl)$/i.test(w))
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
}

/**
 * A company's logo in a small tile, or its initials when it has none (or it
 * doesn't load). Decorative: the company's name is always next to it.
 */
@Component({
  selector: 'pt-company-logo',
  template: `
    @if (image().url; as url) {
      <img [src]="url" alt="" />
    } @else {
      <span aria-hidden="true">{{ initials() }}</span>
    }
  `,
  host: {
    '[class.has-logo]': '!!image().url',
    '[style.--logo-size.px]': 'size()',
  },
  styles: `
    :host {
      flex: none;
      box-sizing: border-box;
      width: var(--logo-size);
      height: var(--logo-size);
      display: grid;
      place-items: center;
      overflow: hidden;
      border-radius: var(--radius-sm);
      background: var(--primary-soft);
      color: var(--on-primary-soft);
      font: var(--text-caption-strong);
      letter-spacing: 0.02em;
    }
    /* Logos are drawn for light paper: a white tile, also on the dark sidebar. */
    :host(.has-logo) {
      background: #fff;
      border: 1px solid var(--line);
      padding: 2px;
    }
    img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
  `,
})
export class CompanyLogo {
  private readonly logos = inject(CompanyLogos);

  readonly company = input.required<{
    id: string;
    legalName: string;
    logoVersion: string | null;
  }>();
  readonly size = input(32);

  private readonly ref = computed(() => {
    const { id, logoVersion } = this.company();
    // Starting a load is not a read this computed should depend on.
    return untracked(() => this.logos.image(id, logoVersion));
  });
  protected readonly image = computed(() => this.ref()());
  protected readonly initials = computed(() =>
    companyInitials(this.company().legalName),
  );
}
