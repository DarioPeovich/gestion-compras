# AGENTS.md — Reglas rectoras para agentes de IA (SES Compras)

Este archivo es el punto de entrada común de Codex, Claude y cualquier otro agente de IA que trabaje en este repositorio. Define cómo debe comportarse el agente. El detalle metodológico está en [`docs/00-Proyecto/Guia-Desarrollo-IA.md`](docs/00-Proyecto/Guia-Desarrollo-IA.md); este archivo no lo reemplaza ni lo repite.

## 1. Jerarquía de autoridad

1. Las **decisiones expresas del responsable del proyecto** (el pedido de la tarea y sus restricciones).
2. **Este `AGENTS.md`**: autoridad conductual de los agentes.
3. **`docs/00-Proyecto/Guia-Desarrollo-IA.md`**: normativa detallada (lectura obligatoria según el tipo de tarea, política documental, metodología, redacción de prompts).
4. La **documentación técnica vigente** (`Roadmap`, `Estado-Actual`, `CHANGELOG` y los documentos de cada módulo).

Los documentos de `docs/99-Historico` y las decisiones históricas ya reemplazadas **no son instrucciones vigentes**: sirven sólo de antecedente y no deben recuperarse ni proponerse de nuevo. Ante una contradicción prevalece el nivel superior de esta lista; si no está claro cuál corresponde, preguntar.

## 2. Alcance

- Implementar **exclusivamente el alcance aprobado** en la tarea.
- No realizar refactorizaciones, mejoras arquitectónicas, limpiezas ni cambios colaterales sin autorización expresa.
- Si surge una duda relevante de alcance, **detenerse y consultar** antes de continuar.
- Una tarea de diagnóstico, revisión o auditoría **no autoriza a editar**. Un informe de auditoría **no es una autorización para implementar** sus recomendaciones.

## 3. Hallazgos no solicitados

Los problemas, mejoras o inconsistencias que se detecten fuera del alcance se **informan, no se resuelven**: describir el hallazgo con evidencia (archivo y línea) y dejar la decisión al responsable. Lo mismo vale para las diferencias entre documentación e implementación.

## 4. Autorización y cambios existentes

- **No hacer commits** ni modificar documentación adicional sin autorización expresa. Evaluar el impacto documental de un cambio no autoriza a editar documentos (ver Guía, sección 7). Única excepción: el registro obligatorio de la sección 7 de este archivo.
- Respetar los **cambios preexistentes sin commit**: no sobrescribirlos, no revertirlos ni atribuirlos a la tarea.
- Respetar las restricciones de **sólo lectura** (archivos, bases de datos, documentos originales, resultados de experimentos): no modificar, mover ni borrar evidencia existente.
- No ejecutar acciones irreversibles o externas (llamadas reales a servicios de pago o a la API de OpenAI, migraciones, despliegues, escrituras en bases) sin autorización expresa de esa acción concreta.

## 5. Validación

Informar con honestidad lo que se ejecutó y su resultado real, las limitaciones y lo pendiente. No declarar pruebas que no se corrieron.

## 6. Inicio de una tarea

Leer la Guía y los documentos que ella indica según el tipo de tarea (sección 2 de la Guía), revisar el estado del repositorio sin modificarlo e identificar los cambios preexistentes. Las restricciones particulares del pedido tienen prioridad sobre cualquier hábito del agente.

## 7. Registro oportuno de decisiones e ideas (regla permanente)

Establecida por el propietario el 15/12/2026.

- **Toda decisión arquitectónica, funcional o metodológica importante** debe documentarse **oportunamente**, sin esperar al cierre de una implementación. Lo mismo vale para las **propuestas relevantes** y las **ideas futuras**, incluidas las surgidas fuera del alcance de la tarea.
- **Autorización permanente** (confirmada por el propietario el 15/12/2026): registrarlas en la documentación oficial no requiere autorización individual.
- **Detectar la necesidad de documentar es responsabilidad del agente**, sin esperar a que el propietario la recuerde.
- Límites de esa autorización: se limita a la documentación oficial correspondiente; **no autoriza implementar** lo registrado; **no autoriza modificar por iniciativa del agente decisiones consensuadas**; **no autoriza commits ni push**; y respeta las restricciones expresas de sólo lectura (en ese caso se informa qué registrar y dónde).
- **Distinguir siempre las decisiones aprobadas de las propuestas pendientes.** Cada registro indica su estado: decisión consensuada, propuesta pendiente, idea futura, alternativa descartada o decisión reemplazada.
- **Antes de reconsiderar o proponer una solución**, consultar la documentación vigente.

El detalle está en la [Guía](docs/00-Proyecto/Guia-Desarrollo-IA.md), sección 7.

## 8. Robustez, recuperación y criterio de finalización (regla rectora obligatoria)

Decisión consensuada: establecida por el propietario el 16/12/2026. **Obligatoria para ChatGPT, Claude Code y Codex.** Complementa el principio de simplicidad y proporcionalidad del esfuerzo ([Guía](docs/00-Proyecto/Guia-Desarrollo-IA.md), sección 12).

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

Cómo se integra con las demás reglas: [Guía](docs/00-Proyecto/Guia-Desarrollo-IA.md), sección 12.
