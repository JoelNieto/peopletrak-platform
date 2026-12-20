/**
 * Permissions are defined per action so custom roles can be added later
 * without migrating data (PRD: "Usuarios, roles y permisos").
 */
export const PERMISSIONS = [
  'empresas.ver',
  'empresas.gestionar',
  'colaboradores.ver',
  'colaboradores.gestionar',
  'salarios.ver',
  'datos_sensibles.ver',
  'usuarios.gestionar',
  /** Organization name and settings: administrators only. */
  'organizacion.gestionar',
  'planilla.preparar',
  'planilla.aprobar',
  'reportes.ver',
] as const;

export type Permission = (typeof PERMISSIONS)[number];
export type Role = 'admin_org' | 'rrhh' | 'consulta';

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  admin_org: PERMISSIONS,
  rrhh: [
    'empresas.ver',
    'colaboradores.ver',
    'colaboradores.gestionar',
    'salarios.ver',
    'datos_sensibles.ver',
    'planilla.preparar',
    'reportes.ver',
  ],
  consulta: [
    'empresas.ver',
    'colaboradores.ver',
    'salarios.ver',
    'reportes.ver',
  ],
};

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

/** Roles that must have two-factor authentication enabled (PRD: MFA obligatorio). */
export const MFA_REQUIRED_ROLES: readonly Role[] = ['admin_org'];
