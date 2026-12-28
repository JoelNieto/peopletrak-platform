# Documentos de requisitos funcionales (FRD)

Estos documentos describen **lo que Peopletrak hace hoy**, módulo por módulo: los requisitos funcionales con su estado, las reglas de negocio, quién puede hacer qué, las pantallas, la API y las pruebas que verifican cada requisito. Complementan el [PRD del MVP](../prd-mvp.md), que describe lo que el producto debe llegar a ser.

Los módulos del PRD que aún no se construyen también tienen su FRD, marcado **pendiente**: especifica los requisitos a partir del PRD, todos en ⏳ salvo lo que ya existe, y se va completando (pantallas, API, verificación) a medida que se construye.

| FRD                                          | Módulo                                                                         | Estado general                                                                                                                                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [FRD-01](FRD-01-autenticacion-y-usuarios.md) | Autenticación, organizaciones, usuarios e invitaciones                         | Implementado                                                                                                                                                                                  |
| [FRD-02](FRD-02-empresas-y-colaboradores.md) | Empresas, colaboradores e importación desde Excel                              | Implementado (empresas: alta, edición, logo, cuenta ACH y archivo; colaboradores: alta, listado, importación, expediente, edición, cambio de salario, préstamos y descuentos); baja pendiente |
| [FRD-03](FRD-03-motor-de-planilla.md)        | Motor de cálculo de planilla y tablas legales                                  | Motor implementado; flujo de publicación de tablas pendiente                                                                                                                                  |
| [FRD-04](FRD-04-plataforma-y-seguridad.md)   | Plataforma: multi-tenant, seguridad, auditoría, API, correo, archivos y diseño | Implementado                                                                                                                                                                                  |
| [FRD-05](FRD-05-ciclo-de-planilla.md)        | Ciclo de planilla, novedades, ajustes y planilla de décimo                     | En construcción (ciclo regular, novedades, fecha de corte, planilla y provisión del décimo, préstamos y descuentos recurrentes; ajustes)                                                      |
| [FRD-06](FRD-06-vacaciones-y-ausencias.md)   | Vacaciones y ausencias                                                         | Implementado: vacaciones (saldos, saldo inicial, pago y calendario) y ausencias                                                                                                               |
| [FRD-07](FRD-07-liquidaciones.md)            | Liquidaciones e indemnizaciones                                                | Pendiente                                                                                                                                                                                     |
| [FRD-08](FRD-08-comprobantes-ach-y-sipe.md)  | Salidas: comprobantes, ACH, SIPE y reportes                                    | Parcial: comprobantes PDF/ZIP y archivo ACH genérico; SIPE y reportes pendientes                                                                                                              |
| [FRD-09](FRD-09-campo-de-fecha.md)           | Campo de fecha: escribir y elegir fechas en formato panameño                   | Implementado (falta prueba con lector de pantalla)                                                                                                                                            |

## Convenciones

- **IDs**: `FR-<MÓDULO>-<NN>` para requisitos funcionales y `RN-<MÓDULO>-<NN>` para reglas de negocio. Los IDs no se reutilizan; un requisito retirado se marca como tal.
- **Estado**: ✅ Implementado y probado · 🟡 Parcial · ⏳ Pendiente.
- **Verificación**: archivo de prueba que cubre el requisito. Las rutas son relativas a la raíz del repositorio.
- **Idioma**: los textos de interfaz se citan tal como aparecen (español de Panamá, tuteo).
- **Decisiones abiertas**: viven en [preguntas abiertas](../open-questions.md) con número `#NN`; los FRD las referencian.

## Cómo mantenerlos

Actualiza el FRD del módulo en el mismo commit que cambia su comportamiento: estado, reglas y verificación. Si una regla legal cambia (tasas, tramos, fechas), el cambio va a las tablas legales y a la suite de casos legales, y el FRD-03 solo cambia si cambia el **método**.

_Última actualización: 23 dic 2026_
