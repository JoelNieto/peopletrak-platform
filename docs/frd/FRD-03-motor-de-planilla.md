# FRD-03 · Motor de cálculo de planilla y tablas legales

## 1. Propósito

Calcular la planilla conforme a la ley panameña, al centavo y de forma reproducible, mostrando cómo se obtuvo cada monto (PRD: «Cada línea, en orden» y «La ley vive en datos, no en código»).

## 2. Alcance

**Incluye:** paquete `@peopletrak/payroll-engine` (puro, sin dependencias): planilla regular quincenal y mensual, décimo tercer mes por partida, horas extra, tablas legales versionadas y vista previa por API.

**No incluye todavía:** ciclo de la planilla (borrador → calculada → en revisión → aprobada → pagada) en pantalla, novedades, vacaciones, liquidaciones, comprobantes PDF, archivo ACH, reporte SIPE. La base de datos ya garantiza la inmutabilidad de planillas aprobadas (FRD-04).

## 3. Requisitos funcionales

| ID        | Requisito                                                                                                                                                                                                                                                                 | Estado | Verificación                                                                              |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------- |
| FR-PLA-01 | Aritmética decimal exacta (fracciones con `bigint`); un único redondeo por concepto.                                                                                                                                                                                      | ✅     | `packages/payroll-engine/src/lib/core.spec.ts`                                            |
| FR-PLA-02 | Salario del período: mensual ÷ 2 (quincenal) o mensual; descuento de días no remunerados a mensual ÷ 30; nunca negativo.                                                                                                                                                  | ✅     | `legal-cases.spec.ts`                                                                     |
| FR-PLA-03 | CSS colaborador 9.75% y Seguro Educativo 1.25% sobre las bases correspondientes.                                                                                                                                                                                          | ✅     | `legal-cases.spec.ts`                                                                     |
| FR-PLA-04 | ISR por proyección anual (salario × 13) y retención proporcional; impuesto marginal sobre ingresos extra.                                                                                                                                                                 | ✅     | `legal-cases.spec.ts`, `core.spec.ts`                                                     |
| FR-PLA-05 | Aportes patronales: CSS 13.25%, Seguro Educativo 1.50% y riesgos profesionales a la tasa de la empresa.                                                                                                                                                                   | ✅     | `legal-cases.spec.ts`                                                                     |
| FR-PLA-06 | Otras deducciones (préstamos, acreedores) con detalle.                                                                                                                                                                                                                    | ✅     | `legal-cases.spec.ts`                                                                     |
| FR-PLA-07 | Cada línea guarda base, tasa, fórmula legible y versión de la tabla legal; el resultado guarda las versiones usadas.                                                                                                                                                      | ✅     | `legal-cases.spec.ts`                                                                     |
| FR-PLA-08 | Alertas: salario bajo el mínimo (si se indica), neto negativo, período sin ingresos.                                                                                                                                                                                      | ✅     | `legal-cases.spec.ts`                                                                     |
| FR-PLA-09 | Décimo tercer mes: partidas 16 dic–15 abr, 16 abr–15 ago y 16 ago–15 dic; monto = ingresos computables ÷ 12; CSS 7.25% / 10.75%; sin Seguro Educativo; ISR proporcional; provisión del período.                                                                           | ✅     | `legal-cases.spec.ts`                                                                     |
| FR-PLA-10 | Horas extra con recargo por tipo (diurna 25%, nocturna 50%, mixta prolongada a nocturna 75%) sobre la tarifa por hora.                                                                                                                                                    | ✅     | `packages/payroll-engine/src/lib/overtime.spec.ts`                                        |
| FR-PLA-11 | Recalcular con las mismas tablas da exactamente el mismo resultado.                                                                                                                                                                                                       | ✅     | `legal-cases.spec.ts` («determinism»)                                                     |
| FR-PLA-12 | Vista previa del cálculo por API (`POST /api/v1/payroll/preview/regular` y `/decimo`).                                                                                                                                                                                    | ✅     | `apps/api/src/payroll/payroll.controller.spec.ts`                                         |
| FR-PLA-13 | Ciclo de planilla, novedades, comprobantes, ACH y SIPE: especificados en FRD-05 y FRD-08.                                                                                                                                                                                 | ⏳     | PRD                                                                                       |
| FR-PLA-14 | Publicar una versión de tabla como borrador, probarla contra planillas de muestra (resultado esperado al centavo) y activarla; avisar a los administradores de las empresas afectadas con un resumen del impacto. Hoy existe el estado `draft` / `active`, sin ese flujo. | ⏳     | PRD «Tablas legales versionadas»                                                          |
| FR-PLA-15 | Tablas legales que faltan: salario mínimo por región y actividad, escala de indemnización (art. 225), tipos de ausencia, días feriados y recargos de domingo y feriado.                                                                                                   | ⏳     | PRD «Tablas legales versionadas», [#5](../open-questions.md), [#18](../open-questions.md) |

## 4. Tablas legales

Cada tabla es una lista de versiones con `vigente desde`, `vigente hasta` (o abierta), estado (`draft` / `active`) y fuente legal. El motor elige la versión activa vigente en la **fecha del período** (fin de la quincena; en el décimo, la fecha de pago); si no hay ninguna o hay dos superpuestas, falla con un error explícito.

| Tabla             | Versión vigente  | Contenido                                                                |
| ----------------- | ---------------- | ------------------------------------------------------------------------ |
| `css`             | CSS 2025-04      | 9.75% / 13.25%; décimo 7.25% / 10.75% (Ley 462 de 2025)                  |
| `seguroEducativo` | SE 2026          | 1.25% / 1.50%                                                            |
| `isr`             | ISR 2026         | 0% hasta B/. 11,000; 15% hasta B/. 50,000; B/. 5,850 + 25% del excedente |
| `decimo`          | Décimo 2026      | Partidas, fechas de pago, divisor 12                                     |
| `overtime`        | Horas extra 2026 | Recargos por tipo                                                        |

Las tablas se siembran en `legal_table_versions`; la aplicación solo puede leerlas, y solo el rol de base de datos de Soporte puede modificarlas.

## 5. Reglas de negocio

- **RN-PLA-01** Redondeo a dos decimales, medio centavo hacia arriba, por concepto; totales a partir de las líneas ya redondeadas, para que comprobante, reporte y ACH coincidan. Pendiente de confirmar ([#1](../open-questions.md)).
- **RN-PLA-02** Ningún monto usa punto flotante.

## 6. Casos legales (suite de aceptación)

`packages/payroll-engine/src/lib/legal-cases.spec.ts` contiene la 1ª quincena de diciembre de 2026 de los mockups (8 colaboradores), el comprobante de Carlos Pérez con préstamo y aportes patronales, y la 3ª partida del décimo de María González. Ejemplo: salario 1,850.00 → quincena 925.00, CSS 90.19, SE 11.56, ISR 75.29, neto 747.96.

Antes del piloto, estos casos deben ser firmados por el abogado laboral y el asesor fiscal ([#2](../open-questions.md)–[#7](../open-questions.md)).
