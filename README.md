# Peopletrak

Planilla y RR. HH. para pequeñas empresas panameñas (5–50 colaboradores):
CSS, Seguro Educativo, ISR, décimo tercer mes, vacaciones y liquidaciones,
con comprobantes, archivo ACH y reporte SIPE.

- Producto: [PRD del MVP](docs/prd-mvp.md)
- Diseño: [sistema de diseño](docs/design/design-system.md), [tokens](docs/design/tokens.json) y [pantallas clave](docs/design/key-pages/)
- Requisitos funcionales de lo construido: [FRD por módulo](docs/frd/README.md)
- Pendientes de validar: [preguntas abiertas de implementación](docs/open-questions.md)

## Estructura

Monorepo Nx con pnpm.

| Proyecto         | Ruta                      | Qué es                                                                                                                                                                                                     |
| ---------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `web`            | `apps/web`                | Angular 22 (standalone, zoneless). Shell con SideNav y las secciones del MVP, sobre el sistema de diseño Peopletrak (`pt-*`).                                                                              |
| `api`            | `apps/api`                | NestJS 12. REST bajo `/api/v1` con envelope `{ data, meta? }`; Better Auth bajo `/api/auth`. Sesión, organización, empresas, colaboradores y vistas previas de cálculo.                                    |
| `payroll-engine` | `packages/payroll-engine` | Motor de cálculo puro, sin dependencias: aritmética decimal exacta (bigint), tablas legales versionadas, planilla regular, décimo y horas extra. Cada línea guarda base, tasa, fórmula y versión de tabla. |
| `db`             | `packages/db`             | Esquema Drizzle para PostgreSQL, migraciones, Row-Level Security por `organization_id`, planillas inmutables al aprobarse y bitácora de auditoría de solo inserción.                                       |

## Desarrollo

Requisitos: Node 22+, pnpm 10, PostgreSQL 16.

```bash
pnpm install
```

Crea la base y el usuario de la API (una sola vez; ver [Base de datos](#base-de-datos)), copia `apps/api/.env.example` a `apps/api/.env` y completa los secretos:

```bash
openssl rand -base64 32
```

```bash
pnpm start
```

Levanta `web` en http://localhost:4200 y `api` en http://localhost:3000 (el dev server redirige `/api`). Entra a http://localhost:4200/registro para crear la primera cuenta.

```bash
pnpm test
pnpm test:coverage   # igual que CI: con cobertura y mínimos por proyecto
```

`pnpm test:coverage` falla si la cobertura de un proyecto baja de los mínimos
definidos en `thresholds` de su configuración de Vitest. Los mínimos solo suben:
cuando la cobertura mejore, súbelos en la misma PR. Para medir la cobertura
completa necesitas `TEST_DATABASE_URL` (ver abajo). El reporte HTML queda en `coverage/`.

```bash
pnpm lint
```

```bash
pnpm build
```

### Autenticación y permisos

- **Better Auth** con correo y contraseña. La sesión viaja como `Authorization: Bearer` (plugin `bearer`); vive en la base, vence a las 12 h y se revoca al cerrar sesión.
- **Verificación en dos pasos (TOTP)** obligatoria para el rol Administrador: la API responde `403 MFA_REQUIRED` hasta que la active, y la web lo lleva a `/seguridad/doble-factor`.
- **RBAC por acción** (`colaboradores.ver`, `planilla.aprobar`…) en `apps/api/src/auth/permissions.ts`, verificado en cada endpoint por un guard global. La organización activa viaja en `X-Organization-Id`.
- **Datos sensibles**: cédula y cuenta bancaria cifradas con AES-256-GCM (`PEOPLETRAK_DATA_KEY`), con hash con clave para detectar duplicados y solo los últimos 4 dígitos en listados.

### Invitaciones e importación

- **Invitaciones**: en _Usuarios y permisos_ un administrador invita por correo con un rol y, para RR. HH. o Consulta, las empresas que puede ver. La invitación se envía por **Resend** (`RESEND_API_KEY` y `EMAIL_FROM` en un dominio verificado); la web también muestra el enlace de un solo uso (vence en 7 días) por si el correo no llega, y «Reenviar» emite uno nuevo. Quien lo abre crea su cuenta con ese correo y entra directo. Siempre queda al menos un administrador.
- **Importar desde Excel**: en _Colaboradores › Importar Excel_ se descarga la plantilla (.xlsx con listas para banco y tipo de cuenta), se sube el archivo (.xlsx o CSV) y Peopletrak valida cada fila con las mismas reglas que el alta individual, antes de guardar nada. Se importan las filas válidas en una sola transacción; volver a subir el archivo no duplica a nadie.

### Correo en desarrollo

Sin `RESEND_API_KEY`, la API entrega los correos a **Mailpit** si `MAILPIT_URL`
está definido (nunca en producción). Se lee en http://localhost:8026:

```bash
docker compose up -d   # Mailpit en http://localhost:8026 (SMTP en 1026)
# apps/api/.env: MAILPIT_URL=http://localhost:8026
```

### Archivos en desarrollo

Los archivos (por ahora, el logo de cada empresa) van a un bucket compatible con
S3: **Cloudflare R2** en producción y **SeaweedFS** en desarrollo, que levanta
`docker compose` junto con el bucket `peopletrak-files`. Copia las variables
`S3_*` de `apps/api/.env.example`; sin `S3_BUCKET`, la subida queda apagada.

```bash
docker compose up -d   # SeaweedFS (S3) en http://localhost:8334
```

### Base de datos

Las migraciones crean los roles `peopletrak_app` (sin `BYPASSRLS`) y
`peopletrak_support`. La API debe conectarse con un usuario miembro de
`peopletrak_app` y abrir cada transacción con `withTenant(db, organizationId, …)`.

```bash
pnpm db:migrate   # usa DATABASE_URL de apps/api/.env
DATABASE_URL=postgres://postgres:postgres@localhost:5432/peopletrak pnpm db:migrate   # otra base
```

Usuario con el que se conecta la API (miembro de `peopletrak_app`, sin `BYPASSRLS`):

```bash
psql postgres://postgres:postgres@localhost:5432/peopletrak -c "CREATE ROLE peopletrak_api LOGIN PASSWORD 'peopletrak_api'; GRANT peopletrak_app TO peopletrak_api;"
```

Las pruebas de aislamiento (`packages/db`) y las e2e de la API (`apps/api`,
sobre `<base>_api`) corren contra bases desechables: borran y recrean su esquema.

```bash
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/peopletrak_test pnpm test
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
