# SES Compras — Interfaces operativas de preparación y revisión de facturas con IA

**Estado:** diseño funcional y planificación técnica actualizados y aprobados; implementación de las pantallas y de la persistencia anticipada no iniciada

**Fecha:** 26/11/2026

**Punto de corte:** commit `0e74a72`; existen cambios funcionales sin consolidar de la Etapa 1 que esta actualización documental no modifica ni valida

**Alcance:** nuevas interfaces operativas construidas sobre el circuito consolidado de Laboratorio 2 con PROMPT_8.8, incorporando persistencia anticipada del matching y reserva exclusiva; sin modificar OCR, interpretación económica, verificación SES, hidratación ni NuevoComprobante

## 1. Propósito y límites

La investigación y las pruebas funcionales de Laboratorio 2 con PROMPT_8.8 (`FISCAL_AUTONOMA_1`) están cerradas satisfactoriamente en los alcances de interpretación económica e hidratación de NuevoComprobante. Esta etapa diseña una experiencia operativa más compacta para ingresar facturas mediante IA, trabajando sobre excepciones y conservando visible el documento original.

La etapa es exclusivamente de **diseño, análisis y planificación**. No implementa pantallas, no modifica rutas, componentes, servicios, contratos, persistencia ni pruebas. Tampoco consulta a la IA ni registra comprobantes.

Las dos nuevas pantallas serán:

1. **Preparación de factura**: identificación del artículo SES y confirmación de PackCompra.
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
- artículo SES y PackCompra operativo;
- conceptos no comerciales visibles en su posición, compactos y sin exigir artículo;
- pendiente destacado; renglón confirmado compacto y editable mediante una acción secundaria;
- selección de artículo mediante candidatos existentes y `BuscadorArticulos`;
- elección `Unidades` o `Pack ×N` con guardado automático usando el sincronizador actual;
- feedback discreto por renglón: guardando, guardado, error o estado desconocido;
- después de resolver, foco o desplazamiento hacia el siguiente pendiente sin cambiar el orden.

No se mostrará la entrada JSON, el selector de interpretación, la imagen directa experimental, contexto comercial, modo documental, modelo, razonamiento, huellas, métricas, evaluaciones ni historial de ejecuciones.

### 5.2 Acción Procesar factura

- única acción principal;
- habilitada sólo cuando `prepararLabo2` informa `preparada: true` y no hay mutaciones por renglón pendientes o desconocidas;
- llamada sin selección de familia, modelo o contexto comercial, para que el backend use la interpretación habitual PROMPT_8.8;
- durante la llamada: controles mutables deshabilitados, mensaje «Puede demorar más de un minuto» y contador real `mm:ss` basado en tiempo transcurrido;
- sin porcentaje, pasos ficticios ni estimación de finalización;
- ante éxito: navegación automática a Revisión de factura;
- ante error: mensaje accionable y reintento, conservando matching y PackCompra ya confirmados en el servidor.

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
| middleware/servicio de reserva | exigir propiedad vigente y revalidarla antes de publicar la mutación; su simplificación se decide aparte |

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

Un renglón sólo queda plenamente resuelto cuando existe una relación proveedor-artículo válida en HFSQL y un `PackCompra` positivo. La recuperación del PackCompra debe provenir de esa relación vigente; el valor aprendido en PostgreSQL no sustituye esa comprobación. Los renglones ya resueltos correctamente no requieren una reconfirmación artificial.

Estas reglas se aplican exclusivamente a las nuevas pantallas operativas. No se cambia retroactivamente el comportamiento de Laboratorio 2, Review ni de los circuitos históricos. Tampoco se amplía en esta etapa la sincronización general del catálogo: sus límites se documentan y prueban, pero no se convierten en un proyecto de réplica HFSQL–PostgreSQL.

### 8.2 Persistencia anticipada al confirmar el matching

Cuando el operador confirma un artículo o PackCompra pendiente, una única operación backend debe coordinar, en este orden:

1. crear o actualizar en HFSQL la relación proveedor-artículo, el código utilizable y el PackCompra mediante el procedimiento WebDev ya probado;
2. guardar o actualizar el aprendizaje correspondiente en PostgreSQL;
3. persistir la confirmación por factura y renglón que consume Laboratorio 2.

Si la relación HFSQL ya es inequívoca y correcta, la primera etapa se considera satisfecha sin reescribirla ni pedir confirmación: el backend completa automáticamente sólo el aprendizaje o el registro por factura que falten. El mismo principio de «ejecutar únicamente lo faltante» se aplica a los reintentos.

La respuesta HTTP 200 de WebDev no basta: el backend debe validar también el `ok` funcional del cuerpo. Los conflictos, duplicados y reasignaciones deben conservar el contrato del procedimiento provisto; una reasignación requiere la autorización explícita prevista por ese contrato y no puede inferirse silenciosamente.

No se introduce una transacción distribuida. Si una etapa posterior falla, se conserva lo que ya tuvo éxito, el renglón queda pendiente con un error visible y el reintento ejecuta únicamente lo que todavía falta. Las tres operaciones deben ser idempotentes. La interfaz sólo muestra el renglón como `Guardado` y lo compacta cuando el servidor verifica todas las etapas requeridas.

La operación debe ejecutarse bajo la reserva vigente de la factura y reutilizar la serialización por renglón de `sincronizadorPresentaciones.js`. No se agrega un segundo lock PostgreSQL específico para matching. La protección frente a un propietario vencido o reemplazado pertenece al contrato transversal de reserva y debe validarse antes de aceptar o publicar cada mutación; esta planificación no da por resuelta esa garantía en los cambios funcionales sin consolidar.

### 8.3 Reserva exclusiva de trabajo

La reserva es por empresa y factura, no por pantalla ni ejecución. Abarca desde la apertura de cualquier acceso operativo de la factura hasta la salida de NuevoComprobante, la cancelación o la registración. Las rutas nuevas, las rutas históricas de Laboratorio 2, Review V2 y los ingresos existentes deben pasar por el mismo guard de reserva. Los componentes históricos y NuevoComprobante no se modifican: la integración se realiza en el enrutamiento, el cliente HTTP y middleware backend.

No se ofrece modo de sólo lectura. La bandeja puede seguir mostrando el documento y quién lo tiene reservado, pero entrar al circuito operativo requiere adquirir la reserva. Las lecturas técnicas indispensables pueden continuar, mientras todas las mutaciones sobre esa factura exigen un token de reserva vigente. Esto incluye matching, PackCompra, preparación/consulta de Terra, confirmación de Review, confirmación documental y las mutaciones del ingreso asociadas al documento. El middleware debe ser común para evitar una ruta alternativa sin control.

Cobertura mínima inventariada:

| Acceso actual | Cobertura requerida |
| --- | --- |
| `/documentos-compras/:documentoId/revisar` y `/ingresar` | guard de ruta; mutaciones de Review y registro condicionadas por reserva cuando llevan `documento_id` |
| `/documentos-compras/:documentoId/laboratorio-ia` | guard de ruta; presentaciones, cambio de artículo, decisiones e interpretación protegidos |
| `/documentos-compras/:documentoId/labo-2`, `/review` y `/ingreso` | guard de ruta; modo documental, consulta, evaluación, confirmación y registro protegidos |
| nuevas Preparación y Revisión | adquisición obligatoria antes de cargar estado editable |
| extracción, verificación, confirmación o eliminación directa del documento | middleware de reserva en las rutas mutantes por `:id` |
| `/comprobantes/registrar` | exigir la misma reserva sólo cuando el alta proviene de un documento y transporta su `documento_id`; las altas manuales quedan ajenas |
| imagen directa | no requiere reserva antes de crear el documento; una vez creado, debe adquirirla antes de componer o continuar |

Los GET de bandeja, estado y PDF pueden servir a listados o diagnóstico, pero no deben componerse como una pantalla operativa alternativa para otro operador. La UI bloqueada no ofrece controles ni continuidad en modo lectura.

Se recomienda una tabla PostgreSQL de una fila por documento con: token aleatorio, usuario, instantánea de login visible, adquisición, última renovación, vencimiento, versión y, cuando corresponda, ejecución Terra activa, token de procesamiento, heartbeat del backend y solicitud de liberación al finalizar. `req.auth` aporta `usuarioId` y `login`, suficientes para identificar e informar al titular sin aceptar un nombre enviado por el navegador.

Operaciones atómicas recomendadas:

- adquirir o reanudar con el mismo token;
- renovar;
- liberar normalmente;
- consultar titular/estado;
- marcar inicio, heartbeat y final de procesamiento Terra;
- validar token y vigencia en cada mutación.

Una adquisición competidora devuelve `409` con un código estable y datos mínimos del titular y vencimiento; una escritura con token vencido, reemplazado o ajeno devuelve otro `409` estable. El cliente HTTP debe conservar el estado y el código de dominio, y las pantallas operativas deben traducirlos a «factura en uso» o «reserva vencida», abandonar el estado editable y permitir volver a la bandeja. No se agrega desbloqueo forzado, administración ni transferencia.

### 8.4 Temporización y abandono

Se mantienen como valores iniciales configurables heartbeat del navegador cada **15 segundos** y vencimiento a los **120 segundos**. La relación 8:1 tolera pausas breves y throttling de pestañas en segundo plano; la contrapartida aceptada es que un cierre inesperado puede demorar hasta dos minutos en liberar la factura. Debe usarse tiempo del servidor. `pagehide`/`sendBeacon` puede solicitar liberación como optimización, pero el vencimiento es la garantía.

Al vencer, la pestaña no puede seguir escribiendo. Puede intentar adquirir una reserva nueva; si otro operador ya la obtuvo, queda bloqueada. Las confirmaciones de matching ya completadas en el servidor permanecen disponibles. El heartbeat no se suspende por `document.hidden`.

### 8.5 Coordinación con Terra

Al iniciar una consulta se valida la reserva y se marca en PostgreSQL la ejecución activa. Mientras el backend mantenga un heartbeat de procesamiento reciente, la factura no se libera ni puede ser adquirida por otro operador, aunque haya vencido el heartbeat del navegador o se haya pedido salir.

Al completar o fallar Terra, primero se persiste el estado de la ejecución y después se cierra la marca de procesamiento. Si el operador ya abandonó o su reserva venció, la fila se libera; el resultado queda guardado y el siguiente operador puede recuperarlo. Si sigue presente, conserva su reserva.

El heartbeat de proceso debe tener un plazo propio, menor que el bloqueo indefinido y mayor que varias renovaciones. Como punto inicial se propone 15 segundos de renovación y 60 segundos de gracia. Ante caída del backend, una tarea de reconciliación marca la consulta como interrumpida cuando el heartbeat de proceso queda obsoleto, libera la reserva y, si es posible, cambia la ejecución huérfana de `INICIADA` a `FALLIDA` con una causa técnica explícita.

No se promete recuperar la respuesta de Terra tras una caída del backend: con la arquitectura actual y `store:false` no existe fuente de donde obtenerla. Convertir la inferencia en trabajo durable, cambiar el almacenamiento del proveedor o incorporar una cola persistente sería otra ampliación funcional/técnica y requiere autorización separada.

### 8.6 Decisiones restantes cerradas

- **Ejecuciones:** no hay herencia ni traslado de decisiones. Se preservan todas.
- **Edición:** Review resuelve interpretación documental; NuevoComprobante corrige y registra. Review sólo ofrece las decisiones vigentes.
- **Artículos:** se crean en WinDev y luego se buscan/vinculan desde SES Compras. No hay alta web.
- **Confirmaciones:** tipo, proveedor y total conservan sus gates actuales.
- **Pantallas históricas:** permanecen intactas, pero participan de la reserva mediante capas externas comunes.

## 9. Orden de implementación recomendado

### Fase 0 — Cerrar la reserva transversal en una sesión separada

1. Simplificar y validar el diseño de reserva exclusiva sin modificarlo en esta sesión documental.
2. Resolver dentro de ese contrato la revalidación del propietario antes de persistir o publicar una operación iniciada con una reserva que luego venció o fue reemplazada.
3. Validar exclusividad, heartbeat, vencimiento, procesamiento Terra, rutas cubiertas y PostgreSQL real.
4. Separar de la futura consolidación de reserva cualquier implementación de borradores parciales de Review, porque dejó de integrar el alcance funcional aprobado.
5. Mantener el acceso habitual sin cambios hasta completar las pruebas de integración.

### Fase 1 — Preparación de factura

1. Implementar en backend la lectura y reconciliación PostgreSQL/HFSQL de 8.1, sin cambiar los circuitos históricos.
2. Encapsular el contrato WebDev probado y la orquestación idempotente HFSQL → PostgreSQL → matching por factura de 8.2.
3. Crear los componentes operativos nuevos y el panel de documento, sin tocar `Labo2Page`.
4. Reutilizar contexto, buscador, candidatos, almacén por factura y serialización de `sincronizadorPresentaciones.js`; no reutilizar como autoridad definitiva una resolución PostgreSQL no contrastada.
5. Implementar lista compacta, orden original, filtro de pendientes, confirmación anticipada y estados de guardado, conflicto y error parcial.
6. Usar `prepararLabo2` como gate final y agregar Procesar factura, tiempo transcurrido y estados de error.
7. Adquirir/renovar la reserva desde el guard ya validado y coordinarla con Terra según 8.5.
8. Agregar la ruta nueva sin cambiar todavía la bandeja; validar con respuestas simuladas, sin consultas reales a IA.

### Fase 2 — Revisión de factura

1. Crear `RevisionFacturaPage` sin tocar `Labo2ReviewPage`.
2. Reutilizar preparación del DTO, vista, catálogos, adaptador y gates existentes.
3. Integrar tabla, filtros, alternativas, tributos, resumen y las tres confirmaciones actuales.
4. Mantener las decisiones en memoria hasta la confirmación conjunta existente; no agregar borrador parcial.
5. Conservar la validación estricta y la asociación de decisiones a la ejecución vigente.
6. Mantener la reserva al continuar hacia el ingreso; liberar al finalizar o cancelar según el resultado.
7. Validar igualdad de DTO y bloqueos respecto del Review original.

### Fase 3 — Activación controlada

1. Probar rutas nuevas e históricas con la reserva activa.
2. Cambiar `rutaRegistroDocumento` sólo después de validar ambas pantallas.
3. Conservar accesos históricos para investigación, siempre sujetos a la misma reserva.
4. Ejecutar regresión completa y documentar resultados antes del commit funcional.

Este orden cierra primero la única garantía transversal de exclusividad, después incorpora el matching operativo en capas comprobables y recién entonces construye las pantallas. Permite validar cada ampliación sin cambiar todavía el acceso habitual.

## 10. Criterios de aceptación y pruebas

### 10.1 Matching y persistencia anticipada

- PostgreSQL y HFSQL coincidentes resuelven automáticamente el mismo artículo y PackCompra vigente.
- Una relación única sólo existente en HFSQL resuelve y completa el aprendizaje PostgreSQL.
- Un aprendizaje sólo existente en PostgreSQL se muestra como candidato y no como confirmación.
- Ante contradicción, prevalece HFSQL; ante multiplicidad de HFSQL, interviene el operador.
- `null`, vacío, espacios y `"0"` activan el aprendizaje por descripción únicamente en el nuevo circuito.
- Ningún renglón se considera resuelto sin relación proveedor-artículo válida y PackCompra positivo.
- Una relación ya correcta se acepta sin pedir una confirmación redundante.
- La confirmación nueva persiste en orden HFSQL → PostgreSQL → factura y sólo entonces se muestra guardada.
- Un HTTP 200 con `ok:false`, un conflicto o una reasignación no autorizada no se presentan como éxito.
- Un fallo parcial conserva operaciones exitosas, deja el renglón pendiente y un reintento idempotente completa únicamente lo faltante.
- La serialización por renglón evita dobles escrituras locales y la reserva rechaza resultados de propietarios vencidos o reemplazados.

Pruebas: matriz de reconciliación PG/HFSQL; código ausente; PackCompra cero o ausente; duplicados HFSQL; conflicto y reasignación autorizada; HTTP 200 funcionalmente fallido; fallos después de cada etapa; reintentos; dos empresas; relación ya vigente; dos solicitudes serializadas. Queda pendiente una prueba simultánea real del endpoint WebDev antes de activar el circuito; no se rediseña el procedimiento sin evidencia de esa prueba.

### 10.2 Reserva y concurrencia

- Sólo una pestaña/operador obtiene la reserva de una factura.
- El conflicto informa quién trabaja sin exponer datos innecesarios y no ofrece modo lectura.
- La misma sesión en otra pestaña también queda bloqueada, incluso si se abrió duplicando una pestaña, porque la identidad incluye la instancia de página y no sólo el usuario o un valor copiable de `sessionStorage`.
- Cada mutación rechaza token ausente, vencido, reemplazado o de otra factura.
- Heartbeats renuevan con tiempo servidor; ocho intervalos perdidos producen vencimiento con los valores iniciales.
- Salida normal libera; cierre, pérdida de red o suspensión liberan por vencimiento.
- Una pestaña vencida no puede modificar después de que otra adquirió la factura.
- El siguiente operador recupera el matching y PackCompra ya confirmados por el servidor.
- Rutas nuevas, Laboratorio 2 original, Review V2, Review original e ingreso quedan bajo la misma exclusión.

Pruebas: dos usuarios; dos pestañas del mismo usuario; duplicación de pestaña con almacenamiento clonado; carreras de adquisición; renovación concurrente; liberación idempotente; reloj simulado; token cruzado; mutación tardía; reinicio de frontend; inspección automatizada de rutas protegidas.

### 10.3 Terra y recuperación

- Una sola reserva puede iniciar una ejecución y una segunda consulta concurrente es rechazada.
- Si se corta HTTP pero Node continúa, Terra termina, la ejecución se guarda y la reserva se libera o conserva según la presencia del operador.
- Si el navegador abandona durante Terra, no se habilita otro operador mientras el heartbeat backend esté vivo.
- Si Terra termina después del abandono, el resultado se conserva y la factura queda disponible.
- Si Node cae, el heartbeat de procesamiento vence, la disponibilidad se recupera y la ejecución huérfana queda diagnosticable; no se declara recuperada una respuesta inexistente.
- Éxito, error, timeout y excepción al persistir limpian el estado de procesamiento mediante una secuencia verificable.

Pruebas: cliente HTTP abortado; promesa Terra controlada; salida durante proceso; resultado tardío; proceso huérfano y reconciliación; dos instancias de servicio contra la misma PostgreSQL; fallo entre persistencia de ejecución y liberación.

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

No se detecta incompatibilidad entre las restricciones y la persistencia anticipada si la reserva se cierra como capa transversal antes de activar las pantallas. Los riesgos y dependencias que deben controlarse son:

- que una mutación histórica quede fuera del middleware de reserva;
- que una caída ocurra entre guardar la ejecución y cerrar la marca de proceso; la reconciliación debe ser idempotente;
- que temporizadores del navegador sean ralentizados; el margen 15/120 reduce, pero no elimina, ese riesgo;
- que un despliegue con varias instancias requiera que todas compartan PostgreSQL y respeten el mismo token de procesamiento;
- que un proceso antiguo recupere conexión después de perder su token: antes de persistir o publicar el resultado debe revalidar su propiedad;
- que una lectura acelerada de PostgreSQL se acepte sin contraste con HFSQL;
- que un éxito HTTP de WebDev o un éxito parcial se confunda con la confirmación completa;
- que la concurrencia real del procedimiento WebDev presente un comportamiento no observado todavía.

Se acepta expresamente como límite de esta implementación **no recuperar el resultado de Terra después de una caída del backend**. No es posible con `store:false` y una llamada síncrona. El alcance aprobado recupera la disponibilidad, conserva resultados que sí llegaron al backend y deja diagnosticable la ejecución interrumpida. No se incorporarán cola durable, reintento automático ni almacenamiento remoto de respuestas.

El responsable aprobó la autoridad de HFSQL, las reglas de reconciliación, la persistencia anticipada y el tratamiento de fallos parciales el 26/11/2026. La recuperación de borradores parciales de Review quedó fuera del alcance y la simplificación de la reserva se realizará en una sesión posterior. Este documento consolida la planificación; no inicia la implementación ni valida los cambios funcionales actualmente sin commit.
