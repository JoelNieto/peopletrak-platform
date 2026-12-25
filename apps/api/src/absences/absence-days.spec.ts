import { absencesInRun, eachDay, unpaidDays } from './absence-days';

const DEC1 = { start: '2026-12-01', end: '2026-12-15' };
const NOV2 = { start: '2026-11-16', end: '2026-11-30' };
const pending = (from: string, to: string) =>
  eachDay(from, to).map((day) => ({
    absenceId: 'a1',
    label: 'Licencia sin sueldo',
    day,
    monthlySalary: '900.00',
    tableVersion: 'v1',
  }));
const split = (over: Partial<Parameters<typeof absencesInRun>[0]>) => {
  const r = absencesInRun({
    run: DEC1,
    window: { from: DEC1.start, to: DEC1.end },
    hireDate: '2024-01-01',
    terminationDate: null,
    pending: [],
    closed: [],
    open: [],
    ...over,
  });
  return (
    r && {
      days: r.days.map((d) => d.day),
      late: r.late.map((d) => d.day),
      wholePeriod: r.wholePeriod,
    }
  );
};

describe('unpaidDays', () => {
  const a = { startDate: '2026-12-30', endDate: '2027-01-02' };
  it('leaves out the first days, paid by the employer', () => {
    expect(unpaidDays({ ...a, employerDays: 3 })).toEqual(['2027-01-02']);
    expect(unpaidDays({ ...a, employerDays: 0 })).toHaveLength(4);
    expect(unpaidDays({ ...a, employerDays: 9 })).toEqual([]);
    expect(unpaidDays({ ...a, employerDays: null })).toEqual([]);
  });
});

describe('absencesInRun', () => {
  it('takes the days of the period and leaves the later ones', () => {
    expect(split({ pending: pending('2026-12-14', '2026-12-18') })).toEqual({
      days: ['2026-12-14', '2026-12-15'],
      late: [],
      wholePeriod: false,
    });
    expect(split({ pending: pending('2026-12-16', '2026-12-18') })).toBe(
      undefined,
    );
  });

  it('leaves the days after the cut-off for the next run (#24)', () => {
    const days = pending('2026-12-09', '2026-12-12');
    expect(
      split({
        window: { from: '2026-12-01', to: '2026-12-10' },
        pending: days,
      })?.days,
    ).toEqual(['2026-12-09', '2026-12-10']);
    expect(
      split({
        run: { start: '2026-12-16', end: '2026-12-31' },
        window: { from: '2026-12-11', to: '2026-12-26' },
        closed: [DEC1],
        pending: days.slice(2),
      })?.days,
    ).toEqual(['2026-12-11', '2026-12-12']);
  });

  it('marks days of a closed period as late, and ignores days never paid here', () => {
    const days = pending('2026-11-30', '2026-11-30');
    expect(split({ pending: days, closed: [NOV2] })?.late).toEqual([
      '2026-11-30',
    ]);
    // Before the first payroll in Peopletrak, or still in an open one.
    expect(split({ pending: days })).toBe(undefined);
    expect(split({ pending: days, open: [NOV2] })).toBe(undefined);
  });

  it('knows when the whole period is absent', () => {
    expect(
      split({ pending: pending('2026-12-01', '2026-12-15') })?.wholePeriod,
    ).toBe(true);
    // Hired on the 10th and absent since: absent every day employed.
    expect(
      split({
        hireDate: '2026-12-10',
        pending: pending('2026-12-10', '2026-12-15'),
      })?.wholePeriod,
    ).toBe(true);
    // A first window of 10 days is not the period: the other 5 are paid.
    expect(
      split({
        window: { from: '2026-12-01', to: '2026-12-10' },
        pending: pending('2026-12-01', '2026-12-15'),
      })?.wholePeriod,
    ).toBe(false);
    // A window as long as the period, absent throughout.
    expect(
      split({
        window: { from: '2026-11-26', to: '2026-12-10' },
        closed: [NOV2],
        pending: pending('2026-11-26', '2026-12-15'),
      }),
    ).toMatchObject({ wholePeriod: true, late: [] });
  });

  it('never treats vacations as a whole unpaid period: they are paid apart', () => {
    expect(
      split({
        pending: pending('2026-12-01', '2026-12-15').map((d) => ({
          ...d,
          vacation: true,
        })),
      }),
    ).toMatchObject({ wholePeriod: false, late: [] });
  });

  it('leaves out days after the employee left', () => {
    expect(
      split({
        terminationDate: '2026-12-05',
        pending: pending('2026-12-04', '2026-12-08'),
      })?.days,
    ).toEqual(['2026-12-04', '2026-12-05']);
  });
});
