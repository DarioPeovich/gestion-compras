# 10 - Despliegue, mantenimiento y actualización segura de versiones (diseño conceptual)

Documento rector del diseño conceptual **consensuado entre el propietario del proyecto y ChatGPT** y registrado el 04/12/2026, a continuación del cierre del módulo de parametrización por empresa ([documento 09](09-Parametrizacion-por-Empresa-y-Despliegue.md), sección 12.7; último commit informado `94b67d2`). Pertenece al bloque «Infraestructura transversal de SES» del [Roadmap](../00-Proyecto/Roadmap.md).

**Esta etapa es exclusivamente documental.** No se implementó ni se autoriza implementar nada: ni código, ni esquemas Prisma, ni migraciones, ni scripts de despliegue, ni configuración de infraestructura. Cada decisión de este documento es un criterio de diseño; su implementación requerirá, además de las verificaciones técnicas de la sección 15, planificación y aprobación expresas del propietario.

**Actualización del 09/12/2026.** El propietario aprobó la secuencia de seis etapas de la sección 18 y autorizó la etapa 1A (preparación del paquete de producción) y, luego, la validación de la etapa 1B en Ubuntu; ambas ya se ejecutaron. **La etapa 2 se autorizó el 10/12/2026 (sección 18.8)**; cada etapa requiere su propia autorización (estado actual de cada una: tabla de la sección 18).

**Actualización del 10/12/2026.** La etapa 1A está finalizada. La instalación y la validación funcional de la etapa 1B en Ubuntu Server 24.04 fueron satisfactorias (pruebas manuales); **la validación HTTPS permanece parcial** y se conservan las pruebas pendientes (OCR con IA, registración definitiva, ejecución como servicio, respaldo), sección 18.3 a 18.7. No se modificó código de SES. **La etapa 2 quedó finalizada dentro del alcance validado con el paquete `b6ce444` en Ubuntu Server 24.04.5 y PostgreSQL 17.12.** La etapa 3 se desarrolló después con Docker Compose: pasos 1 a 3 validados en VirtualBox, con pendientes; el traslado a Hostinger sigue pendiente (documento 10, secciones 18.9 a 18.11).

**Actualización del 14/12/2026.** Despliegue con Docker Compose validado en VirtualBox en sus pasos 1 a 3 (secciones 18.9 a 18.11), con pendientes. El acceso HTTPS con autenticación completa quedó validado con túnel permanente (18.11). El traslado a Hostinger está pendiente.

**Actualización del 15/12/2026.** La **etapa 5 de despliegue** (instancias ESTABLE y PILOTO) está **en diseño arquitectónico**; sólo se autorizaron, y ya se aprobaron, sus dos primeros objetivos (20.6 y 20.7). Lo consensuado, lo pendiente y lo reemplazado están en la sección 20.

**Actualización del 17/12/2026.** La **etapa 5 de despliegue quedó cerrada definitivamente** con la validación integral (20.11).

Cada afirmación está clasificada con una de estas etiquetas:

| Etiqueta | Significado |
| --- | --- |
| **ACORDADO** | Decisión de diseño consensuada entre el propietario y ChatGPT. Vigente como criterio; no autoriza a implementar. |
| **PROPUESTA TÉCNICA** | Solución sugerida, pendiente de confirmación técnica. No es un requisito. |
| **PENDIENTE DE VERIFICACIÓN** | Cuestión cuya respuesta depende de comprobar el repositorio, la infraestructura o una herramienta. No se resolvió aquí. |
| **FUERA DE ALCANCE / NO AUTORIZADO** | Expresamente descartado o no autorizado. Requiere justificación y aprobación expresa para incorporarse. |
| **EXISTENTE** | Infraestructura ya implementada en el repositorio, citada del código o de la documentación vigente. |
| **IDEA FUTURA** | Idea útil fuera del alcance actual, sin evaluar. No autoriza diseñarla ni implementarla. |
| **REEMPLAZADO** | Decisión o propuesta que dejó de estar vigente; se conserva por trazabilidad e indica qué la reemplaza. |

## 1. Principios rectores

**ACORDADO**

1. **Simplicidad** por encima de la sofisticación tecnológica.
2. **Aprovechar la infraestructura existente** (autenticación, sesiones y contexto de empresa de `ses_global`, Prisma, inicialización de parámetros, middleware de Express, reservas).
3. **No desarrollar mecanismos propios** cuando una herramienta estándar resuelva adecuadamente la necesidad.
4. **Proteger la integridad de los datos** y la **continuidad operativa** de los clientes.
5. **El propietario de SES conserva el control** de las decisiones de publicación y actualización.
6. **Infraestructura transversal**, reutilizable para Compras y la futura evolución de SES Ventas.
7. **No ampliar el alcance** sin aprobación expresa.

## 2. Infraestructura de producción

**ACORDADO**

- **Servidor centralizado contratado**, sin infraestructura física propia.
- **Acceso de los operadores mediante navegador.**
- **PostgreSQL** con una **base independiente por empresa** y una **base central `ses_global`** (coincide con la arquitectura existente).
- La **API WebDev se ejecuta en el servidor Windows de cada comercio**, donde reside HFSQL.
- **Conectividad** entre el backend central y las API WebDev mediante **Cloudflare Tunnel**, decisión arquitectónica **ratificada expresamente por el propietario** (04/12/2026).
- El propietario **desarrolla sobre Windows y no tiene experiencia administrando Linux**: los procedimientos habituales deben ser **sencillos, documentados** y, cuando corresponda, **asistidos desde Administración Central** (sección 6).

**PROPUESTA TÉCNICA** (pendiente de confirmación)

- Alojamiento mediante **VPS**.
- **Ubuntu Server LTS** como sistema operativo preferido.
- **PostgreSQL inicialmente en el mismo VPS.**
- Eventual uso de **WSL** para pruebas locales de despliegue.

**PENDIENTE DE VERIFICACIÓN**

- No se seleccionó **proveedor** ni **dimensionamiento** definitivo.
- La **autenticación y la configuración productiva de Cloudflare Tunnel** (ver también la sección 12).

**EXISTENTE** (contexto): cada empresa tiene su URL de API WebDev en `ses_global` (`SesEmpresa.windevApiUrl`) y el backend la resuelve desde la sesión autenticada (`resolverContextoEmpresa`); no hay fallback a localhost ([documento 05](05-Integracion-Node-WinDev.md)). El repositorio no documenta hoy ningún túnel (ver sección 16).

## 3. Dos instancias de SES (A y B)

**ACORDADO**

- Como máximo **dos instancias operativas** de SES, conceptualmente **A y B**.
- Sus **roles son intercambiables**: **ESTABLE** (versión oficial) y **PILOTO** (nueva versión en validación o distribución).
- El propietario **elige libremente la empresa piloto** para cada versión.
- Validada la versión, **las demás empresas se actualizan progresivamente**, incorporándose a la instancia PILOTO.
- Cuando todas las empresas fueron actualizadas, **PILOTO pasa a ser ESTABLE** y la instancia anterior queda disponible para una publicación futura.
- **No se reinstala** la aplicación sólo para cambiar el rol de una instancia.
- La empresa piloto **limita el impacto** de errores funcionales antes de distribuir la versión al resto.
- **No se mantienen versiones particulares permanentes por cliente.**
- **SES conserva una única versión oficial ESTABLE.** La coexistencia temporal de una segunda versión PILOTO está destinada exclusivamente a la validación y a la distribución progresiva; no implica mantener versiones particulares permanentes por empresa.

### Requisitos obligatorios de ejecución y compilación (ESTABLE y PILOTO)

**ACORDADO** (fijado por el propietario al cerrar la Etapa 6 del [documento 11](11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), 07/12/2026). **PILOTO es un entorno productivo y no debe confundirse con DEV.**

- Los **backends** de ESTABLE y PILOTO deben ejecutarse obligatoriamente con `NODE_ENV=production`.
- Los **frontends** de ESTABLE y PILOTO deben compilarse en **modo producción**, garantizando que `import.meta.env.DEV` sea `false`.
- El **mecanismo de despliegue** deberá garantizar estas condiciones.
- El paquete desplegado deberá **incluir las dependencias operativas ubicadas hoy en `backend/scripts/experimentos`**: el código de `backend/src` importa módulos de esa carpeta, directa o indirectamente (18 archivos al 07/12/2026, todos versionados), y sin ellos el backend no arranca. La carpeta está en `.gitignore`: un módulo nuevo que se importe debe versionarse expresamente. No excluirla del paquete ni de la imagen. Registrado el 07/12/2026; los archivos no se movieron ni se refactorizaron. **Actualización del 09/12/2026 (etapa 1A, sección 18):** el empaquetador deriva de las importaciones los archivos de esa carpeta que el backend necesita (18 en el paquete, 22 antes de separar los datos de casos) y excluye el resto; los datos de facturas reales de los experimentos no viajan en el paquete.
- La versión que guarde el UUID del operador exige **migrar cada base empresarial antes de arrancar su backend** y **actualizar el backend antes que el frontend o junto con él** ([documento 12](12-Identidad-y-Vinculacion-de-Usuarios.md), 9.2). Registrado el 07/12/2026.

De ellas depende el bloqueo de Laboratorio IA, Laboratorio 2 y Review V2 en producción (documento 11, secciones 11 y 25). Aquí sólo se registran los requisitos: **no se diseñan ni implementan** todavía mecanismos adicionales de despliegue.

## 4. Acceso único y asignación por empresa

**ACORDADO**

- Todos los operadores usan **una única dirección de acceso**; no eligen versiones ni cambian de enlace.
- Se aprovecha la **identificación centralizada de operadores y empresas** de `ses_global`.
- Solución conceptual: **asignar una instancia a cada empresa** y **dirigir automáticamente** al operador hacia la que le corresponde.
- Se debe garantizar:
  - correspondencia entre el frontend y el backend **de la misma versión**;
  - **validación de la instancia autorizada desde el backend**;
  - imposibilidad de operar desde una instancia anterior mediante **sesiones, pestañas o direcciones antiguas**;
  - **una única instancia operativa autorizada por empresa**.
- **No** diseñar un sistema sofisticado de enrutamiento dinámico si la autenticación y la asignación existentes permiten una solución sencilla.

**PROPUESTA TÉCNICA**

- Un **identificador de instancia A/B** por empresa, para no duplicar direcciones completas cuando no sea necesario. **REEMPLAZADO (15/12/2026):** dejó de ser propuesta; es decisión consensuada (`instancia_id`, sección 20.1).

**PENDIENTE DE VERIFICACIÓN**

- La implementación concreta (dónde se guarda la asignación, cómo se redirige al operador y cómo se invalidan sesiones y pestañas de la instancia anterior).

**EXISTENTE** (contexto): `ses_global` contiene `SesEmpresa`, `SesUsuario` y `SesSesion` (con `empresaId`, vencimiento y revocación); no existe hoy ninguna columna de instancia ni de versión por empresa.

**Acceso desde Gestión Ventas** (**implementado y verificado en desarrollo** el 08/12/2026 por el propietario; referencia: [documento 12](12-Identidad-y-Vinculacion-de-Usuarios.md), sección 10 y 12.16): abre en el navegador predeterminado la dirección del parámetro `SESCompras_URL`, sin autenticación automática ni envío de contraseñas o tokens; la asignación ESTABLE/PILOTO la sigue resolviendo SES. Se probó con `http://localhost:4174`; **pendiente para el despliegue:** configurar en cada instalación esta única dirección oficial.

**REGISTRADO PARA EL DISEÑO DE LA ETAPA 5** (propietario, 12/12/2026; **sin diseño ni autorización de implementar**). Concepto de **SES Central**: un **módulo superior, independiente de ESTABLE y PILOTO**, responsable del **acceso único**, la **autenticación**, la **administración central** y el **direccionamiento por empresa**. Su relación con lo acordado en esta sección y en la sección 5 (Administración Central, etapa 6) y con la autenticación que hoy vive dentro de la aplicación operativa se definirá al diseñarlo.

## 5. Administración Central SES

**ACORDADO** (se desarrollará **posteriormente**; no está autorizada su implementación)

- Una **pequeña aplicación administrativa independiente** de las dos instancias operativas.
- Debe seguir **disponible aunque una instancia esté detenida, actualizándose o con errores.** Su independencia es **operativa**, sin implicar necesariamente microservicios.
- **Acceso restringido** a responsables autorizados de SES.
- **No** debe convertirse en un panel genérico de administración de servidores.

Responsabilidades conceptuales (**ACORDADO**): consultar empresas y versiones asignadas; seleccionar la empresa piloto; solicitar y cancelar mantenimiento; consultar sesiones y respuestas de operadores; autorizar desconexiones controladas; consultar operaciones backend pendientes; autorizar actualizaciones individuales; consultar resultados y errores; aprobar o suspender la distribución de versiones; promover PILOTO a ESTABLE.

**EXISTENTE** (contexto): el rol `ADMIN_SES` y su pantalla de administración viven hoy **dentro** de la aplicación operativa (`AdminPage`), por lo que no cumplen la independencia pedida (ver sección 16).

**REGISTRADO PARA EL DISEÑO DE SES CENTRAL** (propietario, 13/12/2026; **sin diseño ni autorización de implementar**). SES Central necesitará una **interfaz gráfica de administración de infraestructura, versiones, mantenimiento, respaldos y restauraciones**, reutilizando los mecanismos ya implementados, para administrar SES **sin depender de comandos manuales de Linux** en las operaciones habituales. Antecedente a considerar al diseñarlo: una aplicación web con capacidad de manejar Docker tiene en la práctica control total del servidor. No modifica lo acordado en esta sección sobre no convertirse en un panel genérico de administración de servidores; el alcance se precisará al diseñarlo.

## 6. Publicación de versiones

> **Actualización del 15/12/2026 (sección 20):** el mecanismo de construcción y publicación consensuado es GitHub Actions y GitHub Container Registry; reemplaza el traslado con `docker save` y `docker load` como circuito habitual.

**ACORDADO**

- Dos acciones **independientes**:
  - **Publicar una versión:** dejar disponible el nuevo software en el servidor.
  - **Actualizar una empresa:** preparar su base de datos y asignarla a la nueva versión.
- Flujo habitual: desarrollo con Claude Code → auditoría independiente con Codex → aprobación del propietario → commit → **etiqueta Git** que identifica explícitamente la versión → push del código y la etiqueta → **publicación manualmente autorizada.**
- **Un push no debe provocar cambios automáticos en producción.**
- La **publicación inicial** de una versión **no modifica bases de datos productivas ni afecta a la instancia estable.**
- **La versión validada en PILOTO es exactamente la que se distribuye después.**
- Es favorable poder **publicar desde Administración Central**, con **consulta bajo demanda** de las versiones disponibles; **no** se requieren consultas permanentes ni notificaciones automáticas.
- El acceso del servidor al repositorio usa **permisos mínimos y mecanismos seguros.**

**PENDIENTE DE VERIFICACIÓN**

- El mecanismo concreto de publicación: **scripts propios, Coolify, GitHub Actions u otra herramienta existente y sencilla.** Se prefiere la herramienta estándar más simple (principio 3). **Decidido el 11/12/2026: imágenes Docker y Docker Compose, construidas a partir del paquete y trasladadas con `docker save` y `docker load` (sección 18.9).**

## 7. Mantenimiento individual por empresa

**ACORDADO (14/12/2026; reemplaza el circuito del 04/12/2026).** El mecanismo habitual es el **mantenimiento individual**, para no coordinar a todos los clientes a la vez. Las demás empresas **siguen trabajando con normalidad.** Criterio rector: comercios con horarios definidos y pocos operadores; priorizar **simplicidad, integridad de los datos y facilidad de mantenimiento**, sin infraestructura de alta disponibilidad. El mecanismo es **transversal** (Compras y futuros módulos), sin adaptaciones por módulo.

1. **Anuncio.** El **Supervisor** elige la empresa y un plazo de aviso de **5 o 10 minutos**. Los operadores reciben un mensaje general: finalizar y guardar antes del vencimiento.

   **ACORDADO (20/12/2026; implementación futura):** el propietario aprobó agilizar las pruebas y ofrecer un aviso más breve para empresas pequeñas, admitiendo **1, 5 o 10 minutos**, con 5 como opción predeterminada en todos los entornos. La validación de los minutos pertenece a `mantenimientoEmpresaService.js` en las instancias comerciales, que en las versiones actualmente desplegadas admiten sólo 5 y 10. El cambio se incorporará en una próxima versión comercial, coordinando su disponibilidad con las pantallas de mantenimiento, actualización y restauración de SES Central y la compatibilidad de A/B durante la distribución. No forma parte de la validación actual de 6D.2.
2. **Período de aviso.** Se **bloquean los nuevos ingresos** y se **deshabilitan las opciones del menú**; los operadores pueden finalizar y guardar lo que tienen abierto; el backend sigue operativo. Se **confía** en que respeten la instrucción: no se controla qué pantalla usan ni qué hacen.
3. **Bloqueo efectivo.** Al vencer el plazo el backend **no admite nuevas peticiones operativas** de la empresa; las admitidas terminan normalmente. Las sesiones abiertas sin actividad **no impiden** actualizar y no se exige que los operadores cierren sesión.
4. **Condición indispensable.** No se actualiza mientras Node esté procesando peticiones operativas de la empresa (sección 8).
5. **Actualización y rehabilitación.** Se reutilizan los mecanismos existentes de respaldo, migraciones y actualización. Al finalizar, los operadores **recargan la aplicación y vuelven a iniciar sesión**, para no seguir con un frontend anterior.

**Evolución prevista (no forma parte de la etapa 4):** actualización manual y supervisada de la PILOTO, validación, autorización expresa del Supervisor para distribuir y actualización general programada, preferentemente de madrugada.

**FUERA DE ALCANCE / NO AUTORIZADO:** monitoreo permanente de la actividad de los operadores; mecanismos por módulo; clasificación por criticidad; WebSocket, mensajería, monitoreo o coordinación distribuida sin necesidad demostrada; programación y distribución automáticas.

**EXISTENTE** (contexto): las reservas de trabajo por factura (`compras_reservas_documento`, 30 minutos de inactividad, token e instancia de pestaña) coordinan operadores; no son un aviso ni un bloqueo por empresa.

## 8. Control sencillo de operaciones en ejecución

**ACORDADO**

- **No clasificar operaciones por criticidad.**
- No confundir **sesión autenticada**, **petición HTTP** y **finalización efectiva de la operación backend**; una desconexión del navegador **no implica** que el procesamiento haya terminado.
- La actualización **no comienza** hasta que terminen efectivamente las peticiones admitidas. **No se cancelan operaciones** para permitirla.
- Si una petición demora, el Supervisor puede identificar **usuario, petición y tiempo de ejecución** para contactar al operador o investigar.
- El bloqueo y el control de peticiones deben garantizar que **no pueda comenzar una operación** entre la comprobación de disponibilidad y el inicio del mantenimiento.

La propuesta técnica, pendiente de aprobación, está en la sección 19.

## 9. Migraciones PostgreSQL e inicialización de parámetros

**ACORDADO**

- **Reutilizar Prisma** y el **mecanismo existente de inicialización de parámetros por empresa** (`scripts/inicializarParametros.mjs`, documento 09). **No** desarrollar un gestor propio de migraciones.
- Procedimiento conceptual para actualizar una empresa:
  1. Verificar que la empresa está en **mantenimiento seguro.**
  2. Generar un **respaldo** de su base PostgreSQL.
  3. Ejecutar las **migraciones pendientes** de la versión destino.
  4. **Inicializar los parámetros nuevos sin modificar los valores existentes.**
  5. **Verificar** el resultado y la compatibilidad.
  6. **Cambiar la instancia asignada.**
  7. **Habilitar** nuevamente el acceso.
- **Si algún paso falla**, la empresa **permanece bloqueada** hasta resolver el incidente o recuperar de forma segura su estado anterior.
- Las migraciones de **`ses_global`** requieren **tratamiento diferenciado** por ser una base compartida: mientras coexistan dos versiones, **deben ser compatibles con ambas.** Si excepcionalmente se requiere un cambio **incompatible**, se usa **mantenimiento global programado.**

**FUERA DE ALCANCE / NO AUTORIZADO** (inicialmente): un mecanismo sofisticado que automatice la excepción de `ses_global`.

**EXISTENTE** (contexto): las migraciones se aplican hoy **manualmente base por base** con `prisma migrate deploy`; la inicialización de parámetros es un script independiente, idempotente y con modo de sólo verificación; un respaldo manual con `pg_dump` ya se realizó y verificó con `pg_restore --list` (sin probar una restauración).

**PENDIENTE DE VERIFICACIÓN**: compatibilidad de las migraciones de `ses_global` entre dos versiones; reutilización concreta de la inicialización; respaldo y restauración efectivos.

## 10. Recuperación ante fallos

**ACORDADO.** Filosofía: **prevenir** mediante validación piloto, **contener** mediante distribución progresiva y **corregir hacia adelante.**

**Fallo técnico antes de habilitar la nueva versión** (fallo de inicio, migración fallida, verificación insatisfactoria):

- mantener **bloqueada** la empresa e **informar el error**;
- **decisión manual** entre corregir el problema o recuperar el estado anterior;
- **restaurar el respaldo únicamente cuando sea seguro**;
- **verificar la recuperación** antes de habilitar el acceso.

**Error funcional después de comenzar a operar:**

- **suspender la distribución** de la versión;
- **bloquear las empresas afectadas** si corresponde;
- identificar y corregir el problema; **evaluar posibles datos incorrectamente registrados**;
- publicar y verificar la corrección; **preservar las operaciones comerciales realizadas.**

Reglas:

- **No restaurar automáticamente** una base que recibió nuevas operaciones comerciales.
- **No asumir** que volver al código anterior corrige los efectos de un error funcional.
- Debe ser posible **corregir la instancia PILOTO aunque tenga empresas asignadas**, realizando antes el **mantenimiento seguro de todas las empresas que puedan resultar afectadas.**
- **No incorporar una tercera instancia** para resolver esa situación.
- Si un error aparece durante la distribución progresiva, **suspender nuevas incorporaciones** hasta resolverlo.

## 11. Compatibilidad SES–WebDev

**ACORDADO**

- La **API WebDev permanece instalada individualmente en cada comercio.**
- Una nueva versión de SES **puede requerir una versión compatible** de esa API; **antes de actualizar una empresa** debe existir una **verificación de compatibilidad suficiente.**
- **No** diseñar todavía un mecanismo automático de distribución de versiones WebDev.

**PROPUESTA TÉCNICA**: evaluar una **consulta sencilla de versión de API** como verificación inicial.

**EXISTENTE** (contexto): el documento 05 ya establece que la compatibilidad futura entre versiones de Node y WinDev debe mantenerse mediante contratos versionados o capacidades declaradas por cada instalación; `GET /api/status/windev` verifica hoy la disponibilidad de la instalación de la empresa, no su versión.

## 12. Cloudflare Tunnel

**ACORDADO**: es el medio de conectividad entre el backend central y las API WebDev (sección 2).

**PENDIENTE DE VERIFICACIÓN**: autenticación y configuración productiva del túnel. La decisión fue **ratificada expresamente por el propietario**; no se requiere buscar antecedentes documentales (sección 16).

## 13. Alcance expresamente descartado

**FUERA DE ALCANCE / NO AUTORIZADO.** No se incorporan inicialmente:

- motor propio de migraciones;
- clasificación de operaciones críticas;
- monitoreo detallado de operadores;
- auditoría de navegación o productividad;
- WebSockets como requisito inicial;
- motor automático de rollback;
- reparación automática de datos comerciales;
- restauración automática de bases con nuevas operaciones;
- despliegues automáticos ante cada push;
- tercera instancia operativa;
- versiones particulares permanentes por cliente;
- Kubernetes u orquestadores complejos;
- panel genérico de administración del VPS.

**Cualquier necesidad adicional debe justificarse y recibir aprobación expresa.**

## 14. Tareas diferenciadas (no incorporadas a este alcance)

**ACORDADO.** Siguen siendo tareas **separadas** del Roadmap, sin incorporarse automáticamente a la implementación de este diseño: **respaldos automáticos**, **recuperación ante fallos de infraestructura** y **provisioning de nuevas empresas** (ver «Infraestructura transversal de SES»). Este diseño sólo define cómo se usa un respaldo **dentro** de la actualización de una empresa (sección 9) y la recuperación **ante un fallo de actualización** (sección 10).

## 15. Verificaciones técnicas posteriores

**PENDIENTE DE VERIFICACIÓN.** Se registran sin ejecutarlas en esta etapa. **No constituyen autorización de implementación.** La verificación técnica inicial del repositorio detectó que parte del circuito operativo depende de archivos JSON de los laboratorios; su consolidación en PostgreSQL ([documento 11](11-Consolidacion-Persistencia-Operativa-PostgreSQL.md)) es **previa a la implementación de este diseño**.

1. **Compatibilidad del repositorio con Linux** (rutas, scripts, dependencias, línea de comandos de desarrollo). *Se verificará en la etapa 1B (sección 18); la 1A sólo se validó en Windows.*
2. **Reutilización de autenticación, sesiones y resolución del contexto de empresa** para la asignación de instancia.
3. **Enrutamiento y correspondencia frontend/backend** de una misma versión.
4. **Procesos desacoplados de las peticiones HTTP** (tareas asíncronas, segundo plano, reintentos, integración WebDev).
5. **Seguridad del bloqueo y de la finalización de operaciones** (condiciones de carrera, persistencia y reinicios).
6. **Mecanismo concreto de publicación** (scripts propios, Coolify, GitHub Actions u otro) y acceso mínimo al repositorio.
7. **Compatibilidad de migraciones de `ses_global`** con dos versiones coexistentes.
8. **Backup y restauración efectiva** (incluida una prueba de restauración).
9. **Reutilización de la inicialización de parámetros** dentro de la actualización.
10. **Compatibilidad SES–WebDev** (consulta de versión de API).
11. **Seguridad de Administración Central** (acceso, independencia operativa).
12. Cloudflare Tunnel: autenticación y configuración productiva.

## 16. Contradicciones y dudas frente a la documentación anterior

Se informan sin resolverlas unilateralmente.

1. **Cloudflare Tunnel: decisión ratificada.** El propietario **ratificó expresamente** esta decisión arquitectónica el 04/12/2026. No se continúa buscando antecedentes documentales; este documento **no afirma** que exista documentación histórica del túnel (no se encontró en la documentación vigente ni en `99-Historico`). Queda pendiente sólo su autenticación y configuración productiva (sección 15).
2. **«Versión común» frente a dos instancias.** El documento 09 y el Roadmap registraron como acordado un servidor único con *una versión común del software*. SES **conserva una única versión oficial ESTABLE**; la coexistencia temporal de una segunda versión PILOTO sirve a la validación y a la distribución progresiva y **no implica versiones particulares permanentes por empresa** (sección 3). El servidor sigue siendo uno solo (centralizado).
3. **Ideas del documento 09, sección 4.** Allí se propuso distinguir «usuarios conectados, operadores trabajando y procesos críticos» y verificar «operaciones críticas». Este diseño **descarta la clasificación por criticidad** (sección 8) y adopta, como **acordado**, bloquear las nuevas operaciones y esperar la finalización efectiva de todas las previamente admitidas; el conteo de peticiones mediante middleware de Express es **PROPUESTA TÉCNICA** y su mecanismo concreto se verificará contra el repositorio. Prevalece este documento; las demás ideas de la sección 4 (ventana de mantenimiento, bloqueo de nuevas operaciones, señal periódica —el Heartbeat sencillo es **PROPUESTA TÉCNICA**—, respaldos, migraciones e inicialización antes de habilitar) se retoman aquí. La clasificación por criticidad queda como **antecedente superado**. **Actualización (14/12/2026):** la propuesta técnica vigente, pendiente de aprobación, usa consulta periódica en lugar de Heartbeat (sección 19).
4. **Administración Central frente a `ADMIN_SES`.** La administración existente (`ADMIN_SES`, `AdminPage`) forma parte de la aplicación operativa; Administración Central debe ser independiente de las instancias. **La relación queda deliberadamente abierta**: no se definió si la reemplaza, la complementa o la reutiliza, y no se resuelve ni se diseña en esta etapa.
5. **«Próximo objetivo» y «Siguiente paso recomendado»: actualizados.** El encabezado del Roadmap y la sección 7 de Continuidad describían como próximo paso el commit de la consolidación del circuito operativo (anterior a la parametrización); se actualizaron el 04/12/2026 para reflejar el cierre de la parametrización y la etapa actual de diseño del despliegue.

## 17. Estado

| Elemento | Estado |
| --- | --- |
| Diseño conceptual (este documento) | **Consensuado**, 04/12/2026 |
| Verificaciones técnicas (sección 15) | **Revisión del repositorio realizada** antes de aprobar la secuencia. En 1B se verificaron la instalación y el funcionamiento del paquete en Ubuntu, con validación HTTPS parcial. Las pruebas de OCR con IA, registración definitiva, ejecución como servicio y respaldo con restauración siguen pendientes (sección 18.3 a 18.7). Las verificaciones de las etapas 2 a 6 corresponden a sus respectivas etapas. |
| Planificación e implementación | Secuencia de seis etapas aprobada (sección 18); **las etapas 1A y 1B (validación en Ubuntu) están ejecutadas**; la etapa 2 está finalizada dentro del alcance validado (sección 18.8); la 3, validada en VirtualBox con el traslado a Hostinger pendiente; la 4, finalizada (sección 19); la 5, **cerrada** (17/12/2026; sección 20); la 6, **cerrada funcionalmente en VirtualBox** (22/12/2026; sección 21.10), sin puesta en producción |
| Etapa 1A: paquete de producción | **Terminada (09/12/2026)** |
| Etapa 1B: validación en Linux | **Ejecutada (10/12/2026): instalación y validación funcional satisfactorias en Ubuntu; HTTPS parcial; OCR con IA, registración definitiva, servicio y respaldo sin probar** (sección 18.3 a 18.7). **Etapa 2 finalizada dentro del alcance validado.** La etapa 3 se desarrolló después con Docker Compose: pasos 1 a 3 validados en VirtualBox, con pendientes; el traslado a Hostinger sigue pendiente (documento 10, secciones 18.9 a 18.11). |
| Módulo de parametrización por empresa | **Cerrado** (documento 09) |
| Consolidación de la persistencia operativa en PostgreSQL | Diseño técnico aprobado ([documento 11](11-Consolidacion-Persistencia-Operativa-PostgreSQL.md)); **es previa a la implementación de este diseño de despliegue**; Etapas 1 a 6 implementadas y versionadas (la 6 en `4bc5a2e`), Etapa 7 versionada en `6cd7885`, Etapa 8 auditada, aprobada y cerrada (documento 11, sección 27; la dependencia respecto de `backend/scripts/experimentos` está registrada en la sección 3) |

## 18. Secuencia de implementación aprobada y estado (09/12/2026)

**ACORDADO** (propietario, 09/12/2026, tras la verificación técnica de la sección 15; Codex confirmó que ninguna dependencia obliga a cambiar el diseño). La implementación se divide en seis etapas, cada una con su propia autorización:

| Etapa | Contenido | Estado |
| --- | --- | --- |
| 1 | **Paquete de producción.** 1A: preparación (instalación reproducible, compilación, arranque productivo, un único origen). 1B: validación en Linux | **1A terminada (09/12/2026). 1B ejecutada (10/12/2026): instalación y validación funcional en Ubuntu satisfactorias; HTTPS parcial** |
| 2 | Actualización por empresa | **Finalizada dentro del alcance validado (sección 18.8), paquete `b6ce444`** |
| 3 | Primer servidor Linux real | **Con Docker Compose (sección 18.9): pasos 1 (12/12/2026, con pendientes) y 2 (13/12/2026) validados en VirtualBox; paso 3 (14/12/2026, con pendientes) validado en VirtualBox (sección 18.11); traslado a Hostinger pendiente;** el VPS de Hostinger sigue con la instalación tradicional |
| 4 | Mantenimiento seguro por empresa | **Finalizada** (14/12/2026) con el alcance funcional validado en VirtualBox (sección 19.12) |
| 5 | Instancias ESTABLE y PILOTO | **Cerrada definitivamente** (17/12/2026), con la validación integral (sección 20.11) |
| 6 | Administración Central | **Cerrada funcionalmente en VirtualBox (22/12/2026)**, con aprobación del propietario: 6A, 6B y 6C validados (17 y 18/12/2026; 21.3 a 21.5), 6D.1 y 6D.2 (20/12/2026; 21.7 y 21.8), 6D.3 (21/12/2026; 21.9) y la validación integral 6E (22/12/2026; 21.10). No implica puesta en producción |

**El primer VPS se usa exclusivamente para validación hasta que exista un mecanismo de actualización segura.** Quedan fuera de la etapa 1A (preparación del paquete): mecanismos de actualización, mantenimiento, enrutamiento y Administración Central, Docker, CI/CD, etiquetas oficiales y máquinas virtuales. La exclusión de máquinas virtuales se refiere a la preparación del paquete productivo; no alcanza a la validación de la etapa 1B, que se realizó en una máquina virtual con Ubuntu.

### 18.1 Etapa 1A: qué se implementó

- **Preparación** (`scripts/prepararPaquete.mjs <carpeta> [--sin-commit]`): carpeta de destino vacía y fuera del repositorio; sólo archivos versionados; compila el frontend en una copia temporal con `NODE_ENV=production` y `VITE_API_URL=/api`. Sin `--sin-commit` rechaza la preparación si hay cambios sin commit, incluido el propio empaquetador; con la opción, la versión queda marcada `-sin-commit`. Escribe `VERSION.json` (etiqueta Git o hash del commit).
- **Contenido:** `backend/` (`src`, Prisma, arranque, inicialización de parámetros, el SQL del Supervisor inicial y sólo los módulos de `scripts/experimentos` que el código importa), `frontend/dist/`, `VERSION.json`, [despliegue/INSTALACION.md](../../despliegue/INSTALACION.md) y `configuracion.ejemplo.env`. No incluye pruebas, `.env`, SQL histórico, scripts de desarrollo ni datos de facturas reales.
- **Arranque productivo** (`backend/scripts/iniciarProduccion.mjs`): fija `NODE_ENV=production`, informa la versión, se niega a arrancar sin el frontend compilado y **no ejecuta migraciones ni inicializa parámetros**. La configuración se pasa con `node --env-file=<ruta>` desde un archivo **fuera del paquete**.
- **Un único origen:** Express sirve el frontend compilado sólo en producción (`backend/src/config/frontendEstatico.js`), antes de CORS; las rutas de la aplicación recargan correctamente y `/api` y `/assets` desconocidos responden 404. `SES_FRONTEND_ORIGINS` debe coincidir con la dirección pública.
- **Datos de casos reales fuera del paquete** (corrección posterior a la auditoría): la lista de casos de la hidratación y la identidad de la prueba Lincoln pasaron a `casosHidratacionLaboratorio2.mjs` e `identidadLaboratorio2Lincoln.mjs`, que sólo se cargan en desarrollo o por consola; el empaquetador los excluye. La página de muestra `/ui` existe sólo en desarrollo. Esquema, validador y prompts operativos no cambiaron (31 huellas idénticas). El nombre histórico `laboratorio2Lincoln254179.mjs` se conserva.

### 18.2 Validación local realizada (Windows, Node 24.14.1, npm 11.17.0, PostgreSQL 17)

- Paquete preparado con `--sin-commit` e instalado en una carpeta limpia (`npm ci --omit=dev`, ambos clientes Prisma); 252 módulos cargan con `NODE_ENV=production`.
- Servidor del paquete sobre bases descartables, con WinDev y OpenAI simulados: 22/22 comprobaciones (frontend y API en el mismo origen, recarga de rutas, `/api` y `/assets` desconocidos en 404, ingreso con cookie `Secure` y `HttpOnly`, origen no configurado rechazado, laboratorios en 404, negativa a arrancar sin frontend, versión informada, sin parámetros inicializados al arrancar). Recorrido en el navegador con sesión iniciada; `/ui` queda sin página.
- Circuito operativo: prueba integral de la Etapa 8 del documento 11 en modo producción, 14/14, sobre bases descartables. 110/110 pruebas que leen `backend/index.js` y 73/73 de las que leen el enrutador del frontend.
- Auditoría independiente de Codex: dictamen inicial **NO APTO PARA COMMIT** (59 archivos de `experimentos` en el paquete, con datos y herramientas de desarrollo; 18 eran necesarios). Corregido: empaquetador acotado y bajo control de cambios y datos de casos separados; verificado de nuevo y dada por suficiente por el propietario.
- Pruebas focalizadas de laboratorios después de la corrección: backend 497 = **493 aprobadas + 3 fallidas + 1 omitida**; frontend 209 = **208 aprobadas + 1 fallida** («Nanni», fallo conocido). Los 4 fallos fueron los mismos **antes y después** de la corrección. Los 3 del backend son de `laboratorio2RevisionConfirmada.test.mjs` (401 «No se pudo identificar al operador de la sesión»); no figuran entre los 5 fallos conocidos y **no se analizaron**.
- No se probaron desde el paquete: OCR, consulta a la IA, registración, los comandos de base de datos de las instrucciones ni la preparación sobre un commit limpio.

### 18.3 Etapa 1B: validación en Ubuntu (10/12/2026)

**Entorno.** VirtualBox sobre Windows; Ubuntu Server 24.04.5 LTS; Node.js 24.24.0; npm 11.21.3; PostgreSQL 17.12; paquete productivo del commit `34bf206` generado **sin** `--sin-commit`; acceso SSH desde Windows por NAT y reenvío de puerto 2222; configuración, documentos y logs **fuera** del paquete; bases descartables `ses_global` y `compras_prueba` (creadas desde cero con las migraciones Prisma, sin restaurar datos de desarrollo); WebDev ejecutándose en Windows y accesible desde Ubuntu por la IP de Windows. Pruebas **manuales** del propietario; no se modificó código de SES.

**Validado (satisfactorio):**

- Instalación de dependencias (`npm ci --omit=dev`) y generación de los clientes Prisma; compatibilidad de `sharp` y `argon2` con Linux.
- Migraciones globales y empresariales; inicialización de parámetros; arranque en modo producción.
- Activación y autenticación del Supervisor; alta de empresa y de administrador empresarial; vinculación del usuario SES con WinDev.
- Consulta de proveedores y artículos; ingreso de un comprobante **sin registrarlo**; IVA predeterminado en concepto manual.
- Carga de JPEG, conversión a PDF, almacenamiento externo y visualización.
- Recarga de páginas internas y persistencia de sesión.
- Laboratorio 2 oculto en la bandeja de Documentos de Compras; seis endpoints experimentales respondieron 404 sin autenticación y la ruta operativa de control respondió 401 sin sesión.

**No probado / sin validar:**

- **Circuito OCR con IA**: no se configuró la clave de OpenAI ni se hicieron llamadas reales.
- **Registración definitiva** de comprobantes (no se registraron comprobantes).
- **HTTPS con autenticación completa** (sección 18.6).
- Ejecución como servicio (`systemd`), señales y reinicio; respaldo y restauración; preparación del paquete sobre un commit con etiqueta oficial; rendimiento y carga.

**La etapa 1B no puede declararse completamente validada**: la parte funcional en Ubuntu quedó validada, pero falta el acceso HTTPS con autenticación (requisito de la cookie `Secure` fuera de `localhost`), el OCR con IA y la registración definitiva.

### 18.4 Observaciones y pendientes de seguridad que se conservan

- **Vulnerabilidades npm** (8 productivas del backend, 2 críticas; `react-router` en el frontend; el resto, herramientas de compilación o desarrollo): resolver o evaluar **antes de exponer SES externamente** ([Roadmap](../00-Proyecto/Roadmap.md), pendiente 9 de infraestructura). No se actualizaron dependencias.
- Una ruta inexistente muestra la pantalla en blanco en la aplicación de empresa (preexistente, fuera de alcance).
- Persisten los requisitos de la sección 3 (`NODE_ENV=production`, frontend en modo producción, migrar antes de arrancar y backend antes que frontend), la protección de la API WinDev fuera de la red local y la URL oficial `SESCompras_URL` ([documento 12](12-Identidad-y-Vinculacion-de-Usuarios.md)).

### 18.5 Hallazgos de instalación (etapa 1B)

1. **El Supervisor ya existe después de migrar `ses_global`.** La migración base (`20260821000000_baseline_ses_global`) inserta al usuario Supervisor; ejecutar luego a mano `esquemas_control_global/003_crear_supervisor_inicial.sql` falló por duplicidad y se revirtió por la transacción, sin dejar datos alterados. Corregido el texto en [INSTALACION.md](../../despliegue/INSTALACION.md): no ejecutar ese SQL después de migrar. El paquete `34bf206` ya generado conserva la versión anterior de ese archivo; el SQL sigue incluido en el paquete (sin uso en una instalación con Prisma): no se modificó el empaquetador ni se regeneró el paquete.
2. **La URL base de WinDev se configura sin `/apicompras`** (SES la agrega). Con ese prefijo repetido el catálogo de IVA y los demás datos no cargan. Documentado en INSTALACION.md.
3. **Usuario recién creado en el Groupware nativo de WinDev con `IDExternal` duplicado en `GPU_WebUser`.** Hizo que los usuarios WinDev aparecieran como «ocupados» al vincular (SES trata como ocupado cualquier `idExternal` no vacío distinto del usuario). Se corrigió **solamente el dato del usuario de prueba**. **Causa pendiente de investigación en WinDev**, sin modificar SES.
4. **Procedimiento reproducible de instalación en Ubuntu**: documentado en INSTALACION.md a partir de los pasos validados (versiones, repositorios, usuario y bases, paquete, configuración, migraciones, arranque).

### 18.6 Validación HTTPS parcial (Cloudflare Quick Tunnel)

Se instaló `cloudflared` 2026.12.0 y se creó un Quick Tunnel protegido por correo electrónico y PIN. **Funcionaron** la conectividad, el acceso HTTPS al frontend y la autenticación de Cloudflare. **No funcionó** el ingreso: `POST /api/auth/identificar` devolvió HTTP 401 con cuerpo de texto plano `Unauthorized` (la API de SES responde JSON, por lo que el 401 podría no provenir de SES). **La causa no está confirmada**; se sospecha del mecanismo de protección del Quick Tunnel. Se decidió no invertir más tiempo en esa modalidad temporal; el túnel se detuvo, se restauró la configuración `localhost` y se comprobó nuevamente el funcionamiento de SES. **La autenticación completa por HTTPS queda pendiente para el túnel definitivo** (sección 12).

**Resuelto el 14/12/2026:** la autenticación completa por HTTPS se validó con el túnel permanente (sección 18.11). La causa del 401 del Quick Tunnel no se determinó.

### 18.7 Pendientes derivados de la etapa 1B

Registrados en el [Roadmap](../00-Proyecto/Roadmap.md): script automatizado de preparación inicial de Ubuntu/VPS; validación HTTPS con Cloudflare Tunnel permanente; investigación del `IDExternal` duplicado en el Groupware nativo de WinDev; filtro por empresa en la administración de usuarios del Supervisor; evaluar una mejor presentación de nombre y apellido aprovechando la identidad WinDev sin duplicar datos innecesariamente. Ninguno está autorizado para implementar.

### 18.8 Etapa 2: actualización por empresa y restauración (finalizada el 10/12/2026)

**Decisiones del propietario.** Actualización individual por empresa; respaldo previo automático y obligatorio (si falla, no se inicia); restauración sólo bajo autorización expresa del Supervisor y nunca automática; ejecución por script con lógica reutilizable después desde Administración Central; si no hay migraciones ni parámetros pendientes se termina sin cambios ni respaldo; se preservan los valores de parámetros existentes; procedimientos global y empresarial separados; SES detenido durante la operación (responsabilidad del Supervisor, con una comprobación de conexiones activas como protección); respaldos en una carpeta de configuración externa al paquete; manifiesto sencillo de identificación e integridad; sin tablas nuevas; PDF fuera de alcance.

**Qué se implementó.** `backend/src/services/actualizacionBasesService.js` (lógica) y tres scripts delgados: `actualizarEmpresa.mjs`, `actualizarGlobal.mjs` y `restaurarBase.mjs` (también incluidos en el empaquetador). Reutiliza `prisma migrate deploy`, la tabla `_prisma_migrations`, la inicialización de parámetros existente (que sólo inserta los faltantes) y `ses_empresas` para identificar la empresa. Cambio mínimo en código existente: `construirDatabaseUrl` de `prismaEmpresaManager.js` pasó a exportarse. Procedimiento de uso: [INSTALACION.md](../../despliegue/INSTALACION.md), sección 9; variables `SES_BACKUP_DIR` y `SES_PG_BIN_DIR` en `configuracion.ejemplo.env`.

**Restauración (corregida tras la auditoría de Codex; el propietario autorizó usar permisos administrativos de PostgreSQL durante el mantenimiento).** Se descartaron `pg_restore --clean` (deja objetos creados después del respaldo) y el vaciado de `public` sobre la base original (no es atómico). Con SES detenido: se crea una **base nueva** con el mismo propietario que la actual, se restaura allí el respaldo con `pg_restore` (una sola transacción), se verifica y se **sustituye la original por renombrado** (las dos `ALTER DATABASE ... RENAME` en una transacción). La base anterior queda como `<base>_previa_<fecha>` y **no se elimina sin autorización expresa**; si algo falla, la original no se modifica y se retira la base temporal. Los permisos administrativos (`SES_PG_ADMIN_URL`, misma instancia que el destino) se usan sólo para crear y renombrar; el usuario habitual de SES conserva los suyos. **Identidad del destino:** `DATABASE_URL`/`SES_GLOBAL_DATABASE_URL` se interpretan una sola vez (`postgresql://usuario:clave@host:puerto/base`, sin sockets ni otros parámetros) y de ahí salen la conexión de Prisma, `prisma migrate` y los argumentos de `pg_dump`, `pg_restore` y `psql`; antes de modificar nada se verifica con ambas vías que la base, el puerto y la instalación coinciden, el manifiesto del respaldo guarda la instalación y la restauración rechaza un respaldo de otra instalación de PostgreSQL.

**Limitaciones temporales (se mantienen hasta las etapas 4 y 5).**
- Con una sola instancia, actualizar una empresa obliga a detener SES para **todas**: no hay mantenimiento individual ni mantenimiento seguro (avisos, bloqueo de ingresos, espera de operaciones). *(Actualizado el 14/12/2026: el mantenimiento individual existe desde la etapa 4, sección 19. Cambiar la versión de SES sigue afectando a todas hasta la etapa 5.)*
- No hay cambio de instancia asignada ni rehabilitación de acceso (pasos 6 y 7 de la sección 9).
- La restauración no recupera modificaciones de HFSQL ni archivos externos (PDF); restaurar después de que SES operó con la versión nueva pierde esas operaciones.
- **Pendiente: los PDF y archivos de `SES_DOCUMENT_STORAGE_ROOT` no forman parte del respaldo.** (Los PDF referenciados se incorporaron después: sección 18.10.)
- Sin rotación ni retención de respaldos, sin comprobación de espacio en disco, sin cifrado ni copia fuera del servidor. El manifiesto detecta alteraciones accidentales, no manipulación deliberada.
- La actualización global es manual y asume SES detenido; no resuelve la coexistencia de dos versiones (sección 9).

**Pruebas automatizadas locales (10/12/2026, bases PostgreSQL 17 descartables, con nombre único por ejecución; la suite elimina sólo las que ella misma creó).** `backend/tests/actualizacionBases.test.mjs`: **21/21** (9 unitarias con ejecutores simulados y 12 de integración). Comprueban: sin pendientes no hay respaldo ni cambios; sin `--execute` sólo se informa el plan; si el respaldo falla no se migra; con conexiones activas se rechaza; **una migración que crea una tabla nueva seguida de otra que falla deja la base dañada y la restauración devuelve tablas, migraciones y parámetros idénticos al estado anterior, conservando la base dañada como «previa»**; un **fallo durante la carga de la restauración** (respaldo truncado, con `pg_restore` ya escribiendo) deja intacta la original y retira la base temporal; actualización correcta que inicializa el parámetro faltante y conserva el valor existente; segunda ejecución sin cambios; actualización global; **discrepancias de destino** (la URL apunta a otra base, parámetros de conexión no admitidos, Prisma y `psql` en destinos distintos, respaldo de otra instalación) rechazadas antes de modificar nada; rechazo de respaldos de otra base, alterados o sin manifiesto, de confirmaciones erróneas y de la falta de `SES_PG_ADMIN_URL`. Además, una comprobación aparte con un rol de SES **sin superusuario ni `CREATEDB`** y un administrador distinto (empresa y `ses_global` con `pgcrypto`): la base restaurada conserva el propietario, SES puede escribir en ella y la anterior queda disponible. No se tocó ninguna base existente.

**Validación manual en Ubuntu (10/12/2026).** Se transfirió e instaló el paquete productivo `b6ce444` en la VM con Ubuntu Server 24.04.5 y PostgreSQL 17.12. Se generaron ambos clientes Prisma y se configuró `SES_BACKUP_DIR` fuera del paquete. El plan empresarial y el global devolvieron `SIN_CAMBIOS`.

- Se retiró de forma controlada `ocr.habilitado` de `compras_prueba`. El plan detectó el faltante y la actualización empresarial lo repuso después de generar un respaldo automático con manifiesto y SHA-256.
- Se consultó el plan de restauración y se configuró temporalmente `SES_PG_ADMIN_URL`. La confirmación con la ruta completa se rechazó correctamente: `--confirm-respaldo` exige el nombre del archivo. La restauración por base nueva y renombrado fue satisfactoria y se conservó `compras_prueba_previa_20261210042511`. La base restaurada volvió al estado anterior, sin `ocr.habilitado` y con el IVA en 21 %.
- Se retiró `SES_PG_ADMIN_URL` y se completó una nueva actualización con `ses_app`. Se arrancó el paquete, continuó la sesión `PruebaLinux` y se visualizaron el parámetro IVA y el documento Lincoln cargado en 1B. Los PDF permanecieron en el almacenamiento externo. Su visualización confirma el acceso a esos archivos y no prueba su respaldo por PostgreSQL. Las pruebas manuales se realizaron sin cambios de código fuente.

**Límites de la validación en Ubuntu.** El plan global se verificó en modo de consulta. No se ejecutaron migraciones estructurales pendientes ni una restauración efectiva de `ses_global`. Los tiempos y el espacio con bases grandes y la coordinación con SES en ejecución más allá del control de conexiones siguen sin probarse. Se conservan las limitaciones y pendientes del Roadmap.

**Cierre.** La etapa 2 quedó finalizada dentro del alcance validado con el paquete `b6ce444` en Ubuntu Server 24.04.5 y PostgreSQL 17.12. La etapa 3 se desarrolló después con Docker Compose: pasos 1 a 3 validados en VirtualBox, con pendientes; el traslado a Hostinger sigue pendiente (documento 10, secciones 18.9 a 18.11).

### 18.9 Despliegue con Docker Compose (decidido el 11/12/2026; paso 1 validado en VirtualBox el 12/12/2026)

**Decisiones del propietario (aprobadas conceptualmente el 11/12/2026).** Arquitectura de despliegue con **Docker completo mediante Docker Compose**, sin Kubernetes ni herramientas adicionales. 1) **PostgreSQL 17 en contenedor**, con los datos en directorios del anfitrión (una base por empresa y `ses_global`, sin cambios). 2) Las imágenes de SES se **construyen en Ubuntu VirtualBox**; la **misma imagen**, ya validada, se traslada a Hostinger con `docker save` y `docker load`, verificando arquitectura e identidad (`Id`) de la imagen y su suma SHA-256, **sin reconstruir en producción**; la imagen que viaje debe provenir de un paquete con commit. 3) El **respaldo coherente de PostgreSQL y de los documentos PDF** se incorpora en el paso 2, aprovechando el mantenimiento existente (cierra el pendiente de la sección 18.8). 4) El **enrutamiento por empresa entre ESTABLE y PILOTO se difiere a la etapa 5**: Docker permite tener ambas instancias, pero hoy no existe asignación de instancia por empresa (sección 4) y su diseño es propio. Sin `tmpfs` para las subidas (`multer` escribe en `/tmp` del contenedor) mientras no se justifique por necesidad y consumo de memoria. Esto concreta el mecanismo de publicación pendiente de las secciones 6 y 15 (punto 6).

**Qué se conserva (sin cambios de código).** El paquete de `prepararPaquete.mjs` pasa a ser el contexto de construcción de la imagen (ya incluye `despliegue/`); `iniciarProduccion.mjs` es el comando de la imagen; el backend, Prisma, la inicialización de parámetros, los scripts de actualización y restauración y el servicio que los implementa siguen igual (se ejecutan con `docker compose run --rm` desde la imagen de la versión destino). La imagen reproduce la disposición del paquete (`/app/backend`, `/app/frontend/dist`, `/app/VERSION.json`).

**Qué se agregó (paso 1).** En `despliegue/` (viajan en el paquete): `Dockerfile` (Node 24.24.0 sobre Debian, dependencias de producción con `npm ci --omit=dev`, ambos clientes Prisma, `postgresql-client-17`, usuario no root, `HEALTHCHECK` sobre `/api/status`), `.dockerignore`, `compose.yaml` (servicios `postgres` y `ses-estable`; sin puertos de PostgreSQL publicados; SES sólo en `127.0.0.1`), plantillas `compose.ejemplo.env` y `configuracion.docker.ejemplo.env` e [INSTALACION-DOCKER.md](../../despliegue/INSTALACION-DOCKER.md). Un `.gitattributes` fija fin de línea LF para esos archivos (se interpretan en Linux). Configuración, claves, datos y documentos quedan **fuera de la imagen**, en `/srv/ses`. La instalación tradicional (`INSTALACION.md`) no se modificó y se conserva.

**Estado: paso 1 validado funcionalmente en Ubuntu VirtualBox (12/12/2026)**, con pruebas manuales del propietario. No fue necesario modificar el `Dockerfile`, Compose ni código funcional.

- **Entorno e imagen.** Docker Engine 29.10.2 y Docker Compose 5.8.1; imagen `ses-compras:5337848-sin-commit` (685 MB en disco, 166 MB de contenido), con Node.js 24.24.0 y cliente PostgreSQL 17.12; servidor `postgres:17.12-bookworm`; ambos contenedores `healthy`; SES como `uid=1000(node)`.
- **Comprobado.** 3 migraciones globales y 18 empresariales; inicialización consistente de los dos parámetros; activación del Supervisor, alta de empresa y administrador; vinculación con usuario WinDev y consultas de proveedores, artículos y costos; carga de un JPEG (convertido a PDF) y de un PDF original, ambos almacenados fuera del contenedor; `down` y `up -d` con persistencia de sesión, empresa, documentos e IVA 21 %, y visualización de ambos PDF después.
- **Incidencias.** Error de escritura en `DATABASE_URL`, corregido a mano; `IDExternal` duplicado en GroupWare al crear `PruebaDocker` (conocido, Roadmap 12), corregido sólo para ese usuario. Docker se administró con `sudo`, sin agregar el usuario al grupo `docker`.
- **Pendiente de validar.** Archivos cercanos a los límites de tamaño, captura móvil, OCR real, comprobación directa del bloqueo de las rutas de laboratorio y persistencia del parámetro de OCR desde Supervisor.
- **Antes de trasladar a Hostinger.** La imagen validada es `-sin-commit` y no debe viajar: hay que construirla de nuevo en la VM desde un paquete con commit y volver a comprobarla.

No se implementaron el respaldo de documentos, Cloudflare Tunnel, SES PILOTO ni cambios del mecanismo de actualización. Límite de reproducibilidad: el lockfile fija npm, pero los paquetes `apt` y los motores de Prisma no; la base de Node se puede fijar por *digest* tras la primera construcción.

Del listado de pendientes anterior, el OCR real quedó probado en la validación del paso 3 (sección 18.11).

**REEMPLAZADO en parte (15/12/2026, sección 20):** la decisión 2 (construir en VirtualBox y trasladar con `docker save` y `docker load`) deja de ser el circuito previsto; las imágenes las construirá GitHub Actions. Se mantiene validar en VirtualBox la misma imagen que se instale, y el procedimiento manual queda como contingencia. Mientras la etapa 5 no se implemente, el procedimiento manual es el único disponible.

### 18.10 Docker, paso 2: mantenimiento, respaldos y sustitución de imágenes (implementado el 12/12/2026; validado en VirtualBox el 13/12/2026)

**Decisiones del propietario.** Reutilizar la actualización, el respaldo y la restauración de PostgreSQL de la etapa 2; incorporar los PDF al respaldo de cada empresa y un respaldo a pedido; servicio de mantenimiento independiente, con los respaldos inaccesibles desde el SES en ejecución; la restauración **no elimina ni sobrescribe documentos** y, si un documento existente no coincide con el SHA-256 esperado, informa el conflicto y **no continúa con la restauración de la base**. Sin automatización, rotación, registro de imágenes ni gestor de versiones.

**Implementación.** `actualizacionBasesService.js`: el respaldo de una empresa copia a `<respaldo>.dump.documentos/` los PDF referenciados en `compras_documentos`, verifica cada SHA-256 y los lista en el manifiesto; si falta o difiere alguno, falla el respaldo completo. La restauración comprueba la copia y el almacenamiento antes de modificar nada y agrega los faltantes antes de sustituir la base. Función y script `respaldar.mjs`. `documentStorage.js` expone la ruta validada de un documento. `compose.yaml` agrega el servicio `mantenimiento` (perfil propio). Los respaldos anteriores, sin documentos, siguen siendo restaurables. La vuelta a una imagen anterior es un cambio de `SES_ESTABLE_VERSION`, sin restaurar datos, precedida por los planes de actualización con esa imagen. Afecta también a la instalación tradicional. Procedimiento: [INSTALACION-DOCKER.md](../../despliegue/INSTALACION-DOCKER.md), secciones 11 y 12.

**Pruebas.** `actualizacionBases.test.mjs` 27/27 en Windows sobre bases descartables (21 anteriores y 6 de documentos). La copia coherente supone SES detenido; cada respaldo copia todos los PDF que la base referencia.

**Validación práctica A-G en VirtualBox (13/12/2026), satisfactoria, sin cambios de código.** Imagen `ba44f98-sin-commit`, sustituida sin reiniciar PostgreSQL; respaldo a pedido de `compras_prueba` y `ses_global` con los PDF; respaldos inaccesibles desde SES; rechazo ante un PDF ausente sin dejar respaldos incompletos; recuperación del registro y del PDF de una factura eliminada; conflicto por PDF alterado en plan y ejecución, y SHA-256 idénticos tras reponer el original; actualización estructural con una migración descartable (imagen `prueba-migracion`) y respaldo previo; la imagen anterior rechazó la base más nueva; restauración del respaldo previo (`SIN_CAMBIOS`) y de `ses_global`; continuidad de la sesión y listado de tres facturas.

**Incidencias de ejecución.** `respaldar.mjs` no admite `--help` (sólo `--database <base>`). `--confirm-respaldo` exige el nombre del archivo, no la ruta. La clave administrativa debe ir codificada en `SES_PG_ADMIN_URL`, sin exponerla (procedimiento en INSTALACION-DOCKER.md, sección 11; la variante documentada todavía no se ejecutó en la VM). El control de incompatibilidad estructural se verificó **mediante el procedimiento de mantenimiento; no es un bloqueo automático del arranque de SES**.

**Límites.** Restaurar PostgreSQL no restaura HFSQL. Volver a una imagen anterior no restaura datos. La imagen validada es `-sin-commit`: la que viaje a Hostinger se construye desde un paquete con commit.

**Pendiente previo a producción:** respaldos externos, automatización, rotación y el procedimiento de **recuperación completa en otro VPS** (bases, documentos y configuración). El restaurador actual rechaza respaldos de otra instalación de PostgreSQL; ese control no se modificó.

### 18.11 Docker, paso 3: Cloudflare Tunnel y HTTPS (validado en VirtualBox el 14/12/2026, con pendientes)

**Decisiones del propietario.** Contenedor `cloudflared` independiente, con versión fija y activación por perfil; configuración y token fuera de la imagen y del repositorio; redes separadas, con PostgreSQL inaccesible desde `cloudflared`; se conserva el acceso local de administración y contingencia; **un único nombre público neutro**, compatible con SES Central; **Cloudflare Access** para restringir el entorno de pruebas. No se modifica todavía el circuito OCR ni la interpretación económica: se medirán tiempos reales y se decidirá después. Evaluar la limitación de intentos de Cloudflare Free y verificar el Supervisor activado antes de publicar.

**Preparado.** `compose.yaml`: servicio `cloudflared` (imagen 2026.12.0, perfil `publicacion`) y redes `datos` y `borde`; plantilla `cloudflared.ejemplo.env`; procedimiento y validación en [INSTALACION-DOCKER.md](../../despliegue/INSTALACION-DOCKER.md), secciones 13 y 14. **Sin cambios de código funcional.**

**Riesgos registrados.** Cloudflare corta las peticiones sin respuesta alrededor de los 120 segundos y las operaciones de IA son síncronas, con tiempos configurados de hasta 15 minutos: falta medir. El plan gratuito ofrece una sola regla de limitación por IP (ventana y bloqueo de 10 segundos), que frena ráfagas y no reemplaza claves fuertes; SES no limita intentos fallidos.

**Validación (14/12/2026, pruebas manuales del propietario, sin cambios de código).** `https://pruebas.ses-erp.com` por el túnel permanente `ses-pruebas` (dominio `ses-erp.com`, adquirido en Hostinger y administrado en Cloudflare Free): Access con código por correo y token exigido por `cloudflared`; HTTPS y redirección 301; autenticación, sesión y cookie `Secure`/`HttpOnly`/`Lax`; CORS; limitación de intentos (429 en el undécimo); redes separadas y puertos no expuestos; recuperación tras reinicio; acceso local de contingencia; cambio de etiqueta de imagen; documentos y captura móvil multipágina; OCR real (26,5 s, sin error 524). Detalle y medición en INSTALACION-DOCKER.md, sección 14.

**Pendiente, no aprobado.** PDF cercano a 25 MiB; rechazo de un token de Access inválido; CORS responde HTTP 500 ante un origen no autorizado; procedimiento seguro de la clave administrativa de PostgreSQL (paso 2).

**Incidencia observada en esta validación (cerrada el 14/12/2026).** Agotamiento del pool de conexiones de Prisma durante Preparación y Matching con un único operador; corregido en `460c6cf` (documento 11, sección 28).

**Primera actualización con cambio de código (14/12/2026).** La VM pasó de `ba44f98-sin-commit` a `460c6cf` con el procedimiento manual: paquete desde el commit, construcción de la imagen, SES detenido, respaldo de `compras_prueba` (seis PDF) y `ses_global`, planes `SIN_CAMBIOS`, cambio de versión en `.env` y arranque saludable. Sin migraciones pendientes; la vuelta a la imagen anterior no se ejercitó. La prueba de WineRod se hizo íntegramente por `https://pruebas.ses-erp.com`: la interpretación económica a través de Cloudflare quedó medida el 14/12/2026: 49.934 ms, sin error 524.

**PROPUESTAS PARA DISEÑO Y CONSENSO POSTERIOR** (registradas el 14/12/2026; **no autorizan implementación**):

- Cloudflare Access protege hoy sólo el **entorno de pruebas**. Para el SES comercial se propone que Cloudflare proteja la infraestructura y que **SES administre directamente los usuarios**, sin duplicar su administración.
- Posible uso de Cloudflare Access para **SES Central**.
- Comunicación futura con las **API WebDev** de los comercios mediante `cloudflared` instalado como **servicio de Windows**, con autenticación entre servidores y aislamiento por empresa.
- Sin una cuenta de Cloudflare por comercio ni configuración individual por operador.
- Siguen pendientes la interfaz gráfica de administración (Roadmap 19) y la preparación automatizada y reproducible de un VPS Ubuntu limpio (Roadmap 10).

## 19. Etapa 4: propuesta técnica e implementación (14/12/2026)

**Etapa 4 finalizada (14/12/2026)** con el alcance funcional validado: 4A a 4D implementadas, probadas y auditadas (dictamen final de Codex: APTO PARA COMMIT) y 4E validada en VirtualBox (19.12). Las decisiones funcionales aprobadas son las de las secciones 7 y 8; el resultado está en 19.8 a 19.12.

### 19.1 Qué se reutiliza

- **`autenticarRequest`** (identifica usuario, login y empresa en cada petición) y **`resolverContextoEmpresa`**, que ya lee `ses_empresas` en **cada** petición empresarial: el estado de mantenimiento se lee ahí, sin consultas adicionales.
- **`resolverEmpresaSeleccionada`** (única vía del Supervisor a la base de una empresa) y **`iniciarSesion`** (ya rechaza empresas inactivas).
- `requerirAdminSes`, las rutas `/api/admin` y `AdminPage`; `apiClient` (punto único de llamadas del frontend).
- Respaldo, actualización y restauración de la etapa 2, con su control de conexiones activas; el servicio `mantenimiento` de Compose.

### 19.2 Cambios mínimos

**Persistencia (`ses_global`).** Dos columnas opcionales en `ses_empresas`: `mantenimiento_bloqueo_desde` (nulo: sin mantenimiento; futuro: aviso; pasado: bloqueo) y `mantenimiento_listo_en` (el backend comprobó que no queda nada en curso y liberó la base). Migración aditiva, compatible con el código anterior. El estado sobrevive a un reinicio.

**Backend.**

- Un servicio de mantenimiento con el estado y el **registro en memoria de peticiones en curso** (usuario, método, ruta sin parámetros de consulta, inicio). Sólo existe mientras la petición está activa y sólo lo ve el Supervisor.
- **Compuerta única** en los dos middlewares de empresa: **primero registra** la petición y **después evalúa** el estado; si está bloqueada, la retira y responde **503** con el código `EMPRESA_EN_MANTENIMIENTO`.
- La petición se descuenta cuando el backend **responde** (`res.end`), no cuando se corta la conexión (19.4, punto 1). En respuestas ya iniciadas que se transmiten (descarga de PDF), también al cerrarse la conexión.
- `iniciarSesion`: rechaza el ingreso de usuarios de la empresa con mantenimiento anunciado (después de validar la clave). El Supervisor ingresa siempre.
- Liberar las conexiones Prisma **de esa empresa** (hoy sólo existe la desconexión de todas).
- Endpoints: del Supervisor, anunciar (5 o 10 minutos), consultar estado y peticiones en curso, confirmar, cancelar y habilitar; de los operadores, `GET /api/mantenimiento` (estado, segundos restantes y versión).

**Excepciones al bloqueo:** `/api/status`; `/api/auth` (identificar, login, logout, `me` y `contexto-empresa`, que sólo leen `ses_global`); `GET /api/mantenimiento`; las rutas de `/api/admin` que no abren la base de la empresa. Las rutas `/api/admin/empresas/:empresaId/parametros` **sí** se bloquean.

**Frontend.** Consulta periódica (cada 30 segundos y al volver a la pestaña), sin WebSocket; reacción inmediata en `apiClient` ante el 503; aviso con cuenta regresiva **calculada con los segundos del servidor**; menú deshabilitado; pantalla de mantenimiento; recarga completa al terminar o al cambiar la versión; controles del Supervisor en `AdminPage`. La navegación interna de un trabajo abierto (Preparación → Review → NuevoComprobante) no es menú y sigue disponible.

**Scripts.** `actualizarEmpresa` y `restaurarBase`: rechazar una empresa **anunciada que todavía no está lista**. Sin mantenimiento anunciado se comportan como hoy (procedimiento con SES detenido).

### 19.3 Funcionamiento

1. **Anunciar:** el Supervisor elige empresa y plazo; se guarda `bloqueo_desde`.
2. **Aviso:** ingresos bloqueados, menú deshabilitado, trabajo abierto operativo.
3. **Bloqueo:** pasada la hora, toda petición nueva recibe 503, también la de una pestaña suspendida o una llamada directa: lo decide el servidor.
4. **Espera:** el Supervisor ve las peticiones en curso. No se cancelan.
5. **Confirmar:** sólo con la hora cumplida y ninguna en curso; el backend libera las conexiones de la empresa y marca `listo_en`.
6. **Actualizar:** respaldo, migraciones y parámetros con los scripts existentes.
7. **Habilitar:** revoca las sesiones de la empresa, elimina sus reservas de factura y limpia las dos columnas. **Cancelar** (antes de actualizar) sólo limpia las columnas.

**Sin condición de carrera:** hay un solo proceso y el registro de la petición es anterior a la evaluación del estado. Toda petición que pasó la compuerta se registró antes de la hora de bloqueo, así que la comprobación posterior la ve; las que llegan después son rechazadas.

### 19.4 Hallazgos y limitaciones

1. **La desconexión no detiene el trabajo** (comprobado con una prueba aislada de Express 5): al cortar el cliente, el evento `close` ocurre **antes** de que termine el manejador. Contar por cierre de conexión daría por terminadas operaciones que siguen (por ejemplo, tras un corte de Cloudflare).
2. **No se puede actualizar la versión de una sola empresa mientras las demás trabajan.** Con una única instancia, el código es común: si la base de una empresa migra al esquema nuevo, el SES en ejecución sigue siendo el anterior, y cambiar la imagen reinicia a todas. En la etapa 4 el mantenimiento individual sirve para operaciones que no cambian el código (respaldo, restauración, inicialización o correcciones compatibles); **un cambio de versión requiere anunciar a todas las empresas** hasta la etapa 5. Las migraciones de `ses_global` siguen siendo globales (sección 9).
3. **Las bases quedan con conexiones abiertas** en el pool de Node: sin liberarlas, los scripts rechazan la operación.
4. **No se encontraron tareas en segundo plano** que escriban después de responder: no hay temporizadores periódicos ni planificadores, y las sincronizaciones se esperan dentro de la petición. `backend/src/jobs/cargaArticulos.js` viaja en el paquete pero nada lo importa.
5. **Esperas largas.** La IA admite hasta 15 minutos y las llamadas a WinDev sin plazo propio dependen del cliente HTTP: la espera puede superar el aviso.
6. **Fuera de Node no hay control:** si vence el plazo de una llamada a WinDev, WinDev puede completar la escritura después. Las integraciones quedan `PENDIENTE` y se reconcilian más tarde.
7. **Reservas de factura:** durante el bloqueo no se pueden liberar; sin limpiarlas al habilitar, el operador podría ver su propia factura «en uso» hasta el vencimiento (30 minutos).
8. **Reinicio de Node:** el registro en memoria se pierde junto con las peticiones que estaban en curso; el estado de mantenimiento se conserva. Las transacciones abiertas se revierten; una escritura en WinDev puede quedar como en el punto 6.
9. **ESTABLE y PILOTO:** el estado en `ses_global` lo comparten; cada instancia cuenta sus peticiones. La confirmación deberá consultar a la instancia asignada (o a ambas); esa coordinación pertenece a la etapa 5.

### 19.5 Secuencia propuesta (cada paso con su autorización)

1. **4A – Bloqueo en el backend:** migración, servicio, compuerta, ingreso y pruebas.
2. **4B – Supervisor:** endpoints, peticiones en curso, confirmación con liberación de conexiones y habilitación.
3. **4C – Frontend:** aviso, menú, pantalla, recarga y panel del Supervisor.
4. **4D – Procedimiento:** control en los scripts e instrucciones de uso.
5. **4E – Validación en VirtualBox** con dos empresas.

### 19.6 Pruebas funcionales indispensables

1. Aviso: no hay ingresos nuevos, el menú queda deshabilitado y un trabajo abierto se guarda.
2. Bloqueo: una petición directa y una pestaña reactivada reciben 503 sin escribir.
3. Una petición larga admitida antes termina; no se puede confirmar mientras esté en curso y el Supervisor la identifica.
4. Cliente desconectado a mitad de una operación: sigue contada hasta que el backend termina.
5. Petición que llega en el instante del bloqueo: o se cuenta o se rechaza, nunca ambas cosas ni ninguna.
6. La otra empresa trabaja con normalidad durante todo el mantenimiento.
7. Confirmar, respaldar y actualizar con SES en ejecución; los scripts rechazan una empresa anunciada sin confirmar.
8. Habilitar: recarga, nuevo ingreso y la factura que estaba tomada vuelve a estar disponible. Cancelar: se continúa sin nuevo ingreso.
9. Reinicio de Node durante el mantenimiento: el bloqueo se conserva.
10. El Supervisor no queda bloqueado.

### 19.7 Decisiones aprobadas (14/12/2026)

- Hasta la etapa 5, **un cambio de versión es un mantenimiento de todas las empresas** (con la acción «anunciar a todas»).
- Al habilitar se cierran las sesiones de la empresa y se eliminan sus reservas de factura.
- Los scripts rechazan una empresa anunciada y todavía no confirmada.
- Los controles del Supervisor en `AdminPage` forman parte de la etapa 4 (no es Administración Central).

### 19.8 Implementación (4A a 4D)

| Parte | Contenido |
| --- | --- |
| Persistencia | Migración `20261214000000_mantenimiento_empresa` de `ses_global`: `mantenimiento_bloqueo_desde` y `mantenimiento_listo_en` en `ses_empresas`. |
| Backend | `mantenimientoEmpresaService.js` (estado, registro en memoria y acciones del Supervisor), compuerta en los dos middlewares de empresa, rechazo de ingresos, `desconectarPrismaEmpresa`. |
| API | Supervisor: `GET` y `POST /api/admin/mantenimiento` (la segunda anuncia a todas), `POST` y `DELETE /api/admin/mantenimiento/:empresaId`, `POST .../confirmar` y `POST .../habilitar`. Operadores: `GET /api/mantenimiento`. |
| Interfaz | Aviso con cuenta regresiva, menú deshabilitado, pantalla de mantenimiento, recarga, y sección **Mantenimiento** de la administración. |
| Scripts | `actualizarEmpresa` y `restaurarBase` rechazan, al ejecutar, una empresa anunciada sin confirmar. Los planes sin `--execute` no cambian. |

**Precisiones sobre la propuesta.** Las peticiones en curso sólo se informan de empresas en mantenimiento. Durante el bloqueo, `contexto-empresa` responde la identidad de la empresa con `parametros: null`, sin abrir su base. La versión que provoca la recarga es la de `VERSION.json` del paquete (en desarrollo, la huella del código). Un usuario de empresa que pierde la sesión recarga la aplicación.

**Despliegue.** `ses_global` **debe migrarse antes de arrancar esta versión** (`actualizarGlobal.mjs`): sin las columnas, las peticiones empresariales fallan. La migración es aditiva y la versión anterior funciona con ella aplicada. En el entorno local de desarrollo se aplicó satisfactoriamente a `ses_global` (14/12/2026), con respaldo previo.

**Uso.** `despliegue/INSTALACION-DOCKER.md`, sección 11.

### 19.9 Pruebas (14/12/2026)

- **Focalizadas:** `backend/tests/mantenimientoEmpresa.test.mjs` 13/13 y `frontend/tests/mantenimientoEstado.test.mjs` 4/4. Cubren los puntos de 19.6 salvo la validación con dos empresas reales en VirtualBox.
- **Ciclo integrado local:** 21/21 controles con el servidor real, un WinDev simulado y tres bases PostgreSQL descartables (eliminadas al terminar): aviso, bloqueo, desconexión del cliente, confirmación rechazada con usuario y ruta, otra empresa operativa, conexiones liberadas, actualización real con respaldo y SES en ejecución, reinicio de Node, habilitación con una reserva liberada y sesiones revocadas.
- **Navegador:** panel del Supervisor, aviso con menú deshabilitado, pantalla de mantenimiento y vuelta al ingreso tras habilitar. No se probaron la vista móvil ni la de captura.
- **Suites completas:** frontend 1407/1408 (la falla previa). Backend: las mismas 20 fallas previas; la única nueva fue la consulta esperada en `contextoEmpresa.test.mjs`, actualizada.
- Sin llamadas a la IA. No se intervino en VirtualBox ni Hostinger.

**Correcciones tras la auditoría de Codex (14/12/2026).** La auditoría focalizada dictaminó **no apto para commit** por tres defectos reproducidos. Corregidos; la verificación de cierre de Codex confirmó los tres y emitió el **dictamen final: APTO PARA COMMIT** (14/12/2026).

| Defecto | Corrección |
| --- | --- |
| El paquete no se generaba: la referencia a `VERSION.json` hacía tratarlo como un archivo a copiar | La ruta se resuelve como en `iniciarProduccion.mjs`; la generación e identificación de versiones no cambian |
| Un ingreso iniciado antes del anuncio podía crear una sesión después (espera de WinDev) | La sesión de un usuario de empresa se crea en una transacción que bloquea la fila de la empresa y vuelve a comprobar el mantenimiento |
| Dos habilitaciones simultáneas podían borrar reservas y cancelar un anuncio de un ciclo posterior | La habilitación toma el ciclo leído con la fila bloqueada y, si cambió, no actúa; sólo elimina reservas anteriores a ese momento |

**Resultados tras las correcciones.**

- **Regresiones en PostgreSQL real:** `backend/tests/mantenimientoEmpresaPostgresReal.test.mjs` 7/7 (se activa con `SES_MANTENIMIENTO_PG_REAL=1`; usa bases descartables que elimina). Con el código anterior fallaban las 5 de concurrencia.
- **Focalizadas:** 72/72 (mantenimiento, autenticación, vinculación de usuarios, contexto de empresa y actualización de bases).
- **Paquete:** generado satisfactoriamente desde el código corregido (`ea87616-sin-commit`).
- No se repitieron las suites completas, el ciclo integrado ni las pruebas en navegador: sus resultados de arriba son anteriores a las correcciones.

### 19.10 Escrituras en WinDev abandonadas por SES: evaluación

**Limitación.** Las dos escrituras de SES en WinDev (actualizar la relación artículo-proveedor y agregar un código de barras) tienen plazo propio. Si vence, SES deja de esperar, registra el resultado como incierto y responde; **WinDev puede completar la escritura después**. La petición deja de contarse cuando SES responde, así que una empresa puede quedar **LISTA** mientras WinDev todavía procesa esa escritura.

**Evaluación.**

- **No compromete el mantenimiento de las bases PostgreSQL de SES** (respaldo, actualización, restauración): WinDev no escribe en ellas; la escritura tardía ocurre sólo en HFSQL, y SES registra el resultado incierto antes de responder, con la petición todavía contada.
- **No garantiza que WinDev esté inactivo.** Si un mantenimiento incluye HFSQL o WinDev (fuera del alcance de SES), la confirmación de SES no alcanza: hay que comprobarlo en WinDev.
- **Restauración:** restaurar PostgreSQL no revierte HFSQL; la diferencia se resuelve por conciliación, como hoy.

No se modificó la integración. Las consultas (`GET`) a WinDev sin plazo propio dependen del cliente HTTP y pueden demorar la confirmación; el Supervisor las ve como peticiones en curso.

### 19.11 Hallazgo de la validación 4E: el control de estado ocupaba una base empresarial (14/12/2026)

**Síntoma (VirtualBox, `d5e059c`).** `compras_prueba` quedó **LISTA**, sin peticiones en curso, pero `respaldar.mjs` con SES en ejecución la rechazó por una conexión activa. Tras reiniciar `ses-estable` se observó una conexión de `ses_app` a esa base, `idle` / `ClientRead`.

**Causa (reproducida en local).** `GET /api/status` comprobaba PostgreSQL con un cliente Prisma propio (`config/prisma.js`) sobre la base de `DATABASE_URL`, que en la VM es `compras_prueba`. La confirmación sólo libera el cliente de la empresa, y el `HEALTHCHECK` (cada 30 segundos) y el frontend vuelven a abrir el otro, también después de un reinicio. Sólo afectaba a la empresa cuya base figura en `DATABASE_URL`.

**Por qué no se detectó.** Las pruebas de 19.9, incluido el ciclo integrado, no consultaban `/api/status`.

**Corrección.** `/api/status` comprueba PostgreSQL sobre `ses_global`, con el cliente global que SES ya mantiene. El contrato de la respuesta no cambia; el estado de la base informa ahora el de `ses_global`. Sin cambios en `DATABASE_URL`, en los controles de los scripts ni en migraciones; `config/prisma.js` se conserva.

**Pruebas.** Regresión sobre PostgreSQL real con el backend completo y `DATABASE_URL` apuntando a la empresa: el estado no abre conexiones empresariales; la empresa confirmada sigue sin conexiones después de consultarlo; el respaldo se rechaza con una conexión ajena y se realiza sin ella. Fallaba antes de la corrección. Resultados: `mantenimientoEmpresaPostgresReal` 8/8; `mantenimientoEmpresa` y `actualizacionBases` 40/40. No se repitieron las suites completas.

Corrección y resultados **aprobados por el propietario** (14/12/2026), versionada en `bd5586b` y **validada en VirtualBox** (19.12).

### 19.12 Validación funcional 4E en VirtualBox y cierre de la etapa 4 (14/12/2026)

Ejecutada por el propietario en VirtualBox, con acceso por Cloudflare (`https://pruebas.ses-erp.com`). Comenzó con `d5e059c` y terminó con `bd5586b`.

**Preparación.**

- Segunda empresa creada, con su base `compras_prueba_b` y su administrador.
- La IP de Windows pasó a `192.168.100.159`, configurada como fija, y se actualizaron las URL de WebDev.

**Comprobado en VirtualBox**, con tres sesiones independientes (Supervisor y un operador de cada empresa; A es la de `compras_prueba` y B la de `compras_prueba_b`):

| Prueba | Resultado |
| --- | --- |
| Mantenimiento individual de A: aviso, cuenta regresiva, bloqueo del menú y confirmación | satisfactorio |
| Aislamiento entre empresas | satisfactorio |
| Persistencia del mantenimiento al reiniciar SES y al cambiar de versión (`d5e059c` → `bd5586b`) | se conservó |
| Corrección del control de estado (19.11) | **cero conexiones** a `compras_prueba` y **respaldo satisfactorio con SES en ejecución** |
| Habilitar A | la sesión de A se cerró automáticamente, la de B se conservó |
| WineRod, tras habilitar A e ingresar de nuevo | se recuperó con los datos precargados y permitió continuar con su ingreso |
| Anuncio general y cancelación | satisfactorios; ambas sesiones se conservaron |

**No ejercitado en VirtualBox:** la **restauración** y la **actualización** de bases empresariales **con SES en ejecución**.

**Comprobado sólo en desarrollo** (19.9 y 19.11), **no reproducido en VirtualBox:**

- Peticiones largas que cruzan la hora de bloqueo y su visualización por el Supervisor.
- Rechazo directo de peticiones por el backend (sin pasar por la pantalla).
- La totalidad de las pruebas de concurrencia (ingreso simultáneo con el anuncio, habilitaciones simultáneas o atrasadas y fallo al liberar reservas).

**Cierre.** La etapa 4 queda **finalizada con el alcance funcional validado**. Siguen pendientes, fuera de la etapa: el arrastre de `IDExternal` en el GroupWare de WinDev, **prioritario antes de producción** (Roadmap 12; documento 12, sección 14), y la mejora del título del botón **Confirmar** (Roadmap 22). La etapa 5 no se comenzó.

## 20. Etapa 5: diseño y ejecución (cerrada el 17/12/2026)

**Estado: cerrada definitivamente el 17/12/2026.** Se completaron SES Central independiente (20.6), acceso único y enrutamiento (20.7), coexistencia de instancias A/B (20.8), actualización individual y distribución de versiones (20.9), publicación con GitHub Actions y GHCR (20.10) y validación integral (20.11). Lo que sigue pendiente (20.3 y limitaciones de cada objetivo) se conserva sin autorización de implementación. Aquí «etapa 5» es la **de despliegue** (sección 18), distinta de la etapa 5 de la consolidación de la persistencia (documento 11).

### 20.1 ACORDADO (consensuado al 15/12/2026)

**Componentes.**

1. **SES Central** es independiente de las instancias comerciales, con **versión y actualización propias**.
2. **Reutiliza** la autenticación, la administración y los componentes existentes.
3. **Un repositorio compartido**, con **paquetes e imágenes Docker independientes**.
4. **Dos instancias comerciales, A y B**, con los roles **ESTABLE y PILOTO intercambiables** (sección 3). El límite de dos y el descarte de una tercera se refieren a las instancias comerciales; SES Central no es una de ellas.
5. El **enrutamiento HTTP está integrado en SES Central** y usa el DNS interno de Docker, **sin un servidor proxy externo inicialmente**.
6. El **diseño de parametrización del [documento 09](09-Parametrizacion-por-Empresa-y-Despliegue.md) se conserva íntegro.** El catálogo permanece en la versión comercial correspondiente y **SES Central delega** en ella las operaciones de parametrización.

**Datos en `ses_global`.**

7. `ses_empresas` incorpora `instancia_id`.
8. Tabla `ses_instancias` con **dos registros permanentes**: identificador de versión, rol y **versión exacta aprobada para distribución**.

**Distribución de una versión.**

9. Se elige una **empresa piloto**, que **no se sustituye** una vez iniciada su actualización.
10. Se requiere **aprobación expresa de la versión exacta** antes de distribuirla.
11. La distribución es **individual, por selección de empresas o total**, siempre con **ejecución secuencial**.
12. Las **empresas inactivas** quedan fuera de la distribución habitual y **deben actualizarse antes de reactivarse**.
13. Al **completar la distribución**, PILOTO se **promueve a ESTABLE**.
14. Con **operaciones comerciales posteriores** a la actualización, se **corrige hacia adelante**. Ante fallos de instalación **previos a la habilitación**, **recuperación manual controlada** (sección 10).
15. Se **reutilizan** los mecanismos de mantenimiento, migraciones, inicialización de parámetros, respaldos, revocación de sesiones y liberación de reservas.

**Publicación.**

16. **GitHub Actions** construye las imágenes y **GitHub Container Registry** las publica. **Un push no publica ni instala automáticamente.**
17. En **VirtualBox se valida la misma imagen** que después se instalará en producción.
18. El **procedimiento manual** existente se conserva como **contingencia**.
19. SES Central tiene un botón **Buscar nueva versión**.
20. **No se otorga acceso irrestricto a Docker al backend web.**

**Delimitación de las etapas 5 y 6.**

21. La **etapa 5** implementa y valida la coexistencia de versiones, SES Central, el enrutamiento y la actualización individual de empresas **mediante los comandos y scripts existentes**.
22. La **etapa 6** **automatiza esos mismos procedimientos desde la interfaz del Supervisor**.
23. **No se desarrollan mecanismos provisionales de automatización** que después deban reemplazarse.

**Actualización de SES Central y `ses_global`.**

24. Se realiza cuando **no hay una distribución ESTABLE/PILOTO en curso**.
25. **Reutiliza** los mecanismos existentes de respaldo, mantenimiento y migraciones.
26. Con **cambios incompatibles**: **mantenimiento general programado** y actualización **coordinada** de SES Central, `ses_global` y las instancias comerciales afectadas, **previa validación en VirtualBox**.
27. Con **cambios compatibles**, SES Central **conserva su independencia** de actualización.
28. Las **migraciones empresariales** se ejecutan **individualmente**, cuando cada empresa pasa a la nueva versión.

**Aplicación de administración.**

29. El botón **Buscar nueva versión** (punto 19) corresponde a la **etapa 6**.
30. La **interfaz del Supervisor** y la **Administración Central** (sección 5) son **la misma aplicación: SES Central**.

### 20.2 PROPUESTA TÉCNICA

- **Ejecutor restringido de operaciones de infraestructura**, propuesta **conceptual para la etapa 6**. Sin diseñar.

### 20.3 Pendiente de diseño o aprobación

Los puntos siguientes **no están decididos**; la lista no propone soluciones. La tabla no se revisó punto por punto al cerrar la etapa 5: lo que no figura como resuelto se conserva como pendiente.

| Tema | Qué falta |
| --- | --- |
| Enrutamiento | **Resuelto en 20.7 y 20.8** (módulo HTTP de Node; la instancia sirve su propio frontend y exige su versión). Sigue pendiente reevaluar la biblioteca si aparece WebSocket |
| Sesiones | Cómo reutilizan autenticación y sesión SES Central y las instancias; cómo valida el backend la instancia autorizada y se invalidan pestañas anteriores (requisito acordado en la sección 4) |
| Administración | Qué se mueve, comparte o duplica de `AdminPage` (sección 16, punto 4) |
| Parametrización | Cómo delega SES Central en la versión comercial y cómo se autentican entre sí |
| `ses_global` | Cómo se determina y verifica que un cambio es compatible con los tres componentes (puntos 26 y 27) |
| Esquema | Columnas y tipos de `ses_instancias`; asignación inicial de las empresas existentes |
| Operaciones sin comando existente | **Resuelto en 4B** (20.9): `trasladarEmpresa.mjs` y `distribucionVersiones.mjs` |
| Publicación | **Resuelto en 20.10** (disparo manual, etiqueta Git, permisos y digest). El origen de «Buscar nueva versión» sigue pendiente (etapa 6) |
| Actualización de SES Central | Detalle del procedimiento con los mecanismos existentes (puntos 24 a 27), incluida la recuperación del propio SES Central |
| Corrección durante una distribución | Qué se hace si exige cambiar SES Central o `ses_global`, que se actualizan sin distribución en curso (punto 24) |
| Distribución | **Resuelto en 4B** (20.9): un fallo interrumpe y suspende; una versión distinta requiere nueva aprobación |
| Entorno Docker | **Resuelto en 20.8:** servicios `ses-a` y `ses-b`; `cloudflared` apunta a SES Central (20.7). Queda el nombre `ses-estable.env` del archivo de configuración compartida |
| WebDev | Verificación de compatibilidad (sección 11) |

### 20.4 REEMPLAZADO

| Decisión o propuesta anterior | Reemplazo |
| --- | --- |
| Imágenes construidas en VirtualBox y trasladadas con `docker save` y `docker load` (11/12/2026, secciones 6 y 18.9) | GitHub Actions y GitHub Container Registry; el procedimiento manual queda como contingencia |
| Mecanismo de publicación por elegir (sección 6) | GitHub Actions y GitHub Container Registry |
| Identificador de instancia A/B como propuesta (sección 4) | `instancia_id` y `ses_instancias` |
| SES Central como concepto registrado sin diseño (12/12/2026, sección 4) | Componente independiente en diseño (20.1) |
| Administración Central como aplicación propia, sin relación definida con SES Central (secciones 4 y 5) | Es SES Central, igual que la interfaz del Supervisor (punto 30) |

### 20.5 No tratado en este consenso

Siguen como estaban, sin confirmarse ni reemplazarse: la **actualización general programada** de madrugada (sección 7) y el **paso 4, SES PILOTO coexistente sin enrutamiento** (Roadmap 17).

### 20.6 Primer objetivo: independizar SES Central

**ACORDADO** (alcance aprobado por el propietario el 15/12/2026).

**Objetivo.** Separar SES Central de SES Compras para que se ejecute de forma independiente, reutilizando la autenticación, la administración y los componentes existentes.

**Criterios de aceptación.**

1. SES Central y SES Compras pueden ejecutarse independientemente.
2. El Supervisor puede autenticarse y administrar empresas y usuarios desde SES Central, incluso con SES Compras detenido.
3. Se conservan la autenticación, las sesiones, los permisos y la base `ses_global`.
4. Las operaciones administrativas que dependen de Compras usan su backend e informan su indisponibilidad.
5. SES Compras conserva su funcionamiento comercial.

**Restricciones.** Priorizar reutilización y adaptación; no rediseñar mecanismos que funcionan; **una sola instancia comercial**; sin PILOTO, distribución de versiones, GitHub Actions ni automatización de infraestructura; pruebas proporcionales.

**Implementado, auditado y aprobado funcionalmente por el propietario en VirtualBox (15/12/2026).**

**Auditoría de Codex (15/12/2026, informada por el propietario): favorable, APTA PARA VALIDACIÓN FUNCIONAL EN VIRTUALBOX.** La validación se hizo con un paquete de prueba `--sin-commit` (imagen `ff718a6-sin-commit`), que no debe trasladarse a producción.

- **Proceso propio:** `backend/central.js` (desarrollo: `npm run central`; producción: `scripts/iniciarCentral.mjs`), puerto 3002. Usa sólo `ses_global`; no necesita `DATABASE_URL`.
- **Propio de Central:** activación e ingreso del Supervisor, sesiones, empresas, usuarios, vinculación con WinDev y `/api/status`. Reutiliza los mismos servicios, controladores y rutas (las de empresas y usuarios pasaron a `routes/adminCatalogo.routes.js`, montadas por ambos).
- **Delegado en Compras** (`SES_COMPRAS_URL`): parámetros (catálogo de la versión comercial) y mantenimiento (las peticiones en curso viven en el proceso de Compras). Se reenvía la cookie y Compras autoriza contra la misma `ses_global`. Sin Compras responde 503 `COMPRAS_NO_DISPONIBLE` y la pantalla lo informa.
- **Interfaz:** la misma pantalla de ingreso y de administración, con entrada propia (`frontend/central.html`, `npm run build:central`).
- **Despliegue:** el paquete incluye Central; `compose.yaml` agrega `ses-central` con perfil `central` y versión elegible (`SES_CENTRAL_VERSION`).

**Decisiones de implementación, sujetas a aprobación del propietario.**

- Central **admite sólo el ingreso del Supervisor**; el acceso único de los operadores corresponde al enrutamiento, todavía sin implementar.
- La delegación usa `fetch` de Node. **No decide** la biblioteca ni el mecanismo de enrutamiento (20.3).

**Pendiente.**

- **Paquetes e imágenes independientes** (punto 3 de 20.1): hoy Central y Compras salen del mismo paquete e imagen.
- **SES Compras conserva su pantalla del Supervisor.** Retirarla requiere decisión (punto 30).
- En un mismo nombre de host los dos puertos comparten la cookie `ses_session`: en un mismo navegador, ingresar como Supervisor en Central reemplaza la sesión de un operador, y viceversa.
- Publicación de SES Central por Cloudflare, sin definir: en la VM se accede por túnel SSH.

**Pruebas (15/12/2026).** `sesCentral.test.mjs` 4/4; `sesCentralPostgresReal.test.mjs` (opcional, `SES_CENTRAL_PG_REAL=1`) 1/1, con ambos procesos sobre bases descartables y WinDev simulado; pruebas de backend relacionadas: 155 aprobadas, 23 omitidas (opcionales), sin fallas; frontend 1407/1408 (la falla preexistente de `labo2PieEstructurado`). Paquete de prueba preparado con `--sin-commit`. En el navegador: ingreso, empresas y mantenimiento sin y con Compras. No se repitió la suite completa del backend ni se probó Docker.

**Validación funcional en VirtualBox (15/12/2026), aprobada por el propietario.** Imagen `ff718a6-sin-commit`.

| Comprobado | Resultado |
| --- | --- |
| Construcción de la imagen | correcta |
| Respaldo de `ses_global`, `compras_prueba` (con sus seis PDF) y `compras_prueba_b` | satisfactorio |
| `ses-estable` y `ses-central` | operativos, API en estado `ACTIVO` |
| Empresas y usuarios desde SES Central | se administran |
| Modificar y restaurar una razón social con Compras detenido | satisfactorio |
| Parámetros y Mantenimiento con Compras detenido | avisan la indisponibilidad |
| Desactivar y reactivar el OCR desde Central | efecto comprobado en Compras |
| Anunciar y cancelar un mantenimiento desde Central | la sesión del operador se conservó |
| Consulta de proveedores con Central detenido | 337 proveedores |
| Reiniciar Central e intentar ingresar como `AdminPruebaB` | acceso rechazado |

**No ejercitado en VirtualBox:** no se repitió el ciclo completo de mantenimiento (confirmar y habilitar) desde Central y **no se ejecutaron migraciones** (esta versión no agrega ninguna).

### 20.7 Segundo objetivo: acceso único y enrutamiento (autorizado el 15/12/2026; aprobado el 16/12/2026)

**Estado: alcance aprobado por el propietario.**

**Objetivo.** Todos los usuarios ingresan por una única dirección. SES Central autentica y determina el destino según el rol: el Supervisor, a la administración en SES Central; el usuario empresarial, a SES Compras.

**Criterios de aceptación.**

1. Una única dirección de acceso mediante Cloudflare Tunnel.
2. Se reutilizan la autenticación, las sesiones y los permisos; no hay segunda autenticación.
3. El enrutamiento HTTP está integrado en SES Central y usa la red interna de Docker.
4. Correspondencia correcta entre el frontend y el backend comercial.
5. Funcionan navegación, recarga, API, PDF, imágenes, captura móvil y peticiones prolongadas.
6. Con Compras detenido, Central mantiene su administración e informa la indisponibilidad comercial.
7. Los usuarios empresariales no acceden a funciones exclusivas del Supervisor.

**Restricciones.** Una sola instancia comercial; sin PILOTO, tablas ni migraciones; sin rediseñar autenticación, parametrización ni mantenimiento; sin servidores proxy externos; sin refactorizaciones innecesarias; pruebas proporcionales. No se modifica todavía VirtualBox ni la configuración real de Cloudflare.

**Implementado (15/12/2026; versionado en `9b33a4a`). Auditoría focalizada de Codex: APTA PARA VALIDACIÓN FUNCIONAL EN VIRTUALBOX. Aprobado funcionalmente por el propietario en VirtualBox y con Cloudflare (16/12/2026).** Lo que el dictamen dejaba por comprobar en la VM (PDF e imágenes reales y captura móvil) se verificó: ver la validación al final de esta sección. En una comprobación local en memoria se preservaron el estado `206`, `Content-Disposition` y `Content-Range`, y se verificó que la desconexión después del primer fragmento cierra el flujo hacia Compras.

- **Prefijo `/compras/`.** El frontend de Compras se compila con esa base (API en `/compras/api`). El backend de Compras acepta el prefijo él mismo, así que funciona igual detrás de Central o accediendo directo; una entrada sin prefijo se redirige. Las rutas `/api` en la raíz no cambian (delegación, comprobación de estado). En desarrollo Vite sigue en la raíz.
- **Enrutamiento** (`central/enrutamientoCompras.js`): Central reenvía `/compras/*` a `SES_COMPRAS_URL` en flujo, sin acumular ni limitar la duración; si el navegador abandona, corta hacia Compras. Comprueba el origen y no lo reenvía: **la dirección pública se configura sólo en `SES_CENTRAL_ORIGINS`**.
- **Ingreso único.** Central admite a todos los usuarios con la autenticación existente (incluidas la validación de WinDev y el bloqueo por mantenimiento). El Supervisor queda en Central; el usuario empresarial pasa a `/compras/`. Abrir una pantalla sin sesión, o como Supervisor, lleva al ingreso, conservando la pantalla pedida (sólo rutas de `/compras/`); cerrar sesión desde Compras vuelve al ingreso.
- **Con Compras detenido:** Central sigue administrando; el operador ingresa y ve «SES Compras no está disponible», con reintento y cierre de sesión; la API responde 503 `COMPRAS_NO_DISPONIBLE`.
- **Biblioteca de proxy: evaluada y no adoptada.** Con un único destino fijo, sin WebSocket ni reescritura de contenido, alcanza el módulo HTTP de Node, sin dependencia nueva. Si aparecen varias instancias (ESTABLE y PILOTO) o WebSocket, se reevalúa.
- Reemplaza la decisión provisional de 20.6 de que Central admitiera sólo al Supervisor.

**Publicación (aplicada en la validación del 16/12/2026).** Activar el perfil `central`; en `SES_CENTRAL_ORIGINS`, la dirección local y la pública; cambiar el destino del túnel a `ses-central:3002`; mantener Cloudflare Access para todo el host y comprobar el límite de intentos para `login` y `activar-supervisor` en `/api/auth/` y `/compras/api/auth/`, incluidas las variantes de mayúsculas y barra final que acepta el backend. Detalle en [INSTALACION-DOCKER.md](../../despliegue/INSTALACION-DOCKER.md), sección 15.

**Limitaciones.**

- Si Central se detiene, el acceso público se interrumpe aunque Compras siga en ejecución (queda el acceso directo por túnel SSH). Con Compras detenido, en cambio, Central sigue accesible (verificado).
- El ingreso único se prueba con los frontends compilados: los dos servidores de desarrollo de Vite no se enrutan entre sí.
- Compras conserva su pantalla de ingreso (acceso directo) y la del Supervisor.
- Central y Compras deben provenir del mismo paquete o de versiones compatibles con este prefijo.
- La instalación tradicional (Hostinger), al actualizarse, quedará en `/compras/` con redirección desde la raíz.

**Pruebas (15/12/2026).** `sesCentral.test.mjs` 8/8; `sesCentralPostgresReal.test.mjs` 1/1, con ambos procesos compilados, bases descartables y WinDev simulado; backend relacionado 193 aprobadas, 23 omitidas, sin fallas; frontend: sólo la falla preexistente de `labo2PieEstructurado` (se ajustó una prueba que exigía `BrowserRouter` sin atributos). Paquete de prueba preparado con `--sin-commit`. En el navegador: entrada directa a `/compras/captura`, ingreso del operador, navegación a proveedores, cierre de sesión y Supervisor. No se probó la suite completa del backend, Docker, Cloudflare, un teléfono real, ni PDF e imágenes reales en el navegador (sí el paso binario en flujo).

**Validación funcional en VirtualBox y Cloudflare (16/12/2026), aprobada por el propietario.** Imagen `dd62097-sin-commit` (el commit `dd62097` más los cambios de este objetivo, que aún no estaban en el repositorio); `pruebas.ses-erp.com`.

| Comprobado | Resultado |
| --- | --- |
| Construcción de la imagen `dd62097-sin-commit` | satisfactoria |
| Actualización de `ses-estable` y `ses-central` | satisfactoria, **sin migraciones** |
| Ingreso único del Supervisor y de AdminPruebaB por `localhost:3002` | satisfactorio |
| Navegación, consulta de proveedores, recarga y conservación de la sesión | satisfactorias |
| Carga, visualización y OCR de MaxiConsumo (JPEG) y Trafigura (PDF) | satisfactorios |
| Regla de límite de intentos de Cloudflare ampliada a ambos prefijos (`/api/auth/…` y `/compras/api/auth/…`), con los mismos límites | aplicada |
| Access sobre todo el host y conservación de la validación del JWT | verificados |
| Destino del túnel cambiado a `http://ses-central:3002` | aplicado |
| Ingreso del Supervisor y de AdminPruebaB desde `pruebas.ses-erp.com` | satisfactorio |
| Captura móvil real, visualización y OCR de Nanni A 0056-00121648 (961 KB) | satisfactorios |
| Compras detenido: mensaje de indisponibilidad y administración de Central accesible por Cloudflare | correctos |
| Recuperación de Compras sin reiniciar Central, con sesión y documentos conservados | satisfactoria |

**No ejercitado:** no se repitieron Matching, Review ni la registración comercial, y **no se verificaron peticiones que excedan el límite de lectura de Cloudflare**.

**Pendiente de infraestructura: DNS permanente de la VM Ubuntu.** Durante la validación la VM no resolvía nombres; se corrigió **sólo de forma temporal** con `resolvectl` sobre `enp0s3` usando 8.8.8.8 y 1.1.1.1. El cambio se pierde al reiniciar la VM o la red: hay que configurarlo de forma permanente antes de volver a depender de ella.

**Estado de los objetivos 1 y 2:** el repositorio contiene el primero (`dd62097`); el segundo quedó después versionado en `9b33a4a`. Al cierre de ese objetivo la VM corría una imagen `-sin-commit`: antes de producción hay que construir desde un paquete con commit.

### 20.8 Tercer objetivo: coexistencia de instancias comerciales A/B (autorizado el 16/12/2026)

**Estado: alcance aprobado por el propietario.** Se parte del commit `9b33a4a`.

**Objetivo.** Que dos instancias comerciales con versiones diferentes funcionen simultáneamente, con SES Central como único punto de ingreso, que selecciona el destino según la empresa autenticada.

**Alcance aprobado.**

1. Identificadores permanentes **A** y **B**, y servicios Docker **`ses-a`** y **`ses-b`**, independientes de sus roles ESTABLE/PILOTO.
2. `ses_instancias` e `instancia_id` en `ses_empresas`, conforme al diseño consensuado (20.1, puntos 7 y 8).
3. Asignación inicial de todas las empresas existentes a **A**.
4. Adaptación del enrutamiento HTTP existente para elegir la instancia de la empresa autenticada.
5. Validación, desde cada backend, de que la empresa está autorizada a operar en esa instancia.
6. Delegación de parámetros y mantenimiento hacia la instancia asignada, preservando el control de peticiones en curso.
7. Correspondencia obligatoria entre el frontend y el backend de la misma versión, impidiendo operar desde pestañas antiguas.
8. Un mecanismo **controlado** de asignación para pruebas con bases descartables, **sin habilitar todavía el traslado operativo de empresas**.

**Criterios de aceptación.**

1. Dos instancias comerciales con versiones diferentes pueden coexistir.
2. Cada empresa accede exclusivamente a su instancia desde la dirección única.
3. Se reutilizan la autenticación, las sesiones y los permisos existentes.
4. No es posible operar desde una instancia incorrecta ni desde un frontend incompatible.
5. Los parámetros y el mantenimiento se resuelven en la instancia correspondiente.
6. La indisponibilidad de una instancia no afecta a la otra ni a SES Central.
7. Se preservan los mecanismos comerciales existentes.

**Restricciones.** Se reutiliza el proxy HTTP de Node salvo impedimento técnico justificado. No se duplican PostgreSQL, bases empresariales, autenticación ni Cloudflare. **No se implementan** el traslado operativo de empresas, la distribución de versiones, la aprobación o promoción de PILOTO, GitHub Actions, GHCR ni la automatización administrativa. Sin refactorizaciones innecesarias; esfuerzo y pruebas proporcionales al riesgo. No se interviene todavía sobre VirtualBox, Hostinger ni Cloudflare.

**Implementado (16/12/2026). Aprobado funcionalmente por el propietario en VirtualBox (16/12/2026; ver la validación al final de esta sección). Auditoría de Codex (16/12/2026): NO APTA PARA VALIDACIÓN FUNCIONAL EN VIRTUALBOX, por tres bloqueantes que se corrigieron más abajo. Segunda auditoría: confirma la corrección de los tres; queda un error documental, corregido también (sin nueva auditoría).**

**Decisiones técnicas** (sujetas a aprobación del propietario).

- **Esquema** (migración `20261216000000_instancias_comerciales`, en `ses_global`): tabla `ses_instancias` con dos registros permanentes (`A` ESTABLE y `B` PILOTO; `id` y `rol` con CHECK; `version` y `version_aprobada` nulos, reservados para la distribución) y `ses_empresas.instancia_id` **NOT NULL DEFAULT 'A'** con clave foránea: las empresas existentes quedan en A y el código anterior, que no conoce la columna, sigue funcionando (cambio compatible, punto 27 de 20.1). El rol no se usa todavía.
- **Dirección de cada instancia:** `SES_INSTANCIA_A_URL` y `SES_INSTANCIA_B_URL` en SES Central (`SES_COMPRAS_URL` se acepta como la de A). B es opcional: sin ella sus empresas figuran como no disponibles.
- **Enrutamiento:** `/compras/*` se reenvía a la instancia de la empresa **de la sesión** (consulta de `ses_global` en cada petición, también los archivos). Como la instancia sirve su propio frontend, **frontend y backend siempre son de la misma versión**. Sin sesión, la API y los archivos responden 401 (el ingreso es sólo el de Central); el Supervisor no usa `/compras/`.
- **Validación en cada backend:** con `SES_INSTANCIA_ID` definido (`ses-a` = A, `ses-b` = B), `autenticarRequest` rechaza con 403 `INSTANCIA_INCORRECTA` a una empresa de otra instancia, aun llegando directo. Sin esa variable (instalación tradicional, desarrollo) nada cambia.
- **Frontend de la misma versión, exigido por el backend:** el empaquetador compila el frontend con `VITE_SES_VERSION` (la `version` de `VERSION.json`) y éste la envía en `X-SES-Version` en cada petición; con `SES_INSTANCIA_ID` definido el backend rechaza con 409 `FRONTEND_INCOMPATIBLE` toda petición comercial sin la suya (se exceptúan `/api/status` y `/api/admin`, que usa Central entre servidores). Una pestaña antigua se recarga sola, una vez cada 30 segundos como máximo, y toma la pantalla de su instancia. Se **conserva** el mecanismo existente de recarga por cambio de versión en el estado de mantenimiento.
- **Parámetros y mantenimiento:** Central consulta la instancia de **cada empresa** (el registro de peticiones en curso es de cada proceso). El listado combina las filas de cada instancia; las empresas de una instancia caída figuran como `NO_DISPONIBLE`, sin acciones, y no ocultan a las demás. El anuncio general sólo marca filas de `ses_global`, así que lo hace cualquier instancia en ejecución; el control de peticiones en curso sigue siendo por empresa, en su instancia.
- **Asignación controlada:** `scripts/asignarInstancia.mjs --empresa <id> --instancia <A|B> [--execute]`. Sin `--execute` sólo informa; **sólo asigna una empresa inactiva**. No migra su base, no revisa su compatibilidad con la versión ni cierra sesiones: no es el traslado operativo, que sigue sin habilitar. La empresa nueva se crea siempre en A.
- **Docker:** `ses-estable` pasa a `ses-a` (versión en `SES_A_VERSION`; se acepta `SES_ESTABLE_VERSION` mientras tanto); `ses-b` arranca con el perfil `instancia-b` (`SES_B_VERSION`, puerto local 3003). Comparten PostgreSQL, documentos y el archivo de configuración, que conserva el nombre `ses-estable.env` para no tocar las configuraciones existentes (renombrarlo queda pendiente). El servicio `mantenimiento` usa la imagen de A.
- **Proxy:** se reutiliza el módulo HTTP de Node; no hubo impedimento técnico.

**Limitaciones.**

- **No hay traslado operativo:** cambiar de instancia una empresa activa, migrar su base y mover sus sesiones y reservas es de un objetivo posterior. Tampoco hay distribución, aprobación ni promoción: los roles no tienen efecto.
- **Un cambio de instancia de una empresa deja abiertas las sesiones** de ella, que Central dirige a la nueva instancia en la petición siguiente; con la asignación sólo permitida para empresas inactivas no ocurre.
- Los scripts de mantenimiento (migraciones, respaldos) usan la imagen de A: para una base de la instancia B hay que correrlos con la versión de B (ver compose).
- Una instancia sin la migración de `ses_global` no puede arrancar con `SES_INSTANCIA_ID` (leería una columna inexistente): **migrar `ses_global` antes de actualizar** las instancias y Central.
- La pantalla de ingreso única sigue siendo la de Central; la actualización de Central y `ses_global` sigue las reglas de 20.1.
- La administración de empresas de Central no muestra todavía la instancia asignada (sí el listado de mantenimiento, por la API).

**Pruebas (16/12/2026).** `sesCentral.test.mjs` 14/14 (enrutamiento por instancia, instancia caída, delegación por empresa, validación del backend, versión del frontend, asignación); `sesCentralPostgresReal.test.mjs` 1/1 con Central y **dos instancias de versiones distintas** (copias del backend con su propio `VERSION.json` y frontend) sobre tres bases descartables y WinDev simulado: asignación por el script, pantallas de cada instancia, rechazo de pestañas antiguas y de instancia incorrecta, parámetros, mantenimiento completo en B con A en uso, caída de A y de B por separado; frontend `versionFrontend.test.mjs`; backend completo 2820 aprobadas, 20 fallas **preexistentes y ajenas** (15 reproducidas en una copia limpia de `9b33a4a`; las otras, un módulo que ya no existe en `contingenciaReview`), 127 omitidas; frontend, sólo la falla preexistente de `labo2PieEstructurado`. Se ajustó una prueba que fijaba la forma interna de la sesión (`authMiddleware`). Paquete de prueba `--sin-commit` preparado. No se probó Docker, la migración sobre una base con datos reales, ni Cloudflare.

**Corrección de auditoría (16/12/2026).** Dictamen de Codex: **NO APTA PARA VALIDACIÓN FUNCIONAL EN VIRTUALBOX**. Se corrigieron exclusivamente los tres bloqueantes; no se cambió la arquitectura ni se agregó funcionalidad.

1. **Las operaciones administrativas no validaban la instancia.** Un Supervisor podía pedir a una instancia ajena parámetros o mantenimiento de una empresa: esa instancia abría su base y, para el mantenimiento, **confirmaba «lista»** consultando un registro de peticiones que no era el de la empresa. *Corrección:* `middleware/exigirEmpresaDeInstancia.js`, montado en `/api/admin/empresas/:empresaId/parametros` y `/api/admin/mantenimiento/:empresaId` **antes** de los routers que registran la petición y abren la base; responde 403 `INSTANCIA_INCORRECTA`. Inexistente o con identificador inválido sigue su camino (404); sin `SES_INSTANCIA_ID` no actúa. El listado y el anuncio general no se limitan: sólo leen o marcan `ses_global`, y Central usa de cada fila la de su instancia.
2. **Una instancia con HTTP 503 (u otro 5xx) inutilizaba el listado y el anuncio general.** Sólo se tenía en cuenta la falta de conexión. *Corrección:* en `delegacionInstancias.js` un 5xx se trata como no disponible, igual que una caída: sus empresas figuran `NO_DISPONIBLE` y las demás se muestran; el anuncio general pasa a la siguiente instancia. Un 4xx (sesión o pedido) sigue valiendo para todo el listado, y una operación sobre una empresa informa la respuesta de su instancia.
3. **Compose no permitía usar sólo A.** `SES_B_VERSION` era obligatoria (`:?`) y Compose evalúa las variables de todos los servicios, también de los de un perfil inactivo. *Corrección:* `ses-b` usa un valor por defecto (la imagen `definir-SES_B_VERSION`, que no existe y hace fallar el arranque si se activa el perfil sin definirla); `compose.ejemplo.env` y la guía indican dejarla vacía para usar sólo A.

**Verificación de la migración de `ses_global`** (`migracionInstanciasPostgresReal.test.mjs`, opcional con `SES_CENTRAL_PG_REAL=1`): sobre una base descartable migrada hasta la versión anterior y **poblada** (dos empresas, una inactiva; dos usuarios, uno con vínculo WinDev; una sesión) se aplicó la migración nueva. Se conservaron todas las filas sin cambios, las empresas (también la inactiva) quedaron en A, `ses_instancias` tiene A ESTABLE y B PILOTO, una inserción con la forma del código anterior queda en A, y no se admite otro identificador.

**Procedimiento de validación con dos versiones distintas:** en la guía Docker, sección «Validar dos versiones distintas». Exige comprobar que los `VERSION.json` difieran: dos paquetes del mismo commit o dos `--sin-commit` dan el mismo identificador. También se corrigió allí el orden de la actualización (la imagen nueva debe existir antes de migrar `ses_global`).

**Pruebas de la corrección (16/12/2026).** `sesCentral.test.mjs` 17/17 (tres pruebas nuevas, una por hallazgo, incluidos el orden de montaje de las rutas y el contenido de Compose); `sesCentralPostgresReal.test.mjs` 1/1 ampliada (con dos procesos reales, una instancia ajena rechaza con 403 parámetros, anuncio, confirmación y cancelación de una empresa que no es suya y no la modifica); `migracionInstanciasPostgresReal.test.mjs` 1/1. Bases descartables eliminadas. No se repitieron las suites completas. **Docker no está instalado en este equipo:** el Compose se verificó por lectura y prueba estática, no con `docker compose config`; queda para la VM.

**Segunda auditoría de Codex (16/12/2026, informada por el propietario).** Confirma que los **tres bloqueantes originales están corregidos**. Deja **un solo error documental** en `INSTALACION-DOCKER.md`: el procedimiento de actualización detenía `ses-estable` y `ses-central` **después** de copiar el `compose.yaml` nuevo, en el que `ses-estable` pasa a llamarse `ses-a`, de modo que el comando habría apuntado a un servicio inexistente.

**Corrección documental (16/12/2026).** Sin cambios de código ni nuevas suites. La secuencia de la guía quedó así: (1) construir la imagen y guardar copias de `compose.yaml` y `.env`; (2) **detener y respaldar con el Compose anterior**, conservando los respaldos previos; (3) poner el Compose y el `.env` nuevos; (4) **migrar `ses_global` con la imagen nueva** (`mantenimiento` ya usa `SES_A_VERSION`), con el respaldo previo propio del script; (5) `up -d --remove-orphans`. Se agregó el procedimiento para volver atrás (restaurar las copias; la migración es compatible con el código anterior). Se verificó por lectura que ningún paso nombra `ses-estable` después de reemplazar el Compose, salvo la explicación del cambio.

**Validación funcional en VirtualBox y Cloudflare (16/12/2026), aprobada por el propietario.** Ejecutada manualmente por el propietario. Imágenes `9b33a4a-sin-commit` (A) y `ses-prueba-b-sin-commit` (B): **el mismo código**, con identificadores de versión distintos (la segunda, mediante una etiqueta Git temporal, ya eliminada).

| Comprobado en la VM | Resultado |
| --- | --- |
| Construcción de las dos imágenes e identificador de cada una, también en el frontend compilado | satisfactoria; identificadores distintos |
| Respaldo de `ses_global`, `compras_prueba` (6 documentos) y `compras_prueba_b` (3 documentos) | satisfactorio |
| Detención de los servicios anteriores antes de reemplazar Compose | realizada |
| `docker compose config` con ambas instancias habilitadas | satisfactorio |
| Migración de `ses_global` | correcta; ambas empresas conservadas y asignadas inicialmente a A |
| Arranque de los cinco servicios | satisfactorio |
| Empresa de Prueba B: desactivación, asignación controlada a B y reactivación | satisfactorias |
| AdminPrueba y AdminPruebaB a la vez por Cloudflare | satisfactorio; las respuestas de mantenimiento informan la versión respectiva |
| Documentos | se conservan los 6 de A y los 3 de B |
| Detención y recuperación de cada instancia por separado | satisfactorias; las sesiones se conservaron |
| Anuncio de mantenimiento de B desde Central | A no se vio afectada |
| Consulta de parámetros de B desde Central | satisfactoria |
| Sesión válida de B con `x-ses-version` de A | rechazada con `FRONTEND_INCOMPATIBLE` |

**No ejercitado en la VM:** el ciclo completo de mantenimiento (confirmar, actualizar y habilitar), la recarga automática de una pestaña antigua y el **traslado operativo de empresas activas** (que sigue sin implementarse; la asignación a B se hizo con la empresa inactiva).

**Cubierto por pruebas automatizadas en desarrollo y no ejercitado en la VM:** el rechazo `INSTANCIA_INCORRECTA`, incluidas las operaciones de Supervisor sobre una instancia ajena; el mantenimiento completo en B con A en uso; y el tratamiento de una instancia que responde 5xx (detalle en los párrafos de pruebas anteriores).

**Estado al cierre de esta sección.** El tercer objetivo está **implementado, auditado dos veces y aprobado funcionalmente en VirtualBox** (16/12/2026). Las imágenes validadas son `-sin-commit`: antes de producción hay que construir desde un paquete con commit. Sigue sin habilitar el traslado operativo de empresas, la distribución de versiones, la aprobación y promoción de PILOTO y la automatización.

### 20.9 Cuarto objetivo: distribución de versiones (microobjetivos 4A y 4B)

| Microobjetivo | Contenido | Estado |
| --- | --- | --- |
| **4A – Actualización individual de una empresa** | Actualizar una empresa activa y trasladarla a la instancia comercial de destino sin interrumpir a las demás | **Validado en VirtualBox y cerrado (17/12/2026)** |
| **4B – Distribución** | Selección y aprobación de PILOTO, distribución progresiva y promoción a ESTABLE (20.1, puntos 8 a 13) | **Validado en VirtualBox y cerrado (17/12/2026)**; ver «4B», al final de la sección |

**4A: objetivo.** Actualizar una empresa activa y trasladarla a la instancia comercial de destino sin interrumpir las operaciones de las demás empresas. Parte del commit `dcd7a06`.

**Procedimiento aprobado.**

1. Anunciar el mantenimiento de la empresa.
2. Bloquear nuevas operaciones y esperar la finalización de las admitidas.
3. Confirmar su disponibilidad para mantenimiento.
4. Respaldar su base y documentos.
5. Ejecutar las migraciones e inicializar los parámetros con la versión de destino.
6. Verificar el resultado de la actualización.
7. Cambiar la instancia asignada, con la empresa todavía bloqueada.
8. Habilitarla desde la instancia destino, reutilizando la revocación de sesiones y la liberación de reservas existentes.

**Criterios de aceptación.**

- Se reutilizan los mecanismos de mantenimiento, respaldo, migración, parametrización y enrutamiento existentes.
- No se puede trasladar una empresa activa sin mantenimiento confirmado y actualización verificada.
- Ninguna petición de la instancia anterior puede operar después del traslado.
- La empresa permanece bloqueada ante cualquier fallo del procedimiento.
- Se conservan sus datos, documentos y parámetros existentes.
- Las demás empresas siguen operando con normalidad.
- El procedimiento se verifica con dos instancias y bases descartables.

**Restricciones.** Comandos y scripts reutilizables después en la etapa 6; sin automatizaciones provisionales ni interfaces nuevas; sin 4B; sin recuperación automática; se preservan los procedimientos anteriores de mantenimiento y actualización; sin refactorizaciones ni pruebas generales innecesarias. Sin intervención sobre VirtualBox, Hostinger ni Cloudflare.

**4A: implementación (16/12/2026; validada y cerrada el 17/12/2026).** Sin cambios de esquema; el único cambio de interfaz es que Mantenimiento deja de ofrecer Cancelar después de iniciado un traslado.

| Paso | Quién lo hace |
| --- | --- |
| 1 a 3 (anunciar, bloquear y esperar, confirmar) | SES Central, como hasta ahora; los resuelve la instancia de origen |
| 4 a 7 (respaldar, migrar y parametrizar, verificar, cambiar la instancia) | `scripts/trasladarEmpresa.mjs --database <base> --instancia <A\|B> [--execute --confirm-database <base>]`, ejecutado **con la imagen de la versión destino** |
| 8 (habilitar) | SES Central; lo resuelve la instancia destino |

*La descripción que sigue incorpora las correcciones de la auditoría (al final de la sección).*

El comando usa los procedimientos existentes de actualización y respaldo (`actualizacionBasesService.js`) y de parámetros. Sin `--execute` sólo informa el plan. Exige empresa activa, asignada a otra instancia y **confirmada** para mantenimiento. Al ejecutar **retira primero la confirmación** y, antes de respaldar o migrar, comprueba que origen y destino estén en ejecución con las protecciones de traslado y que el destino tenga **la misma versión** que el comando. Después verifica que no queden migraciones pendientes y que los parámetros sean consistentes, y recién entonces cambia `instancia_id` y devuelve la confirmación. La empresa permanece bloqueada en todos los casos.

**Cancelar después de iniciado un traslado** (decisión consensuada del propietario, 16/12/2026): una vez iniciado efectivamente el traslado, el mantenimiento **no se puede cancelar**, aunque el traslado falle. La empresa sigue bloqueada y hace falta una nueva confirmación del Supervisor para habilitarla o reintentar. Antes de habilitar se sigue verificando que la base sea compatible. Donde no se inició un traslado, Cancelar funciona como siempre.

**Decisiones técnicas** (tomadas al implementar; aprobadas con el cierre de 4A, 17/12/2026):

1. **Un solo comando para los pasos 4 a 7**, para que el traslado no pueda separarse de la actualización verificada y sirva después a la etapa 6.
2. **Confirmación retirada al empezar** (se graba en `ses_global` de inmediato) y **cerrojo por empresa** (de transacción, se libera aunque el proceso muera) mientras corre el comando. Habilitar se rechaza porque la empresa no está confirmada; confirmar, cancelar y otro traslado se rechazan por el cerrojo (`TRASLADO_EN_CURSO`), sin quedar en espera.
3. **Siempre hay un respaldo previo**, también cuando no hay migraciones ni parámetros que aplicar.
4. **Compuerta por instancia:** además de la autenticación, las dos compuertas que abren la base de una empresa (operador y Supervisor) rechazan con `INSTANCIA_INCORRECTA`. Cubre una petición autenticada en el origen antes del traslado y demorada hasta después de habilitar.
5. **Desbloqueo protegido** (sólo con `SES_INSTANCIA_ID`): habilitar, confirmar y cancelar los resuelve únicamente la instancia asignada (`INSTANCIA_INCORRECTA`), sobre la fila que usa la operación y con la escritura condicionada a esa instancia. Habilitar, y cancelar cuando la empresa ya está bloqueada, rechazan además una base cuyas migraciones no coinciden con las de la versión (`BASE_NO_ACTUALIZADA`) y cierran sus conexiones, para permitir restaurarla. No comprueban los parámetros: un valor inválido dejaría la empresa bloqueada sin forma de corregirlo.
6. `GET /api/status` de cada instancia informa `instancia`, `version` y `proteccionesTraslado`. Este último identifica las garantías del código, no la versión comercial (`PROTECCIONES_TRASLADO`).
7. En Compose, el servicio `mantenimiento` recibe `SES_INSTANCIA_A_URL` y `SES_INSTANCIA_B_URL`; la versión destino se elige con `SES_A_VERSION=<versión>` al ejecutar el comando (ver `despliegue/INSTALACION-DOCKER.md`).
8. **Marca persistente sin cambios de esquema:** al retirar la confirmación, el traslado reemplaza en `ses_global` la hora de bloqueo (`mantenimiento_bloqueo_desde`) por una marca fija (`BLOQUEO_POR_TRASLADO`, 1970-01-01). La empresa figura bloqueada como antes; cancelar la rechaza (`TRASLADO_INICIADO`) y escribe condicionada a la hora que leyó. La marca se borra al habilitar. Se pierde la hora de bloqueo anunciada, que no se usa en ninguna pantalla ni regla. La lista de mantenimiento informa `trasladoIniciado`. `PROTECCIONES_TRASLADO` pasa a **2**: una imagen sin esta regla, que permitiría cancelar, no traslada.

**Ante un fallo** la empresa queda bloqueada, asignada al origen y, si el comando llegó a ejecutarse, **sin confirmar** y sin posibilidad de cancelar; el informe indica el respaldo. Nada la desbloquea sin una nueva decisión del Supervisor. La recuperación es manual: **confirmar de nuevo** y luego repetir, o restaurar con `restaurarBase.mjs`, o habilitar en el origen (que verifica la base).

**Pruebas (16/12/2026), en desarrollo con PostgreSQL 17 y bases descartables:**

- `sesCentralPostgresReal.test.mjs` (2/2): dos instancias como procesos separados, con versiones distintas; B trae una migración adicional. Conserva el traslado y la migración reales (conservación de documento, PDF y parámetros, reposición del faltante, la otra empresa operando, restauración tras una migración fallida y habilitación desde B) e incorpora los escenarios de la auditoría.
- `sesCentral.test.mjs` y `contextoEmpresa.test.mjs` (26/26); mantenimiento (con PostgreSQL real), parametrización y estado (47/47).
- Antes de la auditoría, otras pruebas relacionadas: 286, con 275 correctas, 8 omitidas y **3 fallas anteriores a 4A** (aislamiento en PostgreSQL real de Comprobantes, Proveedores y Remitos: «The column `existe` does not exist»), reproducidas en una copia limpia de `dcd7a06`. Informadas, no corregidas. No se repitieron.

**Limitaciones.**

- La reserva de documentos liberada al habilitar no se ejercitó en la prueba de dos instancias ni en la VM (usa el mecanismo ya probado de la etapa 4). Lo validado en Docker y VirtualBox, y lo que no, se detalla al final de la sección.
- **Origen y destino** tienen que ejecutar imágenes construidas con estas correcciones; si no, el comando no traslada.
- Las protecciones se comprueban al empezar. Reemplazar después una instancia por una imagen anterior las pierde.
- La verificación es de migraciones y parámetros; no comprueba el funcionamiento comercial de la versión destino.
- Un rechazo al ejecutar, posterior a las comprobaciones de la empresa (por ejemplo, destino detenido), también cuenta como traslado iniciado: retira la confirmación e impide cancelar. El plan, sin `--execute`, detecta esos casos sin cambiar nada.
- Si el comando falla después de migrar, repetirlo genera otro respaldo, ya migrado; el anterior a la actualización es el del primer intento.
- Una vez habilitada en el destino, restaurar el respaldo previo pierde lo registrado después.
- `asignarInstancia.mjs` (empresas inactivas, pruebas) sigue sin migrar ni verificar.
- Los cambios de `ses_global` que traiga una versión se aplican aparte, como antes.

#### Auditoría de 4A (16/12/2026)

**Dictamen de Codex:** NO APTA PARA VALIDACIÓN FUNCIONAL EN VIRTUALBOX, con tres bloqueantes. El propietario autorizó corregir exclusivamente esos tres.

| Bloqueante | Corrección | Regresión |
| --- | --- | --- |
| 1. Una habilitación pedida antes o durante un traslado podía desbloquear la empresa si éste fallaba | El traslado retira la confirmación al empezar y sólo la devuelve al terminar bien; confirmar y cancelar se rechazan mientras corre | Traslado fallido sin cambio de esquema, con habilitación demorada desde antes y peticiones de habilitar, confirmar, cancelar y trasladar durante el proceso |
| 2. La habilitación podía ejecutarse desde una instancia que ya no era la asignada | La instancia se comprueba en la operación misma (también en confirmar y cancelar) | Peticiones tardías de la instancia anterior tras el traslado, con el mismo esquema |
| 3. No se exigía que origen y destino tuvieran las protecciones de 4A | El comando consulta a ambas instancias y exige `proteccionesTraslado`, sin exigir la misma versión comercial | Origen sin informar instancia, origen y destino sin protecciones: sin respaldo, migración ni cambio de instancia |

**Decisión reemplazada:** la primera implementación dejaba tomada la fila de la empresa y hacía esperar a la habilitación, lo que permitía que se aplicara después de un fallo.

**Resultado:** las pruebas anteriores pasan. Además, en una copia descartable se quitó cada protección por separado y la prueba integrada falló en los tres casos (en el primero, ya en la comprobación de que la confirmación queda retirada). También se corrigió en el comando un aborto de Node en Windows al salir después de consultar una instancia (`process.exit`).

**Segunda revisión de Codex (16/12/2026):** confirmó las tres correcciones anteriores y dejó **un único bloqueante**: una cancelación enviada durante el traslado y recibida después de un fallo se trataba como nueva y podía desbloquear la empresa. El propietario aprobó la regla de no permitir cancelar una vez iniciado el traslado (arriba, y decisión 8).

- **Regresión:** se envía Cancelar a SES Central a medio transmitir durante un traslado que falla en el respaldo, con la base todavía compatible con el origen, y se completa después del fallo: `409 TRASLADO_INICIADO` y la empresa sigue bloqueada. Con la restricción quitada a propósito, la misma petición responde `200` y la desbloquea.
- **Resultados (16/12/2026):** `sesCentralPostgresReal.test.mjs` 2/2 (dos corridas seguidas); `sesCentral.test.mjs` y `contextoEmpresa.test.mjs` 26/26; mantenimiento, con PostgreSQL real, 21/21; estado de mantenimiento del frontend 4/4. La pantalla se comprobó en el navegador con datos simulados: sin Cancelar tras un traslado, con Cancelar en los demás.

**Decisión del propietario (16/12/2026):** acepta las correcciones y las pruebas de 4A; **no se requiere otra auditoría de Codex**. Pendiente: la validación funcional en VirtualBox, con los paquetes `dcd7a06-sin-commit` (A) y `ses-4a-b-sin-commit` (B), ambos con `PROTECCIONES_TRASLADO = 2`.

#### Validación en VirtualBox y cierre de 4A (17/12/2026)

Validación funcional ejecutada por el propietario en la VM existente, que el propietario da por satisfactoria.

| Comprobado en VirtualBox | Resultado |
| --- | --- |
| Instalación de `dcd7a06-sin-commit` (A) y `ses-4a-b-sin-commit` (B) | Ambas informan `proteccionesTraslado: 2` |
| Respaldo de las tres bases | Satisfactorio, con los 6 documentos de A y los 3 de B |
| Actualización de la infraestructura | Sin migraciones pendientes |
| Mantenimiento individual de Empresa de Prueba B | Realizado |
| Traslado de B a A con la instancia destino A detenida | El fallo se informó correctamente |
| Estado tras el fallo | La empresa siguió bloqueada y desapareció la acción **Cancelar** |
| Recuperación de A, nueva confirmación y traslado | Respaldo previo y resultado `TRASLADADA`, sin migraciones ni parámetros nuevos necesarios |
| Habilitación desde SES Central | Satisfactoria; ambas empresas quedaron operativas |

**Sin comprobar:** no se aportaron evidencias del último reingreso de los operadores ni de la versión que recibió AdminPruebaB después del traslado.

**Comprobado sólo por pruebas automatizadas en desarrollo** (no ejercitado en la VM): traslado con migraciones o parámetros pendientes; migración fallida y restauración; Cancelar recibido después de un traslado fallido; habilitación, confirmación y cancelación tardías desde la instancia anterior (`INSTANCIA_INCORRECTA`); rechazo de una base incompatible (`BASE_NO_ACTUALIZADA`) y de instancias sin las protecciones.

**Estado al cierre.** 4A está **cerrado**. La VM quedó con `ses-a` en `dcd7a06-sin-commit`, `ses-b` en `ses-4a-b-sin-commit` y Empresa de Prueba B atendida por A. Las imágenes validadas son `-sin-commit`: antes de producción hay que construir desde un paquete con commit. 4B seguía entonces sin autorización.

#### 4B: ciclo de distribución de versiones — alcance aprobado (17/12/2026)

**Estado: decisión consensuada del propietario**, registrada antes de implementar. Parte del commit `98c78a4`.

**Objetivo.** Completar el ciclo de instalación, validación piloto, aprobación, distribución progresiva y promoción de una versión comercial de SES.

**Alcance.**

- Registrar las versiones instaladas en las instancias A/B, verificando la versión realmente ejecutada.
- Gestionar los roles intercambiables ESTABLE y PILOTO.
- Seleccionar y persistir la empresa piloto, sin permitir sustituirla una vez iniciada su actualización.
- Impedir la incorporación de otras empresas a PILOTO antes de la aprobación expresa de la versión exacta.
- Permitir aprobar y suspender la distribución. Una versión corregida requiere nueva aprobación.
- Distribuir individualmente, por selección de empresas o en su totalidad, siempre secuencialmente.
- Interrumpir la distribución ante un fallo, preservando las actualizaciones exitosas.
- Promover PILOTO a ESTABLE cuando todas las empresas activas estén correctamente actualizadas, dejando disponible la instancia anterior.
- Asignar las empresas nuevas a la instancia ESTABLE vigente.
- Exigir la actualización y verificación de las empresas inactivas antes de reactivarlas.

**Criterios técnicos.** Reutilizar `ses_instancias` (`version`, `version_aprobada`), la asignación empresarial y `trasladarEmpresa.mjs` (4A). Sólo la persistencia adicional imprescindible para identificar la empresa piloto. Servicios y comandos reutilizables en la etapa 6. Sin otro mecanismo de actualización, mantenimiento, respaldo, migración o recuperación.

**Criterios de aceptación** (ciclo completo con dos instancias y empresas de prueba): registro de versiones y selección de piloto; actualización de la piloto; rechazo de la distribución sin aprobación; aprobación y distribución progresiva; suspensión de nuevas incorporaciones ante un fallo; promoción de PILOTO a ESTABLE; asignación de las empresas nuevas y reactivación controlada de las inactivas.

**Restricciones.** Regla rectora de robustez, recuperación y finalización (`AGENTS.md`, sección 8); sin repetir las pruebas de infraestructura y traslado ya validadas; sin interfaces administrativas nuevas, programación automática, GitHub Actions ni GHCR; sin tablas de historial, colas ni motores de distribución; sin intervenir sobre VirtualBox, Hostinger ni Cloudflare.

**4B: implementación (17/12/2026; validada y cerrada el mismo día).**

| Paso | Cómo se hace |
| --- | --- |
| Instalar la versión en la instancia PILOTO | Como hasta ahora (imagen y `SES_A_VERSION` / `SES_B_VERSION`) |
| Registrar versiones | `distribucionVersiones.mjs registrar`: consulta `/api/status` y guarda la versión que cada instancia ejecuta |
| Elegir la piloto | `… piloto --empresa <id>` (activa y en ESTABLE) |
| Actualizar la piloto | Mantenimiento desde SES Central; `… distribuir --empresa <id>` o `trasladarEmpresa.mjs`; habilitar |
| Aprobar o suspender | `… aprobar --version <versión>` / `… suspender` |
| Distribuir | Anunciar y confirmar cada empresa desde SES Central; `… distribuir --empresa <id>… \| --todas`; habilitar |
| Promover | `… promover`: intercambia los roles de A y B |
| Reactivar una inactiva | `trasladarEmpresa.mjs` hacia ESTABLE (sin mantenimiento) y reactivar desde SES Central |

Sin `--execute` cada acción comprueba e informa sin modificar. Los comandos están en `despliegue/INSTALACION-DOCKER.md`.

**Decisiones técnicas** (tomadas al implementar; **aprobadas por el propietario el 17/12/2026**):

1. **Persistencia:** migración de `ses_global` con dos columnas en `ses_instancias`: `empresa_piloto_id` y `piloto_iniciado_en`. La segunda evita sustituir la piloto después de un intento fallido y habilitado en el origen. Compatible con el código anterior.
2. **Aprobación:** `version_aprobada` se guarda en la instancia PILOTO y se compara con la registrada, la ejecutada y la del comando. Registrar una versión distinta la borra.
3. **La regla de incorporación está en el traslado**, no sólo en la distribución: `trasladarEmpresa.mjs` tampoco la saltea. A PILOTO entra la empresa piloto o, con la versión aprobada, cualquiera.
4. **Suspensión automática:** si falla un traslado ya iniciado de una empresa que no es la piloto, se retira la aprobación. Reanudar exige aprobar de nuevo.
5. **Distribución:** no anuncia, confirma ni habilita. Antes de tocar ninguna exige que todas las elegidas estén confirmadas; traslada de a una (con un cerrojo que impide dos a la vez) y se detiene en el primer fallo. Las pendientes quedan confirmadas: se pueden cancelar.
6. **Promoción:** exige la versión aprobada y ejecutándose, y todas las activas en PILOTO, habilitadas y con la base verificada. Borra piloto y aprobación.
7. **Inactivas:** se actualizan con el mismo traslado, sin mantenimiento y sólo hacia ESTABLE (también si ya están asignadas a ella). Con instancias A/B, SES Central delega la reactivación en la instancia de la empresa, que exige ser ESTABLE y que la base tenga sus migraciones y parámetros.
8. **Empresas nuevas:** se asignan a la instancia ESTABLE vigente.

**Pruebas (17/12/2026), en desarrollo con PostgreSQL 17 y bases descartables:**

- `distribucionVersionesPostgresReal.test.mjs` (1/1): Central y dos instancias como procesos separados; B trae una migración adicional. Recorre los criterios de aceptación con el comando real: registro, piloto, rechazo sin aprobación, aprobación y su pérdida al cambiar la versión, distribución con un fallo (queda una actualizada, una fallida y una pendiente, y se suspende), reanudación, promoción, empresa nueva y reactivación de dos inactivas.
- `sesCentralPostgresReal.test.mjs` (2/2): se ajustó su preparación, porque el traslado a PILOTO exige ahora piloto o aprobación, y una expresión esperada.
- `adminService`, `adminController`, `adminMiddleware`, `sesCentral` y `contextoEmpresa`: 77/77.

**Limitaciones.**

- En Docker y VirtualBox sólo se validó el ciclo funcional; lo comprobado y lo que no, al final de la sección.
- SES Central y las dos instancias tienen que ejecutar imágenes con 4B: la verificación al reactivar está en el backend de la instancia.
- No hay comando para abandonar una distribución ni para cambiar una piloto ya iniciada: el ciclo termina al promover.
- Corregir la versión PILOTO con empresas ya asignadas usa los procedimientos existentes (mantenimiento, `actualizarEmpresa.mjs`, habilitar); no se ejercitó.
- La promoción verifica migraciones y parámetros, no el funcionamiento comercial.
- La base de una empresa nueva se sigue preparando a mano, con la versión ESTABLE.

**Descartar definitivamente una versión PILOTO** (con los mecanismos existentes; no ejercitado). Primero `suspender --execute`. Para cada empresa que ya está en PILOTO, con mantenimiento anunciado y confirmado:

| Situación | Cómo vuelve a ESTABLE |
| --- | --- |
| La versión no agregó migraciones de empresa | `trasladarEmpresa.mjs` hacia ESTABLE, con la imagen ESTABLE, y habilitar. No se pierden datos |
| Agregó migraciones y la empresa no operó después | `restaurarBase.mjs` con el respaldo previo al traslado, luego `trasladarEmpresa.mjs` hacia ESTABLE y habilitar |
| Agregó migraciones y la empresa ya operó | No hay vuelta sin perder lo registrado: se corrige hacia adelante (sección 10) |

La piloto ya iniciada **queda fijada** en `ses_instancias`: ningún comando la libera, así que la versión siguiente se valida con la misma empresa. Cambiarla exigiría una modificación manual de `ses_global`, que no es un mecanismo previsto.

**Paquetes para VirtualBox (17/12/2026):** `ses-4b-a-sin-commit` (A y SES Central) y `ses-4b-b-sin-commit` (B), con el mismo código. `SES_CENTRAL_VERSION` se fija explícitamente. La validación se limita al ciclo funcional (registrar, piloto, actualizarla, rechazo sin aprobación, aprobar, distribuir y promover), sin repetir las pruebas de fallos, respaldos, migraciones de empresa ni concurrencia. Procedimiento en `despliegue/INSTALACION-DOCKER.md`.

#### Validación en VirtualBox y cierre de 4B (17/12/2026)

Validación funcional ejecutada por el propietario en la VM existente, que el propietario da por satisfactoria.

| Comprobado en VirtualBox | Resultado |
| --- | --- |
| Instalación de `ses-4b-a-sin-commit` (A) y `ses-4b-b-sin-commit` (B) | Correcta, con `SES_CENTRAL_VERSION` fijada explícitamente en la versión A |
| Respaldo de `ses_global` | `/datos/respaldos/ses_global_20261217T033412Z.dump` |
| Migración `20261217000000_distribucion_versiones` | Exitosa |
| Registro de versiones | Las dos registradas |
| Empresa de Prueba B como piloto | Elegida, trasladada, habilitada y con reingreso, con sus 3 documentos |
| Distribución a SES Empresa de Prueba antes de aprobar | Rechazada |
| Aprobación de `ses-4b-b-sin-commit` | Expresa |
| Distribución restante | `COMPLETA` |
| Promoción | Exitosa, con 2 empresas activas verificadas |
| Estado final | B ESTABLE y A PILOTO; las dos empresas activas en B y sin mantenimiento; selección de piloto y aprobación del ciclo reiniciadas |

**Sin comprobar:** no se aportó la captura del último reingreso de AdminPrueba ni de sus 6 documentos después de la distribución.

**Comprobado sólo por pruebas automatizadas en desarrollo** (no ejercitado en la VM): interrupción de la distribución ante un fallo y suspensión automática; rechazo por el traslado individual; pérdida de la aprobación al cambiar la versión; imposibilidad de sustituir una piloto iniciada; rechazo de la promoción con una empresa en mantenimiento; alta de una empresa nueva en ESTABLE y reactivación controlada de empresas inactivas.

**Estado al cierre.** 4B está **cerrado**. En la VM, A (PILOTO) ejecuta `ses-4b-a-sin-commit`, B (ESTABLE) `ses-4b-b-sin-commit` y SES Central `ses-4b-a-sin-commit`. El servicio `mantenimiento` usa por defecto la imagen de A, que ahora es PILOTO: para operar bases de empresas, indicar la versión ESTABLE con `SES_A_VERSION` en el comando. Se conservan las limitaciones de arriba. Las imágenes validadas son `-sin-commit`: antes de producción hay que construir desde un paquete con commit. El resto de la etapa 5 sigue sin autorización.

### 20.10 Quinto objetivo: publicación de imágenes con GitHub Actions y GHCR

**Diseño y alcance aprobados por el propietario (17/12/2026)** — decisión consensuada. Parte del commit `0f6ffd7`.

**Objetivo.** Construir y publicar las imágenes Docker de SES con GitHub Actions y GitHub Container Registry (GHCR), de modo que VirtualBox y después producción descarguen **exactamente la misma imagen**.

**Alcance aprobado.**

- Workflow de publicación **exclusivamente manual** (`workflow_dispatch`).
- La versión se identifica por **etiqueta Git, commit y digest** de la imagen.
- **No se sobrescriben** versiones ya publicadas y **no se usa `latest`**.
- Se reutilizan `prepararPaquete.mjs` y el Dockerfile existentes.
- GHCR **privado**; se publica con `GITHUB_TOKEN` y los permisos mínimos.
- Los servidores descargan con credenciales de **sólo lectura**, **por digest**, y etiquetan localmente `ses-compras:<versión>`; Docker Compose y los procedimientos existentes no cambian.
- El procedimiento manual anterior queda como **contingencia**.
- La imagen conserva el formato actual: SES Central y las instancias comerciales se ejecutan de forma independiente.

**Criterios de aceptación.**

1. La publicación la inicia sólo una autorización expresa.
2. Se construye desde un commit etiquetado y sin cambios pendientes en el contenido empaquetado.
3. La imagen queda publicada en GHCR privado.
4. Se identifica de forma verificable por digest y `VERSION.json`.
5. Está documentado cómo descargarla, identificarla y usarla.
6. Validación posterior en VirtualBox instalando la imagen en **A** (hoy PILOTO), sin afectar a las empresas de B.

**Restricciones.** Regla rectora de robustez, recuperación y finalización (`AGENTS.md`, sección 8); sin rediseñar Docker Compose, mantenimiento, migraciones, enrutamiento ni distribución de versiones; sin automatizar despliegues, sin interfaces administrativas, tablas ni dependencias innecesarias; sin repetir pruebas anteriores; las credenciales y las publicaciones reales requieren autorización expresa.

**Implementación (17/12/2026; versionada en `6774f27`).** `.github/workflows/publicar-imagen.yml`. Procedimiento de publicación, descarga y validación en `despliegue/INSTALACION-DOCKER.md`, sección 16. No cambian el código de SES, `prepararPaquete.mjs`, el Dockerfile ni `compose.yaml`.

**Decisiones técnicas de la implementación** (**aprobadas por el propietario el 17/12/2026**):

1. Imagen `ghcr.io/<propietario>/ses-compras`; la etiqueta de la imagen es la etiqueta Git, que se escribe al iniciar el workflow. `VERSION.json` debe informar esa versión y ese commit.
2. Se rechazan `latest`, las terminadas en `-sin-commit` y las que Docker no admite.
3. Antes de construir se consulta el registro: sólo se sigue si responde que la versión **no existe**; ante cualquier otra respuesta no se publica.
4. Permisos: `contents: read` y `packages: write`. Sólo las acciones oficiales `checkout` y `setup-node`, fijadas por commit.
5. La imagen lleva las etiquetas OCI de repositorio, versión y commit; la de repositorio vincula el paquete con él.
6. Los servidores usan un token clásico con `read:packages` y cierran la sesión después de descargar.

**Verificado en desarrollo:** empaquetado sin `--sin-commit` desde un clon limpio etiquetado; ejecución local de la validación de etiquetas y de la comprobación de `VERSION.json`; sintaxis de los cuatro bloques y lectura del YAML; respuestas 200 y 404 del registro con una imagen pública; mayúsculas de los imports relativos y con alias (en Linux se distinguen).

**Limitaciones.**

- Que no se sobrescriba lo garantiza el workflow, no GHCR: con permisos sobre el paquete se puede reemplazar o borrar una versión a mano. Lo instalado queda identificado por su digest.
- Una etiqueta Git por commit publicado; con dos, la publicación puede detenerse.
- Sólo `linux/amd64`; la imagen no va firmada y el workflow no corre pruebas.
- Reconstruir el mismo commit puede dar otro digest (paquetes de Debian): cada versión se publica una sola vez.
- El token de lectura alcanza a todos los paquetes de la cuenta.
- El paquete **nació público**, contra lo previsto: que sea privado depende de un ajuste manual en GitHub, ya hecho. La imagen no lleva configuración, claves ni datos, pero sí el código, y estuvo accesible hasta el cambio.

#### Validación en GitHub y VirtualBox y cierre del objetivo 5 (17/12/2026)

Validación ejecutada e informada por el propietario, que la da por satisfactoria.

| Comprobado | Resultado |
| --- | --- |
| Workflow | Versionado en `6774f27` |
| Etiqueta Git | `v1.1.0-prueba.1`, anotada |
| Disparo | Los push del código y de la etiqueta **no** publicaron |
| Primera ejecución manual | Exitosa, en 1 minuto y 3 segundos |
| Imagen | `ghcr.io/dariopeovich/ses-compras` |
| Digest | `sha256:b264fc95c2453e63dc1fbb27a8be3c3694b9fd191bcc8a27361836e9501b08ff` |
| Visibilidad | Apareció **pública**; se desactivó la herencia de acceso del repositorio y se cambió a **Private**, conservando el acceso de GitHub Actions y la imagen publicada |
| Credencial de descarga | Token clásico con `read:packages`, vencimiento de 30 días |
| Descarga | Autenticación, descarga por digest, etiquetado local y cierre de sesión |
| Identidad | `linux/amd64`, `VERSION.json` y digest verificados |
| Instalación | Sólo en A, con Docker Compose, sin reiniciar B ni SES Central |
| Servicio | Las dos API responden `ACTIVO`, PostgreSQL `ACTIVA` y `proteccionesTraslado: 2` |
| Empresas | Las dos figuran operativas en SES Central |
| Sin intervención | No hubo migraciones, traslados ni cambios en Hostinger |

La publicación exitosa despeja dos dudas de la implementación: el frontend compila en Linux y, con el paquete todavía inexistente, el registro respondió que la versión no existía.

**No ensayado:** repetir la publicación de una versión existente; operaciones comerciales completas con la imagen nueva; y una segunda publicación con los permisos del paquete ya cambiados.

**Versión registrada pendiente de sincronizar.** La versión instalada en A cambió a `v1.1.0-prueba.1`, pero `ses_instancias` conserva la anterior. **Antes de iniciar una distribución** hay que sincronizarla con el procedimiento existente (`distribucionVersiones.mjs registrar`, 20.9).

**Estado al cierre.** El objetivo 5 está **cerrado**. En la VM, A (PILOTO, sin empresas) ejecuta `v1.1.0-prueba.1`; B (ESTABLE, con las dos empresas) y SES Central no cambiaron. El servicio `mantenimiento` usa la imagen de A: para operar las bases de las empresas de B, indicar su versión con `SES_A_VERSION` en el comando. Se conservan las limitaciones de arriba. El resto de la etapa 5 sigue sin autorización.

### 20.11 Sexto objetivo: validación integral

**Alcance aprobado por el propietario (17/12/2026)** — decisión consensuada. **Ejecutado y cerrado el 17/12/2026**; resultados al final de la sección.

**Objetivo.** Recorrer el circuito completo con una imagen publicada: publicar, descargar, instalar, actualizar la piloto, comprobar su funcionamiento, distribuir y promover.

**Límites.** No se repiten auditorías ni pruebas de mecanismos ya validados. **No se registran comprobantes ni se consumen créditos de IA.**

**Versión.** `v1.1.0-prueba.2`, sobre `1d6e851968d9eacd43a61c47f77a34d5c6898eaf`. Su código es el de 4B: no agrega migraciones de `ses_global` ni de empresas.

**Punto de partida** (20.10): A es PILOTO, sin empresas, con `v1.1.0-prueba.1`; B es ESTABLE, con las dos empresas, en `ses-4b-b-sin-commit`; SES Central, en `ses-4b-a-sin-commit`, que **no se actualiza** en esta validación. Los comandos se ejecutan en la VM, en `/srv/ses`.

#### 1. Segunda publicación, con el paquete ya privado

GitHub → **Actions** → **Publicar imagen** → rama `main`, etiqueta `v1.1.0-prueba.2`.

Anotar commit y digest. Comprobar que el paquete sigue **Private** y que `v1.1.0-prueba.1` sigue publicada.

#### 2. Descargar por digest e instalar en A

Con el token de lectura vigente (procedimiento en `despliegue/INSTALACION-DOCKER.md`, sección 16). Si la VM no resuelve nombres: `sudo resolvectl dns enp0s3 8.8.8.8 1.1.1.1`.

```bash
sudo docker login ghcr.io -u DarioPeovich
```

```bash
REF=ghcr.io/dariopeovich/ses-compras@sha256:<digest>
sudo docker pull $REF && sudo docker tag $REF ses-compras:v1.1.0-prueba.2 && sudo docker logout ghcr.io
sudo docker run --rm ses-compras:v1.1.0-prueba.2 cat /app/VERSION.json
cd /srv/ses && sudo cp -p .env .env.antes-prueba2
```

En `.env`, `SES_A_VERSION=v1.1.0-prueba.2`. Después:

```bash
sudo docker compose up -d --no-deps ses-a
sudo docker compose ps
curl -s http://127.0.0.1:3001/api/status
```

A informa la versión nueva; B y SES Central no cambian.

#### 3. Registrar la versión y elegir la piloto

```bash
dist() { sudo docker compose run --rm mantenimiento node scripts/distribucionVersiones.mjs "$@"; }
dist registrar --instancia A --execute
dist estado
```

A debe figurar PILOTO con `v1.1.0-prueba.2`. Anotar los identificadores de las empresas y elegir **Empresa de Prueba B**:

```bash
PILOTO=<id de Empresa de Prueba B>
dist piloto --empresa $PILOTO --execute
```

#### 4. Referencia previa

Antes de anunciar el mantenimiento, ingresar con cada empresa y anotar **cantidad de documentos** (3 en la piloto y 6 en la otra, según lo informado antes), **proveedores** y cuál es la **factura pendiente** que se va a abrir.

#### 5. Actualizar la piloto

En SES Central, anunciar y confirmar el mantenimiento de Empresa de Prueba B. Después, con los mecanismos de 4A:

```bash
sudo docker compose run --rm mantenimiento node scripts/trasladarEmpresa.mjs --database compras_prueba_b --instancia A
sudo docker compose run --rm mantenimiento node scripts/trasladarEmpresa.mjs --database compras_prueba_b --instancia A --execute --confirm-database compras_prueba_b
```

Debe terminar en `TRASLADADA`. Anotar la ruta del respaldo y **habilitar** la empresa en SES Central.

#### 6. Verificación funcional

| Comprobar en la piloto, ya en A | Resultado esperado |
| --- | --- |
| Ingreso con AdminPruebaB | Entra |
| Documentos de Compras | Los mismos de la referencia; el PDF se abre con **Ver** |
| Proveedores | Los mismos de la referencia |
| Factura pendiente | Se abre con **Continuar** (o con **Ver**, si no lo ofrece) |

**No pulsar «Procesar», «Reintentar» ni «Procesar factura»** (consultan a la IA) **ni registrar el comprobante.** «Continuar» no consulta a la IA; la pantalla de Preparación puede guardar asociaciones de artículos en forma automática.

#### 7. Aprobar, distribuir y promover

```bash
dist aprobar --version v1.1.0-prueba.2 --execute
```

En SES Central, anunciar y confirmar Empresa de Prueba. Después:

```bash
dist distribuir --todas --execute
```

Debe terminar en `COMPLETA`. Habilitarla e ingresar con AdminPrueba: repetir las comprobaciones de documentos y proveedores contra la referencia. Luego:

```bash
dist promover
dist promover --execute
dist estado
```

**Estado final esperado:** A ESTABLE, con las dos empresas activas y sin mantenimiento, en `v1.1.0-prueba.2`; B PILOTO, sin empresas.

**Si algo falla**, detenerse y conservar la salida. La versión no agrega migraciones, así que la vuelta usa lo ya previsto (20.9, «Descartar definitivamente una versión PILOTO»): `dist suspender --execute` y traslado a ESTABLE con su imagen. Antes del paso 5 alcanza con restaurar `.env.antes-prueba2` y recrear `ses-a`.

#### Resultados y cierre del objetivo 6 y de la etapa 5 (17/12/2026)

Validación ejecutada e informada por el propietario, que la da por satisfactoria.

| Comprobado | Resultado |
| --- | --- |
| Segunda publicación manual, en GHCR privado | Exitosa: ejecución `49978058210`, 1 minuto y 3 segundos |
| Versión y commit | `v1.1.0-prueba.2`, `1d6e851968d9eacd43a61c47f77a34d5c6898eaf` |
| Digest | `sha256:fc8a6d4631b5e8bc73dcfb90e50e6b096eb52610741fdb04287af2b15e3bacb1` |
| Descarga | Autenticada; etiquetado local, cierre de sesión y `VERSION.json` verificados |
| Instalación | Sólo en A, sin reiniciar B ni SES Central |
| Registro de versiones | Sincronizado en `ses_instancias` |
| Piloto | Empresa de Prueba B |
| Traslado individual de B a A | Exitoso, sin migraciones ni parámetros pendientes. Respaldo: `/datos/respaldos/compras_prueba_b_20261217T050057Z.dump` |
| Funcionamiento de la piloto | Ingreso de AdminPruebaB; 3 documentos pendientes y 337 proveedores conservados; PDF original de Nanni bien visualizado |
| Aprobación | De la versión exacta `v1.1.0-prueba.2` |
| Distribución de la empresa restante | `COMPLETA`, sin pendientes. Respaldo: `/datos/respaldos/compras_prueba_20261217T050953Z.dump` |
| Promoción | Exitosa, con 2 empresas activas verificadas |
| Estado final | A ESTABLE con las dos empresas; B PILOTO sin empresas; ninguna en mantenimiento |
| SES Central | Conserva su versión independiente, `ses-4b-a-sin-commit` |

La segunda publicación cubre lo que 20.10 dejaba sin ensayar sobre publicar con los permisos del paquete ya cambiados.

**Sin comprobar:** no se aportó evidencia visual del último reingreso de AdminPrueba ni de sus 6 documentos.

**No ensayado:** migraciones nuevas, registración comercial, procesamiento mediante IA ni republicación de una etiqueta existente. No se intervino en Hostinger.

**Estado al cierre.** El objetivo 6 y la **etapa 5 de despliegue quedan cerrados definitivamente**. El servicio `mantenimiento` usa `SES_A_VERSION`, que vuelve a ser la imagen ESTABLE. Se conservan las limitaciones y pendientes registrados, entre ellos: el procedimiento de actualización de SES Central (puntos 24 a 27) no se ejercitó; SES Central sigue en una imagen `-sin-commit`, que antes de producción debe reemplazarse por una construida desde un commit; y la **ayuda contextual de mantenimiento y versiones**, aprobada para la etapa 6 (Roadmap, pendiente 23). La etapa 6 no está autorizada.

## 21. Etapa 6: Administración Central desde SES Central

**Diseño general aprobado por el propietario (17/12/2026)** — decisión consensuada. Parte del commit `15bd98d`.

### 21.1 Diseño general

- SES Central es la interfaz del Supervisor y la Administración Central (20.1, puntos 22, 29 y 30).
- La etapa 6 **automatiza desde SES Central los procedimientos ya validados** con comandos en la etapa 5; no los reemplaza ni crea mecanismos provisionales.
- Las operaciones de infraestructura pasan por un **ejecutor restringido** (20.2): sólo operaciones predefinidas. El backend web **no** tiene acceso a Docker (20.1, punto 20).
- El botón **Buscar nueva versión** (punto 19) y la ayuda contextual de mantenimiento y versiones (Roadmap 23) pertenecen a esta etapa.

### 21.2 Secuencia de microobjetivos

**Secuencia consensuada (17/12/2026).** Está aprobada conceptualmente: **cada microobjetivo requiere su propio diseño detallado y autorización de implementación.**

| Microobjetivo | Contenido | Estado |
| --- | --- | --- |
| 6A | Ejecutor restringido y consulta de estado | **Validado en VirtualBox y cerrado** (17/12/2026; 21.3) |
| 6B | Buscar, descargar e instalar versiones PILOTO desde GHCR | **Validado en VirtualBox y cerrado** (17/12/2026; 21.4) |
| 6C | Administración visual de la selección de la piloto, actualización individual, aprobación, suspensión, distribución y promoción de versiones | **Validado en VirtualBox y cerrado** (17 y 18/12/2026; 21.5) |
| 6D | Administración de respaldos, restauraciones y actualización independiente de SES Central | **Dividido (20/12/2026; 21.7):** 6D.1 respaldos, **validado en VirtualBox y cerrada funcionalmente** (20/12/2026); 6D.2 restauración controlada, **cerrada funcionalmente el 20/12/2026** (validada en VirtualBox con `restauracion1` y `restauracion2`; 21.8); 6D.3 actualización de Central, **cerrada funcionalmente el 21/12/2026** (validada en VirtualBox; 21.9) |
| 6E | Validación integral del circuito de actualización desde el navegador | **Validada en VirtualBox y cerrada funcionalmente** con aprobación del propietario (22/12/2026, 21.10) |

**Requisito transversal de toda la etapa 6:** ayuda contextual, con botones descriptivos y explicación de cada acción, su oportunidad y sus consecuencias (Roadmap 23).

**Criterio visual para las operaciones importantes** (decisión consensuada, 17/12/2026; se aplica en 6B y queda **registrado para 6C y 6D, sin implementar**).

- Ventana modal de progreso apenas se confirma la operación, con qué se opera, sobre qué destino y el paso actual.
- Resultado destacado y distinto para: en curso, completada, error con recuperación satisfactoria y requiere intervención.
- Se puede ocultar sin cancelar y volver a consultar. El resultado final no se cierra solo.
- Sólo muestra lo que informa el servidor: sin porcentajes ni pasos completados inventados.

### 21.3 Microobjetivo 6A: ejecutor de infraestructura (alcance aprobado, 17/12/2026)

**Objetivo.** Que el Supervisor consulte desde SES Central el estado real de las instancias comerciales y de la infraestructura necesaria para administrar las actualizaciones.

**Alcance.** Ejecutor en Node.js, servicio de Ubuntu administrado por systemd, independiente; comunicación por socket Unix privado con permisos restringidos; SES Central sin acceso al socket de Docker; sólo operaciones predefinidas y, en 6A, **sólo de consulta**; reutiliza `ses_instancias`, `distribucionVersionesService` y las consultas de estado existentes; menú «Mantenimiento y versiones» que conserva el mantenimiento actual; estado, rol y versión de A y B, empresas asignadas y estado de SES Central; textos y ayuda contextual de lo disponible.

**Criterios de aceptación.**

1. SES Central se comunica con el ejecutor.
2. Se ven los estados y versiones reales, distinguiendo la versión registrada de la ejecutada si difieren.
3. Acceso restringido al Supervisor.
4. Las operaciones no autorizadas se rechazan.
5. La indisponibilidad del ejecutor no afecta al funcionamiento comercial ni al mantenimiento.
6. La consulta se recupera al restablecer el ejecutor.

**Restricciones.** `AGENTS.md`, sección 8; sin modificar mantenimiento, traslado, respaldo, migraciones ni distribución; sin descargar imágenes ni modificar Docker; sin tablas, colas, dependencias ni automatizaciones innecesarias; nada de 6B en adelante.

#### 6A: implementación (17/12/2026; validada el mismo día)

- **Ejecutor:** `despliegue/ejecutor/ejecutor.mjs` y `ses-ejecutor.service`, sin dependencias. Escucha en `/var/lib/ses-ejecutor/ejecutor.sock`.
- **SES Central:** `GET /api/admin/infraestructura`, sólo para el Supervisor.
- **Pantalla:** «Mantenimiento y versiones» en SES Central, con la consulta arriba del mantenimiento y la ayuda de cada acción.
- **Compose:** sólo cambia `ses-central` (montaje del socket y grupo).
- **Validación:** `despliegue/INSTALACION-DOCKER.md`, sección 17.

**Decisiones técnicas de la implementación** (**aprobadas por el propietario el 17/12/2026**):

1. Una sola operación, `GET /v1/estado`, sin parámetros; todo lo demás se rechaza. El ejecutor hace un único `GET` fijo a la API de Docker y devuelve de `ses-a`, `ses-b`, `ses-central` y `postgres` sólo imagen y estado.
2. El ejecutor corre con un usuario propio, agregado al grupo `docker`; `ses-central` accede por el grupo de ese usuario.
3. Versiones registradas, roles y empresas salen de `ses_global` (`consultarDistribucion`) y la versión en ejecución, de `/api/status` de cada instancia: **no dependen del ejecutor**.
4. El socket está en un directorio persistente, para que reiniciar el ejecutor o el servidor no rompa el montaje.
5. La pantalla se actualiza cada 15 segundos. La consulta de versiones existe sólo en SES Central; la pantalla del Supervisor de una instancia sigue diciendo «Mantenimiento».

**Verificado en desarrollo:** pruebas del ejecutor real con Docker simulado, sobre una tubería local (operaciones rechazadas, datos no expuestos, acceso del Supervisor, ejecutor caído y restablecido); pruebas existentes de SES Central; build y lint; pantalla en el navegador con datos simulados.

**Limitaciones.** Pertenecer al grupo `docker` equivale a administrar el servidor: la restricción la da el programa, no el sistema. El anfitrión necesita Node.js 24. El ejecutor no se distribuye con la imagen: se instala y actualiza a mano desde el paquete.

#### 6A: validación en VirtualBox y cierre (17/12/2026)

Validación funcional ejecutada e informada por el propietario, que la aprueba.

| Comprobado en VirtualBox | Resultado |
| --- | --- |
| Node.js en Ubuntu | 24.24.0 |
| `ses-ejecutor` | Instalado con systemd, con inicio automático |
| Grupo `ses-ejecutor` | GID 987 en esta VM |
| Comunicación por socket Unix | Satisfactoria |
| Actualización | Sólo SES Central, a `15bd98d-sin-commit` |
| Otros servicios | A, B, PostgreSQL y Cloudflare siguieron en ejecución |
| Pantalla, desde el dominio público | Versiones, roles, empresas y estado de los contenedores correctos; ayuda contextual comprobada visualmente |
| Ejecutor detenido a propósito | SES Central siguió disponible, con las consultas y la pantalla de mantenimiento; Empresa de Prueba B siguió operando y mostró sus 3 documentos |
| Ejecutor restablecido | La consulta se recuperó sin reiniciar contenedores |

**Incidencia resuelta:** `.env` tenía dos definiciones de `SES_CENTRAL_VERSION`; se eliminó la anterior.

**Sólo probado en forma automatizada en desarrollo:** permisos de acceso y rechazo de operaciones no autorizadas; no se repitieron en la VM.

**Estado al cierre.** 6A está **cerrado**. Se conservan las limitaciones de arriba. La imagen de SES Central es `-sin-commit`: antes de producción hay que construir desde un commit. 6B a 6E requieren su propio diseño y autorización.

### 21.4 Microobjetivo 6B: buscar, descargar e instalar versiones PILOTO (alcance aprobado, 17/12/2026)

Decisión consensuada. Parte del commit `5f58f9e`.

**Objetivo.** Que el Supervisor busque, elija, descargue e instale desde SES Central una versión publicada en GHCR, sin usar la terminal y sin afectar a las empresas de ESTABLE.

**Alcance.**

- Se amplía el ejecutor existente; sigue independiente y se comunica por socket Unix.
- «Buscar nueva versión» en Mantenimiento y versiones: consulta **bajo demanda** del GHCR privado.
- La credencial `read:packages` queda protegida **sólo en Ubuntu**.
- Descarga **por digest** y verificación de la identidad de la imagen.
- La instancia **PILOTO se identifica dinámicamente**; se instala sólo si no tiene empresas activas y no hay distribución en curso, verificando además que ninguna empresa inactiva pueda reactivarse sin querer durante la instalación.
- Se reutilizan la instalación con Docker Compose y el registro de versiones existentes.
- Progreso, resultado y ayuda contextual. La operación **continúa aunque se corte el navegador** y conserva estado y resultado, sin tablas nuevas ni colas externas.
- Sin instalaciones simultáneas. Ante un fallo se detiene, recupera la configuración anterior cuando es seguro e informa; **sin reintentos automáticos**.

**Seguridad.** El ejecutor admite sólo operaciones predefinidas, con parámetros controlados, y **verifica él mismo el destino**: no confía en la pantalla. No admite comandos arbitrarios ni imágenes de otros repositorios, y no expone credenciales. Los permisos de systemd se amplían sólo en lo necesario.

**Criterios de aceptación.**

1. Consulta autenticada del GHCR privado.
2. Selección e instalación de una versión desde SES Central.
3. Consulta del progreso y del resultado.
4. Versión PILOTO operativa, verificada y registrada.
5. ESTABLE y SES Central conservan versión y funcionamiento.
6. Recuperación segura ante un fallo representativo de instalación.
7. Rechazo de operaciones no autorizadas.

**Fuera de alcance.** Selección de empresa piloto, traslados, migraciones, distribución y todo lo de 6C en adelante; el procedimiento de publicación con GitHub Actions no cambia.

#### 6B: implementación (17/12/2026; validada el mismo día)

**Decisiones técnicas** (tomadas al implementar; **aprobadas por el responsable del diseño el 17/12/2026**).

1. El ejecutor suma tres operaciones: consultar versiones (`GET /v1/versiones`), consultar la última instalación (`GET /v1/operacion`) e instalar (`POST /v1/instalar`). Esta última sólo acepta `version` y `digest`, y ambos deben coincidir con lo publicado. El repositorio (`ghcr.io/dariopeovich/ses-compras`) está fijo en el código.
2. El **destino lo decide el ejecutor** con `distribucionVersiones.mjs estado`, ejecutado con la imagen de SES Central. Exige un solo PILOTO sin empresas activas, sin empresa piloto elegida, sin versión aprobada ni traslado iniciado, y vuelve a comprobarlo después de descargar. Las empresas inactivas de PILOTO no pueden reactivarse: SES sólo reactiva en ESTABLE.
3. La credencial se lee de `/etc/ses-ejecutor/ghcr.token` y sólo se usa contra `ghcr.io`; no se guarda en la configuración de Docker.
4. Identidad: digest, plataforma `linux/amd64`, etiquetas de la imagen y `VERSION.json` (versión, commit y sin `-sin-commit`). No se reapunta un nombre local que ya corresponda a otra imagen.
5. Sólo cambia la línea `SES_<A|B>_VERSION` de `.env` y recrea sólo ese servicio. Antes guarda una copia íntegra; escribe en el lugar sin vaciar el archivo y relee lo escrito. Ante una falla posterior al cambio repone la copia entera (sin leer el archivo actual) y vuelve a la versión anterior. Sólo informa la recuperación si esa versión quedó **en ejecución y registrada**; si no, «requiere intervención».
6. El estado queda en `/var/lib/ses-ejecutor-estado/operacion.json`. Si el ejecutor se reinicia a mitad de una instalación, informa «requiere intervención»: no reintenta ni revierte solo.

**Permisos nuevos:** salida de red a `ghcr.io`; escritura de `/srv/ses/.env`; lectura, por el grupo `ses-ejecutor`, de `.env` y de `/srv/ses/config` (Compose necesita esos archivos).

**Correcciones de la auditoría focalizada de Codex (17/12/2026).** Dos hallazgos bloqueantes, incorporados en la decisión 5: la recuperación podía dejar registrada la versión nueva, y dependía de un `.env` que podía estar dañado. Cada uno tiene su prueba. **Correcciones y limitaciones aprobadas; la auditoría focalizada de 6B se da por satisfecha** y no se repiten auditorías ni pruebas automatizadas. Queda pendiente la validación en VirtualBox.

**Verificación en desarrollo.** Pruebas focalizadas nuevas (`backend/tests/instalacionVersiones.test.mjs`) con Docker y GHCR simulados, y revisión de la pantalla en el navegador.

**Limitaciones.**

- El ejecutor puede leer las claves de `/srv/ses` (ya equivalía a administrador por el grupo `docker`).
- No hay bloqueo común con los procedimientos de consola: no correr traslados, aprobaciones ni cambios de `.env` mientras se instala.
- `.env` debe fijar `SES_CENTRAL_VERSION` y `SES_A_VERSION`/`SES_B_VERSION`, una sola vez cada una. Editarlo con `nano`: reemplazar el archivo le quita el grupo.
- La escritura de `.env` no es atómica: si el ejecutor o el servidor se cortan mientras escribe, no lo repone solo; informa «requiere intervención» con la ruta de la copia.
- Se informan el paso en curso, no el porcentaje de descarga. Se ofrecen hasta 30 versiones.
- No se borran imágenes anteriores ni se actualiza SES Central o el propio ejecutor desde la pantalla.

#### 6B: mejora de la pantalla (17/12/2026)

**Hallazgo y mejora aprobada.** El progreso y el resultado pasaban casi inadvertidos entre el resto de la pantalla. Se aplica el criterio visual de 21.2, **sólo en el frontend**: ventana de progreso y resultado, recuadro destacado con «Ver detalle» y los pasos registrados por el ejecutor. Al volver a entrar, la ventana no se abre sola: se abre desde «Ver detalle».

**Verificación en desarrollo:** prueba de los cuatro resultados (`frontend/tests/estadoInstalacion.test.mjs`) y revisión en el navegador con el servidor simulado. Después se instaló y validó visualmente en VirtualBox.

#### 6B: validación en VirtualBox y cierre (17/12/2026)

Validación ejecutada e informada por el propietario, que **aprueba funcionalmente 6B**.

| Comprobado en VirtualBox | Resultado |
| --- | --- |
| Ejecutor y permisos de Ubuntu | Actualización y configuración satisfactorias |
| GHCR privado | Credencial `read:packages` configurada; consulta autenticada exitosa |
| Instalación de `v1.1.0-prueba.1` en B desde SES Central | Ejecutada y registrada correctamente |
| Ventana modal de progreso | Instalada y validada visualmente |
| Segunda instalación, `v1.1.0-prueba.2` en B | Exitosa, en unos 13 segundos |
| Pedido inválido al ejecutor | Rechazado: protocolo 2, `ok: false`, «Pedido no válido» |
| Empresa de Prueba B | Sigue accediendo a sus 3 documentos |
| ESTABLE | Conserva su versión y las dos empresas asignadas |

**Estado final de la VM:** A ESTABLE y B PILOTO, ambas con `v1.1.0-prueba.2`; B sin empresas; SES Central en `5f58f9e-sin-commit`.

**No ejecutado en VirtualBox.**

- **Recuperación ante un fallo (criterio 6):** comprobada **sólo con pruebas automatizadas**. No se logró provocar el fallo en la VM porque la instalación terminó muy rápido.
- Cierre del navegador durante una instalación.
- Rechazo al usuario comercial: probado sólo en forma automatizada.

**Estado al cierre.** 6B está **cerrado**. Se conservan las limitaciones aceptadas de arriba. SES Central sigue en una imagen `-sin-commit`: antes de producción hay que construir desde un commit. Queda pendiente adaptar SES Central a pantallas de teléfono (Roadmap, pendiente 24). El criterio visual de 21.2 se mantiene para 6C y 6D, que requieren su propio diseño y autorización.

### 21.5 Microobjetivo 6C: circuito de distribución desde SES Central (alcance aprobado, 17/12/2026)

Decisión consensuada. Parte del commit `a896462`.

**Objetivo.** Completar desde SES Central el circuito habitual de distribución de una versión comercial (20.9), sin la terminal de Ubuntu.

**Alcance.**

- Elegir la empresa piloto, actualizarla, aprobar expresamente la versión exacta, suspender y reanudar, distribuir (una, varias o todas las restantes, siempre de a una) y promover PILOTO a ESTABLE.
- Integrar en el circuito los controles existentes de anunciar, confirmar y habilitar.
- Mostrar el estado del ciclo y el siguiente paso, con ayuda contextual y las ventanas de progreso y resultado de 6B.

**Criterios técnicos.** Reutilizar `distribucionVersiones.mjs`, `trasladarEmpresa.mjs` y los servicios existentes, sin duplicar reglas ni protecciones. Se amplía el ejecutor restringido; cada comando corre con la imagen que corresponde (la de PILOTO para actualizar, aprobar, distribuir y promover). El control de ejecución de 6B impide superponer instalaciones y operaciones de distribución desde SES Central. Se conservan mantenimiento, respaldos previos, migraciones, verificación y recuperación. Ante un fallo se detiene, se conserva lo ya actualizado y se informan las empresas trasladadas, fallidas y pendientes. **Anunciar, confirmar, habilitar, aprobar y promover siguen siendo decisiones de una persona.**

**Criterios de aceptación.**

1. Elegir la empresa piloto.
2. Anunciar y confirmar su mantenimiento.
3. Actualizarla y habilitarla.
4. Aprobar la versión después de la validación funcional.
5. Distribuir a las restantes y habilitarlas.
6. Promover la versión a ESTABLE.
7. Respetar las restricciones existentes y mostrar impedimentos, progreso y resultados.

**Fuera de alcance.** Instalar versiones correctivas sobre PILOTO con empresas operativas (sigue el procedimiento manual), 6D, 6E y pendientes ajenos. Sin tablas, colas ni motores de distribución nuevos.

#### Implementación (17/12/2026; decisiones técnicas y limitaciones aprobadas por el propietario; validada en VirtualBox el 17 y 18/12/2026)

- **Ejecutor (protocolo 3):** una operación nueva, `POST /v1/distribucion`, con acciones fijas (`piloto`, `distribuir`, `aprobar`, `suspender`, `promover`) y parámetros validados. `registrar` no se expone.
- **Imagen:** `distribuir`, `aprobar` y `promover` corren con la de la versión PILOTO; `piloto`, `suspender` y la consulta, con la de SES Central. Se indica sólo para ese comando; `.env` no cambia.
- **Control único** con la instalación de 6B (`despliegue/ejecutor/operaciones.mjs`): una operación por vez y el mismo estado en disco.
- **Sin plazo** para las acciones que modifican: cortar un traslado a la mitad es peor que esperarlo.
- **Resultado:** una distribución interrumpida requiere intervención y muestra el informe del script; ante otro error se compara el estado anterior y posterior: «no se modificó nada» sólo si no cambió.
- **SES Central:** `GET /admin/distribucion` lee `ses_global` con el servicio existente (no depende del ejecutor); el mantenimiento sigue por sus rutas. La pantalla orienta y habilita botones; las condiciones las sigue comprobando el script.

**Limitaciones.**

- Corregir una versión PILOTO con empresas asignadas, cambiar una piloto ya iniciada o abandonar la distribución: como hasta ahora, sin botón.
- Las empresas inactivas se actualizan por consola antes de reactivarlas.
- Si la versión registrada de PILOTO difiere de la que ejecuta, se corrige por consola (`registrar`).
- Si el ejecutor se reinicia a mitad de una operación, se informa «requiere intervención» y no se reintenta; hay que comprobar que no quede un contenedor de `mantenimiento` trabajando. Una operación colgada ocupa el control hasta reiniciar el ejecutor.
- El control de superposición cubre SES Central; los comandos de consola conservan sólo sus propios bloqueos en la base.
- Tras promover, PILOTO conserva la versión anterior: la pantalla muestra ambas y no decide cuál es la nueva.

**Verificación en desarrollo:** pruebas del ejecutor, el ciclo sobre PostgreSQL real con bases temporales (rechazo sin cambios, interrupción, reanudación y promoción a través del ejecutor), estado de la pantalla y recorrido en navegador con SES Central simulado. Procedimiento para la VM: `despliegue/INSTALACION-DOCKER.md`, sección 19.

#### 6C: validación en VirtualBox y cierre (17 y 18/12/2026)

Validación guiada paso a paso e informada por el propietario, que **aprueba funcionalmente 6C**. Se tomó una instantánea de la VM (`antes-6c`) y no se provocaron fallos.

**Partida:** A ESTABLE con Empresa de Prueba y Empresa de Prueba B, B PILOTO sin empresas, ambas en `v1.1.0-prueba.2`; SES Central en `5f58f9e-sin-commit`.

| Comprobado en VirtualBox | Resultado |
| --- | --- |
| Ejecutor 6C (paquete `a896462-sin-commit`) | Instalado y reiniciado; el socket responde con protocolo 3 y `ok: true` |
| SES Central en `a896462-sin-commit` | Sección «Distribución de la versión PILOTO» visible; A, B y PostgreSQL sin reinicio ni cambio de versión |
| Instalación de `v1.1.0-prueba.1` en PILOTO (B) desde la pantalla de 6B | Completada en unos 18 segundos; «Siguiente paso» pasó a «Elegir la empresa piloto» |
| Elegir a Empresa de Prueba como piloto | Operación completada; marca «Piloto»; instalar otra versión, actualizar, aprobar y promover quedaron deshabilitados |
| Anunciar (5 minutos) y confirmar su mantenimiento | «Lista para mantenimiento»; «Actualizar piloto» habilitado |
| Actualizar la piloto | Operación completada; la empresa quedó en B · PILOTO y todavía en mantenimiento |
| Respaldo previo de la piloto | `compras_prueba_20261217T231212Z.dump` (483 KB), con su manifiesto y la carpeta de documentos; la ruta coincide con la registrada en `/var/lib/ses-ejecutor-estado/operacion.json` |
| Habilitar la piloto y operar con su usuario | AdminPrueba ingresó por `pruebas.ses-erp.com`: seis documentos y PDF de Lincoln Refrescos visible. AdminPruebaB (en A) conservó sus tres |
| Antes de aprobar | Empresa de Prueba B no ofrecía casilla ni «Actualizar» (comprobado a simple vista) |
| Aprobar la versión | «Aprobada»; aparecen la casilla y «Actualizar» (deshabilitado) en la otra empresa |
| Suspender distribución y aprobar de nuevo | «Sin aprobar», sin casilla ni «Actualizar»; después, «Aprobada» otra vez |
| Anunciar y confirmar Empresa de Prueba B; «Distribuir todas las restantes» | Operación completada; la empresa quedó en B · PILOTO, todavía en mantenimiento; promover seguía deshabilitado |
| Respaldo previo de la segunda empresa | `compras_prueba_b_20261218T025713Z.dump` (154 KB), con manifiesto y carpeta de documentos |
| Habilitar y operar | AdminPruebaB ingresó desde B con sus tres documentos |
| Promover a ESTABLE | B ESTABLE en `v1.1.0-prueba.1` con las dos empresas; A PILOTO en `v1.1.0-prueba.2`, sin empresas y sin aprobación; instalar en PILOTO volvió a estar disponible. Ambas empresas siguieron operando por el dominio público (6 y 3 documentos) |
| Acción `registrar` enviada al ejecutor | Rechazada: protocolo 3, `ok: false`, «Pedido no válido.» |

No se procesaron facturas, no se registraron comprobantes ni se consultó la IA. Las pruebas de operación de las empresas fueron de lectura.

**Estado final de la VM:** B ESTABLE (`v1.1.0-prueba.1`) con las dos empresas; A PILOTO (`v1.1.0-prueba.2`) sin empresas ni aprobación; SES Central en `a896462-sin-commit`; ejecutor con protocolo 3.

**No ejecutado en VirtualBox.**

- **Interrupción de una distribución por un fallo y su recuperación:** sólo pruebas automatizadas y sobre PostgreSQL real, como estaba previsto (con las imágenes publicadas no hay una migración que pueda fallar).
- **Cierre del navegador durante una actualización en curso:** el procedimiento lo preveía, pero **no hay evidencia** de que se haya ejecutado; no se da por comprobado.
- Reinicio del ejecutor a mitad de una operación, empresas inactivas, suspensión con una operación en curso y la pantalla en teléfonos (Roadmap, pendiente 24).
- Los estados intermedios de cada botón se comprobaron en los momentos clave de la tabla, no uno por uno.

**Observaciones (sin implementar ni decidir).**

1. **La ventana de resultado no muestra la ruta del respaldo previo de las empresas actualizadas;** sólo la de la que falla (`avanceEmpresas`, `frontend/src/components/admin/estadoDistribucion.js`). El informe de la operación sí la registra (`trasladadas[].respaldo`, en `operacion.json`) y los archivos están en `<SES_DATOS_DIR>/respaldos`. **Propuesta pendiente de decisión del propietario:** mostrarla en la ventana. Mientras tanto se consulta como en la validación (INSTALACION-DOCKER, sección 19).
2. **Discrepancia de interfaz en Edge.** Al principio, desde Edge por `https://pruebas.ses-erp.com` apareció la interfaz anterior, sin la sección de distribución, mientras `http://localhost:3002` mostraba la nueva. Más tarde Edge mostró la interfaz de 6C por el dominio público, **sin modificar Cloudflare**. **La causa no está determinada:** una pestaña abierta con el código anterior o la caché del navegador son hipótesis, no demostradas. Dato verificado en el código: Central entrega `index.html` con `Cache-Control: no-cache` (`backend/src/config/frontendEstatico.js`).
3. **`.env` de la VM con `COMPOSE_PROFILES` repetido** (líneas 17 y 29); la última definición es la que Compose toma. Se eliminó la de la línea 17. Se ignora cómo se originó.

**Estado al cierre.** 6C está **cerrado**. Se conservan las limitaciones aprobadas de arriba. SES Central sigue en una imagen `-sin-commit`: antes de producción hay que construir desde un commit. Queda pendiente adaptar SES Central a pantallas de teléfono (Roadmap, pendiente 24). 6D y 6E requieren diseño detallado y autorización; el criterio visual de 21.2 se mantiene para 6D. La mejora de la experiencia de este circuito se registra en 21.6.

### 21.6 Mejora de la experiencia de actualización: información general y Wizard (diseño funcional consensuado, 18/12/2026)

**Estado:** diseño funcional **consensuado** entre el propietario y ChatGPT; **plan de implementación aprobado el 18/12/2026**, con las decisiones de abajo. Se autorizó **sólo el frontend**: sin cambios de backend, base de datos, ejecutor ni publicación. Parte del commit `c63f83f`. No es 6D ni 6E. **Implementado el 18/12/2026; recorrido validado en VirtualBox el 19/12/2026, con ajustes posteriores aún sin validar en la VM (ver el final de esta sección)** (resultado en el apartado «Implementación» al final).

**Motivo.** Durante la validación real de 6C el propietario comprobó que la pantalla resulta confusa: presenta demasiadas acciones a la vez y obliga al Supervisor a recordar la secuencia del procedimiento. **Se reorganiza la interfaz y se conserva íntegro el mecanismo técnico validado en 6C.**

**1. Pantalla de información general.**

- Explicar en lenguaje natural cómo funciona la actualización segura de SES, y que hay dos instancias comerciales independientes en Docker, lo que permite actualizar las empresas de a poco sin interrumpirlas a todas a la vez.
- Mostrar versiones instaladas, empresas asignadas, roles y estados. La información técnica actual se conserva en una sección de detalles de infraestructura.
- Dar relevancia visual a **Buscar nueva versión** o a **Continuar actualización**, según corresponda, y separar la información del sistema de las acciones del procedimiento.

**2. Wizard, etapa «Instalar nueva versión».** Buscar las versiones publicadas, elegir una e instalarla en la instancia sin empresas. Explicar que las demás empresas siguen operando con la versión actual. Progreso y resultado con los componentes existentes.

**3. Wizard, etapa «Evaluar la nueva versión».** Elegir la primera empresa que usará la versión nueva y guiar anunciar, confirmar, actualizar y habilitar. Explicar que es **una empresa real en producción**, no de pruebas. La empresa puede operar con la versión nueva minutos, horas o días: el procedimiento queda en evaluación hasta que el Supervisor apruebe expresamente, sin presionarlo a completar el circuito en una sesión.

**4. Wizard, etapa «Distribuir la nueva versión».** Mostrar las empresas actualizadas y las pendientes. Conservar actualizar una, varias seleccionadas o todas las restantes, con las acciones de mantenimiento integradas. Permitir una distribución progresiva durante varios días, diferenciar visualmente **Suspender distribución** de las acciones normales y conservar la reanudación tras aprobar de nuevo.

**5. Wizard, etapa «Finalizar la actualización».** Mostrar el resultado, explicar las condiciones para finalizar, promover con el mecanismo existente y explicar que la otra instancia queda disponible para una futura actualización.

**Requisitos transversales de UX.**

- Mostrar la etapa actual y la secuencia general; priorizar la acción principal del estado; no presentar a la vez acciones de etapas distintas; títulos, leyendas y botones comprensibles para el Supervisor.
- **Diferenciar la instancia comercial de la primera empresa que usa la versión nueva**, evitando la ambigüedad de «PILOTO». Se conservan los identificadores técnicos internos ESTABLE y PILOTO donde corresponda. Los términos acordados están más abajo.
- No eliminar información ni funcionalidades. Se conservan la ayuda contextual, las ventanas de progreso, resultado, error e intervención, y las acciones de mantenimiento general por empresa, independientes de este circuito.
- **Decisión consensuada:** mostrar la ruta del respaldo previo en los resultados de las empresas actualizadas y distribuidas (observación 1 de 21.5); el informe de la operación ya la registra.

**Continuidad.** El Wizard **no es una sesión que deba completarse de principio a fin**: una actualización puede durar varios días. Al volver a abrir SES Central, el Supervisor debe encontrar el estado real, entender qué se hizo y cuál es la próxima acción. **La posición del Wizard se determina con el estado real del servidor**, con los mecanismos existentes, y no con el estado del navegador.

**Distinguir la versión nueva de la anterior que queda en la instancia vacía tras una promoción** (decisión consensuada el 18/12/2026, abajo). El problema: dos versiones distintas no implican una versión nueva por distribuir. En `ses_instancias`, la instancia PILOTO sin empresa piloto, sin inicio y sin aprobación se ve igual en dos casos: versión anterior que quedó tras promover y versión nueva recién instalada. Esos datos no los distinguen, y comparar el orden de las versiones tampoco sirve (en la validación de 6C la anterior era la de numeración mayor). Una vez elegida la empresa piloto el dato queda persistido (`empresaPilotoId`), así que sólo el tramo entre instalar y elegir es ambiguo. **Decisión.** Sin tablas, columnas ni migraciones: se reutiliza la **última operación del ejecutor**, que SES Central ya consulta.

- Se **reconoce una instalación completada** cuando coinciden la instancia, la versión instalada (en ejecución) y la registrada, y los estados actuales son coherentes (instancia disponible sin empresas, sin empresa piloto, sin aprobación ni inicio).
- Si la instancia disponible conserva otra versión y **no hay evidencia suficiente** de una instalación nueva, la acción principal es **Buscar nueva versión**, y como alternativa secundaria **Utilizar versión ya instalada**, con confirmación expresa.
- **No se presenta como nueva** una versión por el solo hecho de diferir de la oficial.
- **No se avanza** ante inconsistencias (instancia que no responde, versión en ejecución distinta de la registrada, estados incoherentes) ni ante una operación que requiere intervención, respetando las protecciones actuales.
- Cuando ya hay una empresa piloto elegida, el estado está persistido y la etapa sale directamente del servidor.

**Terminología (decisión consensuada).** Versión oficial (ESTABLE); nueva versión en evaluación, cuando corresponda al estado real; empresa piloto, la primera empresa actualizada; instancia disponible, la que no tiene empresas asignadas. Se conservan los identificadores técnicos internos.

**Restricciones.** Reutilizar componentes, servicios, contratos y protecciones, sin duplicar reglas del backend ni crear un motor de distribución. Sin cambios de contratos, tablas ni persistencia sin justificarlos y consultar. Sin refactorizaciones innecesarias ni 6D/6E. Se conservan las decisiones de seguridad, respaldo, migración, verificación y recuperación. Las limitaciones aprobadas de 6C siguen vigentes.

**Relación con el Roadmap.** Contribuye al pendiente 23 (ayuda contextual). La adaptación a teléfonos sigue en el pendiente 24, fuera de este alcance.

**Implementación (18/12/2026, sólo frontend; versionada en el commit `6848aec`).**

- **Archivos nuevos** (`frontend/src/components/admin/`): `ActualizacionAdmin.jsx` (contenedor: una sola operación del ejecutor, consultas de distribución, mantenimiento e infraestructura, ventana única de progreso, resultado, error e intervención), `InformacionActualizacion.jsx` (pantalla general), `EtapasActualizacion.jsx` (secuencia de etapas, local, sin ampliar el Design System), `PasosActualizacion.jsx` (un panel por etapa), `TablaEmpresas.jsx` y `estadoActualizacion.js` (reglas puras: etapa, paso, «lo realizado» y rótulos de instancias). Pruebas: `frontend/tests/estadoActualizacion.test.mjs`.
- **Modificados:** `AdminPage.jsx` (monta `ActualizacionAdmin` en lugar de `VersionesAdmin` y `DistribucionAdmin`; `MantenimientoAdmin` no cambia), `VersionesAdmin.jsx` (ahora es la sección plegable «Detalles de infraestructura», con la misma información), `InstalacionVersion.jsx` (usa la operación compartida, el botón principal y el pedido de búsqueda del asistente), `useOperacion.js` (expone `consultada`, para no decidir la etapa antes de conocer la última operación), `estadoDistribucion.js` (`resumirCiclo` ya no redacta textos: sólo datos y permisos; `avanceEmpresas` agrega la ruta del respaldo de las empresas actualizadas). **Eliminado:** `DistribucionAdmin.jsx`, cuyo contenido pasó a `ActualizacionAdmin`, `PasosActualizacion` y `TablaEmpresas`.
- **Sin cambios** en backend, base de datos, ejecutor, contratos ni publicación. Las reglas siguen en el servidor: el frontend sólo habilita o deshabilita controles y no duplica reglas.
- **Cómo se decide la etapa.** Todo sale del estado real del servidor (distribución, mantenimiento, infraestructura y última operación). El navegador sólo guarda la ventana abierta y, hasta elegir la empresa piloto, la confirmación de «Utilizar versión ya instalada»: si se recarga antes de elegirla, vuelve a preguntar.
- **«Operaciones que requieren intervención».** Se aplicó a la elección y el reconocimiento de la versión nueva (de la etapa 1 a la 2): no se avanza. No se bloquea la recuperación ya aprobada en 21.5 (confirmar de nuevo y repetir): una distribución interrumpida no deja al asistente sin salida.
- **Etapas.** Instalar → Evaluar (elegir empresa piloto, anunciar, confirmar, actualizar, habilitar, aprobar) → Distribuir (actualizadas y pendientes, una, varias o todas, suspender, reanudar) → Finalizar (condiciones y promover). Suspender se separa visualmente y se muestra con un recuadro propio. Con una operación en curso, la guía dice «Esperar el resultado».
- **Terminología aplicada:** «versión oficial» (ESTABLE), «nueva versión en evaluación», «empresa piloto», «instancia disponible». Los identificadores ESTABLE y PILOTO se conservan en etiquetas, mensajes del servidor y tablas técnicas.

**Verificación de desarrollo (18/12/2026).**

- **Pruebas puras:** `estadoActualizacion` y `estadoDistribucion`, 10 de 10. Cubren la versión heredada tras promover (no se presume nueva), la instalación coincidente (con y sin `tipo` en la operación), inconsistencias e intervención, la progresión evaluar → distribuir → finalizar a partir del estado persistido, el aviso durante la distribución y la empresa piloto inactiva. Suite completa de `frontend/tests`: 1420 de 1421; falla `labo2PieEstructurado.test.mjs` (Laboratorio 2, «Nanni»), ajeno a este cambio (ver Hallazgos).
- **Lint** sobre `src/components/admin`, `adminService.js` y las dos pruebas: sin errores. `npm run build` y `npm run build:central`: correctos.
- **Navegador, con SES Central simulada** (ejecutor real, instancias y distribución simuladas, tres empresas): caso ambiguo con «Utilizar versión ya instalada» y su confirmación; elección de la empresa piloto; recargar la página en tres puntos (piloto elegida, piloto operando en evaluación, distribución con empresas bloqueadas) recuperando la etapa del servidor (la distribución interrumpida se observó sin recargar); anunciar, confirmar, actualizar y habilitar la piloto; aprobar, suspender y volver a aprobar; distribución a dos empresas con falla simulada en la segunda (ventana de intervención, reanudación al aprobar de nuevo); finalizar y promover; estado posterior a la promoción con la versión anterior en la instancia disponible, sin presentarla como nueva; instalación completada y coincidente reconocida sola; ruta del respaldo previo visible por empresa actualizada y por empresa fallida.
- **Límite:** la instalación real y la descarga de versiones no se simularon (no se publicó una tercera versión, por decisión del propietario): la ruta «instalación completada ⇒ nueva» se cubrió con pruebas y con una operación sembrada.

**Pendiente de validación en VirtualBox** (sin repetir fallos ya superados): pantalla inicial con el estado actual (B ESTABLE `prueba.1`, A PILOTO `prueba.2` heredada: debe preguntar, no darla por nueva); ciclo completo desde el asistente usando «Utilizar versión ya instalada»; cerrar y reabrir en evaluación y en distribución; ruta del respaldo en los resultados; mantenimiento general por empresa intacto.

**Hallazgos fuera de alcance (informados, sin resolver).**

- `frontend/tests/labo2PieEstructurado.test.mjs:170`, «Nanni (ejecución guardada)»: `TypeError: Cannot read properties of undefined (reading 'etiqueta')`. No importa nada de administración; no se investigó la causa.
- Al abrir el asistente aparecían dos selectores «Aviso» (el del asistente y el de «Mantenimiento por empresa»). **Resuelto** por la separación en dos opciones de administración (ver abajo): ya no conviven en la misma pantalla.
- La barra de pestañas de `AdminPage` desborda el ancho en un teléfono (pendiente 24); los componentes nuevos no agregan desborde. Con la opción nueva la barra tiene una pestaña más.

**Primera revisión en VirtualBox y ajustes de UX (decisiones consensuadas, 18/12/2026).** SES Central se actualizó en la VM a la versión `c63f83f-sin-commit` (sólo Central; A, B y PostgreSQL sin tocar) y el propietario revisó la pantalla general: **aprobó el diseño general** y pidió dos modificaciones, autorizadas **sólo en frontend**, sin alterar contratos, reglas, estados ni mecanismos:

1. **Tarjeta de la instancia disponible.** Sin una actualización en curso, la tarjeta **no muestra la versión** que conserva la instancia disponible: muestra «Instancia A/B», «Disponible para recibir una nueva versión» y «Sin empresas asignadas». Se elimina la leyenda «Conserva una versión que no se presume nueva». La versión sigue visible en «Detalles de infraestructura». Cuando hay una versión instalada o elegida expresamente para evaluar, se muestra con el rótulo «Versión nueva» y una nota («Nueva versión instalada, lista para evaluar.», «Versión elegida expresamente para evaluar.» o «Nueva versión lista para evaluar.», si ya hay empresa piloto). Lógica en `describirInstancias` (`estadoActualizacion.js`) y su prueba; la tarjeta en `InformacionActualizacion.jsx`. También se muestra la versión cuando la instancia ya tiene empresas (nueva versión en evaluación).
2. **Dos opciones de administración independientes**, para que el Supervisor no confunda los procedimientos. «Mantenimiento y versiones» se reemplaza (sólo en SES Central) por **«Actualización de versiones»** (pantalla general, asistente y todas las acciones de mantenimiento asociadas a la distribución) y **«Mantenimiento por empresa»** (detener y rehabilitar temporalmente empresas por otros motivos, con sus funcionalidades de siempre). La descripción de esta última ya no sugiere una actualización de versión: «Detené y rehabilitá temporalmente a cada empresa, por ejemplo para una tarea de soporte o una intervención en su base»; en su ayuda y en la confirmación de «Anunciar a todas» se quitaron las referencias al cambio de versión, y se agregó una nota que remite a «Actualización de versiones» (sólo en Central). En la pantalla de una instancia comercial el rótulo sigue siendo «Mantenimiento». Cambios en `AdminPage.jsx` y `MantenimientoAdmin.jsx`.

Comprobación mínima: lint sin errores; pruebas de `estadoActualizacion`, `estadoDistribucion`, `estadoInstalacion` y `adminService` (24 de 24); `build` y `build:central` correctos; vista en el navegador con Central simulada (barra con las dos opciones, tarjeta de B sin versión ni leyenda, «Mantenimiento por empresa» sin contenido de actualización). No se repitieron las pruebas funcionales de distribución.

**Pregunta del «Confirmar» de Gama durante la simulación.** Fue una particularidad de la automatización, no una ambigüedad de la interfaz: el diálogo de confirmación es modal (capa completa, foco inicial en «Cancelar») y el script llamó a `click()` sobre el primer botón «Confirmar» del documento, que era el de la fila de Gama. Queda una similitud menor de rótulos (la fila dice «Confirmar» para el mantenimiento y el diálogo también), sin modificar.

**Validación del Wizard en VirtualBox y segunda ronda de ajustes (19/12/2026).**

*Comprobado en la VM* con SES Central `c63f83f-ux2-sin-commit` (sólo Central; A, B y PostgreSQL sin reinicio), informado por el propietario: recorrido completo del Wizard; continuidad al salir y volver al menú; evaluación de la empresa piloto y su acceso a los seis documentos; aprobación; distribución a la empresa restante; visualización de la ruta del respaldo; **promoción manual**. Estado final de la VM: **A ESTABLE `v1.1.0-prueba.2` con las dos empresas; B PILOTO `v1.1.0-prueba.1` sin empresas; ninguna actualización en curso.** El propietario **aprobó la interfaz general**.

*No comprobado en la VM:* la **finalización automática** y todos los ajustes de abajo (se implementaron después de esa validación); la instalación real de una versión distinta desde el Wizard (sólo había dos versiones publicadas); el rechazo de una promoción automática por el servidor en un caso real.

**Ajustes consensuados (19/12/2026).** Decisión del propietario y ChatGPT, tras ese recorrido:

1. **Instalar una versión no es actualizar una empresa.** «Instalar en PILOTO» pasa a **«Instalar en la instancia disponible»**, y los textos distinguen poner una versión a funcionar en una instancia Docker de actualizar empresas para que la usen. La **versión oficial se identifica en la lista pero no se ofrece instalarla**. La versión que ya está en la instancia disponible muestra **«Utilizar esta versión»** (y la guía conserva «Utilizar versión ya instalada»), con la confirmación expresa de siempre: no se presume nueva por su numeración. Se conservan todas las restricciones (empresas asignadas, evaluación iniciada) y la información técnica en «Detalles de infraestructura».
2. **Acciones por empresa según su estado real**, en el asistente y para todas las empresas, la piloto incluida: pendiente y operativa → **«Anunciar actualización»**; en aviso → **«Cancelar actualización»**; lista para actualizar → **«Actualizar»** y **«Cancelar actualización»**; actualizada pero bloqueada → **«Habilitar empresa»**; actualizada y operativa → sólo información, sin botones. «Cancelar actualización» antes de migrar **conserva el comportamiento existente** (anular el aviso, desbloquear o rehabilitar en su versión actual): **no cancela el ciclo ni restaura respaldos**, y los diálogos lo dicen. En la pestaña independiente «Mantenimiento por empresa» las acciones pasan a **«Anunciar mantenimiento»** y **«Anunciar mantenimiento a todas»**. Se conservan los tooltips, con textos y confirmaciones adaptados.
3. **Texto de la aprobación** (el propietario lo fijó): «Cuando estés conforme con el funcionamiento de la nueva versión en la empresa piloto, aprobala para permitir su distribución a las demás empresas. En la siguiente etapa podrás actualizar una empresa, varias seleccionadas o todas las restantes. La aprobación no actualiza ninguna empresa automáticamente. Podés esperar el tiempo que necesites y retomar el proceso más adelante.»
4. **Menos controles.** El selector del tiempo de aviso aparece sólo cuando hay una empresa a la que se puede anunciar una actualización; las empresas actualizadas y operativas no tienen botones; **«Suspender distribución» sólo se ofrece mientras queden empresas pendientes**. El resumen de la última operación pasa a titularse «Registro de la última operación (así terminó; el estado actual está arriba)» y, cuando el mensaje original dice «Falta habilitarlas desde SES Central» (texto del ejecutor, que no se modificó), agrega una línea **«Estado actual: …»** calculada con el estado de las empresas que abarcó (por ejemplo «Beta SRL: ya habilitada y operando»). El mensaje original se conserva.
5. **Finalización automática.** Cuando la versión está aprobada y todas las empresas activas están actualizadas, habilitadas y sin mantenimiento, **SES Central pide sola la promoción**, sin intervención del Supervisor y sin depender de que el navegador esté abierto.

**Mecanismo de la finalización automática (sin cambios de ejecutor, tablas ni contratos).**

- `backend/src/central/promocionAutomatica.js` (nuevo): Central **pide al ejecutor la misma acción `promover`** de siempre. El script del ejecutor **revalida todo** (versión aprobada y coincidente, todas las empresas activas en la instancia nueva, ninguna con mantenimiento, verificación de bases) y es atómico; el fallo queda registrado en la última operación. Central sólo antecede con una comprobación previa de las mismas condiciones, para no pedir una promoción que no corresponde.
- **Disparadores** en el servidor de Central: tras habilitar con éxito una empresa (`POST /api/admin/mantenimiento/:uuid/habilitar` con respuesta 2xx) y tras terminar la operación de aprobar (espera acotada, con sondeo cada 2 s hasta 5 min, de la operación devuelta por el ejecutor; si termina distinta de COMPLETADA o es reemplazada, no promueve).
- **Sin duplicados:** una sola evaluación a la vez en Central (en memoria), rechazo del ejecutor si hay otra operación en curso y el candado y el cambio de estado del propio script. **Sin reintentos automáticos:** un rechazo o un error queda en el registro del servidor y se resuelve con la acción manual.
- **Fallo:** no se presenta como finalizada. El asistente muestra «La finalización no se completó» con el motivo del ejecutor, las empresas quedan como estaban y la etapa 4 ofrece **«Reintentar la finalización»**, con confirmación, sobre la misma acción. Si la promoción no se inició (por ejemplo, el ejecutor estaba ocupado), la etapa 4 muestra «Finalizando la actualización» y **«Finalizar ahora»** como alternativa manual.
- **Límite conocido:** al no haber reintento automático, una promoción rechazada por una operación en curso del ejecutor en el momento exacto de la habilitación no se vuelve a pedir sola: queda el botón manual. El reinicio de Central entre dos disparadores tampoco la retoma; el siguiente habilitado o la acción manual sí.
- **La etapa 4 informa, no pide decisión:** «Finalizando la actualización» (en curso), «La finalización no se completó» (fallo) y, con la promoción completada y coherente con las instancias actuales, **«Actualización finalizada»** con su resultado, las cuatro etapas hechas y **«Empezar una nueva actualización»**. Ese resultado se reconstruye de la última operación del ejecutor (única que persiste); al pedir otra actualización, el asistente descarta esa finalización concreta, no las siguientes.
- La promoción **manual** del Wizard anterior se conserva como alternativa (sólo se muestra en los casos «pendiente» y «fallo»).

**Verificación de desarrollo (19/12/2026).** `backend/tests/promocionAutomatica.test.mjs` (10): reglas de cuándo corresponde promover (aprobación vigente, empresas activas actualizadas y habilitadas, inactivas, sin empresas, sin instancia ESTABLE), pedido exacto de `promover`, rechazo del ejecutor y error sin reintento ni excepción, dos evaluaciones simultáneas → un solo pedido, espera de la aprobación (COMPLETADA, FALLIDA, operación reemplazada, plazo agotado) y conexión con las rutas de Central (sólo habilitar con 2xx y aprobar aceptada disparan; las demás acciones y los rechazos no). Con `sesCentral`, `ejecutorInfraestructura` e `instalacionVersiones`: 44 de 44. `estadoActualizacion` suma pruebas de los pasos de finalización (pendiente, en curso, fallo, finalizada y su no coincidencia con las instancias) y de la nota de estado actual (11 de 11). Lint sin errores; `build` y `build:central` correctos. **Navegador con SES Central simulada y el código real de Central:** instalación y «Utilizar versión ya instalada»; elección de la piloto; acciones contextuales en cada estado (anunciar, aviso, confirmar, actualizar, habilitar empresa); texto de aprobación; distribución de las dos restantes con «Suspender» visible mientras había pendientes y oculto después; nota «Estado actual»; **promoción automática unos 5 s después de habilitar la última empresa**, con «Actualización finalizada» y las cuatro etapas hechas; «Empezar una nueva actualización»; pestaña «Mantenimiento por empresa» con «Anunciar mantenimiento». **No se repitieron los fallos de 6C ni se probó un fallo real de la promoción automática** (sólo con ejecutor simulado en pruebas automáticas).

**Observaciones sin resolver.**

- Al terminar la promoción, durante unos segundos el asistente puede mostrar la etapa 1 (con `Buscar nueva versión`) hasta que la consulta de la última operación se actualiza y aparece «Actualización finalizada». Es transitorio y no cambia ningún estado; no se corrigió.
- «Confirmar para actualizar» (empresa bloqueada, sin pedido del propietario): es el nombre que se dio a la acción `confirmar` en el asistente; queda a revisión del propietario.
- La falla ajena de `labo2PieEstructurado.test.mjs:170` sigue sin investigarse.

**Validación final en VirtualBox (19/12/2026, SES Central `c63f83f-ux3-sin-commit`; informada por el propietario).** Sólo se actualizó Central (A, B, PostgreSQL y Cloudflare sin tocar). **Comprobado:** los ajustes de interfaz de la segunda ronda y, sobre todo, la **promoción automática**, que se ejecutó sola, sin accionar el botón de promoción. Estado final: **B ESTABLE `v1.1.0-prueba.1` con las dos empresas operativas; A PILOTO `v1.1.0-prueba.2` sin empresas; ninguna actualización en curso;** las cuatro etapas figuran completadas; AdminPrueba accede a sus seis documentos y AdminPruebaB a sus tres desde `localhost:3002`. **No comprobado en la VM:** el fallo real de la promoción automática (sólo con ejecutor simulado en pruebas automáticas), la instalación de una versión publicada distinta (no se publicó una tercera) ni el cierre del navegador a mitad de una actualización como evidencia propia. Queda cerrada la validación del Wizard y de la finalización automática, salvo lo anterior.

**Últimos ajustes visuales consensuados (19/12/2026; sólo presentación, sin tocar estados, mantenimiento, distribución, promoción automática, backend ni ejecutor).** Se aplican a la empresa piloto y a las demás, en el asistente:

1. **«Lista para mantenimiento» → «Lista para actualizar»** cuando la empresa todavía no fue actualizada. «Mantenimiento por empresa» conserva «Lista para mantenimiento».
2. **Actualizada pero todavía bloqueada:** se muestran **«Actualización OK»** (verde) y **«Pendiente de habilitar»** (ámbar), en lugar del estado de mantenimiento.
3. **Ya habilitada:** se conserva «Operativa» y la indicación «Actualizada».
4. **«Confirmar para actualizar» en verde y «Cancelar actualización» en rojo**, con el `SESButton` existente: el rojo es su variante `danger`; no hay variante verde en el Design System, por lo que el verde se resuelve con clases en el propio botón, sin ampliar el Design System. Se mantiene el nombre «Confirmar para actualizar», aprobado por el propietario.

*Verificación focalizada:* lint sin errores; pruebas de administración (27 de 27); `build` y `build:central` correctos; en el navegador con Central simulada se vieron los rótulos, «Actualización OK» + «Pendiente de habilitar», «Operativa» + «Actualizada», y los colores calculados (verde de «Confirmar para actualizar», rojo de «Cancelar actualización»). No se repitió el recorrido en VirtualBox: el cambio se verá en la próxima instalación de Central.

### 21.7 Microobjetivo 6D.1: administración de respaldos desde SES Central (alcance aprobado, 20/12/2026)

**Estado: 6D.1 cerrada funcionalmente el 20/12/2026**, validada en VirtualBox por el propietario en dos pasos (ver «Validación real en VirtualBox» y «Validación real del respaldo en caliente»); versionada en el commit «feat: respaldos en caliente desde SES Central (etapa 6D.1)». El ajuste de mantenimiento desde la pantalla quedó **reemplazado** por el respaldo en caliente (nunca se desplegó); el formato de 24 horas sí se validó. 6D se divide en tres, cada uno con su autorización: **6D.1** respaldos (esta sección), **6D.2** restauración controlada y **6D.3** actualización independiente de SES Central. Las decisiones de 6D.2 y 6D.3 de abajo están consensuadas: **6D.2 se implementó y cerró después** (sección 21.8); **6D.3 sigue sin implementar**.

#### 6D.1: lo implementado

- **Pestaña «Respaldos y restauración»** en SES Central (sólo Central; no se toca el asistente de actualización ni «Mantenimiento por empresa»). Por ahora tiene **sólo respaldos**: la ayuda de la pantalla aclara que restaurar todavía no está disponible.
- **Lista de respaldos existentes**, incluidos los que SES genera solo al actualizar o trasladar una empresa: empresa, base respaldada, fecha, tamaño, cantidad de documentos y versión del paquete, con **filtro por empresa** (o por `ses_global`). Se arma con el manifiesto de cada respaldo; uno anterior sin manifiesto, o con manifiesto ilegible, se lista igual («Sin manifiesto») y no se oculta. Los respaldos no se modifican, no se mueven y no se borran.
- **Respaldo manual de una empresa**, con el mismo `respaldar.mjs` (a través de `respaldarDesdeCentral.mjs`) y la **imagen de SES Central**. *Decisión reemplazada (20/12/2026):* el criterio inicial era usar la imagen de la instancia comercial de la empresa; se descartó porque las versiones comerciales publicadas no contienen el script nuevo y el respaldo no podría validarse con ellas. La instancia de la empresa sólo se informa en el resultado. Se exige que la empresa esté **confirmada para mantenimiento** (estado «Lista para mantenimiento»: sin operaciones ni conexiones activas). La pantalla ofrece el botón sólo en ese estado y explica qué falta; **el servidor lo vuelve a exigir** (empresa activa y en LISTO) y el procedimiento sigue rechazando las conexiones. *Reemplazado el 20/12/2026: ya no exige mantenimiento (ver «Revisión: respaldo en caliente»).*
- **Respaldo de `ses_global` con SES funcionando.** La excepción al control de conexiones está **limitada al respaldo a pedido de `ses_global`** (en `respaldar` de `actualizacionBasesService.js`); **la actualización y la restauración conservan el control de conexiones**, igual que las migraciones. `ses_global` es compartida por Central y las dos instancias y siempre tiene conexiones.
- **Habilitación expresa:** el respaldo no cambia el mantenimiento. Al terminar, la empresa **sigue en «Lista para mantenimiento»** y se habilita desde «Mantenimiento por empresa», como siempre. *Reemplazado el 20/12/2026: el respaldo en caliente no cambia el mantenimiento ni requiere habilitar.*
- **Compatibilidad con las bases comerciales (revisada el 20/12/2026).** El respaldo **no migra**: sólo ejecuta `pg_dump`, lee `_prisma_migrations` y, si existe `compras_documentos`, las columnas `pdf_storage_key` y `pdf_sha256` (presentes desde la migración `20260822000000_documentos_compras`). Conserva íntegras las validaciones de mantenimiento, conexiones, identidad de la base, integridad (SHA-256) y copia de los PDF. `versionPaquete` del manifiesto es la versión del **paquete que generó el respaldo** (aquí, el de Central), no necesariamente la versión comercial de la empresa: por eso no sirve para decidir compatibilidad (6D.2).
- **Ejecutor restringido (protocolo 4).** Rutas nuevas, sólo con la acción fija: `GET /v1/respaldos` (lista), `GET /v1/respaldos/operacion` (última operación de respaldo) y `POST /v1/respaldos/pedido` con `{accion:'respaldar', empresa}` o `{accion:'respaldar', global:true}`; cualquier otro campo se rechaza («Pedido no válido»). Central reenvía **sólo** esos campos. **SES Central no accede al almacenamiento de respaldos ni a Docker:** el ejecutor corre los scripts `listarRespaldos.mjs` y `respaldarDesdeCentral.mjs` en el servicio `mantenimiento`, el único que monta `/datos/respaldos`.
- **Operación única compartida, registro aparte.** Respaldar, instalar y distribuir **no se superponen** (mismo bloqueo en el ejecutor). La **última operación de respaldo se guarda en otro archivo** (`respaldo.json`) para no pisar la de instalación o distribución, que el asistente usa como evidencia de que una versión nueva fue instalada. Si el ejecutor se reinicia a mitad de un respaldo, queda «requiere intervención» y no se repite solo.
- **Ventanas de progreso y resultado** reutilizadas (`VentanaOperacion`, `ResumenOperacion`), con el archivo generado, los documentos incluidos y el SHA-256.

**Imagen usada:** la de SES Central (`SES_CENTRAL_VERSION`) para listar, para respaldar `ses_global` y para respaldar empresas.

**Mecanismos reutilizados:** `respaldar`/`crearRespaldo` y su manifiesto, `estadoMantenimiento`, el ejecutor y su control de operación única, el servicio `mantenimiento` y el volumen de respaldos, el reenvío de Central y las ventanas de operación.

**Fuera de 6D.1 (pendientes futuros):** respaldos programados desde SES Central **reutilizando este mismo mecanismo** (propuesta futura, sin diseño), rotación y eliminación de respaldos, almacenamiento externo y recuperación completa en otro VPS.

#### Decisiones consensuadas para 6D.2 y 6D.3 (6D.2 implementada y cerrada, ver 21.8; 6D.3 implementada y cerrada, ver 21.9)

**6D.2, restauración controlada:**
- La restauración de `ses_global` **sigue siendo un procedimiento manual**.
- Se acepta guardar la credencial administrativa de PostgreSQL (`SES_PG_ADMIN_URL`) en un archivo legible **sólo por el ejecutor**, sin exponerla a Central.
- **No se permitirá restaurar desde la interfaz si no puede garantizarse que el esquema restaurado es compatible con la instancia comercial** donde quedará la empresa. La compatibilidad **no se asume** por `versionPaquete` ni por la cantidad de migraciones.
- Se conserva el mecanismo existente: base nueva con renombrado y preservación de la anterior como `_previa_<fecha>`.

**6D.3, actualización independiente de SES Central:**
- Actualizar Central independientemente de A y B, **sólo sin migraciones globales pendientes ni distribución en curso**.
- Reutilizar la descarga, la verificación, la instalación y la recuperación existentes. Las versiones `-sin-commit` no existen en GHCR: siguen instalándose a mano.

#### Verificación en desarrollo (20/12/2026)

- **Backend:** `respaldosCentral.test.mjs` (9): `ses_global` con conexiones activas se respalda; una empresa con conexiones se rechaza sin dejar archivos; la lista (orden, sin manifiesto, manifiesto ilegible o de otro archivo, carpeta inexistente); el servicio exige empresa activa y LISTO y rechaza combinaciones inválidas. `respaldosEjecutor.test.mjs` (9): imagen de Central también para las empresas, validación estricta del pedido, operación única compartida con instalar y distribuir, última operación aparte, reinicio a mitad de un respaldo, rutas del ejecutor real y reenvío de Central. Sin cambios en `sesCentral`, `ejecutorInfraestructura`, `instalacionVersiones`, `promocionAutomatica` y `distribucionEjecutor`, que siguen pasando.
- **Frontend:** `estadoRespaldos.test.mjs` (5); lint sin errores; `build` y `build:central` correctos.
- **No ejecutado:** nada en VirtualBox; tampoco el respaldo real contra PostgreSQL desde la pantalla ni el montaje real de `/datos/respaldos`. La pantalla no se recorrió en el navegador.

#### Procedimiento propuesto de validación en VirtualBox

Hay que **reinstalar el ejecutor del host** (cambió su código; sección 18 de INSTALACION-DOCKER) y actualizar sólo SES Central con una etiqueta local nueva (sección 21 de INSTALACION-DOCKER). Después:
1. La lista muestra los respaldos existentes, incluidos los automáticos de 6C, con empresa, base, fecha y tamaño; el filtro funciona.
2. Con una empresa operativa, «Respaldar» está deshabilitado y explica qué falta.
3. Anunciar y confirmar el mantenimiento de una empresa, respaldarla y comprobar en la VM el `.dump`, su `.dump.json` y su `.dump.documentos`; la empresa **sigue en mantenimiento** hasta habilitarla expresamente.
4. Respaldar `ses_global` con SES funcionando.
5. Con una operación en curso, no se permite otro respaldo; el asistente de actualización no cambia su estado tras un respaldo.
6. Los respaldos existentes quedan intactos.

#### Observaciones de la validación real en curso (19/12/2026)

- **ACORDADO — simplificar el recorrido de respaldo empresarial (implementación autorizada, pendiente).** El propietario observó que, para respaldar una empresa, la interfaz obliga a alternar entre «Respaldos y restauración» y «Mantenimiento por empresa» y aprobó ofrecer en la propia pantalla de respaldos las acciones contextuales de mantenimiento (anunciar, confirmar, cancelar cuando corresponda y habilitar expresamente), reutilizando `AccionesMantenimiento` y los servicios existentes. El respaldo exige la confirmación previa del mantenimiento y la habilitación sigue siendo una acción expresa.
- **ACORDADO — formato de hora de 24 horas (implementación autorizada, pendiente).** La lista de respaldos presenta horas de 12 horas sin indicador AM/PM con la configuración regional `es-AR`. Se reprodujo en el entorno local: el respaldo de las 21:36:36 UTC (18:36:36 en Buenos Aires) se muestra como 06:36:36. El propietario aprobó corregir la presentación en la pantalla de respaldos, incluidos los tiempos de la ventana y el resumen de operación, conservando el huso horario local.

#### Validación real en VirtualBox (20/12/2026, versión de Central `6848aec-resp1-sin-commit`)

Realizada por el propietario, bajo la coordinación de Codex. Comprobado:

- **Ejecutor con protocolo 4 operativo.**
- **Listado y filtros correctos.**
- **Respaldo de una empresa:** dump de **494.085 bytes** y **seis PDF**, todos con SHA-256 coincidente con el manifiesto.
- **Respaldo de `ses_global` con SES funcionando:** dump de **20.544 bytes** con SHA-256 coincidente.
- **Solicitudes concurrentes:** una respondió **HTTP 202** y la otra **HTTP 409** (operación única).
- **El Wizard de actualización se conservó** (no perdió su evidencia por el respaldo).
- **Inventario:** 33 respaldos al inicio y 36 al final; se conservaron las **88 entradas originales** (nada se modificó ni se borró).
- **A, B, PostgreSQL y Cloudflare continuaron funcionando.**

No se comprobó en esa validación el recorrido de mantenimiento desde la pantalla de respaldos ni el formato horario de abajo, que se implementaron después.

#### Ajustes de interfaz posteriores a la validación (20/12/2026; sólo frontend) — *el punto 1 quedó reemplazado por el respaldo en caliente y el paquete `respaldos2` no se desplegó; el punto 2 (24 horas) se validó con `respaldos3`*

1. **Mantenimiento desde «Respaldos y restauración».** La pantalla reutiliza `AccionesMantenimiento` y los servicios existentes de mantenimiento, para completar el recorrido en una sola pantalla: **anunciar** (aviso de 5 o 10 minutos), ver el **estado y la cuenta regresiva**, **confirmar**, **cancelar** cuando las reglas existentes lo permiten, **respaldar** con la empresa «Lista para mantenimiento» y **habilitarla** con la acción expresa y la confirmación de siempre. La ayuda y los mensajes reflejan ese recorrido. **Mientras hay un respaldo en curso se bloquean las acciones de mantenimiento y los nuevos pedidos de respaldo** de esta pantalla. No cambian las validaciones del servidor, los estados ni las restricciones.
2. **Formato de 24 horas**, con el huso horario local, en la lista de respaldos, el resumen de la última operación y los pasos de la ventana de resultado (también en esos componentes compartidos con «Actualización de versiones», sólo presentación). No se tocó el recuadro «Finalizó el…» del asistente de actualización.

Sin cambios de backend, ejecutor, PostgreSQL, contratos ni Docker Compose.

#### ACORDADO — respaldos completos en caliente (implementado y validado; ver «Revisión» y «Validación real del respaldo en caliente»)

El propietario aprobó reemplazar el mantenimiento obligatorio para los respaldos a pedido desde SES Central antes del cierre de 6D.1. El objetivo es respaldar la base y sus PDF mientras la empresa sigue operando. Queda **REEMPLAZADO** el requisito de anunciar, confirmar y habilitar la empresa para respaldarla desde Central, incluidos los controles de mantenimiento recientemente incorporados a «Respaldos y restauración». Se conserva la corrección de formato horario. Restauraciones, traslados y actualizaciones mantienen sus requisitos de mantenimiento y respaldos previos protegidos.

- PostgreSQL 17 ofrece respaldos lógicos concurrentes mediante `pg_dump`, y permite sincronizar su instantánea con otra sesión mediante `pg_export_snapshot()` y `pg_dump --snapshot` ([pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html), [sincronización de instantáneas](https://www.postgresql.org/docs/17/functions-admin.html#FUNCTIONS-SNAPSHOT-SYNCHRONIZATION)). En el código local, `crearRespaldo` hace el dump y luego consulta los PDF desde otra instantánea. `documentosComprasService` almacena el PDF antes del alta de su fila, y para eliminar un pendiente mueve el archivo a cuarentena antes del borrado de la fila y lo purga después. `documentStorage.put` impide sobrescribir una clave existente.
- **Criterio aprobado:** para un respaldo a pedido, obtener una instantánea estable exportada, leer desde ella las referencias documentales y usarla en `pg_dump`. Copiar y verificar exactamente esos PDF reutilizando la comprobación SHA-256 y el manifiesto actuales. Si un PDF exigido por la instantánea desaparece durante el respaldo o su huella es incorrecta, abortar el intento, conservar los respaldos anteriores, informar el motivo y permitir reintentar desde otra instantánea. El propietario acepta que un intento pueda fallar ante una eliminación concurrente. Las versiones comerciales A/B permanecen independientes de este mecanismo. Requiere validación con PostgreSQL real y documentos creados/eliminados concurrentemente.
- Si se necesita garantizar además que una eliminación concurrente no interrumpa el respaldo, evaluar la coordinación del borrado físico o una retención temporal del PDF. Eso implica cooperación de las versiones comerciales y un cambio separado de su flujo de eliminación; no se presupone implementado.
- Los respaldos de varias o todas las empresas podrían reutilizar el respaldo individual de forma secuencial, respetando el bloqueo único del ejecutor. Alcance y comportamiento de esa opción pendientes de decisión.

El respaldo en caliente y la adecuación de su interfaz quedan autorizados como revisión de 6D.1. El paquete `respaldos2` queda como evidencia de la implementación anterior y no se despliega, dado el cambio de criterio. La prueba real anterior sigue siendo evidencia del respaldo con mantenimiento; debe hacerse una prueba focalizada del nuevo comportamiento en caliente antes del cierre.

#### Revisión: respaldo en caliente de empresas (decisión consensuada, 20/12/2026; implementada, probada con PostgreSQL real y **validada en VirtualBox**)

**Reemplaza** el criterio anterior de exigir que la empresa estuviera en mantenimiento confirmado y sin conexiones (y el ajuste de interfaz que traía el mantenimiento a la pantalla de respaldos, que se **eliminó**). El respaldo a pedido desde SES Central de una empresa se hace **mientras sus usuarios operan**.

- **Instantánea consistente.** `crearRespaldo` (opción `enCaliente`) abre una transacción `REPEATABLE READ` con `pg_export_snapshot()` y, **dentro de ella**, lee las referencias documentales (`compras_documentos`) y las migraciones aplicadas y ejecuta `pg_dump --snapshot`. La transacción permanece abierta hasta que `pg_dump` termina y **se cierra siempre**, tanto en éxito como en error (commit o rollback).
- **PDF.** Se copian y verifican con los mecanismos existentes (SHA-256 contra el registrado, manifiesto). Los documentos son los de la instantánea: **lo registrado después de iniciado el respaldo no forma parte de él** (ni en el dump ni en el manifiesto ni en la copia).
- **Fallos.** Si desaparece un PDF necesario o falla su integridad, el respaldo **se aborta**, se eliminan el dump, el manifiesto y la carpeta de PDF **de ese intento**, se informa el motivo y se puede pedir de nuevo. Un respaldo anterior nunca se toca.
- **Alcance de la excepción.** `enCaliente` lo pasa **sólo** `respaldarDesdeCentral` (el respaldo a pedido de Central). **Conservan el control de conexiones y de mantenimiento** las actualizaciones, los traslados y las restauraciones, incluidos sus respaldos previos, y `respaldar.mjs` por línea de comandos. `ses_global` se respalda como antes (con SES funcionando; no tiene documentos).
- **Servidor.** `respaldarDesdeCentral` sigue exigiendo que la empresa exista y esté **activa**; ya no consulta el estado de mantenimiento.
- **Interfaz.** «Respaldos y restauración» ofrece **«Respaldar» directamente** para cada empresa activa del catálogo existente (`/admin/empresas`), más «Respaldar ses_global». Se conservan la lista, el filtro, el progreso, el resultado, las horas de 24 horas y el bloqueo mientras hay un respaldo en curso. Se **eliminaron** de esa pantalla las acciones de mantenimiento y sus estados auxiliares; «Mantenimiento por empresa» no cambia.
- **Ejecutor.** Protocolo 4 y bloqueo único compartido sin cambios; se ajustaron los mensajes (ya no hablan de mantenimiento) y el de interrupción.

*Pruebas con PostgreSQL real, en bases descartables (`actualizacionBases.test.mjs`, 33 de 33, 6 nuevas):* con una conexión activa el respaldo común se rechaza y el en caliente procede; un documento dado de alta **después** de la instantánea no entra y dump, manifiesto y PDF copiados coinciden; un documento requerido eliminado **durante** el respaldo lo aborta sin dejar archivos y el reintento es coherente; un PDF faltante o alterado es un fallo controlado; si `pg_dump` falla no queda ninguna sesión «idle in transaction» ni archivos; los respaldos anteriores se conservan; `ses_global` sigue funcionando y la actualización conserva su control de conexiones. También: `respaldosCentral` (9), `respaldosEjecutor` (9) y las pruebas de administración del frontend (33); lint, `build` y `build:central`.

**Limitaciones.** El respaldo en caliente garantiza coherencia con la instantánea; un documento eliminado por el flujo comercial durante el respaldo lo cancela (hay que repetirlo). La transacción exportadora tiene un tope de una hora. Una operación sin PDF registrados no copia documentos. **El rendimiento con carga comercial real permanece sin evaluar.**

#### Validación real del respaldo en caliente en VirtualBox (20/12/2026) y cierre de 6D.1

Validación funcional **satisfactoria, aprobada por el propietario**, con SES Central **`6848aec-resp3-sin-commit`** (paquete `respaldos3`; `respaldos2` **no se desplegó**). Comprobado **en la VM**:

- **Ejecutor con protocolo 4 operativo.**
- **Respaldo en caliente de SES Empresa de Prueba, con una sesión comercial activa**, y **acceso posterior a sus PDF**.
- **Archivo:** `compras_prueba_20261220T153450Z.dump`, de **494.085 bytes**, con **seis PDF** de SHA-256 coincidentes.
- **Las seis referencias documentales extraídas con `pg_restore` coinciden exactamente con el manifiesto.**
- **Interfaz simplificada** («Respaldar» directo) y **formato de 24 horas** validados.
- **Inventario:** 36 respaldos antes y 37 después; se conservaron las **95 entradas anteriores**.
- **A, B, PostgreSQL y Cloudflare permanecieron operativos.**

**Distinción de evidencia.** Las pruebas de **concurrencia documental** (alta después de la instantánea, eliminación durante el respaldo, PDF faltante o alterado, `pg_dump` fallido, cierre de la transacción) se hicieron **sólo en desarrollo**, con PostgreSQL real en bases descartables. **En VirtualBox no se provocó** una alta o baja concurrente de documentos: allí se validó el respaldo con una sesión activa, la coherencia del resultado y la interfaz. **El rendimiento con carga comercial real permanece sin evaluar.**

**Retorno de esta validación:** `SES_CENTRAL_VERSION=6848aec-resp1-sin-commit` (la versión anterior efectivamente desplegada).

**6D.1 queda cerrada funcionalmente.** **6D.2** (restauración controlada) se implementó y cerró después (sección 21.8); **6D.3** (actualización independiente de SES Central) y **6E** permanecen **pendientes y sin autorización**. *(Actualización posterior: 6E se validó y cerró el 22/12/2026; ver 21.10.)*

### 21.8 Microobjetivo 6D.2: restauración controlada de empresas — ACORDADO; IMPLEMENTADO; VALIDADO EN VIRTUALBOX; CERRADO FUNCIONALMENTE (20/12/2026)

**Estado:** diseño funcional y técnico aprobado por el propietario el 20/12/2026, posterior al cierre de 6D.1. **Implementado y probado en desarrollo el 20/12/2026** (ver «Implementación de 6D.2»); **versionado** en el commit «feat: restauración controlada de empresas desde SES Central (etapa 6D.2)». **Validado en VirtualBox por el propietario el 20/12/2026** (ver «Validación real de 6D.2»); los ajustes posteriores se validaron después en VirtualBox con `9494b57-rest2-sin-commit` (ver «Cierre de 6D.2»). **6D.2 queda cerrada funcionalmente.** Se conservan las decisiones consensuadas de 21.7.

**Objetivo funcional:** ofrecer al Supervisor la restauración de un respaldo de una empresa activa a su misma base y en su instancia comercial asignada, manteniendo operativas las demás empresas. `ses_global`, la recuperación en otro servidor y el cambio de instancia o versión permanecen fuera de este microobjetivo.

**Flujo acordado desde «Respaldos y restauración»:** seleccionar un respaldo empresarial identificable, mostrar sus datos y la instancia asignada, completar allí el mantenimiento individual mediante los controles existentes, confirmar explícitamente la restauración, ver su avance y resultado, y habilitar expresamente la empresa al terminar. Advertir que los datos posteriores al respaldo quedarán fuera de la base operativa y que HFSQL no se restaura. Los respaldos globales o sin identificación verificable se conservan visibles, sin ofrecer restauración desde la pantalla.

**Mecanismo:** reutilizar `restaurar` de `actualizacionBasesService.js`, la validación del manifiesto, el `pg_restore` de transacción única, la base temporal, la reposición de PDF sin sobrescribir ni borrar y el intercambio atómico por renombrado. La base original queda como `_previa_<fecha>`. Para la restauración desde Central, verificar el conjunto exacto de referencias documentales de la base temporal contra el manifiesto y la integridad de sus PDF antes del intercambio. Ante falta de información documental necesaria, conflicto o incompatibilidad, rechazar la sustitución. Conservar el procedimiento manual vigente.

**Compatibilidad estructural acordada:** obtener el catálogo de migraciones directamente de la instancia comercial asignada y en ejecución, mediante una acción fija y de sólo lectura del ejecutor (no inferirlo de la versión de Central, de `versionPaquete` del manifiesto o de la cantidad de migraciones). Reutilizar la comprobación exacta de migraciones aplicadas de SES y verificar, conforme al historial de Prisma, su identidad y contenido, sin fallidas ni pendientes ni desconocidas. Comprobarlo sobre la base temporal restaurada antes del intercambio; si no puede verificarse, no sustituir. La garantía se apoya en la arquitectura de cambios de esquema mediante migraciones. No aplicar migraciones ni cambiar la instancia automáticamente durante la restauración. Versiones comerciales distintas pueden ser compatibles si comparten las migraciones requeridas.

**Protección del mantenimiento:** reutilizar el cerrojo por empresa y la retirada persistente de confirmación del traslado (`tomarEmpresaSinTraslado`, `BLOQUEO_POR_TRASLADO`, comprobación condicionada de `mantenimientoListoEn`), que ya respetan las versiones actuales. Al inicio de la intervención, invalidar la confirmación anterior y bloquear el retorno a operación; devolver una nueva confirmación sólo al completar la restauración. Ante fallo o interrupción mantener la empresa bloqueada y exigir revisión explícita. El ejecutor comparte su bloqueo con respaldos, instalaciones y distribución, y conserva el registro de la última operación de actualización del Wizard. Reutilizar las ventanas de progreso y resultado de SES Central.

**Credencial administrativa:** archivo privado del anfitrión, por ejemplo `/etc/ses-ejecutor/postgres-admin.url`, propietario `root`, grupo `ses-ejecutor`, modo `0640`. Leerlo únicamente desde el ejecutor e inyectar `SES_PG_ADMIN_URL` en el entorno del contenedor temporal de mantenimiento dedicado a restaurar; no incluir el valor en argumentos, registros, respuestas, configuración de Central ni contenedores comerciales. La petición de restauración admite exclusivamente los identificadores autorizados de la empresa y del respaldo, con la ruta resuelta en el directorio fijo de respaldos.

**Validación prevista:** pruebas con bases descartables de PostgreSQL real sobre restauración válida, incompatibilidad con la instancia asignada (incluso igual cantidad de migraciones y nombres distintos), manifiesto/PDF incompletos o alterados, conservación de la base anterior, error antes del intercambio, bloqueo contra habilitación durante el procedimiento y operación única. Después, una validación focalizada en VirtualBox con una empresa de prueba, recuperación de datos y PDF, comprobación de `_previa_<fecha>`, habilitación expresa y continuidad de la otra empresa. La recuperación con cambios comerciales ya efectuados requiere decisión expresa del propietario (sección 10); ninguna restauración es automática.

#### Implementación de 6D.2 (20/12/2026; probada en desarrollo; validada después en VirtualBox, ver más abajo)

**Qué se agregó.** Todo se apoya en lo existente; no hay tablas ni migraciones nuevas, no se tocan las instancias A y B ni el procedimiento manual de restauración.

- **Restaurador (`actualizacionBasesService.js`).** `restaurar` acepta un `verificarTemporal` opcional que se ejecuta sobre la base temporal, después de la comprobación de migraciones y **antes** de reponer PDF e intercambiar. Sin él, el comportamiento manual no cambia. `leerDocumentos` se exporta para reutilizarlo.
- **Servicio nuevo `restauracionCentralService.js`** (script `backend/scripts/restaurarDesdeCentral.mjs`, que sólo recibe `--empresa`, `--respaldo` y `--catalogo`):
  - **Compatibilidad estructural (`verificarCompatibilidad`).** Compara el historial `_prisma_migrations` de la base temporal con el catálogo de la instancia asignada, por **nombre y checksum**. Rechaza catálogo inválido o duplicado, historial ausente, migraciones fallidas, desconocidas, pendientes o con otro checksum. No usa la versión de Central, `versionPaquete` ni la cantidad de migraciones: un conjunto con igual cantidad y nombres distintos se rechaza. Todos los mensajes terminan en «No se sustituyó la base.»
  - **Referencias documentales (`verificarReferenciasDocumentales`).** El conjunto exacto `storageKey|sha256` de la base temporal debe coincidir con el del manifiesto.
  - **Mantenimiento.** Toma el cerrojo `tomarEmpresaSinTraslado` y relee la empresa; **exige que esté «Lista para mantenimiento»**. Primero hace el *plan* (identidad, integridad y documentos del respaldo) **sin** retirar la confirmación: un respaldo inválido no deja la empresa bloqueada. Después retira la confirmación (`BLOQUEO_POR_TRASLADO`, `mantenimientoListoEn: null`), de modo que **no se puede habilitar, confirmar ni cancelar** durante la restauración, y ejecuta. Sólo tras el intercambio devuelve una **nueva** confirmación. Plazo de la transacción: 4 horas, como el traslado.
- **Ejecutor (protocolo 4, sin cambios de contrato).** Nueva acción fija `restaurar` en la misma ruta `/v1/respaldos/pedido` y con la misma operación única compartida. Admite sólo `{accion, empresa, archivo}` (empresa = UUID; archivo = nombre `*.dump`, nunca una ruta; sin `global`). Pasos: consultar la empresa, **leer el catálogo de migraciones de la instancia realmente instalada y en ejecución** (`docker compose exec` en `ses-a` o `ses-b`, con un código fijo y de sólo lectura) y restaurar con la **imagen de Central**. Estado final: *COMPLETADA*; *FALLIDA* si el propio script informó que falló antes de retirar la confirmación (no se modificó nada); *REQUIERE_INTERVENCION* si se retiró la confirmación, se intercambió, **o el resultado es desconocido** (ver «Corrección focalizada», más abajo). Si el ejecutor se reinicia a mitad de la operación se informa como interrumpida y la empresa **no se habilita sola**. El estado de la operación de distribución (`operacion.json`) no se toca.
- **Credencial.** El ejecutor lee `SES_PG_ADMIN_URL` de un archivo privado del anfitrión (por defecto `/etc/ses-ejecutor/postgres-admin.url`; configurable con `SES_EJECUTOR_PG_ADMIN`) y la inyecta sólo en el entorno del contenedor temporal (`docker compose run -e SES_PG_ADMIN_URL`, sin valor en los argumentos). No pasa por Central ni por el navegador, y los mensajes la ocultan. Configuración segura para VirtualBox: sección 21 de `INSTALACION-DOCKER.md`.
- **Central.** Ruta `POST /api/admin/respaldos/restauracion` con cuerpo fijo `{accion:'restaurar', empresa, archivo}`; la ruta de respaldos sigue forzando `respaldar`. `ses_global` no se puede restaurar desde la interfaz: ni el ejecutor admite `global` en la restauración ni, desde la corrección focalizada, el servicio acepta una empresa cuya base sea la global.
- **Interfaz («Respaldos y restauración»).** La lista de respaldos tiene la columna **Acción**: «Restaurar» sólo para un respaldo empresarial con manifiesto cuya empresa está activa en el catálogo con la **misma base** (y el mismo CUIT si ambos lo informan); en los demás casos explica por qué no (`ses_global` es manual, sin manifiesto, empresa inactiva). Al elegirlo se abre un panel con empresa, respaldo, fecha e **instancia asignada**, la secuencia *1 Anunciar, 2 Confirmar, 3 Restaurar, 4 Habilitar*, y los controles de mantenimiento **reutilizados** (`AccionesMantenimiento`). «Restaurar este respaldo» sólo se habilita con la empresa en «Lista para mantenimiento» y sin otra operación en curso; pide una confirmación expresa que explica la pérdida de lo registrado después del respaldo, que la base actual se conserva como copia «previa» sin eliminarse, que los PDF no se borran y que **HFSQL no se restaura**. La ventana de progreso y resultado es la existente (muestra la base `_previa_` y los PDF repuestos). **La empresa queda detenida hasta que el Supervisor la habilite expresamente.** Mientras hay una operación en curso se deshabilitan restaurar y respaldar. La pestaña de respaldos conserva el respaldo en caliente de 6D.1.

**Decisiones de diseño que conviene conocer**
- **Incompatibilidad detectada tarde.** La compatibilidad y las referencias se verifican sobre la base temporal; si fallan, la confirmación ya fue retirada y la empresa queda **bloqueada**: el Supervisor debe confirmar de nuevo el mantenimiento antes de habilitarla o reintentar. La base original no se modifica. Es la consecuencia aceptada de no reutilizar versiones ni cantidades como criterio.
- **Sin reintentos automáticos.** Ante un error se detiene y se informa; nada se repite solo (AGENTS.md, sección 8).
- **Se reutiliza la imagen de Central** para ejecutar el restaurador, como en los respaldos de 6D.1; la compatibilidad se decide con el catálogo de la instancia, no con esa imagen.

**Corrección focalizada antes de la validación en VirtualBox (20/12/2026; decisión consensuada del propietario, sin cambios de contrato ni del mecanismo de restauración)**
- **Resultado desconocido ≠ fallo confirmado (`ejecutor/respaldos.mjs`).** Desde que el script de restauración se inicia, el ejecutor sólo clasifica como *FALLIDA* o *REQUIERE_INTERVENCION* con el estado que **el propio script informa** (`ok:false` con `confirmacionRetirada` e `intercambiada`). Si no hay un informe válido —corte, plazo vencido, contenedor caído, salida ilegible, o código 0 con una salida que no es el informe de una restauración (`estado: 'RESTAURADA'` con `basePrevia`)— el estado es **REQUIERE_INTERVENCION** y el mensaje dice que no se sabe si la restauración se hizo, quedó a medias o no llegó a empezar, e indica **verificar en PostgreSQL las bases de la empresa (la actual y las `_nueva_` o `_previa_`) y que no quede un contenedor de mantenimiento en ejecución antes de reintentar o habilitar**. El informe de la operación queda con `resultadoDesconocido: true` y sin afirmar nada sobre la confirmación ni el intercambio. Antes se informaba *FALLIDA* («no se modificó nada»), lo que podía invitar a reintentar o habilitar sobre un estado incierto. Limitación asumida: un fallo de Docker Compose *antes* de que el script arranque tampoco produce informe y se trata igual (el aviso es conservador). Los pasos previos al script (credencial, consulta de la empresa, catálogo de migraciones) siguen siendo *FALLIDA* porque nada se modificó.
- **`ses_global` rechazada en el servicio (`restauracionCentralService.js`).** Si la base de la empresa es `ses_global` (sin distinguir mayúsculas ni espacios) o la de `SES_GLOBAL_DATABASE_URL`, se rechaza con «ses_global no se restaura desde SES Central… Usá el procedimiento manual», **antes** de tomar el cerrojo y sin retirar la confirmación ni tocar nada, aunque una fila de empresa estuviera configurada con ese nombre. Es una defensa adicional: el ejecutor y la interfaz ya no ofrecen esa operación.
- **Verificación:** `respaldosEjecutor` 23 de 23 (ocho variantes de salida sin informe válido, más el contraste con un fallo informado) y `restauracionCentralPostgres` 7 de 7 con PostgreSQL real (nueva prueba con tres grafías del nombre global: rechazo sin retirar la confirmación ni crear bases derivadas). No hay pruebas nuevas en VirtualBox.

**Verificación en desarrollo (20/12/2026)**
- **PostgreSQL real, bases descartables** (`restauracionCentralPostgres.test.mjs`, 6 de 6 antes de la corrección focalizada; 7 de 7 después): restauración correcta de base y PDF con la base `_previa_` conservada y nueva confirmación, e independencia del `versionPaquete`; imposibilidad de habilitar, confirmar o cancelar durante la restauración; migraciones incompatibles (igual cantidad con otros nombres, faltante, desconocida, checksum distinto, sin catálogo) con la base intacta y la empresa bloqueada pero reconfirmable; fallo antes del intercambio; y rechazo de manifiesto, respaldo o documentos inválidos (nombres con ruta, dump alterado, PDF alterado, CUIT ajeno, respaldo de `ses_global`, referencias distintas). Se confirmó que el checksum de Prisma es el SHA-256 de `migration.sql`. No quedaron bases descartables.
- **Ejecutor y servicio** (`respaldosEjecutor` 22 de 22 y 23 de 23 tras la corrección focalizada, `restauracionCentral` 4 de 4): validación estricta del pedido, imagen e instancia, credencial sólo en el entorno de esa llamada y ausente de argumentos y mensajes, estados FALLIDA y REQUIERE_INTERVENCION, operación única y `operacion.json` intacto, reinicio a mitad, socket y proxy de Central.
- **Regresión:** `actualizacionBases` y `respaldosCentral` (42 de 42, PostgreSQL real) y las del ejecutor, Central, distribución, instalación y promoción (75 de 75).
- **Frontend:** 37 de 37 en las pruebas de respaldos, actualización, distribución, instalación y servicio de administración, con las reglas nuevas (qué respaldo se puede restaurar, guía por estado y presentación); lint de administración sin errores; `build` y `build:central` correctos.
- **Navegador con una Central simulada** (sólo la pantalla; la operación del servidor es simulada): recorrido completo anunciar, confirmar, restaurar y habilitar de una empresa, con la confirmación expresa, la ventana de progreso y resultado, la nueva confirmación y la habilitación; el caso de incompatibilidad con la ventana «requiere intervención» y la empresa bloqueada; y los respaldos no restaurables con su motivo.

**No comprobado al implementar** (lo comprobado después en la VM está en «Validación real de 6D.2»). La restauración real en VirtualBox (ejecutor, credencial, catálogo de las instancias reales y base restaurada), el rendimiento con carga real y la restauración de una base muy grande. Tampoco se probó un reinicio real del ejecutor a mitad de una restauración (sólo simulado).

**Limitaciones.** No hay reintento automático. Una interrupción puede dejar una base `_nueva_` o `_previa_` para revisar a mano (la empresa permanece bloqueada). Sólo se restaura a la misma empresa, base e instancia. `ses_global` es manual. No se eliminan bases previas, respaldos ni documentos (la limpieza sigue siendo una etapa futura). La falla previa de `mantenimientoEstado.test.mjs` y la de Laboratorio 2 siguen sin tocarse.

**Procedimiento propuesto de validación en VirtualBox** (el paquete `restauracion1`, etiqueta local `9494b57-rest1-sin-commit`; la instalación está en la sección 21 de `INSTALACION-DOCKER.md`)
1. Crear la credencial, reinstalar el ejecutor y actualizar sólo Central (A, B y PostgreSQL no se reinician).
2. En «Respaldos y restauración», comprobar que sólo los respaldos empresariales identificables ofrecen «Restaurar» y que el resto explica por qué.
3. Con una empresa de prueba: generar un respaldo, registrar a mano una referencia de lo existente (por ejemplo la cantidad de documentos), anunciar y confirmar el mantenimiento, restaurar y revisar la ventana (base `_previa_`, PDF), comprobar que el ingreso sigue bloqueado y **habilitar expresamente**.
4. Comprobar los datos restaurados y la base `_previa_` en PostgreSQL, y que las demás empresas siguieron operando.
5. Intentar restaurar con la empresa **operativa** (debe estar deshabilitado) y pedir dos operaciones a la vez (la segunda se rechaza).
6. El rechazo por incompatibilidad real requiere un respaldo de otra versión del esquema; sólo se probaría con un respaldo anterior a una migración, y queda a decisión del propietario.

**Observaciones surgidas durante la validación real de 6D.2 (20/12/2026; aprobadas por el propietario e implementadas en los ajustes de más abajo):**
- Al habilitar la empresa después de una restauración exitosa, el panel sigue abierto y vuelve al paso 1 («Anunciar mantenimiento»), aunque el procedimiento haya terminado. Se propone finalizar y cerrar ese panel cuando la habilitación se complete, conservando el registro de la última restauración e informando el estado actual de la empresa (operativa) junto a los datos históricos de la operación.
- La sección «Generar un respaldo» presenta la etiqueta «Operando» aun si la empresa está confirmada para mantenimiento, porque su disponibilidad para respaldar se deriva de que está activa en el catálogo. Propuesta: evitar presentar esa disponibilidad como estado operativo real y conservar el acceso al respaldo en caliente conforme a las reglas de 6D.1.
- El primer intento real de restauración se rechazó por autenticación de `ses_admin`; el mensaje de Central fue genérico y la empresa quedó bloqueada. El propietario verificó la contraseña configurada en el contenedor PostgreSQL y regeneró el archivo privado de la credencial sin mostrar su contenido; luego reconfirmó el mantenimiento y la restauración se completó. Propuesta: informar de forma explícita el fallo de autenticación administrativa, sin exponer credenciales, y documentar esa comprobación de instalación.

#### Validación real de 6D.2 en VirtualBox (20/12/2026)

El propietario informó la validación **funcional y técnica como satisfactoria**, con el paquete `restauracion1` (ejecutor, credencial administrativa y Central actualizados según la sección 21 de `INSTALACION-DOCKER.md`). Se comprobó el recorrido completo en una empresa de prueba desde «Respaldos y restauración» (anunciar y confirmar el mantenimiento, restaurar y habilitar expresamente), la conservación de la base anterior como `compras_prueba_previa_20261220215726` y la operación de ambas empresas. Las verificaciones técnicas finales pedidas por SSH fueron: estado y versiones de SES Central, A, B, PostgreSQL y Cloudflare; estado del ejecutor; inventario de respaldos (37 archivos `.dump` y 98 entradas); conservación de esa base `_previa_`; ausencia de bases temporales de la restauración; integridad de los seis PDF restaurados contra el manifiesto; y estado operativo de ambas empresas. **El propietario las informó satisfactorias; su salida detallada no se incorporó a este registro y el agente no pudo ejecutarlas (sin acceso a la VM).**

**Primer intento real.** Se rechazó por la autenticación administrativa de PostgreSQL (`ses_admin`): el mensaje de Central fue genérico y la empresa quedó bloqueada. El propietario verificó la clave configurada en el contenedor de PostgreSQL y regeneró el archivo privado de la credencial sin mostrar su contenido; reconfirmó el mantenimiento y la restauración se completó. De ahí el ajuste 3 de más abajo.

**No comprobado en la VM:** el rechazo por una incompatibilidad real de migraciones (sólo en desarrollo, con PostgreSQL real), un corte real del ejecutor o del contenedor a mitad de una restauración, un resultado desconocido real, una base grande y el rendimiento con carga real.

#### Ajustes posteriores a la validación (20/12/2026; decisión del propietario; implementados y probados en desarrollo; validados después en VirtualBox, salvo el mensaje de autenticación; ver «Cierre de 6D.2»)

Paquete `restauracion2`, etiqueta Docker local `9494b57-rest2-sin-commit`. Sin cambios de contrato, de tablas ni del mecanismo de restauración; el ejecutor es el mismo que el de `restauracion1`.

1. **El panel de restauración se cierra al habilitar.** `AccionesMantenimiento` marca la confirmación de «Habilitar»; `RestauracionPanel` se cierra cuando el servidor aceptó la habilitación **y la empresa venía de ser restaurada** (si la habilitación falla, el panel sigue abierto; «Cerrar» no cambia). El resumen de la última operación se conserva y se le agrega la línea **«Estado actual»**, tomada del estado de mantenimiento real de esa empresa, que distingue el resultado histórico («la empresa sigue en mantenimiento…») del estado de ahora: habilitada y operativa, sigue en mantenimiento (con la indicación de habilitarla), bloqueada o con un aviso en curso. Si no se puede consultar, no afirma nada. **Corrección de la revisión:** la línea se vuelve a consultar al abrir, al cambiar la operación, al cerrar el panel, al pulsar «Actualizar consulta» y cada 10 segundos mientras haya una restauración a la vista (antes «Actualizar consulta» no la refrescaba y podía quedar desactualizada).
2. **Etiqueta «Operando» de «Generar un respaldo».** Era contradictoria durante un mantenimiento porque se derivaba de que la empresa estuviera activa en el catálogo, no de su estado real. Ahora dice **«Respaldo en caliente»** y aclara que no hace falta detenerla: se respalda sin detener a sus usuarios, esté operando o en mantenimiento (el respaldo no exige mantenimiento desde 6D.1). No presenta ningún estado operativo de la empresa.
3. **Mensaje específico ante el rechazo de la autenticación administrativa (`restauracionCentralService.js`).** Un rechazo de PostgreSQL al usuario de `SES_PG_ADMIN_URL` (error `P1000` de Prisma, «authentication failed» o `28P01`) se informa con un texto fijo: PostgreSQL rechazó la credencial administrativa del ejecutor; revisar el archivo de esa credencial y que su clave coincida con la del usuario administrativo (sección 21 de `INSTALACION-DOCKER.md`); no se sustituyó la base. El mensaje **no incluye ningún dato de la credencial** (ni la clave ni el usuario), y el rechazo de **otro** usuario (el de la base de la empresa) no se confunde con éste. **Corrección de la revisión:** el usuario que nombra el error se compara de forma **exacta** con el de `SES_PG_ADMIN_URL` (antes bastaba con que lo contuviera, y `ses_admin_app` se confundía con `ses_admin`); si el error no nombra ningún usuario y el administrativo es conocido, tampoco se atribuye a la credencial administrativa. El estado final sigue siendo *REQUIERE_INTERVENCION* con la empresa bloqueada, porque la credencial recién se usa en la ejecución, después de retirar la confirmación; la base original no se toca y se reconfirma el mantenimiento para reintentar. **Límite conocido, no implementado por no haberse pedido:** comprobar la credencial *antes* de retirar la confirmación evitaría bloquear a la empresa ante una clave mal cargada.

**Verificación en desarrollo (20/12/2026).** Servicio: 5 de 5 (nueva prueba del reconocimiento del rechazo y de que no se confunde con otro usuario —incluidos `ses_admin_app`, `xses_admin`, otra grafía y un usuario sólo mencionado en el texto— ni expone la clave). PostgreSQL real con bases descartables: 8 de 8 (nueva prueba con el rechazo simulado en la ejecución: mensaje propio sin la clave ni el usuario, confirmación retirada, base y documentos intactos, sin bases `_nueva_` o `_previa_`, y un error distinto que no se disfraza de autenticación). Frontend: 38 de 38 en las pruebas de respaldos, actualización, distribución, instalación y servicio de administración (nueva prueba del «Estado actual»); lint de administración sin errores; `build` y `build:central` correctos. En el navegador, con una Central simulada: recorrido anunciar, confirmar, restaurar y habilitar (el panel se cierra y el resumen muestra «Estado actual: … habilitada y operativa»), la nueva etiqueta de «Generar un respaldo» y, tras la corrección de la revisión, que al cambiar el estado de la empresa por fuera de la pantalla la línea «Estado actual» sigue desactualizada hasta pulsar «Actualizar consulta» (que la corrige al instante) o hasta la consulta periódica de 10 segundos (aviso en curso). No se repitió la regresión completa ni se probó en VirtualBox.

#### Cierre de 6D.2 (20/12/2026)

**6D.2 queda cerrada funcionalmente y versionada** en el commit «feat: restauración controlada de empresas desde SES Central (etapa 6D.2)». Los paquetes y etiquetas locales usados en las validaciones se conservan como registro histórico (`restauracion1`, `9494b57-rest1-sin-commit`; `restauracion2`, `9494b57-rest2-sin-commit`): el sufijo `-sin-commit` describe cómo se prepararon entonces, no el estado actual del repositorio. Validación real en VirtualBox con SES Central `9494b57-rest2-sin-commit` (paquete `restauracion2`), informada por el propietario:
- la etiqueta **«Respaldo en caliente»** en «Generar un respaldo» (ajuste 2);
- la **actualización del «Estado actual»** de la última restauración durante el mantenimiento (ajuste 1 y su corrección de la revisión; el registro no detalla si se la observó por la consulta periódica o por «Actualizar consulta»);
- el **cierre automático del panel** al habilitar la empresa restaurada (ajuste 1).

Para esa ronda se **aprovechó la restauración anterior: no se sustituyó otra vez la base** (la restauración con sustitución se validó antes, con `restauracion1`).

**Comprobado sólo en desarrollo, no en la VM:** el **mensaje específico de autenticación administrativa** y la **comparación exacta del usuario** (PostgreSQL real con el rechazo simulado y pruebas unitarias; ver «Verificación en desarrollo»). El primer intento real de la validación anterior fue el que motivó el ajuste, pero el mensaje nuevo no se reprodujo en la VM.

**Sin comprobar en la VM (se mantiene):** el rechazo por una incompatibilidad real de migraciones, un corte real del ejecutor o del contenedor a mitad de una restauración, un resultado desconocido real, una base grande y el rendimiento con carga real.

**Fuera de 6D.2:** 6D.3 (actualización independiente de SES Central) y 6E siguen **pendientes y sin autorización**. El aviso de 1 minuto queda para la próxima versión comercial, y el límite conocido de la credencial (comprobarla antes de retirar la confirmación) no se implementó por no haberse pedido. *(Actualización posterior: 6E se validó y cerró el 22/12/2026; ver 21.10.)*

**Pendiente (propuesta acordada, sin implementar):** el aviso de mantenimiento de **1 minuto** queda para la próxima versión comercial (ver el acuerdo de la sección 7: lo valida `mantenimientoEmpresaService.js` en las instancias comerciales, hoy sólo 5 y 10).

### 21.9 Microobjetivo 6D.3: actualización independiente de SES Central — CERRADO FUNCIONALMENTE (21/12/2026)

**Cierre:** validado en VirtualBox y aprobado por Codex; ver «Validación de los ajustes de cierre y cierre de 6D.3», al final de la sección. Los apartados que siguen conservan el diseño y el recorrido en el orden en que ocurrieron, con el estado que tenían en ese momento.

**Estado:** el propietario ratificó continuar con la actualización controlada de una única instancia de SES Central (20/12/2026). Continúan vigentes las decisiones de 20.1 (puntos 24 a 28) y 21.7: actualizar Central independientemente de A y B, sólo sin migraciones globales pendientes y sin distribución en curso. 6D.1 y 6D.2 están cerradas. El diseño técnico que sigue desarrolla este alcance; al redactarlo, la implementación aún no se había realizado.

**Objetivo funcional:** el Supervisor puede buscar, elegir e instalar una versión publicada de SES Central desde su propia interfaz, conocer el resultado y recuperar el servicio anterior ante un fallo de instalación. La operación conserva las versiones, roles, asignaciones, contenedores y bases de las instancias comerciales. Las sesiones vigentes siguen sujetas a las reglas habituales.

#### Diagnóstico del diseño vigente

- Aunque se ejecuta por separado, `ses-central` también atiende la autenticación y el enrutamiento HTTP de `/compras/`. Cloudflare Tunnel tiene ese servicio como destino. Su recreación interrumpe temporalmente el acceso público de todas las empresas, incluso si A, B y PostgreSQL siguen en ejecución. Hoy `backend/central.js` termina el proceso al recibir SIGTERM y no espera las peticiones HTTP en curso.
- Compose admite `SES_CENTRAL_VERSION` independiente y el procedimiento manual ya ejecuta `docker compose up -d --no-deps ses-central`. Hoy las imágenes provienen del mismo paquete `ses-compras`, que contiene ambos frontends y backends; se publican manualmente por etiqueta Git en GHCR. La independencia de paquetes e imágenes prevista en 20.1 es una decisión anterior todavía no materializada. Se propone utilizar ese artefacto común para 6D.3, con elección e instalación independientes de Central.
- El ejecutor del anfitrión (protocolo 4) ya descarga y verifica la imagen por digest, conserva `.env`, registra las operaciones en disco y controla que las instalaciones, distribuciones, respaldos y restauraciones sean excluyentes. No depende de que Central ni el navegador continúen en ejecución. El estado de la instalación comercial y de la distribución comparte `operacion.json`, y los respaldos tienen su registro propio.
- `actualizarGlobal.mjs` sin `--execute` informa migraciones pendientes, fallidas o desconocidas sin modificar la base. Actualmente comprueba nombres, mientras que 6D.2 incorporó la comprobación por nombre y checksum del catálogo Prisma. La respuesta satisfactoria de `/api/status` de Central comprueba `ses_global` mediante `SELECT 1`, pero no incluye la versión ejecutada.

#### Flujo funcional propuesto

1. Agregar «Actualización de SES Central» como opción propia de administración, disponible sólo al Supervisor. Mostrar la versión en ejecución, la disponibilidad del ejecutor y la última actualización de Central. Conservar la pantalla y el asistente de actualización comercial.
2. «Buscar nueva versión» reutiliza el listado de GHCR. Se identifica la versión elegida mediante etiqueta y digest y se informa que el destino es exclusivamente SES Central. La elegibilidad definitiva se comprueba en el ejecutor con la imagen exacta descargada.
3. Si hay una distribución en curso, una operación de infraestructura activa o una incompatibilidad global, presentar el motivo y mantener el servicio vigente. Una versión disponible en PILOTO sin empresa piloto elegida ni distribución comenzada no impide por sí sola actualizar Central.
4. Confirmación expresa de la instalación, incluyendo el aviso de que habrá una interrupción temporal del acceso de todos los usuarios. Se propone programarla operativamente en una franja sin actividad comercial. Para evitar interrumpir peticiones ya admitidas por Central, se propone una preparación de reinicio controlada por el ejecutor: cerrar la admisión de nuevas peticiones operativas, esperar las respuestas pendientes y, si el drenaje no concluye, abandonar el intento y restablecer la admisión antes de sustituir el contenedor. Esto requiere diseño técnico focalizado. A y B continúan ejecutando su procesamiento; no se anuncia, confirma ni habilita el mantenimiento individual de empresas para cambiar Central.
5. Mostrar la ventana de progreso existente con versión anterior, destino, versión solicitada y pasos reales. Durante la sustitución la propia interfaz puede perder conexión: mostrar la última información recibida y la espera de reconexión, sin concluir que falló ni reenviar automáticamente la instalación. Al restablecerse Central, recuperar el resultado de la operación por su identificador, incluso después de recargar, cerrar el navegador o volver a autenticarse. Recargar Central para obtener el frontend de la nueva versión.
6. Resultados: instalada y verificada; error antes del cambio; error con recuperación verificada de la versión anterior; requiere intervención si no se pudo verificar el estado o recuperar. Si Central no vuelve a responder, el ejecutor y el procedimiento manual del anfitrión permiten consultar el resultado y recuperar el servicio.

#### Diseño técnico propuesto

- Nueva operación fija de instalación de Central, accesible por el mismo socket privado, con autenticación del Supervisor en Central. Admitir sólo versión y digest del repositorio configurado, destino fijo `ses-central`, y compartir el bloqueo único del ejecutor. Guardar su última operación por separado para que el Wizard comercial y la pantalla de respaldos conserven sus propios resultados. La operación es asíncrona y persiste antes de responder; una nueva Central debe poder consultar el mismo contrato. Protocolo del ejecutor a versionar de forma compatible con las operaciones anteriores.
- Reutilizar las comprobaciones de instalación de 6B: digest del registro y de la imagen, identidad Linux/amd64, etiquetas OCI y `VERSION.json`, rechazo de etiquetas locales en conflicto, conservación de la imagen actual y de la configuración privada. Se exige que `SES_CENTRAL_VERSION` esté definida explícitamente y que coincidan la versión configurada y la que se ejecuta. No se admiten imágenes `-sin-commit` desde GHCR.
- Comprobar el estado real de la distribución mediante el procedimiento existente (`distribucionVersiones.mjs estado`), al iniciar y nuevamente antes de cambiar el servicio. Rechazar piloto seleccionada/iniciada, aprobación vigente (incluida una distribución suspendida todavía inconclusa) o empresas activas asignadas a PILOTO. Una imagen de Central debe ser compatible con el ejecutor instalado y mantener la consulta de su propia actualización; comprobar la capacidad de la candidata antes de sustituir (acordar contrato mínimo en el plan, evitando elegir imágenes anteriores a esta función o que requieran otro protocolo).
- Verificar, con la **imagen candidata**, el catálogo global `prisma/global/migrations` contra el historial de `ses_global`: coincidencia exacta por nombre y checksum, sin migraciones pendientes, desconocidas, fallidas ni de contenido distinto. Reutilizar el plan de `actualizarGlobal.mjs` y la comprobación de compatibilidad de 6D.2 donde corresponda. Si falta evidencia, rechazar. La comprobación describe el esquema conocido por Prisma; la compatibilidad funcional de Central con las versiones comerciales y con el ejecutor debe comprobarse en VirtualBox para la versión a instalar. 6D.3 no ejecuta migraciones, ni globales ni de empresa.
- Antes de sustituir, generar y verificar un respaldo de `ses_global` mediante el mecanismo en caliente ya validado y guardar una copia privada de `.env`. Si falla una comprobación, un respaldo o la preparación ordenada del reinicio, detener el procedimiento antes del cambio. Reutilizar las operaciones existentes sin adquirir por segunda vez el bloqueo del ejecutor.
- Cambiar únicamente `SES_CENTRAL_VERSION`; validar la escritura, recrear sólo `ses-central` con `docker compose up -d --no-deps ses-central` y esperar la disponibilidad. Comprobar que la imagen e identidad en ejecución correspondan a la solicitada, que `/api/status` y el acceso a `ses_global` sean satisfactorios, que Central sirva su frontend y que pueda consultar el estado del ejecutor. Proponer que `/api/status` informe también la versión de Central para comprobarla directamente. La instalación no cambia el registro comercial `ses_instancias` ni la configuración de A/B.
- Si falla la sustitución o su verificación, reponer la configuración anterior y recrear sólo `ses-central` con su imagen conservada. Verificar la recuperación antes de declararla satisfactoria. Ante un fallo de recuperación o pérdida del resultado, conservar la evidencia en el anfitrión e informar que se requiere intervención, con el procedimiento manual correspondiente. No restaurar automáticamente `ses_global`: la actualización no modifica su esquema y los datos pueden contener operaciones posteriores al respaldo. Sin reintentos de instalación automáticos.

**Fuera del microobjetivo:** actualización del propio ejecutor, cambios coordinados de `ses_global` e instancias comerciales, publicación automática en GHCR, instalación de paquetes locales desde la interfaz, cambios en la distribución comercial, disponibilidad ininterrumpida mediante una segunda Central u otro proxy, y 6E. El procedimiento manual sigue disponible para instalar la primera versión que incorpora 6D.3, actualizar el ejecutor cuando corresponda y recuperar Central. Los ajustes de infraestructura necesarios para el reinicio ordenado se acotan a este objetivo.

#### Validación y condiciones de cierre propuestas

- Desarrollo: identidad de la imagen, compatibilidad global (incluyendo nombre/checksum diferente y migración pendiente), incompatibilidad con el ejecutor o falta de capacidad de consulta, distribución en curso, exclusión mutua, fallo antes de cambiar, instalación satisfactoria, recuperación de la anterior y resultado desconocido con intervención. Verificar que sólo se modifica la versión de Central y que los contratos existentes siguen funcionando.
- VirtualBox: instalar manualmente la versión inicial de Central y el ejecutor de 6D.3; previa autorización de publicación, preparar una segunda versión etiquetada en GHCR que permita comprobar una diferencia visible en Central. Ejecutar la actualización desde el navegador por digest y comprobar antes/después las versiones e identificadores de contenedores A, B, PostgreSQL, Cloudflare y SES Central, los roles y asignaciones y el respaldo global. Comprobar la vuelta del acceso por el dominio público y la operación comercial tras la interrupción, así como la reconexión y el resultado al recargar. Ensayar un fallo controlado de instalación y verificar la recuperación anterior en el entorno de pruebas. La validación de la incompatibilidad global puede realizarse con pruebas descartables sin migrar las bases de la VM.
- Según la Guía, sección 9 (acuerdo del 20/12/2026), Codex prepara el plan y criterios para Claude Code; se automatizan las tareas técnicas de VirtualBox autorizadas y el propietario recorre la interfaz y valida la UX conjuntamente con Codex. Finalizar con la aprobación funcional, documentación del resultado real y autorización separada del punto seguro. La publicación, el despliegue de prueba y la implementación quedan sujetos a sus respectivas autorizaciones.

#### Implementación de 6D.3 (estado: probada en desarrollo; sin commit; **pendiente de validación en VirtualBox**; 20/12/2026)

Se implementó el diseño anterior sin modificar la distribución comercial, las bases de las empresas ni las instancias A y B, sin tablas nuevas ni migraciones. **No está cerrada** hasta la validación funcional conjunta. Estado de cada pieza: **implementado y probado en desarrollo** salvo lo indicado en «Sin comprobar».

**Ejecutor del host (protocolo 5, aditivo; las operaciones anteriores conservan su contrato).**
- `despliegue/ejecutor/actualizacionCentral.mjs`: la operación fija «actualizar Central», con sólo `{ version, digest }`. Registro propio (`central.json` en el directorio de estado), de modo que no pisa `operacion.json` del asistente comercial ni `respaldo.json`. Comparte el **bloqueo único** con instalaciones, distribución, respaldos y restauraciones. Persiste la operación antes de responder 202 y, si el ejecutor se reinicia con una operación en curso, la marca `REQUIERE_INTERVENCION` sin repetirla.
- `despliegue/ejecutor/imagen.mjs`: la descarga por digest, la identidad OCI (Linux/amd64 y versión), el control de etiquetas locales en conflicto y `VERSION.json` se extrajeron de `instalacion.mjs` para reutilizarlas (6B conserva sus contratos y sus pruebas siguen pasando). La etiqueta local `-sin-commit` no se acepta como candidata: sólo versiones publicadas.
- `despliegue/ejecutor/admision.mjs`: ver «Reinicio ordenado».

**Secuencia (la fuente del resultado es siempre el estado guardado por el ejecutor).**
1. Verificar el digest publicado y la versión pedida (rechaza la ya instalada).
2. Comprobar SES Central vigente (contenedor `ses-central` en ejecución con la imagen de `SES_CENTRAL_VERSION` y `/api/status` ACTIVO con su versión) y el estado real de la distribución (`distribucionVersiones.mjs estado`, con la imagen de la Central vigente): rechaza piloto elegida o iniciada, versión aprobada (también una distribución suspendida) y empresas activas en PILOTO. Una versión instalada en la instancia disponible sin distribución comenzada **no** lo impide.
3. Descargar y verificar la imagen candidata.
4. **Prevalidar con la imagen candidata** el script fijo `backend/scripts/verificarCentral.mjs`, que sólo lee `_prisma_migrations` de `ses_global` y declara su contrato (`contrato 1`, `protocolosEjecutor` que incluya el vigente, `consultaOperacion`, su versión). Compara el catálogo `prisma/global/migrations` por **nombre y SHA-256**: rechaza pendientes, desconocidas, fallidas, de contenido distinto y, por construcción, un conjunto con igual cantidad y otro nombre. Una imagen anterior a 6D.3 no trae el script y se rechaza con ese motivo; una que declare otro protocolo, también. **Nunca aplica migraciones.** El empaquetador incluye el script nuevo (comprobado, sin publicar nada).
5. **Respaldo en caliente de `ses_global`** con el mecanismo de 6D.1 y la imagen de la Central vigente (`respaldarGlobal`, que no vuelve a tomar el bloqueo), verificado (archivo y SHA-256), y copia íntegra de `.env` en `env.central-anterior` del directorio de estado (permisos 0600). Ninguno de los dos se borra ante una recuperación.
6. **Reinicio ordenado** (abajo), recomprobación de Central (con su imagen exacta) y de la distribución y, **inmediatamente antes del cambio, una confirmación vigente del cierre** (corrección de la auditoría, 21/12/2026: ver «Correcciones de la auditoría de 6D.3»); recién entonces el cambio.
7. Cambiar **una sola línea** (`SES_CENTRAL_VERSION`) con la escritura existente, `docker compose up -d --no-deps ses-central`, y verificar: imagen exacta por nombre e Id, contenedor en ejecución y saludable, `/api/status` con la versión esperada y `ses_global` activa, `GET /` con sus archivos `.js` servidos y la **reconexión de Central con el ejecutor** (su consulta de admisión informa la versión nueva). Hasta 6 reintentos de comprobación; `docker compose up` o el estado del contenedor no bastan.
8. Ante un fallo después de cambiar: reponer `.env` íntegro, recrear sólo `ses-central`, verificar estrictamente la versión anterior (la que informaba Central antes, no la etiqueta, porque `VERSION.json` de una etiqueta local `-sin-commit` puede diferir) **y que el contenedor ejecute exactamente la misma imagen (Id) que ejecutaba antes** (corrección de la auditoría), y recién entonces informar `FALLIDA` («se recuperó y verificó la versión anterior»). Si la recuperación falla o no puede determinarse: `REQUIERE_INTERVENCION` con el servicio y la variable a revisar, la versión anterior, la copia de `.env` y el respaldo. No restaura `ses_global` ni reintenta.

**Reinicio ordenado (admisión).** Decisión de diseño de la implementación (propuesta del agente, a validar): Central **consulta** al ejecutor cada segundo (`POST /v1/central/admision`, sólo `{id, cerrada, enCurso, version}`); el ejecutor responde si la admisión está cerrada. No hay control que Central o el navegador puedan accionar: sólo el ejecutor, dentro de su propia operación, cierra la admisión (cualquier cosa que informe Central se ignora). El cierre tiene una **vigencia de 15 s renovada en cada respuesta**: si el ejecutor se interrumpe, Central vuelve a admitir sola, sin paso manual. Con la admisión cerrada, Central responde 503 (`CENTRAL_ACTUALIZANDO`, con `Retry-After`, y una página para navegación) a todo lo operativo (`/api/*` y `/compras/*`, incluida una segunda actualización) y deja disponibles la pantalla, `GET /api/status`, `GET /api/auth/me` y `GET /api/admin/central/*` para ver el progreso. Cuenta cada petición admitida hasta que termina (cierre normal o abortado por el cliente); el ejecutor espera a que Central informe, **después del cierre**, cero peticiones en curso (hasta 60 s). Si no drena o falla algo antes del cambio: restablece la admisión y aborta («No se modificó SES Central»). No inicia mantenimiento de las empresas ni revoca sesiones; A y B siguen ejecutándose.

**Central.** `appCentral.js`: la admisión es el primer middleware (antes del enrutamiento a las instancias); `/api/status` suma `version` (aditivo); rutas `GET /api/admin/central/operacion` y `POST /api/admin/central/actualizacion` (sólo Supervisor, sólo `{version, digest}` hacia el ejecutor). `infraestructura.js` informa además `ejecutor.protocolo` (aditivo) para que la pantalla detecte un ejecutor anterior. `central.js` inicia la consulta y cierra ordenadamente al recibir SIGTERM (espera lo que está respondiendo, con tope).

**Interfaz.** Nueva pestaña **«Actualización de SES Central»** (sólo Supervisor): versión en ejecución, «Buscar nueva versión» (sin ofrecer la que ya corre), confirmación que advierte que Central también atiende el acceso de todas las empresas, resumen y ventana de progreso reutilizados, ayuda contextual y «Recargar SES Central» al completarse. Los impedimentos (ejecutor ausente o anterior al protocolo 5, operación o distribución en curso, empresas activas en PILOTO) se muestran con su motivo. Durante el reinicio la falta de respuesta se presenta como esperada, **sin reenviar el pedido ni concluir un fallo**; al reconectar se consulta la operación original por el ejecutor y su resultado se ve también tras recargar o cerrar el navegador (`useOperacion` suma el indicador aditivo `sinConexion`). Los cuatro desenlaces se distinguen: no se modificó, completada, recuperada y requiere intervención.

**Correcciones de la auditoría de 6D.3 (21/12/2026; implementadas y probadas en desarrollo; sin commit; pendientes de VirtualBox).** Dos hallazgos, corregidos sin cambiar el contrato, el protocolo ni la interfaz:
- **Confirmación vigente del cierre antes de reemplazar.** El drenaje se confirmaba una sola vez y después pasaba tiempo (recomprobaciones de Central y de la distribución, que corren Docker): si Central dejaba de consultar, vencía su vigencia o admitía una petición, igual se reemplazaba. Ahora, como último paso antes de escribir `.env`, el ejecutor exige (`cierreConfirmado` / `esperarCierreConfirmado`) que el último informe de Central sea **posterior al cierre de esta operación, de su mismo id, con `cerrada` verdadera, cero peticiones en curso y de hace menos de 3 s**; espera hasta 5 s por uno vigente y, si no llega, **aborta antes del cambio** («No se modificó SES Central», admisión restablecida, respaldo y copia de `.env` conservados). Es una verificación puntual, sin reintentos ni capas nuevas.
- **Identificador exacto de la imagen que se ejecutaba.** Al empezar se conserva el Id de la imagen del contenedor `ses-central` en ejecución (`imagenAnterior`, guardado en `central.json`) y se exige que coincida con el de la etiqueta `ses-compras:<versión actual>` (si no, se rechaza antes de tocar nada: no se podría recuperar «la misma» imagen); se vuelve a comprobar antes de reemplazar. La recuperación comparaba el contenedor con el Id que la etiqueta tuviera *en ese momento*, de modo que una etiqueta movida a otra imagen se daba por recuperada. Ahora **sólo es satisfactoria si el contenedor vuelve a ejecutar ese mismo Id**; si no, queda `REQUIERE_INTERVENCION` con «Imagen que ejecutaba antes: <Id>» (la configuración anterior igualmente se repone). El éxito informa que se restableció la misma imagen.
- **Pruebas de regresión** (en `actualizacionCentralEjecutor.test.mjs`, que pasó de 37 a 44): cierre perdido (Central deja de consultar tras el drenaje), petición admitida tras el drenaje, orden (la confirmación es lo último antes del cambio), reglas de `cierreConfirmado`, etiqueta movida durante la recuperación (→ intervención), recuperación exitosa con la misma imagen y rechazo inicial por etiqueta desalineada. Verifiqué que **fallan sin la corrección** (4 pruebas en rojo al desactivarla) y pasan con ella. Suites relacionadas: 131 de 131.

**Dictamen de la reauditoría (21/12/2026, informado por el propietario): APTO PARA VALIDACIÓN FUNCIONAL EN VIRTUALBOX.** Codex concluyó la reauditoría tras las correcciones anteriores, con 131 de 131 pruebas aprobadas. El dictamen autoriza la validación funcional, no el cierre: **6D.3 sigue pendiente de validación funcional en VirtualBox** y no está cerrada. 6E sigue pendiente y sin autorizar.

**Pruebas ejecutadas en desarrollo (20/12/2026).**
- Ejecutor de actualización (37 pruebas al 20/12; 44 con las correcciones de la auditoría, sin Docker ni GHCR reales): éxito con un solo cambio en `.env` y un solo `up` de `ses-central`; respaldo previo con el `.env` aún intacto; rechazos por distribución (piloto, aprobada, iniciada, empresas en PILOTO), versión igual, digest distinto, descarga, `VERSION.json`, imagen local en conflicto, script ausente, contrato o protocolo incompatibles, versión informada distinta, migraciones pendientes, desconocidas, de contenido distinto y fallidas, fallo de respaldo y contenedor ausente, todos **sin modificar `.env` ni recrear nada**; fallo de drenaje con restablecimiento de la admisión; fallos tras el cambio (contenedor detenido, versión distinta, `ses_global` no disponible, archivos no servidos, sin respuesta, sin reconexión con el ejecutor) con **recuperación verificada**; fallo también de la recuperación → `REQUIERE_INTERVENCION` sin exponer el contenido de `.env`; reinicio del ejecutor con la operación en curso; bloqueo único y validación del pedido.
- Admisión (10): lo permitido y lo bloqueado, 503 con aviso, conteo y espera de las peticiones admitidas (también abortadas por el cliente), aborto y reapertura, vencimiento de la vigencia con el ejecutor interrumpido, validación estricta de la consulta (no se puede cerrar desde ella) y `/api/status` con versión.
- Servicio de prevalidación (5, simulado) y **PostgreSQL real con una base global descartable** (3; `ses_ac_<aleatorio>`, creada y eliminada por la prueba, sin tocar ninguna base existente): historial exacto compatible; pendiente, desconocida, de contenido distinto y fallida detectadas con el script fijo y sin escribir nada; base sin historial rechazada sin crear tablas. Verificado que no quedaron bases descartables.
- Suites relacionadas: `instalacionVersiones`, `ejecutorInfraestructura`, `distribucionEjecutor`, `respaldosEjecutor`, `sesCentral`, `promocionAutomatica`, `restauracionCentral`, `respaldosCentral` y `restauracionCentralPostgres` pasan (129 de 129 sin base y 17 de 17 con PostgreSQL). El protocolo pasó de 4 a 5 en las aserciones de `respaldosEjecutor` y la forma de `ejecutor` en `ejecutorInfraestructura`.
- Frontend: 44 de 44 en las pruebas de administración (`estadoInstalacion`, `estadoActualizacion`, `estadoDistribucion`, `estadoRespaldos`, `adminService`, `estadoCentral`), lint de `components/admin` sin errores, `build` y `build:central` correctos. En el navegador, con una Central simulada: búsqueda, confirmación, progreso, aviso de reconexión durante una caída de 8 s, resultado de una actualización completada y de otra fallida con recuperación, y reconsulta de la operación original tras recargar en plena caída.

**Sin comprobar (queda para VirtualBox).** Docker, GHCR y `docker compose` reales; el reinicio real de `ses-central` y la vuelta del acceso por el dominio público (Cloudflare); la consulta real de admisión por el socket y el puerto de loopback; el drenaje con peticiones reales; una recuperación con una imagen que no arranca (exige armarla); la interrupción real del ejecutor; el rendimiento y la duración reales. La compatibilidad funcional de Central con las versiones comerciales y con el ejecutor debe comprobarse con la versión a instalar.

**Limitaciones y hallazgos.**
- **Hay que reinstalar el ejecutor del host (protocolo 5)** y **instalar a mano la primera versión de Central que incluya 6D.3**: ninguna versión publicada hasta hoy trae `verificarCentral.mjs` ni consulta la admisión. Procedimiento en INSTALACION-DOCKER, sección 22. Para probarlo hay que publicar una segunda versión con el código de 6D.3 (la publicación requiere autorización).
- La interrupción de acceso es real y la admite el propietario; no hay segunda Central.
- Una petición muy larga que supere los 60 s de drenaje aborta la actualización antes del cambio (sin daño; se repite).
- La consulta de admisión es por sondeo (1 s): hay hasta ~1 s entre el cierre y su aplicación; el ejecutor espera un informe posterior al cierre.
- La comparación de migraciones de `actualizacionCentralService.js` **duplica a propósito** la de `restauracionCentralService.verificarCompatibilidad` (6D.2) para no alterar su comportamiento ni sus mensajes; unificarlas queda como mejora futura sin implementar.
- Sin reintentos automáticos de la instalación ni de la promoción; `ses_global` no se restaura sola.
- Fallas previas, sin tocar: `mantenimientoEstado.test.mjs`, `labo2PieEstructurado.test.mjs:170` y los errores de lint de archivos fuera de administración.

#### Alternativa planteada por el propietario: dos instancias de SES Central — IDEA FUTURA (20/12/2026)

Un proxy inverso estable recibiría las solicitudes de Cloudflare y las dirigiría a la instancia activa de SES Central. Para actualizar, el ejecutor prepararía la otra Central, comprobaría su versión y disponibilidad, cambiaría el destino del proxy y permitiría que finalicen las solicitudes de la instancia anterior antes de retirarla. Ante un fallo, se podría restablecer el destino anterior. Las instancias comerciales A y B, `ses_global` y el ejecutor seguirían siendo compartidos. La dirección pública permanecería estable.

Esta alternativa podría evitar la interrupción del acceso comercial al sustituir Central. Requiere compatibilidad de las dos versiones de Central con `ses_global`, las instancias comerciales, el ejecutor y las sesiones; además del control de la conmutación, las peticiones en curso y la recuperación. El proxy y el servidor seguirían siendo puntos únicos de fallo. **ACORDADO (20/12/2026):** el propietario aprobó diferir esta alternativa y completar 6D.3 con una sola instancia de Central para mantener la simplicidad y finalizar la etapa 6. Se conserva como posible evolución si la frecuencia de actualizaciones o los horarios de los clientes justifican eliminar esa interrupción. Sin diseño detallado ni autorización de implementación de las dos instancias.

#### Observación durante la validación funcional de 6D.3 (21/12/2026) — RESUELTA con los ajustes de cierre

- En SES Central `28be045`, el Supervisor observa tres versiones publicadas: `v1.1.0-prueba.2`, `v1.1.0-prueba.1` y `v1.1.0-prueba-central.1`. La última de la lista es la única candidata de esta prueba que incluye 6D.3. El listado procede del mismo paquete GHCR usado por Compras y se ordena por texto de etiqueta con comparación numérica, no por fecha de publicación. No distingue el componente de destino; las imágenes anteriores se rechazan durante la prevalidación después de seleccionarlas.
- **Necesidad planteada por el propietario:** poder identificar inequívocamente qué versión corresponde instalar en producción y permitir que un tercero realice la tarea. **Propuesta pendiente:** establecer una identificación inequívoca de las publicaciones de Central y de Compras, separar las ofertas en sus pantallas, distinguir las versiones de prueba de las oficiales y destacar la última versión oficial disponible de cada componente. Mantener la confirmación expresa y la comprobación de compatibilidad del ejecutor. Evaluar una convención de etiquetas como solución incremental, conservando la decisión de independencia de paquetes e imágenes de 20.1. Definir los nombres y las reglas antes de implementar. La etiqueta de prueba ya publicada se conserva como evidencia histórica.
- Observación visual anterior de la misma validación: con la nueva pestaña, «Respaldos y restauración» rebasa el contenedor de navegación. Propuesta pendiente: reducir el espaciado horizontal del menú de administración y permitir que sus botones se distribuyan en más de una fila cuando no quepan.

#### Validación real en VirtualBox de la actualización de Central (21/12/2026)

**Resultado positivo del recorrido principal, 6D.3 aún abierta por los ajustes de UX y selección de versiones.** Imagen inicial `ses-compras:28be045` construida en VirtualBox desde el paquete del commit `28be04514c19e7e2bcb4e74f3af462a6aac65876`; ejecutor protocolo 5 instalado. GHCR privado publicó `v1.1.0-prueba-central.1` desde ese mismo commit mediante el [workflow 3 de publicación](https://github.com/DarioPeovich/gestion-compras/actions/runs/50720561305), digest `sha256:2ebea9788296df3e0e392ae29665f55cc3a910f858bfa090ce7ceb6781e1e475`. Se constató la visibilidad privada del paquete. Las dos versiones se distinguen por su identificador visible; incorporan el mismo código.

- El propietario realizó personalmente desde la interfaz de SES Central a través de `localhost:3002` (túnel de prueba) la búsqueda, selección, confirmación, observación del progreso y resultado de la actualización. El resultado verde se mantuvo visible tras la reconexión y tras recargar la página y regresar a la pestaña. La Central informa `v1.1.0-prueba-central.1`. La operación `6c23c6cd-0b34-44a4-ba75-77c4029a3d9d` quedó en `COMPLETADA` en `central.json`.
- Evidencia técnica verificada por Codex por SSH, registro `/home/dario/verificacion-6d3-final-20261221-035253.txt`: el digest de la imagen desplegada corresponde al publicado; `.env` coincide con la copia anterior salvo `SES_CENTRAL_VERSION`; el respaldo `ses_global_20261221T035021Z.dump` (21.209 bytes) coincide por SHA-256 con el manifiesto y el informe del ejecutor. No se aplicaron migraciones. Se conservaron los contenedores, imágenes, roles, asignaciones y estados de A (PILOTO `v1.1.0-prueba.2`), B (ESTABLE `v1.1.0-prueba.1`, ambas empresas activas sin mantenimiento), PostgreSQL y Cloudflare. Entre los eventos de reinicio de servicios permanentes sólo constan la detención de la Central anterior y el arranque de la nueva. Los tres puntos `/api/status` del anfitrión responden `ACTIVO`.
- Inicio 03:47:00 UTC, fin 03:50:31 UTC (aproximadamente 3 min 31 s); descarga desde 03:47:02 hasta 03:50:15 (aproximadamente 3 min 13 s); instalación de Central desde 03:50:24 hasta la comprobación final de las 03:50:31. No se midió el intervalo exacto de indisponibilidad HTTP. En la preparación de la VM fue necesario aplicar de nuevo la corrección temporal de DNS ya conocida.
- **Pendiente de corroboración:** acceso comercial desde el dominio público tras el reinicio (la consulta sin autenticar desde el anfitrión responde redirección HTTP 302); no se provocó un fallo real de arranque, una incompatibilidad global real, una petición comercial prolongada durante el drenaje ni una interrupción del ejecutor en la VM. Tales casos conservan la cobertura de desarrollo y las limitaciones documentadas. Se mantienen pendientes las correcciones de selección y presentación de versiones y de desbordamiento del menú, antes del cierre funcional.

#### Diseño de los ajustes de cierre de 6D.3 — APROBADO, IMPLEMENTADO Y VALIDADO (21/12/2026)

**Selección inequívoca de versiones.** Se propone la convención siguiente, manteniendo por ahora el paquete GHCR privado existente. La selección por componente es independiente, y la separación física de paquetes e imágenes de 20.1 permanece como evolución pendiente.

| Componente | Publicación oficial | Publicación de prueba |
| --- | --- | --- |
| SES Compras | `v1.1.0` | `v1.1.0-prueba.3` |
| SES Central | `central-v1.1.0` | `central-v1.1.0-prueba.2` |

Son nombres de ejemplo, salvo la propuesta de usar `central-v1.1.0-prueba.2` para la siguiente publicación de prueba de Central. El identificador de Central es independiente del de Compras. Se proponen únicamente estos formatos: prefijo por componente, versión de tres números, y sufijo `-prueba.<número>` exclusivamente para publicaciones de prueba. Las etiquetas históricas de Compras `v1.1.0-prueba.1` y `.2` conservan su significado; `v1.1.0-prueba-central.1` permanece como versión histórica de esta validación, identificable como versión ejecutada y utilizable en la recuperación existente. Se rechaza como candidata para instalaciones nuevas conforme a la convención propuesta.

- **Canal por instalación:** el ejecutor lee una variable de la configuración del anfitrión, `SES_CANAL_VERSIONES`, con valores `produccion` o `pruebas` (por defecto, `produccion`; un valor inválido impide buscar e instalar hasta corregirlo). En producción sólo se ofrecen y se aceptan etiquetas oficiales. En VirtualBox se fijará expresamente `pruebas` y se permiten publicaciones de prueba y oficiales, identificadas por separado: se conserva la validación de la misma imagen oficial y del mismo digest que luego irá a producción (20.1, punto 17). La clasificación y la validación ocurren en el ejecutor, también al recibir un pedido de instalación directo. No hace falta establecer un nuevo ambiente de ejecución de la aplicación ni modificar las bases.
- **Interfaz:** cada destino consulta las publicaciones de su componente. En Central se muestra la versión en ejecución y se destaca la última publicación oficial disponible, ordenada por los componentes numéricos de la versión; en pruebas se distingue también la última publicación de prueba. Si una última publicación coincide con la instalada, se informa que se está en la última disponible de su clase. Las versiones elegibles anteriores pueden consultarse explícitamente (por ejemplo, para validaciones controladas). En Compras se conserva el Wizard y su lógica ESTABLE/PILOTO: filtrar las versiones que ofrece, indicar el canal y destacar la última publicada sin confundir ese estado con el de la instancia ESTABLE ya aprobada. La comprobación de compatibilidad conserva sus reglas vigentes y se realiza con la imagen candidata antes de instalar. Se mantiene la publicación manual por etiqueta Git; el workflow valida la nueva convención.
- **Compatibilidad durante la transición:** añadir consultas específicas de Central y Compras al ejecutor, conservando la ruta de consulta compartida de protocolo 5 para la Central anterior sólo durante la transición. Las pantallas nuevas utilizan las consultas específicas y los pedidos de instalación se validan siempre por componente y canal en el ejecutor. Aumentar el protocolo a 6; la nueva Central declara su compatibilidad con el nuevo protocolo y mantiene la consulta de admisión y de resultado. El ejecutor 6 debe permitir consultar y recuperar la Central histórica de protocolo 5 que ya está instalada. Así, el entorno de pruebas puede recibir primero el ejecutor nuevo y configurar el canal, para luego instalar la Central corregida mediante su propia actualización. No se cambia el registro comercial ni se aplican migraciones.
- **Menú:** ajuste local del contenedor de navegación de `AdminPage` para permitir el salto de fila y reducir moderadamente el espaciado horizontal, manteniendo los botones, su orden y etiquetas. El ajuste se valida al ancho de la captura del propietario y en un ancho menor. No se rediseña el Design System ni se incorpora la adaptación integral de las pantallas de teléfono (pendiente 24 del Roadmap).

La propuesta se somete al propietario. Sus criterios de aceptación son selección inequívoca de destino y canal incluso ante un pedido directo incorrecto, última publicación identificable, flujo de actualización y recuperación preservado, y menú dentro del contenedor. La publicación, las operaciones de instalación en VirtualBox, el commit y el push conservan sus autorizaciones diferenciadas.

#### Implementación de los ajustes de cierre de 6D.3 (21/12/2026) — versionada en `13e81be` y validada en VirtualBox

**Decisión consensuada (21/12/2026):** el propietario aprobó el diseño anterior al encargar su implementación. 6D.3 sigue abierta hasta revisar y validar estos ajustes; 6E sigue pendiente y sin autorizar. *(Actualización posterior: 6E se validó y cerró el 22/12/2026; ver 21.10.)*

| Componente | Publicación oficial | Publicación de prueba |
| --- | --- | --- |
| SES Compras | `v<mayor>.<menor>.<parche>` | `v<mayor>.<menor>.<parche>-prueba.<n>` |
| SES Central | `central-v<mayor>.<menor>.<parche>` | `central-v<mayor>.<menor>.<parche>-prueba.<n>` |

- **Canal:** `SES_CANAL_VERSIONES` (`produccion`, predeterminado, o `pruebas`) en la configuración del servicio del ejecutor (variable de entorno de systemd, con `systemctl edit ses-ejecutor` para que no la pise una reinstalación). Producción ofrece y acepta sólo oficiales; pruebas, ambas, identificadas por separado, de modo que la imagen oficial se valida con el mismo nombre y digest que luego va a producción. Con otro valor no se lista ni se instala hasta corregirlo; el resto del ejecutor sigue funcionando.
- **Clasificación** (`despliegue/ejecutor/versiones.mjs`): por componente y canal, **al listar y al recibir un pedido directo** de instalación. Orden numérico; con los mismos tres números, la oficial es posterior a sus pruebas. El límite de 30 es por componente y por clase, para que muchas pruebas no oculten la última oficial. Sólo se pide el digest de lo que se ofrece.
- **Etiquetas históricas, sin modificarlas:** `v1.1.0-prueba.1` y `.2` siguen siendo publicaciones de prueba de Compras; `v1.1.0-prueba-central.1` no cumple la convención: no se ofrece como candidata, pero la Central que la ejecuta puede actualizarse desde ella y volver a ella en una recuperación (la recuperación no pasa por la convención).
- **Protocolo 6** del ejecutor. Consultas separadas `/v1/compras/versiones` y `/v1/central/versiones` (en Central, `GET /api/admin/versiones` y `/api/admin/versiones/central`, fuera de `/central/` para no ampliar lo que sigue disponible con la admisión cerrada). Se **conserva la consulta compartida del protocolo 5** (`/v1/versiones`), que ahora entrega las publicaciones admitidas de ambos componentes (primero las de Central): con ella la Central instalada puede actualizarse a la corregida; si en esa pantalla anterior se elige una versión de Compras, el ejecutor la rechaza. La versión nueva declara sólo el protocolo 6, así que **hay que reinstalar el ejecutor antes** de instalarla (un ejecutor 5 la rechaza en la prevalidación).
- **SES Central:** muestra la versión en ejecución y el canal; destaca la última oficial y, en pruebas, la última de prueba; informa si ya está instalada la última; las anteriores se consultan desplegando «Versiones anteriores». La confirmación y la prevalidación no cambian. **SES Compras:** el asistente ESTABLE/PILOTO conserva sus reglas; lista sólo publicaciones de Compras, indica el canal y marca la última publicada.
- **Menú:** el contenedor permite el salto de fila y los botones tienen menos separación y relleno horizontal; mismos componentes, orden y etiquetas.
- **Publicación:** el workflow acepta sólo la convención. Como Compras y Central pueden etiquetar el mismo commit, `prepararPaquete.mjs` admite `--etiqueta` para identificar cuál se publica (antes tomaba la primera del commit y la publicación habría fallado). **Decisión consensuada (21/12/2026, propietario):** si el commit tiene varias etiquetas, `--etiqueta` es **obligatorio**; sin él la preparación se detiene, lista las disponibles y no crea nada. Con una sola etiqueta o ninguna no cambia. Verificado en desarrollo en un clon temporal: sin etiquetas, una, varias sin el parámetro (también con `--sin-commit`) y varias con él; una etiqueta que no apunta al commit se rechaza.
- **Sin cambios:** descarga por digest, respaldo, drenaje, instalación, recuperación, base de datos y `compose.yaml`.

**Pruebas en desarrollo (21/12/2026):** nuevas `versionesPublicadas.test.mjs` (11: clasificación, orden numérico, canales, canal no válido, rechazo de pedidos directos sin tocar `.env` ni Docker, consulta compartida y rutas de Central) y `estadoVersiones.test.mjs`; suites relacionadas del backend 156 de 156 (las existentes pasaron a usar nombres de la convención y protocolo 6) y frontend 47 de 47; lint, `build` y `build:central`; validación de etiquetas del workflow ejecutada localmente. En el navegador, con una Central simulada: menú sin desbordamiento a 375, 640, 768, 846, 1024 y 1280 px, oferta por canal y actualización simulada en Central, y listado del asistente de Compras. **No comprobado:** GHCR, Docker y systemd reales, el workflow en GitHub y la transición desde la Central instalada en VirtualBox.

**Dictamen de la reauditoría de los ajustes de cierre (21/12/2026, informado por el propietario): APTO PARA COMMIT Y VALIDACIÓN FUNCIONAL EN VIRTUALBOX.** Codex concluyó favorablemente. El propietario autorizó el commit, la publicación de `central-v1.1.0-prueba.2` y la preparación de VirtualBox. El dictamen no cierra la etapa: **6D.3 permanece abierta hasta la validación funcional conjunta**; la actualización desde la interfaz la realizarán el propietario y Codex.

#### Validación de los ajustes de cierre y cierre de 6D.3 (21/12/2026) — DECISIÓN CONSENSUADA

**6D.3 queda cerrada funcionalmente.** El propietario informó la validación funcional satisfactoria en VirtualBox y la aprobación de Codex: Central actualizada, ejecutor protocolo 6 operativo, menú corregido y versiones separadas por componente y canal. Con 6D.1, 6D.2 y 6D.3 cerradas, **6D queda completa**. **6E es el próximo objetivo, sin diseño detallado y pendiente de autorización.** *(Actualización posterior: 6E se validó y cerró el 22/12/2026; ver 21.10.)*

**Publicación.** Commit `13e81beb1fb63d40da3e386213ba12fcfec377a7`, etiqueta `central-v1.1.0-prueba.2`, [workflow 4 de publicación](https://github.com/DarioPeovich/gestion-compras/actions/runs/50727020937) satisfactorio, digest `sha256:1f10b78a9b6a2361a22a9688a46237bfe7c6276853af7c6207910434d86090ec`.

**Preparación del ejecutor (registro `/home/dario/preparacion-protocolo6.log`).** Protocolo 6 con canal `pruebas`, con respaldo del anterior en `/opt/ses-ejecutor.antes-protocolo6-20261221-041920`; todas las verificaciones correctas: la consulta de Central sólo entregó `central-v1.1.0-prueba.2` y la de Compras `v1.1.0-prueba.2` y `.1`; contenedores, `.env` y `compose.yaml` sin cambios.

**Actualización desde la pantalla (registro del servicio `ses-ejecutor`, horas UTC).**
- 04:21:58: un pedido de `v1.1.0-prueba.2` desde la Central anterior, que muestra juntos ambos componentes, **fue rechazado** por el ejecutor («es de SES Compras, no de SES Central»).
- 04:22:09 a 04:24:52: operación `3bf58614-9ee5-4775-b135-307e723b8a10` **COMPLETADA**, de `v1.1.0-prueba-central.1` a `central-v1.1.0-prueba.2` (unos 2 min 43 s, de los que la descarga llevó 2 min 27 s). No se midió la indisponibilidad HTTP.
- Comprobación posterior de sólo lectura: `/api/status` de Central informa `central-v1.1.0-prueba.2` y las instancias comerciales siguen como estaban (A `v1.1.0-prueba.2`, B `v1.1.0-prueba.1`).

**Alcance de esta evidencia.** No se volvió a inspeccionar, tras esta segunda actualización, la imagen desplegada, `.env`, los contenedores ni el archivo de respaldo de `ses_global` (requieren privilegios de administrador); consta que el ejecutor registró el respaldo y la verificación. El menú y la presentación de versiones se validaron a la vista, por el propietario y Codex.

**Pruebas pendientes (no bloquean el cierre; candidatas a 6E o a la puesta en producción):**
- Acceso comercial por el dominio público tras reiniciar Central.
- Drenaje con una petición comercial prolongada.
- Recuperación con una imagen que no arranca.
- Incompatibilidad real con `ses_global`.
- Interrupción del ejecutor durante una operación.
- Canal `produccion` en un servidor real y publicación de una versión oficial (todavía no existe ninguna: un servidor de producción no ofrecería versiones).
- Asistente de Compras en la VM con el filtro nuevo: se verificó la consulta del ejecutor, pero no consta una revisión de esa pantalla.

Los casos de fallo conservan la cobertura de desarrollo ya documentada.

**Actualización posterior (22/12/2026, 6E; 21.10):** en VirtualBox se validaron el regreso del acceso comercial por el dominio público después de actualizar Central, el filtro por componente en el asistente de Compras (con la instalación comercial de `v1.1.0-prueba.3`) y la corrección del aviso de recarga de Central. Los demás puntos de la lista siguen pendientes; no se atribuyen pruebas adicionales a 6D.3.

### 21.10 Microobjetivo 6E: validación integral en VirtualBox — CERRADO FUNCIONALMENTE (22/12/2026)

**Estado (22/12/2026):** 6E y la etapa 6 están **cerradas funcionalmente** (ver «Decisión consensuada de cierre», al final). Los apartados siguientes conservan el orden y el estado que tenía cada punto cuando se registró.

**Objetivo:** comprobar un circuito completo de actualización desde SES Central, con las instancias comerciales y sus empresas operando antes y después, sobre la versión que incorpora 6A a 6D.3. El recorrido debe integrar los mecanismos ya cerrados, confirmar la experiencia del Supervisor y obtener evidencia técnica suficiente para decidir el cierre de la etapa 6. El propietario aprobó el alcance de este plan. Se inicia con el relevamiento de sólo lectura y se mantienen las autorizaciones expresas de las operaciones indicadas más abajo.

**Punto de partida (21/12/2026):** último cierre documentado en 21.9; en VirtualBox, Central `central-v1.1.0-prueba.2`, ejecutor protocolo 6, canal `pruebas`, A con `v1.1.0-prueba.2` y B con `v1.1.0-prueba.1`. El último estado documentado del Wizard era B ESTABLE con las dos empresas y A PILOTO sin empresas. Se deben comprobar los roles y asignaciones reales antes de operar. El repositorio local tiene `main` y su referencia `origin/main` en `fe9dca268a68c8c53dc63f4ba95b720c96f3007f`; se conservan los dos tests preexistentes sin seguimiento.

#### Secuencia propuesta

| Bloque | Recorrido y verificación de aceptación |
| --- | --- |
| 1. Preparación | Claude Code releva por SSH, en modo de sólo lectura, la VM y sus servicios, versión/digest/Id de las imágenes y contenedores, protocolo y canal, roles, empresas, bases asignadas, estado de mantenimiento y distribución, ausencia de operaciones en curso, espacio disponible, conectividad pública y acceso a GHCR. Registra inventario de respaldos, referencias documentales y estado de las empresas. Dario y Codex ingresan como Supervisor y como usuarios de ambas empresas, identifican servicios y versiones, y consultan documentos/PDF de referencia. Si falta alguna precondición, informar antes de modificar el entorno. |
| 2. Publicaciones de prueba y actualización de Central | Si el relevamiento confirma las versiones anteriores, proponer dos etiquetas nuevas en el commit ya versionado, `central-v1.1.0-prueba.3` y `v1.1.0-prueba.3`, previa comprobación de que estén disponibles y previa autorización de etiquetado, push y publicación. Inicialmente se propuso `fe9dca2` (sólo documentación respecto de `13e81be`). Al cerrar el bloque 1, el propietario aprobó el ajuste focalizado de recarga especificado más abajo; las dos etiquetas se crearán sobre el commit que resulte validado de ese ajuste. No se requieren nuevas migraciones. Usar el workflow documentado en INSTALACION-DOCKER, sección 16; registrar commit, etiqueta y digest, verificar GHCR privado y utilizar el canal pruebas. Actualizar exclusivamente Central desde su pantalla en una franja acordada sin actividad comercial, cerrar u ocultar la ventana de progreso y recuperar la operación al reconectar. Confirmar versión y resultado, tiempo de indisponibilidad pública, respaldo de `ses_global`, y que la configuración sólo cambió en `SES_CENTRAL_VERSION` (comparación sin divulgar credenciales), que no se recrearon A, B ni PostgreSQL, y que el ejecutor conserva protocolo 6. Volver a ingresar por el dominio público como Supervisor y las dos empresas. |
| 3. Respaldo en caliente e inicio del Wizard | Con sesión comercial activa en una empresa de prueba, generar un respaldo desde Central; confirmar continuidad comercial, inventario, dump, manifiesto y PDF referenciados. En «Actualización de versiones», comprobar que sólo se ofrecen versiones de Compras, identificar la oficial y la instancia disponible; instalar por GHCR el candidato nuevo únicamente en PILOTO vacía. Confirmar progreso, posibilidad de ocultarlo o salir del navegador y recuperación del resultado real; verificar que ESTABLE y las asignaciones no cambiaron. |
| 4. Evaluación piloto | Elegir una empresa de prueba, anunciar actualización, esperar el plazo vigente, confirmar, actualizar y verificar que sigue detenida hasta habilitar expresamente. Comprobar el respaldo previo y los registros de traslado, la versión efectiva, las migraciones y los documentos/PDF después del traslado. Dario y Codex validan esa empresa desde la interfaz, incluyendo un recorrido comercial representativo con los datos disponibles (consulta de comprobantes y sus PDF, proveedores y artículos), mientras la segunda empresa opera en ESTABLE. Comprobar que no puede distribuirse antes de aprobar. Durante la evaluación, comprobar también que Central impide iniciar su propia actualización mientras la distribución esté en curso (comprobar el impedimento en la interfaz; un ensayo directo requiere autorización). Cualquier creación de datos de prueba requiere definir y autorizar el caso; las registraciones en WinDev y las llamadas pagas quedan fuera de esta propuesta. |
| 5. Distribución y finalización | Aprobar la versión exacta después de la evaluación. Suspender la distribución mientras quede una empresa pendiente, comprobar que ya no puede distribuirse y volver a aprobar. Anunciar, confirmar y distribuir a la segunda empresa, comprobar su respaldo previo y habilitarla de forma expresa. Verificar la finalización automática y el cambio de roles sin recargar ni promover manualmente para provocar el resultado. Confirmar el estado reconstruido del Wizard al volver a entrar, ambas empresas activas en la nueva ESTABLE y accesibles por el dominio público, y la otra instancia disponible sin empresas activas. |
| 6. Respaldos y recuperación | Comprobar que se listan los respaldos de antes y después, con empresa, base, fecha, tamaño y ruta de los respaldos previos en los resultados. Verificar el estado de la última operación y su distinción del estado actual. Como prueba complementaria, si el propietario lo autoriza expresamente, restaurar un respaldo reciente compatible de una empresa descartable ya actualizada, sin operaciones comerciales posteriores que deban preservarse. Comprobar advertencia, mantenimiento, integridad de documentos, base anterior `_previa_` conservada, ausencia de bases temporales abandonadas, habilitación expresa y continuidad de la otra empresa. El circuito manual de restauración de `ses_global` no se incluye. |
| 7. Controles y cierre | Verificar acceso restringido al Supervisor, consistencia de versiones entre pantalla y servicios, ayuda contextual y estados de progreso, resultado y reconexión. Consolidar las evidencias de los controles de los bloques anteriores, incluido el impedimento de actualizar Central durante la evaluación piloto. Cotejar el estado final con el relevamiento inicial: contenedores, protocolo, roles, asignaciones, versión/digest/Id, migraciones, empresas operativas, referencias/PDF, nuevos respaldos y conservación de los anteriores. |

#### Alcance y distribución del trabajo

- Dario y Codex recorren personalmente las pantallas por el dominio de pruebas, validan los mensajes, decisiones, acciones y consecuencias para los usuarios, y deciden la evaluación y aprobación de la piloto. Usar las ventanas y el Wizard de la aplicación vigente (INSTALACION-DOCKER, secciones 20 a 22).
- Codex coordina cada bloque y prepara el alcance, las autorizaciones y criterios de aceptación de los encargos a Claude Code. Las tareas técnicas repetibles y de recopilación de evidencia se ejecutan por Claude Code mediante SSH, Docker, ejecutor, consultas de sólo lectura a PostgreSQL y pruebas focalizadas cuando hagan falta. El diagnóstico inicial precede a cualquier despliegue. La automatización puede complementar las verificaciones de navegador, según la Guía, sección 9.
- Cada operación que cambie datos o servicios debe quedar expresamente autorizada para el entorno de pruebas. La publicación de etiquetas/imágenes, la restauración, la modificación del código, los commits y el push requieren su autorización correspondiente. No registrar ni mostrar credenciales en la evidencia.
- Ante una discrepancia impeditiva se detiene el bloque, se conserva el estado y se determina la recuperación con los procedimientos de las secciones 19 a 22 de INSTALACION-DOCKER. No repetir un pedido de resultado incierto ni restaurar automáticamente una base. Preservar las operaciones comerciales realizadas y las empresas ya actualizadas.
- Las imágenes propuestas no introducen migraciones respecto de las comerciales publicadas anteriores; se verificará la compatibilidad real, pero la prueba no acredita la aplicación de migraciones estructurales nuevas. Los fallos inducidos de imagen/Docker, incompatibilidad real de migraciones, interrupción del ejecutor durante una operación y drenaje prolongado quedan pendientes de ensayo en VirtualBox, con la cobertura de desarrollo que consta en 21.3 a 21.9. Tampoco se evaluará una base grande ni el rendimiento con carga comercial real. Los ensayos adicionales requieren una decisión de alcance propia.
- Quedan para el diseño de puesta en producción el canal `produccion` y la primera versión oficial, la infraestructura real y los pendientes correspondientes del Roadmap. El aviso de mantenimiento de 1 minuto registrado en 21.8 es una mejora comercial pendiente; el circuito puede probarse con su plazo vigente.

**Criterio de cierre propuesto:** circuito comercial completo desde el navegador sobre la versión integrada, actualización de Central verificada con regreso del acceso público, respaldo en caliente verificado, continuidad y coherencia del estado de ambas empresas, protecciones representativas y UX aceptada por el propietario. La restauración complementaria y los casos diferidos deben quedar expresamente identificados según la decisión de alcance. El informe final distinguirá lo observado por Dario/Codex, lo ejecutado por Claude Code con su evidencia, las pruebas de desarrollo ya existentes y lo no comprobado. Codex evaluará los hallazgos y el propietario decidirá el cierre; se documentará el resultado real y se solicitará autorización para versionarlo.

#### Relevamiento inicial — evidencias de la interfaz (21/12/2026, hora local)

Dario realizó las consultas desde `https://pruebas.ses-erp.com` como Supervisor y Codex evaluó las capturas. Se confirmó acceso público autenticado, B ESTABLE en `v1.1.0-prueba.1` con las dos empresas, A PILOTO sin empresas asignadas y sin actualización en curso. El Wizard reconstruye la última promoción cumplida; al buscar, lista sólo `v1.1.0-prueba.2` y `v1.1.0-prueba.1`, identifica la última publicación de prueba, la candidata ya instalada en A y la versión oficial vigente en B. La pestaña de Central muestra sólo `central-v1.1.0-prueba.2`, ya instalada, y la ausencia de versiones oficiales publicadas. Se valida funcionalmente el filtro por componente y la presentación del canal de pruebas.

**Hallazgo UX — corrección aprobada e implementada en desarrollo; validación en VirtualBox pendiente (22/12/2026):** el resultado histórico de una actualización de Central completada conserva indefinidamente la nota «Recargá la página para usar la pantalla de la versión nueva» y el botón «Recargar SES Central», incluso después de pulsarlo y regresar a la pestaña con la versión nueva. Se reprodujo en el dominio público. En `frontend/src/components/admin/ActualizacionCentral.jsx` (líneas 125, 147 y 150), los tres elementos dependen únicamente del estado histórico `COMPLETADA`; `window.location.reload()` no cambia dicho estado. Se propone conservar el resultado, el historial y «Ver detalle», indicando la recarga únicamente cuando la interfaz realmente la necesite. La versión que informa el servidor puede cambiar aunque el navegador conserve el frontend anterior; si se utiliza la identidad de compilación para resolverlo, considerar que `scripts/prepararPaquete.mjs` actualmente entrega `VITE_SES_VERSION` a Compras pero no a la compilación de Central. El propietario aprobó incorporar la corrección antes de publicar las versiones de prueba. La pantalla conservará el historial; la necesidad de recarga se determinará con la versión de la compilación cargada y la versión del servidor, con tratamiento conservador de las compilaciones sin identificación. Se encarga a Claude Code su implementación y prueba en desarrollo. Pendientes de autorización: commit, etiquetas, publicación y despliegue.

#### Relevamiento técnico del bloque 1 (21–22/12/2026) — SATISFACTORIO; comprobación comercial por navegador pendiente

Tras un corte de energía y el reinicio de Windows, Dario reinició WebDev, la VM y el túnel SSH. Codex comprobó directamente el estado activo de las tres API por el acceso local y la respuesta HTTP 302 del dominio de pruebas. Claude Code ejecutó el relevamiento autorizado, incluida una segunda pasada privilegiada completa después de corregir un problema con la entrada estándar del script de consulta. Informe y evidencia local: `C:/Users/Dario/evidencia-ses/6E-bloque1/INFORME-6E-bloque1.md`, `salida.utf8.txt`, `huellas-archivos-inicial.sha256` e `inventario-archivos-inicial.txt`. Codex revisó el informe y extractos de la evidencia; no repitió las consultas privilegiadas.

- Central `central-v1.1.0-prueba.2`, A `v1.1.0-prueba.2` y B `v1.1.0-prueba.1`, con PostgreSQL y cloudflared operativos; A PILOTO vacía, B ESTABLE con las dos empresas habilitadas. Ejecutor protocolo 6, canal `pruebas`; sin operaciones en curso ni pendientes de intervención. Se registraron Id de contenedores, imágenes, digest y huellas de configuración para cotejar después de los cambios.
- Catálogos coincidentes en los tres servicios: 18 migraciones empresariales y 6 globales. Los historiales de las tres bases activas coinciden en nombre y checksum; las consultas de esquema nuevo a una base global histórica anterior produjeron errores esperables por su antigüedad. Las bases anteriores se conservan y no hay temporales abandonadas.
- 39 dumps y 39 manifiestos con huellas coincidentes, 9 PDF activos con sus referencias y SHA-256 coincidentes. Las huellas acreditan integridad de los archivos cotejados; la prueba de restauración complementaria sigue pendiente de decisión. El listado de respaldos de la aplicación no se consultó durante este diagnóstico (su consulta crea un contenedor temporal); queda para el recorrido funcional.
- Disco: 4,8 GiB libres, 84 % de uso. Claude estimó menos de 2 GB para imágenes, respaldos y margen de trabajo; no se requiere limpieza. Confirmó la ausencia de las dos etiquetas propuestas en GHCR y en el remoto Git.
- Particularidad de los datos de prueba: ninguna empresa tiene comprobantes ni remitos registrados; SES Empresa de Prueba tiene seis documentos pendientes, 337 proveedores y 12.347 artículos; Empresa de Prueba B tiene tres documentos pendientes, 337 proveedores y ningún artículo. Propuesta de adaptación del recorrido de lectura: verificar los documentos pendientes y sus PDF en ambas empresas, los proveedores y los artículos disponibles. La creación o registración de otro caso requiere autorización específica.
- **Dictamen técnico de Claude Code: APTO PARA CONTINUAR CON LA PREPARACIÓN DEL BLOQUE 2.** Codex considera satisfactoria la evidencia técnica revisada para preparar ese bloque. Antes de ejecutarlo, queda el acceso de usuarios comerciales y los PDF por el navegador. No se autorizaron todavía las publicaciones propuestas. El propietario aprobó después el ajuste UX de recarga, con implementación y validación focalizadas en desarrollo antes de publicar.

#### Incidencia de conectividad WebDev durante el bloque 1 (21/12/2026) — RESUELTA EN VIRTUALBOX

En el ingreso por el dominio público con AdminPruebaB, Central informa «No se pudo verificar tu vinculación porque WinDev no responde». Codex comprobó que Windows mantiene configurada en Ethernet la IP `192.168.100.159`, pero Windows la marca con `AddressState=Duplicate` y el evento TCP/IP 4199 registra el conflicto tras el reinicio. Wi-Fi tiene `192.168.100.136` por DHCP. Desde la VM no responde HTTP en `192.168.100.159`; `http://192.168.100.136/apicompras/status` responde ACTIVO con HFSQL ACTIVA. También se comprobó desde la VM que `http://10.0.2.2/apicompras/status` (dirección del anfitrión Windows accesible a través de NAT de VirtualBox en esta configuración) responde correctamente. El host histórico de las URL de empresa era `192.168.100.159` (secciones 18.11 y procedimiento de instalación); queda comprobar sus valores actuales desde el Supervisor.

**Solución acordada y aplicada por Dario desde el Supervisor:** ambas empresas de prueba tienen ahora URL WinDev `http://10.0.2.2` (confirmado por el propietario el 22/12/2026). Se verificó en el circuito real el ingreso de ambos usuarios y la visualización de documentos PDF. Esta configuración reutiliza la conectividad NAT comprobada desde la VM y evita depender de la IP de la red local de Windows.

#### Comprobación comercial en el navegador (22/12/2026, hora local)

Dario confirmó a la vista del Supervisor que ambas URL WinDev eran `http://192.168.100.159`. Tras indicarle el cambio de configuración de ambas empresas a `http://10.0.2.2`, realizó y compartió las capturas de los dos ingresos por el dominio público: AdminPruebaB con sus tres documentos y la Factura A 0056-00121648 abierta en el visor PDF; AdminPrueba con sus seis documentos y un comprobante capturado de tres páginas abierto en el visor. Codex verificó esas capturas. Se recuperó el acceso comercial de las dos empresas y quedó establecido el recorrido de lectura para comparar durante la actualización. Dario confirmó posteriormente ambas URL guardadas en `http://10.0.2.2`. La visualización del inventario de respaldos desde Central se comprobará en los bloques correspondientes. No se registraron comprobantes durante la prueba.

**Cierre del bloque 1 — aprobado el alcance del ajuste (22/12/2026).** Relevamiento técnico satisfactorio y acceso comercial de ambas empresas validado tras corregir la conectividad WebDev. Se continuará con la preparación del bloque 2 tras implementar y revisar el ajuste de recarga aprobado. La publicación de las nuevas versiones queda pendiente de autorización expresa.

#### Ajuste aprobado de la indicación de recarga — APTO PARA COMMIT Y PREPARACIÓN DE PUBLICACIÓN (22/12/2026)

Claude Code implementó el ajuste en `frontend/src/components/admin/{ActualizacionCentral.jsx,estadoCentral.js}`, `frontend/tests/estadoCentral.test.mjs` y `scripts/prepararPaquete.mjs`. Se incorporó la identidad propia de la compilación de Central mediante `VITE_SES_CENTRAL_VERSION`, con el valor de `VERSION.json`, independiente de la cabecera comercial `x-ses-version`. El criterio `requiereRecarga` conserva el resultado de la operación y utiliza la versión de la pantalla frente a la versión actual de Central; provisionalmente utiliza el destino de la operación si todavía no se conoce la versión del servidor. En compilaciones sin identidad se conserva el aviso anterior. La nota, el botón y la ventana de detalle comparten ese criterio. No se modificaron las operaciones, contratos, ejecutor ni bases.

Claude informó 12/12 pruebas focalizadas, ambos builds, lint focalizado y recorrido de navegador con Central simulada (compilación anterior con recarga ofrecida, compilación nueva sin nota ni botón, historial conservado). Preparó el paquete local `fe9dca2-sin-commit` en `C:/Users/Dario/evidencia-ses/6E-aviso-recarga/paquete`, sin desplegarlo.

**Revisión independiente de Codex:** diff focalizado, `git diff --check`, 12/12 pruebas focalizadas, lint de los tres archivos de frontend tocados y ambos builds aprobados. Se comprobó directamente que el bundle empaquetado de Central contiene la versión de VERSION.json, y que la cabecera `x-ses-version` permanece en el bundle de Compras. El lint general reproduce 120 errores: 110 correspondientes a la salida generada `dist-central` y 10 de cinco archivos fuente ajenos al cambio. No se corrigieron fuera del alcance. La revisión independiente no repitió el recorrido visual simulado; la evidencia real de la recarga sobre la nueva Central se obtendrá en 6E.

**Dictamen de Codex:** APTO PARA COMMIT Y PREPARACIÓN DE PUBLICACIÓN de las dos versiones de prueba, pendiente de autorización expresa. No se hicieron commits, etiquetas, push, publicaciones ni despliegues en esta revisión. El código existente de `central-v1.1.0-prueba.2` continuará mostrando el aviso durante la primera transición; se comprobará que desaparezca al recargar y volver a la pestaña con la nueva versión instalada. Si la consulta de infraestructura al concluir una operación conserva temporalmente un dato anterior, la indicación puede demorarse hasta la siguiente consulta; es una limitación de presentación y no condiciona la ejecución de la operación.

**Autorización del propietario (22/12/2026):** crear el commit focalizado del ajuste de recarga y el registro documental de 6E, hacer push de `main`, crear y subir las etiquetas `central-v1.1.0-prueba.3` y `v1.1.0-prueba.3` sobre ese mismo commit y publicar ambas mediante el workflow documentado de GHCR. La instalación y actualización de la VM se realizarán posteriormente desde SES Central con su autorización operativa correspondiente. Se conservan los tests sin seguimiento ajenos a este objetivo.

#### Publicaciones para el bloque 2 (22/12/2026) — PUBLICADAS Y VERIFICADAS; INSTALACIÓN PENDIENTE

Claude Code realizó el commit autorizado `b83b8681f4e44e5988ff451ab518c130ca22f191` («fix: corregir aviso de recarga de SES Central (etapa 6E)»), lo subió a `main`, creó las dos etiquetas anotadas sobre ese mismo commit y ejecutó el workflow manual. Informó que el paquete GHCR `ses-compras` conserva su visibilidad privada.

| Versión | Workflow | Digest publicado en `ghcr.io/dariopeovich/ses-compras` |
| --- | --- | --- |
| `central-v1.1.0-prueba.3` | [#5](https://github.com/DarioPeovich/gestion-compras/actions/runs/50962172549) | `sha256:55a6548928eb588f878e3cc221ab10b7532b47630ec76957ba2f2e13141f25f2` |
| `v1.1.0-prueba.3` | [#6](https://github.com/DarioPeovich/gestion-compras/actions/runs/50962388299) | `sha256:bf35233bc365af32888d3c10b1df0ac967ed47ed309a3977e5feed39a0f47b09` |

Codex comprobó por separado: HEAD y origin/main en el commit indicado, la referencia real de `main` y las referencias remotas dereferenciadas de ambas etiquetas en ese mismo commit; cinco archivos versionados y los dos tests sin seguimiento conservados; las dos ejecuciones de GitHub Actions completadas satisfactoriamente, incluido el paso de validación del paquete y publicación. Los logs de ambas ejecuciones coinciden con los digest, etiquetas y commit informados. La visibilidad privada fue comprobada por Claude Code. Al aceptar el informe, `/api/status` de la VM todavía informa `central-v1.1.0-prueba.2`. **Siguiente:** comprobar la oferta de la nueva Central en el navegador y realizar su actualización independiente con autorización operativa del propietario.

#### Bloque 2 — actualización de SES Central desde el dominio público (22/12/2026)

La pantalla anterior en `central-v1.1.0-prueba.2` ofreció `central-v1.1.0-prueba.3` con el prefijo del digest publicado (`55a6548928eb`). Dario efectuó la actualización desde la interfaz del Supervisor. Codex observó directamente por SSH el registro del ejecutor (operación `e9a5c242-4541-4676-9745-52ecd67a2f7e`): inició a las 03:27:05 UTC, descarga entre 03:27:07 y 03:29:09, verificación de compatibilidad, respaldo de `ses_global`, copia de configuración, cierre de admisión, sustitución a las 03:29:19 y resultado COMPLETADA a las 03:29:25 UTC (2 min 20 s en total). A continuación las API locales informaron A `v1.1.0-prueba.2`, Central `central-v1.1.0-prueba.3` y B `v1.1.0-prueba.1`, con las tres bases activas.

El monitor de Codex sobre `http://127.0.0.1:3002/api/status` por el túnel SSH registró 143 respuestas satisfactorias en la Central anterior, una muestra no disponible a las 03:29:20.032 UTC y tres respuestas consecutivas de la nueva Central desde las 03:29:21.062 UTC (archivo local `C:/Users/Dario/evidencia-ses/6E-bloque2/central-api-20261222-002649.csv`). El último éxito anterior fue a las 03:29:18.982 UTC; la indisponibilidad de esa API local quedó acotada entre ambas muestras exitosas, unos 2,1 s de intervalo, no una medición exacta del tiempo caído ni del acceso público. Quedan por corroborar desde el navegador la recarga corregida, los accesos comerciales y la recuperación del resultado; por comparación privilegiada, la identidad de la imagen, el respaldo, la configuración y los Id de los contenedores comerciales/PostgreSQL.

**Validación visual posterior a la recarga:** Dario compartió la ventana de progreso real durante «Descargando la imagen» (se mostró origen, destino y pasos registrados) y la pantalla del Supervisor por el dominio público después de volver a la pestaña. Con `central-v1.1.0-prueba.3` el resultado histórico satisfactorio sigue visible con «Ver detalle», y desaparecieron el mensaje y el botón de recarga. El ajuste UX está validado en su recorrido principal en VirtualBox. Falta verificar el detalle sin aviso y el regreso del acceso comercial de ambas empresas. La comparación técnica privilegiada se encargó para completar el bloque 2.

#### Cierre del bloque 2 — APTO PARA CONTINUAR AL BLOQUE 3 (22/12/2026)

Dario comprobó por el dominio público que el detalle conserva los doce pasos de la operación, la identidad de ambas versiones, el respaldo `ses_global_20261222T032914Z.dump` y la copia privada de configuración, sin aviso de recarga. Informó que tras recargar ambas sesiones comerciales (AdminPrueba y AdminPruebaB) permanecen operativas. El ajuste UX queda validado funcionalmente en VirtualBox. No se documentó una segunda apertura de PDF durante este bloque; se comprobará de nuevo en el recorrido comercial.

Claude Code entregó el informe técnico `C:/Users/Dario/evidencia-ses/6E-bloque2/INFORME-6E-bloque2.md` con sus evidencias, y emitió APTO PARA CONTINUAR. Codex revisó el informe, extractos de `salida.utf8.txt` y comparó de forma independiente los inventarios de huellas de los bloques 1 y 2.

- Central recreada con Id `fad528c94ce4`, digest/commit de la publicación y versión verificados. A, B, PostgreSQL y Cloudflare conservaron Id, imágenes y horas de inicio. La huella de `.env` excluyendo `SES_CENTRAL_VERSION` coincide con la inicial, la copia privada coincide con la huella completa inicial y las demás configuraciones permanecen iguales.
- El respaldo global previo (21.446 bytes, SHA-256 `2b5acbb97811e5a857717e88a3c7f59bebbf745827e34841cdcbc1101db96e60`) coincide con el manifiesto y el registro del ejecutor. Codex cotejó 197 huellas iniciales y 199 posteriores: no faltó ni cambió ninguna de las anteriores y sólo se incorporaron el dump y su manifiesto (40 dumps y 40 manifiestos).
- Roles, versiones comerciales, asignaciones, URL WinDev `http://10.0.2.2`, usuarios, migraciones y 9 referencias/PDF conservados; las 31 tablas de cada base comercial tienen la misma cantidad de filas. Ambas empresas están habilitadas y no hay operación en curso. Las operaciones históricas comerciales y de respaldos se conservaron. Ejecutor protocolo 6 sin reinicios; consultas iniciales y aceptación de publicación prueban canal de pruebas (la variable del servicio no se volvió a leer).
- Espacio libre: 4,4 GiB, suficiente para la instalación comercial estimada de hasta 0,7 GB. Cloudflare registró una pérdida de conexión al origen a las 03:29:20 UTC, coincidente con la muestra no disponible de la API local; no se midió la duración pública exacta ni se ensayaron restauración global, fallos inducidos o interrupción durante una petición comercial prolongada.

**Dictamen de Codex: APTO PARA CONTINUAR AL BLOQUE 3.** Próximo recorrido: respaldo en caliente de una empresa de prueba con sesión activa e instalación de `v1.1.0-prueba.3` únicamente en A PILOTO, previa confirmación del propietario desde SES Central.

#### Bloque 3 — respaldo en caliente (22/12/2026)

Antes de iniciar la distribución comercial, Dario abrió «Respaldos y restauración» con ambas empresas habilitadas. La pantalla distinguía el resultado histórico de restauración y el estado actual operativo de SES Empresa de Prueba. Con sesión comercial activa, generó desde Central un respaldo en caliente de esa empresa (asignada a B). La ventana informó COMPLETADA, seis PDF y archivo `compras_prueba_20261222T034052Z.dump`; Codex comprobó directamente el registro del ejecutor (operación `a9a0d68e-fc61-435a-a4b9-52eaba3977f9`, éxito a las 03:40:53 UTC).

Codex verificó por SSH sin privilegios que el dump de 494.085 bytes tiene SHA-256 `1567dfadafac7b24746ec35c4ce469885827fa9e84590785c034717dbe088a25`, coincidente con el manifiesto y la ventana. El manifiesto identifica Central `central-v1.1.0-prueba.3`, 18 migraciones y seis PDF. Se verificaron los SHA-256 de los seis archivos respaldados y, con `pg_restore --list` y la extracción de la tabla documental a salida estándar, las seis referencias `storageKey|sha256` del volcado coinciden exactamente con el manifiesto. Las 199 huellas posteriores al bloque 2 siguen coincidiendo. No se restauró ninguna base. Queda confirmar el acceso comercial después del respaldo y efectuar la instalación de Compras en PILOTO.

#### Bloque 3 — instalación comercial en A PILOTO (22/12/2026)

Dario confirmó que AdminPrueba seguía accediendo a sus documentos después del respaldo en caliente. En el Wizard se ofreció `v1.1.0-prueba.3` como última publicación de prueba (prefijo de digest `bf35233bc365`); la confirmación identificó A PILOTO como destino sin empresas. La operación se realizó desde el navegador y la ventana mostró instalación COMPLETADA y los siete pasos registrados.

Codex observó directamente por SSH el registro del ejecutor de la operación `24e8369f-10f2-4d79-a306-fabe3a160400`: comenzó a las 03:44:49 UTC, descarga desde 03:44:51 a 03:46:18, instalación en PILOTO a las 03:46:22 y registro/éxito a las 03:46:34 UTC (1 min 45 s). Las API por puerto de la VM quedaron A `v1.1.0-prueba.3`, B `v1.1.0-prueba.1` y Central `central-v1.1.0-prueba.3`, todas con base activa. El monitor durante la instalación registró 187 muestras: B y Central respondieron en todas; A respondió 181 veces con la versión anterior, tuvo tres muestras sin respuesta durante su sustitución (03:46:24 a 03:46:26) y respondió tres veces consecutivas con la nueva desde 03:46:27 UTC. Evidencia: `C:/Users/Dario/evidencia-ses/6E-bloque3/instancias-api-20261222-004320.csv`. No equivale a una medición del acceso autenticado por el dominio público.

La captura posterior muestra a A disponible con la versión nueva instalada sin empresas, B ESTABLE con ambas y el Wizard en etapa 2 de 4 (elegir empresa piloto). Queda cotejar la identidad de la imagen y su configuración por lectura privilegiada, y comprobar la reconstrucción del asistente al regresar. No se da por comprobado ocultar el progreso durante la instalación hasta que el propietario lo confirme.

#### Cierre del bloque 3 — APTO PARA CONTINUAR AL BLOQUE 4 (22/12/2026)

La nueva captura después de recargar confirma que el asistente reconstruye la etapa 2, con instalación completada y elección de piloto pendiente. Claude Code entregó `C:/Users/Dario/evidencia-ses/6E-bloque3/INFORME-6E-bloque3.md` y la comparación privilegiada; Codex revisó el informe, extractos de la salida y cotejó las huellas de los inventarios.

- A fue recreada con Id `ba48970208a6`, `v1.1.0-prueba.3`, commit y digest publicados, `VERSION.json` sin marca de cambios locales, y preservó la imagen anterior. B, Central, PostgreSQL y Cloudflare mantuvieron Id, imágenes y horas de inicio.
- Sólo cambió `SES_A_VERSION`. La huella reconstruida en memoria con su valor previo y la copia `env.anterior` coinciden con la .env del bloque 2; Compose y demás configuración sin diferencias.
- Ejecutor protocolo 6, canal pruebas, activo, sin reinicios ni operaciones pendientes; instalación y respaldo en caliente COMPLETADOS. A PILOTO sin empresas, ambas empresas siguen activas en B, sin mantenimiento, sin aprobación ni piloto elegida. URL WinDev, migraciones, documentos y filas comerciales conservados.
- Codex confirmó las 199 huellas anteriores y ocho archivos nuevos (dump, manifiesto y seis PDF del respaldo en caliente), 207 en total. 41 dumps y 41 manifiestos. Disco 4,1 GiB libres; sin cambios de limpieza. No se ensayó aún la operación comercial sobre A.

**Dictamen de Codex: APTO PARA CONTINUAR AL BLOQUE 4.** La candidata propuesta para la evaluación es SES Empresa de Prueba, que conserva seis documentos pendientes y dispone de proveedores y artículos. La evaluación se realizará con los datos existentes y sin efectuar registros comerciales.

#### Bloque 4 — selección, mantenimiento y traslado de SES Empresa de Prueba (22/12/2026)

Dario eligió la empresa piloto desde el Wizard (operación `125aca4c-06dc-425b-8682-e284c97712d8`, COMPLETADA a las 03:51:29 UTC). En el dominio público, AdminPrueba recibió la cuenta regresiva de mantenimiento (captura con 4:15 restantes), mientras AdminPruebaB seguía viendo sus tres documentos. Vencido el aviso, el Supervisor mostró Bloqueada y el usuario de la piloto recibió «Empresa en mantenimiento», sin poder operar. El propietario confirmó «Lista para actualizar» e inició el traslado. Codex observó en el registro del ejecutor la operación `3afd1504-55a8-4140-abdc-b237872be88e`: 03:57:33 a 03:57:36 UTC, COMPLETADA, y la ventana informó A PILOTO, «Actualización OK», «Pendiente de habilitar», la ruta del respaldo previo y las acciones correspondientes.

El respaldo previo `compras_prueba_20261222T035735Z.dump` tiene 494.085 bytes y SHA-256 `8b5ff8975afeff834ceccbd5a841e1f191074bf79f7df3b5cea5e9902f1d2b9c`. Codex comprobó directamente por SSH el manifiesto, las 18 migraciones, seis PDF y coincidencia de las referencias del volcado, sin restaurar ninguna base. Las 207 huellas anteriores siguen coincidiendo. A, B y Central respondieron con sus versiones previstas.

La empresa piloto siguió en mantenimiento tras el traslado. Dario la habilitó y compartió las capturas del navegador con los seis documentos pendientes disponibles en A, incluida la visualización del PDF de WINEROD. La versión aún no está aprobada. Quedan la consulta comercial complementaria, el control de la actualización de Central impedida durante la distribución y la comparación técnica del estado de las empresas antes de aprobar.

#### Evaluación de la piloto — APTO PARA APROBAR Y PREPARAR BLOQUE 5 (22/12/2026)

Dario y Codex comprobaron en el navegador de AdminPrueba los seis documentos pendientes, el PDF, los 337 proveedores y resultados de búsqueda de artículos (captura de «coca» con seis artículos). Mientras A está en evaluación, la pestaña de Central muestra el impedimento «Hay una evaluación o distribución de versión en curso: finalizarla antes de actualizar SES Central» y continúa ofreciendo la consulta de publicaciones del componente. La comprobación visual del botón de una versión anterior deshabilitado está pendiente de confirmación.

Claude entregó `C:/Users/Dario/evidencia-ses/6E-bloque4/INFORME-6E-bloque4.md`, con dictamen APTO PARA APROBAR LA VERSIÓN Y PREPARAR BLOQUE 5. Codex revisó el informe, los extractos de evidencia, y comparó las huellas de ambos inventarios (207 anteriores intactas; ocho nuevas del respaldo previo, 215 en total). Las comprobaciones de Claude acreditan: piloto elegida e iniciada, activa y habilitada en A, segunda empresa activa en B, sin aprobación ni operación en curso; 6 migraciones globales y 18 en cada empresa coincidentes, 9 PDF activos con huellas coincidentes, 31 tablas empresariales con las mismas cantidades de filas, 0 comprobantes/remitos nuevos, contenedores/imagen/configuración iguales a bloque 3. Conservación de URL WinDev, 42 dumps/manifiestos y 4,1 GiB disponibles.

**Observación técnica:** Claude detectó una actualización de `compras_sync_status` en la empresa piloto a las 04:01:16 UTC, sin cambio de cantidades de filas ni otras fechas de las tablas empresariales. Codex verificó que `GET /proveedores` llama por diseño a `asegurarProveedoresActualizados` (`backend/src/controllers/proveedores.controller.js`) y que, si vence la frescura del caché, puede sincronizar incrementalmente con WinDev; la hora coincide con la consulta de proveedores de Dario. El listado y la búsqueda de artículos se presentaron correctamente y no consta error de sincronización en los registros revisados. La atribución a esa consulta es consistente con el código y la evidencia temporal; no se leyó la fila de resultado específica. La línea aislada de autenticación de Central tampoco se atribuye con certeza a un pedido concreto; consta la revocación y el reingreso esperados y el acceso posterior satisfactorio. Ninguno constituye un impedimento observado para esta evaluación.

**Dictamen de Codex: APTO PARA APROBAR LA VERSIÓN Y PREPARAR BLOQUE 5**, sujeto a la aprobación funcional expresa del propietario. No hubo registraciones comerciales ni llamadas de OCR/IA como parte del recorrido.

#### Bloque 5 — aprobación, suspensión, reanudación y aviso a la empresa restante (22/12/2026)

Antes de aprobar, Dario desplegó las versiones anteriores de SES Central durante la evaluación piloto: el botón «Actualizar SES Central» de `central-v1.1.0-prueba.2` se mostró deshabilitado, junto al motivo del impedimento. Se validó la protección en la interfaz, sin realizar una petición directa de actualización.

Dario aprobó expresamente `v1.1.0-prueba.3`. El Wizard pasó a la etapa 3 con SES Empresa de Prueba operativa y actualizada en A, y Empresa de Prueba B pendiente en B. Suspendió la distribución desde la confirmación de Central: resultado satisfactorio, regreso a la etapa 2 y retiro de las acciones de distribución, manteniéndose operativa la empresa piloto. Luego volvió a aprobar. Codex comprobó los registros por SSH: aprobación `45f9cfd4-41ae-4f20-87cc-9270b6980da5` COMPLETADA 04:05:58 UTC; suspensión `4298a0cf-9609-4c31-90f6-e499040ab9e1` COMPLETADA 04:06:43; nueva aprobación `3d4354ea-b509-48a2-bd73-b42f9f6edf5f` COMPLETADA 04:07:12. Dario anunció actualización de Empresa de Prueba B, y su sesión AdminPruebaB mostró el aviso regresivo (captura con 4:50 y los tres documentos pendientes todavía accesibles).

#### Bloque 5 — distribución de la segunda empresa (22/12/2026)

Después del aviso, Dario confirmó Empresa de Prueba B; el asistente mostró «Lista para actualizar» y habilitó «Distribuir todas las restantes». La distribución terminó satisfactoriamente (operación `001baac5-c39e-4259-b139-4a83161da18a`, inicio 04:12:40 UTC y COMPLETADA 04:12:43, verificado por Codex en el registro del ejecutor). El resultado indicó el respaldo previo `compras_prueba_b_20261222T041242Z.dump` y, luego, 2 de 2 empresas activas actualizadas en A PILOTO, SES Empresa de Prueba operativa y Empresa de Prueba B pendiente de habilitar. La promoción aún no se inició.

Codex verificó por SSH el dump de 157.273 bytes y SHA-256 `1fb75aa6002c010c43bde1e8064dfb869064dddc9d535947ee9392fdec540ea1`, manifiesto de 18 migraciones, tres PDF íntegros y correspondencia exacta con las referencias del volcado obtenidas por pg_restore a salida estándar. Las 215 huellas anteriores del bloque 4 siguen coincidiendo. Las tres API informan las versiones previstas y bases activas. No se restauró ninguna base.

#### Finalización automática del circuito comercial (22/12/2026)

Tras habilitar la última empresa actualizada, la pantalla pasó al estado A ESTABLE en `v1.1.0-prueba.3` con las dos empresas y B PILOTO disponible sin empresas. Codex confirmó en el registro del ejecutor la promoción `abe696f7-10cd-4aa3-bde8-90f4ed60a2be` (04:13:45–04:13:47 UTC, COMPLETADA: A ESTABLE y B PILOTO). Las API siguen activas con A `v1.1.0-prueba.3`, B `v1.1.0-prueba.1` y Central `central-v1.1.0-prueba.3`. En la primera captura tras la promoción el estado actual ya había cambiado y el recuadro histórico aún mostraba la operación anterior de distribución; se comprobará la reconstrucción del historial del Wizard al recargar, además de los accesos comerciales y la comparación técnica final.

**Comprobación después de la promoción:** Dario recargó Central y mostró el catálogo de ambas empresas activas con URL WinDev `http://10.0.2.2`. Las capturas de los usuarios comerciales muestran la lista correspondiente de documentos y la apertura satisfactoria de PDF por el dominio público (AdminPruebaB, Factura A 0056-00121648; AdminPrueba, comprobante capturado), ya con ambas empresas en A ESTABLE. El circuito comercial está validado funcionalmente. Falta cotejar la pantalla del Wizard al regresar a ella, revisar el inventario visual de respaldos y completar la comparación técnica final. La restauración complementaria del bloque 6 requiere decisión expresa del propietario.

#### Cierre funcional del bloque 5 y autorización del bloque 6 (22/12/2026)

Tras recargar y regresar al Wizard, Dario y Codex comprobaron las cuatro etapas verdes, «Actualización finalizada», A ESTABLE en `v1.1.0-prueba.3` con ambas empresas, B PILOTO vacía y la última operación «Promover a ESTABLE» completada. La finalización automática queda validada funcionalmente. Las dos empresas conservaron el acceso comercial y sus PDF.

**Decisión consensuada:** el propietario autorizó expresamente la restauración complementaria de Empresa de Prueba B (base `compras_prueba_b`, actualmente A ESTABLE) desde el respaldo previo `compras_prueba_b_20261222T041242Z.dump`. Es el respaldo empresarial verificado tras el traslado de la segunda empresa, con tres PDF y 18 migraciones. Antes de abrir el procedimiento, Codex volvió a verificar su huella SHA-256 `1fb75aa6002c010c43bde1e8064dfb869064dddc9d535947ee9392fdec540ea1`, la existencia de su manifiesto, 4,1 GiB libres y las tres API activas. El propietario ha autorizado exclusivamente esa restauración, incluyendo mantenimiento y posterior habilitación de la empresa de prueba; la base actual deberá conservarse como copia previa y se comprobará la continuidad de la otra empresa.

#### Bloque 6 — restauración complementaria de Empresa de Prueba B (22/12/2026)

El panel de restauración desde SES Central mostró la empresa, el respaldo autorizado, la fecha y la instancia A asignada; tras anunciar y confirmar mantenimiento, Dario restauró desde la interfaz. La ventana informó COMPLETADA, la base anterior conservada como `compras_prueba_b_previa_20261222042403`, tres PDF referenciados y cero faltantes repuestos. La empresa permaneció detenida tras la restauración. Codex verificó directamente el registro del ejecutor: operación `6adc158a-24f3-4362-b936-e0cdd07b048f`, inició 04:24:01 UTC, leyó el catálogo de migraciones de la instancia A a las 04:24:02 y finalizó COMPLETADA 04:24:05. Las tres API seguían activas con las mismas versiones. Pendiente habilitación expresa, comprobación posterior de ambos usuarios y comparación técnica de la base restaurada y de la copia anterior conservada.

**Habilitación posterior:** Dario habilitó Empresa de Prueba B desde el panel de restauración. La captura confirma que el panel se cerró automáticamente; el resumen conserva el resultado histórico y muestra «Estado actual: Empresa de Prueba B está habilitada y operativa». El filtro de respaldos muestra los archivos históricos y el nuevo por empresa, base, fecha, tamaño, cantidad de PDF, versión y acción. AdminPruebaB volvió a consultar sus tres documentos y abrió el PDF de Factura A 0056-00121648. La restauración está comprobada funcionalmente. Se encargó una única comparación privilegiada final de 6E que incluye la copia previa y la base restaurada.

#### Bloques 6 y 7 — comparación técnica final y dictamen (22/12/2026)

Dario confirmó que AdminPrueba continuó operando durante y después de la restauración de la otra empresa. Desde la sesión de AdminPruebaB, la petición de lectura `GET /api/admin/infraestructura` por el dominio público devolvió `{"ok":false,"error":"Acceso denegado"}`; Codex comprobó la captura. El rechazo al usuario comercial queda validado en la VM (consulta de sólo lectura). Se completaron el recorrido funcional, la restauración complementaria y los controles representativos acordados. No consta evidencia de haber cerrado el navegador u ocultado la ventana durante una operación todavía en curso; sí de recuperar su resultado y el Wizard tras recargar.

**Informe técnico final de Claude Code: APTO PARA CIERRE FUNCIONAL DE 6E.** Evidencia: `C:/Users/Dario/evidencia-ses/6E-final/INFORME-6E-FINAL.md`, `salida.utf8.txt`, `huellas-archivos-final.sha256` e `inventario-archivos-final.txt`. Codex revisó el informe y la salida, comparó de forma independiente los conteos y huellas de las 31 tablas de la base restaurada contra la copia anterior (sin diferencias), y cotejó los inventarios de huellas acumuladas.

| Aspecto | Inicio de 6E | Final de 6E |
| --- | --- | --- |
| Central | `central-v1.1.0-prueba.2` | `central-v1.1.0-prueba.3` |
| A | PILOTO sin empresas, `v1.1.0-prueba.2` | ESTABLE con las dos empresas habilitadas, `v1.1.0-prueba.3` |
| B | ESTABLE con las dos empresas, `v1.1.0-prueba.1` | PILOTO disponible sin empresas, `v1.1.0-prueba.1` |
| Ejecutor | protocolo 6, canal pruebas | igual, operativo, sin reinicios |
| Inventario de datos/respaldos | 197 archivos; 39 dumps/manifiestos | 220 archivos; 43 dumps/manifiestos |
| Disco libre | 4,8 GiB | 4,1 GiB (86 % de uso) |

- **Infraestructura:** el informe acredita que sólo se recrearon Central y A en sus respectivos bloques; B, PostgreSQL y Cloudflare conservaron la identidad de sus contenedores y sus horas de inicio. Central y A ejecutan las imágenes publicadas de `b83b868`, con digest, etiquetas OCI y VERSION.json verificados. La reconstrucción en memoria de .env inicial coincide exactamente con su SHA-256. Sólo cambiaron `SES_CENTRAL_VERSION` y `SES_A_VERSION`. Copias privadas anteriores y demás archivos de configuración intactos.
- **Flujo de distribución:** elección, traslado y habilitación de la piloto, aprobación, suspensión, nueva aprobación, distribución a la segunda empresa, habilitación y promoción automática COMPLETADAS. El sistema está sin distribución en curso, sin aprobación pendiente y sin empresa piloto seleccionada. Todas las operaciones del recorrido terminaron satisfactoriamente.
- **Restauración complementaria:** la base `compras_prueba_b` restaurada y `compras_prueba_b_previa_20261222042403` coinciden en filas y huella de contenido de las 31 tablas, en las tres referencias documentales y las 18 migraciones. La copia previa y las cuatro históricas quedan conservadas; no hay temporales ni contenedores de mantenimiento abandonados. Se leyó el catálogo de migraciones de A, la instancia asignada.
- **Datos y archivos:** las bases activas conservan 18 migraciones empresariales y 6 globales compatibles, 9 documentos pendientes (6/3), los 9 PDF activos íntegros, proveedores y artículos en las cantidades de referencia (337/337, 12.347/0). No se registraron comprobantes/remitos en este recorrido. Las 197, 199, 207 y 215 huellas de las distintas referencias iniciales coinciden con el inventario final de 220. Los 23 archivos nuevos corresponden a los cuatro respaldos esperados, sus manifiestos y los 15 PDF incluidos; se comprobaron las referencias y las huellas. Las URL WinDev de las empresas de prueba conservan la configuración NAT acordada.
- **Observaciones:** el informe final verificó el estado de sincronización de proveedores `completo` y sin error en la corrida de las 04:15:29 UTC; la de 04:01:16 quedó reemplazada, de modo que no puede afirmarse su resultado exacto. Tres líneas AuthError sin hora (dos «No autenticado» y una «Acceso denegado») son compatibles con los cambios de sesión y el ensayo de rechazo, sin atribución exacta comprobada. Disco al 86 %: registrar la necesidad de valorar espacio, imágenes y caché antes de nuevas publicaciones en la VM; se preservaron todas las bases anteriores, los respaldos y las imágenes.

**Limitaciones del cierre:** las versiones de prueba tienen catálogos de migraciones iguales, por lo que este recorrido acredita su compatibilidad y conservación, pero no ejercita migraciones estructurales nuevas ni incompatibilidad real de catálogos. La indisponibilidad exacta del dominio público, drenaje con una petición prolongada, recuperación ante imagen que no arranca, interrupción del ejecutor durante una operación y carga comercial real quedan sin validar en VirtualBox; se conserva la evidencia de desarrollo correspondiente. No se realizó registración en WinDev, OCR/IA, restauración global, publicación oficial ni despliegue en producción.

**Dictamen independiente de Codex: APTO PARA CIERRE FUNCIONAL DE 6E y, con su aprobación por el propietario, de la etapa 6 de Administración Central.** Los controles y recorridos acordados se cumplieron, incluida la restauración complementaria autorizada. Se conserva el código versionado de las imágenes en `b83b868`; el cierre documental y su commit/push requieren la autorización correspondiente del propietario.

**DECISIÓN CONSENSUADA DE CIERRE (22/12/2026):** el propietario aprobó el cierre formal de 6E y de la etapa 6 de Administración Central, luego del recorrido funcional conjunto y los dictámenes técnicos favorables. Autorizó sincronizar la documentación oficial y realizar el commit y push exclusivamente documental de cierre. Las limitaciones y pendientes de puesta en producción consignados arriba quedan abiertos para una decisión posterior. Se preservan las dos etiquetas de prueba sobre `b83b868` y los tests ajenos sin seguimiento.
