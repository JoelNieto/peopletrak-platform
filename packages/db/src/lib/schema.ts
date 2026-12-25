/**
 * Peopletrak database schema (PostgreSQL, Drizzle ORM).
 *
 * Multi-tenant: every tenant row carries `organization_id`, and isolation is
 * enforced twice — by the service layer and by Row-Level Security policies
 * (see migrations/0001_rls_and_guards.sql). Legal tables are global.
 *
 * Sensitive fields (cédula, bank accounts) are stored encrypted at field level
 * (`*_encrypted`), with a last-4 copy for masked display and a keyed hash for
 * uniqueness checks without decrypting.
 */
import { sql } from 'drizzle-orm';
import {
  bigserial,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  smallint,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { authUser } from './auth-schema';

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () =>
  timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();
const organizationId = () =>
  uuid('organization_id')
    .notNull()
    .references(() => organizations.id);
const money = (name: string) => numeric(name, { precision: 14, scale: 2 });

// ── Enums ──────────────────────────────────────────────────────────────────
export const payFrequency = pgEnum('pay_frequency', ['quincenal', 'mensual']);
export const membershipRole = pgEnum('membership_role', [
  'admin_org',
  'rrhh',
  'consulta',
]);
export const idDocumentType = pgEnum('id_document_type', [
  'cedula',
  'pasaporte',
]);
export const contractType = pgEnum('contract_type', ['indefinido']);
export const salaryType = pgEnum('salary_type', ['mensual', 'por_hora']);
export const bankAccountType = pgEnum('bank_account_type', [
  'ahorros',
  'corriente',
]);
export const employeeStatus = pgEnum('employee_status', ['activo', 'inactivo']);
export const payrollKind = pgEnum('payroll_kind', ['regular', 'decimo']);
export const payrollStatus = pgEnum('payroll_status', [
  'borrador',
  'calculada',
  'en_revision',
  'aprobada',
  'pagada',
]);
export const noveltyKind = pgEnum('novelty_kind', [
  'horas_extra',
  'bonificacion',
  'descuento',
  /** Not salary for the CSS: no CSS or Seguro Educativo, still ISR (#25). */
  'bonificacion_exenta',
  /** Adjustments of an approved run (FR-CIC-11): salary paid short or in excess… */
  'ajuste_salario_faltante',
  'ajuste_salario_de_mas',
  /** …and deductions taken in excess or missed: they only change the net pay. */
  'ajuste_descuento_de_mas',
  'ajuste_descuento_faltante',
]);
export const recurringDeductionKind = pgEnum('recurring_deduction_kind', [
  'prestamo',
  'acreedor',
  'descuento_recurrente',
]);
export const recurringDeductionStatus = pgEnum('recurring_deduction_status', [
  'activo',
  'pagado',
  'cerrado',
]);
export const absenceStatus = pgEnum('absence_status', [
  'registrada',
  'aprobada',
  'anulada',
]);
export const overtimeKind = pgEnum('overtime_kind', [
  'diurna',
  'nocturna',
  'mixta_nocturna',
]);
export const legalTableStatus = pgEnum('legal_table_status', [
  'draft',
  'active',
]);

// ── Tenancy ────────────────────────────────────────────────────────────────
export const organizations = pgTable('organizations', {
  id: id(),
  name: text('name').notNull(),
  createdAt: createdAt(),
});

/** A user's role in an organization. `companyIds` null = every company. */
export const memberships = pgTable(
  'memberships',
  {
    id: id(),
    organizationId: organizationId(),
    /** Better Auth user id. */
    userId: text('user_id')
      .notNull()
      .references(() => authUser.id, { onDelete: 'cascade' }),
    role: membershipRole('role').notNull(),
    companyIds: uuid('company_ids').array(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('memberships_org_user_uq').on(t.organizationId, t.userId),
  ],
);

export const companies = pgTable(
  'companies',
  {
    id: id(),
    organizationId: organizationId(),
    legalName: text('legal_name').notNull(),
    ruc: text('ruc').notNull(),
    dv: text('dv').notNull(),
    cssEmployerNumber: text('css_employer_number').notNull(),
    economicActivity: text('economic_activity'),
    /** Riesgos profesionales rate assigned by the CSS, in percent. */
    riskRate: numeric('risk_rate', { precision: 5, scale: 2 }).notNull(),
    /** Days before the pay date when novedades close (FR-CIC-14, #24); 0 = the period end. */
    cutoffDays: smallint('cutoff_days').notNull().default(0),
    payFrequency: payFrequency('pay_frequency').notNull(),
    /** Source account of the ACH file (FRD-08): bank, type and encrypted number. */
    bankCode: text('bank_code'),
    bankAccountType: bankAccountType('bank_account_type'),
    bankAccountEncrypted: text('bank_account_encrypted'),
    bankAccountLast4: text('bank_account_last4'),
    hasSeveranceFund: boolean('has_severance_fund').notNull().default(false),
    /** Object key of the logo in file storage (#27); the API serves it. */
    logoKey: text('logo_key'),
    /** Contact data printed on payslips. */
    address: text('address'),
    phone: text('phone'),
    contactEmail: text('contact_email'),
    /**
     * Archived companies are read-only (#28): a trigger refuses changes to
     * the company and to its employees, salaries, runs and novedades.
     */
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('companies_org_idx').on(t.organizationId),
    uniqueIndex('companies_ruc_uq').on(t.organizationId, t.ruc),
  ],
);

/**
 * Invitations to join an organization. Only the SHA-256 of the token is
 * stored; the link with the token is shown once to whoever creates it.
 */
export const invitations = pgTable(
  'invitations',
  {
    id: id(),
    organizationId: organizationId(),
    /** Lower-cased; must match the accepting user's email. */
    email: text('email').notNull(),
    role: membershipRole('role').notNull(),
    companyIds: uuid('company_ids').array(),
    tokenHash: text('token_hash').notNull().unique(),
    invitedBy: text('invited_by')
      .notNull()
      .references(() => authUser.id),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    acceptedBy: text('accepted_by').references(() => authUser.id),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('invitations_org_idx').on(t.organizationId, t.createdAt),
    // One open invitation per email and organization.
    uniqueIndex('invitations_pending_email_uq')
      .on(t.organizationId, t.email)
      .where(sql`accepted_at is null and revoked_at is null`),
  ],
);

// ── People ─────────────────────────────────────────────────────────────────
export const employees = pgTable(
  'employees',
  {
    id: id(),
    organizationId: organizationId(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    idDocumentType: idDocumentType('id_document_type').notNull(),
    idDocumentEncrypted: text('id_document_encrypted').notNull(),
    /** HMAC of the normalised document number, for uniqueness without decrypting. */
    idDocumentHash: text('id_document_hash').notNull(),
    idDocumentLast4: text('id_document_last4').notNull(),
    socialSecurityNumber: text('social_security_number'),
    birthDate: date('birth_date'),
    sex: text('sex'),
    nationality: text('nationality'),
    hireDate: date('hire_date').notNull(),
    position: text('position').notNull(),
    department: text('department'),
    contractType: contractType('contract_type').notNull().default('indefinido'),
    weeklyHours: integer('weekly_hours').notNull().default(48),
    salaryType: salaryType('salary_type').notNull().default('mensual'),
    bankCode: text('bank_code'),
    bankAccountType: bankAccountType('bank_account_type'),
    bankAccountEncrypted: text('bank_account_encrypted'),
    bankAccountLast4: text('bank_account_last4'),
    isrDependents: integer('isr_dependents').notNull().default(0),
    status: employeeStatus('status').notNull().default('activo'),
    /** Set only by an approved settlement (liquidación). */
    terminationDate: date('termination_date'),
    /**
     * Pending vacation days at the end of a date, for service before
     * Peopletrak (FR-VAC-08). Without it, days count from the hire date.
     */
    vacationOpeningDate: date('vacation_opening_date'),
    vacationOpeningDays: numeric('vacation_opening_days', {
      precision: 6,
      scale: 2,
    }),
    /** Transfer between companies of the same tenant = exit + linked re-hire. */
    transferredFromEmployeeId: uuid('transferred_from_employee_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('employees_company_idx').on(t.organizationId, t.companyId),
    // One active record per person per tenant: a collaborator cannot be in two companies.
    uniqueIndex('employees_active_person_uq')
      .on(t.organizationId, t.idDocumentHash)
      .where(sql`status = 'activo'`),
    check(
      'employees_vacation_opening',
      sql`(vacation_opening_date IS NULL) = (vacation_opening_days IS NULL)`,
    ),
  ],
);

/** Salary and position history with effective dates; calculations use the version in force. */
export const employeeSalaryHistory = pgTable(
  'employee_salary_history',
  {
    id: id(),
    organizationId: organizationId(),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),
    monthlySalary: money('monthly_salary').notNull(),
    position: text('position').notNull(),
    validFrom: date('valid_from').notNull(),
    reason: text('reason'),
    createdBy: text('created_by').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('salary_history_employee_from_uq').on(
      t.employeeId,
      t.validFrom,
    ),
  ],
);

// ── Legal tables (global) ──────────────────────────────────────────────────
export const legalTableVersions = pgTable(
  'legal_table_versions',
  {
    id: id(),
    /** css | seguroEducativo | isr | decimo | overtime | … */
    code: text('code').notNull(),
    version: text('version').notNull(),
    validFrom: date('valid_from').notNull(),
    validTo: date('valid_to'),
    status: legalTableStatus('status').notNull().default('draft'),
    source: text('source').notNull(),
    data: jsonb('data').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('legal_table_versions_code_version_uq').on(t.code, t.version),
  ],
);

// ── Payroll ────────────────────────────────────────────────────────────────
export const payrollRuns = pgTable(
  'payroll_runs',
  {
    id: id(),
    organizationId: organizationId(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    kind: payrollKind('kind').notNull().default('regular'),
    frequency: payFrequency('frequency').notNull(),
    periodStart: date('period_start').notNull(),
    periodEnd: date('period_end').notNull(),
    payDate: date('pay_date').notNull(),
    /**
     * Last day whose overtime enters this run (FR-CIC-14): later days go to
     * the next run. Between the period start and end.
     */
    cutoffDate: date('cutoff_date').notNull(),
    status: payrollStatus('status').notNull().default('borrador'),
    /** Legal table versions used, so the run can be recalculated to the cent. */
    tableVersions: jsonb('table_versions'),
    calculatedBy: text('calculated_by'),
    calculatedAt: timestamp('calculated_at', { withTimezone: true }),
    approvedBy: text('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    paidAt: date('paid_at'),
    /** Corrections after approval are adjustments in a later run, linked here. */
    adjustsRunId: uuid('adjusts_run_id'),
    createdBy: text('created_by'),
    submittedBy: text('submitted_by'),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    /** Last time an approver sent the run back to draft, and why (required). */
    returnedBy: text('returned_by'),
    returnedAt: timestamp('returned_at', { withTimezone: true }),
    returnComment: text('return_comment'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('payroll_runs_company_idx').on(
      t.organizationId,
      t.companyId,
      t.periodStart,
    ),
    // One regular run per company and period; adjustment runs are linked separately.
    uniqueIndex('payroll_runs_regular_period_uq')
      .on(t.organizationId, t.companyId, t.periodStart)
      .where(sql`kind = 'regular' and adjusts_run_id is null`),
    // One décimo run per company and partida (FR-DTM-01).
    uniqueIndex('payroll_runs_decimo_partida_uq')
      .on(t.organizationId, t.companyId, t.periodStart)
      .where(sql`kind = 'decimo' and adjusts_run_id is null`),
  ],
);

export const payrollLines = pgTable(
  'payroll_lines',
  {
    id: id(),
    organizationId: organizationId(),
    payrollRunId: uuid('payroll_run_id')
      .notNull()
      .references(() => payrollRuns.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),
    gross: money('gross').notNull(),
    deductions: money('deductions').notNull(),
    net: money('net').notNull(),
    employerCost: money('employer_cost').notNull(),
    /** Full engine result (PayslipResult): every line with base, rate, formula and table version. */
    result: jsonb('result').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('payroll_lines_run_employee_uq').on(
      t.payrollRunId,
      t.employeeId,
    ),
  ],
);

/**
 * Novedades of one run (FR-NOV-01): overtime hours, bonuses and manual
 * deductions for an employee, each with a description. Locked with the run
 * once it is approved (FR-NOV-03).
 */
export const payrollNovelties = pgTable(
  'payroll_novelties',
  {
    id: id(),
    organizationId: organizationId(),
    payrollRunId: uuid('payroll_run_id')
      .notNull()
      .references(() => payrollRuns.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),
    kind: noveltyKind('kind').notNull(),
    /** Only for horas_extra: the day worked (#26). */
    workDate: date('work_date'),
    /** Only for horas_extra. */
    overtimeKind: overtimeKind('overtime_kind'),
    hours: numeric('hours', { precision: 6, scale: 2 }),
    /** For every kind but horas_extra; always positive, the kind says which way. */
    amount: money('amount'),
    /** Only for adjustments: the approved run they correct (FR-CIC-11). */
    adjustsRunId: uuid('adjusts_run_id').references(() => payrollRuns.id),
    description: text('description').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('payroll_novelties_run_idx').on(t.payrollRunId, t.employeeId),
    index('payroll_novelties_adjusts_idx').on(t.adjustsRunId),
    // As text: a value added to the enum can't be used in the same migration.
    check(
      'payroll_novelties_adjusts',
      sql`(kind::text LIKE 'ajuste%') = (adjusts_run_id IS NOT NULL)`,
    ),
    check(
      'payroll_novelties_shape',
      sql`(kind = 'horas_extra' AND work_date IS NOT NULL AND overtime_kind IS NOT NULL AND hours > 0 AND amount IS NULL)
        OR (kind <> 'horas_extra' AND work_date IS NULL AND overtime_kind IS NULL AND hours IS NULL AND amount > 0)`,
    ),
  ],
);

/**
 * Loans, creditor payments and recurring deductions of an employee
 * (FR-NOV-02): a cuota discounted in every regular run until the saldo is
 * used up. The saldo only goes down when a run is approved, through a
 * movement; it is never edited by hand.
 */
export const recurringDeductions = pgTable(
  'recurring_deductions',
  {
    id: id(),
    organizationId: organizationId(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),
    kind: recurringDeductionKind('kind').notNull(),
    /** Who is owed: the bank, the cooperative, the union… Null for own loans. */
    creditor: text('creditor'),
    description: text('description').notNull(),
    /** Cuota discounted in each regular run. */
    installment: money('installment').notNull(),
    originalAmount: money('original_amount').notNull(),
    /** Saldo pendiente. */
    balance: money('balance').notNull(),
    /** First day the deduction applies: runs ending on or after it include it. */
    startDate: date('start_date').notNull(),
    status: recurringDeductionStatus('status').notNull().default('activo'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedBy: text('closed_by'),
    closedReason: text('closed_reason'),
    createdBy: text('created_by').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('recurring_deductions_employee_idx').on(t.employeeId, t.status),
    index('recurring_deductions_company_idx').on(t.companyId, t.status),
    check(
      'recurring_deductions_amounts',
      sql`installment > 0 AND installment <= 99999.99
        AND original_amount > 0 AND original_amount <= 99999.99
        AND balance >= 0 AND balance <= original_amount
        AND installment <= original_amount`,
    ),
    check(
      'recurring_deductions_status',
      sql`(status = 'activo' AND balance > 0 AND closed_at IS NULL)
        OR (status = 'pagado' AND balance = 0 AND closed_at IS NULL)
        OR (status = 'cerrado' AND closed_at IS NOT NULL AND closed_reason IS NOT NULL)`,
    ),
  ],
);

/**
 * What each approved run took from a deduction, with the saldo left. Insert
 * only: the history of a saldo is never rewritten.
 */
export const recurringDeductionMovements = pgTable(
  'recurring_deduction_movements',
  {
    id: id(),
    organizationId: organizationId(),
    deductionId: uuid('deduction_id')
      .notNull()
      .references(() => recurringDeductions.id),
    payrollRunId: uuid('payroll_run_id')
      .notNull()
      .references(() => payrollRuns.id),
    amount: money('amount').notNull(),
    balanceAfter: money('balance_after').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('recurring_deduction_movements_uq').on(
      t.deductionId,
      t.payrollRunId,
    ),
    index('recurring_deduction_movements_run_idx').on(t.payrollRunId),
    check(
      'recurring_deduction_movements_amounts',
      sql`amount > 0 AND balance_after >= 0`,
    ),
  ],
);

/**
 * An absence of an employee (FR-AUS-01), both days included. Only approved
 * ones reach payroll. `type` is a code of the `absenceTypes` legal table;
 * `employerDays` and `tableVersion` keep the rule it was recorded with.
 */
export const absences = pgTable(
  'absences',
  {
    id: id(),
    organizationId: organizationId(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employees.id),
    type: text('type').notNull(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    /** First days paid by the employer; the rest are discounted. Null: all paid. */
    employerDays: smallint('employer_days'),
    tableVersion: text('table_version').notNull(),
    /** Number of the CSS certificate (incapacidades). */
    certificate: text('certificate'),
    notes: text('notes'),
    status: absenceStatus('status').notNull().default('registrada'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    approvedBy: text('approved_by'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledBy: text('cancelled_by'),
    cancelledReason: text('cancelled_reason'),
    createdBy: text('created_by').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('absences_employee_idx').on(t.employeeId, t.startDate),
    index('absences_company_idx').on(t.companyId, t.status, t.startDate),
    check(
      'absences_dates',
      sql`end_date >= start_date AND end_date - start_date < 366
        AND (employer_days IS NULL OR employer_days BETWEEN 0 AND 366)`,
    ),
    check(
      'absences_status',
      sql`(status = 'registrada' AND approved_at IS NULL AND cancelled_at IS NULL)
        OR (status = 'aprobada' AND approved_at IS NOT NULL AND cancelled_at IS NULL)
        OR (status = 'anulada' AND cancelled_at IS NOT NULL AND cancelled_reason IS NOT NULL)`,
    ),
  ],
);

/**
 * Each unpaid day an approved run discounted, once: written on approval and
 * never changed, so a later run knows which days are still pending (RN-AUS-02).
 */
export const absenceDiscounts = pgTable(
  'absence_discounts',
  {
    id: id(),
    organizationId: organizationId(),
    absenceId: uuid('absence_id')
      .notNull()
      .references(() => absences.id),
    payrollRunId: uuid('payroll_run_id')
      .notNull()
      .references(() => payrollRuns.id),
    day: date('day').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('absence_discounts_day_uq').on(t.absenceId, t.day),
    index('absence_discounts_run_idx').on(t.payrollRunId),
  ],
);

/**
 * The run that paid an approved vacation, in full (FR-VAC-04). Insert-only,
 * one per vacation: it is never paid twice.
 */
export const vacationPayments = pgTable(
  'vacation_payments',
  {
    id: id(),
    organizationId: organizationId(),
    absenceId: uuid('absence_id')
      .notNull()
      .references(() => absences.id),
    payrollRunId: uuid('payroll_run_id')
      .notNull()
      .references(() => payrollRuns.id),
    days: smallint('days').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('vacation_payments_absence_uq').on(t.absenceId),
    index('vacation_payments_run_idx').on(t.payrollRunId),
  ],
);

/**
 * Days of paid vacations that were not taken and a later run took back
 * (FR-CIC-11). Insert-only; together, never more than the days paid.
 */
export const vacationReturns = pgTable(
  'vacation_returns',
  {
    id: id(),
    organizationId: organizationId(),
    absenceId: uuid('absence_id')
      .notNull()
      .references(() => absences.id),
    payrollRunId: uuid('payroll_run_id')
      .notNull()
      .references(() => payrollRuns.id),
    days: smallint('days').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('vacation_returns_absence_run_uq').on(
      t.absenceId,
      t.payrollRunId,
    ),
    index('vacation_returns_run_idx').on(t.payrollRunId),
    check('vacation_returns_days', sql`days > 0`),
  ],
);

// ── Audit ──────────────────────────────────────────────────────────────────
/** Append-only: UPDATE and DELETE are rejected by trigger. */
export const auditLog = pgTable(
  'audit_log',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    /** Null for global events (e.g. legal table changes). */
    organizationId: uuid('organization_id').references(() => organizations.id),
    actorUserId: text('actor_user_id').notNull(),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    before: jsonb('before'),
    after: jsonb('after'),
    /** Required for Soporte access to a tenant. */
    reason: text('reason'),
    /** SHA-256 of generated files (ACH, SIPE) on download events. */
    fileHash: text('file_hash'),
    createdAt: createdAt(),
  },
  (t) => [index('audit_log_org_created_idx').on(t.organizationId, t.createdAt)],
);

/** Tables that carry organization_id and are protected by RLS. */
export const TENANT_TABLES = [
  'memberships',
  'invitations',
  'companies',
  'employees',
  'employee_salary_history',
  'payroll_runs',
  'payroll_lines',
  'payroll_novelties',
  'recurring_deductions',
  'recurring_deduction_movements',
  'absences',
  'absence_discounts',
  'vacation_payments',
  'vacation_returns',
] as const;
