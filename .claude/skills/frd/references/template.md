# FRD-NN · <Módulo: lo que cubre, en una línea>

<!--
Skeleton taken from FRD-01/FRD-02. Replace every <…>. Delete the HTML comments.
Sections 6–7 don't apply to libraries (see FRD-03); add module-specific
sections (e.g. «Tablas legales», «Configuración») before «Reglas de negocio»
or at the end, as FRD-03 and FRD-04 do.
-->

## 1. Propósito

<Una o dos frases: qué resultado obtiene quien usa el módulo y por qué importa. Cita el PRD entre «» si el principio viene de ahí (PRD: «Configuración mínima»).>

## 2. Alcance

**Incluye:** <lista corrida, separada por comas, de lo que hoy existe>.

**No incluye todavía:** <lo que falta, con enlaces a [#NN](../open-questions.md) cuando hay una decisión abierta>.

## 3. Permisos

<!-- For user-facing modules. FRD-01 uses «Actores y roles» plus a role × permission matrix instead. -->

| Acción   | Permiso                     |
| -------- | --------------------------- |
| <Acción> | `<modulo.accion>`           |
| <Acción> | `<modulo.accion>` (<matiz>) |

<Nota sobre alcance por empresa u otra regla transversal, si aplica.>

## 4. Requisitos funcionales

<!-- Use ### subsections when the module has sub-areas (FRD-02: Empresas / Colaboradores / Importación). -->

| ID        | Requisito                                                          | Estado | Verificación                                           |
| --------- | ------------------------------------------------------------------ | ------ | ------------------------------------------------------ |
| FR-XXX-01 | <Comportamiento observable, con números y códigos (`409 CODIGO`).> | ✅     | `apps/api/src/app/api.e2e.spec.ts` («<título del it>») |
| FR-XXX-02 | <…>                                                                | 🟡     | `<archivo>` — falta <qué>                              |
| FR-XXX-03 | <…>                                                                | ⏳     | [#NN](../open-questions.md)                            |

## 5. Reglas de negocio

- **RN-XXX-01** <Regla que el sistema impone siempre, independiente de la pantalla (unicidad, redondeo, qué nunca se guarda…).>
- **RN-XXX-02** <…>

## 6. Pantallas

| Ruta      | Pantalla                     | Acceso      |
| --------- | ---------------------------- | ----------- |
| `/<ruta>` | <Título tal como se muestra> | `<permiso>` |

## 7. API

| Método y ruta           | Permiso     | Descripción |
| ----------------------- | ----------- | ----------- |
| `GET /api/v1/<recurso>` | `<permiso>` | <…>         |

## 8. Criterios de aceptación clave

1. <Lo que más dolería si se rompiera, como afirmación verificable.>
2. <…>
3. <…>
