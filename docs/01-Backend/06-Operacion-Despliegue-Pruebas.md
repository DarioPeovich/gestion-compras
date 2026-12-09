# 06 - Operación, despliegue y pruebas

**Alcance de esta versión:** documenta las dos capacidades de IA de Review V2 y la configuración empresarial necesaria para registrar tributos especiales. El resto de la operación del sistema continúa fuera de este archivo.

**Protección DEV/PROD (Etapa 6, 07/12/2026).** Review V2 (incluidas sus capacidades de IA) y los laboratorios existen **sólo en DEV**: con `NODE_ENV=production` sus rutas exclusivas responden 404 y un build de producción del frontend no muestra sus accesos. Ver el [documento 11](11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), sección 25.

**Paquete de producción (etapa 1A del [documento 10](10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md)).** Preparación, instalación y ejecución: [despliegue/INSTALACION.md](../../despliegue/INSTALACION.md). Validación en Linux pendiente (1B).

## 1. IA contextual para descuentos comerciales

La funcionalidad asocia renglones negativos de descuentos comerciales con artículos. La IA sólo propone; SES verifica de forma determinística y el operador aplica o descarta. No es una interpretación económica integral. Contrato funcional: [Compras — Especificación funcional](04-Compras-Especificacion-Funcional.md); API: [API REST](03-API-REST.md).

### 1.1 Variables de entorno

| Variable | Función |
|---|---|
| `OPENAI_API_KEY` | Credencial del proveedor. Se lee de la configuración del proceso (`backend/.env`, no versionado); nunca forma parte del contrato frontend ni de los logs. |
| `SES_IA_CONTEXTUAL_EMPRESAS_HABILITADAS` | Lista de UUID de `SesEmpresa` separados por coma. |
| `SES_IA_CONTEXTUAL_MAX_SIMULTANEAS` | Máximo de análisis simultáneos por proceso: entero entre 1 y 10. |

Las variables se leen del entorno del proceso Node; para que un cambio en `backend/.env` surta efecto hay que reiniciar el proceso (`nodemon` no reinicia por cambios en `.env`).

### 1.2 Habilitación (falla cerrada)

- La identidad de la empresa es **únicamente su UUID** de `SesEmpresa`; no se usan razón social, CUIT ni base de datos.
- Si la variable está ausente, vacía o contiene **cualquier** elemento que no sea un UUID válido, la funcionalidad queda deshabilitada para todas las empresas. Los UUID se comparan sin distinguir mayúsculas y se ignoran los espacios alrededor.
- El endpoint verifica la empresa antes de leer el documento y antes de cualquier llamada al proveedor; una empresa no habilitada recibe `IA_NO_HABILITADA` (403).
- `GET /revision` devuelve `capacidades.interpretacionContextualIA` para que el frontend no ofrezca un análisis nuevo a empresas no habilitadas. Una interpretación ya confirmada sigue visible y descartable aunque la empresa esté deshabilitada.
- No hay roles ni permisos nuevos: rige la autorización vigente de Documentos de Compras.

### 1.3 Concurrencia

La guarda es **en memoria y por proceso; no es distribuida**. Con varias instancias de Node, cada una aplica sus propios límites. No hay cola, caché, deduplicación, cooldown ni reintentos automáticos: una solicitud que no puede ejecutarse se rechaza.

| Situación | Respuesta |
|---|---|
| Ya hay un análisis de la misma empresa y documento | `IA_ANALISIS_EN_CURSO` (409) |
| El mismo usuario tiene otro análisis en curso | `IA_CAPACIDAD_AGOTADA` (429) |
| Se alcanzó el máximo simultáneo del proceso (por defecto 1) | `IA_CAPACIDAD_AGOTADA` (429) |

El cupo se libera siempre al terminar, ya sea por éxito, error o timeout.

### 1.4 Configuración fija

No es configurable por entorno: modelo `gpt-6-astra`, razonamiento `high`, `max_output_tokens` 16000, timeout del SDK 300000 ms, `store: false` y `maxRetries: 0`. El transporte usa `undici` (dependencia directa del backend) con `headersTimeout` y `bodyTimeout` de 60000 ms adicionales al timeout del SDK (360000 ms en total). No se estimó el costo en dinero de cada consulta.

### 1.5 Timeouts y proxy

- Cualquier proxy, balanceador o capa intermedia delante de Node debe tolerar **más de 360 segundos** de espera de respuesta. El repositorio no identifica esa capa.
- En el entorno de prueba el frontend llamó directamente a Node; IIS (`W3SVC`) sólo publica la API de WinDev y no estaba en la ruta.
- Node no configura un timeout de respuesta propio en `index.js`, y el frontend no configura un timeout para esta llamada. El límite de espera de respuesta del navegador no fue verificado.
- **No existe cancelación del trabajo backend si el cliente se desconecta**: la consulta continúa hasta terminar o agotar el timeout y retiene su cupo de concurrencia durante ese tiempo.

### 1.6 Errores públicos

| `code` | HTTP |
|---|---|
| `IA_NO_HABILITADA` | 403 |
| `IA_ANALISIS_EN_CURSO` | 409 |
| `IA_CAPACIDAD_AGOTADA` | 429 |
| `IA_TIEMPO_AGOTADO` | 504 |
| `IA_NO_DISPONIBLE` | 503 |

El mensaje de cada código es fijo y nunca expone proveedor, credencial, prompt, evidencia, respuesta, cuerpo ni mensaje del proveedor. Los errores internos del proveedor (autenticación, límite de tasa, timeout, salida incompleta, rechazo, JSON inválido, etc.) se traducen a `IA_TIEMPO_AGOTADO` o `IA_NO_DISPONIBLE`, y cualquier excepción inesperada se trata como `IA_NO_DISPONIBLE`. Los demás errores 5xx de la API siguen enmascarados como «Error interno del servidor». La interfaz decide el texto mostrado por `code`; un código desconocido o un error HTTP sin código muestra un mensaje genérico, nunca texto recibido del servidor.

### 1.7 Logging

Cada consulta deja una línea JSON con `evento: "ia_contextual"` en la salida estándar del backend. Sólo contiene, por lista blanca: resultado, código interno y público, estado, tipo e identificador de solicitud del proveedor, duración, modelo, uso de tokens, y los identificadores de empresa, usuario y documento. Nunca registra prompt, evidencia, respuesta del modelo, cuerpo, `message`, `stack`, `cause` ni credenciales, y redacta defensivamente patrones de API key. Los errores públicos `IA_*` no generan un segundo log con stack.

### 1.8 Pruebas

- Los tests no realizan llamadas reales al proveedor: usan clientes simulados y la guarda real. Cubren habilitación (ausente, vacía, inválida, incluida, excluida), ausencia de llamadas si está deshabilitada, concurrencia por documento, usuario y máximo global, liberación del cupo ante éxito, error y timeout, contrato de errores y logging acotado.
- La concurrencia **real** (dos solicitudes simultáneas contra el proceso real) no se probó E2E; está cubierta únicamente por tests.
- Estado conocido de las suites: frontend completo 725 de 725; suites backend dirigidas de la funcionalidad (253 tests) en verde. La última ejecución completa conocida del backend fue de 853 tests: 848 pasan, 2 se omiten y 3 fallan por aislamiento PostgreSQL real en `comprobantesMultiempresa`, `proveedoresMultiempresa` y `remitosMultiempresa`; esos fallos son preexistentes y ajenos a esta funcionalidad.

### 1.9 Evidencia E2E (09/10/2026)

Empresa SES TEST E2E, comprobante GlobalTerra `0026-00114437`, backend y frontend aislados en puertos propios y con la funcionalidad habilitada sólo para esa empresa y un máximo de 1 análisis simultáneo:

- una única inferencia real de 45,621 s (4.343 tokens de entrada, 3.040 de salida y 896 de razonamiento);
- 8 asociaciones verificadas por SES y aplicadas por el operador;
- confirmación de la revisión y reapertura correctas, con el documento `PENDIENTE` y listo para registrar;
- el comprobante **no** se registró y no se hizo prueba concurrente real;
- el análisis no modificó el documento, y la confirmación sólo actualizó el documento y los mapeos de artículos del proveedor, sin crear comprobantes;
- no se persistieron respuesta de IA, advertencias, columna sintética ni netos derivados; un backend sin la empresa habilitada no registró ninguna entrada `ia_contextual`.

### 1.10 Límites pendientes

- Guarda no distribuida entre múltiples procesos.
- Sin cancelación por desconexión del cliente.
- Advertencias de la IA no persistidas, por diseño.
- Concurrencia real cubierta por tests, no por E2E.
- El E2E llegó a confirmación y reapertura, no al registro del comprobante.
- Tres fallos de PostgreSQL multiempresa preexistentes y ajenos.

## 2. Interpretación integral de Facturas

La interpretación integral se habilita con `SES_IA_INTEGRAL_EMPRESAS_HABILITADAS`, con la misma semántica cerrada de UUID que la capacidad contextual. Comparte `OPENAI_API_KEY`, la guarda por proceso y `SES_IA_CONTEXTUAL_MAX_SIMULTANEAS`, pero no la configuración de inferencia.

Configuración fija: `gpt-6-astra`, razonamiento `xhigh`, `max_output_tokens` 60000, timeout SDK 900000 ms, transporte 960000 ms, `store: false` y `maxRetries: 0`. Todo proxy delante de Node debe tolerar más de 960 segundos. La reverificación de un borrador corregido no llama a OpenAI.

La respuesta se trata como propuesta. SES proyecta roles, columnas, descuentos, cantidad, reglas y pie sobre una copia, resuelve los IDs de la empresa y recalcula. Una respuesta parcial no modifica Review y la respuesta cruda no se persiste.

Evidencia E2E del 11/10/2026: una única inferencia real sobre una Factura con ICL/IDC produjo bloqueos deterministas; las correcciones generales se validaron reutilizando la respuesta guardada, sin nuevas llamadas. El flujo llegó a aplicación, confirmación y precarga de `NuevoComprobante`; no se registró un comprobante real.

## 3. Destinos tributarios por empresa

Antes de registrar importes no cero de ICL, IDC o impuesto interno, cada base empresarial debe tener una fila vigente por destino en `compras_tributos_destino_empresa`. La identidad y el rol deben existir en `/apicompras/tributos` y `/apicompras/tributos-roles`. No se infiere semántica por ID, nombre ni código impreso.

Despliegue por base empresarial: ejecutar `prisma migrate deploy`, regenerar el cliente Prisma, configurar los tres destinos con los IDs propios y comprobar que `GET /api/tributos` los informe como `CONFIGURADO`.

En desarrollo, `compras_dev` y `compras_e2e` quedaron en 12/12 migraciones el 11/10/2026 y se configuraron con ICL `8/1`, IDC `9/1` e impuesto interno `4/1`, verificados contra sus catálogos. No se tocó producción.

## 4. Pie v2

### 4.1 Habilitación (falla cerrada)

`SES_PIE_V2_EMPRESAS_HABILITADAS` es una lista de UUID de empresa separados por coma. Si la variable está ausente, vacía o tiene algún elemento inválido, no se habilita ninguna empresa. Desde R2 el código de escritura está disponible (`ESCRITURA_PIE_V2_DISPONIBLE = true` en `backend/src/config/pieV2Config.js`). Eso **no habilita ninguna empresa por sí solo**: la confirmación v2 y la capacidad `confirmacionPieV2` de `GET /revision` exigen que la empresa figure en la lista. La lectura, la validación y el descarte de un pie v2 persistido no dependen de la variable.

### 4.2 Requisitos por base empresarial

- Migración `20261016000000_tributos_identidad_empresa` aplicada (`compras_tributos_identidad_empresa`) y cliente Prisma regenerado.
- Catálogo tributario WinDev disponible (`/apicompras/tributos` y `/apicompras/tributos-roles`). Sin él, una confirmación v2 responde `503` antes de escribir.
- Percepciones globales configuradas en `compras_tributos_identidad_empresa` (IVA, Ganancias, IIBB con jurisdicción). Impuesto interno, ICL e IDC en `compras_tributos_destino_empresa`. TASA, OTRO e IIBB sin jurisdicción nunca se configuran: los elige el operador por documento.
- No se usa `compras_tributos_mapeo_proveedor` como autoridad del pie v2.

### 4.3 Orden de despliegue y rollback

1. **R1** (lector): valida, conserva y descarta bloques v2 y bloquea a los escritores v1 frente a un vigente. Se despliega primero en todas las instancias.
2. **R2** (escritor): se despliega cuando todas las instancias ya ejecutan R1. Sólo después se agrega una empresa a la lista.

Una vez que existen documentos con `interpretacionPieV2`, el rollback se permite **sólo hasta R1**. Una versión anterior a R1 rechaza esos documentos (el validador no admite la clave) o podría escribir sobre ellos sin protección. Para dejar de escribir v2 basta con quitar la empresa de la lista: lo ya confirmado sigue legible y descartable.

### 4.4 Comportamiento

R2 no llama a la IA ni persiste su respuesta, sus explicaciones o su procedencia. Recibe las decisiones aceptadas por el operador, reconstruye la entrada con el documento, los maestros y la configuración vigentes, y ejecuta P2 → P1 en el servidor. Exige un resultado verificado y persiste el bloque y su compatibilidad v1 en la misma escritura condicionada por `updated_at` y `json_updated_at`. Contrato y errores: [API REST](03-API-REST.md#pie-v2-confirmación-del-servidor).

### 4.5 IA de la preparación

`POST /pie-v2/preparar` puede hacer **una** consulta automática a la IA del pie v2 cuando queda residuo, el pedido trae `ia: SI_CORRESPONDE` y no se aplicó un pie aprendido del proveedor. Con un pie aprendido aplicado, la IA sólo se consulta por la acción explícita «Interpretar con IA» (`ia: CONSULTAR`) y sólo sobre el residuo.

- **Configuración:** `backend/src/config/openaiPieV2Config.js`. Usa el mismo modelo y la misma credencial (`OPENAI_API_KEY`) que la IA contextual, razonamiento `high` y los límites de la IA por etapas: 30000 tokens de salida, plazo total de 600 s y transporte de 660 s. Envía `store: false`, `stream: true` y Structured Outputs estricto `review_pie_v2_1` sobre el contrato de P1. No es una etapa de Review.
- **Habilitación:** la empresa debe estar a la vez en `SES_PIE_V2_EMPRESAS_HABILITADAS` (pie v2) y en `SES_IA_CONTEXTUAL_EMPRESAS_HABILITADAS` (IA). No se agregan variables de entorno.
- **Concurrencia y log:** la guarda por proceso y el log seguro son los de las demás inferencias (`consultarIAConGuarda` en `iaContextualOperacion.js`), con el mismo máximo `SES_IA_CONTEXTUAL_MAX_SIMULTANEAS`.
- **Proxy:** cualquier proxy delante de Node debe tolerar más de 660 s en esta ruta.
- **Fallas:** una falla de la IA responde 200 con `ia.estado: FALLIDA` y conserva la preparación determinística.
- **Persistencia:** nada se persiste. Las decisiones precargables se confirman exclusivamente por `confirmar-revision` (R2), donde pasan a ser del operador.

### 4.6 Pruebas

```bash
cd backend
node --test tests/pieV2*.test.mjs tests/tributosIdentidadEmpresa.test.mjs tests/confirmacionPieV2.test.mjs tests/preparacionRevisionPieV2.test.mjs tests/preparacionPieV2Endpoint.test.mjs tests/preparacionPieV2IA.test.mjs
```

`confirmacionPieV2.test.mjs` cubre la bandera, el contrato, el camino feliz, la reconfirmación, los rechazos sin escrituras parciales, el catálogo y la concurrencia de configuración, la concurrencia documental, el aprendizaje y `GET /revision`. `preparacionRevisionPieV2.test.mjs` demuestra que la preparación sin escrituras y la confirmación entregan a P2 la misma entrada y la misma huella. `preparacionPieV2Endpoint.test.mjs` cubre la preparación determinística de `POST /pie-v2/preparar` (`ia: NO_CONSULTAR`). `preparacionPieV2IA.test.mjs` cubre la consulta automática con IA y cliente OpenAI simulados: ninguna prueba hace una llamada real. Usan documentos y configuraciones sintéticos, sin base real.

## 5. Entorno local y control de instancias

- Frontend: `http://localhost:4174`, configurado con `strictPort`; si está ocupado, Vite falla en lugar de elegir otro puerto.
- Backend: `http://localhost:3001`. Debe iniciarse desde `backend` con `npm run dev`; no usar `node index.js` ni `nodemon index.js` directamente.
- `npm run dev` mantiene un lock exclusivo en `backend/.local/backend-dev.lock`, por lo que un segundo supervisor del mismo workspace se rechaza sin tocar al que está activo.
- `GET /api/status` publica sólo fuera de producción el puerto, PID, hora de inicio y huellas de workspace/código.
- Antes de una prueba manual, ejecutar `npm run dev:check` desde `backend`. El comando falla si no hay backend, pertenece a otro workspace o ejecuta una huella distinta de los archivos actuales.
- En desarrollo, la barra superior del frontend muestra `API :3001`; el título de esa etiqueta contiene la URL completa consumida por el navegador.

## 6. Review V3 — ciclo de autocorrección de ECONOMIA

Con el interruptor encendido, `POST /interpretar-etapa` con etapa `ECONOMIA` puede hacer **hasta dos** inferencias por pedido (diseño y selección: [Investigación de IA contextual en Review V2](08-Investigacion-IA-Contextual-Review-V2.md#15-review-v3--paso-3-ciclo-acotado-de-autocorrección-de-economia-22102026)).

- **Interruptor temporal:** `SES_REVIEW_V3_ECONOMIA_HABILITADO`. Por omisión V3 está **apagado** y `ECONOMIA` funciona como V2 (una inferencia). Sólo el valor exacto `true` lo enciende; `false`, ausente o cualquier otro valor lo apagan. Es transitorio: se evaluará retirarlo cuando V3 esté validado.
- **Activar en DEV:** agregar `SES_REVIEW_V3_ECONOMIA_HABILITADO=true` en `backend/.env` y reiniciar el proceso Node del backend.
- **Volver a V2 de inmediato:** cambiar el valor a `false` (o quitar la línea) y reiniciar Node. La variable se lee de `process.env`, que `dotenv` carga una sola vez al iniciar; `nodemon` no reinicia por cambios en `.env`.
- **Variable opcional:** `SES_REVIEW_V3_ECONOMIA_PRESUPUESTO_MS`, presupuesto total del ciclo en milisegundos (120000 a 1200000; por omisión 900000). Valores inválidos o fuera de rango usan el valor por omisión.
- **Proxy:** debe tolerar más que el presupuesto del ciclo en esta ruta (900 s por omisión).
- **Concurrencia:** el ciclo completo ocupa una sola entrada de la guarda por proceso.
- **Log:** además de `ia_contextual` por llamada, una línea `ia_review_economia` por pedido de `ECONOMIA` resuelto (V2 o V3) con modo, inferencias, motivo de detención, intento elegido, clasificación, conciliación, duración, modelo y tokens.
- **Observabilidad en DEV:** la respuesta de `interpretar-etapa` para `ECONOMIA` incluye `observabilidadEconomia` (DevTools → Red → Respuesta). Contrato: [Investigación de IA contextual en Review V2](08-Investigacion-IA-Contextual-Review-V2.md#16-review-v3--paso-41-observabilidad-de-economia-22102026).

## 7. Laboratorio IA (experimental)

Pantalla de solo lectura para revisar el contexto documental y el matching de una factura ([Laboratorio IA](08-Investigacion-IA-Contextual-Review-V2.md#18-laboratorio-ia--etapa-1-contexto-documental-y-matching-24102026)).

- **Bandera del backend:** `SES_LABORATORIO_IA_HABILITADO`. Apagada por omisión; solo el valor exacto `true` la enciende, y **nunca con `NODE_ENV=production`**. Sin el laboratorio habilitado, `/api/laboratorio-ia` responde 404, salvo la ruta `contexto` que usa el circuito operativo.
- **Activar en DEV:** agregar `SES_LABORATORIO_IA_HABILITADO=true` en `backend/.env` y reiniciar el proceso Node (`nodemon` no reinicia por cambios en `.env`).
- **Frontend:** el acceso aparece sólo en desarrollo (`import.meta.env.DEV === true`) y con `VITE_LABORATORIO_IA_HABILITADO` distinta de `false`. En un build de producción no aparece, valga lo que valga la variable.
- **Consulta real (Etapa 2):** `SES_LABORATORIO_IA_CONSULTA_HABILITADA=true` en `backend/.env` (apagada por omisión) y reinicio. Usa la configuración de la IA integral; cada consulta tiene costo y la inicia el operador. Los resultados se guardan en `SES_LAB_RESULTADOS_DIR` (o `~/.ses-compras/laboratorio-ia`), fuera del repositorio y del almacenamiento de documentos; no se versionan.
- **Producción (ESTABLE y PILOTO):** bloqueado; las banderas experimentales no lo habilitan.
- **Uso:** Documentos de Compras → «Laboratorio IA» → elegir una factura pendiente o procesada → «Abrir laboratorio». Las correcciones de matching son locales y se pierden al salir.


## 8. Circuito operativo de facturas (Preparación → Revisión → ingreso)

- **Consulta a la IA:** `SES_CONSULTA_IA_OPERATIVA_HABILITADA=true` en `backend/.env` y reinicio de Node. Apagada por omisión; solo el valor exacto `true` la enciende. Sin ella, «Procesar factura» responde 403 (`CONSULTA_OPERATIVA_NO_HABILITADA`). Es independiente de las banderas del Laboratorio IA: no habilita consultas experimentales y apagar las del laboratorio no la apaga. Cada consulta tiene costo. Siguen vigentes la sesión y la empresa, la reserva de la factura, el control de vinculaciones, el límite de concurrencia y `OPENAI_API_KEY`. No hay habilitación por empresa ni por rol.
- **Datos operativos que deben conservarse:** el matching por documento, las ejecuciones económicas y sus **confirmaciones** están en la **base PostgreSQL de cada empresa** (`compras_documentos_matching_operativo` y `compras_ejecuciones_economicas_operativas`), junto con los documentos; los originales siguen en `SES_DOCUMENT_STORAGE_ROOT`. Los archivos de `<SES_LAB_RESULTADOS_DIR o ~/.ses-compras/laboratorio-ia>` son **experimentales**: el circuito operativo no los lee ni los escribe. No se migraron los resultados anteriores y no se borran sin decisión expresa ([documento 11](11-Consolidacion-Persistencia-Operativa-PostgreSQL.md)).

### 8.1 Configuración por entorno (01/12/2026)

| Variable | Desarrollo | Producción |
|---|---|---|
| `NODE_ENV` (backend) | distinto de `production` | `production` (obligatorio en ESTABLE y PILOTO) |
| `SES_LABORATORIO_IA_HABILITADO` (backend) | `true` | `false` |
| `VITE_LABORATORIO_IA_HABILITADO` (frontend, al compilar) | `true` o sin definir | `false` o sin definir |
| `SES_LABORATORIO_IA_CONSULTA_HABILITADA` | según necesidad | `false` |
| `SES_CONSULTA_IA_OPERATIVA_HABILITADA` | `true` | `true` |
| `SES_RESERVA_DOCUMENTO_EXIGIDA` | `true` (activada el 01/12/2026) | `true` antes de habilitar a más de un operador |
| `SES_LOG_DIR` | opcional | recomendada (ruta absoluta fuera del repositorio) |

- Es la configuración **prevista**; no se modificó ningún `.env` ni se desplegó nada en la consolidación. Estado local actual de `backend/.env`: laboratorio y consulta del laboratorio habilitados, consulta operativa `true`, exigencia de reservas `true`; `frontend/.env.local`: `VITE_LABORATORIO_IA_HABILITADO=true`.
- Con el laboratorio apagado el circuito operativo sigue funcionando y lo experimental responde 404 en el backend; en DEV, Review V2 sigue disponible. **En producción (Etapa 6)** los laboratorios y Review V2 están bloqueados cualquiera sea el valor de las banderas. La variable del frontend sólo permite ocultar el laboratorio en desarrollo (`false`) y no habilita nada en un build de producción. El frontend de ESTABLE y PILOTO debe compilarse en modo producción ([documento 10](10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 3).
- Una pestaña abierta antes de activar la exigencia no tiene token de reserva: hay que recargar los navegadores.
- Cada consulta a Terra tiene costo; la ejecución de Nexo costó USD 0,0302 estimados (tarifa configurada, no facturado).

### 8.2 Despliegue y reversión de las reservas (etapa B)

1. Commit aprobado y respaldo de cada base empresarial (los originales de los documentos están en `SES_DOCUMENT_STORAGE_ROOT`).
2. Migrar cada base que no esté al día (`prisma migrate deploy` con el `DATABASE_URL` de esa base); en `compras_dev` y `compras_e2e` ya está hecho (15 migraciones).
3. Verificar en sólo lectura que cada base activa tenga `compras_reservas_documento`, las columnas de netos de `compras_comprobantes` y las dos tablas de persistencia operativa (migración `20261204000000_persistencia_operativa_postgresql`). Sin ellas el circuito operativo falla cerrado, sin recurrir a archivos.
4. Publicar backend y frontend con la bandera apagada, validar y recién entonces definir `SES_RESERVA_DOCUMENTO_EXIGIDA=true` y reiniciar Node (pedir recargar los navegadores).
5. Reversión: sólo la exigencia, quitar la bandera (o `false`) y reiniciar; el código, volver a la versión anterior (la tabla de reservas es aditiva y sus filas vencen solas). No revertir migraciones a mano sin necesidad expresa.

### 8.3 Logs de integración

Ver [Integración Node–WinDev](05-Integracion-Node-WinDev.md), sección 18: `SES_LOG_DIR`, rotación mensual, retención de 24 meses y borrado manual de los archivos más antiguos. La carpeta contiene datos comerciales de cada empresa: no se versiona ni se publica.

## 9. Pruebas y validación (01/12/2026)

- Comandos: `node --test tests/*.test.mjs` desde `backend/` y desde `frontend/`; `npx vite build` en `frontend/`. La suite del backend incluye pruebas que usan las bases PostgreSQL de desarrollo, escritas para revertir sus transacciones; no consultan a Terra ni registran comprobantes.
- Resultado de la consolidación final (01/12/2026, con el `.env` local con la exigencia de reservas activa): frontend 1364 pruebas, 1363 pasan y 1 falla (preexistente); backend 2651 pruebas, 2622 pasan, 5 fallan (preexistentes) y 24 omitidas. `npx vite build` compila. ESLint de los archivos del frontend tocados: sólo el error preexistente `Layout` sin usar en `AppRouter.jsx` (también en `HEAD`); el backend no tiene configuración de ESLint.
- **Fallas preexistentes (no regresiones):** frontend, «Nanni» de `labo2PieEstructurado` (lee la ejecución local más reciente); backend, el guard «ningún nombre de proveedor decide economía», `contingenciaReview.test.mjs` y tres de «aislamiento PostgreSQL real» (requieren una base descartable migrada; la base de pruebas está atrasada).
- **Prueba B1 de `matchingOperativoDocumento`:** ahora fija explícitamente `SES_RESERVA_DOCUMENTO_EXIGIDA` en `false` y en `true` y restaura el valor original; pasa con cualquier configuración local (60/60 con la bandera en `true`, en `false` y con el `.env`). Antes fallaba con la bandera activa porque Prisma carga `backend/.env` en el proceso de pruebas.
- Pruebas HTTP con usuarios autenticados: los routers, controladores, guard de reserva, servicio y `errorHandler` reales, sustituyendo sólo sesión, empresa, base y almacén de reservas (`frontend/tests/helpers/redirigirModulos.mjs`). Las de visibilidad del frontend leen el código fuente (no hay entorno de renderizado de React).
- **No verificado en la aplicación real:** peticiones autenticadas contra el backend del puerto 3001 con la exigencia activa, pantallas históricas con la exigencia activa y carreras entre navegadores reales.

**Validación integral de la persistencia operativa (07/12/2026).** Prueba opcional con bases descartables y WinDev y OpenAI simulados (puertos 3911 a 3913): `$env:SES_PARAMETROS_PG_REAL='1'; node --env-file=.env --test tests/consolidacionE2EPostgresReal.test.mjs` desde `backend/` (11/11). Resultados de las suites completas y hallazgos: [documento 11](11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), sección 27.

## 10. Simulador del circuito operativo (herramienta de desarrollo)

Versionado en `frontend/simulador/` (`servidor.mjs`, `escenario.mjs`, `main.jsx`, `index.html`) por decisión del propietario del 01/12/2026, como herramienta de desarrollo para conservar y aprovechar en futuras implementaciones. No forma parte del producto ni se despliega.

- **Finalidad:** evaluar la interfaz y la operatoria de las pantallas **reales** del circuito operativo sin sesión, bases de datos, HFSQL, WinDev ni OpenAI, y servir de base de las pruebas HTTP que reproducen contratos reales (`aislamientoEjecucionesOperativas`, `erroresDominioHttp`, `laboratorioDeshabilitadoHttp` y `revisionFacturaOperativa`, que importan `simulador/escenario.mjs`).
- **Cómo ejecutarlo:** desde `frontend/`, `node simulador/servidor.mjs` y abrir `http://localhost:4176/` (puerto configurable con `PUERTO_SIMULADOR`). Usa Vite con las dependencias ya declaradas en `frontend/package.json` y módulos versionados del backend; no requiere `.env`. Se puede reiniciar el estado desde la página inicial.
- **Qué permite validar:** Preparación (`/preparacion-factura`), Revisión (`/revision-factura`) e ingreso, con seis facturas ficticias: mercadería (cantidad ambigua, bonificación, IVA incoherente, percepciones), combustible (ICL/IDC y total que no cierra), exento en renglón y pie, no gravado sólo en el pie, mixto y totalmente exento. La interpretación, la vigencia, las correcciones, la verificación y la confirmación son las del servicio real de Laboratorio 2 con dobles en memoria; los errores pasan por el `errorHandler` real.
- **Garantías:** datos ficticios (proveedor «DISTRIBUIDORA FICTICIA S.A.», empresa y usuario de prueba); los archivos de ejecución se escriben en un directorio temporal del sistema; no consulta a Terra ni registra comprobantes; la reserva es simulada (un token fijo).
- **Limitaciones actuales:** sólo cubre Preparación, Revisión e ingreso (no Review V2, Laboratorio 2 ni la bandeja); seis escenarios fijos; la reserva no reproduce la exclusividad entre operadores; «Procesar» no consulta a ninguna IA, las facturas vienen ya procesadas; el registro final calcula los netos con el servicio real y responde 409 «NO se registró» mostrando lo que se guardaría, sin persistir nada; no está enlazado en los scripts de `package.json`; no se verificó su arranque desde un clon limpio con una instalación nueva de dependencias.
