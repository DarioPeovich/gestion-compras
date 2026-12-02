# 09 - Parametrización por empresa y futuro despliegue (diseño)

Documento de diseño, **cerrado en lo funcional y técnico el 02/12/2026** tras la revisión de la evaluación técnica con el propietario (sección 2.12). Registra las decisiones acordadas entre el propietario y ChatGPT, el relevamiento y la evaluación técnica de la infraestructura existente, la secuencia de implementación propuesta y las propuestas todavía abiertas. **Implementado hasta ahora: sólo la Etapa 1 (núcleo, sección 9).** Siguen sin existir endpoints, pantallas, parámetros funcionales ni procedimiento de despliegue. Redactado el 02/12/2026 y ampliado el mismo día con las decisiones de persistencia, catálogo, servicio, administración, consumo e integridad y con la evaluación técnica; el relevamiento corresponde al estado posterior a los commits `f928cda` y `b62a727`.

Cada afirmación está clasificada con una de estas etiquetas:

| Etiqueta | Significado |
| --- | --- |
| **ACORDADO** | Decisión funcional o arquitectónica del propietario. Vigente como criterio de diseño; no autoriza a implementar. |
| **PROPUESTA** | Propuesta pendiente de aprobación definitiva. No es un requisito. |
| **ABIERTO** | Decisión expresamente no resuelta. |
| **EXISTENTE** | Infraestructura implementada hoy, verificada en el código. |
| **NO AUTORIZADO** | Ejemplos o ideas que no se deben implementar sin aprobación expresa. |

**Regla de continuidad:** la implementación de la parametrización requiere la **aprobación expresa del propietario**. El procedimiento de despliegue se diseña después y, recién entonces, se integra la inicialización de parámetros.

## 1. Arquitectura general

**ACORDADO**

- Un único servidor centralizado para todos los clientes.
- Una versión común de producción.
- Bases PostgreSQL independientes por empresa.
- SES Compras es el primer paso hacia una eventual migración progresiva de SES Ventas a React, Node y PostgreSQL; WinDev podrá conservarse para necesidades específicas.

## 2. Parametrización funcional por empresa

### 2.1 Principios acordados

**ACORDADO**

1. **Independencia.** La parametrización es independiente de la de SES Ventas y del archivo histórico de WinDev, y también de los permisos y las preferencias de usuario.
2. **Administración.** La administra principalmente el instalador de SES.
3. **Finalidad.** Habilitar o inhabilitar funcionalidades, definir comportamientos operativos, controles y valores predeterminados.
4. **Concepto de parámetro.** Un parámetro representa un concepto funcional y contiene **un único valor**.
5. **Sin migración por parámetro.** Incorporar parámetros nuevos no debe requerir una migración de esquema por cada uno.
6. **El backend es la autoridad** sobre los parámetros funcionales.

### 2.2 Persistencia (acordado el 02/12/2026)

**ACORDADO**

- **Una única tabla de parámetros de Compras** en la base PostgreSQL de cada empresa, con **cuatro campos**:
  1. clave primaria de texto;
  2. valor `JSONB`;
  3. fecha y hora de creación;
  4. fecha y hora de última modificación.
- **No se duplica en la tabla información que pertenece al catálogo de definiciones** (nombre, descripción, sección, tipo, valor predeterminado, validaciones, nivel de acceso).
- La tabla guarda sólo valores. Los registros de parámetros que dejan de pertenecer al catálogo vigente **permanecen almacenados**, pero no se muestran ni se utilizan; **nunca se eliminan**.

### 2.3 Catálogo de definiciones (acordado el 02/12/2026)

**ACORDADO**

- Vive en el **código del backend Node** y se versiona junto con el software.
- Cada definición contempla: clave única, nombre visible, descripción, sección, tipo, valor predeterminado, validaciones y opciones permitidas cuando correspondan, y **nivel de acceso administrativo**.
- **Tipos iniciales:** booleano, entero, decimal, texto y selección. La selección almacena **únicamente el valor elegido**, no el conjunto de opciones.
- Organización por **secciones simples**, sin jerarquías adicionales.
- El **nivel de acceso administrativo** (`nivelAcceso`) se usa **exclusivamente** para controlar quién administra cada parámetro; no determina qué valores recibe el frontend (2.6).
- **No se incorpora** un atributo de exposición al frontend (`exponerFrontend`).
- Los parámetros **no deben contener credenciales ni información secreta**.

### 2.4 Servicio centralizado (acordado el 02/12/2026)

**ACORDADO** — cuatro responsabilidades:

1. **Inicialización integral** de los parámetros faltantes, **sin sobrescribir** los existentes. Persiste efectivamente los valores inicializados.
2. **Consulta individual.**
3. **Listado para administración.**
4. **Validación y actualización de valores.**

Reglas:

- La inicialización está **completamente separada** de la consulta. La consulta **no recibe valores predeterminados ni realiza altas implícitas**.
- **No hay altas ni eliminaciones manuales** desde la administración: el conjunto de parámetros lo define el catálogo.
- Consulta **directa a PostgreSQL, sin caché** en esta etapa.
- La inicialización integral debe poder **ejecutarse de forma independiente**, para incorporarla luego al procedimiento de despliegue y al alta técnica de empresas.

### 2.5 Administración (acordado el 02/12/2026)

**ACORDADO**

| Rol | Alcance sobre parámetros |
| --- | --- |
| `ADMIN_SES` | Administra **todos** los parámetros de la **empresa seleccionada**. |
| `ADMIN_EMPRESA` | Administra **exclusivamente los parámetros autorizados** de su propia empresa. |
| `USUARIO` | No administra parámetros. |

- Los parámetros **exclusivos del Supervisor** (el `ADMIN_SES`, login «Supervisor») **no aparecen** en la pantalla administrativa de `ADMIN_EMPRESA`.
- Las autorizaciones se validan **en el backend**.
- **Una misma pantalla dinámica** de administración, organizada por secciones, reutilizada por ambos roles.
- **Guardado explícito** de las modificaciones.
- La modificación concurrente se controla con la **fecha de última modificación** ya existente en la tabla, sin agregar infraestructura (409 si el valor cambió desde que se leyó).
- Se mantiene la coherencia con los mecanismos administrativos existentes, tomando como referencia el CRUD de usuarios (ver 5.1).

### 2.6 Consumo operativo (acordado el 02/12/2026)

**ACORDADO**

- El **backend es la autoridad**. El frontend recibe los valores necesarios para adaptar su comportamiento, aprovechando el contexto empresarial existente.
- Inicialmente los valores se recuperan **al ingresar o recargar** la aplicación, **sin sincronización en tiempo real**.
- **Se distingue el permiso de administrar un parámetro de la necesidad de consumir su valor** durante el funcionamiento de SES (un parámetro exclusivo del Supervisor puede ser necesario para el cliente aunque `ADMIN_EMPRESA` no lo vea).
- **Decisión final:** el frontend operativo puede recibir las **claves y valores vigentes** de la parametrización de su empresa, **sin las definiciones administrativas del catálogo** (nombre, descripción, sección, validaciones, nivel de acceso). Por eso no hace falta un atributo de exposición; la garantía de que no haya secretos es que los parámetros no los contienen.

### 2.7 Integridad y tratamiento de errores (acordado el 02/12/2026)

**ACORDADO**

- La ausencia de un parámetro requerido debe ser **excepcional**. La preparación de cada empresa para usar una versión de SES debe **garantizar la existencia y validez** de los parámetros requeridos.
- **No se usan valores predeterminados de forma silenciosa** ante errores de consulta.
- **No se crean parámetros durante su consulta.**
- **No se eliminan** registros de parámetros fuera de uso.
- Los **valores inválidos** (por ejemplo, tras un cambio de catálogo) se **informan sin sobrescribirlos automáticamente**.
- El servicio **informa las inconsistencias** mediante los mecanismos de errores y logs existentes.
- **La funcionalidad consumidora decide** cómo actuar según el significado del parámetro.
- **No se desarrollan** mecanismos genéricos de bloqueo, criticidad o contingencia.

### 2.8 Despliegue (alcance de esta etapa)

**ACORDADO**

- El procedimiento definitivo de actualización de versiones y mantenimiento seguro **sigue pendiente** (sección 4).
- No se diseña ni se implementa ahora infraestructura de despliegue.

### 2.9 Propuestas pendientes de aprobación definitiva

**PROPUESTA**

- **Ejecutar la inicialización integral durante la publicación de nuevas versiones y durante el alta técnica de empresas.** Se resuelve junto con el diseño de despliegue (2.10).
- Valores del nivel de acceso administrativo: «sólo Supervisor» y «Empresa» (este último administrable por `ADMIN_SES` y `ADMIN_EMPRESA`). Los nombres definitivos se fijan al implementar la etapa 1.

### 2.10 Puntos abiertos

**ABIERTO** (se tratan en el proyecto de despliegue o con cada parámetro real)

- **El momento de la inicialización** (publicación de versiones, alta técnica, ambos u otro): se define en el diseño de despliegue.
- **Empresas inactivas durante las actualizaciones:** se trata en la futura etapa de despliegue. El contexto actual rechaza las empresas inactivas y no se modifica ahora.
- Si el interruptor global de entorno se mantiene como tope por encima del parámetro de empresa. Las configuraciones de entorno existentes **no se migran** en esta etapa; migrar las listas `SES_PIE_V2_EMPRESAS_HABILITADAS` y `SES_IA_CONTEXTUAL_EMPRESAS_HABILITADAS` requiere decisión expresa.
- Cómo reemplaza el frontend la variable de compilación `VITE_LABORATORIO_IA_HABILITADO` si algún día se parametriza (depende de un parámetro real autorizado).

### 2.11 Ejemplos funcionales (no autorizados)

**NO AUTORIZADO**

- **OCR.** Intención comercial del propietario: permitir inicialmente el uso de OCR y poder inhabilitarlo después si el cliente decide no contratar esa tecnología.
- **Alícuota de IVA predeterminada** del ingreso simplificado (hoy fija en 21 %).

Son ejemplos de necesidades funcionales. **No constituyen autorización para implementar esos parámetros**; tampoco se define aquí ningún parámetro particular. La habilitación por empresa (y eventualmente por rol) de la consulta a la IA del circuito operativo se evaluará con esta parametrización.

### 2.12 Decisiones finales de la revisión (02/12/2026)

**ACORDADO**

1. **No** se incorpora el atributo `exponerFrontend`.
2. El frontend operativo puede recibir las claves y valores vigentes de su empresa, sin las definiciones administrativas del catálogo.
3. Los parámetros **no contienen credenciales ni información secreta**.
4. `nivelAcceso` se mantiene **exclusivamente** para controlar la administración.
5. **No** se incorpora registro histórico de modificaciones en esta etapa.
6. Se mantiene la tabla de **cuatro campos** aprobada.
7. La fecha de última modificación se aprovecha para el **control de concurrencia**, sin infraestructura adicional.
8. Los valores inválidos se **informan sin sobrescribirlos** automáticamente.
9. El tratamiento de empresas inactivas durante las actualizaciones queda para la **futura etapa de despliegue**.
10. La implementación se organiza en **cuatro etapas** (sección 6), con pruebas unitarias complementadas por pruebas sobre PostgreSQL real.
11. El diseño de despliegue y mantenimiento seguro es el **siguiente proyecto**, posterior al cierre de la parametrización.

## 3. Relevamiento de la infraestructura existente (02/12/2026)

Investigación exclusivamente de lectura, sin cambios en el repositorio. Todo lo de esta sección es **EXISTENTE** o una **limitación existente**.

### 3.1 Mecanismos de configuración actuales

No existe un sistema de parametrización por empresa ni preferencias de usuario en el servidor. Hay cuatro patrones sueltos:

| Patrón | Referencia | Alcance |
| --- | --- | --- |
| Banderas de entorno globales (`=== 'true'`) | `backend/src/config/laboratorioIaConfig.js`, `consultaOperativaIaConfig.js`, `reservaDocumentoConfig.js` | Todo el proceso Node; requieren editar `.env` y reiniciar. |
| Banderas de entorno con lista de empresas (UUID) | `backend/src/config/pieV2Config.js` (`SES_PIE_V2_EMPRESAS_HABILITADAS`), `openaiContextualConfig.js` (`SES_IA_CONTEXTUAL_EMPRESAS_HABILITADAS`) | Por empresa, pero configuradas en `.env`; fallan cerrado si algún UUID es inválido. Es el antecedente más cercano. |
| Tablas de configuración tipadas en la base de cada empresa | `compras_tributos_destino_empresa`, `compras_tributos_identidad_empresa`, `compras_sync_status` (`backend/prisma/schema.prisma`) | Por empresa; una tabla por tema. |
| Valores fijos en el código | IVA 21 % en `frontend/src/components/comprobantes/NuevoComprobante.jsx` y `nuevoComprobanteCalculosVisuales.js`; modelos, tiempos y topes de Terra en `config/openai*Config.js` | Global. |

Observaciones:

- `destinosTributariosEmpresaService.js` y `tributosIdentidadEmpresaService.js` leen su tabla y rechazan filas inválidas; la segunda guarda y desactiva con control de versión y nunca borra filas. **Ninguna tiene rutas ni pantalla**: hoy esa configuración se carga por fuera de la aplicación.
- Hay precedentes de «crear si no existe» (`upsert` en `articulosSyncService.js`, `ON CONFLICT … DO UPDATE` en `almacenReservasDocumentoPg.js`), pero ninguno inicializa valores por defecto al arrancar.
- Lo único del frontend que usa `localStorage` es `reservaDocumentoService.js` (identidad de pestaña): no hay precedente de preferencias de usuario.

### 3.2 Contexto multiempresa y acceso a la base de cada empresa

Cadena de middleware:

1. `autenticarRequest` carga `req.auth` (`usuarioId`, `login`, `rol`, `empresaId`); la coherencia usuario/sesión/empresa se valida en `services/authService.js`.
2. `resolverContextoEmpresa` consulta `ses_empresas` en la base global y rechaza con 403 si `empresaId` es nulo o la empresa está inactiva; deja en `req.contextoEmpresa` el id, la razón social, el CUIT, `postgresDatabase` y `windevApiUrl`. **No hay caché: consulta la base global en cada petición.**
3. `resolverPrismaEmpresa` y `config/prismaEmpresaManager.js` (`obtenerPrismaEmpresa`): un `PrismaClient` por base en un `Map`, con la URL armada reemplazando el nombre de base en `DATABASE_URL`, validado con `validarPostgresDatabase`.

El catálogo global (`backend/prisma/global/schema.prisma`: `SesEmpresa`, `SesUsuario`, `SesSesion`) **no tiene ninguna columna ni tabla de configuración**. Los dos únicos puntos que alcanzan una base empresarial son ese middleware y el administrador de Prisma; `adminService.js` nunca la toca.

### 3.3 `ADMIN_SES` y administración

- Roles: `ADMIN_SES` (único rol global, `empresaId` nulo), `ADMIN_EMPRESA` y `USUARIO` (ambos con `empresaId`).
- `middleware/requerirAdminSes.js` exige rol `ADMIN_SES` con `empresaId` nulo; `requerirAdminEmpresa.js`, rol `ADMIN_EMPRESA` con contexto coherente.
- Las rutas de `ADMIN_SES` (`routes/admin.routes.js`, montadas en `/api/admin`) cubren sólo alta, edición y estado de empresas y usuarios. El frontend le abre un árbol de rutas propio (`router/AppRouter.jsx`, pantallas en `components/admin/`).
- **Limitación clave:** un `ADMIN_SES` no pasa por `resolverContextoEmpresa` (403 por `empresaId` nulo). **Hoy no existe un camino para que opere sobre la base de una empresa elegida por parámetro**; habría que crearlo y acotarlo.

### 3.4 Provisioning y migraciones

- Cada empresa tiene su propio `_prisma_migrations` y comparte el historial de `backend/prisma/migrations/` (`02-Modelo-Datos-Migraciones-v1.0.md`, sección 8.7). **No existe un runner automático que recorra múltiples empresas**: cada base se migra a mano con `prisma migrate deploy`.
- El alta de una empresa (`/api/admin/empresas`) sólo registra la fila en `ses_empresas`: no crea ni migra su base.
- «Provisioning y runner multiempresa» figura en el Roadmap como trabajo de largo plazo.

### 3.5 Pruebas multiempresa

- Existen pruebas por dominio (`backend/tests/*Multiempresa.test.mjs`, `resolverPrismaEmpresa.test.mjs`, `adminController`, `adminMiddleware`, `adminService`).
- Las de aislamiento sobre PostgreSQL real requieren una base descartable migrada; la que se usa **está atrasada** y tres de ellas fallan desde antes. Una prueba de aislamiento de parámetros entre empresas quedaría sin soporte hasta resolverlo (ver [Operación](06-Operacion-Despliegue-Pruebas.md), sección 9).

### 3.6 Riesgos y restricciones identificados

1. Sin runner, la tabla de parámetros debe llegar a cada base por `migrate deploy` manual; una base sin la tabla rompería la lectura salvo que se tolere su ausencia o el despliegue la verifique.
2. La lectura en rutas críticas (registro, procesamiento con Terra) no debería bloquear operaciones que hoy funcionan.
3. El acceso de `ADMIN_SES` a bases ajenas amplía privilegios sobre datos empresariales: debe quedar acotado a los parámetros y registrado; hoy no hay auditoría administrativa.
4. Los parámetros no deben contener credenciales (clave de OpenAI y URL de bases siguen en el entorno).
5. Un parámetro que reemplace una variable `VITE_*` obliga al frontend a recibir el valor por la API en vez de por el build.
6. No confundir «parámetros» con la «configuración tributaria portable» ni con los «destinos tributarios», que ya existen.

## 4. Futuro diseño de despliegue y mantenimiento

**Directriz expresa del propietario: evitar construir un sistema de despliegue complejo; priorizar una solución sencilla, proporcional a las necesidades reales.**

Necesidad identificada (**ACORDADO** como necesidad, no como diseño): un procedimiento sencillo y seguro para actualizar SES en el servidor centralizado.

Ideas registradas como **PROPUESTA** (no son requisitos aprobados):

- Ventana de mantenimiento controlada, con aviso previo a los operadores.
- Bloquear el inicio de nuevas operaciones antes del mantenimiento y permitir finalizar o guardar las existentes.
- Distinguir usuarios conectados, operadores trabajando y procesos críticos en ejecución.
- Evaluar una señal periódica de actividad desde React hacia Node, posiblemente mantenida en memoria.
- Evaluar la reutilización de la infraestructura de reservas multioperador (**EXISTENTE**: `compras_reservas_documento`, 30 minutos de inactividad, token e instancia de pestaña; ver [API REST](03-API-REST.md)).
- **No tomar la ausencia de actividad del navegador como garantía de que el trabajo esté guardado.**
- Verificar desde el backend las registraciones y operaciones críticas en PostgreSQL, Terra y WebDev/HFSQL.
- Verificar la capacidad de recuperación de los comprobantes manuales sin registrar.
- Control de compatibilidad de versiones frontend/backend.
- Respaldos, migraciones e inicialización de parámetros antes de habilitar una nueva versión.

Antecedentes aprovechables (**EXISTENTE**): procedimiento de despliegue y reversión de la etapa B y respaldo previo con huella SHA-256 ([Operación](06-Operacion-Despliegue-Pruebas.md), secciones 8.2 y 8.3, y [Modelo de datos](02-Modelo-Datos-Migraciones-v1.0.md), sección 8.5); reconciliación de comprobantes pendientes con WebDev ([Integración Node–WinDev](05-Integracion-Node-WinDev.md), secciones 15 y 18).

## 5. Evaluación técnica del diseño contra el repositorio (02/12/2026)

Evaluación de sólo lectura. Los hechos son **EXISTENTE** (verificados en el código); las conclusiones y sugerencias son **PROPUESTA** y no autorizan a implementar. Se complementa con el relevamiento de la sección 3.

**Conclusión general.** El diseño acordado es **viable sin impedimentos estructurales** y se apoya en patrones que el repositorio ya usa. Los obstáculos reales son cuatro y acotados (5.3): el acceso de `ADMIN_SES` a la base de una empresa, la creación de la tabla en cada base sin runner, la aplicación del nivel «sólo Supervisor» y la inicialización fuera del alta de empresa. La separación entre administrar y consumir quedó **resuelta** por la revisión del propietario (2.12).

### 5.1 Coherencia con el CRUD de usuarios

**EXISTENTE.** La administración de usuarios es el modelo a seguir:

- **Dos juegos de rutas sobre un mismo servicio:** `/api/admin/usuarios` (`ADMIN_SES`, `routes/admin.routes.js`) y `/api/usuarios` (`ADMIN_EMPRESA`, `routes/usuariosEmpresa.routes.js`, con `resolverContextoEmpresa`). El servicio (`services/adminService.js`) tiene validadores propios (`CAMPOS_*`).
- Controladores con implementaciones inyectables, respuestas `{ ok: true, … }` y errores con `next(error)`.
- Frontend: `services/adminService.js` y `services/usuariosEmpresaService.js`; `AdminPage.jsx` (con secciones) para `ADMIN_SES`; `UsuariosEmpresaPage.jsx` en `/usuarios`, ruta restringida a `ADMIN_EMPRESA` (`router/AppRouter.jsx`, entrada de menú en `SESLayout.jsx`).

**PROPUESTA.** Mantener el mismo esquema: dos juegos de rutas sobre un único servicio de parámetros (el servicio no conoce roles; el controlador decide el filtro de nivel de acceso) y **una** pantalla dinámica reutilizada por ambos roles con el servicio frontend apuntando a la ruta que corresponda.

**Diferencia a tener en cuenta:** en usuarios, el `ADMIN_SES` opera sobre la base **global**; para parámetros debe operar sobre la base de **una empresa** (I1).

### 5.2 Componentes reutilizables

**EXISTENTE.**

| Necesidad | Componente reutilizable |
| --- | --- |
| Acceso a la base de la empresa | `resolverContextoEmpresa` → `resolverPrismaEmpresa` / `prismaEmpresaManager.obtenerPrismaEmpresa` |
| Autorización por rol | `requerirAdminSes`, `requerirAdminEmpresa` |
| Alta idempotente sin sobrescribir | Precedentes `createMany({ skipDuplicates })` / `ON CONFLICT DO NOTHING` (Prisma y SQL) |
| Valor JSONB y fechas | Convenciones de `schema.prisma`: `Json @db.JsonB`, `created_at` / `updated_at` `Timestamptz` con `now()` (la actualización es manual) |
| Control de modificación concurrente | Patrón `versionEsperada` de `tributosIdentidadEmpresaService.js`; aquí puede usarse la fecha de última modificación como versión |
| Errores con `code` hacia el cliente | `middleware/errorHandler.js` (lista de clases autorizadas) |
| Script ejecutable aparte | Patrón `node --env-file=.env scripts/…` (por ejemplo `review:reset-learning`) |
| Entrega al frontend | `GET /api/auth/contexto-empresa`, cargado por `AuthContext.resolverIdentidad` al ingresar y en cada revalidación |
| Pantallas | Componentes de UI de SES y la estructura de `AdminPage.jsx` / `UsuariosEmpresaPage.jsx` |
| Pruebas | `node:test` con `db` inyectada; pruebas de fuente de texto para el frontend |

### 5.3 Impedimentos reales

**EXISTENTE (limitación) + PROPUESTA (salida).**

- **I1. `ADMIN_SES` no tiene camino a la base de una empresa.** `resolverContextoEmpresa` lo rechaza (403 por `empresaId` nulo) y `adminService.js` sólo toca la base global. Hace falta un middleware nuevo y acotado a estas rutas que reciba la empresa seleccionada (por parámetro), la resuelva en la base global y entregue su `PrismaClient`. Debe quedar limitado a parámetros. Decisión abierta: si admite empresas inactivas (hoy el contexto las rechaza).
- **I2. La tabla debe llegar a cada base sin runner.** Una única migración de creación de la tabla (sin migración por parámetro) que se aplica a cada base con `prisma migrate deploy` manual. Mientras no se aplique, la lectura falla: el servicio debe informarlo con claridad, no usar valores predeterminados.
- **I3. Administrar no es consumir (resuelto).** `GET /api/auth/contexto-empresa` está abierto a todos los usuarios de la empresa. **Decisión final:** no se agrega `exponerFrontend`; el frontend recibe las claves y valores vigentes sin las definiciones del catálogo, y los parámetros no contienen secretos. `nivelAcceso` sólo gobierna la administración. Queda como disciplina de diseño: no crear parámetros con información sensible.
- **I4. El nivel «sólo Supervisor» se aplica en el backend.** Cada ruta de `ADMIN_EMPRESA` debe filtrar el listado y rechazar la actualización de claves de nivel Supervisor (403/404 sin revelar la clave). Es la regla de seguridad principal y la que más pruebas necesita.
- **I5. La inicialización no puede ocurrir en el alta de empresa de la aplicación.** `adminService.crearEmpresa` sólo registra la fila en `ses_empresas`; la base de la empresa se crea y migra por fuera. La inicialización debe ser un proceso **independiente** (script) que lea las empresas activas de la base global y abra la base de cada una; sólo así puede integrarse luego al despliegue y al alta técnica, como se acordó.
- **I6. Errores y registro.** Una clase de error propia del servicio necesita entrada en la lista de `errorHandler.js` para exponer su `code` en 4xx. No hay registro administrativo general: las inconsistencias salen por `console.error`. Decisión final: no se incorpora registro histórico de modificaciones en esta etapa.

### 5.4 Riesgos relevantes

**PROPUESTA** (a vigilar; no son bloqueos).

| Riesgo | Detalle y mitigación sugerida |
| --- | --- |
| **JSONB: decimales y `null`** | Un decimal guardado como número JSON pierde precisión por encima de la precisión de `double`; `null` JSON y `NULL` SQL se confunden en Prisma. Mitigar validando el tipo en cada lectura y acotando rangos y decimales en la definición. |
| **Valor persistido inválido tras cambio de catálogo** | **Decidido:** se informa sin sobrescribir. La inicialización informa valores inválidos, desconocidos y obsoletos sin modificarlos; corregirlos es una acción administrativa. |
| **Empresa sin inicializar tras publicar una versión** | Una versión nueva con parámetros requeridos nuevos falla en las empresas no inicializadas. Mitigar con la verificación previa a habilitar la versión (parte del diseño de despliegue, sección 4) y con un modo de sólo verificación del script. |
| **Dos editores a la vez** | **Decidido:** control con la fecha de última modificación leída; la escritura se rechaza (409) si cambió. Sin infraestructura adicional. |
| **Sin registro de quién cambió** | **Decidido:** no se incorpora registro histórico en esta etapa; queda como limitación conocida. |
| **Pruebas sobre PostgreSQL real** | La base descartable está atrasada (ver 3.5). **Decidido:** las pruebas unitarias se complementan con pruebas sobre PostgreSQL real (JSONB, idempotencia, preservación de valores, aislamiento multiempresa, autorizaciones). Hará falta una base descartable nueva y migrada; su creación y la aplicación de migraciones requieren autorización expresa. |
| **Lectura en cada petición** | `resolverContextoEmpresa` ya consulta la base global por petición, de modo que una lectura simple por clave es proporcionada; sin caché no hay invalidación que resolver. Vigilar sólo rutas con muchas lecturas por operación. |
| **Alcance de `ADMIN_SES`** | Operar sobre datos de una empresa ajena amplía privilegios: acotar el middleware a las rutas de parámetros y no reutilizarlo para otro fin. |
| **Secretos** | Los parámetros no deben contener credenciales ni URL de bases. |

## 6. Etapas de implementación

**ACORDADO** (organización definida por el propietario el 02/12/2026). **La Etapa 1 fue autorizada e implementada; las Etapas 2 a 4 no están autorizadas todavía**: cada una requiere aprobación expresa, y la aplicación de migraciones sobre bases existentes requiere además autorización específica. Los ejemplos de 2.11 no se implementan.

| Etapa | Contenido | Pruebas |
| --- | --- | --- |
| **1. Núcleo de parametrización** (**implementada el 02/12/2026**, sección 9) | Persistencia (tabla de cuatro campos y una migración), catálogo, validadores por tipo (booleano, entero, decimal, texto, selección), servicio con consulta, listado, actualización validada con control por fecha de última modificación e **inicialización integral** ejecutable de forma independiente (script, con modo de sólo verificación), y clase de error propia. | Unitarias con base inyectada (validación por tipo y rango, consulta sin altas implícitas ni valores predeterminados, inicialización sin sobrescribir, informe de valores inválidos). **PostgreSQL real:** persistencia JSONB (incluida precisión de decimales y `null`), idempotencia de la inicialización, preservación de valores modificados y de registros obsoletos, aislamiento entre dos empresas. |
| **2. Administración** | Autorización por roles: rutas de `ADMIN_EMPRESA` (sólo parámetros autorizados, sin los exclusivos del Supervisor) y de `ADMIN_SES` con middleware acotado a la empresa seleccionada; pantalla dinámica por secciones con guardado explícito, reutilizada por ambos roles; entrega al frontend de las claves y valores vigentes por el contexto de empresa. | Controladores y middleware con implementaciones inyectadas; **PostgreSQL real:** autorizaciones (`USUARIO` 403, claves de Supervisor ausentes y rechazadas para `ADMIN_EMPRESA`, `ADMIN_SES` sobre la empresa elegida), 409 por concurrencia; frontend con pruebas de fuente de texto más verificación manual con datos de prueba. |
| **3. Integración funcional** | Incorporación de los **primeros parámetros reales expresamente autorizados** y de sus consumidores. | Pruebas del consumidor con el parámetro en cada valor, incluido el comportamiento ante un parámetro faltante o inválido, que decide cada funcionalidad. |
| **4. Consolidación** | Pruebas E2E, auditoría independiente, documentación y versionado. | E2E sobre el circuito completo; auditoría independiente; actualización documental y commit autorizados. |

Dependencias técnicas internas a tener en cuenta (sin cambiar las etapas): el acceso de `ADMIN_SES` a la base de una empresa (I1) y la aplicación del nivel de acceso en el backend (I4) pertenecen a la etapa 2; la migración y el script de inicialización (I2, I5) a la etapa 1. La integración del script al procedimiento de despliegue y al alta técnica de empresas pertenece al **proyecto de despliegue**, posterior.

## 7. Orden de continuidad

1. Consolidar esta documentación y **cerrar el diseño funcional y técnico** (**hecho** el 02/12/2026).
2. Implementar la parametrización en las cuatro etapas de la sección 6, **únicamente** tras la aprobación expresa del propietario para cada una: **Etapa 1 hecha (02/12/2026); la próxima es la Etapa 2, administración de parámetros.**
3. **Siguiente proyecto, posterior al cierre de la parametrización:** diseñar el despliegue y el mantenimiento seguro (sección 4), donde se resuelven el momento de la inicialización y las empresas inactivas.
4. Integrar la inicialización integral al procedimiento definitivo que se acuerde.

## 8. Estado de implementación

| Elemento | Estado |
| --- | --- |
| Catálogo de definiciones (estructura, validación de definiciones y de los cinco tipos) | **Implementado** (Etapa 1); **catálogo operativo vacío** |
| Tabla de valores (JSONB) y migración `20261202000000_parametros_empresa` | **Implementadas** y verificadas sobre bases descartables; **no aplicada sobre bases existentes** |
| Inicialización integral (servicio y script independiente) | **Implementada y probada** (Etapa 1); integración al procedimiento de despliegue **pendiente** |
| Función de consulta, listado y actualización con control de concurrencia | **Implementadas** (Etapa 1) |
| Integración de `ParametrosError` con `errorHandler` | **Implementada** (Etapa 2) |
| Endpoints y pantalla de administración | **Implementados** (Etapa 2); sin parámetros reales que administrar |
| Acceso de `ADMIN_SES` a la empresa seleccionada | **Implementado** (Etapa 2), limitado a la parametrización |
| Entrega de valores al frontend | Sólo a la pantalla de administración (Etapa 2); el consumo operativo desde React **no está implementado** (Etapa 3) |
| Parámetros concretos (OCR, alícuota de IVA) | No implementados ni autorizados (Etapa 3) |
| Pruebas E2E, auditoría independiente y versionado final | Pendientes (Etapa 4) |
| Procedimiento de despliegue y mantenimiento | No diseñado ni implementado |
| Banderas de entorno y listas de empresas del apartado 3.1 | Implementadas (sin cambios) |

## 9. Implementación de la Etapa 1 (02/12/2026)

**EXISTENTE.** Alcance autorizado: núcleo de parametrización. Fuera de alcance y no implementado: endpoints, pantallas React, integración con `ADMIN_SES`/`ADMIN_EMPRESA`, parámetros reales, despliegue y migraciones sobre bases existentes.

### 9.1 Componentes

| Componente | Archivo |
| --- | --- |
| Modelo y migración | `backend/prisma/schema.prisma` (`compras_parametros`), `backend/prisma/migrations/20261202000000_parametros_empresa/migration.sql` |
| Catálogo, tipos, niveles de acceso, validación y `ParametrosError` | `backend/src/domain/parametros/catalogoParametros.js` |
| Servicio | `backend/src/services/parametrosEmpresaService.js` |
| Lógica de inicialización/verificación (exportable) | `backend/src/services/inicializacionParametrosEmpresas.js` |
| Envoltura de línea de comandos | `backend/scripts/inicializarParametros.mjs` (atajo `npm run parametros:inicializar`) |
| Pruebas | `backend/tests/parametrosEmpresa.test.mjs` (16, unitarias), `backend/tests/parametrosPostgresReal.test.mjs` (15, PostgreSQL real) |

### 9.2 Decisiones técnicas aprobadas

- **Tabla de cuatro campos:** `clave` VARCHAR(120) (clave primaria), `valor` JSONB, `created_at` y `updated_at` `TIMESTAMPTZ(3)`. Restricciones de integridad (aprobadas): la clave no puede ser vacía ni tener espacios en los extremos y el valor no puede ser `null` JSON.
- **`timestamptz(3)` (milisegundos).** Con `(6)` PostgreSQL guarda microsegundos y JavaScript sólo llega a milisegundos: una fila con el valor por defecto `now()` no podría usarse como versión (409 permanente). Con `(3)` la versión leída se compara sin pérdida. Se midió en una base descartable.
- **Control de concurrencia:** la versión es `updated_at` (ISO); `actualizar` exige la versión leída y escribe con `UPDATE … WHERE clave AND updated_at = versión`; si no coincide, error `PARAMETRO_MODIFICADO` (409). La nueva versión crece estrictamente aunque dos escrituras caigan en el mismo milisegundo.
- **Inicialización:** inserta sólo las claves faltantes (`createMany` con `skipDuplicates`), nunca sobrescribe, no corrige valores inválidos y no borra obsoletos; informa `faltantes`, `invalidos` y `obsoletos`. Es idempotente y tolera ejecuciones simultáneas.
- **Consulta:** directa a PostgreSQL, sin caché, sin valores predeterminados y sin altas implícitas. Ausente → `PARAMETRO_AUSENTE`; valor almacenado inválido → `PARAMETRO_ALMACENADO_INVALIDO`; clave fuera del catálogo → `PARAMETRO_DESCONOCIDO`; tabla inexistente → `PARAMETROS_ALMACEN_NO_DISPONIBLE`. Las inconsistencias se registran por el mecanismo existente (`console.error`).
- **Script independiente:** sin `--execute` sólo verifica y no escribe. Escribir exige `--confirm-database <base>` (o `--confirm-all` con `--empresas-activas`). No crea la tabla. Termina con código 1 si alguna base queda inconsistente o con error; una base sin la tabla se informa sin frenar a las demás. La lógica está en una función exportable y el archivo de línea de comandos es una envoltura mínima.

### 9.3 Verificación (02/12/2026)

- **Unitarias:** 16 de 16 (base en memoria; parámetros ficticios).
- **PostgreSQL real:** 15 de 15, sobre bases descartables `ses_parametros_test_a/_b/_c` que la propia prueba crea y borra. Opt-in: requieren `SES_PARAMETROS_PG_REAL=1`, `DATABASE_URL` y permiso `CREATE DATABASE` (`node --env-file=.env --test tests/parametrosPostgresReal.test.mjs`); sin eso quedan omitidas. Cubren persistencia JSONB de los cinco tipos, idempotencia, preservación de valores, obsoletos, inicializaciones y escrituras simultáneas, aislamiento entre empresas, restricciones de la base, tabla ausente, precisión `timestamptz(3)` y el recorrido completo de escritura del script (verificación sin escribir, confirmaciones, repetición idempotente, varias empresas y parámetro nuevo sin migración) con un catálogo ficticio inyectado.
- **Historial de migraciones:** `prisma migrate deploy` aplicó todas las migraciones, incluida la nueva, sobre una base nueva y descartable (borrada después).
- **Suite general del backend** (sin las dos pruebas experimentales sin versionar): 2583 pasan, **5 fallan** y 39 quedan omitidas. Los cinco fallos son **preexistentes**: se reprodujeron idénticos sobre una copia limpia del commit `1e2b250` sin ningún archivo de la Etapa 1. Son: `contingenciaReview` (no encuentra `frontend/src/services/packCompraArticulo.js`, eliminado en `f928cda`); «ningún nombre de proveedor decide economía en el código productivo» (`blindajePlanBArquitectura`, archivos de `laboratorioIa` y `laboratorio2*`); y tres pruebas de «aislamiento PostgreSQL real» (base descartable atrasada). No se corrigieron: fuera de alcance.

### 9.4 Registro explícito, limitaciones y pendientes

- **El catálogo operativo (`CATALOGO_PARAMETROS`) permanece vacío.** Las pruebas usan parámetros ficticios.
- **La migración no fue aplicada sobre `compras_dev`, `compras_e2e` ni otras bases existentes.** Hasta que se autorice, el servicio informa `PARAMETROS_ALMACEN_NO_DISPONIBLE` en ellas.
- **Pendiente (Etapa 2):** integrar `ParametrosError` con `errorHandler` (hoy no figura en la lista de errores que exponen su `code`; no hay endpoints todavía).
- **El mecanismo de inicialización integral está implementado y probado, pero su integración al procedimiento de despliegue y al alta técnica de empresas sigue pendiente** (proyecto de despliegue, sección 4).
- Una fila insertada a mano con `now()` queda con milisegundos (por `timestamptz(3)`) y es versionable.
- Sin registro histórico de modificaciones ni caché, por decisión.
- Las pruebas de PostgreSQL real son opt-in y no corren en la ejecución normal.
- **Próxima etapa (al cierre de la Etapa 1):** administración de parámetros (Etapa 2, implementada: ver la sección 10).

## 10. Implementación de la Etapa 2: administración (02/12/2026)

### 10.1 Componentes

- **Servicio:** `definicionDe`, `listar` y `actualizar` aceptan un conjunto de niveles permitidos; una clave fuera de él se informa como inexistente (`PARAMETRO_DESCONOCIDO`, 404) para no revelar su existencia.
- **Rutas (sólo `GET /` y `PUT /:clave`; no hay alta, baja ni inicialización desde la administración):**
  - `/api/parametros` — `ADMIN_EMPRESA`, niveles `EMPRESA`, sobre la base de su propia empresa (cadena `autenticarRequest` → `resolverContextoEmpresa` → `requerirAdminEmpresa` → `resolverPrismaEmpresa`).
  - `/api/admin/empresas/:empresaId/parametros` — `ADMIN_SES`, niveles `SUPERVISOR` y `EMPRESA`, sobre la empresa elegida. El middleware `resolverEmpresaSeleccionada` fija sólo `req.empresaSeleccionada` y `req.prismaEmpresa` (nunca `req.contextoEmpresa`) y se usa únicamente en estas rutas, por lo que `ADMIN_SES` no obtiene acceso al resto de los datos de la empresa. Las empresas inactivas devuelven 409 (criterio definitivo diferido al despliegue).
  - `USUARIO` no accede a ninguna.
- **Concurrencia:** la versión es el `updated_at` (ISO, milisegundos); `PUT` exige `valor` y `version`; si cambió, 409 `PARAMETRO_MODIFICADO`. Otros códigos: `PARAMETRO_VALOR_INVALIDO` 422, `PARAMETRO_VERSION_REQUERIDA` 422, `PARAMETRO_AUSENTE` y `PARAMETRO_ALMACENADO_INVALIDO` 500, `PARAMETROS_ALMACEN_NO_DISPONIBLE` 500. `errorHandler` expone código y mensaje de `ParametrosError`. La protección existente se considera suficiente para la naturaleza administrativa de la parametrización; no se investigan mecanismos adicionales.
- **Pantalla:** `PanelParametros` (única y dinámica, reutilizada por ambos roles), armada por secciones con lo que informa el backend, sin claves fijas; controles para booleano, entero, decimal, texto y selección; guardado explícito («Guardar cambios»/«Descartar»); aviso de conflicto con «Recargar valores»; un parámetro no inicializado se muestra como «No inicializado» y no se edita; un valor almacenado inválido se muestra como «Valor inválido» y se puede corregir. `ADMIN_EMPRESA`: ruta `/parametros` y enlace en el menú. `ADMIN_SES`: sección «Parámetros» dentro de la administración, con selector de empresa (las inactivas, deshabilitadas) e insignia «Sólo Supervisor».
- **Simulador:** `frontend/simulador/parametros.mjs` expone `/parametros` y `/admin-parametros` con el código real del backend sobre bases en memoria y parámetros ficticios.

### 10.2 Verificación (02/12/2026)

- **Parametrización:** 52 de 52 pruebas favorables con las de PostgreSQL real habilitadas: 13 unitarias/de autorización de administración (rutas reales montadas con autenticación y base global simuladas), 8 sobre PostgreSQL real de administración (bases descartables `ses_parametros_admin_a/_b/_c`, creadas y borradas por la prueba; migraciones aplicadas sólo allí) y las 31 de la Etapa 1; en la ejecución normal (sin `SES_PARAMETROS_PG_REAL`) 29 pasan y 23 quedan omitidas. Frontend: 11 pruebas propias favorables.
- **Suite backend completa** (sin las dos pruebas experimentales sin versionar): 2596 pasan, **5 fallan** (los mismos cinco preexistentes de la sección 9.3) y 47 quedan omitidas.
- **Suite frontend completa:** 1374 pasan y **1 falla**: `Nanni (ejecución guardada)…` de `frontend/tests/labo2PieEstructurado.test.mjs` (`TypeError … reading 'etiqueta'`). **Se considera presumiblemente ajena a esta etapa** (la prueba lee una ejecución guardada del equipo en `~/.ses-compras/laboratorio-ia/…` y sólo importa servicios de comprobantes, `labo2` y del Laboratorio 2 del backend, que la Etapa 2 no modificó). **No se confirmó sobre el commit anterior**: el intento en una copia limpia de `fd19824` no llegó a ejecutarla por falta de dependencias. No se corrigió.
- **Verificación visual con el simulador** (navegador integrado): vista de `ADMIN_EMPRESA` (sólo parámetros de nivel `EMPRESA`, por secciones); vista de `ADMIN_SES` (selector de empresa con la inactiva deshabilitada, todos los parámetros e insignia «Sólo Supervisor»); los cinco tipos de control con validación local y del servidor; guardado explícito y descartar; conflicto de concurrencia con recarga; estados «No inicializado» y «Valor inválido»; vista móvil (se corrigió la barra de acciones, que apretaba el título). No se guardaron capturas como archivos.

### 10.3 Registro explícito, limitaciones y pendientes

- **El catálogo operativo sigue vacío**: en producción la pantalla mostraría «No hay parámetros configurables». Las pruebas y el simulador usan parámetros ficticios.
- **La migración `20261202000000` sigue sin aplicarse sobre `compras_dev`, `compras_e2e` ni otras bases existentes.**
- La administración **no inicializa** parámetros; la inicialización sigue siendo el mecanismo independiente de la Etapa 1, con su integración al despliegue pendiente.
- Sin historial de modificaciones, por decisión.
- Sin consumo operativo de parámetros desde React ni parámetros reales (Etapa 3). No se tocaron OCR ni NuevoComprobante.
- **Próxima etapa:** integración funcional (Etapa 3), con parámetros reales expresamente autorizados.
