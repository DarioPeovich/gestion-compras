# Continuidad — SES Compras / Laboratorio 2

Última actualización: 26/11/2026. La reserva exclusiva y el backend de persistencia anticipada del matching quedaron implementados, auditados y validados. La migración de reserva sigue pendiente de aplicación y la exigencia global permanece desactivada hasta integrar las interfaces operativas; la ruta nueva de matching exige reserva siempre. Como antecedentes permanecen los commits de PROMPT_8.8 experimental (`0b4ebbd`), identidad del proveedor (`bcfc8a0`), adopción de PROMPT_8.8 como habitual (`76ef526`) y cierre de pruebas funcionales (`0040674`).

Este documento permite iniciar una nueva conversación (ChatGPT, Codex o Claude Code) sin reconstruir la historia. **No reemplaza** a la documentación vigente: resume el estado, fija las decisiones rectoras, clasifica la agenda con evidencia y apunta al detalle. Si contradice a [Roadmap](Roadmap.md), [Estado-Actual](Estado-Actual.md) o a la documentación técnica, prevalece esa documentación y este documento debe corregirse. Las reglas de trabajo para agentes están en `AGENTS.md` y en [Guía de Desarrollo con IA](Guia-Desarrollo-IA.md).

## 1. Estado al cierre

| Commit | Contenido |
| --- | --- |
| `b54cc72` | PackCompra (Wizard de Review y NuevoComprobante), excepción de contingencia y recorrido experimental Review → Pack Compra → Laboratorio IA. |
| `7dcee82` | Laboratorio 2: PROMPT_8, 8.1 y 8.2 (habitual en ese momento; reemplazada por 8.8 el 24/11/2026), imagen directa experimental y conciliación actualizada del pie de COMPACTA_2. |
| `288d497` | Documentación de lo anterior (sección 44 de la investigación, Estado-Actual, CHANGELOG, Roadmap, NuevoComprobante). |
| `480f4a3` (24/11/2026) | Variantes experimentales de modalidad documental y costo de referencia (`FISCAL_MODALIDAD_1`, `FISCAL_ORIENTATIVA_1`, `_2` y `_3`), sus pruebas y la documentación (sección 46 de la investigación). PROMPT_8.7 validado; **no es la habitual**. |
| Commit de PROMPT_8.8 (24/11/2026) | Variante experimental `FISCAL_AUTONOMA_1`: interpretación autónoma de cantidades sin orientación de modalidad, su prueba y la documentación (sección 47 de la investigación). Validada en siete facturas; en ese commit **no era la habitual** (lo es desde la consolidación de la fila siguiente a la de identidad del proveedor). |
| `bcfc8a0` (24/11/2026) | Corrige la hidratación de Laboratorio 2: la identidad SES persistida o conservada por la ejecución prevalece sobre la inferencia temporal por CUIT; incompatibilidades reales y proveedores inexistentes/inactivos bloquean. Sección 48 de la investigación. |
| `76ef526` (24/11/2026) | PROMPT_8.8 (`FISCAL_AUTONOMA_1`) pasa a ser la interpretación habitual y predeterminada (backend y frontend) en reemplazo de PROMPT_8.2, tras seis hidrataciones visuales satisfactorias. Pruebas actualizadas, documentación y hallazgos pendientes: sección 49 de la investigación. Auditoría independiente de Codex: aprobado con observaciones. |
| Cierre de pruebas funcionales de PROMPT_8.8 (25/11/2026) | Ronda satisfactoria de interpretación e hidratación a NuevoComprobante. Flynn Paff resuelto en 12 unidades con alternativas aceptadas por cautela; Nanni y Bastari excluidos por capturas incompletas. Sin registración definitiva ni cambios funcionales. Sección 50 de la investigación. |
| Consolidación de reserva exclusiva (26/11/2026) | Reserva por empresa y factura, 30 minutos de inactividad real, credenciales de pestaña, advisory lock distribuido y cercado de efectos tardíos. Registración protegida y liberada dentro de la transacción principal. Seis pruebas con PostgreSQL real satisfactorias; bases temporales eliminadas. Migración pendiente y exigencia desactivada. |
| Consolidación del matching operativo (26/11/2026) | Cliente Node del contrato WebDev y orquestación idempotente HFSQL → aprendizaje PostgreSQL → matching por factura. `PackCompra` entero positivo, reconciliación de resultados inciertos, B2/B3 resueltos y B1 cerrado por aceptación funcional. Suite focalizada 49/49 y pruebas reales Node–WebDev, incluida concurrencia, satisfactorias. |

- **Pruebas** (`node --test tests/*.test.mjs` en `backend/` y en `frontend/`, al 24/11/2026): backend 2491 pruebas, 2463 pasan, 24 omitidas y 4 fallan (los 4 ya existían en HEAD, sección 6); frontend 1234 pruebas, 1233 pasan y 1 falla: la de Nanni de `labo2PieEstructurado.test.mjs`, que lee la ejecución local más reciente y cambió al guardar la ejecución 8.7 (sección 6). `npx vite build` compila.
- **PROMPT_8.8 (habitual desde el 24/11/2026)**: `FISCAL_AUTONOMA_1` = PROMPT_8.7 sin la orientación de modalidad documental. Terra interpreta las cantidades con el documento, los artículos vinculados, el Pack Compra y el costo de referencia de HFSQL, **sin que el operador indique Unidades, Packs o Mixto**. Hipótesis evaluada en siete facturas: mismas cantidades y costos que 8.7, una alternativa justificada y diferencia con el total $0,00; Nanni se excluyó después como E2E completo por captura incompleta. La auditoría posterior verificó la hidratación y originó la corrección de identidad del proveedor. Permitiría simplificar el flujo, sin implementarlo. Tras seis hidrataciones visuales satisfactorias hasta NuevoComprobante (López, Lincoln, Rojo ×2, BaiDist y Trafigura; Nanni excluida), el responsable la consolidó como **habitual y predeterminada, en reemplazo de PROMPT_8.2**, que queda seleccionable como «anterior» (secciones 47 a 49). No se evaluó la registración definitiva, la repetibilidad ni los costos de referencia ausentes o no representativos.
- **Identidad del proveedor en hidratación:** Lincoln recupera el proveedor SES 149 aunque el CUIT OCR sea incorrecto. `proveedorOrigen` distingue identidad persistida de inferencia temporal; sólo las identidades estables se comparan, el CUIT es fallback sin identidad y se valida existencia/vigencia. Auditoría final favorable: 44/44 pruebas focalizadas; familia Laboratorio 2, 353 aprobadas, 1 omitida y 0 fallidas.
- **PROMPT_8.4 a 8.7 (experimentales, 24/11/2026)**: cuatro variantes derivadas de 8.2 con su mismo contrato, seleccionables a propósito en Laboratorio 2. **PROMPT_8.7** (`FISCAL_ORIENTATIVA_3`: orientación de modalidad + precio de costo unitario de referencia de HFSQL) resolvió López (18/18 sin alternativas) y Lincoln (11/11) y no tuvo regresiones en Nanni, Rojo 87250 y 86372, BaiDist y Trafigura; el operador confirmó las diferencias de Rojo 86372 contra la factura. Sigue siendo experimental. Hasta el 24/11/2026 la habitual era PROMPT_8.2; desde entonces lo es PROMPT_8.8 (sección 49). Detalle y hallazgos pendientes: sección 46 de la investigación.
- **Experimento PROMPT_8.3**: versionado como experimento independiente y suspendido, con auditoría técnica de Codex satisfactoria; sus cuatro archivos (listados en la sección 4) no deben mezclarse con el circuito operativo.
- **Sin versionar (antiguas)**: `backend/tests/laboratorio2EconomicaV2.test.mjs` y `backend/tests/ocrLivianoTerra.test.mjs`, porque importan scripts de `backend/scripts/experimentos/`, carpeta ignorada por Git (sólo están versionados los scripts que el código productivo importa).
- **Evidencia manual**: las pruebas E2E con Mayorista López, Rojo, BaiDist y Trafigura hasta NuevoComprobante, sin registrar facturas, son **resultado informado por el responsable**; el repositorio no guarda evidencia de pantalla. Nanni se excluye como E2E completo porque la captura documental está incompleta; no se modificó el bloqueo por ausencia de total documental.
- **Cierre funcional del 25/11/2026:** el operador consideró satisfactorias la interpretación económica y la hidratación de PROMPT_8.8. En Giuseppe de la Toscana A 0026-00073210, los tres Flynn Paff quedaron correctamente en 12 unidades físicas; las alternativas unitarias se aceptan como exceso de cautela y no motivan cambios del prompt. Nanni y Bastari no pudieron continuar por capturas incompletas. Hidratación significa llegada correcta del DTO a NuevoComprobante y no prueba de registración ni de sus efectos persistentes.
- **Matching operativo consolidado el 26/11/2026:** HFSQL es maestro de artículos y relaciones; las tres tablas PostgreSQL de caché y mapeo permanecen como aceleradores. El backend de Preparación ya contrasta ambas fuentes y persiste anticipadamente, en orden, HFSQL → aprendizaje PostgreSQL → matching por factura. Un fallo parcial conserva éxitos y permite reintento idempotente; sólo una relación válida con `PackCompra` entero positivo resuelve completamente el renglón. B2 verifica unicidad aun cuando el código ya coincide; B3 exige lecturas HFSQL coherentes; B1 quedó cerrado por reserva obligatoria y aceptación del riesgo residual. La recuperación de borradores parciales de Review queda fuera del alcance. La interfaz de Preparación todavía no comenzó; `Labo2Page`, `Labo2ReviewPage`, PROMPT_8.8, OCR, economía, hidratación y NuevoComprobante permanecen intactos. Detalle: [Interfaces operativas de Laboratorio 2 y Review](../Frontend/Laboratorio2-Interfaces-Operativas.md).

## 2. Decisiones rectoras vigentes

1. **La IA interpreta, SES verifica y el operador confirma.** SES no corrige los importes de la IA: informa diferencias, bloquea las materiales y deja la decisión al operador.
2. **Terra Low interviene en cada factura** (`gpt-6.1-terra`, razonamiento `low`): OCR liviano (`OCR_LIVIANO_2`, motor predeterminado) e interpretación económica.3. **PROMPT_8.8 (`FISCAL_AUTONOMA_1`) es la interpretación habitual desde el 24/11/2026** (reemplaza a PROMPT_8.2). PROMPT_8.2, PROMPT_8, PROMPT_8.1, Fiscal completo experimental, COMPACTA_2 y las variantes experimentales 8.4 a 8.7 se conservan, con sus prompts, contratos, huellas y ejecuciones guardadas, y siguen seleccionables. La habitual no pide la modalidad documental, envía a Terra el costo de referencia de HFSQL y no muestra el contexto comercial del proveedor.
4. **No se reutilizan las fórmulas económicas complejas del Laboratorio 1.** Los prompts expresan objetivos y criterios de calidad, no procedimientos, fórmulas ni reglas por proveedor. Ninguna regla económica o fiscal decide por el nombre de un proveedor.
5. **Incertidumbre de cantidad (8.2):** limitada a unidades físicas vs packs. Terra la declara, SES verifica las alternativas con la tolerancia de redondeo ya usada, el operador elige en Review (ninguna alternativa preseleccionada, sin aplicación masiva) y la decisión queda ligada a la ejecución confirmada.
6. **PackCompra:** en el recorrido normal del Wizard cada artículo necesita un Pack Compra confirmado (UNIDADES = 1 o PACK = N); 0, vacío o sin decisión es pendiente y nunca se inventa un valor. **Excepción:** la contingencia del Wizard permite continuar con Pack pendiente (conserva el ya confirmado). **NuevoComprobante y el backend lo exigen antes de registrar.** WinDev/HFSQL es la fuente de verdad del Pack Compra.
7. **La interpretación fiscal se verifica contra el documento.** Se conserva la evidencia y los hallazgos; las reglas fiscales de COMPACTA_2 se incorporaron por dependencia funcional y **no** se declaran validadas de forma universal.
8. **NuevoComprobante no se modifica fuera del alcance aprobado** ni incorpora conocimiento de Laboratorio 2: recibe un DTO por el mismo ingreso.
9. **Principio metodológico (24/11/2026):** antes de agregar restricciones al razonamiento de la IA, investigar qué información usa el operador humano y si la IA dispone de ella. Dar a Terra el precio de costo unitario de referencia resolvió las incertidumbres de cantidad sin imponer procedimientos de interpretación (PROMPT_8.7).
10. **Identidad del proveedor en Laboratorio 2:** la identidad SES persistida en el documento y la conservada por la ejecución prevalecen sobre cualquier inferencia temporal por CUIT. Una incompatibilidad real bloquea; el CUIT sólo resuelve cuando no existe identidad establecida.
11. Cada trabajo se limita al alcance aprobado; los hallazgos ajenos se informan, no se resuelven. No se hacen commits, llamadas reales a OpenAI ni registros de facturas sin autorización expresa.
12. **Review operativo:** las decisiones continúan persistiendo juntas en la confirmación final existente. No se implementará recuperación de borradores parciales y una ejecución nueva no hereda decisiones. Las confirmaciones finales de tipo, proveedor y total se mantienen.
13. **Concurrencia operativa:** una factura admite una sola reserva temporal backend/PostgreSQL, incluso entre pestañas del mismo usuario. Vence tras 30 minutos sin actividad real; el tráfico HTTP no renueva. No hay modo lectura, transferencia ni desbloqueo forzado. Token e instancia se validan en cada mutación; `conReservaVigente` descarta resultados tardíos de Terra y la registración conserva el advisory lock hasta cerrar y liberar en el mismo commit. La bandera de exigencia continúa apagada hasta integrar las pantallas.
14. **Autoridad del matching operativo:** HFSQL manda sobre artículos, relaciones proveedor-artículo y PackCompra. PostgreSQL acelera y aprende, pero no puede imponer una contradicción. La confirmación anticipada implementada escribe HFSQL, luego los mapeos PostgreSQL y finalmente el matching por factura; no agrega un lock propio y depende de la reserva.
15. **Límites de edición y maestros:** Review interpreta; NuevoComprobante corrige y registra. No hay edición económica libre en Review ni alta web de artículos; el alta continúa en WinDev.

## 3. Agenda real

Clasificación verificada contra el código y la documentación al 22/11/2026. «Informado» = resultado manual informado por el responsable, sin evidencia en el repositorio.

### 3.1 Implementado y validado
- **Persistencia anticipada del matching operativo:** reconciliación PostgreSQL/HFSQL, contrato Node–WebDev, `PackCompra` entero positivo y secuencia idempotente HFSQL → aprendizaje → factura. B2 y B3 resueltos; B1 cerrado por aceptación funcional. Suite focalizada 49/49 y prueba real con actualización, idempotencia, conflicto, reasignación y concurrencia sin duplicados; relaciones restauradas.
- **Reserva exclusiva transversal:** una fila por factura en la base de cada empresa, advisory lock distribuido, vencimiento por inactividad, identidad de pestaña, guardas de rutas, cercado de Terra y protección transaccional de la registración. Seis pruebas con PostgreSQL real aprobadas; no se implementaron borradores parciales ni recuperación de respuestas Terra.
- **OCR:** OCR liviano Terra Low como motor predeterminado (E2E informado con Rojo, 16/11).
- **Wizard V2 de Review** hasta NuevoComprobante y registro real (Trafigura registrado el 20/10/2026; bandas de diferencia validadas con WINEROD; detalle en Estado-Actual).
- **Laboratorio 2 con PROMPT_8.2 (habitual hasta el 24/11/2026; desde entonces PROMPT_8.8):** interpretación, verificación SES, Review con decisión de cantidad, confirmación atada a la ejecución y precarga de NuevoComprobante sin registrar (pruebas automáticas; E2E informado con cinco proveedores).
- **PackCompra en el recorrido normal y en NuevoComprobante** (pruebas automáticas; el transporte hacia WinDev está implementado).
- **Hidratación a NuevoComprobante** desde Laboratorio 2 (adaptador y contratos; pruebas automáticas).
- **Identidad del proveedor durante la hidratación de Laboratorio 2:** procedencia persistida/inferida diferenciada, prioridad de la identidad SES, validación de existencia/vigencia e incompatibilidades reales bloqueantes (pruebas automáticas y auditoría favorable).

### 3.2 Implementado, pendiente de validación
- **Persistencia del Pack Compra durante la registración vigente:** Node envía `actualizarPackCompra`/`packCompra` a WinDev, pero la escritura efectiva de ese camino histórico **no fue verificada** con una prueba real. El contrato WebDev y la nueva persistencia anticipada sí fueron validados desde Node con datos reales; no sustituyen la prueba separada de registración.
- **Registro real de una factura originada en Laboratorio 2:** ninguna se registró; todos los E2E se detuvieron en NuevoComprobante.
- **PROMPT_8.8 (habitual desde el 24/11/2026):** la auditoría de hidratación verificó los efectos funcionales documentados y dio origen a la corrección de identidad del proveedor; las hidrataciones visuales satisfactorias, el caso Flynn Paff y la auditoría independiente favorable respaldan su adopción como habitual. La ronda funcional quedó cerrada el 25/11/2026. Sigue pendiente, en etapas separadas, ampliar la muestra, medir la repetibilidad, evaluar costos de referencia ausentes o no representativos y realizar la primera registración definitiva. Nanni y Bastari no cuentan como E2E completos por captura documental incompleta.
- **PROMPT_8.4 a 8.6 (experimentales):** variantes de comparación con pruebas locales y una ronda real con López y Lincoln; no hay decisión sobre su retención.
- **Imagen directa (experimental):** servicio, rutas, panel y pantalla con pruebas automáticas; no hay E2E informado ni prueba en navegador.
- **Recorrido experimental Review → Pack Compra → Laboratorio IA:** pruebas automáticas; sin E2E informado.
- **Pantallas de Laboratorio 2:** sin pruebas automatizadas de pantalla.
- **Reglas fiscales de COMPACTA_2:** cubiertas por pruebas y por ejecuciones reales guardadas (Lincoln, López, Rojo, Trafigura); sin validación universal.
- **Evidencia por proveedor:** una factura por proveedor, sin auditoría independiente por renglón.

### 3.3 Pendiente de decisión funcional
- **Precarga propuesta de tributo y rol** (subproyecto «Identificación Tributaria Inteligente», **suspendido el 23/11/2026** para priorizar OCR + Review; ver sección 4).
- Resolución del operador de un componente fiscal `SIN_RESOLVER` (hoy bloquea y la salida es volver a consultar).
- Total calculado en la rama experimental (hoy se rechaza) y confirmación de una alícuota de la IA distinta de la del maestro SES.
- Si una diferencia de $0,01 debe exigir confirmación expresa (caso Giuseppe).
- Futuro de la imagen directa experimental y política de retención de los prompts anteriores.
- Ampliar la muestra y auditar renglón por renglón antes de cualquier uso productivo.
- (PROMPT_8.8 ya reemplazó a PROMPT_8.2 como habitual el 24/11/2026.) Si se retira la selección de modalidad de las variantes 8.4 a 8.7 (requiere más muestra, estabilidad entre corridas, verificar la sección 47.7 y decisión expresa del responsable), y qué hacer con artículos sin costo de referencia, costos no representativos, el caché PostgreSQL de artículos desactualizado y la vigencia ante cambios de costo (sección 46.8 de la investigación).

### 3.4 Pendiente de implementación (documentado en el Roadmap; no se verificó su inicio)
- **Interfaz operativa de Preparación:** consumir el backend consolidado, presentar pendientes y conflictos y aplicar el gate que impide consultar Terra hasta completar el matching y `PackCompra`.
- IA integral: E2E de registro real, Notas de Crédito/Débito, fuente global de perfiles portables, concurrencia distribuida y cancelación de inferencias al desconectarse el cliente.
- IA contextual de descuentos: prueba de concurrencia real y habilitación por empresa.
- Etapa 7: Libro IVA Compras (no iniciada).
- Deudas de Compras v1.1.0 priorizadas en el Roadmap.

### 3.5 Histórico o reemplazado
- PROMPT_8 como «variante experimental sin decidir»: reemplazado por PROMPT_8.2 habitual; se conserva para comparación.
- PROMPT_8.2 como interpretación habitual (22/11/2026): reemplazada el 24/11/2026 por PROMPT_8.8; se conserva como «anterior» y seleccionable. Los párrafos de las secciones 43 a 47 de la investigación que la llaman habitual son históricos.
- «La habitual es COMPACTA_2» (párrafos del 17–20/11 en Estado-Actual y Roadmap): reemplazado el 22/11/2026; esos párrafos son históricos.
- «Pendiente: mostrar la procedencia documental de los importes fiscales en Review»: resuelto, Review muestra el resultado fiscal y su procedencia (prueba `labo2InterpretacionExperimental`).
- «Reescritura transversal de COMPACTA_2 sin aprobar / sin commitear» y «cambios de PackCompra ajenos» (sección 42.9): consolidados en `7dcee82` y `b54cc72`.
- Selección Unidades/Packs/Mixto previa a la consulta y contexto comercial en la pantalla habitual: reemplazados por la derivación desde el Pack Compra confirmado y por la declaración de incertidumbre de 8.2.
- Interpretación integral de Facturas: retirada del recorrido activo el 14/10/2026 en favor de la IA por etapas; su infraestructura y la contingencia se conservan.

## 4. Subproyecto suspendido: precarga propuesta de tributo y rol

> **Estado (23/11/2026): SUSPENDIDO.** Subproyecto futuro **Identificación Tributaria Inteligente**. Se priorizó la finalización de OCR + Review. Hay un experimento aislado, **PROMPT_8.3**, construido, probado y consolidado como experimento independiente y suspendido (commit con base `11ba654`), **sin integrar** (no está en el selector ni en Review; PROMPT_8.2 sigue intacto): `contratoFiscalCatalogos.js`, `promptsLaboratorio2FiscalCatalogos.js`, `laboratorio2CatalogosTributariosService.js` y `laboratorio2CatalogosTributarios.test.mjs`. 23 pruebas locales pasan; en dos ejecuciones reales (Lincoln y Trafigura) Terra propuso correctamente IIBB Buenos Aires (tributo 5, rol 2) y dejó RG 5329 sin correspondencia; costo +4 % y −13 % frente a 8.2, sin cambios en los importes finales. La auditoría técnica final de Codex fue satisfactoria: implementación apta, con una única corrección documental, ya resuelta. Detalle, resultados, limitaciones y decisiones pendientes: sección 45 de [Investigación de IA contextual en Review V2](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md).

**Objetivo (investigación, sin implementar):** precargar como **propuesta editable** el tributo del catálogo SES y el rol tributario que cumple en la factura, basándose en la interpretación de Terra y en el catálogo SES, **sin reglas por proveedor** y manteniendo la confirmación del operador.

Hechos verificados en el código:
- Terra entrega las percepciones en `resultadoFiscal.percepciones` con `clase` (`PERCEPCION_IVA`, `PERCEPCION_IIBB`, `PERCEPCION_MUNICIPAL`, `OTRO_TRIBUTO`), `etiqueta`, `importe`, `origen` y `evidencia`. **No informa jurisdicción.** ICL/ITC, IDC e impuestos internos viajan al pie (`pieOtros`) y NuevoComprobante los resuelve con los destinos de la empresa.
- El adaptador de Laboratorio 2 crea cada percepción como fila de `tributosAdicionales` con `tributoSesId` y `tributosRolesID` en `null`. El operador elige tributo y rol del catálogo SES (`GET /api/tributos` y roles; IDs `tributosSubTablaID` y `tributosRolesID`) en el Review de Laboratorio 2, y se bloquea la continuación hasta completarlos.
- Ya existe una **configuración tributaria portable por empresa** (`tributosIdentidadEmpresaService.js`): identidades de percepción (impuesto IVA/IIBB/Ganancias/Otro y jurisdicción ISO `AR-x`) y destinos de ICL, IDC e impuesto interno, que apuntan a IDs del catálogo local y validan roles admitidos por clase. La consume el pie V2 del Wizard (`confirmacionPieV2Service.js`). **Sólo existe a nivel de servicio: no hay rutas ni pantalla de administración** y no se verificó si hay datos cargados. TASA, OTRO e IIBB sin jurisdicción no son configurables.
- El pie V2 nunca usa `compras_tributos_mapeo_proveedor` (aprendizaje por proveedor y texto impreso).

Decisiones a tomar antes de implementar:
1. **Fuente de la propuesta:** la configuración portable por empresa (existente, sin interfaz) o el catálogo SES directamente. Una coincidencia por nombre o texto impreso quedaría cerca de una regla por proveedor.
2. **Jurisdicción de IIBB:** el contrato actual no la entrega; requeriría un campo nuevo (nueva versión de prompt y contrato) o dejar IIBB sin propuesta.
3. **Alcance de las clases:** `PERCEPCION_MUNICIPAL` y `OTRO_TRIBUTO` no tienen identidad portable configurable; probablemente quedan para el operador.
4. **Cómo se marca la propuesta** (origen «propuesta», editable, nunca confirmada automáticamente) y si el aprendizaje por proveedor entra o queda fuera.
5. **Administración de la configuración** (hoy sin rutas ni pantalla): ¿forma parte del alcance?

Restricciones: no modificar NuevoComprobante fuera del alcance aprobado; los campos de tributo y rol ya existen en `tributosAdicionales`.

## 5. Riesgos conocidos
- **Persistencia de Pack Compra del camino histórico de registración sin verificar** (sección 3.2); el contrato y el camino anticipado ya tienen validación real separada.
- **Pruebas sensibles a saltos de línea:** varias leen código fuente como texto y esperan LF; un checkout con CRLF las rompe (se corrigió una). Validar en un checkout con LF (`git -c core.autocrlf=false`).
- **Imports productivos desde `scripts/experimentos` (riesgo pendiente, no investigado):** `backend/scripts/experimentos/*` está en `.gitignore` y, sin embargo, el código productivo (`backend/src`) importa módulos de esa carpeta (por ejemplo `laboratorio2Lincoln254179.mjs`, `abTerraLunaLincoln.mjs`, `abTerraLunaBaidist.mjs`, `abTerraLunaTrafigura.mjs`, `contratoIntegral5LaboratorioIa.js`). Hoy esos módulos están versionados, pero cualquier script de esa carpeta que no lo esté (o que se agregue sin forzar su versionado) rompe una **instalación limpia**: dos pruebas sin versionar y `ocrMinimoLuna` ya fallan en un clon limpio por esta causa. Su impacto completo en instalaciones, despliegues y arranque limpio **no fue investigado ni corregido**; queda como decisión y tarea futura.
- **El guard «ningún nombre de proveedor decide economía»** falla porque seis archivos productivos de Laboratorio 2 importan módulos de `scripts/experimentos` cuyo nombre contiene proveedores (por ejemplo `laboratorio2Lincoln254179.mjs`, `abTerraLunaBaidist.mjs`). Son nombres de archivo y comentarios, no reglas económicas por proveedor; existía en HEAD y no se corrigió.
- **Costo de referencia (PROMPT_8.7):** un costo no representativo en HFSQL puede inducir a error a Terra y SES no lo controla; `compras_articulos_cache` conserva valores desactualizados (529,65) en los artículos de 14 renglones de Rojo y 8 de Lincoln, que 8.7 no lee. No investigado ni corregido.
- **Evidencia limitada:** E2E informados, una factura por proveedor, sin pruebas de pantalla.
- **Costo y latencia de IA:** cada factura requiere llamadas a Terra Low; no se midió el costo de PROMPT_8.2 en producción.

## 6. Fallos de pruebas conocidos (no regresiones)
- «ningún nombre de proveedor decide economía en el código productivo» (ver sección 5).
- Tres pruebas de aislamiento PostgreSQL real (`comprobantesMultiempresa`, `proveedoresMultiempresa`, `remitosMultiempresa`) (al menos la de comprobantes falla porque la base de pruebas no tiene la columna `existe`: requieren una base migrada; no se verificó la causa de las otras dos).
- `ocrMinimoLuna` (sólo en clon limpio): importa un script no versionado.
- `labo2PieEstructurado.test.mjs` «Nanni (ejecución guardada)» (frontend, sólo con los datos locales de esta máquina): lee la ejecución más reciente de Nanni y falla desde el 24/11/2026 por la ejecución 8.7 guardada en las regresiones. No es una regresión del código; no se corrigió.

## 7. Siguiente paso recomendado
1. Construir sólo con autorización expresa la interfaz operativa de Preparación sobre el backend ya consolidado y su gate previo a Terra.
2. Implementar después Review sin borradores parciales y la activación controlada, en ese orden, con los criterios de aceptación documentados.
3. No modificar ni refactorizar `Labo2Page`, `Labo2ReviewPage` o NuevoComprobante: son referencias y consumidores preservados; la reserva se integra mediante capas comunes externas.
4. No consultar a la IA ni repetir pruebas económicas como parte del desarrollo de interfaz; usar dobles y ejecuciones guardadas salvo autorización expresa.
5. La integración Node–WebDev y la concurrencia simultánea ya fueron validadas; mantener separado el **primer registro real de una factura originada en Laboratorio 2**.
6. La Identificación Tributaria Inteligente continúa suspendida hasta una decisión expresa sobre las cuestiones de la sección 4 y 45.6 de la investigación.

## 8. Cómo retomar
- Leer primero: [Guía de Desarrollo con IA](Guia-Desarrollo-IA.md), este documento, [Roadmap](Roadmap.md) y [Estado-Actual](Estado-Actual.md); luego las secciones 49 y 50 de [Investigación de IA contextual en Review V2](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md) y [NuevoComprobante — flujo funcional](../Frontend/NuevoComprobante-Flujo-Funcional.md).
- Pruebas: `node --test tests/*.test.mjs` desde `backend/` y desde `frontend/`; compilación: `npx vite build` en `frontend/`.
- Próximo bloque: interfaz operativa de Preparación y gate previo a Terra sobre el backend consolidado. Requiere autorización propia; no aplicar todavía la migración de reserva, activar su exigencia global, consultar a OpenAI ni registrar comprobantes como parte de ese inicio.
