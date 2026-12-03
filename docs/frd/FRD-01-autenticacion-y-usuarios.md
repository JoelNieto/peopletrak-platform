# FRD-01 · Autenticación, organizaciones, usuarios e invitaciones

## 1. Propósito

Que solo las personas autorizadas entren a Peopletrak, que cada una vea únicamente su organización y haga solo lo que su rol permite, y que un administrador pueda sumar a su equipo sin intervención de soporte.

## 2. Alcance

**Incluye:** registro con creación de organización, inicio de sesión con contraseña y verificación en dos pasos (TOTP), sesiones con vencimiento y revocación, roles y permisos por acción, alcance por empresa, invitaciones por correo (Resend) con enlace de un solo uso, administración de miembros, semilla de desarrollo con un Administrador listo para entrar.

**No incluye todavía:** recuperación de contraseña, verificación del correo de la cuenta, rol Soporte (acceso entre tenants), selector de organización en la web, roles personalizados (ver [#13](../open-questions.md), [#14](../open-questions.md), [#17](../open-questions.md)).

## 3. Actores y roles

| Rol                | Clave       | Descripción mostrada al invitar                                                            |
| ------------------ | ----------- | ------------------------------------------------------------------------------------------ |
| Administrador      | `admin_org` | Todo, incluidos usuarios y la aprobación de planillas. Requiere verificación en dos pasos. |
| RR. HH. / Planilla | `rrhh`      | Colaboradores, vacaciones y ausencias; prepara planillas y liquidaciones.                  |
| Consulta           | `consulta`  | Ve y descarga reportes y comprobantes. No hace cambios.                                    |

### Permisos por acción

Definidos en `apps/api/src/auth/permissions.ts` y verificados en el backend en cada petición.

| Permiso                   | Administrador | RR. HH. | Consulta |
| ------------------------- | :-----------: | :-----: | :------: |
| `empresas.ver`            |       ✓       |    ✓    |    ✓     |
| `empresas.gestionar`      |       ✓       |         |          |
| `colaboradores.ver`       |       ✓       |    ✓    |    ✓     |
| `colaboradores.gestionar` |       ✓       |    ✓    |          |
| `salarios.ver`            |       ✓       |    ✓    |    ✓     |
| `datos_sensibles.ver`     |       ✓       |    ✓    |          |
| `usuarios.gestionar`      |       ✓       |         |          |
| `planilla.preparar`       |       ✓       |    ✓    |          |
| `planilla.aprobar`        |       ✓       |         |          |
| `reportes.ver`            |       ✓       |    ✓    |    ✓     |

## 4. Requisitos funcionales

| ID         | Requisito                                                                                                                                                                                      | Estado | Verificación                                                                                                                                        |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-AUTH-01 | Una persona crea su cuenta (nombre, correo, contraseña de 10 a 128 caracteres) y su organización en un solo formulario; queda como Administrador.                                              | ✅     | `apps/api/src/app/api.e2e.spec.ts` («signs up, creates an organization…»), recorrido en navegador, `apps/web/src/app/auth/sign-up.page.spec.ts`     |
| FR-AUTH-02 | Un usuario sin organización solo puede crear una (si ya pertenece a una, `409 ALREADY_MEMBER`).                                                                                                | ✅     | `api.e2e.spec.ts`                                                                                                                                   |
| FR-AUTH-03 | Inicio de sesión con correo y contraseña; si tiene TOTP activo, se pide el código de 6 dígitos antes de crear la sesión.                                                                       | ✅     | `api.e2e.spec.ts` («signs in with password plus TOTP»), `apps/web/src/app/auth/sign-in.page.spec.ts`, `apps/web/src/app/core/session.store.spec.ts` |
| FR-AUTH-04 | Con solo la contraseña (sin el código) no existe una sesión utilizable: no se entrega token y la cookie no autentica.                                                                          | ✅     | `api.e2e.spec.ts`                                                                                                                                   |
| FR-AUTH-05 | Activación de TOTP: confirmar contraseña → QR y clave manual → código de verificación → códigos de respaldo descargables.                                                                      | ✅     | `api.e2e.spec.ts`, recorrido en navegador, `apps/web/src/app/auth/mfa-setup.page.spec.ts`                                                           |
| FR-AUTH-06 | El Administrador sin TOTP activo no puede usar ninguna función con datos de la organización (`403 MFA_REQUIRED`); la web lo lleva a `/seguridad/doble-factor`.                                 | ✅     | `api.e2e.spec.ts`, `apps/web/src/app/core/api.interceptor.ts`, `apps/web/src/app/core/api.interceptor.spec.ts`                                      |
| FR-AUTH-07 | Opción «Confiar en este dispositivo por 30 días» al verificar el código.                                                                                                                       | ✅     | `apps/web/src/app/auth/sign-in.page.spec.ts`                                                                                                        |
| FR-AUTH-08 | La sesión vence a las 12 h (se renueva a lo sumo cada hora con uso) y se revoca al cerrar sesión.                                                                                              | ✅     | `api.e2e.spec.ts` («revokes sessions on sign-out»)                                                                                                  |
| FR-AUTH-09 | Límite de intentos contra fuerza bruta en los endpoints de autenticación (30 por minuto).                                                                                                      | ✅     | `apps/api/src/auth/auth.ts`                                                                                                                         |
| FR-AUTH-10 | Cada petición a datos de la organización resuelve la organización activa (`X-Organization-Id`, o la única del usuario) y comprueba la membresía (`403 NOT_A_MEMBER`).                          | ✅     | `api.e2e.spec.ts` («isolates tenants»)                                                                                                              |
| FR-AUTH-11 | Cada endpoint declara el permiso que exige; sin él, `403 FORBIDDEN`.                                                                                                                           | ✅     | `apps/api/src/auth/permissions.spec.ts`, `api.e2e.spec.ts`                                                                                          |
| FR-AUTH-12 | RR. HH. y Consulta pueden limitarse a empresas concretas; `null` = todas, incluidas las futuras.                                                                                               | ✅     | `api.e2e.spec.ts`                                                                                                                                   |
| FR-USR-01  | El Administrador ve los miembros: nombre, correo, rol, empresas y estado de la verificación en dos pasos.                                                                                      | ✅     | `api.e2e.spec.ts`, recorrido en navegador                                                                                                           |
| FR-USR-02  | El Administrador cambia el rol de un miembro; el cambio rige en la siguiente petición.                                                                                                         | ✅     | `api.e2e.spec.ts`                                                                                                                                   |
| FR-USR-03  | El Administrador quita el acceso de un miembro (con confirmación); el acceso termina de inmediato.                                                                                             | ✅     | `api.e2e.spec.ts`                                                                                                                                   |
| FR-USR-04  | Una organización siempre conserva al menos un Administrador (`409 LAST_ADMIN`).                                                                                                                | ✅     | `api.e2e.spec.ts`, trigger `memberships_keep_an_admin`                                                                                              |
| FR-INV-01  | El Administrador invita por correo con rol y alcance de empresas.                                                                                                                              | ✅     | `api.e2e.spec.ts`                                                                                                                                   |
| FR-INV-02  | La invitación se envía por correo con Resend; la web confirma el envío y muestra el enlace **una sola vez** como respaldo. Si el correo falla, lo dice y deja el enlace para copiar.           | ✅     | `apps/api/src/email/email.spec.ts`, `api.e2e.spec.ts`                                                                                               |
| FR-INV-03  | El enlace vence a los 7 días y sirve una sola vez.                                                                                                                                             | ✅     | `api.e2e.spec.ts`                                                                                                                                   |
| FR-INV-04  | No puede haber dos invitaciones pendientes para el mismo correo (`409 INVITATION_PENDING`) ni invitar a un miembro actual (`409 ALREADY_MEMBER`). Una invitación vencida no bloquea una nueva. | ✅     | `api.e2e.spec.ts`                                                                                                                                   |
| FR-INV-05  | «Reenviar» emite un enlace nuevo, reinicia los 7 días, invalida el anterior y reenvía el correo.                                                                                               | ✅     | `api.e2e.spec.ts`                                                                                                                                   |
| FR-INV-06  | «Cancelar» revoca una invitación pendiente.                                                                                                                                                    | ✅     | `api.e2e.spec.ts`                                                                                                                                   |
| FR-INV-07  | La página pública `/invitacion/:token` muestra organización, quién invita, rol y estado, sin iniciar sesión.                                                                                   | ✅     | `api.e2e.spec.ts`, recorrido en navegador                                                                                                           |
| FR-INV-08  | Desde la invitación, la persona crea su cuenta con el correo invitado (no editable) o inicia sesión y vuelve; al aceptar entra a la organización.                                              | ✅     | recorrido en navegador                                                                                                                              |
| FR-INV-09  | Solo se acepta con una cuenta cuyo correo coincide con el invitado (`409 INVITATION_EMAIL_MISMATCH`).                                                                                          | ✅     | `api.e2e.spec.ts`                                                                                                                                   |
| FR-INV-10  | Recuperar contraseña y verificar el correo de la cuenta por Resend.                                                                                                                            | ⏳     | [#17](../open-questions.md)                                                                                                                         |

## 5. Reglas de negocio

- **RN-AUTH-01** El correo se compara sin distinguir mayúsculas; las invitaciones lo guardan en minúsculas.
- **RN-AUTH-02** Un Administrador no tiene alcance por empresa: siempre ve todas (al asignar el rol se borra el alcance).
- **RN-AUTH-03** Solo se guarda el SHA-256 del token de invitación; el enlace no puede recuperarse, solo reemitirse.
- **RN-AUTH-04** El enlace nunca se escribe en la bitácora de auditoría.
- **RN-AUTH-05** Tras iniciar sesión, la web solo redirige a rutas internas (`?volver=/…`, sin dominios externos).
- **RN-AUTH-06** La contraseña, el secreto TOTP y los códigos de respaldo de la semilla de desarrollo (sección 9) están en el repositorio, que es público: sirven solo en una base local y nunca deben usarse en un entorno compartido o de producción.
- **RN-AUTH-07** La semilla carga las tablas legales solo con una conexión de dueño o del rol de Soporte; con el rol de la aplicación lo avisa y continúa sin ellas.

## 6. Pantallas

| Ruta                      | Pantalla                                     | Acceso                       |
| ------------------------- | -------------------------------------------- | ---------------------------- |
| `/ingresar`               | Inicia sesión (contraseña → código)          | Sin sesión                   |
| `/registro`               | Crea tu cuenta y organización                | Sin sesión                   |
| `/registro/organizacion`  | Crea tu organización (registro interrumpido) | Con sesión, sin organización |
| `/seguridad/doble-factor` | Activa la verificación en dos pasos          | Con sesión                   |
| `/invitacion/:token`      | Únete a {organización}                       | Pública                      |
| `/configuracion/usuarios` | Usuarios y permisos                          | `usuarios.gestionar`         |

## 7. API

| Método y ruta                            | Permiso                | Descripción                                            |
| ---------------------------------------- | ---------------------- | ------------------------------------------------------ |
| `/api/auth/*`                            | —                      | Better Auth: registro, inicio y cierre de sesión, TOTP |
| `GET /api/v1/me`                         | Sesión                 | Usuario y membresías con permisos                      |
| `POST /api/v1/organizations`             | Sesión, sin membresías | Crea la primera organización                           |
| `GET /api/v1/members`                    | `usuarios.gestionar`   | Miembros                                               |
| `PATCH /api/v1/members/:userId`          | `usuarios.gestionar`   | Rol y alcance                                          |
| `DELETE /api/v1/members/:userId`         | `usuarios.gestionar`   | Quitar acceso                                          |
| `GET /api/v1/invitations`                | `usuarios.gestionar`   | Últimas 50 invitaciones con estado                     |
| `POST /api/v1/invitations`               | `usuarios.gestionar`   | Crear y enviar (devuelve `url` y `emailSent`)          |
| `POST /api/v1/invitations/:id/resend`    | `usuarios.gestionar`   | Reemitir y reenviar                                    |
| `DELETE /api/v1/invitations/:id`         | `usuarios.gestionar`   | Cancelar                                               |
| `GET /api/v1/invitations/preview/:token` | Pública                | Vista previa                                           |
| `POST /api/v1/invitations/accept`        | Sesión                 | Aceptar                                                |

## 8. Criterios de aceptación clave

1. Sin código TOTP no hay sesión, aunque la contraseña sea correcta.
2. Un usuario de otra organización recibe 403/404 al intentar leer o escribir datos ajenos, incluso falsificando `X-Organization-Id`.
3. Tras quitar el acceso, la siguiente petición de esa persona devuelve `403 NOT_A_MEMBER`.
4. No existe secuencia de cambios que deje una organización sin Administrador.

## 9. Semilla de desarrollo

Para trabajar en local sin pasar por el registro ni configurar un autenticador cada vez. Se ejecuta con `pnpm db:seed` (`apps/api/src/seed.ts`; los cálculos puros viven en `apps/api/src/seed-helpers.ts`), después de `pnpm db:migrate`, y usa la conexión de `apps/api/.env`.

| ID        | Requisito                                                                                                                                                                                                                                                        | Estado | Verificación                                                                                                                             |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| FR-DEV-01 | Crea un Administrador de desarrollo (`admin@peopletrak.local`, contraseña `Peopletrak-dev-2026`) mediante el registro de Better Auth, con el correo marcado como verificado. Se cambian con `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` y `SEED_ADMIN_NAME`.       | ✅     | `seed.ts`, recorrido por la API                                                                                                          |
| FR-DEV-02 | Deja activa la verificación en dos pasos con un secreto TOTP fijo de desarrollo, para que el Administrador no reciba `403 MFA_REQUIRED`. Imprime el enlace `otpauth://` para agregarlo una vez al autenticador; `pnpm db:seed --totp` imprime el código vigente. | ✅     | `apps/api/src/seed-helpers.spec.ts` (TOTP, enlace `otpauth://`); recorrido por la API: contraseña → código → `GET /api/v1/companies` 200 |
| FR-DEV-03 | Crea 10 códigos de respaldo de un solo uso conocidos (`devbk-00001` a `devbk-00010`) que sirven en lugar del código TOTP.                                                                                                                                        | ✅     | `seed-helpers.spec.ts` (códigos); recorrido por la API para su uso                                                                       |
| FR-DEV-04 | Crea la organización «Peopletrak Demo» (`SEED_ORG_NAME`) con el usuario como Administrador, por la misma función que el registro (`app_create_organization`), y carga las tablas legales del motor de planilla (FRD-03).                                         | ✅     | recorrido por la API                                                                                                                     |
| FR-DEV-05 | Se puede ejecutar varias veces: restablece la contraseña, el TOTP y los códigos de respaldo sin duplicar el usuario, la organización ni las tablas legales.                                                                                                      | ✅     | segunda ejecución de `pnpm db:seed`                                                                                                      |
| FR-DEV-06 | Se niega a ejecutarse si la base de datos no está en `localhost`, `127.0.0.1` o `::1`, salvo con `SEED_ALLOW_REMOTE=1`.                                                                                                                                          | ✅     | `seed-helpers.spec.ts`                                                                                                                   |

Reglas que aplican: RN-AUTH-06 y RN-AUTH-07 (sección 5).
