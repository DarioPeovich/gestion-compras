# 11 - Consolidación de la persistencia operativa en PostgreSQL (diseño técnico aprobado)

Documento rector del diseño técnico **aprobado por el propietario** para consolidar en PostgreSQL empresarial la persistencia operativa de SES Compras. Registrado el 04/12/2026 sobre el commit `df1a610` (diseño de despliegue, [documento 10](10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md)). Pertenece al bloque «Infraestructura transversal» del [Roadmap](../00-Proyecto/Roadmap.md) y se originó en la verificación técnica del diseño de despliegue seguro.

**El registro inicial (04/12/2026) fue exclusivamente documental.** Después, con planificación y autorización expresa del propietario etapa por etapa (sección 14), se implementaron las Etapas 1 a 7 (secciones 18 a 26), auditadas. Resta únicamente la Etapa 8, sin autorización. Estado actual: sección 17.

Clasificación de las afirmaciones:

| Etiqueta | Significado |
| --- | --- |
| **APROBADO** | Decisión conceptual o técnica aprobada por el propietario. Vigente como criterio; no autoriza a implementar. |
| **PENDIENTE DE VERIFICACIÓN** | Cuestión que depende de comprobar el repositorio al planificar cada etapa. No se resolvió aquí. |
| **FUERA DE ALCANCE / NO AUTORIZADO** | Expresamente descartado. Requiere justificación y aprobación expresa para incorporarse. |
| **EXISTENTE** | Comportamiento ya vigente en el repositorio que se preserva. |

## 1. Contexto y motivación

**EXISTENTE / HALLAZGO.** Durante la verificación técnica del diseño de despliegue seguro se detectó que parte del circuito operativo de Compras (matching por documento y ejecuciones económicas consultadas a Terra) sigue dependiendo de **archivos JSON provenientes de los laboratorios experimentales**. Con un servidor centralizado y dos instancias ESTABLE/PILOTO (documento 10), el estado funcional no puede depender del sistema de archivos de una instancia.

Se realizaron investigaciones de viabilidad y un diseño técnico con Codex, con una revisión final de seis aspectos técnicos; el propietario aprobó las decisiones resultantes, registradas a continuación.

## 2. Principio arquitectónico

**APROBADO.** Toda información funcional y operativa administrada por SES se persiste en **PostgreSQL**.

El sistema de archivos se reserva **exclusivamente** para:

- documentos originales (PDF);
- archivos temporales;
- logs exclusivamente técnicos;
- resultados exclusivamente experimentales.

**HFSQL conserva sus responsabilidades actuales.** **Ningún circuito productivo deberá depender de archivos JSON experimentales para recuperar su estado funcional.**

## 3. Modelo de persistencia

**APROBADO.** Se crean **dos tablas independientes** en la base PostgreSQL de **cada empresa** (Prisma multiempresa existente):

| Tabla | Cardinalidad | Contenido |
| --- | --- | --- |
| `compras_documentos_matching_operativo` | **1:1** respecto del documento | Matching operativo confirmado del documento |
| `compras_ejecuciones_economicas_operativas` | **1:N** respecto del documento | Historial de ejecuciones económicas operativas |

Criterios:

- Se **conservan las estructuras JSON actuales mediante JSONB**; las **columnas relacionales** se usan para identidad, integridad y selección.
- **Reutilizar Prisma multiempresa.**
- **No** se incorpora una tabla genérica de artefactos ni se usa `compras_documentos.datos_json` como depósito genérico.
- Las fechas usan **`Timestamptz(3)`**. Se mantiene la consistencia entre las fechas relacionales y sus equivalentes JSON mediante **un único valor temporal por evento lógico.**
- Las restricciones SQL garantizan **integridad estructural** y **no fijan valores literales** de versiones de contratos ni de familias operativas. **Las validaciones semánticas permanecen en código.**

### 3.1 Modelo físico aprobado

`compras_documentos_matching_operativo`:

| Campo | Tipo Prisma / PostgreSQL | Regla |
| --- | --- | --- |
| `documento_id` | `String @db.Uuid` | PK y FK a `compras_documentos.id` |
| `version_contrato` | `String @db.VarChar(80)` | Versión reflejada también en el JSON; no se fija un literal en SQL |
| `pdf_sha256` | `String @db.Char(64)` | Huella del PDF al que pertenece el matching |
| `contenido_json` | `Json @db.JsonB` | Estructura vigente del matching por documento, incluidos renglones e invalidaciones |
| `created_at` | `DateTime @db.Timestamptz(3)` | Fecha de creación |
| `updated_at` | `DateTime @db.Timestamptz(3)` | Última actualización |

- Relación Prisma 1:1 con `compras_documentos`, `onDelete: Cascade`, `onUpdate: Restrict`.
- La PK cubre la lectura por documento; no se agrega un índice redundante.
- La estructura JSON conserva la identidad documental, el artículo SES confirmado, `matchingCorrecto`, la huella de evidencia, la vigencia y el historial de invalidaciones. No incorpora candidatos ni borradores sin confirmar.

`compras_ejecuciones_economicas_operativas`:

| Campo | Tipo Prisma / PostgreSQL | Regla |
| --- | --- | --- |
| `ejecucion_id` | `String @db.Uuid` | PK; conserva el `ejecucionId` vigente |
| `documento_id` | `String @db.Uuid` | FK a `compras_documentos.id` |
| `version_registro` | `String @db.VarChar(80)` | Versión del registro reflejada también en el JSON |
| `familia` | `String @db.VarChar(80)` | Familia derivada semánticamente de prompt y esquema |
| `estado` | `String @db.VarChar(20)` | `INICIADA`, `COMPLETADA` o `FALLIDA`, únicos estados del circuito operativo vigente |
| `pdf_sha256` | `String @db.Char(64)` | Huella usada para identidad y selección |
| `prompt_version` | `String @db.VarChar(120)` | Versión de instrucciones reflejada en el JSON |
| `esquema_version` | `String @db.VarChar(120)` | Versión del esquema de respuesta reflejada en el JSON |
| `contenido_json` | `Json @db.JsonB` | Registro completo de la ejecución |
| `created_at` | `DateTime @db.Timestamptz(3)` | Equivale a `creadaEn` |
| `updated_at` | `DateTime @db.Timestamptz(3)` | Equivale a `actualizadaEn` |

- Relación Prisma 1:N con `compras_documentos`, `onDelete: Cascade`, `onUpdate: Restrict`.
- Índice de selección vigente: `(documento_id, familia, pdf_sha256, estado, created_at DESC)`.
- Índice de listado: `(documento_id, created_at DESC)`.
- Los índices no incluyen secuencia ni segunda clave de desempate.
- `contenido_json` conserva solicitud, entrada, matching utilizado, prompt, esquema, huellas, respuesta original y del proveedor, modelo, razonamiento, tokens, duración, costo, validaciones, verificaciones, errores, evaluación, decisiones, correcciones y `confirmacionReview`.

Para ambas tablas, la migración agrega restricciones estructurales que verifiquen:

- `jsonb_typeof(contenido_json) = 'object'`;
- UUID e identidad documental coincidentes entre columnas y JSON;
- `pdf_sha256` hexadecimal, en minúsculas y coincidente con el JSON;
- versiones, estado, prompt y esquema relacionales coincidentes con sus valores en el JSON, donde correspondan;
- versiones y familia no vacías, sin fijar en SQL un valor concreto;
- estado perteneciente al contrato de estados vigente;
- `updated_at >= created_at`.

La aplicación valida la semántica: recalcula la familia mediante `familiaDeEjecucion`, comprueba la combinación prompt/esquema, verifica que la familia esté habilitada como operativa en la versión desplegada y rechaza inconsistencias antes de persistir. Una evolución compatible de prompt, esquema o familia no exige por sí sola alterar los `CHECK`.

`REVISADA` no pertenece al contrato de la tabla operativa: el Laboratorio IA histórico lo utiliza al guardar decisiones experimentales en sus archivos. Laboratorio 2 y el circuito operativo no realizan esa transición. Una respuesta operativa válida queda `COMPLETADA`; la evaluación y la confirmación posterior agregan `evaluacionOperador` o `confirmacionReview` al JSON sin cambiar el estado. Por ello, el `CHECK` operativo admite exclusivamente `INICIADA`, `COMPLETADA` y `FALLIDA`, y la selección de la última `COMPLETADA` conserva exactamente su semántica vigente.

### 3.2 Fechas e identidad

El servicio genera **una única instancia `Date` por evento lógico** y la usa tanto en la columna relacional como en el JSON. No se combina una fecha de JavaScript con otro `now()` de PostgreSQL para el mismo evento. `Timestamptz(3)` reproduce la precisión efectiva de `Date` y evita diferencias de microsegundos que JavaScript no puede conservar.

### 3.3 Repositorios e integración multiempresa

Se implementan dos repositorios concretos, no una abstracción genérica de artefactos:

- **Repositorio de matching operativo PostgreSQL:** obtiene el estado por documento y guarda o actualiza el matching confirmado con el cliente `tx` recibido de la reserva.
- **Repositorio de ejecuciones económicas operativas:** crea, obtiene, lista y actualiza ejecuciones; las escrituras reciben `tx` y las lecturas reciben el Prisma empresarial `db`.

Los contratos conservan las operaciones conceptuales que hoy consumen los servicios (`crear`, `obtener`, `listar`, `actualizar`) para reutilizar la hidratación y las proyecciones HTTP actuales. El repositorio de matching expone sólo las operaciones requeridas por el circuito operativo; Laboratorio 2 recibe una fachada separada con **únicamente lectura**.

Los controladores continúan usando el Prisma resuelto por empresa (`req.prismaEmpresa`). Los repositorios reciben `db` o `tx`; no abren conexiones globales, no resuelven empresas y no aceptan una base elegida por el navegador. No se agrega `empresa_id` a las tablas: el límite empresarial es la propia base PostgreSQL. El `empresaId` que ya forma parte del JSON de ejecución se conserva por contrato y se valida contra el contexto empresarial resuelto.

## 4. Ejecuciones económicas operativas

**APROBADO.** Se conserva el **historial completo** de ejecuciones operativas **durante la vida del documento**:

- solicitudes y respuestas originales;
- prompts, esquemas y versiones;
- modelos y razonamiento;
- métricas, tokens y costos;
- estados, errores y verificaciones;
- decisiones, correcciones y confirmaciones de Review.

### 4.1 Selección de la ejecución vigente

**APROBADO.** Se mantiene **exactamente la semántica actual**:

1. Seleccionar la ejecución **COMPLETADA más reciente** de la familia y del PDF correspondientes.
2. **Después** verificar su validez.
3. Si resulta **inválida**, **informar el error sin retroceder** a otra ejecución.
4. Las ejecuciones **INICIADA o FALLIDA no desplazan** a una COMPLETADA.
5. **No se usa `updated_at`** para determinar la vigencia.
6. Ante **fechas de creación idénticas** se mantiene el comportamiento actual, **sin secuencias adicionales de desempate** (decisión expresa del propietario).

La selección relacional equivale a:

```text
WHERE documento_id = ?
  AND familia = ?
  AND pdf_sha256 = ?
  AND estado = 'COMPLETADA'
ORDER BY created_at DESC
LIMIT 1
```

No se filtra previamente por modelo, razonamiento, estructura, cobertura ni utilidad económica. Esas verificaciones se realizan **después** de seleccionar la más reciente; si fallan, se informa el error y no se ejecuta otra consulta para buscar una anterior. Los listados conservan todas las ejecuciones, incluidos los estados `INICIADA` y `FALLIDA`. La confirmación de Review se conserva en `confirmacionReview` dentro del JSON y no convierte por sí sola la ejecución en una ejecución más reciente ni obliga a crear un estado nuevo.

Cuando dos filas tienen el mismo `created_at`, la consulta no añade una segunda expresión a `ORDER BY`: se conserva deliberadamente la ausencia actual de una regla de desempate.

**FUERA DE ALCANCE / NO AUTORIZADO:** pantallas históricas y políticas automáticas de retención.

## 5. Eliminación documental

**APROBADO.**

- `onDelete: Cascade` para el matching y las ejecuciones operativas asociados al documento.
- Esos registros se eliminan cuando se **elimina expresamente un documento pendiente**.
- El **aprendizaje por proveedor** se conserva en PostgreSQL y HFSQL.
- «Historial completo» se entiende **durante la vida del documento.**

**EXISTENTE (preservado):** el comportamiento actual de eliminación del PDF y las condiciones que permiten eliminar documentos **no se modifican ni se amplían.**

## 6. Datos existentes en Dev

**APROBADO.** **No se migran** los resultados operativos existentes en archivos JSON.

**FUERA DE ALCANCE / NO AUTORIZADO:** importadores históricos; doble escritura; fallback operativo a archivos; compatibilidad con la persistencia anterior.

- Se **preservan físicamente** los archivos, PDF, aprendizaje y resultados experimentales existentes.
- Los **documentos pendientes sin ejecución operativa en PostgreSQL vuelven a Preparación**, **independientemente de los indicadores históricos presentes en `datos_json`.**
- **No se realizan resets ni modificaciones manuales de datos.**
- La navegación operativa aplica: sin ejecución PostgreSQL, Preparación; con ejecución sin `confirmacionReview`, Review; con ejecución confirmada y confirmación documental coherente, Ingreso.
- El botón operativo normal no consulta una fuente histórica basada en archivos. Las ejecuciones antiguas continúan disponibles sólo en los laboratorios de Desarrollo.

## 7. Reservas y concurrencia

**APROBADO.**

- Se **reutilizan** las reservas multioperador y los advisory locks existentes (**EXISTENTE**: `compras_reservas_documento`).
- El mecanismo de reserva debe **proporcionar el cliente transaccional `tx`** cuando haga falta, de modo que la **validación de reserva y la escritura protegida pertenezcan a la misma transacción.**
- La **selección de la ejecución vigente** y la **confirmación de Review** se ejecutan bajo la **misma protección transaccional.**
- **No se mantienen transacciones PostgreSQL abiertas mientras se espera la respuesta de Terra.**
- Se **persiste INICIADA antes de consultar a Terra** y se **revalida la reserva antes de guardar el resultado.**

El contrato técnico acordado es que la operación protegida reciba el cliente de la transacción que posee el advisory lock:

```text
conReservaVigente(credenciales, async ({ tx }) => { ... })
```

El almacén de reservas entrega `tx` junto con sus primitivas; los llamadores que no lo necesiten pueden ignorarlo. Una escritura protegida no debe usar el Prisma exterior `db` como sustituto de `tx`, porque sería otra conexión y no formaría parte de la transacción que validó la reserva.

Flujo de una consulta Terra operativa:

1. Crear y confirmar `INICIADA` bajo reserva y transacción.
2. Confirmar esa transacción.
3. Consultar a Terra **sin una transacción PostgreSQL abierta**.
4. Reingresar a `conReservaVigente`.
5. Actualizar la ejecución a `COMPLETADA` o `FALLIDA` mediante el `tx` protegido.
6. Publicar un resultado revisable sólo después del commit.

La selección vigente y la escritura de `confirmacionReview` se realizan en la misma sección transaccional, evitando una carrera entre comprobar qué ejecución está vigente y confirmar otra.

## 8. Confirmación de matching

**APROBADO.** Se preserva la semántica escalonada actual:

1. Actualización **HFSQL.**
2. Aprendizaje **PostgreSQL.**
3. Confirmación del **matching por documento.**

- Si falla una etapa posterior, **se mantienen los efectos confirmados de las anteriores.**
- Si falla la persistencia del matching por documento, se devuelve **PENDIENTE / ERROR_FACTURA** y **queda bloqueado el avance a Terra.**
- La escritura final del matching está **protegida por la reserva y su transacción.**
- La actualización HFSQL y el aprendizaje PostgreSQL **no se incorporan a la transacción final del matching**: si ya tuvieron éxito, no se revierten por un fallo posterior.
- Si falla el aprendizaje después de HFSQL, HFSQL permanece actualizado y se devuelve **PENDIENTE / ERROR_APRENDIZAJE**; no se intenta la confirmación por documento.
- Si falla el matching después de HFSQL y aprendizaje, ambos efectos anteriores permanecen; un reintento idempotente completa únicamente lo que falte.
- Si falla el commit de la escritura final, el matching no queda confirmado y el gate previo a Terra continúa bloqueando.

**FUERA DE ALCANCE / NO AUTORIZADO:** transacciones distribuidas, compensaciones, outbox y mecanismos adicionales de recuperación.

## 9. Fallos de persistencia de Terra

**APROBADO.**

- Si **no puede persistirse INICIADA**, **no se consulta a Terra.**
- Si Terra responde pero **el resultado no puede persistirse**, el procesamiento se considera **fallido**: **no se entrega una interpretación revisable** al operador.
- **No se guardan resultados alternativos en archivos.**
- Una ejecución **puede permanecer INICIADA** ante un fallo de persistencia final.

**FUERA DE ALCANCE / NO AUTORIZADO:** mecanismos especiales para recuperar consultas pagadas.

## 10. Independencia de los laboratorios

**APROBADO; alcance redefinido por el propietario el 06/12/2026.** Continúan vigentes la separación por origen de la acción, la prohibición de escrituras productivas desde experimentos y la persistencia operativa exclusiva en PostgreSQL. Quedan reemplazados el perfeccionamiento de la infraestructura experimental, la fachada/snapshot del matching operativo para Laboratorio 2 y cualquier obligación de hacer converger los historiales experimentales con PostgreSQL.

- **Laboratorio IA queda deprecado.** Se conserva su implementación actual, sus archivos y su disponibilidad en DEV, pero no se invierte en evolucionarlo, modernizarlo ni rediseñarlo.
- **Laboratorio 2 se conserva** como herramienta de investigación y pruebas futuras de IA.
- Los resultados experimentales son **descartables** y permanecen en archivos JSON como mecanismo deliberadamente sencillo y flexible. No se migran a PostgreSQL, no se crean tablas experimentales y no se incorpora recuperación o comparación adicional.
- El circuito operativo no puede depender de archivos experimentales para matching, ejecuciones económicas, Review, reanudación ni avance funcional.
- Las acciones experimentales **no pueden modificar** matching operativo, ejecuciones operativas, confirmaciones productivas de Review, información documental productiva ni aprendizaje empresarial.
- **La protección se verifica en el backend**; ocultar controles en el frontend no concede aislamiento.
- Los servicios compartidos que hoy utiliza el circuito operativo se conservan aunque su nombre o ubicación histórica haga referencia a Laboratorio IA o Laboratorio 2. No se autorizan refactorizaciones motivadas sólo por esas denominaciones.

La frontera técnica vigente queda definida por el **circuito que origina la acción**, no por el nombre histórico de los componentes:

- El circuito operativo usa PostgreSQL empresarial para sus estados mutables y puede continuar utilizando servicios nacidos en los laboratorios.
- Los circuitos experimentales usan sus stores de archivos y no reciben escritores operativos ni escritores de aprendizaje productivo.
- Las rutas experimentales de presentaciones, cambio de artículo, decisiones y evaluación sólo pueden modificar información experimental.
- La existencia de un documento, matching o ejecución operativa con el mismo UUID no autoriza una mutación experimental sobre PostgreSQL.
- No se exige construir un nuevo mecanismo de snapshot del matching operativo. Si una futura investigación necesitara un insumo o una reproducción adicional, se diseñará entonces con autorización específica.

El camino que debe permanecer cerrado es el Review histórico que, después de una acción experimental, puede alcanzar la confirmación documental común y materializar mappings o aprendizaje productivos. La Etapa 5 bloquea ese efecto sin eliminar resultados históricos ni afectar las confirmaciones originadas por el circuito operativo.

## 11. Disponibilidad en DEV y PROD

**APROBADO.**

- **Desarrollo:** laboratorios disponibles mediante los **mecanismos de habilitación existentes.**
- **Producción, tanto ESTABLE como PILOTO:**
  - ocultar los accesos experimentales del frontend;
  - bloquear los endpoints exclusivamente experimentales;
  - impedir su habilitación accidental mediante banderas de configuración;
  - mantener plenamente operativo el circuito de Compras y su consulta a Terra.
- **No** se usan parámetros empresariales ni se crean pantallas o sistemas adicionales de permisos.

**EXISTENTE (contexto):** hoy la habilitación depende de banderas de entorno (por ejemplo `SES_LABORATORIO_IA_HABILITADO`); el parámetro `ocr.habilitado` ([documento 09](09-Parametrizacion-por-Empresa-y-Despliegue.md), sección 12) es independiente y no se modifica.

Definición técnica aprobada:

- Backend experimental: `NODE_ENV !== 'production'` **y** `SES_LABORATORIO_IA_HABILITADO === 'true'`.
- `SES_LABORATORIO_IA_CONSULTA_HABILITADA` sólo produce efectos cuando el laboratorio está habilitado por la condición anterior.
- La consulta operativa conserva su bandera independiente `SES_CONSULTA_IA_OPERATIVA_HABILITADA` y permanece disponible en producción.
- Frontend experimental: `import.meta.env.DEV === true` y `VITE_LABORATORIO_IA_HABILITADO !== 'false'`.
- `VITE_LABORATORIO_IA_HABILITADO=true` nunca habilita accesos en un build de producción.
- ESTABLE y PILOTO se ejecutan con `NODE_ENV=production`; una configuración accidental de banderas experimentales no sortea el 404 del backend.
- Los frontends de ESTABLE y PILOTO se compilan en modo producción (`import.meta.env.DEV === false`); ver el [documento 10](10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 3. Implementación: sección 25.
- Después de separar la persistencia, sólo permanecen exceptuadas del guard experimental las rutas realmente necesarias para el circuito operativo. En particular, una ruta de presentaciones que quede exclusivamente experimental deja de ser una excepción.

## 12. Relación con el diseño de despliegue (documento 10)

- **La consolidación de la persistencia operativa es previa a la implementación del diseño de despliegue** (documento 10).
- La persistencia en PostgreSQL elimina la dependencia del estado funcional respecto del sistema de archivos de una instancia, condición para operar dos instancias sobre las mismas bases (documento 10, sección 3).
- Las nuevas tablas se incorporan mediante **migración aditiva** y siguen el procedimiento de actualización por empresa del documento 10 (sección 9). La versión anterior ignora las tablas nuevas; la versión nueva falla de forma cerrada si no existen y no recurre a archivos. Por eso la migración debe estar aplicada y verificada en la base de una empresa antes de dirigirla a la versión nueva. La compatibilidad se confirma mediante pruebas de coexistencia durante la implementación, no mediante una nueva decisión de diseño.
- No se agregan al diseño de despliegue ni se resuelven aquí cuestiones del documento 10.

## 13. Alcance expresamente descartado

**FUERA DE ALCANCE / NO AUTORIZADO:** tabla genérica de artefactos; `datos_json` como depósito genérico; importadores históricos; doble escritura; fallback a archivos; compatibilidad con la persistencia anterior; desempate adicional por secuencia; pantallas históricas y retención automática; transacciones distribuidas, compensaciones y outbox; recuperación de consultas pagadas; resultados alternativos operativos en archivos; parámetros empresariales o permisos nuevos para los laboratorios; resets o modificaciones manuales de datos; migración de resultados experimentales; tablas PostgreSQL para experimentación; modernización de Laboratorio IA; rediseño de Laboratorio 2; snapshots nuevos del matching operativo; nuevas funciones de comparación o recuperación experimental; y refactorizaciones justificadas sólo por nombres históricos.

## 14. Secuencia de implementación futura

**APROBADO como secuencia recomendada.** Cada etapa requiere planificación y autorización expresa (estado actual en la sección 17).

1. **Esquema Prisma, migración aditiva y repositorios PostgreSQL.** Implementar el modelo de la sección 3 sin conectarlo aún al circuito. Verificar contra PostgreSQL real: CRUD de ambos repositorios, FK, cascade, restricciones JSONB e índices; rechazo de identidad, PDF, versión o familia inconsistentes; y dos bases empresariales con el mismo UUID documental sin cruce de datos.
2. **Matching operativo e integración con reservas.** Sustituir sólo el store operativo por documento y exponer `tx` según la sección 7. Verificar el orden HFSQL → aprendizaje → matching; fallo de aprendizaje después de HFSQL; fallo del matching después de HFSQL y aprendizaje; reintento idempotente; reserva vencida o reemplazada; y ausencia de escrituras operativas bajo `SES_LAB_RESULTADOS_DIR`.
3. **Persistencia de ejecuciones económicas.** Conectar únicamente la familia operativa al repositorio PostgreSQL. Verificar creación de `INICIADA` antes de Terra; Terra no invocada si esa creación falla; conservación de solicitudes, respuestas, versiones, métricas, costos y errores; fallo de persistencia final sin resultado revisable ni archivo alternativo; y permanencia admisible en `INICIADA`.
4. **Review y selección transaccional.** Ejecutar selección y confirmación bajo la misma reserva y transacción. Verificar: última `COMPLETADA`; `INICIADA` o `FALLIDA` más nuevas que no desplazan; familia o PDF distintos que no desplazan; completada inválida sin fallback; igualdad de fechas sin segunda clave de orden; cambio de ejecución vigente durante Review; y confirmación ligada al `ejecucionId` exacto.
5. **Eliminación de dependencias operativas de los laboratorios** (sección 10). Eliminar las dependencias restantes del circuito operativo respecto de archivos experimentales; impedir en backend que una acción experimental modifique matching, ejecuciones, confirmaciones, información documental o aprendizaje empresariales; aprovechar, previa verificación, los cambios parciales compatibles ya realizados; y adecuar las pruebas y el simulador vinculados con la persistencia operativa. No incluye modernizar los laboratorios, construir snapshots experimentales, migrar resultados, crear tablas ni agregar comparaciones o recuperaciones experimentales.
6. **Protección DEV/PROD** (sección 11). Verificar un build de producción y backend `NODE_ENV=production` con todas las banderas experimentales en `true`: frontend oculto y endpoints experimentales 404; comprobar a la vez que la bandera operativa mantiene disponible el circuito Terra. En Desarrollo, comprobar los laboratorios con sus banderas existentes.
7. **Reanudación coherente de documentos pendientes de Dev** (sección 6). Verificar que un documento antiguo sin ejecución PostgreSQL vuelve a Preparación aunque `datos_json` conserve indicadores históricos; que después recorre matching, Terra y Review nuevos; y que no se modifica, migra ni elimina el archivo histórico.
8. **Validación integral y regresión E2E.** Consolidar pruebas de PostgreSQL real, dos empresas, dos procesos, fallos inducidos y regresión de OCR, Preparación, Terra, Review, NuevoComprobante y Registración; comprobar además la migración aditiva con versión anterior y nueva durante la coexistencia controlada.

**Las Etapas 1 a 7 están implementadas y auditadas (secciones 18 a 26); la Etapa 8 es la única restante y no está autorizada todavía.** Esta consolidación es **previa a la implementación del diseño de despliegue** del [documento 10](10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md) (sección 12 de este documento).

El alcance y los criterios de cada etapa están definidos arriba. La implementación deberá comprobarlos, pero no volver a decidir el modelo físico, la selección, la frontera experimental ni las reglas de entorno.

## 15. Pruebas requeridas

**APROBADO** como categorías que deberá incorporar la implementación. Los casos concretos están distribuidos por etapa en la sección 14; no autorizan modificar tests existentes durante esta etapa documental:

- **Persistencia real:** sobre PostgreSQL real, no solo simulaciones.
- **Concurrencia:** reservas, advisory locks y escrituras protegidas por la misma transacción.
- **Aislamiento multiempresa:** ninguna lectura ni escritura cruza bases de empresa.
- **Fallos inducidos:** por ejemplo, fallo al persistir INICIADA, al persistir el resultado de Terra o el matching por documento (secciones 8 y 9).
- **Independencia experimental:** las acciones de los laboratorios no alteran matching, ejecuciones, confirmaciones de Review, información documental ni aprendizaje productivos.
- **Preservación de contratos:** las respuestas y comportamientos vigentes del circuito de Compras se mantienen, incluida la selección de la ejecución vigente.

La etapa 8 (validación integral y regresión E2E) las consolida; no reemplaza las verificaciones acotadas exigidas al finalizar cada etapa anterior.

## 16. Verificaciones pendientes durante la implementación

Las decisiones técnicas están resueltas en las secciones anteriores. Permanecen pendientes únicamente comprobaciones que requieren código y entornos de prueba; no constituyen autorización de implementación ni habilitan nuevas decisiones arquitectónicas:

1. Ejecutar la migración aditiva en una base descartable y verificar DDL, índices, FK, cascade y restricciones de la sección 3.
2. Confirmar con pruebas de integración que todos los llamadores de escritura usan el `tx` de la reserva en los puntos definidos y que Terra nunca espera dentro de una transacción.
3. Verificar mediante pruebas HTTP el inventario final de rutas: operativas disponibles, experimentales bloqueadas en producción y ninguna vía experimental hacia escrituras productivas.
4. Ejecutar los casos de selección, fallos, concurrencia, aislamiento y reanudación distribuidos en la sección 14.
5. Ensayar la migración aditiva y la coexistencia controlada de la versión anterior y la nueva antes de dirigir una empresa a la nueva instancia.

## 17. Estado

| Elemento | Estado |
| --- | --- |
| Diseño técnico (este documento) | **Aprobado por el propietario**, registrado el 04/12/2026 |
| Auditoría documental independiente | **Completada**; correcciones de Codex incorporadas y revisión final satisfactoria (04/12/2026). Diseño **aprobado** |
| Etapa 1 de la secuencia (sección 14) | **Implementada, auditada y aprobada** (05/12/2026); detalle en la sección 18 |
| Verificaciones técnicas de implementación (sección 16) | Punto 1 cumplido para la Etapa 1 (migración ensayada en bases descartables); el resto, pendiente; no son decisiones de diseño |
| Etapa 2 de la secuencia (sección 14) | **Implementada, auditada y aprobada** (05/12/2026); detalle en la sección 19 |
| Etapa 3 de la secuencia (sección 14) | **Implementada, auditada y aprobada** (05/12/2026); detalle en la sección 20 |
| Etapa 4 de la secuencia (sección 14) | **Implementada, auditada y aprobada** (06/12/2026); detalle en la sección 21 |
| Etapa 5 de la secuencia (sección 14) | **Implementada, auditada, aprobada y versionada en `e32367c`** (06/12/2026), conforme al alcance redefinido (sección 23) y a la alternativa C; detalle en la sección 24 |
| Etapa 6 de la secuencia (sección 14) | **Implementada, auditada, aprobada y versionada en `4bc5a2e`** (07/12/2026); detalle en la sección 25 |
| Etapa 7 de la secuencia (sección 14) | **implementada y auditada satisfactoriamente** (07/12/2026); reanudación de documentos históricos; la confirmación económica anula la documental anterior (alternativa B); detalle en la sección 26 |
| Etapa 8 de la secuencia (sección 14) | **Sin autorización** (validación integral E2E). |

## 18. Implementación de la Etapa 1 (05/12/2026)

**EXISTENTE.** Alcance: esquema Prisma, migración aditiva y repositorios PostgreSQL, sin conexión con el circuito operativo. Auditada de forma independiente por Codex: dictamen NO APTO inicial por dos impedimentos de integridad, corregidos, y revalidación puntual con dictamen **APTO PARA COMMIT**.

- **Esquema y migración.** Dos modelos Prisma (`compras_documentos_matching_operativo` y `compras_ejecuciones_economicas_operativas`) y la migración aditiva `20261204000000_persistencia_operativa_postgresql` (sólo crea tablas, índices y claves foráneas con `ON DELETE CASCADE`; no altera ni borra nada existente). Restricciones CHECK de integridad estructural (tipo del JSON, identidad, huella del PDF, coincidencia entre columnas y JSON con `IS NOT DISTINCT FROM`, estados `INICIADA`/`COMPLETADA`/`FALLIDA`, orden de fechas), sin literales de versiones ni de familias.
- **Repositorios independientes.** `matchingOperativoRepositorioPg` (`obtener`, `guardar`) y `ejecucionesEconomicasOperativasRepositorioPg` (`crear`, `actualizar`, `obtener`, `listar`, `obtenerVigente`). Reciben el cliente de la empresa ya resuelta (`db` para leer, `tx` para escribir); no usan archivos, ni laboratorios, ni reservas. La fábrica de ejecuciones recibe por parámetro `familiaDeEjecucion` y `esFamiliaOperativa`; su cableado corresponde a la Etapa 3.
- **Correcciones de la auditoría.** (1) Identidad del PDF: `pdf_sha256` se deriva de `versiones.pdfSha256` (la autoritativa para la selección e hidratación) y debe coincidir con `documento.pdf.sha256`, en el repositorio y mediante dos restricciones de la base. (2) Campos autoritativos de `crear()`: `contenido` ya no puede sustituir versión del registro, identificador, estado inicial `INICIADA`, fechas, empresa ni documento; una única fecha por evento lógico compartida entre JSON y columnas.
- **Pruebas.** Confirmadas por Codex: 9 unitarias y 17 sobre PostgreSQL real, **26 de 26 aprobadas** (migración y ausencia de deriva Prisma/migraciones, JSONB, restricciones, selección de la vigente, concurrencia, aislamiento multiempresa con UUID de documento iguales, cascada con conservación del aprendizaje por proveedor, no conexión al circuito operativo). Sólo se usaron bases PostgreSQL descartables.
- **Limitaciones vigentes.** Los repositorios **siguen desconectados del circuito operativo**; la migración **no se aplicó** sobre `compras_dev`, `compras_e2e` ni otras bases existentes. La suite general del backend mantiene **cinco fallos preexistentes**, ajenos a esta implementación y no corregidos. Etapas 2 a 8 sin cambios de diseño y sin autorización.

## 19. Implementación de la Etapa 2 (05/12/2026)

**EXISTENTE.** Alcance: matching operativo por documento e integración con reservas (sección 14, etapa 2). Auditada de forma independiente por Codex: un único impedimento de integridad (la verificación posterior al commit no exigía vigencia), corregido y revalidado con dictamen **APTO PARA COMMIT**.

- **Persistencia.** El matching operativo por documento se guarda y se lee **exclusivamente en PostgreSQL** (`compras_documentos_matching_operativo`), con el repositorio de la Etapa 1. **Sin doble escritura, sin fallback a archivos** y sin migrar datos históricos. El servicio de presentaciones recibe un almacén intercambiable: PostgreSQL para el circuito operativo (instancia `presentacionesOperativasService`) y archivos para los laboratorios (instancia experimental). La lógica de identidad, vigencia por evidencia e invalidaciones es la misma en ambos.
- **Reservas.** `conReservaVigente(credenciales, ({ tx }) => …)` entrega el cliente de la transacción que posee el advisory lock; los llamadores que lo ignoran no cambian. La escritura final del matching usa ese `tx` y se rechaza sin él.
- **Secuencia y efectos parciales.** Se conserva HFSQL → aprendizaje PostgreSQL → matching por documento. El aprendizaje se confirma por separado (no forma parte del `tx`). Si falla el aprendizaje: PENDIENTE / ERROR_APRENDIZAJE, sin intentar el matching. Si falla el matching o su commit: PENDIENTE / ERROR_FACTURA, HFSQL y aprendizaje se conservan, el gate previo a Terra sigue bloqueando y el reintento completa sólo lo que falta. Una reserva perdida o vencida sigue siendo su propio error, sin efectos. El mensaje de error no expone detalles de la base.
- **Verificación posterior al commit.** Se comprobó que Prisma 5.22 no informa un commit revertido por una excepción de un disparador de restricción diferido. Por eso, tras la sección protegida, si la etapa de factura aplicó un cambio, se relee el matching y sólo se declara GUARDADO si el renglón está confirmado (`matchingCorrecto`), corresponde al artículo y **está vigente** (`vigencia.vigente === true`). Corrección de la auditoría: sin la exigencia de vigencia, un matching anterior del mismo artículo con evidencia invalidada se aceptaba como confirmación. Regresión sobre PostgreSQL real con el rollback silencioso reproducido.
- **Pruebas.** Resultado definitivo confirmado por Codex: 101 pruebas unitarias y de reservas y 13 sobre PostgreSQL real, **114 de 114 aprobadas**. Las pruebas PostgreSQL usan exclusivamente bases descartables, con HFSQL y WebDev simulados. La suite general del backend mantiene **cinco fallos preexistentes**, ajenos a esta etapa.
- **Limitación temporal aceptada al cierre de la Etapa 2.** La ruta GET compartida de presentaciones (`/api/laboratorio-ia/documentos/:id/presentaciones`) consultaba PostgreSQL operativo, mientras las escrituras experimentales permanecían en archivos. La Etapa 5 redefinida conserva la obligación de separar esa dependencia operativa, pero ya no exige perfeccionar ni sincronizar la experiencia experimental; véase la sección 23.
- **Estado.** La migración **no se aplicó** a `compras_dev`, `compras_e2e` ni otras bases existentes (hasta aplicarla, el circuito operativo de esas bases no puede leer ni escribir el matching). El repositorio de ejecuciones económicas **sigue desconectado**. **Siguiente tarea: Etapa 3, aún no autorizada.**

## 20. Implementación de la Etapa 3 (05/12/2026)

**EXISTENTE.** Alcance: persistencia de las ejecuciones económicas operativas de Terra (sección 14, etapa 3). Auditada de forma independiente por Codex: un único impedimento de integridad (el tratamiento general de errores podía sobrescribir con FALLIDA una ejecución ya COMPLETADA si fallaba sólo la relectura posterior al commit), corregido y revalidado con dictamen **APTO PARA COMMIT**.

- **Persistencia.** Las ejecuciones de la familia operativa (sin PackCompra) se guardan y se leen **exclusivamente en PostgreSQL** (`compras_ejecuciones_economicas_operativas`) con el repositorio de la Etapa 1, conectado en `laboratorio2Service` (dependencia `ejecucionesOperativas`). **Sin doble escritura y sin fallback a archivos**; no se migra el historial. Se conservan íntegros el historial completo, las solicitudes reproducibles, las respuestas originales, las versiones, las métricas, los costos y los errores. Las consultas experimentales siguen en archivos (el enrutamiento lo decide el indicador `operativa` que fija el controlador operativo). La selección de la vigente se hace con `listar()` (la COMPLETADA más reciente de la familia y del PDF), sin cambios de semántica.
- **Ciclo transaccional.** La ejecución INICIADA se persiste dentro de `conReservaVigente(…, ({ tx }) => …)` y se confirma **antes** de llamar a Terra; **no hay ninguna transacción abierta mientras se espera a Terra** (verificado sobre PostgreSQL real). El resultado (COMPLETADA o FALLIDA) se persiste en una segunda sección con la **reserva revalidada** y el `tx`, y se entrega recién después de relectura confirmada.
- **Rollback silencioso de Prisma 5.22.** Un commit revertido por un disparador diferido no se informa como error: se detecta releyendo la ejecución tras el commit, tanto para INICIADA (no se consulta a Terra) como para el resultado (no se entrega como completo).
- **Fallos.** INICIADA no persistible o sin reserva vigente: no se consulta a Terra. Terra falla: queda FALLIDA con su error si es persistible. Terra responde pero el resultado no se puede persistir (o comprobar): el procesamiento falla (`LABO2_RESULTADO_NO_PERSISTIDO`, 500), no se entrega interpretación revisable y no hay copia en archivos ni recuperación de consultas pagas. Reserva perdida o reemplazada: se conserva `LABO2_RESERVA_PERDIDA` (409) y la ejecución queda INICIADA sin pisar al nuevo titular.
- **Protección de las COMPLETADAS (corrección de la auditoría).** El intento de registrar FALLIDA sólo puede modificar una ejecución que siga INICIADA: el estado se comprueba **dentro de la misma transacción, con la fila bloqueada y la reserva vigente**, y si ya no lo está se aborta sin escribir nada. Una COMPLETADA conserva íntegros estado, respuesta original, respuesta del proveedor, métricas, costos y demás datos aunque falle la comprobación posterior (no se confunde imposibilidad de verificar con reversión confirmada). Regresión unitaria y sobre PostgreSQL real.
- **Pruebas.** Resultado definitivo confirmado por Codex: 41 pruebas locales y 9 sobre PostgreSQL real, **50 de 50 aprobadas, sin omisiones**. Se usaron exclusivamente bases descartables y servicios externos simulados (Terra, HFSQL y WebDev); sin consultas pagas. La suite general del backend mantiene **cinco fallos preexistentes**, ajenos a esta etapa.
- **Limitaciones temporales aceptadas.** (1) La confirmación de Review (`confirmarRevision`) y `evaluar` todavía usan archivos y requieren la integración de la **Etapa 4**. (2) Los listados y lecturas experimentales (`listar`, `obtener` y la selección sin familia) ya no ven las ejecuciones operativas: pendiente de la **Etapa 5**. (3) La limitación del GET compartido de presentaciones (sección 19) continúa aceptada hasta la Etapa 5. (4) El circuito operativo completo todavía no está disponible para pruebas E2E sobre las bases existentes. Todas fueron evaluadas y aceptadas en la auditoría; no se corrigieron en este cierre.
- **Estado.** La migración **no se aplicó** a `compras_dev`, `compras_e2e` ni otras bases existentes. **Siguiente tarea: Etapa 4, aún no autorizada.**

## 21. Implementación de la Etapa 4 (06/12/2026)

**EXISTENTE.** Alcance: Review y selección transaccional (sección 14, etapa 4). Auditada de forma independiente por Codex: dos impedimentos de integridad (la frontera operativa/experimental dependía de la ubicación del UUID; la verificación posterior al commit sólo comparaba la marca temporal), corregidos y revalidados con dictamen **APTO PARA COMMIT**.

- **Confirmación persistida.** La confirmación de Review operativa se guarda **dentro del JSONB de la ejecución económica** (`confirmacionReview`) en PostgreSQL. La ejecución **sigue COMPLETADA** (no existe REVISADA) y conserva íntegro su contenido económico previo (respuesta original, solicitud, métricas, costos). Sin doble escritura ni fallback a archivos.
- **Selección transaccional bajo reserva.** La selección de la ejecución vigente y la escritura de la confirmación son **una sola sección**: `conReservaVigente(…, ({ tx }) => …)`, con las ejecuciones leídas con el mismo `tx` y la fila bloqueada. Se conserva la semántica aprobada: última COMPLETADA de la familia y el PDF por `created_at`, INICIADA y FALLIDA más recientes que no desplazan, validación posterior sin fallback, sin desempates, independencia de `updated_at`. Una ejecución que dejó de ser la vigente se rechaza (409 `LABO2_EJECUCION_DESACTUALIZADA`).
- **Contratos preservados.** No cambian los contratos económicos ni tributarios, las alternativas de cantidades 8.2, las validaciones ni la hidratación de NuevoComprobante (que recupera la confirmación persistida).
- **Ruta operativa independiente (corrección de auditoría).** `PUT /api/matching-operativo/documentos/:id/ejecuciones/:ejecucionId/confirmacion-review`: su controlador fija `operativa: true` y el cliente no puede establecerlo. Hereda autenticación, empresa, OCR y reserva obligatoria. La ruta compartida del Laboratorio 2 queda **exclusivamente experimental** (sólo archivos, sin acceso a las ejecuciones operativas). Ni el UUID, ni la familia, ni la existencia de archivos, ni indicadores del cliente deciden el circuito.
- **Adaptación mínima autorizada del frontend.** `confirmarRevisionOperativa` en `matchingOperativoService.js` y su uso en `useRevisionFactura.js`; sin cambios visuales ni funcionales. La Review experimental conserva su ruta.
- **Verificación posterior al commit (Prisma 5.22).** Se relee la ejecución y sólo se informa éxito si sigue COMPLETADA y su `confirmacionReview` completa (normalizada) coincide con la solicitada; ante un rollback silencioso con la misma marca temporal no se informa éxito y **la confirmación previa permanece íntegra**. Si falla sólo la relectura, error al llamador (`LABO2_CONFIRMACION_NO_PERSISTIDA` cuando no puede verificarse) sin tocar lo persistido.
- **Pruebas.** Resultado definitivo confirmado por Codex: **42/42 pruebas backend focalizadas, 9/9 sobre PostgreSQL real y 12/12 frontend focalizadas**. Bases descartables y servicios externos simulados. La suite general del backend mantiene **cinco fallos preexistentes**, ajenos.
- **Deuda de adecuación de pruebas y simuladores (categoría B).** Codex clasificó **22 fallos del frontend** como pruebas y simuladores que todavía representan la arquitectura anterior (operativas y experimentales mezcladas en un almacén de archivos; servicio por defecto en servidores HTTP): `revisionFacturaOperativa` 2, `erroresDominioHttp` 1, `aislamientoEjecucionesOperativas` 4 y `laboratorioDeshabilitadoHttp` 15. Además, el simulador manual `frontend/simulador/servidor.mjs` **todavía no incorpora** la nueva ruta operativa de confirmación. Codex confirmó que **no son impedimentos funcionales** para cerrar la etapa. **No se corrigen ahora ni se eliminan, deshabilitan o debilitan pruebas.** Su adecuación se **agenda al finalizar la Etapa 5**, trasladando a la Etapa 6 únicamente los casos que dependan específicamente de la protección DEV/PROD.
- **Limitaciones pendientes (Etapa 5; redefinida posteriormente).** En este cierre todavía existía el GET compartido de presentaciones y las lecturas experimentales permanecían sobre archivos. La decisión posterior de la sección 23 conserva deliberadamente estas últimas como experimentales y limita la Etapa 5 a eliminar dependencias operativas y efectos productivos desde experimentos.
- **Estado histórico al cierre de la Etapa 4.** La migración todavía no se había aplicado a bases existentes y se había solicitado una prueba funcional previa a la Etapa 5. Esa prueba se realizó y aprobó después sobre `compras_dev` (sección 22); la Etapa 5 fue redefinida posteriormente (sección 23), implementada (sección 24) y versionada en `e32367c`.

## 22. Prueba funcional intermedia (06/12/2026)

**EXISTENTE.** Tras las Etapas 1 a 4 (HEAD `92eff67`), el propietario realizó el 06/12/2026 una prueba funcional manual con los servicios reales y sin simuladores. Dictamen: **PRUEBA FUNCIONAL INTERMEDIA APROBADA**; no se identificaron regresiones funcionales ni defectos de persistencia en el recorrido probado.

- **Entorno.** Empresa Puma 7 y 50, base `compras_dev`, con respaldo previo realizado y verificado. Se aplicó la migración `20261204000000_persistencia_operativa_postgresql` (Prisma: 17/17 migraciones aplicadas); las dos tablas operativas estaban vacías. No se modificaron otras bases empresariales ni `ses_global`.
- **Factura.** Lincoln Refrescos, Factura A 0004-00254179; documento `11622aef-1e8a-4f6f-b6af-b0e2e2adb8b1`; ejecución económica `bbaa839b-c29d-4c12-b9bd-88945e089289`.
- **Recorrido.** Carga nueva, OCR exitoso, Preparación y matching automático de los 11 renglones con el aprendizaje conservado, matching persistido en PostgreSQL, consulta real a Terra SIN_PACK con interpretación económica completa de los 11 renglones, confirmación de Review desde la interfaz operativa e hidratación correcta de NuevoComprobante (artículos bonificados al 100 % conservados con la actualización de precios desmarcada; cantidades, costos, IVA, impuestos internos y percepción trasladados). Total documental $175.568,63; diferencia final $0,00.
- **Verificación independiente de Codex.** Matching 11/11 persistido con identidades y huellas del PDF coincidentes; **una única ejecución** COMPLETADA con solicitud, respuesta original, respuesta del proveedor, interpretación, métricas y costos conservados (gpt-6.1-terra, razonamiento low, 18.609 tokens, 70.599 ms, costo estimado USD 0,0432, no facturado); `confirmacionReview` persistida dentro del JSONB de la misma ejecución (PER. 5329: $4.016,46, tributo IVA, rol Percepción); **ninguna escritura nueva en archivos JSON operativos**; documento todavía PENDIENTE, sin registración definitiva.
- **No probado.** Registración definitiva, integración WinDev, reanudación efectiva del documento y validación integral de la Etapa 8.
- **Recordatorio para la Etapa 6.** El propietario solicitó verificar expresamente que los botones **Laboratorio IA** y **Review V2 experimental** estén disponibles **exclusivamente en DEV**, comprobando tanto su visibilidad en el frontend como la protección efectiva de las rutas backend. **No se implementa ahora** (cumplido después en la Etapa 6; sección 25).
- **Deuda conservada.** Los 22 fallos de frontend de categoría B (`revisionFacturaOperativa` 2, `erroresDominioHttp` 1, `aislamientoEjecucionesOperativas` 4, `laboratorioDeshabilitadoHttp` 15) y la adecuación del simulador manual `frontend/simulador/servidor.mjs` (sección 21) siguen pendientes, agendados al finalizar la Etapa 5 (**resueltos en la Etapa 5; ver sección 24**). Cinco fallos generales del backend preexistentes, ajenos.
- **Estado.** La migración está aplicada **sólo en `compras_dev`** (no en `compras_e2e` ni en otras bases). La Etapa 5 fue redefinida después de esta prueba (sección 23) y luego implementada (sección 24).

## 23. Redefinición de la Etapa 5 e investigación de los laboratorios (06/12/2026)

**DECISIÓN POSTERIOR APROBADA.** Esta sección reemplaza exclusivamente las obligaciones anteriores de perfeccionar la separación experimental mediante una fachada/snapshot del matching operativo. No modifica las Etapas 1 a 4, sus auditorías, la prueba funcional intermedia ni las reglas de persistencia, selección, reservas y fallos ya aprobadas.

### 23.1 Resultado de la investigación

- Laboratorio IA ofrece inspección documental, presentaciones experimentales `UNIDAD`/`PACK`, preparación y ejecución histórica `INTEGRAL_5`, decisiones y reverificación. Se declara **deprecado**: se conserva sin eliminarlo y sin invertir en su evolución.
- Laboratorio 2 concentra la investigación económica vigente: familias alternativas de prompts y contratos, evaluaciones, Review experimental, imagen directa y comparación de entradas. Se conserva como herramienta de investigación futura.
- Ambos duplican contexto documental, presentaciones/matching experimental, preparación de entradas, consultas manuales, historial y evaluación. La capacidad económica diferencial vigente está en Laboratorio 2.
- Componentes nacidos en ambos laboratorios son dependencias operativas comprobadas: contexto documental y lectura segura del PDF, lógica de presentaciones con almacén PostgreSQL, preparación e hidratación económica, verificadores, adaptador hacia NuevoComprobante y utilidades frontend. **Se conservan sin refactorizar por su denominación histórica.**
- Los archivos experimentales continúan almacenando presentaciones e invalidaciones, ejecuciones de familias no operativas, modo documental, imagen directa, catálogos y reproducciones diagnósticas. Son resultados descartables; no forman parte del estado funcional que una empresa necesita conservar para cambiar de instancia.
- PostgreSQL ya conserva el matching operativo y el historial completo de la familia económica operativa, incluida solicitud, respuesta, métricas, verificaciones, costo y `confirmacionReview`. No se traslada allí el historial exclusivamente experimental.

### 23.2 Nuevo alcance autorizado para una implementación futura

La nueva denominación es **Etapa 5 — Eliminación de dependencias operativas de los laboratorios**. Su finalidad es consolidar SES Compras como producto:

1. eliminar cualquier lectura o escritura operativa restante que dependa de archivos experimentales;
2. impedir que acciones experimentales modifiquen datos operativos o generen aprendizaje empresarial;
3. verificar y aprovechar sólo los cambios parciales de Claude compatibles con estos objetivos;
4. adecuar las pruebas y el simulador relacionados con la persistencia operativa.

Quedan expresamente retirados: modernización o rediseño de los laboratorios; snapshot nuevo del matching operativo; nuevas funciones experimentales de comparación o recuperación; migración de resultados experimentales; nuevas tablas; y refactorizaciones destinadas sólo a mejorar la infraestructura experimental.

### 23.3 Estado parcial de implementación (histórico; superado por la sección 24)

Claude dejó cambios sin commit en siete archivos de código:

- backend: `laboratorioIa.controller.js`, `matchingOperativo.controller.js`, `laboratorioIa.routes.js`, `matchingOperativo.routes.js` y `laboratorio2Service.js`;
- frontend: `usePreparacionFactura.js` y `matchingOperativoService.js`.

El trabajo parcial crea una lectura operativa independiente de presentaciones desde PostgreSQL, devuelve la lectura de Laboratorio IA a su store de archivos y evita que una hidratación experimental sin familia sea sustituida silenciosamente por una ejecución operativa. Estos cambios son **compatibles en principio** con el nuevo alcance, pero no están auditados, probados ni aprobados como implementación terminada. No se afirma que cierren todas las escrituras productivas originadas en experimentos.

Se preserva la deuda de **22 fallos frontend de categoría B** (`revisionFacturaOperativa` 2, `erroresDominioHttp` 1, `aislamientoEjecucionesOperativas` 4 y `laboratorioDeshabilitadoHttp` 15) y la adecuación de `frontend/simulador/servidor.mjs`; corresponden a la nueva Etapa 5 salvo los casos estrictamente dependientes de DEV/PROD, que permanecen en la Etapa 6.

### 23.4 Etapas posteriores

- **Etapa 6:** protección DEV/PROD. Ambos laboratorios deberán estar disponibles exclusivamente en DEV. Se conserva la verificación expresa de visibilidad de los botones **Laboratorio IA** y **Review V2 experimental** y del bloqueo efectivo de sus rutas backend.
- **Etapa 7:** reanudación de documentos históricos, sin migrar ni eliminar archivos experimentales.
- **Etapa 8:** validación integral E2E.

**Estado (histórico, al 06/12/2026 al registrar la redefinición):** la documentación de la redefinición estaba autorizada y la implementación no. **Actualización:** la implementación posterior fue autorizada, completada y auditada; ver las secciones 24 a 26. La Etapa 8 continúa sin autorizar.

## 24. Implementación y cierre funcional de la Etapa 5 (06/12/2026)

**IMPLEMENTADA Y AUDITADA SATISFACTORIAMENTE EN SUS ASPECTOS FUNCIONALES.** Sobre HEAD `d0b8e34`, conforme al alcance redefinido (sección 23) y a la alternativa C aprobada por el propietario. La auditoría independiente de Codex no halló defectos críticos, altos ni medios en el código ni regresiones nuevas; su único impedimento fue la desactualización de la documentación rectora, que este cierre corrigió. **Quedó definitivamente aprobada y versionada en `e32367c`.**

### 24.1 Implementación

- **Separación definitiva de las fuentes de persistencia.** El circuito operativo lee y escribe exclusivamente PostgreSQL; Laboratorio IA y Laboratorio 2 conservan su persistencia en archivos JSON (resultados descartables, sin migración, sin tablas experimentales).
- **Presentaciones.** Nueva lectura operativa `GET /api/matching-operativo/documentos/:id/presentaciones` (sólo PostgreSQL, sin fallback a archivos). La ruta `GET /api/laboratorio-ia/documentos/:id/presentaciones` pasó a ser exclusivamente experimental (sólo archivos) y dejó de estar exenta de la bandera del laboratorio (sólo `contexto` permanece exento). `usePreparacionFactura.js` lee con `obtenerPresentacionesOperativas` (`matchingOperativoService.js`), sin cambios visuales.
- **Hidratación.** `hidratacion-compacta` sin familia con el Laboratorio IA deshabilitado ya no se sustituye por la ejecución operativa de PostgreSQL: responde 404 `LABO2_HIDRATACION_SIN_EJECUCION`. Con familia explícita (circuito operativo) no cambia.
- **Alternativa C (Review experimental).** `Labo2ReviewPage` finaliza su recorrido en la **confirmación experimental** (archivo JSON del laboratorio): ya no invoca la confirmación productiva común `POST /api/documentos-compras/:id/confirmar-revision`, no genera mappings ni aprendizaje empresarial y no navega al Ingreso experimental. La acción final se denomina «Confirmar interpretación (experimental)». Se conservan la evaluación, la hidratación de Review y la confirmación experimental en archivos. Ante una interpretación histórica distinta de COMPACTA_2 la confirmación experimental no guarda decisiones y lo informa.
- **URL directa `/labo-2/ingreso`.** Sigue declarada detrás de la bandera del laboratorio, pero redirige al Review (`RedirigirIngresoLabo2`) y no monta `IngresoLabo2ComprobantePage`; el componente histórico se conserva sin ruta.
- **Lectura experimental del matching operativo.** Consultar de forma experimental con `FISCAL_AUTONOMA_SIN_PACK_1` (sólo por HTTP directo; la pantalla experimental no la ofrece) **lee** el matching operativo en modo de sólo lectura, guarda el resultado únicamente en archivos y no modifica matching ni ejecuciones operativas ni genera aprendizaje.
- **Sin cambios** en la ruta común `confirmar-revision`, NuevoComprobante, contratos económicos, prompts, algoritmos, Prisma ni migraciones; los servicios compartidos con nombres históricos se preservan. No se crearon tablas experimentales ni se migraron archivos JSON.

### 24.2 Deuda de pruebas y simulador (resuelta)

- Se recuperaron **los 22 fallos de frontend de categoría B** (`revisionFacturaOperativa` 2, `erroresDominioHttp` 1, `aislamientoEjecucionesOperativas` 4, `laboratorioDeshabilitadoHttp` 15), preservando el propósito y la cobertura de las pruebas, sin eliminarlas ni debilitarlas. Ninguna depende específicamente de DEV/PROD, por lo que no se posterga ninguna a la Etapa 6.
- Se adaptaron además las pruebas directamente afectadas por la separación y por la alternativa C (backend: `circuitoOperativoSinLaboratorio`, `ocrHabilitado`, `persistenciaOperativaMatchingEtapa2`; frontend: `labo2`, `labo2ConfirmacionEntrega3`, `labo2RevisionPersistencia`, `preparacionFacturaOperativa`, `reservaMultioperador`, `helpers/redirigirModulos.mjs`) y se agregaron `independenciaLaboratoriosEtapa5.test.mjs` y `consultaExperimentalFamiliaOperativaEtapa5.test.mjs`.
- **Simulador manual** (`frontend/simulador/servidor.mjs` y `escenario.mjs`): adaptado con la ruta operativa de confirmación del Review y la lectura operativa de presentaciones; verificado mediante HTTP.

### 24.3 Resultados de la auditoría independiente

- Backend focalizado: 44/44. Frontend focalizado ampliado: 115/115. Cuatro suites de la deuda anterior: 53/53.
- Backend completo: 2859 pruebas, 2745 aprobadas, 109 omitidas y **5 fallos preexistentes** (el guard «ningún nombre de proveedor decide economía en el código productivo», `contingenciaReview.test.mjs` y las tres pruebas de aislamiento PostgreSQL real de comprobantes, proveedores y remitos). No se incorporan al alcance de esta etapa.
- Frontend completo: 1399/1400. El único fallo, `labo2PieEstructurado.test.mjs` «Nanni (ejecución guardada)», fue **reproducido sobre una exportación aislada de HEAD `d0b8e34` y confirmado como preexistente**; tampoco se incorpora al alcance.
- Ausencia de regresiones nuevas.

### 24.4 Límites y pendientes legítimos

- El backend no puede distinguir quién invoca la ruta productiva común `confirmar-revision`: el cierre del recorrido experimental se logró en la aplicación (alternativa C). La protección efectiva de las rutas experimentales en el servidor **no se resolvió en esta etapa** (ver la sección 25).
- **Etapa 6 — Protección DEV/PROD (implementada después; sección 25):** conserva la exigencia de que **Laboratorio IA** y **Review V2 experimental** estén disponibles exclusivamente en DEV, verificando tanto su visibilidad en el frontend como el bloqueo efectivo de sus rutas backend.
- **Etapa 7 — Reanudación de documentos históricos** y **Etapa 8 — Validación integral E2E:** sin cambios, no autorizadas.
- Siguen sin tocarse los dos tests experimentales sin versionar (`laboratorio2EconomicaV2.test.mjs`, `ocrLivianoTerra.test.mjs`).

## 25. Implementación y cierre de la Etapa 6 — Protección DEV/PROD (07/12/2026)

**IMPLEMENTADA Y AUDITADA SATISFACTORIAMENTE.** Sobre HEAD `e32367c`, conforme a la definición técnica de la sección 11. La auditoría independiente de Codex emitió el dictamen **APTO PARA CIERRE DOCUMENTAL**, sin hallazgos bloqueantes ni regresiones operativas atribuibles a la etapa. Tras la revalidación documental (dictamen **APTO PARA COMMIT**) quedó **versionada en `4bc5a2e`**.

### 25.1 Implementación

- **Protección efectiva en producción** de Laboratorio IA, Laboratorio 2 y Review V2: botones, pantallas, URLs directas y endpoints experimentales.
- **Backend.** Con `NODE_ENV=production` responden 404 las **20 rutas experimentales de los laboratorios** y las **11 rutas exclusivas de Review V2**, aunque las banderas experimentales estén en `true`. La bandera de consulta experimental no tiene efecto por sí sola.
- **Frontend.** El laboratorio exige `import.meta.env.DEV === true` y que su bandera no sea `false`; Review V2 exige `import.meta.env.DEV === true` (decisión del propietario: todo Review V2 queda sólo en DEV). En un build de producción no hay botones y las URLs directas no montan ninguna pantalla experimental.
- **Rutas compartidas preservadas.** Siguen disponibles las que necesita el circuito operativo, incluidas las excepciones de `contexto`, `entrada` con la familia operativa e `hidratacion-compacta`, y `confirmar-revision`, la lectura de la revisión, los candidatos y el PDF.
- **Independencia operativa.** Las banderas experimentales no gobiernan el OCR ni la consulta operativa a Terra, que conserva `SES_CONSULTA_IA_OPERATIVA_HABILITADA`.
- **Barreras preservadas** de autenticación, empresa, OCR y reservas.
- **NuevoComprobante.** Cuando el regreso lleva a la bandeja (producción), el botón dice «Volver a Documentos de Compras»; cuando lleva a Review V2 conserva su etiqueta anterior. Sin cambios de navegación.
- **Desarrollo.** Los laboratorios conservan sus mecanismos de habilitación.
- **Sin cambios** en persistencia, Prisma, migraciones, contratos económicos ni parametrización.

### 25.2 Auditoría independiente de Codex

- Backend focalizado: 34/34. Frontend focalizado: 64/64.
- Build de producción con las banderas experimentales activadas: aprobado.
- Reproducción aislada en producción: 4/6. Codex confirmó expresamente que los dos fallos corresponden a `circuitoOperativoSinLaboratorio` y `laboratorio2HidratacionGuardada`: expectativas experimentales incompatibles con producción, correctamente explicadas y no bloqueantes.
- Dictamen: **APTO PARA CIERRE DOCUMENTAL**.

### 25.3 Pruebas de Claude (implementación y autoauditoría)

Ejecutadas por Claude, autor de la implementación; **no fueron ejecutadas de forma independiente por Codex**.

- Backend completo: 2806 pruebas, 2695 aprobadas, 109 omitidas y 2 fallos preexistentes (guard de nombres de proveedor y `contingenciaReview`). Se excluyeron las tres pruebas de aislamiento PostgreSQL real, porque usan bases existentes, y los dos tests experimentales sin versionar.
- Frontend completo: 1400/1401, con el fallo preexistente «Nanni».
- Suites operativas (33 archivos) con `NODE_ENV=production` y las banderas experimentales en `true`: 502 pruebas, 492 aprobadas, 8 omitidas y 2 fallos.
- **Explicación de esos dos fallos.** `circuitoOperativoSinLaboratorio.test.mjs` («con la bandera, todo sigue disponible…») y `laboratorio2HidratacionGuardada.test.mjs` («el servicio usa la ejecución guardada…», que llama a la hidratación sin familia) esperan comportamiento experimental que en producción debe estar cerrado.

### 25.4 Deudas y limitaciones (sin corregir)

- Se mantienen fuera del alcance los **seis fallos preexistentes**: cinco de backend (guard de nombres de proveedor, `contingenciaReview` y tres de aislamiento PostgreSQL real) y «Nanni» de frontend.
- **Deuda técnica preexistente, no bloqueante:** `laboratorio2HidratacionGuardada.test.mjs` no es hermética; su resultado depende de la configuración ambiental del laboratorio.
- **Review V2 ya no es una alternativa manual disponible en producción.**
- La ruta compartida `confirmar-revision` permanece disponible en producción.
- La protección depende de las condiciones de ejecución y compilación obligatorias para ESTABLE y PILOTO ([documento 10](10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 3); un build hecho con `NODE_ENV=development` mostraría los accesos experimentales (el backend productivo seguiría respondiendo 404). El mecanismo de despliegue que las garantice no está diseñado ni implementado.

### 25.5 Próximas etapas

- **Etapa 7 — Reanudación de documentos históricos** (implementada después; sección 26) y **Etapa 8 — Validación integral E2E** (sin autorización).

## 26. Implementación de la Etapa 7 — Reanudación de documentos históricos (07/12/2026)

**IMPLEMENTADA Y AUDITADA SATISFACTORIAMENTE.** Sobre HEAD `4bc5a2e`, conforme a la sección 6 y al punto 7 de la sección 14. Auditoría independiente de Codex en la sección 26.8.

### 26.1 Comportamiento anterior

El resolutor de la bandeja (`frontend/src/components/labo2/rutaRegistroDocumento.js`) todavía decidía con indicadores históricos:

- un documento resuelto o en contingencia de Review V2 iba a `/ingresar` sin consultar la persistencia operativa, aun con una ejecución en PostgreSQL;
- un documento confirmado en el Laboratorio 2 histórico y sin ejecución operativa iba a `labo-2/review` (laboratorio habilitado) o a `/ingresar`;
- un documento confirmado con ejecución operativa sin decisiones leía además la fuente histórica en archivos.

El backend ya cumplía: la lectura con familia operativa usa sólo PostgreSQL y sin ejecución responde 404, sin recurrir a archivos.

### 26.2 Implementación

- Regla única: el destino del botón habitual de la bandeja lo decide la ejecución operativa vigente en PostgreSQL: sin ejecución, Preparación (cualesquiera sean los indicadores de `datos_json`); con ejecución, Revisión; con la confirmación ligada a esa ejecución y el documento confirmado, ingreso; sin lectura de archivos ni de circuitos históricos.
- **Etiquetas de la bandeja (corrección posterior, 07/12/2026).** Todo documento extraído muestra «Datos extraídos» y un único botón «Continuar»; ya no se anuncia un paso a partir de `datos_json`. El destino lo sigue resolviendo `resolverRutaDocumento`, sin duplicar la lógica.
- **Ruta histórica `/ingresar` (corrección posterior, 07/12/2026).** `/documentos-compras/:id/ingresar` existe sólo en DEV (`reviewV2Habilitada()`). Antes de restringirla se comprobó que sólo Review V2 navega allí.
- La reanudación y sus dos correcciones cambian sólo el frontend: `rutaRegistroDocumento.js`, `DocumentosComprasPage.jsx` y `AppRouter.jsx`. El backend cambia únicamente por la sección 26.5. Sin cambios en Prisma, migraciones, prompts, contratos económicos ni laboratorios. No se migra, borra ni reinicializa nada.
- Se conservan: lectura sin reserva ni consulta a la IA; «no se adivina el destino» ante errores indeterminados; selección de la ejecución vigente sin retroceso (si no es utilizable, Preparación).

### 26.3 Pruebas de Claude (implementación y autoauditoría)

- Nueva `frontend/tests/reanudacionDocumentosEtapa7.test.mjs`: histórico en archivos ignorado y sin cambios (huellas), recorrido nuevo hasta ingreso, recuperación del trabajo confirmado, INICIADA/FALLIDA que no desplazan y vigente no utilizable sin retroceso.
- Adecuadas `bandejaCircuitoOperativo` y `visibilidadLaboratorioIa` (fijaban el comportamiento anterior) y un caso nuevo en `laboratorio2RevisionConfirmada` (un documento con indicadores de Review V2 admite la confirmación nueva).
- Frontend completo: 1402/1403, con el fallo preexistente «Nanni». Compilación correcta.
- Backend relacionado: 146/146. PostgreSQL real sobre bases descartables (selección, reservas y aislamiento multiempresa): 48/48. No se repitió el backend completo (las pruebas del cambio posterior de backend están en la sección 26.5).
- Los resultados completos anteriores (frontend, backend y PostgreSQL) son previos a las dos correcciones posteriores y no se repitieron.
- **Correcciones posteriores:** pruebas focalizadas 147/147. La primera corrida dio 146/147 porque una prueba todavía esperaba dos botones; se actualizó. Pruebas ajustadas: `bandejaCircuitoOperativo`, `labo2`, `laboratorioIa` y `visibilidadLaboratorioIa`. Compilación de producción en carpeta temporal y comprobación en navegador con API simulada: textos nuevos en desarrollo y producción, y `/ingresar` sin ruta en producción.
- `compras_dev` sólo se leyó (transacción de sólo lectura). Tenía dos documentos pendientes: Lincoln A 0004-00254179 (ejecución confirmada; sin cambios) y uno `compras_documento_v1` sin ejecución ni confirmación. Ninguno con pie V2.

### 26.4 Limitaciones históricas (sin corregir)

Por decisión del propietario **no se implementan mecanismos de compatibilidad** con pie V2 ni con formato v1 históricos. SES Compras está en preproducción.

- **Formato `compras_documento_v1`.** Exclusivamente histórico: la extracción actual sólo graba `compras_documento_v2`. La confirmación documental de la Revisión no admite v1.
- **Pie V2 vigente.** Sólo lo genera Review V2, que existe únicamente en DEV; el circuito operativo no lo crea. La confirmación documental de la Revisión rechaza esos documentos. También puede ocurrirle en DEV a un documento nuevo si se lo lleva voluntariamente por Review V2. No se verificó si un pedido armado a mano al endpoint de confirmación podría generar pie V2 en producción.
- Esos documentos vuelven a Preparación, por lo que podrían consultarse a Terra sin poder llegar al ingreso.
- La Revisión puede precargar proveedor y tributos de una confirmación documental anterior; el operador debe confirmarlos.

### 26.5 Correspondencia entre la confirmación documental y la ejecución económica (resuelta con la alternativa B)

**Defecto (circuito operativo, no sólo históricos).** Con una confirmación documental anterior, si se confirmaba en PostgreSQL una ejecución nueva y fallaba la confirmación documental posterior, la anterior bastaba para abrir el ingreso y registrar: el comprobante salía de la ejecución nueva y el documento conservaba las decisiones anteriores. Se detectó leyendo el código.

**Decisiones del propietario (07/12/2026).** Descartó comparar `json_updated_at` con `confirmadaEn`. Primero dejó el problema como pendiente sin autorizar alternativas; después **reconsideró y autorizó la alternativa B**, porque no corresponde postergar un defecto operativo conocido que debe resolverse antes de producción. La alternativa A (guardar en `datos_json` un vínculo explícito con la ejecución y su `confirmadaEn`) **no se implementó**.

**Implementación.** Sin tablas, migraciones ni cambios de contrato.

- `backend/src/services/invalidacionConfirmacionDocumentalService.js` (nuevo), invocado desde `confirmarRevision` de `laboratorio2Service.js` sólo en el circuito operativo, con el mismo `tx` que graba `confirmacionReview`: borra `datos_json.resultadoRevision` del documento pendiente. Se aplican las dos cosas o ninguna.
- `updated_at` del documento cambia en toda confirmación económica operativa, haya o no marca previa: una confirmación documental que quedó en vuelo con la versión anterior se rechaza (control de versión existente, por igualdad). La primera escritura bloquea la fila.
- Registro (`comprobantes.controller.js`): un documento `compras_documento_v2` exige un `resultadoRevision` válido. Era necesario: el control anterior no miraba la marca y un documento con la economía resuelta por Review V2 seguía pasando.
- La confirmación documental posterior, sin cambios, vuelve a grabar la marca. Si falla, la bandeja lleva a Revisión y el servidor rechaza el registro.

**Consumidores del registro.** El único cliente que envía `documento_id` es `NuevoComprobante` (ingreso operativo, `/ingresar` y Laboratorio 2, los dos últimos sólo en DEV). Todas las salidas de la confirmación documental v2 graban `resultadoRevision`. El ingreso manual sin documento y los documentos v1 no cambian.

**Documentos ya confirmados.** No cambian. En `compras_dev` (sólo lectura) la factura Lincoln conserva su marca, sus fechas y sigue siendo registrable; el otro pendiente (v1 sin confirmación) tampoco cambia.

**Pruebas de Claude (focalizadas; no se repitieron las suites completas).**

- PostgreSQL real sobre bases descartables (cuatro suites de persistencia operativa): 52/52. Incluye anulación al confirmar y al reconfirmar, versión anterior rechazada, atomicidad ante fallo de la anulación, commit revertido y reserva perdida, y concurrencia con una escritura documental en curso.
- Backend: grupo focalizado 242 (233 aprobadas, 8 omitidas, 1 fallo) y las 26 suites restantes que registran o confirman 281 (258 aprobadas, 23 omitidas, sin fallos); los grupos se superponen en parte. El fallo es «aislamiento PostgreSQL real» de `comprobantesMultiempresa`: falta una columna en la base `ses_compras_baseline_test`; la transacción se revirtió y no pasa por el código cambiado. `contingenciaReview` no carga por un módulo inexistente (`packCompraArticulo.js`, ausente también en HEAD).
- Frontend: 126/126 focalizadas.
- Se agregó `resultadoRevision` a dos fixtures de registro v2 y un doble de `compras_documentos` para la sección transaccional en pruebas y simulador.

**Límites.**

- No identifica qué ejecución originó la confirmación documental vigente: sólo garantiza que no sobreviva una anterior.
- No cubre un pedido armado a mano que confirme el documento con otros datos, ni dos envíos simultáneos del mismo operador cuya confirmación documental se arme después de la segunda confirmación económica (la pantalla deshabilita el botón mientras confirma).
- La URL directa `/ingreso-factura` todavía abre el formulario tras un fallo parcial; el rechazo ocurre al registrar.
- Una consulta nueva a Terra sin confirmar no anula nada: el ingreso la bloquea porque no tiene decisiones.
- Un documento v2 confirmado sin `resultadoRevision` (anterior a ese campo) debe volver a confirmarse. En `compras_dev` no hay pendientes en esa situación.

### 26.6 Hallazgos menores (sin resolver)

- En producción, una dirección inexistente (por ejemplo `/documentos-compras/:id/ingresar`) muestra una pantalla en blanco: el enrutador del operador no tiene ruta por defecto.
- `IngresoDocumentoComprasPage` conserva ramas y textos para producción que, con la ruta restringida a DEV, ya no se usan.

### 26.7 Pendientes diferidos a la Etapa 8

Se conservan hasta el cierre integral de la Etapa 8: `06-Operacion-Despliegue-Pruebas.md` (sección 8) y `Laboratorio2-Interfaces-Operativas.md` (sección 13.4) todavía describen ejecuciones y confirmaciones operativas en archivos. Además, la sección 13.1 de este último conserva la mención «pendiente de auditoría» para la Etapa 7 (quedó fuera de la actualización autorizada en el cierre).

### 26.8 Auditoría independiente de Codex

La implementación es **técnicamente apta, sin defectos funcionales bloqueantes**. El primer dictamen fue **NO APTO PARA COMMIT** exclusivamente porque el estado documental estaba desactualizado; este cierre lo corrige.

- **Alternativa B aprobada técnicamente** (sección 26.5).
- **Verificado:** atomicidad, rollback, pérdida de reserva, reconfirmación y protección del registro; la reanudación de documentos cumple el diseño aprobado.
- **Pruebas independientes de Codex:** backend 34/34, frontend 16/16 y PostgreSQL real 4/4.
- Las limitaciones registradas (secciones 26.4 a 26.6) se consideran **no bloqueantes**.

Los resultados de las secciones 26.3 y 26.5 son de Claude (implementación) y no de Codex.

### 26.9 Próximos pasos

**Etapa 8 — Validación integral E2E:** única etapa restante, todavía sin autorización. Queda además la comprobación funcional del propietario con la factura Lincoln.
