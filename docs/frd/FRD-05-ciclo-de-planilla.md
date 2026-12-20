# FRD-05 · Ciclo de planilla, novedades y ajustes

> **Estado: en construcción.** El ciclo de las planillas regulares funciona de punta a punta, en la API y en pantalla (crear, calcular, revisar, devolver, aprobar, pagar, borrar). Faltan la fecha de corte, las novedades, los ajustes y la planilla de décimo; esos requisitos siguen en ⏳.

## 1. Propósito

Que quien lleva la planilla cierre una quincena en menos de 30 minutos —crear el borrador, registrar novedades, calcular, revisar diferencias y alertas, aprobar— y que lo aprobado no cambie nunca (PRD: «Ciclo de una planilla», «Nada se borra»).

## 2. Alcance

**Incluye:** planillas regulares (quincenal y mensual) y de décimo tercer mes con el ciclo borrador → calculada → en revisión → aprobada → pagada; novedades del período (horas extra, bonificaciones, descuentos manuales); préstamos, acreedores y descuentos recurrentes con saldo; comparación con la planilla anterior y alertas; devolución con comentario; ajustes posteriores enlazados; provisión del décimo.

**Ya existe:** el motor de cálculo (FRD-03); planillas regulares quincenales y mensuales con su ciclo completo por API, tomando colaboradores activos, salario vigente y prorrateo por ingreso o salida; diferencias contra la planilla aprobada anterior y alertas; bitácora de cada paso; pantallas de listado, creación y detalle con el ciclo completo; triggers que hacen inmutables las planillas aprobadas o pagadas y solo permiten transiciones válidas (FR-PLT-09).

**No incluye todavía:** fecha de corte (FR-CIC-14, [#24](../open-questions.md)), novedades y deducciones (FR-NOV), devolución a borrador al cambiar una novedad (FR-CIC-05), ajustes (FR-CIC-11), planilla de décimo (FR-DTM), alerta de salario mínimo ([#18](../open-questions.md)), comprobantes y ACH al aprobar (FRD-08).

**No incluye:** comisiones calculadas, turnos, integración con reloj de marcación, embargos con prelación compleja y pensiones alimenticias (fuera del MVP); vacaciones y ausencias (FRD-06); comprobantes, ACH y SIPE (FRD-08).

## 3. Permisos

| Acción                                                | Permiso             |
| ----------------------------------------------------- | ------------------- |
| Ver planillas y sus líneas                            | `reportes.ver`      |
| Crear borrador, registrar novedades, calcular, enviar | `planilla.preparar` |
| Aprobar, devolver a borrador, marcar como pagada      | `planilla.aprobar`  |

El alcance por empresa de la membresía aplica a todas las acciones (FR-AUTH-12).

## 4. Requisitos funcionales

### Ciclo

| ID        | Requisito                                                                                                                                                                                                                                                                             | Estado | Verificación                                                                                                                                                                                                                                                                                                                                              |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-CIC-01 | Crear un borrador para una empresa y un período (quincena o mes, según la frecuencia de la empresa) con su fecha de pago. No puede haber dos planillas regulares de la misma empresa para el mismo período. Período inválido → `400`; período repetido → `409 PAYROLL_PERIOD_EXISTS`. | ✅     | `apps/api/src/payroll/payroll-runs.e2e.spec.ts` «creates a draft for a valid fortnight, once (FR-CIC-01)», `apps/api/src/payroll/periods.spec.ts`, `apps/web/src/app/planillas/nueva-planilla.page.spec.ts` «suggests the period after the latest run, pays on its last day, and marks taken periods (FR-CIC-01)»                                         |
| FR-CIC-02 | El borrador toma los colaboradores activos en el período, el salario vigente en el período (historial de salario), las ausencias y vacaciones aprobadas (FRD-06) y las novedades.                                                                                                     | 🟡     | `payroll-runs.e2e.spec.ts` «calculates active employees with prorating, table versions and alerts (FR-CIC-02/03/04)», «uses the salary in force and compares with the previous approved run»; ausencias (FRD-06) y novedades ⏳                                                                                                                           |
| FR-CIC-03 | Calcular con el motor (FRD-03): cada línea guarda base, tasa, fórmula y versión de la tabla legal; la planilla guarda las versiones usadas. Una planilla de 50 colaboradores se calcula en menos de 5 s.                                                                              | 🟡     | `payroll-runs.e2e.spec.ts` (resultado igual al del motor, al centavo); sin prueba de rendimiento de 50 colaboradores                                                                                                                                                                                                                                      |
| FR-CIC-04 | Tras calcular, mostrar por colaborador las diferencias contra la planilla anterior y las alertas: cuenta bancaria faltante, salario bajo el mínimo, neto negativo.                                                                                                                    | 🟡     | `payroll-runs.e2e.spec.ts` (diferencia de neto contra la última planilla aprobada o pagada, `NO_BANK_ACCOUNT`, `NET_NEGATIVE` del motor), `apps/web/src/app/planillas/planilla.page.spec.ts` «shows totals, the line per employee with deductions and the difference, and alerts (FR-CIC-03/04)»; salario bajo el mínimo ⏳ ([#18](../open-questions.md)) |
| FR-CIC-05 | Cambiar una novedad de una planilla calculada la devuelve a borrador; hay que recalcular antes de enviarla a revisión.                                                                                                                                                                | ⏳     | PRD «Ciclo de una planilla»                                                                                                                                                                                                                                                                                                                               |
| FR-CIC-06 | RR. HH. envía la planilla a revisión; el aprobador la aprueba o la devuelve a borrador con un comentario obligatorio. Devolver borra las líneas: hay que recalcular.                                                                                                                  | ✅     | `payroll-runs.e2e.spec.ts` «sends to review; only the approver returns it, with a comment (FR-CIC-06)», `planilla.page.spec.ts` «returns to draft only with a comment, and shows it (FR-CIC-06)», «offers only the actions the status and the permissions allow (FR-CIC-06/08)»                                                                           |
| FR-CIC-07 | Una planilla aprobada es inmutable, igual que sus líneas; al aprobarse se generan comprobantes y archivo ACH (FRD-08).                                                                                                                                                                | 🟡     | `packages/db/src/lib/tenant-isolation.spec.ts` («locks approved runs and their lines»), `payroll-runs.e2e.spec.ts` «approves, then nothing but payment changes the run (FR-CIC-07/09/10)»; comprobantes y ACH ⏳ (FRD-08)                                                                                                                                 |
| FR-CIC-08 | Solo se avanza por las transiciones válidas; no se salta ningún paso del ciclo. La API responde `409 INVALID_PAYROLL_TRANSITION`.                                                                                                                                                     | ✅     | `tenant-isolation.spec.ts` («rejects skipping lifecycle steps»), `payroll-runs.e2e.spec.ts` «does not skip steps (FR-CIC-08)»                                                                                                                                                                                                                             |
| FR-CIC-09 | Marcar una planilla aprobada como pagada con la fecha de pago real; es el único cambio permitido después de aprobar. La fecha no puede ser futura.                                                                                                                                    | ✅     | `tenant-isolation.spec.ts`, `payroll-runs.e2e.spec.ts` «approves, then nothing but payment changes the run (FR-CIC-07/09/10)», `planilla.page.spec.ts` «marks an approved run as paid on a date that is not in the future (FR-CIC-09)»                                                                                                                    |
| FR-CIC-10 | Solo se puede borrar una planilla en borrador.                                                                                                                                                                                                                                        | ✅     | `payroll-runs.e2e.spec.ts` «deletes only drafts, and hides runs from other tenants and companies», `planilla.page.spec.ts` «deletes a draft after confirming and goes back to the list (FR-CIC-10)», trigger `payroll_runs_guard` (migración `0001`)                                                                                                      |
| FR-CIC-11 | Corregir una planilla aprobada solo con un ajuste en una planilla posterior, enlazado a la original.                                                                                                                                                                                  | ⏳     | PRD «Requisitos del motor»                                                                                                                                                                                                                                                                                                                                |
| FR-CIC-12 | Recalcular una planilla aprobada con sus versiones de tablas da el mismo resultado al centavo.                                                                                                                                                                                        | 🟡     | motor: `legal-cases.spec.ts` («determinism»); sobre planillas guardadas ⏳                                                                                                                                                                                                                                                                                |
| FR-CIC-13 | Cada paso (crear, calcular, enviar, devolver, aprobar, pagar, ajustar) queda en la bitácora de auditoría con quién y cuándo.                                                                                                                                                          | ✅     | `payroll-runs.e2e.spec.ts` «records every step in the audit log (FR-CIC-13)»; el ajuste ⏳ con FR-CIC-11                                                                                                                                                                                                                                                  |
| FR-CIC-14 | Cada planilla tiene una fecha de corte, unos días antes de la fecha de pago (por defecto según la empresa, editable por planilla). Las novedades y ausencias hasta el corte entran en la planilla; las posteriores, en la siguiente. El salario base se paga por el período completo. | ⏳     | PRD «Empresa — datos requeridos» («calendario de cortes»); [#24](../open-questions.md)                                                                                                                                                                                                                                                                    |
| FR-CIC-15 | El detalle muestra, por colaborador, cómo se calculó cada monto (base, tasa, fórmula), el aporte patronal y las versiones de las tablas legales usadas, y quién hizo el último paso del ciclo y cuándo.                                                                               | ✅     | `planilla.page.spec.ts` «explains how a line was calculated, with employer contributions and table versions», «shows totals, the line per employee with deductions and the difference, and alerts (FR-CIC-03/04)»; `payroll-runs.e2e.spec.ts` «approves, then nothing but payment changes the run (FR-CIC-07/09/10)» (nombres en `people`)                |

### Novedades y deducciones

| ID        | Requisito                                                                                                                                          | Estado | Verificación               |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | -------------------------- |
| FR-NOV-01 | Registrar por colaborador horas extra por tipo, bonificaciones y descuentos manuales del período, cada uno con descripción.                        | ⏳     | PRD «Alcance del MVP»      |
| FR-NOV-02 | Registrar préstamos, acreedores y descuentos recurrentes con cuota y saldo; la cuota se descuenta en cada planilla aprobada hasta agotar el saldo. | ⏳     | PRD «Alcance del MVP»      |
| FR-NOV-03 | Las novedades de un período ya aprobado no se editan; se registran en el período siguiente.                                                        | ⏳     | PRD «Requisitos del motor» |

### Décimo tercer mes

| ID        | Requisito                                                                                                                               | Estado | Verificación                                                   |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------- |
| FR-DTM-01 | Crear la planilla de cada partida (15 abr, 15 ago, 15 dic) como planilla especial con el mismo ciclo, y sus propios comprobantes y ACH. | ⏳     | PRD «Décimo tercer mes»                                        |
| FR-DTM-02 | El monto de cada colaborador sale de sus ingresos computables del período de la partida, tomados de las planillas pagadas.              | 🟡     | cálculo: `legal-cases.spec.ts` (FR-PLA-09); origen de datos ⏳ |
| FR-DTM-03 | Provisión mensual visible por colaborador, para que la empresa vea el pasivo acumulado.                                                 | ⏳     | PRD «Décimo tercer mes»                                        |

## 5. Reglas de negocio

- **RN-CIC-01** Transiciones válidas: borrador → calculada; calculada → borrador o en revisión; en revisión → borrador o aprobada; aprobada → pagada (solo cambia el estado y la fecha de pago). Las impone la base de datos además de la API.
- **RN-CIC-02** Una planilla aprobada o pagada, y sus líneas, no se modifican ni se borran. Las correcciones son ajustes en una planilla posterior.
- **RN-CIC-03** Las quincenas no cruzan meses: del 1 al 15 y del 16 al último día ([#7](../open-questions.md)).
- **RN-CIC-04** Quien calcula puede ser distinto de quien aprueba; si es la misma persona (empresas de un solo administrador), se permite y queda registrado.
- **RN-CIC-05** Los totales de la planilla se suman a partir de las líneas ya redondeadas (RN-PLA-01), para que comprobante, reporte y ACH coincidan.
- **RN-CIC-06** Entran al cálculo los colaboradores de la empresa con ingreso hasta el fin del período y sin salida antes de su inicio. Cada uno con el salario vigente al fin del período ([#21](../open-questions.md)).
- **RN-CIC-07** Los días del período antes del ingreso o después de la salida no se pagan: días calendario, cada uno a salario ÷ 30, con un máximo de 15 en una quincena y 30 en un mes ([#22](../open-questions.md)).
- **RN-CIC-08** Una planilla en borrador no tiene líneas: devolverla a borrador borra el cálculo, y hay que calcular de nuevo antes de enviarla.
- **RN-CIC-09** Un cambio de salario devuelve a borrador las planillas calculadas o en revisión afectadas (RN-COL-06 en FRD-02).

## 6. Pantallas

| Ruta               | Pantalla                                                                                                                                                                    | Permiso             |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `/planillas`       | «Planillas»: período, pago, colaboradores, neto y estado, del período más reciente al más antiguo                                                                           | `reportes.ver`      |
| `/planillas/nueva` | «Nueva planilla»: sugiere el período siguiente a la última planilla, marca «ya existe» en los períodos ocupados y propone pagar el último día del período                   | `planilla.preparar` |
| `/planillas/:id`   | Detalle: ciclo por pasos, totales, alertas, línea por colaborador con CSS, SE, ISR y diferencia contra la anterior, panel «cómo se calculó» y las acciones del estado y rol | `reportes.ver`      |

Aprobar y borrar piden confirmación; devolver pide el comentario y marcar como pagada, la fecha (no futura). Comprobado además en navegador con datos de desarrollo: crear, calcular, enviar, devolver y borrar.

## 7. API

| Método y ruta                                | Permiso             | Descripción                                                                                                                                   |
| -------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/companies/:id/payroll-runs`     | `reportes.ver`      | `page`, `pageSize`, `status`; cada planilla con conteo de colaboradores y totales                                                             |
| `POST /api/v1/companies/:id/payroll-runs`    | `planilla.preparar` | Borrador: `periodStart` (día 1 o 16 en quincenal, día 1 en mensual) y `payDate`                                                               |
| `GET /api/v1/payroll-runs/:runId`            | `reportes.ver`      | Detalle con líneas, resultado del motor, alertas, diferencia contra la planilla aprobada anterior y `people` (nombre de quien hizo cada paso) |
| `POST /api/v1/payroll-runs/:runId/calculate` | `planilla.preparar` | Calcula o recalcula (borrador o calculada)                                                                                                    |
| `POST /api/v1/payroll-runs/:runId/submit`    | `planilla.preparar` | Calculada → en revisión                                                                                                                       |
| `POST /api/v1/payroll-runs/:runId/return`    | `planilla.aprobar`  | En revisión → borrador; `comment` obligatorio                                                                                                 |
| `POST /api/v1/payroll-runs/:runId/approve`   | `planilla.aprobar`  | En revisión → aprobada                                                                                                                        |
| `POST /api/v1/payroll-runs/:runId/pay`       | `planilla.aprobar`  | Aprobada → pagada; `paidAt` no futura                                                                                                         |
| `DELETE /api/v1/payroll-runs/:runId`         | `planilla.preparar` | Solo borradores                                                                                                                               |

Una planilla de una empresa fuera del alcance o de otra organización responde `404 PAYROLL_RUN_NOT_FOUND`. Sin tablas legales vigentes para el período, calcular responde `422 LEGAL_TABLES_UNAVAILABLE`; sin colaboradores en el período, `409 NO_EMPLOYEES_IN_PERIOD`.

## 8. Criterios de aceptación clave

1. Ninguna acción, ni por la API ni directamente en la base de datos, cambia una planilla aprobada o pagada, salvo marcarla como pagada.
2. Recalcular una planilla aprobada con sus versiones de tablas da el mismo resultado al centavo.
3. Una planilla de 50 colaboradores se calcula en menos de 5 s.
4. Una quincena típica se cierra, de crear el borrador a aprobar, en menos de 30 minutos (métrica del PRD).
