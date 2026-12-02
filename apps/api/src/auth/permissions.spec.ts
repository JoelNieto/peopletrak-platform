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

  it('requires MFA for administrators', () => {
    expect(MFA_REQUIRED_ROLES).toContain('admin_org');
  });
});
