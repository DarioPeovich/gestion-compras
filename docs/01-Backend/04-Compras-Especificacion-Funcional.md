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

### Numeración automática

La tabla `compras_formularios` administra la numeración por la combinación:

```text
puesto_emision_id + comprobante_tipo_id
```

Cada formulario mantiene `prefijo_nro`, `ultimo_numero` y su estado activo o inactivo.

El backend:

- obtiene el puesto desde `COMPRAS_PUESTO_EMISION_ID`;
- no utiliza `sucursalId` como puesto de emisión;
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

Las pruebas automáticas cubren secuencias independientes, concurrencia real, rollback, formulario inexistente o inactivo, configuración inválida del puesto, motivo vacío, importe cero o negativo y rechazo de artículos.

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

La necesidad de identidad y autenticación surgió durante el diseño del portal y la captura móvil del Repositorio Documental. La infraestructura WinDev para vincular GroupWare con un futuro usuario SES está preparada, pero siguen pendientes:

- modelo o tabla de usuarios SES;
- autenticación y login SES;
- eventual acceso desde WinDev;
- roles y permisos SES;
- eventual desvinculación de identidades.

No se define en esta etapa el diseño físico de usuarios ni se presenta identidad como un módulo prioritario separado de Infraestructura Documental.
