import type { LegalTables } from './legal-tables';

/**
 * Panamá legal tables in force on 2 Dec 2026, as listed in the MVP PRD.
 *
 * In production these rows live in the `legal_table_versions` database table
 * and are maintained by the Soporte role; this constant is the seed and the
 * fixture for the legal test suite.
 *
 * Every rule here is to be signed off by the labour lawyer and tax advisor
 * before launch (PRD, "Riesgos y preguntas abiertas").
 */
export const PANAMA_TABLES: LegalTables = {
  css: [
    {
      version: 'CSS 2025-04',
      validFrom: '2025-04-01',
      // Ley 462 de 2025 raises the employer rate in steps up to 2029; 13.25%
      // is in force until Feb 2027. The next step is added as a new version.
      validTo: null,
      status: 'active',
      source: 'Ley 462 de 2025 (reforma CSS); décimo: CSS 7.25% / 10.75%',
      data: {
        employee: '9.75',
        employer: '13.25',
        decimoEmployee: '7.25',
        decimoEmployer: '10.75',
      },
    },
  ],
  seguroEducativo: [
    {
      version: 'SE 2026',
      validFrom: '2026-01-01',
      validTo: null,
      status: 'active',
      source: 'Seguro Educativo; no aplica al décimo tercer mes',
      data: { employee: '1.25', employer: '1.50' },
    },
  ],
  isr: [
    {
      version: 'ISR 2026',
      validFrom: '2026-01-01',
      validTo: null,
      status: 'active',
      source: 'Código Fiscal art. 700; tramos 0% / 15% / 25%',
      data: {
        projectionMonths: 13,
        brackets: [
          { from: '0', to: '11000', rate: '0', fixed: '0' },
          { from: '11000', to: '50000', rate: '15', fixed: '0' },
          { from: '50000', to: null, rate: '25', fixed: '5850' },
        ],
      },
    },
  ],
  decimo: [
    {
      version: 'Décimo 2026',
      validFrom: '2026-01-01',
      validTo: null,
      status: 'active',
      source: 'Decreto de Gabinete 221 de 1971',
      data: {
        divisor: 12,
        partidas: [
          {
            number: 1,
            from: { month: 12, day: 16 },
            to: { month: 4, day: 15 },
            payDate: { month: 4, day: 15 },
          },
          {
            number: 2,
            from: { month: 4, day: 16 },
            to: { month: 8, day: 15 },
            payDate: { month: 8, day: 15 },
          },
          {
            number: 3,
            from: { month: 8, day: 16 },
            to: { month: 12, day: 15 },
            payDate: { month: 12, day: 15 },
          },
        ],
      },
    },
  ],
  overtime: [
    {
      version: 'Horas extra 2026',
      validFrom: '2026-01-01',
      validTo: null,
      status: 'active',
      source:
        'Código de Trabajo art. 33 (pendiente de validar con asesor laboral)',
      data: {
        surcharges: { diurna: '25', nocturna: '50', mixta_nocturna: '75' },
      },
    },
  ],
  // No legal cap is recorded yet: null means no limit (open question #34).
  recurringDeductionLimit: [
    {
      version: 'Descuentos recurrentes 2026',
      validFrom: '2026-01-01',
      validTo: null,
      status: 'active',
      source:
        'Sin límite registrado; pendiente de confirmar con el asesor laboral',
      data: { maxPercentOfGross: null },
    },
  ],
  // Provisional until the labour advisor confirms each type (open question #36).
  absenceTypes: [
    {
      version: 'Ausencias 2026',
      validFrom: '2026-01-01',
      validTo: null,
      status: 'active',
      source: 'PRD «Ausencias»; pendiente de validar con el asesor laboral',
      data: {
        types: [
          {
            code: 'incapacidad',
            label: 'Incapacidad',
            paidBy: 'empleador_css',
            employerDays: 3,
            employerDaysByCertificate: true,
            requiresCertificate: true,
            entitledDays: null,
          },
          {
            code: 'maternidad',
            label: 'Licencia de maternidad',
            paidBy: 'css',
            employerDays: 0,
            employerDaysByCertificate: false,
            requiresCertificate: false,
            entitledDays: 98,
          },
          {
            code: 'licencia_sin_sueldo',
            label: 'Licencia sin sueldo',
            paidBy: 'nadie',
            employerDays: 0,
            employerDaysByCertificate: false,
            requiresCertificate: false,
            entitledDays: null,
          },
          {
            code: 'permiso_remunerado',
            label: 'Permiso remunerado',
            paidBy: 'empleador',
            employerDays: null,
            employerDaysByCertificate: false,
            requiresCertificate: false,
            entitledDays: null,
          },
          {
            code: 'injustificada',
            label: 'Ausencia injustificada',
            paidBy: 'nadie',
            employerDays: 0,
            employerDaysByCertificate: false,
            requiresCertificate: false,
            entitledDays: null,
          },
        ],
      },
    },
  ],
  // The limit and its warning are provisional (open question #37).
  vacation: [
    {
      version: 'Vacaciones 2026',
      validFrom: '2026-01-01',
      validTo: null,
      status: 'active',
      source:
        'Código de Trabajo art. 54; máximo acumulable pendiente de confirmar con el asesor laboral',
      data: {
        daysPerPeriod: 30,
        periodMonths: 11,
        averageMonths: 11,
        alertDays: 45,
        maxDays: 60,
      },
    },
  ],
};
