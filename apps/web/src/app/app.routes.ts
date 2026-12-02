import type { Route } from '@angular/router';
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
    path: '',
    component: Shell,
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'inicio' },
      {
        path: 'inicio',
        title: 'Inicio · Peopletrak',
        loadComponent: () => import('./pages/home').then((m) => m.Home),
      },
      section('colaboradores', {
        title: 'Colaboradores',
        subtitle: 'Alta, expediente e historial de salario.',
        icon: 'users',
        emptyTitle: 'Aún no hay colaboradores',
        emptyText:
          'Agrégalos uno a uno o impórtalos desde Excel con validación por fila.',
      }),
      section('planillas', {
        title: 'Planillas',
        subtitle: 'Quincenal, mensual y décimo tercer mes.',
        icon: 'payroll',
        emptyTitle: 'Aún no hay planillas',
        emptyText:
          'Cuando tengas colaboradores, crea el borrador de la quincena y Peopletrak la calcula.',
      }),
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
      section('configuracion', {
        title: 'Configuración',
        subtitle: 'Empresa, usuarios y permisos.',
        icon: 'settings',
        emptyTitle: 'Configura tu empresa',
        emptyText:
          'El asistente de configuración llega en la siguiente iteración.',
      }),
      { path: '**', redirectTo: 'inicio' },
    ],
  },
];
