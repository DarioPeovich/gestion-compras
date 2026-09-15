# NuevoComprobante — flujo funcional y contrato OCR/Review

**Estado:** vigente  
**Actualización:** 15/09/2026  
**Alcance:** ingreso manual y precarga desde Documentos de Compras hasta la registración

## 1. Propósito

`NuevoComprobante` es el formulario de validación operacional y fiscal previo al alta. Puede iniciarse vacío o recibir una precarga construida por el circuito OCR/Review, pero no interpreta PDFs, no resuelve matching y no es un segundo motor OCR.

La frontera funcional es:

```text
Review OCR                         NuevoComprobante
interpreta el documento           valida el comprobante a registrar
resuelve identidad y artículos    permite correcciones fiscales finales
confirma cantidades y economía    controla datos operativos y side-effects
resuelve el pie documental        construye el payload de registración
```

## 2. Modos de entrada

### Ingreso manual

El operador selecciona categoría, tipo y proveedor y completa los datos aplicables. Para Facturas y Notas de Crédito puede usar modo `detallado` o `simplificado`. Remitos y documentos sin artículos poseen flujos específicos.

### Ingreso desde OCR/Review

El recorrido vigente es:

```text
PDF → extracción OCR v2 → resolución/revisión → guardar revisión
    → adaptador → datosIniciales + documentoId → NuevoComprobante
    → POST /api/comprobantes/registrar → documento PROCESADO
```

Review formula decisiones de negocio al operador y construye la representación técnica. La interfaz funcional de interpretación económica pregunta por la columna de precio, su magnitud y si existe descuento como importe o porcentaje; el operador no necesita editar tokens ni un AST.

El adaptador entrega una precarga genérica con:

- categoría y tipo SES resuelto;
- `proveedorId` y ficha `proveedorSeleccionado`;
- punto de venta, número, fecha de emisión, vencimiento y período fiscal operativo;
- líneas independientes, cantidades SES confirmadas, precios, IVA e impuestos unitarios;
- filas del IVA fiscal confirmado;
- ICL, IDC e Impuesto Interno del pie;
- tributos adicionales resueltos con identidad y rol;
- referencias estructurales, incluido `TOTAL_COMPROBANTE` cuando existe;
- `totalManual`, que representa el Total impreso;
- `actualizarStock = false` como decisión inicial segura.

La precarga no modifica artificialmente el documento OCR persistido. Para una Factura fiscal sin vencimiento documental, el adaptador operativo usa la fecha de emisión válida como vencimiento; una fecha de vencimiento explícita conserva prioridad. Si la emisión tampoco es válida, permanece la validación del operador.

La ficha de proveedor y su ID se hidratan juntos. `SESProveedorSection` mantiene su propio texto de búsqueda inicializado desde `proveedorSeleccionado.razon_social`; el operador puede borrar, buscar, reemplazar o actualizar el catálogo sin cambiar la identidad hasta seleccionar otra ficha.

## 3. Retorno a Review

Desde `/documentos-compras/:id/ingresar`, `Volver a revisión` navega nuevamente a la revisión del mismo documento. Al continuar otra vez, el servicio vuelve a obtener la revisión persistida y reconstruye la precarga; no depende de conservar el estado efímero de `NuevoComprobante`.

Review conserva resoluciones persistidas que no dependen del dato corregido. Los cambios que sí invalidan dependencias —por ejemplo proveedor, artículo, magnitud económica o semántica de cantidad— reabren solamente los controles afectados. La navegación al ingreso exige documento `PENDIENTE`, `listoParaRegistrar = true`, revisión persistida y completa, y ausencia de cambios locales sin guardar.

## 4. Dos verdades deliberadamente separadas

### Verdad operativa/económica de líneas

Las líneas conservan la representación necesaria para:

- cantidad SES y stock;
- precio costo y su eventual actualización;
- actualización del código proveedor-artículo;
- IVA calculado desde artículos como referencia;
- Impuesto Interno unitario o ICL/IDC unitarios;
- controles de coherencia y conciliación.

El backend no confía en importes derivados enviados por React: normaliza a seis decimales y recalcula `importe_linea`, IVA e impuestos de cada línea.

### Verdad fiscal/documental

El pie confirmado expresa lo informado por la factura:

- neto fiscal;
- IVA fiscal;
- Impuesto Interno fiscal;
- apertura ICL/IDC cuando corresponde;
- percepciones y otros tributos;
- Total impreso.

En `modo_ingreso = detallado` o `simplificado`, esta verdad alimenta la cabecera, el detalle fiscal de IVA, el detalle global de tributos, el total, el saldo y la cuenta corriente. La conciliación entre líneas y pie es un control: una diferencia legítima no se corrige deformando cantidades, costos ni impuestos unitarios.

## 5. Modo detallado

El modo detallado contiene artículos o conceptos manuales. Cada modificación de cantidad, precio, IVA o impuestos unitarios recalcula la línea mediante `decimal.js` y mantiene seis decimales internos.

Las filas de IVA y los tributos del pie se proponen inicialmente desde los artículos. Permanecen sincronizados mientras no haya intervención fiscal. Una edición del operador, o un valor fiscal proveniente de OCR marcado mediante `pieFiscalOrigen`, protege ese concepto frente a recálculos posteriores.

Los textos `Calculado:` muestran la reconstrucción operativa como referencia. No sustituyen los valores fiscales editables.

## 6. Modo simplificado

No requiere detalle de artículos. El operador carga directamente filas de IVA y conceptos fiscales. Al editar base o alícuota, SES propone el IVA redondeado a tres decimales. Si el operador edita el importe de IVA, ese valor queda intervenido y cambios posteriores de base o alícuota no lo pisan.

Como no existen artículos, el modo simplificado no puede distinguir con certeza un comprobante mixto. Conserva la regla histórica:

- si ICL o IDC es positivo, Impuesto Interno se deriva como `ICL + IDC`;
- si ambos son cero, Impuesto Interno es independiente.

## 7. Artículos y líneas repetidas

Un mismo artículo puede aparecer en varias líneas por promociones, bonificaciones, precios distintos, unidades sin cargo o descuentos parciales. Las líneas no se consolidan y todas participan en cantidad, stock, impuestos y cálculo operativo.

Por artículo puede haber como máximo una línea con `Actualizar precio costo`. El cambio entre líneas es atómico. La línea elegida debe tener precio positivo y, cuando existen precios positivos distintos, superar el 10 % del mayor precio positivo del grupo. Esta selección no altera cantidades, impuestos ni totales.

Los conceptos manuales usan la identidad técnica `hfsql_articulos_id = -99`: participan en neto e IVA, pero no en stock, actualización de costo, actualización de código proveedor-artículo ni integración de artículos con WinDev.

## 8. IVA fiscal

Cada fila contiene `iva_tipo_id`, alícuota, base imponible e importe. En detallado, la propuesta proviene de agrupar líneas por tipo y alícuota. En simplificado, la fila es entrada primaria.

Ejemplo funcional:

```text
Base informada: 10000.300
IVA 21 % propuesto: 2100.063
IVA corregido por el operador: 2100.010
```

Después de la corrección, `2100.010` es el IVA fiscal que viaja en `iva_detalle_manual` y se persiste; la reconstrucción desde artículos continúa disponible como referencia.

## 9. Impuesto Interno, ICL e IDC

La clasificación operacional utiliza exclusivamente `es_combustible`; no se infiere por importes.

### Combustible puro

ICL e IDC son editables en el pie. Impuesto Interno es derivado y de sólo lectura:

```text
Imp.Interno = ICL + IDC
```

Editar ICL o IDC recompone inmediatamente Impuesto Interno. El Total incorpora Impuesto Interno una sola vez; ICL e IDC son su apertura y no se adicionan otra vez.

Caso manual validado:

```text
Neto fiscal 18692.500 + IVA 3925.425
ICL 3066.000 + IDC 360.000 → II 3426.000
ICL 3066.500 + IDC 360.000 → II 3426.500 → Total 26044.425
ICL 3066.500 + IDC 360.200 → II 3426.700 → Total 26044.625
```

### No combustible

En líneas, ICL e IDC se fuerzan a cero y el Impuesto Interno unitario es independiente. En el pie, el Impuesto Interno fiscal puede editarse y prevalece para la registración fiscal.

### Mixto

Existe cuando hay al menos un combustible y una línea no combustible con Impuesto Interno positivo:

```text
II total = ICL + IDC + componente II no combustible
residual no combustible = II total - ICL - IDC
```

Editar ICL o IDC preserva el residual y recompone II total. Editar II total redefine el residual. `II total < ICL + IDC` produce un error inmediato y bloquea la registración.

## 10. Tributos y roles

`tributosSubTablaID`/`tributo_id` identifica el tributo; `tributosRolesID`/`tributos_roles_id` identifica su rol. El catálogo vigente expone:

| ID | Rol |
| --- | --- |
| 1 | Impuesto |
| 2 | Percepción |
| 3 | Retención |

Impuesto y Percepción positivos participan del Total. Retención no participa del Total visual y backend rechaza actualmente su registración. Los tributos resueltos conservan identidad, rol e importe; no se infieren por el texto observado.

Para evitar duplicaciones, no se suma como adicional un tributo ya representado en líneas ni ICL/IDC como apertura. Impuesto Interno, IIBB y Municipal tampoco se duplican si ya están representados por sus campos específicos. En OCR v2 los demás tributos viajan en `tributos`; el contrato histórico manual puede usar `percepciones`, pero ambos no pueden coexistir en un mismo payload.

## 11. Total, Total impreso y Diferencia

La UI usa deliberadamente vocabulario operativo sencillo:

```text
Total
Total impreso
Ingrese el total impreso en la factura.
Diferencia
```

`Total` es la suma de los conceptos fiscales actualmente cargados:

```text
Neto de filas IVA
+ IVA fiscal
+ Impuesto Interno fiscal
+ IIBB y Municipal específicos
+ tributos adicionales aplicables de rol Impuesto o Percepción
```

ICL e IDC no se suman aparte del Impuesto Interno. Los solapamientos conocidos y los tributos representados en líneas se excluyen.

`Total impreso` es `totalManual`: el importe final de la factura. En OCR se precarga desde el concepto estructural `TOTAL_COMPROBANTE` y, como fallback documental del adaptador, desde `totalesExtraidos.total`; continúa editable.

```text
Diferencia = Total impreso - Total
```

La diferencia es sólo un control visual. El umbral `0,05` cambia su color entre verde y ámbar, pero no bloquea, no genera un ajuste, no viaja en el payload y no se persiste. No existe el fallback silencioso `totalManual > 0 ? totalManual : totalCalculado`: para Facturas y Notas de Crédito, en detallado o simplificado, Total impreso debe ser finito y mayor que cero y es el `total` enviado.

Remitos salen por su validador y endpoint propios y no presentan total fiscal. Notas de Débito fiscales y notas internas sin artículos usan `importeTotal`, no `totalManual`.

## 12. Precisión y conciliación de Review

La autoridad monetaria backend usa `decimal.js`, escala de seis decimales y `ROUND_HALF_UP`. La UI presenta habitualmente tres decimales y el toast final dos, sin reducir la precisión persistida.

`ajuste_precision_neto` es exclusivamente un ajuste de una línea cuando existe un neto documental objetivo:

```text
importe_linea = cantidad × precio_costo + ajuste_precision_neto
```

No ajusta impuestos, no es descuento y no absorbe diferencias globales. Editar cantidad o precio lo reinicia. No existe un ajuste equivalente general para Impuesto Interno.

La conciliación OCR/Review usa controles independientes de neto, IVA, tributos de línea, total y totales impresos. Para los patrones V1 seguros de precio sin descuento y precio con descuento porcentual, deriva la incertidumbre desde la escala impresa:

```text
incertidumbre unitaria = 0,5 × 10^(-escala)
tolerancia neto línea = multiplicador de magnitud × incertidumbre × (1 - DTO/100)
tolerancia IVA = tolerancia neto × alícuota/100 + 0,005
```

Soporta `UNITARIO_SES`, `UNITARIO_DOCUMENTAL` cuando la cantidad documental es inequívoca y `TOTAL_LINEA` sin multiplicar por cantidad. La tolerancia de Total compone neto, IVA y tributos; los totales impresos conservan `0,01`. Patrones no reconocidos usan el fallback estricto `0,01 × cantidad de líneas`; no existe propagación genérica de AST.

## 13. Contrato técnico de interpretación económica OCR v2

Una regla de precio `EXPRESION` versión 1 es una secuencia alternada de operandos y operadores. Los operandos vigentes son:

- `COLUMNA`: valor monetario con `magnitudValor` `UNITARIO_DOCUMENTAL`, `UNITARIO_SES` o `TOTAL_LINEA`;
- `COLUMNA_ESCALAR`: dato sin normalización monetaria, por ejemplo DTO = 4;
- `CONSTANTE`: decimal canónico;
- `OPERADOR`: `+`, `-`, `*` o `/`.

El evaluador resuelve primero multiplicación/división y luego suma/resta. No hay token de paréntesis: la precedencia representa los patrones vigentes. Ejemplos:

```json
{
  "version": 1,
  "tipo": "EXPRESION",
  "tokens": [
    { "tipo": "COLUMNA", "encabezado": "P.UNIT", "magnitudValor": "UNITARIO_DOCUMENTAL" },
    { "tipo": "OPERADOR", "valor": "-" },
    { "tipo": "COLUMNA", "encabezado": "BONIF.", "magnitudValor": "UNITARIO_DOCUMENTAL" }
  ]
}
```

```json
{
  "version": 1,
  "tipo": "EXPRESION",
  "tokens": [
    { "tipo": "COLUMNA", "encabezado": "PRECIO", "magnitudValor": "UNITARIO_SES" },
    { "tipo": "OPERADOR", "valor": "-" },
    { "tipo": "COLUMNA", "encabezado": "PRECIO", "magnitudValor": "UNITARIO_SES" },
    { "tipo": "OPERADOR", "valor": "*" },
    { "tipo": "COLUMNA_ESCALAR", "encabezado": "DTO" },
    { "tipo": "OPERADOR", "valor": "/" },
    { "tipo": "CONSTANTE", "valor": "100" }
  ]
}
```

El primer contrato representa Lincoln (`P.UNIT - BONIF.`); el segundo representa WINEROD (`PRECIO - PRECIO × DTO / 100`). Las reglas efectivas pueden provenir de una configuración activa del proveedor o de la decisión transitoria de Review; las aceptadas quedan en `interpretacionEconomicaConfirmada` del documento. El evaluador determinista produce propuestas y el operador acepta o corrige; React no evalúa la economía ni este flujo crea automáticamente una nueva regla maestra del proveedor.

## 14. Payload y persistencia

`NuevoComprobante` envía `POST /api/comprobantes/registrar`. Para comprobantes con pie confirmado incluye, entre otros:

- cabecera, `subtotal` fiscal, `total` impreso, `fecha_vto` y `periodo_fiscal`;
- `items` operativos con cantidad, precio costo, ajuste, IVA e impuestos unitarios;
- `iva_detalle_manual` fiscal;
- `pie_otros` fiscal;
- `tributos` con identidad y rol, o el contrato legado `percepciones`;
- decisiones de stock, costo y código proveedor-artículo;
- `documento_id` cuando el origen es documental.

Backend persiste:

- `compras_comprobantes`: proveedor, tipo, numeración, fechas, período, subtotal fiscal, Total impreso como `total`, el mismo importe inicial como `saldo`, estado e integración;
- `compras_comprobantes_detalle`: líneas recalculadas, incluido `ajuste_precision_neto` e impuestos operativos;
- `compras_comprobantes_iva_detalle`: filas fiscales confirmadas;
- `compras_comprobantes_tributos_detalle`: ICL, IDC e Impuesto Interno fiscales positivos y tributos adicionales con rol;
- `compras_cc_movimientos`: para comprobantes fiscales, débito o crédito por el Total impreso según el factor del tipo;
- `compras_documentos`: vínculo y transición `PENDIENTE → PROCESADO` dentro de la misma transacción PostgreSQL.

El toast usa `data.comprobante.total`, es decir, el total que backend confirmó y persistió; sólo su presentación se formatea a dos decimales.

## 15. Side-effects WinDev/HFSQL

La registración genera `operacionID` e invoca `POST /apicompras/comprobantes/actualizar-articulos-stock` únicamente cuando hay artículos reales y al menos una de estas decisiones está activa:

- actualizar stock;
- actualizar algún precio de costo;
- actualizar algún código proveedor-artículo.

El payload WinDev usa valores operativos de artículo: cantidad, precio costo, flags de actualización, códigos e impuestos unitarios. Los conceptos `-99` se excluyen. Si no se requiere integración, `operacion_id = null` y `estado_integracion = NO_REQUIERE`.

Una respuesta aplicada deja `APLICADA`; una respuesta incierta conserva `PENDIENTE` y HTTP 202. WinDev es idempotente por `operacionID`, pero PostgreSQL y HFSQL no forman una transacción distribuida. No debe asumirse un efecto HFSQL sólo porque la persistencia PostgreSQL haya concluido.

## 16. Evidencia WINEROD

El primer E2E real de WINEROD validó la separación entre líneas y pie:

| Dato | Valor |
| --- | ---: |
| Proveedor | WINEROD SRL |
| Factura | A 0014-00094172 |
| Documento OCR | `4579e987-bce4-4cd4-98ae-80695e8168ca` |
| Neto fiscal | 213573.10 |
| IVA fiscal | 44850.35 |
| Impuesto Interno fiscal | 12227.30 |
| Percepción IVA | 6407.19 |
| Total / saldo / cuenta corriente | 277057.90 |

Las siete líneas operativas reconstruyen un Impuesto Interno de 12225.60; el pie fiscal informa 12227.30. El modelo persiste ambos en sus dominios correspondientes sin repartir los 1.70 entre unitarios. Las pruebas automatizadas reproducen la persistencia fiscal/operativa y la conciliación WINEROD: tolerancias `0.686400` para neto, `0.149144` para IVA y `0.905544` para total, con estado `CONCILIADA` y control estricto de totales impresos.

## 17. Limitaciones conocidas

- Neto no gravado y exento todavía no poseen filas fiscales editables específicas en `NuevoComprobante`.
- El modo simplificado no puede identificar comprobantes mixtos por ausencia de artículos.
- La tolerancia derivada de Review cubre patrones V1 conocidos; no es un propagador genérico de expresiones.
- Retenciones no están soportadas para registración.
- No existe reserva previa del documento por operador; el cierre condicionado protege la escritura final.
- La inferencia económica integral mediante IA sigue siendo futura: IA podrá proponer una estructura, el evaluador determinista deberá verificarla y el operador aceptarla o corregirla.
- El cambio de modo detallado/simplificado todavía usa `window.confirm`.

## 18. Referencias de implementación

- `frontend/src/components/comprobantes/NuevoComprobante.jsx`
- `frontend/src/components/comprobantes/SESResumenSection.jsx`
- `frontend/src/components/comprobantes/nuevoComprobanteCalculosVisuales.js`
- `frontend/src/components/comprobantes/nuevoComprobantePrecarga.js`
- `frontend/src/services/adaptadorDocumentoComprobante.js`
- `frontend/src/components/documentos/RevisionDocumentoComprasPage.jsx`
- `backend/src/services/evaluadorEconomicoDocumentoComprasService.js`
- `backend/src/services/resolucionEconomicaRevisionDocumentoComprasService.js`
- `backend/src/services/calculoComprobanteComprasService.js`
- `backend/src/controllers/comprobantes.controller.js`
- [Especificación funcional de Compras](../01-Backend/04-Compras-Especificacion-Funcional.md)
- [Integración Node–WinDev](../01-Backend/05-Integracion-Node-WinDev.md)
