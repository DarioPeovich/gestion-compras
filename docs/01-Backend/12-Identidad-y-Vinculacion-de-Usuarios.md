# 12 - Identidad y vinculación de usuarios

**Documento rector** de la identidad de los usuarios SES, su vinculación con los usuarios de WinDev GroupWare y la identificación del operador en las operaciones comerciales. Registrado el 07/12/2026 sobre HEAD `6cd7885`.

**La API WinDev de consulta, vinculación y desvinculación está terminada (etapa I2, cerrada el 08/12/2026, 12.11); la administración de la vinculación en SES (I3 e I4) está **cerrada funcionalmente (08/12/2026)**, con `ses_global` migrada y prueba real contra WinDev (12.12, 12.13); la validación al iniciar sesión (I5) está **cerrada funcionalmente (08/12/2026)** con prueba real desde la interfaz (12.14); el envío del usuario vinculado a WinDev (I6) está **cerrado funcionalmente (08/12/2026)** con registraciones reales (12.15); el acceso desde Gestión Ventas (I7) está **cerrado (08/12/2026)**, implementado y probado por el propietario (12.16). Con I1 a I7 cerradas, el proyecto de identidad y vinculación de usuarios queda cerrado.** Este documento no autoriza implementar código, migraciones ni cambios en bases de datos: cada etapa de la sección 12 requiere autorización expresa.

Los contratos HTTP definitivos están en [API REST](03-API-REST.md) («Identidad GroupWare ↔ usuario SES») y no se repiten aquí.

## 1. Estado resumido

Cada columna se lee por separado: **aprobado** no significa implementado, y código presente no significa verificado.

| Capacidad | Diseño | Aprobado | Implementado | Verificado |
| --- | --- | --- | --- | --- |
| Usuarios, credenciales y sesiones propios de SES | Sí | Sí | Sí, versionado | Sí (documentos 03 y 05) |
| API WinDev: consulta, vinculación y desvinculación (I2) | Sí | Sí | Sí, en WinDev (fuera de este repositorio), desplegada en la API local | Sí, con datos ficticios; escenarios sin verificar en 12.11 |
| Identificador WinDev, apellido y nombre en SES (I3) | Sí | Sí | Sí; `ses_global` migrada | Base descartable y real (12.12, 12.13) |
| Alta, modificación y recuperación de la vinculación (I4) | Sí | Sí | Sí | WinDev simulado y prueba real (12.12, 12.13) |
| Validación de la vinculación al iniciar sesión (I5) | Sí | Sí | Sí (12.14) | WinDev simulado y prueba real desde la interfaz (12.14) |
| `ADMIN_SES` sin operaciones comerciales | Sí | Sí | Ya resulta del control de empresa (sección 3.2) | Sí: `403` en comprobantes y remitos (bases descartables) |
| Operador sin datos del navegador | Sí | Sí | **Sí** (sección 9.2) | Sí, en bases descartables con WinDev simulado |
| UUID del operador en comprobantes y remitos | Sí | Sí | **Sí; migración aplicada sólo en `compras_dev`** | Sí, en bases descartables; sin registraciones en `compras_dev` |
| WinDev recibe usuario numérico y datos del vinculado (I6) | Sí | Sí | Sí (12.15) | WinDev simulado y registraciones reales (12.15) |
| Acceso a SES Compras desde Gestión Ventas (I7) | Sí | Sí | Sí, en WinDev 25 (fuera de este repositorio) (12.16) | Por el propietario, con la URL de desarrollo (12.16) |

## 2. Antecedentes

| Fecha (2026) | Antecedente | Vigencia |
| --- | --- | --- |
| 13/06 | Diseño original: a Compras se entraba desde WinDev con un token temporal y WinDev era la fuente de verdad de la identidad (`99-Historico/Backend/Modulo_Compras_Diseno.docx`). | Reemplazado. |
| 01/07 | Contrato del movimiento de stock: `usuarioId` entero («ID del usuario de la sesión») y `usuarioNombre` («Apellido y nombre») (`99-Historico/Backend/Modulo_Compras_Estado_v1_0_5.docx`). El frontend salió con los valores fijos `1` y «Operador». | La necesidad sigue vigente. |
| 12/08 | WinDev incorpora `GET /apicompras/usuarios` y `POST /apicompras/usuarios/{userID}/vincular`, que persiste en `GPU_WebUser.IDExternal` (commit documental `c4ed2db`). Surgió para el portal y la captura móvil. | Contratos vigentes. |
| 12/08 | Pruebas manuales con WDTestREST usando el identificador **ficticio** `SES-USER-001` sobre `userID = 1`. | Retirado el 08/12/2026 (D15). |
| 20–21/08 | SES incorpora sus usuarios, autenticación y sesiones en `SES_GLOBAL`. La integración de `idExternal` queda pendiente, sin diseño. | Base actual. |
| 07/12 | Diagnóstico del usuario fijo ([documento 11](11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), 27.8), corrección parcial (27.9) y aprobación del diseño de este documento. | Vigente. |

Node nunca consumió los endpoints de usuarios y `ses_usuarios` nunca tuvo `idExternal`.

## 3. Situación actual comprobada

### 3.1 SES (verificado el 07/12/2026 en sólo lectura)

*Situación previa a I3 e I4; el modelo y el formulario vigentes son los de 12.12.*

`ses_global.ses_usuarios`: `id uuid`, `login varchar(100)`, `password_hash text`, `empresa_id uuid`, `rol varchar(30)`, `activo boolean`, `created_at` y `updated_at` (`timestamptz`). Prisma (`SesUsuario`) coincide. **No hay identificador WinDev, apellido ni nombre.** El formulario compartido (`UsuarioForm.jsx`) tiene login, contraseña (sólo alta), empresa (sólo `ADMIN_SES`) y rol; `adminService.js` rechaza cualquier otro campo.

### 3.2 Sesiones y perfiles

- `req.auth = { usuarioId, login, rol, empresaId }`; sesión de ocho horas, revocable (`ses_sesiones.revoked_at`).
- Cada petición revalida que el usuario y la empresa sigan activos y que la empresa de la sesión coincida con la del usuario. Cambiar otros datos del usuario no revoca sus sesiones.
- Las rutas comerciales usan `resolverContextoEmpresa`, que responde `403` sin empresa: hoy `ADMIN_SES` no alcanza la registración. Su único acceso a una base empresarial es la administración de parámetros.
- El inicio de sesión no consultaba WinDev (desde I5 lo hace, 12.14).

### 3.3 WinDev y HFSQL

Verificado por el propietario el 07/12/2026 con HFSQL Control Center (no verificado por un agente):

- `GPU_WebUser` existe en `CSGroupWare`; entonces conservaba la vinculación ficticia de agosto (retirada el 08/12/2026, sección 7).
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

### 4.1 Decisiones de la etapa I2 (API WinDev)

Aprobadas por el propietario el 07/12/2026. D16 a D19 quedaron implementadas con el cierre de I2 (08/12/2026, 12.11); D15 se cumplió el 08/12/2026 y D20 sigue vigente.

| N.º | Decisión | Fundamento |
| --- | --- | --- |
| D15 | `SES-USER-001` **no se toca en I2**. Se quitará más adelante con la desvinculación, con autorización específica. | Es un dato existente; I2 no necesita modificarlo y la operación para quitarlo todavía no existía. **Cumplida:** retirado el 08/12/2026 con autorización (sección 7). |
| D16 | Para cambiar un vínculo se agrega **`desvincular`**, que exige indicar el identificador actual; `vincular` conserva su contrato. Es **idempotente** y no puede eliminar una vinculación distinta de la expresamente solicitada. | Un reemplazo sobre el mismo usuario WinDev no cubre el caso de haber elegido la persona equivocada: hay que liberar el UUID del usuario anterior. `desvincular` + `vincular` cubre ambos casos y un fallo intermedio se reintenta (D12). `vincular` sigue sin sobrescribir. |
| D17 | La concurrencia se protege **bloqueando `GPU_WebUser` en HFSQL** mientras se comprueba y escribe. **Verificada para las solicitudes de la API** (aprobado por el propietario el 08/12/2026, 12.8). Si no se obtiene el bloqueo se **rechaza de inmediato, sin esperas ni reintentos automáticos**. | HFSQL admite duplicados en `IDExternal`. El bloqueo frente a otras aplicaciones no se probó. |
| D18 | `vincular` sólo acepta un **UUID**; `desvincular` acepta el texto actualmente almacenado. | Evitar nuevos identificadores arbitrarios sin impedir que se quite el ficticio. |
| D19 | La consulta devuelve **cada usuario una sola vez**, con el mismo contrato de respuesta: `grupo` queda vacío sin grupo o reúne los nombres separados por coma. | Cumplir el criterio de I2 sin cambiar el contrato existente. |
| D20 | No se construye por ahora una máquina virtual ni otro entorno HFSQL; se aplica la metodología del [documento 13](13-Metodologia-WebDev25-ComputerUse.md). | Desarrollo y compilación en una copia, revisión previa al traslado y pruebas controladas con autorización. |

### 4.2 Decisiones de las etapas I3 e I4

Aprobadas por el propietario el 08/12/2026.

| N.º | Decisión | Fundamento |
| --- | --- | --- |
| D21 | Vinculan `ADMIN_SES` (cualquier empresa) y `ADMIN_EMPRESA` (la suya), con la misma operación. `ADMIN_SES` no se vincula. | El formulario y los servicios ya son compartidos; `ADMIN_SES` se mantiene independiente de WinDev (D5, D11). |
| D22 | Apellido y nombre se copian de GroupWare al vincular y no se editan en SES. | Una sola carga, sin dos versiones que mantener; SES igual los conserva (D3). |
| D23 | No se cambia la empresa de un usuario vinculado: antes hay que desactivarlo y desvincularlo. | El número WinDev sólo tiene sentido dentro de su empresa (D4). |
| D24 | Desactivar conserva el vínculo. A un usuario inactivo se lo puede desvincular expresamente para liberar el usuario WinDev. | Reactivar no exige volver a elegir; la liberación es una acción deliberada. |
| D25 | Un administrador no cambia su propio vínculo ya establecido (sí puede completarlo). | Un cambio interrumpido lo dejaría inactivo y sin poder repararlo. |

### 4.3 Decisiones de la etapa I6

Aprobadas por el propietario el 08/12/2026.

| N.º | Decisión | Fundamento |
| --- | --- | --- |
| D26 | La identidad enviada sale de la sesión autenticada y de los datos del vínculo guardados en SES, sin consultar WinDev al registrar. | Los datos ya están disponibles, el vínculo se valida al ingresar (D10) y cambiarlo revoca las sesiones (D9). |
| D27 | `usuario_id` de comprobantes y remitos guarda el mismo número WinDev que se envía; `creado_por_usuario_id` sigue siendo la identidad propia de SES. | Los registros nuevos dejan de parecer del usuario WinDev `1`. No requiere migración y el historial no se toca. |
| D28 | `usuarioNombre` se envía como «Apellido, Nombre», recortado a 50 caracteres. | Consistencia con los movimientos de Gestión Ventas y con el contrato de julio; 50 es la longitud de `StockMov.usuario_apellido_Nombre`, y la estructura HFSQL no se modifica. |
| D29 | Sin identidad vinculada válida no se registra: no se envía ningún valor sustituto (resuelve P9). | Toda operación comercial debe identificar a la persona en los dos sistemas (D6, D13). |
| D30 | Si WinDev rechaza la operación se aplica el manejo de errores existente, sin tratamiento propio del usuario (resuelve P10 en esa parte). | El rechazo ya deshace el comprobante o el remito; no se justifica otro mecanismo. |

### 4.4 Requisito de seguridad pendiente

**Antes de exponer la API WinDev fuera de la red local debe protegerse el acceso a ella.** En las pruebas de I2, `vincular` y `desvincular` se invocaron sin credenciales: quien alcance la API puede alterar los vínculos. Afecta al acceso por Cloudflare Tunnel del [documento 10](10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md). No está diseñado ni implementado.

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
  windev_user_id ──────────────────────────────▶
  apellido, nombre
```

- La vinculación es consistente sólo si **ambos sentidos coinciden**.
- La unicidad en PostgreSQL es por empresa e identificador WinDev (D4); `ADMIN_SES` no tiene identificador.
- HFSQL **no impide** duplicados en `IDExternal`: la unicidad de ese lado la debe garantizar la lógica.
- Las columnas vigentes se describen en 12.12.

## 7. Contratos existentes y necesidades

**Existentes** (definición en [API REST](03-API-REST.md)): `GET /apicompras/usuarios`, `POST /apicompras/usuarios/{userID}/vincular` y `POST /apicompras/usuarios/{userID}/desvincular`.

Las observaciones que tenía la API antes de I2 (usuarios sin grupo omitidos o con varios grupos repetidos, vínculo que no podía quitarse, falta de protección de concurrencia y de validación del identificador) se atendieron en I2 con los límites de 12.11.

`SES-USER-001`, el identificador ficticio de agosto, **se retiró de `userID = 1` el 08/12/2026** con autorización del propietario: `desvincular` respondió `DESVINCULADO`. La operación sólo vacía `IDExternal` y conserva el registro `GPU_WebUser`; los demás campos no se compararon en HFSQL Control Center. Las menciones posteriores a ese identificador describen pruebas anteriores al retiro.

**Lado SES:** los contratos administrativos de vinculación están en [API REST](03-API-REST.md) (I4). La correspondencia de un usuario se verifica con el `GET` general.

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

PostgreSQL y HFSQL no comparten transacción. La implementación debe proteger la integridad frente a solicitudes concurrentes y fallos entre ambas escrituras, conservando la idempotencia del endpoint. Del lado HFSQL está aprobado el bloqueo de `GPU_WebUser` (D17), verificado entre solicitudes de la API y no frente a otras aplicaciones (12.8). Los fallos entre ambas escrituras se recuperan manualmente (D12).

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
- Entonces la columna entera `usuario_id` conservaba el valor fijo `1`, y WinDev recibía ese número y el **login** de la sesión. Reemplazado en I6 (12.15).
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

Implementado como etapa I7 (12.16).

- Gestión Ventas abre SES Compras en el navegador predeterminado con la dirección configurada, que en producción debe ser la **URL oficial única**.
- El usuario inicia sesión con sus credenciales SES cuando corresponda.
- Sin autenticación automática; no se transmiten contraseñas ni tokens.
- Respeta el acceso único y la asignación ESTABLE/PILOTO por empresa del [documento 10](10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 4: la opción no apunta a una instancia.

La dirección es **configurable en WinDev** (parámetro `SESCompras_URL`). Reemplaza a la propuesta que figuraba sin aprobar.

## 11. Pendientes que requieren decisión

| N.º | Cuestión |
| --- | --- |
| P1 | Resuelta (07/12/2026): la columna del operador se completó y se aplicó a `compras_dev` (9.2). Las demás bases requieren autorización. |
| P2 | Resuelta (07/12/2026): la identidad del operador se mantiene separada de la consolidación de persistencia, en un commit propio posterior al de la Etapa 8. |
| P3 | Resuelta (07/12/2026): no se toca en I2 (D15). Quitarlo requerirá autorización específica. |
| P4 | Resuelta (08/12/2026): D22. La longitud que admite WinDev al recibirlos es de 50 caracteres (D28). |
| P5 | Resuelta (08/12/2026): D23. |
| P6 | Resuelta (08/12/2026): D24. |
| P7 | Unicidad cuando dos empresas SES apunten a la misma instalación WinDev. |
| P8 | Transición: vincular a los usuarios existentes antes de exigir el vínculo al ingresar, sin dejar empresas sin administrador. |
| P9 | Resuelta (08/12/2026): D29. |
| P10 | Resuelta (08/12/2026): D30 y verificación del propietario en WDMap: `StockMov` guarda `usuarioID` y `usuario_apellido_Nombre` (50 caracteres). |
| P11 | Finalidad de `ActivationOK`. |
| P12 | Resuelta en diseño (07/12/2026): D16 a D18. La protección de concurrencia se verificó el 08/12/2026 con los límites de 12.8. |
| P13 | Resuelta (08/12/2026): D21; la API de cada empresa se toma de `ses_empresas.windev_api_url`. |
| P14 | Resuelta (08/12/2026): 12.12. |
| P15 | Dónde vivirá esta administración cuando exista la Administración Central (documento 10, secciones 5 y 16). |

## 12. Estrategia de implementación y criterios de aceptación

**Propuesta de etapas; sólo la división de I2 fue aprobada (12.1).** Cada una requiere autorización. Las de SES se prueban en bases descartables con WinDev simulado y dejan la validación real para el propietario; la de la API WinDev (I2) sigue el [documento 13](13-Metodologia-WebDev25-ComputerUse.md).

| Etapa | Contenido | Criterios de aceptación |
| --- | --- | --- |
| I1 | UUID del operador en comprobantes y remitos. **Implementada, probada en bases descartables y aplicada a `compras_dev` (9.2); auditada por Codex, aprobada y cerrada.** | Migración aditiva sin tocar filas; dos usuarios distinguidos; manual, desde documento y remito; suplantación ignorada; sin identidad no se registra; la versión anterior sigue operando. |
| I2 | API WinDev: consulta sin omitir ni repetir usuarios, validación, concurrencia y desvinculación (12.1). **Terminada (08/12/2026, 12.11).** | Usuarios sin grupo o con varios grupos aparecen una vez; reintentos idempotentes; dos solicitudes concurrentes no duplican el vínculo. |
| I3 | Datos de identidad en `ses_global` (identificador WinDev, apellido y nombre). | Migración aditiva; unicidad por empresa; usuarios existentes intactos. |
| I4 | Administración: alta, completar, modificar y reintentar. | Alta incompleta inactiva; mismo UUID al reintentar; confirmación; sesiones revocadas; usuario WinDev ocupado rechazado. |
| I5 | Transición y validación al iniciar sesión. | Usuarios existentes vinculados; ingreso rechazado con motivo; `ADMIN_SES` ingresa con WinDev caído; sin consultas de vínculo durante la operación. |
| I6 | Envío del usuario vinculado a WinDev. | `StockMov` muestra la persona correcta en comprobantes y remitos; prueba real del propietario. |
| I7 | Acceso desde Gestión Ventas. **Implementada, probada y cerrada (12.16).** | Abre la URL oficial; pide credenciales SES; no transmite secretos. La URL oficial depende del despliegue. |

**Estado (08/12/2026):** I1 e **I2 cerradas**. **I3 e I4 cerradas funcionalmente** por el propietario (12.12, 12.13). **I5 cerrada funcionalmente** por el propietario (12.14). **I6 cerrada funcionalmente** por el propietario (12.15). **I7 cerrada** (12.16). **Proyecto de identidad y vinculación de usuarios cerrado.**

### 12.1 División aprobada de I2

| Paso | Contenido | Estado |
| --- | --- | --- |
| I2.1 | Consulta de usuarios `GET` (D19). | **Terminada** (12.4, 12.5). |
| I2.2 | Fortalecimiento de la vinculación existente (D17, D18). | **Terminada** (12.6, 12.8 a 12.10). |
| I2.3 | Incorporación de la desvinculación (D16). | **Terminada** (12.7 a 12.10). |
| I2.4 | Verificación funcional y consolidación documental. | **Terminada** (12.11). |

Las secciones 12.2 a 12.10 son el registro cronológico: lo que allí figura como pendiente o sin autorizar describe ese momento. El estado vigente es el de 12.11.

### 12.2 I2.1 en la copia experimental (07/12/2026)

Cambios en `obtenerUsuariosGroupWare` de `gestionCompras_API_PruebaIA`:

- `LEFT JOIN` con grupos en lugar de `INNER JOIN`, ordenado por usuario y nombre de grupo;
- una entrada por usuario, con los nombres de sus grupos separados por coma en `grupo`; `cantidad` pasa a contar usuarios;
- tres correcciones menores de la prueba de Computer Use: los mensajes de error al declarar `GPU_User` y `GPU_Group`, y la liberación de `GPU_WebUser` al terminar.

**Comprobado:** recompilación con 0 errores y 0 advertencias; proyecto original sin cambios. **No comprobado:** el comportamiento. La compilación no valida la consulta SQL, que es texto; no se ejecutó, generó ni publicó, ni se accedió a HFSQL.

### 12.3 Traslado al proyecto original e intento de prueba (07/12/2026)

El propietario aprobó el código de 12.2 y autorizó su traslado y las pruebas del `GET`, sin publicar.

| Paso | Resultado |
| --- | --- |
| Respaldo previo | `C:\Users\Dario\respaldos-ses\webdev_original_antes_I2_1_20261207195332`: 1043 archivos idénticos por SHA-256 (manifiesto `D1FA82B367EA24AE3AD6204D57443C17A661E973670FA84E26F479B65656BA18`) y exportación del registro REST. |
| Texto trasladado | `obtenerUsuariosGroupWare` idéntico, carácter por carácter, al aprobado. |
| Compilación del original | 0 errores y 0 advertencias. |
| Prueba del código nuevo | **No realizada** (ver abajo). |

**Impedimento.** En esta PC, IIS sirve `/apicompras` desde `Exe\gestionCompras_API.wdl` del proyecto original, y «Depurar Webservice» (paso previo a WDTestREST) **regenera ese archivo**: probar exige desplegar localmente, lo que no estaba autorizado.

**Incidente.** Al iniciar la depuración, el archivo servido fue reemplazado a las 19:59:59. Se restauró desde el respaldo a las 20:00:29 y se verificó por SHA-256; el log de la API no registró actividad en ese intervalo. El registro REST no cambió. El asistente de instalación y la ventana de prueba se cerraron sin ejecutar. El archivo generado se conservó en la carpeta del respaldo.

**Estado resultante:** el código fuente del original contiene I2.1 y **la API servida sigue siendo la anterior** (30/11/2026). Cualquier generación o depuración posterior del original desplegará I2.1.

**Línea base de la versión anterior** (un `GET /apicompras/usuarios` a `localhost` posterior a la restauración; no prueba I2.1): HTTP 200, `ok` verdadero, 2 entradas y 2 usuarios únicos (`userID` 1 y 3), cada uno con un grupo; `idExternal` es `SES-USER-001` en el 1 y texto vacío (no `null`) en el 3; campos sin cambios.

**Escenarios pendientes:**

| Escenario | Situación |
| --- | --- |
| Usuarios únicos, `idExternal` conservado y JSON | Verificables al probar, contra la línea base. |
| Usuarios con varios grupos | **No verificable con los datos actuales:** ninguno de los listados tiene más de un grupo. |
| Usuarios sin grupo | Sin determinar: la versión anterior los omite y no se consultó `GPU_User` directamente. |

### 12.4 Despliegue local y prueba (07/12/2026)

Autorizados por el propietario después de 12.3. La API local se reemplazó a las 20:02:46 (`Exe\gestionCompras_API.wdl`, SHA-256 `DD1D8A6423B4645EDBB8E9781E774FA8B3BE772FF435BA12F2771E7BCF677DEA`). La versión anterior está en el respaldo de 12.3.

`GET /apicompras/usuarios` con WDTestREST (200 en 127 ms) y, terminada la depuración, tres repeticiones contra IIS con el mismo resultado:

| Comprobación | Resultado |
| --- | --- |
| Usuarios | `ok` verdadero, `cantidad` 3, tres `userID` distintos (la versión anterior devolvía 2). |
| Sin grupo | `userID` 2, antes omitido, aparece una vez con `grupo` vacío. |
| Con un grupo | `userID` 1 y 3, sin cambios. |
| `idExternal` | `SES-USER-001` conservado en el 1; texto vacío en el 2 y el 3. |
| NULL y JSON | Sin valores `null`; mismos seis campos. |
| Log de la API | «Usuarios obtenidos: 3», sin errores. |
| Estado | `GET /apicompras/status`: activo, base activa. |

**Sin verificar:** usuarios con **varios grupos** (no existen en los datos; no se modificaron). La unión de nombres con coma no se ejecutó nunca. En esta prueba no se ejercitaron los demás endpoints (ver 12.5); el archivo desplegado es menor que el anterior (136 244 frente a 138 823 bytes) y la diferencia no está explicada.

No se ejecutaron `POST` ni se modificaron datos HFSQL.

### 12.5 Regresión de los `GET` que consume SES (07/12/2026)

Autorizada por el propietario porque el despliegue de 12.4 reemplazó la biblioteca completa. Se hicieron 60 solicitudes `GET` a `http://localhost/apicompras` contra el mismo archivo desplegado (SHA-256 sin cambios): 60 respondieron HTTP 200 y las respuestas inspeccionadas fueron JSON válido. Cuando Node tiene un validador o un cliente propio de la lectura, se ejecutó ese mismo código, sin persistir en PostgreSQL. **No se detectaron regresiones.**

| `GET /apicompras/…` | Comprobación | Resultado |
| --- | --- | --- |
| `status` | Cliente de estado de Node | Disponible; API y base activas. |
| `articulos/count`, `articulos/inicial/{desde}/{hasta}` | Catálogo completo, en rangos de 2.000, con el mapeo de la sincronización | 12.347 de 12.347 artículos; ninguno rechazado. |
| `articulos/sync/{fecha}` | Desde el 01/11/2026, mismo mapeo | 70 artículos; ninguno rechazado. |
| `proveedores/sync/{fecha}` | Sin fecha y desde el 01/11/2026; campos que usa Node | 337 y 1; sin incompatibilidades. |
| `articulos/por-id/{proveedor}/{articulo}` | 11 artículos del proveedor 149 contra la captura del 30/11/2026 | Mismos campos y tipos; sin cambios en descripción, código de barras, código de proveedor, `pack_compra` ni `relacion_existe`. Ficha general (proveedor 0) y artículo inexistente (lista vacía) correctos. |
| `articulos/por-proveedor`, `por-codigo-barras`, `por-codigo-ses`, `por-descripcion` | Casos con resultado; código inexistente en los dos primeros | Devuelven el artículo esperado o una lista vacía, sin objetos `error`. |
| `sucursales`, `sucursales/depositos/{id}` | Sucursal existente e inexistente | 1 sucursal y 2 depósitos; la inexistente devuelve `data: null`, que Node trata como lista vacía. |
| `tributos`, `tributos-roles`, `iva-tipos` | Validadores de Node | 9 tributos, 3 roles y 3 alícuotas. |
| `operaciones/{operacionID}` | Operación aplicada del 30/11/2026 e inexistentes | La aplicada conserva campos y tipos; las demás responden `NO_ENCONTRADA`. |

**Log de la API:** sin entradas `ERROR` ni `WARN`; las solicitudes de la prueba sólo agregaron mensajes de inicio y conexión correcta. Estos endpoints no registran su resultado en el log, por lo que el log por sí solo no prueba el éxito.

**No verificado:**

- Los `POST` que usa SES (`comprobantes/actualizar-articulos-stock`, `stock/actualizar`, `articulos-proveedores/actualizar`, `articulos/incorporar-codigo-barras`): tienen efectos comerciales y no estaban autorizados. **Su funcionamiento con la biblioteca nueva no está comprobado.**
- El recorrido completo a través de las rutas de Node (sesión, traducción de identificadores y persistencia de las sincronizaciones).
- Los estados `ERROR`, `RECIBIDA` y `PROCESANDO` de una operación, y el estado no disponible de la API.
- Respuestas previas al despliegue para comparar, salvo `por-id` y `operaciones`: el resto se contrastó con lo que exige el código de Node.
- Usuarios con varios grupos (12.4).

### 12.6 I2.2 en la copia experimental (07/12/2026)

Autorizada por el propietario. Sólo cambió `vincularUsuarioGroupWare` de `gestionCompras_API_PruebaIA`. **Recompilación con 0 errores y 0 advertencias.** No se ejecutó, generó ni publicó, no se accedió a HFSQL y los fuentes y la biblioteca servida del original no cambiaron. Compilar no verifica el bloqueo, la consulta SQL ni la validación.

**Decisiones técnicas** (aprobadas por el propietario):

| Decisión | Fundamento |
| --- | --- |
| `idExternal` debe tener formato UUID `8-4-4-4-12` hexadecimal; si no, `DATOS_INVALIDOS` antes de abrir la conexión. No se exige versión ni variante. | D18. Se comprueba carácter por carácter para no depender del dialecto de expresiones regulares de WLanguage. |
| El UUID se pasa a minúsculas antes de comparar y guardar. | Evita que el mismo UUID escrito con otra capitalización cuente como otro. SES (PostgreSQL) los entrega en minúsculas. |
| `HLockFile("GPU_WebUser", hLockWrite)` antes de leer el vínculo actual; se libera con `HUnlockFile` en las 12 salidas posteriores. | D17. El bloqueo de escritura permite leer a los demás (la consulta `GET` no se detiene), pero impide que otra aplicación modifique el archivo o lo bloquee. |
| Si no se obtiene el bloqueo, no se escribe y se responde `ERROR_GRABACION`. | Falla cerrada, sin estados nuevos; el reintento es manual (D12). |
| El `UPDATE` sólo afecta un `IDExternal` vacío o `NULL`. | Segunda barrera contra el reemplazo, independiente del bloqueo. |
| Si al releer después del `UPDATE` hay otro identificador, se responde `YA_VINCULADO_OTRO_USUARIO`. | Antes ese caso habría informado `VINCULADO`. Sólo es alcanzable si el bloqueo no protegiera. |

**Correcciones posteriores a la revisión del código** (autorizadas por el propietario; mismo procedimiento y misma copia, recompilada con 0 errores y 0 advertencias; sin ejecutar):

| Corrección | Fundamento |
| --- | --- |
| Después del `INSERT` se vuelve a leer `IDExternal` por `UserID`. Si la lectura falla, `ERROR_SQL`; si el valor no es el pedido, `ERROR_GRABACION`. | Que el `INSERT` no devuelva error no demuestra que el vínculo quedó grabado. El `UPDATE` ya se releía. |
| El control de duplicados se ejecuta antes de responder `YA_VINCULADO`. | `IDExternal` admite duplicados: la repetición de una solicitud no debe confirmar un vínculo que no es único. |
| Bloque `CASE EXCEPTION:` que libera el bloqueo, cierra `GPU_WebUser`, cancela las declaraciones, cierra la conexión, registra el detalle en el log y responde `ERROR_GRABACION` sin exponerlo. | Un error fatal salta las liberaciones escritas en cada salida. Cuatro indicadores evitan liberar lo que no llegó a tomarse. |
| El UUID compuesto sólo por ceros responde `DATOS_INVALIDOS`. | Tiene el formato correcto pero no identifica a ningún usuario. |
| Se quitó la variable `GPU_WebUser is Data Source`. El archivo se nombra siempre como texto y se cierra con `HClose` antes de `HCancelDeclaration`. | Un mismo nombre designaba una variable y un archivo declarado. El patrón anterior figura en un [ejemplo de PC SOFT](https://help.windev.com/en-US/?1000003044204&name=hdeclareexternal_function&product=WD): era una ambigüedad, no un error demostrado. [`HCancelDeclaration`](https://doc.windev.com/en-US/?3044174&name=hcanceldeclaration_function) requiere el archivo cerrado. |

**Requisito para el traslado al proyecto original.** `CASE EXCEPTION:` sólo se ejecuta si el procedimiento tiene activada la opción: encabezado del código «En caso de excepción» → «Implementar un tratamiento específico» → «Ejecutar tratamiento ('CASE EXCEPTION:' en el código)». **Copiar el texto no la copia**, y sin ella el procedimiento compila igual sin advertencias. Debe verificarse que el encabezado muestre «ejecutar CASE EXCEPTION» ([gestión automática de excepciones](https://doc.windev.com/en-US/?3034013&name=automatic_management_exceptions)). En la copia quedó activada y persistió al recargar.

**Alcance del tratamiento de excepciones.** No cubre la caída del proceso ni el reinicio del servidor. Abarca todo el procedimiento: un error fatal anterior a la conexión también respondería `ERROR_GRABACION` (sin verificar). Si ocurriera después de grabar, la respuesta sería `ERROR_GRABACION` y el reintento respondería `YA_VINCULADO`.

**Contrato:** mismos campos y estados. Cambian estos comportamientos:

- `idExternal` se devuelve en minúsculas.
- Pedir `SES-USER-001` responde `DATOS_INVALIDOS` en lugar de `YA_VINCULADO` (consecuencia de D18; el dato no se toca). Lo mismo el UUID de ceros.
- Repetir un vínculo que ya está duplicado responde `SES_USUARIO_YA_VINCULADO` en lugar de `YA_VINCULADO`.
- Un error inesperado responde `ERROR_GRABACION` en el formato del contrato.

SES no consume hoy este endpoint. El [documento 03](03-API-REST.md) se actualizó al cerrar I2.

**Sin cambiar.** La variable `GPU_User is Data Source` conserva el mismo patrón, también presente en `obtenerUsuariosGroupWare`: quedó fuera de lo autorizado.

**Límites del bloqueo.** La [documentación de HLockFile](https://doc.windev.com/en-US/?3044153&name=hlockfile_function) (consultada en su versión 2026, no la 25) indica que aplica a archivos HFSQL cliente/servidor, que devuelve `False` si no puede bloquear, que reintenta 50 veces por omisión, que no puede bloquearse un archivo con un registro bloqueado por otra aplicación y que no tiene efecto en modo monousuario. **No indica** si funciona con archivos declarados con `HDeclareExternal`, ni si dos solicitudes simultáneas del mismo webservice cuentan como aplicaciones distintas, ni si las consultas SQL propias escriben sin ser frenadas por el bloqueo. No se encontró un impedimento, pero **D17 sigue sin resolver hasta probarlo**. La desvinculación (I2.3) deberá usar el mismo bloqueo.

**Pruebas pendientes.** Requieren autorización: trasladar, respaldar, desplegar en la API local y ejecutar `POST`.

| Orden | Prueba | Esperado | Escribe |
| --- | --- | --- | --- |
| 1 | `SES-USER-001`, UUID de ceros, texto corto, 36 caracteres con guiones mal ubicados o no hexadecimales, vacío y JSON inválido | `DATOS_INVALIDOS` o `JSON_INVALIDO` | No |
| 2 | Cuerpo sin `idExternal` (comportamiento heredado, desconocido) | Respuesta controlada, con `DATOS_INVALIDOS` o, si es un error fatal, `ERROR_GRABACION` y registro en el log | No |
| 3 | `userID` inexistente con un UUID | `USUARIO_NO_ENCONTRADO` | No |
| 4 | `userID` 1 con un UUID: **primera comprobación de que el bloqueo se obtiene** | `YA_VINCULADO_OTRO_USUARIO`; `SES-USER-001` intacto | No |
| 5 | Igual que 4 con `GPU_WebUser` bloqueado desde otra aplicación | `ERROR_GRABACION` tras los reintentos; medir la demora | No |
| 6 | Alta sin registro previo en `GPU_WebUser` y alta sobre registro con `IDExternal` vacío | `VINCULADO` en ambos, después de la relectura; confirmar con `GET` | **Sí** |
| 7 | Repetir, también en mayúsculas; otro UUID al mismo usuario; mismo UUID a otro usuario | `YA_VINCULADO`, `YA_VINCULADO_OTRO_USUARIO`, `SES_USUARIO_YA_VINCULADO` | No, si 6 resultó |
| 8 | Dos solicitudes simultáneas, repetidas: mismo UUID a dos usuarios, y dos UUID al mismo usuario | Un solo `VINCULADO`; sin duplicados en el `GET` | **Sí** |

- Las pruebas 6 a 8 dejan vínculos: se ejecutarán junto con las de `desvincular` (12.7), previa autorización y con respaldo de `GPU_WebUser`.
- En la prueba 8 usar sólo dos solicitudes en curso: con tres, el servidor ya rechaza conexiones (`backend/src/services/windevHttp.js`). Que no aparezcan duplicados no demuestra por sí solo que las solicitudes se hayan superpuesto; la prueba 5 es la que muestra la exclusión de forma determinista.
- **Liberación ante excepciones:** no hay una entrada conocida que provoque un error fatal con el bloqueo tomado. Probarlo requiere inducirlo temporalmente en la copia desplegada, con autorización: se espera `ERROR_GRABACION`, el registro en el log y que la solicitud siguiente obtenga el bloqueo. Hasta entonces queda **sin verificar**.
- **Sin prueba prevista:** la respuesta ante un duplicado preexistente y las dos salidas nuevas posteriores al `INSERT` (lectura fallida o valor distinto) exigen fabricar datos o fallas; no hacerlo sin autorización. Quedan verificadas sólo por lectura del código.

### 12.7 I2.3 en la copia experimental (08/12/2026)

Autorizada por el propietario. En `gestionCompras_API_PruebaIA` se agregó el procedimiento `desvincularUsuarioGroupWare` y su punto de entrada en `WebserviceREST`; `vincularUsuarioGroupWare` no cambió. **Recompilación con 0 errores y 0 advertencias** y código verificado después de recargarlo desde disco. No se ejecutó, generó ni publicó, no se accedió a HFSQL y el proyecto original y la biblioteca servida no cambiaron.

#### Contrato REST

```http
POST /apicompras/usuarios/{userID}/desvincular
Content-Type: application/json

{ "idExternal": "identificador que se quiere quitar" }
```

`{userID}` es el `UserID` de GroupWare. La respuesta es JSON, igual que en `vincular`: el resultado se expresa en `ok` y `estado`.

| `estado` | `ok` | Cuándo | Otros campos | Escribe |
| --- | --- | --- | --- | --- |
| `DESVINCULADO` | `true` | El vínculo solicitado existía y se verificó que quedó vacío. | `userID`, `idExternal` (como se recibió) | Sí |
| `YA_DESVINCULADO` | `true` | El usuario no tiene registro en `GPU_WebUser` o su `IDExternal` está vacío. | `userID` | No |
| `VINCULO_DISTINTO` | `false` | El usuario tiene otro identificador. | `userID`, `idExternalActual`, `error` | No |
| `USUARIO_NO_ENCONTRADO` | `false` | No existe en `GPU_User`. | `userID`, `error` | No |
| `DATOS_INVALIDOS` | `false` | Cuerpo vacío, `idExternal` vacío o `userID` no positivo. | `error` | No |
| `JSON_INVALIDO` | `false` | El cuerpo no es JSON. | `error` | No |
| `ERROR_CONFIGURACION`, `ERROR_CONEXION`, `ERROR_GROUPWARE` | `false` | Fallos previos a la consulta. | `error` | No |
| `ERROR_SQL` | `false` | Falla una consulta, incluida la verificación posterior a la escritura. | `error` | Puede haber escrito |
| `ERROR_GRABACION` | `false` | No se obtiene el bloqueo, falla el `UPDATE`, la verificación no encuentra el campo vacío o hay un error inesperado. | `error` | Puede haber escrito |

Ante `ERROR_SQL` o `ERROR_GRABACION` el reintento es manual (D12) y seguro: si la escritura había ocurrido, responde `YA_DESVINCULADO`.

#### Decisiones y fundamentos

Aprobadas con los resultados de 12.8.

| Decisión | Fundamento |
| --- | --- |
| `POST` sobre un recurso propio, con el identificador en el cuerpo. | Simétrico con `vincular`; el identificador no queda en la URL. |
| Estados nuevos `DESVINCULADO`, `YA_DESVINCULADO` y `VINCULO_DISTINTO`; los de error son los existentes. | `YA_VINCULADO_OTRO_USUARIO` diría algo distinto de lo que ocurre al desvincular. |
| `YA_DESVINCULADO` es éxito. | Idempotencia: el estado pedido ya se cumple. **No** informa si ese identificador está vinculado a otro usuario. |
| No se exige UUID. La coincidencia es exacta; sólo si lo recibido es un UUID no se distinguen mayúsculas. | D18: debe poder quitarse `SES-USER-001`. `vincular` guarda los UUID en minúsculas y aceptarlos en mayúsculas mantiene la simetría. |
| Se comprueba primero que el usuario exista. | Requisito. Consecuencia: no se puede quitar por este medio un registro de `GPU_WebUser` sin usuario en `GPU_User`. |
| Mismo `HLockFile("GPU_WebUser", hLockWrite)` que `vincular`, antes de leer. | D17: ambas operaciones se excluyen entre sí. **Sin verificar.** |
| `UPDATE` sólo de `IDExternal` (a texto vacío), condicionado a `UserID` y al valor leído. | Preserva el registro y sus demás campos; segunda barrera contra quitar otro vínculo. |
| Se relee: debe existir el registro y estar vacío. | Que el `UPDATE` no dé error no demuestra que escribió. |
| Procedimiento interno `LiberarRecursos`, llamado en todas las salidas posteriores a la conexión y desde `CASE EXCEPTION:`. | Un solo lugar libera sólo lo que se llegó a tomar. |
| `GPU_User` y `GPU_WebUser` se nombran siempre como texto. | Evita la ambigüedad corregida en I2.2. |
| No se controlan duplicados. | Quitar el vínculo de un usuario no puede crearlos, y permite corregir uno existente. |

**Requisito para el traslado al original:** crear el procedimiento, **activar el tratamiento de excepciones** en su encabezado ([documento 13](13-Metodologia-WebDev25-ComputerUse.md), 4.7) y agregar el punto de entrada (`POST`, solicitud y respuesta JSON, sin deserialización automática, `{nUserID}` como parámetro del procedimiento). Copiar el texto no crea ninguna de las dos configuraciones.

#### Pruebas pendientes

Se ejecutan junto con las de `vincular` (12.6), previa autorización. Preparar un vínculo de prueba sobre un usuario sin vínculo; **`userID` 1 sólo se usa en pruebas que no escriben**.

| Orden | Prueba | Esperado | Escribe |
| --- | --- | --- | --- |
| D1 | Cuerpo vacío, JSON inválido, sin `idExternal`, `idExternal` vacío | `DATOS_INVALIDOS` o `JSON_INVALIDO`; sin `idExternal`, respuesta controlada | No |
| D2 | `userID` inexistente | `USUARIO_NO_ENCONTRADO` | No |
| D3 | `userID` 1 con un UUID, y con `ses-user-001` en minúsculas | `VINCULO_DISTINTO`; `SES-USER-001` intacto | No |
| D4 | Usuario sin vínculo, sin registro y con registro vacío | `YA_DESVINCULADO` | No |
| D5 | Con `GPU_WebUser` bloqueado desde otra aplicación | `ERROR_GRABACION`; sin cambios | No |
| D6 | Vincular, desvincular con otro UUID, desvincular con el correcto en mayúsculas y repetir | `VINCULO_DISTINTO`, `DESVINCULADO`, `YA_DESVINCULADO`; los demás campos del registro sin cambios (comparar antes y después) | **Sí** |
| D7 | Volver a vincular el mismo UUID a otro usuario | `VINCULADO` | **Sí** |
| D8 | `vincular` y `desvincular` simultáneos sobre el mismo usuario, repetidos | Resultado coherente con alguno de los dos órdenes; sin duplicados | **Sí** |

La liberación ante excepciones y las salidas de verificación fallida quedan **sin verificar**, igual que en 12.6. Quitar `SES-USER-001` no forma parte de estas pruebas: requiere autorización específica (D15).

La restricción comercial de `ADMIN_SES` (D5) ya resulta del control actual y quedó cubierta con una prueba explícita en I1.

### 12.8 Traslado y pruebas conjuntas de I2.2 e I2.3 (08/12/2026)

Autorizadas por el propietario. Los dos procedimientos y el punto de entrada `desvincular` se trasladaron al proyecto original y se desplegaron en la API local. **Reemplaza las listas de pruebas pendientes de 12.6 y 12.7**, con las excepciones indicadas abajo.

**Respaldo previo** en `C:\Users\Dario\respaldos-ses\webdev_original_antes_I2_3_20261208001512` (proyecto completo con manifiesto SHA-256, registro REST, copia de seguridad HFSQL de `CSGroupWare` y exportación de `GPU_WebUser` inicial y final).

**Versión temporal.** Para probar el bloqueo, ambos procedimientos tuvieron durante las pruebas una pausa de 20 segundos y una excepción provocada, activadas sólo por dos UUID ficticios. Se quitaron; después, ambos textos resultaron idénticos a los aprobados, compilaron con 0 errores y 0 advertencias y se volvieron a desplegar. **API servida definitiva:** `Exe\gestionCompras_API.wdl`, SHA-256 `BB9B775D…B1B8B`.

| Grupo | Resultado |
| --- | --- |
| Bloqueo | `HLockFile` funciona con los archivos declarados: se obtiene, no frena la escritura propia y permite el `GET` en paralelo. Mientras una solicitud lo retiene, otra (`vincular` o `desvincular`, mismo u otro usuario) recibe `ERROR_GRABACION` «No se pudo bloquear» y no escribe. |
| Excepciones | En ambos procedimientos: `ERROR_GRABACION`, detalle en el log y la solicitud siguiente obtiene el bloqueo. |
| Funcionales e idempotencia | Estados de 12.6 y 12.7 obtenidos, con la salvedad del cuerpo inválido. Mayúsculas aceptadas. `userID` 1 rechazó `vincular` y `desvincular` y conservó `SES-USER-001`. |
| Concurrencia sin demora | 30 rondas (mismo UUID a dos usuarios; dos UUID al mismo usuario; `vincular` y `desvincular` a la vez): todas coherentes y sin duplicados. |
| Versión definitiva | Prueba de humo correcta; los dos UUID de la versión temporal ya no demoran ni fallan. Las pruebas anteriores corrieron sobre la versión temporal. |
| Datos | `GPU_WebUser` final idéntico al inicial (3 registros, mismo SHA-256 de la exportación) y sin bloqueos pendientes. No se borraron registros. |
| Regresión | 50 `GET` de la batería de 12.5, todos HTTP 200 y sin diferencias. En el log, los únicos `ERROR` son los 30 rechazos de bloqueo y las 2 excepciones provocadas. |

**Hallazgos.** El propietario autorizó corregir sólo el primero (12.9), mantener el segundo como está y documentar el tercero:

1. **El JSON inválido o sin `idExternal` no se detecta.** `StringToJSON` no lanzó excepción y la lectura del campo ausente no devolvió texto vacío. `JSON_INVALIDO` no se obtuvo nunca. `vincular` responde `DATOS_INVALIDOS` («debe ser un UUID»); `desvincular` sigue adelante y responde `YA_DESVINCULADO` (`ok` verdadero) si el usuario no tiene vínculo, o `VINCULO_DISTINTO` si lo tiene. No escribió en ningún caso. Contradice las filas `DATOS_INVALIDOS` y `JSON_INVALIDO` del contrato de 12.7.
2. **El bloqueo rechaza sin esperar** (unos 140 ms): en 26 de las 30 rondas simultáneas una solicitud recibió `ERROR_GRABACION`. El consumidor (I4) debe tratarlo como reintentable.
3. **Límite de conexiones:** con solicitudes consecutivas muy seguidas, el servidor respondió HTTP 500 `ERR_MAX_CONNECTION` (máximo 10) en dos solicitudes (`vincular` y el `GET` que le seguía); las pruebas se repitieron espaciadas, 1,5 a 2 segundos entre pasos. El mensaje atribuye el máximo a la configuración del sitio. Las rechazadas no escribieron. **No se modificó el límite** ni se midió cuántas conexiones quedan abiertas o cuánto tardan en liberarse.

**Sin verificar:**

- El bloqueo frente a otra aplicación (Gestión Ventas).
- El alta por `INSERT`: los usuarios de prueba ya tenían registro.
- La baja de un identificador histórico no UUID (prueba opcional omitida).
- El duplicado preexistente y las salidas de verificación fallida.
- Los `POST` comerciales con la biblioteca nueva y los usuarios con varios grupos.

**Desvío del plan:** el paso 0.1 preveía detener el backend de SES durante la ventana de prueba y **no se detuvo**. No se encontraron en su código tareas periódicas que llamen a WinDev y los datos finales coinciden con los iniciales, pero no se registró si el backend envió solicitudes en ese lapso; podrían haber ocupado conexiones del límite anterior.

### 12.9 Corrección de la validación del cuerpo en la copia (08/12/2026)

Autorizada por el propietario. Cambió sólo la lectura del cuerpo de `vincularUsuarioGroupWare` y `desvincularUsuarioGroupWare` en `gestionCompras_API_PruebaIA`. **Recompilación con 0 errores y 0 advertencias.** No se ejecutó, generó ni publicó; los fuentes del original y la biblioteca servida no cambiaron (mismo SHA-256).

**Causa:** [`StringToJSON`](https://doc.windev.com/en-US/?1000024531=) informa el fallo en `ErrorOccurred` en lugar de lanzar una excepción, y leer un campo ausente no devolvía texto vacío.

| Cuerpo | Respuesta esperada |
| --- | --- |
| JSON malformado (`ErrorOccurred` o excepción) | `JSON_INVALIDO` |
| Sin `idExternal` ([`..Exist`](https://doc.windev.com/en-US/?1000020570=&name=Exist_R)), `null`, vacío o sólo espacios | `DATOS_INVALIDOS`, «idExternal es obligatorio» |

Las dos respuestas salen antes de abrir la conexión: no leen ni escriben HFSQL. El resto de ambos procedimientos, el bloqueo y los estados no cambiaron.

**Sin verificar: el comportamiento.** Se apoya en la documentación (consultada en línea, no la de la versión 25); compilar no lo comprueba. En particular, no se sabe si `StringToJSON` tolera algún cuerpo malformado que sí contenga `idExternal` (por ejemplo, sin la llave final): en ese caso se procesaría como válido.

**Fuera de esta corrección:** un `idExternal` numérico, booleano, objeto o lista no se rechaza por su tipo (la documentación no define constantes para distinguirlo). `vincular` los rechaza por no ser UUID; `desvincular` podría responder `YA_DESVINCULADO` sin escribir.

**Pruebas al trasladar (requieren autorización):** en ambos endpoints, sobre un usuario sin vínculo y otro con vínculo: texto que no es JSON, sin llave final, coma sobrante, `{}`, otro nombre de campo, lista como raíz, `null`, vacío y sólo espacios (ninguno debe responder `ok` ni escribir); después, un ciclo válido de `vincular` y `desvincular`.

**Pendientes de verificación que se mantienen:** los de 12.8.

### 12.10 Traslado y pruebas de la validación del cuerpo (08/12/2026)

Autorizadas por el propietario, que aprobó conceptualmente 12.9 y pidió comprobar además que `idExternal` sea texto.

**Comprobación de tipo.** WLanguage lo permite de forma nativa: `jBody.idExternal..Type` comparado con `wlString`, `wlAnsiString` y `wlUnicodeString`. Se incorporó en ambos procedimientos y reemplaza la comparación con `Null`; el mensaje pasa a «idExternal es obligatorio y debe ser texto».

**Traslado.** Respaldo previo en `C:\Users\Dario\respaldos-ses\webdev_original_antes_fix_json_20261208005635` (1.043 archivos idénticos por SHA-256, registro REST y exportación de `GPU_WebUser`). Los dos procedimientos del original quedaron iguales a los de la copia, compilaron con 0 errores y 0 advertencias y se desplegaron. **API servida:** SHA-256 `320D6A85…9D864`.

**Pruebas.** 20 cuerpos en cada endpoint, sobre un usuario con vínculo y otro sin vínculo (usuarios 2 y 3), comprobando los datos después de cada solicitud.

| Cuerpo | Respuesta de ambos endpoints | Escribe |
| --- | --- | --- |
| Texto que no es JSON, sin llave final, comillas simples, texto después del objeto, campo sin valor | `JSON_INVALIDO` | No |
| Vacío, `{}`, otro nombre de campo | `DATOS_INVALIDOS` | No |
| `idExternal` nulo, vacío, sólo espacios, número, `true`, `false`, objeto, lista, lista vacía | `DATOS_INVALIDOS` | No |
| Raíz que es una lista o un texto | `ERROR_GRABACION` «Error inesperado»; el log registra «El variant no es un objeto» | No |
| **Coma sobrante** (`{"idExternal":"…",}`) | **Éxito: se procesa como válido** | **Sí** |

Solicitudes válidas correctas: `vincular` y `desvincular`, repeticiones, UUID en mayúsculas, JSON con saltos de línea y campos adicionales, y un identificador no UUID en `desvincular`.

**Datos:** la exportación final de `GPU_WebUser` es idéntica a la inicial y `SES-USER-001` no cambió. Durante las pruebas, la coma sobrante escribió tres veces sobre los usuarios 2 y 3; se restauró con los propios endpoints.

**Limitaciones comprobadas (sin corregir):**

1. `StringToJSON` **tolera la coma sobrante** y no activa `ErrorOccurred`. No se cumple por completo el requisito de que un JSON malformado nunca produzca éxito ni cambios. Escribe sólo el identificador que el cuerpo trae. Rechazarlo exigiría analizar el texto por cuenta propia, descartado por el propietario. No se exploraron otras tolerancias del analizador.
2. Una raíz que no es un objeto se rechaza sin escribir, pero con el estado de error inesperado en lugar de `DATOS_INVALIDOS`.

No se repitieron las rondas de concurrencia ni la regresión completa: no cambiaron el bloqueo ni los demás endpoints. Siguen vigentes los escenarios sin verificar de 12.8.

### 12.11 Cierre de la etapa I2 (08/12/2026)

El propietario aceptó expresamente las limitaciones del tratamiento JSON y **dio por terminada I2**, sin más cambios de código ni pruebas. API local servida: `Exe\gestionCompras_API.wdl`, SHA-256 `320D6A858202C65846D01B0882B56B488D081661F7E5D3162F0D1B252E89D864`. Los contratos definitivos están en [API REST](03-API-REST.md).

#### Implementado y verificado

| Funcionalidad | Evidencia |
| --- | --- |
| Consulta con cada usuario una sola vez, incluidos los que no tienen grupo; `idExternal` vacío sin vínculo. | 12.4 |
| `vincular`: sólo UUID, en minúsculas, sin reemplazar ni duplicar, con relectura después de actualizar, idempotente. | 12.8 |
| `desvincular`: quita sólo el vínculo indicado, conserva el registro, idempotente. | 12.8 |
| Bloqueo de `GPU_WebUser` entre solicitudes de la API, con rechazo inmediato; liberación ante excepciones. | 12.8 |
| Rechazo del cuerpo vacío o malformado y de `idExternal` ausente, vacío o que no sea texto. | 12.10 |
| Sin regresiones en los `GET` que consume SES. | 12.5, 12.8 |

Las pruebas de bloqueo, excepciones y concurrencia corrieron antes de la corrección del cuerpo (12.10), que no cambió esas partes; las de bloqueo y excepciones usaron una versión temporal con una pausa y una falla provocada, ya retiradas.

#### Limitaciones y comportamientos aceptados

| Limitación | Fundamento de la aceptación |
| --- | --- |
| Un objeto JSON con coma sobrante se procesa como válido y puede escribir. | Es una tolerancia de `StringToJSON` en WebDev 25. El propietario descartó un analizador propio o soluciones complejas. Sólo se graba o quita el identificador que el cuerpo trae, con todas las demás validaciones. SES construirá el cuerpo serializando un objeto. |
| Una raíz que no es un objeto responde `ERROR_GRABACION` («Error inesperado») en lugar de `DATOS_INVALIDOS`. | Se rechaza sin escribir; sólo difiere el estado informado. |
| Con el bloqueo tomado se rechaza de inmediato, sin esperas ni reintentos automáticos. | Decisión del propietario (D17); el reintento es manual (D12). |
| Límite de 10 conexiones del servidor web (`ERR_MAX_CONNECTION`). | Por decisión del propietario no se modificó. Los consumidores no deben enviar ráfagas. |

#### Sin verificar

| Escenario | Motivo |
| --- | --- |
| Bloqueo frente a otras aplicaciones (Gestión Ventas). | No se probó. |
| Alta por `INSERT` (usuario sin registro en `GPU_WebUser`). | Los usuarios de prueba ya tenían registro. |
| Duplicado preexistente y salidas de verificación fallida. | Requieren fabricar datos o fallas. |
| Respuestas de error del `GET`. | No se provocaron. |
| Usuarios con varios grupos. | No existen en los datos. |
| Otras tolerancias del analizador JSON. | No se exploraron. |
| `POST` comerciales de SES con la biblioteca nueva. | Tienen efectos comerciales y no estaban autorizados. |
| Recorrido completo desde Node. | Node todavía no consume estos endpoints. |

**Fuera de I2:** retirar `SES-USER-001` (D15) e iniciar I3 requerían autorización expresa; ambos se hicieron después. La baja de un identificador no UUID realmente almacenado, omitida en I2, quedó verificada con ese retiro (sección 7).

### 12.12 Implementación de I3 e I4 (08/12/2026)

Autorizadas en conjunto por el propietario. Al implementarlas no se hizo commit, no se migró `ses_global` real, no se escribió en HFSQL y no se cambió la API WebDev; la migración y la prueba real son posteriores (12.13).

**Modelo.** Migración aditiva `20261208000000_identidad_windev_usuarios`: `ses_usuarios.windev_user_id` (entero), `apellido` y `nombre` (texto), todos opcionales, y unicidad por `(empresa_id, windev_user_id)`. No hay columna de estado: **un `windev_user_id` grabado significa vínculo verificado**.

**Operación** (`vinculacionUsuariosService.js`). Una sola, idempotente, para completar, cambiar y reintentar: consulta WinDev, rechaza el usuario inexistente u ocupado, quita el UUID de otro usuario WinDev si lo tuviera, vincula, verifica con una nueva consulta y recién entonces graba en PostgreSQL.

| Caso | Comportamiento |
| --- | --- |
| Alta | Exige elegir usuario WinDev; crea inactivo, vincula y activa. Si falla, queda inactivo con el mismo UUID y se informa el motivo. |
| Completar un usuario existente | No cambia su estado. |
| Cambiar un vínculo | Confirmación; inactiva, revoca sesiones y, al verificar, restablece el estado anterior. |
| Reintento tras un fallo | Desde «Editar», eligiendo el usuario WinDev; si quedó inactivo, después «Activar». |
| Activar | Exige vínculo y que coincida con WinDev en ese momento. |
| Desvincular | Sólo usuarios inactivos (D24). |

**Rutas SES.** `ADMIN_EMPRESA`: `GET /api/usuarios/windev`, `PUT` y `DELETE /api/usuarios/{id}/vinculo`. `ADMIN_SES`: `GET /api/admin/empresas/{empresaId}/usuarios-windev`, `PUT` y `DELETE /api/admin/usuarios/{id}/vinculo`. El `PUT` recibe `{ "windevUserId": n }`; el alta de usuarios exige además ese campo. Los rechazos de vinculación responden `409` con el motivo.

**Verificado:**

| Prueba | Resultado |
| --- | --- |
| `vinculacionUsuarios.test.mjs` (WinDev simulado) y pruebas existentes de administración y autenticación | 84/84 |
| Base PostgreSQL descartable: migración sobre una fila previa, esquema sin diferencias, alta, cambio con revocación, unicidad por empresa y desvinculación | Correcto; la base se eliminó |
| Frontend: pruebas de servicios, lint de los archivos modificados y compilación | 19/19, sin avisos, compila |

**Sin verificar en ese momento:** las pantallas, WinDev real y la migración real (ver 12.13).

**Requisitos de actualización.** Primero migrar `ses_global` y después regenerar el cliente (`npm run prisma:generate:global`) y reiniciar el backend. Con el código nuevo y el cliente anterior falla la administración de usuarios; con el cliente nuevo y la base sin migrar falla además el inicio de sesión.

**Límites conocidos.** Los usuarios activos sin vínculo siguen ingresando (la exigencia es de I5). Si un alta o cambio incompleto dejó el UUID en WinDev y el usuario cambia de empresa antes de reintentar, ese usuario WinDev figura ocupado en la empresa anterior. `SES-USER-001` no se modificó: su usuario WinDev figura ocupado.

### 12.13 Migración y prueba funcional real (08/12/2026)

Autorizadas por el propietario.

**Migración de `ses_global`:**

| Paso | Resultado |
| --- | --- |
| Respaldo (`pg_dump` 17, 28 209 bytes) | `C:\Users\Dario\respaldos-ses\ses_global_antes_de_identidad_windev_20261208160008.dump` |
| SHA-256 | `3d40b24fa901bca2e8398c265c7de898516bf1f48e94f0b4329ef5c4687c712e` |
| Verificación | Restauración en una base temporal idéntica (2 empresas, 5 usuarios, 196 sesiones); la temporal se eliminó |
| Backend | Detenido, migración `20261208000000` (única pendiente), cliente global regenerado y reiniciado |
| Después | Esquema sin diferencias; los 5 usuarios idénticos (incluida la credencial) y sin vínculo; `Supervisor` ingresó |

No se migraron bases empresariales.

**Prueba desde la interfaz.** La ejecutó el propietario como `ADMIN_SES`, con el usuario `prueba_i4` en SES TEST E2E y los usuarios WinDev 2 y 3, inicialmente sin vínculo. El agente verificó PostgreSQL y, mediante la consulta de la API, `GPU_WebUser`.

| Paso | PostgreSQL | WinDev |
| --- | --- | --- |
| Alta con el usuario 2 | Activo, `windev_user_id` 2, apellido y nombre copiados | El 2 con el UUID de `prueba_i4` |
| Cambio al usuario 3 | Sigue activo, con el 3; la sesión anterior quedó revocada y el propietario tuvo que volver a ingresar | El 2 vacío, el 3 con el UUID |
| Desactivación | Inactivo, conserva el vínculo (D24); la sesión abierta fue rechazada | Sin cambios |
| Desvinculación | Sin `windev_user_id`; sin sesiones vigentes | El 2 y el 3 vacíos, como al inicio |

La desvinculación no tuvo fallos: antes del primer aviso el propietario sólo había desactivado al usuario, y se ejecutó correctamente al presionar «Desvincular».

**Resultado:** `prueba_i4` queda inactivo y sin vínculo en `ses_global` (SES no borra usuarios); conserva el apellido y nombre copiados. `SES-USER-001` no cambió.

**Sin verificar en real:** la pantalla de `ADMIN_EMPRESA`, completar un usuario existente, reactivar, y los fallos y reintentos (cubiertos sólo con WinDev simulado).

**Cierre.** El propietario aprobó el cierre funcional de I3 e I4. Como mejora de uso se agregó en ambas pantallas el texto de ayuda de los botones (atributo `title`, sin cambios de lógica): «Desactivar» impide el acceso a SES conservando la vinculación; «Desvincular» libera el usuario WinDev sin eliminar el usuario SES. Posterior a las pruebas: sólo se verificó lint y compilación.

### 12.14 Implementación de I5 (08/12/2026)

Autorizada por el propietario. Antes se verificó en PostgreSQL y WinDev que los vínculos hechos desde la interfaz coincidieran: `Admin` con el usuario 1 y `operador_e2e` con el 3.

**Operación.** Con credenciales y empresa válidas, y antes de crear la sesión, `iniciarSesion` valida el vínculo (`validarVinculoIngreso`) de todo usuario que no sea `ADMIN_SES`. Es coincidente cuando exactamente un usuario WinDev de la empresa tiene su UUID y es el de `windev_user_id`. Los rechazos responden `403`, no crean sesión ni modifican datos:

| Causa | Mensaje |
| --- | --- |
| Sin `windev_user_id` | «Tu usuario no está vinculado con WinDev. Pedí a un administrador que lo vincule.» |
| WinDev no coincide | «Tu vinculación con WinDev no coincide. Pedí a un administrador que la revise.» |
| WinDev no responde o la consulta falla | «No se pudo verificar tu vinculación porque WinDev no responde. Intentá nuevamente.» |

Sólo se consulta al ingresar (D10): las sesiones ya abiertas siguen vigentes hasta vencer o revocarse. No hubo cambios en el frontend, el esquema ni la API WebDev.

**Verificado:** pruebas de vinculación, autenticación y administración, 83/83; prueba integral sobre bases PostgreSQL descartables con WinDev simulado, 14/14.

**Prueba real desde la interfaz (08/12/2026).** La ejecutó el propietario; todas fueron satisfactorias.

| Prueba | Resultado |
| --- | --- |
| Ingreso de `Admin` y de `operador_e2e` | Ingresaron |
| `UsuarioPrueba`, sin vínculo | Rechazado |
| URL WinDev de SES TEST E2E cambiada a una dirección sin servicio | `operador_e2e` rechazado porque WinDev no responde |
| Ingreso de `Supervisor` (`ADMIN_SES`) con la URL cambiada | Ingresó |
| URL restaurada | `operador_e2e` volvió a ingresar |
| Usuario WinDev 3 desvinculado temporalmente con autorización | `operador_e2e` rechazado con el mensaje de falta de coincidencia; el vínculo se restauró |

Al cierre el agente verificó en sólo lectura que ambas empresas tienen la URL `http://localhost` y que los vínculos coinciden: `Admin` con el usuario 1, `operador_e2e` con el 3 y el 2 libre. Para la prueba, el propietario restableció la contraseña de `UsuarioPrueba` con un script de un solo uso y el mecanismo de hash existente, sin cambiar sus demás datos; SES no tiene una función de restablecimiento.

**Cierre.** El propietario aprobó el cierre funcional de I5 y aceptó la reparación manual descripta a continuación.

**Límites conocidos.** Si el vínculo está grabado en SES pero WinDev no coincide, «Editar» con el mismo usuario WinDev no envía nada: se repara con «Desactivar», «Desvincular», «Editar» y «Activar». Un administrador no puede hacerlo sobre su propia cuenta; sí otro administrador o `ADMIN_SES`.

### 12.15 Implementación de I6 (08/12/2026)

Autorizada por el propietario (D26 a D30).

**Cambio** (sólo backend). La autenticación entrega en `req.auth` el número WinDev, el apellido y el nombre del registro que ya leía. Los controladores de comprobantes y remitos envían ese número y «Apellido, Nombre» (hasta 50 caracteres), y lo guardan en `usuario_id`; se eliminó el valor fijo. Una sesión sin UUID o sin número WinDev recibe el `401` de operador no identificado, sin escrituras ni envíos. Si GroupWare no tiene apellido ni nombre se envía el login, para no mandar un nombre vacío (criterio de implementación).

Sin cambios en la API WebDev, el frontend ni el esquema. Los registros anteriores no se modifican.

**Registros previos** (verificados por el propietario en WDMap, 08/12/2026). Los movimientos de Gestión Ventas tienen `usuarioID` y `usuario_apellido_Nombre` con formato «Apellido, Nombre». Los de SES Compras, entre ellos Trafigura, Lincoln y Nexo, tienen `usuarioID` = `1` y «Operador»; **no se corrigen** (D13).

**Verificado** con WinDev simulado:

| Prueba | Resultado |
| --- | --- |
| Comprobantes, remitos, autenticación, vinculación y registro de integración | 130/130 |
| Aislamiento de comprobantes y remitos, sobre bases temporales | 2/2 |
| Integral sobre bases PostgreSQL descartables (alta manual, desde documento y remito, con dos operadores) | 14/14 |

**Prueba real (08/12/2026).** La ejecutó el propietario con `UsuarioPrueba` (usuario WinDev 2) en Puma 7 y 50, y verificó `StockMov` en WDMap. El agente verificó `compras_dev` en sólo lectura.

| Documento | `StockMov` (WDMap) | PostgreSQL |
| --- | --- | --- |
| Remito `9001-00000056` | `StockMovID` 14346: `usuarioID` 2, «De anton, Diego» | `usuario_id` 2, `creado_por_usuario_id` de `UsuarioPrueba`, `CONFIRMADO`, stock actualizado |
| Factura A `9001-00000057` | `StockMovID` 14347: `usuarioID` 2, «De anton, Diego» | `usuario_id` 2, `creado_por_usuario_id` de `UsuarioPrueba`, integración `APLICADA` |

El remito se registró sin el aviso incorrecto de stock. La base de SES TEST E2E sigue sin la columna del operador (9.2).

**Cierre.** El propietario informó exitosas las dos registraciones y pidió el cierre documental de I6.

#### Defectos de remitos detectados en la prueba de I6

**Preexistentes: no los introdujo I6.** Se detectaron el 08/12/2026 durante la prueba funcional y el propietario autorizó corregirlos.

| Defecto | Corrección |
| --- | --- |
| Todo remito mostraba «Confirmar sin actualizar stock», aunque al aceptar sí actualizaba stock. La condición del aviso, agregada el 07/08/2026 (`96c0449`), no excluía remitos, que no tienen esa casilla. | El aviso excluye los remitos. |
| El backend guardaba un remito sin actualizar stock si `actualizar_stock` era `false` o faltaba, contra la obligatoriedad documentada. | `400` sin persistir ni llamar a WinDev. La pantalla ya enviaba `true`. |

Verificado: pruebas de remitos (13/13, sin la de aislamiento), integral (14/14) y compilación del frontend. El aviso no tiene prueba automática; el propietario comprobó desde la interfaz que el remito se confirma sin él. No cambiaron los comprobantes ni la API WebDev.

### 12.16 Implementación de I7 y cierre del proyecto (08/12/2026)

**Implementada manualmente por el propietario** en Gestión Ventas (WinDev 25). El código está fuera de este repositorio y ningún agente lo revisó ni lo probó: lo que sigue registra lo informado por el propietario. No hubo cambios en SES Compras ni en la API WebDev.

**Implementación:**

- Botón «Ir a Web Compras» en la pestaña Compras.
- Parámetro `SESCompras_URL`, leído con el procedimiento existente `ParametroEstado_2_String` de `COL_ProcedimientosGlobales`.
- Si el parámetro no existe se crea automáticamente, con valor vacío.
- El Supervisor lo configura desde Parámetros Generales.
- Sin URL configurada se muestra un mensaje informativo.
- Con URL, se abre con `ShellExecute` en el navegador predeterminado.
- Sin autenticación automática ni transferencia de credenciales.

**Fundamento.** El operador llega a SES Compras sin recordar la dirección (D14) y se autentica con sus credenciales SES, sin compartir contraseñas ni sesiones (D1). Confirmado además por el propietario:

| Elección | Fundamento |
| --- | --- |
| URL configurable | Poder cambiar la dirección sin recompilar Gestión Ventas. |
| Creación automática del parámetro, con valor vacío | Seguir el mecanismo existente de parametrización. |
| Apertura en el navegador predeterminado | Mantener independientes ambos sistemas y sus autenticaciones. |

**Pruebas.** El propietario informó la implementación probada satisfactoriamente, con la URL de desarrollo `http://localhost:4174`. No se informó el detalle de cada caso. No se probó con la URL oficial de producción, que todavía no existe.

**Al desplegar:** configurar `SESCompras_URL` en cada instalación con la URL oficial única (sección 10 y [documento 10](10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 4).

**Cierre del proyecto.** Con I1 a I7 cerradas, el propietario dio por cerrado el proyecto de identidad y vinculación de usuarios. El cierre no resuelve:

- Proteger el acceso a la API WinDev antes de exponerla fuera de la red local (4.4).
- Las cuestiones P7, P8, P11 y P15 (sección 11), sin resolución registrada.
- Los límites y escenarios sin verificar de cada etapa (12.11 a 12.15).
- Las bases empresariales distintas de `compras_dev`, sin la columna del operador (9.2).

## 13. Contradicciones documentales identificadas

| Contradicción | Tratamiento |
| --- | --- |
| Diseño del 13/06 (WinDev como identidad) frente a usuarios propios de SES. | Histórico; no se edita. |
| Documentos 02, 03, 04, 05, Estado Actual y Roadmap: `idExternal` «pendiente» o «eventual», sin diseño. | Remiten a este documento. |
| Notas del 07/12 en los documentos 05 y 11 («no se crean vínculos»), previas a esta aprobación. | Reemplazadas: la independencia es de usuarios, credenciales y sesiones (D1), con identidad vinculada. |
| Contrato de julio (`usuarioNombre` = apellido y nombre) frente al envío del login. | Resuelta en I6 (D28). |
| «No se sobrescribe un vínculo» (API) frente a la modificación explícita aprobada. | Compatible: se agrega `desvincular` (D16). |
| `ADMIN_SES` administra dentro de la aplicación operativa frente a una Administración Central independiente. | Abierta (P15). |

## 14. Arrastre o duplicación de `IDExternal` (resuelto en desarrollo el 23/12/2026)

**RESUELTO EN DESARROLLO (23/12/2026):** trigger de servidor HFSQL instalado en `CSGroupWare` y probado con un alta nativa (14.10). Los apartados 14.1 a 14.8 se conservan como antecedente del diagnóstico. **Cierre funcional en desarrollo (23/12/2026):** Gestión Ventas lo instala al arrancar (14.11). **Pendiente:** validar el instalador de Gestión Ventas en otra PC y los permisos HFSQL necesarios para que instale el trigger automáticamente.

**ACORDADO (22/12/2026):** diagnosticarlo y resolverlo es el **primer paso** de la secuencia hacia la primera versión comercial ([Roadmap](../00-Proyecto/Roadmap.md)). El propietario autorizó el diagnóstico (22/12/2026); la implementación se autorizó después (14.10).

**Antecedente:** clasificado como prioritario antes de producción el 14/12/2026. El cierre del proyecto de identidad (12.16) no lo incluía.

**La corrección manual de `IDExternal` no es una solución**: repara el dato afectado y no impide que vuelva a ocurrir.

### 14.1 El problema

Al crear un usuario con el **GroupWare nativo de WinDev**, su registro en `GPU_WebUser` puede quedar con un `IDExternal` que no le corresponde, arrastrado o duplicado de otro. Un usuario nuevo debería no tener vínculo (texto vacío).

Es **recurrente**. Registrado en la validación en Ubuntu (10/12/2026, documento 10, sección 18.5) y en la de Docker con el usuario `PruebaDocker` (12/12/2026). En ambos casos se corrigió sólo el dato de prueba.

### 14.2 Síntomas

- El usuario recién creado figura como **«ocupado»** al vincularlo desde SES, o SES rechaza: «El usuario WinDev elegido ya está vinculado a otro usuario».
- En la primera aparición **todos** los usuarios WinDev figuraban como «ocupados».
- `GET /apicompras/usuarios` devuelve `idExternal` no vacío en un usuario nunca vinculado, o el mismo valor en dos usuarios.
- Un usuario que ingresaba con normalidad pasa a recibir «Tu vinculación con WinDev no coincide».

### 14.3 Consecuencias sobre la vinculación

Según el código de `vinculacionUsuariosService.js`:

| Situación | Efecto |
| --- | --- |
| El usuario nuevo tiene cualquier `idExternal` no vacío | No se puede vincular: el alta en SES queda **inactiva** con el aviso |
| El valor arrastrado es el UUID de un usuario SES vinculado | Ese usuario **no puede ingresar**: el ingreso exige que exactamente un usuario WinDev tenga su UUID. Las sesiones ya abiertas no se revisan |
| El afectado es el único administrador de una empresa | La empresa queda sin administrador que pueda ingresar; el Supervisor sí ingresa |

El segundo caso alcanza a un usuario **distinto del que se está creando**. La comprobación al **activar** un usuario no detecta el duplicado.

La API de SES en WinDev rechaza repetir un identificador (12.6, D17), pero esa protección no alcanza a las escrituras del GroupWare nativo, y HFSQL admite duplicados en `IDExternal` (sección 3).

### 14.4 Diagnóstico (sólo lectura)

1. **Consultar WinDev** (PowerShell; reemplazar por la URL de la empresa, sin `/apicompras`):

```powershell
(Invoke-RestMethod "http://<servidor-windev>/apicompras/usuarios").usuarios | Select-Object userID, login, idExternal | Format-Table -AutoSize
```

2. Buscar usuarios no vinculados con `idExternal` no vacío y valores repetidos. Comparar sin distinguir mayúsculas.
3. **Identificar al dueño del valor** en `ses_global`: `SELECT u.id, u.login, u.windev_user_id, e.razon_social FROM ses_usuarios u JOIN ses_empresas e ON e.id = u.empresa_id;`. El usuario SES cuyo `id` coincide es el afectado; su `windev_user_id` indica cuál es el registro WinDev legítimo. Si no coincide ninguno, el valor es ajeno a SES o de otra instalación.
4. Si hace falta confirmar el dato almacenado, mirar `GPU_WebUser` (`UserID`, `IDExternal`) en HFSQL Control Center, sin modificarlo.
5. **Antes de corregir nada**, guardar la evidencia: la consulta del paso 1, el usuario creado, qué usuario se había abierto o editado justo antes en el GroupWare, y la fecha y hora.

**Salida provisoria.** La usada hasta ahora es vaciar a mano el `IDExternal` sobrante, con autorización del propietario. Según el código, desactivar el usuario SES afectado, **Desvincular** y volver a vincularlo quita su UUID de todos los usuarios WinDev; **no se probó para este caso** y cierra sus sesiones. Ninguna de las dos resuelve la causa.

### 14.5 Reproducciones (22/12/2026)

El propietario reprodujo el defecto **dos veces** usando sólo la interfaz nativa del GroupWare **automático** de WinDev 25, sin intervención de SES: los usuarios nuevos con `UserID` 7 y 8 heredaron exactamente el `IDExternal` del SUPERVISOR (`UserID` 1). No consta que los duplicados se hayan saneado.

### 14.6 Evidencia y diagnóstico (22/12/2026, sólo lectura)

**Fuente inspeccionada:** el componente interno `WDGPU` de PC SOFT en un proyecto descartable con GroupWare **personalizado** (`D:\My Projects\temp\diag_gpw`). Las fuentes instaladas con WinDev y `wd250gpu.dll` no se pueden leer directamente (cifradas o compiladas). En este código los nombres son franceses: `GPU_UtilisateurWeb.IDExterne` equivale a `GPU_WebUser.IDExternal`.

Alta desde la ventana, `FEN_GPU_Principale`, procedimiento `bSauveUtilisateur`:

```
HLitRecherchePremier(GPU_UtilisateurWeb,IDUtilisateur,GPU_Utilisateur.IDUtilisateur)
SI HTrouve(GPU_UtilisateurWeb)=Faux ALORS
    GPU_UtilisateurWeb.IDUtilisateur=GPU_Utilisateur.IDUtilisateur
    GPU_UtilisateurWeb.Email=SAI_Email
    GPU_UtilisateurWeb.ActivationOK=Vrai
    HAjoute(GPU_UtilisateurWeb)
SINON
    ... (mismas asignaciones)
    HModifie(GPU_UtilisateurWeb)
FIN
```

**Comprobado en el código:**

- La rama de alta no ejecuta `HRAZ` (`HReset`) ni asigna `IDExterne`.
- `COL_GPU`, procedimiento global `GPU_bAjouteOuModifieUtilisateur`, **sí** ejecuta `HRAZ(GPU_UtilisateurWeb)` antes de buscar y asigna `IDExterne`. Su auxiliar `GPU_bAjouteUtilisateurWeb` sólo se llama desde él, después de ese `HRAZ`.
- El inicio de sesión (`FEN_GPU_Login`, `VerifUtilisateur` y otros) lee `GPU_UtilisateurWeb`.
- La rama de alta también se ejecuta al **editar** un usuario que todavía no tiene registro web.

**Diagnóstico (inferencia, no probada):** si la búsqueda no encuentra el registro, el buffer conserva el último leído (la documentación de `HReadSeekFirst` indica que el registro actual no cambia) y `HAjoute` graba su `IDExterne`. Es consistente con 14.5. El valor heredado sería el del **último registro leído** en la sesión, no necesariamente el del SUPERVISOR: el del usuario que inició sesión o el del último usuario guardado.

**Sin verificar:** que el código automático sea igual al personalizado. El automático escribe en `GPU_WebUser` y la copia inspeccionada no menciona ese nombre.

**Corrección conceptual:** `HRAZ(GPU_UtilisateurWeb)` al comienzo de la rama de alta, antes de las asignaciones, sin tocar la rama de usuarios existentes. No probada.

### 14.7 Alternativas (se aprobó B el 23/12/2026)

Ninguna sanea los duplicados ya grabados. Ninguna requiere cambiar SES ni la API WebDev.

| Alternativa | Conserva el automático | A favor | Límites y riesgos |
| --- | --- | --- | --- |
| **A.** GroupWare personalizado con el `HRAZ` | No | Corrige la causa; una línea; modalidad oficial. | Según PC SOFT, el proyecto deja de recibir las actualizaciones del GroupWare. Hay que convertir Gestión Ventas. La copia usa nombres franceses: **antes debe comprobarse** que trabaje con los mismos archivos, usuarios y derechos que hoy, o las vinculaciones quedarían fuera de su alcance. |
| **B.** Trigger de **servidor** (`HDescribeServerTrigger`), posterior a `HAdd` sobre `GPU_WebUser`: si el `IDExternal` recién grabado ya existe en otro registro, vaciar el del nuevo | Sí | Función oficial de HFSQL Client/Server; actúa sin importar qué programa escriba; no toca Gestión Ventas. Las vinculaciones existentes no cambian. El `INSERT` de la API también lo dispara, pero la API no graba duplicados. | Corrige el efecto, no la causa. No detecta un valor heredado que ya no esté en otro registro. Exige instalar y verificar un procedimiento almacenado en cada servidor; no se comprobó si sobrevive a restauraciones o actualizaciones. No sirve con HFSQL Classic. |
| **C.** Trigger de **aplicación** (`HDescribeTrigger`) en Gestión Ventas | Sí | Sin cambios en el servidor. | Sólo actúa dentro de esa aplicación; no se dispara con consultas SQL; no se comprobó que alcance los archivos del componente GroupWare. |
| **D.** Precaución operativa: crear usuarios apenas abierta la aplicación, ingresando con un administrador **sin** `IDExternal`, sin editar antes a otros | Sí | Sin código; aplicable ya. | Depende de que nadie se equivoque y del diagnóstico no probado. Es provisoria, no una solución. |
| **E.** Reportar el defecto a PC SOFT | Sí | Único camino que corregiría el automático en su origen. | Sin plazo ni garantía; puede exigir otra versión de WinDev. No se encontró un reporte previo. |

**Descartadas:** clave única en `IDExternal` (cambia la estructura de un archivo del GroupWare, choca con los valores vacíos repetidos y la ventana no revisa el resultado de `HAjoute`); limpieza periódica o manual (repara después y no identifica con certeza al dueño legítimo); trigger previo que **cancele** el alta (dejaría al usuario sin registro web).

### 14.8 Recomendación (B APROBADA; texto previo a la decisión)

1. **B** como solución mínima que conserva el GroupWare automático, previa prueba en una **copia aislada** de `CSGroupWare`: que el alta nativa dispare el trigger, que el usuario nuevo quede con `IDExternal` vacío, que los demás registros no cambien y que `vincular` y `desvincular` sigan respondiendo igual.
2. **D** mientras tanto, y **E** en paralelo.
3. **A** sólo si B no supera la prueba.

Los duplicados de los usuarios 7 y 8 deben sanearse aparte, con autorización: `desvincular` por `userID` vacía sólo ese registro (12.7; no probado con duplicados).

**Condición para producción:** corrección aprobada y aplicada, y altas repetidas sin que aparezca el arrastre, probadas también después de editar un usuario vinculado.

### 14.9 Prueba de B en una copia aislada

**DECISIÓN CONSENSUADA (22/12/2026):** probar la alternativa B en una copia. No autoriza instalarla en `CSGroupWare` ni adoptarla. **Estado (23/12/2026): validado en la copia con el alta nativa, con el trigger desactivado y activado (casos 1 y 2). Adoptada después (14.10).**

**Avance (22/12/2026):**

- Verificado en HFSQL Control Center: en `CSGroupWare`, carpeta `Gpw_gestionVentas`, los `UserID` 1, 7 y 8 tienen el mismo `IDExternal` en `GPU_WebUser` (8 registros). Los archivos del GroupWare automático usan los nombres en inglés.
- Creada `CSGroupWare_PruebaTrigger` con **Duplicate** (no con copia de seguridad y restauración); su `GPU_WebUser` coincide con el original. `CSGroupWare` no se modificó.
- Creado el proyecto descartable `D:\My Projects\temp\trg_prueba` con `COL_TriggerPrueba` asociado como procedimiento almacenado de su análisis. Cargado en la copia y creado el trigger `TRG_IDExternal` (`HAdd`, posterior, `Gpw_gestionVentas\GPU_WebUser`).
- **Primera ejecución: falló.** El alta de prueba (duplicar el registro del `UserID` 1 como `UserID` 10, previo alta de un usuario `PruebaTrigger` en `GPU_User`) disparó el trigger, y `HAlias` intentó abrir `CSGroupWare_PruebaTrigger\WU_Rev.fic`, que no existe (error 70003, dentro de un error fatal 75003 en el `HAdd`). **Riesgo comprobado de B:** un procedimiento defectuoso se manifiesta como error fatal en el alta.
- El registro de esa prueba **quedó grabado con el valor heredado** pese al error: el fallo del trigger no deshace el alta.
- Procedimiento corregido sin alias, análisis regenerado y conjunto actualizado en la copia.

**Resultados con la versión corregida (22/12/2026), en la copia:**

| Prueba | Resultado |
| --- | --- |
| `HAdd` (**Duplicate record**) del registro web del `UserID` 1 como `UserID` 12 | Sin error; `IDExternal` del 12 vacío; los demás sin cambios |
| `INSERT` por SQL, `UserID` 14, valor no repetido | Valor conservado |
| `UPDATE` por SQL del `UserID` 12, valor no repetido | Valor conservado |

**Cómo se prepara el alta nativa (23/12/2026):** un proyecto nuevo con GroupWare automático contra la copia falló con el error 70016 (la descripción de `GPU_Configuration` del análisis no coincide con la del servidor). Se usa en su lugar una copia descartable del proyecto Gestión Ventas (`D:\My Projects\temp\gv_prueba`): base cambiada a `CSGroupWare_PruebaTrigger`, sin código de inicialización y con una ventana vacía como primera ventana. En esa copia aparece el ingreso del GroupWare sin errores de estructura. El proyecto original no se modificó.

**Alta nativa con el trigger desactivado (23/12/2026):** Dario creó `PruebaNativa1` en la copia desde la administración de usuarios del GroupWare automático. Su registro (`UserID` 15) quedó con el `IDExternal` del SUPERVISOR: el defecto se reproduce en la copia. Después se reactivó el trigger.

**Alta nativa con el trigger activo (23/12/2026):** en la misma sesión, Dario creó `PruebaNativa2`. Su registro (`UserID` 16) quedó con `IDExternal` vacío y los demás registros no cambiaron. El trigger resuelve el caso reproducido.

**No ejecutado:** el caso 3 (alta tras guardar un usuario vinculado), el caso 4 (editar un usuario vinculado; el trigger sólo actúa en `HAdd`) y un `INSERT` por SQL con valor repetido. En la copia quedan los usuarios de prueba (`UserID` 10, 12, 14, 15 y 16), los repetidos de los `UserID` 10 y 15 y el trigger activo. En SQL, el archivo se nombra con su carpeta: `"Gpw_gestionVentas\GPU_WebUser"`.

**Copia:** base `CSGroupWare_PruebaTrigger` en el servidor local. El trigger se instala sólo en la copia.

**Procedimiento del trigger:** `TRG_IDExternalHeredado`. Recorre `GPU_WebUser` por `UserID` buscando otro registro con el mismo `IDExternal`, vuelve a posicionarse en el recién grabado y, si hubo coincidencia, le vacía el valor.

**Casos:**

| # | Caso | Esperado |
| --- | --- | --- |
| 1 | Sin trigger: alta nativa en la copia | Reproduce el arrastre (control) |
| 2 | Con trigger: alta nativa tras ingresar con un administrador vinculado | `IDExternal` vacío; el del administrador no cambia |
| 3 | Con trigger: alta nativa tras guardar un usuario vinculado | Igual que 2 |
| 4 | Edición de un usuario vinculado | Conserva su `IDExternal` |
| 5 | `INSERT` por SQL con un valor no repetido, y `UPDATE` como los de la API | El valor se conserva |

**Limitación:** la API tiene fijo el nombre `CSGroupWare` (documento 13), así que `vincular` y `desvincular` no pueden probarse contra esta copia en el mismo servidor; el caso 5 sólo los imita.

### 14.10 Instalación en `CSGroupWare` y resultado funcional (23/12/2026)

**DECISIÓN CONSENSUADA (23/12/2026):** resolver el defecto con el trigger de servidor (alternativa B) e instalarlo en `CSGroupWare` de desarrollo.

- **Instalado:** `COL_TriggerPrueba.TRG_IDExternalHeredado`, la versión validada en la copia, como trigger `TRG_IDExternal` (posterior a `HAdd`, `Gpw_gestionVentas\GPU_WebUser`), activo.
- **Saneamiento:** se vació el `IDExternal` de los `UserID` 7 y 8 (usuarios de prueba) por SQL, sólo donde tenían el valor del SUPERVISOR (2 registros). El SUPERVISOR lo conserva.
- **Prueba nativa:** desde Gestión Ventas, Dario editó y guardó el usuario vinculado `PruebaDocker` y creó `PruebaTriggerReal`. El nuevo (`UserID` 9) quedó con `IDExternal` vacío; los `UserID` 1 a 6 conservan su valor.
- **Fuente e instalación en otros servidores:** [`despliegue/hfsql/trigger-idexternal`](../../despliegue/hfsql/trigger-idexternal/INSTALACION.md).
- No se modificó código de Gestión Ventas, WebDev ni SES Compras.

**Límites:** corrige el efecto, no la causa (sólo vacía un valor que ya esté en otro usuario); un fallo del procedimiento muestra un error fatal y no deshace el alta; no sirve con HFSQL Classic; no se comprobó su permanencia tras restauraciones o actualizaciones del servidor. Los duplicados de otras instalaciones se sanean aparte.

### 14.11 Distribución del trigger con Gestión Ventas (validado en desarrollo; distribución con el instalador pendiente)

Objetivo: que `TRG_IDExternal` llegue a cada cliente con las actualizaciones habituales. El relevamiento siguiente fue de sólo lectura; la implementación en copia se detalla al final.

Comprobado:

- Los dos triggers actuales (`TGR_Articulos_FechaModif`, `TRG_Proveedores_FechaModificacion`) están en el análisis, sobre archivos descriptos allí, con su código en `Set_gestionVentas`.
- Ningún código de la aplicación los crea (`Trigger` y `HRefreshSet` no aparecen como llamadas). El arranque ejecuta `HModifyStructure("*")` y `HCreationIfNotFound("*")`.
- En el servidor local están en `gestionVentas` y `gestionVentas_Cornaglia`, y **no** en `gestionVentas_Carni` (causa no investigada).
- Los archivos `GPU_*` no están en el análisis. `iniciarGroupWare` abre su propia conexión a `CSGroupWare` (`gpwOpenConnection`) y después `gpwOpen()`.

Según la ayuda local de WinDev 25, los triggers del análisis se crean en el servidor al crear los archivos (`HCreation`, `HCreationIfNotFound`), con `HCreateServerTrigger` o, «si es necesario», en la modificación automática de datos. Por eso el mecanismo actual no alcanza a `GPU_WebUser`.

**Propuesta:** agregar el conjunto `COL_TriggerPrueba` (código ya validado) al análisis de Gestión Ventas y, en el arranque, después de un `gpwOpen()` correcto y sobre la conexión ya abierta: si `HListServerTrigger` no informa el trigger, ejecutar `HRefreshSet` y `HDescribeServerTrigger` (después de `HAdd`, `Gpw_gestionVentas\GPU_WebUser.fic`). Un fallo se informa y no impide ingresar.

Sin comprobar, a verificar en una copia antes de distribuir: que `HDescribeServerTrigger` acepte el archivo dentro de la carpeta; que el ejecutable instalado lleve el conjunto; los derechos necesarios del usuario de conexión de cada cliente.

Descartado en la propuesta: incorporar `GPU_WebUser` al análisis, porque la creación y modificación automáticas pasarían a actuar sobre archivos del GroupWare.

#### Implementación en copia de prueba (23/12/2026, APROBADA; validada)

Copia `D:\My Projects\temp\gv_prueba`, base `CSGroupWare_PruebaTrigger`. El proyecto original y `CSGroupWare` no se modificaron.

Cambios en la copia:

- Conjunto `COL_TriggerPrueba` con `TRG_IDExternalHeredado` en el análisis (versión 1202, sin modificar datos).
- Procedimiento `InstalarTriggerIDExternal(<conexión>)`, llamado desde `iniciarGroupWare` después de `gpwOpenConnection` y **antes** de `gpwOpen()` (reemplaza el orden de la propuesta).
- GroupWare pasado de inicio automático a inicio **manual** (autorizado por el responsable); la integración sigue siendo automática, con la interfaz nativa.

**Por qué inicio manual:** con inicio automático la ventana de ingreso, con la opción de configurar usuarios, aparece antes de que corra cualquier código, y en las pruebas no se instaló nada.

Probado:

| Prueba | Resultado |
|---|---|
| Modo prueba, base sin trigger | Instalado y activo antes del ingreso |
| Segundo arranque en modo prueba | Lo encontró; no reinstaló |
| Ejecutable generado, base sin trigger ni conjunto | Instaló ambos: el ejecutable lleva el conjunto |
| Alta nativa desde el ejecutable, tras editar un usuario vinculado | `PruebaExe` (`UserID` 17) con `IDExternal` vacío; los `IDExternal` de los otros 13 registros, sin cambios |

Revisión de la secuencia de arranque original (sólo lectura, sin ejecutarla): antes de `iniciarGroupWare` no se usa el GroupWare y `UsuarioActual()` corre después. Con inicio manual, el ingreso aparece después de conectar la base comercial, y la ventana de configuración de conexión (si falla el INI o la conexión) queda accesible sin ingreso previo.

Sin probar: la secuencia completa de arranque (la copia inicia el GroupWare y termina); el instalador y otra PC; los derechos del usuario HFSQL de cada cliente; el aviso ante un fallo o un trigger desactivado; comparación de las tablas de permisos (el código nuevo no las toca).

Incidente: en las dos primeras ejecuciones la configuración de GroupWare de la copia apuntaba a `CSGroupWare` original y se ingresó allí como supervisor. No se crearon ni modificaron usuarios.

Para trasladar al proyecto original:

1. Agregar al análisis el conjunto `COL_TriggerPrueba` (mismo nombre que ya usa desarrollo) y generar.
2. Agregar `InstalarTriggerIDExternal` en `COL_ProcedimientosHFConexion` y su llamada antes de `gpwOpen()`.
3. Pasar el GroupWare a inicio manual.
4. Probar el arranque completo antes de distribuir el instalador.

No se trasladan el arranque recortado ni los mensajes `PRUEBA` de la copia, ni el nombre de base `CSGroupWare_PruebaTrigger`.

#### Incorporación al proyecto original (23/12/2026, APROBADA e implementada; sin instalador)

Respaldo previo del proyecto completo: `D:\My Projects\temp\respaldo_gv_2026-12-23` (sólo faltó el archivo de bloqueo `WDANA.SEM`).

Cambios en `D:\My Projects\gestionVentas`:

- Análisis: nuevo conjunto `COL_TriggerPrueba` con `TRG_IDExternalHeredado`, idéntico al fuente validado. Versión 1201 → 1202, sin modificar archivos de datos al generar. Los dos triggers comerciales no se tocaron.
- `COL_ProcedimientosHFConexion`: procedimiento nuevo `InstalarTriggerIDExternal` y una línea en `iniciarGroupWare`, antes de `gpwOpen()`.
- GroupWare: inicio manual; la integración sigue automática. No se modificaron ventanas ni el código de inicialización.

Probado en modo prueba contra las bases de desarrollo:

| Prueba | Resultado |
|---|---|
| Arranque | Pide usuario y contraseña (ventana `Connect`) |
| Ingreso correcto | Arranque completo hasta la ventana principal |
| Cerrar `Connect` | La aplicación termina |
| «Close the application» tras ingresar | La aplicación termina |
| Comprobación del trigger | Sin avisos; desarrollo ya lo tenía instalado |

**Ventana de conexión (23/12/2026, cambio APROBADO y aplicado):** `EDT_User_Clave` pasó de tipo Texto a Contraseña. Sin otros cambios en la ventana ni en el almacenamiento de credenciales.

**Diferencia de control de acceso (informada y ACEPTADA, ver abajo):** con inicio automático el ingreso aparecía antes del código del proyecto; con inicio manual, `WIN_BaseDatos_Conexion` se abre **sin ingreso previo** cuando falta el INI o falla la conexión comercial (comprobado con un puerto erróneo temporal en el INI de prueba, luego restaurado). Permite cambiar servidor, puerto, usuario y contraseña HFSQL, que se guardan al Aceptar; el nombre de la base está deshabilitado. No da acceso a datos, usuarios ni permisos: el ingreso se sigue exigiendo y cancelarlo termina la aplicación. Además, el tipo Contraseña incluye un botón de ojo que muestra el valor. No se hizo ninguna otra modificación.

**Decisiones consensuadas del propietario (23/12/2026):**

- GroupWare con integración automática e inicio manual mediante `gpwOpen()`.
- Se mantiene la instalación automática de `TRG_IDExternal`.
- La ventana de conexión puede abrirse sin autenticación previa cuando falla la conexión HFSQL o falta la configuración.
- `EDT_User_Clave` queda como tipo contraseña y **conserva el botón del ojo** nativo, necesario para instalar y configurar.
- No se agregan controles de autenticación ni de seguridad a esa ventana, y no se la modifica más.
- **Riesgo residual aceptado expresamente:** el propietario realiza personalmente instalaciones, actualizaciones y configuración de conexión.

**Prueba funcional final (23/12/2026, con el propietario, proyecto original, `CSGroupWare` de desarrollo):**

| Prueba | Resultado | Fuente |
|---|---|---|
| Ingreso como SUPERVISOR y edición de un usuario vinculado | Realizado | Informado por el propietario |
| Alta de `PruebaFinal` desde el GroupWare nativo | 9 → 10 usuarios; el nuevo (`UserID` 10) con `IDExternal` vacío | Leído de `GPU_WebUser` |
| Vinculaciones existentes (usuarios 1 a 6) | Mismos valores antes y después | Leído de `GPU_WebUser` |
| Ingreso con un usuario común | Permisos como siempre | Comprobado por el propietario |

`PruebaFinal` queda en el `CSGroupWare` de desarrollo.

**Estado del objetivo: CERRADO funcionalmente en desarrollo** (autorizado por el propietario el 23/12/2026), validado sobre el proyecto original. **La distribución a clientes no está validada.**

Pendiente:

- Generar el instalador habitual de WinDev y probarlo (actualización sobre una instalación existente) en otra PC; comprobar que lleva el conjunto y la configuración de inicio manual.
- Derechos del usuario HFSQL de cada cliente para instalar el procedimiento y el trigger.
- El aviso ante un fallo de instalación o un trigger desactivado (no provocado).
