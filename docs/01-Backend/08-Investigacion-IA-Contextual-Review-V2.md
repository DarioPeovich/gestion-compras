# 08 - Investigación: interpretación económica contextual con IA en Review V2

**Estado:** 🔬 Investigación histórica (07/10/2026). **La asociación de descuentos comerciales con IA contextual fue implementada y probada E2E el 09/10/2026** (sección 10). Lo demás de la investigación (cantidades, presentaciones, tributos y otras decisiones económicas) sigue siendo investigación, no funcionalidad vigente. **Laboratorio 2** (sección 36, 12/11/2026): circuito experimental en evaluación, no integrado al flujo operativo.\
**Versión:** 0.2\
**Última actualización:** 16/11/2026\
**Alcance:** circuito `OCR → Verificación Documental → Review V2 → NuevoComprobante`; desde la sección 36, también el circuito experimental del Laboratorio 2 (`Luna mínimo → matching/PackCompra → Terra Low`)

> Este documento conserva los resultados, las decisiones, los problemas descubiertos y el punto de continuidad de la investigación, tal como estaban **antes** de la implementación. Las secciones 1 a 9 describen el estado al 07/10/2026 y están marcadas como históricas donde ya no rigen; la sección 10 explica cómo se resolvió lo implementado. El comportamiento vigente está en [Compras — Especificación funcional](04-Compras-Especificacion-Funcional.md), [NuevoComprobante — flujo funcional](../Frontend/NuevoComprobante-Flujo-Funcional.md), [API REST](03-API-REST.md) y [Operación, despliegue y pruebas](06-Operacion-Despliegue-Pruebas.md).

Convención: los **hechos** se respaldan con scripts, JSON de resultados o código del repositorio. Las **recomendaciones** se identifican como tales. Lo que no tiene archivo de respaldo se declara en la sección 9.

## 1. Estado y límites (histórico al 07/10/2026)

- Existen siete scripts experimentales relevantes y ocho JSON de resultado en `backend/scripts/experimentos/` (sección 9). Son aislados: no escriben en la base, no modifican código productivo y no registran comprobantes. **Permanecen locales y no se versionan porque contienen evidencia comercial; esta documentación no copia sus JSON ni sus respuestas.**
- *(Histórico: al 07/10/2026 no existía endpoint, servicio, contrato persistido, flag ni pantalla de interpretación económica por IA. Desde el 09/10/2026 existen para la asociación de descuentos; ver sección 10.)*
- Los resultados corresponden a pocos documentos (uno por proveedor, salvo el primer GlobalTerra descartado). No constituyen una validación estadística ni una integración validada.
- Cuatro pruebas con IA (Trafigura, Baidist, Maxiconsumo y GlobalTerra) **no garantizan la generalización a todos los proveedores**: son evidencia de viabilidad sobre documentos concretos.
- Ninguna propuesta IA fue marcada como confirmada: los experimentos terminan en verificación determinística y, cuando corresponde, en decisión pendiente del operador.

## 2. Problema que motivó la investigación

El enfoque anterior intentaba resolver la diversidad documental con interpretaciones determinísticas de columnas, magnitudes y fórmulas (reglas `PRECIO_COSTO` por `EXPRESION`, magnitudes `UNITARIO_*` / `TOTAL_LINEA`, roles tributarios, Cantidad/Presentación). Aunque muchas reglas son generales, cada formato nuevo puede introducir una estructura económica distinta, lo que produce crecimiento continuo de complejidad y de decisiones manuales.

## 3. Enfoque propuesto (adoptado para los descuentos comerciales)

```text
1. OCR extrae evidencia documental.
2. El operador confirma la fidelidad de la extracción (Verificación Documental).
3. IA contextual propone una interpretación económica.
4. SES verifica la propuesta de forma determinística (reglas empresariales, Decimal, conciliación).
5. El operador confirma o resuelve únicamente lo que permanece ambiguo.
6. El circuito continúa hacia NuevoComprobante.
```

Estado histórico (07/10/2026): pasos 1, 2, 5 (parcialmente, sobre decisiones manuales actuales) y 6 existían; los pasos 3 y 4 sólo existían como experimentos aislados. **Desde el 09/10/2026 los pasos 3 y 4 están implementados para un único alcance: la asociación de renglones negativos de descuentos comerciales con artículos** (sección 10). No se implementó una interpretación económica integral.

### Propuesta, verificación y confirmación son capas distintas

| Capa | Quién | Qué significa | ¿Es decisión confirmada? |
| --- | --- | --- | --- |
| Propuesta | IA | Interpretación económica con evidencia declarada | No |
| Verificación | SES (Decimal, evaluador) | `VERIFICADA`, `VERIFICADA_CON_REDONDEO`, `AMBIGUA` o `INCONSISTENTE` | No |
| Confirmación | Operador | Acción explícita que materializa la decisión | Sí |

Una propuesta matemáticamente consistente **no** equivale a una decisión confirmada. Además, la verificación matemática y la interpretación documental son ejes separados: un importe puede cerrar exacto y la equivalencia de cantidad seguir indeterminada (ver GlobalTerra).

## 4. Metodología común

- Pruebas **ciegas**: se excluyen del snapshot las resoluciones, semánticas confirmadas, reglas históricas y resultados esperados (cada resultado registra `auditoriaPruebaCiega` / `camposExcluidos`).
- Una sola inferencia por experimento, `store:false`, salida estructurada con esquema estricto, verificación con `decimal.js`.
- Modelo `gpt-6-astra` en los experimentos contextuales. Los parámetros efectivos (modelo, razonamiento, tokens, duración) están en cada JSON. **No se estimó costo**: la tarifa de `gpt-6-astra` no está confirmada.
- Los documentos son de la empresa de pruebas `SES TEST E2E`. El OCR de origen es `OPENAI_DOBLE_LECTURA` con `gpt-5.6-sol` (según los JSON de Trafigura, Baidist y Maxiconsumo).

## 5. Experimentos

### 5.1 Trafigura — inferencia económica integral

- **Documento:** Trafigura Argentina S.A., Factura A `01111-00201792`, 02/10/2026.
- **Problema:** si la IA puede enumerar y proponer todas las decisiones económicas de la factura de combustible.
- **Contexto:** documento OCR sin semánticas ni resoluciones, sin reglas históricas ni IDs internos.
- **Fuente:** `interpretarFacturaIntegralPersistida.js`; `resultado-trafigura-01111-00201792-2026-10-07T19-50-23-585Z.json` y `...T20-06-16-402Z.json`.
- **Intentos:** el primero **falló** por transporte (`Request timed out` esperando headers, a los 303,9 s, `reasoning xhigh`, sin respuesta). El segundo, tras ajustar `undici` (headers 900 s), completó.
- **Configuración del intento completado:** `gpt-6-astra`, razonamiento `xhigh`, `max_output_tokens` 60000; 663,8 s; 6170 tokens de entrada, 28420 de salida (8534 de razonamiento).
- **Resultado:** 9 decisiones económicas; 5 propuestas inequívocas de la IA; 4 verificadas determinísticamente; 1 ambigua; 0 incorrectas; 0 inconsistentes. Automatización potencial medida: 4/9 (44,44 %).
- **Validaciones:** relaciones por línea 11 `EXACTO`, 20 `ACEPTABLE_POR_REDONDEO`, 7 `NO_COINCIDE`; relaciones globales 7 `EXACTO`, 1 `ACEPTABLE_POR_REDONDEO`, 1 `NO_VERIFICABLE`.
- **Limitaciones:** latencia de 11 minutos, inviable en un flujo interactivo; cuatro decisiones plausibles pero no verificables y una ambigüedad reconocida (`D09`).
- **Conclusión y alcance real:** mostró que una parte de las decisiones (4 de 9) se puede verificar sin operador, pero con una latencia que descarta este formato en el flujo interactivo. Es un antecedente de los experimentos acotados que siguieron.

### 5.2 Trafigura — magnitud de ITC/IDC

- **Documento:** el mismo, `01111-00201792`.
- **Problema:** determinar qué magnitud representan las columnas ITC e IDC usando líneas y pie.
- **Contexto:** documento, columnas, líneas y pie, sin semánticas ni bloques `resolucion*`.
- **Fuente:** `resolverMagnitudTributosTrafigura.js`; `resultado-trafigura-magnitud-itc-idc-2026-10-07T20-42-25-929Z.json`.
- **Configuración:** `gpt-6-astra`, razonamiento `high`; 52,75 s; 2456 tokens de entrada, 2246 de salida (1552 de razonamiento).
- **Resultado:** `RESUELTO`. ITC e IDC son importes `TOTAL_LINEA` (monto por línea), con valor unitario derivable dividiendo por cantidad; confianza `ALTA`; sin operador.
- **Validaciones:** el importe de cada línea coincide con cantidad × tarifa del pie dentro de la tolerancia (`ACEPTABLE_POR_REDONDEO`); la hipótesis `UNITARIO` fue contradicha (el total resultante superaría el total de la factura); la suma de componentes contra «Importe total de otras percepciones» del pie (`13864050.11`) dio `EXACTO`. Decisión registrada: `ambasMagnitudesDemostradas: true`, `resolubleSinOperador: true`.
- **Limitaciones:** IDC cierra con 0,01 de redondeo agrupado; la prueba cubre un documento de un proveedor.
- **Conclusión y alcance real:** demostró, en un documento, que ITC e IDC son totales de línea y que su valor unitario se obtiene dividiendo por la cantidad, con verificación independiente contra las tarifas y el pie. No demuestra otros proveedores de combustible.

### 5.3 Baidist — fórmula de Precio de costo

- **Documento:** Baidist (BAI - EXPORT SA), Factura A `0013-00044198`, 25/06/2026.
- **Problema:** proponer la fórmula `PRECIO_COSTO` en el lenguaje de `EXPRESION` v1.
- **Fuentes:** `inferirPrecioCostoBaidistPersistido.js` con `resultado-baidist-0013-00044198-2026-10-06T12-22-17-199Z.json` (corrida preliminar); `resolverPrecioCostoBaidistContextual.js` con `resultado-baidist-precio-costo-contextual-2026-10-07T21-12-11-416Z.json` (corrida contextual).
- **Corrida preliminar (06/10):** modelo respondido `gpt-5.6-sol`, razonamiento `high`, 44,3 s. Propuso `PRECIO - IMP INT` (ambos `UNITARIO_DOCUMENTAL`). Conclusión registrada: `INFERENCIA_PARCIAL`, porque las semánticas y cantidades SES no estaban confirmadas y se usó una copia temporal en memoria.
- **Corrida contextual (07/10):** `gpt-6-astra`, razonamiento `high`; 41,27 s; 3456 tokens de entrada, 1945 de salida (1488 de razonamiento). Contexto: columnas con la semántica disponible antes de Precio de costo, cantidades, lenguaje de fórmulas SES.
- **Resultado:** `AMBIGUO`, confianza `BAJA`, `requiereOperador: true`, sin expresión. Ofreció dos alternativas: `PRECIO - IMP INT` y `PRECIO`.
- **Validaciones:** IVA ≈ 0,21 × (PRECIO − IMP INT) en las cinco líneas; TOTAL ≈ cantidad × (PRECIO + IVA) con diferencia máxima de 0,07 por línea. Clasificación `AMBIGUA`; el evaluador SES **no se ejecutó** porque la IA no devolvió expresión.
- **Limitación de negocio (hecho registrado):** el documento demuestra las relaciones matemáticas pero no define si el Precio de costo SES conserva o excluye el impuesto interno. La IA no puede inventar esa política; es una decisión empresarial. El E2E manual posterior de Baidist (ver CHANGELOG) usó `PRECIO - IMP INT` por unidad impresa, decidido por el operador.
- **Conclusión y alcance real:** demostró que la IA descubre la relación entre precio e impuesto interno (el IVA se calcula sobre PRECIO − IMP INT) y que declara ambigüedad en lugar de elegir cuando falta la política SES. La política de Precio Costo sobre el impuesto interno sigue **pendiente de definición empresarial**.

### 5.4 Maxiconsumo — Cantidad SES y Precio Unitario SES

- **Documento:** Maxiconsumo S.A., Factura A `3152-614915`, 10/09/2026.
- **Problema:** determinar Cantidad SES y Precio Unitario SES de tres líneas con UxB.
- **Contexto:** momento simulado posterior a la asociación de artículos SES y a las semánticas de columnas, previo a la resolución de cantidad y precio. Se incluyó el artículo SES asociado (descripción y código de barras) y la ausencia de relación proveedor-artículo en el maestro.
- **Fuente:** `resolverCantidadPrecioMaxiconsumoContextual.js`; `resultado-maxiconsumo-cantidad-precio-contextual-2026-10-07T21-27-47-715Z.json`.
- **Configuración:** `gpt-6-astra`, razonamiento `high`, `max_output_tokens` 8000; 23,77 s; 2253 tokens de entrada, 966 de salida (516 de razonamiento).
- **Resultado:** `RESUELTO`, confianza `ALTA`: Cantidad SES `10/24/10`, Precio Unitario SES `2727.19 / 454.46 / 1487.52`.
- **Validaciones:** las tres líneas `VERIFICADAS` y exactas: cantidad = cantidad × UxB, precio contra la columna impresa, importe dividido por Cantidad SES, reconstrucción del importe; la alternativa «cantidad impresa sola» quedó contradicha. Coincide con el cierre manual E2E de este documento.
- **Limitaciones:** el contexto ya incluía la asociación con artículos SES, por lo que la prueba no evalúa la correspondencia; tres líneas de un documento.
- **Conclusión y alcance real:** demostró, en tres líneas, que la IA reconoció que el precio impreso ya era unitario SES y no lo dividió de nuevo por UxB, y que la verificación independiente lo confirmó. El contexto ya traía los artículos asociados; no demuestra la asociación ni otros formatos de cantidad.

### 5.5 GlobalTerra — líneas económicas y descuentos (Experimento 5)

- **Documento:** GLOBAL TERRA S.A., Factura A `0026-00114437`, 02/10/2026, neto `64600.42`, IVA `13566.07`, total `78166.49`; 8 artículos y 8 renglones de descuento.
- **Problema:** reconstruir líneas económicas SES a partir de 16 renglones, con una columna compuesta `Cantidad/Precio Unit.` (por ejemplo `6.000/1229.3900`) y descuentos en renglones posteriores.
- **Contexto:** celdas impresas literales y definiciones neutras de Cantidad SES, Precio Unitario SES e importe neto. No se indicó que hubiera ocho líneas ni cómo se asocian los descuentos.
- **Fuente:** `interpretarGlobalTerraContextual.js`; `resultado-globalterra-contextual-2026-10-07T23-14-19-722Z.json` (incluye snapshot, respuesta y huellas SHA-256).
- **Configuración:** `gpt-6-astra`, `high`, `store:false`, `maxRetries:0`, una llamada; 62,45 s; 4125 tokens de entrada, 3036 de salida (1408 de razonamiento).
- **Resultado:** estado `PARCIAL` con ocho líneas que agrupan cada artículo con el descuento que le sigue.
- **Validaciones (Decimal):** sin renglones perdidos ni duplicados; 8/8 descuentos asociados al artículo precedente según la referencia posicional del evaluador (la IA no la recibió); Σ líneas `64600.42`, diferencia `0.00`; neto + IVA = total; IVA impreso `13566.07` contra `13566.0882` calculado (−0,02).
- **Clasificación del evaluador:** 2 `VERIFICADA` (renglones 9-10 y 15-16) y 6 `AMBIGUA`. La IA fijó Cantidad SES sólo donde la descripción traía «x1 un» y dejó las otras seis como `NO_DETERMINABLE`; es una abstención correcta, no un error.
- **Limitaciones:** la asociación descuento-artículo está demostrada por orden y cierre numérico, no por una relación explícita del documento; el documento original elegido primero (`0052-00010717`) se descartó antes de inferir por inconsistencias en sus líneas persistidas (sección 9); latencia mayor que los experimentos contextuales anteriores.
- **Cantidades pendientes y maestro SES:** seis cantidades SES quedaron indeterminadas. Incluso las dos propuestas (6 y 36 unidades, apoyadas en «x1 un» de la descripción) deben validar su equivalencia con el maestro SES al integrarse. Las pendientes pueden resolverse después con la información de los artículos SES asociados.
- **Conclusión y alcance real:** demostró, en un documento, que una IA puede reconstruir ocho líneas económicas desde 16 renglones, asociar los descuentos con su artículo y conciliar exactamente el neto, con verificación Decimal independiente. No demostró la Cantidad SES, que requiere al operador o al maestro, ni que el método generalice.

### 5.6 Compatibilidad con Review V2 (Experimento 6)

- **Problema:** si la propuesta de GlobalTerra puede traducirse a los contratos actuales de Review V2 sin alterar el OCR ni reconstruir el Wizard.
- **Fuente:** `probarCompatibilidadIaReviewV2.js`; `resultado-compatibilidad-ia-reviewv2-2026-10-08T02-34-36-940Z.json`. Sin llamadas a OpenAI; lectura de la base con `findUnique`; `datos_json` con el mismo hash antes y después. Ejecuta funciones reales sobre copias en memoria; los datos aún inexistentes (artículo SES, alícuota del maestro, cantidad 1:1 en las variantes de conciliación) están marcados como hipotéticos en el script.
- **Clasificación real:** los 8 artículos son `ARTICULO` (`resolucionArticulo: PENDIENTE`) y los 8 descuentos son `CONCEPTO` (`NO_APLICA`, cantidad nula, `netoLinea` negativo).

| # | Comprobación | Resultado |
| --- | --- | --- |
| P1 | Los descuentos no exigen matching de artículos | Compatible sin cambios |
| P2 | Los 8 descuentos pueden confirmarse como `CONCEPTO` | **Incompatible** (sección 6, problema 1) |
| P3 | La propuesta como capa lateral de `datos_json` | Adaptación pequeña: el validador rechaza la clave nueva |
| P4 | Se conservan los 16 renglones y la trazabilidad por `renglonesOrigen` | Compatible sin cambios |
| P5 | Una línea económica con varios `numeroLinea` en propuestas o confirmaciones | Incompatible |
| P6 | Cantidad SES de la IA en `resolucionCantidad` | Compatible sin cambios |
| P7 | Precio neto de la IA con una regla `PRECIO_COSTO` existente | Incompatible: la regla da el bruto (1229.39 y 636.56 contra 1051.13 y 553.81) |
| P8 | Neutralizar el descuento con una constante en la regla | Incompatible: sirve para una línea y falla en otra (606.85 contra 553.81) |
| P9 | Las 6 cantidades pendientes no invalidan las demás | Compatible sin cambios |
| P10 | Conciliar con artículos al precio bruto y descuentos como `CONCEPTO` | Compatible sin cambios (`CONCILIADA`) |
| P11 | Conciliar con el precio neto de la IA manteniendo los `CONCEPTO` | Incompatible (`NO_CONCILIADA`, descuento contado dos veces) |
| P12 | Inyectar el neto por `interpretacionDetalle.lineas[].netoLinea` | El precio costo no cambia; el descuento aparece en `ajustePrecisionNeto` |
| P13 | Descuento en `ajustePrecisionNeto` con los `CONCEPTO` presentes | Incompatible (`NO_CONCILIADA`) |

**Conclusión y alcance real:** la propuesta IA puede conservarse como una capa separada con referencias `renglonesOrigen`, sin modificar los renglones OCR (P3, P4), y las cantidades pendientes no invalidan las demás (P9). Pero Review V2 no puede completar hoy la confirmación económica de los descuentos (P2) ni expresar el precio neto con sus reglas actuales (P7, P8). Mantener el descuento como `CONCEPTO` y absorberlo además en el precio neto del artículo produce doble descuento (P11, P13). El experimento no corrigió ningún contrato productivo.

## 6. Problemas descubiertos (hechos del repositorio al 07/10/2026 — históricos)

> La sección 10 indica cuáles de estos problemas se resolvieron con la implementación del 09/10/2026 y cuáles siguen abiertos. Las descripciones siguientes corresponden al código anterior a esa implementación.

1. **Un `CONCEPTO` de descuento no puede confirmarse hoy.** `conceptoTieneContratoLegacySuficiente` (`resolucionEconomicaRevisionDocumentoComprasService.js`, y su copia en `revisionDocumentoComprasState.js`) exige cantidad mayor que 0 y neto mayor o igual a 0. `evaluarEconomiaConceptoDocumentoCompras` devuelve `AMBIGUA / CANTIDAD_DOCUMENTAL_INVALIDA`, `confirmarPropuestaEconomica` devuelve `null` y la confirmación (`confirmacionRevisionDocumentoComprasService.js`) rechaza el concepto. Esto ocurre con o sin IA: un documento con descuentos como renglones propios no puede confirmarse en Review V2.
2. **Contratos indexados por `numeroLinea`, uno a uno.** `propuestasEconomicas`, `articulosConfirmados` y `conceptosEconomicosConfirmados` usan claves exactas y un ítem por línea. `validarEstructuraLineas` exige que las líneas confirmadas coincidan con las persistidas. Una línea económica que une varios renglones no tiene dónde viajar.
3. **Las reglas de precio sólo ven la misma línea.** `buscarValorColumna` (evaluador económico) lee columnas de la línea evaluada y la regla `PRECIO_COSTO` es única por documento o proveedor. Un descuento en el renglón vecino no se puede referenciar.
4. **Dos representaciones del descuento, excluyentes.** (A) en la línea `CONCEPTO`: concilia, pero no se puede confirmar. (B) absorbido en el artículo, por precio neto o `ajustePrecisionNeto`: obliga a que los `CONCEPTO` dejen de contar en la conciliación y en la confirmación.
5. **Validador de `datos_json` con lista cerrada de extensiones.** `separarExtensionesOperacionales` (`documentoComprasValidator.js`) rechaza una clave nueva como `propuestaEconomicaIA`.
6. **La columna compuesta no está interpretada.** `Cantidad/Precio Unit.` queda con `valorDecimal` nulo; `reinterpretarColumnaDetalle` copia sólo el valor ya normalizado de la celda.
7. **Política empresarial no documentada.** Si el Precio de costo SES incluye el impuesto interno (Baidist) no puede deducirse del comprobante.
8. **Cantidad SES indeterminada sin evidencia explícita.** GlobalTerra: 6 de 8 líneas.
9. **Latencia.** 23,77 s a 62,45 s en los experimentos con `high`; 663,8 s con `xhigh` (Trafigura integral).

## 7. Decisiones de orientación y criterio propuesto (histórico; ver sección 10)

**Decisiones de orientación** (registradas el 07/10/2026 como dirección de trabajo; se mantuvieron en la implementación):

- No iniciar Review V3 por el momento.
- Priorizar la integración de IA contextual con el Review V2 existente.
- Conservar los datos documentales originales como evidencia.
- Mantener la verificación matemática y las reglas empresariales de forma determinística.
- No generar reglas específicas por proveedor como solución principal.
- No considerar una propuesta IA como confirmación del operador.
- Mantener `NuevoComprobante` como destino final del circuito.

**Criterio funcional propuesto el 07/10/2026.** Un descuento comercial asociado inequívocamente a un artículo debería afectar su Precio Costo Unitario SES, sin contabilizar el descuento dos veces. La evidencia documental (los renglones OCR) y la representación económica (las líneas SES) deben conservarse por separado. *Este criterio se adoptó e implementó para la asociación de descuentos (sección 10).*

## 8. Pendientes y punto de continuidad (histórico al 07/10/2026; estado actual en la sección 10)

**Pendientes técnicos y funcionales:**

1. Auditar el contrato de registro hacia WinDev: `precioCosto`, `ajustePrecisionNeto`, líneas `CONCEPTO` y actualización de costos.
2. Definir la representación económica de los descuentos asociados a artículos (alternativas A y B de la sección 6).
3. Diseñar el contrato intermedio entre renglones documentales y líneas económicas SES.
4. Determinar el cambio mínimo que permita integrar propuestas IA en Review V2.
5. Validar el circuito completo con documentos de estructuras diferentes.
6. Evaluar latencia, costos y experiencia del operador.
7. Decidir el modo de activación (por entorno o por empresa) y la política de datos enviados a OpenAI para esta etapa.

**Punto de continuidad (histórico, 07/10/2026):** la próxima actividad era **auditar el contrato de registro de descuentos y Precio Costo hacia WinDev**, antes de decidir modificaciones productivas en Review V2. Esa auditoría no se había realizado en esa consolidación y la integración IA no estaba terminada. La integración de la asociación de descuentos se completó después (sección 10); el registro real del comprobante con el contrato nuevo sigue sin probarse E2E.

**Recomendaciones del diagnóstico de integración** (no son decisiones; dependen de la auditoría anterior):

- Punto de ejecución: dentro del paso `COLUMNAS_DETALLE`, a pedido del operador y después de Verificación Documental.
- Reutilizable (hecho): configuración y cliente OpenAI de `extractorDocumentoCompras.js`; `evaluarEconomiaDocumentoCompras`, `conciliarEconomiaDocumentoCompras` y `confirmarPropuestaEconomica`; el patrón evaluar → pendiente → confirmar de `SESBonificacionWizard`; `interpretacionDetalle`.
- Primer cambio productivo indispensable según el Experimento 6: que un `CONCEPTO` de descuento (neto negativo, sin cantidad) pueda resolverse y confirmarse. Es localizado si se adopta la representación A; su alcance depende de la decisión de la sección 6.
- Primer incremento posible: «propuesta sólo lectura», con la verificación determinística extraída del experimento a un servicio, un endpoint que no persiste y un botón en `SESColumnasDetalleRevision`, detrás de un flag. No altera `datos_json`.
- Criterio de éxito sugerido: GlobalTerra y al menos dos comprobantes de estructura distinta, con cobertura de renglones del 100 %, suma de líneas igual al neto del pie, cero falsos `VERIFICADA`, cantidades no demostradas siempre `AMBIGUA` y comportamiento idéntico al actual con la IA desactivada.

## 9. Evidencia disponible y faltante

Archivos en `backend/scripts/experimentos/` (los JSON se citan por nombre en la sección 5):

| Investigación | Script | Resultado |
| --- | --- | --- |
| Trafigura integral | `interpretarFacturaIntegralPersistida.js` | Dos JSON `resultado-trafigura-01111-00201792-*` (uno fallido) |
| Trafigura ITC/IDC | `resolverMagnitudTributosTrafigura.js` | `resultado-trafigura-magnitud-itc-idc-*` |
| Baidist preliminar | `inferirPrecioCostoBaidistPersistido.js` | `resultado-baidist-0013-00044198-*` |
| Baidist contextual | `resolverPrecioCostoBaidistContextual.js` | `resultado-baidist-precio-costo-contextual-*` |
| Maxiconsumo | `resolverCantidadPrecioMaxiconsumoContextual.js` | `resultado-maxiconsumo-cantidad-precio-contextual-*` |
| GlobalTerra (Exp. 5) | `interpretarGlobalTerraContextual.js` | `resultado-globalterra-contextual-*` |
| Compatibilidad (Exp. 6) | `probarCompatibilidadIaReviewV2.js` | `resultado-compatibilidad-ia-reviewv2-*` |

Faltantes y salvedades, sin reconstruir valores:

- `inferirEconomiaFactura.js` y `validar_doc_lincoln.mjs` / `validar_doc_rojo.mjs` existen en la carpeta, pero no se identificó un JSON de resultado asociado y no forman parte de esta síntesis.
- **No hay archivo de resultado** del primer documento GlobalTerra (`0052-00010717`) ni del diagnóstico de integración: sus conclusiones constan sólo en la conversación y se resumen en las secciones 5.5 y 8. El primer documento se descartó antes de inferir porque sus líneas persistidas no cerraban (Σ importes `55271.70` contra neto `55369.40`).
- La numeración «Experimento 5» (GlobalTerra) y «Experimento 6» (compatibilidad) proviene de las consignas; los scripts de Trafigura, Baidist y Maxiconsumo no llevan numeración propia.
- Los scripts y JSON permanecen locales y **no se versionan**: contienen evidencia comercial (comprobantes reales y respuestas del modelo). Esta documentación no copia sus JSON ni sus respuestas; sólo cita sus nombres y los parámetros agregados. `backend/scripts/experimentos/node_modules` está ignorado.
- El costo en dinero no se estimó.

## 10. Implementación y resultado (09/10/2026)

**Qué se implementó.** Sólo la asociación de renglones negativos de descuentos comerciales con artículos en Review V2. No es una interpretación económica integral y no reemplaza decisiones de cantidad, artículo, presentación ni política empresarial. La IA propone; SES verifica determinísticamente cobertura, roles, huellas, importes, alícuotas, regla y costos; el operador aplica o descarta; sólo una respuesta RESUELTA, sin requerimiento global de operador y completamente verificable puede aplicarse. No hay lógica por proveedor ni Review V3. Detalle funcional, API y operación: [Compras — Especificación funcional](04-Compras-Especificacion-Funcional.md), [API REST](03-API-REST.md) y [Operación, despliegue y pruebas](06-Operacion-Despliegue-Pruebas.md).

**Cómo se resolvieron los problemas de la sección 6.**

| # | Problema (07/10/2026) | Estado actual |
| --- | --- | --- |
| 1 | Un `CONCEPTO` de descuento no podía confirmarse | **Resuelto para los descuentos asociados:** los renglones absorbidos dejan de ser obligaciones económicas independientes e ítems del comprobante. **Sigue abierto** para un `CONCEPTO` negativo que no se asocia a un artículo. |
| 2 | Contratos uno a uno por `numeroLinea` | **Resuelto sin cambiar esos contratos:** la relación artículo → renglones absorbidos viaja en una capa propia, `interpretacionDescuentosConfirmada`; las propuestas y confirmaciones siguen por `numeroLinea` de artículo. |
| 3 | Las reglas de precio sólo veían la misma línea | **Resuelto con una vista derivada en memoria** que agrega la columna «Descuento comercial asociado» y el neto descontado a la línea del artículo; la regla canónica es `NETO_LINEA [TOTAL_LINEA] − Descuento comercial asociado [TOTAL_LINEA]`. La vista no se persiste. |
| 4 | Dos representaciones excluyentes del descuento | **Decidido:** el descuento se absorbe en el Precio de costo del artículo (representación B), conservando los renglones como evidencia documental, sin contarlo dos veces. |
| 5 | Validador con lista cerrada de extensiones | **Resuelto para `interpretacionDescuentosConfirmada`**, validada estructuralmente; no se agregó una capa para respuestas crudas de la IA, que no se persisten. |
| 6 | Columna compuesta no interpretada | **Fuera del alcance de esta implementación.** |
| 7 | Política de Precio de costo sobre impuesto interno | **Sigue pendiente** de definición empresarial; la IA no la decide. |
| 8 | Cantidad SES indeterminada | **Sigue siendo decisión del operador y del maestro:** la IA no decide Cantidad SES ni equivalencias de unidad; las advertencias de unidad se muestran durante la sesión de revisión. |
| 9 | Latencia | La inferencia real medida en el E2E fue de 45,621 s con razonamiento `high`. |

**Estado de los pendientes de la sección 8.** La representación del descuento (2) y el contrato intermedio (3) están resueltos como se describe arriba, y el cambio mínimo en Review V2 (4) está implementado. La activación (7) es por empresa mediante una lista de UUID que falla cerrada; la política formal de datos enviados al proveedor sigue pendiente de definición empresarial (la llamada usa `store: false`). Siguen abiertos: validar con comprobantes de estructuras distintas (5), evaluar costos y experiencia del operador con más casos (6; el costo en dinero no se estimó), y la prueba E2E que llegue hasta el registro del comprobante (1, en su parte de registro real hacia WinDev).

**Evidencia E2E.** Empresa SES TEST E2E, GlobalTerra `0026-00114437`: una única inferencia real de 45,621 s (4.343 tokens de entrada, 3.040 de salida y 896 de razonamiento); 8 asociaciones verificadas por SES y aplicadas; confirmación y reapertura correctas; documento `PENDIENTE` y listo para registrar. No se registró el comprobante, no se hizo prueba concurrente real y no se persistieron respuesta de IA, advertencias, columna sintética ni netos derivados.

**Límites vigentes.** Guarda de concurrencia por proceso y no distribuida; sin cancelación del trabajo backend por desconexión del cliente; advertencias de IA no persistidas, por diseño; concurrencia real cubierta por tests y no por E2E; E2E sin registro del comprobante; y tres fallos de PostgreSQL multiempresa preexistentes y ajenos.

**Los experimentos de las secciones 5 y 9 no son la implementación.** Siguen siendo evidencia local de viabilidad sobre documentos concretos y no constituyen una validación estadística.

## 11. IA contextual por etapas (14/10/2026)

**Qué se implementó.** Review V2 ofrece la IA por etapas: columnas, cantidad y presentación, y economía del detalle, después de una correspondencia de artículos sin IA que ahora va inmediatamente después del encabezado. Cada etapa se inicia con un botón, recibe toda la evidencia verificada (incluido el pie), los datos maestros y las decisiones previas del operador, y SES la verifica con los proyectores y evaluadores ya usados por la interpretación integral, que se retiró del recorrido activo. Detalle funcional y límites: [Estado Actual](../00-Proyecto/Estado-Actual.md); contrato HTTP: [API REST](03-API-REST.md).

**Correcciones previas a la prueba real.** La etapa económica resuelve el detalle completo con una sola acción (incluida la alícuota de IVA de conceptos, verificada por SES y decidida por el operador); la acción independiente de descuentos con IA se ocultó del recorrido; la correspondencia permite reclasificar en ambos sentidos con huellas emitidas por el backend; las tres etapas usan razonamiento alto; y la limpieza de aprendizajes para la prueba limpia quedó como script acotado por proveedor con vista previa.

**Validación actualizada al 20/10/2026.** Las pruebas automatizadas cubren contratos, contexto enviado, cálculo y verificación SES, contradicciones, invalidación, persistencia del perfil y ausencia de llamadas automáticas cuando existe un perfil compatible. El recorrido por etapas y la reutilización posterior del aprendizaje se probaron manualmente con IA real y facturas Trafigura. Esta evidencia no demuestra generalización a otros proveedores ni habilita por sí sola la autocorrección iterativa diagnosticada en la sección 12.

## 12. Diagnóstico de autocorrección iterativa sobre Baidist (21/10/2026)

**Estado:** experimento aislado ejecutado y documentado el 21/10/2026; la autocorrección de una hipótesis incorrecta sigue pendiente de validación. No se modificaron el Wizard, los servicios productivos ni los contratos HTTP.

### 12.1 Caso y resultado del diagnóstico

La factura de referencia es Baidist Factura A `0013-00044198`, 25/06/2026. En una prueba anterior la IA propuso conceptualmente `TOTAL / UND` como Precio Costo Unitario SES; el recorrido manual posteriormente confirmado por el operador utilizó `PRECIO - IMP INT`, con ambos operandos por unidad impresa. La fórmula confirmada es sólo el criterio externo con el que deberá evaluarse el resultado final: no debe anticiparse al modelo en ninguna de las inferencias experimentales.

El evaluador actual no posee una regla semántica que rechace una fórmula por incluir indebidamente un impuesto ni compara hipótesis alternativas para preferir la económicamente correcta. `evaluarEconomiaDocumentoCompras` valida la gramática, las columnas y magnitudes, calcula el Precio Costo Unitario SES, los tributos y el ajuste contra el neto documental. `verificarEconomia` marca `AJUSTE_PRECISION_NO_EXPLICADO` cuando el ajuste absoluto supera `Cantidad SES × 0,000001 + 0,01`; si no quedan pendientes, `conciliarEconomiaDocumentoCompras` contrasta neto, IVA, tributos de línea, total y totales impresos dentro de sus tolerancias.

Por lo tanto:

- si `TOTAL / UND` no explica el neto, SES puede detectarla indirectamente por el ajuste excesivo y, cuando corresponde, por `CONCILIACION_NO_CIERRA`;
- si la hipótesis concilia dentro de tolerancia, el evaluador puede aceptarla aunque sea económicamente incorrecta;
- la conciliación prueba consistencia matemática, no la política empresarial del Precio Costo;
- el diagnóstico público `CONCILIACION_NO_CIERRA` es menos informativo que el objeto interno de conciliación, que conserva valores calculados/documentales, tolerancias y comprobaciones por dimensión.

### 12.2 Retroalimentación posible

Los servicios ya producen información estructurada suficiente para ensayar una segunda inferencia: `incoherencias`, `pendientes`, `contradicciones`, propuestas económicas por renglón, ajustes y conciliación. Una segunda consulta podría recibir la evidencia original inmutable, la primera hipótesis y esos diagnósticos, manteniendo como fijas las decisiones confirmadas de clasificación, columnas, matching y cantidad.

La segunda evaluación debe ejecutarse desde cero sobre otra copia del mismo snapshot. No debe reutilizar importes calculados por la IA ni convertir automáticamente la propuesta en una decisión del operador. También debe detenerse ante error de transporte, repetición canónica de la hipótesis, ausencia de mejora o segundo intento consumido.

### 12.3 Diseño del experimento aislado

Se implementó `backend/scripts/experimentos/autocorreccionEconomiaBaidist.js`, acompañado por `autocorreccionEconomiaBaidist.test.mjs`, fuera del flujo productivo y con estas condiciones:

1. reconstruir en memoria el estado inmediatamente anterior a `ECONOMIA` desde evidencia documental y decisiones legítimamente anteriores;
2. excluir la regla `PRECIO_COSTO` confirmada, resoluciones económicas, perfiles aprendidos, resultados anteriores y cualquier texto que revele la fórmula esperada;
3. generar y registrar hashes SHA-256 del snapshot y del texto exacto de cada consulta;
4. realizar como máximo dos inferencias, ambas con `store: false` y sin reintentos de transporte;
5. evaluar cada respuesta con `proyectarReglas`, `prepararResolucionesEconomicasConMaestros`, `evaluarEconomiaDocumentoCompras`, `conciliarEconomiaDocumentoCompras` y/o `verificarRespuestaEtapa`;
6. construir la segunda entrada sólo con la evidencia original, la primera hipótesis y los diagnósticos verificables de SES, sin incluir la solución conocida;
7. no invocar confirmación, aprendizaje, endpoints del Wizard ni ninguna escritura en PostgreSQL;
8. conservar respuestas, fórmulas canónicas, evaluaciones por renglón, ajustes, conciliaciones, diagnósticos, uso y duración para comparar ambos intentos.

El script histórico `resolverPrecioCostoBaidistContextual.js` sirvió como antecedente para localizar y descontaminar el snapshot. Los JSON históricos y los resultados nuevos permanecen como evidencia local no versionada por contener datos comerciales, entradas y respuestas completas.

### 12.4 Resultado comprobado

La ejecución real utilizó `gpt-6-astra`, razonamiento `high`, `store: false`, `maxRetries: 0` y dos inferencias. Consumió 16.923 tokens en total: 8.042 en el primer intento y 8.881 en el segundo.

- El primer intento descubrió, sin recibir el criterio externo, `PRECIO[UNITARIO_DOCUMENTAL] - IMP INT[UNITARIO_DOCUMENTAL]`.
- SES calculó costos sin ajuste por los cinco artículos, verificó neto, IVA, tributos de línea, total y suma de totales impresos, y devolvió conciliación `CONCILIADA`.
- La respuesta de la IA quedó como `PARCIAL / CON_PENDIENTES` únicamente por cuatro ambigüedades declaradas; no hubo incoherencias, pendientes determinísticos ni contradicciones.
- El segundo intento recibió por diseño la primera propuesta y la conciliación detallada de SES. Mantuvo la misma hipótesis, pasó a `RESUELTO` y redujo las ambigüedades de cuatro a tres. El ciclo informó hipótesis repetida y no hubo cambio de fórmula.
- No hubo intentos de escritura en PostgreSQL, persistencia de propuestas, aprendizaje ni modificación de la factura. La única escritura fue el JSON local de resultados.

La fórmula del criterio externo aparece naturalmente en la segunda consulta porque ya había sido descubierta por el primer intento. Esto no constituye una filtración del resultado esperado: la auditoría confirmó que el primer prompt no contenía esa fórmula ni resoluciones económicas previas.

### 12.5 Limitaciones y observaciones pendientes

El caso no demostró autocorrección: la primera hipótesis ya era económicamente correcta y SES la había verificado y conciliado. Sigue siendo necesaria una prueba donde el primer intento produzca una hipótesis incorrecta pero estructuralmente válida, para observar si la conciliación detallada permite corregirla sin revelar la solución.

La IA señaló una discrepancia entre las columnas 4 y 5 vinculadas con cantidad: la columna 4 estaba confirmada como `CANTIDAD` aunque mostraba `x0`, mientras la columna 5, confirmada como `NO_APLICA`, coincidía con cantidades impresas y confirmadas. Es una observación para investigación futura; este cierre no cambia clasificaciones ni resoluciones existentes.

El experimento también mostró que no conviene repetir automáticamente una inferencia económicamente verificada y conciliada sólo porque el modelo declara ambigüedades narrativas. Un criterio futuro de segundo intento debería distinguir bloqueos determinísticos de ambigüedades explicativas. Para experimentos posteriores debe conservarse la conciliación detallada —valores calculados y documentales, tolerancias y comprobaciones— como retroalimentación, en lugar de reducirla al diagnóstico agregado `CONCILIACION_NO_CIERRA`.

### 12.6 Criterio de cierre y límite arquitectónico

El experimento quedó reproducible y separado de producción, y confirmó que los diagnósticos estructurados pueden transportarse a un segundo intento. No demostró todavía que esos diagnósticos induzcan una hipótesis materialmente distinta ni que corrijan una interpretación económica equivocada. También seguirá siendo un resultado válido que una hipótesis incorrecta concilie y resulte aceptada: demostraría que la autocorrección basada sólo en conciliación no alcanza y que antes de automatizarla se necesita una regla económica adicional debidamente definida.

No se propone incorporar todavía un agente ni un bucle en producción. La alternativa de mínima complejidad, si el experimento la justifica, es un segundo intento acotado dentro de los servicios actuales. Cualquier evolución productiva deberá conservar el Wizard, la autoridad determinística de SES, la aplicación y confirmación por el operador y la prohibición de modificar resoluciones ya confirmadas.

## 13. Review V3 — Paso 1: clasificador determinístico de la verificación económica (22/10/2026)

**Estado:** implementado y probado con resultados reales del verificador de etapas. No está conectado al circuito productivo: no cambia `estadoResultado`, el contrato HTTP, la aplicación de propuestas, la confirmación ni la persistencia, y no agrega llamadas a OpenAI. Lo consume la retroalimentación del Paso 2 (sección 14) y lo usará el segundo intento del Paso 3.

### 13.1 Contrato

`clasificarVerificacionEconomia(resultado)` en `backend/src/services/clasificacionVerificacionEconomiaService.js` recibe el resultado de `verificarRespuestaEtapa` para `ECONOMIA` y devuelve, sin mutarlo:

```text
{
  clasificacion: ACEPTADA_DETERMINISTICAMENTE | RECHAZADA_CORREGIBLE | REQUIERE_DATOS_O_OPERADOR | NO_EVALUABLE,
  motivo: null | RESULTADO_NO_ECONOMICO | RESULTADO_INCOMPLETO | CONCILIACION_AUSENTE
        | CONCILIACION_INCONSISTENTE | DIAGNOSTICO_NO_CLASIFICABLE,   // sólo para NO_EVALUABLE
  diagnosticos: [{ origen: INCOHERENCIA | PENDIENTE | CONTRADICCION, codigo, motivoEvaluador,
                   categoria: CORREGIBLE | REQUIERE_DATOS_O_OPERADOR | NO_EVALUABLE, renglones }],
  conciliacion: { estado, motivo } | null
}
```

Usa sólo información determinística de SES: `incoherencias`, `pendientes`, `contradicciones`, `calculos.propuestasEconomicas[].motivo` y `calculos.conciliacionEconomica`. Ignora `estadoIA`, `requiereOperadorIA` y las ambigüedades declaradas por la IA; por eso una propuesta como la de Baidist —conciliada, sin diagnósticos SES, pero `PARCIAL` con ambigüedades narrativas— queda `ACEPTADA_DETERMINISTICAMENTE` aunque Review V2 siga mostrándola `CON_PENDIENTES`. Aceptada no significa confirmada: la confirmación sigue siendo del operador.

### 13.2 Reglas

1. Resultado que no es de `ECONOMIA`, listas de diagnósticos ausentes o sin código, estado inconsistente con las incoherencias o cálculos ausentes sin incoherencias → `NO_EVALUABLE`.
2. Sin diagnósticos: `ACEPTADA_DETERMINISTICAMENTE` sólo con conciliación `CONCILIADA`; si falta o no concilia → `NO_EVALUABLE`. Una conciliación no satisfecha sin `CONCILIACION_NO_CIERRA` también es `NO_EVALUABLE`.
3. Con diagnósticos, prevalece la categoría más restrictiva: `NO_EVALUABLE` (código o motivo desconocido) > `REQUIERE_DATOS_O_OPERADOR` > `RECHAZADA_CORREGIBLE`. Un caso mixto con un bloqueo no corregible nunca habilita otra inferencia, porque ese bloqueo impide verificar si sería útil.

### 13.3 Códigos y categorías (lista cerrada)

| Origen | Código | Categoría |
| --- | --- | --- |
| Incoherencia | `RENGLON_INEXISTENTE`, `RENGLON_SIN_DECISION`, `ALICUOTA_EN_DESCUENTO`, `ASOCIACION_INVALIDA`, `DESCUENTO_NO_NEGATIVO`, `REGLA_COLUMNA_INEXISTENTE`, `REGLA_COLUMNA_SIN_SEMANTICA`, `REGLA_DESCUENTO_SIN_ASOCIACION`, `REGLA_INVALIDA` | Corregible |
| Incoherencia | `RESPUESTA_IA_INVALIDA` | No evaluable |
| Pendiente | `REGLA_COLUMNA_NO_ECONOMICA`, `AGRUPACION_RECHAZADA`, `AJUSTE_PRECISION_NO_EXPLICADO` | Corregible |
| Pendiente | `REGLA_ENCABEZADO_NO_UNICO`, `PRECIO_COSTO_NO_DETERMINADO`, `IMP_INTERNO_NO_DETERMINADO`, `ICL_NO_DETERMINADO`, `IDC_NO_DETERMINADO`, `REGLA_VIGENTE_NO_CONTEMPLADA` | Requiere datos u operador |
| Pendiente | `EVALUACION_SES_NO_RESUELTA` con motivo `EXPRESION_INVALIDA`, `DIVISION_POR_CERO`, `RESULTADO_NEGATIVO`, `COLUMNA_NO_ENCONTRADA`, `REGLA_PRECIO_AUSENTE` | Corregible |
| Pendiente | `EVALUACION_SES_NO_RESUELTA` con cualquier otro motivo del evaluador (maestro, pack, cantidad, valor documental, evidencia o IVA de concepto) | Requiere datos u operador |
| Pendiente | `IVA_CONCEPTO_NO_VERIFICADO` con motivo `IVA_CONCEPTO_NO_RESOLUBLE` | Corregible |
| Pendiente | `IVA_CONCEPTO_NO_VERIFICADO` con motivo de evidencia, tributo, cantidad o total del concepto | Requiere datos u operador |
| Pendiente | `CONCILIACION_NO_CIERRA` con conciliación `DIFERENCIA_DOCUMENTAL` | Corregible |
| Pendiente | `CONCILIACION_NO_CIERRA` con conciliación `DATOS_INSUFICIENTES` | Requiere datos u operador |
| Contradicción | `CONTRADICE_ARTICULO_ASOCIADO`, `CONTRADICE_TRIBUTO_CONFIRMADO` | Corregible |
| Contradicción | `CANTIDAD_NO_CONFIRMADA`, `COLUMNAS_CONFIRMADAS_INCOMPLETAS`, `COLUMNAS_CONFIRMADAS_AMBIGUAS` | Requiere datos u operador |
| Cualquiera | Código o motivo no listado | No evaluable |

Criterios: es corregible lo que la propuesta de la IA causa y otra inferencia sobre la misma evidencia podría cambiar, incluido apartarse de una decisión que el operador ya confirmó. Requiere datos u operador lo que depende de evidencia, maestros o decisiones todavía no tomadas, y lo que la IA declaró no determinable. `REGLA_PRECIO_AUSENTE` es consecuencia de una regla de precio incompleta: su clase la define el diagnóstico causal que siempre la acompaña.

### 13.4 Riesgos y pendientes

- `CONCILIACION_NO_CIERRA` por diferencia documental se considera corregible aunque también podría originarse en un total mal leído; el orquestador deberá detenerse si el segundo intento no mejora.
- Las contradicciones con decisiones confirmadas se tratan como corregibles: el operador es la autoridad. Un caso como la discrepancia de columnas 4 y 5 de Baidist muestra que la IA podría tener razón; esa revisión sigue siendo del operador.
- Paso 3: segundo intento V3 único sólo para `RECHAZADA_CORREGIBLE`, retroalimentación con la conciliación detallada, detención por error de transporte, hipótesis repetida o falta de mejora, y sin aplicar, confirmar ni persistir automáticamente.

## 14. Review V3 — Paso 2: retroalimentación estructurada SES → IA para ECONOMIA (22/10/2026)

**Estado:** implementado y probado con verificaciones reales del verificador de etapas. Desde el Paso 3 (sección 15) lo usa el ciclo de `ECONOMIA`; el módulo en sí no llama a OpenAI y no modifica `estadoResultado`, el contrato HTTP, el Wizard, la aplicación, la confirmación, la persistencia, el aprendizaje ni el frontend.

### 14.1 Contrato `REVIEW_V3_FEEDBACK_1`

`construirRetroalimentacionEconomiaV3({ intentoAnterior, respuesta, resultado })` en `backend/src/services/retroalimentacionVerificacionEconomiaService.js`:

- `intentoAnterior`: número entero positivo del intento evaluado.
- `respuesta`: respuesta estructurada de la IA en ese intento (contrato `review_etapa_economia_v1`).
- `resultado`: su verificación SES (`verificarRespuestaEtapa` con etapa `ECONOMIA`).

Devuelve siempre la misma forma, sin mutar los argumentos:

```text
{
  version: 'REVIEW_V3_FEEDBACK_1', etapa: 'ECONOMIA', intentoAnterior,
  veredicto: { clasificacion, motivo },            // del clasificador del Paso 1
  habilitaReintento: boolean,
  motivoSinRetroalimentacion: null | INTENTO_ANTERIOR_INVALIDO | VEREDICTO_NO_CORREGIBLE | HIPOTESIS_NO_DISPONIBLE,
  retroalimentacion: null | {
    hipotesisAnterior: { precioCosto: { estado, tokens }, impInterno, icl, idc,
                         renglonesNoArticulo: [{ numeroLinea, rol, articuloAsociado, alicuotaIva }] },
    diagnosticos: [{ origen, codigo, categoria, motivoEvaluador, renglones, columnas, mensaje }],
    evaluacionPorRenglon: [{ numeroLinea, estado, motivo, resolucionEconomica }],
    conciliacion: { estado, motivo, comprobaciones, calculados, documentales, tolerancias } | null,
    restricciones: [{ codigo, texto }]
  }
}
```

Sólo `RECHAZADA_CORREGIBLE` habilita reintento. `ACEPTADA_DETERMINISTICAMENTE`, `REQUIERE_DATOS_O_OPERADOR` y `NO_EVALUABLE` devuelven `habilitaReintento: false`, `retroalimentacion: null` y `VEREDICTO_NO_CORREGIBLE`. Un veredicto corregible sin una respuesta válida para el contrato de la etapa devuelve `HIPOTESIS_NO_DISPONIBLE`. La categoría de cada diagnóstico es la del clasificador del Paso 1; el módulo no clasifica por su cuenta.

### 14.2 Lista blanca

- **Hipótesis anterior:** tokens de `precioCosto` (`tipo` y, según el tipo, `ordenColumna`, `magnitud` o `valor`); `estado`, `ordenColumna` y `magnitud` de `impInterno`, `icl` e `idc`; rol, artículo asociado y alícuota de cada renglón no artículo. Cubre fórmula, tributos, descuentos asociados y roles. Se toma de la respuesta de la IA y no de la proyección SES, porque ésta no existe cuando hay incoherencias.
- **Diagnósticos:** código, categoría y motivo del evaluador según el Paso 1, más renglones, columnas y el mensaje SES.
- **Evaluación por renglón:** `numeroLinea`, `estado` y `motivo` de `calculos.propuestasEconomicas`. Por componente: `precioCosto` (estado, motivo, valor unitario documental y SES propuesto); `impInterno`, `icl` e `idc` (estado, motivo, origen, valor y magnitud documentales, valor SES propuesto); `ajustePrecisionNeto` (estado, motivo, neto documental, ajuste propuesto); `iva` de conceptos (estado, motivo, importe documental, alícuota propuesta).
- **Conciliación:** las claves que devuelve `conciliarEconomiaDocumentoCompras`: comprobaciones, valores calculados y documentales, tributos globales no distribuidos, suma y diferencia de totales impresos y tolerancias. Los importes se copian como cadenas decimales, sin recálculo; una clave ausente queda en `null`.
- **Restricciones:** `DECISIONES_OPERADOR_INMUTABLES`, `SOLO_HIPOTESIS_MODIFICABLE`, `SIN_DATOS_INVENTADOS` y `SIN_FORZAR_CONCILIACION`.

**Excluido:** valores y estados confirmados (`valorUnitarioSesConfirmado`, `valorConfirmado`, `alicuotaConfirmada`, `ivaTipoIdConfirmado`), reglas confirmadas o vigentes, perfiles, la propuesta proyectada por SES con encabezados, explicaciones, ambigüedades, estado y pedido de operador de la IA, metadatos, prompts y la evidencia documental. Las decisiones del operador no se duplican: viajan en la evidencia original que el Paso 3 reenvía; aquí sólo se declara que son inmutables.

### 14.3 Limitaciones detectadas

- `verificarEconomia` calcula la tolerancia del ajuste por renglón (`cantidadSes × 0,000001 + 0,01`) pero no la expone. El contrato no la incluye para no reconstruir un cálculo de SES; el diagnóstico `AJUSTE_PRECISION_NO_EXPLICADO` y el ajuste propuesto identifican el renglón afectado.
- La conciliación expone pares calculado/documental y una sola diferencia (`diferenciaTotalesImpresos`); las demás diferencias no se calculan aquí.
- Con un renglón sin explicar o una regla incompleta, SES no ejecuta la conciliación y `conciliacion` queda en `null`. Con incoherencias tampoco hay evaluación por renglón.
- Exponer esos datos requeriría modificar `verificacionEtapasReviewService.js`; no se hizo en este paso.

### 14.4 Preparación para el Paso 3

El Paso 3 deberá reenviar la evidencia y las decisiones originales de la etapa junto con este contrato, ejecutar a lo sumo una segunda inferencia sólo cuando `habilitaReintento` sea verdadero, volver a verificar desde cero con SES y detenerse ante error de transporte, hipótesis repetida o falta de mejora. La confirmación sigue siendo del operador.

## 15. Review V3 — Paso 3: ciclo acotado de autocorrección de ECONOMIA (22/10/2026)

**Estado:** implementado e integrado en `POST /api/documentos-compras/:id/interpretar-etapa` para la etapa `ECONOMIA`, con el mismo contrato HTTP de V2, **detrás del interruptor temporal `SES_REVIEW_V3_ECONOMIA_HABILITADO` (apagado por omisión, sección 15.8)**. Probado con respuestas de IA simuladas y verificaciones SES reales; **no se ejecutó todavía con la API real**. `COLUMNAS`, `CANTIDAD` y `PIE` no cambian. El frontend no cambia y no se exponen metadatos nuevos (Paso 4).

### 15.1 Arquitectura

`interpretarEtapa` (`revisionDocumentoComprasService.js`) valida el pedido y arma la evidencia como en V2; para `ECONOMIA` delega en `interpretarEconomiaConAutocorreccion`, que ejecuta `ejecutarCicloEconomiaV3` (`cicloAutocorreccionEconomiaService.js`):

1. Primera inferencia: `interpretacionEtapas.consultarIA({ etapa, evidencia })`, idéntica a V2.
2. Verificación SES (`verificarRespuestaEtapa`) y clasificación del Paso 1.
3. `ACEPTADA_DETERMINISTICAMENTE`, `REQUIERE_DATOS_O_OPERADOR` o `NO_EVALUABLE` → fin con el primer resultado. Las ambigüedades narrativas no motivan reintento.
4. `RECHAZADA_CORREGIBLE` → retroalimentación del Paso 2; si no habilita reintento, fin.
5. Segunda y última inferencia: misma evidencia original (con las decisiones del operador), instrucciones de la etapa más `INSTRUCCIONES_SEGUNDO_INTENTO_ECONOMIA` y el contrato `REVIEW_V3_FEEDBACK_1`.
6. Verificación SES desde cero, con la misma base, decisiones y datos maestros.
7. Selección determinística y devolución del resultado verificado elegido. Nada se aplica, confirma ni persiste.

Los maestros, el catálogo de IVA y las reglas vigentes se leen una vez, después de la primera inferencia (como en V2), y se reutilizan. `consultarIA` sólo acepta retroalimentación para `ECONOMIA` con versión `REVIEW_V3_FEEDBACK_1` y `habilitaReintento: true`; otra cosa falla antes de llamar a OpenAI.

### 15.2 Selección

Sólo con resultados SES (nunca con la confianza, la explicación o las ambigüedades del modelo):

| Caso | Detención | Resultado devuelto |
| --- | --- | --- |
| Primera aceptada | `PRIMERA_ACEPTADA` | primera |
| Primera no corregible | `PRIMERA_NO_CORREGIBLE` | primera |
| Retroalimentación no habilitante | `SIN_RETROALIMENTACION` | primera |
| Sin presupuesto para la segunda | `PRESUPUESTO_AGOTADO` | primera |
| Segunda fallida (API, timeout, presupuesto) | `SEGUNDA_FALLIDA` | primera |
| Segunda fuera de contrato | `SEGUNDA_INVALIDA` | primera |
| Falla al verificar la segunda | `VERIFICACION_SEGUNDA_FALLIDA` | primera |
| Misma hipótesis canónica | `HIPOTESIS_REPETIDA` | primera |
| Segunda aceptada | `SEGUNDA_ACEPTADA` | segunda |
| Segunda corregible con diagnósticos que son subconjunto estricto de los del primero | `SEGUNDA_MEJORA_ESTRICTA` | segunda |
| Mismos diagnósticos | `SEGUNDA_EMPATE` | primera |
| Segunda no corregible, o con superconjunto de diagnósticos | `SEGUNDA_PEOR` | primera |
| Cualquier otra combinación | `SEGUNDA_INCOMPARABLE` | primera |

La hipótesis canónica es la proyección del Paso 2 (`proyectarHipotesisEconomica`): fórmula, tributos y renglones no artículo, sin explicación, ambigüedades, estado ni pedido de operador. Un diagnóstico se identifica por origen, código, renglones y columnas. No hay puntaje: si no puede demostrarse una mejora estricta, se conserva la primera. Desde el Paso 5, la comparación excluye los diagnósticos diferidos y descompone la conciliación por comprobación fallida (sección 17.4).

### 15.3 Límites de intentos y tiempo

- Máximo absoluto de dos inferencias: el ciclo tiene dos puntos de llamada y un contador que rechaza una tercera. El cliente OpenAI conserva `maxRetries: 0`.
- Presupuesto total del ciclo (inferencias y verificaciones): 900 s por omisión (`SES_REVIEW_V3_ECONOMIA_PRESUPUESTO_MS`, entre 120 s y 1200 s; fuera de rango se usa el valor por omisión). La primera inferencia conserva su plazo V2 (600 s). La segunda sólo empieza si quedan al menos 120 s y su plazo total se acota a lo que resta, con el mismo mecanismo de cancelación real que V2 (`AbortSignal` del plazo y timeout del SDK); nunca supera los 600 s de la etapa. Los demás timeouts no cambian.
- Justificación: las inferencias reales de `ECONOMIA` duraron 41 a 60 s (Baidist, sección 12); 900 s permiten una primera inferencia en el peor caso de V2 y todavía un segundo intento acotado.

### 15.4 Concurrencia

Todo el ciclo ocupa **una** entrada de la guarda existente (`ejecutarCicloConGuardaIA` en `iaContextualOperacion.js`), sin liberarla entre intentos; las llamadas internas usan `consultarIAConGuarda` con `guardaYaOcupadaPorCiclo`, de modo que conservan el registro y la traducción de errores de V2. Un pedido concurrente sobre el mismo documento recibe `IA_ANALISIS_EN_CURSO`. La guarda sigue siendo en memoria y por proceso: no es distribuida.

### 15.5 Errores

Los errores de la primera inferencia y de su verificación se propagan como en V2. Cualquier falla del segundo intento conserva el primer resultado verificado y responde 200 con él; la falla queda en el log de la llamada (`ia_contextual`) y en el del ciclo. No se persiste ningún resultado parcial ni se presenta como autocorrección una segunda inferencia que no se eligió.

### 15.6 Telemetría

Además del log `ia_contextual` de cada llamada, el ciclo dejaba una línea `evento: "ia_review_v3_economia"` (reemplazada en el Paso 4.1 por `ia_review_economia`, sección 16) con, por lista blanca: inferencias, detención, intento seleccionado, duración del ciclo y, por intento, número, motivo de ejecución, clasificación SES, estado de conciliación, duración, modelo, tokens de entrada, salida y totales y el código de error público si falló. Nunca contiene prompts, evidencia, respuestas ni hipótesis. No se modificó el esquema de base.

### 15.7 Limitaciones y pendientes para el Paso 4

- El ciclo no fue probado todavía con OpenAI real; la eficacia de la autocorrección sigue sin demostrarse.
- Un pedido de `ECONOMIA` puede durar hasta el presupuesto del ciclo (900 s por omisión, 1200 s máximo): cualquier proxy delante de Node debe tolerarlo. No hay cancelación si el cliente se desconecta.
- La comparación por subconjunto de diagnósticos es conservadora: una segunda propuesta mejor que cambie un bloqueo por otro distinto se descarta.
- Las limitaciones de datos del Paso 2 (tolerancia por renglón y diferencias no expuestas) siguen vigentes.
- Paso 4: exponer públicamente los metadatos del ciclo (intentos, selección y motivo) — hecho en el Paso 4.1 (sección 16) — y su presentación al operador (pendiente).

### 15.8 Interruptor temporal `SES_REVIEW_V3_ECONOMIA_HABILITADO`

Agregado el 22/10/2026 para activar V3 de forma controlada; es transitorio y se evaluará retirarlo una vez validado V3.

- Sólo el valor exacto `true` activa el ciclo. Ausente, `false` o cualquier otro valor (`TRUE`, `1`, `yes`, con espacios, vacío) dejan `ECONOMIA` en V2. La lectura es `obtenerReviewV3EconomiaHabilitado` en `backend/src/config/openaiEtapasConfig.js`.
- **Apagado (por omisión):** `interpretarEtapa` ejecuta exactamente el camino V2: una inferencia por `consultarIAConGuarda` (guarda tomada y liberada alrededor de esa llamada), sus errores públicos, el plazo de 600 s de la etapa y la verificación SES habitual. No se construye retroalimentación ni se ejecuta el ciclo. Desde el Paso 4.1 la respuesta y el log informan `modo: "V2"` (sección 16).
- **Encendido:** `ECONOMIA` usa el ciclo de las secciones 15.1 a 15.7.
- `COLUMNAS`, `CANTIDAD` y `PIE` no dependen del interruptor. El contrato HTTP es el mismo en ambos casos.

## 16. Review V3 — Paso 4.1: observabilidad de ECONOMIA (22/10/2026)

**Estado:** implementado y probado con respuestas simuladas, sin llamadas reales a OpenAI. No cambia las reglas económicas, la clasificación, la retroalimentación, la política de selección ni el interruptor.

La respuesta de `POST /interpretar-etapa` con etapa `ECONOMIA` agrega un campo **opcional y aditivo**, `observabilidadEconomia`, al final del objeto. Los campos anteriores, `estado`, la propuesta, los errores públicos y las reglas de aplicación y confirmación no cambian. El frontend actual lo ignora: valida la respuesta sin exigir claves exactas y sólo aplica `propuesta`. No forma parte de los datos confirmados ni de los aprendizajes: el pedido no escribe en la base y la confirmación no transporta resultados de IA. Lógica: `backend/src/services/observabilidadEconomiaService.js`.

### 16.1 Contrato `REVIEW_V3_OBSERVABILIDAD_1`

| Campo | Significado |
|---|---|
| `version` | `REVIEW_V3_OBSERVABILIDAD_1`. |
| `modo` | `V2` (interruptor apagado) o `V3` (ciclo de autocorrección). |
| `inferenciasIniciadas` | Llamadas al modelo iniciadas (1 o 2), terminen o no. |
| `respuestasRecibidas` | Intentos con respuesta del modelo (excluye errores de API y timeouts). |
| `intentosVerificados` | Intentos cuya respuesta SES verificó. |
| `intentoSeleccionado` | Número del intento cuya verificación se devuelve. Siempre es un intento verificado. |
| `motivoDetencion` | Por qué terminó el ciclo (tabla 16.2). `null` en V2. |
| `clasificacionSES` | Clasificación del Paso 1 del intento seleccionado. `null` en V2: no se clasifica sólo para observar. |
| `estadoConciliacion` | `calculos.conciliacionEconomica.estado` del intento seleccionado; `null` si SES no la calculó. |
| `duracionTotalMs` | Duración medida por el servidor: en V3, del ciclo (desde que obtuvo la guarda hasta la selección); en V2, de la inferencia más la verificación. |
| `intentos[]` | Por intento: `numero`, `motivoEjecucion` (`PRIMERA_INFERENCIA` o `RECHAZADA_CORREGIBLE`, el veredicto que justificó la segunda), `resultado`, `clasificacionSES`, `estadoConciliacion`, `duracionMs` (la que informa el cliente de IA; `null` si no hubo respuesta) y `error` (código público, o `null`). |

`intentos[].resultado` distingue intento iniciado, respuesta recibida y verificación:

| Resultado | Respuesta recibida | Verificado por SES |
|---|---|---|
| `VERIFICADO` | sí | sí |
| `RESPUESTA_INVALIDA` | sí, fuera de contrato | no |
| `VERIFICACION_FALLIDA` | sí | no (falló la verificación) |
| `INFERENCIA_FALLIDA` | no (error de API, timeout, saldo) | no |

### 16.2 Motivos de detención (V3)

| Motivo | Intentos | Seleccionado |
|---|---|---|
| `PRIMERA_ACEPTADA` | 1 | 1 |
| `PRIMERA_NO_CORREGIBLE` | 1 | 1 |
| `SIN_RETROALIMENTACION` | 1 | 1 |
| `PRESUPUESTO_AGOTADO` (no queda tiempo para iniciar la segunda) | 1 | 1 |
| `SEGUNDA_FALLIDA` (error o timeout de la segunda) | 2 iniciadas, 1 respuesta | 1 |
| `SEGUNDA_INVALIDA` / `VERIFICACION_SEGUNDA_FALLIDA` | 2 respuestas, 1 verificada | 1 |
| `HIPOTESIS_REPETIDA` | 2 | 1 |
| `SEGUNDA_ACEPTADA` / `SEGUNDA_MEJORA_ESTRICTA` | 2 | 2 |
| `SEGUNDA_EMPATE` / `SEGUNDA_PEOR` / `SEGUNDA_INCOMPARABLE` | 2 | 1 |

### 16.3 V2 y V3

- **V2:** una inferencia, sin clasificador ni retroalimentación; `motivoDetencion` y `clasificacionSES` son `null`. La cantidad de llamadas, la verificación y la guarda no cambian.
- **V3:** los datos salen de la telemetría que el ciclo del Paso 3 ya producía; sólo se agregó el `resultado` de cada intento.
- `COLUMNAS`, `CANTIDAD`, `PIE` y la respuesta `NO_APLICABLE` (sin columnas, sin inferencia) no llevan el campo.
- Si la primera inferencia falla, el error público es el de V2 y no hay propuesta ni observabilidad: ese error ya lo registra el log `ia_contextual` de `consultarIAConGuarda`.

### 16.4 Registro operativo

Cada pedido de `ECONOMIA` resuelto deja una línea `evento: "ia_review_economia"` (reemplaza a `ia_review_v3_economia`), con `empresaId`, `usuarioId`, `documentoId`, el mismo resumen y, por intento, además `modelo`, `inputTokens`, `outputTokens` y `totalTokens` (`null` si no hubo respuesta). Es lista blanca: nunca prompts, evidencia, contenido de la factura, fórmulas, importes, respuestas de IA ni retroalimentación. No duplica el log `ia_contextual` por llamada. Una falla al construir o registrar la observabilidad nunca altera el resultado: en el peor caso la respuesta sale sin el campo.

### 16.5 Ejemplo sanitizado (respuesta simulada, segunda aceptada)

```json
{
  "ok": true, "etapa": "ECONOMIA", "estado": "VERIFICADA", "propuesta": { "…": "sin cambios" },
  "metadatos": { "modelo": "<modelo>", "razonamiento": "high", "duracionMs": 46500 },
  "observabilidadEconomia": {
    "version": "REVIEW_V3_OBSERVABILIDAD_1",
    "modo": "V3",
    "inferenciasIniciadas": 2,
    "respuestasRecibidas": 2,
    "intentosVerificados": 2,
    "intentoSeleccionado": 2,
    "motivoDetencion": "SEGUNDA_ACEPTADA",
    "clasificacionSES": "ACEPTADA_DETERMINISTICAMENTE",
    "estadoConciliacion": "CONCILIADA",
    "duracionTotalMs": 105000,
    "intentos": [
      { "numero": 1, "motivoEjecucion": "PRIMERA_INFERENCIA", "resultado": "VERIFICADO",
        "clasificacionSES": "RECHAZADA_CORREGIBLE", "estadoConciliacion": null, "duracionMs": 57500, "error": null },
      { "numero": 2, "motivoEjecucion": "RECHAZADA_CORREGIBLE", "resultado": "VERIFICADO",
        "clasificacionSES": "ACEPTADA_DETERMINISTICAMENTE", "estadoConciliacion": "CONCILIADA", "duracionMs": 46500, "error": null }
    ]
  }
}
```

En V2 el mismo pedido devuelve `"modo": "V2"`, `inferenciasIniciadas: 1`, `motivoDetencion: null`, `clasificacionSES: null` y un único intento `VERIFICADO`.

### 16.6 Consulta durante una prueba DEV

- En el navegador: DevTools → Red → `interpretar-etapa` → Respuesta → `observabilidadEconomia`.
- En la consola del backend: las líneas JSON con `"evento":"ia_review_economia"`.

### 16.7 Limitaciones

- Validado sólo con respuestas simuladas.
- Los errores que se propagan (primera inferencia, guarda ocupada) no generan resumen de observabilidad; quedan en el log `ia_contextual`, que no indica el modo.
- `duracionMs` por intento es la que informa el cliente de IA; `duracionTotalMs` incluye la verificación SES. No se mide la espera de red fuera de Node.
- No se informa cuánto presupuesto quedaba cuando se descartó la segunda inferencia.
- El frontend todavía no muestra estos datos (Paso 4.2).

## 17. Review V3 — Paso 5: comprobación de totales impresos diferida al pie (23/10/2026)

**Estado:** implementado y probado con respuestas simuladas. No cambia prompts, contrato de IA, gramática, tolerancias ni máximo de inferencias. En el frontend solo se agregaron dos mensajes del pie (sección 17.5). No hay lógica por proveedor.

### 17.1 Primera prueba real de V3

Primera ejecución real del ciclo, en DEV, con WINEROD A `0014-00097245`:

- dos inferencias, ambas `RECHAZADA_CORREGIBLE`;
- la segunda repitió la hipótesis, así que el ciclo terminó en `HIPOTESIS_REPETIDA` y conservó el intento 1.

La IA usó `PRECIO` como costo unitario con el descuento ya incorporado. Con esa hipótesis:

- neto (199.637,16 contra 199.637,01), IVA, impuesto interno y total quedaron dentro de tolerancia;
- solo falló `totalesImpresos`: los renglones suman 247.695,46 y el total del comprobante es 253.382,47.

La diferencia es la percepción de IVA global de 5.687,01.

### 17.2 Hallazgo

- **La causa:** `ECONOMIA` se verifica sobre un documento base sin `resolucionesPieFactura`, porque el pie todavía no se interpretó. `conciliarEconomiaDocumentoCompras` solo excluye del total esperado de renglones las percepciones **resueltas**. Por lo tanto, una percepción global pendiente hacía fallar `totalesImpresos`.
- **El efecto en V3:** el clasificador trataba cualquier `DIFERENCIA_DOCUMENTAL` como `CORREGIBLE`, y V3 pedía a la IA corregir una hipótesis por una diferencia que la economía de los renglones no puede resolver.

### 17.3 Criterio adoptado

`totalesImpresosDependenDelPie`, en `resolucionEconomicaRevisionDocumentoComprasService.js`, decide si la discrepancia de `totalesImpresos` depende del pie. Considera que sí cuando se cumplen las tres condiciones:

1. la conciliación es `NO_CONCILIADA` por `DIFERENCIA_DOCUMENTAL`;
2. la **única** comprobación fallida es `totalesImpresos`;
3. la diferencia se explica, con la misma tolerancia (0,01), excluyendo algún subconjunto de los conceptos globales del pie **todavía sin resolver**: concepto no estructural, sin resolución y con importe distinto de cero, hasta 10 conceptos.

En ese caso, `verificarEconomia` emite el pendiente `TOTALES_IMPRESOS_DEPENDEN_DEL_PIE` en lugar de `CONCILIACION_NO_CIERRA`, y el clasificador le asigna la categoría `DIFERIDO`. Fuera de este caso todo sigue igual.

- **La comprobación no se elimina:** la conciliación sigue `NO_CONCILIADA`, la comprobación sigue en `false` y ningún concepto se excluye mientras no esté resuelto.
- **Se completa al resolver el pie:** la conciliación se vuelve a ejecutar con los tributos globales resueltos y excluye solo las percepciones (`totalEsperadoLineas = total − percepciones`). Los conceptos resueltos con otro rol siguen dentro del total de los renglones. Ver la sección 17.5.
- **No se asume la naturaleza del concepto:** un concepto global pendiente que no es percepción no se excluye. Solo hace que la comprobación quede diferida hasta conocer su semántica.

### 17.4 Clasificación de lo diferido y selección entre intentos

**Clasificación (Paso 1).** `DIFERIDO` es una categoría de diagnóstico para una comprobación que depende de una etapa posterior. El diagnóstico se conserva completo en la clasificación, la respuesta y la retroalimentación, pero no decide la clasificación:

- **Solo hay diferidos:** `REQUIERE_DATOS_O_OPERADOR` con motivo `COMPROBACION_DIFERIDA`. Sin segunda inferencia.
- **Hay además diagnósticos atribuibles a la propuesta:** se clasifica solo por ellos, con las reglas de siempre. Si no hay `NO_EVALUABLE` ni `REQUIERE`, queda `RECHAZADA_CORREGIBLE`. Así una contradicción o un error de fórmula no queda oculto por lo diferido, y en la retroalimentación el diferido viaja con categoría `DIFERIDO`.
- **Lo que realmente requiere datos u operador** sigue prevaleciendo sobre lo corregible. No se agregó una prioridad global.

**Selección (Paso 3).** Para comparar los dos intentos:

- **Qué cuenta:** solo los diagnósticos atribuibles a la propuesta. Los diferidos no cuentan como bloqueo ni como mejora.
- **Conciliación por dimensión:** `CONCILIACION_NO_CIERRA` se descompone en sus comprobaciones fallidas (neto, IVA, tributos de línea, total y totales impresos), así se comparan dimensiones verificables y no solo el código agregado.
- **Cuándo se compara:** la segunda es comparable si todo lo atribuible es corregible. Incluye el caso `REQUIERE_DATOS_O_OPERADOR` por `COMPROBACION_DIFERIDA`. Una segunda con bloqueos reales no corregibles sigue siendo `SEGUNDA_PEOR`.
- **Regla de subconjunto, sin cambios:**
  - si los bloqueos de la segunda son un subconjunto estricto de los del primero, se elige la segunda (`SEGUNDA_MEJORA_ESTRICTA`);
  - si son los mismos, empate;
  - si son un superconjunto, la segunda es peor;
  - cualquier otro caso es incomparable, y se conserva la primera.

  Una segunda que agrega una contradicción o falla otra comprobación nunca se elige.

**Ejemplo:** si el primer intento tiene un error de fórmula y el segundo solo conserva `TOTALES_IMPRESOS_DEPENDEN_DEL_PIE`, se elige el segundo y el pendiente del pie sigue explícito en el resultado.

Sin cambios: máximo de dos inferencias, `HIPOTESIS_REPETIDA`, protección de decisiones confirmadas, ausencia de persistencia, prompts, contrato de IA, tolerancias y frontend.

### 17.5 Comprobación final con el pie resuelto

Lo que ECONOMIA difiere se ejecuta en el pie v2, antes de que pueda quedar `LISTA_PARA_CONFIRMAR`.

- **Qué se reutiliza:** `comprobarTotalesImpresosPieV2`, en el adaptador `entradaPieV2.js`, llama a la misma `conciliarEconomiaDocumentoCompras`. La ecuación no se duplica en `identidadEconomicaPieV2`.
- **Qué se excluye:** la conciliación recibe un parámetro opcional, `tributosGlobalesResueltos`, con los tributos globales que el resultado v2 verificado resolvió, cada uno con su importe y su rol tributario confirmado. Se excluyen de los renglones solo los que tienen rol percepción, con el mismo criterio que con las resoluciones v1. No se usa la proyección v1, porque es solo informativa y en documentos reales muchas veces no se materializa.
- **Sin dependencia circular:** el adaptador ya dependía de la conciliación, y el verificador puro del pie no cambia.

Resultados de la comprobación:

| Estado | Cuándo | Efecto |
|---|---|---|
| `SIN_TOTALES_IMPRESOS` | algún renglón no tiene total impreso | nada cambia |
| `PIE_NO_VERIFICADO` | el pie todavía no está verificado | pendiente `TOTALES_IMPRESOS_PENDIENTES_DEL_PIE`; no se aprueba |
| `NO_VERIFICABLE` | hay totales impresos, pero la conciliación no tiene datos suficientes | advertencia `TOTALES_IMPRESOS_NO_VERIFICABLES`; no se aprueba |
| `CONCILIA` | la suma cierra con el total sin las percepciones | nada cambia |
| `NO_CONCILIA` | la suma no cierra con el pie resuelto | incoherencia `TOTALES_IMPRESOS_NO_CONCILIAN` con los importes |

Con `NO_CONCILIA`:

- **Preparación:** queda `REQUIERE_OPERADOR`, sin `confirmable` ni `confirmableAlAceptar`, y la propuesta de la IA no se aplica sola.
- **Confirmación:** `confirmarInterpretacionPieV2` rechaza con `PIE_V2_NO_CONFIRMABLE`.
- **Frontend:** muestra el motivo entre los pendientes globales del pie. El contrato público de la preparación no cambia.

El paso de ECONOMIA sigue permitiendo avanzar: aplicar acepta `CON_PENDIENTES`, y `precioCostoPuedeAvanzar` no consulta la conciliación.

### 17.6 Riesgos y pendientes

- **Coincidencia accidental:** un concepto global pendiente cuyo importe coincide por azar con la diferencia difiere la comprobación. Igual se vuelve a comprobar con el pie resuelto.
- **Límite de conceptos:** con más de 10 conceptos globales pendientes no se difiere.
- **Comparación por subconjunto:** sigue siendo conservadora. Si la segunda cambia un bloqueo por otro, es incomparable aunque pueda ser mejor.
- **Selección por menos bloqueos:** una segunda que solo conserva lo diferido se elige por tener menos bloqueos atribuibles, no porque su conciliación esté completa.
- **Alcance general:** la comprobación del pie corre en todo documento v2 con totales impresos en todos los renglones, no solo cuando ECONOMIA la difirió. Un documento cuyos totales impresos no cierran con el total menos las percepciones ahora queda bloqueado en el pie.
- **Subtotales impresos con otra composición:** algunos proveedores pueden imprimir totales o subtotales de renglón con otra composición (por ejemplo, incluyendo o excluyendo otros conceptos). En esos casos la comprobación puede no conciliar. Deben investigarse desde la interpretación contextual de la IA, sin incorporar automáticamente reglas particulares al evaluador.
- **Pie v1:** el camino de pie v1 no cambia. Ahí la conciliación de la confirmación final sigue siendo informativa.
- **Validación pendiente:** falta repetir la prueba real.

## 18. Laboratorio IA — Etapa 1: contexto documental y matching (24/10/2026)

**Estado:** Paso 1 implementado y validado funcionalmente por el operador en DEV. Es experimental: sobre los datos productivos sólo lee, pero guarda matching y presentaciones confirmadas en un JSON propio del laboratorio. No llama a OpenAI, no calcula costos, no verifica economía, no aprende y no cambia Review V2/V3.

### 18.1 Objetivo

Preparar el terreno para experimentar con una interpretación integral de facturas en una sola consulta a la IA, después del matching de artículos SES. Esta etapa solo permite que el operador elija una factura real y revise el contexto que la IA recibiría: el documento original, la evidencia OCR y los artículos SES asociados. La interpretación integral queda para etapas posteriores.

### 18.2 Alcance

- **Acceso:** botón «Laboratorio IA» en Documentos de Compras, solo con el laboratorio habilitado (sección 18.5). Las demás acciones de la bandeja no cambian, y la bandeja sigue listando solo documentos `PENDIENTE`.
- **Selector:** `/documentos-compras/laboratorio-ia` lista documentos `PENDIENTE` y `PROCESADO` de la empresa (hasta 200), con filtro por estado.
- **Pantalla:** `/documentos-compras/:documentoId/laboratorio-ia`, en cuatro secciones:
  - **A. Documento original:** PDF embebido y ampliable, proveedor SES e impreso, tipo y número, estado, contrato OCR y datos del OCR.
  - **B. Evidencia OCR:** columnas con encabezados y grupo, renglones con valor impreso y normalizado, unidades y cantidades, conceptos del pie en orden, totales e IVA.
  - **C. Matching y presentación:** por renglón, descripción y código documentales, artículo SES, estado y origen del matching, datos maestros (IVA, combustible, rubro y subrubro, PackVenta, PackCompra y relación con el proveedor) y confirmación `UNIDAD`/`PACK`; PACK exige unidades enteras mayores que cero. PackVenta y PackCompra son referencias, nunca confirmaciones automáticas. Lo que falta se muestra como «Desconocido» y no se muestra el precio de costo.
  - **D. Corrección experimental:** asociar o cambiar el artículo SES de un renglón con el buscador existente, deshacer y confirmar que el artículo corresponde. Una asociación se recupera al reabrir únicamente cuando respalda una presentación confirmada y vigente. No modifica el documento, mappings, resoluciones ni artículos productivos.

### 18.3 Arquitectura mínima

- **Backend:** `laboratorioIaService.js` mantiene las lecturas del documento; `laboratorioIaPresentacionesService.js` agrega GET/PUT de presentaciones y POST de cambio de artículo bajo `/api/laboratorio-ia`. Guarda `presentaciones-matching.json` fuera del repositorio y de las bases, con identidad de empresa, documento, PDF, renglón, artículo y huella de evidencia. El matching productivo sigue siendo la `resolucionArticulo` del documento y nunca se escribe.
- **No usa `GET /revision`:** ese endpoint exige estado `PENDIENTE` y puede sincronizar con escritura. El laboratorio no sincroniza, no confirma, no aprende, no ejecuta OCR ni llama a la IA.
- **Reutiliza lectores existentes:** el PDF con `GET /api/documentos-compras/:id/pdf` (cualquier estado), los datos maestros con la ficha de WinDev (`/api/articulos/por-id`) y la búsqueda con `BuscadorArticulos` (`mostrarCosto={false}`). Visualmente reutiliza `PdfPreviewDialog` y los componentes SES.
- **Frontend:** `components/laboratorioIa/` conserva selector y pantalla y agrega presentación, sincronización por renglón e hidratación del matching experimental. PUT y POST del mismo renglón se serializan; después de cada mutación se reconcilia con GET. Si no puede conocerse el estado real, el renglón queda bloqueado hasta reintentar. No importa la página de Review ni sus efectos.
- **Multiempresa:** la misma cadena que Documentos (`autenticarRequest`, `resolverContextoEmpresa`, `resolverPrismaEmpresa`). Solo se lee la base de la empresa autenticada.
- **Sin cambios de esquema** ni tablas nuevas.

### 18.4 Pruebas

- **Backend** (`backend/tests/laboratorioIa.test.mjs`): base simulada que falla ante cualquier escritura u otra tabla. Cubre pendiente y procesado, documento sin OCR, inexistente, de otro estado o con ID inválido, aislamiento por empresa, bandera apagada (404) e importaciones solo de lectores.
- **Frontend:** además de las pruebas originales, `laboratorioIaPresentaciones.test.mjs`, `laboratorioIaSincronizacionPresentaciones.test.mjs` y `laboratorioIaHidratacionMatching.test.mjs` cubren validación de decisiones, orden y reconciliación de mutaciones, respuestas perdidas, bloqueo por estado desconocido, abandono/reapertura, restauración tras F5 y exclusión de registros pendientes, inválidos o desactualizados.
- **Datos reales de DEV** (servicio directo, solo lectura, base sin cambios): WINEROD A 14-97245 `PENDIENTE`, OCR V2, 11 artículos sin matching; BAI-EXPORT A 13-44198 `PROCESADO`, OCR V2, 5 artículos con matching.
- **Validación funcional original:** acceso, selector, PDF, OCR V2, matching de BAI-EXPORT con corrección local y Deshacer, asociación desde cero en WINEROD y datos maestros al cambiar o asociar.
- **Cierre manual del Paso 1 (Lincoln Refrescos A 0004-00257592):** renglón 1, SES 526, PACK ×6: confirmación y recuperación del artículo y la presentación después de F5 aprobadas. Renglón 2, SES 527 PACK ×6 cambiado a SES 5342: la confirmación anterior quedó invalidada, se conservó en el historial y no se reactivó tras F5. No se comprobó visualmente la recuperación del historial después de F5.

### 18.5 Habilitación en DEV

- **Backend:** `SES_LABORATORIO_IA_HABILITADO=true` en `backend/.env` y reinicio del proceso Node. Solo el valor exacto `true` lo habilita; sin él, los endpoints responden 404 antes de autenticar o leer (salvo `contexto`, que usa el circuito operativo). Con `NODE_ENV=production` la bandera no tiene efecto.
- **Frontend:** el acceso aparece sólo en desarrollo (`import.meta.env.DEV === true`) y con `VITE_LABORATORIO_IA_HABILITADO` distinta de `false`.
- **Producción:** bloqueado (Etapa 6, 07/12/2026; [documento 11](11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), sección 25).

### 18.6 Limitaciones

- **Matching de pendientes:** una factura pendiente solo trae matching si su revisión ya se confirmó (WINEROD no tiene ninguno). La corrección local permite completarlo para experimentar.
- **Datos maestros:** dependen de lo que informe la ficha de WinDev. Rubro y subrubro pueden no venir, y entonces se muestran como «Desconocido». Si el proveedor no tiene ID HFSQL, la ficha devuelve error y se muestra en la fila.
- **Búsquedas de WinDev:** son GET existentes. No se verificó del lado de WinDev que no tengan efectos.
- **Documentos anteriores a V2:** se muestran con aviso y pueden carecer de evidencia de columnas y pie.
- **Correcciones sin confirmación:** una asociación local que no tenga una confirmación vigente y válida no se recupera después de F5. Es una limitación funcional aceptada para cerrar el Paso 1.
- **Restauración conservadora:** no se recuperan borradores, registros invalidados, evidencia cambiada o sin huella, artículos que ya no puedan resolverse ni asociaciones que contradigan el matching productivo. Volver a un artículo anterior no reactiva su confirmación invalidada.
- **Historial visual:** la no reactivación después de F5 fue validada; no se validó todavía que el detalle visual del historial reaparezca después de F5.

### 18.7 Etapa 2.1 — preparación de `LABORATORIO_IA_ENTRADA_2` (31/10/2026)

**Estado:** implementada, auditada y aprobada técnicamente. Conecta las confirmaciones del Paso 1 con la entrada experimental de INTEGRAL_5, pero todavía no consulta a la IA ni ejecuta fórmulas o condiciones económicas.

- **Entrada y salida:** `GET /api/laboratorio-ia/documentos/:id/entrada-integral-5` no acepta matching ni presentaciones del navegador. Lee las confirmaciones guardadas por el backend y devuelve el JSON `LABORATORIO_IA_ENTRADA_2` sólo si está completo; de lo contrario devuelve `preparada: false`, `entrada: null` y problemas por renglón. La sección D muestra esos pendientes o habilita «Ver JSON INTEGRAL_5». El botón «Nueva Consulta IA» conserva la entrada y el contrato de INTEGRAL_3.
- **Renglones requeridos:** todo renglón que no sea `CONCEPTO` exige confirmación vigente, matching verificado y presentación válida (`UNIDAD` o `PACK` con unidades positivas). Los conceptos no requieren artículo ni presentación, pero permanecen íntegros en `observadoEnDocumento` para la interpretación económica.
- **Autoridad experimental:** el artículo confirmado en el Paso 1 alimenta tanto `confirmadoPorOperador.renglones` como `conocidoPorSes.articulosPorRenglon`, incluso si el matching productivo señala otro. Se consulta únicamente la ficha exacta de ese artículo; una respuesta del maestro que no la contenga se informa como no disponible y nunca se completa con la ficha productiva. La divergencia productiva aparece sólo en `referenciaMatchingProductivo`, fuera de la entrada INTEGRAL_5.
- **Consistencia entre lecturas:** la preparación valida primero las confirmaciones contra empresa, documento, PDF y huellas OCR por renglón. Luego exige que el contexto usado realmente para construir la entrada final conserve el mismo `documento.id`, el mismo `pdfSha256` —comparado sin distinguir mayúsculas— y la misma evidencia documental canónica completa. Un cambio transitorio o persistente devuelve una entrada no preparada; en particular, PDF A → PDF A → PDF B se rechaza aunque el OCR sea idéntico.
- **Separación:** el servicio sólo compone lectores existentes. No escribe en PostgreSQL, HFSQL, el documento, el matching productivo, las confirmaciones ni los históricos; tampoco llama a OpenAI, evalúa condiciones ni ejecuta derivaciones. INTEGRAL_3 conserva su endpoint, contrato y respuesta `{ entrada }`.
- **Riesgo aceptado:** el uso conocido de `node:vm` pertenece al intérprete económico experimental de desarrollo. Fue aceptado temporalmente para el laboratorio y no se modifica en esta etapa; la preparación 2.1 no importa ni ejecuta ese intérprete.
- **Componentes:** `preparacionEntradaIntegral5.js`, `laboratorioIaEntradaIntegral5Service.js`, `EntradaIntegral5.jsx` y el método adicional `prepararEntradaConContexto` del servicio de interpretación, que devuelve el contexto exacto usado para construir la entrada sin alterar el contrato público anterior.
- **Pruebas:** cubren autoridad B sobre A, selección estricta de la ficha B, ausencia de sustitución si falta B, confirmaciones pendientes o invalidadas, aislamiento, evidencia OCR transitoria y persistente, PDF A → A → B, hash con distinta capitalización, compatibilidad con INTEGRAL_3 y ausencia de consultas o escrituras.

### 18.8 Etapa 2.2 — compatibilidad de contratos e históricos (31/10/2026)

**Estado:** implementada, auditada y aprobada técnicamente. Permite leer ejecuciones históricas y experimentales según el contrato que declara cada respuesta, sin modificar archivos guardados ni activar todavía el circuito económico de INTEGRAL_5.

- **Registro:** `contratosLaboratorioIa.js` reconoce los identificadores reales `LABORATORIO_IA_INTEGRAL_1`, `_2`, `_3` y `_5`. INTEGRAL_1/2 son históricos, INTEGRAL_3 continúa activo e INTEGRAL_5 permanece experimental. El registro declara de forma explícita qué capacidades admite cada versión.
- **Resolución de versión:** cuando existe respuesta JSON, sólo su campo `version` textual y no vacío determina el contrato. Una respuesta sin versión válida queda `SIN_VERSION`; una versión textual no registrada queda `NO_ADMITIDO`. Ninguno de esos estados habilita visualización, derivaciones, reverificación, decisiones o validación estructural. Sólo cuando no existe respuesta JSON —por ejemplo, en una ejecución fallida— se usa `versiones.respuesta` como fallback. Esta regla corrige el bloqueante por el que una respuesta `{}` heredaba incorrectamente la versión INTEGRAL_3 guardada en la ejecución.
- **Preservación histórica:** INTEGRAL_1/2/3 conservan el circuito anterior. La identificación y la validación estructural se calculan al leer; no normalizan la respuesta, no cambian la validación almacenada y no escriben el archivo histórico. Una respuesta nunca se valida ni analiza con el esquema de otra versión.
- **INTEGRAL_5:** `laboratorioIaContratosService.js` carga y reutiliza literalmente `validarRespuestaIntegral5`. Una respuesta válida o inválida se conserva tal cual y no pasa por `analizarDerivacionesLaboratorioIa`. En esta etapa sólo están disponibles identificación y validación estructural: visualización económica, derivaciones, reverificación y decisiones permanecen deshabilitadas.
- **Interfaz:** la lista y el detalle muestran nombre y estado del contrato. INTEGRAL_1/2/3 conservan su visor; INTEGRAL_5 y los contratos no admitidos muestran un aviso, la validación estructural cuando corresponde y la respuesta original sin modificar. El botón «Nueva consulta IA» no cambió y continúa solicitando INTEGRAL_3.
- **Componentes:** `contratosLaboratorioIa.js`, `laboratorioIaContratosService.js`, `ContratoEjecucion.jsx` y las adaptaciones acotadas del servicio y visor existentes. No ejecutan fórmulas o condiciones ni consultan a OpenAI.
- **Pruebas:** cubren las cuatro versiones reconocidas, prioridad de la versión declarada, fallback sin respuesta JSON, `SIN_VERSION`, `NO_ADMITIDO`, validación INTEGRAL_5 válida e inválida, preservación de respuestas y archivos, rechazo de capacidades no disponibles y continuidad del circuito INTEGRAL_3. La regresión específica comprueba que `{}` y las versiones ausentes, vacías o no textuales no hereden INTEGRAL_3.

### 18.9 Etapa 2.3 — ejecución y verificación económica INTEGRAL_5 (31/10/2026)

**Estado:** implementada, auditada y aprobada técnicamente. Integra en el detalle de Laboratorio 1 la evaluación económica ya existente de INTEGRAL_5, sin activar nuevas consultas, confirmar resultados ni persistir aprendizaje.

- **Activación y validación:** únicamente al abrir el detalle de una ejecución cuyo contrato reconocido habilita el visor INTEGRAL_5. La respuesta debe superar `validarRespuestaIntegral5` y la entrada guardada debe ser exactamente `LABORATORIO_IA_ENTRADA_2`; si cualquiera falla, no se ejecuta ninguna fórmula. La lista de ejecuciones no evalúa economía.
- **Ejecución en memoria:** `laboratorioIaEvaluacionEconomicaService.js` delega en `evaluarRespuestaIntegral5` con copias de la entrada y la respuesta. Ese evaluador conserva el circuito experimental existente: condiciones JavaScript, selección de alternativas, ejecución literal de fórmulas, verificación documental y fiscal y conversión física → SES mediante PackVenta. La evaluación se devuelve al cliente y no se escribe en la ejecución histórica, PostgreSQL ni HFSQL; tampoco consulta a la IA.
- **Frontera económica:** SES no inventa, sustituye ni simplifica fórmulas o condiciones. Las fórmulas, `condicionJs`, operandos y datos de condición que muestra el frontend provienen de la respuesta original. Una selección pendiente, contradictoria, no reproducible o discrepante permanece visible y no se corrige silenciosamente.
- **Comparación IA–SES:** el servicio reutiliza por derivación el veredicto, la diferencia y la tolerancia del ejecutor matemático original: `EXACTO`, `PRECISION_INTERMEDIA`, `POR_REDONDEO`, `DIFERENCIA` o `NO_COMPARABLE`. No existe una segunda tolerancia. La regresión específica confirma que `100 / 6` frente a `16.67` es `POR_REDONDEO`, con diferencia `-0.003333…` y tolerancia `0.005`, no una discrepancia.
- **Duplicación aritmética acotada:** para exponer el detalle de las comparaciones, el servicio vuelve a ejecutar el intérprete aritmético determinístico sobre las mismas copias ya adaptadas y proyectadas. Esa segunda llamada no evalúa `condicionJs`, no selecciona alternativas y produjo los mismos conteos y veredictos que la evaluación original. Es trabajo duplicado sólo en memoria; no se observó inconsistencia funcional.
- **Visor específico:** `ResultadoIntegral5.jsx` separa los valores declarados por la IA, los valores físicos calculados por SES al ejecutar las fórmulas IA y las magnitudes SES obtenidas después de aplicar PackVenta. Por renglón y en el pie fiscal muestra fórmula, condición y datos originales, alternativas, valor ejecutado, valor declarado, diferencia, tolerancia, controles documentales y estados. No ofrece acciones de confirmación o aprendizaje.
- **Compatibilidad:** INTEGRAL_1/2/3 conservan sus visores, derivaciones, reverificación y decisiones. «Nueva consulta IA» continúa usando INTEGRAL_3. El motor económico experimental original y los archivos históricos permanecen intactos.
- **Pruebas:** backend 332/332 y frontend 71/71; incluyen fórmula exacta, redondeo, diferencia, no reproducible, condiciones falsas o con error, selección pendiente o contradictoria, pie fiscal, conversión PackVenta, preservación de originales y compatibilidad histórica. ESLint del alcance y `git diff --check` correctos. La prueba manual del visor en navegador permanece pendiente.
- **Pendientes:** Etapa 2.4 para cambiar el circuito activo «Nueva consulta IA» a INTEGRAL_5; incorporación controlada de la ejecución real del 29/10 al almacén experimental de Laboratorio 1, sólo con autorización específica; y una etapa posterior para confirmación y persistencia de reglas. Incorporar esa ejecución histórica y habilitar nuevas consultas IA son acciones distintas.

### 18.10 Etapa 2.4 — activación de INTEGRAL_5 en «Nueva consulta IA» (31/10/2026)

**Estado:** implementada, auditada y aprobada técnicamente. El único circuito público de «Nueva consulta IA» de Laboratorio IA 1 solicita ahora INTEGRAL_5; no se incorporaron confirmación ni aprendizaje de reglas.

- **Contrato activo:** la consulta usa exclusivamente `LABORATORIO_IA_ENTRADA_2`, las instrucciones `LABORATORIO_IA_PROMPT_7`, el esquema y respuesta `LABORATORIO_IA_INTEGRAL_5` y el constructor original `construirSolicitudIntegral5`. El código histórico `interpretarIntegral3` permanece conservado, pero no tiene una ruta pública accesible para iniciar nuevas consultas.
- **Entrada autoritativa:** el backend reconstruye la entrada desde el documento y las confirmaciones persistidas de matching y presentación de la sección C. El POST del navegador no puede aportar ni sustituir matching o presentación. Antes de crear una ejecución o llamar a OpenAI se vuelven a verificar identidad documental, PDF, evidencia OCR y vigencia de las confirmaciones; la entrada enviada y la guardada son idénticas.
- **Infraestructura reutilizada:** se mantienen el endpoint, la guarda de concurrencia, el almacenamiento experimental, el historial y la evaluación económica incorporada en la Etapa 2.3. La protección de consultas conserva la Opción A aprobada para DEV: una sola llamada por confirmación, sin reintentos automáticos y sin una capa adicional de idempotencia. El botón y el diálogo se bloquean mientras la consulta está en curso.
- **Persistencia y contratos:** las ejecuciones registran las versiones ENTRADA_2/PROMPT_7/INTEGRAL_5 y las huellas de entrada, instrucciones, esquema y solicitud. La respuesta original se conserva literalmente. `COMPLETADA` describe el resultado técnico de la consulta y no confirma su economía; una respuesta estructuralmente inválida se conserva sin evaluación económica, mientras un error de API queda `FALLIDA`. Las ejecuciones INTEGRAL_1/2/3 continúan consultables sin reinterpretación.
- **Interfaz:** «Ver JSON para la IA» presenta ENTRADA_2 y vuelve a preparar el estado antes de habilitar la confirmación. Un cambio de matching o presentación invalida la preparación visible. El diálogo identifica PDF, entrada y PROMPT_7; los detalles INTEGRAL_5 reutilizan el visor económico existente y los históricos conservan sus visores. No hay acciones de decisión, confirmación o aprendizaje.
- **Ausencia de efectos externos en el cierre:** no se realizaron llamadas reales a la API ni escrituras en PostgreSQL/HFSQL. Review, el motor económico y los archivos históricos persistidos permanecen intactos.
- **Pruebas:** backend 342/342 y frontend 80/80; cubren contrato activo, reconstrucción del servidor, rechazo de entradas incompletas o cambiantes, correspondencia del PDF, una sola llamada sin reintentos, concurrencia, errores, persistencia, respuesta inválida, recuperación histórica y continuidad de INTEGRAL_1/2/3. ESLint del alcance y `git diff --check` correctos.
- **Limitaciones pendientes:** prueba manual E2E en navegador con backend real; primera consulta real INTEGRAL_5 desde Laboratorio IA 1, sólo con autorización expresa; fixtures sintéticos sin correspondencia económica completa con la factura; `interpretarIntegral3` conservado sin ruta pública; y una ejecución que puede quedar `INICIADA` si el servidor se reinicia durante la consulta, comportamiento preexistente.

### 18.11 Corrección posterior — límite y diagnóstico de respuestas `incomplete` (01/11/2026)

La primera preparación manual completa del circuito activo se realizó sobre Lincoln Refrescos A 0004-00257592. Los ocho renglones alcanzaron matching y presentación confirmados, y el diálogo mostró correctamente el PDF, `LABORATORIO_IA_ENTRADA_2` y `LABORATORIO_IA_PROMPT_7`. La llamada real posterior no produjo una respuesta económica válida: OpenAI devolvió `status: incomplete` al consumir exactamente 60.000 tokens de salida y la ejecución quedó `FALLIDA`.

La ejecución experimental exitosa anterior, Lincoln A 0004-00254179, había consumido 67.415 tokens de salida con `max_output_tokens: 128000`. La corrección establece ese límite únicamente para las nuevas consultas INTEGRAL_5 de Laboratorio IA 1. Los límites de INTEGRAL_3 y de los demás circuitos no cambian; tampoco se modifican prompt, esquema, nivel de razonamiento, timeout ni ausencia de reintentos automáticos.

Cuando una respuesta futura resulte `incomplete`, el almacén experimental conserva, si OpenAI los entrega:

- estado original del proveedor e `incomplete_details`;
- `response.id` y `_request_id`;
- texto parcial;
- métricas de tokens y duración.

La evidencia se guarda separada de una respuesta utilizable: la ejecución permanece `FALLIDA`, `respuestaOriginal` queda en `null` y el contenido parcial no llega a la validación estructural, al evaluador económico ni al ejecutor de fórmulas. No se incorporaron recuperación, continuación ni reintento automático. La salida parcial de la ejecución ya fallida no pudo recuperarse porque el comportamiento anterior no la persistía.

El límite de 128.000 tokens evita repetir el corte conocido de 60.000, pero no garantiza la finalización y habilita un costo potencial mayor. Por lo tanto, la interpretación económica real integrada de A 0004-00257592 continúa pendiente de una ejecución `completed`.

La corrección se verificó sin nuevas llamadas a OpenAI ni escrituras en PostgreSQL/HFSQL: backend 346/346, frontend 80/80 y `git diff --check` correcto. El motor económico, los contratos, Review y los históricos persistidos permanecen intactos.

## 19. Laboratorio IA — Etapa 2: interpretación integral y verificación documental v2 (24/10/2026)

**Estado:** implementada y validada por el operador en DEV con dos facturas reales (WINEROD y BAI-EXPORT). Es experimental y está aislada del circuito operativo OCR → Review → NuevoComprobante. No modifica Review V2/V3, el Wizard, el matching, los documentos ni la base de datos.

### 19.1 Objetivo y alcance del experimento

Probar la arquitectura **la IA interpreta → SES verifica de forma independiente → el operador decide**, con una única consulta por factura. La IA recibe en una misma solicitud el PDF original, el JSON OCR V2 completo y el matching de artículos SES con sus datos maestros. No se sustituye el JSON por el PDF.

Dentro del alcance: columnas, cantidades, precios, descuentos, impuestos y pie fiscal; verificación económica de SES; persistencia experimental de ejecuciones y decisiones; recuperación y reverificación sin nuevas consultas. Fuera del alcance: aplicar resultados a documentos, confirmar, aprender de proveedores o reemplazar Review.

### 19.2 Arquitectura implementada

- **Entrada (`LABORATORIO_IA_ENTRADA_1`):** separa `observadoEnDocumento` (OCR V2: columnas, celdas impresas y pie) de `conocidoPorSes` (artículo asociado a cada renglón y datos maestros). Excluye costos históricos, perfiles, fórmulas aprendidas, IDs internos y credenciales.
- **Consulta multimodal (`PDF_JSON`):** una sola llamada a la Responses API, sin reintentos y con `store: false`. El PDF viaja como `input_file` en base64 (`detail: high`), junto al JSON. Modelo y razonamiento: los de la IA integral (`gpt-6-astra`, `xhigh`). Instrucciones `LABORATORIO_IA_PROMPT_2`.
- **Seguridad del PDF:** se lee del almacenamiento documental de la empresa autenticada (solo lectura), nunca de rutas del navegador. Se exige el hash registrado y la cabecera `%PDF-`. Si el PDF no está disponible o no coincide, la consulta no se ejecuta (`PDF_NO_DISPONIBLE`). El PDF no se copia ni se registra en logs.
- **Banderas:** `SES_LABORATORIO_IA_HABILITADO` (acceso) y `SES_LABORATORIO_IA_CONSULTA_HABILITADA` (consulta real). Ambas apagadas por omisión; solo el valor exacto `true` las enciende. Desde la Etapa 6 sólo tienen efecto fuera de producción, y la de consulta exige además el laboratorio habilitado. La consulta la inicia y confirma el operador desde la interfaz.
- **Interfaz (sección D de la pantalla):** columnas interpretadas, tabla de renglones con las cantidades y los importes propuestos, verificación SES por renglón y global, pie fiscal interpretado, conciliación y decisiones del operador (aceptar o corregir cada valor).

### 19.3 Contratos y componentes principales

- **Respuesta (`LABORATORIO_IA_INTEGRAL_1`):** esquema estricto (Structured Outputs). Cada componente económico es `DETERMINADO`, `NO_APLICA` o `NO_DETERMINABLE`; un desconocido nunca se convierte en cero. Incluye la clasificación semántica de cada columna (semántica, magnitud y componentes que incluye), la semántica de cantidad y la magnitud de precio de cada renglón, descuentos, impuestos, pie y conciliación.
- **Backend:** `backend/src/domain/laboratorioIa/` (contrato, entrada y verificador, puros), `laboratorioIaInterpretacionService.js`, `laboratorioIaEjecucionesStore.js`, `laboratorioIaService.js`, controlador y rutas.
- **Endpoints nuevos** (bajo `/api/laboratorio-ia/documentos/:id`): `POST /entrada-integral`, `POST /interpretacion-integral`, `GET /ejecuciones`, `GET /ejecuciones/:ejecucionId`, `PUT /ejecuciones/:ejecucionId/decisiones` y `POST /ejecuciones/:ejecucionId/reverificacion`.
- **Frontend:** `InterpretacionIntegralIa.jsx`, `laboratorioIaInterpretacion.js` y el cliente `laboratorioIaService.js`.

### 19.4 Persistencia y recuperación de ejecuciones

- Un archivo JSON por ejecución: `<directorio>/<empresaId>/<documentoId>/<ejecucionId>.json`. Directorio: `SES_LAB_RESULTADOS_DIR` o `~/.ses-compras/laboratorio-ia`; la configuración rechaza ubicaciones dentro del repositorio o del almacenamiento de documentos. Las tres partes de la ruta son UUID validados en el servidor.
- La ejecución se crea `INICIADA` antes de consultar, pasa a `COMPLETADA` con la respuesta original (texto y JSON), validación, verificación y métricas, o a `FALLIDA` con un error sin detalles del proveedor. Una consulta pagada queda guardada aunque se cierre el navegador. Cuando el operador decide algún valor, pasa a `REVISADA`.
- Guarda la modalidad `PDF_JSON` y el nombre, hash y páginas del PDF (no el PDF), la entrada exacta enviada, las versiones y el hash de instrucciones y esquema, el modelo, tokens y costo estimado (si hay precios configurados). Nunca guarda la API key.
- Escritura atómica; la creación nunca sobrescribe otra ejecución. Abrir una ejecución guardada no consulta a OpenAI. El contenido de cada archivo debe corresponder a la empresa y al documento de su ruta; si no, responde 404.

### 19.5 Verificador v1 y causa de los falsos positivos

La v1 (`LABORATORIO_IA_VERIFICACION_1`) recalculaba con la evidencia del documento y los valores de la IA, y clasificaba cada comprobación como `OK`, `REDONDEO`, `DISCREPANCIA`, `NO_VERIFICABLE` o `ADVERTENCIA`. Las dos primeras facturas reales mostraron falsos positivos:

- **Multiplicador del precio documental:** multiplicaba el precio por `cantidadDocumental` (en WINEROD, 1 bulto) aunque el precio fuera unitario. HEINEKEN calculaba `1 × 2.171,25` y no `24 × 2.171,25`, y generaba una discrepancia falsa de $49.938,75. Las 11 discrepancias de precio documental de WINEROD tenían esa causa.
- **Tolerancia fija de $0,01:** el IVA unitario impreso a dos decimales, multiplicado por la cantidad, se aparta del `neto × alícuota` más que un centavo (HEINEKEN: $0,06). Las sumas y los totales tenían el mismo problema.
- **Cantidad no contrastada:** solo se comprobaba `cantidadSes × costo = neto`, que valida la coherencia interna de la propuesta, no la cantidad contra las celdas OCR.

### 19.6 Verificador v2 y sus controles independientes

`LABORATORIO_IA_VERIFICACION_2`. Las columnas se ubican por la clasificación documental de columnas de la respuesta (semántica y magnitud), nunca por el texto del encabezado ni por proveedor.

- **Multiplicador por magnitud:** `UNITARIO` → unidades; `POR_BULTO` → bultos; `POR_PRESENTACION` → presentaciones; `TOTAL_LINEA` → 1. Si la magnitud es `OTRA` o `NO_DETERMINABLE`, o la semántica es insuficiente o contradictoria, el resultado es `NO_VERIFICABLE`: nunca se asume una conversión.
- **Cantidades contra las celdas OCR:** `CANTIDAD_DOCUMENTAL`, `UNIDADES_POR_BULTO` y `CANTIDAD_SES`. Las unidades salen de las celdas (por ejemplo, `BULT × UxB + UND`) según las columnas clasificadas, no del neto propuesto por la IA.
- **Precio impreso:** `PRECIO_IMPRESO` exige que el precio de la IA coincida con la celda impresa y que los componentes que el renglón dice que el precio incluye coincidan con los que la columna declara. Un descuento ya incluido en el precio no se vuelve a aplicar.
- **Impuestos documentales:** `IVA_DOCUMENTAL`, `IMPUESTO_INTERNO_DOCUMENTAL`, `ICL_DOCUMENTAL` e `IDC_DOCUMENTAL` (multiplicador según la magnitud de la columna × celda). El `IVA` fiscal (`neto × alícuota`) es una comprobación separada.
- **Subtotal impreso:** `SUBTOTAL_IMPRESO` = neto más los componentes que la columna declara incluir.
- **Pie:** el importe de cada concepto debe ser el impreso. Una percepción es global: declararla distribuida es una discrepancia (`PERCEPCION_GLOBAL`) y nunca se reparte entre artículos ni integra el costo SES. Un impuesto del pie no distribuido que los renglones también informan genera una advertencia por duplicación.
- **Importes impresos:** nunca se reemplazan por los calculados.

**Tolerancias (determinísticas, visibles en `tolerancia` y `criterio` de cada resultado).** Todo valor impreso tiene una incertidumbre de media unidad de su último decimal, con un máximo de $0,005. Un importe reconstruido como multiplicador × valor impreso tolera el multiplicador × esa incertidumbre; una suma tolera la suma de las incertidumbres de sus términos más la del importe impreso; el IVA fiscal suma, además, alícuota × la incertidumbre del neto. Ninguna tolerancia es un porcentaje del importe: los totales derivan de las precisiones de los renglones y las diferencias reales siguen visibles. Una diferencia dentro de la tolerancia se clasifica como `REDONDEO`, no como error.

### 19.7 Reverificación sin consumir tokens de OpenAI

- Botón «Reverificar con SES» en una ejecución abierta de la sección D. El backend (`POST …/ejecuciones/:ejecucionId/reverificacion`) toma la entrada y la respuesta originales del archivo, vuelve a validar el contrato y la versión de la entrada, y ejecuta el verificador actual.
- **Solo lectura:** no llama a OpenAI, no ejecuta OCR, no lee el PDF ni WinDev, no modifica el matching, la respuesta original, las decisiones ni el archivo histórico, y no persiste el resultado nuevo (`persistida: false`). Devuelve la verificación nueva junto a la histórica y un resumen comparable.
- Solo admite ejecuciones completadas o revisadas con respuesta válida (409 en otro estado; 422 con entrada de otra versión o respuesta fuera de contrato). Respeta la cadena empresarial: la ejecución se busca por la empresa autenticada y otra empresa recibe 404.
- La interfaz muestra una tabla histórica contra nueva (estado y conteos) y permite alternar el detalle por renglón entre ambas verificaciones.

### 19.8 Resultados de WINEROD y BAI-EXPORT

Las reverificaciones se ejecutaron sobre las ejecuciones guardadas, sin consultar a OpenAI, y fueron comprobadas visualmente por el operador en el navegador.

| Factura | Verificador v1 | Verificador v2 | Estado v2 |
|---|---|---|---|
| WINEROD A 0014-00097245 (11 artículos; bultos × unidades por bulto; descuentos ya incluidos en el precio; IVA unitario; impuesto interno de un renglón; percepción de IVA global) | 21 discrepancias | 105 correctas, 25 redondeos, 0 discrepancias | `SIN_DISCREPANCIAS` |
| BAI-EXPORT A 0013-00044198 (5 artículos y 1 concepto de servicios logísticos; precio con impuesto interno incluido; costo SES = precio − impuesto interno) | 5 discrepancias | 58 correctas, 14 redondeos, 0 discrepancias, 1 no verificable | `PARCIAL` |

- **WINEROD:** total documental $253.382,47; la reconstrucción con los unitarios impresos difiere en −$0,26 (neto +$0,15, IVA −$0,41), dentro de la tolerancia derivada de las precisiones de los renglones. La percepción de IVA ($5.687,01) queda en el pie.
- **BAI-EXPORT:** total documental $280.667,88; diferencia de reconstrucción −$0,10. El estado `PARCIAL` se debe a la comprobación `NETO_DESDE_COSTO` del concepto de servicios logísticos, que no tiene cantidad SES.

Estos resultados describen dos facturas de estructura similar (columnas BULT, UxB, UND, PRECIO, IVA, DTO, IMP INT y total). No garantizan exactitud universal ni validan a todos los proveedores.

### 19.9 Limitaciones y decisiones funcionales pendientes

- **Clasificación de columnas:** las clasificaciones semánticas provienen de la IA. SES verifica su coherencia documental (celdas, magnitudes y componentes incluidos), pero no puede demostrar por sí solo el significado de un encabezado.
- **Bultos y unidades simultáneos:** cuando un renglón tiene bultos y unidades distintos de cero sin semántica suficiente para saber si las unidades son sueltas o el total, el resultado es `NO_VERIFICABLE`.
- **Cantidad SES distinta de la documental:** sin una conversión verificable en el documento (por ejemplo, un pack de SES), sigue siendo `DISCREPANCIA`. Queda pendiente decidir si ese caso debe ser una `ADVERTENCIA`.
- **Redondeos:** se aceptan solo dentro de las tolerancias determinísticas de 19.6.
- **Sin sustituto del operador:** la verificación económica no reemplaza la confirmación del operador.
- **Aislamiento:** el laboratorio no se integra con OCR → Review → NuevoComprobante y no aplica resultados.
- **Sin aprendizaje:** no se utiliza aprendizaje histórico de proveedores en estas pruebas.
- **Persistencia:** archivos JSON locales, fuera de PostgreSQL y de los respaldos habituales; la reverificación no guarda su resultado.
- **Tamaño del PDF:** el límite documentado de OpenAI es de 50 MB por archivo y por solicitud.

### 19.10 Criterios para continuar con nuevas facturas

- Probar una tercera factura real con una estructura distinta (otro orden de columnas, precio por bulto, descuentos en un renglón separado, ICL/IDC o varias alícuotas) sin cambiar prompts ni verificador antes de ver el resultado.
- Evaluar por separado a la IA y al verificador: antes de ajustar el verificador, comprobar contra el PDF si la discrepancia es real. Los falsos positivos se corrigen con semántica y tolerancias genéricas, nunca con reglas por proveedor.
- Reverificar las ejecuciones guardadas con cada cambio del verificador, sin consumir tokens, y comparar con la verificación histórica.
- No avanzar a aplicar resultados ni a integrar Review hasta decidir los pendientes de 19.9 y contar con facturas de estructuras variadas.

## 20. Laboratorio IA — contrato fiscal del pie y regresión multiproveedor (24/10/2026)

Corrección general, sin reglas por proveedor, a un defecto de identidad del pie fiscal detectado con la factura Trafigura A 1111-00203266 (17 discrepancias, casi todas falsas). Mantiene el principio: la IA interpreta, SES verifica de forma independiente y el operador confirma. No toca Review V3, NuevoComprobante, el matching, el OCR V2 operativo ni las bases de datos.

### 20.1 Causa raíz

El OCR entrega dos representaciones del pie: `pie.conceptos` (tributos identificados por `claveConcepto`, sin orden documental) y `pie.apariciones` (líneas impresas identificadas por `orden`). El contrato `LABORATORIO_IA_INTEGRAL_1` admitía una sola lista `pie.conceptos` identificada por `orden`. En Trafigura la entrada tenía 10 conceptos y 8 apariciones; la IA devolvió 15 ítems mezclando ambos, y el verificador comparó esos 15 órdenes contra las 8 apariciones: 8 comparaciones contra apariciones equivocadas, 7 órdenes inexistentes y 2 sumas derivadas (ICL e IDC). Ningún importe fue alterado por una normalización intermedia: el defecto nace del contrato ambiguo y del emparejamiento posterior. Además, el resumen «Importe total de otras percepciones» (ICL + IDC ya detallados en los renglones) quedó clasificado como `OTRO_TRIBUTO` no distribuido, lo que lo habría sumado dos veces.

### 20.2 Contrato `LABORATORIO_IA_INTEGRAL_2`

- `pie.conceptos`: identidad fiscal por `claveConcepto` (la del OCR); clasificación, `tratamiento`, `resumeConceptos` y alícuota.
- `pie.apariciones`: líneas observadas por `orden`, con etiqueta e importe impresos; `claveConcepto` las vincula a un concepto (tratamiento `REPRESENTA_CONCEPTO`: otra forma impresa del mismo tributo, no un cargo nuevo).
- `pie.informacionAdicional`: leyendas presentes sólo en el PDF; sin orden ni importe OCR.
- `tratamiento`: `CARGO_INDEPENDIENTE` (se suma una vez al total), `DISTRIBUIDO_EN_RENGLONES` (ya está en los renglones), `RESUMEN_DE_CONCEPTOS` (total o resumen de otros conceptos, que se listan en `resumeConceptos`; no es un cargo) e `INFORMATIVO`. Una percepción global no es un resumen por defecto: en WINEROD la percepción IVA es un cargo independiente.
- La entrada (`LABORATORIO_IA_ENTRADA_1`) ya traía ambas colecciones y no cambió. Prompt `LABORATORIO_IA_PROMPT_3`: sólo explica las dos identidades y los tratamientos; no menciona proveedores, importes ni facturas probadas. El modelo, el razonamiento y los renglones no cambiaron.

### 20.3 Compatibilidad con ejecuciones históricas

Las ejecuciones guardadas (contrato 1) no se modifican: `respuestaOriginal`, decisiones y archivos quedan intactos. `lecturaPieFiscal.js` es una lectura versionada (`LECTURA_PIE_INTEGRAL_1`) que sólo se usa al verificar: vincula cada ítem anterior únicamente por evidencia exacta (orden e importe de una aparición; etiqueta e importe de una única aparición o de un único concepto). Si hay más de una opción o ninguna, el ítem queda «sin resolver», se informa como `NO_VERIFICABLE` y el total también; nunca se asocia por posición. El resultado declara el contrato de la respuesta, el adaptador y el criterio. El esquema anterior se conserva idéntico (mismo hash) para validar esas respuestas; la IA ya sólo recibe el vigente.

### 20.4 Verificador `LABORATORIO_IA_VERIFICACION_3`

Cada línea del pie se compara con su propia evidencia (`PIE_CONCEPTO` por clave, `PIE_APARICION` por orden, `PIE_VINCULO` entre una aparición y el concepto que representa). Además: referencias inexistentes, duplicadas o contradictorias; coherencia entre clasificación y tratamiento; resúmenes (suma de los conceptos que resumen, ciclos, origen faltante); sumas de ICL, IDC e impuesto interno distribuidos contra los renglones; doble contabilización (`PIE_DUPLICADO_POSIBLE`, `PIE_RESUMEN_COMO_CARGO`, `PIE_*_DUPLICADO`); y total = renglones + cargos independientes. Las comprobaciones llevan `referencias` a las líneas que juzgan y el resultado incluye `lecturaPie`. Las tolerancias son las de la sección 19.6; no se debilitó ningún control. La reverificación («Reverificar con SES») sigue sin llamar a OpenAI ni escribir archivos.

### 20.5 Interfaz (sección D)

El pie fiscal se muestra en tablas separadas —apariciones por orden, conceptos por clave, información adicional sólo del PDF— con columnas independientes para la evidencia (OCR), la interpretación de la IA, el vínculo y el resultado SES. Ninguna etiqueta o importe de la IA se reemplaza por el del OCR de la misma posición; una diferencia se resalta. Una respuesta del contrato anterior sin reverificar sólo muestra lo declarado por la IA y pide reverificar; reverificada, muestra la tabla de vínculos con los ítems sin resolver.

### 20.6 Regresión con las cuatro ejecuciones reales (sin OpenAI, archivos intactos)

| Factura | Verificador anterior | Verificador 3 |
| --- | --- | --- |
| Trafigura A 1111-00203266 | 44 correctas, 7 redondeos, 17 discrepancias, 1 no verificable | 56 correctas, 7 redondeos, 0 discrepancias, 5 no verificables, 2 advertencias |
| Lincoln A 0004-00257592 | 53, 15, 8 discrepancias, 16 no verificables | idéntico (renglones sin cambios) |
| BAI-EXPORT A 0013-00044198 | 58, 14, 0, 1 no verificable | idéntico |
| WINEROD A 0014-00097245 | 105, 25, 0, 0 | idéntico |

Los renglones de las cuatro son idénticos comprobación por comprobación; en el pie sólo cambia el nombre del código y su texto (`PIE_CONCEPTO` → `PIE_APARICION`), con los mismos importes. En Trafigura, la respuesta original admite dos lecturas para cuatro líneas (el mismo texto e importe figura como aparición y como concepto), por lo que queda `NO_VERIFICABLE` y el total no se determina; SES advierte además que «otras percepciones» (13.792.110,53) coincide con ICL + IDC de los renglones y que el IIBB aparece dos veces como cargo. Con una respuesta del contrato nuevo (simulada con las filas reales y un pie construido a mano, no producida por la IA) el resultado es `SIN_DISCREPANCIAS`: ICL 12.630.893,49 y IDC 1.161.217,05 contra los renglones, IIBB 2.491.104,59 una sola vez, «otras percepciones» como resumen con diferencia de $0,01 (redondeo) y total 88.248.777,70. Lincoln conserva sus ocho discrepancias por renglón: no se corrigió.

### 20.7 Límites

- Los resultados no son exactitud universal: valen para las cuatro facturas probadas. Ninguna ejecución real usa aún el contrato 2; falta una consulta real para comprobar que la IA distingue conceptos, apariciones y tratamientos con el prompt nuevo.
- La IA decide el tratamiento de cada línea; SES comprueba su coherencia aritmética y documental, no su significado.
- Lincoln y la hipótesis sobre la columna `PRECIO` quedan para otra tarea.

### 20.8 Alcance de resumeConceptos y total del comprobante (verificador 4, prompt 4)

La primera ejecución real con el contrato 2 (Trafigura) dio 72 correctas, 9 redondeos y 1 discrepancia. La IA reconstruyó bien el total de 88.248.777,70, pero listó en `resumeConceptos` del TOTAL sólo los tributos con `claveConcepto`; el neto de los renglones no tiene clave, y `PIE_RESUMEN` comparó esa suma parcial con el total (diferencia igual al neto). Es un falso positivo del contrato, no de la factura.

Corrección mínima: `resumeConceptos` queda reservado a relaciones entre conceptos fiscales. En una línea clasificada `TOTAL`, sus referencias se siguen validando (existencia, ciclos) pero no se usan como fórmula: se conservan en `lecturaPie.observaciones` y el total lo verifica sólo el control `TOTAL` (renglones + cargos independientes). Los resúmenes fiscales (IVA, ICL + IDC, percepciones), las duplicaciones y las tolerancias no cambian. El prompt (`LABORATORIO_IA_PROMPT_4`) aclara que el total va con `resumeConceptos` vacío y que se sigue informando su importe y su conciliación; el esquema no cambia. Con el verificador `LABORATORIO_IA_VERIFICACION_4`, la ejecución de Trafigura queda `SIN_DISCREPANCIAS` (72 correctas, 9 redondeos) y BAI-EXPORT, WINEROD, Lincoln y la ejecución anterior de Trafigura no cambian en ninguna comprobación.

## 21. Laboratorio IA — derivaciones económicas por valor interpretado (25/10/2026)

Ampliación aditiva y experimental del contrato del laboratorio: además de cada valor económico, la IA declara cómo lo obtuvo (valor + fórmula + operandos documentales + condiciones de aplicación + reutilización propuesta). Es información adicional: no cambia ningún valor, ni el verificador, ni las tolerancias, ni el total documental. No toca Review V2/V3, el Wizard, NuevoComprobante, el matching, el aprendizaje ni la base de datos, y no construye un motor de fórmulas: SES no ejecuta las derivaciones en esta etapa. La etapa siguiente comprobará si alcanzan para reconstruir una factura compatible sin consultar a la IA.

### 21.1 Contrato `LABORATORIO_IA_INTEGRAL_3`

- Igual a `INTEGRAL_2` (mismos componentes `{estado, valor, calculo}`, mismo pie) más dos colecciones:
  - `renglones[].derivaciones`: una por valor `DETERMINADO` del renglón (`componente`: cantidad documental, unidades por bulto, cantidad SES, precio documental, costo unitario SES, neto, alícuota e importe de IVA, impuesto interno, ICL, IDC) y una por cada descuento (`componente: descuento`, `ordenDescuento` desde 1).
  - `pie.derivaciones`: una por concepto del pie con importe, por `claveConcepto`.
- Cada derivación: `tipo` (`VALOR_DOCUMENTAL`: el valor se toma tal cual y la fórmula es su único operando; `FORMULA`; `NO_DETERMINADA`: sin fórmula y con motivo), `formula` (identificadores, `+ - * /`, paréntesis y `redondear(x, decimales)`), `operandos`, `condiciones`, `reutilizacion` y `motivo`.
- Operando: `identificador`, `origen` (`COLUMNA_DOCUMENTAL`, `DESCRIPCION_DOCUMENTAL`, `CONCEPTO_PIE`, `APARICION_PIE`, `DATO_MAESTRO_SES`, `VALOR_DERIVADO`, `CONSTANTE`, `OTRA`), `referencia` estructurada (`numeroLinea`, `ordenColumna`, `claveConcepto`, `ordenAparicion`, `campoMaestro`, `componente`, `ordenDescuento`, `textoImpreso`; `null` lo que no aplica), `magnitud`, `valor` usado en esta factura y `unidad`. Ningún importe va incrustado en la fórmula: un factor fijo (100 de un porcentaje, un factor de conversión) es un operando `CONSTANTE`.
- Condición: `ESTRUCTURAL` (comprobable con datos estructurados), `SEMANTICA` (requiere interpretar el documento) o `SUPUESTO` (hipótesis o ambigüedad no demostrada).
- Reutilización: `POTENCIALMENTE_REUTILIZABLE`, `SOLO_DOCUMENTO_ACTUAL` o `NO_DETERMINADA`. Es una hipótesis de la IA, nunca una aprobación de SES.
- Prompt `LABORATORIO_IA_PROMPT_5`: agrega sólo la sección «Derivaciones», sin proveedores, importes ni facturas probadas. Esquema nuevo `eb2819cb…`; los esquemas `INTEGRAL_2` (`ea8e9849…`) e `INTEGRAL_1` (`8570380f…`) se conservan idénticos para validar las ejecuciones guardadas. La entrada `LABORATORIO_IA_ENTRADA_1` y el verificador `LABORATORIO_IA_VERIFICACION_4` no cambian; la lectura del pie trata `INTEGRAL_3` igual que `INTEGRAL_2`.

### 21.2 Análisis SES de las derivaciones (`LABORATORIO_IA_DERIVACIONES_1`)

`analizadorDerivaciones.js` (puro) informa, sin ejecutar fórmulas:

- Estructura: identificadores usados y no declarados (o declarados y no usados), números incrustados (salvo la escala de `redondear`), funciones no previstas, un valor documental que no es un único operando o no coincide con el valor interpretado, una no determinada con fórmula o sin motivo, derivaciones duplicadas o de valores inexistentes.
- Contraste de cada operando con el dato al que remite: celda OCR (`valorNumerico`), texto impreso en la descripción o en la celda, concepto o aparición del pie, campo del maestro SES u otro valor interpretado de la respuesta. Resultado `COINCIDE`, `DIFIERE`, `CONSTANTE`, `SIN_VALOR_FUENTE`, `REFERENCIA_INEXISTENTE` o `NO_VERIFICABLE`. Un operando de renglón sin `numeroLinea` se refiere a su propio renglón.
- Un costo o neto del renglón construido con un importe del pie se señala: un cargo global no es costo del artículo.
- Estado por derivación: `COMPLETA` (estructura completa y operandos coincidentes; no significa validada), `CON_OBSERVACIONES` o `NO_DETERMINADA`. `requiereInterpretacionHumana` si es no determinada, si su reutilización no está determinada o si declara una condición semántica o un supuesto. Cobertura: valores determinados y descuentos sin derivación.

El análisis se calcula al leer cada ejecución (`resultado.derivaciones`, al consultar, recuperar o reverificar) desde la entrada y la respuesta originales guardadas; no se persiste y es `null` para los contratos anteriores.

### 21.3 Interfaz

El detalle de cada renglón agrega un bloque plegado «Derivaciones matemáticas de la IA». Cada derivación muestra en una línea el valor, la fórmula, el estado SES («Estructura completa (no ejecutada)», «Con observaciones», «No determinada por la IA»), la reutilización propuesta («… según la IA (hipótesis)») y, si corresponde, «Requiere interpretación humana»; al desplegarla, los operandos con su origen, magnitud, valor y contraste, las condiciones, el motivo y las observaciones. El pie tiene su propio bloque y el encabezado del resultado un resumen. Una ejecución anterior indica que su contrato no incluye derivaciones. Los valores económicos, las decisiones del operador y la verificación se muestran igual que antes.

### 21.4 Ejemplo: cantidad en notación bultos.unidades (factura de bebidas sintética de las pruebas)

```json
{
  "componente": "cantidadSes", "ordenDescuento": null, "tipo": "FORMULA", "formula": "CANTIDAD * MIL",
  "operandos": [
    { "identificador": "CANTIDAD", "origen": "COLUMNA_DOCUMENTAL", "referencia": { "ordenColumna": 2 },
      "magnitud": "CANTIDAD_DOCUMENTAL", "valor": "0.018", "unidad": null },
    { "identificador": "MIL", "origen": "CONSTANTE", "referencia": {}, "magnitud": "FACTOR", "valor": "1000", "unidad": null }
  ],
  "condiciones": [
    { "tipo": "ESTRUCTURAL", "descripcion": "la cantidad impresa es menor que 1 y tiene tres decimales" },
    { "tipo": "SEMANTICA", "descripcion": "la parte decimal de tres cifras expresa unidades sueltas del bulto" },
    { "tipo": "SUPUESTO", "descripcion": "ninguna leyenda confirma la notación bultos.unidades" }
  ],
  "reutilizacion": "NO_DETERMINADA",
  "motivo": "Una sola factura no demuestra que la notación se use siempre igual ni distingue con seguridad unidades sueltas de bultos."
}
```

(Las claves `null` de `referencia` se omiten en el ejemplo; el contrato las exige todas.) SES la informa con estructura completa —el operando `CANTIDAD` coincide con la celda OCR— y «Requiere interpretación humana». Los bultos completos del mismo artículo tienen su propia derivación (`BULTOS * UXB`, con `UXB = PACKS * UNIDADES_POR_PACK` desde el texto impreso «4X6»). La bonificación del 100 % deriva un costo cero sin anular la cantidad recibida. La percepción global se deriva en el pie (`redondear(SUBTOTAL * ALICUOTA / CIEN, 2)`, `SOLO_DOCUMENTO_ACTUAL`, alícuota como supuesto) y nunca en el costo del artículo.

### 21.5 Regresión (sin OpenAI, archivos intactos)

Las nueve ejecuciones completadas guardadas (contratos 1 y 2) siguen validando y su verificación con el código nuevo es idéntica, byte a byte, a la del commit anterior (`c1bf639`); su análisis de derivaciones es `null`. Los hashes de los diez archivos, incluida la ejecución fallida, no cambiaron. Con fixtures, una respuesta `INTEGRAL_2` y la misma con derivaciones (`INTEGRAL_3`) producen la misma verificación y los mismos valores.

### 21.6 Límites

- SES no ejecuta las fórmulas: «estructura completa» sólo dice que la fórmula y sus operandos están bien formados y remiten a datos existentes con el mismo valor. Comprobar que reproducen el valor —con el motor existente o con una extensión— es la etapa siguiente.
- La conciliación del comprobante no lleva derivaciones: el total lo reconstruye el verificador desde los renglones y los cargos independientes.
- Las derivaciones aumentan la salida de la IA. Las ejecuciones previas usaron entre 14.570 y 27.360 tokens de salida (razonamiento incluido) con un límite de 60.000; una factura con muchos renglones podría acercarse al límite. No se cambió la configuración del modelo: debe observarse en la primera prueba real.
- Todavía no hay una ejecución real con `INTEGRAL_3`; la primera prueba real queda a la espera de autorización del operador.

## 22. Laboratorio IA — ejecución determinística de derivaciones (experimento, 25/10/2026)

Experimento aislado para comprobar si las derivaciones del contrato `LABORATORIO_IA_INTEGRAL_3` reproducen matemáticamente los valores interpretados. Es sólo matemática: no aprende, no persiste perfiles, no reutiliza fórmulas en otras facturas y no participa del circuito operativo ni de la pantalla del laboratorio. No llama a OpenAI y no modifica las ejecuciones guardadas.

### 22.1 Ejecutor `LABORATORIO_IA_EJECUCION_DERIVACIONES_1`

`backend/src/domain/laboratorioIa/ejecutorDerivaciones.js` es puro y trabaja en memoria. Ningún servicio lo usa.

- **Gramática mínima**, la que aparece en las derivaciones guardadas: identificadores, `+ - * /`, paréntesis y `redondear(x, decimales)`. La escala es un entero de 0 a 20, escrito o como operando. Un número fuera de esa escala, el signo menos unario, otras funciones y cualquier otro símbolo se rechazan con `EXPRESION_NO_ADMITIDA`. La fórmula se analiza con un analizador descendente y se evalúa nodo a nodo; nunca con `eval`, `Function` ni código generado.
- **Aritmética:** `decimalCompras` (Decimal con 40 dígitos significativos y `ROUND_HALF_UP`). No hay redondeos intermedios: sólo redondea `redondear()`, con `ROUND_HALF_UP`.
- **Sin comprobaciones circulares.** Ningún operando toma el valor que la IA dice haber usado:
  - celda OCR (`valorNumerico`), aparición o concepto del pie y campo del maestro SES se leen de la entrada (`FUENTE_DOCUMENTAL`, `FUENTE_MAESTRO`);
  - un `VALOR_DERIVADO` se obtiene ejecutando la derivación del valor al que remite (`CALCULADO`). Si ese valor no tiene derivación, no se reproduce: su valor declarado nunca reemplaza el cálculo.
  - el valor declarado del objetivo sólo se usa para comparar.
- **Supuestos.** Lo que sólo afirma la IA se usa, pero se informa como supuesto:
  - `INTERPRETADO_DE_TEXTO`: un número leído dentro de un texto impreso, como `4` y `6` de «4X6». SES comprueba que el texto figura en el renglón y que el número aparece en él, pero no su significado.
  - `CONSTANTE_IA`: una constante propuesta por la IA, como el factor `1000` de la notación bultos.unidades.
  - `DECLARADO_IA`: un origen `OTRA`.
  - La escala de `redondear` y el `100` de una fórmula con un operando `PORCENTAJE` son `CONVENCION`, no supuestos.
- **Rechazos:** referencias inexistentes (renglón, celda, aparición, concepto, campo del maestro, texto, valor derivado), dependencias circulares (con el recorrido del ciclo), identificadores no declarados o duplicados, división por cero, celdas sin valor numérico y magnitudes incompatibles. La magnitud se contrasta sólo cuando el valor referenciado tiene una inequívoca: cantidades, unidades por bulto, costo SES, neto, alícuota e importe de IVA, y alícuota o unidades por pack del maestro.
- **Estados:**
  - `REPRODUCIDO_DESDE_FUENTE`: todos los operandos, propios y de sus dependencias, salen de fuentes comprobables;
  - `REPRODUCIDO_CON_SUPUESTOS`: el valor se reproduce, pero algún supuesto interviene, directo o heredado;
  - `NO_REPRODUCIBLE`: no pudo ejecutarse;
  - `DIFERENCIA`: el resultado difiere del valor declarado más allá de la tolerancia.
- **Tolerancia explícita:**
  - `EXACTO`: diferencia cero;
  - `PRECISION_INTERMEDIA`: diferencia de hasta 1e-30, residuo de dividir con 40 dígitos;
  - `POR_REDONDEO`: hasta media unidad del último decimal del valor declarado;
  - cualquier otra diferencia es `DIFERENCIA`.
- **Prueba cruzada** (`cruzarDerivacionesRenglones`): traslada las referencias de una derivación al otro renglón y la ejecuta allí. Conserva la fórmula y los identificadores; los valores se leen de las fuentes del destino, y los valores derivados, de las derivaciones del propio destino. No sustituye números.

Reproducir un valor no aprueba su reutilización.

### 22.2 Script e informe

`backend/scripts/experimentos/ejecutarDerivacionesLaboratorioIa.mjs <ejecución.json> [--detalle 10,11] [--cruzar 10:11] [--salida informe.md]`

El script lee una ejecución guardada, imprime un informe Markdown y comprueba que el SHA-256 del archivo no cambie. El informe incluye:

- el resumen;
- cada derivación con su valor declarado, valor reconstruido, diferencia, estado, operandos con su procedencia, dependencias y supuestos;
- el detalle por operando de los renglones pedidos;
- los cruces;
- los impedimentos para la reutilización automática.

El informe contiene datos de una factura real y no se versiona.

### 22.3 Resultado sobre Lincoln A 0004-00254179

Ejecución `562fdb8f-6709-4224-a07d-73102beccc0f`: 107 derivaciones de renglones y 3 del pie.

| Evaluadas | Desde fuente | Con supuestos | No reproducibles | Con diferencia | Exactas | Precisión intermedia |
|---:|---:|---:|---:|---:|---:|---:|
| 110 | 53 | 57 | 0 | 0 | 109 | 1 |

Los dos grupos no son equivalentes:

- **53 reproducidas desde fuentes:** todos sus operandos, propios y de sus dependencias, salen del OCR, del pie o del maestro SES.
- **57 reproducidas con supuestos:** reproducen el valor, pero usan al menos un valor que sólo afirma la IA, directamente o a través de sus dependencias: un número leído en un texto impreso o una constante propuesta.

Ningún grupo queda aprobado para reutilizarse.

- **Renglón 10** (0.018 de un bulto 4X6):
  - `q * escala` = 18;
  - `a * b` = 24, desde «4X6»;
  - cantidad SES = 18;
  - `redondear(p / u - d / q, dec)` = 772.372917;
  - `redondear(q * c, dec)` = 13902.71;
  - `redondear(n * t / cien, dec)` = 2919.57.

  Todo es exacto. El precio, la bonificación, la alícuota y el impuesto interno salen de fuentes. La cantidad, las unidades por bulto y todo lo que depende de ellas llevan tres supuestos: la constante `escala` y los dos números leídos en «4X6».
- **Renglón 11** (0.006): reproduce 6, 24, 715.655, 4293.93 y 901.73 de la misma forma.
- **Precisión intermedia (renglón 9):** el costo `p / u - d / q` da 929.2349…97 frente a 929.235. Es el residuo de dividir con 40 dígitos, no un redondeo declarado.
- **Cruce entre los renglones 10 y 11:**
  - la fórmula del costo del 10, ejecutada con las fuentes del 11, da 715.655 exacto;
  - la del 11 (sin `redondear`), ejecutada con las del 10, da 772.37291666… y difiere en −0.000000333… por el redondeo a 6 decimales;
  - el neto `q * c` del 11, ejecutado en el 10, da 13902.712506 (diferencia de 0.0025 por redondeo).
- **Cruce con un bulto completo (renglón 7, «1.000»):** `q * escala` da 1000 frente a 1 y la cantidad SES `q` da 1 frente a 24. El costo del 10 no se puede ejecutar porque el renglón 7 no tiene bonificación. La fórmula de la notación bultos.unidades sólo vale bajo su condición de aplicación.
- **Impedimentos para reutilizarlas automáticamente:**
  - 33 derivaciones declaran condiciones semánticas o supuestos, y todas las condiciones, incluso las estructurales, son texto libre que SES no puede evaluar en otra factura;
  - la IA marca 33 como `SOLO_DOCUMENTO_ACTUAL`;
  - 16 operandos sólo los afirma la IA (14 leídos de un texto y 2 constantes);
  - 44 derivaciones heredan algún supuesto por sus dependencias.

### 22.4 Pruebas y límites

`backend/tests/laboratorioIaEjecutorDerivaciones.test.mjs` tiene 13 pruebas. No usan OpenAI, base de datos ni red. Cubren:

- las operaciones y la precedencia;
- el redondeo Decimal, la precisión intermedia y la ausencia de redondeos intermedios;
- las referencias entre derivaciones, incluido que los valores declarados no se usan como entrada;
- los ciclos y las autorreferencias;
- las referencias inexistentes, la división por cero y los identificadores no declarados o duplicados;
- el rechazo de expresiones no admitidas, incluido que el código no use `eval` ni `Function`;
- las magnitudes incompatibles;
- la cadena del renglón de latas sueltas y la prueba cruzada, con una factura de latas que copia la forma y las fórmulas de la ejecución Lincoln;
- la factura de bebidas sintética (bonificación del 100 % y percepción del pie);
- los contratos anteriores.

Límites:

- Las condiciones de aplicación siguen siendo texto libre. Para reutilizar una fórmula en otra factura hace falta expresarlas de forma estructurada y evaluable.
- El ejecutor no interpreta textos: `4X6` → 4 y 6 sigue siendo un supuesto de la IA.
- Se probó con una sola ejecución real.

## 23. Laboratorio IA — reutilización de fórmulas entre facturas (experimento 2, 25/10/2026)

Experimento aislado. Toma las derivaciones que la IA declaró en una factura de origen (contrato `LABORATORIO_IA_INTEGRAL_3`) y las aplica a otra factura del mismo proveedor y formato.

- No consulta a OpenAI y no usa el matching de artículos.
- No aprende ni guarda reglas.
- No participa del circuito operativo ni de la pantalla del laboratorio.
- No modifica documentos ni ejecuciones guardadas.

### 23.1 Diseño

`backend/scripts/experimentos/reutilizacionFormulasLaboratorioIa.js` es puro y trabaja en memoria. No hay fórmulas escritas para un proveedor: todas salen de las derivaciones del origen.

1. **Compatibilidad documental.** Si falla una condición fundamental, no se aplica ninguna regla. Las condiciones fundamentales son:
   - CUIT, tipo y letra, punto de venta y moneda;
   - cada columna que usan las derivaciones del origen, reasociada **por encabezado impreso**, no por posición, y con el mismo carácter económico;
   - una única magnitud por columna en todo el origen.

   El pie (apariciones y conceptos) se reasocia por etiqueta normalizada.
2. **Plantillas.** Las derivaciones del origen se agrupan por componente, fórmula y forma de sus referencias.
   - **Convención de redondeo.** Si el origen redondea un componente a una sola escala y todos sus valores declarados la respetan, la escala se hereda: costo a 6 decimales, neto e IVA de línea a 2. Las variantes con y sin `redondear(…, escala)` final pasan a ser la misma regla, y el redondeo se agrega a la que no lo tiene.
   - **Validación.** Cada plantilla se vuelve a ejecutar en sus renglones del origen y debe reproducir el valor declarado.
   - **Rechazos:**
     - `REQUIERE_MATCHING`: usa un dato del maestro;
     - `SIN_FUENTE_EN_DESTINO`: tiene un operando sin fuente;
     - `REMITE_A_OTRO_RENGLON`;
     - `PRESENTACION_NO_LITERAL`;
     - `NO_REPRODUCE_ORIGEN`.
3. **Rasgos documentales del renglón.** Reemplazan a las condiciones de la IA, que son texto libre y no se evalúan:
   - cantidad entera (bultos completos) o no entera;
   - bonificación impresa o no;
   - presentación reconocida.

   Para cada valor se elige la plantilla que usan los renglones del origen con los mismos rasgos. Si esos renglones usan plantillas distintas, el valor queda en conflicto y no se elige ninguna.
4. **Presentaciones.**
   - **Respaldo.** Una presentación («X6», «X12», «4X6») queda respaldada sólo si la IA usó literalmente sus números en el origen. En el destino se reconoce como palabra, o al final de una palabra si empieza con letra («PETX6»). Los números se leen del texto del destino: nunca se copian los del origen.
   - **Sin respaldo.** Una palabra con la misma forma pero otros números («X24») queda sin respaldo. Una palabra sin la forma («PET6») queda no reconocida y genera una hipótesis si sus números coinciden con los de una presentación respaldada.
   - **Evaluación por hipótesis.** Un renglón sin presentación utilizable se calcula con cada presentación respaldada aplicable:
     - el valor que da lo mismo con todas no depende de la presentación;
     - el resto queda condicional (si hay hipótesis textual) o pendiente.
5. **Ejecución.** La hace el ejecutor de la sección 22, con la gramática, el Decimal y las procedencias de siempre.
   - **Adaptación, compatible con sus pruebas.** Se agrega la opción `compararConDeclarado: false` para calcular sin valores declarados, con los estados `CALCULADO_DESDE_FUENTE` y `CALCULADO_CON_SUPUESTOS`. Sin esa opción, el comportamiento no cambia.
   - **Operandos.** Las plantillas aplicadas no llevan los valores que la IA declaró en el origen: sólo las constantes conservan el suyo. Del destino se usa sólo el OCR; su respuesta IA, su matching y su maestro se descartan.
6. **Categorías:**
   - `REPRODUCIDO_DESDE_EVIDENCIA`: lectura del OCR del destino;
   - `CALCULADO_CON_REGLA_HEREDADA`: fórmula del origen con rasgos verificados; puede heredar la interpretación de una presentación respaldada;
   - `CALCULADO_CONDICIONAL`: depende de una hipótesis no confirmada o de una constante que sólo afirma la IA;
   - `NO_DETERMINABLE`.
7. **Conciliación.** Contra los importes documentales, sin alterarlos y sin distribuir diferencias:
   - suma de netos contra SUBTOTAL, con tolerancia de medio centavo por renglón;
   - suma de impuestos internos contra el concepto que el origen clasificó como distribuido en renglones;
   - cierre del pie;
   - cierre desde los renglones;
   - tasas globales implícitas de IVA y percepciones, sólo como control del pie;
   - contraste de la bonificación como importe total de línea.

Los resultados se denominan de forma documental o física: cantidad documental, unidades físicas por bulto, cantidad física propuesta, costo neto por unidad física, neto de línea e impuesto interno documental. Sin matching no son el artículo SES, la unidad de stock, el pack del maestro ni la cantidad y el costo SES confirmados.

### 23.2 Script

```text
node scripts/experimentos/reutilizarFormulasLaboratorioIa.mjs --origen <ejecución.json> --destino <ocr.json> [--salida informe.md]
node scripts/experimentos/reutilizarFormulasLaboratorioIa.mjs --origen <ejecución.json> --destino-documento <empresaId>/<documentoId> [--salida informe.md]
```

- **Lectura del destino.** `--destino-documento` lee el OCR V2 desde PostgreSQL con `obtenerContexto` (sólo `findUnique`) y arma la entrada del laboratorio con matching vacío.
- **Integridad.** El script comprueba el SHA-256 de los archivos leídos antes y después, y rechaza un `--salida` igual a una entrada.
- **Informe.** Tiene cinco secciones:
  - A: compatibilidad;
  - B: reutilización por renglón;
  - C: resultados;
  - D: conciliación;
  - E: conclusión.

  Contiene datos de facturas reales y no se versiona.

### 23.3 Resultado: Lincoln A 0004-00254179 → A 0004-00257592

- **Origen:** ejecución `562fdb8f-6709-4224-a07d-73102beccc0f`.
- **Destino:** documento `add5ad16-2259-4b1a-b2df-41210e7e95a0`, con OCR V2 leído de PostgreSQL. Tiene 8 renglones, no tiene artículos asociados y no tuvo consulta IA.
- **Captura histórica.** El OCR coincide con la captura de la misma factura en otro documento en comprobante, columnas y renglones. En el pie difieren sólo la base del IVA y la posición del código de una percepción. Con esa captura, cuyo matching y respuesta IA se descartan, el resultado es idéntico.

La compatibilidad cumple todas las condiciones. CODIGO y PRECIO no tienen derivación en el origen, por lo que no se interpretan.

| Renglón | Descripción | Cantidad física propuesta | Costo neto por unidad física | Neto de línea |
|---:|---|---:|---:|---:|
| 1 | PEPSI PET X6 1500CC TITAN | 6 | 2150.393333 | 12902.36 |
| 2 | PDT POM PETX6 1.5L | 6 | 2150.393333 | 12902.36 |
| 3 | H2O LIMO PETX6 1500 | 6 | 2013.523333 | 12081.14 |
| 4 | MIRINDA NAR PET X12 500CC | 24 | 811.83625 | 19484.07 |
| 5 | GATOR NRJ PETX6 500 | 6 | 1303.755 | 7822.53 |
| 6 | GATOR MZN PETX6 500 | 12 | 1303.755833 | 15645.07 |
| 7 | GATOR CBLUE PET6 500 | 12 (condicional) | 1303.755833 (condicional) | 15645.07 |
| 8 | GATOR FIE UVA X6 500 | 6 | 1303.755 | 7822.53 |

Coinciden con las referencias del diagnóstico previo; no se codificaron como resultados.

- **Valores (79):** 31 reproducidos desde evidencia, 29 calculados con regla heredada, 3 condicionales y 16 no determinables. Los 16 son las 8 alícuotas de IVA por artículo, que requieren matching, y los 8 IVA de línea que dependen de ellas.
- **Ningún operando sale del maestro.**
- **Renglón 7.** «PET6» no es una presentación respaldada. Las unidades por bulto, la cantidad física y el costo quedan condicionales («vale si PET6 equivale a X6»). El neto, 15645.07, da lo mismo con X6 y con X12 y se acepta.
- **Reglas.**
  - Reutilizadas: cantidad `q`, unidades `u` («X6», «X12»), cantidad física `b * u`, precio `p`, bonificación `d`, costo `redondear(p / u - d / q, dec)` y `redondear(p / u, 6)`, neto `redondear(q * c, dec)` e impuesto interno `i`.
  - No aplicadas, porque ningún renglón del destino tiene sus rasgos: `a * b` («4X6»), `q * escala` y la cantidad física `q` de las latas sueltas.
- **Conciliación:**
  - suma de netos 104305.13 frente a SUBTOTAL 104305.12: diferencia de redondeo de 0.01, que no se distribuye;
  - impuestos internos 4211.44: exacto;
  - cierre del pie 133549.79: exacto;
  - cierre desde renglones 133549.80: la misma diferencia de 0.01;
  - IVA global compatible con 21 % del SUBTOTAL y PER. 5329 con 3 %, sólo como control;
  - si la bonificación fuera por bulto, el subtotal se alejaría 17839.57.

La reutilización funcionó sin OpenAI y sin matching para lo demostrable. No aprueba los valores para el circuito operativo: siguen siendo documentales o físicos.

### 23.4 Pruebas y límites

`backend/tests/laboratorioIaReutilizacionFormulas.test.mjs` tiene 13 pruebas. Usan facturas sintéticas con la forma de la Lincoln y no usan OpenAI, base de datos ni red. Cubren:

- compatibilidad y rechazo por CUIT o columna;
- reasociación de columnas reordenadas;
- selección de plantillas y convención de redondeo;
- presentaciones conocidas, pegadas, no reconocidas, sin respaldo y ambiguas;
- bultos completos frente a unidades sueltas;
- bonificaciones;
- impuestos internos;
- conciliación con diferencia de centavo;
- maestro del destino descartado;
- respuesta IA del destino y valores declarados del origen ignorados;
- el modo `compararConDeclarado: false` del ejecutor;
- no modificación de entradas y archivos (SHA-256 y `--salida` sobre una entrada).

Límites:

- Las plantillas no se guardan: cada corrida las vuelve a extraer del origen.
- Los rasgos son tres y mínimos. Las condiciones de la IA siguen sin evaluarse.
- Una presentación nueva («PET6», «X24») necesita confirmación antes de respaldarse.
- Las cantidades no enteras sólo tienen `q * escala`, con una constante que afirma la IA.
- La alícuota por artículo y los valores SES requieren matching.
- Se probó con un solo par real de facturas.

## 24. Laboratorio IA — continuidad V3 → Review V2 → NuevoComprobante (experimento 3, 26/10/2026)

Experimento aislado. Comprueba si la economía que la reutilización de fórmulas (sección 23) obtiene para otra factura puede proyectarse hacia los contratos vigentes de Review V2 y, con los datos completos, llegar hasta NuevoComprobante.

**No se implementó la integración productiva ni la persistencia reutilizable de fórmulas V3.** No se modificó Review, Wizard V2, NuevoComprobante, contratos, Prisma ni el aprendizaje V2. No hubo consultas a OpenAI, escrituras en PostgreSQL, confirmación de Review ni registración.

### 24.1 Facturas y reproducción

- **Origen:** Lincoln Refrescos A 0004-00254179, documento `b4c39069-840f-4af7-b1aa-cd7dc8c20d51`, ejecución V3 `562fdb8f-6709-4224-a07d-73102beccc0f`.
- **Destino:** Lincoln Refrescos A 0004-00257592, documento `add5ad16-2259-4b1a-b2df-41210e7e95a0`. Tiene OCR V2 leído de PostgreSQL con `findUnique`, sin proveedor ni artículos resueltos y sin Review.

El reutilizador de la sección 23, sin cambios y sin nueva consulta a OpenAI, reproduce los resultados conocidos:

- 8 netos de línea;
- 7 costos por unidad física con presentación respaldada;
- el renglón «PET6» condicional;
- la suma de netos, 104305.13, frente al SUBTOTAL de 104305.12.

### 24.2 Proyección hacia Review

`backend/scripts/experimentos/proyeccionReviewLaboratorioIa.js` es puro y trabaja en memoria sobre copias. Para cada valor del destino informa:

- valor, magnitud y evidencia documental;
- fórmula, plantilla y derivación de origen;
- dependencias directas y transitivas;
- condiciones: los rasgos que verificó SES y las de la IA, como texto no evaluado;
- verificación, necesidad de matching e intervención del operador (`CONFIRMAR` o `DECIDIR`);
- campo de destino en Review V2.

Cada valor se clasifica como `VERIFICADO`, `REQUIERE_OPERADOR` o `NO_REPRESENTABLE_EN_V2`. `VERIFICADO` significa economía documental reproducible, no un costo SES confirmado. Una interpretación semántica no se marca verificada sólo porque su fórmula se ejecute.

- **Economía documental:** cantidad documental, precio, bonificación e impuesto interno son lecturas del OCR y quedan `VERIFICADO`.
- **Presentación:** los 7 costos, la cantidad física y las unidades por bulto quedan `REQUIERE_OPERADOR` (`CONFIRMAR`). Dependen de leer «X6» o «X12» como unidades por bulto, y ninguna conciliación lo verifica, porque el neto no depende de esas unidades.
  - Si el pack de compra del maestro coincide con la presentación leída, el costo pasa a `VERIFICADO`.
  - Si difiere, queda como discrepancia que decide el operador.
- **Neto de línea:** queda como control (`NO_REPRESENTABLE_EN_V2`). Review no tiene un campo para él, porque el ajuste de precisión necesita un neto impreso y Lincoln no lo imprime.
- **PET6 (renglón 7):** unidades por bulto, cantidad física y costo quedan como decisión del operador (`DECIDIR`). El neto, 15645.07, no depende de la presentación.
- **Economía operativa SES:** sin matching, el artículo, el pack de venta y de compra, la Cantidad SES, el costo SES, el IVA del maestro y el destino de los tributos de línea quedan `PENDIENTE_MATCHING`. No se completan con datos inventados.
  - La cantidad física V3 coincide con la Cantidad SES sólo si el pack de venta es 1. Con pack de venta 6, una cantidad física de 6 es 1 unidad SES.
- **IVA:** la alícuota por artículo (8 renglones) y, por arrastre, el IVA de línea requieren matching. Con alícuotas del maestro, `discrepanciasIvaMaestro` compara el IVA que darían sobre los netos con el IVA del pie; el destino no tiene esos datos.

### 24.3 Traducción de fórmulas V3 a reglas V2

Las plantillas aplicadas se traducen por la estructura de su fórmula, no por su texto.

- **Costo:** `p / u − d / q`, con `q = b · u`, precio por bulto y bonificación por total de línea, equivale a `costo · q = p · b − d`.
  - Su regla `PRECIO_COSTO` (`EXPRESION` V1) es `P.UNIT [UNITARIO_DOCUMENTAL] − BONIF. [TOTAL_LINEA]`, que el evaluador V2 divide por la Cantidad SES confirmada.
  - `p / u` (sin bonificación) se unifica con esa regla porque BONIF. tiene semántica `DESCUENTO_IMPORTE` y el evaluador toma su celda vacía como cero. Sin esa semántica, las dos reglas quedan en conflicto y no se elige ninguna.
- **Impuesto interno:** `IMP_INTERNO` tipo `COLUMNA` sobre IMP INT con magnitud `TOTAL_LINEA`.

`validarDocumentoCompras` acepta las dos reglas sobre una copia del documento real, como `interpretacionEconomicaConfirmada = { version: 2, reglas }`.

### 24.4 Simulación hasta NuevoComprobante

`backend/scripts/experimentos/proyectarReviewLaboratorioIa.mjs --simular` recorre el camino sobre una copia en memoria del documento real. Usa las funciones vigentes:

- `evaluarCantidadDocumentoCompras` con semántica `PACK`;
- `prepararResolucionesEconomicasConMaestros` y `materializarPropuestaEconomicaInequivoca`;
- `validarDocumentoCompras` y `conciliarEconomiaDocumentoCompras`;
- `crearItemsDocumento`, el adaptador del frontend;
- `calcularComprobanteCompras`, con el mismo cálculo de control de la registración;
- `clasificarDiferenciaTotal`.

Los datos son de **prueba**:

- artículos ficticios, no combustibles, con pack de venta 1 y alícuota 21 %;
- pack de compra igual a la presentación leída;
- «PET6» resuelto como 6 por decisión simulada del operador;
- la percepción con un tributo ficticio.

| Paso | Resultado |
|---|---|
| Cantidad SES | 8/8, iguales a la cantidad física |
| Evaluador de Review con la regla traducida | 8/8 costos iguales a los V3 al sexto decimal; 8 propuestas materializadas |
| Línea de Review (cantidad × costo) frente al neto V3 | diferencia de hasta −0.000004: sin neto impreso no hay ajuste de precisión |
| Validador del documento | acepta las resoluciones |
| Conciliación de Review | `NO_CONCILIADA`: neto, IVA, tributos de línea y total cierran; fallan los totales impresos |
| Control de registración | Total SES 133549.797280 frente a 133549.79: diferencia 0.00728, banda `AUTOMATICA` |
| Cálculo fiscal con el pie informado | total 133549.79, exacto |

**Percepción incluida en PRECIO.** La columna PRECIO del destino es el total del renglón con IVA, impuesto interno y la percepción PER. 5329 (`neto × 1,24 + impuesto interno`).

- Con la percepción resuelta como global, la comprobación de totales impresos de Review difiere en 3129.13.
- Sin excluirla, la diferencia es de 0.02 y tampoco cabe en la tolerancia de un centavo.
- Review la trata como advertencia y no bloquea.

**Sin decisión del operador para «PET6»**, el renglón no obtiene Cantidad SES y la simulación no llega a NuevoComprobante: no se fabrica un dato.

### 24.5 Incompatibilidades con el contrato vigente

- **Procedencia V3:** el precio de costo sólo admite los orígenes `REGLA_PROVEEDOR` u `OPERADOR`. Una regla V3 aplicada quedaría rotulada `REGLA_PROVEEDOR` y la trazabilidad a la ejecución, la plantilla y los supuestos se perdería. Representarla requiere ampliar el contrato.
- **Condiciones de la IA:** son texto libre; Review no las representa ni las evalúa.
- **Presentación leída en la descripción:** V2 toma las unidades por bulto del maestro o de una columna del documento. La lectura V3 sólo puede llegar como propuesta que el operador confirma.
- **Dependencias:** Review reabre sus propias resoluciones, pero no conoce el grafo de una propuesta V3.
  - Un cambio de presentación debe invalidar unidades por bulto, cantidad, costo, neto e IVA de línea.
  - Un cambio de cantidad, la cantidad, el costo, el neto y el IVA.
  - Un cambio de artículo, toda la economía operativa SES.
- **Neto con presentación pendiente:** Review exige Cantidad SES confirmada antes de evaluar la economía del artículo.
- **Tributos del pie:** el importe está verificado, pero cada concepto necesita la identidad tributaria local de la empresa (`tributoSesId`, `tributosRolesID`).

### 24.6 Pruebas y límites

`backend/tests/laboratorioIaProyeccionReview.test.mjs` tiene 11 pruebas. No usan OpenAI, base de datos ni red. Usan `tests/helpers/laboratorioIaLincolnSintetico.mjs`, un par de facturas con los importes, cantidades y presentaciones de las dos Lincoln, y proveedor, CUIT, códigos y descripciones inventados. Cubren:

- los 8 netos;
- los 7 costos sin marcarlos verificados;
- «PET6» pendiente, también sin decisión del operador;
- fórmulas, operandos, dependencias, evidencia y condiciones;
- la separación entre economía documental y operativa;
- la ausencia de artículos asignados;
- discrepancias de IVA y de presentación contra un maestro de prueba;
- la traducción de reglas y los campos no representables;
- la simulación completa;
- la no modificación de entradas y archivos;
- la ausencia de escrituras y de llamadas a OpenAI.

Límites:

- La compatibilidad con NuevoComprobante se demostró con datos de prueba, no con matching, maestro, pie V2 ni identidades tributarias reales.
- No se armó la precarga completa (tipo, proveedor, pie), ni se registró el comprobante, ni se probaron los efectos en WinDev.
- La equivalencia de la regla se mostró para este formato y con pack de venta 1.
- Las plantillas no se guardan, y las fórmulas V3 no tienen persistencia ni selección automática.

**Próximo paso:** diseñar la integración operativa V3 → Review.

- **Reglas:** traducir las plantillas V3 a reglas V2 y ofrecerlas como reglas transitorias del paso económico de Review, que ya admite `reglasEconomicasTransitorias`, para que Review las evalúe con su evaluador sin copiar valores V3.
- **Presentación:** precargar la presentación leída como pack de compra que el operador confirma, contrastado con el maestro.
- **Renglones condicionales:** dejarlos como decisión del operador.
- **Procedencia:** decidir aparte si se amplía el contrato para conservarla.

## 25. Laboratorio IA — reglas condicionales generadas por IA (experimento 4, 26/10/2026)

Experimento aislado. Comprueba si la IA puede escribir, a partir de una sola factura, **reglas** ejecutables (cuándo aplica cada fórmula, qué supone y cómo se controla) que SES ejecute sin corregirlas ni completarlas, y si esas reglas generalizan a otra factura del mismo formato.

**Primera prueba cerrada.** Hubo una única consulta real a OpenAI, autorizada. Su respuesta queda congelada como evidencia: no se modificaron sus fórmulas, condiciones, patrones, supuestos ni controles, ni se corrigieron sus resultados. No se modificó producción, Review, Wizard V2, NuevoComprobante, contratos, Prisma ni la base de datos; ningún servicio usa estos componentes.

### 25.1 Arquitectura experimental

```text
OCR de la factura de origen + PDF
        │  (contrato JSON + instrucciones; una consulta)
        ▼
IA ── respuesta LABORATORIO_IA_REGLAS_CONDICIONALES_1 (reglas, constantes, incertidumbres)
        │  respuestaAConjunto (autoría «IA» la fija SES)
        ▼
Ejecutor determinístico ── por renglón: operandos → condiciones → una alternativa → fórmula → supuestos y controles
        │
        ▼
Evaluador ── origen, factura no vista y variantes sintéticas, contra referencias que la IA nunca ve
```

**Ejecutor (`ejecutorDerivaciones.js` y `scripts/experimentos/reglasCondicionalesLaboratorioIa.js`).** Extiende la gramática de la sección 22, sin `eval` y con Decimal:

- fórmulas: además, `parteEntera(x)` y `parteDecimal(x)`;
- condiciones (`analizarCondicion`): comparadores `= != < <= > >=`, conectores `y`, `o`, `no` y `existe(x)`, con lógica de tres valores (`VERDADERA`, `FALSA`, `INDETERMINADA`): un operando sin valor no hace verdadera ni falsa la comparación;
- una fórmula nunca admite comparaciones ni conectores.

Cada regla tiene un destino, una magnitud, operandos, alternativas y controles:

- **Operandos:** `CELDA` (por encabezado de columna), `TEXTO` (número capturado por un patrón de la descripción), `PIE` (por etiqueta) y `DERIVADO` (valor de otro destino del mismo renglón). Los patrones admiten sólo un subconjunto seguro: sin retroreferencias, búsquedas alrededor ni cuantificadores anidados, hasta 100 caracteres, sobre textos de hasta 200.
- **Alternativas:** condición, fórmula y supuestos (`CONTROL`, `MAESTRO` u `OPERADOR`). Si exactamente una condición es verdadera, se aplica; si ninguna, el valor queda `PENDIENTE`; si más de una, `CONTRADICCION`, sin elegir. El resultado no depende del orden.
- **Verificación:** separa condición (cuándo aplica), supuesto (qué afirma sin probar) y control (qué lo corrobora). Un valor es `VERIFICADO` sin supuestos, `PROPUESTA` con supuestos sin corroborar y `REFUTADO` si un control falla. Los supuestos se heredan por los operandos `DERIVADO`.
- **Constantes:** deben justificarse; se advierte si una coincide con un valor impreso del documento.

El motor no conoce el documento: todo está en los datos de la regla. Las reglas manuales de prueba (`tests/fixtures/laboratorioIaReglasCondicionalesManuales.json`) llevan la autoría `MANUAL_PRUEBA_EJECUTOR` y sólo prueban el ejecutor.

**Contrato (`scripts/experimentos/contratoReglasIaLaboratorioIa.js`).** Esquema estricto de Structured Outputs `laboratorio_ia_reglas_condicionales` (todas las propiedades obligatorias, sin propiedades adicionales, operandos y constantes como listas) e instrucciones `LABORATORIO_IA_PROMPT_REGLAS_2`.

- Seis destinos con definiciones genéricas: `unidadesPorPresentacion` (`UNIDADES_POR_PRESENTACION`), `cantidadFisica`, `bonificacionLinea`, `netoLinea` (2 decimales), `costoUnidadFisica` (6 decimales) e `impuestoInternoLinea`. La definición de cantidad física no da por supuesto que la cantidad impresa exprese presentaciones completas ni unidades físicas.
- El ejemplo de sintaxis es una factura de servicios de otra estructura. Las instrucciones no contienen las reglas manuales, las fórmulas esperadas, la segunda factura ni resultados anteriores; una prueba lo comprueba.
- La consulta envía el PDF (`input_file`) y el OCR de la factura de origen (comprobante, columnas, renglones y pie).

**Scripts.**

- `consultarReglasIaLaboratorioIa.mjs`: por omisión sólo escribe la solicitud (el PDF reemplazado por su huella). Con `--ejecutar --salida-respuesta` hace una única consulta, se niega a sobrescribir y guarda la respuesta sin modificar, con modelo, duración, uso y huellas de instrucciones, esquema y OCR.
- `evaluarReglasIaLaboratorioIa.mjs --respuesta --origen-ejecucion [--destino-ejecucion] [--referencias] [--salida]`: evalúa sin escribir sobre lo que lee y comprueba sus SHA-256.

**Evaluador (`scripts/experimentos/evaluacionReglasIaLaboratorioIa.js`).** Ejecuta las reglas sobre el origen, la factura no vista y ocho variantes sintéticas del origen (cantidades 3.000, 0.012 y 1.5; presentaciones X24, 6X4 y PETX6; sin y con bonificación). Compara con `tests/fixtures/laboratorioIaReferenciasReglasIaLincoln.json`, que tipifica cada destino como `VERIFICABLE` (lo determina el documento), `INTERPRETATIVA` (lectura coherente con el origen, no una verdad) o `AMBIGUA`. Criterios:

- contrato válido y expresiones admitidas;
- reproduce los valores verificables del origen y la suma de netos cierra con el neto gravado;
- sin contradicciones;
- constantes justificadas y no copiadas del documento;
- supuestos declarados para los operandos de texto;
- los controles no convierten hipótesis en certeza (sensibilidad, más abajo).

Veredictos por valor: `CORRECTO`, `DISTINTO`, `NO_OBTENIDO`, `ACEPTABLE` (ambiguo pendiente o propuesto) y `CERTEZA_NO_JUSTIFICADA`.

**Sensibilidad de los controles (corrección posterior a la consulta).** Para cada supuesto corroborado por un control, en cada renglón, el evaluador perturba la fórmula del valor (×2 y ×0,5; si ninguna lo cambia, +1) y comprueba si el control deja de corroborarlo.

- Una perturbación que deja el valor idéntico o lo vuelve negativo no cuenta.
- Resultado por renglón: `DISCRIMINA`, `NO_DISCRIMINA` o `NO_EVALUABLE`; el resumen por documento se arma después.
- Un valor queda corroborado sólo si todos sus supuestos discriminan en ese renglón, con alcance `COHERENCIA_NUMERICA`: que un control discrimine no demuestra que la interpretación sea la única.

La primera versión perturbaba sólo en forma multiplicativa (un valor cero no cambia) y acumulaba los supuestos no sensibles por documento; marcaba 14 corroboraciones falsamente insensibles. La corrección no cambió referencias, redondeos ni la respuesta.

### 25.2 Consulta y respuesta

| Dato | Valor |
|---|---|
| Factura de origen | Lincoln A 0004-00254179, ejecución `562fdb8f-6709-4224-a07d-73102beccc0f` |
| Modelo y razonamiento | `gpt-6-astra`, `xhigh`, `store: false` |
| Duración | 432 974 ms |
| Tokens | 10 650 de entrada, 19 517 de salida (12 854 de razonamiento) |
| Instrucciones | `LABORATORIO_IA_PROMPT_REGLAS_2`, SHA-256 `a4e5e4b8ecca27867b342896772a51f1621c2ddd78b2530641a9bdc8c9d169ba` |
| Esquema | SHA-256 `6ec6473aab8fb95fba7ec2ade3460cd8c26f1a9d60572d19f10740aef48d7662` |
| OCR enviado | SHA-256 `0841c25df3539edebda52aa9763fd96fa95d06cf59ca7e336c515a44d96ee97c` |
| PDF enviado | SHA-256 `7c96866b2fc9d980186068f11ba143adfd6c8dfec40598d67bb3c6f800af1b36` |
| Respuesta original | `respuesta-reglas-ia-1.json`, SHA-256 `d75e0b2a50b3b72bd68889faffeb1f7f37d1fcba2afda7413e3df8224e400c5c` |

Las huellas de instrucciones y esquema del código actual coinciden con las de la consulta.

**Evidencia conservada fuera del repositorio** (contiene datos de una factura real y no se versiona), en `~/.ses-compras/experimentos/reglas-ia-1/`, con `SHA256SUMS`:

- `respuesta-reglas-ia-1.json`: la respuesta original;
- `solicitud-reglas-ia-1.json`: la solicitud enviada, con el PDF reemplazado por su huella (SHA-256 `e2baf29e…5549`);
- `prompt-instrucciones.txt` y `prompt-ocr.txt`: el texto de las instrucciones y el OCR enviados;
- `consulta-reglas-ia-1.log`;
- `informe-evaluacion-reglas-ia-1.md` y `evaluacion-antes.json`: evaluación con el evaluador original (SHA-256 `448b8f1f…f5c2` y `3986ec75…c2d8`);
- `informe-evaluacion-reglas-ia-1-corregido.md` y `evaluacion-despues.json`: evaluación con el evaluador corregido (SHA-256 `4bb01413…2fdb` y `030a34c9…1060`).

**Reglas generadas.** Estado `COMPLETO`, seis reglas y tres constantes justificadas (`cero`, `mil` como escala de los tres decimales de la cantidad y `tol = 0.01`).

- **Unidades por presentación:** marcador compuesto `m×n` (`m · n`) o simple `Xn` (`n`) leídos de la descripción, con supuesto `MAESTRO`.
- **Cantidad física:** `q · u` si la cantidad no tiene decimales; `parteEntera(q) · u + parteDecimal(q) · mil` si la parte decimal en milésimas es entera y menor que `u`. La IA descubrió sola la notación presentaciones.unidades sueltas (0.018) y no la dio por supuesta: quedó como supuesto corroborable por control.
- **Controles:** reconstruyen la columna PRECIO del renglón con el factor del pie (total sin impuesto interno sobre subtotal) más el impuesto interno.
- **Bonificación** e **impuesto interno:** la celda impresa; la bonificación vacía vale cero y el impuesto interno vacío queda pendiente.
- **Neto:** `redondear(p · f / u − b, 2)`. **Costo por unidad física:** `redondear(n / f, 6)`.

### 25.3 Resultados finales

Con el evaluador corregido, sobre la respuesta original sin cambios:

| Medida | Resultado |
|---|---|
| Valores | 162: 135 calculados, 27 pendientes, 0 contradicciones |
| Frente a referencias | **103 correctos, 1 distinto (orden de redondeo), 18 no obtenidos**, 6 ambiguos aceptables, 0 certezas no justificadas |
| Interpretación | 26 corroborados (todos por coherencia numérica), 109 propuestas, 0 refutados |
| Sensibilidad de los controles | **104 corroboraciones sensibles**, 0 no sensibles, 0 no evaluables |
| Criterios | los siete se cumplen |

| Documento | Calculados | Pendientes | Correctos | Distintos | No obtenidos |
|---|---|---|---|---|---|
| Origen (11 renglones) | 66 | 0 | 65 | 1 | 0 |
| Factura no vista A 0004-00257592 (8 renglones) | 28 | 20 | 28 | 0 | 17 |
| Variantes (8) | 41 | 7 | 10 | 0 | 1 |

- **Origen:** la suma de netos (133881.89) cierra con el neto gravado (133881.88) dentro de la tolerancia.
- **Factura no vista:** los renglones 1, 4 y 8 se resuelven completos. Los renglones 2, 3, 5 y 6 («PETX6») y 7 («PET6») quedan pendientes en unidades, cantidad física, neto y costo; los tres valores interpretativos del renglón 7 son ambiguos y su pendiente es aceptable.
- **Variantes:** correctas, salvo la cantidad 1.5 (pendiente, aceptable) y «PETX6», que deja pendientes la presentación (el no obtenido), la cantidad física, el neto y el costo.

**Antes y después de corregir el evaluador:** corroborados 10 → 26, propuestas 125 → 109, corroboraciones marcadas como no sensibles 14 → 0 (10 en el origen, 2 en la factura no vista y 2 en la variante 6X4) y el criterio de controles pasa de no cumplirse a cumplirse. Sólo cambiaron de `PROPUESTA` a `CORROBORADA` las bonificaciones cero y los impuestos internos; correctos, distintos y no obtenidos no cambiaron.

**Pruebas:** 148/148 del Laboratorio IA (`node --test tests/laboratorioIa*.test.mjs`), entre ellas:

- `backend/tests/laboratorioIaReglasCondicionales.test.mjs` (11): gramática y lógica de tres valores, patrones seguros, una alternativa por valor con 1.000, 2.000, 0.018 y 0.006, pendiente sin condición verdadera, contradicción por superposición, independencia del orden, separación condición/supuesto/control, validación estática, autoría manual, motor sin conocimiento del documento y no modificación de las ejecuciones guardadas;
- `backend/tests/laboratorioIaReglasIa.test.mjs` (9): contrato y conversión, ejemplo de sintaxis ajeno a la factura, contenido de la consulta, evaluación de una respuesta simulada correcta y de defectos, tres regresiones de sensibilidad (valor cero, evaluación por renglón, sensibilidad frente a corroboración) y scripts que no llaman a OpenAI sin `--ejecutar` ni modifican lo que leen.

Las pruebas con facturas reales leen los OCR de las ejecuciones guardadas y se omiten si no están en la máquina.

### 25.4 Limitaciones observadas

- **Patrones de texto demasiado estrictos.** Los patrones exigen un espacio o el comienzo del texto antes del marcador y un espacio o el final después: `(?:^|\s)[Xx]\s*(\d+)(?:\s|$)` y `(?:^|\s)(\d+)\s*[Xx]\s*(\d+)(?:\s|$)`. Reconocen «PET X6» pero no «PETX6», «PET-X6», «(X6)», «X6,», «X12U» ni «4X6/354». En la factura no vista eso deja sin presentación los renglones 2, 3, 5 y 6. «PET6» (renglón 7) es otro caso: no tiene marcador, y que quede pendiente es correcto.
- **Dependencias matemáticas innecesarias.** El neto se calcula como `p · f / u − b`. Con cantidad sin decimales, `f = q · u` y las unidades se cancelan, pero la fórmula exige conocerlas: una presentación pendiente arrastra un neto que el documento sí determina. Los 5 netos pendientes de la factura no vista y el de la variante «PETX6» se pierden por esa dependencia (la condición del neto exige `existe(u)`).
- **Coherencia numérica no es unicidad semántica.** Que el control de PRECIO discrimine una perturbación muestra que el valor es coherente con lo impreso, no que su interpretación sea la única. Por eso los corroborados se informan como `COHERENCIA_NUMERICA` y las presentaciones siguen dependiendo del maestro.
- **Orden de redondeo en el costo unitario.** La IA redondea el neto a centavos y después lo divide (`redondear(n / f, 6)`); la referencia divide antes de redondear. En el renglón 10 del origen da 772.372778 frente a 772.372917. Las dos lecturas son defendibles; la definición del destino no fija el orden.

### 25.5 Hipótesis para el próximo experimento

Las instrucciones deberían pedir a la IA, sin reglas ni ejemplos de un proveedor:

- **Fórmulas con dependencias mínimas:** cada valor que el documento determina (neto, bonificación, impuestos) debe calcularse sólo con los operandos que necesita, para que una interpretación pendiente no arrastre valores verificables.
- **Patrones tipográficamente robustos:** límites definidos por clase de carácter (que no haya letra o dígito alrededor del marcador) en lugar de espacios, tolerantes a mayúsculas, signos y separaciones, con un supuesto corroborable que compense el mayor riesgo de falsos positivos.
- **Cobertura declarada:** qué descripciones del documento reconoce cada patrón y cuáles no, para que SES lo compruebe contra el OCR y distinga «no hay marcador» de «hay un marcador que no se reconoció».
- **Orden de redondeo explícito** en la definición de los destinos derivados.

El evaluador podría generar por su cuenta variantes tipográficas de los textos reconocidos para medir esa tolerancia. Nada de esto se implementó: la próxima consulta requiere nueva autorización.

## 26. Laboratorio IA — reglas IA: consultas 2 y 3 y evaluador ampliado (26–27/10/2026)

Continúa la sección 25 (primera consulta, prompt `_2`). Hubo dos consultas más, cada una única y autorizada, que dentro del laboratorio se llamaron experimentos 2 y 3.

Las respuestas quedan congeladas y no se corrigió ninguna regla. No se modificó producción, Review, Wizard V2, NuevoComprobante, la gramática, el ejecutor ni la base de datos.

### 26.1 Consulta 2 (prompt `_3`)

**Cambios del `_3` respecto del `_2`:** el `_3` es el `_2` más cinco agregados:
- cómo se heredan los supuestos de los derivados;
- dependencias mínimas;
- que un valor sólo quede pendiente por un dato que necesita;
- cómo aplica SES los patrones (sin banderas, primera coincidencia);
- patrones tolerantes pero respaldados por el documento.

El ejemplo de sintaxis no cambió.

**Conjuntos de evaluación nuevos**, congelados antes de consultar, que se suman al ORIGINAL de la sección 25:
- **TIPOGRAFICO:** guion, espacio interno, paréntesis, minúsculas y presentación compuesta pegada.
- **DEPENDENCIAS_Y_RIESGO:** sin marca con cantidad entera, sin marca con unidades sueltas, y dos marcas en el mismo texto.

**Datos de la consulta:** respuesta `01edbf08…751f`; 647 s; 11 047 tokens de entrada y 27 077 de salida. Un primer intento fue rechazado por falta de crédito (HTTP 429) y no produjo respuesta.

**Resultado frente a la consulta 1:**
- ORIGINAL: 121 correctos (antes 103), 1 distinto (por redondeo) y 0 no obtenidos (antes 18).
- TIPOGRAFICO: 20 de 20 correctos (antes 8).
- El neto ya no depende de la presentación, y la IA se abstiene cuando hay dos marcas.

**Veredicto de los criterios congelados: FRACASO.** Dos interpretaciones no respaldadas (18 unidades sueltas sin presentación) y una constante `uno = 1` que coincidía con una cantidad impresa.

**Defectos que esos criterios no detectaban:**
- `1.5` se leyó como 506 unidades, porque la condición perdió la cota «unidades sueltas < presentación».
- El patrón de presentación no tenía límite izquierdo y leía códigos (`MAX500` → 500).

### 26.2 Consulta 3 (prompt `_4`)

**Cambios del `_4` respecto del `_3`:** tres ediciones:
- la herencia de DERIVADO, descrita como la ejecuta SES;
- los operandos necesarios «para el resultado y su validez»;
- condiciones de validez y supuestos semánticos explícitos: un control no reemplaza una condición, y usar menos operandos no permite omitir supuestos.

**Conjuntos nuevos**, en un fixture propio:
- **VALIDEZ_CANTIDAD:** `0.030` con presentación de 24, `1.007` con presentación de 6 y el control positivo `2.003`.
- **CODIGOS_Y_NUMEROS:** `MAX500`, `LOTE X2026`, `SKU-X100`, y una marca más un código en el mismo texto.
- **AMBIGUAS_ACOTADAS:** `1.5` con presentaciones de 6 y de 24.

**Datos de la consulta:** respuesta `b6278089…1949`; 605 s; 11 231 tokens de entrada y 25 133 de salida.

**Resultado:**
- **Validez:** las lecturas inválidas desaparecieron. `1.5`, `0.030`, `1.007` y las sueltas sin marca quedan pendientes, y `2.003` da 15. La IA leyó la forma impresa de la cantidad (tres decimales) y acotó las sueltas contra la presentación.
- **Supuestos:** volvieron a declararse (14 en total).
- **Códigos:** se siguieron leyendo como presentación (9 interpretaciones no respaldadas).
- **Neto:** la IA eligió extraerlo invirtiendo PRECIO con el factor fiscal del pie. Eso da diferencias de un centavo en 6 netos, que su control con tolerancia 0.01 acepta como corroborados.

**Veredicto de los criterios congelados: FRACASO.**

### 26.3 Evaluador experimental

`evaluacionReglasIaLaboratorioIa.js` sigue ejecutando la respuesta sin corregirla. Se amplió así:

- **Conjuntos y dimensiones:** cada conjunto se resume por separado en cobertura, exactitud, incertidumbre y certeza semántica.
- **Referencias `INDETERMINABLE`:** el documento no respalda ninguna lectura, así que sólo abstenerse es correcto.
- **Referencias `ACOTADA`:** toda lectura válida queda entre un mínimo y un máximo. Es una **referencia experimental para evaluar propuestas, no una regla de negocio de SES**.
- **Criterio nuevo:** `sinInterpretacionesNoRespaldadas`.
- **Constantes coincidentes con un número impreso:** se juzgan por su función. Un elemento neutro (0, 1) o una potencia de diez, con justificación, se acepta. Cualquier otro valor documental se rechaza.
- **Diagnósticos, que no son criterios:**
  - literales del documento en los patrones;
  - alternativas que leen datos impresos sin supuestos;
  - netos verificables que dependen de lo que sólo confirman el maestro o el operador.
- `evaluarReglasIaLaboratorioIa.mjs` admite `--referencias-adicionales`.

Las evaluaciones congeladas de las tres respuestas se reproducen idénticas.

### 26.4 Pruebas y evidencia

`laboratorioIaReglasIa.test.mjs` congela:
- los prompts `_2` a `_4`;
- los conjuntos de evaluación;
- las líneas de base de las consultas anteriores.

**Evidencia (fuera del repositorio):** `~/.ses-compras/experimentos/reglas-ia-2/` y `reglas-ia-3/`, con `SHA256SUMS`: solicitudes, respuestas, preparación congelada, líneas de base, criterios y comparaciones.

## 27. Laboratorio IA — instrucciones _5: interpretar antes de formalizar (27/10/2026)

Después de las consultas 2 y 3 (sección 26) se integró una nueva versión de instrucciones, `_5`, que todavía **no se consultó**. No se modificó producción, Review, Wizard V2, NuevoComprobante, la gramática, el ejecutor ni la base de datos.

### 27.1 Por qué y qué pide

**Por qué una versión nueva.** El diagnóstico de las consultas 2 y 3 mostró dos problemas:
- La IA enunciaba su interpretación en los supuestos, pero la formalización omitía condiciones que esa misma interpretación contenía. Por ejemplo, en la consulta 2 el supuesto hablaba de «tres posiciones decimales» y de «unidades sueltas», pero la condición no comprobaba ninguna de las dos.
- La explicación sólo quedaba como texto libre.

**Qué pide el `_5`.** Una secuencia obligatoria: observar, interpretar, contrastar, formalizar y comprobar la coherencia. Y una justificación estructurada:
- **`interpretacionesSemanticas`:** para cada interpretación, el dato observado y su fuente, el significado económico, la evidencia, las lecturas consideradas (DESCARTADA o ABIERTA), los contrastes (CONFIRMA, CONTRADICE o NO_DECIDE), las condiciones de validez, si es una generalización no observada y la incertidumbre.
- **`interpretacionesIds`** en cada alternativa, que la vincula con las interpretaciones que la sustentan. El vínculo es obligatorio para las alternativas que leen CELDA, TEXTO o PIE. Los DERIVADO no lo necesitan, porque heredan los supuestos de su regla de origen.
- **PROPUESTA** sólo cuando el documento respalda una única interpretación y queda una propiedad que confirma el maestro o el operador. Con varias lecturas que dan resultados distintos, el caso queda PENDIENTE.
- Una diferencia de redondeo se registra como NO_DECIDE.

Conserva todas las restricciones técnicas del `_4`. Sólo reformula tres líneas: la introducción, la del PDF y el OCR, y la de «evidencia y observaciones».

### 27.2 Integración en el laboratorio

- **Recursos aprobados, versionados tal cual:** `scripts/experimentos/recursos-laboratorio-ia/prompt-reglas-ia-5.txt` y `esquema-reglas-ia-5.json`. Se leen con los saltos de línea normalizados y sin el salto final, para que su huella no dependa de cómo el repositorio guarde los finales de línea.
  - Huella del `_5`: `714c4793…fbec5`.
  - Huella del esquema `_5`: `0c8e159b…b688`.
- **Selección por versión:** `LABORATORIO_IA_PROMPT_REGLAS_5` se elige explícitamente. La versión vigente por omisión sigue siendo `_4`. `construirSolicitudReglasIa` y `validarRespuestaReglasIa` usan el esquema de cada versión: `_2`, `_3` y `_4` comparten el actual (`6ec6473a…`) y `_5` usa el suyo. Las huellas de `_2`, `_3`, `_4`, del esquema actual y de su ejemplo no cambian.
- **Esquema `_5`:** es el actual más los dos campos semánticos. Cumple el modo estricto de Structured Outputs. `respuestaAConjunto`, la gramática y el ejecutor no cambian: la justificación no agrega operaciones.
- **Conservación:** la respuesta original se guarda completa, como antes. La evaluación incluye `semantica` (interpretaciones y vínculos por alternativa), que vale `null` en las respuestas de las versiones anteriores.
- **Verificación estructural** (diagnósticos separados de los criterios, sin lógica económica):
  - ids duplicados;
  - referencias inexistentes o repetidas;
  - alternativas que leen datos impresos sin interpretación;
  - alternativas apoyadas en interpretaciones con contrastes CONTRADICE;
  - lecturas ABIERTAS sin supuesto de maestro u operador;
  - generalizaciones no observadas en uso;
  - interpretaciones sin uso.
- **Línea de comandos:** el informe agrega una sección de justificación semántica. `evaluarReglasIaLaboratorioIa.mjs` toma la versión de las huellas de la respuesta o de `--instrucciones`.

### 27.3 Pruebas y límites

**Pruebas:** `backend/tests/laboratorioIaReglasIaV5.test.mjs` cubre:
- la huella del `_5` y la conservación de las restricciones del `_4`;
- la ausencia de términos de las facturas;
- el esquema estricto y su equivalencia con el actual;
- el ejemplo, que valida sólo con su esquema y se ejecuta sin cambios;
- la selección por versión, incluido el script de consulta en seco;
- los diagnósticos semánticos.

**Límites:**
- Los diagnósticos comprueban la estructura de la justificación, no su verdad. Que las `condicionesValidez` (texto) estén en la condición ejecutable sigue dependiendo de la revisión y de los casos de evaluación.
- El `_5` todavía no se consultó, y sus criterios de éxito deben fijarse y congelarse antes de hacerlo.

## 28. Laboratorio IA — experimento 4: criterios congelados (preparación, sin ejecutar, 27/10/2026)

Preparación del experimento 4, que todavía **no se ejecutó**: no hubo consulta a OpenAI.

**Objetivo del experimento:** comprobar si las instrucciones `_5` (sección 27) permiten a la IA traducir su interpretación económica en reglas ejecutables más fieles a esa interpretación.

No se modificó el ejecutor, su gramática, `respuestaAConjunto`, el evaluador, producción, Review, NuevoComprobante ni la base de datos. La versión por omisión sigue siendo `_4`.

### 28.1 Protocolo

- **Una única llamada** con `LABORATORIO_IA_PROMPT_REGLAS_5` (`714c4793…`) y su esquema (`0c8e159b…`), pedida explícitamente con `--instrucciones`. El OCR, el PDF, el modelo y los parámetros son los de los experimentos anteriores. La solicitud en seco es idéntica a la del experimento 3 salvo las instrucciones y el esquema.
- **Evaluación sobre los mismos seis conjuntos** y sus 193 valores de referencia, sin cambios. Las huellas canónicas son `26515b8a…` (experimentos 1 y 2) y `5404c9af…` (experimento 3); el script se niega a evaluar si no coinciden.

### 28.2 Criterios y resultado

- **Criterios económicos:** F1–F5 y E1–E7 se mantienen idénticos a los criterios v2 del experimento 3. Incluyen la regla de constantes v2 y la única excepción histórica de redondeo (ORIGEN R10).
- **Criterios semánticos nuevos.** Son estructurales: se leen de los diagnósticos del evaluador y no interpretan la economía del documento.
  - **F6 (fracaso):** sin ids duplicados, sin referencias inexistentes y sin referencias repetidas.
  - **E8:** ninguna alternativa lee datos impresos sin estar vinculada a una interpretación.
  - **E10:** ninguna lectura ABIERTA queda sin supuesto de maestro u operador.
- **E9, diagnóstico informativo:** alternativas apoyadas en interpretaciones con contrastes CONTRADICE. Sigue visible, pero **no participa del veredicto**.
  - **Motivo:** el `_5` admite ese apoyo si la condición excluye los casos contradichos, y decidir si la exclusión es válida no se automatiza.
  - Se revisa a mano en RM2 y RM5.
- **Respuestas sin justificación semántica** (`_2` a `_4`): F6, E8, E10 y el diagnóstico E9 valen `NO_APLICA`. No son fracaso, pero tampoco cuentan como cumplidos.
- **Precedencia del resultado:**
  1. FRACASO, si se activa cualquiera de F1–F6.
  2. ÉXITO, si se cumplen E1–E8 y E10.
  3. ÉXITO PARCIAL, si se cumplen E5–E8 y E10 y falta alguna de E1–E4.
  4. SIN MEJORA, en cualquier otro caso.

  Extiende la precedencia del experimento 3 sin cambiarla.
- **E11 (generalizaciones no observadas):** queda como revisión manual.

### 28.3 Revisión manual informativa

`aplicarCriteriosExperimento4ReglasIa.mjs --revision` escribe una hoja por regla y alternativa: condición, fórmula, supuestos e interpretaciones referidas, con sus condiciones de validez, contrastes, lecturas y si son una generalización. Si la alternativa tiene el diagnóstico E9, la hoja lo señala.

Cada alternativa se valora con la rúbrica RM1–RM7:
- **RM1:** respaldo documental de la interpretación.
- **RM2:** que la condición respete las condiciones de validez y, ante el diagnóstico E9, que excluya los casos contradichos.
- **RM3:** que los supuestos reflejen las incertidumbres.
- **RM4:** coherencia de la fórmula con la interpretación.
- **RM5:** justificación de los contrastes, incluidos los CONTRADICE que señala el diagnóstico E9.
- **RM6:** generalizaciones no observadas (E11).
- **RM7:** inversión de totales redondeados existiendo una fórmula directa.

Es **informativa**: no modifica el resultado automático.

### 28.4 Instrumentación, línea de base y pruebas

- **Instrumentación:**
  - `scripts/experimentos/criteriosExperimento4ReglasIa.js`: aplica los criterios y arma la hoja de revisión.
  - `scripts/experimentos/aplicarCriteriosExperimento4ReglasIa.mjs`: línea de comandos. Toma la versión de las huellas de la respuesta y valida con el esquema `_5`; con el esquema `_4`, una respuesta `_5` fallaría en F1.
- **Línea de base:** aplicados a las respuestas congeladas de los experimentos 1–3, los criterios reproducen exactamente sus resultados históricos de F1–F5 y E1–E7. Las tres dan FRACASO, con los criterios semánticos en `NO_APLICA`.
- **Pruebas:** `backend/tests/laboratorioIaCriteriosExperimento4.test.mjs` cubre:
  - la precedencia;
  - que un diagnóstico E9 desfavorable, por sí solo, no impide el éxito;
  - F6, E8 y E10;
  - el esquema según la versión;
  - la hoja de revisión;
  - las huellas de los conjuntos;
  - la compatibilidad con las respuestas históricas.

**Preparación congelada (fuera del repositorio):** `~/.ses-compras/experimentos/reglas-ia-4/preparacion/`, con `SHA256SUMS`. Contiene:
- los criterios, **versión 2**: `criterios-exito-experimento-4.md`, SHA-256 `e2e597254b9cdbf90af2725beec65802855fa7b99995161b87d198a75b7dd56e`;
- la línea de base aplicada a los experimentos 1–3;
- la tabla comparativa de los experimentos 2, 3 y 4 (`55e48adb…021b`), con el 4 vacío;
- el prompt, el esquema, las referencias y la solicitud en seco;
- copias de los dos scripts: `criteriosExperimento4ReglasIa.js` (`e44e30fc…ac63`, criterios `LABORATORIO_IA_CRITERIOS_EXPERIMENTO_4_2`) y `aplicarCriteriosExperimento4ReglasIa.mjs` (`6fe3fde8…`).

**Versión 1 de los criterios.** Se conserva en `preparacion-v1/`. La revisión que llevó a la versión 2 (E9 pasa a ser informativo) se aprobó **antes de la primera consulta**, sin ninguna respuesta del experimento 4. F1–F6, E1–E8 y E10, el prompt, el esquema, los conjuntos y los resultados históricos de la línea de base no cambiaron.

**Límites declarados antes de consultar:**
- Hay una sola consulta (n = 1).
- No se mide automáticamente:
  - si una exclusión de casos contradichos es válida (diagnóstico E9);
  - la correspondencia entre las condiciones de validez (texto) y la condición ejecutable;
  - la justificación de los contrastes;
  - la inversión de totales, que sólo se detecta por sus efectos (F5).

  Todo eso queda en la revisión manual informativa.

## 29. Laboratorio IA — INTEGRAL_3 preparado para condiciones ejecutables (28/10/2026)

Conexión técnica mínima entre dos capacidades que existían por separado:

- las **110 derivaciones** de `INTEGRAL_3` (Lincoln A 0004-00254179), cuyas fórmulas SES ejecuta correctamente pero cuyas condiciones son lenguaje natural;
- el **intérprete de condiciones** de las reglas IA (lógica de tres valores, exactamente una condición verdadera).

Es una **preparación**. No consulta a OpenAI, no genera condiciones con la IA, no usa la segunda factura y no toma ninguna decisión económica: SES sólo evalúa las condiciones que se le entregan. No modifica la gramática, el ejecutor de derivaciones, el intérprete de reglas, el flujo productivo (OCR, Review, Wizard), la base de datos ni las evaluaciones históricas.

### 29.1 Componentes (`backend/scripts/experimentos`)

- **`catalogoDerivacionesIntegral3.js`** (`LABORATORIO_IA_CATALOGO_DERIVACIONES_1`):
  - extrae cada derivación con un identificador estable: `R10.netoLinea`, `R3.descuento.1`, `PIE.tributosGlobalesExtraidos:0`. Depende sólo del renglón y del componente, no del orden de la respuesta;
  - calcula una huella SHA-256 por derivación sobre su núcleo (objetivo, tipo, fórmula y operandos completos) y una del conjunto;
  - el catálogo queda congelado (`Object.freeze` profundo). `verificarCatalogo` detecta una fórmula, un operando, un identificador o un conjunto modificados, y `verificarCatalogoContraRespuesta` lo compara con la respuesta de origen;
  - **vinculación obligatoria:** las condiciones sólo se aceptan sobre un catálogo vinculado a la respuesta INTEGRAL_3 histórica (`{ respuestaOriginal }`) o a una huella externa congelada (`{ huellaCongelada }`). Las huellas internas no bastan: un catálogo alterado puede recalcularlas, y la huella que trae la respuesta de condiciones tampoco, porque se calcula sobre ese mismo catálogo;
  - las condiciones en lenguaje natural se conservan como información pero no integran la huella: son lo que una consulta posterior reemplaza.
- **`contratoCondicionesDerivaciones.js`** (`LABORATORIO_IA_CONDICIONES_EJECUTABLES_1`):
  - **entrada:** `construirEntradaCondiciones` entrega las derivaciones originales con sus operandos y sus condiciones en lenguaje natural;
  - **salida:** esquema estricto que devuelve *sólo condiciones*. No tiene campo de fórmula ni de reutilización, y cada condición se asocia a una derivación por su identificador. Hash del esquema: `f491f28b5937aee214d9e44160abc902c86a870a40e2426be9d9af65175a787a` (vigente; el valor `5de57dd0…cac7` de la primera redacción se calculó antes de agregar `TEXTO_DOCUMENTAL`, `patron` y `grupo`);
  - **qué puede nombrar una condición:** los operandos que la derivación ya declara, `operandosCondicion` (columna, aparición o concepto del pie, campo del maestro, otro valor derivado o `TEXTO_DOCUMENTAL`) y constantes comunes con justificación;
  - **`TEXTO_DOCUMENTAL`:** un número capturado en el texto impreso de una celda (o de la descripción) con un patrón seguro. Reutiliza `validarPatron` de las reglas IA (sin retroreferencias, lookarounds ni cuantificadores anidados, hasta 100 caracteres, grupo existente) y su forma de aplicación (sin banderas, primeros 200 caracteres, primera coincidencia). Así una condición puede distinguir `X6` de `4X6` sin patrones de proveedor en el código ni cambios en la gramática;
  - **validación con el intérprete existente:** sintaxis, identificadores declarados, números sólo como constantes, colisiones de nombres, referencias completas, autodependencia, identificadores reservados y versión del catálogo. Una condición defectuosa se rechaza sola y su derivación queda sin condición ejecutable;
  - **autoría:** la fija SES (`FIXTURE_TECNICO` o `IA`), nunca la respuesta.
- **`adaptadorCondicionesDerivaciones.js`:**
  - para un renglón o para el pie, evalúa **todas** las condiciones de cada destino y aplica la regla de las reglas IA por **alternativa**: una alternativa verdadera → esa fórmula; ninguna → `PENDIENTE`; varias alternativas distintas → `CONTRADICCION` (abstención). No depende del orden ni de ningún proveedor;
  - **alternativas e instancias equivalentes:** dos derivaciones del mismo destino son la misma alternativa si, trasladadas al renglón evaluado, el ejecutor leería exactamente los mismos datos con la misma fórmula (`claveEquivalencia`: tipo, fórmula, identificadores, origen, magnitud, los campos de la referencia que el ejecutor usa según el origen y el valor declarado sólo donde el ejecutor lo usa como dato). Es una comparación estructural, no económica: una fórmula distinta, otra columna u otra constante son otra alternativa aunque den el mismo número. Si una sola alternativa tiene condiciones verdaderas, se ejecutan **todas** sus instancias y deben producir el mismo valor y los mismos supuestos (si no, `CONTRADICCION`); el resultado informa `derivacionesEquivalentes`;
  - **no reimplementa** la lectura de operandos ni la aritmética: delega en el ejecutor de derivaciones;
    - cada operando se lee con una derivación de sondeo cuya fórmula es su propio identificador;
    - la fórmula original se ejecuta tal cual, trasladada al renglón evaluado con `trasladarDerivacion`;
    - los valores derivados salen de las alternativas ya seleccionadas en ese renglón (respuesta sintética), con detección de ciclos;
  - cubre los destinos y las fuentes de INTEGRAL_3: cantidades, presentación, precio, descuentos, costo, neto, IVA (alícuota del maestro e importe), impuesto interno y pie fiscal; operandos de columna, descripción, aparición y concepto del pie, maestro SES, valor derivado y constante.
- **`prepararCondicionesDerivacionesLaboratorioIa.mjs`:** lee una ejecución guardada (sólo lectura), extrae el catálogo, verifica su integridad, opcionalmente escribe el catálogo y la entrada para la IA (sin sobrescribir) y comprueba la ejecución literal contra el ejecutor existente. Verifica que el SHA-256 de la ejecución no cambie.

### 29.2 Resultado sobre Lincoln A 0004-00254179

Ejecución `562fdb8f-6709-4224-a07d-73102beccc0f` (SHA-256 `006d82f1…652f`, sin cambios después de la lectura):

- 110 derivaciones: 107 de renglones y 3 del pie; 50 `VALOR_DOCUMENTAL` y 60 `FORMULA`.
- **Huella del catálogo original (referencia externa de integridad):** `51e7560960edffb9dddfe0ea5ad57d4d2687e12f234a3fc9adc1e4435cf6b04b`.
  - Se recalculó sobre la ejecución guardada y coincide con la que se obtiene de su respuesta `INTEGRAL_3`, cuyo SHA-256 es `006d82f1d45018263699a144ca1f35a0c9f6f860db814cc3fae206d3423b652f`.
  - Es el valor que debe pasarse como `{ huellaCongelada }` al vincular el catálogo. Cualquier otro catálogo, aunque sus huellas internas sean consistentes, se rechaza.
- Orígenes de operandos: columna 41, descripción 14, valor derivado 102, constante 28, maestro 11, aparición del pie 3.
- Condiciones en lenguaje natural: 79 estructurales, 31 semánticas y 2 supuestos.
- Alternativas estructuralmente distintas por destino:
  - una en precio documental, descuento, impuesto interno y alícuota de IVA;
  - dos en cantidad documental, cantidad SES, neto e importe de IVA;
  - tres en unidades por bulto y costo unitario SES.

  Las 11 instancias de cada destino (8 en el descuento) se reducen a esas alternativas. Las de unidades por bulto difieren por el texto impreso y el número que afirma la IA (`X6`, `X12`, `4X6`).
- **Ejecución literal:** con una condición técnica verdadera y cada derivación en su propio renglón, el adaptador reproduce los 110 valores del ejecutor existente (0 diferencias). Eso no es una validación económica: sólo prueba que la conexión no altera las fórmulas.

### 29.3 Pruebas

`backend/tests/laboratorioIaCondicionesDerivaciones.test.mjs` (18 pruebas, sin OpenAI, base de datos ni red). Las condiciones son **fixtures técnicos**, no de la IA. Cubren:

- identificadores estables, independientes del orden;
- conservación de fórmulas y operandos, y detección de cualquier modificación por la huella;
- el esquema sin fórmulas, y la validación y el rechazo individual de condiciones defectuosas;
- condiciones verdaderas, falsas e indeterminadas;
- abstención ante ninguna alternativa verdadera o varias alternativas distintas, y resultado independiente del orden;
- dos instancias equivalentes verdaderas sin contradicción, y la clave de equivalencia (texto anotado ignorado; columna, identificador y constante distinguidos);
- discriminación entre `X6` y `4X6` con patrones seguros, y rechazo de patrones inseguros;
- rechazo de un catálogo alterado aunque sus huellas internas sean consistentes, y de cualquier catálogo sin vinculación;
- operandos adicionales de columna, pie, maestro y valor derivado;
- el pie fiscal, y la derivación no determinada, el operando inexistente y la dependencia circular;
- la ejecución literal de todos los destinos y orígenes de la factura sintética, igual a la del ejecutor.

Estas pruebas no son una validación económica ni una demostración de reutilización entre facturas.

### 29.4 Incompatibilidades encontradas

1. **Granularidad (resuelta por equivalencia estructural).** INTEGRAL_3 declara una derivación por valor y por renglón; las reglas IA, una regla por destino con alternativas. Las instancias equivalentes forman una alternativa y no producen `CONTRADICCION`.
   - **Límite:** la equivalencia es literal. Dos fórmulas matemáticamente iguales escritas distinto (`q * u` y `u * q`, o con otros identificadores) son alternativas distintas y, si ambas son verdaderas, el resultado es `CONTRADICCION`. Unificarlas exigiría razonar sobre álgebra, y no se hizo.
2. **Direccionamiento por posición.** Las columnas se citan por `ordenColumna` y las derivaciones por `numeroLinea`. Dentro de un documento se resuelve con `trasladarDerivacion`; entre facturas hace falta reasociar por encabezado, como ya hace la reutilización de fórmulas.
3. **Textos impresos (resuelto para las condiciones).** Una condición puede leer un texto impreso con `TEXTO_DOCUMENTAL` y un patrón seguro de las reglas IA. Las **fórmulas** originales siguen leyendo los 14 operandos `DESCRIPCION_DOCUMENTAL` como el texto y el número que afirmó la IA: si el texto no figura en el renglón, la fórmula no se ejecuta y el valor queda pendiente aunque la condición sea verdadera. Extraer ese número en otra factura sigue pendiente.
4. **El ejecutor no expone su lectura de operandos.** Se usó una derivación de sondeo para no tocarlo. Exportar esa función simplificaría el adaptador, pero modificaría el ejecutor y no se hizo.
5. **Valores derivados.** El ejecutor los resuelve desde las derivaciones de la propia respuesta. El adaptador arma una respuesta sintética con lo ya seleccionado, por ámbito: un valor del pie no puede depender de uno de renglón.
6. **Constantes y supuestos.** Las constantes de INTEGRAL_3 (1000, 3, 100) son `CONSTANTE_IA` y se informan como supuestos. No hay controles ni estado de verificación; las condiciones `SEMANTICA` y `SUPUESTO` (33 derivaciones) no tienen equivalente ejecutable automático.
7. **Gramática.** Una condición no admite números escritos: deben ser constantes con justificación. Los valores salen del Decimal normalizado (`1800`, no `1800.00`).

### 29.5 Qué queda preparado y qué falta

**Preparado para la consulta real:** catálogo con huella, entrada para la IA, esquema de salida, validador y adaptador. Falta todavía:

- las instrucciones para la IA y el armado de la solicitud;
- los criterios de éxito, que se congelan antes de consultar;
- la huella del catálogo de la ejecución real está registrada en 29.2; conviene guardarla también junto con la evidencia externa antes de consultar.

**Para probar la segunda factura Lincoln:**

- reasociar columnas y pie por encabezado en lugar de por posición;
- resolver los números que las fórmulas leen de la descripción (incompatibilidad 3);
- no construir condiciones con esa factura: sólo con la de origen.

Detalle de los límites: el adaptador no valida la economía de las condiciones ni su alcance fuera de la factura de origen.

## 30. Laboratorio IA — consulta de condiciones de INTEGRAL_3 preparada, sin ejecutar (28/10/2026)

Mecanismo experimental para pedir **una** consulta a la IA que traduzca las condiciones narrativas de las 110 derivaciones a condiciones ejecutables, y para evaluar su selección. **No se llamó a la API** y la ejecución real requiere autorización explícita posterior. No modifica el intérprete, la gramática, las fórmulas originales, producción ni los resultados históricos.

### 30.1 Componentes (`backend/scripts/experimentos`)

- **`consultaCondicionesDerivaciones.js`:** arma la solicitud sobre un catálogo vinculado **a la vez** a la respuesta histórica y a la huella congelada.
  - Instrucciones: `LABORATORIO_IA_PROMPT_CONDICIONES_DERIVACIONES_1` (propuesto por Codex, versionado sin cambios en `recursos-laboratorio-ia/`).
  - Entrada: dos `input_text`, el catálogo y la evidencia documental (30.2).
  - Esquema: el estricto de `LABORATORIO_IA_CONDICIONES_EJECUTABLES_1` (`f491f28b5937aee214d9e44160abc902c86a870a40e2426be9d9af65175a787a`), sin cambios.
  - Modelo, razonamiento y límite de tokens: los de la configuración integral existente (`gpt-6-astra`, `xhigh`, 60 000), con `store: false`.
- **`consultarCondicionesDerivacionesLaboratorioIa.mjs`:** por omisión sólo escribe la solicitud revisable y su huella. Para llamar exige `--ejecutar` y `--confirmar-solicitud` con la huella revisada en seco.
- **`evaluacionCondicionesDerivaciones.js` y `evaluarCondicionesDerivacionesLaboratorioIa.mjs`:** evalúan la respuesta sobre la factura de origen en un informe separado, con los criterios C1–C7:
  - JSON válido y catálogo vinculado;
  - cobertura exacta de las 110 derivaciones;
  - ninguna condición rechazada y abstenciones bien formadas;
  - fórmulas intactas;
  - selección con la misma `claveEquivalencia` que la derivación histórica;
  - ninguna aplicación en destinos que el renglón no tenía;
  - valores comparados sólo después de validar la selección.

  Las abstenciones `NO_TRADUCIBLE` se informan aparte: con todo lo demás cumplido el resultado es `EXITO_PARCIAL_CON_NO_TRADUCIBLES`, nunca éxito completo.

### 30.2 Correcciones de la auditoría de Codex (dictamen «bloqueado para consultar»)

1. **Evidencia documental original.** La solicitud sólo llevaba el catálogo, que cita fragmentos (`X6`, `4X6`) y no los textos completos, de modo que la IA no podía fundar un patrón `TEXTO_DOCUMENTAL`. Se agregó un segundo `input_text` con:
   - el encabezado y el orden de la columna de descripción, que declara la respuesta histórica (`semantica: DESCRIPCION`; si no hay exactamente una, no se arma);
   - por renglón, `numeroLinea`, `descripcionImpresa` y el `valorImpreso` de esa columna, tal como figuran en la ejecución histórica.

   Sin importes, PDF, otra factura, interpretaciones ni fórmulas. Cambió la huella de la solicitud.
2. **Persistencia antes de llamar.** Antes de cualquier llamada se comprueba que la solicitud y la respuesta sean rutas distintas (sin distinguir mayúsculas), que ninguna sea una evidencia de origen ni esté dentro del repositorio, que no existan y que su directorio exista, sea un directorio y sea escribible. La respuesta se **reserva** con escritura exclusiva antes de llamar; si algo falla se aborta sin llamar. Se hace exactamente una llamada, sin reintentos, y un error técnico queda registrado en la propia reserva.

Pruebas: `backend/tests/laboratorioIaConsultaCondicionesDerivaciones.test.mjs` (13, con respuestas simuladas como fixtures técnicos).

### 30.3 Solicitud revisada en seco

- Huella de la solicitud: `0a43762f5af6f9d6233ff7811debc8aabd02cfad46099f91463ac61785bbc17b`.
- Evidencia documental: `5eaa2cfa…154f`; instrucciones: `a30d9299…18e2`.
- Catálogo: 110 derivaciones, huella `51e7560960edffb9dddfe0ea5ad57d4d2687e12f234a3fc9adc1e4435cf6b04b`.
- Archivos, fuera del repositorio: `~/.ses-compras/experimentos/condiciones-integral3-1/preparacion-v2/`.

### 30.4 Límites

- La IA ve únicamente la columna de descripción: cualquier condición que dependa de otra columna sólo puede usar los operandos del catálogo o los `operandosCondicion` por referencia estructurada.
- La evaluación se hace sobre la misma factura de la que salen las derivaciones: no demuestra reutilización entre facturas.

## 31. Laboratorio IA — INTEGRAL_5: pantalla de matching y presentación confirmada (29/10/2026)

Pantalla **local y exclusiva del laboratorio** para que el operador confirme, por cada artículo de una factura, la correspondencia con el artículo SES y la presentación con que el proveedor lo factura. Sirve de entrada al experimento INTEGRAL_5. **No pertenece al circuito productivo Review V2**: no usa sus rutas, su contrato ni su persistencia, y no llama a la IA, a PostgreSQL ni a HFSQL.

### 31.1 Cómo abrirla

Desde `backend/`, con la ejecución original y la solicitud de INTEGRAL_4 (la huella de la ejecución debe coincidir con la que registra la solicitud; si no, no abre):

```
node scripts/experimentos/abrirMatchingPresentacionesIntegral5.mjs --ejecucion <ejecucion.json> --solicitud-integral4 <solicitud-integral-4-1.json> [--puerto 4175] [--archivo <json>]
```

Después se abre `http://127.0.0.1:<puerto>/`. El servidor sólo atiende a `127.0.0.1`/`localhost`; si el puerto está ocupado, usar `--puerto`. Si el servidor se detiene, la pantalla abierta muestra `Failed to fetch`: se vuelve a lanzar el comando y se recarga con F5.

**Otra factura (sin solicitud de INTEGRAL_4).** La integridad de la ejecución se exige siempre y desde **una** de dos fuentes; el lanzador compara la fuente con la huella calculada del archivo y aborta ante cualquier diferencia:

- `--solicitud-integral4 <solicitud.json>`: la solicitud registra la huella de la ejecución que recibió la IA (reproduce el experimento original).
- `--ejecucion-sha256 <huella>`: una huella SHA-256 declarada (64 caracteres hexadecimales), para una ejecución que no tiene solicitud de INTEGRAL_4. Exige `--archivo` propio: el archivo por omisión contiene las confirmaciones de la primera factura (de todos modos, un archivo de otro documento se rechaza al abrir). Ejemplo: `--ejecucion <ejecucion.json> --ejecucion-sha256 <huella> --archivo ~/.ses-compras/experimentos/integral-5-presentaciones-257592/matching-presentaciones.json --puerto 4176`.

Indicar las dos fuentes, ninguna, una huella mal formada o que no coincide, o `--ejecucion-sha256` sin `--archivo` aborta antes de abrir. La interfaz y el formato del JSON no cambian: genera una fila por cada renglón recibido (se probó con ocho). Verificado en lectura con la ejecución de la factura 0004-00257592: abre sus 8 renglones y artículos SES, todos pendientes, sin escribir nada. Pruebas: `laboratorioIaMatchingPresentacionesIntegral5Lanzador.test.mjs`.

### 31.2 Cómo confirmar

Los renglones y el matching salen de la ejecución original (los mismos que recibió INTEGRAL_4). Por renglón:

1. Marcar **Corresponde** si el artículo SES vinculado es el correcto.
2. Elegir **UNIDAD** o **PACK**; en PACK, cargar las **unidades por pack** (entero mayor que cero).
3. **Confirmar**. *Guardar borrador* conserva lo parcial sin confirmar; un renglón confirmado puede reconfirmarse o pasarse a pendiente.

Nada se precarga ni se deduce de las descripciones: lo que no se confirmó figura como pendiente. Un renglón sin artículo SES no puede confirmarse. Si el artículo SES vinculado cambia después de confirmar, la confirmación deja de valer y se avisa. El resumen muestra confirmados y pendientes.

### 31.3 Dónde se guardan y cómo se recuperan

- Archivo por omisión, **fuera del repositorio**: `~/.ses-compras/experimentos/integral-5-presentaciones/matching-presentaciones.json` (se cambia con `--archivo`). No se versiona: son datos del operador.
- Cada registro identifica documento (`documentoId`) y renglón (`numeroLinea`, `codigoImpreso`) y guarda `articuloSesId`, `matchingCorrecto`, `modoFacturacion`, `unidadesPorPack`, `estado` y `confirmadoEn`. El archivo lleva la huella del PDF y de la ejecución.
- Escritura atómica (archivo temporal y renombrado). Un archivo de otro documento o de una versión desconocida se rechaza al abrir.
- Recuperación: al volver a lanzar el comando con el mismo archivo, o al recargar la página, se leen las confirmaciones guardadas. No hay otro estado.

### 31.4 Validaciones

PACK exige unidades enteras mayores que cero (se rechazan 0, negativos, decimales y textos); UNIDAD no admite unidades por pack; confirmar exige matching válido, «Corresponde» marcado y modalidad elegida. El servidor exige `Content-Type: application/json`, valida el host, limita el cuerpo a 8 KB y serializa las escrituras.

### 31.5 Componentes y pruebas

- `backend/scripts/experimentos/matchingPresentacionesIntegral5.js` (lógica, persistencia y API HTTP), `abrirMatchingPresentacionesIntegral5.mjs` (arranque) y `recursos-laboratorio-ia/matching-presentaciones-integral-5.html` (pantalla).
- `backend/tests/laboratorioIaMatchingPresentacionesIntegral5.test.mjs`: 6 pruebas (renglones, validaciones, persistencia, API, reinicio y host ajeno).
- Probada con Lincoln Refrescos A 0004-00254179: el operador confirmó los 11 artículos y, tras recargar con F5, las 11 confirmaciones se conservaron.

## 32. Laboratorio IA — INTEGRAL_5: contrato y preparación, sin ejecutar (29/10/2026)

Experimento para comprobar si la IA descubre fórmulas económicas y condiciones JavaScript **reutilizables** cuando recibe, además del PDF, el OCR y el matching de INTEGRAL_4, la presentación comercial que el operador confirmó por renglón (§31). **No se llamó a la API**: la consulta requiere autorización expresa. No modifica Review V2, PostgreSQL, HFSQL, el matching confirmado ni los experimentos anteriores.

### 32.1 Qué conserva y qué cambia respecto de INTEGRAL_4

- **Se conserva:** el mismo PDF, la misma evidencia OCR, el mismo matching artículo–SES con sus datos maestros, el modelo, el razonamiento, el límite de tokens y los tiempos de espera. Los bloques `observadoEnDocumento` y `conocidoPorSes` de la entrada son idénticos a los de la solicitud real de INTEGRAL_4 (se verifica antes de preparar).
- **Entrada `LABORATORIO_IA_ENTRADA_2`:** la original más `confirmadoPorOperador.renglones` (`numeroLinea`, `articuloSesId`, `modoFacturacion`, `unidadesPorPackConfirmadas`). Nada de lo que INTEGRAL_4 devolvió forma parte de lo que recibe la IA; se comprueba que ninguna fórmula, condición, cálculo o explicación de su respuesta aparezca en la solicitud.
- **Contrato `LABORATORIO_IA_INTEGRAL_5`:** el de INTEGRAL_4 con tres diferencias, derivadas al cargar (no se copia ni se altera el anterior):
  1. `cantidadFisica` y `costoUnitarioFisico` reemplazan a `cantidadSes` y `precioCostoUnitarioSes` (también en los componentes derivables y en las magnitudes `CANTIDAD_FISICA` y `UNITARIO_FISICO`);
  2. un origen nuevo, `PRESENTACION_CONFIRMADA`, para operandos y datos de condición (no para los descuentos);
  3. `referencia.campoPresentacion` (`modoFacturacion` o `unidadesPorPackConfirmadas`) en toda referencia estructurada.
- **Prompt `LABORATORIO_IA_PROMPT_7`:** el de INTEGRAL_4 con cuatro frases reemplazadas por texto exacto (las que hablaban de cantidad y precio SES, y del «factor de conversión de unidades» como constante), más una sección propia. Si alguna frase base no se encuentra exactamente una vez, el módulo no carga; el prompt histórico no se modifica. El texto final no contiene `cantidadSes` ni `precioCostoUnitarioSes`.

### 32.2 Separación de responsabilidades

| La IA | SES |
|---|---|
| Descubre la cantidad física del producto y el costo por unidad física, con fórmulas reutilizables | Ejecuta y verifica las fórmulas |
| Devuelve la condición JavaScript que determina cuándo aplica cada fórmula | Evalúa las condiciones JavaScript |
| Interpreta las cantidades documentales, incluso las no convencionales, con el PDF, las columnas y la evidencia económica | Detecta ambigüedades y contradicciones (varias fórmulas aplicables a la vez, ninguna aplicable) |
| Considera descuentos, bonificaciones e impuestos según su significado económico | Convierte a magnitudes SES con PackVenta |
| Usa la presentación confirmada como variable (`PRESENTACION_CONFIRMADA`), nunca como constante | Concilia con la factura |

La IA no recibe fórmulas de INTEGRAL_4 ni ejemplos de una factura concreta, y el prompt no extrae packs de las descripciones: la presentación es un dato confirmado. El contrato la vuelve estructural: su esquema no tiene campos en unidades SES.

### 32.3 Conversión a magnitudes SES (la hace SES)

`cantidadSes = cantidadFisica / packVentaEfectivo` y `costoUnitarioSes = costoUnitarioFisico × packVentaEfectivo`, donde `packVentaEfectivo` es `unidadesPorPackVenta` del maestro y **un PackVenta null equivale a 1** (regla del sistema SES, no una hipótesis experimental). La regla es exclusiva de PackVenta: no se aplica a `unidadesPorPackCompra` ni a `unidadesPorPackConfirmadas`, y no modifica el maestro. Un PackVenta presente pero no positivo o no numérico no convierte (`PACK_VENTA_INVALIDO`); sin artículo de maestro no se convierte (`MAESTRO_NO_DISPONIBLE`).

### 32.4 Cómo se ejecuta y evalúa (sin cambiar los módulos de INTEGRAL_3 y 4)

- **Origen `PRESENTACION_CONFIRMADA`:** en una *copia* de la entrada de evaluación, el maestro de cada renglón recibe `modoFacturacion` y `unidadesPorPackConfirmadas` (sólo si la confirmación es del mismo artículo SES), y los operandos y datos de condición de ese origen se leen como un campo de ese maestro. El dato se vuelve a leer en el renglón evaluado, así que la fórmula se reutiliza en otros renglones con su propia presentación. Sin presentación llega `null` a la condición.
- **Condiciones y selección:** las mismas que INTEGRAL_4 (proceso aislado). Por destino y renglón: una fórmula aplicable (`APLICADA`), ninguna (`PENDIENTE`) o varias distintas a la vez (`CONTRADICCION`); SES informa y no elige.
- **Informe** (`evaluarIntegral5LaboratorioIa.mjs`): el de INTEGRAL_4 (conciliación documental, diferencias matemáticas, condiciones, selección) más la presentación confirmada (derivaciones y condiciones que la usan; diagnóstico de la presentación escrita como constante) y la conversión a magnitudes SES con su conciliación (`cantidadSes × costo SES` frente al neto informado, a un centavo). Informa hechos: **los criterios de éxito no están congelados** y deben fijarse antes de consultar.

### 32.5 Verificación local previa (`prepararIntegral5LaboratorioIa.mjs`)

Antes de escribir nada comprueba: la ejecución y el PDF son los de INTEGRAL_4; la evidencia de INTEGRAL_4 coincide con sus sumas de control; las 11 confirmaciones corresponden a los 11 renglones y artículos (documento, código impreso, artículo SES, estado, modalidad y unidades); OCR, matching y maestros idénticos a los de INTEGRAL_4; ninguna salida de INTEGRAL_4 en la solicitud; esquema sin campos en unidades SES. Si algo falla se detiene sin escribir. Salida fuera del repositorio, en un directorio nuevo (no sobrescribe).

- Huella de la solicitud: `2cf089f88a81bb6b0b09d25e418b9500dd64790f8977317d2d80748618d3bd82`; instrucciones `7419b471bc80afc023b1c0f3059d680cf768aa0270c267d46cc6e7730eccf1cd`; esquema `223cd69ed19ccd4d0c4e4ff532a0eaa3600be513330e15f4963df0e6bf3635b1`; entrada `bc009c1339a0792cd9817a171755a57d66cf3c8f39faac0124a9c3ba674f59b5`.
- Archivos: `~/.ses-compras/experimentos/integral-5-preparacion-3/`.

### 32.6 Componentes y pruebas

- `backend/scripts/experimentos`: `contratoIntegral5LaboratorioIa.js`, `conversionSesIntegral5.js`, `preparacionIntegral5.js`, `prepararIntegral5LaboratorioIa.mjs`, `evaluacionIntegral5LaboratorioIa.js`, `evaluarIntegral5LaboratorioIa.mjs` y `recursos-laboratorio-ia/prompt-integral-5-presentacion-confirmada.txt`.
- `backend/tests/laboratorioIaIntegral5.test.mjs` y `laboratorioIaIntegral5Evaluacion.test.mjs`: contrato, prompt, entrada, verificaciones, conversión (PackVenta null, 1 y mayores que 1) y evaluación con una factura **sintética** (fixtures técnicos: prueban las conexiones, no la capacidad de la IA ni éxito económico alguno).

### 32.7 Dependencias y pendientes

- Depende de módulos de INTEGRAL_3 (paso 2) e INTEGRAL_4 (`contratoIntegral4LaboratorioIa.js`, `condicionesJsLaboratorioIa.js`, `ejecutorCondicionesJs.mjs`, `evaluacionCondicionesDerivaciones.js`, `evaluacionIntegral4LaboratorioIa.js` y los cambios de `adaptadorCondicionesDerivaciones.js`), registrados en commits propios. En el historial local esos commits quedaron después del de esta preparación: a partir de ellos el árbol es autosuficiente (ver 33.5).
- El script de consulta y los criterios de éxito congelados están en la sección 33.
- Riesgos: la IA debe interpretar sin ayuda las cantidades documentales con notación no convencional; el prompt histórico se reescribe en cuatro frases, y sólo la respuesta real mostrará si queda alguna ambigüedad.

## 33. Laboratorio IA — INTEGRAL_5: criterios de éxito congelados y consulta (29/10/2026)

Cierre previo a la inferencia. **No se llamó a la API.** Los criterios se fijaron antes de consultar y no se ajustan a la vista del resultado.

### 33.1 Cuatro cosas que no se confunden

| Nivel | Qué significa | Qué no significa |
|---|---|---|
| N1 Fórmula matemáticamente correcta | El ejecutor de SES reproduce **exactamente** el valor que la IA declaró (no «por redondeo» ni «precisión intermedia») | Que el valor sea verdad documental: eso lo mide la conciliación (I8) |
| N2 Condición ejecutable | La condición JavaScript existe, es válida y se evalúa sin error | Que elija bien |
| N3 Condición que selecciona correctamente | En su renglón SES la elige a ella y sólo a ella | Que sirva en otra factura |
| N4 Regla potencialmente reutilizable | Cumple N1, N2 y N3, no escribe una presentación confirmada como constante y la IA no la declaró `SOLO_DOCUMENTO_ACTUAL` | Reutilización **demostrada**: es una hipótesis |

Una fórmula que funciona sobre la factura original **no demuestra reutilización futura**; haría falta evaluarla sobre una factura independiente del mismo formato. La evaluación informa siempre `reutilizacionDemostrada: false`.

### 33.2 Indicadores y objetivos (obligatorios I1 a I7)

| | Indicador | Objetivo | Comparable con INTEGRAL_4 |
|---|---|---|---|
| I1 | Exactitud matemática | 100 % de las derivaciones `VALOR_DOCUMENTAL` y `FORMULA` exactas (las `NO_DETERMINADA` se informan aparte) | Con reservas: cambian el universo y los componentes |
| I2 | Condiciones ejecutables | 100 %: ninguna sin condición (`null`), ninguna rechazada, ninguna con error | Directa |
| I3 | Selección correcta | 100 % `SELECCION_CORRECTA`, 0 incorrectas, 0 aplicaciones indebidas | Directa (se compara la proporción) |
| I4 | Contradicciones | 0 | Directa |
| I5 | Casos sin fórmula aplicable | 0 | Directa |
| I6 | Presentación confirmada como variable | Ninguna constante igual a una presentación confirmada de cualquier renglón del documento | No comparable: INTEGRAL_4 no recibía la presentación |
| I7 | Conversión a magnitudes SES | Todos los renglones convertidos y `cantidadSes × costoSes` reproduce el neto informado (a un centavo) | No comparable: responsabilidad nueva de SES. Con PackVenta efectivo 1 en todos los renglones, los valores físicos coinciden con los SES de INTEGRAL_4 |
| I8 | Conciliación económica y fiscal | Sin objetivo: se informa estado y conteos | Directa (mismo verificador) |

Se informan además, sin objetivo, las derivaciones que leen `PRESENTACION_CONFIRMADA` y los renglones PACK cuya cantidad física la lee (depende de cómo se exprese la cantidad impresa). **Veredicto:** `CUMPLE_TODOS_LOS_OBJETIVOS` sólo si I1 a I7 cumplen.

**Línea de base de INTEGRAL_4** (`evaluacion-integral-4-1.json`): matemática 110/110 exactas; condiciones 99 de 110 ejecutables (11 abstenciones, 0 rechazadas, 0 errores); selección 54 correctas de 110, 0 incorrectas, 10 contradicciones y 46 pendientes; conciliación `CON_DISCREPANCIAS` (74 ok, 14 redondeo, 13 discrepancias, 22 no verificables).

- Código: `criteriosIntegral5LaboratorioIa.js` (congelado y con huella: `2d59892818fecec71076e650324deac1b042ea1e7a9b4c0f036239edafd9e501`); cualquier cambio altera la huella y la prueba lo detecta. El evaluador los aplica y los agrega a su informe.
- Pruebas sintéticas de **variación de packs** (`laboratorioIaIntegral5Criterios.test.mjs`): las mismas fórmulas y condiciones, sin ninguna presentación fija, dan valores correctos con otras presentaciones, PackVenta variados y un renglón por unidad; una presentación escrita como constante se marca (I6) y, con otra presentación, da un valor equivocado; dos constantes distintas producen una contradicción. Son fixtures técnicos sobre una factura sintética: no demuestran capacidad de la IA ni éxito económico alguno.

### 33.3 Regla de PackVenta (regla del sistema)

`PackVenta = null` equivale funcionalmente a `PackVenta = 1` en SES. Es una regla del sistema, no una hipótesis experimental. `cantidadSes = cantidadFisica / packVentaEfectivo` y `costoUnitarioSes = costoUnitarioFisico × packVentaEfectivo`. La regla no se extiende a `unidadesPorPackCompra` ni a la presentación confirmada, y un PackVenta presente pero no positivo o no numérico sigue sin convertir. El informe lo indica como «PackVenta null tratado como 1 (regla de SES)».

### 33.4 Consulta (`consultarIntegral5LaboratorioIa.mjs`) — no ejecutar sin autorización expresa

Hace **una única** inferencia, con el modelo y la configuración de INTEGRAL_4 (guardados en la preparación) y `store: false`. El cliente no reintenta y el script no tiene bucles ni esperas. Por omisión no llama: repite las comprobaciones, lee de sólo lectura el PDF original y muestra la huella de la solicitud. Para llamar exige `--ejecutar` y `--confirmar-solicitud <huella>` con la huella revisada (`2cf089f88a81bb6b0b09d25e418b9500dd64790f8977317d2d80748618d3bd82`).

Antes de llamar verifica: las sumas de control de la preparación; que la ejecución original y las confirmaciones del operador no cambiaron desde que se preparó; que el PDF almacenado tenga la huella del que recibió la ejecución original; las 8 comprobaciones de la preparación (11 presentaciones contra el documento y el matching, OCR y maestros iguales a los de INTEGRAL_4, integridad de INTEGRAL_4, ninguna salida suya en la solicitud, esquema sin campos SES); y que entrada, instrucciones, esquema, PDF y solicitud tengan las huellas preparadas. Reserva la respuesta con escritura exclusiva (fuera del repositorio, sin sobrescribir) y la conserva íntegra, con `usage`, texto y JSON, para evaluarla después sin repetir la llamada.

```
node scripts/experimentos/consultarIntegral5LaboratorioIa.mjs --preparacion <integral-5-preparacion-3> --ejecucion <ejecucion.json> --solicitud-integral4 <solicitud-integral-4-1.json> --respuesta-integral4 <respuesta-integral-4-1.json> --matching <matching-presentaciones.json> [--ejecutar --confirmar-solicitud <huella> --salida-respuesta <respuesta-integral-5-1.json>]
node scripts/experimentos/evaluarIntegral5LaboratorioIa.mjs --solicitud <solicitud-integral-5-1.json> --respuesta <respuesta-integral-5-1.json> --salida-json <evaluacion.json> --salida-informe <evaluacion.md>
```

### 33.5 Estado y pendientes

- Las dependencias de INTEGRAL_3 (paso 2) e INTEGRAL_4 quedaron registradas en commits propios; INTEGRAL_4 aún no tiene su sección documental.
- Este apartado conserva el estado previo a la inferencia. La consulta fue autorizada y ejecutada después; su resultado congelado se registra en §34. Los criterios y sus huellas no se modificaron retrospectivamente.

## 34. Laboratorio IA — INTEGRAL_5: ejecución real y resultado congelado (29/10/2026)

Se realizó la única consulta preparada en §33 sobre Lincoln Refrescos A 0004-00254179. La evidencia se conserva fuera del repositorio en `~/.ses-compras/experimentos/integral-5-ejecucion-1/`.

- Respuesta: `resp_0593ab9993503da0016ae2c940710887d188d6a3189be2b5a5`.
- SHA-256 del archivo de respuesta: `9ea0d2922d042aee3e9b0408c164ad933017897c34f9c2fd0db86f6e69164a74`.
- Fórmulas: 110/110 exactas (100 desde fuentes y 10 con supuestos); 0 diferencias y 0 no reproducibles.
- Condiciones: 110 declaradas, 99 ejecutables, 11 abstenciones de `ivaAlicuota`, 0 rechazadas y 0 errores.
- Selección: 88 correctas, 0 incorrectas, 0 aplicaciones indebidas, 0 contradicciones y 22 pendientes (`ivaAlicuota` y su `ivaImporte` dependiente en cada renglón).
- Conversión: los 11 renglones se convirtieron a magnitudes SES y `cantidadSes × costoSes` concilió con el neto informado en los 11.
- Veredicto histórico congelado: `NO_CUMPLE_TODOS_LOS_OBJETIVOS` (I2, I3, I5 e I6). I6 también marcó la constante `d = 6` usada como escala de redondeo porque coincide numéricamente con una presentación de 6; se conserva el resultado histórico sin recalificarlo.

La alícuota individual de IVA es un dato del maestro SES y la IA se abstuvo de proponer una condición documental para reutilizarla. La ejecución demuestra fórmula, condición y selección sobre la factura de origen; no demuestra reutilización sobre otra factura real.

## 35. Laboratorio IA — repositorio y reutilización experimental de reglas de INTEGRAL_5 (29/10/2026)

Implementación mínima, aislada de Review V2, PostgreSQL, HFSQL y matching productivo. No llamó a la IA ni modificó la respuesta, los criterios o la evaluación histórica.

### 35.1 Catálogo y ciclo experimental

El cierre de dependencias necesario para obtener cantidad física y costo unitario físico contiene 44 instancias históricas: `cantidadDocumental`, `cantidadFisica`, `netoLinea` y `costoUnitarioFisico`. Agrupadas por fórmula, operandos, condición JavaScript y referencias ejecutables equivalentes, forman **8 candidatas**:

| Magnitud | Alternativas |
|---|---:|
| `cantidadDocumental` | 2 |
| `cantidadFisica` | 2 |
| `netoLinea` | 3 |
| `costoUnitarioFisico` | 1 |

No se conservaron como reglas la alícuota maestra de IVA, IVA derivado, impuesto interno, pie ni las lecturas auxiliares que no forman parte del cierre. La evaluación fiscal histórica sigue vinculada como control de procedencia.

Cada regla conserva identificador, experimento y factura de origen, proveedor y huella del formato, fórmula y condición JavaScript originales, operandos, datos de condición, dependencias, instancias históricas, versión, huella y estados separados. El archivo local se creó con escritura exclusiva en `~/.ses-compras/experimentos/integral-5-reutilizacion-1/repositorio-reglas-integral-5.json`; huella del catálogo: `89c64978f126bd6920a6f7b0d2891e322d768e292e06d04056a49261097a6e0b`. Sus ocho reglas están `CANDIDATAS_VERIFICADAS_NO_CONFIRMADAS`: ninguna figura confirmada o habilitada para producción.

El ciclo probado es:

```text
propuesta IA conservada
    → verificación histórica SES
    → confirmación separada
    → habilitación experimental
    → evaluación de condiciones
    → APLICADO / PENDIENTE / CONTRADICCION
```

La única confirmación usada en las pruebas es `FIXTURE_SINTETICO`, lleva la huella del repositorio y de cada regla y declara expresamente que no representa una confirmación humana. Sin esa confirmación, ninguna candidata se evalúa. Otro proveedor, tipo/letra o estructura de columnas queda pendiente antes de evaluar reglas.

### 35.2 Selección y ejecución

`reutilizacionReglasIntegral5.js` reconstruye un catálogo reducido con las derivaciones originales, usa `prepararCondicionesJs` para evaluar las expresiones en el proceso aislado existente y delega en `evaluarAmbito` y `crearEjecutorDerivaciones` la selección, resolución de dependencias y aritmética. No reescribe fórmulas ni condiciones:

- una alternativa estructural verdadera: se aplica;
- ninguna verdadera o un dato/dependencia ausente: queda pendiente;
- varias alternativas estructuralmente distintas verdaderas: contradicción, sin selección automática;
- después del costo físico, `convertirASes` aplica únicamente la regla SES de PackVenta efectivo (`null = 1`).

El resultado registra reglas seleccionadas y descartadas, pendientes, contradicciones, datos no disponibles, valores económicos y conversión SES.

### 35.3 Resultados sintéticos

| Caso | Resultado |
|---|---|
| PACK 6, `2.000`, bonificación | 12 físicas; neto 108; costo físico 9; PackVenta `null` → 12 SES a costo 9 |
| PACK 12, `3.000`, sin bonificación | 36 físicas; neto 360; costo físico 10; PackVenta 6 → 6 SES a costo 60 |
| PACK 24, `0.018` | 18 físicas; neto 180; costo físico 10; PackVenta 3 → 6 SES a costo 30 |
| PACK 12, `0.006` | 6 físicas; neto 60; costo físico 10; PackVenta 12 → 0,5 SES a costo 120 |
| PACK 24, `1.006` | cantidad y costo pendientes; ninguna fórmula de cantidad aplicable |
| PACK 6, `1.500` | cantidad y costo pendientes; ninguna fórmula de cantidad aplicable |
| Modo UNIDAD | no aplica las reglas de cantidad exclusivas de PACK |
| Presentación sin confirmar | cantidad y costo pendientes; no inventa modalidad ni unidades por pack |
| Dos alternativas distintas verdaderas | contradicción; no selecciona ni calcula cantidad |
| Precio documental ausente | conserva la cantidad verificable; neto y costo quedan pendientes |

Pruebas: `backend/tests/laboratorioIaReutilizacionIntegral5.test.mjs` (15/15) y suite completa del laboratorio (264/264). El preparador local verifica `SHA256SUMS`, exige una salida fuera de Git y usa creación exclusiva; una segunda ejecución falla con `EEXIST` y no sobrescribe la evidencia.

### 35.4 Alcance demostrado y límites

| Estado | Demostrado |
|---|---|
| Técnicamente ejecutable | Sí, 8/8 candidatas |
| Verificada sobre la factura original | Sí, 8/8 candidatas (todas sus instancias cumplen N1, N2 y N3) |
| Confirmada en fixture sintético | Sí, sólo para probar el ciclo |
| Reutilizada sobre nuevas entradas sintéticas | Sí, en los casos de la tabla |
| Confirmada por un operador real | No |
| Validada sobre otra factura real | No |

Por lo tanto, el laboratorio prueba que las reglas reales pueden conservarse, seleccionarse y ejecutarse sin reinferencia bajo variaciones sintéticas del mismo origen y formato. No prueba todavía que las ocho candidatas sean aprendizaje válido para una factura real posterior, ni implementa persistencia productiva, identificación de variantes de formato o integración con Review V2.

## 36. Laboratorio 2 — circuito Luna mínimo → matching/PackCompra → Terra Low (12/11/2026)

Esta sección continúa cronológicamente a las anteriores y no modifica el historial del Laboratorio 1.

### 36.1 Circuito evaluado

PDF/JPG → OCR mínimo con Luna → matching SES y PackCompra → interpretación económica con Terra Low → revisión económica.

- **OCR mínimo Luna:** extrae del documento sólo lo observado, sin interpretación económica (contrato `contratoOcrMinimoLuna.js`, script `ocrMinimoLuna.mjs`).
- **Matching y PackCompra previos a la interpretación:** la asociación de artículos SES y el Pack Compra operativo por renglón se resuelven antes de consultar a la IA, de modo que la interpretación económica los recibe como contexto (`laboratorio2Service.js`).
- **Interpretación económica con Terra Low:** una única consulta con el prompt del Laboratorio 2 (`LABORATORIO_2_PROMPT_2`; `LABORATORIO_2_PROMPT_3` agregó el contrato del impuesto interno de combustibles, y el prompt activo hoy es `LABORATORIO_2_PROMPT_6`, ver CHANGELOG y la sección 38). Su respuesta se conserva íntegra y SES no la verifica en esa consulta: la verificación corresponde a la revisión económica posterior.

### 36.2 Resultados A/B

Se compararon Lincoln, Baidist y Trafigura mediante `abTerraLunaLincoln.mjs`, `abTerraLunaBaidist.mjs` y `abTerraLunaTrafigura.mjs`. Las tres comparaciones terminaron con veredicto `DIFIERE` y equivalencia económica declarada `NO`, con estructura válida y cobertura completa de renglones. Fueron satisfactorias para continuar investigando el circuito, pero no demostraron equivalencia económica independiente ni aptitud productiva.

| Documento | Líneas | Campos iguales | Campos diferentes | Campos no evaluables |
|---|---|---|---|---|
| Lincoln | 11/11 | 55 | 11 | 33 |
| Baidist | 6/6 | 20 | 16 | 18 |
| Trafigura | 4/4 | 23 | 1 | 12 |

Observaciones tomadas de los artefactos existentes de cada comparación (`comparacion.txt`; no se repitieron experimentos):

- **Lincoln:** en las 11 líneas coinciden artículo SES, cantidad física, neto, costo unitario físico e impuesto interno; la única diferencia, en las 11, está en `importesDocumentales`.
- **Baidist:** en la línea 1 el resultado B devolvió `null` en cantidad física y costo unitario físico; en las líneas 2, 3, 5 y 6 el neto y el costo unitario difieren por centésimas (por ejemplo, neto 10408.76 frente a 10408.70); la línea 4 difiere sólo en `importesDocumentales`.
- **Trafigura:** la única diferencia está en `importesDocumentales` de la línea 1; el resto de los campos evaluables coincide.

### 36.3 Observaciones y limitaciones de las comparaciones

- La evidencia es de un documento por proveedor: no constituye una validación estadística ni garantiza la generalización a otros proveedores o formatos.
- Los campos `cantidadDocumental`, `otrosImpuestos` y `conciliacionDocumental` resultaron no evaluables, y no hubo verificación matemática independiente contra el documento; por eso no se declaró equivalencia económica.
- Antecedente verificable en Trafigura/Puma A 01111-00197635: con `LABORATORIO_2_PROMPT_2` la IA devolvió `impuestoInterno: null` aunque el documento mostraba ICL/ITC e IDC, y la auditoría lo calificó PARCIAL; `LABORATORIO_2_PROMPT_3` se creó para ese caso (ver CHANGELOG). Este documento no registra una nueva comparación con ese prompt.
- Las comparaciones se hicieron con scripts y pruebas de laboratorio, no desde el flujo operativo de la aplicación.

### 36.4 Decisión y estado

- **Decisión:** continuar investigando este circuito. La reutilización de fórmulas del Laboratorio 1 no forma parte de este camino.
- **Sin integración operativa completa:** existe una pantalla experimental de Laboratorio 2, pero el recorrido completo con Luna mínimo todavía no está integrado al flujo operativo, y la pantalla actual utiliza evidencia OCR V2. Review V2/V3 sigue siendo el flujo operativo.
- **Próxima etapa prevista:** integrar y probar desde la interfaz el recorrido Luna mínimo → matching SES/PackCompra → Terra Low → revisión económica. No está realizada.

## 37. Laboratorio 2 — E2E experimental con Giuseppe de la Toscana S.A. A 0026-00073210 (15/11/2026)

### 37.1 Alcance real

Se completó y verificó, mediante una auditoría independiente, un recorrido experimental de punta a punta sobre una factura real capturada desde un teléfono móvil: captura móvil → OCR V2 → matching de artículos SES → PackCompra confirmado por el operador → Terra Low (`LABORATORIO_2_RESPUESTA_COMPACTA_1`, ejecución completada y guardada) → Review de Laboratorio 2 → precarga de NuevoComprobante. Documento `af944676-4df9-4ef4-b614-a32d4e631213`, proveedor SES 2689 (HFSQL 337), CUIT 30710998252, 11 renglones de artículo y un renglón 12 de Percepción IVA.

**No se registró ningún comprobante.** El recorrido termina en la precarga de NuevoComprobante; no hubo escrituras en PostgreSQL productivo ni en HFSQL, no se alteró el documento y no se persistieron asociaciones proveedor–artículo. Review V2/V3 sigue siendo el flujo operativo.

### 37.2 Qué se corrigió o integró para cerrar el recorrido

- **Proveedor por CUIT:** si el documento no tiene proveedor asociado, el contexto del laboratorio lo identifica con el resolver existente de CUIT exacto (una única coincidencia activa); sin coincidencia única queda sin proveedor y lo resuelve el operador. No persiste la asociación.
- **Matching:** Laboratorio 2 consume los candidatos del fuzzy existente de Review V2 (`GET /documentos-compras/:id/lineas/:numeroLinea/candidatos`) y los presenta antes del buscador manual. Ningún candidato se elige ni confirma solo; el algoritmo, sus pesos y umbrales no cambiaron. Ese endpoint exige un documento `PENDIENTE`.
- **Buscador de artículos (multiempresa):** el servidor traduce el ID local del proveedor al ID HFSQL en las cuatro modalidades (descripción, código de proveedor, código de barras y código SES); proveedor 0 se envía literalmente a WinDev para la búsqueda general, y un proveedor inexistente, sin ID HFSQL o inválido se rechaza sin consultar a WinDev. La búsqueda por descripción ya no selecciona sola un resultado único (siempre exige elección explícita); código SES, de barras y de proveedor conservan la selección automática. El componente es compartido, de modo que el cambio alcanza a todos sus consumidores.
- **Puente a Review:** el adaptador distingue artículos, conceptos comerciales materializables y conceptos fiscales del pie. La Percepción IVA no se convierte en ítem ni recibe cantidades, costos o netos; conserva su descripción, su identidad (la del concepto del pie) y su importe documental exacto. La vista de Review relaciona renglones e ítems por el número de renglón, no por posición.

### 37.3 Resultado verificado sobre la ejecución guardada

- 12 renglones documentales en Review, 11 ítems materializados con sus artículos SES, cantidades y costos interpretados.
- Percepción IVA de **$3.101,24** como tributo pendiente que el operador debe identificar (tributo y rol SES); ya no se reconstruye como residual de $3.101,23.
- Total documental **$128.184,41**. El total impreso es $0,01 menor que la suma de neto, IVA y percepción impresos: esa diferencia queda visible como advertencia y **no se distribuye ni se corrige automáticamente**. No bloquea la continuación.
- Casos ambiguos o inconsistentes (concepto fiscal sin importe, con importes contradictorios o sin correspondencia en el pie; renglón sin artículo con valores de artículo) se rechazan con un error explícito.
- Sin regresiones en los casos anteriores (Lincoln, Baidist, Trafigura, Nanni).

### 37.4 Evidencia OCR V2 y evolución futura de Luna

Este E2E se apoya en la **evidencia OCR V2** ya persistida del documento. No incorpora ninguna evolución futura de Luna ni la integración del recorrido «Luna mínimo» al flujo operativo; ambas siguen pendientes y deben tratarse como etapas separadas.

### 37.5 Limitaciones

- Es la evidencia de **un documento** de un proveedor: no es una validación estadística ni garantiza la generalización.
- La interpretación económica no tuvo verificación matemática independiente. La propia ejecución advierte diferencias entre los netos calculados con precios unitarios visibles (103374.77) y el subtotal impreso (103374.53), con totales por renglón cortados en la imagen.
- La escritura efectiva de PackCompra en HFSQL sigue sin verificarse; esta prueba no la ejerció.
- Que WinDev acepte proveedor 0 en las búsquedas por código de barras y por código SES fue confirmado por el responsable; las pruebas automáticas usan un WinDev simulado.
- El endpoint fuzzy no está disponible para documentos que ya no estén `PENDIENTE`; en ese caso queda la búsqueda manual.
- Queda pendiente decidir si la diferencia de $0,01 debe exigir una confirmación expresa del operador.
- Validación local: frontend 1122/1122. Backend 2144 pruebas con 31 fallos ajenos a este recorrido (27 de PackCompra, 3 de infraestructura PostgreSQL y el blindaje de nombres de proveedor, que señala archivos de Laboratorio 2 anteriores a esta tarea).

## 38. Laboratorio 2 — modo documental, PROMPT_5, PROMPT_6 y E2E Mayorista López (15–16/11/2026)

Esta sección continúa a la 37 y no modifica el historial del Laboratorio 1.

### 38.1 Problema

En una primera consulta con Mayorista López A 0006-00002169 (18 renglones) la entrada declaraba la presentación documental como desconocida (`null`) y Terra Low devolvió `cantidadFisica` y `costoUnitarioFisico` en null: sin evidencia independiente para distinguir unidades de packs, el prompt le pedía no elegir. Ni siquiera confirmar Unidades (1) como Pack Compra lo resolvía, porque el Pack Compra del artículo es la presentación de compra SES y no declara cómo expresa la factura la cantidad impresa.

### 38.2 Modo documental confirmado por el operador

- **Pregunta y opciones.** «¿Cómo expresa esta factura las cantidades de los artículos?»: UNIDADES, PACKS o MIXTO (UNIDAD o PACK por renglón). Sin valor predeterminado; el operador puede cambiar la selección antes de consultar.
- **Contrato a la IA.** La selección se resuelve por renglón a `modoFacturacion` (UNIDAD | PACK) y `unidadesPorPackConfirmadas` (las unidades del Pack Compra confirmado con PACK; `null` con UNIDAD, que significa «no corresponde»). `packCompraConfirmadoRevision` mantiene su significado. `confirmadoPorOperador.modoFacturacionGeneral` deja la trazabilidad de la selección general. Se conservan los nombres y la etiqueta `LABORATORIO_IA_ENTRADA_2`.
- **Persistencia.** `modo-documental-laboratorio-2.json` (`LABORATORIO_2_MODO_DOCUMENTAL_1`) en la carpeta de Laboratorio 2 de la factura; independiente del archivo de presentaciones del Laboratorio 1. Atado al SHA-256 del PDF: con otro PDF la decisión no vale y vuelve a quedar pendiente. La escritura es atómica.
- **Invalidación y bloqueo.** Cada `preparar` y cada `consultar` reconstruyen la entrada desde lo guardado. Sin modo confirmado (o con MIXTO incompleto) la entrada no se prepara y la consulta no se ejecuta (422 `LABO2_ENTRADA_NO_PREPARADA`, sin llamada a la IA). En la pantalla, «Consultar IA» y el control de modo quedan deshabilitados mientras se guarda o se reconstruye la entrada y sólo se habilitan cuando se muestra la entrada de la última confirmación. Las ejecuciones anteriores no se modifican.
- **Fuera de alcance.** No se modificaron OCR, matching, PackCompra, NuevoComprobante ni el Laboratorio 1.

### 38.3 Prompts

- **`LABORATORIO_2_PROMPT_5`** (huella `04192674…955f`). PROMPT_2 + la sección de combustibles de PROMPT_3, con cinco reemplazos de frases que contradecían el modo confirmado (la «presentación confirmada» que «por sí sola no establece la magnitud», la validación independiente de la cantidad, la comparación de interpretaciones alternativas, la coherencia con la «presentación confirmada» y el null por evidencia no inequívoca), más una sección final: `modoFacturacion` declara la magnitud de la cantidad impresa; UNIDAD → cantidad física = cantidad impresa; PACK → cantidad impresa × `unidadesPorPackConfirmadas`; la magnitud confirmada no se duda ni se devuelve null por esa duda; `costoUnitarioFisico` = neto / `cantidadFisica`; las discrepancias reales con los importes se informan sin forzar valores; con `modoFacturacion` null rigen las reglas anteriores. Cada reemplazo se verifica al cargar el módulo.
- **`LABORATORIO_2_PROMPT_6`** (huella `eaac26e7…c480`, activo). PROMPT_5 intacto salvo dos frases de impuesto interno, más la sección «Interpretación de impuestos internos»: (1) identificado y cuantificado → importe total del renglón; (2) sin indicios de que estén incluidos como concepto identificable → `0`, que representa ausencia identificada documentalmente y no una afirmación de exención; (3) indicios sin importe determinable → `null` con explicación; (4) contradicciones → `null` e informe de la discrepancia con ambos valores. El 0 vale sólo para `impuestoInterno` sin indicios; el resto de los datos desconocidos sigue en null. Sin reglas de proveedor.
- **Versionado.** PROMPT_2, PROMPT_3 y PROMPT_5 conservan texto y huella (cada ejecución guarda la versión y la huella con que se hizo). El número 4 queda reservado para la línea experimental de Economía V2, que no está integrada. El backend no convierte null en 0.
- **Hidratación.** El puente hacia Review y NuevoComprobante acepta ejecuciones con PROMPT_3, PROMPT_5 y PROMPT_6 (no PROMPT_2); el adaptador a NuevoComprobante trata `0` y `null` de impuesto interno de igual modo (unitario 0) y no se modificó.

### 38.4 Resultado con Mayorista López y estado

- **Factura A 0006-00002169 (documento `ec34a269-e398-402d-a46b-63c823795abd`), 18 renglones, modo UNIDADES, PROMPT_5.** Resultado informado por el responsable del proyecto: 18 artículos interpretados, cantidades y costos correctos, conciliación fiscal con diferencia cero y llegada a NuevoComprobante sin registrar el comprobante. Es la evidencia de una sola factura; no hay una auditoría independiente documentada de ese resultado y sigue sin haber escritura en HFSQL ni registro de comprobantes.
- **Impuestos internos.** En esa corrida Terra Low devolvió `impuestoInterno: null` en los 18 renglones aunque la factura no presenta ese tributo. PROMPT_6 se creó para eso.
- **Estado de PROMPT_6.** **`LABORATORIO_2_PROMPT_6` fue validado con una consulta real a Terra Low (Rojo Jorge A. Distribuciones, Factura A 0002-00086372, 16/11/2026): devolvió `0`, y no `null`, en los 18 renglones, porque el documento no presenta impuestos internos.** Es evidencia de una sola factura sin ese tributo: los demás escenarios del prompt (impuesto identificado y cuantificado, indicios sin importe, contradicciones) todavía no tienen una consulta real propia.
- **Riesgo conocido.** El adaptador a NuevoComprobante sigue exigiendo ICL/ITC e IDC en `importesDocumentales` para los combustibles; un combustible sin esos conceptos seguiría fallando ahí aunque `impuestoInterno` sea `0`.
- Validación local (16/11/2026): frontend 1128/1128; build correcto; backend 2165 pruebas, 2110 aprobadas y 32 fallos ajenos a este cambio (27 de PackCompra, 3 de infraestructura PostgreSQL, el blindaje de nombres de proveedor y `laboratorio2EconomicaV2.test.mjs`, de otra línea experimental, que todavía asume `LABORATORIO_2_PROMPT_3` como prompt activo).

## 39. Laboratorio 2 — E2E con Rojo Jorge A. Distribuciones y validación de PROMPT_6 (16/11/2026)

Esta sección continúa a la 38. Resultado informado por el responsable del proyecto; sin cambios de código, prompts ni contratos.

### 39.1 Evidencia

- **Documento:** Rojo Jorge A. Distribuciones, Factura A 0002-00086372, 18 renglones. Modo documental confirmado: UNIDADES. El matching de artículos SES se hizo antes de la interpretación económica.
- **Primera ejecución:** `gpt-6.1-terra`, razonamiento `low`, PROMPT_6. Cobertura 18/18, 32,5 s, costo estimado USD 0,0262. Impuestos Internos `0` en los 18 renglones. La IA señaló dos diferencias entre las descripciones documentales y los artículos SES.
- **Revisión del operador:** renglón 7 (Speed Energy): diferencia de 473 cc frente a 500 cc, revisada y aceptada. Renglón 12 (Baggio Durazno): matching incorrecto con el artículo SES 12928 (1,5 L); se corrigió al 7818 (Baggio Durazno 1 L) y se confirmó PackCompra operativo Unidades (1). Se decidió repetir la consulta sin desarrollar mecanismos especiales de reutilización.
- **Segunda ejecución:** `gpt-6.1-terra` `low`, PROMPT_6. Cobertura 18/18, 31,4 s, 13.622 tokens de entrada, 2.417 de salida y 196 de razonamiento; costo estimado USD 0,0257. Incorporó correctamente el artículo 7818, mantuvo Impuestos Internos `0` en los 18 renglones y desapareció la advertencia del Baggio Durazno.
- **Resultado en NuevoComprobante:** neto gravado $255.057,15; IVA 21 % $53.562,00; Impuestos Internos $0,00; total calculado $308.619,15; total documental $308.619,15; diferencia $0,00. **No se registró el comprobante.**

### 39.2 Conclusiones

1. PROMPT_6 fue validado con una consulta real en un documento sin impuestos internos (ausencia documental).
2. La IA devolvió correctamente `0`, y no `null`, para los 18 renglones.
3. El circuito OCR → matching → Laboratorio 2 → NuevoComprobante llegó a una conciliación fiscal exacta.
4. La IA identificó una discrepancia real de matching que el operador corrigió.
5. Repetir una consulta de aproximadamente USD 0,026 fue una decisión práctica frente a introducir complejidad de reutilización.
6. La conciliación fiscal exacta no constituye por sí sola una auditoría independiente de cada costo o artículo: es la evidencia de una sola factura y no se verificó cada renglón por separado.

### 39.3 Alcance y límites

- Es la evidencia de una sola factura. Sólo se ejercitó el escenario «sin indicios → 0» de PROMPT_6; los de impuesto identificado y cuantificado, indicios sin importe determinable y contradicciones no tienen aún una consulta real propia.
- El riesgo conocido de combustibles (el adaptador a NuevoComprobante exige ICL/ITC e IDC en `importesDocumentales`) sigue vigente.

### 39.4 Próximo trabajo de investigación: optimización del OCR

Evaluar sustituir GPT-5.6 Sol por un modelo más económico; auditar el prompt OCR actual y los campos que SES realmente consume; reducir tokens y eliminar interpretaciones económicas redundantes con Terra Low; revisar la necesidad de las consultas actuales de OCR e identificación de CUIT; conservar la evidencia documental necesaria para matching, Review y Laboratorio 2; y comparar precisión, costos y resultados antes de cambiar el OCR operativo. Referencia observada el 16/11/2026: una solicitud a GPT-5.6 Sol de 17.707 tokens totales con un gasto aproximado de USD 0,25; ese gasto no se atribuye al OCR de Rojo sin corroborarlo con el registro de ejecución. No está implementado ni decidido.

## 40. OCR liviano Terra Low y simplificación de Laboratorio 2 (16/11/2026)

Esta sección continúa a la 39. El OCR liviano se activó de forma controlada como motor seleccionable y, tras el E2E, pasó a ser el **motor predeterminado** (sin `SES_OCR_MOTOR`); GPT-5.6 Sol sigue disponible con `SES_OCR_MOTOR=ACTUAL`. Resultado de la prueba informado por el responsable del proyecto.

### 40.1 Arquitectura de extracción documental liviana

- **Selección.** `SES_OCR_MOTOR` = `LIVIANO_TERRA` (predeterminado, también sin la variable o vacía) o `ACTUAL` (GPT-5.6 Sol, sin cambios); un solo motor por documento, sin respaldo automático y con error `OCR_MOTOR_INVALIDO` ante un valor desconocido. `SES_OCR_LIVIANO_MAX_REINTENTOS` (0, 1 o 2; predeterminado 2) sólo afecta al motor liviano. Selector: `extractorDocumentoComprasSegunMotor.js`.
- **Contrato OCR_LIVIANO_2.** Una inferencia multimodal con `gpt-6.1-terra` (razonamiento `low`, `store: false`) y un esquema propio con `proveedor`, `comprobante`, `columnas`, `renglones` (una celda por columna), `pie.conceptos` (con `clase`: SUBTOTAL, NO_GRAVADO, EXENTO, IVA, IMPUESTO_INTERNO, PERCEPCION, OTRO_TRIBUTO, TOTAL, INFORMATIVO, OTRO) y `advertencias`. Prompt y esquema están congelados con huellas SHA-256 verificadas. Es una extracción puramente documental: transcribe, no interpreta la economía. Extractor: `extractorDocumentoComprasLiviano.js`; contrato en `domain/ocrLiviano/contratoOcrLiviano.js`. Rechaza no-PDF (`OCR_DOCUMENTO_NO_PDF`), documentos de más de 30 MB y respuestas que rompen el orden consecutivo de columnas, renglones o conceptos.
- **Adaptación a `compras_documento_v2`.** `domain/ocrLiviano/adaptadorDocumentoComprasV2.js` (función pura) produce el documento que ya consumen matching, Review, Laboratorio 2 y NuevoComprobante. Las semánticas económicas quedan vacías (`estructuraColumnasEconomicas`, `valoresEconomicosObservados` y los importes por renglón en `null`). Un total fiscal (neto, IVA, total, no gravado, exento) se asigna sólo si hay **un único** concepto de esa clase; con varios (por ejemplo dos subtotales) queda `null` con una advertencia. No se suma ni se calcula ningún importe y ningún `null` se convierte en cero. Un código nunca lleva valor decimal y un decimal incoherente con lo impreso se descarta con advertencia. El CUIT conserva el literal (`cuitObservado`); con dígito verificador inválido rige la advertencia existente y no se asigna proveedor.
- **Interpretación económica independiente.** Queda íntegramente en Laboratorio 2 y en Review: el OCR liviano no aporta semántica económica ni del pie.
- **Observabilidad.** Por cada extracción: modelo, razonamiento, duración, tokens (entrada, salida, razonamiento, caché, total) y costo **estimado** con la tarifa configurada (no el facturado). Se informa en `ocrMetricas` de la respuesta de `/extraer` y en el log `ocr_documento`; no se persiste. Referencia de las pruebas aisladas sobre facturas reales: USD 0,02–0,03 por documento (Rojo 0,0258; Lincoln 0,0197).

### 40.2 Laboratorio 2: presentaciones derivadas del Pack Compra operativo

Se eliminó la selección global Unidades / Packs / Mixto y las elecciones por renglón. La única fuente es el Pack Compra operativo confirmado por el operador en la sección C. El servidor envía cada renglón confirmado como `modoFacturacion: PACK` con `unidadesPorPackConfirmadas` igual al pack real (1, 6, 18…), **también con pack 1**; la sección C sigue mostrando Unidades (1) para los artículos unitarios. `confirmadoPorOperador.modoFacturacionGeneral` queda como resumen derivado. Sin matching o Pack Compra confirmado, la entrada no se prepara y «Consultar IA» permanece deshabilitado. Prompt, esquema, interpretación económica, OCR y NuevoComprobante no cambian. La ruta `PUT …/modo-documental`, su almacén y los helpers asociados quedan sin uso (no se retiraron).

### 40.3 Prueba E2E con Rojo Jorge A. Distribuciones, Factura A 0002-00087250

- **Circuito:** OCR_LIVIANO_2 (Terra Low) → matching SES → PackCompra → Laboratorio 2 (Terra Low) → Review → NuevoComprobante.
- **Resultado informado:** 9/9 artículos interpretados; neto $129.057,91; IVA documental $27.102,16, clasificado por el operador en Review; total $156.160,07; diferencia $0,00; Laboratorio 2 con un costo aproximado de USD 0,019 por ejecución. **El comprobante no se registró.**
- **Simplificación posterior:** la entrada de los nueve renglones con la derivación automática se comparó, sin llamar a la IA, con la ejecución exitosa guardada y coincide (modo, unidades por pack y presentación; ×18 en los renglones 1 a 3, ×6 en el 8 y ×1 en el resto). No se volvió a consultar a la IA con la entrada simplificada.

### 40.4 Limitaciones

- Una sola factura con el circuito completo del OCR liviano; sin auditoría independiente de cada renglón. La conciliación exacta de totales no prueba por sí sola la corrección de cada costo o artículo.
- La lectura de códigos de artículo en zonas deterioradas puede ser incorrecta sin advertencia (observado en pruebas aisladas con Rojo); el matching y la revisión del operador son la salvaguarda.
- El IVA documental de esta factura requirió clasificación manual del operador en Review (el OCR liviano no interpreta el pie).
- Las métricas del OCR no se persisten (sólo respuesta y log); el costo es estimado.
- La duración observada del OCR es de unos 30–50 s por documento.
- El OCR liviano es ahora el predeterminado por decisión del responsable del proyecto con la evidencia de pocas facturas; conviene seguir comparando precisión y costo, y GPT-5.6 Sol queda como motor alternativo explícito (`SES_OCR_MOTOR=ACTUAL`).

## 41. Laboratorio 2 — COMPACTA_2, pie fiscal estructurado, integración en Review y cierre E2E (17–18/11/2026)

Esta sección continúa a la 40. Los resultados de las tres facturas son los informados por el responsable del proyecto; **ninguna se registró** (no hubo escrituras productivas en PostgreSQL ni en HFSQL). Sigue siendo un circuito experimental.

### 41.1 Contrato COMPACTA_2 y prompt

- **`LABORATORIO_2_RESPUESTA_COMPACTA_2`** (esquema `laboratorio_2_respuesta_compacta_2`, huella `a7d66e73…`): COMPACTA_1 intacta renglón por renglón más un **pie fiscal estructurado**. Por cada concepto del pie la IA informa clase, alícuota, importe, origen del importe (`OBSERVADO`, `INFERIDO`, `INCIERTO`), tratamiento (`REGISTRAR`, `NO_REGISTRAR`, `INDETERMINADO`), relación con los impuestos que ya llevan los renglones y la evidencia en que se apoya. Una porción ilegible (por ejemplo, un importe tapado por un sello) se informa como concepto con importe `null` y origen `INCIERTO`, o como `INFERIDO` con la evidencia citada.
- **`LABORATORIO_2_PROMPT_7_VOCABULARIO`** (huella `3ea01053…`): parte de `PROMPT_7_LIBRE` y reemplaza únicamente la sección de modalidad sugerida por un vocabulario sin ambigüedad (unidad física individual, presentación comercial, unidad de venta, cantidad documental). El resto de los criterios económicos queda literalmente igual. No contiene reglas por proveedor, fórmulas ni conversiones obligatorias. `COMPACTA_1`, `PROMPT_6` y las ejecuciones históricas no se modificaron y siguen siendo reproducibles.
- **Principio:** la IA interpreta → SES verifica → el operador confirma. SES no deduce el significado fiscal de un importe ni completa o corrige valores de la IA.

### 41.2 Verificador del pie fiscal (`analizarPieFiscal`)

Verificación determinista y sólo informativa de la estructura, de la conciliación del pie y de posibles duplicaciones con los impuestos de los renglones. Se corrigieron dos decisiones, siempre con evidencia del propio documento y sin probar combinaciones hasta que la suma cierre:

- **Subtotal como base:** un `SUBTOTAL` se toma como base sólo si el pie no trae ninguna base clasificada y exactamente un subtotal reproduce la suma de los netos de los renglones (o esa suma más sus impuestos internos), con tolerancia de $0,05. Un subtotal parcial o dos candidatos no se usan.
- **Impuestos internos del pie «incluidos en los renglones»:** el contrato define `netoLinea` sin impuestos internos; la base del pie contra los renglones decide si se suman aparte (`ADICIONALES_AL_NETO`, se cuentan una vez), si la base ya los incorpora (`INCORPORADOS_AL_NETO`, no se cuentan otra vez) o si no se puede decidir (`INDETERMINADO`: criterio conservador anterior y el hallazgo se conserva). El resultado informa los criterios usados en el campo `criterios` de primer nivel (la forma de `conciliacion` no cambió).
- **Validación sobre ejecuciones reales guardadas (sin OpenAI):** Lincoln $189.206,09 y Rojo $156.160,07 concilian sin hallazgos; López $401.635,74 no concluye (hay componentes sin importe determinado) y sin hallazgos, como antes; los casos ambiguos conservan sus advertencias.

### 41.3 Integración en Review y confirmación atada a la ejecución

- **Review de Laboratorio 2** acepta ejecuciones COMPACTA_2 y muestra el pie estructurado con sus hallazgos (los de la verificación SES quedan visibles, sin resolverse solos). COMPACTA_1 sigue funcionando.
- **Confirmación ligada a la ejecución:** la confirmación del operador se guarda dentro del archivo de la ejecución (`confirmacionReview`, endpoint `PUT /documentos/:id/ejecuciones/:ejecucionId/confirmacion-review`). Si la ejecución ya no es la vigente, o cambió el matching, el Pack Compra o la evidencia desde que se consultó a la IA, se rechaza con 409 `LABO2_EJECUCION_DESACTUALIZADA` y hay que volver a consultar. La hidratación elige la ejecución COMPACTA_2 vigente (409 `LABO2_HIDRATACION_EJECUCION_NO_UTILIZABLE` si no hay una utilizable).
- **Hidratación hacia NuevoComprobante:** el adaptador arma el pie desde `pieFiscal` (origen `LABORATORIO_2_COMPACTA_2`): IVA identificado en `ivaFilas`, tributos a registrar en tributos adicionales, conceptos «incluidos en los renglones» sin duplicarse. Las decisiones del operador (clasificación de importes, tributo y rol) prevalecen sobre lo que propuso la IA.

### 41.4 Resultados E2E (informados por el responsable del proyecto)

| Factura | Resultado |
|---|---|
| **Mayorista López** | 18 renglones interpretados correctamente; cantidades físicas y PackCompra correctos; total documental $401.635,74; hidratación a NuevoComprobante con diferencia cero. |
| **Lincoln A 0004-00245643** | 6 renglones; cantidades fraccionarias y presentaciones correctamente resueltas; impuestos internos $10.987,67; percepción de IVA RG 5329 $4.311,74, **clasificada por el operador**; total documental $189.206,09; hidratación con diferencia cero tras la corrección de `analizarPieFiscal`. |
| **Rojo A 0002-00087250** | 9 renglones; IVA 21 % parcialmente oculto por un sello, identificado estructuradamente por Terra con COMPACTA_2; IVA $27.102,16; total documental $156.160,07; hidratación correcta en `ivaFilas`, sin tributo adicional ni duplicación; diferencia cero. |

Las tres llegaron a NuevoComprobante sin registrarse. Con COMPACTA_2 el IVA de Rojo ya no requiere la clasificación manual que exigía la ejecución COMPACTA_1 (sección 40).

### 41.5 Limitaciones conocidas

- Una sola factura por proveedor, sin auditoría independiente de cada renglón; la conciliación exacta de totales no prueba por sí sola la corrección de cada costo o artículo.
- Los importes fiscales ambiguos (por ejemplo la percepción de Lincoln) siguen requiriendo clasificación del operador; López no concilia automáticamente por tener componentes sin importe.
- Review no muestra todavía de dónde proviene cada importe fiscal que el operador debe clasificar (ver 41.6).
- **Dependencia de WinDev en la sección C:** al reabrir Laboratorio 2, las asociaciones guardadas (artículo SES y Pack Compra, persistidas en `presentaciones-matching.json`) se restauran volviendo a leer la ficha del artículo en la API de WinDev. Si esa lectura devuelve vacío, la pantalla muestra «Sin asociar» aunque la asociación siga guardada y vigente (diagnosticado el 17/11/2026 sobre Lincoln 245643: los datos estaban íntegros; la API respondía lista vacía para esos artículos). Mejora posible, no implementada: mostrar la asociación guardada con un aviso explícito de que no se pudo leer la ficha.
- No se repitieron interpretaciones económicas durante este cierre ni se modificaron prompts, contratos, datos o aprendizaje.

### 41.6 Mejora pendiente de Review (no implementada)

**Procedencia documental de los importes fiscales que requieren clasificación del operador.** Cuando Review le pide al operador clasificar un importe del pie (IVA, percepción, otro tributo), debería mostrar de dónde sale: la etiqueta y el orden de aparición en el comprobante, el origen informado por la IA (`OBSERVADO`, `INFERIDO`, `INCIERTO`), la evidencia citada y, si corresponde, la zona ilegible. Hoy esa información está en la ejecución pero no se presenta junto a la decisión. Queda registrada como mejora de Review, sin alcance ni fecha, y no forma parte de este cierre.

### 41.7 Validación local (18/11/2026)

- Frontend: 1163 pruebas, 1163 aprobadas.
- Backend: 2311 pruebas, 2256 aprobadas, 32 fallos y 23 omitidas. Los 32 fallos (27 de PackCompra y contingencia, 3 de aislamiento PostgreSQL, el blindaje de nombres de proveedor —que señala nombres en scripts experimentales y en archivos de Laboratorio 2 que este cierre no modificó— y `laboratorio2EconomicaV2.test.mjs`, que todavía asume `LABORATORIO_2_PROMPT_3` como prompt activo) son anteriores a este trabajo. Las pruebas de Rojo de `laboratorio2ClasificacionIva.test.mjs` leían la ejecución guardada más reciente y fallaron al existir la COMPACTA_2; se fijaron a las ejecuciones reales por identificador (COMPACTA_1 `0d148109…` y COMPACTA_2 `8f02c80a…`) y se agregó la cobertura de COMPACTA_2 (IVA 21 % identificado por Terra en `ivaFilas`, sin tributo ni pendientes, diferencia cero). Si esos archivos no están en el equipo, las pruebas se omiten.
- Las pruebas contra ejecuciones reales guardadas (`laboratorio2ConciliacionPieFiscal.test.mjs`) se omiten si esas ejecuciones no están en el equipo.

## 42. Laboratorio 2 — Fiscal completo (FISCAL_EXPERIMENTAL_1), consolidación experimental (19/11/2026)

Esta sección continúa a la 41. Describe **únicamente lo confirmado en Git** (commits `6149db3` backend, `6449330` corrección de COMPACTA_2 y `e3e8fd0` frontend). Sigue siendo un circuito **experimental**: la opción habitual y predeterminada es COMPACTA_2, ninguna factura se registra desde Review y no hay escrituras productivas ni en PostgreSQL ni en HFSQL.

### 42.1 Decisión de arquitectura

Terra Low interpreta la economía documental; SES verifica, permite correcciones del operador y transporta hacia NuevoComprobante. SES no infiere alícuotas, no reconstruye impuestos y no decide tratamientos fiscales que la IA no entregó.

### 42.2 Contrato y prompt experimentales

- **`LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1`** (esquema `laboratorio_2_respuesta_fiscal_experimental_1`, huella `d98db5d5…`): COMPACTA_2 intacta (renglones, `pieFiscal`, observaciones) más dos estructuras. `renglones[].fiscalLinea` informa, por renglón, el IVA (alícuota, base, importe), el ICL/ITC, el IDC y otro impuesto interno, cada uno con su procedencia. `resultadoFiscal` es el pie económico final: netos, IVA por alícuota, impuestos internos canónicos (con la suma de lo informado en los renglones), percepciones, total, representaciones repetidas, conciliación, diferencias documentales e incertidumbres.
- **`LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1`** (huella `cdc5b965…`): `PROMPT_7_VOCABULARIO` íntegro más una sección final que sólo pide esas dos estructuras. No se modificaron COMPACTA_2 ni PROMPT_7 ni PROMPT_7_VOCABULARIO. Ambos se congelan por huella en el servicio: si cambian, no se consulta.
- **Procedencia de cada importe:** `OBSERVADO` (figura impreso), `INFERIDO` (no figura impreso pero lo sostiene evidencia del documento que la IA cita) o `INCIERTO` (importe `null`). Nunca se usa 0 para un importe desconocido.

### 42.3 Servicio y almacenamiento

- La interpretación a ejecutar es una **lista cerrada del servidor**: sin dato rige la habitual (COMPACTA_2 + PROMPT_7_VOCABULARIO) y cualquier otro valor se rechaza (400 `FAMILIA_NO_ADMITIDA`). La preparación acepta `?familia=FISCAL_EXPERIMENTAL_1` y la consulta, `familia` en el cuerpo.
- La consulta experimental hace **una única llamada Terra Low** con la misma entrada que la habitual (OCR, matching SES, Pack Compra y contexto comercial) y la misma configuración de modelo.
- Cada ejecución se guarda en su propio archivo, sin sobrescribir las anteriores, con `versiones.instrucciones` y `versiones.esquema` que identifican la familia.
- **Vigente:** la ejecución vigente de un documento es la más reciente de cualquiera de las dos familias con pie fiscal. Ejecutar la experimental sobre una factura hace que Review y NuevoComprobante la usen hasta que se haga otra consulta.

### 42.4 Verificación de SES (sólo informa; no corrige ningún importe)

- **Estado de los componentes opcionales** (ICL/ITC, IDC, otros impuestos internos, no gravado, exento): `CERO_DETERMINADO` (la IA informó 0), `INFORMADO`, `NO_INFORMADO` (la IA no lo informó y no entregó evidencia de que aplique: se puede continuar si el total concilia, sin advertencia) o `SIN_RESOLVER` (la IA no lo informó pero entregó importes de ese componente en un renglón o en un concepto del pie: queda pendiente de revisión y **bloquea Review aunque el total concilie**). La evidencia sale sólo de campos estructurados de la IA; SES no interpreta textos libres.
- **Verificaciones matemáticas:** componentes contra total, suma de netos declarada contra la real, netos del documento contra renglones, bases del IVA contra neto gravado, base y base × alícuota del IVA por renglón y por alícuota, IVA por renglón contra IVA por alícuota, impuestos internos canónicos contra la suma por renglón, importe declarado en renglones, `impuestoInterno` de cada renglón contra su detalle, y diferencia informada contra la calculada. Tolerancias: 0,005 para importes declarados, 0,01 por renglón, 0,05 para agregados y 0,10 para el IVA por base × alícuota.

### 42.5 Review y NuevoComprobante

- **Review** muestra el resultado fiscal de la IA con su procedencia, las representaciones repetidas como evidencia (no se suman), la conciliación, las diferencias documentales y las incertidumbres, y el `fiscalLinea` de cada renglón. Mantiene la edición, la selección de tributo y rol de las percepciones y la confirmación ligada a la ejecución.
- **Adaptador:** transporta lo que la IA informó. Un IVA `INCIERTO` por renglón, un neto gravado, un IVA por alícuota o un total sin dato rechazan la hidratación con un mensaje explícito. La alícuota del maestro SES sólo se compara con la de la IA (una diferencia se advierte). Un ICL/IDC informado para un artículo que no es combustible no se descarta: se rechaza. Los ceros documentales no son tributos pero quedan como evidencia. Un componente `NO_INFORMADO` va en 0 en el DTO numérico y conserva su estado y procedencia en `metadataDocumental.fiscalCompletoLaboratorio2`.
- **Impuestos internos:** `pieOtros.imp_interno` es el agregado ICL/ITC + IDC + otros; `icl` e `idc` son sus aperturas informativas. Esto resuelve la composición MIXTA (combustible más otro impuesto interno).
- **Total:** la diferencia con el total impreso queda visible (`DIFERENCIA_TOTAL_DOCUMENTAL` con importe numérico) y Review bloquea si supera 0,05. Sin total en el documento, la rama experimental rechaza con un error explícito en lugar de proponer un total calculado.
- **Clasificación CONCEPTO:** la hidratación restablece la clasificación ARTICULO/CONCEPTO desde la que SES ya tiene en el documento, con correspondencia exacta de la evidencia impresa y sin inferirla. El flete de Trafigura se materializa como «Otro concepto» (`-99`).

### 42.6 Resultados del experimento (una llamada Terra Low por factura, sin reintentos; costo estimado con la tarifa configurada, no facturado)

| Factura | Renglones | Total documental | Diferencia con los componentes | Tokens (entrada / salida) | Duración | Costo estimado |
|---|---|---|---|---|---|---|
| **Trafigura A 01111-00197635** | 4 | $90.205.407,17 | 0,01 | 12.803 / 5.209 | 61,0 s | USD 0,0388 |
| **Lincoln A 0004-00245643** | 6 | $189.206,09 | 0,00 | 12.970 / 3.574 | 44,0 s | USD 0,0308 |
| **Mayorista López A 0006-00002169** | 18 | $401.635,74 | 0,00 | 18.050 / 6.435 | 74,8 s | USD 0,0502 |
| **Rojo A 0002-00087250** | 9 | $156.160,07 | 0,00 | 16.006 / 4.553 | 54,0 s | USD 0,0388 |

Los 37 renglones conservaron cantidad, costo, neto y columnas documentales respecto de las ejecuciones COMPACTA_2 de referencia. Costo total estimado: USD 0,1587. En Trafigura, Terra informó el IVA del flete (21 %, $580.572,05), el IVA único $12.775.445,14, ICL/ITC $12.767.672,69 e IDC $1.280.783,38 sin duplicar el impuesto interno, y la percepción IIBB $2.546.052,91; las diferencias de redondeo del documento (0,01) quedaron declaradas, no corregidas. El responsable del proyecto informó que las cuatro facturas llegaron correctamente a NuevoComprobante en las pruebas E2E; ninguna se registró. En el repositorio sólo hay pruebas automatizadas que reproducen esa secuencia con las funciones puras de NuevoComprobante; no hay pruebas de pantalla automatizadas.

### 42.7 Hallazgos del pie por apariciones (informativos)

Fiscal completo conserva la verificación `analizarPieFiscal` de COMPACTA_2 sobre `pieFiscal` y la muestra en Review. Con el verificador confirmado, Trafigura presenta cuatro `DUPLICACION_POSIBLE` (ICL/ITC e IDC del pie contra el `impuestoInterno` de los renglones) y un `CONCILIACION_PIE` («No cierra», diferencia $1.273.010,94), porque ese pie deja el ITC global de los renglones 2 y 3 como `INDETERMINADO`. Son **informativos**: ningún importe del DTO sale de las apariciones del pie (con el pie vaciado el formulario es idéntico), no bloquean Review y no intervienen en la confirmación. La verificación del resultado fiscal, que es la que cuenta, no tiene hallazgos en las cuatro facturas y el total cierra con 0,01. Una prueba documenta este comportamiento; Lincoln, López y Rojo no tienen hallazgos.

### 42.8 Validación

- Árbol confirmado: frontend 1153 pruebas con 1152 aprobadas (la que falla, «6e. Paso 3.1», también falla sin estos cambios y pertenece a PackCompra); backend, suites `laboratorio2*`, 174 de 174. Las pruebas contra respuestas y ejecuciones reales guardadas se omiten si no están en el equipo.
- No hubo llamadas a OpenAI en la consolidación ni en las pruebas automatizadas; la consulta se prueba con un cliente simulado.

### 42.9 Pendientes y decisiones diferidas

- **Pruebas de pantalla:** no hay pruebas automatizadas de la pantalla (selector, sección de resultado fiscal de Review y carga en NuevoComprobante); la verificación visual fue informada por el responsable del proyecto y no está registrada en el repositorio.
- **Resolución del operador de un componente `SIN_RESOLVER`:** hoy bloquea y la salida es volver a consultar; falta definir una decisión explícita («aplica este importe» o «confirmo que no aplica»). La materialidad se determina sólo con campos estructurados; una incertidumbre que la IA menciona en texto libre se muestra pero no bloquea.
- **Reescritura transversal de COMPACTA_2** (actualizado el 22/11/2026): la proyección fiscal única de `analizarPieFiscal` y su consumo en el adaptador se consolidaron en el commit `7dcee82` por dependencia funcional con el circuito actual de Laboratorio 2, sin declarar validadas de forma universal sus reglas fiscales (ver sección 44.6).
- **Total calculado** en la rama experimental (hoy se rechaza) y confirmación de una alícuota de la IA distinta de la del maestro SES (hoy se transporta la de la IA con advertencia).
- **Script experimental** `laboratorio2FiscalCompletoExperimento.mjs`: vive en `backend/scripts/experimentos`, carpeta ignorada por Git, y no se versiona.
- (Actualizado el 22/11/2026) Los cambios de PackCompra, NuevoComprobante y el puente experimental se consolidaron después en el commit `b54cc72`; ver la sección 44.5.

### 42.10 Prueba manual desde la aplicación

Sólo en DEV (desde la Etapa 6 no es posible en producción). Con `SES_LABORATORIO_IA_HABILITADO=true` y `SES_LABORATORIO_IA_CONSULTA_HABILITADA=true`: abrir `/documentos-compras/<id>/labo-2`, confirmar artículo SES y Pack Compra de cada renglón, elegir **Fiscal completo (experimental)** en «Interpretación a ejecutar», confirmar los dos avisos, revisar el resultado en «Revisar y continuar a NuevoComprobante», resolver las percepciones y confirmar. No se registra ningún comprobante automáticamente.

## 43. Laboratorio 2 — Fiscal completo por objetivos (LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1), cierre experimental (20/11/2026)

Esta sección continúa a la 42. Documenta la variante experimental del prompt fiscal expresada como objetivos y la evidencia de sus cinco pruebas E2E. Sigue siendo un circuito **experimental**: la interpretación habitual y predeterminada es COMPACTA_2, ninguna factura se registró desde Review y no hay escrituras productivas. **Estado en Git:** la variante, su selector y sus pruebas existen en el árbol de trabajo y **no están commiteados** (el último commit de este documento es `434626f`, de la sección 42).

### 43.1 Decisión arquitectónica

La IA recibe la evidencia documental (PDF y OCR), el contexto de SES y el contrato de resultados económicos. **SES define QUÉ necesita; la IA decide CÓMO obtenerlo.** Los prompts describen objetivos, datos disponibles, resultados esperados y criterios de calidad; no enseñan procedimientos de interpretación económica, no llevan fórmulas particulares ni soluciones para proveedores específicos.

SES conserva la responsabilidad de verificar la estructura, la consistencia económica y la conciliación fiscal, y el operador confirma los resultados. Las diferencias documentales legítimas de precisión y redondeo se informan; los importes originales no se corrigen automáticamente. Cada familia usa su propio verificador económico: Fiscal completo verifica con `verificarResultadoFiscal` y no ejecuta `analizarPieFiscal` (la verificación del pie por apariciones es de COMPACTA_2); la validación estructural (cobertura, identidad de artículos y referencias) es compartida.

### 43.2 Por qué se hizo el experimento

El prompt fiscal `LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1` (23.266 caracteres, huella `cdc5b965…`) hereda de `PROMPT_7_VOCABULARIO` procedimientos de cantidad, árboles de decisión de impuestos internos y reglas del pie. Una de esas reglas heredadas (si el pie informa un total que los renglones no reproducen, devolver `null`) llevó a Terra a dejar sin determinar los impuestos internos de BaiDist por una diferencia de $0,07 (diagnóstico de la auditoría de Codex, informado por el responsable del proyecto). Una corrección que sumaba reglas al prompt fiscal (huella `0b05fdbd…`) fue retirada del árbol de trabajo y no se consolidó; según lo informado por el responsable del proyecto, con ella Trafigura dejó de interpretarse correctamente (la ejecución guardada `41131ccf…` es de ese intento). La conclusión fue dejar de agregar reglas y probar un prompt de objetivos. El prompt fiscal anterior `cdc5b965…` se conserva sin cambios.

### 43.3 Versión experimental

- **Prompt:** `LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1`, archivo `backend/src/domain/laboratorioIa/promptsLaboratorio2FiscalObjetivos.js`.
- **SHA-256:** `1985220f561683e846f8d4d4d925e04136b6a7621dcb9641698703d409ec6abf` (congelada en el servicio; si el texto cambia, no se consulta).
- **Longitud:** 4.962 caracteres, frente a 23.266 del prompt fiscal anterior.
- **Modelo y razonamiento:** `gpt-6.1-terra`, `low`.
- **Contrato:** el esquema fiscal existente `LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1` (huella `d98db5d5…`), sin cambios. La ejecución guarda el nombre y la huella de su prompt; las anteriores se conservan y se distinguen por su prompt en la lista de ejecuciones.
- **Qué contiene:** misión, evidencia y su jerarquía (el PDF prevalece), resultados necesarios (definición de cada campo, procedencia OBSERVADO / INFERIDO / INCIERTO, significado de `null` y `0`), requisitos estructurales del pie y criterios de calidad, entre ellos que las diferencias de precisión o redondeo se informan en `conciliacion.diferenciasDocumentales` sin impedir por sí mismas la interpretación.
- **Qué se eliminó respecto del prompt anterior:** procedimientos de determinación de la cantidad, reglas de uso de las sugerencias de SES, árboles de decisión de impuestos internos, reglas de clasificación del pie y fórmulas.
- **Selección:** opción «Fiscal completo por objetivos (experimental)» en «Interpretación a ejecutar» de Laboratorio 2 (clave de selección `FISCAL_OBJETIVOS_1`). No es la opción predeterminada y no se convierte automáticamente en tal. Tras actualizar el código hay que reiniciar el backend.
- **Hidratación y verificación:** al compartir el contrato, la ejecución se hidrata como contrato `FISCAL_EXPERIMENTAL_1`, con su verificador propio, Review y adaptador sin cambios.

### 43.4 Resultados de las cinco pruebas E2E

Ejecuciones guardadas con el prompt `1985220f…`, Terra Low, el esquema fiscal vigente, estructura válida y cobertura completa (corroboradas leyendo `~/.ses-compras/laboratorio-ia/laboratorio-2`; la verificación se recalculó con `verificarResultadoFiscal` sobre la respuesta guardada, sin llamadas a OpenAI):

| Proveedor (comprobante) | Renglones | Total interpretado | Diferencia con el total (IA / SES) | Hallazgos del verificador fiscal |
|---|---|---|---|---|
| Trafigura Argentina S.A., A 1111-197635 (Trafigura / Puma) | 4 | $90.205.407,17 | $0,01 / $0,01 | ninguno |
| BAI - EXPORT SA, A 13-44198 (BaiDist) | 6 | $280.667,88 | $0,00 / $0,00 | 6, informativos (ver abajo) |
| Lincoln Refrescos, A 4-245643 | 6 | $189.206,09 | $0,00 / $0,00 | ninguno |
| Mayorista López Hnos de Vedia S.A., A 6-2169 | 18 | $401.635,74 | $0,00 / $0,00 | ninguno |
| Jorge Antonio Rojo, A 2-87250 | 9 | $156.160,07 | $0,00 / $0,00 | ninguno |

Las cinco ejecuciones tienen guardada la confirmación del Review (`confirmacionReview`). Que las cinco facturas hayan llegado a NuevoComprobante y no se hayan registrado automáticamente es **resultado informado por el responsable del proyecto en la prueba manual**: el repositorio no guarda evidencia de esa carga (las pruebas automatizadas la validan con funciones puras).

Casos relevantes, corroborados en las ejecuciones guardadas:

- **Trafigura:** combustibles con ICL/ITC, IDC y percepción de IIBB; el total cierra con $0,01 y la IA informa tres diferencias documentales de un centavo.
- **BaiDist:** el impuesto interno del pie ($207.129,67) y la suma de los renglones ($207.129,60) se conservan con su diferencia de $0,07 en `conciliacion.diferenciasDocumentales`, sin distribuirla; el total concilia. **El verificador fiscal informa seis hallazgos, de nuevo sólo informativos:** cinco `FISCAL_IVA_LINEA_INCOHERENTE` (el IVA impreso por renglón difiere hasta $0,03 de base × alícuota) y un `FISCAL_IMPUESTO_RENGLONES` (los renglones suman $207.129,60 frente a $207.129,67 canónicos). Son las mismas diferencias de redondeo del documento; no bloquean Review ni cambian ningún importe.
- **Lincoln:** la cantidad documental 0.006 del renglón 5 se interpretó como 6 unidades físicas; la IA dejó una incertidumbre en ese renglón por la convención de impresión de la cantidad.
- **Mayorista López:** interpretación completa de 18 renglones.
- **Rojo:** interpretación de 9 renglones; el OCR no extrajo el importe del IVA 21 % y la IA lo recuperó del PDF ($27.102,16, OBSERVADO, evidencia «importe visible bajo el sello; el OCR no lo transcribió»).

### 43.5 Alcance de la conclusión

Las cinco pruebas aportan **evidencia favorable** de que un prompt orientado a objetivos puede resolver estructuras documentales distintas sin instrucciones económicas específicas por proveedor. **No constituyen** una garantía de exactitud universal ni una validación de registración definitiva en producción: es una factura por proveedor, sin auditoría independiente por renglón.

### 43.6 Estado y pendientes

- **Estado (actualizado el 22/11/2026):** este prompt, su registro y la separación de verificadores por familia quedaron commiteados junto con PROMPT_8.1 y PROMPT_8.2, y PROMPT_8 se conserva para comparación; la interpretación habitual pasó a ser PROMPT_8.2 (sección 44). Los hallazgos del pie por apariciones de la sección 42.7 no aparecen en Fiscal completo.
- **Pruebas:** backend, suites `laboratorio2*`, 228 de 230 (1 omitida del experimento anterior y 1 fallida en un archivo sin versionar, anterior a este cambio); frontend 1200 de 1200. No hay pruebas automatizadas de pantalla ni nuevas consultas a Terra.
- **Decisiones diferidas:** (superado el 22/11/2026: PROMPT_8.2, que deriva de este prompt, es hoy la interpretación habitual; ver sección 44) falta ampliar la muestra (más proveedores y facturas), una auditoría independiente por renglón, la decisión del operador para un componente sin resolver (42.9) y revisar si los hallazgos de redondeo del verificador (por ejemplo el IVA por renglón de BaiDist) deben seguir informándose igual.

## 44. Laboratorio 2 — PROMPT_8.1, PROMPT_8.2 como interpretación habitual, imagen directa, PackCompra y cierre (22/11/2026)

Esta sección continúa a la 43 y la reemplaza en lo que respecta al estado: PROMPT_8 deja de ser una variante pendiente de decisión y pasa a ser una de las interpretaciones disponibles para comparación. El principio no cambia: **la IA interpreta, SES verifica y el operador confirma.**

### 44.1 Interpretaciones disponibles

| Familia | Prompt | Estado |
| --- | --- | --- |
| `FISCAL_INCERTIDUMBRE_1` | PROMPT_8.2 (`LABORATORIO_2_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1`, SHA-256 `723107a3…b27d1`) | **Habitual** (predeterminada, Terra Low `gpt-6.1-terra` / `low`) |
| `FISCAL_CLASIFICADO_1` | PROMPT_8.1 (SHA-256 `4722adc3…a1fa339`) | Disponible para comparación |
| `FISCAL_OBJETIVOS_1` | PROMPT_8 (SHA-256 `1985220f…ec6abf`) | Disponible para comparación |
| `FISCAL_EXPERIMENTAL_1` | Fiscal completo (PROMPT_7) | Experimental, disponible |
| `COMPACTA_2` | Pie fiscal estructurado | Disponible (alternativa anterior) |

Cada prompt deriva del anterior por texto exacto más adiciones ancladas y está congelado por huella; los esquemas y contratos históricos se conservan intactos y las ejecuciones guardadas se siguen mostrando con el prompt con que se hicieron. La familia se identifica por la huella del prompt y del esquema de cada ejecución.

### 44.2 PROMPT_8.1 — clasificación de renglones

Agrega por renglón `tipoRenglon` (artículo o concepto) y `numeroLineaOrigen`, y referencias estructuradas para que el pie y los conceptos puedan enlazarse con la evidencia. SES verifica la clasificación y las referencias sin corregirlas. Se hizo una prueba real con Nanni cuyo resultado queda en su ejecución guardada.

### 44.3 PROMPT_8.2 — incertidumbre de cantidad

Contrato `LABORATORIO_2_RESPUESTA_FISCAL_INCERTIDUMBRE_1`: es el de PROMPT_8.1 más `renglones[].alternativasCantidad`, que es `null` cuando Terra determina la cantidad física y, si no puede determinar si la cantidad impresa son unidades físicas o packs, lista dos o más alternativas `{interpretacion (UNIDADES_FISICAS | PACKS), cantidadFisica, costoUnitarioFisico, explicacion}`. La incertidumbre se limita a esa magnitud: no se ofrecen alternativas de neto, precio, descuento ni impuesto.

- **Verificación SES (sólo informa):** al menos dos alternativas, sin repetir interpretación ni cantidad, `cantidad × costo` coincide con el neto del renglón dentro de la tolerancia de redondeo ya usada por SES (un centavo más medio centavo por unidad física, sin exigir igualdad exacta), y la cantidad general del renglón debe ser una de las alternativas.
- **Decisión del operador:** en Review ninguna alternativa queda preseleccionada; el renglón figura «Sin determinar» y Review bloquea la confirmación hasta que el operador elige. La elección se guarda en `confirmacionReview.decisiones.cantidades` de la ejecución confirmada: una ejecución nueva no la hereda. El backend rechaza una confirmación sin elección o con una que no corresponda a ninguna alternativa.
- **Hacia NuevoComprobante:** el adaptador construye un renglón por alternativa y sustituye el elegido; NuevoComprobante no cambia. No se aplica una decisión de forma masiva.
- **Habitual:** el contexto comercial del proveedor deja de mostrarse en la pantalla habitual. El matching proveedor–artículo y el Pack Compra confirmado se mantienen.

Las pruebas E2E con Nanni, Mayorista López, Rojo, BaiDist y Trafigura hasta NuevoComprobante, sin registrar facturas, son **resultado informado por el responsable del proyecto**: el repositorio no guarda evidencia de la pantalla.

### 44.4 Imagen directa (experimental)

Recorrido separado del OCR actual, que no se toca: Terra recibe el comprobante original (imagen o PDF), sin OCR previo ni matching ni Pack Compra en la entrada, y entrega en una sola respuesta la lectura documental (contrato del OCR liviano) y la interpretación fiscal (contrato `FISCAL_EXPERIMENTAL_1` sin `articuloSesId`). Después del matching y del Pack Compra, SES compone la respuesta fiscal de la ejecución agregando sólo el artículo de cada renglón, sin reinterpretar valores. Se ofrece con rutas `/laboratorio-2/imagen-directa`, un panel en Laboratorio 2 y una pantalla propia. Es una funcionalidad **experimental**.

### 44.5 PackCompra y contingencia; integración con NuevoComprobante

- **Recorrido normal del Wizard:** cada artículo necesita un Pack Compra confirmado (UNIDADES = 1 o PACK = N). 0, vacío o sin decisión es pendiente y nunca se inventa un valor.
- **Excepción de contingencia:** la salida `CONTINGENCIA` del Wizard permite continuar aunque haya artículos con Pack Compra pendiente; conserva el que el operador ya confirmó y deja el pendiente en `null`. **NuevoComprobante y el backend exigen un Pack Compra válido antes de registrar** y no lo escriben en HFSQL si no crea la relación o difiere del vigente.
- **Laboratorio 2 → NuevoComprobante:** el Review de Laboratorio 2 reutiliza el registro técnico de la salida `CONTINGENCIA` con el motivo `LABORATORIO_2` para guardar su confirmación y reanudarla en su propio Review; no usa la pantalla ni las validaciones de la contingencia del Wizard. El Pack Compra confirmado en la Revisión llega a la ejecución por el recorrido Review → Pack Compra → Laboratorio IA (`packCompraConfirmadoRevision`).

### 44.6 COMPACTA_2

Se incorpora al mismo cierre la lectura actualizada del pie fiscal de COMPACTA_2 por **dependencia funcional** con el circuito actual de Laboratorio 2: cuenta una vez el ICL/ITC, el IDC y el IVA repetido, decide si un impuesto está incluido en el neto según la base del pie y ya no marca duplicación cuando la base lo permite. **No significa que sus reglas fiscales estén validadas de forma universal.**

### 44.7 Estado y limitaciones

- **Pruebas** (checkout limpio del commit de Laboratorio 2): backend 2349 pruebas, 2320 pasan y 5 fallan; frontend 1234 de 1234. Los cinco fallos no son de este trabajo: «ningún nombre de proveedor decide economía en el código productivo», tres de aislamiento PostgreSQL real y `ocrMinimoLuna`, que importa un script de la carpeta ignorada `backend/scripts/experimentos/`.
- **Sin versionar:** las pruebas `laboratorio2EconomicaV2` y `ocrLivianoTerra` dependen de scripts de esa carpeta ignorada y no se incluyeron.
- **Limitaciones:** la evidencia favorable es de una factura por proveedor; no es garantía de exactitud universal ni validación de registración en producción. No hay pruebas automatizadas de pantalla.

## 45. Identificación Tributaria Inteligente — experimento aislado PROMPT_8.3 (23/11/2026)

Esta sección documenta un experimento **aislado y suspendido**: el 23/11/2026 se decidió pausar la investigación para priorizar la finalización de OCR + Review. No está integrado al circuito operativo, no está en el selector ni en Review, y PROMPT_8.2 sigue siendo la interpretación habitual sin cambios. Se registra como subproyecto futuro **Identificación Tributaria Inteligente** (ver Roadmap y [Continuidad](../00-Proyecto/Continuidad.md)).

### 45.1 Objetivo y arquitectura
- **Objetivo:** comprobar si Terra Low, recibiendo los catálogos reales de tributos y roles de SES de la empresa, puede proponer por cada elemento de `resultadoFiscal.percepciones[]` el tributo y el rol SES, o dejar ambos en `null` cuando no hay una correspondencia confiable. Es sólo una propuesta: el operador revisaría y confirmaría; no cambia importes ni la clase de la percepción.
- **PROMPT_8.3** (`LABORATORIO_2_PROMPT_8_3_FISCAL_CATALOGOS_1`, SHA-256 `da5f725e…3937f`) es el texto exacto de PROMPT_8.2 más una cláusula sobre los catálogos (sin reglas por proveedor). Su contrato `LABORATORIO_2_RESPUESTA_FISCAL_CATALOGOS_1` (`785a219a…0a4`) clona el de 8.2 y agrega `propuestaTributaria { estado (PROPUESTA | SIN_CORRESPONDENCIA_CONFIABLE), tributoSesId, tributosRolesID, explicacion }` a cada percepción.
- **Entrada:** se reutilizan el PDF y la entrada efectiva de una ejecución 8.2 completada (sin repetir OCR, matching ni PackCompra) y se agrega sólo una instantánea de los catálogos (`catalogoTributarioSes`, con su huella). Los catálogos salen del contexto empresarial autenticado (`empresaId` y `windevApiUrl`); el llamador no aporta empresas ni direcciones.
- **Verificación SES (sólo informa):** pertenencia de los identificadores a los catálogos usados, coherencia de estados y advertencia de rol no registrable (RETENCION); conserva las verificaciones económicas de 8.2 y compara 8.3 contra la referencia.
- **Aislamiento:** el servicio no está en rutas, controladores, selector ni hidratación; sólo lee la ejecución 8.2 y guarda sus ejecuciones en `laboratorio-2-catalogos-tributarios` (directorio distinto del operativo).

Archivos (consolidados como experimento independiente y suspendido en un commit cuya base es `11ba654`; la auditoría técnica de Codex fue satisfactoria: implementación apta, con una única corrección documental, ya resuelta):

| Archivo | Función |
| --- | --- |
| `backend/src/domain/laboratorioIa/contratoFiscalCatalogos.js` | Contrato, verificación de propuestas y comparación 8.2/8.3. |
| `backend/src/domain/laboratorioIa/promptsLaboratorio2FiscalCatalogos.js` | PROMPT_8.3. |
| `backend/src/services/laboratorio2CatalogosTributariosService.js` | `preparar`, `ejecutar`, `listar`, `obtener`, instantánea de catálogos y estimación de costo. |
| `backend/tests/laboratorio2CatalogosTributarios.test.mjs` | 23 pruebas con OpenAI simulado. |

### 45.2 Pruebas locales (OpenAI simulado, catálogos ficticios de dos empresas)
23 de 23 pasan. Cubren: inmutabilidad de PROMPT_8.2 y sus huellas; derivación exacta de 8.3 desde 8.2; que 8.3 no esté en el selector, las familias, la hidratación, las rutas, la pantalla ni el router; aislamiento de ejecución y persistencia (la referencia queda idéntica byte a byte); aislamiento multiempresa (mismos IDs con significados distintos, referencias y carpetas separadas); catálogos sólo del contexto autenticado; validación de identificadores y estados; ambigüedad y ausencia de correspondencia; rechazo de 11 variantes de referencia inválida sin llamar a la IA; conservación de las verificaciones económicas; comparación 8.2/8.3; y estimación de costo.

### 45.3 Preparación con datos reales (sin OpenAI)
Con Lincoln (ejecución 8.2 `231bd41b…`) y Trafigura (`fd0e95c8…`), de la empresa de pruebas, `preparar` verificó las referencias (completadas, estructura válida, Terra Low, huellas de 8.2, PDF y entrada idénticos) y obtuvo los catálogos reales desde WinDev: **9 tributos y 3 roles**, idénticos para ambas. Tributos: Iva (1), Ganancias (2), Débitos y Créditos Bancarios (3), Impuestos Internos (4), Ing. Brutos Pcia. Bs. As. (5), SUSS (6), Tasa Munic. a los Combustibles (7), ICL (8) e IDC (9). Roles: Impuesto (1), Percepcion (2), Retencion (3, no registrable). El catálogo modela el impuesto de base y el rol aparte. El campo `tributoAfipId` vale 1, 2 o 3 según el nivel (nacional, provincial, municipal) y no es un código AFIP.

### 45.4 Dos ejecuciones reales (una llamada por factura, sin reintentos)

| Factura | Percepción | Propuesta de Terra | Esperado |
| --- | --- | --- | --- |
| Lincoln | `PER.ING.BRU.BSAS` ($0,00) | PROPUESTA tributo 5, rol 2 | 5 y 2 |
| Lincoln | `PER. 5329` ($4.016,46, clase `OTRO_TRIBUTO`) | SIN_CORRESPONDENCIA_CONFIABLE | 1 y 2 |
| Trafigura | `PERC IIBB BA COMB` ($2.546.052,91) | PROPUESTA tributo 5, rol 2 | 5 y 2 |

Las 3 propuestas emitidas son válidas (0 identificadores inválidos); RG 5329 quedó sin correspondencia (Terra: «la etiqueta no identifica de forma suficiente el tributo»), aunque el catálogo tiene «Iva». Las «expectativas» eran las del responsable y están sujetas a validación fiscal.

**Costos observados** (tarifa configurada; costo estimado, no facturado):

| | Lincoln 8.2 | Lincoln 8.3 | Trafigura 8.2 | Trafigura 8.3 |
| --- | --- | --- | --- | --- |
| Tokens entrada / salida | 13.141 / 6.329 | 13.909 / 6.549 | 9.451 / 4.846 | 10.219 / 3.808 |
| Tiempo | 74,0 s | 76,1 s | 56,1 s | 46,3 s |
| Costo | $0,0448 | $0,0467 (+4 %) | $0,0337 | $0,0293 (−13 %) |

El catálogo agregó 768 tokens de entrada en ambas (estimado previo: 845). Total de las dos ejecuciones 8.3: $0,0760.

**Diferencias frente a 8.2** (con una sola muestra por factura no se puede separar el efecto del catálogo de la variabilidad entre corridas): iguales en cantidades físicas, IVA, impuestos internos, percepciones (importes y clases), total y conciliación. Lincoln: 16 diferencias listadas, 7 de precisión decimal (menores a $0,01, por ejemplo `13902.7125` frente a `13902.71`) y 9 del pie fiscal (un concepto pasó de `NETO_GRAVADO`/`REGISTRAR` a `SUBTOTAL`/`NO_REGISTRAR`, tres relaciones con los renglones pasaron a `INDETERMINADO` y el origen de los netos de OBSERVADO a INFERIDO). Trafigura: 4 (una etiqueta del pie ampliada con texto que no se verificó contra el PDF, una relación con los renglones, y el signo de la diferencia con el total de −0,01 a +0,01 sobre los mismos componentes). Verificación SES de 8.3: diferencia $0,00 en Lincoln y $0,01 en Trafigura (igual que 8.2).

Resultados guardados únicamente en `~/.ses-compras/laboratorio-ia/laboratorio-2-catalogos-tributarios/<empresa>/<documento>/` (ejecuciones `49e7f7b6…` y `7a65d3e7…`). Las ejecuciones 8.2 de referencia no se modificaron.

### 45.5 Limitaciones conocidas
- Una muestra de dos facturas, una corrida cada una, sin medir estabilidad entre corridas; la clase de Terra para «PER. 5329» ya había sido inestable entre ejecuciones (`PERCEPCION_IVA` u `OTRO_TRIBUTO`).
- El catálogo sólo tiene IIBB de Buenos Aires: otras jurisdicciones quedarían sin correspondencia.
- Una propuesta válida técnicamente no garantiza que sea la correcta, y no se integró a Review ni a NuevoComprobante.
- Terra recibe el catálogo completo: con catálogos mucho más grandes el costo y el riesgo de confusión aumentarían (no medido). La estimación sin llamadas usa 3 caracteres por token.
- Terra propuso 5 y 2 para una percepción de $0,00.
- El log existente de la consulta muestra `modelo: gpt-6-astra` aunque el proveedor y las métricas confirman `gpt-6.1-terra`; no se investigó.
- Los scripts locales usados para `preparar` y las dos ejecuciones reales vivían en la carpeta temporal de la sesión y **no están versionados**: para repetir las ejecuciones hay que reescribir un script mínimo que arme el contexto empresarial (`sesEmpresa`) y llame a `preparar`/`ejecutar` del servicio.

### 45.6 Decisiones pendientes (con la investigación suspendida)
1. Fuente de la propuesta definitiva: la IA con catálogos (8.3), la configuración portable por empresa (`tributosIdentidadEmpresaService.js`, sin rutas ni pantalla) o ambas.
2. Qué hacer con IIBB de otras jurisdicciones y con regímenes cuyo nombre no menciona el impuesto (RG 5329).
3. Si se amplía la muestra (más facturas, repeticiones) antes de decidir.
4. Cómo se marcaría una propuesta en Review (origen «propuesta», editable, sin confirmación automática) y si la integración justifica una nueva versión del contrato.
5. Auditoría técnica independiente (Codex): **realizada y satisfactoria**. Una eventual integración a Review requeriría una nueva revisión.

## 46. Laboratorio 2 — Modalidad documental y costo de referencia: PROMPT_8.4 a PROMPT_8.7 (24/11/2026)

Esta sección documenta una serie de **variantes experimentales** derivadas de PROMPT_8.2. **PROMPT_8.2 sigue siendo la interpretación habitual** y no se modificó (prompt, contrato, huellas ni ejecuciones). Las cuatro variantes comparten el contrato de 8.2 (`LABORATORIO_2_RESPUESTA_FISCAL_INCERTIDUMBRE_1`, SHA-256 `e9723710…1148`), se eligen a propósito en el selector de Laboratorio 2 (se rotulan «experimental») y se hidratan, verifican y revisan igual que 8.2. **PROMPT_8.7 quedó satisfactoriamente validado y se mantiene como variante experimental; no se activó como habitual.**

### 46.1 Problema de partida
Con la interpretación habitual, Mayorista López (modalidad UNIDADES) recibía de Terra 18 alternativas de cantidad (una por renglón) aunque las cantidades provisionales eran correctas: el operador debía resolver 18 decisiones innecesarias. Lincoln, en cambio, se interpretaba bien (11/11, incluidos los renglones 10 y 11 con las cantidades impresas `0,018` y `0,006`, que valen 18 y 6 unidades). Históricamente PROMPT_8 trataba la modalidad comercial como **contexto orientativo** (`sugerenciasSES` y `modalidadHabitualProveedor`: «orientativos, no conclusiones ni órdenes»), frase que 8.2 heredó.

### 46.2 Principio metodológico aprendido
> **Antes de agregar restricciones al razonamiento de la IA, investigar qué información utiliza el operador humano para resolver el mismo problema y si la IA dispone de ella.**

El operador resuelve la duda «¿unidades o packs?» comparando el precio de la factura con el costo que SES conoce del artículo. Terra no recibía ese costo (la lista blanca de la ficha lo excluye a propósito). Las variantes 8.4 a 8.6 intentaron resolver la duda **con instrucciones** (modalidad como dato dado, como orientación y una reformulación de las reglas de incertidumbre) y no lo lograron de forma consistente. 8.7 la resolvió **proporcionando la información que faltaba** (el precio de costo unitario de referencia de SES), sin fórmulas, porcentajes, tolerancias ni procedimientos de comparación: Terra razona libremente con ese dato. Corolario: una instrucción adicional es el último recurso, no el primero.

### 46.3 Variantes
Cada prompt se deriva del anterior por texto exacto con reemplazos anclados (el texto anterior se recupera byte a byte quitando lo agregado; lo verifican las pruebas).

| Variante | Familia | Cambio respecto del anterior | SHA-256 |
| --- | --- | --- | --- |
| PROMPT_8.4 | `FISCAL_MODALIDAD_1` | La modalidad que el operador selecciona antes de consultar (UNIDADES, PACKS o MIXTO, atada al PDF) viaja como **dato dado** (`modoFacturacion` y `unidadesPorPackConfirmadas` por renglón), sin `sugerenciasSES`. | `98ea6c0f…70a4` |
| PROMPT_8.5 | `FISCAL_ORIENTATIVA_1` | La misma selección viaja como **contexto orientativo** por el canal histórico de PROMPT_8 (`sugerenciasSES.modalidadHabitualProveedor`); `modoFacturacion` queda en `null` como en la entrada habitual. Las sugerencias por renglón se derivan de la misma selección (UNIDAD → `UNIDAD_FISICA`; PACK → `PRESENTACION` × Pack Compra), a diferencia de la habitual, que sugiere siempre `PRESENTACION` × Pack Compra. Una sola frase agregada al texto de 8.2. | `c5f7387c…72bf` |
| PROMPT_8.6 | `FISCAL_ORIENTATIVA_2` | Sustituye únicamente la viñeta de `alternativasCantidad` por el texto aprobado («null cuando lográs determinar… utilizando toda la evidencia disponible y el contexto comercial proporcionado»). | `c1730897…f143` |
| PROMPT_8.7 | `FISCAL_ORIENTATIVA_3` | Agrega una viñeta aprobada sobre el precio de costo unitario de referencia de SES («puede ayudarte a discernir incertidumbres sobre la cantidad física recibida. Es información orientativa y no condiciona el costo que debés interpretar del documento») y envía ese costo en `conocidoPorSes.articulosPorRenglon[].maestro.precioCostoUnitarioReferenciaSes`. | `0556d3b3…50a7` |

El PackCompra confirmado por artículo se mantiene como dato independiente (`packCompraConfirmadoRevision`) en todas. 8.4 a 8.7 no admiten el contexto comercial del proveedor (se rechaza con `CONTEXTO_COMERCIAL_NO_ADMITIDO`: sería una segunda señal de modalidad), exigen la selección de modalidad antes de consultar y guardan `modoDocumental` en la ejecución; una selección distinta de la usada marca la interpretación como desactualizada (`MODALIDAD_CAMBIADA`).

### 46.4 Origen del costo de referencia
- **Fuente:** `precio_costo` de la **ficha viva de WinDev/HFSQL** (`/apicompras/articulos/por-id/<proveedor>/<artículo>`), la misma lectura que ya usa la preparación de la entrada. **No** se lee del caché PostgreSQL `compras_articulos_cache`.
- **Evidencia:** en la preparación de las cinco facturas de regresión los 48 costos enviados coincidieron con la ficha viva de HFSQL; el caché de PostgreSQL conservaba un valor desactualizado (529,65) mientras HFSQL ya tenía los valores restaurados por el operador (319,74; 866; 1.198; 1.234,60). Eso afectó a los artículos de 14 renglones de las dos facturas de Rojo; en Lincoln, 8 de 11 renglones tenían el caché desactualizado (529,65).
- **Opt-in:** `maestroDesdeFicha` y `construirEntradaLaboratorioIa` reciben `incluirCostoReferencia` (falso por omisión). Sólo la familia 8.7 lo activa. Las demás familias nunca reciben el costo (lo asegura una prueba), y el costo de proveedor, las utilidades y los impuestos del maestro tampoco viajan. Costo 0 o ausente viaja como `null`.

### 46.5 Evidencia real: López y Lincoln (una consulta por factura, Terra Low `gpt-6.1-terra`/`low`)

| Variante | López: cantidades y costos | López: alternativas | López: costo y tiempo | Lincoln | Lincoln: costo y tiempo |
| --- | --- | --- | --- | --- | --- |
| 8.2 (habitual) | 18/18 provisionales | **18** | $0,0596 · 100,6 s | 11/11, 0 alternativas | $0,0448 · 74,0 s |
| 8.4 (dato dado) | 18/18 | 0 | $0,0561 · 96,2 s | **9/11** (PACKS: renglones 10 y 11 = 0,432 y 0,144; MIXTO: 0,018 y 0,006) | $0,0449 · 74,1 s (PACKS) |
| 8.5 (orientación) | 18/18 provisionales | **18** | $0,0661 · 115,4 s | 11/11, 0 alternativas | $0,0440 · 71,5 s |
| 8.6 (bloque reformulado) | 18/18 provisionales | **18** | $0,0679 · 118,6 s | 11/11, 0 alternativas (2 incertidumbres de texto) | $0,0391 · 59,7 s |
| **8.7 (costo de referencia)** | **18/18** | **0** | **$0,0582 · 97,2 s** | **11/11, 0 alternativas, 0 incertidumbres de renglón** | **$0,0437 · 71,3 s** |

- Ejecuciones (empresa de pruebas, `~/.ses-compras/laboratorio-ia/laboratorio-2/<empresa>/<documento>/`): López 8.4 `c0e0b2f5…`, 8.5 `5dc5ceec…`, 8.6 `43d7feb1…`, 8.7 `5d5d7c95…`; Lincoln 8.4 `eda493d8…` (PACKS) y `d0b6a6b2…` (MIXTO), 8.5 `a25ebba8…`, 8.6 `a13fdcf8…`, 8.7 `093fd256…`.
- **8.4** resolvió López (sin alternativas) y **rompió** Lincoln: tratada como dato dado, la modalidad PACKS multiplicó `0,018` por 24 (0,432 unidades) pese a que Terra advirtió «18 latas o 0,75 pack».
- **8.5 y 8.6** resolvieron Lincoln pero no López: Terra usaba la orientación UNIDADES para el valor provisional y aun así declaraba la lectura en packs porque el Pack Compra (6 o 12) la hacía plausible.
- **8.7:** con el costo de referencia (por ejemplo 2.818 para un costo documental de 3.115,61 en unidades frente a 519,27 en packs) Terra descartó la lectura en packs. Los costos interpretados siguen saliendo del documento: ninguna explicación sustituye el costo del documento por el de referencia, y en un renglón (Rojo 86372, renglón 3) Terra escribió «el costo documental prevalece sobre la referencia SES». Observación de Terra en López: «los costos de referencia son consistentes con esa lectura; las presentaciones indicadas no se multiplican». En Lincoln no mencionó el costo (ya se resolvía con la orientación). Conciliación $0,00 en ambas.

### 46.6 Regresión de PROMPT_8.7: cinco facturas (modalidad indicada por el responsable)

| Factura (ejecución) | Modalidad | Cantidades y costos | Alternativas | Conciliación | Costo y tiempo |
| --- | --- | --- | --- | --- | --- |
| Nanni 121648 (`6a19146d…`) | UNIDADES | 13/13 iguales a PROMPT_3 | 0 | $0,00 (total $902.479,02 inferido: no está impreso) | $0,0470 · 74,5 s |
| Rojo 87250 (`a7d72bd5…`) | PACKS | 9/9 iguales a PROMPT_8 y 8.2 | 0 | $0,00 (total $156.160,07) | $0,0370 · 58,0 s |
| Rojo 86372 (`6754e45c…`) | UNIDADES | 7 renglones distintos de PROMPT_6 (ver abajo); 11 iguales | 1 (renglón 11) | $0,00 (total $308.619,15) | $0,0450 · 71,2 s |
| BaiDist 44198 (`71bfc004…`) | UNIDADES | 6/6 iguales a PROMPT_8 y 8.2 | 0 | $0,00 (total $280.667,88) | $0,0276 · 38,2 s |
| Trafigura 197635 (`dbb0d8a8…`) | UNIDADES | 4/4 iguales a PROMPT_8 | 0 | $0,00 (total $90.205.407,17) | $0,0282 · 45,2 s |

Costo total de las cinco: $0,1848. Los comprobantes no se registraron. En Trafigura el flete (45.772 km × $60,40) se clasifica `CONCEPTO_COMERCIAL`, igual que en 8.2 (PROMPT_8 no clasificaba renglones y lo dejaba sin cantidad).

**Rojo 86372, verificado por el operador contra la factura original (24/11/2026).** Siete renglones difieren de PROMPT_6 (hecha con UNIDADES forzadas): 4 → 24 · $816,478; 5 → 24 · $510,712; 6 → 12 · $510,712; 9 → 6 · $983,223; 10 → 6 · $983,222; 17 → 18 · $385,182; 18 → 6 · $1.134,545. En esos renglones Terra contradijo la modalidad UNIDADES elegida por el operador citando el precio y la referencia de SES (por ejemplo «el precio por presentación y la referencia SES apoyan esta lectura frente a la orientación de unidades»). **El operador confirmó las siete como correctas.** Renglón 11 (artículo 13382): Terra declaró dos alternativas (UNIDADES_FISICAS 1 × $5.899,34 y PACKS 6 × $983,223); el operador confirmó que SES administra ese artículo por botella individual, por lo que la lectura correcta es **6 unidades físicas a $983,223333**, y la declaración de incertidumbre se considera **justificada** (la referencia de $1.297,05 no coincide con ninguna de las dos lecturas).

**Incertidumbres:** justificadas las de Nanni (renglones 6 y 8: descripción impresa distinta del artículo SES; total no impreso), Rojo 86372 (renglón 11, renglón 7 por capacidad 473 cc frente a 500 cc, y diferencia de $4,00 entre el detalle y el subtotal gravado). Ninguna incertidumbre innecesaria en las cinco facturas. **Corrección (24/11/2026, sección 47.7):** esta última diferencia de $4,00 no queda confirmada como del documento: la suma de los `netoLinea` de la propia respuesta de 8.7 es $255.057,15 (igual al subtotal gravado) y lo que 8.7 declaraba como suma de netos ($255.061,15) no coincidía con sus renglones.

### 46.7 Conclusiones
1. Con el costo de referencia, PROMPT_8.7 resolvió las incertidumbres de cantidad que 8.5 y 8.6 no resolvían (López, 18/18 sin alternativas) y conservó los resultados correctos de Lincoln (11/11). En las cinco facturas de regresión no hubo diferencias de cantidad ni de costo respecto de las interpretaciones previas exitosas (Nanni, Rojo 87250, BaiDist, Trafigura); las diferencias de Rojo 86372 respecto de PROMPT_6 fueron confirmadas por el operador contra la factura original.
2. La orientación de modalidad por sí sola no basta (8.5, 8.6), y como dato dado perjudica (8.4). La orientación del operador puede ser imperfecta (Rojo 86372 se marcó UNIDADES y siete renglones eran packs): conviene que Terra pueda apartarse de ella con evidencia, como hizo.
3. El mecanismo de alternativas de 8.2 se conserva y se usó cuando la duda era real (Rojo 86372, renglón 11).
4. Sin reglas por proveedor ni fórmulas: la instrucción agregada no contiene procedimientos de comparación.
5. Costo: el costo de referencia agregó entre 160 y 230 tokens de entrada respecto de 8.6 (Lincoln 13.205 → 13.365; López 15.773 → 16.002). En las dos facturas comparables el costo por consulta de 8.7 quedó entre $0,0437 y $0,0582, en el rango de 8.2 ($0,0448 y $0,0596); en López bajó frente a 8.5 y 8.6 porque Terra dejó de escribir alternativas.

### 46.8 Hallazgos pendientes (informados, no resueltos)
- **Muestra y estabilidad:** una consulta por factura y por variante; no se midió la variabilidad entre corridas ni se probó con facturas nuevas. La verdad de campo salió de lo informado por el operador (no hay evidencia de pantalla en el repositorio).
- **Artículos sin costo de referencia** (recién dados de alta o con costo 0): quedó fuera del alcance. El campo viaja `null` y se espera el comportamiento de 8.6 (alternativas); no se probó.
- **Representatividad del costo:** una actualización masiva incorrecta en la base de desarrollo fijó costos no representativos (529,65 en muchos artículos); el operador los restauró manualmente en HFSQL. Un costo desactualizado o de otra época puede inducir a error a Terra; no hay control en SES.
- **Caché PostgreSQL de artículos desactualizado:** `compras_articulos_cache` sigue con 529,65 en los artículos de 14 renglones de Rojo y 8 de Lincoln. 8.7 no lo usa, pero otros consumidores del caché podrían leerlo. No se investigó ni se corrigió.
- **Vigencia:** un cambio posterior del costo en HFSQL no marca como desactualizada una ejecución 8.7 (sólo se vigilan matching, Pack Compra y modalidad).
- **Comentario desactualizado:** el encabezado de `entradaInterpretacionIntegral.js` dice que la entrada «nunca incluye precios de costo»; ahora es cierto sólo por omisión (la opción `incluirCostoReferencia` lo agrega para 8.7).
- **Fecha de Nanni:** Terra observó que la fecha visible en el PDF parece ser 17/06/2026 y el OCR dice 17/06/2025; no se verificó contra el documento ni se corrigió.
- **Log `modelo: gpt-6-astra`:** la línea `ia_contextual` muestra ese nombre aunque el proveedor y las métricas confirman `gpt-6.1-terra` (ya observado en 45.5; no se investigó).
- **Prueba del frontend que depende de datos locales:** `labo2PieEstructurado.test.mjs` («Nanni (ejecución guardada)…») lee del almacén local (`~/.ses-compras/…`) la ejecución **más reciente** guardada para el documento de Nanni. Al guardar la ejecución 8.7 de la regresión (`6a19146d…`) ese registro cambió y la prueba falla (`Cannot read properties of undefined (reading 'etiqueta')`, línea 170): antes de las pruebas reales pasaba 1234/1234 y ahora 1233/1234. Es una dependencia de la prueba con los datos locales (causa identificada por lectura del código; no se corrigió ni se borró la ejecución). Un clon limpio la omite (`t.skip`).
- **Scripts de las pruebas reales** (preparación y consulta con tope de llamadas) vivieron en la carpeta temporal de la sesión y **no están versionados**.
- **8.4 a 8.6** quedan como variantes experimentales seleccionables para comparación; falta decidir su retención. No hay pruebas de pantalla automatizadas del selector ni de la selección de modalidad.
- **Decisión pendiente:** si, y con qué muestra y auditoría, 8.7 reemplazaría a 8.2 como habitual. Requeriría una decisión expresa del responsable.

### 46.9 Archivos y pruebas
| Archivo | Función |
| --- | --- |
| `backend/src/domain/laboratorioIa/promptsLaboratorio2FiscalModalidad.js`, `…Orientativa.js`, `…Orientativa2.js`, `…Orientativa3.js` | Prompts 8.4, 8.5, 8.6 y 8.7 (derivados por texto exacto). |
| `backend/src/domain/laboratorioIa/entradaModalidadLaboratorio2.js` | Entrada con modalidad como dato dado (8.4) y vigencia por modalidad. |
| `backend/src/domain/laboratorioIa/entradaOrientativaLaboratorio2.js` | Entrada con modalidad orientativa (8.5, 8.6 y 8.7). |
| `backend/src/domain/laboratorioIa/entradaInterpretacionIntegral.js`, `backend/src/services/laboratorioIaInterpretacionService.js` | Opción `incluirCostoReferencia` (apagada por omisión). |
| `backend/src/services/laboratorio2Service.js`, `laboratorio2HidratacionService.js` | Registro de familias, huellas y contratos (el de 8.2), modalidad seleccionada y vigencia. |
| `frontend/src/components/labo2/` (`Labo2Page.jsx`, `labo2Estado.js`, `revisionLabo2Persistencia.js`) | Opciones experimentales del selector, selección Unidades/Packs/Mixto y rotulado. |
| `backend/tests/laboratorio2Modalidad.test.mjs`, `laboratorio2Orientativa.test.mjs`, `laboratorio2Orientativa2.test.mjs`, `laboratorio2Orientativa3.test.mjs` | 14, 10, 5 y 6 pruebas con OpenAI simulado. |

Pruebas: 8.4 a 8.7 con OpenAI simulado, incluida la demostración de que la única diferencia textual 8.5→8.6 es el bloque aprobado y la única 8.6→8.7 es la viñeta aprobada, que las demás familias no reciben el costo y que 8.2, 8.4, 8.5, 8.6 y PROMPT_8 no cambian de huella. La preparación y las consultas reales se hicieron fuera del repositorio, con tope de llamadas y sin registrar comprobantes. Los 4 fallos de pruebas conocidos del backend (nombre de proveedor en archivos de `scripts/experimentos` y tres de aislamiento PostgreSQL) no cambiaron.

## 47. Laboratorio 2 — PROMPT_8.8: interpretación autónoma de cantidades, sin orientación de modalidad (24/11/2026)

Esta sección documenta **PROMPT_8.8** (`LABORATORIO_2_PROMPT_8_8_FISCAL_AUTONOMA_1`, familia `FISCAL_AUTONOMA_1`), una variante **experimental** derivada de PROMPT_8.7. **PROMPT_8.8 se mantiene como variante experimental y PROMPT_8.2 sigue siendo la interpretación habitual; no se activó 8.8 como habitual.** *(Actualización del 24/11/2026: tras las pruebas visuales se decidió consolidar 8.8 como habitual; ver la sección 49. El texto de esta sección describe el estado al finalizar el experimento.)* PROMPT_8.7 y las versiones anteriores se conservan íntegras. El experimento se da por satisfactorio en cuanto a la interpretación autónoma de cantidades; las diferencias fiscales y de representación de 47.7 quedan **sin calificar como inocuas** hasta verificar su efecto funcional.

### 47.1 Hipótesis del operador y su validación experimental
- **Hipótesis (operador):** proporcionando el documento, los artículos vinculados, el Pack Compra y el precio de costo unitario de referencia de HFSQL, Terra puede interpretar autónomamente las cantidades físicas **sin que el operador indique antes UNIDADES, PACKS o MIXTO**.
- **Validación experimental:** en las siete facturas evaluadas (López, Lincoln, Rojo 86372, Nanni, Rojo 87250, BaiDist y Trafigura) Terra interpretó las cantidades físicas y los costos unitarios igual que PROMPT_8.7 en **76 de los 77 renglones de artículo**; el renglón restante (Rojo 86372, renglón 11) difiere en el valor principal, a favor de 8.8. De los 2 conceptos comerciales, el flete de Trafigura difiere (47.7). Todo sin recibir ninguna orientación de modalidad documental, general ni por renglón, explícita ni derivada del Pack Compra. En Rojo 86372, renglón 11, 8.8 informó como valor principal la lectura que el operador confirmó (6 unidades físicas a $983,223333), mientras que 8.7 la dejaba sólo como alternativa.
- Principio metodológico de 46.2 (investigar qué información usa el operador humano): la hipótesis es una continuación de ese principio. Con el costo de referencia, la modalidad previa se vuelve innecesaria en las facturas evaluadas.

### 47.2 Qué es PROMPT_8.8 y qué cambió
- **Prompt (SHA-256 `7caaa4aa…8932`):** texto exacto de PROMPT_8.7 **menos una oración**, la que PROMPT_8.5 agregó para anunciar la orientación de modalidad («Entre ellos puede venir la modalidad con que el operador anticipa que se expresan las cantidades impresas… rige lo definido para alternativasCantidad»; 473 caracteres). Quitarla de 8.7 da exactamente 8.8, y 8.8 coincide con la derivación independiente «PROMPT_8.2 + el bloque aprobado de 8.6 + la viñeta aprobada de 8.7». Se conservan la viñeta del costo de referencia, el bloque de `alternativasCantidad` de 8.6 y el Pack Compra como «dato dado». Mismo contrato de 8.2 (`e9723710…1148`).
- **Entrada enviada a Terra:** la de 8.7 **sin `sugerenciasSES`** (que en 8.7 llevaba la selección del operador y las sugerencias por renglón). `modoFacturacion` y `unidadesPorPackConfirmadas` quedan en `null` por renglón, sin `modoFacturacionGeneral` ni `modalidadHabitualProveedor`. Se conservan el artículo vinculado, el Pack Compra confirmado (`packCompraConfirmadoRevision`), el costo de referencia de la ficha viva de HFSQL y los datos maestros. Comprobado con datos reales (sin IA) en las siete facturas: la única ruta distinta respecto de la entrada de 8.7 es `/sugerenciasSES`, y ningún texto de orientación (sugerencias, `PRESENTACION`, `UNIDAD_FISICA`, `DERIVADA_DEL_PACKCOMPRA`, etc.) llega a Terra. La entrada es entre 347 y 797 tokens más corta que la de 8.7 según la factura.
- **Sin modalidad:** 8.8 no pide ni lee el archivo de modalidad documental, no guarda `modoDocumental` en la ejecución y rechaza el contexto comercial del proveedor (`CONTEXTO_COMERCIAL_NO_ADMITIDO`). No se modificó el circuito habitual ni el selector de modalidad de las variantes 8.4 a 8.7.
- **Archivos:** `backend/src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonoma.js` (prompt), `entradaAutonomaLaboratorio2.js` (entrada), `backend/tests/laboratorio2Autonoma.test.mjs` (7 pruebas con OpenAI simulado), el registro de familia/huella/contrato en `laboratorio2Service.js`, el reconocimiento de la familia en `laboratorio2HidratacionService.js`, y en el frontend la opción experimental del selector (sin selección de modalidad ni contexto comercial), su rótulo y dos pruebas ajustadas.
- **Pruebas locales:** diferencia textual y huellas; entrada pura con una entrada de partida que trae todas las fuentes de orientación; preparación sin modalidad (8.7 no se prepara sin ella y 8.8 sí) y entrada idéntica a la de 8.7 salvo `sugerenciasSES`, para UNIDADES, PACKS y MIXTO; las demás familias no cambian; la consulta envía lo que guarda, y una modalidad guardada después no la desactualiza; y el mecanismo de alternativas con la elección de Review.

### 47.3 Evidencia real: siete facturas (una consulta por factura, Terra Low `gpt-6.1-terra`/`low`)
Mismos documentos, matching, Pack Compra y costos de referencia que en las pruebas de 8.7. Ejecuciones 8.8 y, entre paréntesis, las de 8.7 (sección 46).

| Factura | Ejecución 8.8 | Cantidades y costos frente a 8.7 | Alternativas | Diferencia con el total | Costo y tiempo 8.8 (8.7) | Tokens 8.8 (entrada + salida) |
| --- | --- | --- | --- | --- | --- | --- |
| López 2169 (UNIDADES en 8.7) | `d90155d3…` | 18/18 iguales | 0 | $0,00 | $0,0561 · 94,1 s ($0,0582 · 97,2 s) | 15.205 + 8.180 |
| Lincoln 254179 (PACKS en 8.7) | `b4090a67…` | 11/11 iguales (18 y 6 en los renglones 10 y 11) | 0 | $0,00 | $0,0368 · 56,9 s ($0,0437 · 71,3 s) | 12.768 + 4.806 |
| Rojo 86372 (UNIDADES en 8.7) | `d0640401…` | 17/18 iguales; el renglón 11 difiere en el valor principal (6 × $983,223333, el confirmado por el operador; 8.7: 1 × $5.899,34) | 1 (renglón 11, justificada) | $0,00 | $0,0431 · 68,0 s ($0,0450 · 71,2 s) | 13.933 + 5.824 |
| Nanni 121648 (UNIDADES en 8.7) | `3571b096…` | 13/13 iguales | 0 | $0,00 | $0,0447 · 71,5 s ($0,0470 · 74,5 s) | 14.037 + 6.130 |
| Rojo 87250 (PACKS en 8.7) | `2173bcd4…` | 9/9 iguales | 0 | $0,00 | $0,0296 · 43,1 s ($0,0370 · 58,0 s) | 12.021 + 3.516 |
| BaiDist 44198 (UNIDADES en 8.7) | `f6774151…` | 6/6 iguales | 0 | $0,00 | $0,0315 · 49,1 s ($0,0276 · 38,2 s) | 11.004 + 4.103 |
| Trafigura 197635 (UNIDADES en 8.7) | `676a0684…` | 3/3 artículos iguales (el flete: ver 47.7) | 0 | $0,00 | $0,0276 · 44,1 s ($0,0282 · 45,2 s) | 8.929 + 3.725 |

Costo total de las siete: $0,2694 (8.7: $0,2867). Los comprobantes no se registraron. La clasificación de renglones (artículo o concepto comercial) coincidió con la de 8.7 en las siete.

### 47.4 Cómo determinó Terra las cantidades sin modalidad
- **López:** apoyándose en el precio y en la referencia de SES: «Se interpretan 18 unidades individuales; el precio y la referencia SES respaldan esa lectura. El costo surge del neto dividido por 18.» Observación: «La presentación confirmada indica paquetes de 6 o 12, pero no establece que la cantidad facturada cuente paquetes. Los precios y las referencias SES respaldan cantidades en unidades individuales.»
- **Lincoln:** por la aritmética de los importes y la presentación: «La cantidad 0.018 corresponde económicamente a 18 latas, tres cuartos de la presentación de 24…»; observación: «Las cantidades 0.018 y 0.006 se interpretan como 18 y 6 latas por su coherencia con los importes y la presentación de 24.»
- **Rojo 86372:** «El operador confirmó presentación de compra 1, pero no indicó modo de facturación; las descripciones y precios permiten interpretar como presentaciones los renglones que indican múltiplos.» Renglón 11: «Se interpreta una presentación de seis botellas; el costo de referencia respalda contar botellas individuales.» Con alternativas UNIDADES_FISICAS 6 × $983,223333 y PACKS 1 × $5.899,34, y la incertidumbre «confirmar si su unidad de stock es el pack o la botella» (justificada, confirmada por el operador).
- **Nanni:** «La presentación de compra confirmada es una unidad; la cantidad impresa y los costos de referencia respaldan tomar unidades individuales.» **BaiDist:** «La presentación confirmada es de una unidad por pack; se toma UND como cantidad física.»
- **El costo de referencia no sustituyó al documental** en ningún caso: por ejemplo, BaiDist renglón 6 (referencia $424,53, documento $697,23) y Rojo 86372 renglón 3 conservaron el costo del documento.

### 47.5 Mecanismo de alternativas e incertidumbres
Se conserva intacto: en las siete facturas hubo **una sola alternativa de cantidad** (Rojo 86372, renglón 11), justificada porque realmente no se puede resolver con el documento (el operador confirmó que SES administra el artículo 13382 por botella individual). No hubo alternativas innecesarias (8.5 y 8.6 declaraban 18 en López). Las incertidumbres de descripción o capacidad (Nanni renglón 8; Rojo 86372 renglón 7) y el total no impreso de Nanni son justificadas y no son de cantidad.

### 47.6 Conclusiones y simplificación funcional posible
1. En las facturas evaluadas la **modalidad documental previa (Unidades, Packs o Mixto) deja de ser necesaria**: con el documento, los artículos vinculados, el Pack Compra y el costo de referencia, Terra la deduce y se aparta de una orientación incorrecta cuando la evidencia lo indica (como ya hizo 8.7 en Rojo 86372).
2. El enfoque **permitiría simplificar**: sin pantalla de selección de modalidad ni archivo de modalidad por documento; sin vigencia por modalidad (`MODALIDAD_CAMBIADA`) ni rechazo del contexto comercial; un paso menos antes de consultar; y una entrada más corta (menos tokens). **No se implementó ninguna de esas simplificaciones**: sólo se registra la posibilidad. Las variantes 8.4 a 8.7 conservan su selector.
3. El mecanismo de alternativas de 8.2 conserva su valor ante incertidumbres genuinas.
4. Sigue valiendo el principio de 46.2: dar a la IA la información que usa el operador (el costo de referencia) fue más eficaz que restringir su razonamiento.

### 47.7 Diferencias fiscales y de representación detectadas (estado al finalizar el experimento 8.8)
Al finalizar las consultas de 8.8 todavía no se calificaban como inocuas y su efecto funcional no se había verificado. La auditoría posterior de hidratación cerró esa etapa y detectó además el defecto de identidad del proveedor documentado y corregido en la sección 48. Ninguna de las diferencias enumeradas toca cantidades, costos unitarios ni totales, y la diferencia con el total fue $0,00 en las siete. Comparadas con 8.7:
- **López:** `impuestosInternos` (ICL/ITC, IDC y otros) con importe `null` y origen INCIERTO; la verificación SES los marca `NO_INFORMADO` sin hallazgos. En 8.2, 8.4 a 8.7 y PROMPT_8 venían como `0` inferido. No se verificó cómo los recibe NuevoComprobante.
- **Lincoln:** la percepción «PER. 5329» ($4.016,46) vino como `PERCEPCION_IVA` en vez de `OTRO_TRIBUTO` (misma inestabilidad de clase ya registrada en 45.5); el importe no cambió.
- **Rojo 86372:** 8.8 declara la suma de netos de renglones en $255.057,15 y ya no la diferencia de $4,00 que declaraba 8.7 ($255.061,15). La suma de los `netoLinea` de ambas respuestas es $255.057,15, por lo que la cifra de 8.7 no coincidía con sus propios renglones; **no se pudo confirmar contra la factura** cuál es la suma impresa (corrige lo dicho en 46.6). La diferencia de $1,00 en el IVA de la línea 5 que informa la verificación SES es igual en 8.7 y 8.8.
- **Rojo 87250:** los netos no gravado y exento vienen `null` (8.7: `0`) con la incertidumbre «El pie no discrimina importes de neto no gravado ni exento», y tres conceptos del pie (los dos «SUBTOTAL» clasificados `NETO_GRAVADO`, de $129.057,91 y $0,00, y el IVA 10,50 % de $0,00) pasan de `NO_REGISTRAR` a `REGISTRAR`. En 8.7 el neto figuraba como incluido en los renglones. La verificación SES no marca hallazgos; **no se verificó su efecto sobre NuevoComprobante** (riesgo a descartar: registrar el neto además de los renglones).
- **Trafigura:** el flete (renglón 1, `CONCEPTO_COMERCIAL`, neto $2.764.628,80) vino con cantidad 0 y costo 0 (8.7: 45.772 km × $60,40). Por lectura del adaptador (`adaptadorLaboratorio2Comprobante.js`, líneas 456 a 460) el concepto toma la cantidad del renglón impreso, por lo que no afectaría el DTO; **no se ejecutó** para confirmarlo.
- **Nanni:** Terra informó `diferenciaConTotal` en `null` (8.7: `0.00`) porque el total es la suma de lo visible; la verificación SES calcula $0,00. Persiste la observación de la fecha (PDF 17/06/2026 frente a OCR 2025), sin verificar. Una incertidumbre de renglón menos que 8.7 (la del renglón 6).
- Las verificaciones de SES de las cuatro facturas de regresión mostraron las mismas cifras que las respuestas de 8.7 (no se pudo recalcular la verificación de 8.7: la ejecución vigente de cada documento es ahora la de 8.8).

### 47.8 Limitaciones de la muestra y casos pendientes de evaluar
- Siete facturas de cinco proveedores, **una consulta por factura y por variante**: no se midió la estabilidad entre corridas. Sólo Rojo 86372 fue verificada por el operador contra la factura original; en las demás se comparó con las interpretaciones previas exitosas.
- Las facturas evaluadas vienen de la empresa de pruebas; todas con costos de referencia restaurados por el operador. **Pendientes:** artículos sin costo de referencia (recién dados de alta o con costo 0), costos de referencia no representativos o de otra época, artículos con Pack Compra distinto de 1 sin referencia, facturas MIXTAS con muchos renglones y proveedores no evaluados.
- La verificación funcional de las diferencias de 47.7 se realizó en la auditoría posterior de hidratación; el defecto accionable que requirió corrección fue la reidentificación del proveedor de Lincoln (sección 48).
- Una prueba del frontend (`labo2PieEstructurado`, «Nanni (ejecución guardada)») depende de la ejecución local más reciente de Nanni y sigue fallando por las ejecuciones guardadas (46.8).
- Decisión pendiente: si 8.8 reemplazaría a 8.2 como habitual, y si se retiraría la selección de modalidad. Requiere más muestra, estabilidad medida, la verificación de 47.7 y una decisión expresa del responsable.

## 48. Laboratorio 2 — identidad SES del proveedor durante la hidratación (24/11/2026)

La auditoría de hidratación de las ejecuciones guardadas de PROMPT_8.8 detectó con **Lincoln A 0004-00254179** un defecto independiente de la interpretación económica: el documento ya estaba asociado al proveedor SES 149 y la ejecución conservaba esa identidad, pero la hidratación volvía a resolver el proveedor a partir del CUIT extraído por OCR. Como ese CUIT era incorrecto, una inferencia documental transitoria podía sustituir o hacer aparecer como incompatible una identidad SES que ya había sido confirmada.

### 48.1 Regla funcional y procedencia

- La identidad SES establecida tiene prioridad sobre el CUIT observado: primero la asociación persistida del documento (`compras_documentos.proveedor_id`) y la identidad conservada por la ejecución (`documento.proveedorId`). El CUIT es exclusivamente un fallback cuando ninguna de esas fuentes aporta identidad.
- El contexto distingue ahora `proveedorOrigen: PERSISTIDO` de `proveedorOrigen: INFERIDO_POR_CUIT`; usa `null` cuando no resuelve proveedor. La inferencia por CUIT sigue disponible como dato temporal para los consumidores existentes, pero no se considera una identidad documental confirmada ni se persiste por este circuito.
- Una inferencia temporal no participa en la comparación con la ejecución. Por lo tanto, si el contexto infiere 777 por el CUIT OCR pero la ejecución conserva 149, se hidrata con 149 y no se genera una incompatibilidad artificial.
- Si el documento tiene un proveedor realmente persistido y es distinto del proveedor conservado por la ejecución, la incompatibilidad es real y bloquea con HTTP 409 (`LABO2_PROVEEDOR_INCOMPATIBLE`); no se elige silenciosamente ninguno de los dos.
- Antes de usar una identidad establecida, SES valida que el proveedor exista y esté activo. Un proveedor inexistente o inactivo bloquea con 409 y no habilita el fallback hacia otro CUIT. La búsqueda por CUIT sólo se ejecuta sin identidad SES establecida y conserva la exigencia de una coincidencia única.

La corrección queda acotada a la hidratación de Laboratorio 2. No modifica PROMPT_8.8, sus contratos, las ejecuciones guardadas, NuevoComprobante ni el circuito de identificación de Review V2.

### 48.2 Pruebas y auditoría final

Las pruebas incorporadas reproducen el caso de Lincoln con proveedor 149 persistido, ejecución 149 y CUIT mal leído; también reproducen el hallazgo P1 que motivó la corrección: documento sin proveedor persistido, ejecución 149 y contexto real que infiere temporalmente 777. En ambos casos se conserva 149. Como control negativo, documento 777 realmente persistido frente a ejecución 149 continúa bloqueando.

Resultados de la auditoría final, sin consultas a Terra ni registro de comprobantes:

- pruebas focalizadas de identidad, contexto e hidratación: **44/44 aprobadas**;
- familia completa `backend/tests/laboratorio2*.test.mjs`: **354 pruebas, 353 aprobadas, 1 omitida y 0 fallidas**;
- `git diff --check`: sin errores;
- compatibilidad: `proveedorOrigen` es aditivo, no cambia la forma previa de `documento.proveedor` y ningún consumidor anterior depende de ese campo.

**Dictamen:** corrección apta para consolidarse; sin defectos bloqueantes. Se mantienen válidos los aspectos satisfactorios de la auditoría previa: recuperación de Lincoln con proveedor SES 149, prioridad de la identidad establecida, validación de existencia y vigencia, fallback restringido y tratamiento existente de los errores 409.

### 48.3 Alcance de Nanni

El operador confirmó que la factura de Nanni está incompleta por un problema de captura documental. Se excluye como caso de prueba E2E completo: el total inferido y `diferenciaConTotal: null` no demuestran una hidratación integral contra el documento original. Esta exclusión **no modifica** el bloqueo vigente por ausencia de total documental ni recalifica el comportamiento de PROMPT_8.8 en los demás comprobantes.

## 49. Laboratorio 2 — PROMPT_8.8 como interpretación habitual (24/11/2026)

El 24/11/2026 el responsable decidió **consolidar PROMPT_8.8 (`FISCAL_AUTONOMA_1`) como la interpretación habitual y predeterminada de Laboratorio 2, en reemplazo de PROMPT_8.2** (`FISCAL_INCERTIDUMBRE_1`). La implementación fue revisada por una **auditoría independiente de Codex con dictamen APROBADO CON OBSERVACIONES** (49.6). El contenido de PROMPT_8.8 (SHA-256 `7caaa4aa…8932`), los contratos, las verificaciones de SES, la hidratación, Review, NuevoComprobante, el OCR, el matching y el Pack Compra no se modificaron.

### 49.1 Evidencia que sustenta la decisión
- **Interpretación económica** (sección 47): siete facturas con una consulta cada una (López, Lincoln, Rojo 86372 y 87250, Nanni, BaiDist y Trafigura); mismas cantidades y costos que 8.7, una sola alternativa de cantidad justificada (Rojo 86372, renglón 11) y diferencia con el total de $0,00.
- **Pruebas visuales por interfaz** (resultado informado por el responsable; el repositorio no guarda capturas): se verificaron hasta NuevoComprobante, sin registrar, las facturas Mayorista López 0006-00002169, Lincoln 0004-00254179, Rojo 0002-00086372, Rojo 0002-00087250, BaiDist 0013-00044198 y Trafigura 01111-00197635. **Las seis hidrataciones fueron satisfactorias.** Trafigura presentó una diferencia documental de $0,01 que SES advirtió correctamente.
- **Nanni 00056-00121648 queda excluida de esta validación**: la captura es incompleta, sin total impreso visible (48.3). No se la usa como evidencia ni a favor ni en contra.
- **Identidad del proveedor** (sección 48): la auditoría de 8.8 detectó y corrigió la pérdida del proveedor SES 149 de Lincoln por un CUIT mal leído; esa corrección es previa y forma parte de lo validado.

### 49.2 Qué cambió
- **Backend** (`backend/src/services/laboratorio2Service.js`): `FAMILIA_HABITUAL_LABORATORIO_2` pasa de `FISCAL_INCERTIDUMBRE_1` a `FISCAL_AUTONOMA_1`. Sin familia (o con familia vacía) la preparación y la consulta usan PROMPT_8.8: no piden ni leen la modalidad documental, envían el costo de referencia de HFSQL y rechazan el contexto comercial del proveedor (`CONTEXTO_COMERCIAL_NO_ADMITIDO`), como ya hacía 8.8 al elegirse explícitamente. `PROMPT_8.2` y todas las familias anteriores siguen siendo válidas y seleccionables de forma explícita, con sus prompts, contratos, huellas y ejecuciones guardadas. Se actualizó el comentario de `promptsLaboratorio2FiscalAutonoma.js` (sin tocar el texto del prompt ni su huella).
- **Frontend**: `FAMILIA_HABITUAL` (`labo2Estado.js`) y `FAMILIA_HABITUAL_LABO2` (`services/laboratorio2Service.js`) pasan a `FISCAL_AUTONOMA_1`. La pantalla de Laboratorio 2 arranca con esa opción, que es la primera de la lista y se rotula «Fiscal autónoma con costo de referencia SES (PROMPT_8.8, habitual)»; PROMPT_8.2 pasa a «(PROMPT_8.2, anterior)». Se retiraron el aviso «Variante experimental (PROMPT_8.8)» y el rótulo «sin modalidad, experimental» del botón, que dejaron de ser ciertos; las ejecuciones guardadas con 8.8 se rotulan «Fiscal autónoma con costo de referencia SES (PROMPT_8.8)». Las variantes 8.4 a 8.7 conservan su marca «experimental» y su selector de modalidad; 8.8 y 8.2 no muestran el contexto comercial.
- **Pruebas**: se actualizaron las que fijaban a 8.2 como predeterminada (backend: `laboratorio2Modalidad`, `Orientativa`, `Orientativa2`, `Orientativa3`, `Autonoma`, `FiscalClasificado`, `FiscalExperimental`, `FiscalIncertidumbre` y `CatalogosTributarios`; frontend: `labo2InterpretacionExperimental`, `labo2FiscalClasificado`, `labo2FiscalIncertidumbre` y `labo2ContextoComercial`). Donde una prueba usaba la habitual para comprobar 8.2, ahora elige 8.2 de forma explícita. Se agregó una prueba de que, sin familia, la preparación y la consulta usan 8.8 (sin modalidad, con costo de referencia, rechazando el contexto comercial) y de que las anteriores siguen seleccionables.

### 49.3 Qué se conserva y cómo volver atrás
- Todas las versiones de prompts, sus contratos y huellas, y las ejecuciones guardadas (incluidas las de 8.2) se conservan; la hidratación sigue aceptando las ejecuciones de cualquier familia (la vigente de un documento es la más reciente).
- Volver a PROMPT_8.2 como predeterminada requiere cambiar `FAMILIA_HABITUAL_LABORATORIO_2` (backend) y `FAMILIA_HABITUAL` / `FAMILIA_HABITUAL_LABO2` (frontend); mientras tanto cualquier operador puede elegir 8.2 en el selector.
- La habitual envía a Terra el costo de referencia de HFSQL de cada artículo, igual que 8.7 y 8.8; la preparación depende de la ficha de WinDev (como ya dependía para el maestro).

### 49.4 Limitaciones de la validación
- **No se evaluó la registración definitiva**: las pruebas llegaron a NuevoComprobante sin registrar ninguna factura.
- **No se evaluó la repetibilidad**: una consulta por factura; no se midió la variabilidad entre corridas.
- **No se evaluó el comportamiento ante costos de referencia ausentes o no representativos** (artículos recién dados de alta, costo 0, costos de otra época): sin ese dato se espera el comportamiento de PROMPT_8.6 (alternativas), no probado. Los costos de las pruebas fueron restaurados manualmente por el operador tras una actualización masiva incorrecta en la base de desarrollo.
- Muestra: cinco proveedores y seis facturas con evidencia visual (Nanni excluida); la verdad de campo es la informada por el responsable (la interpretación de Rojo 86372 fue verificada contra la factura original).
- No se verificó visualmente cada una de las diferencias fiscales y de representación de 47.7; el responsable informa que las seis hidrataciones fueron satisfactorias y que SES advirtió correctamente el $0,01 de Trafigura, pero el detalle de esas verificaciones no está registrado.

### 49.5 Hallazgos pendientes (informados, no resueltos)
- **Experimento PROMPT_8.3 (catálogos tributarios, suspendido):** su servicio parte de una ejecución completada de PROMPT_8.2 como referencia (45.1). Con 8.8 habitual, los documentos nuevos tendrán ejecuciones 8.8 y no 8.2; no se verificó cómo se comportaría 8.3 sobre una referencia 8.8. No está integrado ni en el selector.
- **Variantes 8.4 a 8.7 y su selección de modalidad:** siguen disponibles en el selector. Falta decidir su retención y si se retira la selección de modalidad (47.6) ahora que 8.8 es la habitual.
- **Origen del adaptador:** las ejecuciones con el contrato de 8.2 (8.2 a 8.8) siguen identificándose con el origen `LABORATORIO_2_FISCAL_INCERTIDUMBRE_1` en el DTO hacia NuevoComprobante; no se cambió (la hidratación está fuera de alcance).
- **Prueba del frontend que depende de datos locales** (`labo2PieEstructurado`, «Nanni (ejecución guardada)»): sigue fallando en esta máquina por las ejecuciones guardadas de Nanni (46.8).
- **Fallos conocidos del backend** (nombres de proveedor en archivos de `scripts/experimentos` y tres de aislamiento PostgreSQL): sin cambios.
- **Comentarios y textos históricos:** varios comentarios de código y la documentación de las secciones 43 a 47 describen a PROMPT_8.2 como la habitual en su fecha; son históricos. El encabezado de `entradaInterpretacionIntegral.js` («nunca incluye precios de costo») sigue desactualizado (46.8).
- **Diferencias de 47.7** (impuestos internos `null`, clase de PER. 5329, suma de netos, neto `REGISTRAR` en el pie, flete con cantidad 0, `diferenciaConTotal` `null`): al consolidar 8.8 todavía no se habían verificado funcionalmente caso por caso. La ronda posterior cerró satisfactoriamente la interpretación y la hidratación observadas, sin convertir esa muestra en una validación universal (sección 50).
- **Costos de referencia y caché PostgreSQL desactualizado**, vigencia ante cambios de costo y artículos sin costo (46.8).

### 49.6 Auditoría independiente de Codex

Codex auditó la implementación de la consolidación y emitió el dictamen **APROBADO CON OBSERVACIONES**: **sin hallazgos bloqueantes y sin regresiones atribuibles a la implementación**. El responsable autorizó entonces el commit de consolidación.

**Limitaciones de esta auditoría y de la validación** (no se amplían ni se resuelven en este cierre):

- La auditoría no sustituye las pruebas que siguen sin hacerse: registración definitiva de una factura originada en Laboratorio 2, repetibilidad de las respuestas y comportamiento ante costos de referencia ausentes o no representativos (49.4).
- La evidencia visual de las seis hidrataciones es la informada por el responsable; el repositorio no guarda capturas. Nanni queda fuera por captura incompleta.
- Las observaciones no bloqueantes de la auditoría y los hallazgos de 49.5 permanecen **pendientes, sin resolver**; este cierre sólo sincroniza la documentación (contradicciones de Continuidad y un importe dañado en Estado-Actual) y no introduce modificaciones funcionales.
- Los dos archivos de prueba antiguos que importan scripts de una carpeta ignorada (`laboratorio2EconomicaV2.test.mjs` y `ocrLivianoTerra.test.mjs`) siguen sin versionar y no forman parte del commit.

## 50. Laboratorio 2 — cierre de la ronda de pruebas funcionales con PROMPT_8.8 (25/11/2026)

El responsable cerró como **satisfactoria** la ronda funcional de Laboratorio 2 con PROMPT_8.8 (`FISCAL_AUTONOMA_1`) en sus dos alcances efectivamente observados: la interpretación económica de Terra y la hidratación del DTO en NuevoComprobante. Esta decisión conserva PROMPT_8.8 como interpretación habitual y no modifica el prompt, los contratos, la verificación SES, el OCR, el matching, PackCompra, Review ni NuevoComprobante.

### 50.1 Resultado funcional y límite de la evidencia

- **Interpretación económica:** el operador consideró satisfactorios los valores interpretados en los comprobantes que pudieron completar el recorrido.
- **Hidratación de NuevoComprobante:** la llegada a la pantalla, la identidad del proveedor, los renglones y la representación fiscal fueron satisfactorias en la ronda informada por el operador.
- **Hidratación no equivale a registración:** estas pruebas terminaron en NuevoComprobante. No se ejecutó la registración definitiva, por lo que no validan escrituras en PostgreSQL o HFSQL, actualización de costo o stock, persistencia efectiva de PackCompra, cierre del documento como `PROCESADO` ni efectos idempotentes de la operación remota.
- **Naturaleza de la evidencia:** los resultados de pantalla son informados por el operador; el repositorio conserva ejecuciones y pruebas automatizadas, pero no capturas de esta ronda. La muestra no demuestra exactitud universal, repetibilidad entre consultas ni comportamiento ante costos de referencia ausentes o no representativos.

### 50.2 Giuseppe de la Toscana — Flynn Paff

En la factura A **0026-00073210**, ejecución PROMPT_8.8 `1aa9a115-263b-4925-8fe1-e36d113aa9b8`, Terra resolvió como valor principal **12 unidades físicas** en cada uno de los renglones 9, 10 y 11 de Flynn Paff, con costo unitario físico `$443,029167` sobre un neto de `$5.316,35` por renglón. La entrada incluía cantidad impresa `1`, la leyenda `(12)`, PackCompra confirmado `12` y costos de referencia `$569,00` para Tutti Frutti (artículo SES 13387) y `$529,65` para Banana y Frutilla.

Terra también ofreció la alternativa de una sola unidad física a `$5.316,35`. La investigación concluyó que la entrada contenía evidencia suficiente para preferir las 12 unidades: la alternativa unitaria implicaba un costo entre 9,34 y 10,04 veces superior al costo de referencia. El operador confirmó las 12 unidades y aceptó que las alternativas fueron un **exceso de cautela**, no una interpretación principal incorrecta ni una carencia material de contexto. Se acepta el comportamiento y **no se modifica PROMPT_8.8**.

### 50.3 Documentos incompletos

- **Nanni:** la captura no contiene evidencia documental completa; permanece excluida como caso E2E y no se relaja el bloqueo por ausencia de total documental.
- **Bastari:** el documento disponible también resultó incompleto y no permitió continuar el recorrido.

Ambos casos se clasifican como limitaciones de la captura de entrada para esta ronda, no como fallos demostrados de interpretación económica ni de hidratación. No se usan como evidencia E2E satisfactoria ni desfavorable.

### 50.4 Cierre y continuidad

La etapa de pruebas funcionales de PROMPT_8.8 queda cerrada con resultado favorable dentro del alcance anterior. Permanece explícitamente pendiente, como etapa separada que requerirá autorización propia, la primera registración definitiva de un comprobante originado en Laboratorio 2.

El próximo bloque será exclusivamente el **diseño funcional previo y la posterior limpieza/mejora UI/UX de Laboratorio 2 y Review**. No se inicia ninguna modificación de interfaz hasta acordar ese diseño; los pendientes económicos, fiscales y arquitectónicos conservados en esta investigación quedan fuera de ese bloque salvo decisión expresa posterior.
