# 12 - Identidad y vinculación de usuarios

**Documento rector** de la identidad de los usuarios SES, su vinculación con los usuarios de WinDev GroupWare y la identificación del operador en las operaciones comerciales. Registrado el 07/12/2026 sobre HEAD `6cd7885`.

**El diseño está aprobado por el propietario y la vinculación no está implementada.** Este documento no autoriza implementar código, migraciones ni cambios en bases de datos: cada etapa de la sección 12 requiere autorización expresa.

Los contratos HTTP existentes se describen en [API REST](03-API-REST.md) («Identidad GroupWare ↔ usuario SES») y no se repiten aquí.

## 1. Estado resumido

Cada columna se lee por separado: **aprobado** no significa implementado, y código presente no significa verificado.

| Capacidad | Diseño | Aprobado | Implementado | Verificado |
| --- | --- | --- | --- | --- |
| Usuarios, credenciales y sesiones propios de SES | Sí | Sí | Sí, versionado | Sí (documentos 03 y 05) |
| Endpoints WinDev de consulta y vinculación | Sí | Sí (12/08) | Sí, en WinDev (fuera de este repositorio) | Manual con datos ficticios |
| Identificador WinDev, apellido y nombre en SES | Conceptual | Sí | **No** | No |
| Alta, modificación y recuperación de la vinculación | Conceptual | Sí | **No** | No |
| Validación de la vinculación al iniciar sesión | Conceptual | Sí | **No** | No |
| `ADMIN_SES` sin operaciones comerciales | Sí | Sí | Ya resulta del control de empresa (sección 3.2) | Sí: `403` en comprobantes y remitos (bases descartables) |
| Operador sin datos del navegador | Sí | Sí | **Sí** (sección 9.2) | Sí, en bases descartables con WinDev simulado |
| UUID del operador en comprobantes y remitos | Sí | Sí | **Sí; migración aplicada sólo en `compras_dev`** | Sí, en bases descartables; sin registraciones en `compras_dev` |
| WinDev recibe usuario numérico y datos del vinculado | Conceptual | Sí | **No** | No |
| Acceso a SES Compras desde Gestión Ventas | Conceptual | Sí | **No** | No |

## 2. Antecedentes

| Fecha (2026) | Antecedente | Vigencia |
| --- | --- | --- |
| 13/06 | Diseño original: a Compras se entraba desde WinDev con un token temporal y WinDev era la fuente de verdad de la identidad (`99-Historico/Backend/Modulo_Compras_Diseno.docx`). | Reemplazado. |
| 01/07 | Contrato del movimiento de stock: `usuarioId` entero («ID del usuario de la sesión») y `usuarioNombre` («Apellido y nombre») (`99-Historico/Backend/Modulo_Compras_Estado_v1_0_5.docx`). El frontend salió con los valores fijos `1` y «Operador». | La necesidad sigue vigente. |
| 12/08 | WinDev incorpora `GET /apicompras/usuarios` y `POST /apicompras/usuarios/{userID}/vincular`, que persiste en `GPU_WebUser.IDExternal` (commit documental `c4ed2db`). Surgió para el portal y la captura móvil. | Contratos vigentes. |
| 12/08 | Pruebas manuales con WDTestREST usando el identificador **ficticio** `SES-USER-001` sobre `userID = 1`. | El dato sigue almacenado. |
| 20–21/08 | SES incorpora sus usuarios, autenticación y sesiones en `SES_GLOBAL`. La integración de `idExternal` queda pendiente, sin diseño. | Base actual. |
| 07/12 | Diagnóstico del usuario fijo ([documento 11](11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), 27.8), corrección parcial (27.9) y aprobación del diseño de este documento. | Vigente. |

Node nunca consumió los endpoints de usuarios y `ses_usuarios` nunca tuvo `idExternal`.

## 3. Situación actual comprobada

### 3.1 SES (verificado el 07/12/2026 en sólo lectura)

`ses_global.ses_usuarios`: `id uuid`, `login varchar(100)`, `password_hash text`, `empresa_id uuid`, `rol varchar(30)`, `activo boolean`, `created_at` y `updated_at` (`timestamptz`). Prisma (`SesUsuario`) coincide. **No hay identificador WinDev, apellido ni nombre.** El formulario compartido (`UsuarioForm.jsx`) tiene login, contraseña (sólo alta), empresa (sólo `ADMIN_SES`) y rol; `adminService.js` rechaza cualquier otro campo.

### 3.2 Sesiones y perfiles

- `req.auth = { usuarioId, login, rol, empresaId }`; sesión de ocho horas, revocable (`ses_sesiones.revoked_at`).
- Cada petición revalida que el usuario y la empresa sigan activos y que la empresa de la sesión coincida con la del usuario. Cambiar otros datos del usuario no revoca sus sesiones.
- Las rutas comerciales usan `resolverContextoEmpresa`, que responde `403` sin empresa: hoy `ADMIN_SES` no alcanza la registración. Su único acceso a una base empresarial es la administración de parámetros.
- El inicio de sesión no consulta WinDev.

### 3.3 WinDev y HFSQL

Verificado por el propietario el 07/12/2026 con HFSQL Control Center (no verificado por un agente):

- `GPU_WebUser` existe en `CSGroupWare` y conserva la vinculación ficticia de agosto.
- `IDExternal` es texto de 50 bytes y admite el UUID de SES (36 caracteres).
- `UserID` tiene clave única; `IDExternal` **admite duplicados**.
- **No se determinó la finalidad de `ActivationOK`.** No usarlo como indicador de habilitación sin investigación y aprobación.

El código WinDev no está en este repositorio.

## 4. Decisiones aprobadas y fundamentos

Aprobadas por el propietario el 07/12/2026. El fundamento marcado *(inferido)* no fue enunciado por el propietario: es la lectura técnica y puede corregirse.

| N.º | Decisión | Fundamento |
| --- | --- | --- |
| D1 | SES y WinDev mantienen **usuarios, credenciales y autenticación propios**. No se comparten contraseñas ni sesiones. La vinculación identifica a la misma persona; no autentica. | Independencia progresiva de SES respecto de WinDev. |
| D2 | La correspondencia se guarda **en ambos sistemas**: identificador WinDev en PostgreSQL y UUID SES en `GPU_WebUser.IDExternal`. | Independencia progresiva, identificación de correspondencias, detección de inconsistencias, administración de usuarios y futura migración de Gestión Ventas. |
| D3 | Apellido y nombre forman parte de la identidad propia de SES. | SES no debe depender de WinDev para nombrar a sus usuarios *(inferido)*. Su mantenimiento no está definido (P4). |
| D4 | La correspondencia es **única dentro de cada empresa**; un `UserID` numérico no es único entre empresas. | Cada empresa tiene su propia instalación y numeración *(inferido)*. |
| D5 | `ADMIN_SES` es sólo administrativo: sin vínculo obligatorio y sin operaciones comerciales, garantizado también en el backend. | No es un operador de la empresa *(inferido)*. |
| D6 | `ADMIN_EMPRESA` y `USUARIO` tienen vínculo **obligatorio** con un usuario WinDev de su empresa. | Toda operación comercial debe identificar a la persona en los dos sistemas *(inferido)*. |
| D7 | El usuario WinDev se elige en el alta; los usuarios existentes pueden completarse; el cambio es explícito, desde la administración, con confirmación. | Evitar asociaciones implícitas o accidentales *(inferido)*. |
| D8 | No se admite asociar un usuario WinDev ya vinculado a otro usuario SES. | Correspondencia uno a uno. |
| D9 | Cambiar un vínculo **invalida las sesiones** abiertas del usuario y no altera la identificación histórica. | Ninguna sesión debe operar con el vínculo anterior; el historial refleja lo que ocurrió. |
| D10 | El vínculo se valida **al iniciar sesión**, no en cada operación. Si no puede validarse se rechaza el ingreso informando el motivo. | No agregar consultas repetitivas a la operación comercial. |
| D11 | `ADMIN_SES` ingresa aunque WinDev no esté disponible. | Debe poder administrar y corregir cuando WinDev falla *(inferido)*. |
| D12 | **Recuperación manual**: un alta incompleta queda inactiva; una modificación incompleta no permite operar; el administrador reintenta con el mismo UUID; sin sincronización automática ni procesos en segundo plano. | Mecanismo sencillo. No habilitar sin consistencia verificada. |
| D13 | PostgreSQL registra el UUID real del operador; WinDev recibe el identificador numérico y los datos del usuario vinculado; la identidad sale de la sesión; el historial no se corrige. | Trazabilidad real en ambos sistemas sin confiar en el navegador. |
| D14 | Gestión Ventas tendrá una opción que abre SES Compras en el navegador, sin autenticación automática. | Que los operadores no tengan que recordar la dirección. |

Fuera de alcance: el sistema general de permisos del ERP, la autenticación compartida y la sincronización automática.

## 5. Alternativas consideradas

| Alternativa | Motivo del descarte |
| --- | --- |
| Acceso desde WinDev con token y WinDev como fuente de identidad (13/06). | Contradice D1: SES tiene usuarios y sesiones propios. |
| No vincular: WinDev recibe el login como nombre y un número fijo (corrección parcial del 07/12). | WinDev no identifica a la persona; el número fijo puede atribuir los movimientos al usuario GroupWare `1`; no cumple el contrato de julio. |
| Guardar el vínculo sólo en HFSQL. | SES seguiría dependiendo de WinDev para saber a quién corresponde cada usuario (D2). |
| Guardar el vínculo sólo en PostgreSQL. | Sin correspondencia del lado WinDev no se detectan inconsistencias ni se prepara la migración de Gestión Ventas (D2). |
| Sincronización automática o en segundo plano. | Complejidad no justificada (D12). |
| Validar el vínculo en cada operación comercial. | Consultas repetitivas (D10). |
| Autenticación automática o envío de tokens desde Gestión Ventas. | Contradice D1 (D14). |

## 6. Modelo conceptual

```text
SES_GLOBAL (PostgreSQL)                       CSGroupWare (HFSQL, por empresa)
ses_usuarios                                  GPU_User            GPU_WebUser
  id (UUID) ───────────── IDExternal ───────────────────────────▶ IDExternal (texto 50)
  empresa_id                                    UserID ◀───────── UserID (único)
  identificador WinDev (futuro) ───────────────▶
  apellido, nombre (futuro)
```

- La vinculación es consistente sólo si **ambos sentidos coinciden**.
- La unicidad en PostgreSQL es por empresa e identificador WinDev (D4); `ADMIN_SES` no tiene identificador.
- HFSQL **no impide** duplicados en `IDExternal`: la unicidad de ese lado la debe garantizar la lógica.
- Los nombres y tipos de las columnas nuevas no están decididos.

## 7. Contratos existentes y necesidades

**Existentes** (detalle en [API REST](03-API-REST.md)): `GET /apicompras/usuarios` devuelve `userID`, `login`, `nombre`, `apellido`, `grupo` e `idExternal`. `POST /apicompras/usuarios/{userID}/vincular` responde `VINCULADO`, `YA_VINCULADO` (idempotente), `YA_VINCULADO_OTRO_USUARIO` o `SES_USUARIO_YA_VINCULADO`.

**Observaciones a contemplar al implementar** (no autorizan modificar la API):

- el `INNER JOIN` con grupos puede excluir usuarios sin grupo;
- un usuario de varios grupos puede aparecer repetido;
- se puede establecer un vínculo, **no reemplazarlo**;
- la comprobación de duplicados y la escritura necesitan protección frente a concurrencia;
- debe validarse el identificador externo recibido;
- `SES-USER-001` sigue almacenado en `userID = 1`: **no eliminarlo ni modificarlo sin autorización**. Mientras esté, vincular ese usuario responde `YA_VINCULADO_OTRO_USUARIO` (P3).

**Necesidades futuras:** reemplazo explícito de un vínculo, también idempotente; respuesta que permita verificar la correspondencia de un usuario; y, del lado SES, contratos administrativos que admitan el identificador WinDev, apellido y nombre.

## 8. Flujos

### 8.1 Alta

1. El administrador elige un usuario WinDev de la empresa, no vinculado a otro usuario SES.
2. SES crea el usuario **inactivo** con su UUID definitivo.
3. Se registra el vínculo en HFSQL y en PostgreSQL.
4. Se verifica que ambos sentidos coincidan y recién entonces se habilita.

Si algo falla, el usuario queda inactivo y el administrador reintenta con el **mismo UUID**.

### 8.2 Completar usuarios existentes y modificar un vínculo

- Requiere selección explícita y confirmación.
- No admite usuarios WinDev ya vinculados a otro usuario SES.
- Revoca las sesiones abiertas del usuario afectado.
- Mientras la modificación esté incompleta el usuario no puede operar con una asociación inconsistente.
- No modifica operaciones ya registradas.

### 8.3 Inicio de sesión

Para `ADMIN_EMPRESA` y `USUARIO`: credenciales SES válidas → el usuario WinDev existe → ambos sentidos coinciden → se abre la sesión. En otro caso se rechaza informando el motivo. `ADMIN_SES` no pasa por esta validación.

Consecuencia de validar sólo al ingresar: un cambio hecho **directamente en WinDev** no afecta una sesión ya abierta hasta que venza (hasta ocho horas).

### 8.4 Fallos parciales y concurrencia

PostgreSQL y HFSQL no comparten transacción. La implementación debe proteger la integridad frente a solicitudes concurrentes y fallos entre ambas escrituras, conservando la idempotencia del endpoint. **No hay solución técnica aprobada.**

## 9. Identificación del operador comercial

### 9.1 Objetivo aprobado

| Destino | Dato |
| --- | --- |
| PostgreSQL | UUID del usuario SES autenticado en comprobantes y remitos. |
| WinDev | Identificador numérico y datos de identificación del usuario vinculado. |
| Origen | La sesión autenticada; nunca identificadores enviados por el navegador. |
| Historial | No se modifica retroactivamente. |

Históricamente la registración usaba `usuario_id: 1` y «Operador» (diagnóstico en el [documento 11](11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), 27.8). Ese diagnóstico describe lo versionado en `6cd7885`.

### 9.2 UUID del operador: implementado (07/12/2026)

Etapa I1 de la sección 12, autorizada por el propietario.

**Implementado:**

- Columna `creado_por_usuario_id` (UUID, admite `NULL`, sin clave foránea porque los usuarios están en `ses_global`) en `compras_comprobantes` y `compras_remitos`, con la migración aditiva `20261207000000_operador_registro_comprobantes_remitos`.
- Los dos controladores la toman exclusivamente de `req.auth.usuarioId` y responden `401` sin escribir ni llamar a WinDev si la sesión no la trae (`utils/operadorRegistro.js`).
- El navegador ya no envía usuario y el backend ignora cualquier identificador del cuerpo.
- La columna entera `usuario_id` conserva el valor fijo `1`. WinDev recibe `usuarioId: 1` y en `usuarioNombre` el **login** de la sesión. **No cumple todavía D13** (etapa I6).
- Las filas anteriores quedan en `NULL`: no se completa el historial.

**Verificado** en PostgreSQL real con bases descartables y WinDev/OpenAI simulados:

| Comprobación | Resultado |
| --- | --- |
| Prueba integral con tres casos nuevos del operador (`consolidacionE2EPostgresReal.test.mjs`) | 14/14 |
| Dos usuarios; alta manual, desde documento y remito; cuerpo con identidad ajena | UUID y login de la sesión |
| Sin sesión y `ADMIN_SES` | `401` y `403`, sin escrituras ni envíos |
| Migración sobre filas anteriores | Intactas; columna `uuid`, admite `NULL`, sin valor por defecto |
| Versión `6cd7885` después de migrar (también, en un ensayo puntual, con su cliente Prisma anterior) | Sigue registrando; deja `NULL` |
| Versión nueva contra una base sin la columna | `500`, sin filas ni envíos a WinDev |
| Esquema Prisma frente a las migraciones | Sin diferencias |
| Controladores de comprobantes y remitos, con sus dos pruebas de aislamiento dirigidas a bases descartables | 100/100 |

**Requisitos de actualización** (comprobados en las pruebas):

1. Aplicar la migración a **cada** base empresarial y regenerar el cliente Prisma antes de arrancar el backend nuevo. Sin la columna no registra comprobantes ni remitos.
2. Actualizar el backend antes que el frontend, o ambos juntos: el backend anterior exige `usuario_id` y `usuario_nombre`, que el frontend nuevo ya no envía (`400`).

**Aplicación a `compras_dev`** (07/12/2026, autorizada por el propietario):

| Paso | Resultado |
| --- | --- |
| Migraciones pendientes antes de actuar | Sólo `20261207000000` |
| Respaldo (`pg_dump` 17, formato propio, 514 608 bytes) | `C:\Users\Dario\respaldos-ses\compras_dev_antes_de_operador_20261207203605.dump` |
| SHA-256 del respaldo | `8b59c341dc24f32784c8645e66bfa44f9db18bb0d044fd72a2a0cb36e112e420` |
| Verificación del respaldo | `pg_restore --list` (301 entradas, 31 tablas con datos) y restauración en una base temporal, idéntica al original; la temporal se eliminó |
| Backend de desarrollo | Detenido durante la actualización y restablecido |
| Esquema, base y cliente Prisma | Sin diferencias |
| Datos | Sólo cambió `_prisma_migrations` (17 → 18 filas); 60 comprobantes y 12 remitos con el operador en `NULL` |
| Documento Lincoln, matching, ejecución y reserva | Idénticos; sigue `PENDIENTE` |
| Comprobaciones del backend | `dev:check` correcto y registración sin sesión en `401` |

**Cierre de la etapa I1 (07/12/2026): implementada, verificada y cerrada.** Auditoría independiente de Codex: dictamen definitivo **APTO PARA COMMIT**. El primero había sido técnicamente favorable y NO APTO sólo por cuestiones documentales, ya corregidas. Aprobado por el propietario.

**Pendiente, fuera del cierre de I1:** una registración con operador en el entorno local (no se registró nada); migrar las demás bases (requiere autorización); la registración real contra WinDev y todo lo relativo a la vinculación (I2 a I7).

Los comprobantes originados en un documento guardan además `compras_documentos.procesado_por_usuario_id`, y las diferencias aceptadas, `diferencia_aceptada_por_usuario_id`.

## 10. Acceso desde Gestión Ventas

Aprobado conceptualmente, pendiente de implementación.

- Gestión Ventas abre SES Compras en el navegador con la **URL oficial única de producción**.
- El usuario inicia sesión con sus credenciales SES cuando corresponda.
- Sin autenticación automática; no se transmiten contraseñas ni tokens.
- Respeta el acceso único y la asignación ESTABLE/PILOTO por empresa del [documento 10](10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 4: la opción no apunta a una instancia.

**Propuesta (no aprobada):** URL configurable en WinDev.

## 11. Pendientes que requieren decisión

| N.º | Cuestión |
| --- | --- |
| P1 | Resuelta (07/12/2026): la columna del operador se completó y se aplicó a `compras_dev` (9.2). Las demás bases requieren autorización. |
| P2 | Resuelta (07/12/2026): la identidad del operador se mantiene separada de la consolidación de persistencia, en un commit propio posterior al de la Etapa 8. |
| P3 | Qué hacer con `SES-USER-001` en `userID = 1`. |
| P4 | Apellido y nombre: se copian de GroupWare o se cargan en SES, quién los edita, si se actualizan y qué longitud admite WinDev. |
| P5 | Qué pasa con el vínculo cuando `ADMIN_SES` cambia de empresa a un usuario (hoy está permitido). |
| P6 | Si desactivar un usuario SES libera su usuario WinDev. |
| P7 | Unicidad cuando dos empresas SES apunten a la misma instalación WinDev. |
| P8 | Transición: vincular a los usuarios existentes antes de exigir el vínculo al ingresar, sin dejar empresas sin administrador. |
| P9 | Qué envía WinDev hasta que exista el vínculo (hoy `1` y el login). |
| P10 | Campos exactos que graba `StockMov` (el nombre `usuario_apellido_Nombre` no pudo confirmarse sin el procedimiento WinDev) y qué hacer si WinDev rechaza al usuario. |
| P11 | Finalidad de `ActivationOK`. |
| P12 | Contrato de reemplazo, protección de concurrencia y validación del identificador en WinDev. |
| P13 | Quién vincula (`ADMIN_SES`, `ADMIN_EMPRESA` o ambos) y cómo consulta `ADMIN_SES` la API WinDev de la empresa elegida. |
| P14 | Nombres y tipos de las columnas nuevas en `ses_usuarios`. |
| P15 | Dónde vivirá esta administración cuando exista la Administración Central (documento 10, secciones 5 y 16). |

## 12. Estrategia de implementación y criterios de aceptación

**Propuesta de etapas, no aprobada.** Cada una requiere autorización, se prueba en bases descartables con WinDev simulado y deja la validación real para el propietario.

| Etapa | Contenido | Criterios de aceptación |
| --- | --- | --- |
| I1 | UUID del operador en comprobantes y remitos. **Implementada, probada en bases descartables y aplicada a `compras_dev` (9.2); auditada por Codex, aprobada y cerrada.** | Migración aditiva sin tocar filas; dos usuarios distinguidos; manual, desde documento y remito; suplantación ignorada; sin identidad no se registra; la versión anterior sigue operando. |
| I2 | API WinDev: consulta sin omitir ni repetir usuarios, validación, concurrencia y reemplazo. | Usuarios sin grupo o con varios grupos aparecen una vez; reintentos idempotentes; dos solicitudes concurrentes no duplican el vínculo. |
| I3 | Datos de identidad en `ses_global` (identificador WinDev, apellido y nombre). | Migración aditiva; unicidad por empresa; usuarios existentes intactos. |
| I4 | Administración: alta, completar, modificar y reintentar. | Alta incompleta inactiva; mismo UUID al reintentar; confirmación; sesiones revocadas; usuario WinDev ocupado rechazado. |
| I5 | Transición y validación al iniciar sesión. | Usuarios existentes vinculados; ingreso rechazado con motivo; `ADMIN_SES` ingresa con WinDev caído; sin consultas de vínculo durante la operación. |
| I6 | Envío del usuario vinculado a WinDev. | `StockMov` muestra la persona correcta en comprobantes y remitos; prueba real del propietario. |
| I7 | Acceso desde Gestión Ventas. | Abre la URL oficial; pide credenciales SES; no transmite secretos. Depende del despliegue. |

**Estado (07/12/2026):** I1 cerrada; **I2 a I7 pendientes de implementación** y de autorización.

La restricción comercial de `ADMIN_SES` (D5) ya resulta del control actual y quedó cubierta con una prueba explícita en I1.

## 13. Contradicciones documentales identificadas

| Contradicción | Tratamiento |
| --- | --- |
| Diseño del 13/06 (WinDev como identidad) frente a usuarios propios de SES. | Histórico; no se edita. |
| Documentos 02, 03, 04, 05, Estado Actual y Roadmap: `idExternal` «pendiente» o «eventual», sin diseño. | Remiten a este documento. |
| Notas del 07/12 en los documentos 05 y 11 («no se crean vínculos»), previas a esta aprobación. | Reemplazadas: la independencia es de usuarios, credenciales y sesiones (D1), con identidad vinculada. |
| Contrato de julio (`usuarioNombre` = apellido y nombre) frente al envío actual del login. | Pendiente (I6). |
| «No se sobrescribe un vínculo» (API) frente a la modificación explícita aprobada. | Compatible, pero requiere contrato nuevo (P12). |
| `ADMIN_SES` administra dentro de la aplicación operativa frente a una Administración Central independiente. | Abierta (P15). |
