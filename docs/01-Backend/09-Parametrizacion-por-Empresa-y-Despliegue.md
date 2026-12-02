# 09 - Parametrización por empresa y futuro despliegue (diseño)

Documento de diseño. Registra las decisiones acordadas entre el propietario y ChatGPT, el relevamiento de la infraestructura existente y las propuestas todavía abiertas. **Nada de lo descripto como parametrización o como procedimiento de despliegue está implementado**: no existen tablas, migraciones, endpoints, pantallas ni parámetros. Redactado el 02/12/2026; el relevamiento corresponde al estado posterior a los commits `f928cda` y `b62a727`.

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

### 2.1 Decisiones acordadas

**ACORDADO**

1. **Independencia.** La parametrización es independiente de la de SES Ventas y del archivo histórico de WinDev, y también de los permisos y las preferencias de usuario.
2. **Administración.** La administra principalmente el instalador de SES.
3. **Finalidad.** Habilitar o inhabilitar funcionalidades, definir comportamientos operativos, controles y valores predeterminados.
4. **Concepto de parámetro.** Un parámetro representa un concepto funcional y contiene **un único valor**.
5. **Catálogo de definiciones.** Vive en el código del backend Node y se versiona junto con el software.
6. **Persistencia de valores.** En la base PostgreSQL de cada empresa.
7. **Inicialización.** Integral y automática de los parámetros faltantes, con persistencia efectiva de los valores inicializados.
8. **Nunca se sobrescriben valores existentes** durante una actualización.
9. **Separación entre inicialización y consulta.** La función de consulta no recibe valores predeterminados ni realiza altas implícitas.
10. **Sin migración por parámetro.** Incorporar parámetros nuevos no debe requerir una migración de esquema por cada uno.

### 2.2 Propuestas pendientes de aprobación definitiva

**PROPUESTA**

- Tabla genérica de parámetros con valor JSONB.
- Catálogo con tipos, agrupaciones, descripciones y validaciones.
- Pantalla de administración organizada por secciones.
- Acceso del `ADMIN_SES` a la parametrización de la **empresa seleccionada**, limitado a ese propósito.
- Ejecutar la inicialización integral durante la publicación de nuevas versiones y durante el alta técnica de empresas.

### 2.3 Puntos abiertos

**ABIERTO**

- **El momento de la inicialización no está resuelto definitivamente.** La propuesta de ejecutarla al publicar y al dar de alta una empresa no es una decisión.
- Quién edita en la práctica: sólo `ADMIN_SES` desde la aplicación, o también un proceso de instalación externo.
- Si los parámetros se leen en cada petición, se cachean o se cargan al abrir la sesión.
- Qué ocurre con un parámetro cuya definición desaparece del código pero sigue en la base.
- Si la bandera global de entorno se mantiene como tope por encima del parámetro de empresa (por ejemplo, producción con una función apagada aunque una empresa la pida).
- Si las dos listas de empresas hoy en `.env` (`SES_PIE_V2_EMPRESAS_HABILITADAS`, `SES_IA_CONTEXTUAL_EMPRESAS_HABILITADAS`) son el primer caso a migrar.
- Cómo se entrega el valor al frontend (hoy el ocultamiento del Laboratorio IA depende de una variable de compilación, `VITE_LABORATORIO_IA_HABILITADO`).
- Qué valor se usa si falla la lectura de un parámetro en una ruta crítica (las banderas actuales fallan cerrado).

### 2.4 Ejemplos funcionales (no autorizados)

**NO AUTORIZADO**

- **OCR.** Intención comercial del propietario: permitir inicialmente el uso de OCR y poder inhabilitarlo después si el cliente decide no contratar esa tecnología.
- **Alícuota de IVA predeterminada** del ingreso simplificado (hoy fija en 21 %).

Son ejemplos de necesidades funcionales. **No constituyen autorización para implementar esos parámetros**; tampoco se define aquí ningún parámetro particular. La habilitación por empresa (y eventualmente por rol) de la consulta a la IA del circuito operativo se evaluará al diseñar esta parametrización.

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

## 5. Orden de continuidad

1. Consolidar esta documentación (**hecho** el 02/12/2026, sin commit).
2. Completar el diseño de parametrización (cerrar los puntos abiertos de la sección 2.3).
3. Implementar la parametrización **únicamente** tras la aprobación expresa del propietario.
4. Diseñar después el procedimiento de despliegue y mantenimiento seguro (sección 4).
5. Integrar la inicialización integral al procedimiento definitivo que se acuerde.

## 6. Estado de implementación

| Elemento | Estado |
| --- | --- |
| Catálogo de definiciones de parámetros | No implementado |
| Tabla de valores (JSONB) y migración | No implementada |
| Inicialización integral | No implementada |
| Función de consulta | No implementada |
| Pantalla de administración | No implementada |
| Acceso de `ADMIN_SES` a la empresa seleccionada | No implementado |
| Parámetros concretos (OCR, alícuota de IVA) | No implementados ni autorizados |
| Procedimiento de despliegue y mantenimiento | No diseñado ni implementado |
| Banderas de entorno y listas de empresas del apartado 3.1 | Implementadas (sin cambios) |
