import { inject } from '@angular/core';
import type { Route } from '@angular/router';
import { firstSettingsPath } from './configuracion/settings-nav';
import {
  appGuard,
  companyGuard,
  guestGuard,
  permissionGuard,
  signedInGuard,
} from './core/guards';
import { SessionStore } from './core/session.store';
import { Shell } from './layout/shell';

const section = (
  path: string,
  data: {
    title: string;
    subtitle: string;
    icon: string;
    emptyTitle: string;
    emptyText: string;
  },
): Route => ({
  path,
  title: `${data.title} · Peopletrak`,
  loadComponent: () => import('./pages/placeholder').then((m) => m.Placeholder),
  data,
});

export const appRoutes: Route[] = [
  {
    path: 'ingresar',
    title: 'Inicia sesión · Peopletrak',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./auth/sign-in.page').then((m) => m.SignInPage),
  },
  {
    path: 'registro',
    title: 'Crea tu cuenta · Peopletrak',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./auth/sign-up.page').then((m) => m.SignUpPage),
  },
  {
    path: 'registro/organizacion',
    title: 'Crea tu organización · Peopletrak',
    canActivate: [signedInGuard],
    loadComponent: () =>
      import('./auth/organization.page').then((m) => m.OrganizationPage),
  },
  {
    path: 'seguridad/doble-factor',
    title: 'Verificación en dos pasos · Peopletrak',
    canActivate: [signedInGuard],
    loadComponent: () =>
      import('./auth/mfa-setup.page').then((m) => m.MfaSetupPage),
  },
  {
    path: 'invitacion/:token',
    title: 'Invitación · Peopletrak',
    loadComponent: () =>
      import('./invitacion/invitacion.page').then((m) => m.InvitacionPage),
  },
  {
    path: '',
    component: Shell,
    canActivate: [appGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'inicio' },
      {
        path: 'inicio',
        title: 'Inicio · Peopletrak',
        loadComponent: () => import('./pages/home').then((m) => m.Home),
      },
      {
        path: 'empresa/nueva',
        title: 'Configura tu empresa · Peopletrak',
        canActivate: [permissionGuard('empresas.gestionar')],
        loadComponent: () =>
          import('./empresa/nueva-empresa.page').then(
            (m) => m.NuevaEmpresaPage,
          ),
      },
      {
        path: 'colaboradores',
        title: 'Colaboradores · Peopletrak',
        canActivate: [companyGuard],
        loadComponent: () =>
          import('./colaboradores/colaboradores.page').then(
            (m) => m.ColaboradoresPage,
          ),
      },
      {
        path: 'colaboradores/importar',
        title: 'Importar colaboradores · Peopletrak',
        canActivate: [companyGuard],
        loadComponent: () =>
          import('./colaboradores/importar.page').then((m) => m.ImportarPage),
      },
      {
        path: 'colaboradores/nuevo',
        title: 'Agregar colaborador · Peopletrak',
        canActivate: [companyGuard],
        loadComponent: () =>
          import('./colaboradores/nuevo-colaborador.page').then(
            (m) => m.NuevoColaboradorPage,
          ),
      },
      {
        path: 'colaboradores/:id',
        title: 'Expediente · Peopletrak',
        canActivate: [companyGuard],
        loadComponent: () =>
          import('./colaboradores/expediente.page').then(
            (m) => m.ExpedientePage,
          ),
      },
      {
        path: 'colaboradores/:id/editar',
        title: 'Editar colaborador · Peopletrak',
        canActivate: [companyGuard, permissionGuard('colaboradores.gestionar')],
        loadComponent: () =>
          import('./colaboradores/nuevo-colaborador.page').then(
            (m) => m.NuevoColaboradorPage,
          ),
      },
      {
        path: 'colaboradores/:id/salario',
        title: 'Cambiar salario · Peopletrak',
        canActivate: [companyGuard, permissionGuard('colaboradores.gestionar')],
        loadComponent: () =>
          import('./colaboradores/cambiar-salario.page').then(
            (m) => m.CambiarSalarioPage,
          ),
      },
      {
        path: 'planillas',
        title: 'Planillas · Peopletrak',
        canActivate: [companyGuard, permissionGuard('reportes.ver')],
        loadComponent: () =>
          import('./planillas/planillas.page').then((m) => m.PlanillasPage),
      },
      {
        path: 'planillas/nueva',
        title: 'Nueva planilla · Peopletrak',
        canActivate: [companyGuard, permissionGuard('planilla.preparar')],
        loadComponent: () =>
          import('./planillas/nueva-planilla.page').then(
            (m) => m.NuevaPlanillaPage,
          ),
      },
      {
        path: 'planillas/decimo',
        title: 'Décimo tercer mes · Peopletrak',
        canActivate: [companyGuard, permissionGuard('reportes.ver')],
        loadComponent: () =>
          import('./planillas/decimo.page').then((m) => m.DecimoPage),
      },
      {
        path: 'planillas/decimo/nueva',
        title: 'Planilla de décimo · Peopletrak',
        canActivate: [companyGuard, permissionGuard('planilla.preparar')],
        loadComponent: () =>
          import('./planillas/nuevo-decimo.page').then(
            (m) => m.NuevoDecimoPage,
          ),
      },
      {
        path: 'planillas/:id',
        title: 'Planilla · Peopletrak',
        canActivate: [companyGuard, permissionGuard('reportes.ver')],
        loadComponent: () =>
          import('./planillas/planilla.page').then((m) => m.PlanillaPage),
      },
      section('vacaciones', {
        title: 'Vacaciones y ausencias',
        subtitle: 'Saldos, calendario e incapacidades.',
        icon: 'calendar',
        emptyTitle: 'Sin vacaciones ni ausencias registradas',
        emptyText:
          'Aquí verás los saldos de cada colaborador y quién está fuera.',
      }),
      section('liquidaciones', {
        title: 'Liquidaciones',
        subtitle: 'Renuncia, despido y mutuo acuerdo.',
        icon: 'scale',
        emptyTitle: 'Sin liquidaciones',
        emptyText:
          'Inicia una liquidación desde el expediente del colaborador.',
      }),
      section('reportes', {
        title: 'Reportes',
        subtitle: 'Comprobantes, ACH, SIPE y costo patronal.',
        icon: 'file',
        emptyTitle: 'Aún no hay reportes',
        emptyText: 'Los reportes se generan a partir de planillas aprobadas.',
      }),
      {
        path: 'configuracion',
        pathMatch: 'full',
        // The first section the member can open.
        redirectTo: () => {
          const session = inject(SessionStore);
          return firstSettingsPath((p) => session.can(p)) ?? '/inicio';
        },
      },
      {
        path: 'configuracion/empresas',
        title: 'Empresas · Peopletrak',
        canActivate: [permissionGuard('empresas.gestionar')],
        loadComponent: () =>
          import('./configuracion/empresas.page').then((m) => m.EmpresasPage),
      },
      {
        path: 'configuracion/empresas/:id',
        title: 'Empresa · Peopletrak',
        canActivate: [permissionGuard('empresas.gestionar')],
        loadComponent: () =>
          import('./configuracion/empresa.page').then((m) => m.EmpresaPage),
      },
      {
        path: 'configuracion/organizacion',
        title: 'Organización · Peopletrak',
        canActivate: [permissionGuard('organizacion.gestionar')],
        loadComponent: () =>
          import('./configuracion/organizacion.page').then(
            (m) => m.OrganizacionPage,
          ),
      },
      {
        path: 'configuracion/usuarios',
        title: 'Usuarios y permisos · Peopletrak',
        canActivate: [permissionGuard('usuarios.gestionar')],
        loadComponent: () =>
          import('./usuarios/usuarios.page').then((m) => m.UsuariosPage),
      },
      { path: '**', redirectTo: 'inicio' },
    ],
  },
];
