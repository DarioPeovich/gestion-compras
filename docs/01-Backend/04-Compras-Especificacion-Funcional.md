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

Estado: arquitectura conceptual y próximos diseños; no implementado.

Esta etapa busca recibir documentos, extraer información estructurada, asistir la equivalencia de artículos y precargar `NuevoComprobante` para revisión del operador. OCR es una capacidad del flujo y no representa por sí solo toda la arquitectura.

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
precarga de NuevoComprobante
```

No existe todavía diseño físico definitivo de la entidad Documento, tablas, almacenamiento, estados, mecanismos de captura, QR, portal móvil ni bandeja de documentos pendientes.

### Reglas de matching

1. Si el comprobante informa código de artículo del proveedor, `proveedorId + codigoProveedor` es la fuente de verdad.
2. Si no existe `codigoProveedor`, se utiliza `proveedorId + descripcionNormalizada` contra los mapeos aprendidos.
3. Si tampoco existe un mapeo aprendido, se realiza una búsqueda aproximada sobre la caché de artículos para ofrecer candidatos al operador.
4. El código de barras no es criterio inicial para OCR de compras porque normalmente no aparece en las facturas de proveedor.
5. IA/OCR tiene como responsabilidad principal la extracción estructurada.
6. La equivalencia entre el artículo informado y el artículo SES es una decisión de SES; la IA no es fuente de verdad para esa decisión.
7. Las equivalencias confirmadas por el operador podrán alimentar un mecanismo de aprendizaje o mapeo para futuras importaciones.

### Identidad como prerrequisito de captura

La necesidad de identidad y autenticación surgió durante el diseño del portal y la captura móvil. Ya están operativos `SES_GLOBAL`, empresas, usuarios, sesiones, autenticación backend/frontend, recuperación de sesión, invalidación global ante `401`, `req.auth`, `req.contextoEmpresa` y `req.prismaEmpresa`. También están terminados el CRUD global de empresas y usuarios por `ADMIN_SES` y la administración aislada de usuarios de la propia empresa por `ADMIN_EMPRESA`. Permanecen pendientes permisos granulares, recuperación/reset de contraseñas, auditoría administrativa completa, provisioning y la eventual vinculación operativa desde WinDev mediante `idExternal`, campo que aún no existe en `ses_usuarios`.

## Alta Inteligente de Artículos — definición futura

Estado: **PREVISTA / NO INICIADA**. No es la próxima funcionalidad: la autenticación/sesión ya fue completada y primero corresponde Documentos de Compras. Al completar Documentos se decidirá si avanzar con Alta Inteligente o cerrar antes el circuito administrativo de Compras.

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
