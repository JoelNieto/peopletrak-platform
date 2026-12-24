# FRD-07 · Liquidaciones e indemnizaciones

> **Estado: pendiente.** Este FRD especifica el módulo a partir del PRD; sus requisitos pasan a ✅ a medida que se construyen y prueban. Todas sus reglas se validan con un abogado laboral antes del lanzamiento.

## 1. Propósito

Cerrar la relación laboral pagando exactamente lo que la ley manda según el motivo de terminación, con cada concepto explicado, para evitar reclamos ante el MITRADEL, la principal fuente de conflictos (PRD: «Liquidaciones e indemnizaciones»).

## 2. Alcance

**Incluye:** asistente de liquidación para contratos por tiempo indefinido; motivos renuncia, despido justificado, despido injustificado y mutuo acuerdo; salario pendiente, vacaciones vencidas y proporcionales, décimo proporcional, prima de antigüedad, indemnización y preaviso; bases salariales por promedios; registro de fondo de cesantía; aprobación; documento PDF para firma y pago por ACH; baja del colaborador.

**Ya existe:** el estado `inactivo` del colaborador; el cálculo del décimo por partida en el motor (FR-PLA-09).

**No incluye:** cálculo de aportes al fondo de cesantía, reintegros por fallo judicial, contratos por tiempo definido o por obra (fuera del MVP).

## 3. Permisos

| Acción              | Permiso             |
| ------------------- | ------------------- |
| Ver liquidaciones   | `reportes.ver`      |
| Preparar y calcular | `planilla.preparar` |
| Aprobar             | `planilla.aprobar`  |

Con los permisos actuales, RR. HH. prepara y el Administrador aprueba (FRD-01, rol RR. HH.: «prepara planillas y liquidaciones»).

## 4. Requisitos funcionales

| ID        | Requisito                                                                                                                                                                               | Estado | Verificación                         |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------ |
| FR-LIQ-01 | Asistente en tres pasos: motivo y fecha de salida → revisión de cada concepto con su fórmula, base salarial y años de servicio → aprobación.                                            | ⏳     | PRD «Liquidaciones», requisito 1     |
| FR-LIQ-02 | Los conceptos que se pagan dependen del motivo, según la matriz de la sección 5.                                                                                                        | ⏳     | PRD «Liquidaciones»                  |
| FR-LIQ-03 | Salario pendiente hasta la fecha de salida, con el prorrateo del motor.                                                                                                                 | ⏳     | PRD «Liquidaciones»                  |
| FR-LIQ-04 | Vacaciones vencidas y proporcionales (art. 54), a partir del saldo de FRD-06.                                                                                                           | ⏳     | PRD «Liquidaciones»                  |
| FR-LIQ-05 | Décimo tercer mes proporcional desde el inicio de la partida en curso.                                                                                                                  | ⏳     | PRD «Décimo tercer mes», requisito 5 |
| FR-LIQ-06 | Prima de antigüedad: una semana de salario por año de servicio (art. 224).                                                                                                              | ⏳     | PRD «Liquidaciones»                  |
| FR-LIQ-07 | Indemnización por despido injustificado según la escala del art. 225, cargada como tabla legal (semanas por año según tramos de antigüedad), no en código.                              | ⏳     | PRD «Liquidaciones», requisito 3     |
| FR-LIQ-08 | Preaviso (art. 222): si el colaborador renuncia sin darlo, puede descontarse; en los demás motivos, según el caso o el acuerdo.                                                         | ⏳     | PRD «Liquidaciones»                  |
| FR-LIQ-09 | El sistema calcula las bases salariales que pide la ley (últimos 6 meses, último mes, últimos 11 meses, según el concepto) y usa la más favorable al trabajador donde la ley lo indica. | ⏳     | PRD «Liquidaciones», requisito 2     |
| FR-LIQ-10 | Se registra si la empresa tiene fondo de cesantía y la prima y la indemnización se calculan con o sin él; no se calculan los aportes trimestrales.                                      | ⏳     | PRD «Liquidaciones», requisito 4     |
| FR-LIQ-11 | Las deducciones de ley sobre los conceptos que las llevan (CSS, Seguro Educativo, ISR) usan las tablas legales vigentes en la fecha de salida.                                          | ⏳     | PRD «Tablas legales versionadas»     |
| FR-LIQ-12 | Al aprobarse, la liquidación es inmutable y el colaborador pasa a inactivo; su expediente y comprobantes siguen disponibles.                                                            | ⏳     | PRD «Liquidaciones», requisito 6     |
| FR-LIQ-13 | Genera un documento de liquidación en PDF para firma y el pago por ACH (FRD-08).                                                                                                        | ⏳     | PRD «Liquidaciones», requisito 5     |
| FR-LIQ-14 | Preparar, calcular y aprobar una liquidación queda en la bitácora de auditoría.                                                                                                         | ⏳     | PRD «Requisitos no funcionales»      |

## 5. Reglas de negocio

- **RN-LIQ-01** Conceptos por motivo de terminación:

  | Concepto                                       | Renuncia                                       | Despido justificado | Despido injustificado | Mutuo acuerdo |
  | ---------------------------------------------- | ---------------------------------------------- | ------------------- | --------------------- | ------------- |
  | Salario pendiente                              | Sí                                             | Sí                  | Sí                    | Sí            |
  | Vacaciones vencidas y proporcionales (art. 54) | Sí                                             | Sí                  | Sí                    | Sí            |
  | Décimo tercer mes proporcional                 | Sí                                             | Sí                  | Sí                    | Sí            |
  | Prima de antigüedad (art. 224)                 | Sí                                             | Sí                  | Sí                    | Sí            |
  | Indemnización (art. 225)                       | No                                             | No                  | Sí                    | Según acuerdo |
  | Preaviso (art. 222)                            | Si el colaborador no lo dio, puede descontarse | No                  | Según caso            | Según acuerdo |

- **RN-LIQ-02** Un colaborador solo se da de baja mediante una liquidación aprobada (PRD «Organizaciones, empresas y colaboradores», requisito 3).
- **RN-LIQ-03** Montos con aritmética decimal exacta y redondeo por concepto, igual que la planilla (RN-PLA-01, RN-PLA-02).

## 6. Pendientes de definir

- Qué pasa con el saldo de un préstamo o descuento recurrente (FR-NOV-02 en FRD-05) cuando el colaborador sale: hoy la liquidación no existe y el descuento sigue activo hasta que alguien lo cierra con un motivo. Falta definir si la liquidación descuenta el saldo pendiente (y con qué límite legal, [#34](../open-questions.md)), lo cierra automáticamente o lo deja a cobro de la empresa.

- Escala completa del art. 225 y base salarial de cada concepto (PRD «Preguntas abiertas»).
- Los montos del mockup de liquidación no cuadran con su propia base; se recalculan con el abogado laboral ([#9](../open-questions.md)).

## 7. Criterios de aceptación clave

1. Para cada motivo de terminación se pagan exactamente los conceptos de la matriz RN-LIQ-01.
2. Cada concepto muestra su fórmula, la base salarial usada y los años de servicio.
3. Un conjunto de liquidaciones de muestra, firmado por el abogado laboral, da el resultado esperado al centavo.
4. Un colaborador con liquidación aprobada no entra en ninguna planilla posterior.
