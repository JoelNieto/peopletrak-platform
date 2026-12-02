# Peopletrak — PRD del MVP

Dec 2, 2026 · @Joel Nieto

## Resumen y visión

Peopletrak es una plataforma SaaS de planilla y RR. HH. para pequeñas empresas panameñas (5–50 colaboradores). Calcula la planilla conforme a la ley — CSS, Seguro Educativo, ISR, décimo tercer mes, vacaciones y liquidaciones — y genera lo necesario para pagar y declarar: comprobantes de pago, archivo ACH para el banco y reporte SIPE para la CSS.

**Visión:** que quien lleva la planilla en una pequeña empresa la cierre en menos de 30 minutos por quincena, sin hojas de cálculo y con la certeza de cumplir la ley.

**Principios de producto**

- **Cada línea, en orden.** Todo monto muestra cómo se calculó: base, tasa vigente y norma aplicada.
- **La ley vive en datos, no en código.** Tasas y tablas legales tienen fecha de vigencia; un cambio de ley no requiere un despliegue.
- **Configuración mínima.** Una empresa nueva debe poder correr su primera planilla el mismo día.
- **Nada se borra.** Planillas aprobadas son inmutables; las correcciones son ajustes trazables.

## Problema y oportunidad

Las pequeñas empresas panameñas llevan la planilla en hojas de cálculo o la delegan a un contador externo, y cada cambio de ley las expone a errores y multas. La reforma de la CSS (Ley 462 de 2025) sube la cuota patronal de forma escalonada hasta 2029, así que las tasas seguirán cambiando durante la vida del producto.

**Dolores principales**

- **Cálculos frágiles.** Fórmulas copiadas de quincena en quincena; un error en ISR o CSS se arrastra meses.
- **Prestaciones difíciles.** Décimo tercer mes, vacaciones proporcionales y liquidaciones se calculan a mano y generan reclamos ante el MITRADEL.
- **Trabajo duplicado.** Los mismos datos se reingresan en el SIPE de la CSS, en el banco y en los comprobantes.
- **Sin trazabilidad.** No queda registro de quién cambió un salario o aprobó un pago.

**Oportunidad:** un producto local, en español panameño, con la ley panameña como núcleo — no una adaptación de un sistema extranjero — y precio accesible para empresas de 5 a 50 colaboradores.

## Usuarios, roles y permisos

El MVP tiene cuatro roles con control de acceso basado en roles (RBAC); los colaboradores no inician sesión hasta la fase de autoservicio.

| Rol | Quién es | Alcance | Puede |
| --- | --- | --- | --- |
| Administrador de organización | Dueño o gerente | Todas las empresas del tenant | Crear empresas, invitar usuarios, asignar roles, aprobar planillas y liquidaciones, ver todo |
| RR. HH. / Planilla | Encargado de planilla o contador interno | Empresas asignadas | Gestionar colaboradores, ausencias y vacaciones; preparar y calcular planillas; preparar liquidaciones |
| Consulta | Contador externo, auditor | Empresas asignadas | Ver y descargar reportes y comprobantes; sin cambios |
| Soporte Peopletrak | Equipo de desarrollo y soporte | Todos los tenants (cross-tenant) | Sembrar datos, actualizar tablas legales, acceder a un tenant para soporte; cada acceso queda auditado |

**Reglas**

- Separación de funciones: quien calcula una planilla puede ser distinto de quien la aprueba. En empresas de una sola persona, el administrador puede hacer ambas cosas y queda registrado.
- El acceso de Soporte a un tenant requiere un motivo y se muestra al administrador de la organización.
- Los permisos se definen por acción (p. ej. `planilla.aprobar`) para poder crear roles personalizados después sin migrar datos.

## Alcance del MVP

El MVP cubre el ciclo completo de una pequeña empresa con contratos por tiempo indefinido: alta del colaborador, planilla, décimo, vacaciones, liquidación y los archivos para pagar y declarar.

| Área | Entra en el MVP | Fuera del MVP |
| --- | --- | --- |
| Contratos | Tiempo indefinido | Definido, por obra, temporales, aprendices |
| Planilla | Quincenal y mensual; salario fijo, horas extra, bonificaciones y descuentos manuales | Comisiones calculadas, turnos, integración con reloj de marcación |
| Deducciones de ley | CSS, Seguro Educativo, ISR | Planilla 03 / declaración anual de ISR ante la DGI |
| Otras deducciones | Préstamos, acreedores y descuentos recurrentes con saldo | Embargos con prelación compleja, pensiones alimenticias con oficio judicial |
| Décimo tercer mes | Tres partidas (15 abr, 15 ago, 15 dic) y proporcional en liquidación | — |
| Vacaciones y ausencias | Saldos, registro, aprobación por RR. HH., efecto en planilla | Solicitudes hechas por el colaborador |
| Liquidaciones | Renuncia, despido justificado e injustificado, mutuo acuerdo | Fondo de cesantía (cálculo de aportes), reintegros por fallo judicial |
| Salidas | Comprobantes PDF, archivo ACH, reporte para SIPE | Contabilidad (asientos), facturación electrónica |
| Usuarios | Administradores, RR. HH., consulta, soporte | Autoservicio del colaborador (fase 2) |
| Plataforma | Web (Angular), español, B/. | App móvil, inglés, multimoneda |

## Organizaciones, empresas y colaboradores

Un tenant es una **organización** que agrupa una o varias **empresas** (cada una con su RUC y número patronal de la CSS); cada **colaborador** pertenece a exactamente una empresa.

**Empresa — datos requeridos**

- Razón social, RUC y DV, número patronal CSS, actividad económica y tasa de riesgo profesional asignada por la CSS.
- Frecuencia de pago (quincenal o mensual) y calendario de cortes.
- Cuenta bancaria de origen y banco para el archivo ACH.
- Logo y datos de contacto para los comprobantes.

**Colaborador — datos requeridos**

- Identidad: nombre, cédula o pasaporte, número de seguro social, fecha de nacimiento, sexo, nacionalidad.
- Contrato: fecha de ingreso, cargo, departamento, tipo de contrato (indefinido en el MVP), jornada, salario mensual o por hora.
- Pago: banco, tipo y número de cuenta.
- ISR: dependientes y deducciones declaradas que afecten la retención (a validar con el asesor fiscal; ver Preguntas abiertas).

**Requisitos**

1. Alta individual y por importación de Excel/CSV con validación por fila (cédula, cuenta, salario).
2. Historial de cambios de salario y cargo con fecha de vigencia; los cálculos usan el valor vigente en cada período.
3. Baja del colaborador solo a través de una liquidación aprobada; el expediente se conserva.
4. Un colaborador no puede existir en dos empresas; un traslado entre empresas del mismo tenant es una baja y una alta enlazadas.
5. Datos sensibles (cédula, cuenta bancaria, salario) visibles solo para roles con permiso y enmascarados en listados.

## Cálculo de planilla

Cada planilla calcula, por colaborador, ingresos del período menos CSS, Seguro Educativo, ISR y otras deducciones, y registra los aportes patronales; cada línea guarda la base, la tasa y la versión de la tabla legal usada.

**Tasas vigentes al 2 dic 2026** (se cargan como datos con fecha de vigencia, ver Tablas legales)

| Concepto | Colaborador | Empleador | Nota |
| --- | --- | --- | --- |
| CSS (salario ordinario) | 9.75% | 13.25% | La cuota patronal sube de forma escalonada por la Ley 462 de 2025; 13.25% vigente hasta feb 2027 ([Infobae](https://www.infobae.com/panama/2026/07/14/aumenta-la-morosidad-con-la-css-empleadores-en-panama-adeudan-mas-de-301-millones/)) |
| Seguro Educativo | 1.25% | 1.50% | No aplica al décimo tercer mes ([Softland](https://softland.com/pa/decimo-tercer-mes-panama-guia/)) |
| Riesgos profesionales | — | Según actividad | Tasa asignada por la CSS a cada empresa |
| ISR | Según tabla anual | — | 0% hasta B/. 11,000; 15% del excedente hasta B/. 50,000; B/. 5,850 + 25% del excedente sobre B/. 50,000 ([PwC](https://taxsummaries.pwc.com/panama/individual/taxes-on-personal-income)) |

**Ciclo de una planilla**

1. **Borrador** — se crea para un período; toma colaboradores activos, salarios vigentes, ausencias aprobadas y novedades (horas extra, bonos, descuentos).
2. **Calculada** — el motor calcula; se muestran diferencias contra la planilla anterior y alertas (cuenta bancaria faltante, salario bajo el mínimo, neto negativo).
3. **En revisión** — RR. HH. la envía; el aprobador puede devolverla a borrador con comentario.
4. **Aprobada** — inmutable; se generan comprobantes y archivo ACH.
5. **Pagada** — se marca con la fecha de pago real; alimenta el reporte SIPE del mes.

**Requisitos del motor**

- Salario del período: mensual ÷ 2 en quincenal; prorrateo por días en ingresos, salidas y ausencias no remuneradas.
- Horas extra con los recargos del Código de Trabajo, cargados como tabla de recargos.
- ISR por proyección anual (incluye el décimo) y retención repartida en los pagos del año; el método exacto se valida con un asesor fiscal antes del lanzamiento.
- Redondeo a dos decimales por concepto, con la misma regla en cálculo, comprobante y archivos.
- Cálculo determinista y reproducible: recalcular una planilla aprobada con sus versiones de tablas da el mismo resultado al centavo.
- Correcciones después de aprobar: solo como ajuste en la siguiente planilla, enlazado a la original.

## Décimo tercer mes

El décimo se calcula como un día de sueldo por cada doce días trabajados, se paga en tres partidas (15 de abril, 15 de agosto y 15 de diciembre) y lleva CSS reducida sin Seguro Educativo.

| Partida | Período que cubre | Fecha de pago |
| --- | --- | --- |
| Primera | 16 dic – 15 abr | 15 abr |
| Segunda | 16 abr – 15 ago | 15 ago |
| Tercera | 16 ago – 15 dic | 15 dic |

**Requisitos**

1. Monto de cada partida = ingresos computables del período ÷ 12. Los ingresos computables incluyen salario, horas extra y comisiones; qué conceptos entran se marca por tipo de ingreso (configurable, con valores por defecto de ley).
2. Deducciones: CSS 7.25% colaborador y 10.75% empleador; sin Seguro Educativo; ISR según la proyección anual ([Softland](https://softland.com/pa/decimo-tercer-mes-panama-guia/)).
3. Se genera como una planilla especial con el mismo ciclo (borrador → aprobada → pagada), comprobantes y ACH propios.
4. Provisión mensual visible por colaborador para que la empresa vea el pasivo acumulado.
5. En una liquidación se paga la parte proporcional desde el inicio del período en curso.

Las fechas de los períodos y las tasas se guardan como tabla legal para poder ajustarlas sin desplegar código.

## Vacaciones y ausencias

Cada colaborador acumula 30 días de vacaciones por cada 11 meses continuos de trabajo (un día por cada 11 trabajados, art. 54 del Código de Trabajo); RR. HH. registra y aprueba vacaciones y ausencias, y su efecto llega solo a la planilla ([MITRADEL](https://mitradel.gob.pa/wp-content/uploads/2019/12/Boletín.pdf)).

**Vacaciones**

1. Saldo por colaborador: días generados, tomados, pendientes y próxima fecha en que completa un período.
2. Pago de vacaciones sobre el salario promedio de los últimos 11 meses o el último salario, el que resulte más favorable al trabajador; se paga al inicio del descanso.
3. Vacaciones fraccionadas o acumuladas, con alerta cuando el colaborador se acerca al máximo acumulable.
4. Calendario por empresa que muestra quién está de vacaciones y quién lo estará.

**Ausencias**

| Tipo | Remunerada por | Efecto en planilla |
| --- | --- | --- |
| Incapacidad (certificado CSS) | Empleador los primeros días, luego la CSS, según el certificado | Días a cargo de la CSS no se pagan en planilla |
| Licencia de maternidad | CSS | Sin salario en planilla durante la licencia |
| Licencia sin sueldo | — | Descuento de los días |
| Permisos remunerados (duelo, matrimonio, etc.) | Empleador | Sin descuento |
| Ausencia injustificada | — | Descuento de los días |

Los tipos de ausencia, sus reglas de pago y los días con derecho se cargan como tabla legal; los detalles de cada tipo se validan con el asesor laboral antes del lanzamiento.

## Liquidaciones e indemnizaciones

Una liquidación cierra la relación laboral: calcula los conceptos que corresponden según el motivo de terminación, pasa por aprobación y da de baja al colaborador.

| Concepto | Renuncia | Despido justificado | Despido injustificado | Mutuo acuerdo |
| --- | --- | --- | --- | --- |
| Salario pendiente | Sí | Sí | Sí | Sí |
| Vacaciones vencidas y proporcionales (art. 54) | Sí | Sí | Sí | Sí |
| Décimo tercer mes proporcional | Sí | Sí | Sí | Sí |
| Prima de antigüedad, 1 semana por año (art. 224) | Sí | Sí | Sí | Sí |
| Indemnización (art. 225) | No | No | Sí | Según acuerdo |
| Preaviso (art. 222) | Si el colaborador no lo dio, puede descontarse | No | Según caso | Según acuerdo |

**Requisitos**

1. Asistente en tres pasos: motivo y fecha de salida → revisión de cada concepto con su fórmula, base salarial y años de servicio → aprobación.
2. Base salarial: el sistema calcula los promedios que la ley pide (últimos 6 meses, último mes, últimos 11 meses según el concepto) y usa el más favorable al trabajador donde la ley lo indica.
3. La escala de indemnización del art. 225 se carga como tabla legal (semanas por año según tramos de antigüedad), no en código.
4. Prima e indemnización se calculan con o sin fondo de cesantía; el MVP registra si la empresa tiene fondo, pero no calcula sus aportes trimestrales.
5. Genera un documento de liquidación en PDF para firma y un pago por ACH.
6. Al aprobarse, el colaborador pasa a inactivo; su expediente y comprobantes siguen disponibles.

Todas las reglas de esta sección se validan con un abogado laboral antes del lanzamiento; las liquidaciones son la principal fuente de reclamos ante el MITRADEL ([Ley 44 de 1995](https://docs.panama.justia.com/federales/leyes/44-de-1995-aug-14-1995.pdf)).

## Salidas: comprobantes, ACH y SIPE

Cada planilla aprobada produce tres salidas: un comprobante PDF por colaborador, un archivo ACH para el banco y, al cierre del mes, los datos para declarar la planilla en el SIPE de la CSS.

| Salida | Cuándo | Contenido | Formato |
| --- | --- | --- | --- |
| Comprobante de pago | Al aprobar | Empresa, colaborador, período, ingresos, deducciones con tasa, aportes patronales, neto, saldo de vacaciones | PDF con la marca Peopletrak y el logo de la empresa; descarga individual y ZIP |
| Archivo ACH | Al aprobar | Una línea por colaborador: banco, tipo y número de cuenta, monto, referencia | Plantilla por banco (layout configurable); se valida que el total cuadre con la planilla |
| Reporte SIPE | Mensual, tras pagar | Salarios y cuotas del mes por colaborador, incluidas novedades (ingresos, salidas, incapacidades) | Archivo con la estructura que pide el SIPE para carga, o reporte para digitar si no hay carga masiva |
| Reportes internos | Siempre | Resumen de planilla, costo patronal, provisiones de décimo y vacaciones | Pantalla + Excel |

**Requisitos**

1. Layouts de ACH como datos por banco; el MVP arranca con los 2–3 bancos más usados por los primeros clientes.
2. El reporte SIPE se genera con los totales cuadrados contra las planillas pagadas del mes; las diferencias bloquean la generación.
3. Ningún archivo se genera desde una planilla no aprobada.
4. Cada descarga de ACH o SIPE queda auditada (quién, cuándo, hash del archivo).

El SIPE es la plataforma de la CSS para presentar la planilla mensual y reportar salarios ([Telemetro](https://www.telemetro.com/nacionales/sipe-la-css-que-es-y-quienes-lo-utilizan-la-caja-seguro-social-n5997013)); el formato exacto de carga se confirma con la CSS o un cliente piloto.

## Tablas legales versionadas

Toda regla que la ley puede cambiar vive en tablas con fecha de vigencia, globales para todos los tenants; en el MVP las actualiza manualmente el equipo de Peopletrak con el rol de Soporte.

| Tabla | Contenido | Ejemplo de cambio esperado |
| --- | --- | --- |
| Cuotas CSS | % colaborador y empleador para salario ordinario y décimo | Próximos aumentos escalonados de la cuota patronal (Ley 462) |
| Seguro Educativo | % colaborador y empleador | — |
| Tramos de ISR | Límites, tasa e impuesto fijo por tramo | Reforma fiscal |
| Décimo tercer mes | Períodos, fechas de pago, conceptos computables | — |
| Recargos de horas extra | % por tipo (diurna, nocturna, domingo, feriado) | — |
| Salario mínimo | Monto por región y actividad | Decreto bienal |
| Escala de indemnización | Semanas por año según tramos (art. 225) | — |
| Tipos de ausencia | Quién paga, días con derecho | — |
| Días feriados | Fechas nacionales | Anual |

**Requisitos**

1. Cada fila tiene `vigente_desde` y `vigente_hasta`; el motor elige la versión por la fecha del período, no por la fecha de cálculo.
2. Una tabla nueva se publica como borrador, se prueba contra planillas de muestra (resultado esperado al centavo) y luego se activa.
3. Cada planilla guarda la versión de cada tabla que usó.
4. Un cambio de tabla notifica a los administradores de las empresas afectadas con un resumen del impacto.
5. Fase 2: edición desde un panel interno sin intervención de desarrollo.

## Requisitos no funcionales

Peopletrak maneja salarios, cédulas y cuentas bancarias de varias empresas en una sola instancia, así que el aislamiento entre tenants y la auditoría son requisitos de lanzamiento, no mejoras.

| Área | Requisito |
| --- | --- |
| Multi-tenant | Una instancia y una base PostgreSQL; cada fila lleva `organization_id`; aislamiento con Row-Level Security además del filtro en la capa de servicio; pruebas automáticas que intentan leer datos de otro tenant |
| Autenticación | Better Auth con JWT Bearer; MFA obligatorio para Administrador y Soporte; sesiones con expiración y revocación |
| Autorización | RBAC por acción y por empresa; verificado en el backend en cada endpoint |
| Datos sensibles | Cifrado en reposo y en tránsito (TLS 1.2+); cédula y cuenta bancaria cifradas a nivel de campo; enmascaradas en UI y logs |
| Auditoría | Servicio no bloqueante que registra quién, qué, cuándo, antes/después en cambios de salario, cuentas, planillas, tablas legales y accesos de Soporte; inmutable y consultable por el administrador |
| API | REST con envelope; listados paginados en backend; entidad única sin envelope de lista; contrato OpenAPI/Swagger |
| Rendimiento | Calcular una planilla de 50 colaboradores en < 5 s; listados en < 500 ms (p95) |
| Disponibilidad | 99.5% mensual; respaldos diarios con prueba de restauración trimestral; RPO 24 h, RTO 4 h |
| Exactitud | Suite de casos de prueba legales (planillas de muestra con resultado esperado al centavo) que corre en cada cambio del motor o de las tablas |
| Retención | Planillas, comprobantes y liquidaciones conservados al menos el plazo que exige la ley laboral y fiscal (a confirmar) |
| UX | Sistema de diseño Peopletrak; WCAG 2.1 AA; estados de carga, vacío y error en todas las vistas |
| Idioma y formato | Español (Panamá), B/. 1,234.56, fechas DD/MM/AAAA, zona horaria America/Panama |

## Métricas de éxito

El MVP funciona si las empresas piloto cierran su planilla rápido, sin errores legales y sin volver a la hoja de cálculo. Los valores objetivo son propuestas iniciales para ajustar con los pilotos.

| Métrica | Objetivo | Cómo se mide |
| --- | --- | --- |
| Tiempo de cierre de una quincena | < 30 min | Desde crear el borrador hasta aprobar |
| Primera planilla tras el registro | Mismo día | Tiempo desde el alta de la empresa |
| Errores de cálculo reportados | 0 en CSS, SE e ISR | Tickets de soporte etiquetados como cálculo |
| Planillas corregidas con ajuste | < 5% | Ajustes ÷ planillas aprobadas |
| Retención de empresas piloto | ≥ 80% a 3 meses | Empresas con planilla aprobada en el mes |
| Uso de salidas | ≥ 90% de planillas con ACH descargado | Eventos de descarga |

## Riesgos y preguntas abiertas

El mayor riesgo es legal: un cálculo mal interpretado se repite en todas las empresas a la vez. Se mitiga con validación profesional y una suite de casos esperados.

| Riesgo | Impacto | Mitigación |
| --- | --- | --- |
| Interpretación legal incorrecta (ISR, liquidaciones, ausencias) | Alto: multas y reclamos para los clientes | Revisión por abogado laboral y asesor fiscal; casos de prueba firmados por ellos |
| Cambios de ley frecuentes (Ley 462 escalonada) | Medio | Tablas versionadas; monitoreo de Gaceta Oficial y comunicados de la CSS |
| Formatos de ACH y SIPE poco documentados | Medio: bloquea la salida | Conseguir layouts con bancos y un cliente piloto antes de construir |
| Fuga de datos entre tenants | Alto | RLS + pruebas automáticas de aislamiento + auditoría |
| Clientes pequeños sin datos limpios | Medio: onboarding lento | Importación con validación por fila y plantilla de Excel |

**Preguntas abiertas**

- [ ] Método exacto de retención de ISR por quincena y tratamiento de dependientes y deducciones.
- [ ] Escala completa del art. 225 y base salarial de cada concepto de liquidación.
- [ ] Reglas de pago por tipo de incapacidad y licencia.
- [ ] ¿El SIPE acepta carga masiva por archivo? ¿Con qué estructura?
- [ ] Bancos y layouts ACH para los primeros clientes.
- [ ] Plazo legal de conservación de registros de planilla.
- [ ] Modelo de precios (por colaborador, por empresa, por plan).

## Fases y hoja de ruta

El MVP se construye en tres fases; el piloto empieza cuando la planilla quincenal está lista y validada, y el lanzamiento general cuando los pilotos cierran sus quincenas sin errores.

&#91;embedded content: hoja de ruta · 4 fases, 2 compuertas\]

Las fechas se fijan al estimar cada fase. Las compuertas son criterios, no fechas: el piloto arranca con los casos legales firmados por el abogado laboral y el asesor fiscal; el lanzamiento, cuando 3 empresas piloto cierran 2 quincenas seguidas sin correcciones de cálculo.
