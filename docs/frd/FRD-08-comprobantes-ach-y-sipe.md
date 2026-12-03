# FRD-08 · Salidas: comprobantes, ACH, SIPE y reportes

> **Estado: pendiente.** Este FRD especifica el módulo a partir del PRD; sus requisitos pasan a ✅ a medida que se construyen y prueban.

## 1. Propósito

Que cada planilla aprobada produzca, sin reingresar datos, lo necesario para pagar y declarar: un comprobante por colaborador, el archivo ACH para el banco y, al cierre del mes, los datos para el SIPE de la CSS (PRD: «Salidas: comprobantes, ACH y SIPE»).

## 2. Alcance

**Incluye:** comprobantes de pago en PDF (individual y ZIP), archivo ACH con layout por banco, reporte mensual para el SIPE, reportes internos en pantalla y Excel, auditoría de descargas.

**Ya existe:** el catálogo de bancos (RN-COL-03) y la cuenta bancaria cifrada de cada colaborador (FRD-02).

**No incluye:** asientos contables, facturación electrónica, Planilla 03 / declaración anual de ISR (fuera del MVP). Requiere de FRD-02 la cuenta de origen y el logo de la empresa, hoy pendientes.

## 3. Permisos

| Acción                                     | Permiso                                             |
| ------------------------------------------ | --------------------------------------------------- |
| Ver y descargar comprobantes y reportes    | `reportes.ver`                                      |
| Descargar el archivo ACH y el reporte SIPE | Por definir (contienen cuentas y cédulas completas) |

## 4. Requisitos funcionales

### Comprobantes

| ID        | Requisito                                                                                                                                                                               | Estado | Verificación  |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------- |
| FR-COM-01 | Al aprobar una planilla se genera un comprobante PDF por colaborador: empresa, colaborador, período, ingresos, deducciones con su tasa, aportes patronales, neto y saldo de vacaciones. | ⏳     | PRD «Salidas» |
| FR-COM-02 | El comprobante lleva la marca Peopletrak y el logo de la empresa, y usa el formato de montos `B/. 1,234.56`.                                                                            | ⏳     | PRD «Salidas» |
| FR-COM-03 | Descarga individual y de todos los comprobantes de una planilla en un ZIP.                                                                                                              | ⏳     | PRD «Salidas» |

### Archivo ACH

| ID        | Requisito                                                                                                                             | Estado | Verificación               |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------ | -------------------------- |
| FR-ACH-01 | Al aprobar se genera el archivo ACH: una línea por colaborador con banco, tipo y número de cuenta, monto y referencia.                | ⏳     | PRD «Salidas»              |
| FR-ACH-02 | El layout de cada banco se guarda como datos, no en código; el MVP arranca con los 2 o 3 bancos más usados por los primeros clientes. | ⏳     | PRD «Salidas», requisito 1 |
| FR-ACH-03 | El total del archivo debe cuadrar con el neto de la planilla; si no cuadra, no se genera.                                             | ⏳     | PRD «Salidas»              |
| FR-ACH-04 | Las liquidaciones aprobadas generan su propio pago ACH (FRD-07).                                                                      | ⏳     | PRD «Liquidaciones»        |

### Reporte SIPE

| ID         | Requisito                                                                                                                                                      | Estado | Verificación               |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | -------------------------- |
| FR-SIPE-01 | Tras pagar las planillas del mes, se genera el reporte SIPE con salarios y cuotas por colaborador, incluidas las novedades (ingresos, salidas, incapacidades). | ⏳     | PRD «Salidas»              |
| FR-SIPE-02 | Los totales deben cuadrar con las planillas pagadas del mes; cualquier diferencia bloquea la generación.                                                       | ⏳     | PRD «Salidas», requisito 2 |
| FR-SIPE-03 | Formato: el archivo de carga que pida el SIPE o, si no hay carga masiva, un reporte para digitar.                                                              | ⏳     | PRD «Salidas»              |

### Reportes internos

| ID        | Requisito                                                                                              | Estado | Verificación               |
| --------- | ------------------------------------------------------------------------------------------------------ | ------ | -------------------------- |
| FR-REP-01 | Resumen de planilla, costo patronal y provisiones de décimo y vacaciones, en pantalla y en Excel.      | ⏳     | PRD «Salidas»              |
| FR-REP-02 | Cada descarga de ACH o SIPE queda en la bitácora de auditoría con quién, cuándo y el hash del archivo. | ⏳     | PRD «Salidas», requisito 4 |

## 5. Reglas de negocio

- **RN-SAL-01** Ningún comprobante ni archivo se genera desde una planilla que no esté aprobada.
- **RN-SAL-02** Comprobante, ACH, SIPE y reportes usan los mismos montos redondeados de las líneas de la planilla (RN-PLA-01), así que siempre coinciden entre sí.
- **RN-SAL-03** Los archivos se generan a partir de la planilla aprobada, que es inmutable: volver a descargarlos da el mismo contenido.

## 6. Pendientes de definir

- Si el SIPE acepta carga masiva por archivo y con qué estructura (PRD «Preguntas abiertas»).
- Bancos y layouts ACH de los primeros clientes (PRD «Preguntas abiertas»).
- Qué permiso exige descargar ACH y SIPE, que incluyen cuentas bancarias y cédulas completas (el rol Consulta hoy no ve datos sensibles).

## 7. Criterios de aceptación clave

1. El total del archivo ACH es igual al neto total de la planilla, al centavo.
2. El reporte SIPE no se genera si sus totales no cuadran con las planillas pagadas del mes.
3. No existe forma de descargar un comprobante, ACH o SIPE de una planilla sin aprobar.
4. Toda descarga de ACH o SIPE se puede rastrear hasta una persona, un momento y un archivo exacto.
