# FRD-05 · Ciclo de planilla, novedades y ajustes

> **Estado: pendiente.** Este FRD especifica el módulo a partir del PRD; sus requisitos pasan a ✅ a medida que se construyen y prueban. Lo que ya existe está marcado 🟡 con su verificación.

## 1. Propósito

Que quien lleva la planilla cierre una quincena en menos de 30 minutos —crear el borrador, registrar novedades, calcular, revisar diferencias y alertas, aprobar— y que lo aprobado no cambie nunca (PRD: «Ciclo de una planilla», «Nada se borra»).

## 2. Alcance

**Incluye:** planillas regulares (quincenal y mensual) y de décimo tercer mes con el ciclo borrador → calculada → en revisión → aprobada → pagada; novedades del período (horas extra, bonificaciones, descuentos manuales); préstamos, acreedores y descuentos recurrentes con saldo; comparación con la planilla anterior y alertas; devolución con comentario; ajustes posteriores enlazados; provisión del décimo.

**Ya existe:** el motor de cálculo y su vista previa por API (FRD-03); la tabla `payroll_runs` con estado, versiones de tablas usadas y enlace `adjusts_run_id`; los triggers que hacen inmutables las planillas aprobadas o pagadas y solo permiten transiciones válidas (FR-PLT-09); los permisos `planilla.preparar` y `planilla.aprobar`.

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

| ID        | Requisito                                                                                                                                                                                                   | Estado | Verificación                                                                                                 |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------ |
| FR-CIC-01 | Crear un borrador para una empresa y un período (quincena o mes, según la frecuencia de la empresa) con su fecha de pago. No puede haber dos planillas regulares de la misma empresa para el mismo período. | ⏳     | PRD «Ciclo de una planilla»                                                                                  |
| FR-CIC-02 | El borrador toma los colaboradores activos en el período, el salario vigente en el período (historial de salario), las ausencias y vacaciones aprobadas (FRD-06) y las novedades.                           | ⏳     | PRD «Ciclo de una planilla»                                                                                  |
| FR-CIC-03 | Calcular con el motor (FRD-03): cada línea guarda base, tasa, fórmula y versión de la tabla legal; la planilla guarda las versiones usadas. Una planilla de 50 colaboradores se calcula en menos de 5 s.    | ⏳     | PRD «Requisitos no funcionales»                                                                              |
| FR-CIC-04 | Tras calcular, mostrar por colaborador las diferencias contra la planilla anterior y las alertas: cuenta bancaria faltante, salario bajo el mínimo, neto negativo.                                          | ⏳     | PRD «Ciclo de una planilla»                                                                                  |
| FR-CIC-05 | Cambiar una novedad de una planilla calculada la devuelve a borrador; hay que recalcular antes de enviarla a revisión.                                                                                      | ⏳     | PRD «Ciclo de una planilla»                                                                                  |
| FR-CIC-06 | RR. HH. envía la planilla a revisión; el aprobador la aprueba o la devuelve a borrador con un comentario obligatorio.                                                                                       | ⏳     | PRD «Ciclo de una planilla»                                                                                  |
| FR-CIC-07 | Una planilla aprobada es inmutable, igual que sus líneas; al aprobarse se generan comprobantes y archivo ACH (FRD-08).                                                                                      | 🟡     | `packages/db/src/lib/tenant-isolation.spec.ts` («locks approved runs and their lines»); flujo y pantallas ⏳ |
| FR-CIC-08 | Solo se avanza por las transiciones válidas; no se salta ningún paso del ciclo.                                                                                                                             | 🟡     | `tenant-isolation.spec.ts` («rejects skipping lifecycle steps»); flujo y pantallas ⏳                        |
| FR-CIC-09 | Marcar una planilla aprobada como pagada con la fecha de pago real; es el único cambio permitido después de aprobar.                                                                                        | 🟡     | `tenant-isolation.spec.ts` («locks approved runs and their lines»); flujo y pantallas ⏳                     |
| FR-CIC-10 | Solo se puede borrar una planilla en borrador.                                                                                                                                                              | 🟡     | trigger `payroll_runs_guard` (migración `0001`), sin prueba; flujo ⏳                                        |
| FR-CIC-11 | Corregir una planilla aprobada solo con un ajuste en una planilla posterior, enlazado a la original.                                                                                                        | ⏳     | PRD «Requisitos del motor»                                                                                   |
| FR-CIC-12 | Recalcular una planilla aprobada con sus versiones de tablas da el mismo resultado al centavo.                                                                                                              | 🟡     | motor: `legal-cases.spec.ts` («determinism»); sobre planillas guardadas ⏳                                   |
| FR-CIC-13 | Cada paso (crear, calcular, enviar, devolver, aprobar, pagar, ajustar) queda en la bitácora de auditoría con quién y cuándo.                                                                                | ⏳     | PRD «Requisitos no funcionales»                                                                              |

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

## 6. Criterios de aceptación clave

1. Ninguna acción, ni por la API ni directamente en la base de datos, cambia una planilla aprobada o pagada, salvo marcarla como pagada.
2. Recalcular una planilla aprobada con sus versiones de tablas da el mismo resultado al centavo.
3. Una planilla de 50 colaboradores se calcula en menos de 5 s.
4. Una quincena típica se cierra, de crear el borrador a aprobar, en menos de 30 minutos (métrica del PRD).
