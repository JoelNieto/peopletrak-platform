# FRD-02 · Empresas, colaboradores e importación desde Excel

## 1. Propósito

Que una organización registre sus empresas y a su equipo con datos válidos y protegidos, uno por uno o en lote desde Excel, para poder calcular la primera planilla el mismo día (PRD: «Configuración mínima»).

## 2. Alcance

**Incluye:** alta y listado de empresas; alta individual de colaboradores; listado con pestañas, búsqueda, filtro y paginación; importación desde Excel o CSV con validación por fila; plantilla descargable.

**No incluye todavía:** expediente del colaborador, edición, historial de cambios de salario en pantalla, baja por liquidación, traslados entre empresas, logo de la empresa, datos de planilla y banco de la empresa (paso 3 del onboarding), validación de salario mínimo ([#18](../open-questions.md)).

## 3. Permisos

| Acción                                                | Permiso                                           |
| ----------------------------------------------------- | ------------------------------------------------- |
| Ver empresas                                          | `empresas.ver`                                    |
| Crear empresa                                         | `empresas.gestionar`                              |
| Ver colaboradores                                     | `colaboradores.ver`                               |
| Ver el salario en listados                            | `salarios.ver` (si falta, la API devuelve `null`) |
| Agregar o importar colaboradores, descargar plantilla | `colaboradores.gestionar`                         |

El alcance por empresa de la membresía se aplica a todas las acciones: una empresa fuera del alcance responde como inexistente (`404 COMPANY_NOT_FOUND`).

## 4. Requisitos funcionales

### Empresas

| ID        | Requisito                                                                                                                                                                                                       | Estado | Verificación                                                                                                               |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------- |
| FR-EMP-01 | Crear empresa con razón social, RUC, DV, número patronal CSS, actividad económica, tasa de riesgos profesionales, frecuencia de pago (quincenal o mensual) y contacto (dirección, teléfono, correo de RR. HH.). | ✅     | `api.e2e.spec.ts`, recorrido en navegador                                                                                  |
| FR-EMP-02 | Validar cada campo con mensajes en español junto al campo (p. ej. «El DV tiene 1 o 2 dígitos.», «La tasa no puede pasar de 10%.»).                                                                              | ✅     | `api.e2e.spec.ts`                                                                                                          |
| FR-EMP-03 | No repetir un RUC dentro de la organización (`409 COMPANY_EXISTS`).                                                                                                                                             | ✅     | `api.e2e.spec.ts`                                                                                                          |
| FR-EMP-04 | Selector de empresa activa en la barra lateral, recordado por navegador.                                                                                                                                        | ✅     | `apps/web/src/app/layout/shell.ts`, `apps/web/src/app/layout/shell.spec.ts`, `apps/web/src/app/core/session.store.spec.ts` |
| FR-EMP-05 | Si no hay empresas, Inicio invita a «Configurar empresa» y las páginas de colaboradores llevan a `/empresa/nueva`.                                                                                              | ✅     | `apps/web/src/app/core/guards.spec.ts`                                                                                     |

### Colaboradores: alta y listado

| ID        | Requisito                                                                                                                                                                                                                                                                    | Estado | Verificación                                                                                                   |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------- |
| FR-COL-01 | Agregar colaborador: identidad (nombre, apellido, cédula o pasaporte, seguro social, fecha de nacimiento), contrato (fecha de ingreso, cargo, departamento, salario mensual, horas semanales 1–48, contrato indefinido) y pago (banco de la lista, tipo y número de cuenta). | ✅     | `api.e2e.spec.ts`, recorrido en navegador, `apps/web/src/app/colaboradores/nuevo-colaborador.page.spec.ts`     |
| FR-COL-02 | Validar la cédula panameña (provincia 1–13 con AV/PI opcional, o PE/E/N; tomo y asiento) y normalizarla (mayúsculas, sin ceros a la izquierda).                                                                                                                              | ✅     | `apps/api/src/employees/panama-id.spec.ts`                                                                     |
| FR-COL-03 | Una persona solo puede estar activa una vez por organización, aunque escriba la cédula distinto (`08-0812-1450` = `8-812-1450`) → `409 EMPLOYEE_EXISTS`.                                                                                                                     | ✅     | `api.e2e.spec.ts`                                                                                              |
| FR-COL-04 | Guardar el salario de ingreso como primera fila del historial de salarios, vigente desde la fecha de ingreso.                                                                                                                                                                | ✅     | `api.e2e.spec.ts`                                                                                              |
| FR-COL-05 | Sin cuenta bancaria el alta se permite; el colaborador aparece en «Datos incompletos».                                                                                                                                                                                       | ✅     | `api.e2e.spec.ts`                                                                                              |
| FR-COL-06 | Listado con pestañas Activos, Datos incompletos, Inactivos y Todos, cada una con su conteo.                                                                                                                                                                                  | ✅     | `api.e2e.spec.ts`, `apps/web/src/app/app.spec.ts`, `apps/web/src/app/colaboradores/colaboradores.page.spec.ts` |
| FR-COL-07 | Búsqueda por nombre, cargo o departamento; si el texto es una cédula válida, búsqueda exacta por documento.                                                                                                                                                                  | ✅     | `api.e2e.spec.ts`                                                                                              |
| FR-COL-08 | Filtro por departamento con los departamentos existentes.                                                                                                                                                                                                                    | ✅     | `api.e2e.spec.ts`                                                                                              |
| FR-COL-09 | Paginación en el backend (20 por página, máximo 100); el estado de pestaña, búsqueda, filtro y página vive en la URL.                                                                                                                                                        | ✅     | `api.e2e.spec.ts`, `app.spec.ts`, `apps/web/src/app/colaboradores/colaboradores.page.spec.ts`                  |
| FR-COL-10 | Columnas: colaborador (documento enmascarado, últimos 4), cargo y departamento, fecha de ingreso, salario mensual vigente hoy, estado (Activo, Sin cuenta bancaria, Inactivo).                                                                                               | ✅     | `api.e2e.spec.ts`, `app.spec.ts`                                                                               |
| FR-COL-11 | Estados de carga (esqueleto), vacío, sin resultados (con «Limpiar filtros») y error (con «Reintentar»).                                                                                                                                                                      | ✅     | recorrido en navegador, `apps/web/src/app/colaboradores/colaboradores.page.spec.ts`                            |
| FR-COL-12 | Expediente, edición, cambio de salario con vigencia, baja por liquidación (FRD-07).                                                                                                                                                                                          | ⏳     | PRD «Organizaciones, empresas y colaboradores»                                                                 |

### Importación desde Excel

| ID        | Requisito                                                                                                                                                                                                                        | Estado | Verificación                                                                   |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------ |
| FR-IMP-01 | Descargar una plantilla .xlsx: hoja «Colaboradores» con encabezados (obligatorios con *), notas de ayuda, formatos de fecha y monto, y listas desplegables para tipo de documento, banco y tipo de cuenta; hoja «Instrucciones». | ✅     | `apps/api/src/employees/import/import.spec.ts`, `api.e2e.spec.ts`              |
| FR-IMP-02 | Subir .xlsx o CSV (coma o punto y coma), hasta 5 MB y 1,000 filas; por clic o arrastrando.                                                                                                                                       | ✅     | `import.spec.ts`, `api.e2e.spec.ts`                                            |
| FR-IMP-03 | Reconocer encabezados sin importar mayúsculas, tildes ni variantes («Cédula», «Sueldo», «Puesto», «Apellidos»…). Si falta una columna obligatoria, decir cuáles.                                                                 | ✅     | `import.spec.ts`                                                               |
| FR-IMP-04 | Revisar **antes de guardar nada**: cada fila con las mismas reglas que el alta individual.                                                                                                                                       | ✅     | `api.e2e.spec.ts`                                                              |
| FR-IMP-05 | Informar errores por fila, columna y qué corregir; detectar documentos repetidos dentro del archivo («Repite el documento de la fila N.») y colaboradores activos ya existentes.                                                 | ✅     | `api.e2e.spec.ts`                                                              |
| FR-IMP-06 | Advertir (sin bloquear) a quien no tiene cuenta bancaria.                                                                                                                                                                        | ✅     | `api.e2e.spec.ts`                                                              |
| FR-IMP-07 | Mostrar resumen: listos para importar, con errores y salario mensual total de las filas listas.                                                                                                                                  | ✅     | recorrido en navegador, `apps/web/src/app/colaboradores/importar.page.spec.ts` |
| FR-IMP-08 | Importar solo las filas válidas, todas en una transacción; las filas con error quedan fuera.                                                                                                                                     | ✅     | `api.e2e.spec.ts`                                                              |
| FR-IMP-09 | Volver a subir el mismo archivo no duplica a nadie (los ya importados aparecen como existentes).                                                                                                                                 | ✅     | `api.e2e.spec.ts`                                                              |
| FR-IMP-10 | Validar salario mínimo por región y actividad.                                                                                                                                                                                   | ⏳     | [#18](../open-questions.md)                                                    |

## 5. Reglas de negocio

- **RN-COL-01** Documento: se guarda cifrado (AES-256-GCM); para buscar duplicados se usa un hash con clave de `tipo:documento normalizado`. Nunca se devuelve completo en listados.
- **RN-COL-02** Cuenta bancaria: de 6 a 20 dígitos; se ignoran guiones y espacios; se guarda cifrada con sus últimos 4.
- **RN-COL-03** Banco: debe ser uno del catálogo compartido `@peopletrak/catalogs` (Banco General, Banistmo, BAC Credomatic, Banco Nacional de Panamá, Caja de Ahorros, Global Bank, Multibank, Credicorp Bank). En la importación se acepta el nombre o el código, sin importar mayúsculas ni tildes.
- **RN-COL-04** Si se indica número de cuenta, banco y tipo de cuenta son obligatorios.
- **RN-IMP-01** Fechas aceptadas: celdas de fecha de Excel, número de serie, `DD/MM/AAAA` o `AAAA-MM-DD`. Fechas imposibles (31/02) se rechazan.
- **RN-IMP-02** Montos aceptados: `950`, `950.00`, `B/. 1,850.00` (coma de miles), `900,50` (coma decimal) y `1.850,00`. Los ambiguos (p. ej. `1.234`) se rechazan en lugar de adivinar ([#19](../open-questions.md)).
- **RN-IMP-03** Tipo de documento vacío = Cédula.
- **RN-IMP-04** Se lee la primera hoja visible que no sea «Instrucciones»; las filas totalmente vacías se ignoran.

## 6. Pantallas

| Ruta                      | Pantalla                |
| ------------------------- | ----------------------- |
| `/empresa/nueva`          | Configura tu empresa    |
| `/colaboradores`          | Colaboradores (listado) |
| `/colaboradores/nuevo`    | Agregar colaborador     |
| `/colaboradores/importar` | Importar desde Excel    |

## 7. API

| Método y ruta                                         | Permiso                   | Descripción                                                                                                                  |
| ----------------------------------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/companies`                               | `empresas.ver`            | Empresas dentro del alcance                                                                                                  |
| `POST /api/v1/companies`                              | `empresas.gestionar`      | Crear empresa                                                                                                                |
| `GET /api/v1/companies/:id/employees`                 | `colaboradores.ver`       | `page`, `pageSize`, `q`, `department`, `status=activos\|inactivos\|incompletos\|todos`; `meta` trae `counts` y `departments` |
| `POST /api/v1/companies/:id/employees`                | `colaboradores.gestionar` | Alta individual                                                                                                              |
| `GET /api/v1/companies/:id/employees/import/template` | `colaboradores.gestionar` | Plantilla .xlsx                                                                                                              |
| `POST /api/v1/companies/:id/employees/import/preview` | `colaboradores.gestionar` | Revisión sin guardar (multipart `file`)                                                                                      |
| `POST /api/v1/companies/:id/employees/import`         | `colaboradores.gestionar` | Revisa de nuevo e importa las filas válidas                                                                                  |

## 8. Criterios de aceptación clave

1. El texto de la cédula nunca aparece en la respuesta del listado.
2. Un archivo con 8 filas (3 válidas, 5 con distintos errores) muestra 3 listas y 5 errores con fila y columna, y al importar crea exactamente 3.
3. `900,00` se importa como B/. 900.00, nunca como 90,000.
