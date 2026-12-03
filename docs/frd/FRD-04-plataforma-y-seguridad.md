# FRD-04 · Plataforma: multi-tenant, seguridad, auditoría, API, correo y diseño

## 1. Propósito

Peopletrak guarda salarios, cédulas y cuentas bancarias de varias empresas en una sola instancia. El aislamiento entre organizaciones, la protección de datos sensibles y la trazabilidad son requisitos de lanzamiento (PRD: «Requisitos no funcionales»).

## 2. Requisitos

| ID        | Requisito                                                                                                                                                                                                                                                 | Estado | Verificación                                                       |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------ |
| FR-PLT-01 | Cada fila de datos de una organización lleva `organization_id` y está protegida por Row-Level Security (`FORCE`), además del filtro de la capa de servicio.                                                                                               | ✅     | `packages/db/src/lib/tenant-isolation.spec.ts`                     |
| FR-PLT-02 | Sin organización activa en la transacción, las tablas de datos devuelven cero filas; la configuración del tenant no se filtra entre peticiones que comparten conexión.                                                                                    | ✅     | `tenant-isolation.spec.ts`                                         |
| FR-PLT-03 | No se puede leer, escribir, actualizar ni borrar datos de otra organización, ni siquiera por id.                                                                                                                                                          | ✅     | `tenant-isolation.spec.ts`, `api.e2e.spec.ts`                      |
| FR-PLT-04 | La API se conecta con un rol sin `BYPASSRLS`; las migraciones las aplica un dueño que **no** es superusuario, igual que en producción, y así corren las pruebas.                                                                                          | ✅     | `packages/db/src/lib/test-database.ts`                             |
| FR-PLT-05 | Las funciones privilegiadas de base de datos son mínimas y de comportamiento fijo: crear la primera organización, vista previa y aceptación de invitaciones.                                                                                              | ✅     | migraciones `0003`, `0006`                                         |
| FR-PLT-06 | Cédula y cuenta bancaria cifradas a nivel de campo (AES-256-GCM, claves derivadas con HKDF de `PEOPLETRAK_DATA_KEY`), con hash con clave para unicidad y últimos 4 para mostrar.                                                                          | ✅     | `apps/api/src/common/field-crypto.spec.ts`                         |
| FR-PLT-07 | Bitácora de auditoría de solo inserción (actualizar o borrar falla), consultable por organización; registra quién, qué, cuándo, antes y después. Escritura no bloqueante.                                                                                 | ✅     | `tenant-isolation.spec.ts`, `apps/api/src/common/audit.service.ts` |
| FR-PLT-08 | Eventos auditados: crear organización, empresa y colaborador; importar colaboradores; crear, reenviar, cancelar y aceptar invitaciones; cambiar rol y quitar acceso.                                                                                      | ✅     | controladores de la API                                            |
| FR-PLT-09 | Planillas aprobadas o pagadas inmutables en la base de datos; transiciones de estado válidas impuestas por trigger; solo aprobada → pagada.                                                                                                               | ✅     | `tenant-isolation.spec.ts`                                         |
| FR-PLT-10 | API REST bajo `/api/v1` con envelope `{ data }` y `{ data, meta }` en listados paginados; errores `{ code, message, fields? }` en español.                                                                                                                | ✅     | `api.e2e.spec.ts`                                                  |
| FR-PLT-11 | Correo transaccional por Resend (REST): remitente en dominio verificado, clave de idempotencia, etiquetas, tiempo límite de 10 s; si falla, la acción continúa y la web ofrece el enlace. Sin `RESEND_API_KEY` el correo queda desactivado.               | ✅     | `apps/api/src/email/email.spec.ts`                                 |
| FR-PLT-12 | Plantillas de correo de marca en HTML y texto, con todos los valores escapados.                                                                                                                                                                           | ✅     | `email.spec.ts`                                                    |
| FR-PLT-13 | Configuración validada al arrancar; en desarrollo se carga `apps/api/.env`.                                                                                                                                                                               | ✅     | `apps/api/src/config.spec.ts`                                      |
| FR-PLT-14 | Interfaz con el sistema de diseño Peopletrak: tokens generados desde `docs/design/tokens.json` (claro y oscuro), componentes `pt-*`, montos en mono tabular, formato `B/. 1,234.56` y fechas `12 mar 2021`. CI falla si los tokens están desactualizados. | ✅     | `tools/build-tokens.mjs`                                           |
| FR-PLT-15 | Accesibilidad: navegación por teclado (pestañas con flechas, enlace «Saltar al contenido», foco visible), etiquetas en todos los campos, errores asociados con `aria-describedby`, menú lateral como cajón en móvil.                                      | ✅     | recorrido en navegador                                             |
| FR-PLT-16 | Integración continua: formato, tokens, consistencia de los FRD, lint, pruebas (con PostgreSQL) y build en cada push.                                                                                                                                      | ✅     | `.github/workflows/ci.yml` (incluye `check-frd.mjs`)               |
| FR-PLT-17 | Rol Soporte con acceso auditado entre organizaciones; MFA obligatorio para Soporte.                                                                                                                                                                       | ⏳     | [#13](../open-questions.md)                                        |
| FR-PLT-18 | Respaldos, disponibilidad 99.5% y métricas de rendimiento del PRD.                                                                                                                                                                                        | ⏳     | PRD                                                                |
| FR-PLT-19 | Contrato OpenAPI (Swagger) de la API.                                                                                                                                                                                                                     | ⏳     | PRD «Requisitos no funcionales»                                    |
| FR-PLT-20 | Conservar planillas, comprobantes y liquidaciones al menos el plazo que exige la ley laboral y fiscal (plazo por confirmar).                                                                                                                              | ⏳     | PRD «Requisitos no funcionales»                                    |

## 3. Configuración del API

| Variable              | Obligatoria | Uso                                                                 |
| --------------------- | ----------- | ------------------------------------------------------------------- |
| `DATABASE_URL`        | Sí          | Usuario miembro de `peopletrak_app`                                 |
| `BETTER_AUTH_SECRET`  | Sí          | ≥ 32 caracteres                                                     |
| `BETTER_AUTH_URL`     | Sí          | Origen público                                                      |
| `WEB_ORIGINS`         | No          | Orígenes permitidos; el primero se usa en los enlaces de invitación |
| `PEOPLETRAK_DATA_KEY` | Sí          | 32 bytes en base64 para el cifrado de campos                        |
| `RESEND_API_KEY`      | No          | Activa el correo                                                    |
| `EMAIL_FROM`          | Con Resend  | Remitente en un dominio verificado en Resend                        |
| `EMAIL_REPLY_TO`      | No          | Respuestas                                                          |
| `AUTH_RATE_LIMIT`     | No          | `true` por defecto; solo las pruebas lo apagan                      |

## 4. Pendientes de plataforma

- Verificar un dominio propio de Peopletrak en Resend ([#16](../open-questions.md)).
- Límite de intentos en memoria: con más de una instancia debe pasar a la base o a Redis ([#12](../open-questions.md)).
