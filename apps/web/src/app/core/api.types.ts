/** Shapes returned by the Peopletrak API (`{ data, meta? }` envelope). */
export interface Envelope<T, M = undefined> {
  data: T;
  meta: M;
}

export interface ApiErrorBody {
  code?: string;
  message?: string;
  fields?: Record<string, string>;
}

export type Role = 'admin_org' | 'rrhh' | 'consulta';

export interface Membership {
  organizationId: string;
  organizationName: string;
  role: Role;
  companyIds: string[] | null;
  permissions: string[];
}

export interface Me {
  user: { id: string; name: string; email: string; twoFactorEnabled: boolean };
  memberships: Membership[];
}

export interface Company {
  id: string;
  legalName: string;
  ruc: string;
  dv: string;
  cssEmployerNumber: string;
  payFrequency: 'quincenal' | 'mensual';
  riskRate: string;
  /** Days before the pay date when overtime closes (FR-CIC-14). */
  cutoffDays: number;
  /** Changes with each new logo; null without one (FR-EMP-12). */
  logoVersion: string | null;
  /** Set when archived: read-only and out of the selector (FR-EMP-13). */
  archivedAt: string | null;
}

/** One company for its settings page; the account comes masked. */
export interface CompanyDetail extends Company {
  economicActivity: string | null;
  address: string | null;
  phone: string | null;
  contactEmail: string | null;
  bankCode: string | null;
  bankAccountType: 'ahorros' | 'corriente' | null;
  /** «•••4821». */
  bankAccount: string | null;
  activeEmployeeCount: number;
  /** Any run fixes the pay frequency. */
  payrollRunCount: number;
  approvedRunCount: number;
  /** Runs not yet paid: while there is one, it can't be archived. */
  unpaidRunCount: number;
  /** False when the server has no file storage configured. */
  logoUploads: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationDetail {
  id: string;
  name: string;
  companyCount: number;
  memberCount: number;
  createdAt: string;
}

export type EmployeeStatusFilter =
  'activos' | 'inactivos' | 'incompletos' | 'todos';

export interface EmployeeListItem {
  id: string;
  firstName: string;
  lastName: string;
  idDocument: string;
  idDocumentType: 'cedula' | 'pasaporte';
  position: string;
  department: string | null;
  hireDate: string;
  status: 'activo' | 'inactivo';
  monthlySalary: string | null;
  hasBankAccount: boolean;
}

/** One employee for the profile; cédula and account masked («•••1450»). */
export interface EmployeeDetail {
  id: string;
  firstName: string;
  lastName: string;
  idDocumentType: 'cedula' | 'pasaporte';
  idDocument: string;
  socialSecurityNumber: string | null;
  birthDate: string | null;
  sex: 'F' | 'M' | null;
  nationality: string | null;
  hireDate: string;
  position: string;
  department: string | null;
  contractType: 'indefinido';
  weeklyHours: number;
  bankCode: string | null;
  bankAccountType: 'ahorros' | 'corriente' | null;
  bankAccount: string | null;
  status: 'activo' | 'inactivo';
  terminationDate: string | null;
  monthlySalary: string | null;
  salarySince: string | null;
  /** In an approved or paid run: the hire date can no longer be corrected (#23). */
  hireDateLocked: boolean;
}

export interface EmployeeSensitive {
  idDocument: string;
  bankAccount: string | null;
}

export interface SalaryHistoryEntry {
  id: string;
  monthlySalary: string;
  position: string;
  validFrom: string;
  reason: string | null;
}

export type RecurringDeductionKind =
  'prestamo' | 'acreedor' | 'descuento_recurrente';
export type RecurringDeductionStatus = 'activo' | 'pagado' | 'cerrado';

/** A cuota taken from a deduction by an approved run. */
export interface RecurringDeductionMovement {
  id: string;
  payrollRunId: string;
  periodStart: string;
  periodEnd: string;
  amount: string;
  balanceAfter: string;
}

/** A loan, creditor payment or recurring deduction of an employee (FR-NOV-02). */
export interface RecurringDeduction {
  id: string;
  employeeId: string;
  kind: RecurringDeductionKind;
  creditor: string | null;
  description: string;
  installment: string;
  originalAmount: string;
  balance: string;
  startDate: string;
  status: RecurringDeductionStatus;
  closedReason: string | null;
  movements: RecurringDeductionMovement[];
}

export interface RecurringDeductionInput {
  kind?: RecurringDeductionKind;
  creditor?: string;
  description: string;
  installment: string;
  originalAmount?: string;
  startDate: string;
}

export type AbsenceStatus = 'registrada' | 'aprobada' | 'anulada';

/** An absence of an employee, both days included (FR-AUS-01). */
export interface Absence {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  position: string;
  type: string;
  typeLabel: string;
  startDate: string;
  endDate: string;
  days: number;
  /** Days discounted from the salary: the ones the employer does not pay. */
  unpaidDays: number;
  /** First days paid by the employer; null when all are. */
  employerDays: number | null;
  certificate: string | null;
  notes: string | null;
  status: AbsenceStatus;
  cancelledReason: string | null;
  warning: string | null;
  /** Approved runs that already discounted days of it. */
  discounts: {
    payrollRunId: string;
    periodStart: string;
    periodEnd: string;
    days: number;
    lastDay: string;
  }[];
  /** Vacations: the approved run that paid them, in full (FR-VAC-04). */
  payment: {
    payrollRunId: string;
    periodStart: string;
    periodEnd: string;
    /** Days it paid; more than `days` once they end earlier. */
    days: number;
  } | null;
  /** Paid days not taken, by the approved run that took them back (FR-CIC-11). */
  returns: {
    payrollRunId: string;
    periodStart: string;
    periodEnd: string;
    days: number;
  }[];
  /** Paid days not taken that the next payroll will take back. */
  daysToReturn: number;
}

/** Vacation days of an employee today (FR-VAC-02). */
export interface VacationBalance {
  employeeId: string;
  firstName: string;
  lastName: string;
  position: string;
  hireDate: string;
  earned: number;
  taken: number;
  scheduled: number;
  pending: number;
  /** Pending − scheduled. */
  available: number;
  nextPeriod: string;
  opening: { date: string; days: number } | null;
  needsOpening: boolean;
  level: 'normal' | 'cerca' | 'maximo';
}

export interface VacationBalancesMeta {
  date: string;
  alertDays: number;
  maxDays: number;
}

export interface VacationCalendarItem {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  position: string;
  startDate: string;
  endDate: string;
  status: 'registrada' | 'aprobada';
}

export interface AbsenceListMeta {
  page: number;
  pageSize: number;
  total: number;
  counts: Record<AbsenceStatus | 'todas', number>;
}

/** A type of the `absenceTypes` legal table (FR-AUS-05). */
export interface AbsenceType {
  code: string;
  label: string;
  employerDays: number | null;
  employerDaysByCertificate: boolean;
  requiresCertificate: boolean;
  entitledDays: number | null;
}

export interface AbsenceStaff {
  id: string;
  firstName: string;
  lastName: string;
  position: string;
  hireDate: string;
}

export interface AbsenceInput {
  employeeId?: string;
  type: string;
  startDate: string;
  endDate: string;
  employerDays?: number;
  certificate?: string;
  notes: string;
}

export interface SalaryChangeResult {
  entry: SalaryHistoryEntry;
  reopenedRunIds: string[];
}

export interface EmployeeListMeta {
  page: number;
  pageSize: number;
  total: number;
  counts: Record<EmployeeStatusFilter, number>;
  departments: string[];
}

export const ROLE_LABELS: Record<Role, string> = {
  admin_org: 'Administrador',
  rrhh: 'RR. HH. / Planilla',
  consulta: 'Consulta',
};

export interface Member {
  userId: string;
  name: string;
  email: string;
  role: Role;
  companyIds: string[] | null;
  twoFactorEnabled: boolean;
  since: string;
}

export type InvitationStatus =
  'pendiente' | 'aceptada' | 'vencida' | 'revocada';

export interface Invitation {
  id: string;
  email: string;
  role: Role;
  companyIds: string[] | null;
  status: InvitationStatus;
  expiresAt: string;
  createdAt: string;
  invitedBy: string;
  /** Only present right after creating or resending it. */
  url?: string;
  /** Whether Resend delivered the invitation email (only after creating or resending). */
  emailSent?: boolean;
}

export interface InvitationPreview {
  organizationName: string;
  email: string;
  role: Role;
  invitedBy: string;
  status: InvitationStatus;
}

export interface ImportIssue {
  row: number;
  name: string;
  field: string;
  message: string;
}

export interface ImportPreview {
  totalRows: number;
  validRows: number;
  errors: ImportIssue[];
  warnings: ImportIssue[];
  totalMonthlySalary: string;
  imported?: number;
}

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  admin_org:
    'Todo, incluidos usuarios y la aprobación de planillas. Requiere verificación en dos pasos.',
  rrhh: 'Colaboradores, vacaciones y ausencias; prepara planillas y liquidaciones.',
  consulta: 'Ve y descarga reportes y comprobantes. No hace cambios.',
};

export type PayrollStatus =
  'borrador' | 'calculada' | 'en_revision' | 'aprobada' | 'pagada';

export interface PayrollRunTotals {
  gross: string;
  deductions: string;
  net: string;
  employerCost: string;
}

/** One payroll run in the list (FRD-05). Timestamps are ISO strings. */
export interface PayrollRunSummary {
  id: string;
  companyId: string;
  kind: 'regular' | 'decimo';
  frequency: 'quincenal' | 'mensual';
  periodStart: string;
  periodEnd: string;
  payDate: string;
  /** Last day whose overtime enters the run (FR-CIC-14). */
  cutoffDate: string;
  status: PayrollStatus;
  employeeCount: number;
  totals: PayrollRunTotals;
  tableVersions: Record<string, string> | null;
  createdBy: string | null;
  calculatedBy: string | null;
  calculatedAt: string | null;
  submittedBy: string | null;
  submittedAt: string | null;
  returnedBy: string | null;
  returnedAt: string | null;
  returnComment: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  paidAt: string | null;
  createdAt: string;
}

export interface PayrollRunListMeta {
  page: number;
  pageSize: number;
  total: number;
}

/** A line of the engine's payslip: base, rate, formula and table version. */
export interface PayLine {
  code: string;
  label: string;
  kind: 'earning' | 'deduction' | 'employer';
  amount: string;
  base?: string;
  rate?: string;
  formula: string;
  tableVersion?: string;
}

export interface RunAlert {
  code:
    | 'NET_NEGATIVE'
    | 'BELOW_MINIMUM_WAGE'
    | 'ZERO_GROSS'
    | 'RECURRING_DEDUCTION_CAPPED'
    | 'DEDUCTION_LIMIT_CAPPED'
    | 'ABSENCE_CARRIED_OVER'
    | 'VACATION_PAID_OUTSIDE'
    | 'NO_BANK_ACCOUNT'
    | 'OVERTIME_DAILY_LIMIT'
    | 'OVERTIME_WEEKLY_LIMIT';
  message: string;
}

export interface PayrollRunLine {
  employeeId: string;
  firstName: string;
  lastName: string;
  position: string;
  gross: string;
  deductions: string;
  net: string;
  employerCost: string;
  previousNet: string | null;
  netDifference: string | null;
  alerts: RunAlert[];
  result: { lines: PayLine[]; tableVersions: Record<string, string> };
}

export interface PayrollRunDetail extends PayrollRunSummary {
  previousRun: { id: string; periodStart: string; periodEnd: string } | null;
  alertCount: number;
  lines: PayrollRunLine[];
  /** Member id → name, for «calculada por …». */
  people: Record<string, string>;
  /** Overtime, bonuses and manual deductions of the run (FR-NOV-01). */
  novelties: PayrollNovelty[];
  /** Days whose overtime enters this run: after the previous cut-off, up to this one. */
  noveltyWindow: { from: string; to: string };
  /** Employees in the period: the ones a novedad can be recorded for. */
  staff: {
    id: string;
    firstName: string;
    lastName: string;
    position: string;
  }[];
  /** Approved runs an adjustment recorded here can correct, newest first. */
  adjustableRuns: AdjustableRun[];
  /** What later runs corrected of this one (FR-CIC-11). */
  adjustments: RunAdjustment[];
}

export interface AdjustableRun {
  id: string;
  periodStart: string;
  periodEnd: string;
}

/** A correction of an approved run, made by a later one. */
export interface RunAdjustment {
  payrollRunId: string;
  periodStart: string;
  periodEnd: string;
  status: PayrollStatus;
  employeeId: string;
  firstName: string;
  lastName: string;
  kind: AdjustmentKind | 'vacaciones_no_tomadas';
  /** Always positive; the kind says which way. */
  amount: string;
  description: string | null;
}

/** Corrections of an approved run: of its salary, or of a deduction. */
export type AdjustmentKind =
  | 'ajuste_salario_faltante'
  | 'ajuste_salario_de_mas'
  | 'ajuste_descuento_de_mas'
  | 'ajuste_descuento_faltante';
export type NoveltyKind =
  | 'horas_extra'
  | 'bonificacion'
  | 'bonificacion_exenta'
  | 'descuento'
  | AdjustmentKind;
export type OvertimeKind = 'diurna' | 'nocturna' | 'mixta_nocturna';

export interface PayrollNovelty {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  kind: NoveltyKind;
  /** Day of the overtime (#26); null for bonuses and deductions. */
  workDate: string | null;
  overtimeKind: OvertimeKind | null;
  /** Two decimals, e.g. `8.00`; only for horas_extra. */
  hours: string | null;
  /** For every kind but horas_extra; always positive. */
  amount: string | null;
  description: string;
  createdBy: string;
  createdAt: string;
  /** Overtime above the legal daily or weekly limit; it is still paid. */
  warning: string | null;
  /** The approved run an adjustment corrects. */
  adjusts: AdjustableRun | null;
}

/** Body of POST/PUT …/novelties. */
export interface NoveltyInput {
  employeeId: string;
  kind: NoveltyKind;
  workDate?: string;
  overtimeKind?: OvertimeKind;
  hours?: string;
  amount?: string;
  adjustsRunId?: string;
  description: string;
}

/** Response of a change to a novedad: whether the run went back to draft. */
export interface NoveltyChangeResult {
  id: string;
  reopened: boolean;
  runStatus: PayrollStatus;
}

/** The décimo accrued in a partida, per employee and month (FR-DTM-03). */
export interface DecimoProvision {
  year: number;
  partida: 1 | 2 | 3;
  start: string;
  end: string;
  payDate: string;
  /** `AAAA-MM`, oldest first. */
  months: string[];
  employees: {
    employeeId: string;
    firstName: string;
    lastName: string;
    position: string;
    byMonth: Record<string, string>;
    earnings: string;
    provision: string;
  }[];
  totals: {
    byMonth: Record<string, string>;
    earnings: string;
    provision: string;
  };
  /** Regular runs of the window not approved yet: not counted. */
  openRuns: string[];
  decimoRun: { id: string; status: PayrollStatus } | null;
}
