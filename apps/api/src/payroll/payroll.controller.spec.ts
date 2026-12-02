import { Test } from '@nestjs/testing';
import { PayrollController } from './payroll.controller';

describe('PayrollController', () => {
  let controller: PayrollController;

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      controllers: [PayrollController],
    }).compile();
    controller = mod.get(PayrollController);
  });

  it('previews a regular quincena', () => {
    const r = controller.regular({
      employeeId: 'maria',
      monthlySalary: '1850.00',
      frequency: 'quincenal',
      period: { start: '2026-12-01', end: '2026-12-15', payDate: '2026-12-15' },
      employerRiskRate: '0.98',
    });
    expect(r.totals.net).toBe('747.96');
  });

  it('turns engine errors into 400', () => {
    expect(() =>
      controller.regular({
        employeeId: 'x',
        monthlySalary: '1850.00',
        frequency: 'quincenal',
        period: {
          start: '2020-01-01',
          end: '2020-01-15',
          payDate: '2020-01-15',
        },
        employerRiskRate: '0.98',
      }),
    ).toThrow(/No active css table version/);
  });
});
