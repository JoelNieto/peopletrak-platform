# Documentos de requisitos funcionales (FRD)

Estos documentos describen **lo que Peopletrak hace hoy**, módulo por módulo: los requisitos funcionales con su estado, las reglas de negocio, quién puede hacer qué, las pantallas, la API y las pruebas que verifican cada requisito. Complementan el [PRD del MVP](../prd-mvp.md), que describe lo que el producto debe llegar a ser.

| FRD                                          | Módulo                                                               | Estado general                                                  |
| -------------------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------- |
| [FRD-01](FRD-01-autenticacion-y-usuarios.md) | Autenticación, organizaciones, usuarios e invitaciones               | Implementado                                                    |
| [FRD-02](FRD-02-empresas-y-colaboradores.md) | Empresas, colaboradores e importación desde Excel                    | Implementado (alta, listado, importación); expediente pendiente |
| [FRD-03](FRD-03-motor-de-planilla.md)        | Motor de cálculo de planilla y tablas legales                        | Motor implementado; ciclo de planilla pendiente                 |
| [FRD-04](FRD-04-plataforma-y-seguridad.md)   | Plataforma: multi-tenant, seguridad, auditoría, API, correo y diseño | Implementado                                                    |

## Convenciones

- **IDs**: `FR-<MÓDULO>-<NN>` para requisitos funcionales y `RN-<MÓDULO>-<NN>` para reglas de negocio. Los IDs no se reutilizan; un requisito retirado se marca como tal.
- **Estado**: ✅ Implementado y probado · 🟡 Parcial · ⏳ Pendiente.
- **Verificación**: archivo de prueba que cubre el requisito. Las rutas son relativas a la raíz del repositorio.
- **Idioma**: los textos de interfaz se citan tal como aparecen (español de Panamá, tuteo).
- **Decisiones abiertas**: viven en [preguntas abiertas](../open-questions.md) con número `#NN`; los FRD las referencian.

## Cómo mantenerlos

Actualiza el FRD del módulo en el mismo commit que cambia su comportamiento: estado, reglas y verificación. Si una regla legal cambia (tasas, tramos, fechas), el cambio va a las tablas legales y a la suite de casos legales, y el FRD-03 solo cambia si cambia el **método**.

_Última actualización: 2 dic 2026._
