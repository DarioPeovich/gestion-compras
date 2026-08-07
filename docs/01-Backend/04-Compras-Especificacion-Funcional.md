# Compras — Especificación funcional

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
