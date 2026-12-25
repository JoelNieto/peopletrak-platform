# FRD-06 · Vacaciones y ausencias

> **Estado: ausencias implementadas; vacaciones pendientes.** Los requisitos pasan a ✅ a medida que se construyen y prueban.

## 1. Propósito

Que RR. HH. lleve los saldos de vacaciones y registre y apruebe vacaciones y ausencias en un solo lugar, y que su efecto llegue a la planilla sin cálculos a mano (PRD: «Vacaciones y ausencias»).

## 2. Alcance

**Incluye:** acumulación y saldo de vacaciones, registro y aprobación de vacaciones (fraccionadas o acumuladas), pago de vacaciones, alerta de máximo acumulable, calendario por empresa, registro y aprobación de ausencias por tipo con su efecto en la planilla, tipos de ausencia como tabla legal.

**Ya existe:** el registro, la aprobación y el descuento en planilla de las ausencias. El motor descuenta días no remunerados a salario mensual ÷ 30 (FR-PLA-02).

**No incluye:** solicitudes hechas por el propio colaborador (fase 2, autoservicio); cálculo de lo que paga la CSS al colaborador.

## 3. Permisos

| Acción                                         | Permiso                   |
| ---------------------------------------------- | ------------------------- |
| Ver saldos, vacaciones, ausencias y calendario | `colaboradores.ver`       |
| Registrar, aprobar o anular                    | `colaboradores.gestionar` |

Con los permisos actuales, RR. HH. y el Administrador registran y aprueban (FRD-01, rol RR. HH.: «Colaboradores, vacaciones y ausencias»). Si se quiere separar, se agrega un permiso propio sin migrar datos.

## 4. Requisitos funcionales

### Vacaciones

| ID        | Requisito                                                                                                                                                     | Estado | Verificación     |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ---------------- |
| FR-VAC-01 | Cada colaborador acumula un día de vacaciones por cada 11 días trabajados (30 días por 11 meses continuos), contados desde la fecha de ingreso.               | ⏳     | PRD «Vacaciones» |
| FR-VAC-02 | Saldo por colaborador: días generados, tomados, pendientes y la próxima fecha en que completa un período.                                                     | ⏳     | PRD «Vacaciones» |
| FR-VAC-03 | RR. HH. registra vacaciones por fechas, completas o fraccionadas, y las aprueba; solo las aprobadas descuentan del saldo y llegan a la planilla.              | ⏳     | PRD «Vacaciones» |
| FR-VAC-04 | El pago de vacaciones usa el salario promedio de los últimos 11 meses o el último salario, el más favorable al colaborador, y se paga al inicio del descanso. | ⏳     | PRD «Vacaciones» |
| FR-VAC-05 | Alerta cuando un colaborador se acerca al máximo de vacaciones acumulables.                                                                                   | ⏳     | PRD «Vacaciones» |
| FR-VAC-06 | Calendario por empresa con quién está y quién estará de vacaciones.                                                                                           | ⏳     | PRD «Vacaciones» |
| FR-VAC-07 | El comprobante de pago muestra el saldo de vacaciones (FRD-08).                                                                                               | ⏳     | PRD «Salidas»    |

### Ausencias

| ID        | Requisito                                                                                                                                                                                                                                                                                                                              | Estado | Verificación                                                                                                                                                                                                                                                                   |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| FR-AUS-01 | RR. HH. registra ausencias de un colaborador activo por tipo, con primer y último día (ambos incluidos, hasta un año), notas opcionales y, en las incapacidades, el número del certificado de la CSS. No antes del ingreso ni encima de otra ausencia no anulada (`409 ABSENCE_OVERLAP`). Mientras está «Por aprobar» se puede editar. | ✅     | `apps/api/src/absences/absences.e2e.spec.ts` «validates the data and the permissions», «refuses overlaps and changes to an approved absence», `apps/web/src/app/vacaciones/vacaciones.page.spec.ts` «registers an incapacidad, validating first and showing what it discounts» |
| FR-AUS-02 | Solo las ausencias aprobadas llegan a la planilla. Aprobar, terminar antes o anular una ausencia con días sin pago devuelve a borrador las planillas regulares calculadas o en revisión que terminan desde su primer día (`reopenedRunIds`).                                                                                           | ✅     | `absences.e2e.spec.ts` «changes no payroll until it is approved (FR-AUS-01/02)», `apps/api/src/absences/absence-days.spec.ts`, `vacaciones.page.spec.ts` «approves, warning about the payrolls and saying which went back to draft»                                            |
| FR-AUS-03 | El efecto en la planilla depende del tipo (sección 5): días a cargo de la CSS o sin sueldo no se pagan; permisos remunerados no descuentan.                                                                                                                                                                                            | ✅     | `absences.e2e.spec.ts` «pays the first days of an incapacidad, or the ones of the certificate», «pays nothing in a period entirely on leave, and lets it end earlier», `packages/payroll-engine/src/lib/absences.spec.ts`                                                      |
| FR-AUS-04 | Cada día descontado vale el salario mensual vigente ese día ÷ 30, y la línea de salario del comprobante dice qué ausencia y qué días. Si falta todo el período, no se paga salario (RN-AUS-04).                                                                                                                                        | ✅     | `packages/payroll-engine/src/lib/absences.spec.ts` «discounts each unpaid day at monthly ÷ 30, and says which days», «prices each day with the salary in force that day», `absences.e2e.spec.ts` «changes no payroll until it is approved (FR-AUS-01/02)»                      |
| FR-AUS-05 | Los tipos de ausencia, quién paga cada uno, los días a cargo de la empresa y los días con derecho se guardan en la tabla legal versionada `absenceTypes`. Cada ausencia conserva la versión con la que se registró. Pasar de los días con derecho da un aviso, sin bloquear.                                                           | ✅     | `absences.e2e.spec.ts` «offers the types of the legal table and the active staff (FR-AUS-05)»                                                                                                                                                                                  |
| FR-AUS-06 | Registrar, editar, aprobar, terminar antes y anular vacaciones o ausencias queda en la bitácora de auditoría. La bitácora no guarda las notas ni el certificado.                                                                                                                                                                       | 🟡     | ausencias: `absences.e2e.spec.ts` «records every step in the audit log, without health data (FR-AUS-06)»; vacaciones ⏳                                                                                                                                                        |
| FR-AUS-07 | Terminar antes una ausencia aprobada (el colaborador volvió), sin pasar por debajo del último día que descontó una planilla aprobada.                                                                                                                                                                                                  | ✅     | `absences.e2e.spec.ts` «pays nothing in a period entirely on leave, and lets it end earlier», `vacaciones.page.spec.ts` «ends an approved absence earlier»                                                                                                                     |
| FR-AUS-08 | Anular con motivo una ausencia por aprobar o aprobada, mientras ninguna planilla aprobada haya descontado días (`409 ABSENCE_DISCOUNTED`).                                                                                                                                                                                             | ✅     | `absences.e2e.spec.ts` «records the discounted days on approval; then it cannot be annulled», `vacaciones.page.spec.ts` «annuls with a reason, and shows why it could not»                                                                                                     |
| FR-AUS-09 | Al aprobar una planilla se registra cada día descontado, una sola vez por ausencia (lo impone la base de datos). Si las ausencias cambiaron u otra planilla ya descontó un día, la aprobación se rechaza (`409 ABSENCES_CHANGED`) y hay que recalcular.                                                                                | ✅     | `absences.e2e.spec.ts` «moves days of a closed period, or after the cut-off, to the next run (RN-AUS-02, #24)», `packages/db/src/lib/tenant-isolation.spec.ts` «isolates absences and freezes the approved and discounted ones»                                                |
| FR-AUS-10 | Pantalla «Vacaciones y ausencias»: lista por estado con fechas, días, efecto en la planilla y las planillas que ya los descontaron. Con `colaboradores.ver` es de solo lectura, igual que en una empresa archivada.                                                                                                                    | ✅     | `vacaciones.page.spec.ts` «lists each absence with its dates, effect and status (FR-AUS-01/03)», «is read-only without the permission or in an archived company», «filters by status and changes page through the URL»                                                         |

## 5. Reglas de negocio

- **RN-AUS-01** Efecto por tipo de ausencia (valores por defecto; se validan con el asesor laboral):

  | Tipo                                      | Remunerada por                                                  | Efecto en planilla                     |
  | ----------------------------------------- | --------------------------------------------------------------- | -------------------------------------- |
  | Incapacidad (certificado CSS)             | Empleador los primeros días, luego la CSS, según el certificado | Los días a cargo de la CSS no se pagan |
  | Licencia de maternidad                    | CSS                                                             | Sin salario durante la licencia        |
  | Licencia sin sueldo                       | —                                                               | Descuento de los días                  |
  | Permisos remunerados (duelo, matrimonio…) | Empleador                                                       | Sin descuento                          |
  | Ausencia injustificada                    | —                                                               | Descuento de los días                  |

- **RN-AUS-02** Una ausencia o unas vacaciones que caen en un período ya aprobado no cambian esa planilla; su efecto entra como ajuste en la siguiente (RN-CIC-02).
- **RN-AUS-03** Los días son calendario, incluidos fines de semana y feriados. En una incapacidad la empresa paga los primeros 3 días por defecto; se cambian en cada ausencia según el certificado (0 en una prórroga). Los demás tipos usan los días de la tabla legal ([#36](../open-questions.md)).
- **RN-AUS-04** Quien falta todos los días del período no cobra salario, aunque la quincena tenga 13 o 16 días y no 15.
- **RN-AUS-05** Un día posterior al corte entra en la planilla siguiente ([#24](../open-questions.md)). Un día de un período ya aprobado entra en la siguiente planilla que se calcule; de estos se descuentan solo los días completos que caben en el salario, y el resto sigue pendiente con la alerta `ABSENCE_CARRIED_OVER`. Un día de un período que Peopletrak no pagó no se descuenta.
- **RN-VAC-01** En el MVP solo RR. HH. registra vacaciones y ausencias; los colaboradores no inician sesión.

## 6. Pendientes de definir

- Reglas de pago por tipo de incapacidad y licencia, y su efecto en el décimo ([#36](../open-questions.md)).
- Adjuntar el archivo del certificado: hoy se guarda solo su número.
- Máximo acumulable de vacaciones y anticipación de la alerta: a definir con el asesor laboral.

## 7. Criterios de aceptación clave

1. Una ausencia sin aprobar no cambia ninguna planilla.
2. El saldo de vacaciones coincide con un día por cada 11 trabajados menos los días tomados aprobados.
3. El pago de vacaciones nunca es menor que el que daría el último salario.
