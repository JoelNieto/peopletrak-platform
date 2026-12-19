import { BadRequestException } from '@nestjs/common';
import { ZodPipe } from '../common/zod.pipe';
import { createEmployeeSchema, isRealIsoDate } from './employees.schemas';

describe('employee dates', () => {
  it('accepts real AAAA-MM-DD days, leap years included', () => {
    expect(isRealIsoDate('2026-12-15')).toBe(true);
    expect(isRealIsoDate('2024-02-29')).toBe(true);
  });

  it('rejects impossible days and other formats (FR-FEC-15)', () => {
    for (const bad of [
      '2026-02-31',
      '2025-02-29',
      '2026-13-01',
      '2026-00-10',
      '15/12/2026',
      '2026-1-5',
    ])
      expect(isRealIsoDate(bad)).toBe(false);
  });

  it('answers 400 «Usa una fecha válida.» for an impossible hire date', () => {
    const pipe = new ZodPipe(createEmployeeSchema);
    const body = {
      firstName: 'María',
      lastName: 'González',
      idDocumentType: 'cedula',
      idDocument: '8-123-456',
      hireDate: '2026-02-31',
      position: 'Cajera',
      monthlySalary: '950.00',
    };
    let thrown: unknown;
    try {
      pipe.transform(body);
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(BadRequestException);
    const error = thrown as BadRequestException;
    expect(error.getStatus()).toBe(400);
    expect(error.getResponse()).toMatchObject({
      code: 'VALIDATION_FAILED',
      fields: { hireDate: 'Usa una fecha válida.' },
    });
    expect(pipe.transform({ ...body, hireDate: '2024-02-29' })).toMatchObject({
      hireDate: '2024-02-29',
    });
  });
});
