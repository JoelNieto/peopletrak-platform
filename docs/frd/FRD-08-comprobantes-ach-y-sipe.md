# FRD-08 · Salidas: comprobantes, ACH, SIPE y reportes

> **Estado: parcial.** Comprobantes y archivo ACH construidos (21 dic 2026); SIPE y reportes internos pendientes. Los requisitos pasan a ✅ a medida que se construyen y prueban.

## 1. Propósito

Que cada planilla aprobada produzca, sin reingresar datos, lo necesario para pagar y declarar: un comprobante por colaborador, el archivo ACH para el banco y, al cierre del mes, los datos para el SIPE de la CSS (PRD: «Salidas: comprobantes, ACH y SIPE»).

## 2. Alcance

**Incluye:** comprobantes de pago en PDF (individual y ZIP), archivo ACH con layout por banco, reporte mensual para el SIPE, reportes internos en pantalla y Excel, auditoría de descargas.

**Ya existe:** el catálogo de bancos (RN-COL-03), la cuenta bancaria cifrada de cada colaborador (FRD-02), y la cuenta de origen y el logo de la empresa (FR-EMP-04, FR-EMP-12).

**No incluye todavía:** el layout propio de cada banco (hoy un CSV genérico, [#31](../open-questions.md)), el reporte SIPE y los reportes internos.

**No incluye:** asientos contables, facturación electrónica, Planilla 03 / declaración anual de ISR (fuera del MVP).

## 3. Permisos

| Acción                                  | Permiso                                                                             |
| --------------------------------------- | ----------------------------------------------------------------------------------- |
| Ver y descargar comprobantes y reportes | `reportes.ver`                                                                      |
| Descargar el archivo ACH                | `planilla.aprobar`: lleva cuentas y cédulas completas ([#32](../open-questions.md)) |
| Descargar el reporte SIPE               | Por definir; se propone el mismo que el ACH                                         |

## 4. Requisitos funcionales

### Comprobantes

| ID        | Requisito                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Estado | Verificación                                                                                                                                                                                                      |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-COM-01 | Una planilla aprobada o pagada, regular o de décimo, da un comprobante PDF por colaborador: empresa (RUC, DV, número patronal), colaborador (cédula y cuenta enmascaradas), período y fecha de pago, ingresos y deducciones con su fórmula y tasa, neto y aportes patronales. Desde FRD-06, también los días de vacaciones pendientes al cierre (FR-VAC-07). `GET /payroll-runs/:runId/payslips/:employeeId`; un colaborador que no está en la planilla da `404 PAYSLIP_NOT_FOUND`. | 🟡     | `apps/api/src/payroll/outputs/payroll-outputs.e2e.spec.ts` «serves each payslip as a PDF, the same bytes every time (FR-COM-01, RN-SAL-03)»                                                                       |
| FR-COM-02 | El comprobante lleva el logo de la empresa (PNG o JPEG; si es WebP o no se puede leer, el nombre de la empresa en su lugar), la marca Peopletrak al pie y los montos `B/. 1,234.56`.                                                                                                                                                                                                                                                                                                | ✅     | `apps/api/src/payroll/outputs/payslip-pdf.ts`, payroll-outputs.e2e.spec.ts «still renders when the logo can not be decoded», recorrido del PDF con la planilla aprobada de desarrollo                             |
| FR-COM-03 | Descarga individual («Comprobante (PDF)» en el detalle de cada línea) y de todos en un ZIP con un PDF por colaborador («Comprobantes (ZIP)» en «Archivos de pago»).                                                                                                                                                                                                                                                                                                                 | ✅     | payroll-outputs.e2e.spec.ts «puts every payslip in a ZIP, one PDF per employee (FR-COM-03)», `apps/web/src/app/planillas/planilla.page.spec.ts` «downloads the payslips ZIP and one payslip from the line detail» |

### Archivo ACH

| ID        | Requisito                                                                                                                                                                                                                                                                                                                                                                                                                              | Estado | Verificación                                                                                                                                                                                                                                                                                 |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-ACH-01 | Una planilla aprobada o pagada da el archivo ACH («Archivo ACH» en «Archivos de pago»): una línea por colaborador con neto, con ruta y nombre del banco, cuenta, tipo, monto, nombre, cédula y la referencia «Planilla 1ª quincena de enero 2027». Sin la cuenta de la empresa da `409 ACH_NO_COMPANY_ACCOUNT`; con colaboradores sin cuenta, `409 ACH_MISSING_ACCOUNTS` con sus nombres; con netos negativos, `409 ACH_NEGATIVE_NET`. | ✅     | payroll-outputs.e2e.spec.ts «refuses the ACH file without the company account or with employees unpaid», «writes one payment per employee, adding up to the run net, audited with its hash (FR-ACH-01..03, FR-REP-02)», planilla.page.spec.ts «downloads the ACH file, or says why it can't» |
| FR-ACH-02 | El layout de cada banco es un dato (`AchLayout`: separador, encabezado, columnas, montos en centavos o decimales, códigos de tipo de cuenta), no código. Hoy solo existe el genérico CSV; el de cada banco se agrega al tener su especificación ([#31](../open-questions.md)).                                                                                                                                                         | 🟡     | `packages/catalogs/src/lib/ach.ts`, `packages/catalogs/src/lib/ach.spec.ts` «follows a layout given as data: delimiter, no header, cents, codes, cuts»                                                                                                                                       |
| FR-ACH-03 | El total del archivo debe cuadrar al centavo con el neto de la planilla; si no cuadra (`409 ACH_TOTAL_MISMATCH`) o falta alguien, no se genera.                                                                                                                                                                                                                                                                                        | ✅     | payroll-outputs.e2e.spec.ts «writes one payment per employee, adding up to the run net…»                                                                                                                                                                                                     |
| FR-ACH-04 | Las liquidaciones aprobadas generan su propio pago ACH (FRD-07).                                                                                                                                                                                                                                                                                                                                                                       | ⏳     | PRD «Liquidaciones»                                                                                                                                                                                                                                                                          |

### Reporte SIPE

| ID         | Requisito                                                                                                                                                      | Estado | Verificación               |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | -------------------------- |
| FR-SIPE-01 | Tras pagar las planillas del mes, se genera el reporte SIPE con salarios y cuotas por colaborador, incluidas las novedades (ingresos, salidas, incapacidades). | ⏳     | PRD «Salidas»              |
| FR-SIPE-02 | Los totales deben cuadrar con las planillas pagadas del mes; cualquier diferencia bloquea la generación.                                                       | ⏳     | PRD «Salidas», requisito 2 |
| FR-SIPE-03 | Formato: el archivo de carga que pida el SIPE o, si no hay carga masiva, un reporte para digitar.                                                              | ⏳     | PRD «Salidas»              |

### Reportes internos

| ID        | Requisito                                                                                                                                                                                                                           | Estado | Verificación                                                                                                    |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------- |
| FR-REP-01 | Resumen de planilla, costo patronal y provisiones de décimo y vacaciones, en pantalla y en Excel.                                                                                                                                   | ⏳     | PRD «Salidas»                                                                                                   |
| FR-REP-02 | Cada descarga de ACH o SIPE queda en la bitácora de auditoría con quién, cuándo y el hash del archivo. Hecho para el ACH (`payroll_run.ach_download` con nombre, SHA-256, pagos, total y layout, nunca las cuentas); falta el SIPE. | 🟡     | payroll-outputs.e2e.spec.ts «writes one payment per employee, adding up to the run net, audited with its hash…» |

## 5. Reglas de negocio

- **RN-SAL-01** Ningún comprobante ni archivo se genera desde una planilla que no esté aprobada o pagada: el API responde `409 RUN_NOT_APPROVED` y la pantalla no muestra «Archivos de pago». Verificación: payroll-outputs.e2e.spec.ts «gives nothing until the run is approved (RN-SAL-01)», planilla.page.spec.ts «appear only once the run is approved (RN-SAL-01)».
- **RN-SAL-02** Comprobante, ACH, SIPE y reportes usan los mismos montos redondeados de las líneas de la planilla (RN-PLA-01), así que siempre coinciden entre sí.
- **RN-SAL-03** Los archivos se generan a partir de la planilla aprobada, que es inmutable: volver a descargarlos da el mismo contenido, byte por byte (el PDF y el ZIP llevan como fecha la de aprobación). Verificación: payroll-outputs.e2e.spec.ts, los tres casos de descarga.
- **RN-SAL-04** Los números de ruta de los bancos viven en el catálogo (`achRoute`) y están por verificar contra la lista de ACH Panamá antes del primer pago real ([#30](../open-questions.md)); la auditoría guarda `routesVerified` en cada descarga.

## 6. Pendientes de definir

- Si el SIPE acepta carga masiva por archivo y con qué estructura (PRD «Preguntas abiertas»).
- Layouts ACH de los bancos de los primeros clientes ([#31](../open-questions.md)) y los números de ruta verificados ([#30](../open-questions.md)).
- Qué permiso exige descargar el SIPE.

## 7. Criterios de aceptación clave

1. El total del archivo ACH es igual al neto total de la planilla, al centavo.
2. El reporte SIPE no se genera si sus totales no cuadran con las planillas pagadas del mes.
3. No existe forma de descargar un comprobante, ACH o SIPE de una planilla sin aprobar.
4. Toda descarga de ACH o SIPE se puede rastrear hasta una persona, un momento y un archivo exacto.
