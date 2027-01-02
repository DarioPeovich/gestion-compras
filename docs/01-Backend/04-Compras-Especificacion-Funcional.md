# Compras — Especificación funcional

## Selección y sincronización de proveedores

Estado: ✅ Implementado y validado

La arquitectura operativa de proveedores es:

```text
WinDev / HFSQL
      ↓
Sincronización automática
      ↓
PostgreSQL — compras_proveedores (caché)
      ↓
Browser incremental
      ↓
Selección del proveedor
      ↓
Persistencia mediante proveedor_id
```

WinDev/HFSQL continúa siendo la fuente de verdad. PostgreSQL es exclusivamente la caché operacional utilizada por SES Compras y el browser nunca consulta WinDev directamente.

### Política de sincronización

Cada invocación de `GET /api/proveedores` verifica la vigencia de la caché:

- si continúa vigente, devuelve PostgreSQL directamente;
- si venció, ejecuta una sincronización incremental desde `MAX(updated_at_hfsql)` y luego responde;
- si `compras_proveedores` está vacía, ejecuta una sincronización completa;
- si WinDev no responde, conserva y utiliza la última copia válida de PostgreSQL;
- un error remoto nunca elimina la caché local.

La ventana se configura mediante `PROVEEDORES_SYNC_FRESCURA_MINUTOS`. La sincronización automática y la manual comparten el mismo servicio backend.

La pantalla de Proveedores mantiene la acción `Actualizar proveedores`, que invoca `POST /api/sync/proveedores` y fuerza la sincronización sin considerar la ventana de frescura. En `NuevoComprobante`, una acción compacta reutiliza ese endpoint, conserva el proveedor seleccionado y repite la búsqueda cuando existe texto.

### Browser incremental

`NuevoComprobante` consulta `GET /api/proveedores/buscar?q={texto}` sobre `compras_proveedores`. No descarga el maestro completo ni consulta WinDev en cada búsqueda.

- permite buscar proveedores activos por razón social o CUIT;
- normaliza el CUIT eliminando espacios, guiones y otros separadores no numéricos;
- utiliza debounce de 350 ms;
- requiere un mínimo de dos caracteres;
- devuelve como máximo veinte resultados;
- admite CUIT duplicados y muestra todas las coincidencias incluidas en el límite;
- no considera `cuit = "0"` como coincidencia exacta válida;
- mantiene visible el proveedor seleccionado y permite reemplazarlo sin recargar el formulario.

El orden de resultados es:

1. CUIT exacto normalizado.
2. Razón social que comienza con el texto.
3. Razón social que contiene el texto.
4. CUIT parcial.
5. Orden alfabético dentro de cada nivel.

### Persistencia

La selección conserva el `id` local de `compras_proveedores`. El frontend envía `proveedor_id` y el backend persiste y relaciona el comprobante mediante ese mismo identificador. El contrato de comprobantes no cambió; la razón social y el CUIT son datos descriptivos y no se utilizan como claves de negocio.

## Sincronización de artículos y rol de la caché

WinDev/HFSQL continúa siendo la fuente de verdad del maestro de artículos. `NuevoComprobante` y las operaciones económicas consultan WinDev cuando necesitan información vigente; `compras_articulos_cache` no constituye autoridad sobre precio costo, impuestos ni otros atributos económicos actuales.

La caché es un snapshot auxiliar por empresa, necesario especialmente para el matching documental local. `POST /api/sync/articulos` la actualiza exclusivamente para la empresa de la sesión. Una base empresarial nueva o de pruebas debe sincronizarla antes de utilizar plenamente el circuito:

```text
OCR
→ proveedor
→ código de proveedor aprendido
→ mapping
→ compras_articulos_cache
→ candidato fuzzy/local
→ selección del operador
→ aprendizaje del mapping
```

La confirmación de revisión exige que cada `hfsql_articulos_id` seleccionado exista en `compras_articulos_cache`. Esto valida una identidad conocida por el snapshot; no transforma a PostgreSQL en maestro.

La carga inicial trabaja por rangos de 2.000 IDs y tolera huecos. El incremental usa `MAX(updated_at_hfsql)` como cursor. No se borran automáticamente artículos ausentes y no existe todavía una política cerrada de ejecución automática o periódica para todas las empresas.

## Notas internas y Notas de Débito sin artículos

Estado: ✅ Implementado y validado para Nota de Débito fiscal, Nota de Débito interna y Nota de Crédito interna

En SES Compras, las Notas de Débito se registran como ajustes monetarios sin detalle de artículos.

Una Nota de Débito requiere:

- proveedor;
- fecha;
- período fiscal, cuando corresponda;
- tipo y letra fiscal;
- punto de venta y número en las Notas de Débito fiscales;
- motivo o descripción no vacía;
- importe total mayor que cero.

El motivo se persiste en la cabecera del comprobante.

Una Nota de Débito no debe:

- permitir la carga de artículos;
- generar registros en `compras_comprobantes_detalle`;
- actualizar stock;
- actualizar el precio de costo;
- generar integración de artículos con WinDev;
- crear una operación en `apiOperacionesProcesadas` por stock o costo.

El estado de integración esperado es `NO_REQUIERE`.

### Decisión funcional

Una diferencia que corresponda a una nueva compra de mercadería debe documentarse mediante una Factura.

La Nota de Débito se utiliza únicamente para ajustes monetarios, por ejemplo:

- intereses;
- diferencias;
- gastos;
- recargos;
- redondeos;
- correcciones de importes.

No se admiten Notas de Débito con artículos.

### Nota de Débito fiscal

- Utiliza tipo fiscal.
- Requiere letra.
- Requiere punto de venta.
- Requiere el número externo informado por el proveedor.
- No lleva artículos.

### Nota de Débito interna

- Utiliza el tipo `NDInt_Cmp`, con `comprobante_tipo_id = 11`.
- No lleva artículos.
- Requiere motivo.
- Requiere un importe total mayor que cero.
- Utiliza numeración interna automática asignada por el backend.
- No actualiza stock ni precio de costo.
- No integra con WinDev.
- Se persiste únicamente en la cabecera y guarda el motivo en `observaciones`.
- Conserva `operacion_id = null` y `estado_integracion = NO_REQUIERE`.

### Nota de Crédito interna

- Utiliza el tipo `NCInt_Cmp`, con `comprobante_tipo_id = 12`.
- Aplica las mismas reglas funcionales de proveedor, fecha, motivo, importe positivo y ausencia de artículos.
- Utiliza una secuencia de numeración independiente de la Nota de Débito interna.
- No actualiza stock ni precio de costo y no integra con WinDev.
- Conserva `operacion_id = null` y `estado_integracion = NO_REQUIERE`.

### Numeración automática y FORM Administrativo

`compras_comprobantes_tipo` define qué documento es y `compras_formularios` define cómo se numera su serie. Se conserva un único modelo de formularios.

Un formulario con `puesto_emision_id = NULL` es un FORM Administrativo: una serie general dentro de esa base empresarial. `NULL` no significa ausencia de formulario. Un formulario con puesto no nulo conserva una serie independiente para ese puesto. El prefijo pertenece al formulario y no se deriva necesariamente del puesto.

Cada formulario mantiene `comprobante_tipo_id`, `puesto_emision_id` opcional, `prefijo_nro`, `ultimo_numero`, estado activo y timestamps.

El backend:

- selecciona el formulario general para `NDInt_Cmp` y `NCInt_Cmp` mediante `puesto_emision_id IS NULL`;
- no acepta como fuente de verdad una numeración enviada por el frontend;
- no utiliza `MAX(numero) + 1`;
- bloquea el formulario mediante `SELECT ... FOR UPDATE`;
- incrementa `ultimo_numero` dentro de la misma transacción Prisma que crea el comprobante;
- persiste `prefijo_nro` como `punto_venta`;
- persiste el nuevo `ultimo_numero` como `numero_comprobante`;
- revierte el incremento del contador cuando falla el alta.

El formato visual es `0001-00000001`.

### Comportamiento frontend

Para `NDInt_Cmp` y `NCInt_Cmp`:

- no se muestran campos editables de punto de venta y número;
- se informa que la numeración se asignará automáticamente al confirmar;
- permanecen visibles proveedor, fecha, motivo e importe total;
- no se muestran artículos, controles de stock, depósito ni actualización de precio de costo;
- después del alta se utiliza la numeración definitiva devuelta por el backend.

### Validación de numeración interna

Se validaron manualmente:

- primera ND interna: tipo 11, punto de venta 1 y número 1;
- primera NC interna: tipo 12, punto de venta 1 y número 1, confirmando su secuencia independiente;
- segunda ND interna: tipo 11, punto de venta 1 y número 2.

Resultado:

```text
ND Interna: 0001-00000001, 0001-00000002
NC Interna: 0001-00000001
```

En la primera ND interna también se verificaron el motivo y total persistidos, la ausencia de detalle, `operacion_id = null` y `estado_integracion = NO_REQUIERE`.

La migración `20260819000000_formularios_generales` convirtió las series históricas de los tipos 11 y 12 a FORM Administrativo. Al aplicarla, ND conservó prefijo 1 y último número 4; NC conservó prefijo 1 y último número 3. Estos contadores reflejan el momento de la migración y continúan cambiando con el uso.

PostgreSQL conserva el UNIQUE compuesto para series por puesto y agrega `compras_formularios_tipo_general_uk`, índice UNIQUE parcial que garantiza una única serie general por tipo. Pueden coexistir la serie general y distintas series por puesto. La arquitectura runtime ya no utiliza `COMPRAS_PUESTO_EMISION_ID`.

Las pruebas automáticas cubren series generales y por puesto, unicidad física, secuencias independientes, concurrencia real, rollback, formulario inexistente o inactivo, aislamiento empresarial, motivo vacío, importe cero o negativo y rechazo de artículos.

Queda pendiente un ABM de FORM Administrativo para gestionar prefijo, visualizar contador, realizar ajustes controlados y activar/desactivar formularios. También permanece pendiente revisar el rango `prefijo_nro` hasta 99999 frente a `punto_venta SMALLINT` y el límite operativo actual de 32767.

### Riesgo técnico pendiente

El alta documental todavía no posee idempotencia local general. Si PostgreSQL confirma el comprobante pero el cliente no recibe la respuesta, un reenvío completo puede crear otro documento con una numeración nueva. La solución debe abordarse de manera transversal en una etapa futura; `solicitud_id` no forma parte del cierre actual.

### Validación funcional de Nota de Débito fiscal

Se validó satisfactoriamente una Nota de Débito fiscal A con:

- motivo;
- importe total;
- persistencia de cabecera;
- ausencia de detalle de artículos;
- `operacion_id = null`;
- `estado_integracion = NO_REQUIERE`;
- ausencia de movimientos de stock;
- ausencia de actualización de costo;
- ausencia de operación WinDev.

---

## Infraestructura Documental / Importación Inteligente

Estado: **IMPLEMENTADA Y VALIDADA END-TO-END PARA DOCUMENTOS DE COMPRAS**.

El circuito recibe PDF, conserva el original, extrae información estructurada, resuelve identidad, asiste la equivalencia de artículos, exige revisión del operador, precarga `NuevoComprobante` y cierra el documento junto con el comprobante. OCR es una capacidad interna y no representa por sí solo toda la arquitectura.

El contrato funcional completo de la última etapa está en [NuevoComprobante — flujo funcional y contrato OCR/Review](../Frontend/NuevoComprobante-Flujo-Funcional.md).

```text
Documento
    ↓
Importación Inteligente
    ↓
OCR / IA
    ↓
JSON estructurado
    ↓
matching de artículos
    ↓
revisión del operador
    ↓
precarga genérica de NuevoComprobante
    ↓
comprobante PostgreSQL + integración WinDev
    ↓
documento PROCESADO
```

`compras_documentos` conserva metadatos, huella SHA-256, JSON versionado, auditoría y vínculo final; el PDF reside en el storage configurado por `SES_DOCUMENT_STORAGE_ROOT`. La bandeja, la subida desde PC y los estados `PENDIENTE`/`PROCESADO` están operativos. QR temporal, portal móvil y reserva/claim por operador permanecen futuros.

La extracción utiliza OpenAI Responses API con Structured Outputs y contrato `compras_documento_v2` (versión vigente). API key, modelo y timeout son configuración exclusiva del backend. Los tributos extraídos preservan literalmente código, descripción e importe observados; una clasificación tributaria posterior pertenece a SES y no al modelo.

El encabezado del comprobante incluye en `proveedorExtraido` dos representaciones del CUIT del emisor: `cuitObservado` (texto literal impreso, ej. `"20-12345678-9"`) y `cuit` (secuencia normalizada de 11 dígitos, ej. `"20123456789"`). Ambos valores provienen de una segunda lectura OCR focalizada exclusivamente en la identificación fiscal del emisor; si esa lectura no es segura, `cuitObservado` queda en null y `cuit` conserva el valor de la lectura principal. Documentos históricos sin `cuitObservado` siguen siendo compatibles.

El contrato `compras_documento_v2` preserva en `datos_json` dos capas de información sobre el pie del comprobante:

- **Evidencia documental (`conceptosPieObservados`):** array de conceptos tal como aparecen en el pie del documento físico, con `etiquetaObservada` (texto literal del papel, sin traducción), `valorObservado` (texto impreso), `valorDecimal` (decimal normalizado o null si la lectura es insegura), `orden` y `semantica` (puede ser null cuando el significado no puede determinarse). Ejemplo: si el papel dice "SUBTOTAL", `etiquetaObservada` queda como `"SUBTOTAL"` aunque el modelo lo clasifique como `NETO_GRAVADO`. Un valor documental recortado produce `valorObservado` parcial con `valorDecimal null`.

- **Interpretación normalizada SES (`totalesExtraidos`, `ivaExtraido`, `tributosGlobalesExtraidos`, `tributosTotalesExtraidos`):** proyecciones estructuradas para consumo interno de SES. Documentos históricos sin `conceptosPieObservados` siguen siendo compatibles; el campo se trata como null sin migración.

### Reglas de matching

1. Si el comprobante informa código de artículo del proveedor, el mapeo aprendido `proveedorId + codigoProveedor` es la primera evidencia de resolución; no reemplaza a la relación maestra proveedor-artículo de WinDev/HFSQL.
2. Si no existe `codigoProveedor`, se utiliza `proveedorId + descripcionNormalizada` contra los mapeos aprendidos.
3. Si tampoco existe un mapeo aprendido, se realiza una búsqueda aproximada sobre la caché de artículos para ofrecer candidatos al operador.
4. El código de barras no es criterio inicial para OCR de compras porque normalmente no aparece en las facturas de proveedor.
5. IA/OCR tiene como responsabilidad principal la extracción estructurada.
6. La equivalencia entre el artículo informado y el artículo SES es una decisión de SES; la IA no es fuente de verdad para esa decisión.
7. Las equivalencias confirmadas por el operador alimentan mapeos persistidos y se reconstruyen automáticamente como confirmadas en los circuitos históricos.

`compras_articulos_cache` sólo aporta candidatos fuzzy; no es fuente maestra ni reemplaza las búsquedas operativas contra WinDev/HFSQL. El crecimiento futuro del catálogo requerirá revisar la performance de esa búsqueda aproximada.

El punto 7 se precisa en la sección siguiente para los circuitos históricos: la equivalencia confirmada en pantalla no alimenta el mapeo de inmediato; el mapeo queda aprendido recién al confirmar la revisión completa. La futura pantalla operativa tiene un diseño aprobado diferente, documentado al final de esa sección, pero todavía no está implementado.

### Cuándo se resuelve, persiste y aprende en los circuitos vigentes

```text
DURANTE REVIEW SE RESUELVE.
CONFIRMAR CAMBIOS PERSISTE.
ALGUNAS RESOLUCIONES ADEMÁS GENERAN APRENDIZAJE.
EL INGRESO DEL COMPROBANTE APLICA LAS ACTUALIZACIONES QUE CORRESPONDAN SOBRE WINDEV/HFSQL.
```

Mientras el operador revisa un documento, cada decisión (tipo, proveedor, artículo por línea, semántica de cantidad, Pack Compra, interpretación económica, resolución del pie) vive únicamente en el estado de la pantalla. La excepción es la Verificación Documental, cuya confirmación persiste de inmediato las correcciones documentales. Ninguna de ellas se persiste, y ninguna puede afectar una factura futura, hasta que el operador confirma la revisión. "Continuar al ingreso" no es una segunda persistencia funcional: si la revisión ya está persistida y no hay cambios pendientes, sólo navega; si los hay, confirma primero exactamente igual que "Confirmar cambios" y recién entonces continúa. Confirmar la revisión es la frontera transaccional única que consolida todo lo pendiente de esa factura.

| Decisión | Vive localmente durante la edición | Se persiste al confirmar Review | Genera aprendizaje reutilizable | Actualiza maestro WinDev/HFSQL | Momento del efecto sobre el maestro |
| --- | --- | --- | --- | --- | --- |
| Proveedor / tipo documental | Sí | Sí | No | No | — |
| Matching proveedor → artículo SES | Sí | Sí | Sí, automático, sin acción explícita adicional | No directamente | El mapeo queda persistido al confirmar; no actualiza WinDev por sí solo |
| Semántica de Cantidad legacy (UNIDADES/PACK) | Sí | Sí | Sólo si el operador eligió "guardar como predeterminado" | No | — |
| Cantidad V2 / Presentación por línea | Sí | Sí | No | No | UxB resuelve únicamente la factura actual |
| Pack Compra / código de proveedor a actualizar | Sí | Sí (como decisión/flag de esta factura) | No es aprendizaje del proveedor: es una instrucción sobre ese artículo puntual | Código: según flujo vigente. PackCompra: se solicita al registrar la factura; Node transporta la decisión hacia WinDev y la escritura efectiva en HFSQL está pendiente de comprobación | Al registrar la factura, nunca durante Review ni por usar UxB documental |
| Interpretación económica (Precio de Costo, tributos) | Sí | Sí, dentro del propio documento | Existe lectura de una configuración reutilizable por proveedor, pero no se encontró que Review V1 la escriba actualmente | No | — |

**Proveedor y tipo documental.** Pertenecen exclusivamente a esta factura. No generan aprendizaje ni actualización de maestro.

**Matching proveedor → artículo SES.** Confirmar la asociación de un artículo en pantalla no aprende nada por sí solo: sólo marca esa línea como resuelta en la revisión en curso. El mapeo (por código de proveedor o por descripción normalizada) recién queda aprendido, de forma automática y sin ningún checkbox, cuando se confirma la revisión completa.

**Semántica de Cantidad.** La decisión pertenece primero al documento. En el contrato legacy puede convertirse en default del proveedor sólo si el operador elige explícitamente "guardar como predeterminado". El contrato V2 (`UNIDADES`, `PRESENTACION`, `OTRA`) no escribe `semantica_cantidad_default`: pertenece a esa factura y evita mezclar formatos distintos del mismo proveedor.

**Pack Compra y código de proveedor.** Review puede persistir la decisión/flag de "actualizar" como parte de esta factura al confirmar. Usar UxB documental o aceptar el valor maestro para resolver una Presentación no activa ese flag. Review consulta la relación con el proveedor del comprobante (no la ficha general), no propone Pack Compra 1 por omisión (sin relación o con valor 0/vacío queda pendiente y el operador elige UNIDADES o PACK ×N) y deriva automáticamente si corresponde persistirlo (creación o valor distinto del vigente), sin casilla de autorización. La decisión confirmada en Review se guarda en PostgreSQL y se recupera al reabrir el documento. La actualización del maestro HFSQL se solicita al registrar la factura: Node transporta `actualizarPackCompra` y `packCompra` hacia WinDev dentro de `POST /apicompras/comprobantes/actualizar-articulos-stock`; ni Review ni una resolución documental o IA escriben el maestro. **La escritura efectiva de este camino histórico en HFSQL sigue pendiente de comprobación mediante una prueba real.** Esta descripción continúa vigente para Review y NuevoComprobante actuales; no debe confundirse con el diseño aún no implementado de la pantalla operativa siguiente.

**Interpretación económica.** Lo que el operador confirma (fórmula de Precio de Costo, tributos) se persiste dentro del propio documento. Existe una lectura de configuración económica reutilizable por proveedor, pensada para proponer valores en futuras facturas del mismo proveedor, pero no se encontró ningún camino de código que la escriba: Review V1 no debe considerarse, por ahora, que aprenda esa configuración económica como default del proveedor.

### Diseño aprobado para la futura Preparación operativa (26/11/2026; no implementado)

HFSQL es la fuente maestra de artículos y relaciones proveedor-artículo. `compras_articulos_cache`, `compras_articulos_mapeo_codigo_proveedor` y `compras_articulos_mapeo_descripcion_proveedor` se conservan en PostgreSQL como aceleradores de búsqueda y aprendizaje, pero una asociación PostgreSQL no puede aceptarse como definitiva si contradice al maestro.

La pantalla operativa contrastará el aprendizaje PostgreSQL con HFSQL. Si coinciden, resolverá automáticamente. Si sólo HFSQL encuentra una relación única por código, resolverá y completará el aprendizaje. Si sólo PostgreSQL propone un artículo, lo mostrará como candidato y exigirá confirmación. Ante contradicción prevalecerá HFSQL; ante varias relaciones HFSQL intervendrá el operador. `null`, vacío, espacios y `"0"` significan código ausente y habilitan el aprendizaje por descripción normalizada. Un renglón sólo estará completamente resuelto con relación proveedor-artículo válida y PackCompra positivo.

Al confirmar un matching nuevo o corregido, Node coordinará de forma idempotente: (1) relación, código y PackCompra en HFSQL mediante el contrato WebDev probado; (2) aprendizaje PostgreSQL; (3) matching por factura utilizado por Laboratorio 2. No habrá rollback distribuido: un fallo parcial conservará éxitos, dejará el renglón pendiente y permitirá completar lo faltante. La operación reutilizará la serialización por renglón y dependerá de una reserva exclusiva vigente; no tendrá un lock PostgreSQL adicional propio. Los circuitos históricos, la hidratación y NuevoComprobante no se modifican. Detalle y pruebas: [Interfaces operativas de Laboratorio 2 y Review](../Frontend/Laboratorio2-Interfaces-Operativas.md).

### Regla de cierre funcional

Una funcionalidad relevante de SES no debe considerarse completamente cerrada sólo porque el código y las pruebas estén terminados. Para reglas de negocio importantes, el cierre comprende implementación, pruebas, validación E2E cuando corresponda, y documentación de la regla funcional definitiva. Esto no debe convertirse en burocracia ni documentar detalles triviales de UI o implementación: la documentación funcional se concentra en qué decide el operador, cuándo queda firme, qué se aprende, qué se reutiliza, qué invalida qué cuando sea relevante, y qué actualiza maestros o sistemas externos.

### Wizard V2 — Review OCR

Principio: Review interpreta y resuelve el documento; `NuevoComprobante` valida y registra. El Wizard V2 reorganiza esa interpretación en pasos secuenciales, cada uno respondiendo una única pregunta funcional, en reemplazo progresivo de la pantalla única de Review V1. Documenta el estado actual del Wizard, no un diseño futuro.

**Paso 1 — Encabezado.** Estado: cerrado y validado manualmente. Permite revisar/corregir exclusivamente la identificación documental: proveedor, tipo de documento, fecha, punto de venta/número, vencimiento, período fiscal cuando corresponde, moneda, y el control de duplicado asociado a esos datos. No mezcla interpretación económica ni artículos — esas preguntas pertenecen a pasos posteriores del Wizard.

**Paso 2 — Interpretación de columnas del detalle.** Estado: cerrado y validado manualmente. Responde qué es cada columna física impresa del detalle. Se apoya en el contrato OCR `estructuraColumnasDetalle`, incorporado a `compras_documento_v2`: un array con una entrada por cada columna realmente presente en la tabla principal (económica y no económica), cada una con `ordenColumna`, `encabezadoObservado` y `semantica`.

Semánticas admitidas actualmente: `CODIGO`, `CANTIDAD`, `DESCRIPCION`, `UNIDAD`, `UNIDADES_POR_PRESENTACION`, `PRECIO_UNITARIO_LISTA`, `DESCUENTO_PORCENTAJE`, `DESCUENTO_IMPORTE`, `PRECIO_UNITARIO_FINAL`, `NETO_LINEA`, `IMPORTE_TOTAL_LINEA`, `IVA_ALICUOTA`, `IVA_IMPORTE`, `TRIBUTO_LINEA`. Cada línea nueva conserva además `valoresColumnasDetalleObservados` para todas las celdas, en paralelo con `valoresEconomicosObservados`; el normalizador mantiene compatibles los documentos anteriores que no poseen esa evidencia completa.

Para una columna `TRIBUTO_LINEA`, la interpretación se completa en el mismo Paso 2 porque el operador está interpretando una columna que existe en el documento. Debe indicar qué tributo SES representa (`IMP_INTERNO`, `ICL` o `IDC`) y cómo está expresado (`UNITARIO_DOCUMENTAL`, `UNITARIO_SES` o `TOTAL_LINEA`). Esto construye la regla documental V1 `COLUMNA` correspondiente. No se ofrece el maestro SES como origen alternativo dentro de la tarjeta: cuando no existe una regla documental para un destino, el evaluador conserva el fallback histórico al valor vigente del artículo SES.

Las demás decisiones —si Cantidad significa unidad o pack, la composición del pack, la fórmula de Precio de costo, el matching entre el artículo del proveedor y el artículo SES y la interpretación fiscal del pie— permanecen en los pasos posteriores.

UX funcional vigente: una inferencia OCR clara que no requiere resolución económica aparece como **Propuesta OCR — no confirmada**, sin check verde ni origen operador, y puede corregirse sin bloquear el avance. Las ambigüedades, `UNIDADES_POR_PRESENTACION` y `TRIBUTO_LINEA` sí exigen decisión explícita; después de Aceptar, o de Cambiar y Confirmar, pasan a **Columnas confirmadas**. Así el Wizard conserva procedencia sin exigir aceptaciones repetitivas para columnas descriptivas. Un documento histórico sin `estructuraColumnasDetalle` (o con el array vacío) sigue siendo compatible y no inventa evidencia.

**Persistencia — muy importante.** Aceptar/Cambiar vive primero en el draft de `RevisionDocumentoComprasPage`; avanzar y retroceder lo conserva y un F5 previo a confirmar la revisión todavía lo pierde. La decisión explícita queda marcada en `interpretacionColumnasDetalleConfirmada` y se reconstruye al reabrir una revisión ya confirmada; las reglas tributarias permanecen en `interpretacionEconomicaConfirmada`. Esto no constituye aprendizaje para futuras facturas del proveedor ni actualiza maestros WinDev/HFSQL. Se mantiene la distinción: **resolver en Review ≠ aprender para futuras facturas ≠ actualizar maestros WinDev/HFSQL.**

**Pasos posteriores implementados.** El flujo continúa con Correspondencia de artículos, interpretación de Cantidad/Presentación, evaluación de cantidades y cantidades no convencionales cuando corresponde, Precio de costo, Totales del comprobante y Sábana/Resumen. Precio de costo es obligatorio aunque el documento no contenga bonificación; el descuento es sólo un componente opcional de la fórmula. El recorrido completo `OCR → Verificación Documental → Wizard V2 → Sábana → NuevoComprobante` quedó validado manualmente con Lincoln, Nanni, Trafigura y Maxiconsumo.

**Cantidad impresa, Presentación (Pack) y Cantidad SES.** El contrato nuevo `resolucionCantidadDocumento.version = 2` distingue `UNIDADES`, `PRESENTACION` y `OTRA`; los documentos históricos `UNIDADES`/`PACK` sin versión mantienen exactamente el camino anterior. Para `PRESENTACION`, cada línea resuelve `unidadesPorPresentacion` con origen `COLUMNA_DOCUMENTO`, `MAESTRO_PROVEEDOR_ARTICULO` u `OPERADOR` y conserva el `PackVenta` usado. La fórmula sigue siendo `Cantidad SES = Cantidad impresa × unidadesPorPresentacion / PackVenta`. Un UxB confirmado en el documento resuelve primero esa factura y no activa `actualizarPackCompra`; el maestro sólo propone cuando falta evidencia documental y exige aceptación. `OTRA` reutiliza la confirmación directa de Cantidad SES.

**Independencia del precio.** `PRECIO_COSTO` sigue siendo el contrato único. Para reglas nuevas, `UNITARIO_SES` significa Precio por unidad y no cambia al variar UxB; `UNITARIO_PRESENTACION` convierte el precio de la presentación mediante unidades por presentación y PackVenta; `TOTAL_LINEA`, `EXPRESION` y el significado histórico de `UNITARIO_DOCUMENTAL` permanecen. Identificar una columna de precio sólo propone su encabezado: nunca preconfirma `UNITARIO_DOCUMENTAL`. La frontera hacia Sábana/NuevoComprobante continúa siendo `cantidadSesConfirmada` y `valorUnitarioSesConfirmado`; las etapas posteriores no reinterpretan Pack o UxB.

**Verificación Documental.** Antes del Wizard, el operador confirma los datos documentales observados: encabezado, proveedor, líneas y pie. Lo confirmado en Verificación es la verdad documental del documento; ninguna interpretación posterior puede seguir usando silenciosamente un valor documental anterior. Desde cualquier paso del Wizard, incluida la Sábana, la acción **Revisar datos del documento** reabre la Verificación; al confirmarla nuevamente el Wizard vuelve al Paso 1 y conserva las decisiones que todavía están en memoria.

La Verificación responde una única pregunta: «mirar la factura y confirmar que SES leyó correctamente lo que está impreso». Valida transcripción y evidencia —encabezado, proveedor, valores de líneas `ARTICULO` y `CONCEPTO`, y pie—; qué significan esos valores para SES (columnas, cantidades, precio de costo, tributos) lo interpreta el Wizard. Las dos responsabilidades no se mezclan.

**Sincronización del pie documental.** `conceptosPieObservados` es la evidencia que el operador ve y corrige; `totalesExtraidos`, `ivaExtraido`, `tributosGlobalesExtraidos` y `tributosTotalesExtraidos` son las proyecciones normalizadas que consumen el Paso 7, la Sábana, la conciliación y el adaptador hacia `NuevoComprobante`. Dos mecanismos las mantienen alineadas, en backend al persistir y en frontend en el estado en memoria:

- *Corrección de un importe:* conociendo valor anterior y nuevo, actualiza la proyección cuya correspondencia es inequívoca. Un concepto estructural (`NETO_GRAVADO`, `NETO_NO_GRAVADO`, `EXENTO`, `IVA_TOTAL`, `TOTAL_COMPROBANTE`) debe ser el único con esa semántica y su proyección debe coincidir con el valor anterior; `IVA_TOTAL` también actualiza `ivaExtraido` sólo cuando existe una única fila. Un tributo se identifica por etiqueta y valor anterior.
- *Reconciliación al confirmar Verificación:* aunque el operador no edite nada en esa sesión, las proyecciones con un valor histórico distinto se alinean con la evidencia confirmada cuando existe una única correspondencia por semántica o por etiqueta. Lo ya alineado no se modifica y no se crean proyecciones inexistentes. Esto permite recuperar documentos que quedaron divergentes sin editar la base manualmente.

SES no adivina entre varias coincidencias, y el tratamiento depende de si hubo edición:

- *Edición real de un importe:* si no puede proyectarse de forma inequívoca, la corrección se rechaza explícitamente (`422` en backend, mensaje visible en Verificación) y nada se persiste parcialmente.
- *Confirmación sin edición:* la reconciliación es best effort. Alinea sólo lo inequívoco, conserva la ambigüedad asistiva del pie para que la resuelva el Wizard y nunca convierte la mera confirmación de lo que está impreso en una corrección inválida: no se rechaza ni se bloquea.

`resolucionesPieFactura` sólo guarda clasificaciones, no importes, y se conserva cuando cambia un importe. La correspondencia por etiqueta es exacta: etiquetas que difieren entre el pie y los tributos (por ejemplo, espacios) no se vinculan.

**Paso 1 — Cambiar tipo de documento.** **Cambiar** reabre la decisión como pendiente conservando el tipo seleccionado, que puede reconfirmarse con **Confirmar tipo**. No existe selector de tipos: el cambio real entre Factura/NC/ND/Remito o entre letras A/B/C queda como pendiente funcional, porque además requiere revisar la coherencia OCR que exige `confirmar-revision`, el control de duplicados de remitos y el significado fiscal de los importes.

**Paso de Precio de costo.** El identificador técnico interno continúa siendo `BONIFICACION`, pero la obligación funcional es resolver `PRECIO_COSTO` para todos los artículos. El paso reutiliza primero la columna de precio decidida en el Paso 2: una única `PRECIO_UNITARIO_LISTA` tiene prioridad funcional y, sólo si no existe ninguna, puede utilizar una única `PRECIO_UNITARIO_FINAL`. No elige entre varias candidatas equivalentes. Si no existe columna documental de descuento, puede derivar una propuesta operativa sin bonificación y construir una expresión de un solo token; la UI la distingue de una selección explícita del operador y no la aprende como conclusión general del proveedor. Una regla histórica válida que evalúa correctamente se conserva; el paso no la reemplaza sólo por no coincidir con las opciones guiadas.

La alternativa **Construir fórmula** separa cuatro acciones: construir, calcular, revisar y confirmar. **Calcular precio de costo** solicita al backend una previsualización, pero no confirma `PRECIO_COSTO` ni habilita por sí solo el avance; una evaluación completa muestra **Confirmar fórmula**, y sólo esa acción incorpora la regla y sus propuestas a la resolución vigente. Cualquier edición posterior de tokens, operadores, paréntesis, constantes, magnitudes o modo invalida esa confirmación y exige recalcular y confirmar otra vez. La forma simple conserva su confirmación inmediata anterior. En la UI, `UNITARIO_DOCUMENTAL` se presenta como **Por unidad impresa**; su identificador interno y su compatibilidad histórica no cambian.

**Economía de líneas CONCEPTO.** Un `CONCEPTO` V2 no participa del matching, Cantidad SES, PackCompra, Presentación, reglas de artículos, calculadora ni actualización de costo maestro. Cuando no posee el contrato legacy suficiente (`precioUnitarioFinal`, o `netoLinea` con cantidad positiva), el backend sólo propone su economía si la evidencia confirmada del propio renglón contiene cantidad positiva, una única columna `PRECIO_UNITARIO_LISTA`, IVA documental, total de línea y una única alícuota compatible del catálogo IVA empresarial. Con `Decimal`, reconstruye `netoDocumental = total - IVA`, exige que la diferencia contra `cantidad × precio` no supere `0,01` y persiste esa diferencia como `ajustePrecisionNeto`. Un tributo de línea material o una contradicción deja la propuesta pendiente; un tributo explícito cero no bloquea. La resolución mínima reutiliza `resolucionEconomica` con `precioCosto`, `ajustePrecisionNeto` e `iva`; en este contexto `valorUnitarioSesConfirmado` significa valor por unidad operativa del concepto, no unidad de inventario.

Las propuestas de `CONCEPTO` se muestran en una sección compacta y separada dentro del paso de Precio de costo y requieren **Confirmar concepto**. La confirmación viaja identificada por `numeroLinea`; el backend vuelve a evaluar con la evidencia y el catálogo vigentes y rechaza precio, ajuste, alícuota o ID IVA que no coincidan. No se aplica al concepto la fórmula `PRECIO_COSTO` de artículos ni se autoconfirma su propuesta.

**Descuentos comerciales asociados a artículos (IA contextual).** Cuando un documento V2 verificado tiene renglones `CONCEPTO` negativos, el paso de Precio de costo ofrece **Analizar descuentos con IA** (sólo para empresas habilitadas y únicamente por acción explícita). La IA propone qué renglones negativos pertenecen a cada artículo; SES verifica determinísticamente cobertura, roles, huellas, importes, alícuotas, regla y costos, y el operador decide. La funcionalidad no es una interpretación económica integral ni decide cantidad, artículo, presentación o política empresarial, y no contiene lógica por proveedor.

**Interpretación integral con IA.** Para Facturas de una empresa habilitada, Review puede pedir una propuesta integral antes de resolver manualmente las decisiones económicas. La IA interpreta la representación particular del detalle y del pie; SES proyecta sobre una copia, resuelve identidades locales, recalcula y verifica. La IA no reemplaza al evaluador ni confirma por el operador. Una propuesta aplicable precompleta Review; una parcial deja diagnóstico y borrador corregible sin modificar el estado. La reverificación del borrador corregido es determinista y no consume otra inferencia.

**Corte de Review y contingencia.** Cuando la IA no está disponible o no permite completar la interpretación, Review conserva su función de red de contención. El operador puede enviar a `NuevoComprobante` una `CONTINGENCIA` explícita si ya confirmó tipo, proveedor, matching y total. Sólo viajan matching y cantidades/presentaciones estrictamente confirmadas; precios, tributos o relaciones irresueltas permanecen pendientes para completarse durante el ingreso. La contingencia no aprende perfil económico ni actualiza costos automáticamente.

- **Propuesta.** Sólo puede aplicarse una respuesta RESUELTA, sin requerimiento global de operador y completamente verificable (estado `APLICABLE`). Se muestran las asociaciones propuestas, lo verificado por SES, los costos calculados por el evaluador SES y las advertencias. **Aplicar propuesta** incorpora relación, regla y propuestas de forma atómica; **Descartar** la elimina sin efectos. La propuesta es transitoria y deja de ser válida si cambian proveedor, artículos, cantidades, reglas o la interpretación de columnas.
- **Modelo.** La asociación confirmada vive en `interpretacionDescuentosConfirmada` (grupos con artículo, renglones absorbidos, huella y origen). La vista derivada en memoria agrega la columna «Descuento comercial asociado» y el neto descontado, y la regla canónica es `NETO_LINEA [TOTAL_LINEA] − Descuento comercial asociado [TOTAL_LINEA]`; la columna, sus celdas y los netos derivados nunca se persisten. `PRECIO_COSTO` proviene exclusivamente del evaluador SES.
- **Efecto en el circuito.** Los renglones absorbidos permanecen en las líneas documentales como evidencia, pero no son obligaciones económicas independientes (no requieren **Confirmar concepto**) ni ítems del comprobante. El adaptador a `NuevoComprobante` usa `valorUnitarioSesConfirmado`; la confirmación recalcula autoritativamente en backend y la reapertura reconstruye la vista. **Descartar interpretación** elimina la relación y todas las referencias a la columna sintética (en las reglas transitorias, documentales, históricas y de proveedor, y en las reglas persistibles de la interpretación). Si existe una regla subyacente de proveedor o histórica, la materializa como override transitorio de `PRECIO_COSTO` (cuando la regla sintética provenía de la capa documental o histórica; si sólo era transitoria, la regla subyacente vuelve a regir por su propia capa). Si no existe ninguna, el documento queda sin regla de `PRECIO_COSTO` y el paso permanece bloqueado hasta que el operador elija o confirme otra. Así no quedan reglas sintéticas huérfanas, y el backend rechaza una regla que referencie un descuento asociado sin relación vigente.
- **Advertencias.** Las advertencias observadas durante el análisis se muestran en la interpretación confirmada mientras dura la sesión de revisión y desaparecen al descartar o cuando cambian los insumos; no se persisten ni se transportan en el payload de confirmación.
- **Límites.** La guarda de concurrencia es por proceso y no distribuida; no hay cancelación del trabajo backend si el cliente se desconecta; la IA no decide Cantidad SES ni equivalencias de unidad. Operación: [Operación, despliegue y pruebas](06-Operacion-Despliegue-Pruebas.md).

**Paso de Totales del comprobante.** En el Wizard, todo hecho económico material independiente con importe distinto de cero debe quedar clasificado explícitamente como estructural, como tributo SES con rol tributario o como `INFORMACION_ADICIONAL`; los importes cero no bloquean. Una aparición con identidad explícita `NETO_GRAVADO`, `NETO_NO_GRAVADO`, `EXENTO`, `IVA_TOTAL` o `TOTAL_COMPROBANTE` pertenece al concepto estructural canónico y no crea una segunda obligación. La evidencia observada no se elimina: sólo se consolida su representación operativa. No se deduplica por igualdad de importe, etiqueta, proveedor o posición; tributos, percepciones y resúmenes sin identidad semántica inequívoca permanecen independientes.

`INFORMACION_ADICIONAL` representa evidencia documental conocida que no debe registrarse, por ejemplo resúmenes de percepciones o impuestos ya representados por otros conceptos: se conserva como decisión persistida, no genera tributo, no participa nuevamente del total y no bloquea. En la Sábana, `TOTAL_COMPROBANTE` se muestra siempre como último renglón de los totales; es sólo presentación.

**Salida de la Sábana.** Un clic en **Confirmar interpretación y continuar** produce una única confirmación lógica. Durante esa confirmación, cada propuesta económica completa e inequívoca de `ARTICULO` se materializa como `resolucionEconomica` usando exactamente los valores y la procedencia de la evaluación vigente; no se la atribuye al operador. Las propuestas nuevas de `CONCEPTO` sólo se materializan tras su confirmación explícita y una reevaluación backend coincidente. Una propuesta ambigua o incompleta no se materializa y continúa bloqueando. El documento queda listo para registrar cuando todas las líneas `ARTICULO` tienen resolución económica completa —incluida una regla `PRECIO_COSTO` vigente y su propuesta confirmable—, cada `CONCEPTO` V2 sin contrato legacy suficiente tiene su resolución mínima confirmada, los hechos materiales independientes del pie están resueltos y el Total Final Documental está confirmado de forma inequívoca. El gating del Wizard/Sábana y `pieFacturaListoParaRegistrar` aplican la misma semántica para el pie; `GET /revision` y `confirmar-revision` comparten la regla backend de cierre. La conciliación económica se conserva como control y advertencia: un resultado `NO_CONCILIADA` con `DIFERENCIA_DOCUMENTAL` no bloquea por sí solo la salida hacia `NuevoComprobante`, y el tratamiento definitivo de la diferencia es el control de Total SES / Total Final Documental del registro. Si tras confirmar todavía falta una condición, Review recarga una vez la revisión persistida y permanece en pantalla, sin reconfirmar automáticamente.

**Trabajo no confirmado.** No existe borrador persistente del Wizard: las decisiones viven en memoria hasta confirmar en la Sábana y, si el operador abandona o recarga, debe recomenzar la interpretación. Recargar, cerrar la pestaña o el navegador muestran la advertencia nativa del navegador cuando hay cambios del operador sin confirmar, y no advierten cuando no los hay. La navegación interna (menú lateral, botón Atrás) todavía no advierte; es una limitación conocida.

**Avance entre pasos.** **Siguiente** permite intentar avanzar y, cuando uno de los gates vigentes no está satisfecho, informa el primer dato concreto pendiente. La acción no avanza hasta resolverlo. No agrega obligaciones ni convierte propuestas OCR opcionales en gates.

**Pendientes UX del Wizard.** Continúan fuera de este cierre: aprendizaje reutilizable de interpretaciones por familia/formato; evaluar una mini guía contextual luego de más E2E; y revisar la etiqueta/alcance de **Otra interpretación**. La actualización efectiva y explícita de PackCompra hacia WinDev sigue siendo una deuda separada; UxB documental no la ejecuta automáticamente.

**Evidencia Wizard V2.** Lincoln Refrescos, Factura A `0004-00254179`, documento `00af8a84-31b5-439f-83b2-7e919693ab37`: en Verificación se corrigieron dos lecturas OCR y la corrección llegó hasta `NuevoComprobante`, que mostró neto gravado `133881.88`, IVA `28115.20`, Impuesto Interno `9555.09`, percepción `4016.46`, Total `175568.63`, Total impreso `175568.63` y diferencia `0`; dos artículos en `$0` correspondían a bonificación del 100%.

**Evidencia Baidist (constructor de fórmulas y CONCEPTO).** Baidist, documento con cinco artículos y la línea `CONCEPTO` `SERVICIOS LOGISTICOS`, llegó manualmente desde el Wizard V2 hasta `NuevoComprobante`; **el comprobante no se registró**. La columna `PRECIO` fue confirmada por el operador como Precio unitario (no se reinterpretó como Precio unitario final) y el Precio de costo se construyó con **Construir fórmula** `PRECIO - IMP INT`, ambos operandos **Por unidad impresa**: `1040.87`, `1363.04`, `1244.91`, `761.66` y `697.23`. El `CONCEPTO` llegó con cantidad `1`, costo facturado `2081.64`, IVA `21 %` e importe operativo `2081.64`. El pie mostró neto gravado documental `60775.380` (calculado `60775.340`), IVA documental `12762.830` (calculado ≈ `12762.821`), Impuesto Interno documental `207129.670` (calculado `207129.600`), Total impreso `280667.88`, Total final `280667.880` y diferencia final `$0.000`. Otros documentos —Lincoln, Nanni, Trafigura/Puma, Maxiconsumo y Bastari— también llegaron a `NuevoComprobante`, sin registrar.

**Pendiente visual menor.** El IVA de un `CONCEPTO` se muestra con la precisión interna de seis decimales (por ejemplo `437.144`) mientras el comprobante impreso muestra `437.14`; no afecta los importes persistidos ni la diferencia final y queda como mejora de presentación.

Nanni, documento `0f87891f-44d6-4dd3-b207-7eb9d5142463`, validó una regla documental `IMP_INTERNO` por línea y la precarga de una única base IVA material, sin duplicar el neto gravado. Trafigura, documento `d3f7b984-ae4b-4160-9461-7ac742fad679`, validó Precio de costo sin bonificación, ICL/IDC documentales por línea y globales, IIBB, resúmenes `INFORMACION_ADICIONAL`, Total Final Documental y diferencia de `0,01`. Maxiconsumo, documento `2f9fb4f3-bce6-495a-8e3b-cdc73b8520e7`, validó UxB `10/24/10`, Cantidad SES `10/24/10`, Precio Unitario SES `2727.19/454.46/1487.52`, RG3337, Total Final Documental `65787.10` y una diferencia asistiva `-0.03`. Las cuatro pruebas llegaron hasta `NuevoComprobante` y no registraron el comprobante. Ninguna corrección depende de proveedor, CUIT, UUID, etiqueta literal o formato particular.

### Precisión económica y adaptación

Los cálculos usan `decimal.js`, escala de seis decimales y `ROUND_HALF_UP`. Cada línea puede transportar `netoLinea`, y backend persiste:

```text
ajuste_precision_neto = netoFiscalObjetivo - netoCalculado
```

El ajuste no modifica cantidad ni costo, no redistribuye el residual entre líneas y no se confunde con IVA o tributos. En la validación real se conservó de forma explícita un residual aproximado de `0,0065`, sin reparto artificial.

Review v2 separa columnas monetarias (`UNITARIO_DOCUMENTAL`, `UNITARIO_SES`, `UNITARIO_PRESENTACION` para precio y `TOTAL_LINEA`) de columnas escalares como un porcentaje. `PRECIO_COSTO` conserva el contrato `EXPRESION` versión 1 y admite el token de agrupación `{ tipo: 'PARENTESIS', valor: '(' | ')' }` junto con columnas, constantes y operadores. El evaluador usa `decimal.js`, aplica paréntesis y precedencia de multiplicación/división antes de suma/resta, y produce resoluciones confirmables; React no evalúa la fórmula económica. Calcular una previsualización no equivale a confirmar la regla.

El adaptador prioriza la `resolucionEconomica` V2 confirmada de un `CONCEPTO`: toma `precioCosto.valorUnitarioSesConfirmado`, `ajustePrecisionNeto.valorConfirmado` y el IVA confirmado. Si la resolución existe pero está incompleta, falla explícitamente y no activa ningún fallback. Sólo cuando no existe resolución conserva el camino legacy: `precioUnitarioFinal`, o precio representativo derivado a seis decimales desde cantidad positiva y `netoLinea`, con el residual en `ajuste_precision_neto`. Ningún camino fuerza cantidad `1`; `CONCEPTO` continúa como artículo especial `-99`, sin stock, actualización de costo ni operación de artículo real.

La rigurosidad de líneas y artículos se mantiene separada de la resolución del pie. Debe existir un único `TOTAL_COMPROBANTE` canónico confirmado. `INFORMACION_ADICIONAL` identifica evidencia conocida no registrable. Frontend y backend exigen clasificar los hechos materiales independientes del pie; los importes cero y la información adicional no bloquean. Review establece la verdad documental disponible y `NuevoComprobante` completa el cierre fiscal asistido.

La conciliación documental controla por separado neto, IVA, tributos de línea, total y totales impresos. Para precio directo o precio menos descuento porcentual, deriva la incertidumbre desde la escala impresa y la cantidad correspondiente. Soporta las tres magnitudes anteriores; si el patrón no es inequívoco conserva `0,01 × cantidad de líneas`. Los totales impresos siempre conservan tolerancia `0,01`. Esta V1 no es un propagador genérico de expresiones.

### Verdad operativa y verdad fiscal

Las líneas son la verdad operativa para cantidad, stock, costo e impuestos unitarios. Backend recalcula sus importes sin confiar en derivados de React. El pie confirmado es la verdad fiscal/documental para subtotal/neto, IVA, ICL/IDC/Impuesto Interno global, demás tributos y Total Final Documental.

Con `modo_ingreso` detallado o simplificado, `calcularComprobanteCompras` usa el pie fiscal confirmado. El Total Final Documental gobierna `compras_comprobantes.total`, saldo y, a través de ellos, la cuenta corriente; el Total SES reconstruido independientemente se conserva como snapshot de control. `compras_comprobantes_detalle` mantiene simultáneamente la reconstrucción operativa. La diferencia no se distribuye entre artículos.

Cuando existe reconstrucción independiente, backend clasifica la diferencia absoluta con Decimal: hasta `0.05` inclusive es `AUTOMATICA`; por encima de `0.05` y hasta `1%` inclusive del valor absoluto documental es `REQUIERE_ACEPTACION`; por encima de `1%` es `BLOQUEADA`, sin override ni registro. La decisión usa comparación exacta, no el porcentaje visual redondeado. La aceptación intermedia toma el UUID exclusivamente de `req.auth.usuarioId` y un timestamp servidor. Frontend replica la clasificación sólo para UX. Si no hay reconstrucción independiente, el control no se fabrica comparando valores con el mismo origen.

En OCR v2, el `total` del alta debe coincidir con el `TOTAL_COMPROBANTE` canónico confirmado; backend rechaza manipulaciones. Nunca se alteran líneas, impuestos o totales para ocultar la diferencia.

### Cierre transaccional

`NuevoComprobante` recibe `datosIniciales` y `documentoId` como entrada genérica y controlada; no conoce OpenAI ni reglas internas de matching. Con `documento_id`, backend verifica documento pendiente, proveedor y revisión, registra el comprobante y lo marca `PROCESADO` dentro de una única transacción PostgreSQL. La condición `PENDIENTE` protege contra doble submit y concurrencia; un `409` documental se distingue mediante `DOCUMENTO_CIERRE_CONFLICTO` del duplicado fiscal.

El alta responde `201` para `NO_REQUIERE`/`APLICADA` y `202` para integración `PENDIENTE`. Si la reconciliación resuelve `ERROR` o `NO_ENCONTRADA`, elimina el comprobante pendiente y libera el documento para volver a procesarlo. WinDev es idempotente por `operacionID`, pero no existe transacción distribuida PostgreSQL–HFSQL.

### Evidencia funcional

Se cerró el circuito real de **Trafigura Argentina S.A.**, Factura A `01111-00197635`, comprobante final ID `6`: ICL/ITC `12767672.69`, IDC `1280783.38`, Impuesto Interno `14048456.07`, IIBB `2546052.91`, Total SES reconstruido `90205407.16`, Total Final Documental `90205407.17` y diferencia `0.01`. Cabecera, saldo y cuenta corriente conservaron `90205407.17`; el centavo no se corrigió deformando líneas. `PRECIO/UNI` se interpretó como `UNITARIO_SES`, ITC/IDC como `TOTAL_LINEA`, y sus filas repetidas se acumularon sin duplicarlas además del agregado de Impuesto Interno.

El control de bandas se validó con WINEROD. Prueba 1, Factura A `0001-00000784`, ID `7`: Total SES `176143.490000`, documental `176143.520000`, diferencia `0.030000`, aceptación nula y cierre automático; con stock desmarcado y actualización de precio activa, WinDev quedó `APLICADA` por costo y `fecha_actualizacion_stock = NULL`. Prueba 2, `0001-00000785`, ID `8`: Total SES `176143.490000`, documental/cuenta corriente `176243.490000`, diferencia `100.000000`, UUID autenticado y timestamp servidor persistidos. Prueba 3, `0001-00000786`: Total SES `176143.490`, documental `180000.000`, diferencia `3856.510`, bloqueada sin override, POST ni registro.

El E2E OCR v2 de WINEROD SRL, Factura A `0014-00094172`, documento `4579e987-bce4-4cd4-98ae-80695e8168ca`, conservó neto fiscal `213573.10`, IVA `44850.35`, Impuesto Interno fiscal `12227.30`, percepción IVA `6407.19` y Total/saldo/cuenta corriente `277057.90`. El Impuesto Interno operativo de líneas fue `12225.60`; ambas magnitudes quedaron persistidas en sus dominios sin forzar costos unitarios.

### Identidad como prerrequisito de captura

La necesidad de identidad y autenticación surgió durante el diseño del portal y la captura móvil. Ya están operativos `SES_GLOBAL`, empresas, usuarios, sesiones, autenticación backend/frontend, recuperación de sesión, invalidación global ante `401`, `req.auth`, `req.contextoEmpresa` y `req.prismaEmpresa`. También están terminados el CRUD global de empresas y usuarios por `ADMIN_SES` y la administración aislada de usuarios de la propia empresa por `ADMIN_EMPRESA`. Permanecen pendientes permisos granulares, recuperación/reset de contraseñas, auditoría administrativa completa, provisioning y la vinculación de usuarios SES con WinDev GroupWare y la identificación del operador comercial, con diseño aprobado y sin implementar ([documento 12](12-Identidad-y-Vinculacion-de-Usuarios.md)).

## Consulta de comprobantes registrados

**Diseño funcional y visual ACORDADO el 23/12/2026. Microobjetivos 1 a 4 cerrados funcionalmente en desarrollo el 24/12/2026.** Corresponde al paso 2 del alcance mínimo de la primera versión comercial definido en el Roadmap. Cada microobjetivo requiere su propia autorización de implementación.

### Objetivo y alcance

El alcance inicial validado se describe a continuación. La incorporación de Órdenes de Pago y anticipos se rige por la [ampliación acordada](#ampliación-acordada-de-comprobantes).

Permitir al operador administrativo localizar, verificar y consultar los comprobantes de compras definitivamente registrados de su empresa, tanto los ingresados manualmente como los provenientes del circuito documental. Abarca Facturas, Notas de Crédito, Notas de Débito fiscales y notas internas, con los datos que efectivamente se hayan persistido en cada caso. La incorporación de Remitos requiere un microobjetivo específico porque su persistencia y contenido obedecen a un flujo diferente.

Es una consulta de sólo lectura sobre PostgreSQL y el archivo documental empresarial. Reutiliza la autenticación, el contexto de empresa, Prisma empresarial, el cliente HTTP, el layout y los componentes del SES Design System. La consulta de los datos registrados debe seguir disponible con el OCR deshabilitado o Gestión Ventas fuera de servicio, siempre que la sesión sea válida y los servicios SES requeridos estén disponibles. No requiere sincronizar maestros, recalcular los importes históricos, ejecutar OCR, actualizar stock ni iniciar una reconciliación. Se preservan los contratos y el flujo de ingreso existentes.

### Comprobantes pendientes de confirmación

Se aplica la [regla transversal del documento 05, sección 15](05-Integracion-Node-WinDev.md#efectos-administrativos-de-los-comprobantes-pendientes-de-confirmación). El listado contiene comprobantes definitivos, incluidos los que requirieron una actualización en Gestión Ventas y ésta fue confirmada (`APLICADA`), y aquellos que pudieron completarse sin ella (`NO_REQUIERE`), sujetos al estado documental correspondiente. Un registro con `estado_integracion = 'PENDIENTE'` se excluye de la tabla, del recuento y de la paginación de comprobantes definitivos.

Cuando exista una registración pendiente, se muestra por encima de los filtros un aviso ámbar independiente que identifica el comprobante afectado mediante tipo, número, proveedor y total. El aviso permanece visible con independencia de los filtros de la tabla. Ejemplo de lenguaje dirigido al operador:

> Comprobante pendiente de confirmación. No se pudo confirmar si Gestión Ventas actualizó los datos. SES volverá a verificar el resultado al iniciar un nuevo comprobante.

Si no existen pendientes, el aviso desaparece y se aprovecha ese espacio para el listado. Se conserva la reconciliación y el bloqueo de nuevas altas definidos en el documento 05. Una consulta general de lectura no realiza la reconciliación ni presenta como fallido un resultado aún incierto. La tabla no incluye una columna de integración, códigos técnicos ni etiquetas internas como `APLICADA` o `NO_REQUIERE`.

### Pantalla general Comprobantes

Se utiliza la ruta `/comprobantes` y el menú actual de SES Compras. La pantalla ocupa el ancho disponible, con la misma apariencia de `SESSection`, `SESTable`, los controles de formulario y las acciones del Design System. El botón principal **Nuevo comprobante** se ubica arriba a la derecha y se conserva su acceso desde el menú lateral. Utiliza el flujo de alta y verificaciones existentes.

Distribución visual acordada para escritorio (adaptable al ancho disponible):

```text
Comprobantes                                         [+ Nuevo comprobante]
[Aviso de registración pendiente, solamente cuando corresponda]

Período de emisión             Desde                 Hasta
[Últimos 30 días       ▼]     [fecha             ]   [fecha             ]
Proveedor                             Tipo                  Número
[Razón social o CUIT             ]    [Todos        ▼]      [               ]
[Buscar] [Restablecer]              Orden: Últimos ingresados   [Actualizar]

Emisión ↕     Tipo ↕       Número ↕           Proveedor ↕       Total ↕   Ver
────────────────────────────────────────────────────────────────────────────
...           ...          ...                ...               ...       Ver

Mostrando 1–10 de N comprobantes   Por página [10 ▼]  « ‹ Anterior Página 1 de N Siguiente › »
```

#### Filtros

- El período se refiere a la **fecha de emisión**. Por defecto se incluyen los últimos 30 días calendario, contando el día actual. El operador dispone de los siguientes períodos rápidos: Hoy, Últimos 7 días, Últimos 30 días, Este mes, Mes anterior, Todas las fechas y Personalizado.
- Seleccionar un período completa las fechas Desde y Hasta. Todas las fechas elimina ambos límites. Los campos admiten edición manual y el período pasa a Personalizado cuando se modifican. Ambos límites, cuando se informan, son inclusivos y corresponden a fechas de negocio, sin desplazamientos horarios artificiales.
- Se puede buscar por proveedor (razón social o CUIT), tipo de comprobante (Todos inicialmente) y número de comprobante. La búsqueda utiliza la identificación fiscal registrada, incluido el punto de venta y el número formateado. El proveedor se filtra a partir de la información empresarial local, sin exigir una sincronización con Gestión Ventas al consultar.
- Los filtros se combinan y **Buscar** ejecuta la consulta. **Restablecer** recupera los filtros iniciales, incluidos los últimos 30 días. **Actualizar** permite recargar los resultados con los criterios vigentes.
- Se distinguen la carga inicial, el error de consulta y la ausencia real de coincidencias mediante mensajes comprensibles para el operador.

#### Columnas y ordenamiento

Las columnas son **Emisión, Tipo, Número, Proveedor y Total**, más la acción **Ver** cuando esté incorporada la consulta individual. Se utiliza numeración completa con ceros de relleno y formato numérico argentino, con importes alineados a la derecha. Los encabezados ordenables muestran una flecha bidireccional en estado inactivo. La flecha ascendente o descendente de la columna seleccionada indica el orden vigente.

El orden inicial es **Últimos ingresados**, por fecha de registración descendente y un criterio estable de desempate. Puede incluir fechas de emisión anteriores dentro del período seleccionado. Pulsar un encabezado ordena por emisión (fecha), tipo (alfabético), número (punto de venta y número), proveedor (alfabético) o total (numérico). Una nueva pulsación invierte la dirección. La primera selección es ascendente para tipo y proveedor, y descendente para emisión, número y total. El indicador de orden informa el criterio actual y permite volver al orden inicial. Se ordena el conjunto completo de coincidencias antes de paginarlo.

#### Paginación

Se muestran **10 registros por página** inicialmente, con opciones de 25 y 50. Al pie de la tabla se informa el rango visible, el total de coincidencias, la cantidad por página y la página actual sobre el total de páginas. Los controles son Primera, Anterior, Siguiente y Última, con sus estados de disponibilidad. Al aplicar o restablecer filtros, cambiar el orden o modificar la cantidad por página, se vuelve a la primera. La paginación opera sobre los registros definitivos correspondientes a la consulta empresarial.

### Consulta individual

La acción **Ver** abre la consulta `/comprobantes/:id`. Mantiene el layout empresarial y el estilo de Nuevo comprobante, con encabezado de tipo y número, identificación del proveedor y **Volver al listado** arriba y al pie. Al volver se recuperan los filtros, el ordenamiento, el tamaño de página y la página desde la cual se abrió el comprobante. La navegación no exige realizar una búsqueda nueva. Los períodos relativos se recalculan según el comportamiento vigente del listado.

En la vista **Datos registrados** se presenta la información aplicable de las siguientes secciones:

- proveedor, razón social y CUIT;
- datos del comprobante, emisión, vencimiento, período fiscal, fecha de registración y operador que lo registró, cuando la información exista;
- detalle de artículos o conceptos registrados, con identificación, descripción, cantidad, costo unitario, importe e impuestos aplicables;
- detalle fiscal de IVA por alícuota y los demás tributos persistidos, con sus bases e importes aplicables;
- resumen de importes registrados, total, saldo cuando corresponda y observaciones.

Los valores económicos se leen del registro histórico correspondiente. Se conservan la precisión y la distinta semántica del detalle operativo y del pie fiscal confirmado. El saldo se muestra a partir del valor persistido que corresponda al comprobante; la administración de saldos y sus movimientos definitivos se desarrollará en el módulo de Cuenta Corriente. En los registros históricos, los campos inexistentes se omiten o se muestran sin dato, según corresponda, sin inventarlos ni reconstruirlos desde valores actuales del maestro.

La presentación se adapta a lo que se registró:

- Las Facturas y Notas de Crédito con artículos muestran la tabla de detalle y el resumen fiscal.
- Los comprobantes ingresados en modo simplificado muestran la información fiscal persistida, el resumen y la ausencia de detalle de artículos.
- Las Notas de Débito y notas internas sin artículos muestran su motivo registrado en la cabecera y su importe, evitando una tabla de artículos vacía o la repetición del motivo en observaciones. Las notas internas omiten el período fiscal aunque el dato exista en la cabecera. Los comprobantes fiscales conservan ese campo cuando está informado. La numeración interna persistida se muestra como identificación definitiva.
- En el detalle fiscal, ICL e IDC se presentan debajo del Impuesto interno como componentes de su desglose si existe una única fila de Impuesto interno identificable. Se conservan los importes y bases de cada fila. En los demás casos, las filas se muestran individualmente con sus datos registrados.

En el detalle de una nota de crédito fiscal o interna, **Crédito disponible** y **Aplicaciones** muestran el saldo y el historial. El historial ofrece acceso al comprobante relacionado y permite revertir las aplicaciones individuales habilitadas con el permiso de confeccionar y un motivo. El alta directa desde este detalle se retiró de la interfaz y las aplicaciones se registran desde **Nueva Orden de Pago**, según [Consulta de aplicaciones desde Comprobantes](#consulta-de-aplicaciones-desde-comprobantes). [Reglas y validación en el documento 14](14-Tesoreria-y-Orden-de-Pago.md#22-aplicación-de-notas-de-crédito-a-facturas).

### Documento original asociado

Se reutiliza el criterio visual de dos pestañas del componente existente `DocumentoFacturaPanel`, compartido por Preparación y Revisión del circuito documental. En la consulta individual las pestañas se denominan **Datos registrados** (vista inicial) y **Documento original**. Se muestran cuando hay un documento asociado. Los comprobantes sin documento asociado presentan directamente los datos registrados.

Alternar entre las pestañas permite comparar los datos persistidos con el documento, manteniendo la página y el zoom del visor. Se reutiliza el visor de PDF del navegador y la opción **Ampliar** con `PdfPreviewDialog` cuando sea necesaria. Las imágenes JPG, JPEG o PNG recibidas por SES ya se normalizan al PDF documental final antes de archivarse. Se consulta el archivo empresarial vinculado al comprobante, respetando su contenido original conservado. Se mantiene la consulta individual al cerrar el visor ampliado; desde ambas pestañas se puede volver al listado. Ante un error al abrir el archivo, los datos registrados siguen consultables.

**ACORDADO (24/12/2026, decisión del propietario):** los documentos originales archivados permanecen consultables aunque la empresa tenga deshabilitado el OCR. La lectura se hace a través del comprobante registrado (`GET /api/comprobantes/:id/pdf`), con autenticación y aislamiento empresarial, y sólo entrega el documento vinculado a un comprobante definitivo. La barrera de OCR del circuito operativo (`/api/documentos-compras`) no cambia.

### Secuencia de implementación

**ACORDADA.** La consulta individual, incluido el documento original, precede al diseño específico de Remitos. Se cierra cada microobjetivo con prueba funcional en desarrollo, revisión de Dario y Codex, documentación del resultado y punto seguro cuando se autorice el commit. Claude Code implementa y ejecuta las pruebas dentro del alcance que se apruebe.

| Microobjetivo | Alcance funcional propuesto | Criterio de cierre |
| --- | --- | --- |
| 1. Listado operativo | **Cerrado funcionalmente en desarrollo.** Consulta empresarial de cabeceras definitivas (`GET /api/comprobantes`), filtros, ordenamiento, paginación, recarga, estados visuales de carga/error/vacío y aviso independiente de registraciones pendientes. Reutiliza el catálogo de tipos, componentes SES y acceso a Nuevo comprobante. | Evidencia y límites en el cierre registrado a continuación. |
| 2. Consulta individual de datos registrados | **Cerrado funcionalmente en desarrollo.** Lectura empresarial de un comprobante definitivo por ID (`GET /api/comprobantes/:id`), acción Ver y pantalla individual de datos registrados. | Evidencia y límites en el cierre registrado a continuación. |
| 3. Consulta del documento asociado | **Cerrado funcionalmente en desarrollo.** Pestañas Datos registrados y Documento original; acceso autenticado al PDF empresarial vinculado (`GET /api/comprobantes/:id/pdf`), conservación de página/zoom y Ampliar mediante el visor existente. | Evidencia y límites en el cierre registrado a continuación. La prueba real con un documento originado en imagen queda diferida. |
| 4. Consulta de Remitos | **Cerrado funcionalmente en desarrollo.** Pestaña Remitos, listado (`GET /api/remitos`), consulta individual y documento original cuando existe. | Evidencia y límites en «Consulta de Remitos», más abajo. La visualización del documento sólo se probó con datos simulados. |

En los microobjetivos 1 a 3 se propone reutilizar el modelo y las relaciones existentes sin nuevas tablas ni migraciones, mientras la verificación técnica no revele una necesidad concreta. Las pruebas automatizadas serán focalizadas y proporcionales, con validación funcional sobre datos reales de desarrollo y sin alterar la registración, la reconciliación ni las pruebas ajenas preexistentes. Cualquier decisión adicional de contrato, permisos o diseño se acuerda antes de modificar lo correspondiente.

### Microobjetivo 1 — validación y cierre en desarrollo (24/12/2026)

**Cerrado funcionalmente.** Claude Code implementó el listado y las correcciones de la revisión de Codex. Dario y Codex validaron el flujo real de alta y regreso al listado.

**Comportamiento implementado.** `GET /api/comprobantes` consulta la base de la empresa autenticada, aplica filtros y orden antes de paginar, y devuelve el recuento junto con los pendientes de confirmación para el aviso independiente. El listado usa la misma recarga al pulsar **Actualizar** y cuando una reconciliación parcial resuelve al menos un pendiente. El alta sigue bloqueada si quedan otros pendientes. Si falla esa recarga, la tabla informa el error y permite reintentar. El aviso conserva el resultado de la última consulta satisfactoria.

- La búsqueda por número es exacta. `123` busca el número y `3-123` busca punto de venta y número, con o sin ceros de relleno. Para las notas internas, `tipo_codigo` identifica el formato del alta, con un mínimo de cuatro dígitos en el prefijo y ocho en el número. Los demás tipos conservan la presentación de cinco y ocho dígitos, respectivamente.
- El CUIT se encuentra con o sin guiones. La búsqueda por razón social distingue los acentos. **Este mes** abarca el mes calendario completo.
- Los períodos relativos se recalculan al entrar, buscar, actualizar o reintentar, sincronizando el rango aplicado y los campos visibles cuando corresponde. Ordenar y paginar usan el rango ya aplicado. Se respetan las fechas personalizadas y las ediciones de filtros aún sin buscar.
- Los criterios aplicados se recuerdan en memoria para el mismo usuario y empresa al volver al listado, también desde el menú. Se pierden al recargar el navegador. **Restablecer** vuelve a los filtros iniciales y la primera página, conservando el orden y el tamaño de página.

**Recorrido funcional real en Chrome.** En la empresa **Puma 7 y 50** (`compras_dev`), se aplicaron **Todas las fechas** y **ND Interna Compra**, con orden **Número descendente**. El listado tenía seis resultados. Desde **Nuevo comprobante** se registró una Nota de Débito Interna por **$ 1,00** para **Proveedor de Prueba SA**, con fecha de emisión 24/12/2026 y motivo de prueba funcional. SES confirmó el alta del comprobante **0001-00000005** y regresó automáticamente al listado. Se conservaron ambos filtros y el orden. La nota apareció en la primera fila y el recuento pasó de **6 a 7**, sin pulsar **Actualizar**. La comprobación de sólo lectura confirmó la cabecera ID **91** en `compras_dev`, con `CONFIRMADO` y `NO_REQUIERE`.

**Preparación del entorno.** El acceso local se recuperó tras respaldar y aplicar en `ses_global` los cambios ya versionados `20261216000000_instancias_comerciales` y `20261217000000_distribucion_versiones`, con autorización del propietario. Prisma confirmó que el esquema global quedó al día. Este procedimiento no agregó migraciones al listado ni modificó el esquema de `compras_dev`.

**Validación técnica y límites.** Claude Code informó 38 pruebas focalizadas de frontend aprobadas, 10 de 10 pruebas del listado en backend con PostgreSQL descartable, build y diff correctos. La reconciliación parcial y el cambio de día se ejercitaron en navegador con datos simulados. Codex repitió 38 pruebas en frontend y 19 en backend, todas aprobadas, con cinco pruebas de PostgreSQL descartable omitidas en esa ejecución. La revisión de sólo lectura comprobó el formato de nueve notas internas en `compras_dev`. Permanecen la falla preexistente de aislamiento PostgreSQL real de `comprobantesMultiempresa` y el error preexistente de ESLint por `Layout` sin usar. Se verificó que el registro histórico de tipo Remito ID 13 en `compras_comprobantes` queda excluido, según el alcance acordado.

### Microobjetivo 2 — validación y cierre en desarrollo (24/12/2026)

**Cerrado funcionalmente.** `GET /api/comprobantes/:id` es de sólo lectura y comparte el criterio de comprobantes consultables con el listado. La consulta está acotada a la empresa autenticada. Devuelve 400 ante un ID inválido y 404 si el comprobante no está disponible para esa empresa. Opera sobre el modelo existente y queda separado del procesamiento documental y de Gestión Ventas.

**Recorrido real en Chrome con Dario y Codex.** En **Puma 7 y 50** (`compras_dev`) se abrieron tres comprobantes mediante **Ver**:

| Comprobante | Resultado verificado |
| --- | --- |
| ID 90, Factura A `09001-00000057` | Mostró el artículo, su costo, el IVA y el resumen, con la precisión de los importes registrados. |
| ID 6, Factura A `00001-00000845`, simplificada | Mostró el IVA por alícuota y los demás tributos en ausencia de renglones de artículos. Al volver desde el pie del detalle conservó **Todas las fechas**, **Factura Compra A**, **Total ascendente**, **25 por página** y **página 2 de 2**. |
| ID 91, Nota de Débito Interna `0001-00000005` | Mostró el motivo y el importe de **$ 1,00**. Al volver conservó el filtro **Proveedor de Prueba**, el tipo, el orden y el tamaño de página. |

**Ajustes de la validación.** Claude Code presentó ICL e IDC como desglose del Impuesto interno y ocultó **Período fiscal** para las notas internas de débito y crédito. Codex volvió a abrir el ID 6 en la sesión real y observó **Impuesto interno $ 62.556,21**, con **ICL $ 62.523,00** e **IDC $ 33,21** debajo. En el ID 91 verificó que el período fiscal dejó de aparecer y se conservaron el motivo y el importe.

**Datos disponibles.** La razón social y el CUIT se leen del maestro local vigente. Cada fila tributaria conserva el código y, cuando existe, el rol. La descripción se presenta si hay una coincidencia inequívoca en la configuración tributaria vigente de la empresa. Si no se identifica un nombre, se muestra el código y su importe. Esto conserva los montos históricos aunque el nombre visible sea una referencia actual. Los datos históricos ausentes, como identidad del operador o netos fiscales, se omiten según corresponda. El total y el saldo se muestran con los valores persistidos.

**Validación técnica.** Claude Code informó 17 pruebas de backend aprobadas con PostgreSQL descartable para listado y detalle, build correcto y dos fallas preexistentes en la suite completa de frontend. Codex repitió 30 pruebas de frontend y 22 de backend, todas aprobadas, con nueve pruebas de bases descartables omitidas. Tras los ajustes visuales, Claude Code y Codex ejecutaron la suite focalizada de detalle, con 12 de 12 aprobadas en cada ejecución. Claude verificó el lint del detalle y su prueba sin errores. El lint más amplio conserva el error preexistente de `Layout` sin usar. No se volvió a ejecutar el build tras los dos ajustes visuales.

La consulta del documento asociado quedó para el microobjetivo 3.

### Microobjetivo 3 — validación y cierre en desarrollo (24/12/2026)

**Cerrado funcionalmente**, con aprobación de Dario.

**Comportamiento implementado.** Cuando el comprobante tiene un documento archivado, la consulta individual presenta las pestañas **Datos registrados** (vista inicial) y **Documento original**, con **Ampliar**, reutilizando `DocumentoFacturaPanel` y `PdfPreviewDialog`. Sin documento asociado se muestran directamente los datos, como antes. `GET /api/comprobantes/:id/pdf` es de sólo lectura: el documento lo determina el comprobante consultable de la empresa autenticada, nunca la petición, y no depende de `ocr.habilitado`. La barrera de OCR de `/api/documentos-compras` se conserva. Si el archivo no puede abrirse, los datos registrados siguen disponibles y **Ampliar** queda deshabilitado. No se agregaron tablas, migraciones ni dependencias.

**Validación funcional de Dario en desarrollo.**

| Prueba | Resultado |
| --- | --- |
| Comprobante ID 89 (Factura A `1111-197635`), consulta del PDF real | Aprobada. |
| Alternancia de pestañas, conservación del zoom y ampliación | Aprobadas. |
| Consulta con el OCR deshabilitado | Aprobada. |
| Comprobante ID 91, sin documento asociado | Aprobada. |

**Diferido (aceptado por Dario).** La prueba real con documentos originados en imágenes queda para una futura validación integral.

**Validación técnica.** 18 de 18 pruebas de backend del detalle y del listado con bases PostgreSQL y archivos descartables, que incluyen la exclusión de comprobantes no consultables, el aislamiento entre empresas y el archivo faltante. Tras la unificación de la denominación, la suite completa de frontend dio 1473 de 1475 y la de backend 2994 aprobadas, 20 fallidas y 138 omitidas. Las 2 fallas de frontend son preexistentes y las de backend son la misma cantidad registrada antes de este microobjetivo. ESLint sobre los archivos de la consulta, build y `git diff --check` sin errores. En navegador, con datos y un PDF simulados, se comprobó que la página se conserva al alternar pestañas, el error de un archivo faltante y la vista sin documento.

**Límites.** **Ampliar** abre el visor desde la primera página y con su propio zoom; la página y el zoom se conservan en el visor de las pestañas. Con documento asociado, los datos registrados se desplazan dentro del panel. Al momento de la validación, ID 89 era el único comprobante consultable de `compras_dev` con documento asociado. El archivo faltante sólo se probó con datos simulados.

### Denominación «Importación de comprobantes» (24/12/2026)

**ACORDADO** por Dario. La opción antes visible como «Documentos de Compras» pasa a llamarse **Importación de comprobantes** en el menú, el título de su pantalla, los botones de navegación hacia ella, el aviso de la captura móvil y la descripción del parámetro `ocr.habilitado`. Es un cambio de texto: se conservan la ruta `/documentos-compras`, los nombres internos, los contratos, los permisos y el funcionamiento. Los antecedentes documentales conservan la denominación anterior.

### Consulta de Remitos

**ACORDADO (24/12/2026, decisiones de Dario). Cerrado funcionalmente en desarrollo**, con aprobación de Dario.

- **Comprobantes** tiene dos pestañas: **Facturas y notas**, la inicial, y **Remitos**. El listado y la consulta de comprobantes existentes se conservan.
- El listado de Remitos reutiliza el diseño, los filtros, el ordenamiento y la paginación del listado existente. Columnas: **Emisión**, **Número**, **Proveedor** y **Ver**. Filtros: período de emisión, proveedor y número de remito. No incluye depósito ni importes.
- La consulta individual muestra los datos registrados: proveedor, número, fechas, operador, depósito, artículos, cantidades y observaciones. **Volver al listado** regresa a la pestaña Remitos con sus filtros, orden y paginación.
- El documento original asociado, cuando existe, se consulta con el mismo mecanismo que en comprobantes y sigue disponible con el OCR deshabilitado.
- **Sólo se consultan los remitos confirmados y con stock actualizado.** El alta crea el remito sin stock y lo conserva únicamente si Gestión Ventas confirma la actualización. Los registros históricos sin stock actualizado quedan excluidos, sin modificarlos ni borrarlos (en `compras_dev`, al 24/12/2026, los ID 7 a 10, cargados el 13/07/2026).
- Sólo lectura, sobre la persistencia existente y acotada a la empresa autenticada. El depósito se guarda como identificador: se muestra su nombre actual cuando Gestión Ventas lo informa sin ambigüedad y, si no, **Depósito N.º**. La consulta no depende de Gestión Ventas.

#### Validación y cierre en desarrollo (24/12/2026)

**Validación funcional de Dario en `compras_dev`.**

| Prueba | Resultado |
| --- | --- |
| Listado real de los 9 Remitos definitivos | Aprobado. |
| Consulta del Remito ID 19 (`09001-00000056`, Nanni distribuidora s.a.): operador **De anton, Diego**, depósito registrado (ID 1), artículo `7792710000182` **YERBA AMANDA X500GR**, cantidad **1** | Aprobada. |
| Alternancia entre pestañas y conservación de filtros | Verificadas satisfactoriamente. |
| Cuatro Remitos históricos sin stock actualizado (ID 7 a 10) | Exclusión consensuada; sus registros no se modificaron. |

**Resultados técnicos.** 24 de 24 pruebas de backend (detalle, listado y Remitos) con bases PostgreSQL y archivos descartables, que incluyen exclusiones, aislamiento entre empresas y documento, y 5 de 5 pruebas nuevas de frontend. Suite completa de frontend: 1478 de 1480. Suite completa de backend: 2996 aprobadas, 20 fallidas y 142 omitidas. Las fallas son la misma cantidad que antes de este microobjetivo. Build y `git diff --check` correctos; en ESLint permanece el error preexistente de `Layout` sin usar en `AppRouter.jsx`. No se agregaron tablas, migraciones ni dependencias, y no se modificaron la registración, la integración con WinDev ni el stock.

**Límites.**

- Ningún Remito de `compras_dev` tiene documento asociado y no se encontró en la aplicación ningún paso que vincule un documento a un Remito. La visualización del PDF **sólo pudo probarse con datos simulados**.
- De los 9 Remitos listados, sólo uno registra la identidad del operador; en los demás se muestra **Sin dato**.
- El nombre del depósito es el vigente en Gestión Ventas; las pruebas automatizadas y el recorrido de Claude Code usaron datos simulados.

**PENDIENTE (a evaluar):** la vinculación del documento original durante el ingreso de Remitos. No está diseñada ni autorizada.

### Ampliación acordada de Comprobantes

**Decisión consensuada.** La consulta de Órdenes de Pago y anticipos se incorpora a la pestaña principal de **Comprobantes**, junto con facturas, notas de débito y notas de crédito fiscales e internas. Este diseño reemplaza la propuesta de un historial de pagos independiente. La pestaña **Remitos** conserva su consulta y navegación.

- El listado reúne los comprobantes cronológicamente y reutiliza los filtros de período, proveedor, tipo y número, la paginación y los componentes actuales. **Ver** abre el detalle que corresponde a cada registro. Al volver se conservan los criterios del listado.
- Los comprobantes anulados permanecen consultables, identificados como tales y con la trazabilidad de su anulación. Para facturas y notas se mantiene el criterio de confirmación vigente y el aviso separado para altas pendientes.
- Las aplicaciones de créditos con neto cero se consultan desde los comprobantes involucrados. Desde la aplicación se podrá abrir el detalle del acto conjunto que la registró, para permitir su futura reversión desde ese contexto.
- **Comprobantes** permite localizar y revisar lo registrado. **Cuenta Corriente** muestra saldos, aplicaciones y evolución de la deuda del proveedor. **Tesorería** muestra fondos y movimientos por cuenta financiera. Cada consulta lee sus datos de los registros originales.

**Presentación (decisión consensuada, 31/12/2026).** En la pestaña principal, usar **Fecha**, **Tipo**, **Número**, **Proveedor**, **Total** y **Ver**. La fecha es la de emisión para facturas y notas, y la del pago para órdenes y anticipos. Usar fecha descendente como orden inicial, mantener **Últimos ingresados** como opción y conservar el período inicial de 30 días. El filtro **Tipo** distingue **Orden de Pago** de **Anticipo**. Identificar junto al tipo las **Órdenes de Pago anuladas** y los **Anticipos anulados**, conservando el número, la fecha y el importe registrados.

**Microobjetivo 1 cerrado en desarrollo el 01/01/2027.** Dario aprobó la presentación de la pestaña **Comprobantes** y el recorrido en Chrome con Puma 7 y 50. Se verificaron el listado unificado, los filtros, la paginación, el detalle de la orden de Alberdi y la navegación de Remitos. El caso de neto cero se consultó en el historial de la nota de crédito. Los anticipos y las órdenes anuladas se verificaron en bases descartables. [Validación y cierre en el documento 14](14-Tesoreria-y-Orden-de-Pago.md#294-validación-y-cierre).

#### Consulta de aplicaciones desde Comprobantes

**Microobjetivo 2 cerrado en desarrollo el 01/01/2027.** Las aplicaciones se consultan desde el detalle de las facturas, notas de débito y de crédito fiscales e internas, Órdenes de Pago y anticipos involucrados. El historial permite abrir los comprobantes relacionados y el acto que originó la aplicación. Cuando el acto generó una orden, se abre su detalle. Los actos con neto cero tienen un detalle accesible desde el historial, sin fila propia en Comprobantes ni menú independiente.

El historial conserva las aplicaciones revertidas, con su importe y fecha originales y los datos de reversión disponibles. La consulta mantiene el acceso de lectura por empresa ya acordado para Comprobantes. Los permisos y acciones vigentes de reversión se conservan.

**Decisión reemplazada.** La creación de aplicaciones desde el detalle de una nota de crédito se reemplaza por **Pagos → Nueva Orden de Pago** como única vía operativa en la interfaz, también cuando el importe a pagar sea cero. El detalle conserva crédito disponible, historial y reversión individual ya habilitada. En Chrome se comprobó el acceso al mismo acto de $42,00 desde la factura y la nota de crédito de Alberdi, los enlaces a la orden y a los comprobantes relacionados, y el regreso al listado con los filtros vigentes. [Validación y cierre en el documento 14](14-Tesoreria-y-Orden-de-Pago.md#296-validación-y-cierre-del-microobjetivo-2).

**Microobjetivo 3 cerrado en desarrollo el 02/01/2027.** Los detalles ofrecen **Anular orden**, **Anular anticipo** o **Revertir aplicación de créditos**, según el acto, su estado y los permisos vigentes. Se muestran los efectos antes de confirmar. Si cambia la sesión, la empresa o el operador, la pantalla exige recargar el detalle. En Chrome se validaron la anulación de la orden de Alberdi y la reversión de los $42,00 sin movimientos financieros ni numeración adicional. [Validación y cierre en el documento 14](14-Tesoreria-y-Orden-de-Pago.md#298-validación-y-cierre-del-microobjetivo-3).

### Acceso desde Cuenta Corriente y Composición de saldos

Desde Cuenta Corriente de Proveedores se puede abrir el detalle de un comprobante con saldo vigente. **Volver a Cuenta Corriente** conserva el proveedor y la página. Al abrir el mismo detalle desde **Comprobantes**, **Volver al listado** conserva los filtros de esa consulta. Ambos recorridos se validaron en Chrome. [Validación y cierre en el documento 14](14-Tesoreria-y-Orden-de-Pago.md#305-validación-y-cierre-del-microobjetivo-1).

La pestaña **Cuenta Corriente** incluye operaciones ya saldadas. La orden anulada conserva el Haber del pago y el Debe de la anulación, y ambos movimientos abren el mismo detalle. Al volver se recuperan proveedor, pestaña, período y página. Las dos pestañas usan **Saldo** como encabezado y muestran al pie los totales del conjunto completo, alineados con **Debe**, **Haber** y **Saldo**. [Validación y cierre en el documento 14](14-Tesoreria-y-Orden-de-Pago.md#307-validación-y-cierre-del-microobjetivo-2).

## Alta Inteligente de Artículos — definición futura

Estado: **PREVISTA / NO INICIADA**. Reutilizará la infraestructura documental ya terminada, pero el foco vigente es el cierre administrativo de Compras; su prioridad posterior deberá decidirse explícitamente.

### Sesión de captura y propuesta

Una captura corresponde conceptualmente a **1..N fotografías de un mismo producto**. No se fijan dos imágenes ni frente/dorso obligatorios: envases curvos, reflejos, etiquetas múltiples o packaging complejo pueden requerir más tomas. Las imágenes se analizarán en conjunto para producir una sola propuesta consolidada.

La IA podrá proponer descripción, marca, variedad, presentación, contenido neto, unidad, código de barras visible, fabricante y otros atributos observables. Cada dato debería distinguir su trazabilidad futura:

- `OBSERVADO`: visible o leído en las imágenes;
- `INFERIDO`: deducido, pero no observado inequívocamente;
- `NO_ENCONTRADO`: no pudo obtenerse.

No se define todavía el JSON ni porcentajes obligatorios de confianza. Rubro/subrubro, tratamiento IVA, impuestos internos, familias de precios, utilidades, relaciones comerciales y otros parámetros internos no deben tratarse como verdad por reconocimiento visual; sólo podrán sugerirse y deberán resolverse mediante reglas, datos maestros o revisión humana.

### Revisión y alta

La IA no crea artículos automáticamente:

```text
fotografías → análisis IA → propuesta → FORM web → revisión/corrección
→ confirmación explícita → DTO de alta → Node → gestionCompras_API → HFSQL
```

El FORM futuro utilizará como referencia funcional el ABM de Artículos de WinDev: campos maestros, conceptos, obligatoriedad, validaciones, reglas y relaciones necesarias. Podrá mejorar la experiencia con SES Design System y no deberá copiar visualmente la ventana WinDev 1:1.

La propuesta IA y el comando de alta son contratos conceptualmente distintos. La primera puede incluir observaciones, inferencias, ausencias, evidencias y ayudas de UX; el segundo contendrá únicamente datos revisados y aceptados para crear un artículo válido. No se enviará el JSON bruto de OpenAI directamente a WinDev.

### Maestro y desacoplamiento

WinDev/HFSQL continúa siendo la fuente maestra de Artículos. SES Compras no se convierte en un segundo maestro. React interactuará conceptualmente con una operación Node, y Node orquestará la creación mediante `gestionCompras_API`. Esta frontera permitirá cambiar en el futuro la implementación del maestro sin rediseñar todo el flujo visual. No existe todavía ese endpoint ni su contrato definitivo.

`compras_articulos_cache` no es fuente maestra, no participa en búsquedas operativas actuales y continúa reservada principalmente para OCR/Importación Inteligente y matching. Alta Inteligente no escribirá directamente el maestro en esa tabla.

### Código de barras y Góndola

Para identificar un artículo existente, la lectura EAN/UPC puede ejecutarse directamente en el frontend móvil sin IA visual: cámara → lector → código → búsqueda → WinDev/HFSQL. `@zxing/browser` es solamente un candidato técnico inicial sujeto a pruebas físicas en Android/iOS.

La futura **Consulta/Auditoría en Góndola** es un proceso separado: escaneo rápido, identificación y consulta de precio o stock. Tampoco debe confundirse con Documentos de Compras, cuyo OCR mantiene las reglas de matching anteriores y no exige código de barras porque las facturas normalmente no lo informan.
