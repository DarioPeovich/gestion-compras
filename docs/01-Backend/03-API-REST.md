# Autenticación y sesión

Endpoints vigentes:

- `POST /api/auth/identificar`: identifica el login e informa si requiere activación inicial.
- `POST /api/auth/activar-supervisor`: activa exclusivamente al Supervisor inicial todavía no activado.
- `POST /api/auth/login`: valida credenciales, crea la sesión y entrega la cookie `ses_session`.
- `POST /api/auth/logout`: revoca idempotentemente la sesión presentada y elimina la cookie.
- `GET /api/auth/me`: devuelve la identidad de la sesión autenticada.
- `GET /api/auth/contexto-empresa`: devuelve la empresa efectiva resuelta desde la sesión.
- `GET /api/auth/contexto-empresa/prisma`: endpoint diagnóstico protegido que además comprueba el Prisma empresarial.

`ses_session` es HTTP-only, `SameSite=Lax`, utiliza `Secure` según `SES_AUTH_COOKIE_SECURE` o el entorno y vence a las ocho horas. En `SES_GLOBAL.ses_sesiones` se persiste el hash SHA-256 del token, no el token real, junto con `created_at`, `expires_at` y `revoked_at`.

El frontend ya consume estos contratos mediante `AuthContext` y el transporte autenticado común. Recupera la sesión después de una recarga, cierra sesión desde `SESTopBar` y revalida silenciosamente ante `401`. Si la sesión dejó de ser válida, vuelve a Login conservando la ruta solicitada para restaurarla después de autenticar nuevamente.

Este comportamiento fue validado manualmente con Supervisor y con el usuario empresarial Admin: creación y persistencia de sesión, cookie HTTP-only, navegación, F5, logout, eliminación de la cookie y respuesta `401` de `/me` después del cierre. También se comprobó el circuito de una sesión revocada directamente durante una prueba: Proveedores respondió `401`, el frontend volvió a Login manteniendo `/proveedores` y restauró la ruta y los datos después del nuevo login.

---

# Administración global de SES_GLOBAL

Las rutas administrativas utilizan la cadena:

```text
autenticarRequest
→ requerirAdminSes
→ controlador
```

Sólo un usuario `ADMIN_SES` sin empresa puede utilizarlas. El panel global administra empresas y usuarios empresariales, pero no realiza provisioning de bases ni incluye a Supervisor en el CRUD ordinario.

## Contratos CRUD globales

- Empresas: `GET /api/admin/empresas`, `GET /api/admin/empresas/:id`, `POST /api/admin/empresas`, `PUT /api/admin/empresas/:id` y `PATCH /api/admin/empresas/:id/estado`.
- Usuarios: `GET /api/admin/usuarios`, `GET /api/admin/usuarios/:id`, `POST /api/admin/usuarios`, `PUT /api/admin/usuarios/:id` y `PATCH /api/admin/usuarios/:id/estado`.

La edición de usuario no modifica contraseña ni estado. Si conserva su empresa actual, ésta sólo debe seguir existiendo aunque esté inactiva; una reasignación exige que la empresa destino esté activa. Las sesiones históricas no se reescriben por un cambio de empresa.

## POST /api/admin/empresas

Body estricto, sin campos adicionales ni omitidos:

```json
{
  "razonSocial": "...",
  "cuit": "...",
  "postgresDatabase": "...",
  "windevApiUrl": "http://..."
}
```

La razón social admite de 1 a 200 caracteres. El CUIT se normaliza y valida. `postgresDatabase` admite únicamente letras, números y underscore, entre 1 y 63 caracteres. `windevApiUrl` debe usar HTTP o HTTPS, no puede incluir credenciales, query ni fragment y se normaliza sin barras finales. CUIT y base son únicos. La empresa se crea activa. El alta no ejecuta health-check de PostgreSQL ni WinDev.

Respuesta exitosa: `201 { ok: true, empresa }`, con `id`, `razonSocial`, `cuit`, `postgresDatabase`, `windevApiUrl` y `activa`.

## POST /api/admin/usuarios

Body estricto, sin campos adicionales ni omitidos:

```json
{
  "login": "...",
  "password": "...",
  "empresaId": "UUID de la empresa",
  "rol": "ADMIN_EMPRESA"
}
```

El login admite de 1 a 100 caracteres y es único sin distinguir mayúsculas. La contraseña exige al menos ocho caracteres y se persiste mediante Argon2id. `empresaId` debe ser un UUID de una empresa existente y activa. Los roles admitidos por este contrato son `ADMIN_EMPRESA` y `USUARIO`.

Respuesta exitosa: `201 { ok: true, usuario }`, con `id`, `login`, `empresaId`, `rol` y `activo`. Ninguna respuesta proyecta `password`, `passwordHash` ni tokens. `idExternal` no existe actualmente en `ses_usuarios` y no forma parte del payload.

Las validaciones de contrato responden como errores 4xx con su mensaje funcional; los errores no controlados de nivel 500 exponen únicamente `Error interno del servidor`.

La primera validación controlada creó **Puma 7 y 50** (`CUIT 30665855127`, `postgresDatabase = compras_dev`, `windevApiUrl = http://localhost`) y el usuario **Admin** con rol `ADMIN_EMPRESA`. Se verificaron login, contexto, Proveedores y búsquedas de proveedor y artículo mediante la infraestructura dinámica. No se documentan contraseñas, hashes, tokens ni UUID reales.

Pendientes: recuperación/restablecimiento de contraseña, eliminación física —no implementada ni prevista por estos contratos—, permisos granulares, auditoría administrativa completa, integración de `idExternal` y provisioning productivo.

---

# Administración empresarial de usuarios

La ruta `/api/usuarios` aplica:

```text
autenticarRequest
→ resolverContextoEmpresa
→ requerirAdminEmpresa
→ controlador
```

Endpoints: `GET /api/usuarios`, `GET /api/usuarios/:id`, `POST /api/usuarios`, `PUT /api/usuarios/:id` y `PATCH /api/usuarios/:id/estado`.

`ADMIN_EMPRESA` sólo administra roles `ADMIN_EMPRESA` y `USUARIO` de su empresa. `empresaId` se toma exclusivamente de `req.contextoEmpresa`; no forma parte de los payloads empresariales. Las búsquedas de un UUID combinan `id + empresaId`, por lo que un usuario de otra empresa responde como no encontrado. POST recibe `login`, `password` y `rol`; PUT recibe sólo `login` y `rol`; PATCH de estado recibe sólo `activo`. Ninguna proyección expone contraseña, hash o token.

El administrador autenticado no puede desactivarse ni degradarse, aunque puede editar su login. Al desactivar o degradar otro administrador activo, backend exige que exista otro `ADMIN_EMPRESA` activo y responde `409` si la empresa quedaría sin administradores. El frontend no calcula esta regla. La comprobación actual `count` seguida de `update` deja como deuda no bloqueante un posible endurecimiento atómico ante alta concurrencia.

---

# Endpoints empresariales de Sucursales e IVA

Los siguientes endpoints están protegidos y resuelven la instalación WinDev exclusivamente desde la empresa asociada a la sesión:

```text
autenticarRequest
→ resolverContextoEmpresa
→ controlador
```

No utilizan `resolverPrismaEmpresa` porque no consultan PostgreSQL:

- `GET /api/sucursales`: conserva `{ ok: true, data: lista }`.
- `GET /api/sucursales/depositos/:sucursalId`: conserva `{ ok: true, data: lista }`. `sucursalId` selecciona funcionalmente la sucursal y no modifica empresa, base ni URL.
- `GET /api/iva-tipos`: conserva `{ ok: true, data: lista }`.

La URL se obtiene de `req.contextoEmpresa.windevApiUrl`; no existe fallback a `WINDEV_API_URL`, localhost ni valores de body, query o params. Los paths base empresariales se preservan y los parámetros funcionales se codifican.

Respuestas de seguridad comunes:

- `401`: sesión ausente o inválida.
- `403`: usuario sin empresa, incluido `ADMIN_SES`/Supervisor.

La futura sucursal predeterminada, las sucursales autorizadas y la sucursal activa no forman parte de estos contratos actuales.

---

# Sincronización empresarial de artículos

`POST /api/sync/articulos` requiere sesión empresarial y ejecuta:

```text
autenticarRequest
→ resolverContextoEmpresa
→ resolverPrismaEmpresa
→ req.prismaEmpresa
→ req.contextoEmpresa.windevApiUrl
```

La operación sincroniza una sola empresa: la resuelta desde la sesión. No recorre todas las empresas de `SES_GLOBAL`, no acepta base ni URL WinDev desde el request y no se inicia automáticamente durante el bootstrap.

Si `compras_articulos_cache` está vacía, consulta `GET /apicompras/articulos/count` y recorre `GET /apicompras/articulos/inicial/:desde/:hasta` en rangos de 2.000 IDs hasta recibir la cantidad informada, tolerando huecos. Si existe información local con una fecha válida, consulta `GET /apicompras/articulos/sync/:AAAAMMDDHHMMSS` desde `MAX(updated_at_hfsql)`.

Respuesta exitosa:

```json
{
  "ok": true,
  "sincronizados": 12339,
  "tipo": "completa",
  "desde": null
}
```

En una ejecución incremental, `tipo` es `incremental` y `desde` contiene el cursor HFSQL utilizado. Cada lote se persiste transaccionalmente mediante upsert; no se eliminan artículos ausentes. El avance y los errores se registran en `compras_sync_status` bajo `proceso = articulos`.

---

# Endpoint de Remitos

## POST /api/remitos/registrar

Registra un Remito de Compra independiente del modelo de comprobantes.

### Persistencia

Cabecera:

- compras_remitos

Detalle:

- compras_remitos_detalle

### Validaciones

- proveedor obligatorio
- punto de venta obligatorio
- número obligatorio
- fecha válida
- depósito obligatorio
- sucursal obligatoria
- al menos un artículo
- cantidades mayores que cero
- identificador HFSQL válido
- ausencia de conceptos manuales
- duplicado por proveedor + punto de venta + número

### Integración

Luego de persistir el remito:

1. genera operacionID
2. llama a WinDev
3. actualiza stock
4. consulta confirmación si corresponde
5. devuelve resultado al frontend

### Diferencias respecto a Facturas

Los Remitos:

- no generan comprobantes
- no generan IVA
- no generan tributos
- no generan cuenta corriente
- no actualizan costos
- únicamente actualizan stock

---

# Catálogo de roles tributarios

`GET /api/tributos-roles` requiere sesión y contexto empresarial, consulta `GET /apicompras/tributos-roles` en la API WinDev configurada para esa empresa y responde `{ ok: true, data }`. Cada elemento de `data` conserva `tributosRolesID` entero positivo y `nombre` no vacío; una respuesta remota inválida se rechaza.

# Documentos de Compras

Todos los endpoints de `/api/documentos-compras` requieren sesión, contexto empresarial y Prisma de la empresa efectiva. Ningún parámetro del cliente selecciona base, empresa ni storage.

| Método y ruta | Función |
|---|---|
| `POST /api/documentos-compras` | Recibe un único PDF, JPG, JPEG o PNG. Los PDF se almacenan directamente y las imágenes se normalizan al PDF documental final antes de crear el documento `PENDIENTE`. |
| `GET /api/documentos-compras` | Lista la bandeja pendiente. |
| `GET /api/documentos-compras/:id` | Obtiene metadatos y estado. |
| `GET /api/documentos-compras/:id/pdf` | Entrega el PDF inline. |
| `DELETE /api/documentos-compras/:id` | Elimina exclusivamente un documento todavía pendiente. |
| `POST /api/documentos-compras/:id/extraer` | Ejecuta la extracción estructurada y persiste su resultado versionado. |
| `GET /api/documentos-compras/:id/revision` | Reconstruye identidad, duplicado y matching vigente. Incluye las capacidades booleanas `interpretacionContextualIA` e `interpretacionIntegralIA`. |
| `POST /api/documentos-compras/:id/sugerir-interpretacion-economica` | Consulta a la IA contextual una propuesta de asociación de descuentos comerciales con artículos y la verifica con SES. Sólo lectura: no persiste ni confirma nada. |
| `POST /api/documentos-compras/:id/sugerir-interpretacion-integral` | Solicita una interpretación integral de la Factura, la proyecta sobre una copia y la verifica con los evaluadores SES. Sólo lectura. |
| `POST /api/documentos-compras/:id/verificar-interpretacion-integral` | Reverifica sin IA un borrador integral corregido por el operador. Sólo lectura. |
| `GET /api/documentos-compras/:id/lineas/:numeroLinea/candidatos` | Devuelve candidatos para una línea. |
| `POST /api/documentos-compras/:id/confirmar-revision` | Confirma identidad y artículos y aprende los mapeos correspondientes. |
| `PATCH /api/documentos-compras/:id/verificacion-documental` | Persiste la confirmación de la Verificación Documental y sus correcciones. Una corrección de importe del pie actualiza las proyecciones normalizadas cuando la correspondencia es inequívoca; si no lo es, responde `422` sin persistir. La confirmación sin edición reconcilia las proyecciones con la evidencia confirmada en modo best effort: alinea lo inequívoco, conserva la ambigüedad para el Wizard y no se rechaza. |

`documento.listoParaRegistrar`, devuelto por `GET /revision` y por `confirmar-revision`, se calcula con una única regla: todas las líneas `ARTICULO` con resolución económica y el `TOTAL_COMPROBANTE` confirmado de forma inequívoca. La conciliación económica se devuelve como información de control y no participa de esa regla.

## IA contextual para descuentos comerciales

`capacidades.interpretacionContextualIA` en `GET /revision` indica, de forma autoritativa y sólo por el UUID de la empresa, si se puede ofrecer un análisis **nuevo**. Cualquier valor ausente o no booleano debe tratarse como `false`. Una interpretación ya confirmada sigue siendo visible y descartable aunque la capacidad sea `false`.

`POST /api/documentos-compras/:id/sugerir-interpretacion-economica` usa la misma cadena de autenticación, contexto empresarial y Prisma que el resto de `/api/documentos-compras`; no agrega roles ni permisos. El cuerpo transitorio contiene `proveedorId`, `reglasEconomicas` y, opcionalmente, `packsCompraOperacionales`, `contextoOperacional` e `interpretacionDetalle`; el frontend no envía ninguna otra entrada. Excepción técnica: el validador de payload es compartido con `evaluar-economia` y también admite y valida `interpretacionDescuentos`, pero este endpoint **no la incorpora a los datos de trabajo, no la usa para construir la evidencia y no afecta la sugerencia**: para este endpoint es un campo sin efecto y no forma parte de su contrato funcional. Cualquier otra clave fuera del conjunto que admite el validador se rechaza. Precondiciones: documento OCR v2 `PENDIENTE`, Verificación Documental confirmada (`409` si no), columnas del detalle conservadas y al menos un renglón `CONCEPTO` negativo; si faltan las dos últimas, responde `200` con `estado: NO_APLICABLE` sin consultar a la IA. La empresa se verifica **antes** de leer el documento o llamar al proveedor de IA.

La respuesta separa `interpretacionIA` (respuesta y metadatos de la IA), `verificacion` (grupos, cobertura y descuentos sin asociar), `interpretacionDescuentos`, `reglaPrecioCosto`, `propuestasEconomicas` calculadas por el evaluador SES, `bloqueos` y `advertencias`. `estado` es `APLICABLE`, `PARCIAL` o `NO_APLICABLE`; sólo `APLICABLE` con `aplicable: true` puede aplicarse, y lo exige una respuesta RESUELTA, sin requerimiento global de operador y completamente verificable. El costo nunca proviene de la IA.

Errores públicos cerrados (estado HTTP y `code` estables; el mensaje es el del contrato y nunca incluye proveedor, credencial, prompt, evidencia ni respuesta):

| `code` | HTTP | Significado |
|---|---|---|
| `IA_NO_HABILITADA` | 403 | La empresa no está en la lista de habilitadas. |
| `IA_ANALISIS_EN_CURSO` | 409 | Ya hay un análisis en curso para la misma empresa y documento. |
| `IA_CAPACIDAD_AGOTADA` | 429 | El usuario ya tiene otro análisis en curso o se alcanzó el máximo simultáneo del proceso. |
| `IA_TIEMPO_AGOTADO` | 504 | El proveedor excedió el tiempo máximo. |
| `IA_NO_DISPONIBLE` | 503 | Cualquier otra falla del proveedor o de su procesamiento. |

El manejador de errores sólo expone `code` y mensaje en 5xx para estos cinco códigos; el resto de los 5xx continúa como «Error interno del servidor». Variables, concurrencia, timeouts y logging: [Operación, despliegue y pruebas](06-Operacion-Despliegue-Pruebas.md).

## IA contextual integral para Facturas

La capacidad `interpretacionIntegralIA` usa una lista de empresas independiente. La IA propone la clasificación de renglones y columnas, cantidad, reglas económicas, asociaciones de descuentos y significado del pie. SES no acepta sus importes como autoridad: proyecta sobre una copia, resuelve identidades locales, recalcula y verifica. El documento original no cambia hasta que el operador aplica y confirma.

La respuesta tiene estado `APLICABLE_INTEGRAL`, `PARCIAL` o `NO_APLICABLE`. Un resultado parcial puede mantenerse sólo como borrador transitorio en el navegador; el operador corrige decisiones estructuradas y usa `verificar-interpretacion-integral`, que no llama al proveedor. La respuesta cruda, razonamiento, usage y metadatos de IA no se persisten.

Si la interpretación no alcanza para cerrar Review, el operador puede confirmar una salida `CONTINGENCIA`. Ésta conserva únicamente tipo, proveedor, matching y cantidades/presentaciones realmente confirmadas. `NuevoComprobante` recibe los campos económicos pendientes en `null`, avisa la contingencia y exige completarlos antes de registrar.

La extracción usa OpenAI Responses API y Structured Outputs en backend. `OPENAI_API_KEY`, `OPENAI_DOCUMENT_MODEL` y `OPENAI_DOCUMENT_TIMEOUT_MS` son configuración del proceso servidor y nunca forman parte del contrato frontend.

Los contratos documentales versionados conservan los tributos tal como fueron observados (`codigoObservado`, `descripcionObservada`, `importe` y evidencia disponible). La resolución tributaria de negocio no se inventa durante OCR. En v2, Review exige una única resolución confirmada de `TOTAL_COMPROBANTE`; `INFORMACION_ADICIONAL` representa evidencia conocida no registrable; el backend no exige clasificar las filas positivas no-total (el Wizard V2 sí lo exige) y, sin resolución, no se transportan como componentes fiscales. Para artículos se prioriza mapeo por código de proveedor, luego descripción normalizada y finalmente candidatos fuzzy de `compras_articulos_cache`; WinDev/HFSQL continúa siendo el maestro. Un CUIT extraído con dígito verificador argentino inválido permanece como evidencia documental, pero no se utiliza para resolver automáticamente el proveedor.

## Cierre mediante POST /api/comprobantes/registrar

El alta manual continúa aceptando su contrato histórico. El flujo documental agrega opcionalmente `documento_id`, valida que el documento siga pendiente, corresponda al proveedor y posea revisión confirmada, y dentro de la misma transacción crea el comprobante y marca el documento `PROCESADO`.

- `201`: alta confirmada sin integración o con WinDev `APLICADA`.
- `202`: comprobante persistido con integración WinDev `PENDIENTE`.
- `409` con código `DOCUMENTO_CIERRE_CONFLICTO`: el documento ya fue procesado o fue tomado concurrentemente; es distinto del `409` por duplicado fiscal.

Si la reconciliación elimina posteriormente un comprobante `PENDIENTE` por resultado WinDev `ERROR` o `NO_ENCONTRADA`, libera en la misma transacción el documento vinculado y lo devuelve a `PENDIENTE`. La protección vigente evita el doble cierre, pero no implementa todavía reserva/claim previo por operador.

Los valores económicos del alta se normalizan con `decimal.js`, seis decimales y `ROUND_HALF_UP`. Para `modo_ingreso = detallado | simplificado`, `subtotal`, `total`, `iva_detalle_manual` y `pie_otros` representan el pie fiscal confirmado. `total` es el Total Final Documental y alimenta cabecera, saldo y cuenta corriente; los `items` se recalculan aparte y conservan la verdad operativa. En OCR v2, backend exige que `total` coincida con el `TOTAL_COMPROBANTE` canónico confirmado en Review y rechaza una discrepancia manipulada.

Cuando el cálculo produce un Total SES reconstruido independientemente, backend aplica el control Decimal sobre la diferencia absoluta:

- hasta `0.05` inclusive: `AUTOMATICA`;
- por encima de `0.05` y hasta `1%` inclusive del valor absoluto del Total Final Documental: `REQUIERE_ACEPTACION`;
- por encima de `1%`: `BLOQUEADA`, sin override ni alta.

La comparación porcentual es exacta y no usa el porcentaje visual redondeado. El frontend puede enviar `acepta_diferencia_calculo: true` únicamente como intención de aceptar la banda intermedia. Backend siempre recalcula y clasifica; obtiene la identidad exclusivamente de `req.auth.usuarioId`, genera el timestamp y persiste ambos con el snapshot y la diferencia. La ausencia de aceptación en la banda intermedia se rechaza; una intención recibida en banda automática no crea auditoría y la banda bloqueada se rechaza aun si llega esa intención. El cliente no envía UUID ni fecha.

Cuando no existe una reconstrucción independiente —por ejemplo, determinados documentos internos sin ítems donde ambos valores derivarían del mismo importe— el control no se fabrica artificialmente. La diferencia nunca se oculta alterando líneas, impuestos o totales.

ICL, IDC e impuesto interno no se identifican por números fijos. Cada base empresarial configura en `compras_tributos_destino_empresa` el destino económico con su `tributo_ses_id` y `tributos_roles_id`; ambos se validan contra el catálogo WinDev vigente antes de escribir. Un importe no cero sin configuración completa y vigente responde `422` sin escrituras. `GET /api/tributos` expone el estado validado de `destinosTributarios` para la precarga.

El frontend documental puede entregar `netoLinea`; backend persiste `ajuste_precision_neto = netoFiscalObjetivo - netoCalculado` sin distribuir residuales globales entre artículos. Una línea `CONCEPTO` con cantidad positiva y sin unitario explícito puede derivar un precio representativo a seis decimales desde `netoLinea`, conservando el residual en ese ajuste sin forzar cantidad `1`; no genera stock, costo ni operación de artículo real. `iva_tipo_id` se convierte al entero requerido antes de construir el `create` Prisma. El contrato v2 envía `tributos` con `tributo_id`, `tributos_roles_id` e `importe`; roles Impuesto y Percepción están soportados, Retención se rechaza. El contrato legado `percepciones` no puede coexistir con `tributos`.

---

# Identidad GroupWare ↔ usuario SES

La infraestructura de estos endpoints apareció como prerrequisito durante el diseño del portal y la captura móvil del Repositorio Documental. No constituye un módulo funcional prioritario independiente.

El backend ya dispone del modelo de usuarios SES en `SES_GLOBAL`, autenticación y sesiones. En WinDev, `idExternal` se trata como string y representa el identificador externo destinado a vincular GroupWare con un usuario SES. El campo todavía no existe en `ses_usuarios` ni integra los contratos administrativos; la infraestructura WinDev está preparada, pero la vinculación operativa con usuarios reales permanece pendiente.

## GET /apicompras/usuarios

Devuelve los usuarios WinDev GroupWare necesarios para la integración con SES.

En cada solicitud el endpoint:

1. abre una conexión local a `CSGroupWare`;
2. declara dinámicamente mediante `HDeclareExternal` los archivos `GPU_User`, `GPU_User_Group`, `GPU_Group` y `GPU_WebUser`;
3. ejecuta una consulta SQL embebida;
4. relaciona usuario, pertenencia y grupo mediante `INNER JOIN`;
5. relaciona opcionalmente `GPU_WebUser` mediante `LEFT JOIN`;
6. construye la respuesta;
7. libera las declaraciones y cierra los recursos locales.

`CSGroupWare` no queda como conexión persistente de la inicialización general de la API.

### Campos de respuesta

```text
userID
login
nombre
apellido
grupo
idExternal
```

`idExternal` puede estar vacío cuando el usuario GroupWare todavía no fue vinculado.

No se documentan códigos HTTP adicionales no comprobados; la implementación actual expresa principalmente sus estados en el JSON de respuesta.

## POST /apicompras/usuarios/{userID}/vincular

```http
POST /apicompras/usuarios/{userID}/vincular
Content-Type: application/json
```

Body:

```json
{
  "idExternal": "..."
}
```

El contrato vincula un usuario WinDev GroupWare con un usuario SES. La persistencia de `idExternal` está disponible en WinDev; su utilización operativa con el catálogo real de `SES_GLOBAL` continúa pendiente:

```text
GPU_User.UserID
        ↓
GPU_WebUser.IDExternal
        ↓
ID del usuario SES
```

### Invariantes

- `userID` debe ser válido y corresponder a un usuario existente en `GPU_User`.
- `idExternal` es obligatorio y se trata como string.
- Un usuario GroupWare sólo puede vincularse a un usuario SES.
- Un usuario SES no puede vincularse simultáneamente a dos usuarios GroupWare.
- Un vínculo existente distinto no se sobrescribe silenciosamente.

### Estados funcionales

| Estado | Significado |
|---|---|
| `VINCULADO` | Se persistió el vínculo en `GPU_WebUser.IDExternal`. |
| `YA_VINCULADO` | El usuario ya tenía exactamente el mismo vínculo; la operación es idempotente y no lo modifica innecesariamente. |
| `YA_VINCULADO_OTRO_USUARIO` | El usuario GroupWare ya posee otro `IDExternal`; no se reemplaza. |
| `SES_USUARIO_YA_VINCULADO` | El `idExternal` solicitado ya pertenece a otro usuario GroupWare. |

### Pruebas manuales mediante WDTestREST

Se realizaron las siguientes pruebas manuales; no son pruebas automatizadas:

- `userID = 1`, `idExternal = SES-USER-001`: `VINCULADO`.
- Repetición exacta: `YA_VINCULADO`.
- Usuario 1 con otro identificador: `YA_VINCULADO_OTRO_USUARIO`.
- Otro usuario GroupWare con `SES-USER-001`: `SES_USUARIO_YA_VINCULADO`.
- Un GET posterior confirmó `GPU_WebUser.IDExternal = SES-USER-001` para `userID = 1`.

`SES-USER-001` es un identificador ficticio de prueba y no está vinculado al usuario real Admin creado posteriormente. `idExternal` continúa pendiente en el modelo y los contratos de `SES_GLOBAL`.
