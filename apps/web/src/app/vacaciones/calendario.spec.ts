import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { button, query } from '../../testing/dom';
import type { VacationCalendarItem } from '../core/api.types';
import { SessionStore } from '../core/session.store';
import { Calendario } from './calendario';

const item = (over: Partial<VacationCalendarItem>): VacationCalendarItem => ({
  id: 'v1',
  employeeId: 'e1',
  firstName: 'Ana',
  lastName: 'Batista',
  position: 'Cajera',
  startDate: '2026-12-16',
  endDate: '2027-01-05',
  status: 'aprobada',
  ...over,
});

describe('Calendario', () => {
  let ctrl: HttpTestingController;
  const text = (el: Element) =>
    el.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  async function open() {
    vi.useFakeTimers({
      now: new Date('2026-12-24T15:00:00Z'),
      toFake: ['Date'],
    });
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: SessionStore,
          useValue: { activeCompany: () => ({ id: 'c1' }) },
        },
      ],
    });
    ctrl = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Calendario);
    const el = fixture.nativeElement as HTMLElement;
    const render = async () => {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    };
    const answer = async (month: string, data: object[] | null) => {
      const req = ctrl.expectOne(
        (r) => r.url === '/api/v1/companies/c1/vacations/calendar',
      );
      expect(req.request.params.get('month')).toBe(month);
      if (data) req.flush({ data });
      else req.flush({}, { status: 500, statusText: 'Err' });
      await render();
    };
    await render();
    return { el, render, answer };
  }
  afterEach(() => {
    ctrl.verify();
    vi.useRealTimers();
  });

  it('draws the days of the month each person is away (FR-VAC-06)', async () => {
    const t = await open();
    await t.answer('2026-12', [
      item({}),
      item({
        id: 'v2',
        startDate: '2026-11-28',
        endDate: '2026-12-02',
        status: 'registrada',
      }),
      item({ id: 'v3', employeeId: 'e2', firstName: 'Beto' }),
    ]);
    expect(text(query(t.el, 'h2'))).toBe('Diciembre 2026');
    expect(t.el.querySelectorAll('.day')).toHaveLength(31);
    expect(text(query(t.el, '.today'))).toBe('24');
    expect(t.el.querySelectorAll('li')).toHaveLength(2);
    const bars = [...t.el.querySelectorAll<HTMLElement>('.bar')];
    // The first column is the name, so day 16 is column 17.
    expect(bars.map((b) => b.style.gridColumn)).toEqual([
      '17 / 33',
      '2 / 4',
      '17 / 33',
    ]);
    expect(bars[1].classList).toContain('pending');
    expect(text(bars[1])).toBe('Por aprobar: 28 nov 2026 al 2 dic 2026');
  });

  it('moves between months, and says when nobody is away or it fails', async () => {
    const t = await open();
    await t.answer('2026-12', []);
    expect(t.el.textContent).toContain('Nadie de vacaciones');
    query<HTMLButtonElement>(t.el, '[aria-label="Mes siguiente"]').click();
    await t.render();
    await t.answer('2027-01', null);
    expect(t.el.textContent).toContain('No pudimos cargar el calendario');
    button(t.el, 'Reintentar').click();
    await t.render();
    await t.answer('2027-01', []);
    query<HTMLButtonElement>(t.el, '[aria-label="Mes anterior"]').click();
    await t.render();
    await t.answer('2026-12', []);
  });
});
