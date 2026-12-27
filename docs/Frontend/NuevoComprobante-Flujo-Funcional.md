# NuevoComprobante — flujo funcional y contrato OCR/Review

**Estado:** vigente  
**Actualización:** 11/10/2026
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

Review formula decisiones de negocio al operador y construye la representación técnica. Precio de costo es una interpretación obligatoria: la interfaz pregunta por la columna de precio y su magnitud. Si existe descuento documental permite interpretarlo como importe o porcentaje; si no existe esa columna, puede derivar una propuesta operativa sin bonificación, distinguida visualmente de una confirmación humana. El operador no necesita editar tokens ni un AST. Las columnas `TRIBUTO_LINEA` se completan en el Paso 2 con destino `IMP_INTERNO`/`ICL`/`IDC` y magnitud documental.

La rigurosidad de líneas y artículos se mantiene separada de la resolución del pie. Para continuar, debe existir una única resolución confirmada de `TOTAL_COMPROBANTE`. `INFORMACION_ADICIONAL` representa evidencia documental conocida que no se registra. El Wizard V2 exige clasificar explícitamente toda fila del pie con importe distinto de cero; una fila sin resolver o `INFORMACION_ADICIONAL` no se transporta como componente fiscal. `NuevoComprobante` realiza el cierre fiscal final asistido.

El documento sale de Review cuando todas las líneas `ARTICULO` tienen resolución económica completa —incluido Precio de costo—, todo hecho económico material independiente del pie está resuelto y el Total Final Documental está confirmado; `INFORMACION_ADICIONAL` y los importes cero no bloquean. Una conciliación económica `NO_CONCILIADA` con `DIFERENCIA_DOCUMENTAL` es advertencia y no bloquea por sí sola. La diferencia se trata en `NuevoComprobante` y en el registro con el control Total SES / Total Final Documental.

Al confirmar la Sábana, Review materializa automáticamente las propuestas económicas completas e inequívocas que todavía no poseen `resolucionEconomica`. La resolución conserva la procedencia calculada (`REGLA_PROVEEDOR`, documento, maestro o evaluador, según corresponda) y no se rotula como decisión del operador. Las propuestas ambiguas o incompletas permanecen pendientes y no habilitan la adaptación a `NuevoComprobante`.

**Descuentos comerciales asociados (IA contextual).** En un documento V2 verificado con renglones `CONCEPTO` negativos, el paso de Precio de costo permite, sólo por acción explícita del operador y para empresas habilitadas, analizar con IA qué renglones negativos pertenecen a cada artículo. La IA únicamente propone; SES verifica determinísticamente cobertura, roles, huellas, importes, alícuotas, regla y costos, y sólo una respuesta RESUELTA, sin requerimiento global de operador y completamente verificable puede aplicarse. **Aplicar propuesta** incorpora de forma atómica la relación (`interpretacionDescuentosConfirmada`), la regla `PRECIO_COSTO` canónica `NETO_LINEA [TOTAL_LINEA] − Descuento comercial asociado [TOTAL_LINEA]` y los costos calculados por el evaluador SES. La columna «Descuento comercial asociado» y el neto descontado existen sólo en una vista derivada en memoria y nunca se persisten; al reabrir la revisión se reconstruyen. Los renglones absorbidos permanecen en `datos.lineas` como evidencia, pero no son obligaciones económicas independientes ni ítems del comprobante: el adaptador a `NuevoComprobante` los omite y usa `valorUnitarioSesConfirmado` de cada artículo. Las advertencias de la IA se muestran en la interpretación confirmada sólo durante la sesión de revisión y no se persisten. **Descartar interpretación** elimina la relación y evita reglas sintéticas huérfanas. No hay lógica específica por proveedor. Contrato y operación: [Compras — Especificación funcional](../01-Backend/04-Compras-Especificacion-Funcional.md) y [Operación, despliegue y pruebas](../01-Backend/06-Operacion-Despliegue-Pruebas.md).

El adaptador entrega una precarga genérica con:

- categoría y tipo SES resuelto;
- `proveedorId` y ficha `proveedorSeleccionado`;
- punto de venta, número, fecha de emisión, vencimiento y período fiscal operativo;
- líneas independientes, cantidades SES confirmadas, precios, IVA e impuestos unitarios;
- filas del IVA fiscal confirmado; si el documento informa una única fila de IVA sin alícuota impresa, la alícuota se completa desde los renglones gravados ya resueltos sólo cuando todos determinan un único tipo de IVA, conservando el importe documental y su base (o `netoGravado` si falta). No se infiere por `importe / base`, no se sustituye el IVA documental por el calculado desde artículos y `ivaExtraido.alicuota` sigue en `null`. Con alícuotas distintas o sin renglones gravados, la precarga falla con `IVA_ALICUOTA_NO_DETERMINABLE`. Si existen varias filas IVA, una fila cero sin base usa base cero y una fila material sin base falla con `IVA_BASE_NO_DETERMINABLE`; el neto gravado no se replica sobre cada fila;
- ICL, IDC e Impuesto Interno del pie;
- tributos adicionales resueltos con identidad y rol;
- la referencia estructural obligatoria y canónica `TOTAL_COMPROBANTE`;
- `totalManual`, que representa el Total Final Documental;
- `actualizarStock = false` como decisión inicial segura.

La precarga no modifica artificialmente el documento OCR persistido. Para una Factura fiscal sin vencimiento documental, el adaptador operativo usa la fecha de emisión válida como vencimiento; una fecha de vencimiento explícita conserva prioridad. Si la emisión tampoco es válida, permanece la validación del operador.

La ficha de proveedor y su ID se hidratan juntos. `SESProveedorSection` mantiene su propio texto de búsqueda inicializado desde `proveedorSeleccionado.razon_social`; el operador puede borrar, buscar, reemplazar o actualizar el catálogo sin cambiar la identidad hasta seleccionar otra ficha.

## 3. Retorno a Review

Desde `/documentos-compras/:id/ingresar` (ingreso de Review V2, sólo en DEV desde la Etapa 7), `Volver a revisión` navega nuevamente a la revisión del mismo documento. Al continuar otra vez, el servicio vuelve a obtener la revisión persistida y reconstruye la precarga; no depende de conservar el estado efímero de `NuevoComprobante`.

Review conserva resoluciones persistidas que no dependen del dato corregido. Los cambios que sí invalidan dependencias —por ejemplo proveedor, artículo, magnitud económica o semántica de cantidad— reabren solamente los controles afectados. La navegación al ingreso exige documento `PENDIENTE`, `listoParaRegistrar = true`, revisión persistida y completa, y ausencia de cambios locales sin guardar.

El nombre histórico `listoParaRegistrar` en esta frontera significa que Review tiene información suficiente para construir de forma segura la precarga: como mínimo, artículo SES identificable, Cantidad SES determinable y Precio Unitario SES utilizable para cada línea `ARTICULO`, además de encabezado suficiente y Total Final Documental inequívoco. No significa que el comprobante ya esté registrado ni garantiza por sí solo todos los controles que ejecutan `NuevoComprobante` y `POST /api/comprobantes/registrar`. Una evolución futura puede separar explícitamente `puedePrecargarNuevoComprobante` de `listoParaRegistrarComprobante`; este cierre no renombra el contrato vigente.

Review no es otro `NuevoComprobante`: resuelve lo necesario para trasladar una verdad documental y operativa utilizable. Una derivación completamente determinística basada en decisiones ya tomadas puede materializarse automáticamente conservando su procedencia; una inferencia OCR/IA no se convierte por eso en decisión del operador. Lo que no sea esencial para construir la precarga puede permanecer como asistencia o advertencia y completarse en `NuevoComprobante` cuando el contrato vigente lo admita de forma segura.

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

## 11. Total SES, Total Final Documental y Diferencia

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

El campo visible `Total impreso` contiene `totalManual` y representa el **Total Final Documental**: el importe final confirmado de la factura y la autoridad documental. En OCR v2 se precarga desde el único concepto estructural `TOTAL_COMPROBANTE` confirmado; al registrar, backend exige que el valor enviado coincida con ese total canónico y rechaza discrepancias manipuladas.

```text
Diferencia = Total Final Documental - Total SES
```

Cuando existe un Total SES reconstruido independientemente, backend clasifica la diferencia absoluta con Decimal y comparación exacta:

| Condición | Clasificación | Resultado |
| --- | --- | --- |
| `diferencia <= 0,05` | `AUTOMATICA` | Visible; no requiere aceptación. |
| `diferencia > 0,05` y `diferencia <= 1%` del valor absoluto documental | `REQUIERE_ACEPTACION` | Exige aceptación explícita del operador. |
| `diferencia > 1%` | `BLOQUEADA` | Sin override, POST ni registro. |

El porcentaje decisorio no es el porcentaje visual redondeado. Backend es autoridad; frontend replica la clasificación únicamente para UX. El Total Final Documental se envía como `total` y gobierna cabecera, saldo y cuenta corriente; el Total SES se conserva como snapshot económico/fiscal de control. Nunca se alteran líneas, impuestos o totales para ocultar la diferencia.

La banda intermedia puede agregar `acepta_diferencia_calculo: true` al payload como intención de aceptación. Frontend no envía UUID ni timestamp: backend toma la identidad de `req.auth.usuarioId` y genera la fecha. En banda automática no se persiste aceptación aunque llegue una intención innecesaria; la banda bloqueada se rechaza aun si se intenta aceptar.

El control no se fabrica cuando no existe una reconstrucción independiente, como en ciertos documentos internos sin ítems donde ambos valores derivarían del mismo importe. No existe fallback silencioso de Total Final Documental al calculado: para Facturas y Notas de Crédito debe ser finito, positivo y explícito.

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

Una línea `CONCEPTO` con resolución económica V2 confirmada en Review se adapta con esa resolución: `precioCosto.valorUnitarioSesConfirmado` (valor por unidad operativa del renglón), `ajustePrecisionNeto.valorConfirmado` y el IVA confirmado (`alicuotaConfirmada` e `ivaTipoIdConfirmado`, validados contra el catálogo IVA empresarial). Si la resolución existe pero está incompleta, la precarga falla explícitamente y no hay fallback. Sólo cuando no existe resolución se conserva el camino legacy: una línea `CONCEPTO` puede no traer precio unitario explícito y, si posee cantidad positiva y `netoLinea` documental, el adaptador deriva un precio representativo a seis decimales y conserva el residual mediante `ajuste_precision_neto`; no convierte artificialmente la cantidad a `1`. El concepto continúa como artículo especial `-99`, sin stock, actualización de costo ni operación de artículo real.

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

El primer contrato representa Lincoln (`P.UNIT - BONIF.`); el segundo representa WINEROD (`PRECIO - PRECIO × DTO / 100`). Sin bonificación, `PRECIO_COSTO` usa la misma estructura `EXPRESION` con un único token `COLUMNA`. Para tributos por línea, las reglas V1 `COLUMNA` usan el destino `IMP_INTERNO`, `ICL` o `IDC`, el encabezado documental y `magnitud`. Una regla documental tiene prioridad; sólo si no existe se conserva el fallback del evaluador al maestro SES.

Las reglas efectivas pueden provenir de una configuración activa del proveedor o de la decisión transitoria de Review; las aceptadas quedan en `interpretacionEconomicaConfirmada` del documento. El evaluador determinista produce propuestas y el operador acepta o corrige; React no evalúa la economía ni este flujo crea automáticamente una nueva regla maestra del proveedor.

## 14. Payload y persistencia

`NuevoComprobante` envía `POST /api/comprobantes/registrar`. Para comprobantes con pie confirmado incluye, entre otros:

- cabecera, `subtotal` fiscal, `total` impreso, `fecha_vto` y `periodo_fiscal`;
- `items` operativos con cantidad, precio costo, ajuste, IVA e impuestos unitarios;
- `iva_detalle_manual` fiscal;
- `pie_otros` fiscal;
- `tributos` con identidad y rol, o el contrato legado `percepciones`;
- decisiones de stock, costo y código proveedor-artículo;
- `documento_id` cuando el origen es documental;
- `acepta_diferencia_calculo: true` sólo después de la confirmación explícita de una diferencia intermedia.

Backend persiste:

- `compras_comprobantes`: proveedor, tipo, numeración, fechas, período, subtotal fiscal, Total Final Documental como `total`, el mismo importe inicial como `saldo`, estado e integración; cuando existe control independiente también `total_calculado_control`, `diferencia_calculo_abs` y, sólo si corresponde aceptación, UUID/timestamp autenticados;
- `compras_comprobantes_detalle`: líneas recalculadas, incluido `ajuste_precision_neto` e impuestos operativos;
- `compras_comprobantes_iva_detalle`: filas fiscales confirmadas;
- `compras_comprobantes_tributos_detalle`: ICL, IDC e Impuesto Interno fiscales positivos y tributos adicionales con rol;
- Cuenta Corriente: el alta no graba movimientos; el saldo se calcula desde comprobantes y pagos ([documento 14](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#15-primer-microobjetivo-cuenta-corriente-calculada));
- `compras_documentos`: vínculo y transición `PENDIENTE → PROCESADO` dentro de la misma transacción PostgreSQL.

El toast usa `data.comprobante.total`, es decir, el total que backend confirmó y persistió; sólo su presentación se formatea a dos decimales.

### Navegación post-registro y bloqueo visual

Al salir de `NuevoComprobante`, `ComprobantesPage` aplica siempre `setModo('lista')`. Si el alta comenzó en `/comprobantes/nuevo`, navega después a `/comprobantes`; así la URL y el componente renderizado no quedan desincronizados. Esto no implementa el listado real de comprobantes, que continúa pendiente.

Para una diferencia superior al `1%`, el formulario abre un diálogo persistente `SESConfirmDialog` con `variant="danger"`, `dismissible={false}`, sin Cancelar y con única acción `Entendido`. No se ejecuta POST y el formulario se conserva. En la API compartida, `variant` define la semántica visual del diálogo y `confirmVariant` la del botón confirmatorio; los demás diálogos mantienen su apariencia por defecto.

## 15. Side-effects WinDev/HFSQL

La registración genera `operacionID` e invoca `POST /apicompras/comprobantes/actualizar-articulos-stock` únicamente cuando hay artículos reales y al menos una de estas decisiones está activa:

- actualizar stock;
- actualizar algún precio de costo;
- actualizar algún código proveedor-artículo;
- actualizar el `PackCompra` proveedor-artículo (`actualizar_pack_compra` + `pack_compra`): sin relación (o con valor 0/vacío) el operador debe elegir UNIDADES (1) o PACK (N) y no se registra un Pack Compra pendiente; con relación válida se recupera y se puede corregir. Sólo se persiste una creación o un valor distinto del vigente, sin segunda autorización. Cada renglón informa su Pack Compra y el backend rechaza con 400 cualquier contradicción entre renglones del mismo artículo, con o sin escritura. Aplica a facturas; notas y remitos no cambian.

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

### Evidencia Trafigura y control de diferencia

El cierre E2E de **Trafigura Argentina S.A.**, Factura A `01111-00197635`, produjo el comprobante final ID `6`:

| Dato | Valor |
| --- | ---: |
| ICL/ITC | 12767672.69 |
| IDC | 1280783.38 |
| Impuesto Interno | 14048456.07 |
| IIBB | 2546052.91 |
| Total SES reconstruido | 90205407.16 |
| Total Final Documental | 90205407.17 |
| Diferencia | 0.01 |
| Cabecera / saldo / cuenta corriente | 90205407.17 |

`PRECIO/UNI` se resolvió como `UNITARIO_SES`; ITC e IDC como `TOTAL_LINEA`. Las filas ITC/IDC repetidas se acumulan y no se vuelven a sumar además del agregado de Impuesto Interno. El centavo de diferencia permanece como control y no se corrige deformando líneas.

Las tres bandas se validaron con WINEROD:

- **Prueba 1 — AUTOMATICA:** Factura A `0001-00000784`, ID `7`; Total SES `176143.490000`, documental `176143.520000`, diferencia `0.030000`, aceptación `NULL/NULL`. Con `Actualizar stock = false` y `Act. Precio = true`, WinDev quedó `APLICADA` por costo y `fecha_actualizacion_stock = NULL`; `operacion_id`/`APLICADA` no equivalen a actualización de stock. Resultado: **CERRADA CORRECTAMENTE**.
- **Prueba 2 — REQUIERE_ACEPTACION:** Factura A `0001-00000785`, ID `8`; Total SES `176143.490000`, documental y cuenta corriente `176243.490000`, diferencia `100.000000`, porcentaje visual aproximado `0,057%`, UUID autenticado y timestamp servidor persistidos. Resultado: **CERRADA CORRECTAMENTE**.
- **Prueba 3 — BLOQUEADA:** Factura A `0001-00000786`; Total SES `176143.490`, documental `180000.000`, diferencia `3856.510`, porcentaje visual `2,143%`; sin override, POST ni registro, con formulario conservado. Resultado: **CERRADA CORRECTAMENTE**.

Una validación posterior del Wizard V2 utilizó el documento Trafigura `d3f7b984-ae4b-4160-9461-7ac742fad679` y se detuvo en `NuevoComprobante`, sin registrar. Confirmó `PRECIO/UNI` como Precio unitario, Precio de costo sin bonificación, ICL/IDC documentales por línea y globales, IIBB, renglones de resumen como `INFORMACION_ADICIONAL`, Total Final Documental y una diferencia de `0,01` aceptable por redondeo. Lincoln y Nanni completaron el mismo recorrido manual hasta la precarga.

El 20/10/2026 se cerró además la salida nativa y la registración real de la Factura A Trafigura `01111-00203266` (documento `22906463-c6b6-43b9-80bc-bf1dc2bd2ef5`). Un pie V2 vigente produjo directamente el DTO de hidratación actual, sin materializar ni leer `resolucionesPieFactura`. `NuevoComprobante` recibió cuatro renglones físicos, incluidos dos asociados a GAS-OIL PUMA con costos `1434,230` y `1405,545`; no los consolidó ni eligió automáticamente cuál debía actualizar el maestro. El operador marcó sólo el renglón de menor costo, dejó `Actualizar stock` desmarcado y registró la factura por `$ 88.248.777,70`. Antes del alta, el control mostró una diferencia de `$ -0,001` por redondeo. Esta prueba valida el adaptador V2 sin introducir conocimiento de Review en `NuevoComprobante` ni modificar sus validaciones de artículos repetidos, precios, stock o persistencia.

Maxiconsumo, Factura A `3152-614915`, documento `2f9fb4f3-bce6-495a-8e3b-cdc73b8520e7`, cerró la validación de Presentación: UxB `10/24/10` produjo Cantidad SES `10/24/10` y Precio Unitario SES `2727.19/454.46/1487.52`. La precarga conservó neto documental `53054.14`, IVA `11141.37`, RG3337 `1591.62` como percepción de IVA y Total Final Documental `65787.10`; el cálculo `65787.13` se mostró como diferencia `-0.03`, sin forzar coincidencia. No se registró el comprobante. Estas validaciones no introducen reglas particulares por proveedor o formato.

## 17. Ingreso desde CONTINGENCIA

Cuando Review no logra una interpretación económica completa, puede confirmar una salida `CONTINGENCIA`. La precarga de `NuevoComprobante` conserva únicamente el matching y las cantidades/presentaciones estrictamente confirmadas. No fabrica artículos, costos, tributos ni cantidades a partir de propuestas: los campos no resueltos llegan en `null` y se señalan como pendientes.

El operador debe completar esos campos y revisar los renglones o conceptos del pie pendientes antes de registrar. Completar un precio no activa automáticamente la actualización de costo. El backend recalcula todo, controla la diferencia y procesa el documento en la misma transacción normal. Una contingencia no aprende economía ni mapeos tributarios; sólo conserva el aprendizaje seguro de matching.

**PackCompra en contingencia.** La contingencia del Wizard permite continuar con artículos de PackCompra pendiente: conserva el que el operador ya confirmó y deja el pendiente en `null` sin inventar un valor. En el recorrido normal del Wizard el PackCompra confirmado sí es obligatorio. NuevoComprobante exige un PackCompra válido (UNIDADES = 1 o PACK = N) en cada artículo vinculado de una factura antes de registrar, y el backend lo vuelve a validar.

**Origen Laboratorio 2.** Un comprobante interpretado en Laboratorio 2 llega a NuevoComprobante por el mismo ingreso; su Review guarda la confirmación con el registro técnico de la salida `CONTINGENCIA` y el motivo `LABORATORIO_2`, y NuevoComprobante no incorpora conocimiento de Laboratorio 2. Cuando la IA declara incertidumbre de cantidad (unidades o packs), el operador resuelve cada renglón en el Review de Laboratorio 2 y NuevoComprobante recibe el renglón elegido.

Los importes no cero de ICL, IDC o impuesto interno exigen destinos empresariales vigentes. La precarga usa el contrato recibido de `GET /api/tributos` y el backend vuelve a validarlo contra el catálogo antes de escribir.

## 18. Limitaciones conocidas

- Neto no gravado y exento todavía no poseen filas fiscales editables específicas en `NuevoComprobante`.
- El modo simplificado no puede identificar comprobantes mixtos por ausencia de artículos.
- La tolerancia derivada de Review cubre patrones V1 conocidos; no es un propagador genérico de expresiones.
- Retenciones no están soportadas para registración.
- *Histórico:* no existía reserva previa del documento por operador. Desde el 01/12/2026 existe la reserva documental (ver la sección 20); el cierre condicionado sigue protegiendo la escritura final.
- La IA integral está implementada sólo para Facturas. Notas de Crédito y Débito siguen fuera de alcance. Las advertencias de IA no se persisten, la guarda es por proceso y no distribuida y el E2E integral llegó hasta la precarga, sin registrar el comprobante.
- El cambio de modo detallado/simplificado todavía usa `window.confirm`.

## 20. Ingreso desde el circuito operativo y consolidación (01/12/2026)

- **Origen.** El circuito bandeja → Preparación → Revisión → `/documentos-compras/:id/ingreso-factura` hidrata `NuevoComprobante` por el mismo ingreso que los demás orígenes; `NuevoComprobante` no incorpora conocimiento del circuito. La hidratación reconoce la familia `FISCAL_AUTONOMA_SIN_PACK_1`.
- **PackCompra.** El ingreso desde el circuito operativo **no exige PackCompra** (decisión del propietario durante la prueba de Lincoln). El recorrido normal del Wizard V2 y el ingreso desde otros orígenes conservan sus reglas de las secciones anteriores.
- **Netos fiscales.** El comprobante registra `neto_gravado`, `neto_no_gravado`, `neto_exento` e `iva_total` en su cabecera (migración `20261130000000_netos_fiscales_comprobante`; nulos en comprobantes anteriores y en los que no tienen pie fiscal con netos: facturas B y C, notas de débito sin artículos, notas internas y remitos). Comprobante de Nexo: 56.167,33 / 11.795,14 / total 67.962,47, diferencia de cálculo 0,0007.
- **Artículos repetidos.** Las líneas no se consolidan (todas participan en cantidad, stock, impuestos y cálculo) y se aplica **un único costo por artículo**: Nexo registró 7 renglones y 6 actualizaciones de costo (artículo 5407 en dos renglones, cantidades 4 y 3) y un solo registro de histórico en la ficha del artículo.
- **Resultado de integración.** El operador sólo ve éxito con integración APLICADA o NO_REQUIERE. PENDIENTE abre un diálogo de aceptación obligatoria (Escape no lo cierra); un error confirmado muestra causa y referencia; un resultado incierto pide verificar antes de reintentar. Los eventos quedan en el log persistente de integración (ver [Integración Node–WinDev](../01-Backend/05-Integracion-Node-WinDev.md)).
- **Reserva.** La registración exige la reserva vigente del documento, la mantiene durante la llamada a WinDev y la libera dentro de la misma transacción.
- **Impuestos internos.** Los importes no cero de ICL, IDC o impuesto interno exigen destinos empresariales vigentes. Un impuesto interno inferido en cero sin indicios documentales **no** se advierte todavía (pendiente).
- **Pendientes y limitaciones:** pantalla operativa de consulta de comprobantes registrados (la pantalla Comprobantes no tiene listado); utilidad y precio de venta durante el ingreso (mejora futura); riesgos de remitos y notas internas ante resultados inciertos; verificación de existencias por depósito en los E2E.

## 19. Referencias de implementación

- `frontend/src/components/comprobantes/NuevoComprobante.jsx`
- `frontend/src/components/comprobantes/SESResumenSection.jsx`
- `frontend/src/components/comprobantes/nuevoComprobanteCalculosVisuales.js`
- `frontend/src/components/comprobantes/nuevoComprobantePrecarga.js`
- `frontend/src/services/adaptadorDocumentoComprobante.js`
- `frontend/src/components/documentos/RevisionDocumentoComprasPage.jsx`
- `frontend/src/components/facturasIa/IngresoFacturaPage.jsx`
- `backend/src/services/evaluadorEconomicoDocumentoComprasService.js`
- `backend/src/services/resolucionEconomicaRevisionDocumentoComprasService.js`
- `backend/src/services/calculoComprobanteComprasService.js`
- `backend/src/controllers/comprobantes.controller.js`
- [Especificación funcional de Compras](../01-Backend/04-Compras-Especificacion-Funcional.md)
- [Integración Node–WinDev](../01-Backend/05-Integracion-Node-WinDev.md)
