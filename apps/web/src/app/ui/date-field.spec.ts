import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { button, query } from '../../testing/dom';
import { DateField } from './date-field';

@Component({
  imports: [DateField, ReactiveFormsModule],
  template: `
    <label for="hireDate">Fecha de ingreso</label>
    <pt-date-field
      inputId="hireDate"
      label="Fecha de ingreso"
      [formControl]="control"
      [min]="min()"
      [max]="max()"
      [error]="error()"
    />
    <button id="outside">fuera</button>
  `,
})
class Host {
  readonly control = new FormControl('', { nonNullable: true });
  readonly min = signal<string | null>('1950-01-01');
  readonly max = signal<string | null>('2027-03-19');
  readonly error = signal<string | null>(null);
}

describe('DateField', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-19T15:00:00Z')); // sábado 19 dic 2026
  });
  afterEach(() => vi.useRealTimers());

  async function render(setup?: (host: Host) => void) {
    const fixture = TestBed.createComponent(Host);
    setup?.(fixture.componentInstance);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await settle();
    const field = () => query<HTMLInputElement>(el, '#hireDate');
    const type = async (text: string) => {
      field().value = text;
      field().dispatchEvent(new Event('input'));
      await settle();
    };
    const leave = async () => {
      field().dispatchEvent(new Event('blur'));
      await settle();
    };
    const key = async (target: Element, k: string, shiftKey = false) => {
      target.dispatchEvent(
        new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true }),
      );
      await settle();
    };
    const openCalendar = async () => {
      query<HTMLButtonElement>(el, '[aria-label="Abrir calendario"]').click();
      await settle();
      return query<HTMLElement>(el, '[role="dialog"]');
    };
    const day = (label: string) =>
      query<HTMLButtonElement>(el, `.df-day[aria-label="${label}"]`);
    return {
      fixture,
      host: fixture.componentInstance,
      el,
      settle,
      field,
      type,
      leave,
      key,
      openCalendar,
      day,
    };
  }

  it('shows DD/MM/AAAA and holds AAAA-MM-DD (FR-FEC-01, RN-FEC-01)', async () => {
    const { host, field, type, leave, settle } = await render();
    expect(field().placeholder).toBe('DD/MM/AAAA');
    expect(field().getAttribute('inputmode')).toBe('numeric');
    expect(field().getAttribute('aria-describedby')).toBe('hireDate-format');

    await type('5/3/2026');
    expect(host.control.value).toBe('2026-03-05');
    await leave();
    expect(field().value).toBe('05/03/2026');
    expect(host.control.touched).toBe(true);

    host.control.setValue('2021-03-12');
    await settle();
    expect(field().value).toBe('12/03/2021');
  });

  it('inserts slashes while typing and turns a pasted ISO date around (FR-FEC-02)', async () => {
    const { host, field, type } = await render();
    await type('15122026');
    expect(field().value).toBe('15/12/2026');
    await type('2026-12-15');
    expect(field().value).toBe('15/12/2026');
    expect(host.control.value).toBe('2026-12-15');
  });

  it('explains impossible and incomplete dates on leaving, with an empty value (FR-FEC-03)', async () => {
    const { host, el, field, type, leave } = await render();
    await type('31/02/2026');
    expect(el.querySelector('#hireDate-error')).toBeNull();
    await leave();
    expect(query(el, '#hireDate-error').textContent?.trim()).toBe(
      'Esa fecha no existe. Revisa el día y el mes.',
    );
    expect(field().getAttribute('aria-invalid')).toBe('true');
    expect(field().getAttribute('aria-describedby')).toBe(
      'hireDate-format hireDate-error',
    );
    expect(host.control.value).toBe('');
    expect(host.control.errors).toEqual({
      date: 'Esa fecha no existe. Revisa el día y el mes.',
    });

    await type('15/12');
    expect(el.querySelector('#hireDate-error')).toBeNull();
    await leave();
    expect(query(el, '#hireDate-error').textContent?.trim()).toBe(
      'Completa la fecha: DD/MM/AAAA.',
    );
  });

  it('names the limit when a date is out of range (FR-FEC-04)', async () => {
    const { host, el, type, leave } = await render();
    await type('31/12/1949');
    await leave();
    expect(query(el, '#hireDate-error').textContent?.trim()).toBe(
      'La fecha debe ser desde el 1 ene 1950.',
    );
    expect(host.control.value).toBe('');
    await type('20/03/2027');
    await leave();
    expect(query(el, '#hireDate-error').textContent?.trim()).toBe(
      'La fecha debe ser hasta el 19 mar 2027.',
    );
  });

  it('shows the page error when the date itself is fine (FR-FEC-13)', async () => {
    const { host, el, settle, type, leave } = await render();
    host.error.set('Indica la fecha de ingreso.');
    await settle();
    expect(query(el, '#hireDate-error').getAttribute('role')).toBe('alert');
    expect(query(el, '#hireDate-error').textContent?.trim()).toBe(
      'Indica la fecha de ingreso.',
    );
    await type('31/02/2026');
    await leave();
    expect(query(el, '#hireDate-error').textContent?.trim()).toBe(
      'Esa fecha no existe. Revisa el día y el mes.',
    );
  });

  it('disables the field and the calendar button with the control', async () => {
    const { host, el, field, settle } = await render();
    host.control.disable();
    await settle();
    expect(field().disabled).toBe(true);
    expect(
      query<HTMLButtonElement>(el, '[aria-label="Abrir calendario"]').disabled,
    ).toBe(true);
  });

  it('opens on the chosen month, Monday first, with today and the chosen day marked (FR-FEC-05, 07, 10)', async () => {
    const { host, el, settle, openCalendar, day } = await render();
    host.control.setValue('2026-12-15');
    await settle();
    const dialog = await openCalendar();
    expect(dialog.getAttribute('aria-label')).toBe('Elegir fecha de ingreso');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(query(el, '[role="grid"]').getAttribute('aria-label')).toBe(
      'diciembre 2026',
    );
    expect(query(el, '[aria-live="polite"]').textContent?.trim()).toBe(
      'diciembre 2026',
    );
    const heads = [...el.querySelectorAll('[role="columnheader"]')].map((h) =>
      h.textContent?.trim(),
    );
    expect(heads).toEqual(['lu', 'ma', 'mi', 'ju', 'vi', 'sá', 'do']);
    const chosen = day('martes, 15 de diciembre de 2026');
    expect(chosen.classList).toContain('df-selected');
    expect(chosen.parentElement?.getAttribute('aria-selected')).toBe('true');
    expect(chosen.tabIndex).toBe(0);
    expect(document.activeElement).toBe(chosen);
    expect(
      day('sábado, 19 de diciembre de 2026').getAttribute('aria-current'),
    ).toBe('date');
    expect(
      query<HTMLButtonElement>(
        el,
        '[aria-label="Abrir calendario"]',
      ).getAttribute('aria-expanded'),
    ).toBe('true');
  });

  it('opens on today without a date, and «Hoy» picks it (FR-FEC-05, 07)', async () => {
    const { host, el, field, openCalendar, settle } = await render();
    await openCalendar();
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'sábado, 19 de diciembre de 2026',
    );
    button(el, 'Hoy').click();
    await settle();
    expect(host.control.value).toBe('2026-12-19');
    expect(field().value).toBe('19/12/2026');
    expect(el.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(field());
  });

  it('moves with the WAI-ARIA keys and picks with a click (FR-FEC-08, 09)', async () => {
    const { host, el, field, settle, openCalendar, key } = await render();
    host.control.setValue('2026-12-15');
    await settle();
    await openCalendar();
    const focused = () => document.activeElement?.getAttribute('aria-label');
    const steps: [string, boolean, string][] = [
      ['ArrowDown', false, 'martes, 22 de diciembre de 2026'],
      ['ArrowRight', false, 'miércoles, 23 de diciembre de 2026'],
      ['ArrowLeft', false, 'martes, 22 de diciembre de 2026'],
      ['ArrowUp', false, 'martes, 15 de diciembre de 2026'],
      ['End', false, 'domingo, 20 de diciembre de 2026'],
      ['Home', false, 'lunes, 14 de diciembre de 2026'],
      ['PageDown', false, 'jueves, 14 de enero de 2027'],
      ['PageUp', false, 'lunes, 14 de diciembre de 2026'],
      ['PageUp', true, 'domingo, 14 de diciembre de 2025'],
    ];
    for (const [k, shift, expected] of steps) {
      await key(document.activeElement as Element, k, shift);
      expect(focused(), k).toBe(expected);
    }
    await key(document.activeElement as Element, 'x'); // other keys do nothing
    expect(focused()).toBe('domingo, 14 de diciembre de 2025');

    (document.activeElement as HTMLButtonElement).click();
    await settle();
    expect(host.control.value).toBe('2025-12-14');
    expect(field().value).toBe('14/12/2025');
    expect(el.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(field());
  });

  it('keeps keyboard moves and month buttons inside the range (FR-FEC-07)', async () => {
    const { host, el, settle, openCalendar, key } = await render();
    host.control.setValue('2027-03-15');
    await settle();
    await openCalendar();
    await key(document.activeElement as Element, 'PageDown');
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'viernes, 19 de marzo de 2027',
    );
    expect(
      query<HTMLButtonElement>(el, '[aria-label="Mes siguiente"]').disabled,
    ).toBe(true);
    const late = query<HTMLButtonElement>(
      el,
      '.df-day[aria-label="sábado, 20 de marzo de 2027"]',
    );
    expect(late.getAttribute('aria-disabled')).toBe('true');
    late.click();
    await settle();
    expect(host.control.value).toBe('2027-03-15');
    expect(el.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it('says «Hoy» is out of range instead of offering it', async () => {
    const { el, openCalendar } = await render((h) => h.max.set('2012-12-19'));
    await openCalendar();
    expect(el.querySelector('.df-note')?.textContent?.trim()).toBe(
      'Hoy está fuera del rango',
    );
    expect(
      [...el.querySelectorAll('button')].some(
        (b) => b.textContent?.trim() === 'Hoy',
      ),
    ).toBe(false);
    expect(query(el, '[role="grid"]').getAttribute('aria-label')).toBe(
      'diciembre 2012',
    );
  });

  it('jumps with the month and year selects and the month buttons (FR-FEC-06)', async () => {
    const { el, settle, openCalendar } = await render((h) => {
      h.min.set(null);
      h.max.set(null);
    });
    await openCalendar();
    const [month, year] = [...el.querySelectorAll('select')];
    const years = [...year.options].map((o) => Number(o.value));
    expect(years[0]).toBe(2036);
    expect(years[years.length - 1]).toBe(1926);
    month.value = '6';
    month.dispatchEvent(new Event('change'));
    await settle();
    year.value = '1990';
    year.dispatchEvent(new Event('change'));
    await settle();
    const title = () => query(el, '[role="grid"]').getAttribute('aria-label');
    expect(title()).toBe('junio 1990');
    query<HTMLButtonElement>(el, '[aria-label="Mes siguiente"]').click();
    await settle();
    expect(title()).toBe('julio 1990');
    query<HTMLButtonElement>(el, '[aria-label="Mes anterior"]').click();
    query<HTMLButtonElement>(el, '[aria-label="Mes anterior"]').click();
    await settle();
    expect(title()).toBe('mayo 1990');
  });

  it('closes without changes on Escape, Cancelar or a click outside (FR-FEC-08)', async () => {
    const { host, el, field, settle, openCalendar, key } = await render();
    host.control.setValue('2026-12-15');
    await settle();

    await openCalendar();
    await key(document.activeElement as Element, 'ArrowDown');
    await key(document.activeElement as Element, 'Escape');
    expect(el.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(field());

    await openCalendar();
    button(el, 'Cancelar').click();
    await settle();
    expect(el.querySelector('[role="dialog"]')).toBeNull();

    await openCalendar();
    query(el, '[role="dialog"]').dispatchEvent(
      new Event('pointerdown', { bubbles: true }),
    );
    await settle();
    expect(el.querySelector('[role="dialog"]')).not.toBeNull();
    const outside = query<HTMLButtonElement>(el, '#outside');
    outside.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    outside.focus();
    await settle();
    expect(el.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(outside);

    // The calendar button toggles; Alt + ↓ opens from the field, Escape there closes.
    await openCalendar();
    query<HTMLButtonElement>(el, '[aria-label="Abrir calendario"]').click();
    await settle();
    expect(el.querySelector('[role="dialog"]')).toBeNull();
    field().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true }),
    );
    await settle();
    expect(el.querySelector('[role="dialog"]')).not.toBeNull();
    await key(field(), 'Escape');
    expect(el.querySelector('[role="dialog"]')).toBeNull();
    expect(host.control.value).toBe('2026-12-15');
  });

  it('keeps Tab inside the calendar (FR-FEC-10)', async () => {
    const { el, openCalendar, key } = await render();
    const dialog = await openCalendar();
    const prev = query<HTMLButtonElement>(el, '[aria-label="Mes anterior"]');
    const cancel = button(el, 'Cancelar');
    cancel.focus();
    await key(cancel, 'Tab');
    expect(document.activeElement).toBe(prev);
    await key(prev, 'Tab', true);
    expect(document.activeElement).toBe(cancel);
    const month = query<HTMLSelectElement>(dialog, 'select');
    month.focus();
    await key(month, 'Tab'); // in the middle, the browser moves focus
    expect(document.activeElement).toBe(month);
  });

  it('opens over any dialog, by the field and inside the window (FR-FEC-16)', async () => {
    const show = vi.fn();
    const proto = HTMLElement.prototype;
    const original = Object.getOwnPropertyDescriptor(proto, 'showPopover');
    Object.defineProperty(proto, 'showPopover', {
      value: show,
      configurable: true,
    });
    vi.spyOn(proto, 'offsetWidth', 'get').mockReturnValue(312);
    vi.spyOn(proto, 'offsetHeight', 'get').mockReturnValue(360);
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(
      1000,
    );
    vi.stubGlobal('innerHeight', 800);
    try {
      const { el, field, openCalendar, settle } = await render();
      const at = (left: number, top: number) =>
        vi
          .spyOn(field(), 'getBoundingClientRect')
          .mockReturnValue(new DOMRect(left, top, 180, 40));
      const place = (pop: HTMLElement) => [
        pop.style.getPropertyValue('--df-left'),
        pop.style.getPropertyValue('--df-top'),
      ];
      at(100, 200);
      const pop = await openCalendar();
      expect(pop.getAttribute('popover')).toBe('manual');
      expect(show).toHaveBeenCalledTimes(1);
      expect(place(pop)).toEqual(['100px', '244px']);
      // Near the right edge it moves left; low in the window it opens above.
      at(900, 600);
      window.dispatchEvent(new Event('resize'));
      expect(place(pop)).toEqual(['680px', '236px']);
      // A dialog scrolled under it; no room above nor below.
      at(100, 300);
      vi.stubGlobal('innerHeight', 500);
      el.dispatchEvent(new Event('scroll'));
      expect(place(pop)).toEqual(['100px', '132px']);
      // Another month is placed again, without opening it twice.
      query<HTMLButtonElement>(el, '[aria-label="Mes siguiente"]').click();
      await settle();
      expect(show).toHaveBeenCalledTimes(1);
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
      if (original) Object.defineProperty(proto, 'showPopover', original);
      else Reflect.deleteProperty(proto, 'showPopover');
    }
  });
});
