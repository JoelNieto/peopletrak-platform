import { can, MFA_REQUIRED_ROLES } from './permissions';

describe('role permissions', () => {
  it('separates calculating from approving', () => {
    expect(can('rrhh', 'planilla.preparar')).toBe(true);
    expect(can('rrhh', 'planilla.aprobar')).toBe(false);
    expect(can('admin_org', 'planilla.aprobar')).toBe(true);
  });

  it('keeps Consulta read-only and away from sensitive data', () => {
    expect(can('consulta', 'colaboradores.ver')).toBe(true);
    expect(can('consulta', 'colaboradores.gestionar')).toBe(false);
    expect(can('consulta', 'datos_sensibles.ver')).toBe(false);
  });

  it('leaves companies and the organization to administrators', () => {
    for (const permission of [
      'empresas.gestionar',
      'organizacion.gestionar',
    ] as const) {
      expect(can('admin_org', permission)).toBe(true);
      expect(can('rrhh', permission)).toBe(false);
      expect(can('consulta', permission)).toBe(false);
    }
  });

  it('requires MFA for administrators', () => {
    expect(MFA_REQUIRED_ROLES).toContain('admin_org');
  });
});
