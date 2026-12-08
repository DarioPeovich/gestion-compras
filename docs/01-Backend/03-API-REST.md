# Autenticación y sesión

Endpoints vigentes:

- `POST /api/auth/identificar`: identifica el login e informa si requiere activación inicial.
- `POST /api/auth/activar-supervisor`: activa exclusivamente al Supervisor inicial todavía no activado.
- `POST /api/auth/login`: valida credenciales, crea la sesión y entrega la cookie `ses_session`. Salvo `ADMIN_SES`, exige además que el vínculo WinDev exista y coincida; si falta, no coincide o WinDev no responde, devuelve `403` con el motivo y no crea la sesión ([documento 12](12-Identidad-y-Vinculacion-de-Usuarios.md), 12.14).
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
  "rol": "ADMIN_EMPRESA",
  "windevUserId": 2
}
```

El login admite de 1 a 100 caracteres y es único sin distinguir mayúsculas. La contraseña exige al menos ocho caracteres y se persiste mediante Argon2id. `empresaId` debe ser un UUID de una empresa existente y activa. Los roles admitidos por este contrato son `ADMIN_EMPRESA` y `USUARIO`.

`windevUserId` es obligatorio (ver «Vinculación desde SES»). Respuesta: `201 { ok: true, usuario }`, con `id`, `login`, `empresaId`, `rol`, `activo`, `windevUserId`, `apellido` y `nombre`. Si el vínculo no se completa, el usuario queda inactivo y la respuesta agrega `aviso` con el motivo. Ninguna respuesta proyecta `password`, `passwordHash` ni tokens.

Las validaciones de contrato responden como errores 4xx con su mensaje funcional; los errores no controlados de nivel 500 exponen únicamente `Error interno del servidor`.

La primera validación controlada creó **Puma 7 y 50** (`CUIT 30665855127`, `postgresDatabase = compras_dev`, `windevApiUrl = http://localhost`) y el usuario **Admin** con rol `ADMIN_EMPRESA`. Se verificaron login, contexto, Proveedores y búsquedas de proveedor y artículo mediante la infraestructura dinámica. No se documentan contraseñas, hashes, tokens ni UUID reales.

Pendientes: recuperación/restablecimiento de contraseña, eliminación física —no implementada ni prevista por estos contratos—, permisos granulares, auditoría administrativa completa, y provisioning productivo.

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

`ADMIN_EMPRESA` sólo administra roles `ADMIN_EMPRESA` y `USUARIO` de su empresa. `empresaId` se toma exclusivamente de `req.contextoEmpresa`; no forma parte de los payloads empresariales. Las búsquedas de un UUID combinan `id + empresaId`, por lo que un usuario de otra empresa responde como no encontrado. POST recibe `login`, `password`, `rol` y `windevUserId`; PUT recibe sólo `login` y `rol`; PATCH de estado recibe sólo `activo`. Ninguna proyección expone contraseña, hash o token.

El administrador autenticado no puede desactivarse ni degradarse, aunque puede editar su login. Al desactivar o degradar otro administrador activo, backend exige que exista otro `ADMIN_EMPRESA` activo y responde `409` si la empresa quedaría sin administradores. El frontend no calcula esta regla. La comprobación actual `count` seguida de `update` deja como deuda no bloqueante un posible endurecimiento atómico ante alta concurrencia.

---

## Vinculación desde SES

Contratos de I3 e I4 ([documento 12](12-Identidad-y-Vinculacion-de-Usuarios.md), 12.12). `ADMIN_EMPRESA` opera sólo sobre su empresa; `ADMIN_SES` sobre cualquiera y no se vincula.

| Operación | `ADMIN_EMPRESA` | `ADMIN_SES` |
| --- | --- | --- |
| Usuarios WinDev de la empresa | `GET /api/usuarios/windev` | `GET /api/admin/empresas/:empresaId/usuarios-windev` |
| Vincular, cambiar o reintentar | `PUT /api/usuarios/:id/vinculo` | `PUT /api/admin/usuarios/:id/vinculo` |
| Desvincular (sólo inactivos) | `DELETE /api/usuarios/:id/vinculo` | `DELETE /api/admin/usuarios/:id/vinculo` |

- La consulta devuelve `{ ok, usuarios: [{ userId, login, apellido, nombre, vinculadoA }] }`; `vinculadoA` es el identificador almacenado en WinDev o `null`.
- El `PUT` recibe `{ "windevUserId": n }`; ambas escrituras devuelven `{ ok, usuario }`.
- Usuario ajeno o inexistente: `404`; datos inválidos: `400`; rechazo de vinculación o WinDev no disponible: `409` con el motivo.
- Activar un usuario (`PATCH …/estado`) exige vínculo y que coincida con WinDev.
- No se cambia la empresa de un usuario vinculado, y un administrador no cambia su propio vínculo ya establecido.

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
- `actualizar_stock` debe ser `true`: si es `false` o falta, responde `400` («El remito debe actualizar stock») sin persistir ni llamar a WinDev
- sucursal obligatoria (**pendiente, observado el 07/12/2026:** el backend no la valida ni la guarda; ver [Continuidad](../00-Proyecto/Continuidad.md), 3.4)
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
| `GET /api/documentos-compras/:id/revision` | Reconstruye identidad, duplicado y matching vigente. Incluye las capacidades booleanas `interpretacionContextualIA`, `interpretacionIntegralIA` y `confirmacionPieV2`, y el `estadoPieV2` persistido (ver [Pie v2](#pie-v2-confirmación-del-servidor)). |
| `POST /api/documentos-compras/:id/sugerir-interpretacion-economica` | Consulta a la IA contextual una propuesta de asociación de descuentos comerciales con artículos y la verifica con SES. Sólo lectura: no persiste ni confirma nada. |
| `POST /api/documentos-compras/:id/interpretar-etapa` | IA por etapas de Review (`COLUMNAS`, `CANTIDAD`, `ECONOMIA`): una inferencia acotada a la etapa con la evidencia verificada, los datos maestros y las decisiones del operador enviadas en el cuerpo; SES verifica y devuelve `VERIFICADA`, `CON_PENDIENTES` o `NO_APLICABLE` con propuesta, cálculos SES, explicaciones, ambigüedades, pendientes y contradicciones. Sólo lectura. |
| `POST /api/documentos-compras/:id/sugerir-interpretacion-integral` | Solicita una interpretación integral de la Factura, la proyecta sobre una copia y la verifica con los evaluadores SES. Sólo lectura. |
| `POST /api/documentos-compras/:id/verificar-interpretacion-integral` | Reverifica sin IA un borrador integral corregido por el operador. Sólo lectura. |
| `GET /api/documentos-compras/:id/lineas/:numeroLinea/candidatos` | Devuelve candidatos para una línea. |
| `POST /api/documentos-compras/:id/confirmar-revision` | Confirma identidad y artículos y aprende los mapeos correspondientes. Con la clave opcional `pieV2` confirma además el pie v2 construido por el servidor. |
| `POST /api/documentos-compras/:id/pie-v2/preparar` | Prepara sin escribir la huella vigente y el resultado verificado del pie v2 para las decisiones del operador; si queda residuo, consulta una vez a la IA del pie v2. Nada se persiste. |
| `POST /api/documentos-compras/:id/pie-v2/descartar` | Descarta en forma explícita y auditable el pie v2 vigente (pasa a la historia). No depende de la habilitación de escritura. |
| `PATCH /api/documentos-compras/:id/verificacion-documental` | Persiste la confirmación de la Verificación Documental y sus correcciones. Una corrección de importe del pie actualiza las proyecciones normalizadas cuando la correspondencia es inequívoca; si no lo es, responde `422` sin persistir. La confirmación sin edición reconcilia las proyecciones con la evidencia confirmada en modo best effort: alinea lo inequívoco, conserva la ambigüedad para el Wizard y no se rechaza. |

`documento.listoParaRegistrar`, devuelto por `GET /revision` y por `confirmar-revision`, se calcula con una única regla: todas las líneas `ARTICULO` con resolución económica y el `TOTAL_COMPROBANTE` confirmado de forma inequívoca. La conciliación económica se devuelve como información de control y no participa de esa regla.

## Pie v2: confirmación del servidor

El pie v2 interpreta cada observación física del pie (`conceptosPieObservados`) con una decisión propia y verifica sus invariantes en SES. El resultado se persiste en `datos.interpretacionPieV2 = { version: 1, vigente, superados[] }`. **Sólo lo construye el servidor**: el cliente envía decisiones, nunca la interpretación.

### Confirmación (`confirmar-revision` con `pieV2`)

Se agrega una única clave opcional al payload existente. Sin `pieV2`, la confirmación v1 y la contingencia siguen exactamente igual (con un vigente, un camino v1 responde `PIE_V2_VIGENTE`).

```json
{
  "pieV2": {
    "huellaInsumos": "<sha256 hex, 64 caracteres en minúscula>",
    "decisiones": [
      { "id": "obs:0123456789abcdef",
        "decision": { "rol": "COMPONENTE", "concepto": "TRIBUTO", "incluye": [], "alicuotaIva": null,
                      "identidadTributaria": { "clase": "PERCEPCION", "impuesto": "IIBB", "jurisdiccion": "AR-B" },
                      "operacion": null } }
    ],
    "resolucionesTributariasOperador": [
      { "id": "obs:0123456789abcdef", "tributoSesId": 123, "tributosRolesID": 2 }
    ],
    "perfil": { "perfilId": "12", "revision": 3 }
  }
}
```

- `perfil` es **opcional** (ausente o `null`: sin pie aprendido). Es la `referencia` del pie aprendido que mostró la preparación. Las decisiones aprendidas **no las envía el cliente**: el servidor vuelve a leer el perfil del proveedor, exige la misma referencia (si cambió, `409 PIE_V2_PERFIL_CAMBIO`), lo proyecta sobre el documento final y lo verifica. Esas decisiones se persisten con origen `PERFIL_LOCAL`. Sin referencia no se proyecta ningún perfil.
- La forma es exacta en todos los niveles (sin propiedades adicionales). `decision` sigue `ESQUEMA_DECISION_PIE_V2`: no admite `origen` ni `explicacion`. Los `id` son `obs:` + 16 hexadecimales. Los IDs locales son enteros positivos.
- No se admite junto con `salidaRevision` `CONTINGENCIA`.
- `datos.interpretacionPieV2` enviado por el cliente se rechaza siempre en este camino, aunque coincida con lo persistido. `lineas[].resolucionNaturalezaNeto` sólo puede provenir de lo persistido: el cliente puede omitirla o reenviarla idéntica, nunca crearla ni modificarla. La evidencia documental que lee el verificador (`conceptosPieObservados`, `totalesExtraidos`, `ivaExtraido`, `tributosGlobalesExtraidos`, `verificacionDocumental`, `estructuraColumnasDetalle`, `estructuraColumnasEconomicas` y `lineas[].extraido`) debe ser exactamente la persistida.
- Las `resolucionesPieFactura` y la `interpretacionPieObservadoConfirmada` del cliente no se usan. Las resoluciones definitivas son exactamente `resultado.compatibilidadV1.resolucionesPieFactura`, y la interpretación observada v1 no se conserva.

Proceso:

1. Antes de la transacción se verifica la habilitación de la empresa. También se cargan, sin HTTP dentro de la transacción, los maestros, el catálogo tributario WinDev estricto (no disponible → `503`) y la configuración portable de la empresa: `compras_tributos_identidad_empresa` activas y `compras_tributos_destino_empresa`, con el `id` y el `updatedAt` de cada fila. Una configuración inválida responde `409 CONFIGURACION_TRIBUTARIA_INVALIDA`. Nunca se usa `compras_tributos_mapeo_proveedor`.
2. Dentro de la transacción se construyen los datos finales igual que en v1 (tipo, proveedor, artículos, cantidades, presentaciones, economía, descuentos y naturalezas persistidas).
3. Con la economía final se ejecutan P2 (`construirEntradaPieV2`) y luego P1 (`verificarPieV2`):
   - entran las decisiones del operador y sus selecciones tributarias, las decisiones `PERFIL_LOCAL` ya confirmadas en el documento y, con `perfil`, la proyección del pie aprendido (precedencia: operador > documento > perfil);
   - `respuestaIA` es `null`;
   - el contexto es `{ documentoId, versionDatos }`, donde `versionDatos` es el `json_updated_at` leído en la transacción.
   R2 no llama a la IA ni persiste respuestas, explicaciones ni procedencia de la IA.
4. La huella del resultado debe ser igual a `huellaInsumos`. El resultado debe ser confirmable:
   - estado `VERIFICADA`, sin pendientes, incoherencias, contradicciones ni ambigüedades;
   - `compatibilidadV1.materializada: true` y todas las selecciones tributarias `APLICADA`;
   - decisiones materiales con origen `OPERADOR` o `PERFIL_LOCAL`, origen `SES_ESTRUCTURAL` sólo en observaciones sin importe y `explicacion: null`.
5. Cada fila de configuración usada por un tributo global resuelto por `CONFIGURACION` se relee con `FOR SHARE`. Si falta, se desactivó, cambió su `updated_at` o cambió sus IDs, responde `409 PIE_V2_CONFIGURACION_CAMBIO` y nunca se vuelve a resolver con otra configuración. Una selección explícita del operador no depende de ninguna fila.
6. Un vigente anterior pasa completo a `superados` con `RECONFIRMACION_V2` (la historia nunca se trunca). Se persisten el bloque nuevo y las resoluciones v1 en la misma escritura, condicionada por `{ id, estado: 'PENDIENTE', updated_at, json_updated_at }`, junto con el resto de la revisión y el aprendizaje permitido.

La respuesta es la misma de `confirmar-revision`. `datos` incluye el bloque y las resoluciones materializadas.

Aprendizaje en una confirmación v2: se conserva el matching de artículos y el resto del aprendizaje existente. Se omite el aprendizaje tributario **v1** del pie (`omitirAprendizajeTributarioPieV1`):
- no se crea ni actualiza `compras_tributos_mapeo_proveedor`;
- la sección `pie` (v1) del perfil conserva exactamente la del perfil activo;
- la sección **`pieV2`** del perfil aprende las reglas portables del vigente recién confirmado. Ver [Pie v2 aprendido en el perfil](#pie-v2-aprendido-en-el-perfil-del-proveedor).

Las confirmaciones v1 aprenden igual que antes y conservan la sección `pieV2` del perfil activo.

### Pie v2 aprendido en el perfil del proveedor

Sección opcional y versionada `pieV2` del `PerfilInterpretacionFactura`, independiente de `pie` (v1). Los perfiles sin ella normalizan y se hashean igual que antes.

```json
{ "version": 1, "observaciones": [
  { "etiqueta": "PERC IIBB", "signo": "POSITIVO",
    "decision": { "rol": "COMPONENTE", "concepto": "TRIBUTO", "incluye": [], "alicuotaIva": null,
                  "identidadTributaria": { "clase": "PERCEPCION", "impuesto": "IIBB", "jurisdiccion": "AR-B" }, "operacion": null } }
] }
```

- Se aprende **sólo** al confirmar Review por R2, dentro de la misma transacción, del vigente `VERIFICADO`: cada observación con importe, etiqueta legible y única en el documento y decisión aceptada (`OPERADOR` o `PERFIL_LOCAL`). Las reglas aprendidas deben reproducir exactamente las decisiones confirmadas; si no, no se aprende de ese documento. No hace falta grabar el comprobante. Una contingencia, un pie parcial o sin confirmar nunca actualizan el perfil.
- Es **portable**: la etiqueta normalizada, el signo del importe y la decisión, con los controles referidos por etiqueta y por encabezado de columna. Nunca guarda importes, ids de observación, números de línea ni órdenes de columna, hashes del documento, IDs tributarios locales, resultados calculados ni respuestas de la IA. La identidad tributaria es la portable; el tributo y el rol locales se vuelven a resolver con la configuración de cada empresa.
- **Compatibilidad:** misma fuente que `GET /revision` (proveedor confirmado, CUIT del documento, categoría y versión, con hash y CUIT verificados). Además, la estructura del perfil debe ser compatible con el documento.
- **Correspondencia:** cada regla se aplica a la única observación con importe de igual etiqueta normalizada y signo. Sin observación, con varias candidatas, con otro signo o con un operando, objetivo o columna que no se resuelve de forma inequívoca, la regla no se aplica y esa observación queda en el residuo. Lo demás se conserva.
- **Verificación:** P1 verifica todo con los importes actuales. Una regla que causa una incoherencia, o que con todo decidido impide verificar, se descarta (motivo `NO_VERIFICA`). Ningún control se relaja.
- **Precedencia:** (1) decisión persistida del documento: al reabrir, las del operador vuelven por la hidratación y las `PERFIL_LOCAL` confirmadas las reaplica el servidor; (2) decisión explícita del operador en esta revisión (una edición explícita es la única forma de cambiar una persistida, como en cualquier reconfirmación); (3) pie aprendido del perfil compatible; (4) estructura determinística de SES (observaciones sin importe); (5) sin resolución (residuo). Las persistidas nunca las reemplaza una proyección nueva. La IA sólo propone sobre el residuo; una propuesta distinta de lo aprendido es una contradicción.

### `GET /revision`

Respuesta aditiva:

```json
{
  "capacidades": { "interpretacionContextualIA": false, "interpretacionIntegralIA": false, "confirmacionPieV2": false },
  "estadoPieV2": {
    "vigente": true,
    "confirmadaEn": "2026-10-17T12:00:00.000Z",
    "confirmadaPorUsuarioId": "<uuid>",
    "decisiones": { "huellaInsumos": "<sha256>", "decisionesOperador": [], "resolucionesTributariasOperador": [] }
  }
}
```

`confirmacionPieV2` sólo indica si se puede confirmar un pie v2 **nuevo**. `estadoPieV2.decisiones` sale exclusivamente de `reconstruirDecisionesPieV2`. Sin bloque, o con un bloque que sólo tiene historia, se devuelve `vigente: false`, fechas `null` y `{ huellaInsumos: null, decisionesOperador: [], resolucionesTributariasOperador: [] }`. Con la bandera apagada, el vigente y `datos.interpretacionPieV2` se siguen devolviendo y validando.

La huella reconstruida corresponde a la versión de datos de esa confirmación. Una reconfirmación necesita la huella de los insumos **actuales**, que devuelve `POST /pie-v2/preparar`.

### Preparación (`POST /pie-v2/preparar`)

Calcula, **sin escribir**, la huella de los insumos actuales y el resultado del verificador para las decisiones que el operador tiene en pantalla, aplicando antes el [pie aprendido del proveedor](#pie-v2-aprendido-en-el-perfil-del-proveedor). Si queda pendiente alguna observación con importe, puede consultar **una sola vez** a la IA del pie v2 y devuelve su propuesta ya verificada por SES. Con un pie aprendido aplicado, la IA nunca se consulta sola: sólo con `ia: CONSULTAR`.

Es el cálculo que la confirmación R2 repetirá: con el mismo `revision`, la huella devuelta es exactamente la que R2 recalcula si nada cambió. Usa el mismo armado que `confirmar-revision`, con un escritor simulado.

No abre transacciones, no aprende mappings ni perfiles y no actualiza el proveedor ni el documento. **Nada se persiste:** ni la propuesta, ni la respuesta de la IA, ni sus explicaciones.

Requiere la habilitación de escritura del pie v2 de la empresa. La bandera se verifica antes de validar el cuerpo, leer el documento o cargar catálogos.

```json
{
  "revision": { "...": "exactamente el payload de confirmar-revision, sin pieV2 ni salidaRevision" },
  "decisiones": [{ "id": "obs:0123456789abcdef", "decision": { "rol": "COMPONENTE", "concepto": "NETO_GRAVADO", "incluye": [], "alicuotaIva": null, "identidadTributaria": null, "operacion": null } }],
  "resolucionesTributariasOperador": [{ "id": "obs:0123456789abcdef", "tributoSesId": 1, "tributosRolesID": 2 }],
  "ia": "SI_CORRESPONDE | NO_CONSULTAR | CONSULTAR"
}
```

- **Los cuatro campos son obligatorios** y la forma es exacta en todos los niveles.
- `ia` vale:
  - `SI_CORRESPONDE`: consulta sólo si hace falta y no se aplicó un pie aprendido;
  - `NO_CONSULTAR`: reverificación barata después de una edición del operador; nunca llama a la IA;
  - `CONSULTAR`: acción explícita «Interpretar con IA»; consulta sobre el residuo aunque se haya aplicado un pie aprendido.
- `decisiones` y `resolucionesTributariasOperador` usan los mismos esquemas que `pieV2` en la confirmación, sin `huellaInsumos`.
- `revision` se valida con el contrato de `confirmar-revision`. Rige lo mismo que en la confirmación v2: la evidencia documental debe ser la persistida, el bloque `interpretacionPieV2` del cliente se rechaza y las naturalezas del neto vienen de lo persistido.
- El cliente nunca envía respuestas de IA, configuración, catálogo ni resoluciones v1.

**Flujo:**
1. Armado sin escrituras.
2. P2 con `respuestaIA: null` y `contexto: { documentoId, versionDatos }`, donde `versionDatos` es el `json_updated_at` leído.
3. Si P2 construyó la entrada: se lee el pie aprendido del perfil compatible del proveedor, se proyecta sobre las observaciones de este documento (decisiones `PERFIL_LOCAL`), junto con las aprendidas ya confirmadas en el documento, y P1 verifica sin IA. Los tributos se resuelven con la configuración local de la empresa.
4. Decisión de consulta sobre el resultado sin IA. El **residuo** son las observaciones con importe sin una decisión válida del operador ni del perfil.
   - No se consulta si P2 no construyó la entrada o P1 no es apto, si no hay residuo, si el resultado sin IA tiene incoherencias, si `ia` es `NO_CONSULTAR`, si `ia` es `SI_CORRESPONDE` y se aplicó un pie aprendido, o si la empresa no tiene habilitada la IA (la misma lista que la IA contextual).
   - Una selección tributaria local pendiente no es residuo: la resuelve sólo el operador.
5. Si corresponde, una única llamada a la IA bajo la guarda compartida de las inferencias, sin reintentos. Recibe sólo una evidencia con lista blanca (`PIE_V2_EVIDENCIA_IA_2`): observaciones, detalle de SES, contraste documental, decisiones del operador y aprendidas como fijas y el residuo. Nunca recibe el emisor, el encabezado, descripciones del detalle, configuración, catálogo ni IDs locales.
6. SES valida la respuesta contra el contrato estricto, la verifica con P1 y simula qué confirmaría R2 si el operador acepta lo precargable.
7. Segunda lectura del documento después de toda la inferencia y antes de responder. Si cambió su existencia, su estado `PENDIENTE`, su `updated_at` o su `json_updated_at`, responde `409 PIE_V2_CONCURRENCIA` y no devuelve ninguna propuesta.

**Respuesta:**

```json
{ "ok": true, "preparacion": {
  "version": "PIE_V2_PREPARACION_2",
  "persistido": false,
  "documento": { "id": "<uuid>", "updatedAt": "<ISO de la revisión>" },
  "huellaInsumos": "<sha256> | null",
  "estado": "LISTA_PARA_CONFIRMAR | PROPUESTA_VERIFICADA | REQUIERE_OPERADOR | NO_APLICABLE",
  "motivosNoAplicable": [{ "codigo": "VERIFICACION_DOCUMENTAL_NO_CONFIRMADA", "numeroLinea": null }],
  "ia": { "estado": "NO_REQUERIDA | NO_SOLICITADA | NO_HABILITADA | OMITIDA | EJECUTADA | FALLIDA", "codigo": null, "modelo": null, "duracionMs": null },
  "perfil": {
    "estado": "SIN_PERFIL | INCOMPATIBLE | APLICADO | PARCIAL | NO_APLICADO",
    "referencia": { "perfilId": "12", "revision": 3 },
    "aplicadas": ["obs:…"], "sinResolver": ["obs:…"],
    "noAplicadas": [{ "etiqueta": "…", "id": "obs:… | null", "motivo": "OBSERVACION_AUSENTE | OBSERVACION_AMBIGUA | SIGNO_DISTINTO | REFERENCIA_NO_RESUELTA | NO_VERIFICA" }]
  },
  "observaciones": [{
    "id": "obs:…", "orden": 1, "etiquetaImpresa": "…", "valorImpreso": "…", "valorNumerico": "…", "material": true,
    "decision": null, "procedencia": "OPERADOR | PERFIL_LOCAL | IA | SES_ESTRUCTURAL | null", "decisionValida": false,
    "explicacion": null, "precargable": false, "verificacion": null, "requiereAtencion": true, "motivos": ["OBSERVACION_SIN_DECISION"]
  }],
  "decisionesPrecargables": [{ "id": "obs:…", "decision": { "rol": "…", "concepto": "…", "incluye": [], "alicuotaIva": null, "identidadTributaria": null, "operacion": null } }],
  "resolucionesTributariasPendientes": [{ "id": "obs:…", "identidadTributaria": { "clase": "TASA", "impuesto": null, "jurisdiccion": null }, "motivo": "IDENTIDAD_SUBESPECIFICADA" }],
  "seleccionesTributariasSugeridas": [{ "id": "obs:…", "tributoSesId": 55, "tributosRolesID": 2, "confirmada": false }],
  "verificacion": { "estado": "VERIFICADA | CON_PENDIENTES | NO_APLICABLE", "incoherencias": [], "pendientes": [], "contradicciones": [], "advertencias": [] },
  "ambiguedades": [],
  "compatibilidadV1": { "materializada": false, "motivos": [] },
  "aplicacionAutomatica": { "aplicable": false, "motivos": [] },
  "confirmable": false,
  "confirmableAlAceptar": false
} }
```

**Estados:**
- `LISTA_PARA_CONFIRMAR`: sin IA, el resultado ya cumple las reglas de confirmación de R2.
- `PROPUESTA_VERIFICADA`: la IA se ejecutó y, si el operador acepta las `decisionesPrecargables`, R2 confirmaría (`confirmableAlAceptar: true`).
- `REQUIERE_OPERADOR`: cualquier otro resultado apto, incluida una falla de la IA.
- `NO_APLICABLE`: P2 no construyó la entrada (huella `null` y los códigos de P2 en `motivosNoAplicable`) o el resultado no es apto.

**IA (`ia.estado`):**
- `NO_REQUERIDA`: no hacía falta, sea porque no hay residuo o porque la preparación es `NO_APLICABLE`.
- `NO_SOLICITADA`: el pedido trajo `NO_CONSULTAR`, o trajo `SI_CORRESPONDE` y se aplicó un pie aprendido (la IA queda como acción explícita).
- `NO_HABILITADA`: la empresa no tiene habilitada la IA.
- `OMITIDA`: el resultado sin IA tiene incoherencias causadas por decisiones del operador, que la IA no puede corregir.
- `EJECUTADA`: incluye `modelo` y `duracionMs`.
- `FALLIDA`: incluye un `codigo` cerrado (ver Errores).

**Observaciones:**
- `decision` es la que produjo P1, sin `origen`. Si P1 no produjo ninguna, es `null`: nunca se inventa una.
- `procedencia` puede ser `OPERADOR`, `PERFIL_LOCAL` (pie aprendido del proveedor, verificado con esta factura), `IA` (propuesta) o `SES_ESTRUCTURAL` (observación sin importe).
- Las decisiones del operador siempre prevalecen. Lo aprendido prevalece sobre la IA.
- `perfil` resume lo aportado por el pie aprendido. `aplicadas` son exactamente las observaciones `PERFIL_LOCAL`; `sinResolver` es lo único que la IA podría recibir. `referencia` es la que la confirmación debe enviar en `pieV2.perfil`.
- `explicacion` aparece sólo en las propuestas de la IA.
- `precargable` indica si la propuesta es segura. `requiereAtencion` señala lo que SES no puede dar por bueno: sin decisión útil, con diagnósticos propios o una propuesta no precargable.
- Cada diagnóstico de `verificacion` es `{ codigo, mensaje, ids }`. El mensaje lo genera SES de forma determinística.

**Precarga:**
- `decisionesPrecargables` tiene la forma exacta de `pieV2.decisiones` en R2. **No están confirmadas ni persistidas.** Cuando el cliente las envía a `confirmar-revision`, pasan a ser decisiones del operador.
- Se precarga sólo una propuesta de la IA sobre una observación del residuo, válida, sin ambigüedades ni pendientes propios. La excepción son los pendientes de selección tributaria local: no bloquean la decisión semántica.
- Nada se precarga ante cualquier incoherencia, contradicción, diagnóstico global o respuesta parcial de la IA, o si la huella no coincide.

**Tributos:**
- `resolucionesTributariasPendientes` lista los tributos con identidad semántica ya decidida que necesitan una **elección local** del operador: TASA, OTRO, IIBB sin jurisdicción, sin configuración unívoca, sin catálogo o con un par local inexistente o incompatible.
- `seleccionesTributariasSugeridas` son los pares locales que P1 resolvió de forma unívoca con la configuración de la empresa. Son **sugerencias no confirmadas** (`confirmada: false`): pasan a ser del operador sólo cuando la UI las envía como `resolucionesTributariasOperador` al confirmar.
- Ambas listas reflejan el resultado mostrado, con o sin IA.

**Datos que no se devuelven:**
- `json_updated_at` ni `versionDatos`;
- el plan de efectos;
- la configuración, sus filas, el catálogo ni los mappings;
- las resoluciones v1;
- la respuesta cruda de la IA, la evidencia enviada, el prompt, `usage`, el request ID ni los diagnósticos del proveedor.

**Errores:**

| `code` | HTTP | Cuándo |
|---|---|---|
| `PIE_V2_NO_HABILITADO` | 403 | Empresa no habilitada para el pie v2 (antes de cualquier lectura). |
| `PIE_V2_SOLICITUD_INVALIDA` | 400 | Cuerpo, `revision`, ID, decisiones o `ia` inválidos, o `revision` con `pieV2`. |
| `PIE_V2_CONTINGENCIA_NO_PERMITIDA` | 400 | `revision` con salida `CONTINGENCIA`. |
| `PIE_V2_EVIDENCIA_CLIENTE_NO_PERMITIDA` / `PIE_V2_BLOQUE_CLIENTE_NO_PERMITIDO` | 400 | Igual que en la confirmación v2. |
| `PIE_V2_DOCUMENTO_NO_ENCONTRADO` | 404 | El documento no existe. |
| `PIE_V2_DOCUMENTO_NO_REVISABLE` | 409 | Documento procesado, sin extracción o con un esquema incompatible. |
| `PIE_V2_REVISION_NO_PREPARABLE` | 409 | Otro rechazo del armado (artículos o mappings cambiados, duplicado, tipo o proveedor inexistentes). |
| `PIE_V2_CONCURRENCIA` | 409 | El documento cambió (versión del payload o segunda lectura, también durante la IA). |
| `CONFIGURACION_TRIBUTARIA_INVALIDA` | 409 | Configuración portable inválida. |
| — | 503 | Catálogo tributario no disponible (`{ ok: false, error }`, igual que la confirmación). |

**Fallas de la IA → HTTP 200.** Una falla de la IA nunca pierde la preparación determinística ni se convierte en un 5xx: la respuesta trae `ia.estado: FALLIDA`, el resultado sin IA y el estado `REQUIERE_OPERADOR`. Los códigos posibles son:
- `IA_RESPUESTA_INVALIDA`: la respuesta no cumple el contrato;
- `IA_TIEMPO_AGOTADO`;
- `IA_NO_DISPONIBLE`;
- `IA_ANALISIS_EN_CURSO`: ya hay otro análisis con IA del mismo documento;
- `IA_CAPACIDAD_AGOTADA`.

El reintento es explícito: un nuevo pedido con `SI_CORRESPONDE`, o con `CONSULTAR` si se aplicó un pie aprendido.

Los mensajes son fijos y no incluyen evidencia, proveedor, CUIT ni IDs fiscales.

### Descarte (`POST /pie-v2/descartar`)

Cuerpo exacto `{ "updatedAt": "<ISO de GET /revision>" }`. El vigente pasa completo a `superados` con `DESCARTE_EXPLICITO`. Responde `{ documento: { id, updatedAt }, interpretacionPieV2 }`.

### Errores cerrados

Responden `{ ok: false, error, code }` con un mensaje fijo, sin datos fiscales ni documentales.

| `code` | HTTP | Significado |
|---|---|---|
| `PIE_V2_NO_HABILITADO` | 403 | Llegó `pieV2` y la empresa no está habilitada. Nunca se degrada a v1. |
| `PIE_V2_SOLICITUD_INVALIDA` | 400 | `pieV2` no cumple la forma exacta. |
| `PIE_V2_CONTINGENCIA_NO_PERMITIDA` | 400 | `pieV2` junto con una salida `CONTINGENCIA`. |
| `PIE_V2_BLOQUE_CLIENTE_NO_PERMITIDO` | 400 | El cliente envió el bloque o fabricó o modificó una naturaleza del neto. |
| `PIE_V2_EVIDENCIA_CLIENTE_NO_PERMITIDA` | 400 | La evidencia documental del payload difiere de la persistida. |
| `PIE_V2_HUELLA_CAMBIO` | 409 | La huella recalculada no coincide con la recibida. |
| `PIE_V2_PERFIL_CAMBIO` | 409 | El pie aprendido del proveedor cambió (o dejó de ser compatible) desde la preparación. |
| `PIE_V2_CONFIGURACION_CAMBIO` | 409 | Cambió concurrentemente una configuración tributaria usada. |
| `PIE_V2_NO_CONFIRMABLE` | 422 | P2 no construible o resultado no completamente verificado. |
| `PIE_V2_VIGENTE` | 409 | Un camino v1 o un escritor de evidencia encontró un vigente. |
| `PIE_V2_SIN_VIGENTE` | 409 | Descarte sin vigente. |
| `PIE_V2_PERSISTIDO_INVALIDO` | 409 | El bloque persistido no es válido. |
| `PIE_V2_CONCURRENCIA` | 409 | El documento cambió (descarte o Verificación Documental). |

Ningún rechazo deja escrituras parciales. Variables, despliegue y rollback: [Operación, despliegue y pruebas](06-Operacion-Despliegue-Pruebas.md#4-pie-v2).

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

## IA contextual por etapas de Review V2

`POST /api/documentos-compras/:id/interpretar-etapa` usa la habilitación de la IA contextual. Cuerpo:

```json
{ "etapa": "COLUMNAS | CANTIDAD | ECONOMIA", "proveedorId": 7,
  "articulos": [{ "numeroLinea": 1, "articuloId": 101, "esCombustible": false, "packVenta": "1.000000", "unidadesPorPresentacion": null }],
  "clasificacionRenglones": [{ "numeroLinea": 2, "tipoLinea": "CONCEPTO", "huellaEvidencia": "<huellasEvidencia[2] emitida por el backend>" }],
  "columnas": [{ "ordenColumna": 4, "semantica": "TRIBUTO_LINEA", "tributo": { "destino": "IMP_INTERNO", "magnitud": "UNITARIO_DOCUMENTAL" } }],
  "cantidad": { "semanticaCantidad": "UNIDADES", "ordenColumnaUnidadesPorPresentacion": null, "lineas": [{ "numeroLinea": 1, "cantidadSes": "6.000000" }] } }
```

`columnas` es obligatorio desde `CANTIDAD` y `cantidad` en `ECONOMIA` (decisiones del operador de las etapas anteriores). Todo artículo debe estar asociado; un renglón reclasificado por el operador (artículo → concepto o concepto → artículo) declara su tipo y la huella de su evidencia vigente, que el backend emite en `huellasEvidencia` (`GET revision` y respuesta de `PATCH verificacion-documental`) y revalida. En `ECONOMIA`, `propuesta.ivaConceptos` lista sólo las alícuotas de IVA de conceptos que SES verificó; el operador las aplica y viajan como `ivaConceptos: [{ numeroLinea, alicuota }]` (6 decimales) en `evaluar-economia-revision`, y se persisten con origen `OPERADOR` al confirmar. Hasta ahora validado sólo con respuestas simuladas. La IA no recibe IDs locales. Respuesta: `etapa`, `estado` (`VERIFICADA`, `CON_PENDIENTES`, `NO_APLICABLE`), `propuesta`, `calculos` (Cantidad SES por renglón o propuestas económicas y conciliación calculadas por SES), `explicaciones` y `ambiguedades` de la IA (texto breve, no se persiste), `incoherencias`, `pendientes` y `contradicciones` con lo confirmado. En `ECONOMIA` agrega el campo opcional `observabilidadEconomia` (`REVIEW_V3_OBSERVABILIDAD_1`: modo V2/V3, intentos, motivo de detención, selección, clasificación y duración), que no es una decisión económica ni se confirma: [contrato](08-Investigacion-IA-Contextual-Review-V2.md#16-review-v3--paso-41-observabilidad-de-economia-22102026). No escribe en la base.

## Protección DEV/PROD de las rutas experimentales (07/12/2026)

Con `NODE_ENV=production` (ESTABLE y PILOTO) responden `404` las 20 rutas experimentales de Laboratorio IA y Laboratorio 2 y estas 11 rutas exclusivas de Review V2, bajo `/api/documentos-compras`, aunque las banderas experimentales estén en `true`:

- `POST /evaluar-cantidad`
- `GET /:id/reglas-economicas-proveedor/:proveedorId` y `GET /:id/mapeos-exactos-proveedor/:proveedorId`
- `POST /:id/evaluar-economia-revision`, `/:id/sugerir-interpretacion-economica`, `/:id/sugerir-interpretacion-integral`, `/:id/verificar-interpretacion-integral` y `/:id/interpretar-etapa`
- `PATCH /:id/verificacion-documental`
- `POST /:id/pie-v2/descartar` y `/:id/pie-v2/preparar`

Las rutas compartidas con el circuito operativo (entre ellas la revisión, `confirmar-revision`, los candidatos y el PDF) se conservan. Detalle: [documento 11](11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), sección 25.

## Laboratorio IA (experimental)

Solo lectura y deshabilitado por defecto: sin `SES_LABORATORIO_IA_HABILITADO=true`, o con `NODE_ENV=production`, responde 404 antes de autenticar (salvo `contexto`, que usa el circuito operativo). Usa la cadena empresarial de Documentos y lee solo la base de la empresa autenticada.

- `GET /api/laboratorio-ia/documentos`: documentos `PENDIENTE` y `PROCESADO` (hasta 200), con estado, versión OCR, proveedor (SES e impreso) y comprobante.
- `GET /api/laboratorio-ia/documentos/:id/contexto`: `documento`, `evidencia` (de `construirEvidenciaIntegral`, o `null` sin OCR), `ocrV2` y `matching` (la `resolucionArticulo` de cada renglón). 404 para otra empresa, otro estado o un documento inexistente.
- `GET /api/laboratorio-ia/documentos/:id/presentaciones`, `PUT …/presentaciones/:numeroLinea` y `POST …/presentaciones/:numeroLinea/cambio-articulo`: recuperan, confirman e invalidan el matching y la presentación experimentales del Paso 1 en archivos JSON del laboratorio; no modifican el matching productivo ni las bases.
- `GET /api/laboratorio-ia/documentos/:id/entrada-integral-5`: prepara `LABORATORIO_IA_ENTRADA_2` exclusivamente desde la evidencia vigente y las confirmaciones guardadas por el servidor. Devuelve `preparada`, `entrada`, conteos, `problemas`, `advertencias` y el diagnóstico `referenciaMatchingProductivo`; no consulta a la IA, no ejecuta fórmulas y no escribe. Una entrada inconsistente o incompleta siempre vuelve con `preparada: false` y `entrada: null`.

Etapa 2 (la consulta real exige además `SES_LABORATORIO_IA_CONSULTA_HABILITADA=true`):

- `POST /api/laboratorio-ia/documentos/:id/entrada-integral` y `POST …/interpretacion-integral`: reciben `{ matching: [{ numeroLinea, articuloId }] }`; devuelven la entrada o consultan a la IA una sola vez y guardan la ejecución.
- `GET …/ejecuciones`, `GET …/ejecuciones/:ejecucionId` y `PUT …/ejecuciones/:ejecucionId/decisiones`: ejecuciones guardadas (archivos JSON) y decisiones del operador.
- `POST …/ejecuciones/:ejecucionId/reverificacion`: recalcula la verificación SES con la entrada y la respuesta guardadas; no consulta a la IA ni escribe. Devuelve `verificacion`, `verificacionHistorica`, `comparacion` y `persistida: false`.

El PDF y los datos maestros usan los endpoints existentes `GET /api/documentos-compras/:id/pdf` y `/api/articulos`. Alcance y límites: [Laboratorio IA](08-Investigacion-IA-Contextual-Review-V2.md#18-laboratorio-ia--etapa-1-contexto-documental-y-matching-24102026).

## Laboratorio 2 (experimental)

Mismo control de acceso que Laboratorio IA (fuera de producción y con `SES_LABORATORIO_IA_HABILITADO=true`, cadena empresarial de Documentos); la consulta real exige además `SES_LABORATORIO_IA_CONSULTA_HABILITADA=true`. No escribe en HFSQL ni registra comprobantes; las ejecuciones y el modo documental se guardan en archivos JSON propios.

- `GET /api/laboratorio-2/documentos/:id/entrada`: sólo lectura. Devuelve la entrada exacta que recibiría la IA (`preparada`, `entrada`, `problemas`, `huellas`, catálogo de modelos) y `modoDocumental`, que desde la simplificación del 16/11/2026 siempre es `null`: la pantalla ya no pide el modo; cada renglón se deriva del Pack Compra operativo confirmado (siempre `PACK` con `unidadesPorPackConfirmadas` igual al pack real, también con 1). `preparada` es `false` sólo por matching o Pack Compra pendientes; `MODO_DOCUMENTAL_PENDIENTE` ya no se informa.
- `PUT /api/laboratorio-2/documentos/:id/modo-documental`: cuerpo `{ general: "UNIDADES" | "PACKS" | "MIXTO", renglones?: { "<numeroLinea>": "UNIDAD" | "PACK" } }` (`renglones` sólo con MIXTO y sólo de renglones requeridos). **Sin uso desde la simplificación del 16/11/2026:** la pantalla no lo invoca y la preparación de la entrada ya no lee lo guardado (se conserva sin retirar). Guarda la confirmación del operador en `modo-documental-laboratorio-2.json`, atada al SHA-256 del PDF; no consulta a la IA ni toca matching, Pack Compra ni la base. Errores: 400 `MODO_DOCUMENTAL_INVALIDO`, 422 `DOCUMENTO_SIN_HASH`. Devuelve `{ documentoId, modoDocumental }`.
- `POST /api/laboratorio-2/documentos/:id/consulta`: UNA consulta real, sin reintentos, con el prompt activo (`LABORATORIO_2_PROMPT_6`); el cuerpo sólo admite `modelo` y `razonamiento`. La entrada se reconstruye en el servidor con lo guardado (matching y Pack Compra operativo); con matching o Pack Compra pendientes responde 422 `LABO2_ENTRADA_NO_PREPARADA` sin llamar a la IA. Cada ejecución guarda su entrada, su versión de prompt y su huella.
- `GET …/ejecuciones`, `GET …/ejecuciones/:ejecucionId` y `PUT …/ejecuciones/:ejecucionId/evaluacion`: listado, detalle y evaluación manual del operador.
- `GET /api/laboratorio-2/documentos/:id/hidratacion-compacta`: devuelve la última ejecución completa de Terra Low (COMPACTA_1) con prompt PROMPT_3, PROMPT_5 o PROMPT_6 para el puente hacia Review y NuevoComprobante; sólo lectura.

Versiones de prompt: PROMPT_2 (base histórica), PROMPT_3 (+ impuesto interno de combustibles), PROMPT_5 (modo de facturación documental confirmado) y PROMPT_6 (+ interpretación de impuestos internos). Detalle: [Laboratorio 2](08-Investigacion-IA-Contextual-Review-V2.md#38-laboratorio-2--modo-documental-prompt_5-prompt_6-y-e2e-mayorista-lópez-1516112026).

## Circuito operativo de Laboratorio 2: reserva y matching (27/11/2026)

**Estado vigente (07/12/2026).** El circuito operativo no depende de `SES_LABORATORIO_IA_HABILITADO`. Rutas de los routers del laboratorio disponibles sin el laboratorio habilitado, también en producción (siguen exigiendo autenticación, contexto de empresa y OCR habilitado): `GET /api/laboratorio-2/documentos/:id/entrada` (sólo con `familia=FISCAL_AUTONOMA_SIN_PACK_1`), `GET /api/laboratorio-2/documentos/:id/hidratacion-compacta` y `GET /api/laboratorio-ia/documentos/:id/contexto`. El resto de las rutas de ambos routers responde `404`. Con el laboratorio deshabilitado, la hidratación sin `familia` responde `404 LABO2_HIDRATACION_SIN_EJECUCION`. El circuito operativo lee las presentaciones por `GET /api/matching-operativo/documentos/:id/presentaciones` y confirma el Review por `PUT /api/matching-operativo/documentos/:id/ejecuciones/:ejecucionId/confirmacion-review`, que exige siempre la reserva (`409 RESERVA_REQUERIDA` sin ella). La consulta operativa («Procesar factura») se habilita con `SES_CONSULTA_IA_OPERATIVA_HABILITADA` (`403 CONSULTA_OPERATIVA_NO_HABILITADA` si está apagada).

**Errores de dominio.** `errorHandler` incluye `code` en la respuesta sólo para `DocumentosComprasError` con estado 4xx; los demás errores no exponen su código. La bandeja y la vigencia de Preparación dependen de ese `code`.

Rutas de las interfaces operativas. Todas exigen autenticación y contexto empresarial; no modifican las rutas históricas. Detalle funcional: [Interfaces operativas](../Frontend/Laboratorio2-Interfaces-Operativas.md).

**Reserva exclusiva de trabajo por factura** (`/api/reservas-documento`): `GET /:id` (estado público mínimo: quién la tiene y desde cuándo), `POST /:id` (adquirir o reanudar; cuerpo `{ instanciaId, token? }`), `PUT /:id/renovacion` (con las cabeceras `X-Reserva-Token` y `X-Reserva-Instancia`) y `POST /:id/liberacion` (con token e instancia en el cuerpo). Respuestas `409` estables: `FACTURA_EN_USO` (otra reserva vigente; informa titular y vencimiento), `RESERVA_VENCIDA`, `RESERVA_INVALIDA` y `RESERVA_REQUERIDA`. La reserva vence a los 30 minutos de inactividad con el reloj de PostgreSQL. Requiere la tabla `compras_reservas_documento` (migración `20261125000000`, aplicada en `compras_dev` y `compras_e2e`).

**Matching operativo** (`/api/matching-operativo`; exige la reserva siempre):
- `GET /documentos/:id/renglones/:numeroLinea/reconciliacion`: sólo lectura; contrasta aprendizaje PostgreSQL con HFSQL.
- `POST /documentos/:id/renglones/:numeroLinea/confirmacion`: cuerpo `{ articuloId, reasignacion?: { autorizada: true, articuloAnteriorId } }`. Persistencia anticipada HFSQL → aprendizaje → confirmación por factura, idempotente. Una relación nueva se crea con PackCompra 1 y una existente conserva el suyo; un cuerpo con `packCompra` se rechaza con `MATCHING_SOLICITUD_INVALIDA`.
- `POST /documentos/:id/revision` (01/12/2026): Revisión de factura. Devuelve la ejecución económica vigente de la familia operativa con las correcciones del operador aplicadas y verificadas por el servidor. Sólo lectura (se usa POST porque lleva cuerpo).
- `POST /documentos/:id/codigo-barras` (29/11/2026): ingreso opcional de un código de barras faltante; sólo artículos asociados en la factura reservada (`422 ARTICULO_NO_ASOCIADO_A_FACTURA`); no modifica códigos existentes.
- `POST /documentos/:id/procesar`: gate previo a Terra y, si es completo, la consulta económica con `PROMPT_8.8_SIN_PACK` (familia `FISCAL_AUTONOMA_SIN_PACK_1`, fijada por el servidor). Con pendientes responde `409 MATCHING_INCOMPLETO` con la lista y no consulta a la IA.

## IA contextual integral para Facturas

> Retirada del recorrido activo de Review el 14/10/2026 en favor de la IA por etapas; los endpoints se conservan.

La capacidad `interpretacionIntegralIA` usa una lista de empresas independiente. La IA propone la clasificación de renglones y columnas, cantidad, reglas económicas, asociaciones de descuentos y significado del pie. SES no acepta sus importes como autoridad: proyecta sobre una copia, resuelve identidades locales, recalcula y verifica. El documento original no cambia hasta que el operador aplica y confirma.

La respuesta tiene estado `APLICABLE_INTEGRAL`, `PARCIAL` o `NO_APLICABLE`. Un resultado parcial puede mantenerse sólo como borrador transitorio en el navegador; el operador corrige decisiones estructuradas y usa `verificar-interpretacion-integral`, que no llama al proveedor. La respuesta cruda, razonamiento, usage y metadatos de IA no se persisten.

Si la interpretación no alcanza para cerrar Review, el operador puede confirmar una salida `CONTINGENCIA`. Ésta conserva únicamente tipo, proveedor, matching y cantidades/presentaciones realmente confirmadas. `NuevoComprobante` recibe los campos económicos pendientes en `null`, avisa la contingencia y exige completarlos antes de registrar.

La extracción usa OpenAI Responses API y Structured Outputs en backend. `OPENAI_API_KEY`, `OPENAI_DOCUMENT_MODEL` y `OPENAI_DOCUMENT_TIMEOUT_MS` son configuración del proceso servidor y nunca forman parte del contrato frontend.

**Motor OCR seleccionable (16/11/2026).** `SES_OCR_MOTOR` elige el extractor de `POST /api/documentos-compras/:id/extraer`: `LIVIANO_TERRA` (predeterminado, también sin la variable o vacía; OCR_LIVIANO_2, `gpt-6.1-terra` con razonamiento `low`, una única inferencia por documento) o `ACTUAL` (GPT-5.6 Sol con doble lectura, sin cambios, que se elige explícitamente). Se ejecuta exactamente un motor por documento: no se corren ambos ni hay respaldo automático ante un error; un valor desconocido falla con `503 OCR_MOTOR_INVALIDO` en lugar de usar el predeterminado. `SES_OCR_LIVIANO_MAX_REINTENTOS` (0, 1 o 2; predeterminado 2) fija los reintentos automáticos del SDK de OpenAI sólo para `LIVIANO_TERRA`; `ACTUAL` no la lee. Para volver a GPT-5.6 Sol basta `SES_OCR_MOTOR=ACTUAL` y reiniciar el backend. Con `LIVIANO_TERRA` el documento queda con `ocr_proveedor = OPENAI_TERRA_LIVIANO` y la respuesta de `/extraer` agrega `ocrMetricas` (`motor`, `contrato`, `modelo`, `razonamiento`, `duracionMs`, `tokens`, `costoEstimadoUsd`; `costoFacturadoUsd` es siempre `null`); el mismo dato se registra en una línea JSON `ocr_documento` del log. El costo es estimado con la tarifa configurada, no el facturado, y no se persiste en la base. Detalle: [OCR liviano](08-Investigacion-IA-Contextual-Review-V2.md#40-ocr-liviano-terra-low-y-simplificación-de-laboratorio-2-16112026).

Los contratos documentales versionados conservan los tributos tal como fueron observados (`codigoObservado`, `descripcionObservada`, `importe` y evidencia disponible). La resolución tributaria de negocio no se inventa durante OCR. En v2, Review exige una única resolución confirmada de `TOTAL_COMPROBANTE`; `INFORMACION_ADICIONAL` representa evidencia conocida no registrable; el backend no exige clasificar las filas positivas no-total (el Wizard V2 sí lo exige) y, sin resolución, no se transportan como componentes fiscales. Para artículos se prioriza mapeo por código de proveedor, luego descripción normalizada y finalmente candidatos fuzzy de `compras_articulos_cache`; WinDev/HFSQL continúa siendo el maestro. Un CUIT extraído con dígito verificador argentino inválido permanece como evidencia documental, pero no se utiliza para resolver automáticamente el proveedor.

## Cierre mediante POST /api/comprobantes/registrar

El alta manual continúa aceptando su contrato histórico, salvo el usuario (ver abajo). El flujo documental agrega opcionalmente `documento_id`, valida que el documento siga pendiente, corresponda al proveedor y posea revisión confirmada, y dentro de la misma transacción crea el comprobante y marca el documento `PROCESADO`.

**Operador** (comprobantes y remitos; 07/12/2026): el cuerpo ya no lleva `usuario_id` ni `usuario_nombre` y cualquier identificador enviado se ignora. Se guarda el UUID de la sesión en `creado_por_usuario_id`; sin él responde `401`.

- `201`: alta confirmada sin integración o con WinDev `APLICADA`.
- `202`: comprobante persistido con integración WinDev `PENDIENTE`.
- `409` con código `DOCUMENTO_CIERRE_CONFLICTO`: el documento ya fue procesado o fue tomado concurrentemente; es distinto del `409` por duplicado fiscal.
- Con `SES_RESERVA_DOCUMENTO_EXIGIDA=true`, un registro con `documento_id` sin token de reserva responde `409 RESERVA_REQUERIDA`; el alta manual (sin documento) no la exige. La cabecera del comprobante guarda `neto_gravado`, `neto_no_gravado`, `neto_exento` e `iva_total` (nulos cuando no hay pie fiscal con netos). Cada resultado de integración (aplicado, pendiente, error confirmado, incierto) se anota en el log persistente de integración ([Integración Node–WinDev](05-Integracion-Node-WinDev.md), sección 18).

Si la reconciliación elimina posteriormente un comprobante `PENDIENTE` por resultado WinDev `ERROR` o `NO_ENCONTRADA`, libera en la misma transacción el documento vinculado y lo devuelve a `PENDIENTE`. La protección vigente evita el doble cierre. Aparte, la reserva exclusiva por documento se implementó el 26/11/2026 y hoy la usan el circuito operativo y las pantallas históricas; `SES_RESERVA_DOCUMENTO_EXIGIDA=true` está activada desde el 01/12/2026 sólo en el entorno local de desarrollo y la migración está aplicada en `compras_dev` y `compras_e2e` (*histórico:* hasta el 27/11/2026 sólo en `compras_e2e` y con la exigencia desactivada) (ver «Circuito operativo de Laboratorio 2: reserva y matching»).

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

**Referencia rectora:** [documento 12](12-Identidad-y-Vinculacion-de-Usuarios.md). Esta sección contiene los **contratos definitivos** de la API WinDev/WebDev para consultar, vincular y desvincular (etapa I2, cerrada el 08/12/2026). SES y WinDev conservan usuarios, credenciales y autenticación propios; el vínculo identifica a una misma persona y no comparte autenticación. *Antecedente:* la consulta y la vinculación surgieron en agosto de 2026 durante el diseño del portal y la captura móvil.

Node los consume desde la administración de usuarios (ver «Vinculación desde SES»); el inicio de sesión lo valida (I5 del documento 12) y las registraciones comerciales envían el usuario vinculado (I6). El código WinDev no está en este repositorio.

## Reglas comunes

- Base: `/apicompras`. Las respuestas del contrato son HTTP 200 con JSON; el resultado se expresa en `ok` y, en los `POST`, en `estado`. El servidor puede responder además con errores HTTP propios, como el 500 `ERR_MAX_CONNECTION` (máximo 10 conexiones) observado con solicitudes muy seguidas.
- `{userID}` es el `UserID` de GroupWare. El vínculo se guarda en `GPU_WebUser.IDExternal` (base `CSGroupWare`); un identificador vacío significa «sin vínculo».
- Cada solicitud abre y cierra su propia conexión a `CSGroupWare`.

## GET /apicompras/usuarios

Sin parámetros ni cuerpo. Devuelve **cada usuario de GroupWare una sola vez**, tenga o no grupo y vínculo.

```json
{
  "ok": true,
  "cantidad": 1,
  "usuarios": [
    { "userID": 3, "login": "...", "nombre": "...", "apellido": "...", "grupo": "...", "idExternal": "" }
  ]
}
```

| Campo | Contenido |
| --- | --- |
| `grupo` | Vacío sin grupo; con varios, los nombres separados por coma y espacio (no verificado: no hay datos). |
| `idExternal` | Identificador almacenado, o texto vacío sin vínculo. |

Ante un fallo de configuración, conexión, declaración de archivos o consulta responde `{ "ok": false, "cantidad": 0, "error": "..." }`, sin `estado` (por lectura del código; no probado).

## Cuerpo de vincular y desvincular

```http
POST /apicompras/usuarios/{userID}/vincular
POST /apicompras/usuarios/{userID}/desvincular
Content-Type: application/json

{ "idExternal": "..." }
```

El cuerpo se valida antes de acceder a HFSQL. `idExternal` es obligatorio y debe ser **texto**; los campos adicionales se ignoran.

| Cuerpo | `estado` |
| --- | --- |
| Vacío, sin `idExternal`, o `idExternal` nulo, vacío, sólo espacios o de otro tipo | `DATOS_INVALIDOS` |
| JSON malformado | `JSON_INVALIDO` |

**Limitaciones aceptadas del tratamiento JSON de WebDev 25** (fundamentos en el documento 12, 12.11):

1. Un objeto con **coma sobrante** (`{"idExternal":"...",}`) se procesa como válido y **puede escribir**.
2. Una raíz que no es un objeto (lista o texto) se rechaza sin escribir, pero con `ERROR_GRABACION` («Error inesperado») en lugar de `DATOS_INVALIDOS`.

El consumidor debe construir el cuerpo serializando un objeto.

## POST /apicompras/usuarios/{userID}/vincular

Establece el vínculo. **Nunca reemplaza** un identificador existente y no admite el mismo identificador en dos usuarios. `idExternal` debe ser un UUID `8-4-4-4-12` distinto del de ceros; se guarda en minúsculas.

| `estado` | `ok` | Cuándo | Otros campos | Escribe |
| --- | --- | --- | --- | --- |
| `VINCULADO` | `true` | Se grabó y se verificó releyendo. | `userID`, `idExternal` (en minúsculas) | Sí |
| `YA_VINCULADO` | `true` | El usuario ya tenía ese mismo identificador y es único. | `userID`, `idExternal` | No |
| `YA_VINCULADO_OTRO_USUARIO` | `false` | El usuario GroupWare tiene otro identificador. | `userID`, `idExternalActual`, `error` | No |
| `SES_USUARIO_YA_VINCULADO` | `false` | El identificador pertenece a otro usuario GroupWare. | `userID` (el que lo tiene), `error` | No |
| `USUARIO_NO_ENCONTRADO` | `false` | No existe en `GPU_User`. | `userID`, `error` | No |
| `DATOS_INVALIDOS` | `false` | Cuerpo inválido, identificador que no es UUID o `userID` no positivo. | `error` | No |
| `JSON_INVALIDO` | `false` | JSON malformado. | `error` | No |
| `ERROR_CONFIGURACION`, `ERROR_CONEXION`, `ERROR_GROUPWARE` | `false` | Fallos previos a la consulta. | `error` | No |
| `ERROR_SQL` | `false` | Falla una consulta, incluida la verificación posterior a la escritura. | `error` | Puede haber escrito |
| `ERROR_GRABACION` | `false` | No se obtiene el bloqueo, falla la escritura o su verificación, o hay un error inesperado. | `error` | Puede haber escrito |

## POST /apicompras/usuarios/{userID}/desvincular

Quita **sólo el vínculo indicado**: vacía `IDExternal` y conserva el registro. Acepta cualquier texto no vacío, para poder quitar identificadores históricos; la coincidencia es exacta, salvo que un UUID no distingue mayúsculas.

| `estado` | `ok` | Cuándo | Otros campos | Escribe |
| --- | --- | --- | --- | --- |
| `DESVINCULADO` | `true` | El vínculo solicitado existía y se verificó que quedó vacío. | `userID`, `idExternal` (como se recibió) | Sí |
| `YA_DESVINCULADO` | `true` | El usuario no tiene registro de vínculo o está vacío. No informa si el identificador está en otro usuario. | `userID` | No |
| `VINCULO_DISTINTO` | `false` | El usuario tiene otro identificador. | `userID`, `idExternalActual`, `error` | No |
| `USUARIO_NO_ENCONTRADO` | `false` | No existe en `GPU_User`. | `userID`, `error` | No |
| `DATOS_INVALIDOS` | `false` | Cuerpo inválido o `userID` no positivo. | `error` | No |
| `JSON_INVALIDO` | `false` | JSON malformado. | `error` | No |
| `ERROR_CONFIGURACION`, `ERROR_CONEXION`, `ERROR_GROUPWARE` | `false` | Fallos previos a la consulta. | `error` | No |
| `ERROR_SQL` | `false` | Falla una consulta, incluida la verificación posterior a la escritura. | `error` | Puede haber escrito |
| `ERROR_GRABACION` | `false` | No se obtiene el bloqueo, falla la escritura o su verificación, o hay un error inesperado. | `error` | Puede haber escrito |

## Concurrencia y reintentos

Ambos `POST` bloquean `GPU_WebUser` mientras comprueban y escriben. Si el bloqueo está tomado responden **de inmediato** `ERROR_GRABACION` («No se pudo bloquear…»), sin esperar ni reintentar: el consumidor debe tratarlo como reintentable. Repetir una solicitud es seguro: si la escritura anterior había ocurrido, responde `YA_VINCULADO` o `YA_DESVINCULADO`. Cambiar un vínculo se hace con `desvincular` y luego `vincular`.

## Dato de prueba retirado

`SES-USER-001`, identificador ficticio de las pruebas de agosto, se retiró de `userID = 1` con `desvincular` el 08/12/2026, con autorización del propietario. El registro `GPU_WebUser` se conserva.
