# 09 - Parametrización por empresa y futuro despliegue (diseño)

Documento de diseño, **cerrado en lo funcional y técnico el 02/12/2026** tras la revisión de la evaluación técnica con el propietario (sección 2.12). Registra las decisiones acordadas entre el propietario y ChatGPT, el relevamiento y la evaluación técnica de la infraestructura existente, la secuencia de implementación propuesta y las propuestas todavía abiertas. **Implementado hasta ahora: las Etapas 1 (núcleo, sección 9), 2 (administración, sección 10), 3.1 (alícuota de IVA predeterminada, sección 11) y 3.2 (habilitación del OCR, sección 12).** Existen los endpoints y la pantalla de administración y el catálogo operativo contiene dos parámetros; sigue sin existir el procedimiento de despliegue. La auditoría de Codex de la parametrización fue favorable en lo general y su hallazgo bloqueante (variantes de URL que eludían la barrera OCR) se corrigió (sección 12.6); **la reauditoría independiente de Codex fue satisfactoria (86/86 pruebas focalizadas) y el módulo de parametrización por empresa quedó cerrado**. **Convención temporal:** el estado vigente está en la sección 8; las secciones 1 a 7 conservan el diseño y las decisiones del 02/12/2026 (antecedentes, marcados como tales donde su alcance cambió) y las secciones 9 a 12 registran cada etapa tal como quedó al cerrarla, con sus cierres posteriores indicados. Redactado el 02/12/2026 y ampliado el mismo día con las decisiones de persistencia, catálogo, servicio, administración, consumo e integridad y con la evaluación técnica; el relevamiento corresponde al estado posterior a los commits `f928cda` y `b62a727`.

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

### 2.8 Despliegue (alcance de la etapa de diseño)

**ACORDADO**

- El procedimiento definitivo de actualización de versiones y mantenimiento seguro **sigue pendiente** (sección 4).
- No se diseña ni se implementa ahora infraestructura de despliegue.

### 2.9 Propuestas pendientes de aprobación definitiva

**PROPUESTA**

- **Ejecutar la inicialización integral durante la publicación de nuevas versiones y durante el alta técnica de empresas.** Se resuelve junto con el diseño de despliegue (2.10).
- Valores del nivel de acceso administrativo: «sólo Supervisor» y «Empresa» (este último administrable por `ADMIN_SES` y `ADMIN_EMPRESA`). Los nombres definitivos se fijaron al implementar la Etapa 1 (`SUPERVISOR` y `EMPRESA`; sección 9).

### 2.10 Puntos abiertos

**ABIERTO** (se tratan en el proyecto de despliegue o con cada parámetro real)

- **El momento de la inicialización** (publicación de versiones, alta técnica, ambos u otro): se define en el diseño de despliegue.
- **Empresas inactivas durante las actualizaciones:** se trata en la futura etapa de despliegue. El contexto actual rechaza las empresas inactivas y no se modifica ahora.
- Si el interruptor global de entorno se mantiene como tope por encima del parámetro de empresa. Las configuraciones de entorno existentes **no se migran** en esta etapa; migrar las listas `SES_PIE_V2_EMPRESAS_HABILITADAS` y `SES_IA_CONTEXTUAL_EMPRESAS_HABILITADAS` requiere decisión expresa.
- Cómo reemplaza el frontend la variable de compilación `VITE_LABORATORIO_IA_HABILITADO` si algún día se parametriza (depende de un parámetro real autorizado).

### 2.11 Ejemplos funcionales (no autorizados)

**NO AUTORIZADO**

- **OCR.** Intención comercial del propietario: permitir inicialmente el uso de OCR y poder inhabilitarlo después si el cliente decide no contratar esa tecnología. *Antecedente del 02/12/2026:* se registró como ejemplo no autorizado; **fue aprobado e implementado después como `ocr.habilitado` (Etapa 3.2, sección 12).**
- **Alícuota de IVA predeterminada** del ingreso de comprobantes (antes fija en 21 %): **aprobada e implementada** en la Etapa 3.1 (sección 11). La **habilitación del OCR** (`ocr.habilitado`) también fue **aprobada e implementada** (Etapa 3.2, sección 12). Cualquier otro parámetro sigue sin autorización.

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

> **Actualización (04/12/2026):** el diseño conceptual del despliegue, el mantenimiento y la actualización segura de versiones quedó consensuado y se documenta en el [documento 10](10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), que prevalece sobre las ideas de esta sección (en particular, descarta la clasificación de operaciones por criticidad). Esta sección se conserva como antecedente.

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

**ACORDADO** (organización definida por el propietario el 02/12/2026). *Antecedente del 02/12/2026:* sólo la Etapa 1 estaba autorizada. **Estado vigente:** las Etapas 1, 2, 3 (con los parámetros 3.1 y 3.2) y 4 fueron autorizadas por separado, implementadas y cerradas (ver la sección 8 y el cierre en la sección 12.7). Cada etapa requirió aprobación expresa, y la aplicación de migraciones sobre bases existentes requirió además autorización específica. De los ejemplos de 2.11 sólo se implementaron los dos aprobados (IVA predeterminado y OCR).

| Etapa | Contenido | Pruebas |
| --- | --- | --- |
| **1. Núcleo de parametrización** (**implementada el 02/12/2026**, sección 9) | Persistencia (tabla de cuatro campos y una migración), catálogo, validadores por tipo (booleano, entero, decimal, texto, selección), servicio con consulta, listado, actualización validada con control por fecha de última modificación e **inicialización integral** ejecutable de forma independiente (script, con modo de sólo verificación), y clase de error propia. | Unitarias con base inyectada (validación por tipo y rango, consulta sin altas implícitas ni valores predeterminados, inicialización sin sobrescribir, informe de valores inválidos). **PostgreSQL real:** persistencia JSONB (incluida precisión de decimales y `null`), idempotencia de la inicialización, preservación de valores modificados y de registros obsoletos, aislamiento entre dos empresas. |
| **2. Administración** (**implementada el 02/12/2026**, sección 10) | Autorización por roles: rutas de `ADMIN_EMPRESA` (sólo parámetros autorizados, sin los exclusivos del Supervisor) y de `ADMIN_SES` con middleware acotado a la empresa seleccionada; pantalla dinámica por secciones con guardado explícito, reutilizada por ambos roles; entrega al frontend de las claves y valores vigentes por el contexto de empresa. | Controladores y middleware con implementaciones inyectadas; **PostgreSQL real:** autorizaciones (`USUARIO` 403, claves de Supervisor ausentes y rechazadas para `ADMIN_EMPRESA`, `ADMIN_SES` sobre la empresa elegida), 409 por concurrencia; frontend con pruebas de fuente de texto más verificación manual con datos de prueba. |
| **3. Integración funcional** (**implementada**: 3.1 IVA predeterminado y 3.2 habilitación del OCR, secciones 11 y 12) | Incorporación de los **primeros parámetros reales expresamente autorizados** y de sus consumidores. | Pruebas del consumidor con el parámetro en cada valor, incluido el comportamiento ante un parámetro faltante o inválido, que decide cada funcionalidad. |
| **4. Consolidación** (**cerrada el 03/12/2026**, sección 12.7: auditoría independiente y reauditoría satisfactorias, verificación funcional real del propietario y documentación consolidada) | Pruebas E2E, auditoría independiente, documentación y versionado. | E2E sobre el circuito completo; auditoría independiente; actualización documental y commit autorizados. |

Dependencias técnicas internas a tener en cuenta (sin cambiar las etapas): el acceso de `ADMIN_SES` a la base de una empresa (I1) y la aplicación del nivel de acceso en el backend (I4) pertenecen a la etapa 2; la migración y el script de inicialización (I2, I5) a la etapa 1. La integración del script al procedimiento de despliegue y al alta técnica de empresas pertenece al **proyecto de despliegue**, posterior.

## 7. Orden de continuidad

1. Consolidar esta documentación y **cerrar el diseño funcional y técnico** (**hecho** el 02/12/2026).
2. Implementar la parametrización en las cuatro etapas de la sección 6, **únicamente** tras la aprobación expresa del propietario para cada una: **hecho** (Etapa 1 el 02/12/2026; Etapa 2 el 02/12/2026; Etapas 3.1 y 3.2 el 03/12/2026; cierre y auditoría el 03/12/2026). *Antecedente del 02/12/2026:* «Etapa 1 hecha; la próxima es la Etapa 2».
3. **Siguiente proyecto (próxima etapa, posterior al cierre de la parametrización, que ya ocurrió):** diseñar el despliegue y el mantenimiento seguro (sección 4), donde se resuelven el momento de la inicialización y las empresas inactivas.
4. Integrar la inicialización integral al procedimiento definitivo que se acuerde.

## 8. Estado de implementación

| Elemento | Estado |
| --- | --- |
| Catálogo de definiciones (estructura, validación de definiciones y de los cinco tipos) | **Implementado** (Etapa 1); catálogo operativo con **dos** parámetros (Etapas 3.1 y 3.2) |
| Tabla de valores (JSONB) y migración `20261202000000_parametros_empresa` | **Implementadas** y verificadas sobre bases descartables; **aplicada sobre `compras_dev`** (03/12/2026, con respaldo); **no aplicada sobre `compras_e2e` ni otras bases existentes** |
| Inicialización integral (servicio y script independiente) | **Implementada y probada** (Etapa 1); integración al procedimiento de despliegue **pendiente** |
| Función de consulta, listado y actualización con control de concurrencia | **Implementadas** (Etapa 1) |
| Integración de `ParametrosError` con `errorHandler` | **Implementada** (Etapa 2) |
| Endpoints y pantalla de administración | **Implementados** (Etapa 2); administran los dos parámetros reales (Etapas 3.1 y 3.2) |
| Acceso de `ADMIN_SES` a la empresa seleccionada | **Implementado** (Etapa 2), limitado a la parametrización |
| Entrega de valores al frontend | A la pantalla de administración (Etapa 2) y, desde la Etapa 3.1, a la aplicación por `GET /api/auth/contexto-empresa` (`parametros`) |
| Parámetros concretos | **Alícuota de IVA predeterminada** (Etapa 3.1, sección 11) y **habilitación del OCR** (Etapa 3.2, sección 12). Cualquier otro: no autorizado |
| Migración e inicialización en bases existentes | Ejecutadas sobre `compras_dev` (migración con respaldo y primer parámetro el 03/12/2026; `ocr.habilitado` ese mismo día). `compras_e2e` y las demás bases **sin modificar** |
| Auditoría independiente, reauditoría y cierre (Etapa 4) | **Completadas** (03/12/2026): auditoría de Codex favorable en lo general, hallazgo bloqueante corregido y reauditoría satisfactoria (86/86). Módulo **cerrado** (sección 12.7) |
| Procedimiento de despliegue, mantenimiento y actualización segura de versiones | **Diseño conceptual consensuado y documentado** (04/12/2026, [documento 10](10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md)); pendiente de cierre de la auditoría documental, verificación técnica y planificación de implementación. **No implementado ni autorizado.** La clasificación de operaciones por criticidad de la sección 4 es un antecedente superado |
| Banderas de entorno y listas de empresas del apartado 3.1 | Implementadas (sin cambios) |

## 9. Implementación de la Etapa 1 (02/12/2026)

**EXISTENTE.** *(Registro de la Etapa 1 al 02/12/2026; el estado vigente está en la sección 8.)* Alcance autorizado: núcleo de parametrización. Fuera de alcance y no implementado **en esa etapa**: endpoints, pantallas React, integración con `ADMIN_SES`/`ADMIN_EMPRESA`, parámetros reales, despliegue y migraciones sobre bases existentes.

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

- **Al cierre de la Etapa 1 el catálogo operativo (`CATALOGO_PARAMETROS`) permanecía vacío** (desde las Etapas 3.1 y 3.2 contiene dos parámetros: secciones 11 y 12). Las pruebas usan parámetros ficticios.
- **Al cierre de la Etapa 1 la migración no había sido aplicada sobre `compras_dev`, `compras_e2e` ni otras bases existentes** (desde el 03/12/2026 está aplicada sobre `compras_dev`: sección 11.2). En las bases sin ella, el servicio informa `PARAMETROS_ALMACEN_NO_DISPONIBLE` en ellas.
- *Pendiente al cierre de la Etapa 1, resuelto en la Etapa 2:* integrar `ParametrosError` con `errorHandler` (entonces no figuraba en la lista de errores que exponen su `code` y no había endpoints).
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

- **Al cierre de la Etapa 2 el catálogo operativo seguía vacío** (la pantalla habría mostrado «No hay parámetros configurables»); desde las Etapas 3.1 y 3.2 tiene dos parámetros (secciones 11 y 12). Las pruebas y el simulador usan además parámetros ficticios.
- **Al cierre de la Etapa 2 la migración `20261202000000` seguía sin aplicarse sobre bases existentes**; desde el 03/12/2026 está aplicada sobre `compras_dev` (sección 11.2) y `compras_e2e` permanece sin modificar.
- La administración **no inicializa** parámetros; la inicialización sigue siendo el mecanismo independiente de la Etapa 1, con su integración al despliegue pendiente.
- Sin historial de modificaciones, por decisión.
- Sin consumo operativo de parámetros desde React ni parámetros reales al cierre de esta etapa (Etapa 3). No se tocaron OCR ni NuevoComprobante.
- **Próxima etapa (al cierre de la Etapa 2):** integración funcional (Etapa 3), con parámetros reales expresamente autorizados; su primer parámetro, la alícuota de IVA predeterminada, está implementado (sección 11).


## 11. Implementación de la Etapa 3.1: alícuota de IVA predeterminada (03/12/2026)

Primer parámetro funcional real. Sustituye exclusivamente la alícuota de IVA predeterminada que estaba fija en 21 % en `NuevoComprobante`.

### 11.1 Componentes y decisiones

- **Parámetro:** `comprobantes.iva_alicuota_predeterminada`, «Alícuota de IVA predeterminada», tipo selección, nivel `EMPRESA`, sección «Ingreso de comprobantes», valor inicial `"21"`. Es el **único** parámetro del catálogo operativo.
- **Representación:** el porcentaje como **texto canónico** (`"21"`, `"10.5"`, `"0"`; sin ceros finales, hasta tres decimales, entre 0 y 100). Nunca el identificador de IVA de WinDev, que varía entre empresas.
- **Opciones desde el catálogo de la empresa:** la definición declara `origenOpciones` (excluyente con `opciones`); el único origen admitido, y cerrado en el código, es `IVA_ALICUOTAS`. `opcionesParametrosService.js` lee `/apicompras/iva-tipos` de la empresa (el mismo catálogo de `GET /api/iva-tipos`), canonicaliza, deduplica y ordena. No se duplica ninguna alícuota en Node y no se construyó una infraestructura de catálogos dinámicos.
- **Validación:** la estática (inicialización, verificación, `obtener`, contexto) es sólo de **formato**, de modo que no depende de WinDev. Al **modificar** el valor, el servicio exige que esté entre las opciones vigentes; si el catálogo no se puede consultar responde 503 `PARAMETRO_OPCIONES_NO_DISPONIBLES` y no guarda. En el listado, un catálogo inaccesible devuelve `opciones: null` con el código; un valor guardado que ya no figura en el catálogo se informa como `fueraDeOpciones` y **no se reemplaza**.
- **Entrega al frontend (diseño 2.6):** `GET /api/auth/contexto-empresa` agrega `parametros: { clave: valor }` (sólo valores válidos, sin definiciones y sin consultar WinDev). Si la parametrización falla (tabla ausente, base inaccesible), responde HTTP 200 con `parametros: null` y `parametrosError`: el ingreso de los usuarios no se interrumpe y el frontend lo trata como "no disponible". `authService` expone `empresa.parametros`.
- **Administración:** la pantalla de la Etapa 2 ofrece las opciones vigentes; una selección cuyas opciones no se pudieron consultar queda deshabilitada con aviso; un valor fuera del catálogo se muestra «(guardado)» con su aviso. `resolverEmpresaSeleccionada` agrega la `windevApiUrl` de la empresa elegida (sólo para leer las opciones; no abre otro acceso a WinDev).
- **NuevoComprobante (cambios acotados a la alícuota predeterminada):** `resolverIvaPredeterminado(tiposIva, parametros)` busca el porcentaje configurado en el catálogo de IVA de la empresa, por porcentaje y sin tolerancia. Se usa en la fila inicial del modo simplificado, en «Agregar alícuota» y en el concepto manual. **Opción C aprobada:** si el parámetro no está disponible o su alícuota no existe en el catálogo, la alícuota queda **sin seleccionar** y se avisa al operador (aviso de advertencia); **no** se usa el 21 % como contingencia ni se elige la primera del catálogo (se eliminaron el 21 fijo y los `tiposIva[0]`). Un 0 % elegido expresamente se distingue de «sin seleccionar» por el identificador de tipo. Los selectores muestran «Seleccionar IVA» (deshabilitado y resaltado) mientras no haya tipo elegido, en lugar de aparentar la primera alícuota.
- **Registración:** sólo se impide en los casos que requieren una selección de IVA y no la tienen: concepto manual sin tipo de IVA y, en el modo simplificado, fila con importe y sin tipo. No alcanza a los artículos con ficha ni a las filas del OCR (siempre resuelven su tipo o fallan antes).
- **Intacto:** cálculos y reglas fiscales, IVA de artículos existentes (ficha), exentos, no gravados y comprobantes provenientes del OCR (`resolverIva`, `crearIvaFiscalV2`, precarga y Review no usan el parámetro; una prueba de fuente lo verifica). No se modificaron OCR ni Review.

### 11.2 Operaciones sobre `compras_dev` (03/12/2026, autorizadas expresamente)

- Destino verificado: `DATABASE_URL` → `127.0.0.1:5432/compras_dev` (`current_database()` = `compras_dev`; empresa «Puma 7 y 50»).
- **Respaldo previo** (`pg_dump` 17.10, formato custom): `C:\Users\Dario\respaldos-ses\compras_dev_antes_de_parametros_20261203201557.dump` (484 213 bytes), verificado con `pg_restore --list` (288 entradas, 28 tablas con datos, incluye `_prisma_migrations` y `compras_comprobantes`). No se probó una restauración.
- **Migraciones:** de 16 en disco había 15 aplicadas; la única pendiente era `20261202000000_parametros_empresa` (ninguna ajena a la parametrización). Se aplicó con `prisma migrate deploy`.
- **Inicialización integral** (`scripts/inicializarParametros.mjs`, con `--execute --confirm-database compras_dev`): verificación previa con el parámetro faltante; creó `comprobantes.iva_alicuota_predeterminada`; reverificación consistente. Persistido como `"21"` (JSONB de tipo `string`).
- Verificación de sólo lectura con el catálogo real de IVA de WinDev (0, 10,5 y 21): parámetro `VALIDO` con esas opciones y `valoresVigentes()` = `{"comprobantes.iva_alicuota_predeterminada":"21"}`.
- **`compras_e2e` permanece sin modificar** (sin la tabla `compras_parametros`) y no se tocó ninguna otra base.

### 11.3 Pruebas funcionales reales del propietario (compras_dev, Puma 7 y 50)

Completadas satisfactoriamente: acceso a la parametrización desde Supervisor; visualización del valor inicial 21 %; modificación y guardado de 10,5 %; persistencia y recuperación del valor entre sesiones; acceso desde `ADMIN_EMPRESA`; aplicación del 10,5 % en conceptos manuales, en la fila inicial del modo simplificado y al agregar alícuotas; restablecimiento del 21 % y comprobación de su aplicación en `NuevoComprobante`. **No se registraron comprobantes** durante estas pruebas.

### 11.4 Pruebas automatizadas y verificación en el simulador

- **Parametrización:** 70 de 70 con PostgreSQL real habilitado (41 pasan y 29 se omiten sin esa opción): 12 unitarias nuevas (`parametroIvaPredeterminado.test.mjs`) y 6 sobre PostgreSQL real (`parametroIvaPostgresReal.test.mjs`, bases descartables `ses_parametros_iva_a/_b` creadas y borradas por la prueba). Frontend: 10 pruebas nuevas (`ivaPredeterminadoParametro.test.mjs`): resolución por porcentaje, 0 % frente a «sin seleccionar», sin parámetro o sin coincidencia, avisos, ausencia del 21 fijo y del `tiposIva[0]`, bloqueo de registración, selectores, independencia del OCR y de los artículos, y contexto con `parametros` o `null`.
- **Suite backend completa** (sin las dos pruebas experimentales sin versionar): 2636 pasan, 6 fallan, 24 omitidas en la corrida; cinco son los preexistentes de la sección 9.3 y el sexto era una prueba de la Etapa 1 que suponía el catálogo vacío (corregida; ahora pasa).
- **Suite frontend completa:** 1382 pasan y 1 falla: `Nanni (ejecución guardada)…` (`labo2PieEstructurado.test.mjs`), el mismo fallo presumiblemente ajeno de la sección 10.2, no confirmado sobre el commit anterior.
- **Pruebas existentes modificadas por el comportamiento nuevo:** la de `nuevoComprobanteCalculosVisuales` que fijaba «21 % y, si falta, el primero» se reemplazó; las dos que afirmaban «catálogo vacío» afirman ahora un único parámetro; la de `contextoEmpresa` incluye `parametros`; la de PostgreSQL real del script (Etapa 1) espera ahora el parámetro faltante en una base migrada sin inicializar. No cambió ninguna prueba de adaptadores, `labo2*` ni precarga.
- **Simulador** (`/nuevo-comprobante?iva=21|10.5|0|5|ausente` y `/parametros`): concepto manual con parámetro ausente (aviso, «Seleccionar IVA», bloqueo al confirmar y desbloqueo al elegir 0 % expresamente); modo simplificado con una alícuota inexistente (5 %); concepto con 21 %; administración con las opciones del catálogo, valor guardado fuera del catálogo y catálogo inaccesible (control deshabilitado y `PUT` directo con 503 sin guardar).
- **ESLint:** sin errores nuevos; `NuevoComprobante.jsx` conserva los cinco que ya tenía en `HEAD`.

### 11.5 Limitaciones, hallazgos fuera de alcance y pendientes

- **Orden de despliegue:** una empresa sin la migración y la inicialización pasa de predeterminar el 21 % a pedir elegir el IVA (contexto con `parametros: null`, sin 21 de contingencia), por decisión. `compras_e2e` y cualquier otra base necesitan migración e inicialización antes de usar esta versión. La integración de la inicialización al procedimiento de despliegue sigue pendiente (proyecto de despliegue).
- **Hallazgo (sin resolver):** un artículo cuya ficha no informa IVA puede quedar con el tipo de IVA vacío y, como antes de esta etapa, se registra con tipo nulo. Ahora se ve resaltado «Seleccionar IVA»; no se bloqueó por estar fuera del alcance.
- El catálogo de IVA de Puma 7 y 50 sólo tiene 0, 10,5 y 21 %: el selector no ofrece otras alícuotas.
- Sin sincronización en tiempo real: el valor llega al ingresar o recargar la aplicación.
- No se incorporó ningún otro parámetro en la Etapa 3.1 (la habilitación del OCR se autorizó e implementó después, en la Etapa 3.2, sección 12).
- **Próximo:** consolidar el resto de la Etapa 3 sólo con parámetros reales expresamente autorizados, y la Etapa 4 (E2E, auditoría independiente y versionado final).

## 12. Implementación de la Etapa 3.2: habilitación del OCR por empresa (03/12/2026)

Segundo parámetro funcional real. Habilita o deshabilita por completo el circuito operativo de OCR de una empresa. No autoriza ningún otro parámetro.

### 12.1 Componentes y decisiones

- **Parámetro:** `ocr.habilitado`, «Habilitar OCR», booleano, nivel `SUPERVISOR` (invisible e inmodificable para `ADMIN_EMPRESA`), sección «OCR», valor inicial `true`.
- **Alcance del bloqueo (deshabilitado):** no se ofrece Documentos de Compras ni el circuito (Preparación, Revisión, ingreso de factura, captura móvil, «Importar PDF»); el backend impide su uso, incluidos los accesos directos; no se admiten nuevas ejecuciones de IA del circuito; **sin excepciones para documentos pendientes**; no se elimina ni modifica ningún documento, resultado, estado ni reserva; sin cancelación especial, período de gracia, licencias ni recuperación de pendientes. Siguen disponibles el ingreso manual y la consulta de comprobantes registrados.
- **Barrera del backend:** `middleware/exigirOcrHabilitado.js` lee `ocr.habilitado` con el servicio de parámetros en cada petición (sin caché) y se coloca tras `resolverPrismaEmpresa` y antes de la reserva. Cubre `/api/documentos-compras` (carga, captura móvil, listado, PDF, extracción, revisión, sugerencias de IA, interpretación, pie v2, confirmación y baja), `/api/matching-operativo`, `/api/reservas-documento`, las rutas operativas de `/api/laboratorio-2` (`entrada` con la familia sin pack, `hidratacion-compacta`, `confirmacion-review`) y de `/api/laboratorio-ia` (`contexto`, `presentaciones`) —se reutiliza la lista `OPERATIVAS` ya existente— y `POST /api/comprobantes/registrar` sólo cuando informa `documento_id` (mismo criterio que el controlador: `documento_id == null` es alta manual). Las rutas experimentales de los laboratorios siguen gobernadas únicamente por su bandera y no consultan el parámetro.
- **Respuestas:** `false` → 403 `OCR_DESHABILITADO`; valor imposible de determinar (parámetro ausente, valor almacenado inválido, tabla inexistente o base caída) → 503 `OCR_NO_VERIFICABLE` (**fail-closed**, decisión del propietario). La autenticación y la empresa preceden a la barrera (sin sesión sigue siendo 401). El motivo técnico se registra y no se expone.
- **Frontend:** `ocrHabilitado(parametros)` (sólo el valor exacto `true` habilita; `null`, ausente u otro valor no), `useOcrHabilitado` y `RutaOcr`. Se filtra la entrada «Documentos de Compras» del menú; se envuelven con `RutaOcr` la bandeja, revisión e ingreso (por fuera de `RutaConReserva`, de modo que no se adquiere reserva), Preparación, Revisión de factura, ingreso de factura y la captura móvil (con su inicio); se oculta «Importar PDF». No se modificaron las rutas experimentales del frontend.
- **Bandera global existente:** `SES_CONSULTA_IA_OPERATIVA_HABILITADA` y las demás banderas y listas de empresas no se tocaron; el parámetro es una barrera adicional por empresa.

### 12.2 Operaciones sobre `compras_dev` (03/12/2026, autorizadas expresamente)

- Destino verificado: `127.0.0.1:5432/compras_dev` (`current_database()` = `compras_dev`). La migración `20261202000000_parametros_empresa` ya estaba aplicada y terminada; no había migraciones pendientes ni nuevas.
- Verificación previa (sólo lectura): faltaba únicamente `ocr.habilitado`. Inicialización integral con `--execute --confirm-database compras_dev`: creó `ocr.habilitado` (JSONB `true`). El IVA predeterminado permaneció en `"21"` con la misma fecha de modificación. Reverificación: consistente, sin faltantes, inválidos ni obsoletos.
- No se hizo un respaldo adicional (sin migración; se insertó una fila). `compras_e2e` y las demás bases siguen sin modificar.

### 12.3 Pruebas funcionales reales del propietario (compras_dev)

Siete pruebas satisfactorias: visualización de ambos parámetros desde Supervisor; inhabilitación del OCR; ocultamiento del parámetro OCR para `ADMIN_EMPRESA`; ocultamiento de «Documentos de Compras» y de «Importar PDF» con el formulario de ingreso manual disponible; bloqueo del acceso directo por URL; bloqueo de la captura móvil; rehabilitación y recuperación de la bandeja con el documento anterior (Trafigura) intacto. El parámetro quedó habilitado.

### 12.4 Pruebas automatizadas y verificación en el simulador

- **Backend:** `ocrHabilitado.test.mjs` (13: definición, true/false, fail-closed en seis causas, registro del motivo, y ejecución de la capa real de cada router: barrera previa a toda ruta, rutas operativas frente a experimentales, registrar con y sin `documento_id`) y `ocrHabilitadoPostgresReal.test.mjs` (8, bases descartables `ses_parametros_ocr_a/_b`: ausente → 503, inicialización, cambio rige en la petición siguiente, nivel `EMPRESA` sin acceso, el resto del almacén no cambia, valor inválido o fila eliminada → 503, sin tabla → 503, contexto). Suite completa con PostgreSQL real habilitado (sin las dos pruebas experimentales sin versionar): 2658 pasan, 5 fallan (preexistentes: tres «aislamiento PostgreSQL real», `contingenciaReview`, «ningún nombre de proveedor…») y 24 se omiten.
- **Frontend:** `ocrHabilitado.test.mjs` (8) y tres pruebas HTTP en `laboratorioDeshabilitadoHttp.test.mjs` con routers, guardia de reserva y `errorHandler` reales (403 en las rutas operativas aun con reserva válida, 503 sin parámetro, experimentales sin consulta y sin cambios en lo guardado). Suite completa: 1394 pasan y 1 falla (`Nanni (ejecución guardada)…`, presumiblemente ajeno, no confirmado sobre el commit anterior).
- **Pruebas existentes modificadas** por el comportamiento nuevo: seis aserciones de cantidad de parámetros y valores vigentes (incluida la del script independiente de la Etapa 1, que pasa), tres de texto sobre la cadena de middleware, la del botón «desde documento» y el stub de base del arnés HTTP de laboratorio.
- **Simulador** (`/?ocr=habilitado|deshabilitado|ausente`, `/menu`, `/captura`, `/nuevo-comprobante`, `/admin-parametros`): menú con y sin la entrada; rutas de Preparación y Revisión con el aviso y sin llamadas a `/api/`; captura móvil; «Importar PDF» presente sólo con el OCR habilitado; el parámetro visible para el Supervisor.
- **ESLint:** sin errores nuevos (`AppRouter.jsx` conserva el preexistente `Layout` sin usar).

### 12.5 Limitaciones, hallazgos fuera de alcance y pendientes

- **Orden de despliegue:** una base sin la migración y la inicialización bloquea el OCR con 503 (fail-closed, por decisión): `compras_e2e` y cualquier otra necesitan ambas. La integración de la inicialización al despliegue sigue pendiente.
- **Frontend sin sincronización en tiempo real:** el valor llega al ingresar o recargar; el backend bloquea de inmediato.
- **Laboratorios del frontend:** las rutas experimentales (`labo-2`, `laboratorio-ia`, `imagen-directa`) no tienen aviso propio; con el OCR apagado mostrarían errores 403 del backend.
- `hidratacion-compacta` es operativa con o sin familia (lista `OPERATIVAS` preexistente) y queda gobernada por el parámetro.
- El simulador reproduce el cableado de rutas sin ejecutar el `AppRouter` real; ese cableado se verifica con pruebas estáticas.
- Las tareas en curso de un documento al apagar el OCR no se cancelan ni se recuperan (sin mecanismo especial, por decisión).
- **Auditoría integral de Codex:** favorable respecto de la infraestructura general, con un hallazgo bloqueante y algunas inconsistencias documentales, corregidos en la sección 12.6. *Pendiente al 03/12/2026 (corrección):* la validación final independiente, **completada después (sección 12.7)**.
- **Próximo:** más parámetros sólo con autorización expresa; Etapa 4 (E2E, auditoría independiente y versionado final); proyecto de despliegue y mantenimiento (ver «Infraestructura transversal de SES» en el Roadmap).

### 12.6 Auditoría independiente de Codex y correcciones (03/12/2026)

- **Resultado de la auditoría:** favorable respecto de la infraestructura general de parametrización; identificó un defecto bloqueante y algunas inconsistencias documentales.
- **Hallazgo bloqueante:** con `SES_LABORATORIO_IA_HABILITADO=true`, las rutas operativas de `laboratorioIa.routes.js` y `laboratorio2.routes.js` se podían usar con el OCR deshabilitado agregando una barra final a la URL: Express 5 enruta ambas variantes, pero los patrones que clasifican una ruta como operativa (`OPERATIVAS`) exigían el final exacto, de modo que la barrera OCR no intervenía.
- **Reproducción (antes de corregir):** prueba HTTP con los routers, la guardia de reserva y el `errorHandler` reales, OCR deshabilitado y la bandera del laboratorio habilitada. Eludían la barrera las **cinco rutas** con barra final y, además, con **mayúsculas** (Express 5 no distingue mayúsculas por defecto, también en el prefijo `/api/...`) y con ambas a la vez: 30 variantes de URL respondieron 200, 409 o 500 en lugar de 403 (por ejemplo `GET .../hidratacion-compacta/` → 200 con la hidratación; `PUT .../confirmacion-review/` → 409 de la reserva). La doble barra final (`//`) no la enruta Express (404 propio) y no es un vector.
- **Corrección (localizada):** los cinco patrones de `OPERATIVAS` ahora toleran la barra final y no distinguen mayúsculas (`\/?$/i`). No se modificó la barrera, la infraestructura ni las rutas experimentales. **Efecto colateral deliberado:** como `exigirLaboratorioSalvoOperativas` comparte la lista, con la bandera del laboratorio apagada esas variantes de URL pasan a tratarse como la ruta canónica (operativa) en lugar de responder 404, y quedan sujetas a la autenticación, la empresa, la reserva y la barrera OCR.
- **Pruebas de regresión:** tres pruebas HTTP en `laboratorioDeshabilitadoHttp.test.mjs` (OCR deshabilitado: ninguna variante enrutada elude la barrera ni confirma la ejecución; OCR habilitado: las variantes responden igual que la canónica; rutas experimentales: ninguna variante se bloquea por el parámetro) y una unitaria en `ocrHabilitado.test.mjs`.
- **Correcciones documentales:** cabecera y secciones 3.x/8/9/10/11 de este documento (afirmaciones de «sólo la Etapa 1», «OCR sin autorización» y «un único parámetro») y comentario inicial de `catalogoParametros.js`.
- *Pendiente al momento de la corrección:* validación final independiente de Codex; **completada (sección 12.7)**.

### 12.7 Reauditoría independiente y cierre del módulo de parametrización (03/12/2026)

- **Reauditoría de Codex sobre las correcciones: satisfactoria.** El hallazgo bloqueante quedó resuelto; no se encontraron regresiones funcionales ni modificaciones fuera del alcance autorizado; las **86 pruebas focalizadas** resultaron satisfactorias.
- **Documentación:** Codex identificó afirmaciones temporalmente desactualizadas en este documento (entre ellas las de la sección 6, el orden de continuidad de la sección 7 y las filas de la sección 8). Se revisó el documento completo: se distinguieron los **antecedentes históricos** (preservados y marcados como tales: estados al 02/12/2026 de las secciones 2, 6 y 7 y los registros por etapa de las secciones 9 a 12) del **estado vigente** (sección 8 y este cierre).
- **Cierre definitivo:** auditoría integral completada, hallazgo bloqueante corregido, reauditoría satisfactoria. **El módulo de parametrización por empresa queda cerrado** con **dos parámetros operativos**: `comprobantes.iva_alicuota_predeterminada` (Etapa 3.1) y `ocr.habilitado` (Etapa 3.2). Cualquier parámetro nuevo requiere autorización expresa.
- **Pendientes que no pertenecen al módulo:** integración de la inicialización al procedimiento de despliegue; migración e inicialización de `compras_e2e` y de las demás bases antes de usar esta versión; fallos de prueba preexistentes (cinco en el backend y `Nanni (ejecución guardada)…` en el frontend); hallazgos fuera de alcance de las secciones 11.5 y 12.5.
- **Próxima etapa:** diseño del despliegue, el mantenimiento y la actualización segura de versiones (sección 4 y «Infraestructura transversal de SES» del Roadmap). Sin autorización de implementar.
