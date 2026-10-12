# 06 - Operación, despliegue y pruebas

**Alcance de esta versión:** documenta las dos capacidades de IA de Review V2 y la configuración empresarial necesaria para registrar tributos especiales. El resto de la operación del sistema continúa fuera de este archivo.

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
