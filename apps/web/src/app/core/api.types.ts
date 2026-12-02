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
