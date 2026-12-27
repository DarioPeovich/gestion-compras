# SES Compras

# 05 - Integración Node--WinDev

**Estado:** Implementado y validado\
**Versión:** 1.0\
**Última actualización:** Septiembre 2026

> Documento vivo. Describe la arquitectura de integración entre el
> backend Node.js y el ERP WinDev.

---

# 1. Objetivo

La integración Node--WinDev permite que el módulo Compras evolucione
utilizando tecnologías modernas sin reemplazar el núcleo operativo del
ERP SES.

Node.js coordina las operaciones del módulo Compras y delega en WinDev
aquellas funciones cuya lógica de negocio pertenece al sistema legado.

---

# 2. Responsabilidades

---

Sistema Responsabilidad

---

React Interfaz de usuario

Node.js Orquestación de procesos, persistencia
PostgreSQL y coordinación

PostgreSQL Información propia del módulo Compras

WinDev Reglas operativas del ERP

HFSQL Fuente de verdad para stock, costos y
maestros

---

---

# 3. Principio fundamental

Cada sistema mantiene la responsabilidad exclusiva sobre su dominio.

Node **no modifica directamente** la información operacional almacenada
en HFSQL.

Toda modificación de stock o costos se realiza exclusivamente mediante
la API WinDev.

En el backend multiempresa, la instalación WinDev efectiva se determina desde la sesión autenticada: `req.auth.empresaId` permite que `resolverContextoEmpresa` cargue desde `SES_GLOBAL` la URL y la exponga como `req.contextoEmpresa.windevApiUrl`. Cada empresa puede apuntar a su propia instalación de `gestionCompras_API` / Gestión Ventas.

Un endpoint que sólo necesita WinDev usa la cadena `autenticarRequest → resolverContextoEmpresa → controlador`; la ausencia de `resolverPrismaEmpresa` en ese caso es deliberada. Los endpoints que además necesitan PostgreSQL agregan `resolverPrismaEmpresa` y trabajan con `req.prismaEmpresa`.

`WINDEV_API_URL` global ya no es fuente runtime de ningún flujo empresarial activo. Tampoco se acepta una URL de body, query o params ni existe fallback a localhost. La compatibilidad futura entre versiones de Node y WinDev deberá mantenerse mediante contratos versionados o capacidades declaradas por cada instalación.

---

# 4. Flujo general

```text
React
   │
   ▼
Node.js
   │
   ├── PostgreSQL (persistencia documental)
   │
   └── POST API WinDev
            │
            ▼
         HFSQL
            │
            ▼
     Confirmación
            │
            ▼
Node.js
```

---

# 5. Integración HTTP

La comunicación se realiza mediante JSON sobre HTTP.

Actualmente los procesos principales son:

- Actualización de stock.
- Actualización de costos.
- Sincronización de artículos.
- Sincronización de proveedores.
- Consulta de operaciones.

## Concurrencia de llamadas Node → WinDev

El Webmaster de WinDev rechaza conexiones con HTTP 500 y un `fault` de "número máximo de conexiones simultáneas" mucho antes de su límite nominal de 10. Medido contra el sitio real: 2 solicitudes en curso no producen rechazos, 3 ya los producen y 4 rechazan aproximadamente la mitad. Además WinDev atiende las solicitudes en serie (unos 140 ms por ficha de artículo), por lo que más concurrencia no mejora el rendimiento.

Todas las llamadas de Node a WinDev pasan por un cliente HTTP compartido (`backend/src/services/windevHttp.js`, `fetchWinDev`): controladores de artículos, IVA, tributos y sucursales, `windevClient` (estado y operaciones), la hidratación de maestros de `confirmar-revision` y las sincronizaciones de artículos y proveedores.

- Cupo por proceso Node y por origen WinDev: 2 solicitudes en curso por defecto, configurable con `WINDEV_MAX_CONEXIONES`. El excedente espera en una cola FIFO. Empresas, operadores y documentos que apuntan al mismo WinDev comparten el cupo; orígenes distintos no se bloquean entre sí.
- El timeout de una solicitud empieza a correr cuando obtiene el cupo, no durante la espera en cola.
- Sólo GET y HEAD que reciben el rechazo de saturación se reintentan: 3 veces, con pausas de 150, 400 y 900 ms y una variación aleatoria. Otros errores HTTP no se reintentan. Los POST nunca se reintentan y conservan el protocolo de confirmación de operaciones.
- El cupo es por proceso: con varias instancias Node contra el mismo WinDev, su suma no debe superar 2 (por ejemplo, `WINDEV_MAX_CONEXIONES=1` en cada una). Otros clientes de WinDev consumen la misma capacidad y no son visibles para el cupo.

Quedan fuera del cliente compartido el job inactivo `jobs/cargaArticulos.js` y la ruta temporal de diagnóstico `test.controller.js`.

## Sincronización multiempresa de artículos

El mecanismo vigente es `POST /api/sync/articulos`. Opera sobre una única empresa determinada por la sesión:

```text
sesión
→ autenticarRequest
→ resolverContextoEmpresa
→ resolverPrismaEmpresa
→ req.contextoEmpresa.windevApiUrl
→ WinDev/HFSQL empresarial
→ req.prismaEmpresa
→ compras_articulos_cache empresarial
```

### Fuente de verdad de maestros durante la transición

Mientras un dominio maestro no haya sido migrado formalmente, WinDev/HFSQL es su única fuente de verdad. Esto comprende actualmente artículos, relaciones proveedor-artículo, `PackCompra`, datos fiscales, costos y precios maestros, presentaciones y los restantes atributos maestros administrados por SES/WinDev. PostgreSQL no debe funcionar como un segundo maestro paralelo.

Las tablas sincronizadas desde HFSQL son índices auxiliares, cachés de lectura o proyecciones reconstruibles. Rige esta prueba de responsabilidad: si borrar una caché ocasionara la pérdida de información empresarial que no puede reconstruirse desde la fuente de verdad, esa tabla dejó de actuar como caché y su diseño debe revisarse.

En particular, `compras_articulos_cache` debe evolucionar como índice mínimo de identificación, búsqueda y matching OCR/fuzzy, no como réplica completa de `articulos` ni como autoridad para IVA, costos, precios, impuestos, `PackCompra`, presentaciones u otros datos maestros económicos. Una vez identificado el `hfsql_articulos_id`, toda operación que necesite valores vigentes debe obtenerlos de WinDev/HFSQL. Por lo tanto, agregar, quitar, renombrar o cambiar el tipo de un campo del maestro HFSQL sólo justifica modificar esta caché si ese campo es realmente necesario para su función de índice; no existe una obligación de replicar el esquema completo.

`PackCompra` pertenece conceptualmente a la relación proveedor-artículo mantenida en WinDev/HFSQL. Si Compras/OCR confirma información maestra válida que deba conservarse, la escritura definitiva debe realizarse mediante WinDev sobre HFSQL y cualquier proyección PostgreSQL debe refrescarse después desde esa fuente.

La migración futura de un dominio maestro a PostgreSQL deberá transferir explícitamente la fuente de verdad (`HFSQL maestro → migración → PostgreSQL maestro`). Hasta entonces no se mantendrán dos maestros indefinidamente sincronizados.

```text
texto OCR → candidato SES 7035 en índice PostgreSQL
          → consulta del artículo 7035 en WinDev/HFSQL
          → datos maestros vigentes
```

La carga inicial consulta:

```text
GET /apicompras/articulos/count
GET /apicompras/articulos/inicial/:desde/:hasta
```

Los rangos contienen 2.000 IDs. `count` expresa cantidad de artículos y no `MAX(hfsql_articulos_id)`, por lo que el proceso continúa a través de huecos hasta alcanzar el total informado. La persistencia usa upsert por `hfsql_articulos_id` y una transacción por lote, sin borrado automático de ausentes.

Cuando la caché ya contiene artículos, el incremental consulta:

```text
GET /apicompras/articulos/sync/:AAAAMMDDHHMMSS
```

El cursor se obtiene de `MAX(updated_at_hfsql)`. La fecha de HFSQL es un timestamp naive: se preservan sus componentes de fecha y hora sin aplicar desplazamientos de zona. El estado se registra en `compras_sync_status` con `proceso = articulos`.

La exclusión concurrente se aplica por `postgresDatabase`: solicitudes simultáneas para la misma base comparten la ejecución, mientras bases diferentes pueden sincronizarse independientemente. El endpoint no recorre todas las empresas y el bootstrap no lo ejecuta automáticamente.

`backend/src/jobs/cargaArticulos.js` permanece como antecedente legado monobase. Sirvió como referencia conceptual de endpoints, rangos, mapeo e incremental, pero está inactivo, fuera del startup y no es el mecanismo productivo multiempresa.

La prueba controlada en **SES TEST E2E** cargó 12.339 IDs distintos en `compras_e2e`, con mínimo 1, máximo 13.378 y status completo; `compras_dev` conservó 12.339 registros. Permanecen pendientes la prueba incremental real y la revisión de la política histórica de automatización, periodicidad y mantenimiento de cachés para todas las empresas activas.

## Actualización de la relación proveedor-artículo (contrato WebDev)

Procedimiento implementado y probado directamente en WebDev por el propietario. Node no lo modifica ni amplía su contrato. Los identificadores corresponden a los maestros HFSQL. Cliente Node: `backend/src/services/articulosProveedoresWebDevService.js`; orquestación: `matchingOperativoDocumentoService.js` (ver [Interfaces operativas](../Frontend/Laboratorio2-Interfaces-Operativas.md), 8.1 y 8.2).

```text
POST /apicompras/articulos-proveedores/actualizar
```

El cuerpo contiene un array `items` que admite **exclusivamente un elemento por solicitud**.

```json
{ "items": [ { "articulosID": 12892, "proveedoresID": 83, "actualizarCodigoProveedor": true, "codigoProveedor": "TEST12892", "actualizarPackCompra": true, "packCompra": 12 } ] }
```

- `actualizarCodigoProveedor` y `actualizarPackCompra` determinan qué campos se autorizan a modificar. No se envía `codigoProveedor` cuando no corresponde actualizarlo; el valor `"0"` representa ausencia de código en HFSQL.
- El código admite hasta 50 caracteres. `packCompra` debe ser positivo cuando se solicita su actualización. **Vigencia en el circuito operativo (27/11/2026):** el circuito operativo no pide, valida ni compara `PackCompra`. Una relación **nueva** se crea con `actualizarPackCompra: true` y `packCompra: 1`; en una relación **existente** nunca se envía `actualizarPackCompra` (el cuerpo lleva `actualizarPackCompra: false`) y se conserva su valor, sea cual sea (0, decimal, 1, 12, 24…). La regla de «entero positivo» adoptada el 26/11/2026 quedó reemplazada. El cliente Node conserva su validación de «positivo cuando se solicita la actualización». No cambia la estructura de HFSQL ni las validaciones de los circuitos históricos.
- El procedimiento actualiza la relación existente o crea una nueva si no existe. La repetición secuencial de una solicitud idéntica no genera relaciones duplicadas (probado con datos reales).

| Respuesta (HTTP 200) | Significado |
| --- | --- |
| `{ "ok": true, "procesados": 1, "codigoReasignado": false }` | Aplicada. El éxito exige verificar el estado HTTP **y** `ok: true` con `procesados: 1`. |
| `{ "ok": false, "error": "Pack de compra inválido para el artículo 12892" }` | Error funcional. HTTP 200 no significa que la operación se haya aplicado. |
| `{ "conflictoCodigoProveedor": true, "codigoProveedor", "articuloActualID", "articuloSolicitadoID", "ok": false, "error" }` | El código pertenece a otro artículo SES. No modifica datos. |
| `{ "ok": false, "conflictoCodigoProveedor": true, "duplicadosHistoricos": true, "codigoProveedor", "cantidadConflictos", "error" }` | El código está asignado a varios artículos. Contemplado en el procedimiento, **todavía no probado con datos reales**. |

**Conflicto y reasignación.** Node traslada el conflicto al circuito operativo para que el operador decida expresamente; nunca autoriza automáticamente. Con autorización expresa se repite la solicitud agregando `autorizarReasignacionCodigo: true` y `articuloAnteriorID`, que es el artículo SES informado en `articuloActualID` (no el identificador de la relación). WebDev vuelve a verificar que el titular actual coincida; si cambió, devuelve el conflicto sin modificar datos. Si la reasignación resulta satisfactoria responde `codigoReasignado: true`; la relación anterior **no se elimina**: sólo se le desvincula el código (`"0"`) y conserva PackCompra, costos y fechas. Los duplicados históricos no se resuelven automáticamente ni se intentan transferencias masivas.

**Verificación de la relación.** `GET /apicompras/articulos/por-id/{proveedorId}/{articuloId}` devuelve, entre otros datos, `relacion_existe`, `pack_compra` y el código de proveedor de la relación (`artic_proveed_id`). `relacion_existe` fue incorporado y validado expresamente en este endpoint: no se asume que los demás endpoints de artículos lo informen. Se usa para reconciliación y para verificar resultados inciertos.

**Consulta por código de proveedor.** `GET /apicompras/articulos/por-proveedor/{proveedorId}/{codigo}` (procedimiento WebDev `obtenerArticuloPorCodigoProveedor`, consulta `QRY_ArticuloPorCodigoProveedor`) realiza un INNER JOIN entre `articulos` y `articulos_proveedores` con `proveedoresID = {par_ProveedorId} AND articProveedId = {par_Codigo}`. Normaliza los parámetros con `Val` y `NoSpace` y devuelve un array con **todos** los resultados, con los campos relevantes `articulos_id`, `descripcion`, `artic_proveed_id`, `pack_compra` y `precio_costo_proveedor`.

- Un **array vacío** significa que no existen resultados o que los parámetros son inválidos.
- Ante un error de ejecución o de lectura inicial de HFSQL puede devolver un **objeto con la propiedad `error`**: Node lo trata como lectura fallida (HFSQL no verificable) y **nunca** como ausencia de relaciones.
- El procedimiento **no asigna `relacion_existe`**: Node no usa ese campo para descartar resultados de esta consulta. La existencia individual de una relación se verifica con `por-id`.
- Varios resultados significan varias relaciones posibles: el renglón no se resuelve automáticamente y requiere decisión del operador.

**Garantías y límites verificados.** El procedimiento usa bloqueo de escritura sobre `articulos_proveedores` y una transacción HFSQL. Se probaron con datos reales: actualización de relación existente, creación de relación nueva, repetición secuencial sin duplicación, actualización de PackCompra, conflicto sin autorización, reasignación autorizada, rechazo de una autorización con artículo anterior no coincidente y rollback de una reasignación cuando falla la actualización posterior. La validación real Node–WebDev del 26/11/2026 agregó dos solicitudes idénticas simultáneas y dos artículos compitiendo simultáneamente por un mismo código: no se generaron relaciones duplicadas ni múltiples titulares; en la competencia hubo una aplicación y un conflicto funcional. El endpoint no recibe identificador de operación idempotente: Node no inventa uno. Ante una respuesta incierta (fallo de transporte, HTTP distinto de 200, cuerpo inválido) **reconcilia contra HFSQL** (`por-id`) antes de decidir si corresponde reintentar y nunca reintenta el POST a ciegas.

**Aceptación funcional de una escritura tardía.** Para la persistencia anticipada del matching, el propietario aceptó expresamente el 26/11/2026 que un procedimiento WebDev iniciado puede terminar su escritura en HFSQL después de que Node haya agotado su espera o PostgreSQL haya liberado el advisory lock de la reserva. Se mantienen la reserva obligatoria, el lock existente y la reconciliación de resultados inciertos, sin agregar coordinación distribuida, recuperación ni nuevos bloqueos. La aceptación comprende únicamente el mantenimiento de la relación proveedor-artículo, el código de proveedor y `PackCompra`; no reduce las garantías exigidas al circuito de registración de compras.

### Orquestación Node del matching operativo

El backend definitivo expone el circuito nuevo bajo `/api/matching-operativo`, con autenticación, contexto y Prisma empresariales y reserva obligatoria aun cuando la exigencia global de reserva esté desactivada:

```text
GET  /api/matching-operativo/documentos/:id/renglones/:numeroLinea/reconciliacion
POST /api/matching-operativo/documentos/:id/renglones/:numeroLinea/confirmacion
POST /api/matching-operativo/documentos/:id/procesar
```

La reconciliación es de sólo lectura. Contrasta el aprendizaje PostgreSQL con `por-proveedor` y `por-id`; HFSQL prevalece ante contradicción y un renglón sólo queda resuelto cuando la relación existe, es coherente y el código es único (el `PackCompra` no interviene desde el 27/11/2026; ver [Interfaces operativas](../Frontend/Laboratorio2-Interfaces-Operativas.md), 8.8). La confirmación ejecuta únicamente lo que falta y conserva este orden:

```text
HFSQL mediante WebDev
        ↓
aprendizaje PostgreSQL
        ↓
matching confirmado por factura y renglón
```

No existe una transacción distribuida. Un fallo posterior conserva las etapas ya aplicadas, deja el renglón pendiente y el reintento idempotente completa únicamente lo faltante. Un resultado WebDev incierto se reconcilia primero contra HFSQL; no se reenvía el POST a ciegas. Un conflicto requiere decisión expresa del operador y los duplicados históricos no se corrigen automáticamente.

Los cierres de auditoría quedan incorporados al contrato:

- **B2:** antes de aceptar como vigente un código que ya coincide en la relación, Node verifica su unicidad mediante `por-proveedor`; un duplicado histórico o una lectura no verificable deja el renglón pendiente sin escribir.
- **B3:** la consulta por código y la ficha individual deben ser coherentes; si `por-id` ya no conserva el código encontrado, no se declara `RESUELTO`.
- **B1:** la ruta nueva exige reserva y conserva el advisory lock durante la actualización externa. El riesgo residual de una escritura HFSQL tardía quedó cerrado por aceptación funcional expresa, sin agregar coordinación distribuida.

**Procesamiento (27/11/2026).** `POST …/procesar` aplica el gate `verificarMatchingCompleto` (sólo lectura contra HFSQL: confirmación vigente, relación existente, código coherente y único; no compara `PackCompra`) y, únicamente si es completo, ejecuta la consulta económica existente de Laboratorio 2 con la familia `FISCAL_AUTONOMA_SIN_PACK_1` (`PROMPT_8.8_SIN_PACK`), fijada por el servidor. Con vinculaciones pendientes responde `409 MATCHING_INCOMPLETO` con la lista de pendientes y no consulta a la IA. La confirmación sólo admite `articuloId` y `reasignacion`; un cuerpo con `packCompra` se rechaza (`MATCHING_SOLICITUD_INVALIDA`). Una relación nueva se crea con `PackCompra` 1; una existente conserva el suyo.

Validación automatizada: `backend/tests/matchingOperativoDocumento.test.mjs`, 49/49 pruebas aprobadas el 26/11/2026 (60 pruebas tras la simplificación sin PackCompra del 27/11/2026). Cubre contratos, orden de etapas, idempotencia, fallos parciales, reconciliación, conflicto y reasignación, PackCompra (entero positivo hasta el 26/11; relación nueva con 1 y existente conservada desde el 27/11), reserva, B1/B2/B3, concurrencia dentro del proceso, multiempresa y preservación de los circuitos históricos.

Validación real Node–WebDev en **SES TEST E2E**, proveedor 83, relaciones 10469/10470: actualización, repetición idéntica, conflicto sin efectos parciales, reasignación autorizada y ambos escenarios simultáneos fueron satisfactorios. Después de la prueba se restauraron `12892 → TEST12892 / PackCompra 12` y `12885 → "0" / PackCompra 24`; costos y fechas permanecieron intactos. Esta validación no involucró PostgreSQL, OCR, Terra, stock ni registración de compras.

**Validación real del 27/11/2026 (SES TEST E2E).** Tres pruebas autorizadas con el proveedor 83 y los artículos 12892 y 12885: creación con `PackCompra` 1; actualización sólo del código con `actualizarPackCompra: false`, que conservó el `PackCompra` 12; y reasignación autorizada, que conservó los de ambos artículos. Todas respondieron `ok: true` con `procesados: 1`, sin duplicados ni múltiples titulares. Las dos relaciones de prueba **no se restauraron**: permanecen en HFSQL (12892–83 con código `TESTPK-B2` y `PackCompra` 1; 12885–83 con código `"0"` y `PackCompra` 12) y su eliminación manual queda pendiente. Después, la prueba E2E de Preparación con Lincoln 0004-00254179 creó nueve relaciones reales (proveedor 149) con `PackCompra` 1 y conservó las preexistentes (artículo 526 = 0 y 7035 = 24), sin diferencias en costos, utilidades, familias de precios ni impuestos informados por la ficha. Detalle en [Interfaces operativas](../Frontend/Laboratorio2-Interfaces-Operativas.md), sección 12.

## Incorporación de código de barras faltante (contrato WebDev)

Estado: endpoint **implementado y probado en WebDev por el propietario**; **integración Node y pantalla implementadas el 29/11/2026** y validadas ese día con una incorporación E2E real. Cliente Node: `backend/src/services/articulosWebDevService.js`. Alcance funcional: [Recepción móvil y mantenimiento de artículos](../Frontend/Recepcion-Movil-y-Mantenimiento-de-Articulos.md), sección 3.

```text
POST /apicompras/articulos/incorporar-codigo-barras
Procedimiento WLanguage: articulo_incorporarCodigoBarras()
```

```json
{ "articulosID": 8286, "codigoBarras": "9990000000001" }
```

El endpoint responde **HTTP 200 tanto en el éxito como en los rechazos funcionales**: se interpreta el campo `ok`.

```json
{ "ok": true, "articulosID": 8286, "codigoBarras": "9990000000001" }
```

Duplicidad (`articuloActualID` y `descripcionArticuloActual` identifican al propietario; ejemplo informado por el propietario del proyecto):

```json
{ "ok": false, "conflictoCodigoBarras": true, "articuloActualID": 8286, "descripcionArticuloActual": "ACEITE PUMA 10W30 (20) TRACTOR TRANSMISS (4202098)", "error": "Código de barras asignado a otro artículo" }
```

**Maestro HFSQL.** Archivo `articulos`, campo `codBarras`: texto de **15 caracteres**, clave **con duplicados**. La ausencia de código es el campo vacío. El procedimiento actualiza `codBarras` y `FechaActualizacion`.

**Reglas.** No sobrescribe un código existente. Repetir la solicitud con el mismo artículo y código devuelve éxito. No requiere proveedor ni identificador de operación.

**Probado en real por el propietario:** incorporación, rechazo de sobrescritura, rechazo por duplicidad identificando al propietario, repetición, persistencia verificada en WDMap y limpieza del código ficticio.

**Límites conocidos.** No se probaron concurrencia simultánea ni todas las entradas inválidas. El procedimiento **no garantiza unicidad ante escrituras concurrentes**.

Rechazo por sobrescritura de un código existente (probado por el propietario):

```json
{ "ok": false, "error": "El artículo ya tiene código de barras" }
```

Código vacío o de más de 15 caracteres (definido en WLanguage, **todavía no probado**):

```json
{ "ok": false, "error": "Código de barras inválido" }
```

**Orquestación Node.** `POST /api/matching-operativo/documentos/:id/codigo-barras` (reserva obligatoria) recibe `{ articuloId, codigoBarras }` y responde `{ ok: true, resultado: { estado, articuloId, codigoBarras, error?, propietario? } }` con `estado` `INCORPORADO`, `CONFLICTO`, `RECHAZADO` o `INCIERTO`. Una solicitud inválida responde `400 CODIGO_BARRAS_SOLICITUD_INVALIDA` y un artículo sin asociación guardada y vigente en la factura reservada responde `422 ARTICULO_NO_ASOCIADO_A_FACTURA`, en ambos casos sin llamar a WebDev. El éxito exige `ok: true` con el mismo artículo y código; el POST no se reintenta automáticamente.

**Lectura del dato.** La ficha `GET /apicompras/articulos/por-id/{proveedorId}/{articuloId}` informa `cod_barras` (cadena vacía cuando no tiene). La caché `compras_articulos_cache.cod_barras` es sólo una proyección que se refresca con la sincronización incremental de artículos; que una incorporación llegue a la caché por esa vía **no está verificado**.

**Validación real Node–WebDev (29/11/2026, SES TEST E2E).** El propietario incorporó desde Preparación el código `7791813403036` al artículo 13379: la ficha `por-id` lo devuelve y la consulta incremental informa `fecha_actualizacion` `2026-11-29T18:56:05.328`. Detalle y alcance de la evidencia: [Recepción móvil y mantenimiento de artículos](../Frontend/Recepcion-Movil-y-Mantenimiento-de-Articulos.md), 3.6.

## Clasificación de artículos combustibles

Todos los endpoints de consulta de artículos devuelven los siguientes campos:

- `rubro_id`
- `sub_rubro_id`
- `es_combustible`

Los endpoints construyen su respuesta mediante la estructura común `stArticulo`, que mantiene un contrato JSON unificado para las distintas modalidades de consulta.

Ejemplo:

```json
{
  "rubro_id": 2,
  "sub_rubro_id": 39,
  "es_combustible": false
}
```

`es_combustible` es la fuente oficial para determinar el tratamiento tributario del artículo.

Frontend y backend deben utilizar este campo para decidir el comportamiento de ICL, IDC e Impuesto Interno.

No debe inferirse la clasificación a partir de los importes de ICL o IDC.

Para artículos combustibles, ICL e IDC conforman el Impuesto Interno y se conservan como su apertura informativa. Para artículos no combustibles, ICL e IDC permanecen en cero y el Impuesto Interno se informa directamente. En un comprobante mixto, el pie fiscal puede contener `II = ICL + IDC + componente no combustible`; la apertura no altera los impuestos unitarios enviados por artículo. El total del comprobante incorpora únicamente el Impuesto Interno y no vuelve a adicionar ICL ni IDC.

---

# 6. Protocolo de idempotencia

Las operaciones críticas generan un **operacionID** (UUID).

Ese identificador acompaña toda la operación desde Node hasta WinDev.

WinDev registra el estado en **apiOperacionesProcesadas**.

Estados implementados:

- RECIBIDA
- PROCESANDO
- APLICADA
- ERROR

---

# 7. Confirmación de operaciones

El flujo normal del protocolo, ilustrado aquí con la actualización histórica
de stock, es:

```text
POST actualizar-stock
        │
        ▼
¿Respuesta confiable?

   Sí ─────────► finalizar

   No
    │
    ▼
GET /operaciones/{operacionID}
    │
    ▼
APLICADA / ERROR / PROCESANDO / NO_ENCONTRADA
```

Node nunca supone éxito únicamente porque el POST fue enviado.

---

# 8. Transacciones

## PostgreSQL

Las operaciones documentales utilizan transacciones Prisma
(`$transaction`).

## WinDev

Las operaciones sobre HFSQL utilizan:

- HTransactionStart()
- HTransactionEnd()
- HTransactionCancel()

Cada actualización de stock constituye una única unidad atómica.

---

# 9. Compensación en el antecedente de Remitos

No existen transacciones distribuidas entre PostgreSQL y HFSQL.

En el flujo histórico de Remitos, cuando Node no puede confirmar la actualización de stock:

1.  consulta el estado mediante GET;
2.  si WinDev informa ERROR o no puede confirmarse la operación, ejecuta
    una compensación local propia de ese flujo;
3.  el remito se elimina y la operación finaliza con error.

---

# 10. Errores funcionales

WinDev es responsable de las validaciones de negocio.

Ejemplo:

```text
No existe el artículo 999999999 informado en la posición 1
```

Node preserva este mensaje y lo devuelve al frontend junto con el
`operacionID`.

---

# 11. Casos históricos validados

- Operación exitosa.
- API WinDev no configurada.
- Error de conexión.
- Timeout.
- Artículo inexistente.
- Idempotencia por reintento.
- Rollback transaccional en WinDev.
- Compensación en PostgreSQL para Remitos.

---

# 12. Evolución del protocolo

La primera implementación del protocolo de idempotencia se aplicó al
flujo de Remitos. Facturas, Notas de Crédito y Notas de Débito se
registran actualmente mediante el flujo unificado de comprobantes de
compra descrito más adelante. Este flujo posee su propia regla
transaccional y una reconciliación operativa de pendientes; no debe
considerarse equivalente al flujo histórico de Remitos.

La eventual aplicación del mismo mecanismo de reconciliación a otros
procesos críticos queda fuera del alcance actual.

# 13. Flujo específico de Remitos

## Objetivo

Registrar un Remito de Compra manteniendo consistencia entre PostgreSQL y WinDev.

## Flujo

React

↓

POST /api/remitos/registrar

↓

Persistencia PostgreSQL

↓

compras_remitos

↓

compras_remitos_detalle

↓

Generación de operacionID

↓

POST /stock/actualizar

↓

WinDev

↓

StockMov

↓

StockMov_Detalle

↓

apiOperacionesProcesadas

↓

Confirmación

↓

Respuesta al Frontend

---

## Validaciones

Antes de invocar WinDev:

- duplicado de remito
- artículos válidos
- cantidades válidas
- depósito
- sucursal

Si alguna falla, no se realiza ninguna llamada a WinDev.

---

## Idempotencia

Cada actualización de stock genera un UUID único.

La operación queda registrada tanto en PostgreSQL como en WinDev.

En caso de pérdida de respuesta HTTP puede consultarse posteriormente el estado mediante el endpoint de recuperación.

---

## Estado

Implementado y validado funcionalmente.

---

# 14. Consistencia transaccional entre PostgreSQL y WinDev

## Objetivo

El objetivo de la integración es garantizar que el estado del comprobante en PostgreSQL y el estado de la operación en WinDev permanezcan siempre consistentes.

Durante el diseño de la integración se identificaron tres escenarios claramente diferenciados:

1. La operación fue aplicada correctamente.
2. La operación fue rechazada por WinDev.
3. No fue posible conocer el resultado de la operación.

Cada escenario requiere un tratamiento diferente.

## Filosofía de diseño

La idempotencia **no fue incorporada para resolver errores funcionales**.

Su único objetivo es resolver la incertidumbre producida por una pérdida de comunicación entre Node y WinDev.

Cuando WinDev responde, el resultado siempre debe considerarse definitivo.

- **APLICADA** → la operación es válida.
- **ERROR** → la operación es inválida.
- **Sin respuesta** → estado incierto.

## Escenario 1 – Operación aplicada

```text
BEGIN TRANSACTION
        │
Persistir comprobante
        │
Invocar WinDev
        │
WinDev → APLICADA
        │
Actualizar operación
        │
COMMIT
```

Resultado:

- comprobante persistido;
- stock actualizado (si corresponde);
- costos actualizados;
- operación finalizada correctamente.

## Escenario 2 – Error funcional

```text
BEGIN TRANSACTION
        │
Persistir comprobante
        │
Invocar WinDev
        │
WinDev → ERROR
        │
ROLLBACK
```

Resultado:

- el comprobante no queda almacenado;
- el operador corrige el problema y vuelve a intentar.

En este escenario **no interviene la idempotencia**.

## Escenario 3 – Resultado incierto

```text
BEGIN TRANSACTION
        │
Persistir comprobante
        │
Invocar WinDev
        │
Sin respuesta
        │
COMMIT
```

El comprobante queda persistido junto con su `operacionID` y marcado como pendiente de reconciliación.

Cuando el operador intenta iniciar un nuevo comprobante, Node consulta el estado
mediante el endpoint de reconciliación.

- Si WinDev informa **APLICADA**, el comprobante se confirma.
- Si WinDev informa **ERROR**, el comprobante se elimina.
- Si WinDev informa **NO_ENCONTRADA** al agotar los intentos, el comprobante se elimina.
- Si continúa sin conocerse el resultado, permanece pendiente hasta una nueva verificación.

## Regla arquitectónica

| Respuesta de WinDev | Acción en PostgreSQL |
|---------------------|----------------------|
| APLICADA | COMMIT |
| ERROR | ROLLBACK |
| Sin respuesta | COMMIT + Pendiente de reconciliación |

Esta decisión arquitectónica evita comprobantes huérfanos y reserva la idempotencia exclusivamente para los casos donde realmente existe incertidumbre sobre el resultado de la operación.

---

# 15. Comprobantes de compra

## Integración idempotente de comprobantes de compra

### Objetivo

Facturas, Notas de Crédito y Notas de Débito utilizan una única operación
WinDev para actualizar:

- los precios de costo seleccionados por artículo;
- el stock, cuando el comprobante así lo requiere.

El endpoint vigente es:

```text
POST /apicompras/comprobantes/actualizar-articulos-stock
```

Node genera un único `operacionID` UUID. El mismo identificador se persiste
en PostgreSQL, se envía en el POST y se reutiliza en todas las consultas de
confirmación a WinDev.

### Condición para integrar

Existe integración con WinDev solamente cuando se cumplen ambas condiciones:

1. hay artículos reales; los conceptos manuales, identificados con
   `hfsql_articulos_id = -99`, quedan excluidos;
2. `actualizar_stock` es verdadero, al menos un artículo tiene
   `actualizar_costo = true` o existe una actualización explícita del código (o del `PackCompra`)
   proveedor-artículo.

Cuando no se requiere integración, `operacion_id` queda en `NULL`,
`estado_integracion` se guarda como `NO_REQUIERE` y el comprobante se confirma
sin invocar WinDev.

### Contrato funcional y payload

`actualizarStock` es una decisión global del comprobante. `actualizarCosto`
es una decisión individual de cada artículo. El payload conserva todos los
artículos reales y cada uno informa expresamente si debe actualizar su costo.

Los campos principales enviados por el controlador son:

| Nivel | Campos relevantes |
|---|---|
| Operación | `operacionID`, `tipoOperacion`, `tipoEntidad`, `entidadID` |
| Comprobante | `comprobanteTipoId`, `depositoId`, `factor`, `puntoVenta`, `nroComprobante`, `actualizarStock` |
| Auditoría | `usuarioId`, `usuarioNombre`, `observaciones` |
| Artículo | `articulosID`, `descripcion`, `cantidad`, `precioCosto`, `actualizarCosto`, `codigoProveedor`, `actualizarCodigoProveedor`, `actualizarPackCompra`, `packCompra`, `proveedoresID` |
| Impuestos | `impTransfComb`, `impDioxidoCarbono`, `impInternoMonto`, `ivaTiposID` |

**Identidad del operador** (referencia: [documento 12](12-Identidad-y-Vinculacion-de-Usuarios.md), 12.15). `usuarioId` es el número del usuario WinDev vinculado a la sesión y `usuarioNombre` su «Apellido, Nombre» (hasta 50 caracteres, longitud de `StockMov.usuario_apellido_Nombre`); sin vínculo no se registra. Rige igual para remitos. Implementado y verificado el 08/12/2026 con WinDev simulado y con un remito y una factura reales. Antes se enviaban `1` y el login (hasta `6cd7885`, «Operador»).

Si no se actualiza stock, `depositoId` se envía como `0`. No existen dos POST
separados y el flujo no encadena los endpoints antiguos de costo y stock.

### Persistencia en PostgreSQL

`compras_comprobantes` contiene:

- `operacion_id UUID NULL UNIQUE`, incorporado por la migración 028;
- `estado_integracion VARCHAR(20) NOT NULL DEFAULT 'NO_REQUIERE'`, incorporado
  por la migración 029.

Los estados persistibles son:

| Estado | Significado |
|---|---|
| `NO_REQUIERE` | El comprobante no necesitó integración WinDev. |
| `PENDIENTE` | Node no pudo obtener un resultado confiable. |
| `APLICADA` | WinDev confirmó la aplicación. |

`ERROR` no se persiste: durante el alta provoca rollback completo.

### Alta transaccional

`registrarComprobante()` ejecuta una transacción interactiva Prisma con un
timeout acotado de 40 segundos. Dentro de la misma unidad se realizan:

- cabecera;
- detalle;
- detalle de IVA;
- tributos;
- asociaciones con remitos;
- persistencia de `operacion_id` y estado inicial;
- llamada a WinDev y consultas limitadas de confirmación;
- decisión final de commit o rollback.

| Resultado | PostgreSQL | Estado persistido | HTTP |
|---|---|---|---:|
| Sin integración | COMMIT | `NO_REQUIERE` | 201 |
| `APLICADA` | COMMIT | `APLICADA` | 201 |
| `ERROR` definitivo | ROLLBACK completo | Ninguno | 502 |
| `INCIERTA` | COMMIT | `PENDIENTE` | 202 |

Ante `ERROR`, el controlador lanza una excepción controlada dentro de la
transacción. Prisma revierte cabecera y dependencias; no existe una eliminación
compensatoria manual posterior al POST. Ante `INCIERTA`, la transacción confirma
el comprobante, conserva el mismo `operacion_id` y no repite el POST.

La transacción interactiva PostgreSQL permanece abierta mientras se realiza el
POST a WinDev y, si hace falta, sus consultas acotadas de confirmación. Es una
decisión operativa vigente con timeout limitado, no atomicidad distribuida, y
debe considerarse si el protocolo se rediseña en el futuro.

Las respuestas exitosas exponen el comprobante en `comprobante`, no en el
contrato histórico `data.data`.

### Cierre proveniente de Documento de Compras

Cuando el alta incluye `documento_id`, la misma transacción PostgreSQL valida
que el documento siga `PENDIENTE`, corresponda al proveedor y tenga revisión
confirmada. Luego de crear el comprobante, lo vincula y marca el documento
`PROCESADO`. La actualización condicional evita el doble cierre concurrente;
un conflicto devuelve `409` con `DOCUMENTO_CIERRE_CONFLICTO`, distinto del
duplicado fiscal. Además de este cierre condicionado, la reserva exclusiva por documento se implementó el 26/11/2026 y hoy la usan el circuito operativo y las pantallas históricas; `SES_RESERVA_DOCUMENTO_EXIGIDA=true` está activada desde el 01/12/2026 sólo en el entorno local de desarrollo y la migración está aplicada en `compras_dev` y `compras_e2e` (*histórico:* hasta el 27/11/2026 sólo en `compras_e2e` y con la exigencia desactivada). La registración de un documento reservado toma el mismo advisory lock y libera la reserva en su transacción; las altas sin reserva no cambian.

La semántica HTTP no cambia por el origen documental: `201` corresponde a
`NO_REQUIERE` o `APLICADA`; `202` conserva comprobante y documento procesado
cuando WinDev queda `PENDIENTE`. No existe una transacción distribuida entre
PostgreSQL y HFSQL: la consistencia externa depende de `operacionID`, de la
idempotencia WinDev y del mecanismo de reconciliación.

### Cliente WinDev

`windevClient.js` implementa el protocolo siguiente:

- POST con timeout de 8 segundos;
- lectura segura del cuerpo y validación JSON;
- aceptación de `APLICADA` o `ERROR` definitivos cuando la respuesta es
  confiable;
- ante respuesta perdida, timeout o resultado no concluyente, consulta
  `GET /apicompras/operaciones/{operacionID}`;
- GET con timeout de 4 segundos;
- hasta cinco consultas, con 500 ms entre intentos;
- reutilización estricta del mismo `operacionID`;
- resultados normalizados como `APLICADA`, `ERROR` o `INCIERTA` para el alta.

Después de una respuesta perdida o un timeout, el cliente nunca repite el POST.
La idempotencia se utiliza para consultar el resultado, no para ocultar errores
funcionales.

### Fecha de actualización de stock

Durante el alta, `fecha_actualizacion_stock` se completa únicamente cuando
`actualizarStock` es verdadero y WinDev confirma `APLICADA`.

Durante la reconciliación, el cliente devuelve la confirmación con esta forma:

```text
{ estado: "APLICADA", resultado: <respuesta WinDev> }
```

El controlador considera que hubo movimiento de stock si
`stockMovId > 0` o `itemsStockProcesados > 0` dentro de `resultado`. Sólo en ese
caso asigna la fecha actual. Si la operación aplicada actualizó únicamente
costos, ambos indicadores son cero y `fecha_actualizacion_stock` permanece
`NULL`.

### Reconciliación de pendientes

La reconciliación se ejecuta exclusivamente cuando el operador pulsa
`+ Nuevo comprobante` y vuelve a ejecutarse si pulsa `Volver a verificar`.
No se inicia en cada render ni existe polling automático.

El endpoint Node es:

```text
GET /api/comprobantes/reconciliar-pendientes
```

Busca comprobantes que cumplan:

```text
estado_integracion = 'PENDIENTE'
operacion_id IS NOT NULL
```

Para cada registro consulta exclusivamente
`GET /apicompras/operaciones/{operacionID}`. No reenvía el POST, no genera otro
UUID y no utiliza jobs, cron, colas ni procesos en segundo plano.

| Resultado de la consulta | Acción |
|---|---|
| `APLICADA` | Conserva el comprobante, marca `APLICADA`, completa la fecha de stock si los indicadores lo demuestran y permite continuar. |
| `ERROR` | Elimina comprobante y dependencias dentro de una transacción, libera el documento vinculado y permite continuar. |
| `NO_ENCONTRADA` | Después de agotar las consultas limitadas, trata la operación como no aplicada, elimina transaccionalmente, libera el documento vinculado y permite continuar. |
| `RECIBIDA` o `PROCESANDO` sin resolución | Conserva `PENDIENTE` y bloquea el ingreso. |
| Timeout, conexión fallida, HTTP inválido, cuerpo vacío, JSON inválido o respuesta inesperada | Conserva `PENDIENTE`, bloquea e informa al operador. |

La consulta específica de reconciliación distingue `NO_ENCONTRADA` de la
incertidumbre de infraestructura sin alterar el comportamiento del alta.

### Eliminación transaccional durante la reconciliación

La eliminación sólo ocurre ante `ERROR` o `NO_ENCONTRADA` confirmados:

1. si existe un `compras_documentos` vinculado, vuelve a `PENDIENTE` y limpia
   comprobante, procesamiento y usuario de procesamiento;
2. se elimina la cabecera de `compras_comprobantes` todavía marcada como
   `PENDIENTE`;
3. PostgreSQL elimina por `ON DELETE CASCADE` las filas de
   `compras_comprobantes_detalle`, `compras_comprobantes_iva_detalle`,
   `compras_comprobantes_tributos_detalle` y `compras_remitos_asociados`.

Desde el retiro de `compras_cc_movimientos` la reconciliación opera sobre los comprobantes y documentos sin limpiar movimientos derivados. [Validación del retiro](14-Tesoreria-y-Orden-de-Pago.md#16-retiro-de-compras_cc_movimientos).

Todas estas acciones forman una única transacción Prisma. No se elimina nada
ante una respuesta incierta.

### Bloqueo operativo

`PENDIENTE` significa exclusivamente que Node no pudo obtener una respuesta
confiable de WinDev; no representa un rechazo funcional conocido. Mientras
persista un pendiente, no se permite iniciar otro comprobante. El operador no
puede ignorarlo y no dispone de acciones para reenviar, forzar o continuar de
todos modos.

La respuesta del endpoint contiene ID local, proveedor, tipo, punto de venta y
número, fecha, total y `operacionID`. La presentación vigente del diálogo tiene
el título `Operación pendiente` y muestra ID local, proveedor, tipo, punto de
venta y número, total y el UUID completo. Ofrece solamente:

- `Cerrar`;
- `Volver a verificar`.

Su propósito es explicar el bloqueo y solicitar que el operador se comunique
con el responsable del sistema cuando la infraestructura no responde de forma
confiable.

### Efectos administrativos de los comprobantes pendientes de confirmación

**ACORDADO (23/12/2026, decisión del propietario durante el diseño de la consulta
de comprobantes). Aplicado en el listado de comprobantes, cerrado funcionalmente el
24/12/2026. Pendiente en los demás módulos administrativos.**

Un comprobante cuya actualización en Gestión Ventas todavía no puede confirmarse
se conserva provisionalmente según el protocolo de idempotencia vigente. Hasta
resolver la incertidumbre, debe quedar excluido de los procesos administrativos
definitivos, incluidos:

- los movimientos y saldos de Cuenta Corriente de Proveedores;
- la selección de comprobantes para Órdenes de Pago y las operaciones de Tesorería;
- el Libro IVA Compras y las liquidaciones impositivas de SES;
- las consultas, informes y anexos administrativos que utilicen comprobantes definitivos.

Actualmente, ante un resultado incierto, el alta confirma en PostgreSQL la
cabecera, los detalles, el IVA y los tributos. Por lo tanto, la mera existencia de esas filas o el valor de
`estado = 'CONFIRMADO'` en la cabecera resulta insuficiente para determinar su
validez administrativa definitiva. El diseño de cada módulo deberá considerar
también `estado_integracion`. La Cuenta Corriente ya lo hace: se calcula desde
las operaciones y excluye las pendientes ([documento 14](14-Tesoreria-y-Orden-de-Pago.md#15-primer-microobjetivo-cuenta-corriente-calculada)).

Una vez confirmada la aplicación (`APLICADA`), el comprobante queda disponible
para los procesos administrativos que correspondan. Los comprobantes registrados
sin necesidad de actualización en Gestión Ventas (`NO_REQUIERE`) también son
definitivos. Ante un fallo confirmado se aplica la reversión o eliminación
transaccional ya definida, según el momento de la confirmación.

Esta regla funcional deberá respetarse desde la consulta de comprobantes y en
los módulos posteriores del alcance mínimo comercial. Se mantiene el protocolo
de registración, idempotencia, bloqueo y reconciliación vigente. La decisión no
autoriza por sí sola modificaciones de código, modelos o datos existentes.

### Justificación

El bloqueo prioriza la consistencia entre Compras y Gestión Ventas sobre la
continuidad operativa. Si WinDev no está disponible, una nueva integración
tampoco puede completarse correctamente. La intervención humana aparece sólo
cuando las consultas limitadas no pueden resolver automáticamente un problema
de infraestructura.

### Pruebas ejecutadas

#### Automatizadas

`backend/tests/windevClient.test.mjs` ejecuta actualmente 15 escenarios:

- siete escenarios del alta: aplicación directa, compatibilidad de respuesta,
  confirmación por GET, error definitivo, incertidumbre, recuperación posterior
  a respuesta inválida y error confirmado por GET;
- ocho escenarios GET de reconciliación: cuatro combinaciones de `APLICADA`
  con y sin indicadores de stock, `ERROR`, `NO_ENCONTRADA`, `PROCESANDO` sin
  resolución y timeout.

Las pruebas verifican además que la reconciliación utiliza exclusivamente GET.

#### Manuales validadas

En el entorno integrado se validaron:

- Factura A simple;
- Factura A con múltiples artículos;
- artículos repetidos;
- artículos combustibles;
- artículos no combustibles;
- comprobantes mixtos;
- actualización de stock;
- actualización de precio de costo;
- persistencia en PostgreSQL;
- persistencia en WinDev;
- registro en `apiOperacionesProcesadas`;
- idempotencia;
- alta sin integración;
- actualización sólo de costo;
- actualización sólo de stock;
- actualización conjunta de costo y stock;
- `ERROR` con rollback de PostgreSQL;
- `APLICADA` con persistencia correcta;
- generación de `PENDIENTE` con IIS detenido y bloqueo de una nueva alta;
- restauración de IIS y acción `Volver a verificar`;
- resolución `NO_ENCONTRADA`, eliminación del comprobante y sus dependencias;
- apertura posterior de `Nuevo comprobante`;
- consulta SQL con cero registros para la cabecera eliminada y sus tablas
  dependientes.

La API WinDev del entorno de prueba y despliegue está publicada en IIS mediante
HTTP.sys, `DefaultAppPool` y el proceso `w3wp.exe`.

### Flujo resumido

Alta:

```text
Validar
  -> abrir transacción PostgreSQL
  -> persistir
  -> POST WinDev
     -> APLICADA: COMMIT
     -> ERROR: ROLLBACK
     -> INCIERTA: COMMIT PENDIENTE
```

Reconciliación:

```text
Nuevo comprobante
  -> buscar PENDIENTES
  -> GET WinDev
     -> APLICADA: actualizar
     -> ERROR / NO_ENCONTRADA: eliminar
     -> sin respuesta confiable: conservar y bloquear
```

### Límites actuales

Quedan fuera del alcance implementado:

- reconciliación de Remitos bajo este mismo mecanismo;
- panel administrativo de operaciones;
- reenvíos manuales;
- jobs, colas o procesos de reconciliación en segundo plano.

Estos límites describen capacidades no implementadas y no implican por sí solos
un compromiso de roadmap inmediato.

La disponibilidad de servicios no forma parte de estos límites: `GET /api/status` y `GET /api/status/windev` se encuentran implementados y documentados en `07-Disponibilidad-de-Servicios.md`.

---

# 16. Infraestructura independiente de gestionCompras_API

## Regla arquitectónica

`gestionCompras_API` es una aplicación independiente y administra su propia configuración de infraestructura. `gestionVentas` puede ejecutarse en PCs individuales, mientras la API puede ejecutarse en un servidor; por esa razón ambas aplicaciones deben resolver de manera independiente la localización de HFSQL.

La infraestructura vigente de la API incluye:

- `STConfigGestionComprasAPI`;
- `leerConfiguracionGestionComprasAPI()`;
- `escribirLog()`;
- `InicializarConexionSistema()`;
- conexión principal `ConexionBD_GestionVtas`;
- archivo de configuración propio;
- archivo de log propio.

Las ubicaciones operativas comprobadas son:

```text
C:\SES\gestionCompras_API\configGestionComprasAPI.ini
C:\SES\gestionCompras_API\gestionCompras_API.log
```

La documentación no reproduce passwords ni valores sensibles.

## Arquitectura retirada

El paquete activo ya no depende de:

- `HFConexion`;
- `COL_ProcedimientosHFConexion`;
- `cConexionSistema`;
- `gConexion`;
- `iniciarGroupWare`.

Existen residuos de IDE o caché en `.env` y `.cpl`. No constituyen dependencias de ejecución, no deben borrarse manualmente y podrán regenerarse posteriormente mediante los mecanismos normales de WinDev.

## GroupWare bajo demanda

El intento anterior de inicializar GroupWare como infraestructura persistente durante el arranque general fue retirado. La inicialización general de `gestionCompras_API` abre únicamente la conexión HFSQL principal.

Cuando un endpoint necesita GroupWare, utiliza el siguiente ciclo local:

```text
request
   ↓
conexión local a CSGroupWare
   ↓
HDeclareExternal
   ↓
consulta SQL embebida
   ↓
respuesta
   ↓
liberación/cierre de recursos
```

`CSGroupWare` no queda como conexión persistente de la inicialización general.

## Endpoints de identidad

La API expone:

```text
GET  /apicompras/usuarios
POST /apicompras/usuarios/{userID}/vincular
```

El GET declara dinámicamente `GPU_User`, `GPU_User_Group`, `GPU_Group` y `GPU_WebUser`, y devuelve los usuarios GroupWare con su vínculo externo opcional. El POST persiste la relación conceptual `GPU_User.UserID → GPU_WebUser.IDExternal → ID de usuario SES`, con idempotencia y unicidad 1:1.

El contrato completo, los estados funcionales y las pruebas manuales mediante WDTestREST se encuentran en `03-API-REST.md`.

SES tiene sus propios usuarios, autenticación y sesiones en `SES_GLOBAL`, y Node todavía no consume estos endpoints. La vinculación tiene **diseño aprobado (07/12/2026) y no está implementada**: [documento 12](12-Identidad-y-Vinculacion-de-Usuarios.md). Infraestructura Documental ya está implementada y no depende de esta vinculación.

---

# 17. Alta Inteligente de Artículos — integración futura

Estado: **PREVISTA / NO INICIADA**. Esta sección define una frontera arquitectónica futura; no documenta endpoints ni contratos implementados.

WinDev/HFSQL continúa siendo la fuente maestra de Artículos. Aunque la captura y revisión comiencen en React, el alta física prevista debe atravesar Node y `gestionCompras_API`:

```text
React / móvil
→ sesión de 1..N fotografías
→ propuesta IA
→ revisión humana y DTO confirmado
→ Node
→ gestionCompras_API
→ WinDev/HFSQL
```

React no debe acoplarse al mecanismo físico de WinDev: interactuará con una operación de negocio expuesta por Node. Node será la frontera/orquestador, de modo que una eventual migración futura del maestro a Node/PostgreSQL no obligue a rediseñar el flujo visual.

La salida enriquecida del análisis IA no será el contrato de integración con WinDev. El DTO de alta contendrá sólo datos confirmados y deberá respetar los campos, validaciones y reglas del ABM actual de Artículos, que será relevado antes de diseñar el contrato definitivo. La revisión humana será obligatoria; no se prevé alta automática desde fotografías.

Para consultas de artículos existentes, la lectura EAN/UPC desde el dispositivo puede evitar IA y consultar directamente a través de Node/WinDev. Esto corresponde a Consulta/Auditoría en Góndola, no a Alta Inteligente ni al OCR de facturas.

# 18. Tratamiento de errores de integración, log persistente e incidente de WebDev (01/12/2026)

## Resultado mostrado al operador

Sin cambios en WebDev, la reconciliación ni la idempotencia: éxito sólo con integración `APLICADA` o `NO_REQUIERE`; `PENDIENTE` con un diálogo de aceptación obligatoria; error confirmado con causa y referencia; resultado incierto con el pedido de verificar antes de reintentar. El operador no ve explicaciones sobre reconciliación.

## Log persistente por empresa

- Código: `backend/src/services/integracionWinDevLog.js` y `backend/src/config/integracionLogConfig.js`; lo invoca `comprobantes.controller.js` (registración y reconciliación). Nunca altera el resultado de la petición (un fallo del log no cambia la registración).
- Ubicación: `<SES_LOG_DIR>/integracion-windev/<empresaId>/AAAA-MM.jsonl`. `SES_LOG_DIR` debe ser una ruta absoluta fuera del repositorio, del almacenamiento de documentos (`SES_DOCUMENT_STORAGE_ROOT`) y de cualquier directorio público (`wwwroot`, `htdocs`, `public`); por omisión `<home>/.ses-compras/logs`. Si Node corre como servicio conviene fijarla (el home es el de la cuenta del servicio). Los permisos de la carpeta no se configuran.
- Aislamiento multiempresa: la empresa sale sólo del contexto autenticado (`empresaId`, razón social, base) y cada empresa tiene su carpeta.
- Eventos relevantes: `INTEGRACION_ERROR` (WinDev rechazó; PostgreSQL revertido), `INCIDENTE_APLICADA_SIN_PERSISTIR` e `INCIDENTE_SIN_CONFIRMAR_Y_SIN_PERSISTIR` (críticos: la operación pudo quedar en HFSQL sin comprobante en PostgreSQL), `RECONCILIACION_APLICADA` e `INCIDENTE_RECONCILIACION_SIN_PERSISTIR`. Se conserva el payload, la respuesta (recortada a 65536 caracteres) y el diagnóstico; las credenciales se excluyen por nombre de campo y patrones de texto (no es una garantía absoluta).
- Rotación mensual y **retención de 24 meses sin eliminación automática**: los archivos más antiguos se borran a mano. Escritura síncrona, pensada para disco local.
- No se anotan las registraciones exitosas ni lo que ocurra si Node cae entre la respuesta de WinDev y el guardado; `INTEGRACION_NO_INICIADA` no tiene JSON (no se llegó a armar); remitos no usa este log.

## Incidente: `actualizarArticulosStock` sobrescrito (30/11/2026)

En el primer registro de Lincoln la operación quedó `PENDIENTE`. Causa (hallada por el propietario): el procedimiento `actualizarArticulosStock()` publicado en WebDev había sido sobrescrito con el código de `actualizarArticuloProveedor()`. Recuperación: se restauró el procedimiento del 06/11/2026, se compiló y se publicó; con respaldo previo de `compras_e2e`, la reconciliación (`NO_ENCONTRADA`) eliminó el comprobante 14 y su movimiento; el segundo registro, desde la interpretación guardada y sin consultar a Terra, quedó `APLICADA` (comprobante 15, `stockMovId` 14344). El registro de Nexo (01/12/2026, comprobante 16, `stockMovId` 14345) confirmó el procedimiento restaurado. Node no cambió por el incidente. Verificar el procedimiento publicado ante un `PENDIENTE` sin causa visible. Endpoint: `/apicompras/comprobantes/actualizar-articulos-stock`.

## Evidencia de las pruebas reales (SES TEST E2E)

| Comprobante | Operación | stockMovId | Renglones | Costos aplicados |
|---|---|---|---|---|
| 15 — Lincoln A 0004-00254179, total 175.568,63 | `6af5c02b-a5ca-4c52-82e8-a79c342d429a` | 14344 | 11 (114 unidades) | 9 |
| 16 — Nexo A 0002-00019353, total 67.962,47 | `8b7338c2-6f13-4400-a680-7241625dc91f` | 14345 | 7 (35 unidades) | 6 (artículo 5407 repetido: un solo costo) |

Ambos `APLICADA`, con detalle, IVA, tributos, cuenta corriente y documento `PROCESADO` en PostgreSQL, y reserva liberada. Verificado el stock por el propietario en WDMap (`StockMov`/`StockMov_Detalle`) para Lincoln; para Nexo se informan los datos para comprobar en WDMap y el propietario verificó la ficha del artículo 5407 en Gestión Ventas. **No verificado:** existencias por depósito y precios de venta de los demás artículos (la API de lectura no los entrega).

## Pendientes y riesgos

- No probado contra WebDev real con registraciones adicionales; si WebDev aplica y el documento ya estaba procesado, el operador ve un 409 (el log lo marca como incidente crítico); la advertencia de pendiente se pierde si se recarga antes de aceptarla.
- **Remitos:** si no se confirma la actualización de stock, el remito se elimina aunque HFSQL pudiera haberla aplicado. **Notas internas:** numeración automática; un reintento tras un resultado incierto no lo frena el control de duplicados. La pantalla Comprobantes no tiene listado operativo.

---

# 19. Integración con HFSQL mediante ODBC (propuesta a evaluar, 24/12/2026)

**PROPUESTA PENDIENTE.** Sin diseño ni autorización de implementar. No modifica la integración vigente.

**Antecedente informado por el propietario.** Un cliente avanzado utiliza Claude conectado a HFSQL mediante ODBC para consultas, estadísticas y controles periódicos.

Se propone evaluar ODBC en dos usos distintos:

- como herramienta de **relevamiento de sólo lectura** durante el desarrollo;
- como posible **mecanismo de integración en producción**.

**Criterio ACORDADO:** no reemplazar la integración WebDev existente sin una necesidad justificada.

Temas relacionados: [cartera de cheques](14-Tesoreria-y-Orden-de-Pago.md#5-cheques-acordado), [evolución estratégica](../00-Proyecto/Roadmap.md#evolución-estratégica-de-ses-erp-24122026) e [inteligencia empresarial](../00-Proyecto/Roadmap.md#inteligencia-empresarial-24122026).

## Acceso de sólo lectura para relevamiento (validado, 26/12/2026)

Validado en la PC de desarrollo desde Claude Code, con `SELECT` simples y agregados. **No** habilita ODBC como mecanismo de integración en producción, que sigue siendo la propuesta pendiente de arriba. No se probó desde Codex.

**Procedimiento**

1. Instalar el controlador ODBC de HFSQL 25 (probado: 25.0.211.0, 64 bits).
2. En el Centro de Control HFSQL, crear un usuario dedicado con derechos de **conexión y lectura** sobre la base de desarrollo, sin escritura, administración ni ejecución de procedimientos almacenados. Los permisos los configuró y verificó el propietario; no se probaron intentando escribir.
3. Crear un DSN de usuario de 64 bits, `SES_HFSQL_DEV_RO`, con servidor `127.0.0.1`, puerto `4900` y base `gestionVentas`, sin usuario ni contraseña.
4. Guardar la credencial cifrada con DPAPI para el usuario de Windows. La ingresa el propietario; no se escribe en el repositorio, en el DSN ni en conversaciones.

Los auxiliares están **fuera del repositorio**, en `%USERPROFILE%\.ses-hfsql\`, y no están versionados: `Crear-Dsn.ps1`, `Guardar-Credencial.ps1`, `Probar-Servidor.ps1` y `Consultar.ps1`.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.ses-hfsql\Consultar.ps1" -Columnas cajas
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.ses-hfsql\Consultar.ps1" -Sql "SELECT COUNT(*) AS total FROM cajas"
```

La protección efectiva son los permisos del usuario HFSQL; el filtro de `SELECT` del script es sólo un resguardo. Cualquier proceso del mismo usuario de Windows puede usar la credencial guardada.

**Limitaciones observadas con este controlador**

- `GetSchema('Tables')` falla con un desbordamiento aritmético (opción `-Tablas`). Los nombres de tablas se obtuvieron de los archivos `.fic` de la base, lo que no confirma que todos sean consultables.
- Leer columnas `BIGINT` o `TINYINT` con `GetValue` o `IsDBNull` desborda; el script las lee como texto.
- La estructura se obtiene consultando sin filas (`-Columnas`): da nombres y tipos, no claves, índices ni relaciones. Las relaciones se dedujeron del código y de los campos.
- Algunas expresiones SQL fallaron (por ejemplo, `ABS` sobre una resta de importes).

---

# 20. Relevamiento de Gestión Ventas para SES Tesorería (26/12/2026)

Relevamiento de sólo lectura. No define el diseño de SES Tesorería ni autoriza cambios.

**Aclaración del propietario.** La base `gestionVentas` de desarrollo es una **copia de una base comercial real**. Puede contener inconsistencias históricas, datos de versiones anteriores y registros incongruentes. Por eso, lo observado en los datos describe **sólo esta base**: no se generaliza a otros clientes ni constituye un defecto confirmado mientras no se verifique su causa.

**Alcance y límites.** Se leyó parte del código de Gestión Ventas (WinDev 25) mediante búsquedas y lectura de procedimientos, **sin ejecutar ni compilar**. «No se encontró» significa no hallado en las búsquedas realizadas. No se revisaron la transacción de las ventas, el llamador del cierre de caja ni el contenido de la ventana de arqueo.

## 20.1 Comportamiento comprobado en el código

| Tema | Comportamiento |
| --- | --- |
| Cajas | La apertura es por puesto y usuario, con saldo inicial ingresado. El cierre graba fecha y totales de efectivo, buzón, cheques y tarjetas; ese procedimiento no abre una transacción propia. Existe un modo de revisión que no cambia la fecha de cierre. El control de cajas depende del parámetro `CajasCtrl` |
| Arqueo | No se encontraron referencias a `ArqueoOk` ni a `Saldo_Arqueo` |
| Ventas | `ventasMov` guarda forma de pago (contado o cuenta corriente), caja y totales en efectivo, cheques y tarjetas. No tiene un campo de transferencia |
| Cobranzas | Recibo, imputaciones, cheques, tarjetas y retenciones se graban en una transacción. Sólo se graba si se responde «Sí» a «¿Imprime?»; si la impresión falla, se cancela. La moneda queda fija en pesos |
| Anulación de recibo | Devuelve los saldos imputados y marca el recibo. No actúa sobre sus cheques ni tarjetas. Se impide si su saldo a cuenta ya fue aplicado |
| Medios de cobro | Los recibos usan una columna por medio. La transferencia es un importe, sin banco ni cuenta |
| Ingreso de cheques | Tres orígenes (`SubSistemaID`): 1 venta, 2 cobranza y 4 cierre de caja. Todos graban el cheque y un movimiento `tipoMov = 'D'` |
| Egresos y estados de cheques | No se encontró código que grabe movimientos `'H'` ni modifique el cheque. El borrado de caja consulta si existe un `'H'`, permite borrar sólo cheques del cierre y los elimina físicamente |
| Entradas y salidas de caja | Vales con tipo y factor: ingreso (`-1`), egreso (`1`), combustible (`1`), buzón (`-1`) y efectivo posterior al cierre (`-1`). Quién retira y el motivo van en texto libre |
| Puestos y sucursales | La caja referencia al puesto y el puesto a la sucursal; la caja no tiene sucursal propia |

## 20.2 Estructura y relaciones

| Tablas | Relación o contenido |
| --- | --- |
| `cajas`, `cajas_Entradas_Salidas_Adic`, `Tabla_CajaMovTipos` | Caja diaria, sus movimientos adicionales y tipos |
| `recibos`, `recibosMovDetalle`, `recibosChequesDet`, `recibosTarjetaDet`, `recibosTributosRetDet` | Cobranza y su detalle; `recibos.cajasID` vincula la caja |
| `ChequesEnCartera`, `ChequesEnCartera_Ingresos_Egresos`, `Cajas_ChequesxVtasGrales` | Cheque (banco, fecha de pago, número, importe, librador), movimientos y vínculo con el cierre. Sin estado ni tipo de cheque |
| `bancosTabla`, `mediosCobros` | Catálogos de bancos y de medios de cobro |

**Atención para una integración:** en `recibosMovDetalle`, cuando `comprobantesTipoID` es de recibo, `ventasMovID` contiene el identificador de **otro recibo**.

No se identificaron cuentas bancarias financieras en las tablas relevadas: `bancosTabla` sólo tiene código y denominación. `PlanCuentas` y `LibroDiario` existen y en esta copia están vacías.

## 20.3 Observaciones sobre los datos de esta copia (causas sin verificar)

- Los movimientos de la cartera de cheques son todos de ingreso; no hay egresos registrados.
- El arqueo está en cero en todas las cajas y muy pocas tienen saldo inicial.
- No hay cheques de origen venta; las tarjetas y cheques de contado casi no figuran en las ventas y sí al cierre de caja.
- Varios tipos de movimiento de caja del catálogo no tienen registros.
- Hay cheques de recibos anulados que siguen en cartera, algunos sin vínculo de origen y fechas de pago fuera de un rango razonable.
- El total de efectivo de las ventas de contado incluye valores incongruentes con los importes de venta.
- El identificador de medio de cobro de las tarjetas de ventas está en cero.

## 20.4 Implicancias a evaluar en el diseño

**ACORDADO (27/12/2026; era PROPUESTA del 26/12/2026): inicialización de Tesorería** ([documento 14](14-Tesoreria-y-Orden-de-Pago.md#3-saldos-movimientos-e-inicialización-acordado)) mediante **saldos reales** por cuenta financiera y un **inventario inicial de cheques** verificado, sin tomar la cartera ni los totales históricos como existencia real. Falta acordar quién lo realiza, con qué fecha de corte y cómo se evita una cartera paralela.

Candidatos a reutilizar, sin decisión adoptada: catálogos de bancos y de medios de cobro, datos que ya se capturan por cheque, y recibos y cierres de caja como origen de ingresos.

## 20.5 Relevamiento funcional adicional informado por el propietario (26/12/2026)

**Operatoria informada**, no verificada en el código ni en los datos salvo donde se indica. No se generaliza a todos los clientes.

- El **buzón** es una **caja fuerte** donde se deposita efectivo. Cada depósito se identifica con un **ticket con número de caja e importe**. El código registra el depósito en buzón como movimiento de caja (20.1).
- El **cierre de caja** es distinto del **control definitivo del arqueo**. La ventana de arqueo de Gestión Ventas no se revisó y no se encontraron referencias a `ArqueoOk` ni a `Saldo_Arqueo`.
- En la operatoria informada, **cada pasarela de cobro tiene una cuenta de acreditación predeterminada**.
- Las tarjetas se ingresan agrupadas, por lotes o totales.

**A verificar:** los cheques pueden entrar a la cartera desde una venta, una cobranza o el cierre de caja (20.1). Antes de ingresarlos a Tesorería hay que comprobar el circuito para evitar **ingresos duplicados**.

**Restricción acordada:** Gestión Ventas debe seguir funcionando **sin Internet**.

**PROPUESTA PENDIENTE DE VALIDACIÓN TÉCNICA: sincronización diferida.** La operación se registraría localmente y se enviaría a SES al haber conexión. Falta definir, entre otras cosas, cómo se evita recibir dos veces el mismo movimiento y cómo se tratan las anulaciones posteriores al envío.

Criterios acordados y pendientes: [documento 14](14-Tesoreria-y-Orden-de-Pago.md#7-integración-con-gestión-ventas-acordado).
