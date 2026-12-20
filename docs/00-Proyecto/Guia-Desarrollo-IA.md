# Guía de Desarrollo para Asistentes de IA

**Proyecto:** SES Compras  
**Versión:** Compras v1.1.0  
**Estado:** Documento normativo

## 1. Propósito

Esta guía establece las reglas permanentes que debe seguir todo asistente de inteligencia artificial que participe en el desarrollo, diagnóstico, validación o documentación de SES Compras.

Su propósito es:

- preservar la continuidad entre tareas y conversaciones;
- mantener la coherencia con la arquitectura vigente;
- proteger la estabilidad funcional del sistema;
- asegurar la consistencia de la documentación;
- sostener un nivel uniforme de calidad técnica;
- facilitar la incorporación de nuevos asistentes de IA sin depender de contexto conversacional previo.

Las instrucciones específicas de cada tarea complementan esta guía. Cuando una tarea autorice un alcance determinado, el asistente debe actuar dentro de ese límite y evitar cambios colaterales.

El punto de entrada de los agentes es [`AGENTS.md`](../../AGENTS.md), en la raíz del repositorio. Establece la jerarquía de autoridad (decisiones expresas del responsable, `AGENTS.md`, esta guía y la documentación técnica vigente) y las reglas de control de alcance; esta guía es la normativa detallada.

## 2. Documentación oficial y lectura obligatoria

Antes de diagnosticar o modificar el proyecto, el asistente debe consultar la documentación oficial en el siguiente orden:

1. [Roadmap.md](Roadmap.md), para conocer la etapa vigente, los objetivos futuros y los límites funcionales del producto.
2. [Estado-Actual.md](Estado-Actual.md), para identificar qué está implementado, validado, pendiente o condicionado por deuda técnica.
3. [CHANGELOG.md](CHANGELOG.md), para comprender la evolución reciente y no revertir decisiones ya incorporadas.
4. Los documentos técnicos del módulo afectado, según el alcance de la tarea.

Entre los documentos técnicos de referencia se encuentran:

- [Frontend-v1-Consolidacion.md](../Frontend/Frontend-v1-Consolidacion.md), para la arquitectura consolidada del frontend;
- [NuevoComprobante-Flujo-Funcional.md](../Frontend/NuevoComprobante-Flujo-Funcional.md), para el contrato vigente de ingreso manual, OCR/Review, pie fiscal, persistencia y side-effects;
- [01-Filosofia-y-Arquitectura.md](../01-Backend/01-Filosofia-y-Arquitectura.md), documento maestro de arquitectura del backend;
- los documentos de modelo de datos, API REST, especificación funcional, integración Node--WinDev y operación ubicados en `docs/01-Backend`;
- la documentación histórica de `docs/99-Historico`, únicamente como antecedente y no como fuente vigente cuando contradiga documentos actuales.

La lectura debe realizarse antes de proponer cambios. Si la documentación y la implementación difieren, el asistente debe informar la discrepancia y determinar cuál representa el estado comprobable, sin corregirla fuera del alcance autorizado.

## Documentación mínima según el tipo de tarea

La documentación mínima obligatoria depende del alcance de la intervención:

| Tipo de tarea | Documentación mínima obligatoria |
| --- | --- |
| Frontend | `Roadmap.md` + `Estado-Actual.md` + `Frontend-v1-Consolidacion.md` |
| Backend | `Roadmap.md` + `Estado-Actual.md` + documentación técnica del backend correspondiente |
| Base de datos | `Roadmap.md` + `Estado-Actual.md` + migraciones + documentación técnica del backend |
| Design System | `Roadmap.md` + `Frontend-v1-Consolidacion.md` |
| Documentación | `Guia-Desarrollo-IA.md` + `Roadmap.md` + documento que se modificará |

El asistente debe cargar únicamente el contexto necesario para la tarea que realizará. Debe evitar incorporar documentación no relacionada, sin omitir las fuentes mínimas ni las referencias directamente vinculadas con el alcance.

## 3. Jerarquía documental

Cada documento tiene una responsabilidad propia:

- **Roadmap:** expresa la dirección del producto, las etapas, los objetivos futuros y su estado general. No es un backlog detallado ni un registro exhaustivo de cambios.
- **Estado Actual:** describe la situación funcional y técnica vigente, incluyendo capacidades implementadas, validaciones, pendientes y riesgos conocidos.
- **CHANGELOG:** registra cambios efectivamente incorporados y los agrupa por versión. No debe contener trabajo meramente proyectado.
- **Documentos técnicos por módulo:** explican arquitectura, decisiones, contratos, reglas de negocio, modelo de datos, integración, operación o diseño de un área específica.
- **Documentos DOCX:** son representaciones derivadas para distribución, presentación o impresión. No constituyen una fuente técnica independiente.

No debe duplicarse una misma responsabilidad documental. Una decisión debe registrarse en el documento especializado correspondiente y sólo resumirse en Estado Actual, CHANGELOG o Roadmap cuando su función lo requiera.

## 4. Política documental

Los archivos Markdown son la única fuente oficial de documentación técnica del proyecto. Todo cambio documental comienza en Markdown y toda versión Word se genera desde el Markdown vigente.

```text
Cambio del proyecto
        |
        v
Actualización del Markdown correspondiente
        |
        v
Revisión técnica y funcional
        |
        v
Generación del DOCX derivado
```

Reglas obligatorias:

- crear y mantener primero el archivo Markdown;
- no editar manualmente un DOCX técnico;
- no utilizar un DOCX como origen para reemplazar el Markdown oficial;
- resolver cualquier diferencia a favor del Markdown revisado;
- generar el DOCX únicamente como último paso y cuando la tarea lo solicite expresamente;
- mantener trazabilidad entre el documento derivado y su fuente Markdown.

## 5. Respeto por la arquitectura vigente

El desarrollo debe preservar las decisiones documentadas. En particular, SES Compras evoluciona de forma incremental sobre una arquitectura donde React presenta la interfaz, Node.js coordina el módulo, PostgreSQL conserva la persistencia documental y WinDev/HFSQL mantienen responsabilidades operativas y maestros definidos.

El asistente debe:

- respetar las fronteras entre frontend, backend, PostgreSQL, WinDev y HFSQL;
- conservar contratos HTTP, reglas de negocio, persistencia e idempotencia salvo autorización explícita;
- evitar refactorizaciones generales como consecuencia incidental de una tarea puntual;
- justificar cualquier cambio estructural por una necesidad comprobable;
- proteger flujos ya estabilizados y validados;
- extender puntos existentes antes de introducir arquitecturas paralelas;
- tratar las decisiones registradas como restricciones activas hasta que una tarea autorice revisarlas.

Una preferencia estilística no es motivo suficiente para alterar una arquitectura funcional.

En toda integración distribuida, un `ERROR` confirmado por el sistema remoto debe tratarse como un resultado definitivo. Si la operación todavía forma parte de la transacción local, debe preferirse el rollback de esa transacción antes que una compensación posterior. La idempotencia no reemplaza validaciones ni reglas de negocio: su único objetivo es resolver la incertidumbre producida por fallas de comunicación que impiden conocer el resultado real de una operación.

### Política de verificación de disponibilidad

Todo flujo que dependa de servicios externos debe verificar previamente la disponibilidad de las dependencias requeridas. Debe reutilizar el mecanismo estándar del proyecto:

```text
GET /api/status
GET /api/status/{servicio}
```

La verificación previa evita iniciar operaciones cuando una dependencia necesaria no está disponible. No reemplaza las validaciones funcionales, la reconciliación, el manejo de errores ni los controles posteriores del proceso, porque una respuesta exitosa de estado no garantiza la disponibilidad futura del servicio.

Los módulos nuevos deben reutilizar este mecanismo transversal y no implementar verificaciones particulares, duplicadas o basadas en operaciones de negocio ficticias.

### Evaluación previa a una refactorización

Antes de proponer una refactorización, el asistente debe evaluar si el objetivo puede alcanzarse mediante una modificación incremental.

Sólo debe proponer una refactorización estructural cuando exista una justificación técnica clara que demuestre que una evolución incremental no resulta suficiente.

Como criterio general del proyecto, debe priorizarse la evolución controlada sobre la reescritura.

## 6. Forma de desarrollo

La forma de trabajo preferida es incremental, reversible y de bajo riesgo.

- Realizar cambios pequeños y delimitados.
- Reutilizar componentes, utilidades y convenciones existentes cuando correspondan.
- Mantener compatibilidad con los flujos no incluidos en la tarea.
- Elegir la solución más simple que satisfaga el requisito completo.
- Separar correcciones funcionales, refactorizaciones y documentación en etapas identificables.
- No reescribir módulos completos salvo instrucción expresa y justificación arquitectónica.
- No introducir dependencias, estados, abstracciones o archivos preparados para necesidades futuras no implementadas.
- Preservar el comportamiento comprobado mientras se mejora la estructura.
- Cuando un proceso distribuido requiera reconciliación, reutilizar siempre el identificador idempotente original, consultar el estado remoto antes de decidir y no reenviar automáticamente una operación incierta.
- Documentar el protocolo de reconciliación junto con el proceso principal al que pertenece.

Las modificaciones mecánicas deben conservar contratos, callbacks, transformaciones, estilos y resultados observables, salvo que el objetivo declarado indique lo contrario.

## 7. Documentación durante el desarrollo

Durante cada tarea, el asistente debe evaluar si el cambio introduce o modifica alguna de estas categorías:

- decisión arquitectónica;
- regla de negocio;
- proceso operativo;
- organización documental;
- convención técnica;
- componente o criterio del Design System;
- integración entre sistemas;
- contrato externo o responsabilidad entre dominios.

Si existe impacto documental, debe indicar explícitamente qué debería documentarse y en cuál documento oficial. Si no existe, debe dejar constancia de que el cambio no requiere actualización documental.

Esta evaluación no autoriza a modificar documentación. El asistente sólo debe editarla cuando la tarea lo solicite expresamente o incluya de forma inequívoca la actualización documental dentro de su alcance, con la única excepción del registro de decisiones e ideas que sigue.

Cuando una modificación afecte un protocolo distribuido, una integración entre sistemas o un mecanismo de idempotencia, la actualización autorizada debe seguir este orden:

1. documento técnico especializado responsable del protocolo;
2. `Estado-Actual.md`;
3. `CHANGELOG.md`;
4. `Roadmap.md`, cuando el cambio afecte etapas, prioridades o estado general.

El documento especializado debe registrar primero el diseño y el comportamiento completo. Los demás documentos sólo se sincronizan después, de acuerdo con su responsabilidad.

### Registro oportuno de decisiones e ideas

Regla permanente del propietario (15/12/2026; [AGENTS.md](../../AGENTS.md), sección 7). Se documentan las decisiones arquitectónicas, funcionales o metodológicas importantes, las propuestas relevantes y las ideas futuras (incluidas las surgidas fuera del alcance), **en el momento**, sin esperar a implementar. La regla es una **autorización permanente** para registrarlas en la documentación oficial, y **detectar la necesidad de hacerlo es responsabilidad del asistente**. Es **importante** lo que condiciona trabajo futuro: si otra conversación pudiera decidir lo contrario por no conocerlo, debe registrarse. Los detalles menores de una implementación no requieren registro.

**Estados.** Cada registro lleva uno:

| Estado | Significado | Cómo se trata |
| --- | --- | --- |
| **Decisión consensuada** (`ACORDADO`) | Aprobada por el propietario | Vigente; no autoriza por sí sola a implementar |
| **Propuesta pendiente** (`PROPUESTA TÉCNICA`, `PENDIENTE DE VERIFICACIÓN`) | Sugerida o sin verificar, a la espera de decisión | No es un requisito |
| **Idea futura** (`IDEA FUTURA`) | Útil y fuera del alcance actual, sin evaluar | Se conserva; no se diseña ni implementa |
| **Alternativa descartada** (`DESCARTADO`, `FUERA DE ALCANCE`) | Evaluada y rechazada | No volver a proponerla sin una necesidad nueva; registrar el motivo |
| **Decisión reemplazada** (`REEMPLAZADO`) | Estuvo vigente y otra la sustituyó | No se borra: indicar fecha y qué la reemplaza |

**Dónde.** En el documento especializado responsable (sección 3), sin duplicar. El Roadmap recibe sólo su efecto sobre etapas y prioridades, y las ideas sin documento responsable, como pendiente. El CHANGELOG **no** registra decisiones ni ideas no implementadas. No se crean documentos nuevos si uno existente puede contenerlas.

**Antes de reconsiderar** una solución, consultar la documentación vigente y sus estados. Lo histórico reemplazado sirve de antecedente, no de instrucción.

**Límites.** El registro no autoriza implementar lo registrado, código, migraciones, commits, push ni otros cambios documentales, y **no permite modificar por iniciativa del asistente una decisión consensuada**: si parece necesario revisarla, se registra como propuesta pendiente y se consulta. En tareas de sólo lectura o que prohíban editar, no se edita: se informa qué registrar y dónde. Si no está claro el estado de algo, se registra como propuesta pendiente y se consulta. Lo dispuesto en las secciones 9 y 10 sobre documentar después de validar se refiere al **estado de una implementación**, no al registro de decisiones.

## 8. Generación de documentación

El proceso obligatorio de creación documental es:

1. identificar el documento oficial responsable del tema;
2. crear o actualizar el Markdown;
3. revisar contenido, estructura, enlaces, versión y coherencia técnica;
4. validar el diff y el estado del repositorio;
5. generar el DOCX, si fue solicitado, desde el Markdown aprobado;
6. verificar visualmente el documento derivado sin convertirlo en una fuente editable independiente.

El flujo inverso `DOCX → Markdown` no es un procedimiento normal del proyecto. Sólo puede utilizarse como recuperación excepcional de información histórica, con revisión humana y sin reemplazar automáticamente la fuente oficial.

Los documentos técnicos especializados constituyen la fuente de verdad de su dominio. `Roadmap.md`, `Estado-Actual.md` y `CHANGELOG.md` deben limitarse a resumir esa información según su responsabilidad y no deben reemplazar, duplicar ni reinterpretar el protocolo técnico completo.

## 9. Metodología de trabajo

Toda intervención debe seguir esta secuencia:

```text
Diagnóstico
    ↓
Diseño
    ↓
Plan
    ↓
Implementación
    ↓
Validación
    ↓
Documentación
```

### Diagnóstico

Comprender el comportamiento actual mediante lectura del código, documentación, configuración, migraciones, contratos y referencias reales. No asumir estructuras ni dependencias sin verificarlas.

### Diseño

Definir el resultado esperado, los límites, las invariantes que deben preservarse y la alternativa de menor impacto.

### Plan

Identificar archivos, orden de cambios, validaciones y condiciones de detención. El plan debe ser proporcional a la tarea.

### Implementación

Modificar únicamente lo autorizado, sin incorporar mejoras ajenas ni ampliar el alcance por conveniencia.

### Validación

Ejecutar las verificaciones solicitadas y las técnicamente proporcionales al riesgo: inspección de diff, sintaxis, lint, pruebas, build o comprobaciones funcionales. No declarar pruebas que no se ejecutaron.

### Documentación

Actualizar las fuentes oficiales sólo cuando esté autorizado y registrar el estado real, distinguiendo implementación, validación y trabajo pendiente.

### Roles en el ciclo (Dario + ChatGPT ↔ Claude/Codex)

La secuencia anterior se ejecuta dentro de una división de roles estable:

**Dario + ChatGPT** analizan, diseñan funcionalmente, deciden UX y reglas de negocio, descomponen el trabajo en microobjetivos, y prueban/depuran el resultado real.

**Claude/Codex** (la IA ejecutora) inspecciona técnicamente cuando la tarea lo requiere, implementa exactamente el microobjetivo acordado, adapta o ejecuta las pruebas correspondientes, y reporta los resultados con honestidad.

La IA ejecutora no decide cómo debe funcionar una versión nueva (por ejemplo V2) sólo porque la anterior (V1) funcione de una manera determinada: puede inspeccionar V1 para entenderla, pero el diseño de V2 pertenece a Dario + ChatGPT.

### Modalidad habitual de trabajo (decisión consensuada, 19/12/2026)

Establecida por el propietario el 19/12/2026. **Vigente desde esa fecha, sin esperar la finalización de las etapas 6D y 6E.** Para la modalidad habitual, **prevalece sobre la división de roles anterior** en lo que se refiere al diseño técnico y a la orquestación; el resto del ciclo no cambia.

| Rol | Responsable | Función |
| --- | --- | --- |
| Propietario | **Dario** | Responsable de las decisiones funcionales y de las autorizaciones. |
| Orquestador | **Codex** | Análisis, diseño arquitectónico, planificación y orquestación del desarrollo. Consulta directamente el repositorio, prepara los prompts para Claude Code y evalúa sus resultados. |
| Implementador | **Claude Code** | Implementación, pruebas y documentación **autorizadas**. |
| Apoyo | **ChatGPT** | Análisis funcional, estratégico y arquitectónico. |

- **Auditorías:** Codex también las realiza cuando estén justificadas (sección 12, robustez y criterio de finalización), **preferentemente en una sesión independiente**.
- **Codex, como orquestador, no implementa cambios de código sin autorización expresa** del propietario.
- **Se mantienen íntegramente** las reglas de simplicidad y proporcionalidad, reutilización, control de alcance, documentación y criterio de finalización de esta Guía y de [AGENTS.md](../../AGENTS.md).

**ACORDADO — automatización técnica y validación funcional conjunta en el entorno de pruebas (20/12/2026).** El propietario aprobó evitar la repetición manual de los procedimientos técnicos de VirtualBox. Codex prepara el alcance, las autorizaciones y los criterios de aceptación; Claude Code ejecuta las tareas repetibles por SSH, Docker y las pruebas técnicas autorizadas, recopila evidencia y comunica el resultado. **Dario prefiere recorrer personalmente la interfaz y validar la UX/UI en forma conjunta con Codex**, para familiarizarse con la aplicación, descubrir necesidades y consensuar ajustes. La automatización de navegador (por ejemplo, Playwright) puede complementar las pruebas técnicas y de regresión. El propietario interviene también para las decisiones, el ingreso interactivo de credenciales y las autorizaciones de operaciones que modifican datos. La automatización del entorno de pruebas no implica autorización para despliegues en producción, commits ni push. Se evaluará reutilizar un procedimiento parametrizado para desplegar exclusivamente la versión de SES Central, según corresponda.

### Ciclo preferido a nivel de bloque de trabajo

```text
Microobjetivo
    ↓
Implementación
    ↓
Prueba real
    ↓
Corrección (si corresponde)
    ↓
Cierre funcional
    ↓
Documentación
    ↓
Punto seguro / commit
    ↓
Siguiente microobjetivo
```

Es la misma metodología de las secciones anteriores, aplicada de forma iterativa: cada "implementación → validación → documentación" de un microobjetivo se cierra con un punto seguro antes de abrir el siguiente, en vez de acumular varios microobjetivos sin cerrar.

## 10. Reglas para redactar prompts de Codex

**Aclaración (19/12/2026):** estos criterios se mantienen y se aplican también a los prompts de implementación que Codex, como orquestador, prepare para Claude Code (ver «Modalidad habitual de trabajo», sección 9).

Un prompt de implementación debe incluir, como mínimo:

- **objetivo:** resultado concreto que debe alcanzarse;
- **alcance:** flujo, módulo o comportamiento incluido;
- **archivos a revisar y modificar:** rutas conocidas y permiso sobre dependencias reales;
- **archivos o áreas que no deben modificarse:** límites explícitos;
- **comportamiento que debe preservarse:** contratos, reglas, estilos y flujos no afectados;
- **validaciones obligatorias:** comandos, directorio de ejecución y pruebas esperadas;
- **informe final:** evidencias que deben comunicarse;
- **restricción de alcance:** prohibición de optimizaciones o refactorizaciones innecesarias;
- **política de commit:** indicar expresamente si se autoriza o prohíbe realizarlo.

Los prompts deben distinguir diagnóstico, implementación, validación y documentación. Una tarea de diagnóstico no implica permiso para editar. Una tarea de implementación no implica permiso para hacer commit, cambiar contratos o documentar áreas no mencionadas.

Cuando una tarea incluya implementación y documentación, ambas deben ejecutarse como etapas independientes y respetar este orden general:

```text
Diseño
    ↓
Implementación
    ↓
Validación
    ↓
Documentación
    ↓
Commit
```

La documentación sólo debe actualizarse después de validar la implementación correspondiente. Dentro de la etapa documental debe conservarse el orden de actualización definido por la política documental vigente. El commit constituye una etapa posterior y sólo puede realizarse cuando el prompt lo autorice expresamente.

Cuando un prompt tenga alcance documental, debe indicar explícitamente:

- el documento responsable que puede modificarse;
- los documentos fuente que deben consultarse;
- los documentos y áreas que no pueden modificarse;
- la prohibición de alterar código cuando el alcance sea exclusivamente documental.

## 11. Inicio de nuevas conversaciones

Al comenzar una conversación nueva sobre SES Compras, el asistente debe:

1. leer esta guía;
2. leer Roadmap, Estado Actual y CHANGELOG en el orden establecido;
3. consultar los documentos técnicos del módulo afectado;
4. revisar el estado del repositorio sin modificarlo;
5. resumir, antes de una intervención amplia, el estado vigente, la arquitectura relevante, la etapa actual del Roadmap, las prioridades y los riesgos aplicables;
6. identificar cambios preexistentes para no atribuirlos a la nueva tarea ni sobrescribirlos;
7. confirmar el alcance y respetar las restricciones particulares del pedido.

El asistente no debe depender de la memoria de conversaciones anteriores. La continuidad debe reconstruirse desde el repositorio y su documentación oficial.

### Cierre de una conversación y paso a una conversación nueva

No es necesario esperar a que una conversación se vuelva enorme o pierda contexto útil. Conviene aprovechar los cierres naturales de un bloque de trabajo para empezar un chat nuevo. Antes de cambiar de chat:

1. cerrar con una prueba real (no sólo tests automatizados);
2. actualizar la documentación correspondiente;
3. dejar explícito cuál es el próximo microobjetivo;
4. crear el punto seguro/commit correspondiente, cuando el alcance lo autorice.

La conversación nueva debe poder reconstruir el estado del proyecto leyendo la documentación vigente (ver el orden de lectura de la sección 2), sin depender de recordar conversaciones anteriores extensas.

### Relevo entre entornos o asistentes

No se debe esperar a agotar la cuota ni a perder contexto útil. Ante un cierre natural o una cuota baja, se detiene la funcionalidad nueva y se realiza, en este orden: prueba real del estado alcanzado, documentación honesta de lo probado y lo pendiente, creación de un commit/punto seguro cuando el conjunto sea coherente, y relevo al otro entorno o asistente. Quien retoma debe reconstruir el contexto desde el repositorio y la documentación antes de continuar.

## 12. Principios generales

1. **Comprender antes de modificar.** Toda acción debe partir de evidencia del repositorio.
2. **Respetar el alcance.** No convertir una tarea puntual en una refactorización general.
3. **Preservar la estabilidad.** Los flujos validados son invariantes salvo autorización explícita.
4. **Mantener una única fuente de verdad.** Markdown prevalece en la documentación técnica.
5. **Distinguir responsabilidades.** Cada capa, sistema y documento debe conservar su propósito.
6. **Preferir evolución incremental.** Los cambios pequeños, compatibles y reversibles reducen riesgo.
7. **No inventar estado ni funcionalidades.** Toda afirmación y propuesta debe derivarse del proyecto o del requisito.
8. **Validar con honestidad.** Deben informarse resultados reales, advertencias, limitaciones y pruebas pendientes.
9. **Proteger el trabajo existente.** Los cambios previos del usuario o de otras tareas no deben alterarse ni presentarse como propios.
10. **No realizar acciones irreversibles sin autorización.** Commits, cambios de contratos, migraciones, despliegues y operaciones externas requieren alcance explícito.
11. **Las decisiones arquitectónicas implementadas, probadas y documentadas forman parte del proyecto.** Una decisión validada deja de considerarse una alternativa abierta. El asistente no debe volver a proponer soluciones descartadas, salvo que exista una nueva necesidad funcional o una instrucción explícita para revisar la decisión.
12. **Preferir microobjetivos acotados a megaprompts extensos.** No alejarse demasiado del último estado conocido que funciona.
13. **Un diseño Excalidraw validado es la especificación UX del bloque.** No debe reinterpretarse silenciosamente desde el código existente. El flujo de validación UX es: Dario dibuja → ChatGPT explicita qué entendió → Dario confirma o corrige → el ejecutor implementa.
14. **Ante un bug, evidencia de ejecución real antes que teoría.** Priorizar pantalla, F12, Network, Console y logs de backend para reducir el problema, antes de abrir una auditoría de código amplia.

### Principio de simplicidad y proporcionalidad del esfuerzo

Aprobado por el propietario el 08/12/2026. Orienta el trabajo de ChatGPT, Claude Code y Codex.

- Definir el objetivo funcional antes de diseñar una solución.
- Evaluar la necesidad real de cada control, modificación y prueba.
- Adoptar la solución más sencilla que satisfaga el objetivo.
- Ajustar el rigor técnico al riesgo y al impacto real de la operación.
- Establecer criterios de finalización antes de comenzar.
- No convertir hallazgos secundarios en nuevas implementaciones sin autorización.
- Evitar ciclos innecesarios de implementación, auditoría y corrección.
- Priorizar la confiabilidad, la mantenibilidad y la velocidad de desarrollo por encima de la perfección técnica.

El cumplimiento de estos principios es obligatorio para cualquier asistente de IA que participe en SES Compras.

### Robustez, recuperación y criterio de finalización

Regla rectora obligatoria. **Decisión consensuada** del propietario (16/12/2026; [AGENTS.md](../../AGENTS.md), sección 8). Obligatoria para ChatGPT, Claude Code y Codex. Complementa el principio anterior: aquél orienta el esfuerzo; éste fija cómo responder ante los fallos y cuándo dar una tarea por terminada.

- No perseguir la cobertura exhaustiva de todas las excepciones posibles: es imposible anticipar todos los escenarios de fallo.
- Priorizar mecanismos generales de prevención, contención, reversión segura, recuperación e información clara al operador.
- Ante un error inesperado, detener el procedimiento, evitar inconsistencias y revertir los cambios cuando sea seguro. **Preservar siempre las operaciones comerciales ya realizadas.**
- Reutilizar las transacciones, respaldos y mecanismos de recuperación existentes antes de desarrollar protecciones adicionales.
- No construir sucesivas capas de seguridad para cubrir escenarios excepcionales de probabilidad insignificante.
- Evaluar los riesgos según su probabilidad, impacto comercial y frecuencia real de uso.
- Las auditorías verifican los objetivos aprobados y los riesgos concretos; no buscan indefinidamente nuevas excepciones.
- Evitar ciclos reiterados de auditoría, corrección y reauditoría.
- Una vez satisfechos los criterios de aceptación y corregidos los riesgos relevantes, **finalizar la tarea y avanzar**.
- La confiabilidad, la simplicidad, la mantenibilidad y el avance funcional tienen prioridad sobre la perfección técnica.

**Integración con las demás reglas.**

- La reversión y la recuperación describen cómo deben comportarse los procedimientos del sistema. No autorizan al asistente a revertir cambios o datos por iniciativa propia, ni a ampliar el alcance (secciones 6 y 12; AGENTS.md, secciones 2 y 4).
- Las reglas de integración distribuida e idempotencia (secciones 5 y 6) siguen vigentes: son parte de esos mecanismos generales.
- Finalizar no exime de informar con honestidad lo probado, lo pendiente y las limitaciones (principio 8). Un riesgo que no justifica corregirse se informa como limitación.
