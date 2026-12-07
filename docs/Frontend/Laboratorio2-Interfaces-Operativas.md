# SES Compras — Interfaces operativas de preparación y revisión de facturas con IA

**Estado:** reserva exclusiva, backend de persistencia anticipada y pantalla de Preparación de factura implementados y validados con una prueba E2E real (Lincoln 0004-00254179, 27/11/2026); Revisión de factura y activación desde la bandeja pendientes

**Fecha:** 28/11/2026

**Punto de corte:** commit `3c9e650` (28/11/2026), que consolida la pantalla de Preparación, el gate y procesamiento sin PackCompra, la corrección de reservas, sus pruebas y la documentación. Antecedentes: reserva exclusiva `9b3887b`, backend de matching `5eab3fd` y experimentos sin PackCompra `ad87f5f`

**Alcance:** nuevas interfaces operativas construidas sobre el circuito consolidado de Laboratorio 2, incorporando persistencia anticipada del matching, reserva exclusiva y procesamiento con `PROMPT_8.8_SIN_PACK`; sin modificar OCR, interpretación económica, verificación SES, hidratación ni NuevoComprobante. Las decisiones vigentes que reemplazan a las anteriores están en 8.8; la implementación, la prueba E2E y los pendientes, en la sección 12

## 1. Propósito y límites

La investigación y las pruebas funcionales de Laboratorio 2 con PROMPT_8.8 (`FISCAL_AUTONOMA_1`) están cerradas satisfactoriamente en los alcances de interpretación económica e hidratación de NuevoComprobante. Esta etapa diseña una experiencia operativa más compacta para ingresar facturas mediante IA, trabajando sobre excepciones y conservando visible el documento original.

Están implementadas la reserva exclusiva (8.3 a 8.5), la persistencia anticipada backend (8.1 y 8.2) y, desde el 27/11/2026, la pantalla **Preparación de factura** con su procesamiento sin PackCompra (8.8 y sección 12). La pantalla de **Revisión** y la activación desde la bandeja continúan sin implementar. Nada de esto modifica OCR, interpretación económica, hidratación ni NuevoComprobante, y la pantalla de Preparación sólo consulta a la IA cuando el operador pulsa Procesar factura y el gate lo permite; no registra comprobantes por sí misma.

Las dos nuevas pantallas serán:

1. **Preparación de factura** (implementada el 27/11/2026): identificación y vinculación del artículo SES de cada renglón; el PackCompra no se pide ni se muestra.
2. **Revisión de factura**: control económico y fiscal antes de hidratar NuevoComprobante.

Las palabras «contrato aditivo» de este plan refieren únicamente a las nuevas APIs operativas de reserva y persistencia anticipada del matching. La recuperación de borradores parciales de Review queda fuera del alcance aprobado. No se alteran los contratos de OCR, interpretación económica, verificación SES, hidratación ni NuevoComprobante.

Los nombres son los recomendados para el operador. Evitan «Laboratorio», «Review», nombres de prompts, modelos, tokens y demás vocabulario técnico.

## 2. Decisión permanente: preservar las pantallas originales

Las pantallas actuales se conservan intencionalmente e íntegras:

- `frontend/src/components/labo2/Labo2Page.jsx`;
- `frontend/src/components/labo2/Labo2ReviewPage.jsx`;
- rutas `/documentos-compras/:documentoId/labo-2` y `/documentos-compras/:documentoId/labo-2/review`.

Son una referencia histórica, técnica y funcional de meses de investigación. Permanecerán disponibles para investigaciones, pruebas, comparación de ejecuciones y diagnóstico. **No son código obsoleto ni duplicación accidental.** No podrán eliminarse, renombrarse, moverse ni refactorizarse como parte de tareas futuras de limpieza sin autorización expresa del responsable.

La implementación operativa deberá cumplir estas reglas:

- crear archivos y rutas nuevos;
- no editar las dos páginas originales para extraer componentes o adaptar su presentación;
- reutilizar servicios, adaptadores, contratos, helpers puros y sincronizadores existentes;
- aceptar duplicación presentacional mínima cuando sea necesaria para no intervenir las páginas históricas;
- incluir, en los nuevos archivos y junto a las nuevas rutas, un comentario breve que explique esta preservación deliberada;
- mantener accesibles las rutas originales aunque la bandeja pase a dirigir al circuito operativo.

La protección debe quedar cubierta por pruebas que verifiquen que las rutas y componentes originales siguen declarados.

## 3. Objetivos de experiencia

- Reducir clics y superficie técnica.
- Presentar primero los pendientes; no pedir confirmación de lo que SES ya conoce y conserva vigente.
- Mantener el orden y número de renglón del comprobante.
- Mantener el documento original visible durante la preparación y la revisión.
- Aprovechar el ancho disponible con dos paneles y desplazamiento independiente.
- Permitir revisar y corregir las decisiones que el circuito vigente admite.
- Ocultar prompts, modelos, razonamiento, tokens, JSON, costos de IA, evaluaciones y ejecuciones guardadas.
- Preservar todas las verificaciones, tolerancias, bloqueos y condiciones de continuación existentes.
- Continuar a NuevoComprobante sin registración automática.

En escritorio, el panel del documento ocupará aproximadamente 40–45 % del ancho y el panel operativo el resto. Cada panel tendrá desplazamiento propio. En un ancho insuficiente, ambos paneles podrán apilarse sin eliminar el documento ni sus controles de navegación.

## 4. Diagnóstico de la implementación actual

> **Antecedente histórico.** Este diagnóstico describe la situación **anterior** a la implementación (26/11/2026), que sirvió de base al diseño; «actual», «hoy» y «no existe» se refieren a esa fecha. Desde entonces se implementaron la reserva exclusiva, la persistencia anticipada del matching y la pantalla de Preparación: el estado vigente está en 8.8 y en la sección 12. Lo referido a la pantalla de Revisión operativa sigue pendiente.

### 4.1 Navegación y pantallas

`AppRouter.jsx` declara actualmente:

| Ruta | Componente | Responsabilidad |
| --- | --- | --- |
| `/documentos-compras/:documentoId/labo-2` | `Labo2Page` | Documento, evidencia OCR, matching, PackCompra, opciones experimentales, consulta y ejecuciones |
| `/documentos-compras/:documentoId/labo-2/review` | `Labo2ReviewPage` | DTO, interpretación económica/fiscal, decisiones, confirmación y paso al ingreso |
| `/documentos-compras/:documentoId/labo-2/ingreso` | `IngresoLabo2ComprobantePage` | Reutilización del ingreso actual a NuevoComprobante |

`rutaRegistroDocumento.js` dirige hoy el botón habitual de la bandeja hacia Laboratorio 2 o su Review cuando el circuito está habilitado. Ese punto deberá cambiar recién cuando las dos pantallas operativas estén implementadas y validadas; las rutas históricas no se reemplazarán ni se redirigirán.

### 4.2 Preparación actual

`Labo2Page` orquesta:

- contexto documental mediante `obtenerContextoLaboratorio`;
- PDF mediante `obtenerPdf`;
- candidatos fuzzy mediante `obtenerCandidatos`;
- búsqueda operativa mediante `BuscadorArticulos` y `articulosService.buscarPorId`;
- restauración del matching mediante `hidratarCorrecciones`;
- matching y PackCompra mediante `usePresentacionesLaboratorio`;
- preparación y consulta mediante `prepararLabo2` y `consultarLabo2`;
- versiones experimentales, entrada JSON, métricas, evaluación y ejecuciones guardadas.

El sincronizador `sincronizadorPresentaciones.js` ya aporta una base reutilizable para la nueva UX:

- serializa las mutaciones por renglón;
- bloquea el renglón mientras guarda;
- aplica el cambio local sólo después de la respuesta del servidor;
- reconcilia por GET después de éxito o error;
- deja el estado como desconocido y bloqueado si no puede verificarlo;
- permite reintentar sin inventar un resultado.

Los endpoints existentes no son suficientes para el circuito operativo: sólo guardan confirmaciones experimentales por factura y no escriben HFSQL ni aprendizaje PostgreSQL. La nueva pantalla debe reutilizar el sincronizador y el almacén por factura, pero llamar a una operación backend nueva que confirme coordinadamente la relación proveedor-artículo y PackCompra en HFSQL, el mapping correspondiente en PostgreSQL y el registro vigente de Laboratorio 2. Elegir `Unidades` puede confirmar PackCompra 1; un Pack ×N puede confirmarse con Enter o al perder foco, sin botón Guardar. El renglón debe mostrar `Guardando`, `Guardado`, conflicto o error reconciliado, y sólo quedar compacto cuando el servidor confirme todas las etapas necesarias.

### 4.3 Procesamiento actual

`consultarLabo2` realiza un único POST y el backend usa PROMPT_8.8 cuando no se informa familia. `prepararLabo2` ya devuelve `preparada`, problemas y cantidad de renglones confirmados, por lo que debe seguir siendo la autoridad para habilitar **Procesar factura**.

La página actual impide un segundo clic sólo mediante el estado React `consultando`. No existe un bloqueo backend por documento ni una clave idempotente de consulta. Una segunda pestaña, una reapertura o dos solicitudes casi simultáneas pueden iniciar dos ejecuciones. Esta limitación se trata en la sección 8.

### 4.4 Revisión actual

`Labo2ReviewPage` reutiliza:

- `obtenerFuenteHidratacionLabo2` y `prepararPrecargaLaboratorio2Comprobante` para construir el DTO vigente;
- `aplicarDecisionesReviewLabo2`, `construirVistaReview` y `motivoBloqueoReview` como estado y gates puros;
- el adaptador `crearDtoNuevoComprobanteDesdeLaboratorio2`, sin modificar NuevoComprobante;
- `confirmarInterpretacionLabo2` para ligar decisiones a la ejecución vigente;
- `confirmarRevision` para conservar la confirmación documental;
- la ruta de ingreso existente para hidratar NuevoComprobante.

Las decisiones admitidas hoy son:

- alternativa de cantidad física declarada por Terra;
- identificación de tributo SES y rol;
- clasificación de un importe como IVA cuando corresponde;
- confirmación excepcional de un total calculado;
- proveedor cuando falta una identidad estable;
- confirmaciones documentales de tipo, proveedor y total antes de continuar.

Los valores económicos generales de un renglón no son editables. Cantidad, costo, neto e impuestos provienen de la ejecución guardada, salvo la elección entre alternativas expresamente devueltas por Terra.

### 4.5 Persistencia real de las decisiones del Review

La pantalla actual mantiene las elecciones en estado React y las persiste juntas cuando el operador ejecuta la acción final. El endpoint de confirmación:

- exige que la ejecución sea la vigente;
- liga todas las decisiones a esa ejecución;
- exige que **todas** las incertidumbres de cantidad tengan alternativa elegida;
- invalida funcionalmente esa confirmación cuando existe una ejecución posterior.

Por eso, seleccionar hoy una cantidad o un tributo **no produce un guardado automático inmediato**, y una nueva ejecución no hereda automáticamente decisiones de la anterior. La decisión vigente conserva este comportamiento: no se implementará recuperación de borradores parciales de Review. Las decisiones se persisten juntas mediante la confirmación final existente y una ejecución nueva no hereda las anteriores.

### 4.6 Creación de artículos

`BuscadorArticulos` permite buscar por descripción, código de barras, código de proveedor y Código SES, y Laboratorio 2 permite vincular el resultado. No existe un endpoint Node ni un formulario web para dar de alta artículos; WinDev/HFSQL continúa siendo el maestro y la «Alta Inteligente de Artículos» está documentada como futura y no iniciada.

En consecuencia, la nueva pantalla puede conservar búsqueda y vinculación, pero no puede ofrecer alta web de artículos dentro de este alcance. Si el requisito «creación de artículos» significa una alta desde React, requiere un proyecto funcional separado.

### 4.7 Concurrencia y recuperación actuales

Laboratorio 2 crea una ejecución `INICIADA` antes de invocar `responses.create`, espera la respuesta en el mismo proceso HTTP y luego la guarda como `COMPLETADA` o `FALLIDA`. La solicitud usa `store:false`. El controlador no cancela la tarea cuando el navegador cierra la conexión.

Consecuencias verificadas:

- si se interrumpe sólo la conexión entre navegador y backend, pero Node continúa activo, la consulta sigue ejecutándose y el resultado se persiste antes de intentar responder al cliente;
- si Node se detiene o reinicia durante la consulta, se pierde la espera en curso, la ejecución puede quedar `INICIADA` y no existe reconciliación automática con Terra;
- como la respuesta no se almacena en el proveedor, SES no puede recuperar después el resultado de esa llamada;
- la guarda existente de IA contextual es memoria local del proceso: no coordina pestañas, procesos o instancias y desaparece ante un reinicio;
- las ejecuciones sí se conservan como archivos independientes y la confirmación final de Review queda asociada a una ejecución exacta.

La reserva aprobada debe resolver la exclusión y la recuperación de disponibilidad. No puede, por sí sola, convertir la llamada síncrona actual en un trabajo durable ni recuperar una respuesta perdida por caída del backend.

## 5. Diseño de la pantalla Preparación de factura

### 5.1 Distribución

**Panel izquierdo — Documento original**

- PDF visible durante toda la tarea.
- Navegación y zoom nativos del visor; acción Ampliar conservada.
- Identificación mínima de proveedor y comprobante, sin datos de OCR, prompt o modelo.

**Panel derecho — Artículos y presentaciones**

- encabezado con documento, contador `resueltos / requeridos` y filtro `Todos / Solo pendientes`;
- lista compacta en orden documental;
- número, código, descripción y cantidad impresa;
- artículo SES vinculado (el PackCompra no se pide ni se muestra, ver 8.8);
- conceptos no comerciales visibles en su posición, compactos y sin exigir artículo;
- pendiente destacado; renglón confirmado compacto y editable mediante una acción secundaria;
- selección de artículo mediante candidatos existentes y `BuscadorArticulos`;
- «Usar», «Elegir» o la selección en el buscador **confirman y persisten al instante** la vinculación (persistencia anticipada, sin botón Guardar), usando el sincronizador actual;
- feedback discreto por renglón: guardando, guardado, error o estado desconocido;
- después de resolver, foco o desplazamiento hacia el siguiente pendiente sin cambiar el orden.

No se mostrará la entrada JSON, el selector de interpretación, la imagen directa experimental, contexto comercial, modo documental, modelo, razonamiento, huellas, métricas, evaluaciones ni historial de ejecuciones.

### 5.2 Acción Procesar factura

- única acción principal;
- habilitada sólo cuando todos los renglones requeridos están respaldados por HFSQL, `prepararLabo2` (con la familia sin PackCompra) informa `preparada: true` y no hay mutaciones por renglón pendientes o desconocidas; el gate definitivo lo vuelve a aplicar el servidor;
- llamada sin selección de familia, modelo o contexto comercial, para que el backend use la interpretación habitual PROMPT_8.8;
- durante la llamada: controles mutables deshabilitados, mensaje «Puede demorar más de un minuto» y contador real `mm:ss` basado en tiempo transcurrido;
- sin porcentaje, pasos ficticios ni estimación de finalización;
- ante éxito, diseño final: navegación automática a Revisión de factura **conservando la reserva documental** (pendiente hasta implementar Revisión). Estado vigente: la pantalla informa «Factura procesada», bloquea Procesar factura y los controles de edición y conserva la reserva (guarda contra reprocesamiento, ver 12.3);
- ante error: mensaje accionable y reintento, conservando el matching ya confirmado en el servidor. Un procesamiento fallido no bloquea el reintento.

## 6. Diseño de la pantalla Revisión de factura

### 6.1 Distribución

**Panel izquierdo — Documento original**

- mismo panel visual de Preparación de factura;
- visible mientras se comparan renglones y pie.

**Panel derecho — Revisión económica y fiscal**

- tabla compacta, en orden documental;
- filtro `Todos / Solo pendientes`;
- columnas iniciales: renglón, descripción, artículo SES, cantidad física, costo unitario, neto, impuesto interno e IVA;
- columnas documentales adicionales disponibles desde `Columnas`, sin exponer nombres técnicos;
- una fila destaca incertidumbres, discrepancias y decisiones pendientes;
- las explicaciones quedan accesibles mediante detalle expandible, no como columna permanente extensa.

«Editable» queda limitado, bajo las reglas vigentes, a los controles de decisión ya admitidos: alternativas de cantidad, tributo/rol, clasificación como IVA, total calculado y proveedor faltante. No se habilita edición libre de cantidad, costo, neto o impuestos porque no existe un contrato de corrección económica para esos valores.

### 6.2 Incertidumbres de cantidad

- aparecen dentro del renglón, no en una sección separada;
- muestran todas las alternativas, la propuesta principal de Terra, cantidad física y costo unitario;
- incorporan el costo de referencia SES desde la entrada de la ejecución cuando exista;
- conservan la explicación exacta y las incertidumbres en un detalle accesible;
- elegir una alternativa actualiza inmediatamente la vista y elimina el bloqueo local;
- la alternativa puede cambiarse mientras no se haya continuado al ingreso.

Las elecciones permanecen en el estado de la revisión hasta la confirmación final existente. Esta etapa no incorpora persistencia parcial ni recuperación de borradores de Review.

### 6.3 Tributos

- concepto e importe documental visibles;
- tributo SES y rol sólo cuando la identidad está pendiente o el operador abre una decisión ya tomada;
- selección directa, editable antes de continuar;
- reglas de catálogo, IVA y bloqueo sin cambios;
- ninguna inferencia nueva por nombre, proveedor o texto.

### 6.4 Resumen económico y fiscal

El resumen se ubicará al pie del panel derecho, fijo dentro de ese panel y con posibilidad de contraerse. La tabla tendrá desplazamiento independiente. Mostrará, con valores ya producidos o verificados por el circuito vigente:

| Concepto | Factura | Calculado SES | Diferencia |
| --- | ---: | ---: | ---: |
| Neto gravado y restantes netos aplicables | valor documental disponible | valor SES vigente | diferencia disponible |
| IVA | valor documental | suma SES | diferencia |
| Impuestos internos / ICL / IDC | valor documental | valor SES | diferencia |
| Percepciones y otros tributos | valor documental | valor SES | diferencia |
| Total | total documental | total SES | diferencia |

No se introducirán fórmulas nuevas: si un dato no existe en `resultadoFiscal`, la verificación SES o el DTO, se mostrará como no informado. Los conceptos menos frecuentes se consultarán mediante expansión. Advertencias, tolerancias y bloqueos conservarán su autoridad actual.

### 6.5 Continuar al ingreso

La acción final se rotulará **Continuar al ingreso** y ejecutará el mecanismo actual:

1. validar los pendientes con `motivoBloqueoReview`;
2. ligar juntas las decisiones a la ejecución vigente mediante `confirmarInterpretacionLabo2`;
3. confirmar el documento mediante `confirmarRevision`;
4. abrir el ingreso existente con el mismo DTO;
5. no registrar automáticamente.

Las confirmaciones explícitas de tipo, proveedor y total forman parte del mecanismo vigente y permanecen, presentadas de manera compacta junto al resumen. Ninguna decisión ni confirmación se hereda entre ejecuciones.

## 7. Organización técnica propuesta

> **Propuesta previa a la implementación (26/11/2026).** Se conserva como referencia de diseño. Lo correspondiente a la reserva, el matching operativo y Preparación ya está implementado, con las diferencias que registran 8.8 y la sección 12 (que prevalecen, por ejemplo en lo relativo a PackCompra). Lo correspondiente a Revisión sigue siendo propuesta pendiente.

### 7.1 Nombres y rutas

Rutas nuevas recomendadas:

- `/documentos-compras/:documentoId/preparacion-factura`;
- `/documentos-compras/:documentoId/revision-factura`.

Las rutas originales continúan accesibles. La bandeja se cambia a la nueva preparación sólo después de validar ambas etapas.

Archivos nuevos recomendados:

```text
frontend/src/components/facturasIa/
├── PreparacionFacturaPage.jsx
├── PreparacionRenglon.jsx
├── RevisionFacturaPage.jsx
├── RevisionRenglon.jsx
├── DocumentoFacturaPanel.jsx
├── ResumenFiscalFactura.jsx
├── preparacionFacturaEstado.js
└── revisionFacturaEstado.js
```

Pruebas nuevas recomendadas:

```text
frontend/tests/preparacionFacturaOperativa.test.mjs
frontend/tests/revisionFacturaOperativa.test.mjs
frontend/tests/rutasFacturaOperativa.test.mjs
frontend/tests/reservaFacturaOperativa.test.mjs
```

Servicios y persistencia aditivos recomendados:

```text
backend/src/services/reservaTrabajoDocumentoService.js
backend/src/services/matchingOperativoDocumentoService.js
backend/src/services/articulosProveedoresWebDevService.js
backend/src/middleware/exigirReservaDocumento.js
backend/tests/reservaTrabajoDocumento.test.mjs
backend/tests/matchingOperativoDocumento.test.mjs
```

### 7.2 Reutilización obligatoria

La nueva interfaz debe consumir, sin duplicarlos:

- `obtenerContextoLaboratorio`, `obtenerPdf` y `obtenerCandidatos`;
- `BuscadorArticulos` y `articulosService.buscarPorId`;
- `usePresentacionesLaboratorio`, `sincronizadorPresentaciones`, `hidratarCorrecciones` y helpers de matching;
- `prepararLabo2`, `consultarLabo2`, `obtenerFuenteHidratacionLabo2` y `confirmarInterpretacionLabo2`;
- `prepararPrecargaLaboratorio2Comprobante` y `adaptadorLaboratorio2Comprobante`;
- `aplicarDecisionesReviewLabo2`, `motivoBloqueoReview` y las funciones puras de decisión;
- `revisionLabo2Persistencia` y `confirmarRevision`;
- `IngresoLabo2ComprobantePage` y NuevoComprobante sin modificaciones.

`preparacionFacturaEstado.js` y `revisionFacturaEstado.js` deberán limitarse a derivados de presentación: pendientes, filtros, columnas visibles, estados compactos y enriquecimiento de la vista con el costo de referencia. No podrán recalcular economía ni redefinir gates.

### 7.3 Componentes y modificaciones mínimas

| Componente existente | Reutilización o límite |
| --- | --- |
| `resolucionDocumentoComprasService.js` | reutilizar normalización y acceso a los mapeos; no aceptar su resolución PostgreSQL actual como autoridad suficiente del nuevo circuito |
| `articulosService.js` y `BuscadorArticulos` | búsqueda y selección explícita contra el catálogo operativo |
| `laboratorioIaPresentacionesService.js` | conservar el archivo por factura y su vigencia; seguirá siendo la tercera etapa de la confirmación, no el maestro |
| `sincronizadorPresentaciones.js` | reutilizar la cola por renglón, reconciliación y estados de escritura |
| `prepararLabo2` | gate final para consultar Terra después de que el matching operativo esté completo |
| `revisionDocumentoComprasState.js` y helpers de Review | mantener decisiones y validaciones económicas existentes, sin agregar persistencia parcial |
| middleware/servicio de reserva | exigir propiedad vigente, cercar efectos tardíos y mantener la exclusión transaccional durante la registración |

La modificación funcional mínima agrega un lector/reconciliador PostgreSQL–HFSQL, un cliente Node del procedimiento WebDev probado y un orquestador idempotente de las tres persistencias. No requiere tabla PostgreSQL nueva para matching: utiliza `compras_articulos_cache`, `compras_articulos_mapeo_codigo_proveedor` y `compras_articulos_mapeo_descripcion_proveedor`, además del almacén por factura existente. Tampoco requiere cambios en OCR, Terra, el DTO de hidratación o NuevoComprobante.

## 8. Decisiones funcionales definitivas

### 8.1 Autoridad y resolución del matching operativo

HFSQL es el maestro de artículos y de relaciones proveedor-artículo. `compras_articulos_cache`, `compras_articulos_mapeo_codigo_proveedor` y `compras_articulos_mapeo_descripcion_proveedor` se conservan como aceleradores de búsqueda y memoria de decisiones, pero no pueden contradecir una relación vigente de HFSQL ni convertir por sí solas un renglón en resuelto.

Para cada renglón del nuevo circuito operativo, el backend debe consultar el aprendizaje PostgreSQL y contrastarlo con HFSQL. Un código de proveedor se considera ausente si es `null`, vacío, sólo espacios o la cadena `"0"`. El resultado se resuelve así:

| Evidencia disponible | Resultado operativo |
| --- | --- |
| PostgreSQL y una relación única de HFSQL identifican el mismo artículo | resolución automática |
| HFSQL devuelve una relación única y PostgreSQL no tiene aprendizaje | resolución automática y aprendizaje en PostgreSQL |
| PostgreSQL propone un artículo pero HFSQL no reconoce el código | mostrar como candidato aprendido; requiere confirmación del operador |
| PostgreSQL y HFSQL identifican artículos distintos | prevalece HFSQL; actualizar el aprendizaje después de confirmar la resolución vigente |
| HFSQL devuelve más de una relación posible | no resolver automáticamente; requiere decisión del operador |
| no hay código utilizable | usar aprendizaje por descripción como candidato y verificar la relación proveedor-artículo del artículo elegido |

**Vigencia (27/11/2026).** La exigencia de `PackCompra` entero positivo adoptada el 26/11/2026 quedó **reemplazada** por la decisión de 8.7 y 8.8: un renglón queda resuelto cuando existe una relación proveedor-artículo válida en HFSQL con el código coherente y único y el artículo está confirmado por el operador para la factura. El `PackCompra` no interviene en la resolución, la confirmación ni el gate. Los renglones ya resueltos correctamente no requieren una reconfirmación artificial.

Estas reglas se aplican exclusivamente a las nuevas pantallas operativas. No se cambia retroactivamente el comportamiento de Laboratorio 2, Review ni de los circuitos históricos. Tampoco se amplía en esta etapa la sincronización general del catálogo: sus límites se documentan y prueban, pero no se convierten en un proyecto de réplica HFSQL–PostgreSQL.

### 8.2 Persistencia anticipada al confirmar el matching

Cuando el operador confirma un artículo pendiente (hasta el 26/11/2026 el diseño incluía además el PackCompra), una única operación backend debe coordinar, en este orden:

1. crear o actualizar en HFSQL la relación proveedor-artículo y el código utilizable mediante el procedimiento WebDev ya probado (una relación **nueva** nace con PackCompra 1; una existente conserva su PackCompra íntegro, ver 8.8);
2. guardar o actualizar el aprendizaje correspondiente en PostgreSQL;
3. persistir la confirmación por factura y renglón que consume Laboratorio 2.

Si la relación HFSQL ya es inequívoca y correcta, la primera etapa se considera satisfecha sin reescribirla ni pedir confirmación: el backend completa automáticamente sólo el aprendizaje o el registro por factura que falten. El mismo principio de «ejecutar únicamente lo faltante» se aplica a los reintentos.

La respuesta HTTP 200 de WebDev no basta: el backend debe validar también el `ok` funcional del cuerpo. Los conflictos, duplicados y reasignaciones deben conservar el contrato del procedimiento provisto; una reasignación requiere la autorización explícita prevista por ese contrato y no puede inferirse silenciosamente.

No se introduce una transacción distribuida. Si una etapa posterior falla, se conserva lo que ya tuvo éxito, el renglón queda pendiente con un error visible y el reintento ejecuta únicamente lo que todavía falta. Las tres operaciones deben ser idempotentes. La interfaz sólo muestra el renglón como `Guardado` y lo compacta cuando el servidor verifica todas las etapas requeridas.

La operación debe ejecutarse bajo la reserva vigente de la factura y reutilizar la serialización por renglón de `sincronizadorPresentaciones.js`. No se agrega un segundo lock PostgreSQL específico para matching. La protección frente a un propietario vencido o reemplazado pertenece al contrato transversal de reserva ya implementado: cada mutación valida sus credenciales y los efectos tardíos se cercan con el mismo advisory lock por documento.

**Riesgo residual aceptado para esta operación.** El propietario aceptó expresamente el 26/11/2026 que, si la espera HTTP o la transacción PostgreSQL que retiene el advisory lock terminan antes que un procedimiento WebDev ya iniciado, esa escritura tardía todavía puede alcanzar HFSQL después de liberarse la reserva. La obligatoriedad de la reserva y el advisory lock existente se mantienen, pero no se incorporan coordinación distribuida, recuperación ni bloqueos adicionales: la naturaleza idempotente y acotada del mantenimiento de la relación proveedor-artículo, el código de proveedor y `PackCompra` no los justifica. Esta aceptación se limita a la persistencia anticipada del matching; **no modifica** las garantías transaccionales, de exclusividad ni de liberación exigidas para la registración de compras.

**Cierre backend del 26/11/2026.** La reconciliación y la confirmación quedaron disponibles en `/api/matching-operativo/documentos/:id/renglones/:numeroLinea/reconciliacion` y `/api/matching-operativo/documentos/:id/renglones/:numeroLinea/confirmacion`, con autenticación, contexto y Prisma empresariales y reserva obligatoria. El cliente Node encapsula los tres contratos WebDev (`actualizar`, `por-id` y `por-proveedor`); la orquestación ejecuta HFSQL → aprendizaje PostgreSQL → matching por factura, conserva éxitos parciales y completa sólo lo faltante al reintentar. `PackCompra` se validaba como entero positivo antes de escribir (regla reemplazada el 27/11/2026, ver 8.8). B2 quedó resuelto verificando la unicidad del código incluso cuando la relación ya coincide; B3 exige coherencia entre la búsqueda por código y la ficha individual. B1 quedó cerrado por la reserva obligatoria y la aceptación funcional expresa del riesgo residual anterior.

(Cifra del 26/11/2026; la suite vigente tiene 60 pruebas, ver 12.5.) La suite focalizada aprobó 49/49 pruebas. La prueba real Node–WebDev en SES TEST E2E comprobó actualización, idempotencia, conflicto, reasignación y dos escenarios simultáneos, sin relaciones duplicadas ni múltiples titulares. Los valores iniciales se restauraron y los circuitos históricos permanecieron intactos.

### 8.3 Reserva exclusiva de trabajo

> **Alcance vigente (27/11/2026).** Lo que sigue es la regla de diseño completa. Hoy la reserva la adquiere sólo el circuito operativo (pantalla de Preparación); las rutas backend mutantes ya tienen el guard, que valida todo token recibido, pero las pantallas históricas todavía no adquieren reserva y, con `SES_RESERVA_DOCUMENTO_EXIGIDA` desactivada, sus mutaciones sin token siguen funcionando como antes. La exclusión sobre todos los accesos (incluida la cobertura de la tabla y el criterio correspondiente de 10.2) se completa con la activación controlada, pendiente.

La reserva es por empresa y factura, no por pantalla ni ejecución. Abarca desde la apertura de cualquier acceso operativo de la factura hasta la salida de NuevoComprobante, la cancelación o la registración. Las rutas nuevas, las rutas históricas de Laboratorio 2, Review V2 y los ingresos existentes deben pasar por el mismo guard de reserva. Los componentes históricos y NuevoComprobante no se modifican: la integración se realiza en el enrutamiento, el cliente HTTP y middleware backend.

No se ofrece modo de sólo lectura. La bandeja puede seguir mostrando el documento y quién lo tiene reservado, pero entrar al circuito operativo requiere adquirir la reserva. Las lecturas técnicas indispensables pueden continuar, mientras todas las mutaciones sobre esa factura exigen un token de reserva vigente. Esto incluye matching, PackCompra, preparación/consulta de Terra, confirmación de Review, confirmación documental y las mutaciones del ingreso asociadas al documento. El middleware debe ser común para evitar una ruta alternativa sin control.

Cobertura mínima inventariada:

| Acceso actual | Cobertura requerida |
| --- | --- |
| `/documentos-compras/:documentoId/revisar` y `/ingresar` (sólo DEV) | guard de ruta; mutaciones de Review y registro condicionadas por reserva cuando llevan `documento_id` |
| `/documentos-compras/:documentoId/laboratorio-ia` | guard de ruta; presentaciones, cambio de artículo, decisiones e interpretación protegidos |
| `/documentos-compras/:documentoId/labo-2`, `/review` y `/ingreso` | guard de ruta; modo documental, consulta, evaluación, confirmación y registro protegidos |
| nuevas Preparación y Revisión | adquisición obligatoria antes de cargar estado editable |
| extracción, verificación, confirmación o eliminación directa del documento | middleware de reserva en las rutas mutantes por `:id` |
| `/comprobantes/registrar` | exigir la misma reserva sólo cuando el alta proviene de un documento y transporta su `documento_id`; las altas manuales quedan ajenas |
| imagen directa | no requiere reserva antes de crear el documento; una vez creado, debe adquirirla antes de componer o continuar |

Los GET de bandeja, estado y PDF pueden servir a listados o diagnóstico, pero no deben componerse como una pantalla operativa alternativa para otro operador. La UI bloqueada no ofrece controles ni continuidad en modo lectura.

La implementación utiliza `compras_reservas_documento`, una fila por documento en la base PostgreSQL de cada empresa, con token aleatorio, identidad de pestaña, usuario, instantánea de login, adquisición, última renovación, vencimiento y versión. No contiene borradores de Review, marcas de procesamiento Terra, heartbeat backend ni recuperación de ejecuciones. `req.auth` aporta `usuarioId` y `login`; el navegador no decide quién es el titular.

Adquirir, reanudar, renovar, liberar, consultar y validar se serializan mediante `pg_advisory_xact_lock(hashtextextended('reserva-documento:' || documentoId, 0))` y usan el reloj de PostgreSQL. Token e identidad de pestaña son obligatorios: una pestaña duplicada o una credencial vencida, reemplazada o ajena no puede escribir. `conReservaVigente` mantiene la validación y el efecto final breve dentro de la misma sección serializada, evitando que una operación tardía afecte al nuevo titular.

Una adquisición competidora devuelve `409` con un código estable y datos mínimos del titular y vencimiento; una escritura con token vencido, reemplazado o ajeno devuelve otro `409` estable. El cliente HTTP debe conservar el estado y el código de dominio, y las pantallas operativas deben traducirlos a «factura en uso» o «reserva vencida», abandonar el estado editable y permitir volver a la bandeja. No se agrega desbloqueo forzado, administración ni transferencia.

### 8.4 Temporización y abandono

La reserva vence después de **30 minutos de inactividad real**, valor configurable y calculado con tiempo del servidor. No existe heartbeat periódico. La interfaz renueva con límite de frecuencia sólo ante clics, teclas, toques o una acción operativa explícita; el tráfico HTTP genérico, sondeos y respuestas tardías no renuevan. Un temporizador local conservador deshabilita la edición al cumplirse el plazo, pero el backend continúa siendo la autoridad definitiva y cada mutación vuelve a validar la reserva.

`pagehide` intenta liberar como mejor esfuerzo. Si el navegador se cierra, pierde conexión o el equipo se interrumpe, el vencimiento recupera automáticamente la disponibilidad. Al vencer, la pestaña pierde el derecho a escribir; puede intentar adquirir una reserva nueva y queda bloqueada si otro operador ya la obtuvo. El matching y PackCompra ya persistidos en el servidor permanecen disponibles. No se recuperan decisiones parciales de Review.

### 8.5 Coordinación con Terra

Terra no mantiene viva la reserva y no tiene una infraestructura especial de procesamiento o recuperación. Si la reserva vence durante la consulta, se acepta perder el resultado y su costo. Antes de persistir o publicar una respuesta, Laboratorio 2 revalida la propiedad dentro de `conReservaVigente`; una respuesta tardía de una reserva vencida o reemplazada se descarta sin tocar el trabajo del nuevo operador.

Si Node se interrumpe durante la llamada, la disponibilidad vuelve por vencimiento y la ejecución `INICIADA` puede quedar como evidencia diagnóstica histórica. No se intenta recuperar la respuesta perdida, no se agrega cola durable, almacenamiento remoto, heartbeat de proceso ni reconciliación automática.

Durante la registración, la transacción principal toma el mismo advisory lock antes de cualquier escritura, lo conserva durante la llamada a WinDev y hasta el commit o rollback, y elimina la reserva después del cierre satisfactorio del documento dentro de esa misma transacción. Un rollback conserva la reserva. Esta coordinación no cambia ninguna regla funcional de registración de compras, sus cálculos, integración, idempotencia ni condiciones de cierre.

### 8.6 Decisiones restantes cerradas

- **Ejecuciones:** no hay herencia ni traslado de decisiones. Se preservan todas.
- **Edición:** Review resuelve interpretación documental; NuevoComprobante corrige y registra. Review sólo ofrece las decisiones vigentes.
- **Artículos:** se crean en WinDev y luego se buscan/vinculan desde SES Compras. No hay alta web.
- **Confirmaciones:** tipo, proveedor y total conservan sus gates actuales.
- **Pantallas históricas:** permanecen intactas, pero participan de la reserva mediante capas externas comunes.

### 8.7 PackCompra fuera de la entrada de Terra: decisión, experimentos y reproducibilidad (27/11/2026)

#### Decisión definitiva del propietario
- **`PackCompra` deja de ser requisito obligatorio** del circuito OCR/operativo y deja de ser **información de entrada a Terra**.
- **`PROMPT_8.8_SIN_PACK` es la base de la futura integración operativa.** `PROMPT_8.8` original se preserva sin cambios.
- **El matching de artículos SES sigue siendo obligatorio** y se conserva el **costo de referencia** del artículo vinculado.
- **Se conserva `PackCompra` en HFSQL** y el endpoint de mantenimiento desarrollado en WinDev (`POST /apicompras/articulos-proveedores/actualizar`).
- **Implementada el 27/11/2026:** se retiró la obligatoriedad de `PackCompra` en la pantalla de Preparación, en el matching operativo, en el gate previo a Terra y en `prepararLabo2` (con la familia nueva), y se integró `PROMPT_8.8_SIN_PACK` al procesamiento de la factura. WinDev no se modificó. Detalle en 8.8 y 12.
- **Propuestas de presentación de compra (futuro).** Terra podrá **proponer posibles presentaciones de compra** a partir de la evidencia documental y del artículo SES vinculado, y el operador decidirá **voluntariamente** si desea aprovecharlas. Esta funcionalidad **nunca deberá bloquear el procesamiento de una factura**: una factura se procesa con o sin propuestas, con o sin `PackCompra`. Su implementación se pospone a una etapa futura (`PROMPT_8.8_SIN_PACK_INFERENCIA`, experimental y aislado).

#### Primer experimento: `PROMPT_8.8_SIN_PACK`
**Variante.** Una sola línea cambia respecto de PROMPT_8.8 (la 5): `confirmadoPorOperador (la presentación de compra confirmada por el operador: es un dato dado)` pasa a `confirmadoPorOperador (el artículo SES confirmado por el operador: es un dato dado)`. De la entrada se eliminan cuatro campos: `confirmadoPorOperador.renglones[].packCompraConfirmadoRevision`, `unidadesPorPackConfirmadas` y `modoFacturacion`, y `conocidoPorSes.articulosPorRenglon[].maestro.unidadesPorPackCompra` (canal indirecto desde HFSQL). Se conservan el documento y el OCR (con los packs, cajas y presentaciones impresos), el matching, las descripciones, el costo de referencia, `unidadesPorPackVenta` (pack de venta, otro dato maestro), el contrato de respuesta y el resto del prompt. El esquema de respuesta conserva el valor `PACKS` en `interpretacion` de las alternativas: es vocabulario de salida y no se tocó.

**Método.** Siete ejecuciones reales (una por factura, `gpt-6.1-terra`, razonamiento `low`, sin reintentos, tope 0,50 USD) reutilizando exactamente la entrada guardada, el OCR, el matching, los costos de referencia y el PDF (verificado por huella) de ejecuciones satisfactorias previas de PROMPT_8.8; no se consultaron los maestros actuales.

| Factura | Renglones | Idénticos | Cantidad física igual | Total del comprobante | Costo real (USD) |
| --- | --- | --- | --- | --- | --- |
| Mayorista López 0006-00002169 | 18 | 4 | 18 | igual | 0,0467 |
| Jorge Antonio Rojo 0002-00087250 | 9 | 9 | 9 | igual | 0,0357 |
| Rojo Distribuciones 0002-00086372 | 18 | 17 | 18 | igual | 0,0423 |
| Giuseppe de la Toscana 0026-00073210 | 12 | 7 | 9 | igual | 0,0404 |
| BaiDist 0013-00044198 | 6 | 6 | 6 | igual | 0,0319 |
| Lincoln 0004-00254179 | 11 | 10 | 11 | igual | 0,0375 |
| Lincoln 0004-00245643 | 6 | 6 | 6 | igual | 0,0335 |
| **Total** | 80 | 59 | 77 | 7 de 7 | **0,2680** |

La cantidad física coincidió en 77 de 80 renglones y el total del comprobante, la suma de netos y el IVA del pie en las siete facturas. Las diferencias restantes fueron: precisión decimal del costo unitario (López, 14 renglones, 4 en lugar de 6 decimales; Lincoln 254179, renglón 10), un peso de IVA en un renglón de Rojo 86372 (donde SIN_PACK acertó), un desliz de IVA de 0,40 en un renglón de Giuseppe (que no se repitió en la corrida posterior) y diferencias de redacción o de clasificación del pie fiscal. La única diferencia sustantiva estuvo en los tres Flynn Paff de Giuseppe (renglones 9 a 11).

**Hallazgo funcional: Flynn Paff.** Revisado en WinDev por el propietario, los códigos de proveedor 05725, 05726 y 05728 corresponden al mismo artículo SES **7394 «CARAMELOS FLYNN PAFF»**, vendido individualmente, con costo neto de referencia 67,61 y precio de venta 120,00. Los artículos vinculados antes (13387, 13241 y 13165) tenían costos de referencia incorrectos para la unidad comercial utilizada. Con esos artículos, 8.8 devolvía 12 unidades a 443,03 con alternativas e incertidumbres, y SIN_PACK devolvía 1 unidad a 5.316,35 (renglón 9) y 70 a 75,95 con alternativa (renglones 10 y 11). Con el matching corregido, SIN_PACK devolvió **70 unidades a 75,947857 en los tres renglones, sin alternativas ni incertidumbres**, con el mismo total, suma de netos e IVA del pie (costo real 0,0464 USD). El OCR conserva el «(12)» impreso en las tres descripciones. Con el mismo neto (5.316,35), asumir 1, 12, 70 u 840 unidades da costos de 5.316,35, 443,03, 75,95 y 6,33; sólo la lectura de 70 queda cerca de la referencia 67,61 (+12 %).

#### Segundo experimento: `PROMPT_8.8_SIN_PACK_INFERENCIA`
**Variante.** `PROMPT_8.8_SIN_PACK` intacto más un único bloque final que pide, por renglón de artículo, `propuestasPackCompra`: valores posibles de `PackCompra` inferidos de la evidencia documental y del artículo SES vinculado, con una justificación breve; admite varias presentaciones ante ambigüedad y una lista vacía cuando no hay evidencia; define `PackCompra` como las unidades de stock SES que contiene la presentación de compra y exige no confundirla con la cantidad facturada ni con el contenido del producto; aclara que las propuestas son informativas y no alteran los resultados económicos. El esquema de respuesta es el vigente más la propiedad informativa `propuestasPackCompra` (`unidadesPorPack` entero positivo como texto). No se envía `PackCompra` como entrada.

**Método.** Una única llamada real (Giuseppe 0026-00073210 con el matching corregido al artículo 7394; misma entrada —con huella idéntica a la de la última corrida de SIN_PACK—, mismo PDF, modelo y razonamiento; sin reintentos). Costo real **0,0507 USD** (13.400 tokens de entrada y 7.451 de salida, 86 s), unos 800 tokens de salida más que la corrida de referencia.

**Resultado económico.** Contra la última ejecución satisfactoria de SIN_PACK (con el comparador versionado, que incluye los impuestos del renglón): cantidad física, costo unitario, neto, impuesto interno del renglón e IVA (alícuota, base e importe) iguales en los 12 renglones, sin alternativas ni incertidumbres nuevas y con el mismo total (128.184,41), suma de netos (103.374,77) e IVA del pie. **Ningún renglón resulta «idéntico» con ese criterio**, porque Terra declaró el ICL/ITC y el IDC de los once renglones de artículo, y los impuestos internos ICL/ITC e IDC del pie, como `null` / `INCIERTO` (SIN_PACK los informaba `0.00` / `INFERIDO`), manteniendo el impuesto interno del renglón en `0.00`; en la percepción de IVA (renglón 12) el impuesto interno pasa además de `null` a `"0"`. Esa declaración ya varió entre ejecuciones de PROMPT_8.8 (por ejemplo, el pie de López en su corrida de referencia), por lo que no se atribuye sin más al bloque de propuestas; requiere evaluación y, si la funcionalidad se incorpora, una verificación explícita de que no degrada la declaración fiscal.

**Propuestas.** Para los once renglones de artículo y ninguna para la percepción:

| Renglón | Descripción impresa · cantidad | Cantidad física | Propuestas de PackCompra |
| --- | --- | --- | --- |
| 1 | MEDIA TARDE SANDWICH X 321 G. (16) · 16 | 16 | 16 |
| 2 | MAURI VAINILLAS X 160 G. (32) · 6 | 6 | 32 |
| 3 a 5 | DRF PAST X 23G. (12X12) · 12 | 12 | 12 o 144 |
| 6 | FELFORT DOS CORAZONES X 26G. (20X12) · 20 | 20 | 20 o 240 |
| 7 | FELFORT MARROC X 14G. (60X8) · 60 | 60 | 60 o 480 |
| 8 | MENTOS X 1U. FRUTAS (12X24) · 12 | 12 | 12 o 288 |
| 9 a 11 | FLYNN PAFF X 70 U. (12) · 1 | 70 | 70 o 840 |

Cuando el descriptivo trae un solo número entre paréntesis, Terra lo propone; cuando trae dos (por ejemplo 12X12), propone el primer factor (presentación interior) y el producto (bulto exterior), cada una con su justificación. En los Flynn Paff distinguió el contenido de 70 caramelos del bulto de 12 presentaciones y no propuso nada para la percepción. En esta factura no confundió la cantidad facturada con el pack (renglón 2: cantidad 6, pack 32). Las justificaciones de los renglones 1 y 2 son imprecisas («la descripción del envase de stock indica presentación»). **Evaluación del propietario: favorable**, anterior a la corrección de la cifra de renglones idénticos descrita en la auditoría de cierre.

**Limitaciones y cautelas.**
- Una sola corrida sobre una sola factura: no mide estabilidad entre ejecuciones ni cobertura en otros proveedores.
- No hay verdad de referencia automática. En las ejecuciones de referencia de PROMPT_8.8 el operador había confirmado `PackCompra` 1 en los renglones 1 a 8 y 12 en los Flynn Paff; ninguna propuesta coincide con esos valores, que dependían de otra interpretación. Qué presentación es comercialmente correcta lo decide el operador.
- Las propuestas son informativas: no se persisten, no alimentan economía ni matching y no pueden bloquear una factura.

#### Costo de los experimentos
| Concepto | USD |
| --- | --- |
| Siete facturas con `PROMPT_8.8_SIN_PACK` | 0,2680 |
| Giuseppe con el artículo 7394 | 0,0464 |
| Giuseppe, `PROMPT_8.8_SIN_PACK_INFERENCIA` | 0,0507 |
| **Total** | **0,3651** |

#### Reproducibilidad
**Código (versionado).** `backend/src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonomaSinPack.js`, `entradaSinPackLaboratorio2.js` y `promptsLaboratorio2FiscalAutonomaSinPackInferencia.js`; pruebas `backend/tests/laboratorio2SinPack.test.mjs` y `laboratorio2SinPackInferencia.test.mjs`; scripts `backend/scripts/experimentos/laboratorio2SinPackExperimento.mjs` (siete facturas), `laboratorio2SinPackGiuseppe7394.mjs` y `laboratorio2SinPackInferenciaGiuseppe.mjs`. Ninguno está registrado como familia del servicio ni expuesto a un endpoint, y ninguno usa HFSQL, PostgreSQL ni endpoints. La carpeta `scripts/experimentos` está en `.gitignore`: los scripts se versionan con `git add -f`.

**Huellas.** PROMPT_8.8: `7caaa4aafdc286f82eeec6def7e673bcf54c8560389fba60aceb8ce31ea38932`. SIN_PACK: `c80065f0c1317371ffbfb976b8044641394f8078d4c9b35435ed034a63324546`. INFERENCIA: instrucciones `949952e20fe61dcbfca4fe57c81c519c7d0eda6bff9af5ca1dbd2a082addad78`, esquema `2d9ff3e73b7fe423eb572de806a03ce6c280e618179b748b956bd960e9641571`. Manifiesto de las siete facturas: `064602b5c880b3f749e1942ca2098a1f44623f2e5c85c3d06d4d76f34250f73f`; solicitud Giuseppe con 7394: `1983f3c742be0fc19cfd21abd1775b3fbf52ae0750498ec2487c13692058a411`; solicitud de inferencia: `45cee682236766354d0a5c26d6666868835dce6647033fd24b16d00d9dced975`.

**Insumos fuera del repositorio (contienen datos reales de la empresa).** Las ejecuciones de referencia de PROMPT_8.8 (identificadas por documento y ejecución en la constante `CASOS` del script y verificadas por huella antes de usarse) en `~/.ses-compras/laboratorio-ia/laboratorio-2/<empresa>/<documento>/<ejecución>.json`; los PDFs originales, que el script localiza por tamaño y huella SHA-256 en la raíz de documentos (`--documentos`); y, para las corridas con el artículo 7394, el archivo `maestro-7394.json` de la carpeta de salida, con la instantánea de sólo lectura del maestro (`procedencia` `MAESTRO_SES`, `descripcion` `CARAMELOS FLYNN PAFF`, `rubro` `Minimercado`, `subrubro` `Golosinas`, `esCombustible` falso, `alicuotaIva` `21`, `unidadesPorPackVenta` `1`, `relacionConProveedor` falso, `codigoProveedorEnMaestro` nulo y `precioCostoUnitarioReferenciaSes` `67.61`; leída el 27/11/2026 de `GET /apicompras/articulos/por-id/0/7394`). Salidas del experimento (solicitudes, respuestas íntegras, comparaciones y el informe con la evidencia por renglón) en `~/.ses-compras/experimentos/laboratorio-2-sin-pack`; conviene resguardar esa carpeta junto con las ejecuciones de referencia.

**Procedimiento.** Desde `backend/scripts/experimentos`: (1) preparación sin OpenAI, `node laboratorio2SinPackExperimento.mjs --documentos <raíz>`, que audita la entrada, escribe las solicitudes y el manifiesto con su huella; (2) consulta real, sólo con `--ejecutar --confirmar-manifiesto <huella>` (una llamada por caso, sin reintentos, con tope de costo); (3) `--comparar` contra las ejecuciones de referencia. Para Giuseppe con 7394: `laboratorio2SinPackGiuseppe7394.mjs --documentos <raíz> [--ejecutar --confirmar <huella>]`; para la inferencia de packs: `laboratorio2SinPackInferenciaGiuseppe.mjs --documentos <raíz> [--ejecutar --confirmar <huella>]`. Las llamadas reales requieren `OPENAI_API_KEY` en el entorno.

#### Auditoría de cierre (27/11/2026)
**P1 — metadatos reales.** Los archivos versionados del experimento contienen metadatos reales de la empresa (nombres de proveedores y números de comprobante en las etiquetas de `CASOS`, identificadores de documentos y ejecuciones, huellas de PDFs, el artículo SES 7394 y su costo). El propietario autorizó expresamente conservarlos: no se realizó ningún cambio por este hallazgo. No se versionan ejecuciones, PDFs ni respuestas.

**P2 — cifras documentadas y comparador.** La documentación informaba 17 renglones idénticos en Rojo 0002-00086372 y 7 en Giuseppe; el comparador versionado (`compararRespuestas`) producía 18 y 8. **Causa exacta:** las cifras documentadas se calcularon con un análisis de trabajo que, además de cantidad física, costo unitario, neto, impuesto interno, tipo de renglón y alternativas, comparaba los impuestos del renglón (`fiscalLinea`: IVA alícuota, base e importe, ICL/ITC, IDC y otro impuesto interno), mientras que el comparador versionado no los comparaba. Los dos renglones afectados son Rojo 86372, renglón 5 (IVA 2.574,99 en 8.8 contra 2.573,99 en SIN_PACK) y Giuseppe, renglón 1 (IVA 3.953,51 contra 3.953,11). **Corrección:** `compararRespuestas` compara ahora también esos seis campos fiscales del renglón, de forma numérica (`"21"` y `"21.00"` son el mismo valor; `null` y ausente son iguales; la procedencia y los textos de evidencia no se comparan). Con la corrección, el comparador versionado reproduce exactamente la tabla documentada: renglones idénticos 4, 9, 17, 7, 6, 10 y 6 (59 de 80, 21 con diferencias) y cantidad física igual en 18, 9, 18, 9, 6, 11 y 6. Una prueba lo verifica contra las respuestas guardadas cuando existen en la máquina. Los prompts, las solicitudes y las respuestas guardadas no se tocaron.

**Consecuencia sobre el segundo experimento.** Con el comparador completo, la comparación de INFERENCIA contra la última SIN_PACK ya no da «11 de 12 renglones idénticos» sino ninguno idéntico, por la declaración de ICL/ITC e IDC descrita arriba; las cantidades físicas, los costos, los netos, el IVA y los totales siguen iguales. La sección del resultado económico quedó corregida y el punto queda a evaluación del propietario. No se modificaron las variantes experimentales.

### 8.8 PackCompra en el circuito operativo y HFSQL como verdad del matching: decisiones vigentes (27/11/2026)

**PackCompra fuera del circuito.** Ni la pantalla, ni la reconciliación, ni la confirmación, ni el gate previo a Terra, ni `prepararLabo2` con la familia nueva piden, calculan, comparan o envían `PackCompra`. La confirmación rechaza con `MATCHING_SOLICITUD_INVALIDA` un cuerpo que lo incluya (sólo admite `articuloId` y `reasignacion`).

**PackCompra 1 para relaciones nuevas; conservación íntegra de las existentes.**
- Si la relación proveedor-artículo **no existe** en HFSQL, el backend la crea con el código utilizable (si lo hay) y `PackCompra` 1 (constante `PACK_COMPRA_RELACION_NUEVA`).
- Si **existe**, nunca se envía `actualizarPackCompra`: se conserva cualquier valor (0, decimal, 1, 12, 24…). Sólo se actualiza el código, con `actualizarPackCompra: false`, y si el código ya coincide no se escribe nada.
- Una reasignación autorizada de código conserva el `PackCompra` de ambos artículos; un artículo de destino sin relación se crea con 1.
- Verificado con tres pruebas reales WebDev autorizadas el 27/11/2026 (12.6) y con la prueba E2E de Lincoln (12.8).

**HFSQL es la fuente de verdad; PostgreSQL acelera.**
- Un renglón sólo se muestra **Guardado** cuando la confirmación vigente del documento está **respaldada por HFSQL**: la reconciliación la encuentra `RESUELTA` con el mismo artículo, o el servidor acaba de confirmarla en esa sesión tras verificar HFSQL. Una confirmación histórica vigente **por sí sola no alcanza**: puede provenir del flujo anterior de sólo matching (estado `PENDIENTE`, `matchingCorrecto: true`, sin relación en HFSQL).
- Al cargar Preparación se reconcilian **todos** los renglones requeridos (lectura; de a dos por la capacidad de WinDev), incluidos los que ya tienen confirmación histórica.
- Un aprendizaje PostgreSQL sin relación en HFSQL se muestra como **candidato pendiente de confirmación** (origen `APRENDIZAJE_NO_RESPALDADO_POR_HFSQL`; si sólo existe la confirmación del documento, origen `CONFIRMACION_PREVIA`). Al pulsar «Usar» se ejecuta la persistencia anticipada de 8.2.
- Una lectura en curso, un error de lectura o de reconciliación nunca se interpretan como vinculación verificada. El contador de resueltos y la habilitación de Procesar reflejan este estado real.
- Tras una confirmación satisfactoria del servidor el renglón conserva el estado Guardado sin depender de una reconciliación anterior desfasada.

**Gate previo a Terra (`verificarMatchingCompleto`).** Para cada renglón obligatorio exige confirmación vigente con artículo, relación existente en HFSQL, código coherente con el del documento y único para el proveedor. No compara `PackCompra`. Es la protección definitiva: el 27/11/2026 rechazó nueve renglones que la pantalla mostraba como guardados y evitó consultar a Terra (12.4).

**Persistencia por factura (etapa 3).** Se guarda `{ articuloSesId, confirmado: false, matchingCorrecto: true, modoFacturacion: null, unidadesPorPack: null }`. `confirmado: false` en ese almacén **no** significa «matching sin confirmar»: indica que no hay presentación (UNIDAD/PACK) confirmada, dato que este circuito no usa. No se sobrescribe un registro vigente del mismo artículo (la etapa se informa como omitida).

**PROMPT_8.8_SIN_PACK integrado al procesamiento.**
- Familia `FISCAL_AUTONOMA_SIN_PACK_1` en `laboratorio2Service.js` (versión `LABORATORIO_2_PROMPT_8_8_SIN_PACK_FISCAL_AUTONOMA_1`, huella `c80065f0c1317371ffbfb976b8044641394f8078d4c9b35435ed034a63324546`, el mismo contrato de respuesta `LABORATORIO_2_RESPUESTA_FISCAL_INCERTIDUMBRE_1`). El texto del prompt y su huella **no se modificaron**; PROMPT_8.8 y todas las versiones anteriores se preservan.
- La familia la fija el servidor en `POST /api/matching-operativo/documentos/:id/procesar`, después del gate; la pantalla no elige familia, modelo ni contexto comercial.
- La entrada se arma con el constructor consolidado (`construirEntradaSinPack`) y se audita antes de enviar (`auditarEntradaSinPack`; si algún PackCompra sobrevive, la consulta no se arma: `LABO2_PACK_EN_ENTRADA`). Se eliminan los cuatro canales (`packCompraConfirmadoRevision`, `unidadesPorPackConfirmadas`, `modoFacturacion` y el PackCompra del maestro) y se conservan el OCR, el matching, el costo de referencia y `unidadesPorPackVenta`. Sin modalidad ni contexto comercial.
- Las pantallas históricas siguen exigiendo PackCompra y muestran como «Pack pendiente» los renglones confirmados por este circuito; la familia nueva no se ofrece en sus selectores, aunque el parámetro `familia` de la consulta histórica la acepta técnicamente.
- La hidratación y la futura Revisión todavía **no** reconocen esta familia (el mapeo de familias de la hidratación no se modificó): es trabajo de la etapa de Revisión.

## 9. Orden de implementación recomendado

### Fase 0 — Reserva transversal — completada el 26/11/2026

La reserva simplificada quedó implementada, auditada y validada con PostgreSQL real. Se retiraron los borradores parciales y la infraestructura especial de Terra; se verificaron exclusividad entre conexiones, advisory lock hasta commit, commit/rollback de la liberación, rechazo de credenciales reemplazadas, aislamiento multiempresa y atomicidad entre cierre documental y liberación. La migración `20261125000000_reserva_trabajo_documento` se aplicó el 27/11/2026 **únicamente en `compras_e2e`** (SES TEST E2E), con autorización expresa; `compras_dev` y las demás bases empresariales siguen sin ella. La bandera `SES_RESERVA_DOCUMENTO_EXIGIDA` permanece desactivada hasta integrar y validar las pantallas operativas (la ruta nueva de matching y la pantalla de Preparación exigen la reserva igualmente).

### Fase 1 — Preparación de factura — completada el 27/11/2026 (validada con una prueba E2E real; consolidada en `3c9e650`)

1. ✅ Backend de lectura y reconciliación PostgreSQL/HFSQL de 8.1, sin cambiar los circuitos históricos.
2. ✅ Contrato WebDev y orquestación idempotente HFSQL → PostgreSQL → matching por factura de 8.2.
3. ✅ Componentes operativos nuevos y panel de documento, sin tocar `Labo2Page`.
4. ✅ Reutilización de contexto, buscador, candidatos, almacén por factura y serialización de `sincronizadorPresentaciones.js`; una resolución PostgreSQL no contrastada nunca es autoridad.
5. ✅ Lista compacta, orden original, filtro de pendientes, confirmación anticipada y estados de guardado, conflicto y error parcial.
6. ✅ `prepararLabo2` (familia sin PackCompra) y el gate del servidor; Procesar factura con tiempo transcurrido, estados de error y protección contra procesamiento duplicado.
7. ✅ Reserva adquirida y renovada con la infraestructura validada (con la corrección de doble adquisición de 12.2).
8. ✅ Ruta nueva `/documentos-compras/:documentoId/preparacion-factura` sin cambiar la bandeja; validada con respuestas simuladas y con una prueba E2E real autorizada (12.8).

### Fase 2 — Revisión de factura — completada el 01/12/2026 (commit `f928cda`)

1. Crear `RevisionFacturaPage` sin tocar `Labo2ReviewPage`.
2. Reutilizar preparación del DTO, vista, catálogos, adaptador y gates existentes.
3. Integrar tabla, filtros, alternativas, tributos, resumen y las tres confirmaciones actuales.
4. Mantener las decisiones en memoria hasta la confirmación conjunta existente; no agregar borrador parcial.
5. Conservar la validación estricta y la asociación de decisiones a la ejecución vigente.
6. Mantener la reserva al continuar hacia el ingreso; liberar al finalizar o cancelar según el resultado.
7. Validar igualdad de DTO y bloqueos respecto del Review original.

### Fase 3 — Activación controlada — completada el 01/12/2026 (commit `f928cda`)

1. Probar rutas nuevas e históricas con la reserva activa.
2. Cambiar `rutaRegistroDocumento` sólo después de validar ambas pantallas.
3. Conservar accesos históricos para investigación, siempre sujetos a la misma reserva.
4. Ejecutar regresión completa y documentar resultados antes del commit funcional.

Este orden cerró primero la garantía transversal de exclusividad, después el matching operativo backend y por último Preparación con su gate previo a Terra, sin cambiar todavía el acceso habitual. La siguiente tarea es el ingreso opcional de códigos de barras faltantes en Preparación y, después, la Fase 2 (Revisión de factura); los pendientes están en 12.11.

## 10. Criterios de aceptación y pruebas

### 10.1 Matching y persistencia anticipada

- PostgreSQL y HFSQL coincidentes resuelven automáticamente el mismo artículo (el PackCompra no interviene, 8.8).
- Una relación única sólo existente en HFSQL resuelve y completa el aprendizaje PostgreSQL.
- Un aprendizaje sólo existente en PostgreSQL se muestra como candidato y no como confirmación.
- Ante contradicción, prevalece HFSQL; ante multiplicidad de HFSQL, interviene el operador.
- `null`, vacío, espacios y `"0"` activan el aprendizaje por descripción únicamente en el nuevo circuito.
- Ningún renglón se considera resuelto sin relación proveedor-artículo válida en HFSQL y artículo confirmado; una confirmación histórica no respaldada por HFSQL no alcanza (8.8).
- Una relación ya correcta se acepta sin pedir una confirmación redundante.
- La confirmación nueva persiste en orden HFSQL → PostgreSQL → factura y sólo entonces se muestra guardada.
- Un HTTP 200 con `ok:false`, un conflicto o una reasignación no autorizada no se presentan como éxito.
- Un fallo parcial conserva operaciones exitosas, deja el renglón pendiente y un reintento idempotente completa únicamente lo faltante.
- La serialización por renglón evita dobles escrituras locales y la reserva rechaza resultados de propietarios vencidos o reemplazados.
- Se conserva como limitación aceptada la posibilidad de una escritura HFSQL tardía después de finalizar la sección protegida; la prueba debe observar y documentar el resultado, sin exigir infraestructura adicional ni trasladar esta excepción a la registración de compras.

Pruebas completadas (26/11/2026; las de PackCompra entero positivo fueron reemplazadas el 27/11/2026, ver 12.5): matriz de reconciliación PG/HFSQL; código ausente; PackCompra inválido; duplicados HFSQL; conflicto y reasignación autorizada; HTTP 200 funcionalmente fallido; fallos después de cada etapa; reintentos; dos empresas; relación ya vigente; solicitudes serializadas y concurrencia real del endpoint WebDev. La suite focalizada aprobó 49/49 y la prueba real no produjo duplicados ni múltiples titulares.

### 10.2 Reserva y concurrencia

- Sólo una pestaña/operador obtiene la reserva de una factura.
- El conflicto informa quién trabaja sin exponer datos innecesarios y no ofrece modo lectura.
- La misma sesión en otra pestaña también queda bloqueada, incluso si se abrió duplicando una pestaña, porque la identidad incluye la instancia de página y no sólo el usuario o un valor copiable de `sessionStorage`.
- Cada mutación rechaza token ausente, vencido, reemplazado o de otra factura.
- La actividad real y las acciones operativas explícitas renuevan con tiempo servidor; el tráfico HTTP genérico no renueva.
- Treinta minutos sin actividad producen vencimiento y el temporizador local retira el acceso editable.
- Salida normal libera; cierre, pérdida de red o suspensión liberan por vencimiento.
- Una pestaña vencida no puede modificar después de que otra adquirió la factura.
- El siguiente operador recupera el matching ya confirmado por el servidor.
- Rutas nuevas, Laboratorio 2 original, Review V2, Review original e ingreso quedan bajo la misma exclusión.

Pruebas: dos usuarios; dos pestañas del mismo usuario; duplicación de pestaña; carreras de adquisición; renovación por actividad; liberación idempotente; reloj simulado; token cruzado; mutación tardía; reinicio de frontend; inspección automatizada de rutas protegidas. La validación con dos bases desechables y clientes Prisma independientes comprobó exclusividad distribuida, aislamiento multiempresa y atomicidad transaccional; ambas bases fueron eliminadas al finalizar.

### 10.3 Terra, respuestas tardías y registración

- Una consulta sólo publica su resultado si la reserva sigue vigente y pertenece a la misma pestaña.
- Si la reserva vence o es reemplazada durante Terra, el resultado tardío se descarta y no modifica al nuevo titular.
- Si Node cae, la factura recupera disponibilidad por vencimiento; no se recupera la respuesta perdida ni se reconcilia una ejecución huérfana.
- La registración toma el mismo advisory lock dentro de su transacción principal, lo conserva durante WinDev y libera al cerrar satisfactoriamente.
- Un rollback conserva la reserva y ninguna regla funcional de registración cambia.

Pruebas: promesa Terra controlada; reserva vencida y reemplazada; fallo cerrado al no verificar propiedad; serialización entre persistencia y adquisición; tres clientes Prisma independientes con una pausa externa simulada; cierre documental y liberación en el mismo commit; rollback que conserva token y fila.

### 10.4 Regresión funcional y de interfaz

- Las páginas originales no cambian y sus rutas permanecen accesibles para el titular de la reserva.
- PDF y orden documental se comportan igual; las nuevas reglas de matching y persistencia se limitan a la pantalla operativa nueva.
- `prepararLabo2` y `motivoBloqueoReview` siguen siendo las autoridades.
- PROMPT_8.8, OCR, interpretación, verificaciones, tolerancias, hidratación y NuevoComprobante no cambian. Los circuitos históricos de matching y PackCompra tampoco se modifican.
- No existe edición económica libre ni alta web de artículos.
- Continuar hidrata el mismo DTO y nunca registra automáticamente.
- Proveedor persistido/inferido, incompatibilidad 409 de ejecución, tributos, IVA, total calculado y alternativas mantienen sus pruebas previas.
- Builds y suites focalizadas y completas conservan sus verificaciones; no se eliminan asserts previos.

Los archivos preexistentes sin versionar `backend/tests/laboratorio2EconomicaV2.test.mjs` y `backend/tests/ocrLivianoTerra.test.mjs` no forman parte de la futura implementación ni de su commit.

## 11. Riesgos, límites y condición de inicio

No se detecta incompatibilidad entre las restricciones y la persistencia anticipada. La reserva ya está cerrada como capa transversal; los riesgos y dependencias restantes son:

- que una mutación histórica quede fuera del middleware de reserva;
- que temporizadores del navegador sean ralentizados; el backend sigue siendo la autoridad y rechaza toda credencial vencida;
- que un despliegue con varias instancias requiera que todas compartan la misma PostgreSQL empresarial y respeten el advisory lock;
- que un proceso antiguo recupere conexión después de perder su token: `conReservaVigente` debe seguir cercando cada efecto tardío;
- que una lectura acelerada de PostgreSQL se acepte sin contraste con HFSQL;
- que un éxito HTTP de WebDev o un éxito parcial se confunda con la confirmación completa;
- que la concurrencia entre varias instancias Node exceda el escenario real validado desde un único proceso; el cupo compartido continúa siendo por proceso.

Se acepta expresamente **no recuperar el resultado de Terra después de una caída del backend**. No es posible con `store:false` y una llamada síncrona. La disponibilidad vuelve por vencimiento y la ejecución iniciada puede quedar como diagnóstico; no se incorporan cola durable, reintento automático ni almacenamiento remoto de respuestas.

El responsable aprobó y cerró la autoridad de HFSQL, las reglas de reconciliación, la persistencia anticipada y el tratamiento de fallos parciales el 26/11/2026. La recuperación de borradores parciales de Review quedó fuera del alcance. La reserva simplificada, el backend de matching operativo y la pantalla de Preparación están implementados y validados (E2E real del 27/11/2026); antes de Revisión de factura se incorporará el código de barras faltante en Preparación; después, Revisión y la activación controlada desde la bandeja. La exigencia global de reserva permanece desactivada y la migración de reserva sólo se aplicó en `compras_e2e`.

## 12. Preparación de factura implementada y prueba E2E real (27/11/2026)

### 12.1 Implementación

**Pantalla.** Ruta nueva `/documentos-compras/:documentoId/preparacion-factura` (sólo con `laboratorioIaHabilitado()`), independiente de las pantallas históricas: `Labo2Page`, `Labo2ReviewPage`, sus rutas y la bandeja **no se modificaron** y la bandeja todavía no apuntaba a la ruta nueva (*histórico:* desde el 01/12/2026 la bandeja apunta al circuito operativo; ver la sección 13). Distribución de 5.1: documento original a la izquierda; a la derecha, contador `resueltos / requeridos`, filtro `Todos / Solo pendientes`, renglones en orden documental con sugerencias, «Usar» / «Elegir», búsqueda de otro artículo, «Cambiar» en lo guardado, conflicto de código con reasignación expresa del operador, reintento y Procesar factura con tiempo transcurrido real.

**Frontend (archivos nuevos o modificados).** `PreparacionFacturaPage.jsx`, `PreparacionRenglon.jsx`, `DocumentoFacturaPanel.jsx`, `usePreparacionFactura.js`, `preparacionFacturaEstado.js` (estado derivado puro), `matchingOperativoService.js` (cliente de las tres rutas), `AppRouter.jsx` (ruta), `reservaDocumentoService.js` (la integración con `apiClient` reconoce `/matching-operativo/documentos/:id`; corrección de 12.2). `useReservaDocumento.js` ya existía desde la reserva consolidada.

**Backend.** `matchingOperativoDocumentoService.js` (reconciliación, confirmación y gate sin PackCompra), `laboratorio2Service.js` (familia `FISCAL_AUTONOMA_SIN_PACK_1`, aditiva), `matchingOperativo.controller.js` y `matchingOperativo.routes.js`: `POST /api/matching-operativo/documentos/:id/procesar` (gate y, sólo si es completo, la consulta económica existente con la familia sin PackCompra; ante vinculaciones pendientes responde `409 MATCHING_INCOMPLETO` con la lista y **no** consulta a Terra). Sin migraciones nuevas.

**Componentes y servicios reutilizados sin modificar:** `sincronizadorPresentaciones` (serialización por renglón), `BuscadorArticulos`, candidatos fuzzy (`obtenerCandidatos`), `obtenerPdf`, `obtenerContextoLaboratorio`, `articulosService`, `prepararLabo2` (la pantalla pasa la familia como parámetro; el servicio compartido no cambió) y los módulos de ad87f5f (`entradaSinPackLaboratorio2.js`, `promptsLaboratorio2FiscalAutonomaSinPack.js`). La reserva se integra por capas externas comunes.

### 12.2 Reserva documental y doble adquisición bajo React StrictMode

**Migración.** `20261125000000_reserva_trabajo_documento` se aplicó el 27/11/2026, con autorización expresa, **únicamente en `compras_e2e`** (SES TEST E2E): antes de ejecutarla se verificó que la conexión apuntara a `compras_e2e` y que fuera la única migración pendiente (13 aplicadas y 14 carpetas, ninguna fallida). Quedó registrada con un paso aplicado y la tabla `compras_reservas_documento` con sus nueve columnas obligatorias y los índices `compras_reservas_documento_pkey` e `ix_reservas_documento_vence`. `compras_dev` y las demás bases no se tocaron y siguen sin ella.

**Defecto.** La primera apertura real mostró «Factura en uso» con el propio usuario como titular. Causa raíz (evidencia: fila persistida con `version = 1`, sin renovaciones, y reproducción con el servicio real del backend en memoria): `main.jsx` envuelve la aplicación en `StrictMode`, que en desarrollo ejecuta el efecto de `useReservaDocumento` dos veces; `registro.adquirir` salía dos veces con la misma instancia y `token: null`; el servidor aceptaba el primero y rechazaba el segundo con `409 FACTURA_EN_USO` (comportamiento correcto), y la respuesta de rechazo sobrescribía en el cliente el estado `ACTIVA`. El defecto era del registro de reservas del frontend (mecanismo general), no del servidor ni de la integración de Preparación.

**Corrección mínima.** `crearRegistroReservas.adquirir` reutiliza la **adquisición en curso del mismo documento** (misma promesa); al terminar, con éxito o con fallo, la entrada se descarta y un reintento sale como pedido nuevo. Sólo `reservaDocumentoService.js`: el backend, StrictMode y la exclusividad no cambiaron. Otra pestaña (otra `instanciaId`) u otro operador sigue recibiendo `FACTURA_EN_USO`. Renovación, vencimiento y liberación conservan su comportamiento.

### 12.3 Protección contra procesamiento duplicado

Hallazgo P1 de la auditoría de Codex: tras una interpretación exitosa se podía pulsar de nuevo Procesar factura. Corrección (sólo frontend): `crearGuardaProcesar` permite una sola invocación en curso y ninguna después de un éxito (devuelve `null`), y se libera ante un fallo; la página bloquea Procesar y los controles de edición una vez procesada y muestra «La factura ya fue procesada.»; la reserva se conserva. Cuando se implemente Revisión, este estado final se reemplazará por la navegación automática.

### 12.4 Defecto de reconciliación detectado en la prueba E2E

Con Lincoln, Preparación mostró 11/11 «Guardado» y habilitó Procesar, pero el gate rechazó nueve renglones («HFSQL no tiene la relación proveedor-artículo») sin consultar a Terra. Causa raíz, verificada en sólo lectura: los 11 renglones tenían una confirmación histórica del 20/11 (flujo anterior de sólo matching: `matchingCorrecto: true`, estado `PENDIENTE`) y las relaciones de nueve de esos artículos **no existían** en HFSQL; la regla de «Guardado» de la pantalla, simplificada al retirar el PackCompra, aceptaba la confirmación sin contrastarla con la reconciliación. La verificación previa (`prepararLabo2`) no consulta HFSQL por diseño y el gate actuó correctamente. Corrección (sólo frontend): la regla de 8.8 (HFSQL como verdad; reconciliación de todos los renglones al cargar; candidato pendiente cuando sólo existe el aprendizaje). Resultado verificado en lectura con el documento real: 2 renglones guardados (artículos 526 y 7035, con relación en HFSQL) y 9 pendientes con su artículo sugerido.

### 12.5 Pruebas automatizadas

- `matchingOperativoDocumento.test.mjs`: 60 pruebas (relación nueva con PackCompra 1; relación existente que conserva 1, 12, 0, 2,5 y 144; sólo código con `actualizarPackCompra: false`; sin escritura si el código ya coincide; rechazo de `packCompra` en el cuerpo; reasignación que conserva ambos packs; gate sin PackCompra).
- `preparacionSinPackIntegracion.test.mjs`: 7 pruebas de integración con el servicio de matching, el almacén por factura (directorio temporal) y `crearLaboratorio2Service` reales y doble de OpenAI y WebDev: reproducen el defecto latente (la familia habitual devolvía `PACK_COMPRA_PENDIENTE` en los renglones que la familia nueva prepara), verifican la ausencia de los cuatro canales y el procesamiento de punta a punta.
- `laboratorio2SinPack.test.mjs` y `laboratorio2SinPackInferencia.test.mjs`: 21 pruebas (la de aislamiento se actualizó: el servicio referencia por diseño la familia nueva, no INFERENCIA).
- `preparacionFacturaOperativa.test.mjs`: 23 pruebas (estado derivado, regla de Guardado con respaldo HFSQL, caso Lincoln 2/11, guarda contra reprocesamiento con un único POST, clientes HTTP, independencia de las pantallas históricas y ausencia de PackCompra en la interfaz).
- `reservaFacturaOperativa.test.mjs`: 30 pruebas, ocho nuevas (un solo POST ante dos adquisiciones simultáneas, StrictMode, fallo y reintento, competidores, renovación/vencimiento/liberación e integración con el servicio real del backend en memoria).
- Regresión completa: backend 2627 pruebas, 2599 pasan, 24 omitidas y 4 fallan (las mismas que ya fallaban: «ningún nombre de proveedor decide economía en el código productivo» y tres de «aislamiento PostgreSQL real»); frontend 1287 pruebas, 1286 pasan y falla «Nanni (ejecución guardada)», también preexistente. ESLint sin errores nuevos en los archivos de esta etapa; quedan dos errores preexistentes que no se corrigieron: `'Layout' is defined but never used` en `AppRouter.jsx` (archivo al que esta etapa sólo agregó la ruta nueva) y `'numero' is assigned a value but never used` en `adaptadorLaboratorio2Comprobante.js` (no modificado).

### 12.6 Pruebas reales con WebDev (27/11/2026)

Tres pruebas reales autorizadas contra el procedimiento de actualización de relación, en SES TEST E2E (proveedor 83, artículos 12892 y 12885): (1) creación de una relación con PackCompra 1; (2) actualización sólo del código con `actualizarPackCompra: false`, que conservó el PackCompra 12 existente; (3) reasignación autorizada de código, que conservó ambos PackCompra (12 y 1) y dejó el código `"0"` en la relación anterior. Todas devolvieron `ok: true` y `procesados: 1`, sin duplicados ni múltiples titulares. **Las dos relaciones de prueba (12892–83 con código `TESTPK-B2` y PackCompra 1, y 12885–83 con código `"0"` y PackCompra 12) permanecen en HFSQL pendientes de eliminación manual por el propietario.** Registro de la prueba en `~/.ses-compras/experimentos/webdev-pack-pruebas/registro-pruebas.json` (fuera del repositorio).

### 12.7 Dictámenes de Codex y correcciones realizadas durante las pruebas

- Auditoría de cierre de los experimentos sin PackCompra (27/11/2026): P1 y P2 resueltos o aceptados (8.7).
- Auditoría de Preparación: **favorable**, salvo el hallazgo P1 (reprocesamiento accidental) que se corrigió (12.3); con ello Codex lo declaró **cerrado**. El hallazgo P3 era esta actualización documental.
- Correcciones surgidas durante la prueba E2E: doble adquisición de la reserva bajo StrictMode (12.2); confirmaciones históricas mostradas como guardadas sin respaldo en HFSQL (12.4).

### 12.8 Resultado de la prueba E2E real: Lincoln 0004-00254179

**Entorno y documento.** SES TEST E2E (`compras_e2e`), operador `operador_e2e`; documento `5003c96d-99a1-4704-b8ba-da925f3c2935`, Factura A 0004-00254179 del 10/09/2026, proveedor Lincoln Refrescos (SES 149), OCR liviano Terra ya realizado (no se repitió); frontend en el puerto 4174 y backend real en el 3001.

**Matching y HFSQL.** Resultado inicial 2/11 resueltos (renglones 1 y 10) y 9 pendientes con sus artículos sugeridos. El propietario confirmó los nueve desde la pantalla. Verificación posterior en sólo lectura contra una referencia previa de los ocho artículos pendientes: las 11 relaciones existen con el código del documento y código único; las nueve nuevas quedaron con `PackCompra` 1; las preexistentes conservaron su valor (artículo 526 = 0, artículo 7035 = 24); **0 diferencias** en 23 campos económicos por artículo (descripción, costo, utilidades 1 a 5, familia de precios, IVA, impuestos internos y de combustible, moneda, costo de proveedor y última compra). El aprendizaje PostgreSQL ya existía y coincidía (13 mapeos, sin códigos duplicados, sin modificaciones) y las confirmaciones documentales coincidían con HFSQL.

**Ejecución.** Una única ejecución nueva, `68890444-a620-4fb2-be6b-870648a552dd`, `COMPLETADA`, creada el 27/11/2026 a las 18:45 (hora local): `LABORATORIO_2_PROMPT_8_8_SIN_PACK_FISCAL_AUTONOMA_1` (huella de las instrucciones enviadas verificada contra `c80065f0…324546`), esquema `LABORATORIO_2_RESPUESTA_FISCAL_INCERTIDUMBRE_1`, `gpt-6.1-terra` con razonamiento `low` (solicitado y utilizado), PDF como imagen directa en alta calidad, matching de los 11 artículos. La solicitud efectiva contiene **cero** apariciones de los cuatro canales de PackCompra (y de `packCompra`, `pack_compra` y `unidadesPorPack`); conserva `unidadesPorPackVenta` y el costo de referencia.

**Resultado económico.**

| Ren | Artículo | Cantidad | Costo unitario | Neto | Impuesto interno |
| --- | --- | --- | --- | --- | --- |
| 1 | 526 | 6 | 1998,1583 | 11.988,95 | 1.072,69 |
| 2 | 522 | 12 | 2059,5733 | 24.714,88 | 1.060,80 |
| 3 | 5004 | 6 | 2033,66 | 12.201,96 | 0,00 |
| 4 | 5015 | 6 | 2033,66 | 12.201,96 | 0,00 |
| 5 | 5343 | 6 | 0,00 | 0,00 | 0,00 |
| 6 | 13379 | 6 | 0,00 | 0,00 | 0,00 |
| 7 | 6881 | 24 | 1358,7425 | 32.609,82 | 4.294,52 |
| 8 | 4973 | 12 | 901,405 | 10.816,86 | 915,68 |
| 9 | 5072 | 12 | 929,235 | 11.150,82 | 452,77 |
| 10 | 7035 | 18 | 772,3728 | 13.902,71 | 1.183,78 |
| 11 | 13319 | 6 | 715,655 | 4.293,93 | 574,85 |

Los renglones 5 y 6 son packs totalmente bonificados (P.UNIT igual a BONIF.). Pie fiscal: subtotal 133.881,88; impuestos internos 9.555,09 (igual a la suma de los renglones); IVA 21 % 28.115,20; percepción IIBB 0,00; percepción 5329 4.016,46; **total 175.568,63** (diferencia de conciliación 0,00). La suma de netos por renglón (133.881,89) y la del IVA por renglón (28.115,19) difieren en 0,01 del pie por redondeo. Sin alternativas de cantidad. Advertencias: en los renglones 10 y 11 el OCR trae `0.018` y `0.006` sin unidad explícita y Terra los interpretó como 18 y 6 unidades; ICL/ITC e IDC quedaron sin importe con origen `INCIERTO`; el IVA por renglón es `INFERIDO`.

**Comparación con las ejecuciones anteriores de Lincoln (nueve).** Cantidad física, neto e impuesto interno por renglón y total del pie coinciden con todas las ejecuciones que usaron la misma interpretación, incluida la última con PROMPT_8.8 habitual y PackCompra (`b4090a67`); las únicas diferencias son de precisión decimal del costo unitario y de formato (`0` frente a `0.00`). Dos ejecuciones antiguas con el prompt de modalidad (8.4) leyeron el renglón 10 como 0,018 o 0,432 unidades y el 11 como 0,006 o 0,144; esta ejecución no.

**Costo y tiempo.** Costo **estimado** USD 0,0361 con la tarifa configurada (1 por millón de entrada y 5 por millón de salida; no es el costo facturado, que no se verificó): 12.400 tokens de entrada, 4.748 de salida y 516 de razonamiento. Duración 55,3 s. La ejecución habitual anterior con PackCompra costó USD 0,0368 y usó 12.768 tokens de entrada.

**Reserva y registro.** La reserva siguió vigente para `operador_e2e` durante toda la prueba (renovada por la actividad) y se conserva tras el procesamiento. El documento permaneció `PENDIENTE`, con `comprobante_id` y `remito_id` nulos y sin comprobantes creados ese día: **no se registró ningún comprobante**. La validación económica y la verificación de la ejecución quedan para Revisión (los campos `validacion` y `verificacion` de la ejecución están vacíos en esta etapa).

### 12.9 Limitaciones de las verificaciones realizadas

- Una sola factura, un proveedor y un operador; evidencia en una empresa de prueba. No mide repetibilidad ni otros proveedores.
- El costo informado es una estimación con la tarifa configurada; no se contrastó con la facturación del proveedor de IA.
- La ficha de WebDev no informa el precio de venta: sólo se compararon costo, utilidades, familia de precios e impuestos. Los datos que sí se ven no cambiaron.
- La comparación económica antes y después usó la referencia tomada inmediatamente antes de las confirmaciones; la verificación del renglón 2 (confirmado antes) se hizo con evidencia indirecta (no había foto previa).
- Las respuestas de Terra se comparan entre sí, no contra una verdad documental independiente por renglón.
- La verificación de «sin registro de comprobante» se limita al estado del documento y al conteo de comprobantes de la empresa de prueba ese día.
- Las dos relaciones de prueba WebDev del 27/11/2026 siguen en HFSQL (12.6).
- Riesgo residual de creación concurrente: dos operadores que crearan simultáneamente la relación de un mismo artículo podrían, en teoría, pisar con 1 un PackCompra recién cargado por otro; la reserva por factura lo mitiga, pero dos facturas distintas del mismo proveedor y artículo no están cubiertas.
- La hidratación a NuevoComprobante y la nueva familia: el adaptador de NuevoComprobante lee `packCompraConfirmadoRevision`; debe verificarse al implementar Revisión.

### 12.10 Preservación

Circuitos históricos (Laboratorio 2, Review V2, Review original, NuevoComprobante, hidratación, OCR), WinDev, `PROMPT_8.8` y todas las versiones anteriores de los prompts, y `PROMPT_8.8_SIN_PACK_INFERENCIA` (aislado y sin integrar) no se modificaron.

### 12.11 Pendientes (no implementados)

> **Actualización del 01/12/2026:** los puntos 1 a 5 de esta lista fueron implementados (códigos de barras en `924450e`; Revisión, navegación, hidratación y activación desde la bandeja en la consolidación de la sección 13). Los pendientes vigentes están en la sección 13.6. La lista siguiente conserva lo registrado el 27/11/2026.

1. **Ingreso opcional de códigos de barras faltantes en Preparación**, antes de comenzar Review (definido el 28/11/2026; reemplaza su ubicación inicial en Revisión): ver [Recepción móvil y mantenimiento de artículos](Recepcion-Movil-y-Mantenimiento-de-Articulos.md), sección 3.
2. **Pantalla operativa de Revisión de factura** (Fase 2).
3. **Navegación automática de Preparación a Revisión** conservando la reserva documental (reemplazará el estado final «Factura procesada»).
4. **Validación económica, confirmación del operador e hidratación a NuevoComprobante** desde el nuevo circuito (incluido que la hidratación y la verificación reconozcan la familia `FISCAL_AUTONOMA_SIN_PACK_1`).
5. **Activación del nuevo circuito desde la bandeja de documentos** (Fase 3), incluida la activación de `SES_RESERVA_DOCUMENTO_EXIGIDA` y la aplicación de la migración de reserva en las demás bases empresariales.
6. **Inferencia de PackCompra** (`PROMPT_8.8_SIN_PACK_INFERENCIA`) pospuesta a una etapa futura; sólo propondrá y nunca bloqueará una factura.
7. Eliminación manual de las dos relaciones de prueba WebDev (12.6), que requiere autorización propia.

## 13. Consolidación del circuito operativo (01/12/2026)

Esta sección es la **referencia vigente**: describe el estado final del circuito y prevalece sobre lo que las secciones 8 a 12 describen como pendiente o futuro. Esas secciones conservan el diseño y la historia. Estado de Git: consolidado en el commit `f928cda`.

### 13.1 Circuito y rutas

Bandeja → **Preparación** (`/documentos-compras/:id/preparacion-factura`) → **Revisión** (`/documentos-compras/:id/revision-factura`) → **ingreso** (`/documentos-compras/:id/ingreso-factura`, que hidrata `NuevoComprobante` sin cambiar su contrato) → registración. Ninguna de esas rutas depende de `SES_LABORATORIO_IA_HABILITADO`. `Labo2Page`, `Labo2ReviewPage` y sus rutas `/labo-2…` se conservan como referencia experimental. Review V2 (`/revisar`) no depende de las banderas del laboratorio. Desde la Etapa 6 (07/12/2026), las rutas `/labo-2…` y Review V2 existen sólo en DEV.

La bandeja decide el destino con `resolverRutaDocumento` (`rutaRegistroDocumento.js`), usando la última ejecución de la familia `FISCAL_AUTONOMA_SIN_PACK_1` (las experimentales no la desplazan): sin ejecución → Preparación; ejecución sin confirmar → Revisión; ejecución confirmada con decisiones ligadas y documento confirmado → ingreso. Desde la Etapa 7 (07/12/2026, auditada y versionada en `6cd7885`) los indicadores de Review V2 o del Laboratorio 2 histórico ya no cambian el destino ni se leen archivos; un error indeterminado no navega y pide reintentar. La bandeja muestra «Datos extraídos» y un único botón «Continuar», y `/documentos-compras/:id/ingresar` existe sólo en DEV. Confirmar la Revisión anula la confirmación documental anterior: si falla la nueva, la factura vuelve a Revisión y no puede registrarse ([documento 11](../01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), sección 26.5).

### 13.2 Pantalla de Revisión

`RevisionFacturaPage` (`useRevisionFactura`, `revisionFacturaEstado`, `RevisionRenglones`, `TributosRevision`, `EvidenciaDocumental`): presenta el resultado de Terra sin recalcularlo; SES verifica, informa diferencias en lenguaje del operador y bloquea las materiales. Las correcciones del operador las aplica y verifica el servidor (`POST /api/matching-operativo/documentos/:id/revision`, sólo lectura con cuerpo). La confirmación (`PUT /api/matching-operativo/documentos/:id/ejecuciones/:ejecucionId/confirmacion-review`) queda atada a la ejecución vigente. Las decisiones persisten juntas en esa confirmación final; no hay borradores parciales.

### 13.3 Reserva

Preparación, Revisión e ingreso usan la reserva documental (`useReservaDocumento`, `AvisoReservaFactura`); las pantallas históricas y Review V2 se envuelven con `RutaConReserva`. Con `SES_RESERVA_DOCUMENTO_EXIGIDA=true` toda mutación sobre una factura exige token e instancia; el matching operativo y la confirmación de una ejecución operativa la exigen siempre. Pruebas reales con dos operadores (01/12/2026): «Factura en uso» en Preparación y en Laboratorio IA histórico, «Eliminar» rechazado con reserva ajena, traspaso entre usuarios y liberación verificada en la base. La reserva se libera al salir y al registrar (dentro de la misma transacción).

### 13.4 Independencia del Laboratorio IA y aislamiento

- Rutas del laboratorio disponibles sin la bandera, también en producción, porque las usa el circuito: `GET /api/laboratorio-2/documentos/:id/entrada` (sólo con `familia=FISCAL_AUTONOMA_SIN_PACK_1`), `GET …/hidratacion-compacta` y `GET /api/laboratorio-ia/documentos/:id/contexto`. El resto responde 404; las presentaciones y la confirmación operativas usan `/api/matching-operativo`.
- **Aislamiento (hallazgo bloqueante de Codex, resuelto):** con el laboratorio deshabilitado, la hidratación sin `familia` responde 404 y las rutas experimentales de confirmación no están disponibles. En DEV, con el laboratorio habilitado, el acceso experimental se conserva. La confirmación de una ejecución operativa exige siempre la reserva (409 `RESERVA_REQUERIDA` sin ella).
- Frontend: el botón «Laboratorio IA», las seis rutas experimentales y el «Recorrido experimental» de Review V2 dependen de `laboratorioIaHabilitado()` (sólo en desarrollo, salvo que `VITE_LABORATORIO_IA_HABILITADO` valga `false`; en un build de producción nunca). El botón y la ruta de Review V2, y la ruta `/ingresar`, dependen de `reviewV2Habilitada()` (sólo en desarrollo). El backend aplica su propia protección: con `NODE_ENV=production` responde 404.
- Persistencia: las ejecuciones y confirmaciones operativas están sólo en el PostgreSQL de cada empresa; las experimentales, en archivos bajo `laboratorio-ia/`. El circuito operativo no lee ni escribe esos archivos. Los resultados anteriores no se migraron ni se borraron ([documento 11](../01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md)).

### 13.5 Validación

- Pruebas automáticas relevantes: `laboratorioDeshabilitadoHttp` (14, routers, controladores, guard, servicio y `errorHandler` reales con usuarios autenticados y reservas en memoria), `visibilidadLaboratorioIa` (5, sobre el código fuente), `bandejaCircuitoOperativo`, `aislamientoEjecucionesOperativas`, `reservaMultioperador`, `revisionFacturaOperativa`, `erroresDominioHttp`. Con la corrección removida en memoria, 8 de las 14 pruebas HTTP fallan (control de que detectan el defecto).
- E2E reales: Lincoln A 0004-00254179 (comprobante 15, `stockMovId` 14344) y Nexo A 0002-00019353 (comprobante 16, `stockMovId` 14345) con el circuito completo y la exigencia de reservas activa.
- Auditoría de Codex favorable (con el hallazgo bloqueante corregido) y reauditoría focalizada favorable.

Posterior a la consolidación de la persistencia (07/12/2026): el propietario probó la reanudación con Trafigura A 1111-00197635 (abrió Preparación) y Lincoln A 0004-00254179 (abrió el ingreso), sin repetir OCR ni Terra y sin registrar; la validación integral con servicios simulados está en el [documento 11](../01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), sección 27.

### 13.6 Pendientes y limitaciones (sin implementar)

Selector compacto con tres o más candidatos SES en Preparación; advertencia de impuestos internos inferidos en cero sin indicios documentales; mejora futura de utilidad y precio de venta durante el ingreso; reservas y concurrencia no verificadas en la aplicación real (peticiones autenticadas contra el puerto 3001, pantallas históricas con la exigencia activa); el diálogo «Eliminar documento» permanece abierto tras un rechazo (observación menor de UX); existencias por depósito de los E2E sin verificar. Ver [Estado-Actual](../00-Proyecto/Estado-Actual.md) para la lista completa.
