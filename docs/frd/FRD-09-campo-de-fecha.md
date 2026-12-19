# FRD-09 · Campo de fecha: escribir y elegir fechas en formato panameño

> **Estado: pendiente.** Este FRD especifica el componente antes de construirlo; sus requisitos pasan a ✅ a medida que se construyen y prueban. Mockup: `docs/design/key-pages/Campo-de-fecha.dc.html`.

## 1. Propósito

Las fechas deciden dinero: la fecha de ingreso fija la antigüedad, las vacaciones y la indemnización; las fechas de un período deciden qué se paga. Hoy los formularios usan el campo de fecha nativo del navegador, que muestra el formato del idioma del sistema (`mm/dd/yyyy` en un navegador en inglés). Una persona en Panamá que escribe `05/03/2026` pensando en el 5 de marzo puede guardar el 3 de mayo. El campo de fecha de Peopletrak muestra y acepta siempre `DD/MM/AAAA`, con meses en español, sin depender del navegador (guía de diseño: «Dates: `15 dic 2026`; in inputs `DD/MM/AAAA`»).

## 2. Alcance

**Incluye:** un componente de formulario `<pt-date-field>` con entrada por teclado en `DD/MM/AAAA`, calendario emergente, validación de fechas reales y de rango, accesibilidad con teclado y lector de pantalla, vista móvil, y su uso en las dos fechas de «Agregar colaborador». También la validación de fechas reales en la API.

**No incluye todavía:** el rango «desde–hasta» para vacaciones, ausencias y períodos de planilla (se especificará con FRD-06 y FRD-05 sobre este mismo componente); fechas con hora; los límites definitivos de cada campo ([#20](../open-questions.md)).

## 3. Requisitos funcionales

### Entrada por teclado

| ID        | Requisito                                                                                                                                                                                                                               | Estado | Verificación                                   |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ---------------------------------------------- |
| FR-FEC-01 | El campo muestra y acepta fechas como `DD/MM/AAAA` sin importar el idioma del navegador o del sistema; vacío, muestra la guía «DD/MM/AAAA».                                                                                             | ⏳     | Mockup `Campo-de-fecha.dc.html`                |
| FR-FEC-02 | Al escribir solo se aceptan dígitos y las barras se insertan solas (`15122026` → `15/12/2026`). Al pegar se aceptan `15/12/2026`, `15-12-2026`, `15.12.2026` y `2026-12-15`. Al salir del campo, `5/3/2026` se completa a `05/03/2026`. | ⏳     |                                                |
| FR-FEC-03 | Al salir del campo, una fecha incompleta muestra «Completa la fecha: DD/MM/AAAA.» y una imposible (`31/02/2026`, `29/02/2025`) muestra «Esa fecha no existe. Revisa el día y el mes.». El valor del formulario queda vacío.             | ⏳     |                                                |
| FR-FEC-04 | Fuera del rango del campo muestra «La fecha debe ser desde el 1 ene 1950.» o «La fecha debe ser hasta el 19 dic 2026.», con el límite en formato `15 dic 2026`.                                                                         | ⏳     | Límites por campo: [#20](../open-questions.md) |

### Calendario

| ID        | Requisito                                                                                                                                                                                                                                                         | Estado | Verificación                    |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------- |
| FR-FEC-05 | Un botón con ícono de calendario («Abrir calendario») abre el mes de la fecha elegida o, sin fecha, el mes actual. La semana empieza el lunes; encabezados «lu ma mi ju vi sá do»; título del mes «diciembre 2026», con botones «Mes anterior» y «Mes siguiente». | ⏳     | Mockup `Campo-de-fecha.dc.html` |
| FR-FEC-06 | Selectores de mes y año en el encabezado para llegar a fechas lejanas (fecha de nacimiento) sin pasar mes a mes.                                                                                                                                                  | ⏳     | Mockup `Campo-de-fecha.dc.html` |
| FR-FEC-07 | Hoy se marca con un borde; el día elegido, relleno con `primary`; los días fuera del rango del campo se ven atenuados y no se pueden elegir. Un botón «Hoy» elige la fecha de hoy si está dentro del rango.                                                       | ⏳     | Mockup `Campo-de-fecha.dc.html` |
| FR-FEC-08 | Elegir un día escribe la fecha en el campo, cierra el calendario y devuelve el foco al campo. Escape o un clic fuera lo cierran sin cambiar nada.                                                                                                                 | ⏳     |                                 |

### Accesibilidad y móvil

| ID        | Requisito                                                                                                                                                                                                                                                                                                                                    | Estado | Verificación                    |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------- |
| FR-FEC-09 | Teclado en el calendario, según el patrón de selector de fecha de WAI-ARIA: flechas mueven un día o una semana; RePág/AvPág un mes; Mayús + RePág/AvPág un año; Inicio/Fin al lunes o domingo de la semana; Intro o Espacio eligen; Escape cierra. Al abrir, el foco va al día elegido o a hoy.                                              | ⏳     |                                 |
| FR-FEC-10 | Lector de pantalla: el campo tiene etiqueta y una descripción con el formato («Formato DD/MM/AAAA»); el calendario es un diálogo con nombre («Elegir fecha de ingreso»); la cuadrícula es `role="grid"`; cada día se anuncia completo («lunes, 15 de diciembre de 2026») con su estado elegido o no disponible; el cambio de mes se anuncia. | ⏳     |                                 |
| FR-FEC-11 | En pantallas de menos de 600px el calendario se abre como panel inferior a todo el ancho, con días de al menos 44 × 44px; el campo usa `inputmode="numeric"` para mostrar el teclado numérico.                                                                                                                                               | ⏳     | Mockup `Campo-de-fecha.dc.html` |
| FR-FEC-12 | Mismo aspecto que los demás campos (`pt-input`: 40px, borde `input-border`, `radius-md`, anillo de foco), en tema claro y oscuro; con `prefers-reduced-motion` el calendario aparece sin animación.                                                                                                                                          | ⏳     | Mockup `Campo-de-fecha.dc.html` |

### Formularios y API

| ID        | Requisito                                                                                                                                                                                                                                             | Estado | Verificación                                                                     |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------- |
| FR-FEC-13 | Funciona con formularios reactivos de Angular (`ControlValueAccessor`): obligatorio, deshabilitado, tocado al salir, y errores con `pt-field-error`, `aria-invalid` y `aria-describedby` como los demás campos. Acepta `min` y `max` en `AAAA-MM-DD`. | ⏳     |                                                                                  |
| FR-FEC-14 | Reemplaza los campos nativos «Fecha de nacimiento» y «Fecha de ingreso» de «Agregar colaborador».                                                                                                                                                     | ⏳     | `apps/web/src/app/colaboradores/nuevo-colaborador.page.html` (hoy `type="date"`) |
| FR-FEC-15 | La API rechaza fechas imposibles con `400` y «Usa una fecha válida.». Hoy el esquema solo valida la forma `AAAA-MM-DD`, así que `2026-02-31` pasa la validación y llega a la base de datos.                                                           | ⏳     | `apps/api/src/employees/employees.schemas.ts` (`isoDate`)                        |

## 4. Reglas de negocio

- **RN-FEC-01** El valor del formulario y el que viaja a la API es siempre `AAAA-MM-DD` (o vacío), nunca el texto mostrado ni un objeto `Date`. Es el formato que ya espera la API (`employees.schemas.ts`).
- **RN-FEC-02** Una fecha es un día del calendario en Panamá: no se convierte a UTC ni lleva hora. «Hoy» es la fecha en `America/Panama`, así una fecha elegida a las 11 p. m. no se guarda como el día siguiente.
- **RN-FEC-03** Formatos: en campos se escribe `DD/MM/AAAA`; en textos de solo lectura (tablas, comprobantes, mensajes) se muestra `15 dic 2026`, como `fmtDate` en `apps/web/src/app/core/format.ts`. La importación desde Excel ya acepta `DD/MM/AAAA` (RN-IMP-01).
- **RN-FEC-04** Nunca se adivina el orden de día y mes: una entrada que no sea `DD/MM/AAAA` ni `AAAA-MM-DD` se rechaza, como la importación rechaza los montos ambiguos ([#19](../open-questions.md)).
- **RN-FEC-05** Cada uso del campo define su rango con `min` y `max`; los límites provisionales están en [#20](../open-questions.md).

## 5. Dónde se usa

| Ruta                   | Pantalla            | Campo                          | Rango (provisional, [#20](../open-questions.md)) |
| ---------------------- | ------------------- | ------------------------------ | ------------------------------------------------ |
| `/colaboradores/nuevo` | Agregar colaborador | Fecha de nacimiento (opcional) | 1 ene 1930 hasta hoy menos 14 años               |
| `/colaboradores/nuevo` | Agregar colaborador | Fecha de ingreso (obligatoria) | 1 ene 1950 hasta hoy más 90 días                 |

Usos próximos: fecha de salida en liquidaciones (FRD-07), fecha de pago real de una planilla (FRD-05) y el rango de vacaciones y ausencias (FRD-06).

## 6. Criterios de aceptación clave

1. Con el navegador en inglés (`en-US`), escribir `05/03/2026` guarda el 5 de marzo: la API recibe `2026-03-05`.
2. `31/02/2026` nunca llega a guardarse: el campo muestra el error y, si se envía a la API directamente, responde `400`.
3. Una fecha elegida a las 11 p. m. hora de Panamá se guarda con ese mismo día.
4. Todo el flujo (abrir, moverse, elegir, cerrar) se puede hacer solo con teclado y un lector de pantalla anuncia cada día completo.
