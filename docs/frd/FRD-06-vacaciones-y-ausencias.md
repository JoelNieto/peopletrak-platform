# FRD-06 · Vacaciones y ausencias

> **Estado: pendiente.** Este FRD especifica el módulo a partir del PRD; sus requisitos pasan a ✅ a medida que se construyen y prueban.

## 1. Propósito

Que RR. HH. lleve los saldos de vacaciones y registre y apruebe vacaciones y ausencias en un solo lugar, y que su efecto llegue a la planilla sin cálculos a mano (PRD: «Vacaciones y ausencias»).

## 2. Alcance

**Incluye:** acumulación y saldo de vacaciones, registro y aprobación de vacaciones (fraccionadas o acumuladas), pago de vacaciones, alerta de máximo acumulable, calendario por empresa, registro y aprobación de ausencias por tipo con su efecto en la planilla, tipos de ausencia como tabla legal.

**Ya existe:** el motor descuenta días no remunerados a salario mensual ÷ 30 (FR-PLA-02).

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

| ID        | Requisito                                                                                                                                   | Estado | Verificación                                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------- |
| FR-AUS-01 | RR. HH. registra ausencias por tipo, con fechas y, en las incapacidades, el certificado de la CSS.                                          | ⏳     | PRD «Ausencias»                                       |
| FR-AUS-02 | Solo las ausencias aprobadas llegan a la planilla.                                                                                          | ⏳     | PRD «Vacaciones y ausencias»                          |
| FR-AUS-03 | El efecto en la planilla depende del tipo (sección 5): días a cargo de la CSS o sin sueldo no se pagan; permisos remunerados no descuentan. | ⏳     | PRD «Ausencias»                                       |
| FR-AUS-04 | Cada día descontado vale salario mensual ÷ 30.                                                                                              | 🟡     | motor: `legal-cases.spec.ts` (FR-PLA-02); registro ⏳ |
| FR-AUS-05 | Los tipos de ausencia, quién paga cada uno y los días con derecho se guardan como tabla legal versionada.                                   | ⏳     | PRD «Tablas legales versionadas»                      |
| FR-AUS-06 | Registrar, aprobar y anular vacaciones o ausencias queda en la bitácora de auditoría.                                                       | ⏳     | PRD «Requisitos no funcionales»                       |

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
- **RN-VAC-01** En el MVP solo RR. HH. registra vacaciones y ausencias; los colaboradores no inician sesión.

## 6. Pendientes de definir

- Reglas de pago por tipo de incapacidad y licencia (PRD «Preguntas abiertas»).
- Máximo acumulable de vacaciones y anticipación de la alerta: a definir con el asesor laboral.

## 7. Criterios de aceptación clave

1. Una ausencia sin aprobar no cambia ninguna planilla.
2. El saldo de vacaciones coincide con un día por cada 11 trabajados menos los días tomados aprobados.
3. El pago de vacaciones nunca es menor que el que daría el último salario.
