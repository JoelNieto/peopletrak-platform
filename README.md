# Peopletrak

Planilla y RR. HH. para pequeñas empresas panameñas (5–50 colaboradores):
CSS, Seguro Educativo, ISR, décimo tercer mes, vacaciones y liquidaciones,
con comprobantes, archivo ACH y reporte SIPE.

- Producto: [PRD del MVP](docs/prd-mvp.md)
- Diseño: [sistema de diseño](docs/design/design-system.md), [tokens](docs/design/tokens.json) y [pantallas clave](docs/design/key-pages/)
- Pendientes de validar: [preguntas abiertas de implementación](docs/open-questions.md)

## Estructura

Monorepo Nx con pnpm.

| Proyecto         | Ruta                      | Qué es                                                                                                                                                                                                     |
| ---------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `web`            | `apps/web`                | Angular 22 (standalone, zoneless). Shell con SideNav y las secciones del MVP, sobre el sistema de diseño Peopletrak (`pt-*`).                                                                              |
| `api`            | `apps/api`                | NestJS 12. REST bajo `/api/v1` con envelope `{ data, meta? }`. Por ahora: `health` y vistas previas de cálculo (`POST /payroll/preview/regular`, `/payroll/preview/decimo`).                               |
| `payroll-engine` | `packages/payroll-engine` | Motor de cálculo puro, sin dependencias: aritmética decimal exacta (bigint), tablas legales versionadas, planilla regular, décimo y horas extra. Cada línea guarda base, tasa, fórmula y versión de tabla. |
| `db`             | `packages/db`             | Esquema Drizzle para PostgreSQL, migraciones, Row-Level Security por `organization_id`, planillas inmutables al aprobarse y bitácora de auditoría de solo inserción.                                       |

## Desarrollo

Requisitos: Node 22+, pnpm 10, PostgreSQL 16.

```bash
pnpm install
```

```bash
pnpm start
```

Levanta `web` en http://localhost:4200 y `api` en http://localhost:3000 (el dev server redirige `/api`).

```bash
pnpm test
```

```bash
pnpm lint
```

```bash
pnpm build
```

### Base de datos

Las migraciones crean los roles `peopletrak_app` (sin `BYPASSRLS`) y
`peopletrak_support`. La API debe conectarse con un usuario miembro de
`peopletrak_app` y abrir cada transacción con `withTenant(db, organizationId, …)`.

```bash
DATABASE_URL=postgres://postgres:postgres@localhost:5432/peopletrak pnpm db:migrate
```

Las pruebas de aislamiento entre tenants corren contra una base desechable
(la prueba borra y recrea su esquema):

```bash
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/peopletrak_test pnpm nx test db
```

### Sistema de diseño

`apps/web/src/styles/tokens.css` se genera desde `docs/design/tokens.json`;
los componentes `pt-*` están en `apps/web/src/styles/components.css`.

```bash
pnpm tokens
```

## Principios que el código respeta

- **Cada línea, en orden.** El motor devuelve cada concepto con base, tasa, fórmula legible y versión de la tabla legal.
- **La ley vive en datos.** Tasas, tramos y fechas están en `legal_table_versions` con `valid_from` / `valid_to`; el motor elige la versión por la fecha del período.
- **Exactitud al centavo.** Sin punto flotante; un único redondeo por concepto. La suite legal (`legal-cases.spec.ts`) corre en cada cambio del motor o de las tablas.
- **Nada se borra.** Una planilla aprobada o pagada es inmutable a nivel de base de datos; las correcciones van como ajuste en la siguiente.
