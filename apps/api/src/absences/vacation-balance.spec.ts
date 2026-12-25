import { PANAMA_TABLES } from '@peopletrak/payroll-engine';
import {
  balanceOn,
  payingPeriodEnd,
  type VacationFacts,
  vacationTableOn,
} from './vacation-balance';

const TABLE = PANAMA_TABLES.vacation[0].data;
const ana: VacationFacts = {
  hireDate: '2026-01-01',
  vacationOpeningDate: null,
  vacationOpeningDays: null,
};
const span = (startDate: string, endDate: string) => ({
  id: startDate,
  startDate,
  endDate,
});

describe('balanceOn (FR-VAC-02)', () => {
  it('is the days earned minus the approved ones taken', () => {
    const approved = [
      span('2026-08-03', '2026-08-07'),
      span('2026-11-29', '2026-12-02'), // 2 taken, 2 still to come
    ];
    expect(balanceOn(ana, approved, '2026-11-30', TABLE)).toEqual({
      earned: 30,
      taken: 7,
      scheduled: 2,
      pending: 23,
      available: 21,
      nextPeriod: '2026-12-01',
    });
  });

  it('starts from the opening balance, which already covers earlier days', () => {
    const e = {
      hireDate: '2020-01-01',
      vacationOpeningDate: '2026-11-30',
      vacationOpeningDays: '12.50',
    };
    const approved = [
      span('2026-02-02', '2026-02-06'), // in the opening balance
      span('2026-11-29', '2026-12-02'), // only the 2 days after it
    ];
    expect(balanceOn(e, approved, '2026-12-11', TABLE)).toMatchObject({
      earned: 13.5, // 12.5 + 11 days worked
      taken: 2,
      pending: 11.5,
    });
    // Before the opening date it does not apply yet.
    expect(balanceOn(e, [], '2020-11-30', TABLE).earned).toBe(30);
  });

  it('can be negative, for vacations taken in advance', () => {
    const e = {
      ...ana,
      vacationOpeningDate: '2026-11-30',
      vacationOpeningDays: '-4.00',
    };
    expect(balanceOn(e, [], '2026-11-30', TABLE).pending).toBe(-4);
  });
});

describe('payingPeriodEnd (FR-VAC-04)', () => {
  it('is the end of the period before the one they start in', () => {
    expect(payingPeriodEnd('2027-01-01', 'quincenal')).toBe('2026-12-31');
    expect(payingPeriodEnd('2027-01-15', 'quincenal')).toBe('2026-12-31');
    expect(payingPeriodEnd('2027-01-16', 'quincenal')).toBe('2027-01-15');
    expect(payingPeriodEnd('2027-01-31', 'mensual')).toBe('2026-12-31');
  });
});

describe('vacationTableOn', () => {
  it('is null without a table in force', () => {
    expect(vacationTableOn(PANAMA_TABLES, '2025-12-31')).toBeNull();
    expect(vacationTableOn(PANAMA_TABLES, '2026-01-01')?.version).toBe(
      'Vacaciones 2026',
    );
  });
});
