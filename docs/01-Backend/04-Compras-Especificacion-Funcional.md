# Compras — Especificación funcional

## Notas de Débito sin artículos

Estado: ✅ Implementado y validado para Nota de Débito fiscal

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

- No lleva artículos.
- Requiere motivo.
- Requiere un importe total mayor que cero.
- Debe utilizar numeración interna automática cuando esa funcionalidad se implemente.

Continúan pendientes la numeración interna automática y la validación funcional completa de la Nota de Débito interna.

### Validación funcional realizada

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
