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

- **No hacer commits** ni modificar documentación adicional sin autorización expresa. Evaluar el impacto documental de un cambio no autoriza a editar documentos (ver Guía, sección 7).
- Respetar los **cambios preexistentes sin commit**: no sobrescribirlos, no revertirlos ni atribuirlos a la tarea.
- Respetar las restricciones de **sólo lectura** (archivos, bases de datos, documentos originales, resultados de experimentos): no modificar, mover ni borrar evidencia existente.
- No ejecutar acciones irreversibles o externas (llamadas reales a servicios de pago o a la API de OpenAI, migraciones, despliegues, escrituras en bases) sin autorización expresa de esa acción concreta.

## 5. Validación

Informar con honestidad lo que se ejecutó y su resultado real, las limitaciones y lo pendiente. No declarar pruebas que no se corrieron.

## 6. Inicio de una tarea

Leer la Guía y los documentos que ella indica según el tipo de tarea (sección 2 de la Guía), revisar el estado del repositorio sin modificarlo e identificar los cambios preexistentes. Las restricciones particulares del pedido tienen prioridad sobre cualquier hábito del agente.
