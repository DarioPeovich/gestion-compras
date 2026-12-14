# 10 - Despliegue, mantenimiento y actualización segura de versiones (diseño conceptual)

Documento rector del diseño conceptual **consensuado entre el propietario del proyecto y ChatGPT** y registrado el 04/12/2026, a continuación del cierre del módulo de parametrización por empresa ([documento 09](09-Parametrizacion-por-Empresa-y-Despliegue.md), sección 12.7; último commit informado `94b67d2`). Pertenece al bloque «Infraestructura transversal de SES» del [Roadmap](../00-Proyecto/Roadmap.md).

**Esta etapa es exclusivamente documental.** No se implementó ni se autoriza implementar nada: ni código, ni esquemas Prisma, ni migraciones, ni scripts de despliegue, ni configuración de infraestructura. Cada decisión de este documento es un criterio de diseño; su implementación requerirá, además de las verificaciones técnicas de la sección 15, planificación y aprobación expresas del propietario.

**Actualización del 09/12/2026.** El propietario aprobó la secuencia de seis etapas de la sección 18 y autorizó la etapa 1A (preparación del paquete de producción) y, luego, la validación de la etapa 1B en Ubuntu; ambas ya se ejecutaron. **La etapa 2 se autorizó el 10/12/2026 (sección 18.8); las siguientes siguen sin autorización**; cada una requiere la suya.

**Actualización del 10/12/2026.** La etapa 1A está finalizada. La instalación y la validación funcional de la etapa 1B en Ubuntu Server 24.04 fueron satisfactorias (pruebas manuales); **la validación HTTPS permanece parcial** y se conservan las pruebas pendientes (OCR con IA, registración definitiva, ejecución como servicio, respaldo), sección 18.3 a 18.7. No se modificó código de SES. **La etapa 2 quedó finalizada dentro del alcance validado con el paquete `b6ce444` en Ubuntu Server 24.04.5 y PostgreSQL 17.12.** El próximo objetivo es planificar la etapa 3, el primer servidor Linux real para validación. Su implementación sigue sin autorización.

**Actualización del 14/12/2026.** Despliegue con Docker Compose validado en VirtualBox en sus pasos 1 a 3 (secciones 18.9 a 18.11), con pendientes. El acceso HTTPS con autenticación completa quedó validado con túnel permanente (18.11). El traslado a Hostinger está pendiente.

Cada afirmación está clasificada con una de estas etiquetas:

| Etiqueta | Significado |
| --- | --- |
| **ACORDADO** | Decisión de diseño consensuada entre el propietario y ChatGPT. Vigente como criterio; no autoriza a implementar. |
| **PROPUESTA TÉCNICA** | Solución sugerida, pendiente de confirmación técnica. No es un requisito. |
| **PENDIENTE DE VERIFICACIÓN** | Cuestión cuya respuesta depende de comprobar el repositorio, la infraestructura o una herramienta. No se resolvió aquí. |
| **FUERA DE ALCANCE / NO AUTORIZADO** | Expresamente descartado o no autorizado. Requiere justificación y aprobación expresa para incorporarse. |
| **EXISTENTE** | Infraestructura ya implementada en el repositorio, citada del código o de la documentación vigente. |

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

- Un **identificador de instancia A/B** por empresa, para no duplicar direcciones completas cuando no sea necesario.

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

**ACORDADO.** El mecanismo habitual es el **mantenimiento individual**, para no coordinar a todos los clientes a la vez. Las demás empresas **siguen trabajando con normalidad.**

Circuito:

1. El administrador **solicita mantenimiento** para una empresa.
2. Se **bloquean nuevos ingresos.**
3. Los operadores conectados **reciben un aviso.**
4. Los operadores pueden indicar que están **listos para desconectarse** o que **necesitan finalizar su trabajo.**
5. Administración Central **muestra las respuestas.**
6. Los operadores **finalizan su actividad y cierran sesión.**
7. Ante operadores que **no respondan**, el administrador **decide si invalida sus sesiones**, considerando la **posible pérdida de trabajo no guardado.**
8. Se **bloquea la admisión de nuevas peticiones operativas.**
9. Se **espera la finalización efectiva** de las operaciones ya admitidas.
10. Cumplidas las condiciones de seguridad, el administrador **autoriza manualmente** la actualización.

**PROPUESTA TÉCNICA**

- Un **Heartbeat sencillo** para comunicar avisos y conocer la disponibilidad de los navegadores.

**FUERA DE ALCANCE / NO AUTORIZADO** (inicialmente): WebSocket ni un sistema general de mensajería; conocer el módulo activo; registrar interacciones de teclado o mouse; monitoreo de productividad.

**PENDIENTE DE VERIFICACIÓN**: estados operativos concretos, intervalos del Heartbeat y detalles de persistencia.

**EXISTENTE** (contexto): las reservas de trabajo por factura (`compras_reservas_documento`, 30 minutos de inactividad, token e instancia de pestaña) son un antecedente de coordinación entre operadores; no son un aviso ni un bloqueo por empresa.

## 8. Control sencillo de operaciones en ejecución

**ACORDADO**

- **No clasificar operaciones por criticidad.**
- Se distinguen tres conceptos que **no deben confundirse**: **sesión autenticada**, **petición HTTP** y **finalización efectiva de una operación backend.**
- Una **desconexión del navegador no implica** que el procesamiento haya terminado.
- Una vez bloqueado el ingreso de nuevas peticiones, **la migración no comienza hasta que todas las operaciones pendientes hayan terminado efectivamente.**
- El bloqueo y el control de peticiones deben **coordinarse para evitar condiciones de carrera.**
- **No** diseñar anticipadamente un motor general de control de operaciones; contemplar **sólo los casos cuya existencia se compruebe.**

**PROPUESTA TÉCNICA**

- Aprovechar el **middleware de Express** y el **contexto de empresa** existente para **contabilizar las peticiones operativas admitidas que todavía no finalizaron.**

**PENDIENTE DE VERIFICACIÓN**

- **Antes de definir la implementación:** comprobar si existen **tareas asíncronas, procesos en segundo plano, reintentos u operaciones de integración WebDev cuyo procesamiento continúe después de finalizar la petición HTTP.**
- La **persistencia de los contadores** y su comportamiento ante **reinicios.**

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
3. **Ideas del documento 09, sección 4.** Allí se propuso distinguir «usuarios conectados, operadores trabajando y procesos críticos» y verificar «operaciones críticas». Este diseño **descarta la clasificación por criticidad** (sección 8) y adopta, como **acordado**, bloquear las nuevas operaciones y esperar la finalización efectiva de todas las previamente admitidas; el conteo de peticiones mediante middleware de Express es **PROPUESTA TÉCNICA** y su mecanismo concreto se verificará contra el repositorio. Prevalece este documento; las demás ideas de la sección 4 (ventana de mantenimiento, bloqueo de nuevas operaciones, señal periódica —el Heartbeat sencillo es **PROPUESTA TÉCNICA**—, respaldos, migraciones e inicialización antes de habilitar) se retoman aquí. La clasificación por criticidad queda como **antecedente superado**.
4. **Administración Central frente a `ADMIN_SES`.** La administración existente (`ADMIN_SES`, `AdminPage`) forma parte de la aplicación operativa; Administración Central debe ser independiente de las instancias. **La relación queda deliberadamente abierta**: no se definió si la reemplaza, la complementa o la reutiliza, y no se resuelve ni se diseña en esta etapa.
5. **«Próximo objetivo» y «Siguiente paso recomendado»: actualizados.** El encabezado del Roadmap y la sección 7 de Continuidad describían como próximo paso el commit de la consolidación del circuito operativo (anterior a la parametrización); se actualizaron el 04/12/2026 para reflejar el cierre de la parametrización y la etapa actual de diseño del despliegue.

## 17. Estado

| Elemento | Estado |
| --- | --- |
| Diseño conceptual (este documento) | **Consensuado**, 04/12/2026 |
| Verificaciones técnicas (sección 15) | **Revisión del repositorio realizada** antes de aprobar la secuencia. En 1B se verificaron la instalación y el funcionamiento del paquete en Ubuntu, con validación HTTPS parcial. Las pruebas de OCR con IA, registración definitiva, ejecución como servicio y respaldo con restauración siguen pendientes (sección 18.3 a 18.7). Las verificaciones de las etapas 2 a 6 corresponden a sus respectivas etapas. |
| Planificación e implementación | Secuencia de seis etapas aprobada (sección 18); **las etapas 1A y 1B (validación en Ubuntu) están ejecutadas**; la etapa 2 está finalizada dentro del alcance validado (sección 18.8); las siguientes, sin autorización |
| Etapa 1A: paquete de producción | **Terminada (09/12/2026)** |
| Etapa 1B: validación en Linux | **Ejecutada (10/12/2026): instalación y validación funcional satisfactorias en Ubuntu; HTTPS parcial; OCR con IA, registración definitiva, servicio y respaldo sin probar** (sección 18.3 a 18.7). **Etapa 2 finalizada dentro del alcance validado.** El próximo objetivo es planificar la etapa 3, el primer servidor Linux real para validación. Su implementación sigue sin autorización. |
| Módulo de parametrización por empresa | **Cerrado** (documento 09) |
| Consolidación de la persistencia operativa en PostgreSQL | Diseño técnico aprobado ([documento 11](11-Consolidacion-Persistencia-Operativa-PostgreSQL.md)); **es previa a la implementación de este diseño de despliegue**; Etapas 1 a 6 implementadas y versionadas (la 6 en `4bc5a2e`), Etapa 7 versionada en `6cd7885`, Etapa 8 auditada, aprobada y cerrada (documento 11, sección 27; la dependencia respecto de `backend/scripts/experimentos` está registrada en la sección 3) |

## 18. Secuencia de implementación aprobada y estado (09/12/2026)

**ACORDADO** (propietario, 09/12/2026, tras la verificación técnica de la sección 15; Codex confirmó que ninguna dependencia obliga a cambiar el diseño). La implementación se divide en seis etapas, cada una con su propia autorización:

| Etapa | Contenido | Estado |
| --- | --- | --- |
| 1 | **Paquete de producción.** 1A: preparación (instalación reproducible, compilación, arranque productivo, un único origen). 1B: validación en Linux | **1A terminada (09/12/2026). 1B ejecutada (10/12/2026): instalación y validación funcional en Ubuntu satisfactorias; HTTPS parcial** |
| 2 | Actualización por empresa | **Finalizada dentro del alcance validado (sección 18.8), paquete `b6ce444`** |
| 3 | Primer servidor Linux real | **Con Docker Compose (sección 18.9): pasos 1 (12/12/2026, con pendientes) y 2 (13/12/2026) validados en VirtualBox; paso 3 (14/12/2026, con pendientes) validado en VirtualBox (sección 18.11); traslado a Hostinger pendiente;** el VPS de Hostinger sigue con la instalación tradicional |
| 4 | Mantenimiento seguro por empresa | Sin autorizar |
| 5 | Instancias ESTABLE y PILOTO | Sin autorizar |
| 6 | Administración Central | Sin autorizar |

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
- Con una sola instancia, actualizar una empresa obliga a detener SES para **todas**: no hay mantenimiento individual ni mantenimiento seguro (avisos, bloqueo de ingresos, espera de operaciones).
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

**Cierre.** La etapa 2 quedó finalizada dentro del alcance validado con el paquete `b6ce444` en Ubuntu Server 24.04.5 y PostgreSQL 17.12. El próximo objetivo es planificar la etapa 3, el primer servidor Linux real para validación. Su implementación sigue sin autorización.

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

**Pendiente, no aprobado.** PDF cercano a 25 MiB; tiempo de la interpretación económica de Terra a través de Cloudflare; cambio entre imágenes de distinto contenido; rechazo de un token de Access inválido; CORS responde HTTP 500 ante un origen no autorizado; procedimiento seguro de la clave administrativa de PostgreSQL (paso 2).

**Incidencia observada, prioritaria al retomar SES Compras.** Durante Preparación y Matching de la factura WineRod A 0014-00094172, con **un único operador** (SES en Docker, validación del paso 3), se observaron errores 503, fallos de aprendizaje local y respuestas 409. Los registros contienen `Timed out fetching a new connection from the connection pool. Current connection pool timeout: 10, connection limit: 5`, en una invocación que incluye `prisma.compras_parametros.findUnique()`. **La causa raíz no está determinada**; no asumir que aumentar la cantidad de conexiones es la solución. No se investigó ni se corrigió. (Roadmap, «Incidencia prioritaria».) **Actualización:** corregida en código y validada en simulación; pendiente la validación real en esta VM (documento 11, sección 28).

**PROPUESTAS PARA DISEÑO Y CONSENSO POSTERIOR** (registradas el 14/12/2026; **no autorizan implementación**):

- Cloudflare Access protege hoy sólo el **entorno de pruebas**. Para el SES comercial se propone que Cloudflare proteja la infraestructura y que **SES administre directamente los usuarios**, sin duplicar su administración.
- Posible uso de Cloudflare Access para **SES Central**.
- Comunicación futura con las **API WebDev** de los comercios mediante `cloudflared` instalado como **servicio de Windows**, con autenticación entre servidores y aislamiento por empresa.
- Sin una cuenta de Cloudflare por comercio ni configuración individual por operador.
- Siguen pendientes la interfaz gráfica de administración (Roadmap 19) y la preparación automatizada y reproducible de un VPS Ubuntu limpio (Roadmap 10).
