# ROADMAP

Última actualización:
2026-12-24

Versión del producto:
Compras v1.1.0

Próximo objetivo:
**Completar el alcance mínimo de la primera versión comercial (ACORDADO, 22/12/2026)**. El paso 1, la duplicación de `IDExternal` (pendiente 12), quedó cerrado funcionalmente en desarrollo el 23/12/2026. Quedan por validar el instalador en otra PC y los permisos HFSQL. El paso 2, la consulta de comprobantes registrados y de Remitos, quedó cerrado funcionalmente en desarrollo el 24/12/2026 (microobjetivos 1 a 4). **El próximo objetivo es consensuar el diseño funcional de Orden de Pago y Tesorería** (decisión del 24/12/2026). Ver «Alcance mínimo de la primera versión comercial», más abajo.

**Contexto (22/12/2026, anterior a esa decisión):** La etapa 6 de despliegue (Administración Central, 6A a 6E) quedó **cerrada funcionalmente en VirtualBox el 22/12/2026** (documento 10, sección 21.10), sin puesta en producción. Se conservan los impedimentos de producción de la agenda (entre ellos los pendientes 12 y 18) y los de la sección de infraestructura.

**REEMPLAZADO (22/12/2026)** por la decisión del propietario sobre el alcance mínimo; se conserva como antecedente. Era una propuesta pendiente de consenso: priorizar el pendiente 12: resolver el arrastre o duplicación de `IDExternal` en el GroupWare nativo de WinDev. Primer microobjetivo: diagnosticar y reproducir el origen de la anomalía en condiciones controladas, con evidencia y preservación de los vínculos existentes (documento 12, sección 14). A partir del diagnóstico se acordarán diseño, implementación y validación de la corrección.

Su secuencia antes de producción (ya no vigente como orden de trabajo; los pendientes que cita siguen abiertos): después del pendiente 12, resolver la recuperación completa ante la pérdida del servidor (pendiente 18, considerando los respaldos automáticos del 3); evaluar capacidad y retención (26) antes de publicar o instalar más versiones; preparar el despliegue en Hostinger y la conectividad segura con WinDev, junto con los controles de seguridad, operación y las validaciones funcionales pendientes relevantes para la primera puesta en producción. La publicación de la primera versión oficial y el inicio de operaciones requerirán decisiones específicas del propietario.

Antecedente (17/12/2026):
**Etapa 4, mantenimiento seguro por empresa, finalizada el 14/12/2026** con el alcance funcional validado en VirtualBox (`bd5586b`; documento 10, sección 19.12). **La etapa 5 de despliegue (ESTABLE y PILOTO) quedó cerrada definitivamente el 17/12/2026**, iniciada el 15/12/2026 (documento 10, sección 20). Su primer objetivo, **independizar SES Central** (20.6), está **aprobado funcionalmente en VirtualBox** (15/12/2026). El segundo, **acceso único y enrutamiento** (20.7), está **aprobado funcionalmente en VirtualBox y con Cloudflare** (16/12/2026), versionado en `9b33a4a`; queda como pendiente de infraestructura el DNS permanente de la VM. El tercero, **coexistencia de instancias A/B** (20.8), está **aprobado funcionalmente en VirtualBox** (16/12/2026), sin traslado operativo de empresas ni distribución de versiones. Del cuarto (20.9), el microobjetivo **4A, actualización individual y traslado de una empresa**, está **validado en VirtualBox y cerrado** (17/12/2026); el **4B, distribución de versiones**, está **validado en VirtualBox y cerrado** (17/12/2026). El quinto, **publicación con GitHub Actions y GHCR** (20.10), está **validado en GitHub y VirtualBox y cerrado** (17/12/2026). El sexto, **validación integral** (20.11), cerró la etapa. Sigue el desarrollo funcional de SES Compras. Antes de producción: pendiente prioritario 12. El despliegue con Docker Compose quedó validado en VirtualBox en sus pasos 1 a 3, con pendientes (pendientes 17 y 20); nada de eso se llevó todavía a Hostinger.

Antecedente (10/12/2026):
Despliegue, mantenimiento y actualización segura de versiones (documento rector: docs/01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md, sección 18). Secuencia aprobada de seis etapas: la **etapa 1A (preparación del paquete de producción) está terminada**; la **instalación y la validación funcional de la etapa 1B en Ubuntu Server 24.04 (10/12/2026, pruebas manuales) fueron satisfactorias; la validación HTTPS permanece parcial** (túnel definitivo) y se conservan como pendientes el OCR con IA y la registración definitiva; **La etapa 2 quedó finalizada dentro del alcance validado con el paquete `b6ce444` en Ubuntu Server 24.04.5 y PostgreSQL 17.12.** La etapa 3 se desarrolló después con Docker Compose: pasos 1 a 3 validados en VirtualBox, con pendientes; el traslado a Hostinger sigue pendiente (documento 10, secciones 18.9 a 18.11). La etapa 4 quedó finalizada el 14/12/2026; la 5 quedó cerrada el 17/12/2026 y la 6 está sin autorización (documento 10, secciones 19 y 20). La Parametrización por Empresa quedó definitivamente cerrada (dos parámetros operativos: alícuota de IVA predeterminada y habilitación del OCR; auditoría de Codex y reauditoría satisfactorias). El circuito operativo de facturas (consolidación del 01/12/2026) permanece como se describe en la sección «Circuito operativo de facturas: consolidación (01/12/2026)»; los pendientes registrados están en «Pendientes registrados tras la consolidación».

Estado general:
🟡 Desarrollo activo

Este documento describe la evolución prevista del proyecto SES Compras.

No representa un backlog detallado, sino la hoja de ruta funcional del producto.

Cada etapa puede contener uno o varios sprints de implementación.

---

# Alcance mínimo de la primera versión comercial (ACORDADO, 22/12/2026)

**Decisión consensuada del propietario.** SES Compras **no se pondrá en producción parcialmente** como una herramienta de ingreso inteligente de facturas. Su primera versión comercial debe cubrir el circuito administrativo mínimo completo de Compras:

- ingreso y consulta de comprobantes;
- Cuenta Corriente de Proveedores;
- Órdenes de Pago;
- la funcionalidad de Tesorería necesaria para realizar los pagos;
- Libro IVA Compras;
- las consultas, informes y anexos administrativos necesarios.

El alcance detallado de cada módulo se consensuará oportunamente. El ingreso de comprobantes ya está implementado; esta decisión no cambia el estado de lo existente.

**Secuencia aprobada como orientación** (no autoriza por sí sola a diseñar ni implementar):

| Paso | Contenido | Estado |
| --- | --- | --- |
| 1 | Diagnosticar y resolver la duplicación de `IDExternal` en el GroupWare nativo de WinDev (pendiente 12; documento 12, sección 14) | **Resuelto en desarrollo (23/12/2026)** con trigger de servidor HFSQL (documento 12, 14.10 y 14.11). Cierre funcional en desarrollo; distribución sin validar |
| 2 | Consulta de comprobantes registrados | Microobjetivos 1 (listado), 2 (consulta individual), 3 (documento original) y 4 (Remitos) **cerrados funcionalmente en desarrollo (24/12/2026)**. Pendiente para una validación integral: documentos originados en imágenes. A evaluar: vinculación del documento original durante el ingreso de Remitos. [Especificación y validación](../01-Backend/04-Compras-Especificacion-Funcional.md#consulta-de-comprobantes-registrados) |
| 3 | Cuenta Corriente de Proveedores (Etapa 4 de este documento) | No iniciado; el alta de comprobantes ya persiste movimientos |
| 4 | Orden de Pago y Tesorería (Etapa 5) | **Próximo objetivo: consensuar su diseño funcional** (24/12/2026), antes de completar la consulta de Cuenta Corriente. Sin implementar |
| 5 | Libro IVA Compras (Etapa 7) | No iniciado |
| 6 | Consultas, informes y anexos necesarios | No iniciado; alcance sin definir |
| 7 | Validación funcional integral | No iniciado |
| 8 | Impedimentos restantes de infraestructura y puesta en producción controlada | No iniciado |

**Prioridad acordada (24/12/2026):** el diseño de Orden de Pago y de la Tesorería mínima necesaria para pagar precede a completar la consulta de Cuenta Corriente. La numeración de los pasos se conserva.

**Regla transversal acordada (23/12/2026):** los módulos administrativos de los pasos 2 a 6 deben excluir los comprobantes pendientes de confirmación en Gestión Ventas de los procesos definitivos hasta resolver su situación. Aplicada en el listado de comprobantes y pendiente en los módulos siguientes. Alcance, persistencia actual y efectos sobre los saldos en el [documento 05, sección 15](../01-Backend/05-Integracion-Node-WinDev.md#efectos-administrativos-de-los-comprobantes-pendientes-de-confirmación).

**Infraestructura.** La desarrollada y validada hasta la etapa 6 de despliegue queda cerrada dentro de su alcance y **se aprovecha durante el desarrollo funcional** para validar las versiones nuevas y sus migraciones.

**Pendientes de infraestructura previos a producción (siguen registrados):** respaldos externos y automáticos (pendientes 3 y 18), recuperación completa ante la pérdida del servidor (18), capacidad y retención (26), seguridad (4 y 9) y preparación de Hostinger, incluida la conexión con WinDev (17; documento 10). El pendiente 26 pide además evaluar el espacio antes de publicar o instalar más versiones en la VM de pruebas, lo que puede ocurrir durante el desarrollo funcional, antes del paso 8.

**Evoluciones posteriores al alcance mínimo**, salvo decisión expresa del propietario: Órdenes de Compra, Recepciones y Alta Inteligente de Artículos.

---

# Incidencia del pool de conexiones de Prisma (cerrada)

**Cerrada el 14/12/2026** (commit `460c6cf`). Agotamiento del pool durante Preparación y Matching con un único operador; corregido y validado en simulación y en VirtualBox con WineRod, que se reanudó con cuatro renglones ya guardados (la concurrencia completa se validó en simulación). Detalle: documento 11, sección 28. Los pendientes secundarios siguen en el pendiente 21.

---

# Estado actual

Versión del módulo: Compras v1.1.0

## Finalizado

✔ Arquitectura general

✔ Modelo de datos

✔ Sincronización automática e incremental de proveedores con caché PostgreSQL y actualización manual compartida

✔ Consultas empresariales de Artículos contra WinDev como fuente maestra

✔ Sincronización explícita multiempresa de `compras_articulos_cache` mediante `POST /api/sync/articulos`, con carga inicial por rangos, incremental por fecha HFSQL y aislamiento validado en `compras_e2e`

✔ NuevoComprobante

✔ Facturas

✔ Notas de Crédito

✔ Notas de Débito

✔ Notas de Débito fiscales como ajustes monetarios sin artículos, sin stock, costo ni integración WinDev

✔ Numeración automática transaccional e independiente de `NDInt_Cmp` y `NCInt_Cmp`

✔ Remitos

✔ Integración idempotente de comprobantes — FINALIZADA

✔ Operación unificada costo/stock, `operacionID`, rollback, reconciliación y bloqueo operativo

✔ Documentación base

✔ Consolidación estructural del Frontend v1

✔ Soporte de múltiples líneas del mismo artículo y actualización única del precio de costo

✔ Tratamiento tributario de artículos combustibles y no combustibles mediante `es_combustible`

✔ Búsqueda de artículos por Código SES integrada en WinDev, Node y frontend

✔ Browser incremental de proveedores por razón social y CUIT integrado en `NuevoComprobante`

✔ Selección de proveedores mediante `proveedor_id`, con orden por relevancia y actualización compacta

✔ Configuración y logging independientes de `gestionCompras_API`

✔ Conexión principal HFSQL administrada directamente por `gestionCompras_API`

✔ Acceso bajo demanda a `CSGroupWare`

✔ API WinDev de consulta, vinculación y desvinculación GroupWare ↔ usuario SES (`idExternal`), etapa I2 cerrada el 08/12/2026 (administración del vínculo en SES: I3 e I4, cerradas el 08/12/2026; [documento 12](../01-Backend/12-Identidad-y-Vinculacion-de-Usuarios.md))

✔ Prisma independiente para `SES_GLOBAL`

✔ Autenticación backend, sesiones y middleware `autenticarRequest`

✔ Autenticación frontend, activación inicial, login, recuperación tras F5, logout e identidad real en Topbar

✔ Invalidación global ante `401`, revalidación silenciosa y restauración de la ruta solicitada después de un nuevo login

✔ Sesiones HTTP-only de ocho horas persistidas en `SES_GLOBAL` mediante hash SHA-256 y revocación explícita

✔ Resolución de `contextoEmpresa` desde `SES_GLOBAL`

✔ Baseline empresarial `20260817000000_baseline_compras` validado sobre una base vacía

✔ Adopción formal de Prisma Migrate en `compras_dev`

✔ `prismaEmpresaManager`, caché de clientes y `req.prismaEmpresa`

✔ PostgreSQL y WinDev dinámicos por empresa

✔ Proveedores, sincronización, Artículos, Sucursales, Depósitos, IVA Tipos, Status WinDev, Remitos, Comprobantes, numeración interna y FORM Administrativo migrados al contexto empresarial

✔ FORM Administrativo y formularios generales para `NDInt_Cmp` y `NCInt_Cmp`

✔ Migración `20260819000000_formularios_generales` aplicada en `compras_dev`

✔ Auditoría final de residuos monobase/globales completada y backend multiempresa formalmente cerrado con deudas no bloqueantes

✔ Administración inicial de `SES_GLOBAL`: altas de empresas y usuarios empresariales exclusivas de `ADMIN_SES`

✔ Prisma Migrate formal e independiente para `SES_GLOBAL`, con baseline y desacople de sesiones aplicados

✔ CRUD global de Empresas y Usuarios empresariales por `ADMIN_SES`, con frontend administrativo independiente

✔ Administración de usuarios de la propia empresa por `ADMIN_EMPRESA`, con aislamiento empresarial, autoprotección y resguardo del último administrador activo

✔ Primera validación real multiempresa con Puma 7 y 50, usuario Admin y operaciones empresariales sobre `compras_dev`

✔ Infraestructura Documental: modelo, migraciones, storage, runtime, bandeja y subida de PDF

✔ OCR OpenAI con Responses API, Structured Outputs y contrato `compras_documento_v1`

✔ Revisión, matching, aprendizaje y precarga externa de `NuevoComprobante`

✔ OCR v2 con interpretación económica funcional, pie fiscal y roles tributarios confirmados en Review

✔ Separación entre detalle operativo y verdad fiscal del pie en `NuevoComprobante` y backend

✔ Control Decimal Total SES / Total Final Documental cerrado con bandas `AUTOMATICA`, `REQUIERE_ACEPTACION` y `BLOQUEADA`, auditoría de aceptación y autoridad backend

✔ Tratamiento fiscal de Impuesto Interno para combustible puro, no combustible y comprobante mixto, sin doble conteo de ICL/IDC

✔ Tolerancia documental V1 derivada de escala y cantidades para patrones económicos seguros

✔ Motor decimal backend a seis decimales y persistencia de `ajuste_precision_neto`

✔ Cierre transaccional Documento → Comprobante, semántica 201/202 y reconciliación documental

✔ Validación real end-to-end hasta PostgreSQL, WinDev, stock y documento `PROCESADO`

✔ E2E final de Trafigura cerrado con Total SES `90205407.16`, Total Final Documental `90205407.17` y diferencia `0.01` preservada sin deformar líneas

✔ Wizard V2 de Review OCR cerrado E2E hasta `NuevoComprobante` con Lincoln, Nanni, Trafigura/Puma, Maxiconsumo, Bastari y Baidist: Verificación Documental como verdad documental, Cantidad/Presentación/Precio independientes, constructor general de Precio de costo (`EXPRESION` v1 con paréntesis, Calcular ≠ Confirmar), resolución económica V2 de líneas `CONCEPTO`, tributos documentales por línea, identidad estructural canónica del pie, mensajes concretos de gating y precarga correcta sin reglas específicas por proveedor

✔ Salida nativa `Review V2 → DTO actual de NuevoComprobante`, sin compatibilidad V1 en el circuito V2 y sin cambios en la lógica de negocio de `NuevoComprobante`; contrato automatizado y E2E real de Trafigura `01111-00203266` cerrado hasta registración por `$ 88.248.777,70`, preservando dos renglones del mismo artículo y la elección de una única línea para actualizar precio

✔ Confirmación V2 corregida para evaluar la economía con las semánticas confirmadas por el operador sobre una vista derivada, sin mutar la evidencia OCR; regresión cubierta y payload real de Baidist `0013-00044198` preparado correctamente

✔ E2E manual de Baidist `0013-00044198` repetido desde F5 y cerrado en `Paso 6 → Resumen → NuevoComprobante → registración` por `$ 280.667,88`, sin actualizar stock y con diferencia asistiva de `$ 0,070`

✔ Experimento aislado de IA iterativa sobre Baidist: dos inferencias, fórmula correcta desde el primer intento, verificación y conciliación SES, 16.923 tokens, cero escrituras y artefactos reproducibles separados de producción; la autocorrección de una primera hipótesis incorrecta no quedó demostrada

✔ Review V3 — Paso 1: clasificador determinístico de la verificación económica (aceptada, corregible, requiere datos u operador, no evaluable), probado y sin integración productiva

✔ Review V3 — Paso 2: retroalimentación estructurada SES → IA (`REVIEW_V3_FEEDBACK_1`) para propuestas económicas corregibles, por lista blanca, probada y sin integración productiva

✔ Review V3 — Paso 3: ciclo acotado de autocorrección de `ECONOMIA` (máximo dos inferencias, selección determinística, una sola guarda y presupuesto total) integrado en `interpretar-etapa` sin cambiar el contrato HTTP, detrás del interruptor temporal `SES_REVIEW_V3_ECONOMIA_HABILITADO` (apagado por omisión); probado con respuestas simuladas

✔ Review V3 — Paso 4.1: observabilidad de `ECONOMIA` (`observabilidadEconomia` aditivo en la respuesta y log `ia_review_economia`), probada con respuestas simuladas

✔ Backend de persistencia anticipada del matching operativo: reconciliación HFSQL/PostgreSQL, cliente Node–WebDev, secuencia idempotente HFSQL → aprendizaje → factura (desde el 27/11/2026 sin PackCompra como requisito), B2/B3 resueltos y B1 cerrado por aceptación funcional; 49/49 pruebas focalizadas y validación real concurrente sin duplicados

✔ Preparación de factura operativa (27/11/2026): pantalla nueva sin PackCompra, HFSQL como fuente de verdad del matching con reconciliación integral, persistencia anticipada, procesamiento con `PROMPT_8.8_SIN_PACK`, protección contra procesamiento duplicado y corrección de la doble adquisición de la reserva bajo StrictMode; validada con una prueba E2E real (Lincoln 0004-00254179, USD 0,0361 estimados, 55,3 s, sin comprobante registrado)

Pendientes de OCR/Review V2, no implementados:

- Review V3 — Paso 4: presentar los metadatos del ciclo al operador y validarlo con la API real;
- validar la autocorrección económica con un caso controlado donde la primera hipótesis sea incorrecta pero estructuralmente válida; conservar la conciliación detallada como retroalimentación y no repetir una inferencia ya verificada y conciliada únicamente por ambigüedades narrativas de la IA;
- revisar, sin alterar retrospectivamente Baidist, la discrepancia observada entre las columnas 4 y 5 vinculadas con cantidad;
- automatizar la primera consulta de IA contextual por etapa cuando la empresa tiene IA habilitada, existe residuo interpretable y no hay un perfil compatible aprendido: la entrada inicial a Columnas, Cantidad, Economía y, donde corresponda, Pie debe disparar una única inferencia sin exigir el botón del operador; con aprendizaje compatible no debe haber llamada automática, y el botón queda reservado para reinterpretar, completar residuo o forzar una nueva consulta. Mantener las guardas de concurrencia, ausencia de reintentos, verificación determinística de SES y aplicación/confirmación por el operador;
- persistencia de borrador del Wizard;
- protección de la navegación interna (menú lateral, botón Atrás);
- cambio manual real del tipo documental (Factura/NC/ND/Remito, letras A/B/C);
- casos ambiguos de sincronización documental del pie y matching más flexible de etiquetas.
- evolución desde el perfil local compatible ya implementado hacia aprendizaje global compartido entre empresas, con prioridad empresarial y defensas contra contaminación;
- evaluar una mini guía contextual del Wizard después de reunir más validaciones E2E;
- revisar la etiqueta y el alcance funcional de **Otra interpretación**.

Pendientes del próximo bloque y posteriores:

- retirar gradualmente el código V1 cuando deje de ser necesario para documentos históricos y rollback de desarrollo; no se migran datos V1 de desarrollo;
- al cerrar el refactor UI/UX de Review, realizar una sesión práctica para configurar y utilizar subagentes en Codex: modelos, niveles de razonamiento, delegación, límites, seguimiento y criterios para integrar resultados;
- listado real de comprobantes;
- autoselección del contenido al enfocar inputs numéricos, especialmente cuando contienen `0`;
- separar en una evolución futura la capacidad `puedePrecargarNuevoComprobante` de la validación final `listoParaRegistrarComprobante`; hoy `listoParaRegistrar` conserva su nombre histórico aunque gobierna la salida de Review;
- falso warning de ITC/IDC cero en líneas `CONCEPTO`;
- percepciones dinámicas;
- mensaje `Procesando documento...`;
- acceso Captura móvil / QR.

Después del refactor UI/UX de Review queda agendado el **diseño de aprendizaje documental global compartido entre empresas**. Su alcance será compartir semántica documental reutilizable —especialmente columnas y pie fiscal— sin globalizar el matching de artículos, que continúa siendo empresarial. El diseño deberá considerar proveedor junto con familia, firma o variante de formato, versionado, prioridad de reglas empresariales sobre globales y defensas contra contaminación por aprendizaje erróneo o cambios de formato; no debe basarse únicamente en CUIT. La arquitectura no está diseñada ni implementada todavía.

Deudas no bloqueantes: job `cargaArticulos.js` inactivo y monobase, router/controlador de test no montados, endpoint diagnóstico protegido `/api/auth/contexto-empresa/prisma` y health general deliberadamente conectado mediante Prisma fijo.

Pendientes de sincronización de artículos: ejecutar una prueba incremental real y revisar/recuperar la política histórica de disparo automático, periodicidad y mantenimiento de cachés para todas las empresas activas. El endpoint actual opera una sola empresa por sesión y no define todavía esa política global.

La autenticación, las sesiones, la resolución multiempresa, el CRUD global de Empresas/Usuarios y la administración empresarial de usuarios están finalizados. Pendientes de plataforma: permisos granulares, recuperación/reset de contraseñas, auditoría administrativa completa, soporte multiempresa para un mismo login, provisioning empresarial, runner de migraciones para múltiples empresas y endurecimiento atómico futuro de la regla del último administrador.

La integración de comprobantes quedó completamente implementada y validada. `operacionID`, rollback transaccional, reconciliación y bloqueo operativo no forman parte del trabajo pendiente.

La infraestructura documental de Compras dejó de ser etapa futura. El roadmap vuelve a concentrarse en lo que falta: Cuenta Corriente/Orden de Pago, Órdenes de Compra y Recepciones, Libro IVA Compras, reserva concurrente de documentos y deudas evolutivas de plataforma e integración.

*(Actualización, 22/12/2026: el orden y el alcance vigentes están en «Alcance mínimo de la primera versión comercial»; Órdenes de Compra y Recepciones pasan a evoluciones posteriores.)*

---

# Etapa 1

Consolidación del Frontend

Objetivo

Reducir deuda técnica surgida durante la implementación inicial.

Incluye

- ✔ Limpieza condicional y constantes derivadas
- ✔ Configuración centralizada por categorías
- ✔ Validaciones específicas extraídas
- ✔ Especialización `SESItemsFactura` / `SESItemsRemito`
- ✔ Consolidación del frontend de Remitos
- ✔ Total fiscal derivado del pie confirmado
- ✔ Total Final Documental obligatorio y control definitivo de diferencia en tres bandas
- ✔ Infraestructura global `SESToast`
- ✔ `SESConfirmDialog`
- ✔ Cancelación inteligente

Estado

✔ Consolidación estructural finalizada

Mejoras incrementales pendientes

- Mensaje visual específico de error en búsquedas de artículos.
- Presentación de alícuota IVA 10,50 %.
- Incorporar filas fiscales específicas para netos no gravados y exentos cuando el tipo documental las requiera.
- Definir una resolución explícita para comprobantes mixtos en Simplificado, donde no existen artículos para clasificarlos.
- Idempotencia local general del alta documental ante reenvíos posteriores a una respuesta perdida.
- Movimientos de cuenta corriente de notas internas.
- Sustitución del `window.confirm` del cambio de modo detallado/simplificado.
- Confirmación definitiva del mapeo del id de artículo en Remitos.
- Asociación de Remitos con Facturas y Órdenes de Compra.
- Reversa o anulación de stock y reconciliación de Remitos bajo el mecanismo definitivo de comprobantes.
- Documentación final DOCX derivada del Markdown vigente.

Validación

- Build e inspección técnica completados.
- Prueba interactiva completa de `SESConfirmDialog` pendiente a cargo del operador.

---

# Etapa 2

Órdenes de Compra

Objetivo

Implementar el flujo documental de generación y administración de órdenes de compra.

Estado

⚪ Postergada

---

# Etapa 3

Recepciones

*Evolución posterior al alcance mínimo (decisión del 22/12/2026), junto con Órdenes de Compra.*

Objetivo

Registrar recepciones parciales y su asociación con órdenes de compra y remitos.

Estado

⚪ No iniciado

---

# Etapa 4

Cuenta Corriente

*Alcance mínimo de la primera versión comercial: paso 3 (22/12/2026).*

Estado

⚪ No iniciado

El alta de comprobantes ya persiste movimientos y la tabla conserva `saldo_acumulado`. El módulo deberá definir consultas, aplicaciones y pagos y reconstruir el saldo general desde débitos/créditos, sin tratar ese acumulado legacy como fuente de verdad.

---

# Etapa 5

Orden de Pago

*Alcance mínimo de la primera versión comercial: paso 4, con la Tesorería necesaria para pagar (22/12/2026).*

Estado

⚪ Pendiente en el roadmap general

Decisiones funcionales previas

- SES debe admitir una o varias Tesorerías por empresa; la estructura y las autorizaciones determinan si la operación es centralizada, distribuida o mixta, sin un flag global obligatorio.
- Tesorería, Sucursal, Usuario, puesto operativo y Caja son conceptos diferentes. Una Tesorería puede asociarse opcionalmente a una Sucursal, sin relación 1:1 obligatoria.
- Un usuario podrá estar autorizado a cero, una o varias Tesorerías. Con una podrá resolverse automáticamente; con varias deberá seleccionarse la efectiva.
- Con cero autorizaciones podrá operar Compras según sus permisos, pero no ejecutar operaciones de Tesorería. Por defecto, una autorización habilitará obligaciones de proveedores de la empresa; restricciones por sucursal, proveedor, monto o tipo serán políticas futuras.
- La futura Orden de Pago persistirá `tesoreria_id` y no la inferirá exclusivamente desde puesto, sucursal o usuario.
- Podrá operar posteriormente con caja diaria, caja chica, bancos, cheques y otros fondos, pero ese modelo aún no está diseñado. *(25/12/2026: cuentas, saldos y cheques pasan a integrar la [Tesorería operativa](#ses-tesorería-decisiones-funcionales-25122026); su diseño detallado sigue pendiente.)*
- La numeración de Orden de Pago podría reutilizar el paradigma de FORM Administrativo; la decisión se confirmará al diseñar el módulo.

### Orden de Pago y Tesorería — antecedentes de diseño (24/12/2026)

**Decisión consensuada.**

- Se diseña Orden de Pago y la Tesorería **antes** de completar la consulta de Cuenta Corriente. **REEMPLAZADO (25/12/2026)** sólo el alcance «Tesorería mínima necesaria para pagar»: rige la [Tesorería operativa](#ses-tesorería-decisiones-funcionales-25122026).
- Se conservan las decisiones sobre múltiples Tesorerías por empresa, listadas arriba.
- **Próximo objetivo: consensuar el diseño funcional de Orden de Pago y Tesorería.** No autoriza a implementar.

**Situación actual, según lo informado por el propietario.** Gestión Ventas registra cobranzas y medios de cobro, pero no administra el destino de los fondos ni sus movimientos financieros.

**Propuesta pendiente (a evaluar).** **SES Tesorería** como futuro módulo transversal, compartido por Compras y Ventas. La Tesorería integral y su integración con Gestión Ventas permanecen **pendientes de diseño y autorización**.

**Conceptos a diferenciar en el diseño.** Las descripciones son orientativas y se precisarán al diseñar.

| Concepto | Qué expresa |
| --- | --- |
| Medio de pago | Con qué se paga (por ejemplo, efectivo, transferencia o cheque). |
| Cuenta financiera | Dónde están los fondos (por ejemplo, una caja o una cuenta bancaria). |
| Movimiento de fondos | Entrada, salida o traspaso de dinero o valores en una cuenta financiera. |
| Movimiento de Cuenta Corriente | Variación de la deuda o el saldo con un tercero. |

### Orden de Pago: modalidades e instrumentos (24/12/2026)

**ACORDADO** (conversación de diseño del propietario con ChatGPT). No autoriza a implementar.

- La Orden de Pago admitirá dos modalidades parametrizables por empresa: **pago directo** (predeterminada) y **pago diferido**.
- En la modalidad diferida, **Administración** determina proveedor, comprobantes e importes, y **Tesorería** determina los medios de pago y el origen de los fondos.
- Una Orden de Pago **pendiente no afecta** Cuenta Corriente ni Tesorería.
- El diseño se orienta a pequeñas empresas: evitar circuitos jerárquicos de autorización innecesarios.
- Se contemplan efectivo, transferencias, cheques propios, cheques de terceros, ECHEQ, billeteras y tarjetas. **Pendiente:** precisar cuáles integran el alcance inicial.

**VERIFICADO (26/12/2026; era PENDIENTE DE VERIFICACIÓN).** Gestión Ventas registra los cheques de terceros recibidos en su cartera; no se encontró registro de egresos ni de estados. Detalle y límites en el [relevamiento](../01-Backend/05-Integracion-Node-WinDev.md#20-relevamiento-de-gestión-ventas-para-ses-tesorería-26122026).

**PROPUESTA PENDIENTE DE CONSENSO (26/12/2026).** Inicializar Tesorería con **saldos iniciales** por cuenta financiera y un **inventario inicial de cheques** verificado.

**PROPUESTA PENDIENTE.** La ubicación definitiva de la cartera de cheques y su posible migración a PostgreSQL quedan por evaluar. **Criterio ACORDADO:** evitar carteras paralelas con autoridad sobre los mismos valores. La posible vía de integración por ODBC está en el [documento 05, sección 19](../01-Backend/05-Integracion-Node-WinDev.md#19-integración-con-hfsql-mediante-odbc-propuesta-a-evaluar-24122026).

### SES Tesorería: decisiones funcionales (25/12/2026)

**ACORDADO** (conversación de diseño del propietario con ChatGPT). Enfoque en pequeñas empresas. No autoriza a implementar.

**Orden de Pago**

- Ambas modalidades se **diseñan desde el comienzo**; se **implementa primero el pago directo** y después el diferido.
- En el pago diferido, un operador autorizado de Administración puede confeccionar la orden pendiente **sin autorización de Tesorería**. La Tesorería efectiva se determina **al ejecutar el pago**.

**Tesorería operativa**

- Tesorería operativa real: cuentas financieras, saldos iniciales, ingresos, egresos, transferencias internas, pagos, consultas de movimientos y administración de cheques.
- Cada cuenta financiera tiene **una única Tesorería responsable**. No es obligatorio que cada Tesorería posea una cuenta bancaria.
- La sucursal del operador **no determina** obligatoriamente la Tesorería utilizada para pagar.
- Permitir identificar responsables de Tesorería y operadores autorizados.
- Priorizar trazabilidad y controles sencillos; **sin un módulo complejo de auditoría**.
- Las cajas de Tesorería tienen **saldos continuos**, sin apertura ni cierre diario obligatorio. Los arqueos son controles independientes.
- Contemplar una consulta de **Posición de Tesorería**, individual o consolidada según autorizaciones, que diferencie dinero y valores.

**PENDIENTE DE DISEÑO.** Ninguna de estas cuestiones tiene solución adoptada.

- **Primera versión comercial:** qué parte de la Tesorería operativa la integra y en qué orden se implementa.
- **Ingresos:** cómo se registran, considerando que las cobranzas quedan en Gestión Ventas. *(26/12/2026: hay [criterios de recepción](#ses-tesorería-recepción-de-fondos-desde-ventas-26122026); el diseño sigue pendiente.)*
- **Cheques:** circuito y alcance de su administración (la ubicación de la cartera se trata arriba).
- **Arqueos**, conciliación y caja chica.
- **Retenciones** (Ganancias, IIBB, IVA u otras): si alguna empresa es agente de retención y cómo afecta a la Orden de Pago.
- **Compra de contado:** cómo se registran la factura y su pago.
- **Anulación** de una Orden de Pago y sus efectos.
- **Anticipos y notas de crédito:** cómo se tratan en la Orden de Pago.
- **Autorizaciones:** cómo se modelan responsables, operadores y el permiso de Administración.
- **Uso por Ventas:** si las cuentas y los movimientos de fondos deben ser independientes de Compras y de proveedores.
- **Modelo existente:** `compras_pagos`, `compras_pagos_medios` y `compras_cc_aplicaciones` figuran en el esquema; evaluar si sirven de base y qué les falta.
- **Cuenta Corriente:** cómo se determina el saldo al incorporar pagos (la Etapa 4 ya descarta `saldo_acumulado` como fuente de verdad).

Para Sucursales se prevé una sucursal por defecto y una relación muchos-a-muchos de sucursales autorizadas por usuario. La sucursal activa será un contexto operativo por defecto, no un filtro global obligatorio de Compras. Cada proceso decidirá si la usa; cuenta corriente empresarial, bandejas generales y Tesorería Central no deben quedar ocultas automáticamente.

Pendiente futuro adicional: ABM de FORM Administrativo para visualizar series, gestionar prefijo, consultar contador, ajustar controladamente la numeración y activar/desactivar formularios con integridad, concurrencia y trazabilidad.

### SES Tesorería: recepción de fondos desde Ventas (26/12/2026)

Criterios conversados con el propietario. No autorizan a implementar. La operatoria que los motiva está en el [documento 05, sección 20.5](../01-Backend/05-Integracion-Node-WinDev.md#205-relevamiento-funcional-adicional-informado-por-el-propietario-26122026).

**ACORDADO**

- **Cierre de caja y control definitivo del arqueo son momentos distintos.**
- El **control definitivo** es el punto natural de transferencia de la recaudación **en efectivo** a Tesorería.
- En esa recepción se registran el **dinero realmente recibido** y las **diferencias**.
- **Tarjetas:** se preserva el ingreso agrupado por lotes o totales, **sin exigir el registro individual de cupones**.
- La **recepción de fondos se parametriza por sucursal**, sin parametrización adicional por puesto de ventas. No cambia el criterio del 25/12 sobre la Tesorería que paga.
- **Gestión Ventas debe seguir funcionando sin Internet.**

**PENDIENTE**

- Tratamiento de **faltantes y sobrantes**.
- **Cheques:** verificar el circuito para **no ingresarlos dos veces** a Tesorería.
- Quién realiza el control definitivo y cómo se registra.

**PROPUESTA PENDIENTE DE VALIDACIÓN TÉCNICA:** **sincronización diferida** entre Gestión Ventas y SES Tesorería, para no depender de Internet al operar.

**IDEA FUTURA (26/12/2026): integración de SES Ventas con pasarelas de pago.** Previsión arquitectónica para el diseño de Tesorería; no se diseñan ni implementan APIs de pasarelas en esta etapa.

- Deben poder **coexistir** los cobros registrados manualmente por totales y futuras operaciones electrónicas individualizadas.
- Prever la identificación de **origen**, **referencia externa**, **pasarela**, **cuenta financiera de destino** y **estado de acreditación**.
- **Evitar duplicar** un cobro que ingrese por la integración automática y también por el cierre de caja.

---

# Etapa 6

Infraestructura Documental / Importación Inteligente

Estado

✅ Implementada y validada end-to-end para Documentos de Compras

OCR es una capacidad del flujo de Importación Inteligente; no constituye por sí solo la arquitectura documental.

Arquitectura conceptual:

```text
Repositorio Documental
        ↓
mecanismos de captura
        ├── PC
        ├── QR temporal
        └── portal móvil
                ↓
          identidad/autenticación

Documento
        ↓
Importación Inteligente
        ↓
OCR / IA
        ↓
JSON estructurado
        ↓
matching de artículos
        ↓
revisión del operador
        ↓
precarga de NuevoComprobante
```

Completado:

1. Modelo físico, migraciones Prisma y repositorio de archivos configurable por empresa.
2. Bandeja, subida PDF y ciclo documental `PENDIENTE → PROCESADO`.
3. Extracción backend con OpenAI Responses API y Structured Outputs mediante contratos documentales versionados.
4. Resolución determinística, Review de identidad/cantidades/economía/pie, matching y aprendizaje de equivalencias.
5. Validación temprana de duplicados y reconstrucción de revisión persistida.
6. Precarga genérica de `NuevoComprobante` sin acoplarlo al origen documental.
7. Cierre transaccional Documento → Comprobante, con respuesta `201/202` según el resultado WinDev.
8. Validación real end-to-end con comprobantes de Trafigura y WINEROD; WINEROD comprobó la separación entre detalle operativo y pie fiscal.

Pendientes evolutivos de esta infraestructura:

1. Extensión de la reserva de documentos por operador (implementada el 26/11/2026 y usada hoy por la Preparación operativa) al resto del circuito: exigencia global y migración en las demás bases empresariales.
2. Captura mediante QR temporal y portal móvil; `CAPTURA_MOVIL` está contemplado en el modelo, pero esos canales no están implementados.
3. Idempotencia local general ante pérdida de respuesta fuera de la protección documental ya existente.
4. Revisión de performance del matching fuzzy cuando crezcan los catálogos.
5. Auditoría read-only más detallada en HFSQL si una conciliación operativa lo requiere.
6. Ampliación de la IA contextual más allá de Facturas: la interpretación integral de Facturas, su reverificación determinista, contingencia y aprendizaje local ya están implementados; quedan Notas de Crédito/Débito y la eventual reutilización global de perfiles.
7. Endurecer la etapa económica frente a propuestas no conciliadas: si existe una columna explícita de precio unitario que produce la conciliación más simple, priorizarla sobre `TOTAL ÷ Cantidad`; una propuesta cuyo propio cálculo termina en `DIFERENCIA_DOCUMENTAL` no debe presentarse como aplicable sin una justificación superior verificada. Caso E2E de referencia: Bastari `F.0004-00698052`, donde la IA propuso `TOTAL ÷ Cantidad` pese a existir `P.UNITARIO`. La corrección debe cubrir prompt y verificación determinística; no forma parte de la persistencia intermedia del Wizard.

Reglas de matching vigentes:

- El mapeo aprendido `proveedorId + codigoProveedor` es la primera evidencia de resolución cuando existe código del proveedor; no sustituye la relación maestra proveedor-artículo de WinDev/HFSQL.
- Sin `codigoProveedor`, se utiliza `proveedorId + descripcionNormalizada` contra mapeos aprendidos.
- Sin mapeo aprendido, se buscan candidatos de forma aproximada en la caché de artículos.
- El código de barras no es criterio inicial de OCR para facturas de proveedor.
- IA/OCR extrae información estructurada; SES decide la equivalencia de artículos.
- Las confirmaciones del operador alimentan los mapeos aprendidos y se reconstruyen como asociaciones confirmadas.

La reducción futura de `compras_articulos_cache` deberá preservar sólo los campos cuya necesidad de identificación, búsqueda, matching o control incremental esté demostrada. No se replicarán cambios del maestro HFSQL por defecto. Cuando un dominio migre definitivamente a PostgreSQL, el cambio de fuente de verdad deberá ser una etapa explícita, sin mantener maestros paralelos indefinidamente.

Matching operativo de Preparación — **vigente (27/11/2026):** la interfaz de Preparación y su gate previo a Terra están implementados y probados. HFSQL conserva la autoridad sobre artículos y relaciones; `compras_articulos_cache` y ambos mapeos PostgreSQL se mantienen como aceleradores. `PackCompra` no es requisito del circuito operativo (una relación nueva se crea con 1 y una existente conserva el suyo). Un renglón se resuelve sólo con una relación válida en HFSQL. La confirmación persiste idempotentemente HFSQL → aprendizaje PostgreSQL → matching por factura, conserva éxitos parciales y permite completar lo faltante. *Histórico (al 27/11/2026):* la siguiente etapa prevista era el ingreso de códigos de barras faltantes en Preparación y, después, Review; ambas están implementadas (29/11 y 01/12/2026).

*Antecedente histórico (26/11/2026, no vigente en lo que difiera del párrafo anterior):* ese día se consolidó el backend, con la interfaz todavía sin construir. El circuito contrasta las fuentes: coincidencia o relación HFSQL única resuelven; un aprendizaje PostgreSQL sin respaldo maestro requiere operador; HFSQL prevalece ante contradicción y una respuesta múltiple no se elige sola; sin código (`null`, vacío, espacios o `"0"`) se usa aprendizaje por descripción. En esa fecha un renglón exigía además `PackCompra` entero positivo (**regla reemplazada el 27/11/2026**) y la etapa siguiente prevista era construir la interfaz y su gate previo a Terra (**cumplida el 27/11/2026**). No se modificó el circuito histórico ni se amplió la sincronización del catálogo.

## Circuito operativo de facturas: consolidación (01/12/2026)

Estado: **IMPLEMENTADO, AUDITADO (Codex, favorable) Y VALIDADO CON DOS E2E REALES / COMMIT `f928cda`**. Fuente detallada: [Estado-Actual](Estado-Actual.md), sección «Consolidación del circuito operativo (01/12/2026)».

✔ Bandeja → Preparación de factura → Revisión de factura → ingreso (NuevoComprobante) → registración, independiente del Laboratorio IA.

✔ OCR liviano Terra Low, matching con HFSQL como verdad y persistencia anticipada, códigos de barras faltantes en Preparación, PackCompra fuera del circuito operativo, interpretación económica `PROMPT_8.8_SIN_PACK`, Review económica e hidratación de NuevoComprobante.

✔ Netos fiscales del comprobante (migración `20261130000000_netos_fiscales_comprobante`), costo único por artículo repetido.

✔ Reservas multioperador (etapa B) con exigencia global activada en el entorno local de desarrollo; aislamiento de ejecuciones operativas y experimentales; Laboratorio IA experimental y no requerido.

✔ Tratamiento de errores de integración WebDev y logs persistentes por empresa (retención de 24 meses).

✔ `compras_dev` con las 18 migraciones (07/12/2026); `compras_e2e` quedó en 15.

✔ E2E reales: Lincoln A 0004-00254179 (`stockMovId` 14344) y Nexo A 0002-00019353 (`stockMovId` 14345). Incidente de WebDev (`actualizarArticulosStock` sobrescrito) recuperado y validado.

## Diseño en curso: parametrización centralizada por empresa y futuro despliegue (02/12/2026)

Estado: **DISEÑO CERRADO / ETAPAS 1 (NÚCLEO) Y 2 (ADMINISTRACIÓN) IMPLEMENTADAS / MÓDULO CERRADO: ETAPAS 1 A 3.2 IMPLEMENTADAS (IVA PREDETERMINADO Y HABILITACIÓN DEL OCR), AUDITORÍA Y REAUDITORÍA DE CODEX SATISFACTORIAS / CONTINUIDAD DEL DESPLIEGUE Y MANTENIMIENTO SEGURO EN EL DOCUMENTO 10 Y EN «INFRAESTRUCTURA TRANSVERSAL DE SES»)**. Fuente única de las decisiones, la implementación y los pendientes: [09 - Parametrización por empresa y futuro despliegue](../01-Backend/09-Parametrizacion-por-Empresa-y-Despliegue.md).

- **Acordado:** servidor centralizado único y bases PostgreSQL por empresa (con la versión única del software de la situación actual; el diseño futuro prevé una única versión oficial ESTABLE con coexistencia temporal de una versión PILOTO, documento 10); parametrización independiente de SES Ventas, de los permisos y de las preferencias de usuario; administrada por el instalador; un parámetro = un concepto funcional con un único valor; tabla única de parámetros por empresa (clave de texto, valor JSONB, fechas de creación y modificación); catálogo de definiciones en el código del backend (tipos booleano, entero, decimal, texto y selección; secciones simples; nivel de acceso administrativo); servicio con inicialización integral sin sobrescribir, consulta individual, listado y actualización validada, con la inicialización separada de la consulta y sin caché; `ADMIN_SES` administra todos los parámetros de la empresa seleccionada, `ADMIN_EMPRESA` sólo los autorizados de la suya, `USUARIO` ninguno; una pantalla dinámica con guardado explícito; el backend es la autoridad y el frontend recibe los valores por el contexto de empresa al ingresar o recargar; sin valores predeterminados silenciosos, sin altas durante la consulta y sin borrar registros obsoletos; inicialización ejecutable de forma independiente.
- **Decisiones finales (02/12/2026):** diseño funcional y técnico **cerrado** (documento 09, sección 2.12). Sin `exponerFrontend`: el frontend operativo recibe las claves y valores vigentes de su empresa sin las definiciones del catálogo; los parámetros no contienen secretos; `nivelAcceso` sólo controla la administración; sin registro histórico de modificaciones; tabla de cuatro campos; concurrencia con la fecha de última modificación; valores inválidos informados sin sobrescribir; empresas inactivas en las actualizaciones se tratan en el despliegue.
- **Etapas de implementación:** **1 núcleo de parametrización — implementada el 02/12/2026** (ver abajo) → **2 administración (roles y pantalla dinámica) — implementada el 02/12/2026** (ver abajo) → **3 integración funcional (un parámetro real por vez, expresamente autorizado): 3.1 alícuota de IVA predeterminada y 3.2 habilitación del OCR — implementadas el 03/12/2026** (ver abajo; el resto requiere aprobación expresa) → 4 consolidación (E2E, auditoría independiente, documentación y versionado). Pruebas unitarias complementadas con pruebas sobre PostgreSQL real.
- **Etapa 1 implementada:** núcleo de parametrización por empresa. Tabla `compras_parametros` (`clave`, `valor` JSONB, `created_at` y `updated_at` en `timestamptz(3)`), migración `20261202000000_parametros_empresa`, catálogo con validación de los cinco tipos, servicio (inicialización integral, verificación, consulta, listado y actualización con control de concurrencia) y script independiente de inicialización/verificación. **Al cierre de esta etapa el catálogo operativo permanecía vacío** (sin parámetros funcionales reales). **La migración NO se había aplicado sobre `compras_dev`, `compras_e2e` ni otras bases existentes** (sólo sobre bases descartables de prueba). Pendiente: integración de `ParametrosError` con `errorHandler` (Etapa 2) e integración de la inicialización al procedimiento de despliegue. Resultados: 16 pruebas unitarias y 15 sobre PostgreSQL real favorables; la suite general del backend mantiene **cinco fallos preexistentes** (reproducidos en una copia limpia del commit `1e2b250`), no corregidos por estar fuera de alcance.
- **Etapa 2 implementada:** administración de parámetros por empresa. `ADMIN_SES` administra todos los parámetros de la empresa seleccionada, `ADMIN_EMPRESA` sólo los de nivel `EMPRESA` de la suya y `USUARIO` ninguno (autorización verificada en el backend); sólo `GET` y `PUT` (sin alta ni baja); pantalla dinámica única por secciones con los cinco tipos, guardado explícito y control de concurrencia por `updated_at`; `ParametrosError` integrado con `errorHandler`. **Al cierre de esta etapa el catálogo operativo seguía vacío**, sin consumo operativo desde React, y **la migración seguía sin aplicarse sobre `compras_dev`, `compras_e2e` ni otras bases existentes**. Resultados: 52 de 52 pruebas de parametrización favorables con PostgreSQL real habilitado; suite backend con los mismos cinco fallos preexistentes; suite frontend con **un** fallo (`Nanni (ejecución guardada)…` en `labo2PieEstructurado.test.mjs`), **presumiblemente ajeno a la etapa y no confirmado sobre el commit anterior**; verificación visual con el simulador. Detalle en [09](../01-Backend/09-Parametrizacion-por-Empresa-y-Despliegue.md), sección 10.
- **Etapa 3.1 implementada (03/12/2026):** alícuota de IVA predeterminada. Parámetro de selección `comprobantes.iva_alicuota_predeterminada` (nivel `EMPRESA`, sección «Ingreso de comprobantes», valor inicial `"21"`, porcentaje en texto canónico) con opciones tomadas del catálogo de IVA de cada empresa (`origenOpciones: IVA_ALICUOTAS`; sin duplicar el catálogo fiscal); los valores llegan por `GET /api/auth/contexto-empresa` y `NuevoComprobante` los usa en la fila inicial del modo simplificado, en «Agregar alícuota» y en el concepto manual. **Opción C aprobada:** sin parámetro disponible o sin coincidencia en el catálogo, la alícuota queda sin seleccionar y se avisa al operador (ni 21 % de contingencia ni primera alícuota); se impide registrar conceptos o filas que requieren IVA y no lo tienen. Intactos los cálculos fiscales, el IVA de artículos, exentos, no gravados y el OCR. **Migración e inicialización ejecutadas sobre `compras_dev` previo respaldo; `compras_e2e` y las demás bases permanecen sin modificar.** Pruebas funcionales del propietario satisfactorias en Puma 7 y 50 (sin registrar comprobantes); parametrización 70/70 con PostgreSQL real; backend con los cinco fallos preexistentes; frontend con 1 fallo (`Nanni (ejecución guardada)…`), presumiblemente ajeno y no confirmado sobre el commit anterior; verificación en el simulador. Hallazgo fuera de alcance: un artículo cuya ficha no informa IVA puede quedar con el tipo vacío (anterior a la etapa). Una empresa sin migración e inicialización pasa a pedir elegir el IVA. Detalle en [09](../01-Backend/09-Parametrizacion-por-Empresa-y-Despliegue.md), sección 11.
- **Etapa 3.2 implementada (03/12/2026):** habilitación del OCR por empresa. Parámetro booleano `ocr.habilitado` («Habilitar OCR», nivel `SUPERVISOR`, sección «OCR», valor inicial `true`). Deshabilitado, el backend bloquea (403 `OCR_DESHABILITADO`) todo el circuito operativo de OCR —`/api/documentos-compras` incluida la captura móvil, `/api/matching-operativo`, `/api/reservas-documento`, las rutas operativas de los laboratorios y `POST /api/comprobantes/registrar` con `documento_id`— y, si no puede determinar el valor, también (503 `OCR_NO_VERIFICABLE`, fail-closed); el frontend oculta Documentos de Compras e «Importar PDF» y muestra «OCR no habilitado». Ingreso manual y consulta de comprobantes intactos; no se elimina ni modifica ningún documento, estado ni reserva; sin cancelación, gracia ni recuperación de pendientes; banderas de entorno y rutas experimentales sin cambios. **Inicializada sólo sobre `compras_dev`** (IVA `"21"` intacto; `compras_e2e` y las demás bases sin modificar, y bloquean el OCR hasta inicializarse). Siete pruebas funcionales del propietario satisfactorias (OCR rehabilitado, documento de Trafigura intacto). Backend 2658 pasan, 5 fallos preexistentes y 24 omitidas; frontend 1394 pasan y 1 fallo (`Nanni (ejecución guardada)…`, presumiblemente ajeno, no confirmado); verificación en el simulador. Limitaciones: el frontend toma el valor al ingresar o recargar; las rutas experimentales del frontend no tienen aviso propio. **Auditoría de Codex de la parametrización:** favorable en lo general; el hallazgo bloqueante (variantes de URL con barra final o mayúsculas que eludían la barrera OCR en las rutas operativas de los laboratorios) se corrigió con pruebas de regresión; **reauditoría independiente satisfactoria (86/86 pruebas focalizadas, sin regresiones): módulo de parametrización por empresa cerrado** con dos parámetros operativos. Detalle en [09](../01-Backend/09-Parametrizacion-por-Empresa-y-Despliegue.md), sección 12.
- **Pendiente de resolver en el despliegue:** momento de la inicialización (propuesta: al publicar versiones y al dar de alta empresas) y empresas inactivas.
- **No autorizado:** cualquier otro parámetro. La alícuota de IVA predeterminada (Etapa 3.1) y la habilitación del OCR (Etapa 3.2) **fueron aprobadas e implementadas**.
- **Despliegue y mantenimiento seguro:** el diseño conceptual quedó **consensuado y documentado** (04/12/2026) en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md). El estado vigente y el próximo objetivo se registran en «Infraestructura transversal de SES». Las ideas previas de la sección 4 del documento 09 son antecedente; la **clasificación de operaciones por criticidad (conectados, operadores trabajando y procesos críticos) es un antecedente superado**. Directriz del propietario: solución sencilla y proporcional, sin un sistema de despliegue complejo.
- **Orden:** diseño de parametrización cerrado (hecho) → Etapa 1 (hecha) → Etapa 2: administración (hecha; `ParametrosError` ya integrado con `errorHandler`) → Etapas 3.1 IVA predeterminado y 3.2 habilitación del OCR (hechas) → **Etapa 4 (auditoría y reauditoría de Codex satisfactorias, 03/12/2026): módulo cerrado** → **siguiente proyecto:** despliegue y mantenimiento seguro (documento 10, sección 18) → integrar la inicialización al procedimiento acordado.

## Infraestructura transversal de SES

Sección distinta de la evolución funcional del negocio: reúne la infraestructura técnica compartida por todas las empresas (servidor, bases, despliegue, seguridad y operación). **Los pendientes de esta sección son exclusivamente documentales: no constituyen autorización de implementación.** Directriz: **simplicidad y aprovechamiento de herramientas estándar antes de desarrollar soluciones propias.**

### Infraestructura existente (identificada, sin cambios)

- **Servidor único** Node/Express (situación actual: una sola versión del software; el diseño futuro, [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), prevé una única versión oficial ESTABLE con coexistencia temporal de una versión PILOTO para validación y distribución progresiva) y **una base PostgreSQL por empresa** (`obtenerPrismaEmpresa`) más la base global `ses_global` (empresas, usuarios y sesiones); frontend React/Vite; integración con WinDev/HFSQL por empresa (`windevApiUrl`).
- **Migraciones con Prisma** versionadas en `backend/prisma/migrations`; se aplican **manualmente base por base** (`prisma migrate deploy`); no hay runner automático multiempresa.
- **Parametrización por empresa:** tabla `compras_parametros`, catálogo en el código, servicio, **script independiente** de inicialización y verificación (`scripts/inicializarParametros.mjs`, por base y con confirmación explícita) y administración por rol (Etapas 1 a 3.2; ver el [documento 09](../01-Backend/09-Parametrizacion-por-Empresa-y-Despliegue.md)).
- **Configuración por entorno:** banderas `SES_*` y listas de empresas en `.env`.
- **Operación:** logs de integración (`SES_LOG_DIR`; retención manual de 24 meses), respaldos **manuales** con `pg_dump` (el de `compras_dev` se verificó con `pg_restore --list`; no se probó una restauración), `GET /api/status` y `/api/status/windev`, y reservas de trabajo por factura.
- **Alta de empresas:** el alta no crea ni migra su base de datos; no hay provisioning automatizado.

### Pendientes de infraestructura (sin autorización de implementar)

1. **Actualización de versiones y mantenimiento seguro — diseño conceptual consensuado (04/12/2026), revisión técnica del repositorio realizada y secuencia aprobada (09/12/2026). Etapa 1A terminada y 1B ejecutada en Ubuntu con validación funcional satisfactoria y HTTPS parcial. Etapa 2 finalizada dentro del alcance validado en Ubuntu con `b6ce444`. La etapa 3 se desarrolló después con Docker Compose: pasos 1 a 3 validados en VirtualBox, con pendientes; el traslado a Hostinger sigue pendiente (documento 10, secciones 18.9 a 18.11).** Documento rector: [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md). Resumen: servidor centralizado (VPS y Ubuntu Server LTS como propuesta, sin proveedor ni dimensionamiento elegidos) con PostgreSQL por empresa más `ses_global` y API WebDev en el servidor de cada comercio, conectadas por Cloudflare Tunnel (decisión ratificada por el propietario); **una única versión oficial ESTABLE y, como máximo, dos instancias intercambiables (ESTABLE y PILOTO)**, donde la segunda versión es temporal y sirve a la validación y a la distribución progresiva, con una empresa piloto elegida por el propietario y sin versiones permanentes por cliente; **acceso único** con asignación de instancia por empresa desde `ses_global`; **Administración Central** independiente de las instancias (a desarrollar después); publicación mediante etiqueta Git y **publicación manualmente autorizada** (un push no cambia producción); **mantenimiento individual por empresa** con aviso, **bloqueo de nuevas operaciones y espera de la finalización efectiva de todas las previamente admitidas** (acordado) y **sin clasificar operaciones por criticidad**; la comunicación por consulta periódica (sin Heartbeat ni WebSocket) y el registro de peticiones en curso son **PROPUESTAS TÉCNICAS** pendientes de aprobación (documento 10, sección 19); Prisma y la inicialización de parámetros existentes, con respaldo previo; recuperación **hacia adelante** (sin restauración automática de bases con operaciones nuevas); verificación de compatibilidad SES–WebDev. Descartados: motor propio de migraciones, rollback automático, WebSockets, tercera instancia, Kubernetes y otros (documento 10, sección 13). **Antecedente de la verificación técnica (04/12/2026):** se detectó que parte del circuito operativo dependía de archivos JSON de los laboratorios. Esa dependencia se resolvió con la consolidación de la persistencia en PostgreSQL empresarial. El diseño técnico aprobado (dos tablas, selección vigente sin cambios, separación de los laboratorios y bloqueo experimental en producción; secuencia de 8 etapas) está en el [documento 11](../01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md) y la consolidación se cerró antes de implementar el despliegue; **Etapa 1 implementada, auditada y aprobada (05/12/2026):** modelos Prisma, migración aditiva y dos repositorios PostgreSQL independientes, aún desconectados del circuito operativo y con la migración no aplicada a bases existentes; 26/26 pruebas; **Etapa 2 implementada, auditada y aprobada (05/12/2026):** matching operativo por documento exclusivamente en PostgreSQL con el `tx` de la reserva, sin doble escritura ni fallback a archivos y con verificación posterior al commit; 114/114 pruebas; migración aún no aplicada a bases existentes; repositorio de ejecuciones todavía desconectado; limitación aceptada hasta la Etapa 5: la ruta GET compartida de presentaciones lee PostgreSQL mientras las escrituras experimentales siguen en archivos. **Etapa 3 implementada, auditada y aprobada (05/12/2026):** ejecuciones económicas operativas de Terra exclusivamente en PostgreSQL (historial completo, ciclo INICIADA → COMPLETADA/FALLIDA sin transacciones abiertas durante la consulta a Terra, reserva revalidada, detección del rollback silencioso de Prisma 5.22 y protección de las COMPLETADAS ante fallos de la relectura posterior; sin doble escritura ni fallback a archivos); 50/50 pruebas; migración aún no aplicada a bases existentes; la confirmación de Review y evaluar siguen en archivos hasta la Etapa 4 y los listados y lecturas experimentales hasta la Etapa 5; circuito completo aún no probable E2E sobre las bases existentes. **Etapa 4 implementada, auditada y aprobada (06/12/2026):** confirmación de Review operativa persistida dentro del JSONB de la ejecución (sigue COMPLETADA) con selección de la vigente y escritura bajo la misma reserva y transacción; ruta operativa independiente de confirmación (la ruta compartida del Laboratorio 2 queda exclusivamente experimental) y adaptación mínima del frontend; verificación completa ante rollback silencioso; 42/42 backend, 9/9 PostgreSQL real y 12/12 frontend focalizadas. **Deuda:** 22 fallos de frontend de categoría B (`revisionFacturaOperativa` 2, `erroresDominioHttp` 1, `aislamientoEjecucionesOperativas` 4, `laboratorioDeshabilitadoHttp` 15) y el simulador manual `servidor.mjs` sin la nueva ruta, a adecuar al finalizar la Etapa 5 (a la Etapa 6 sólo lo específico de DEV/PROD). Migración aún no aplicada a bases existentes; el propietario evaluará una prueba funcional intermedia sobre una base de desarrollo antes de la Etapa 5 (autorización separada). **Prueba funcional intermedia aprobada (06/12/2026)** con servicios reales sobre `compras_dev` (migración aplicada sólo allí, con respaldo): Lincoln Refrescos, Factura A 0004-00254179, matching de 11/11 renglones y una única ejecución COMPLETADA en PostgreSQL, confirmación de Review persistida en su JSONB y NuevoComprobante hidratado (total $175.568,63, diferencia $0,00); verificación independiente de Codex favorable, sin escrituras nuevas en archivos operativos y con el documento aún PENDIENTE; no probados registración definitiva, WinDev, reanudación ni Etapa 8. **Recordatorio para la Etapa 6:** verificar que «Laboratorio IA» y «Review V2 experimental» estén disponibles sólo en DEV (frontend y rutas backend); no implementado. (Cumplido después en la Etapa 6.) Deuda de las 22 pruebas de frontend y del simulador manual conservada. El estado posterior de las Etapas 5 y 6 se registra a continuación. Los pendientes 2 a 8 siguientes se mantienen como tareas separadas.
**Actualización aprobada del 06/12/2026 — reemplaza el alcance anterior de la Etapa 5.** Las Etapas 1 a 4 y la prueba funcional intermedia permanecen aprobadas. Laboratorio IA queda deprecado y conservado; Laboratorio 2 y los JSON experimentales se mantienen para investigación, con resultados descartables, sin migración a PostgreSQL ni tablas nuevas. La nueva **Etapa 5 — Eliminación de dependencias operativas de los laboratorios** se limita a quitar dependencias operativas de archivos experimentales, impedir escrituras o aprendizaje productivos desde acciones experimentales, verificar los siete archivos parciales sin commit dejados por Claude y adecuar las 22 pruebas frontend y el simulador. Se retiran snapshots nuevos, modernización de laboratorios, recuperación/comparación adicional y refactorizaciones por nombres históricos. Etapas 6–8 continúan: ambos laboratorios y los botones «Laboratorio IA» y «Review V2 experimental» deberán quedar exclusivamente en DEV, con protección efectiva del backend (frontend y backend). (La Etapa 6 se implementó después.) Detalle rector en el documento 11, secciones 23 y 24.

**Cierre funcional de la Etapa 5 (06/12/2026): ✅ implementada y auditada satisfactoriamente en sus aspectos funcionales** (sin hallazgos críticos, altos ni medios; sin regresiones nuevas). Separación definitiva de las fuentes operativa (PostgreSQL) y experimental (archivos JSON); Laboratorio IA deprecado; Laboratorio 2 conservado; **alternativa C**: el Review experimental termina en la confirmación experimental, sin confirmación productiva, aprendizaje empresarial ni navegación a Ingreso, y la URL directa `/labo-2/ingreso` redirige al Review; la lectura experimental del matching operativo es sólo de lectura; servicios compartidos y contratos operativos preservados; 22 fallos de frontend recuperados y simulador manual adaptado. Fallos preexistentes registrados, ajenos al alcance: 5 de backend y «Nanni» de frontend (reproducido sobre HEAD `d0b8e34`). **Definitivamente aprobada y versionada en `e32367c`.**

**Etapa 6 — Protección DEV/PROD (07/12/2026): ✅ implementada, auditada, aprobada y versionada en `4bc5a2e`**. Resultado: en producción, Laboratorio IA, Laboratorio 2 y Review V2 quedan bloqueados (botones, pantallas, URLs directas y endpoints: 404 en 20 rutas de laboratorios y 11 exclusivas de Review V2), preservando las rutas compartidas del circuito operativo y las barreras de autenticación, empresa, OCR y reservas; sin cambios en persistencia, Prisma, migraciones, contratos económicos ni parametrización, y sin nuevas regresiones operativas. Auditoría independiente de Codex: backend focalizado 34/34, frontend focalizado 64/64, build de producción con las banderas experimentales activadas aprobado y reproducción aislada en producción 4/6 (dos fallos por expectativas experimentales incompatibles con producción, no bloqueantes); dictamen **APTO PARA CIERRE DOCUMENTAL**. Requisitos de despliegue: ESTABLE y PILOTO (productivo, no es DEV) deben ejecutar el backend con `NODE_ENV=production` y compilar el frontend en modo producción (`import.meta.env.DEV === false`); el despliegue deberá garantizarlo ([documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 3), sin mecanismos diseñados ni implementados todavía. Review V2 ya no es una alternativa manual en producción. Deudas fuera de alcance: seis fallos preexistentes y la falta de hermeticidad de `laboratorio2HidratacionGuardada.test.mjs`. Detalle: [documento 11](../01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), sección 25.

**Etapa 7 — Reanudación de documentos históricos (07/12/2026): implementada, auditada y versionada en `6cd7885`** (auditoría independiente de Codex: backend 34/34, frontend 16/16 y PostgreSQL real 4/4; limitaciones no bloqueantes). Regla: el destino del botón habitual de la bandeja lo decide la ejecución operativa vigente en PostgreSQL: sin ejecución, Preparación (cualesquiera sean los indicadores de `datos_json`); con ejecución, Revisión; con la confirmación ligada a esa ejecución y el documento confirmado, ingreso; sin lectura de archivos ni de circuitos históricos. Limitaciones y pruebas: [documento 11](../01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), sección 26. Una nueva confirmación económica anula la confirmación documental anterior y el registro la exige (sección 26.5, alternativa B).

**Etapa 8 — Validación integral (07/12/2026):** **cerrada definitivamente** (07/12/2026): auditoría independiente de Codex favorable (**APTO PARA COMMIT**) y aprobación del propietario; con ella queda cerrada la consolidación. Prueba integral 11/11 con servicios simulados, recorrido por la interfaz hasta la registración y reanudación real aprobada por el propietario; hallazgos y limitaciones en el [documento 11](../01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), sección 27.

**Identidad y vinculación de usuarios (07-08/12/2026): ✅ proyecto cerrado; I1 a I7 cerradas.** Vínculo SES ↔ WinDev GroupWare guardado en ambos sistemas, identificación del operador comercial y acceso desde Gestión Ventas. El UUID del operador en comprobantes y remitos está implementado, probado en bases descartables y con la migración aplicada en `compras_dev`; **etapa I1 cerrada** (auditoría de Codex favorable y aprobación del propietario); **etapa I2 (API WinDev) terminada** con dos limitaciones aceptadas del tratamiento JSON; **I3 e I4 (datos de identidad y administración del vínculo) cerradas**; **I5 (validación al iniciar sesión) cerrada**; **I6 (envío del usuario vinculado a WinDev) cerrada**; **I7 (acceso desde Gestión Ventas) cerrada**, implementada y probada por el propietario en WinDev 25 con la URL de desarrollo. Quedan para el despliegue la URL oficial y la protección de la API WinDev si se expone fuera de la red local. Referencia y pendientes: [documento 12](../01-Backend/12-Identidad-y-Vinculacion-de-Usuarios.md).

**Despliegue — secuencia aprobada de seis etapas (09/12/2026; [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 18):** 1 paquete de producción (1A preparación, 1B validación en Linux) → 2 actualización por empresa → 3 primer servidor Linux real → 4 mantenimiento seguro por empresa → 5 ESTABLE y PILOTO → 6 Administración Central. El primer VPS se usa sólo para validación hasta que exista un mecanismo de actualización seguro. **Etapa 1A: ✅ terminada (09/12/2026), validada sólo en local:** paquete reproducible desde los lockfiles, ambos clientes Prisma, frontend compilado servido por Express en un único origen, arranque productivo sin migraciones ni inicialización de parámetros, configuración externa y versión identificable (`VERSION.json`); la auditoría independiente de Codex dio inicialmente NO APTO por datos y herramientas de desarrollo en el paquete, corregido (de 59 a 18 archivos de `experimentos`; datos de facturas reales y `/ui` fuera de producción). **Etapa 1B (10/12/2026), validación en Ubuntu Server 24.04.5 LTS (VirtualBox, Node 24.24.0, npm 11.21.3, PostgreSQL 17.12, paquete `34bf206`, bases descartables):** satisfactoria en lo funcional (dependencias nativas, migraciones, parámetros, arranque productivo, Supervisor, empresa, vinculación WinDev, proveedores y artículos, ingreso de comprobante sin registrar, JPEG a PDF con almacenamiento externo, recarga de rutas, laboratorios ocultos). **Sin validar:** HTTPS con autenticación completa (un Quick Tunnel de Cloudflare dio 401 `Unauthorized` en `POST /api/auth/identificar`, causa sin confirmar; se descartó esa modalidad), OCR con IA (sin clave de OpenAI) y registración definitiva; tampoco ejecución como servicio ni respaldo. Hallazgos de instalación y pendientes: [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), secciones 18.3 a 18.7. Las etapas 2 a 6 no están autorizadas. *(Actualizado el 15/12/2026: las etapas 2 y 4 están finalizadas y la 3 validada en VirtualBox; la 5 está en diseño arquitectónico, sin autorización de implementación, [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 20; la 6 no está autorizada.)* *(17/12/2026: la etapa 5 quedó cerrada.)*

2. **Migraciones automatizadas multiempresa.** Aplicar y verificar las migraciones en todas las bases de empresa, con informe por base, apoyándose en las herramientas estándar de Prisma. *Tarea separada; su procedimiento conceptual por empresa está en el documento 10, sección 9.*
3. **Respaldos automáticos y recuperación ante fallos.** Respaldos programados y verificados de las bases de empresa y de `ses_global`, con una prueba de restauración documentada.
4. **Seguridad del servidor y comunicaciones HTTPS.** Endurecimiento del servidor y cifrado de las comunicaciones; el estado actual no está documentado y debe relevarse en el diseño.
5. **Monitoreo del servidor y detección de fallos.** Disponibilidad del servicio, de PostgreSQL y de la integración con WinDev, con alertas; evaluar herramientas estándar.
6. **Provisioning de nuevas empresas.** Alta de empresa con creación de su base, migración, inicialización de parámetros y verificación, de forma repetible.
7. **Control del consumo y costos de IA por empresa.** Medición y límites por empresa de las llamadas a la IA (hoy sólo se estiman costos por ejecución).
8. **Auditoría de acciones administrativas según necesidad futura.** Hoy no hay registro de quién modifica una configuración (decisión vigente de no incorporarlo todavía); evaluar si se necesita.
9. **Vulnerabilidades npm — resolver o evaluar antes de la exposición externa de SES.** Registradas en la auditoría de la etapa 1A; sin actualización de dependencias y sin análisis de explotabilidad. Situación de los lockfiles según `npm audit` (09/12/2026), que debe repetirse al evaluarlas:
   - **Productivas del backend (se instalan en el servidor): 8** (2 críticas, 5 altas, 1 moderada): `proxy-addr` y `cross-spawn` (críticas); `multer`, `sharp`, `undici`, `body-parser` y `fast-uri` (altas); `qs` (moderada). `multer`, `sharp` y `undici` son dependencias directas.
   - **Actualización del 11/12/2026:** corregidas siete (`body-parser`, `multer`, `proxy-addr`, `qs`, `fast-uri`, `cross-spawn`, `sharp`) en `backend/package-lock.json`, sin tocar `package.json`; **queda `undici` 7.24.4 por decisión** (no se usan las funciones afectadas; subirlo exige editar `package.json` y validar los timeouts de transporte con OpenAI). Detalle en el [CHANGELOG](CHANGELOG.md). Siguen sin evaluar las del frontend (`react-router`). El paquete productivo no se regeneró.
   - **Productivas del frontend (van compiladas al navegador):** `react-router` (alta) a través de `react-router-dom` (moderada).
   - **Herramientas de compilación, análisis o desarrollo (no se instalan en el destino):** 3 del backend (`nodemon`, `minimatch`, `brace-expansion`) y 12 del frontend, entre ellas `vite`, `postcss` y `cross-spawn` (crítica). `npm audit --omit=dev` informa algunas del frontend como productivas porque `@tailwindcss/vite` está declarado en `dependencies`.
10. **Script automatizado de preparación inicial de Ubuntu/VPS** (derivado de la etapa 1B; hoy el procedimiento validado es manual, en `despliegue/INSTALACION.md`). **Con la decisión de Docker (11/12/2026) se reduce a instalar Docker y copiar `compose.yaml` y la configuración** (pendiente 17). Sigue pendiente, sin autorizar, la preparación **automatizada y reproducible** de un VPS Ubuntu limpio.
11. ~~**Validación HTTPS con Cloudflare Tunnel permanente**~~ — **resuelto el 14/12/2026** en VirtualBox: ingreso con cookie `Secure` y autenticación completa (documento 10, sección 18.11). La causa del 401 del Quick Tunnel no se determinó.
12. **RESUELTO EN DESARROLLO (23/12/2026) — arrastre o duplicación de `IDExternal` al crear usuarios con el GroupWare nativo de WinDev.** Se corrige con un trigger de servidor HFSQL ([documento 12](../01-Backend/12-Identidad-y-Vinculacion-de-Usuarios.md), sección 14.10). Gestión Ventas lo instala al arrancar (documento 12, 14.11; cierre funcional en desarrollo, 23/12/2026); también puede instalarse a mano: [guía](../../despliegue/hfsql/trigger-idexternal/INSTALACION.md). **Pendiente:** validar el instalador de Gestión Ventas en otra PC y los permisos HFSQL necesarios para que instale el trigger automáticamente. Hasta validarlo, cada servidor nuevo, incluido el de producción, requiere comprobar que el trigger quedó instalado.
13. **Filtro por empresa en la administración de usuarios del Supervisor.**
14. **Evaluar una mejor presentación del nombre y apellido del usuario**, aprovechando su identidad WinDev y evitando duplicar datos innecesariamente.
15. **Etapa 2: pendientes de la actualización y restauración** ([documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 18.8). El paquete `b6ce444` se instaló y se validó en Ubuntu con `ses_app` y `compras_prueba`. En Ubuntu quedan sin probar la aplicación de migraciones estructurales pendientes y la restauración global efectiva. **Respaldar los PDF y archivos de `SES_DOCUMENT_STORAGE_ROOT`** (los PDF referenciados por la base se respaldan desde el 13/12/2026, documento 10, sección 18.10). Eliminación manual, con autorización expresa, de las bases «previa» que deja cada restauración (ocupan espacio); rotación y retención de respaldos, comprobación de espacio en disco y copia fuera del servidor. El mantenimiento individual existe desde la etapa 4 (14/12/2026); hasta la etapa 5, cambiar la versión de SES sigue afectando a todas las empresas.
16. **Validación funcional bajo Docker de la subida de documentos** (derivada del pendiente 9). Comprobar desde el navegador, con las dependencias actualizadas (`multer` 2.5.0, `sharp` 0.35.6, `body-parser` 2.4.0), la subida de PDF y de imágenes (carga de documentos y captura móvil de hasta 10 imágenes), incluidos los archivos grandes cercanos a los límites. Hasta ahora sólo se probó con Express y `multer` reales con archivos chicos. **Parcial (12/12/2026):** bajo Docker se comprobó desde el navegador la carga y visualización de un JPEG (convertido a PDF) y de un PDF original; faltan los archivos cercanos a los límites y la captura móvil. **14/12/2026:** a través del túnel se validaron la carga y visualización remota y la captura móvil real simple y multipágina (tres páginas, 2,5 MB); **sigue pendiente un PDF cercano a 25 MiB**.
17. **Despliegue con Docker Compose** ([documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 18.9; decisiones aprobadas el 11/12/2026). **Paso 1 validado en VirtualBox (12/12/2026):** imagen de SES, PostgreSQL 17 y SES ESTABLE (`despliegue/INSTALACION-DOCKER.md`). Quedan sin validar archivos cercanos a los límites de tamaño, captura móvil, OCR real, comprobación directa del bloqueo de las rutas de laboratorio y persistencia del parámetro de OCR desde Supervisor. La imagen que viaje a Hostinger debe reconstruirse en la VM desde un paquete con commit. **Paso 2 implementado y validado en VirtualBox (13/12/2026, pruebas A-G; 27/27 automatizadas)** (documento 10, sección 18.10): respaldo de PDF junto con la base, respaldo a pedido y servicio de mantenimiento. La incompatibilidad estructural se controla en el mantenimiento, no al arrancar SES. **Paso 3 validado en VirtualBox (14/12/2026), con pendientes** (documento 10, sección 18.11 y pendiente 20): `https://pruebas.ses-erp.com` por Cloudflare Tunnel, con Access; cerró el pendiente 11. Siguientes, sin autorizar: **paso 4** SES PILOTO coexistente, sin enrutamiento; después, traslado a Hostinger de la misma imagen con `docker save` y `docker load`. El enrutamiento por empresa entre ESTABLE y PILOTO se difiere a la etapa 5, para cuyo diseño queda registrado el concepto de **SES Central** (módulo superior independiente de ESTABLE y PILOTO: acceso único, autenticación, administración central y direccionamiento por empresa; documento 10, sección 4; en diseño desde el 15/12/2026, sección 20). La instalación tradicional se conserva (el paso 3 ya se validó; retirarla requiere una decisión expresa) y sigue en Hostinger.
18. **Continuidad ante pérdida del servidor — previa a producción** (registrada el 12 y 13/12/2026; sin autorizar implementación): respaldos externos, automatización, rotación y procedimiento de **recuperación completa en otro VPS** para recuperar bases, documentos y configuración en un servidor nuevo. El restaurador actual rechaza respaldos de otra instalación de PostgreSQL y la configuración no forma parte de los respaldos.
19. **SES Central: interfaz gráfica de administración** (registrada el 13/12/2026; SES Central quedó implementada en la etapa 5, documento 10, sección 20; la administración de infraestructura sigue sin diseño ni autorización): infraestructura, versiones, mantenimiento, respaldos y restauraciones sin depender de comandos manuales de Linux (documento 10, sección 5). **Etapa 6 cerrada funcionalmente en VirtualBox el 22/12/2026 (iniciada el 17/12/2026):** el microobjetivo 6A (consulta de versiones e infraestructura) está **validado en VirtualBox y cerrado**, igual que el 6B (buscar e instalar versiones PILOTO) y el 6C (circuito de distribución: elegir la piloto, actualizar, aprobar, distribuir y promover; validado el 17 y 18/12/2026); 6D quedó completa el 21/12/2026 y 6E se validó y cerró el 22/12/2026 (documento 10, sección 21).
    - **6D.1, respaldos (20/12/2026):** **cerrada funcionalmente** tras validar en VirtualBox el respaldo en caliente (documento 10, sección 21.7). El rendimiento con carga comercial real permanece sin evaluar. **Idea futura, sin diseño:** administrar respaldos **programados** desde SES Central reutilizando el mismo mecanismo (junto con rotación, almacenamiento externo y recuperación completa en otro VPS, que quedan para una etapa posterior). 6D.2 (restauración controlada) se cerró después (ver abajo); 6D.3 (actualización independiente de Central) y 6E se cerraron después (ver abajo).
    - **6D.2, restauración controlada (20/12/2026):** **cerrada funcionalmente y versionada** (commit «feat: restauración controlada de empresas desde SES Central (etapa 6D.2)»), validada en VirtualBox con `restauracion1` y `restauracion2` (documento 10, sección 21.8). El mensaje de autenticación administrativa se probó sólo en desarrollo. **Pendiente para la próxima versión comercial:** aviso de mantenimiento de 1 minuto. Restauración de una empresa a su misma base e instancia desde SES Central, con compatibilidad exacta de migraciones, habilitación expresa y `ses_global` manual. 6E se cerró después (ver abajo).
    - **6D.3, actualización independiente de SES Central (21/12/2026):** **cerrada funcionalmente**, validada en VirtualBox y aprobada por Codex (documento 10, sección 21.9; INSTALACION-DOCKER, sección 22). Versiones por componente y canal, ejecutor protocolo 6 y menú corregido. Las pruebas de fallo y de producción no ejecutadas están al final de 21.9. Una sola instancia de Central; la alternativa de dos instancias queda como idea futura (21.9).
    - **6E, validación integral (22/12/2026):** **cerrada funcionalmente**, y con ella la etapa 6 (documento 10, sección 21.10; INSTALACION-DOCKER, sección 23). Incluyó el ajuste del aviso de recarga de Central. Lo no ejercitado queda registrado en 21.10.
20. **Pruebas pendientes del despliegue con Docker** (registradas el 14/12/2026, no aprobadas): PDF cercano a 25 MiB; rechazo de un token de Access inválido por `cloudflared`; CORS responde HTTP 500 ante un origen no autorizado; ejecución del procedimiento seguro de la clave administrativa de PostgreSQL. Las propuestas de arquitectura futura (usuarios administrados por SES, Access para SES Central, túnel hacia las API WebDev) están en el documento 10, sección 18.11, sin consensuar. El cambio entre imágenes de distinto contenido quedó probado el 14/12/2026 (`ba44f98-sin-commit` → `460c6cf`; la vuelta atrás entre ellas no se ejercitó). La interpretación económica a través de Cloudflare quedó medida el 14/12/2026: 49.934 ms, sin error 524.
21. **Hallazgos de la corrección del pool** (registrados el 14/12/2026, sin implementar; documento 11, sección 28.4): aprendizaje concurrente del mismo código nuevo; secciones de OCR y Review fuera del tope de 2; registración sin evaluar bajo concurrencia; 20 fallas preexistentes de la suite general del backend, sin investigar.
22. **UX del panel de mantenimiento: título del botón «Confirmar»** (registrado el 14/12/2026; sin implementar). Debe explicar claramente que se confirma **la disponibilidad de la empresa para mantenimiento** (documento 10, sección 19).
23. **UX de la etapa 6: ayuda memoria contextual de mantenimiento y actualización de versiones** (pendiente aprobado por el propietario el 17/12/2026; sin autorización de implementar). La interfaz de SES Central debe tener botones descriptivos y explicar cada acción, cuándo corresponde ejecutarla y qué consecuencias tiene (documento 10, secciones 19 y 20). **Actualización (22/12/2026):** el recorrido de ayuda contextual se validó en 6E dentro del alcance acordado de la etapa 6; otros ajustes de UX siguen registrados sin autorización.
24. **SES Central en pantallas de teléfono** (registrado el 17/12/2026 al cerrar 6B; sin autorización de implementar). La administración desborda a lo ancho: medido en desarrollo, 639 px en una pantalla de 375 px.
25. **Automatización de «Publicar nueva versión de SES»** (propuesta consensuada con el propietario el 18/12/2026; **idea futura**: sin autorización de diseñar ni implementar). Un script de PowerShell en `scripts/`, ejecutado desde Windows, que verifique el estado del repositorio, solicite el número de versión, identifique el commit y pida confirmación expresa, cree y suba la etiqueta Git, ejecute el workflow existente `publicar-imagen.yml` con GitHub CLI y espere e informe el resultado. Se conserva la separación entre **publicar** una versión e **instalarla** en producción, y el servidor de producción **no recibe permisos de escritura sobre GitHub** (documento 10, sección 20.10).
26. **Capacidad y retención en el servidor de pruebas** (registrado el 22/12/2026 al cerrar 6E; sin autorización de implementar ni de limpiar). La VM quedó con 4,1 GiB libres (86 % de uso), con imágenes, caché de compilación, respaldos y bases anteriores acumulados. Evaluar capacidad y retención antes de publicar o instalar más versiones.

## Pendientes registrados tras la consolidación (sin autorización de implementar)

- Selector compacto cuando existan tres o más candidatos SES para un renglón en Preparación.
- Advertencia de impuestos internos inferidos en cero sin indicios documentales.
- **Parametrización centralizada por empresa.** Existen dos parámetros funcionales por empresa: la alícuota de IVA predeterminada del ingreso de comprobantes (Etapa 3.1; antes fija en 21 %) y la habilitación del OCR (Etapa 3.2). Diseño documentado en [09](../01-Backend/09-Parametrizacion-por-Empresa-y-Despliegue.md) (ver la sección anterior); a él se asocia la habilitación por empresa (y eventualmente por rol) de la consulta a la IA del circuito operativo, hoy sólo la bandera global `SES_CONSULTA_IA_OPERATIVA_HABILITADA`. La habilitación de la IA queda sin implementar.
- Consulta de comprobantes registrados, paso 2 del alcance mínimo. **Listado operativo, consulta individual, documento original y Remitos cerrados en desarrollo el 24/12/2026**. Quedan pendientes la prueba real con documentos originados en imágenes y evaluar la vinculación del documento original durante el ingreso de Remitos.
- Riesgos de integración de remitos (eliminación aunque HFSQL pudiera haber aplicado el stock; sin log persistente) y de notas internas (reintento tras resultado incierto sin control de duplicados).
- Mejora futura de utilidad y precio de venta durante el ingreso, incluida la modificación de la utilidad a partir del precio final de venta deseado.
- Modalidad documental por proveedor (unidades, packs o mixto): evaluar. No repone la selección por factura: el circuito operativo no la pide y Terra interpreta las cantidades de forma autónoma.
- Review: mejorar la presentación de las alternativas de cantidad y sus leyendas (la elección de alternativas ya está implementada).
- Review: mejorar la visualización de la interpretación tributaria de Terra (los tributos del pie y su selección de tributo y rol ya se muestran; la precarga propuesta sigue suspendida).
- Unicidad de códigos de barras: SES informa los duplicados, pero el procedimiento WebDev no la garantiza ante escrituras concurrentes (limitación aceptada; [detalle](../Frontend/Recepcion-Movil-y-Mantenimiento-de-Articulos.md), sección 3.5).
- Identificación tributaria inteligente mediante catálogos SES (PROMPT_8.3): experimento suspendido.
- Verificaciones no completadas: peticiones autenticadas contra el backend operativo y pantallas históricas con la exigencia de reservas activa; concurrencia con navegadores reales; existencias por depósito en los E2E.
- Fallas preexistentes de pruebas automatizadas y base descartable de PostgreSQL atrasada.
- Retención de logs: borrado manual de los archivos de más de 24 meses (no hay eliminación automática).
- Despliegue: configuración de producción (laboratorio deshabilitado, `SES_CONSULTA_IA_OPERATIVA_HABILITADA` y `SES_RESERVA_DOCUMENTO_EXIGIDA` activas, `SES_LOG_DIR`) y migración de cualquier otra base empresarial.

## Códigos de barras faltantes en Preparación (alcance inmediato aprobado, 28/11/2026)

Estado: **IMPLEMENTADO Y VALIDADO EN REAL (29/11/2026); consolidado en el commit `924450e`**.

Ingreso **opcional** de códigos de barras faltantes en la pantalla de Preparación de factura, incluso en artículos ya resueltos. **Se incorpora antes de comenzar Review.** No permite modificar códigos existentes ni reasignar códigos de otros artículos; un duplicado se informa identificando el artículo propietario; la ausencia o un error de persistencia no bloquean el matching ni el procesamiento económico; el código no se envía a Terra. Se implementó con un endpoint WebDev independiente. La prioridad sigue siendo finalizar SES Compras y ponerlo en producción. Detalle: [Recepción móvil y mantenimiento de artículos](../Frontend/Recepcion-Movil-y-Mantenimiento-de-Articulos.md), sección 3.

## Visión futura: Recepción móvil de mercadería y mantenimiento asistido de artículos

Estado: **VISIÓN REGISTRADA (28/11/2026) / SIN DISEÑO APROBADO NI AUTORIZACIÓN DE IMPLEMENTACIÓN**.

El empleado de depósito fotografiaría la factura o el remito, resolvería el matching escaneando los productos físicos e incorporaría códigos de barras faltantes (o los guardaría en el renglón documental si el artículo no existe), para que el administrativo los recupere sin la mercadería. El alta de artículos seguiría inicialmente en WinDev; después podría hacerse desde el celular mediante un endpoint WebDev y, como evolución adicional, asistida por IA con confirmación humana (corresponde a Alta Inteligente de Artículos). Contempla además el control físico en depósito, separado de la revisión económica y la registración. Detalle: [Recepción móvil y mantenimiento de artículos](../Frontend/Recepcion-Movil-y-Mantenimiento-de-Articulos.md), sección 4.

## Funcionalidad futura: Alta Inteligente de Artículos

Estado: **PREVISTA / NO INICIADA**.

Prioridad vigente:

1. Cierre administrativo de Compras: Cuenta Corriente, Orden de Pago y decisiones asociadas de Tesorería.
2. Priorizar posteriormente Alta Inteligente de Artículos frente a las demás deudas evolutivas.

*(Actualización, 22/12/2026: el cierre administrativo se amplió al alcance mínimo de la primera versión comercial, «Alcance mínimo de la primera versión comercial». Alta Inteligente es una evolución posterior a ese alcance.)*

Alta Inteligente reutilizará la infraestructura documental ya implementada, pero no se declara como siguiente etapa obligatoria.

Alcance conceptual futuro:

```text
sesión de 1..N fotografías del producto
→ análisis conjunto
→ propuesta IA con origen OBSERVADO / INFERIDO / NO_ENCONTRADO
→ revisión humana en FORM web
→ DTO confirmado
→ Node
→ gestionCompras_API
→ WinDev/HFSQL
```

No hay tablas, endpoint, payload final, FORM, integración OpenAI ni scanner implementados. La captura móvil podrá compartir capacidades con Documentos de Compras y Consulta/Auditoría en Góndola, pero los tres procesos conservan objetivos y flujos diferentes. Para lectura EAN/UPC, `@zxing/browser` queda únicamente como candidato técnico inicial sujeto a pruebas físicas.

## IA contextual para descuentos comerciales en Review V2

Estado: **IMPLEMENTADA Y PROBADA E2E (09/10/2026) en un alcance acotado**: asociar renglones negativos de descuentos comerciales con artículos dentro del Review V2 existente (sin Review V3). La IA propone, SES verifica de forma determinística y el operador aplica o descarta. No es una interpretación económica integral. Resumen y límites: [Estado actual](Estado-Actual.md#interpretación-económica-contextual-con-ia); operación y variables: [Operación, despliegue y pruebas](../01-Backend/06-Operacion-Despliegue-Pruebas.md).

Pendientes reales:

- Prueba E2E que llegue hasta el registro del comprobante con el contrato nuevo (la prueba llegó a confirmación y reapertura).
- Prueba de concurrencia real (hoy sólo cubierta por tests).
- Guarda de concurrencia distribuida si se despliega más de un proceso Node.
- Cancelación del trabajo backend cuando el cliente se desconecta.
- Validar el circuito con comprobantes de estructuras distintas y definir la política de habilitación por empresa en el largo plazo.
- Ampliar la IA contextual a otras decisiones económicas (ver Pendientes evolutivos).

Antecedentes y evidencia de la investigación: [Investigación de IA contextual en Review V2](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md).

## IA integral de Facturas en Review V2

Estado: **IMPLEMENTADA Y VALIDADA E2E HASTA NUEVOCOMPROBANTE (11/10/2026)**. No sustituye el evaluador construido en Review: la IA interpreta la representación, SES recalcula y verifica, y el operador confirma. Cuando no alcanza, CONTINGENCIA conserva matching y datos estrictamente confirmados y traslada los pendientes a `NuevoComprobante`.

Pendientes evolutivos:

- validar más formatos reales de Factura sin introducir condiciones por proveedor;
- completar una prueba E2E de registro real;
- extender el alcance a Notas de Crédito y Débito mediante decisiones explícitas;
- diseñar la fuente global de perfiles portables manteniendo resolución local de IDs;
- distribuir la guarda de concurrencia y cancelar inferencias al desconectarse el cliente.

Laboratorio IA: el **Paso 1** de la Etapa 1 está cerrado funcionalmente (30/10/2026): sobre la pantalla existente se integraron matching experimental y confirmación `UNIDAD`/`PACK`, con persistencia aislada por factura, vigencia por evidencia, invalidación histórica y recuperación tras F5 sólo de asociaciones con confirmación vigente. La limitación aceptada es que una corrección local sin confirmación vigente no se recupera. La **Etapa 2 histórica** (interpretación integral en una sola consulta con PDF, OCR V2 y matching, verificación SES v2 y reverificación sin OpenAI) sigue implementada y validada con dos facturas reales (24/10/2026); no fue modificada por este paso. Detalle: [Etapa 1](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#18-laboratorio-ia--etapa-1-contexto-documental-y-matching-24102026) y [Etapa 2](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#19-laboratorio-ia--etapa-2-interpretación-integral-y-verificación-documental-v2-24102026).

Rumbo elegido (12/11/2026, Laboratorio 2): continuar con el circuito PDF/JPG → Luna mínimo → matching SES/PackCompra → Terra Low → revisión económica, sin reutilizar las fórmulas del Laboratorio 1. Las pruebas A/B de Lincoln, Baidist y Trafigura fueron satisfactorias para continuar investigando, con observaciones. La siguiente etapa prevista es integrar y probar desde la interfaz ese recorrido; **todavía no está integrado ni terminado**: existe una pantalla experimental de Laboratorio 2, pero el recorrido completo con Luna mínimo no está integrado al flujo operativo y la pantalla actual utiliza evidencia OCR V2. Las comparaciones terminaron `DIFIERE` y no demostraron equivalencia económica independiente ni aptitud productiva. Al 12/11/2026 Review V2/V3 era el flujo operativo (histórico; ver «Circuito operativo de facturas»). Detalle: [Laboratorio 2](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#36-laboratorio-2--circuito-luna-mínimo--matchingpackcompra--terra-low-12112026).

Laboratorio 2 — modo documental y prompts (16/11/2026): implementados la confirmación UNIDADES/PACKS/MIXTO (persistida por factura y atada al PDF), `LABORATORIO_2_PROMPT_5` y `LABORATORIO_2_PROMPT_6`. El E2E con Mayorista López (18 renglones, modo UNIDADES, PROMPT_5) fue satisfactorio según el responsable: cantidades y costos correctos, conciliación fiscal con diferencia cero y llegada a NuevoComprobante sin registrar. **Pendiente:** ampliar la evidencia a más proveedores y formatos; y resolver la convivencia con la línea experimental de Economía V2 (su test asume PROMPT_3 como activo y el número 4 queda reservado para esa línea). Sigue siendo experimental. Al 16/11/2026 Review V2/V3 era el flujo operativo (histórico; ver «Circuito operativo de facturas»).

Laboratorio 2 — validación de PROMPT_6 con Rojo Jorge A. Distribuciones (16/11/2026): la consulta real sobre la Factura A 0002-00086372 (18 renglones, modo UNIDADES, `gpt-6.1-terra` `low`) devolvió `0` en Impuestos Internos en los 18 renglones y, tras corregir un matching señalado por la IA, el circuito llegó a NuevoComprobante con diferencia fiscal $0,00 y sin registrar el comprobante (unos USD 0,026 por consulta). Es evidencia de una sola factura; el resto de los escenarios de impuestos internos no tiene aún consulta real y la conciliación exacta no equivale a una auditoría independiente de cada costo. **Próximo trabajo de investigación — optimización del OCR:** evaluar un modelo más económico que GPT-5.6 Sol, auditar el prompt OCR y los campos que SES consume, reducir tokens y las interpretaciones económicas redundantes con Terra Low, revisar la necesidad de las consultas de OCR e identificación de CUIT, conservar la evidencia que necesitan matching, Review y Laboratorio 2, y comparar precisión y costo antes de cambiar el OCR operativo. Referencia observada el 16/11/2026: 17.707 tokens y unos USD 0,25 en una solicitud a GPT-5.6 Sol, sin atribuirla al OCR de Rojo hasta corroborarla con el registro de ejecución. No está implementado ni decidido.

Laboratorio 2 — OCR liviano Terra Low (16/11/2026): OCR_LIVIANO_2 con `gpt-6.1-terra` low es el motor OCR predeterminado (GPT-5.6 Sol se elige con `SES_OCR_MOTOR=ACTUAL`) y la selección Unidades/Packs/Mixto se reemplazó por la derivación desde el Pack Compra operativo. E2E con Rojo A 0002-00087250 conciliado con diferencia $0,00 sin registrar el comprobante (una sola factura). Pendiente: más comparaciones de precisión y costo del OCR liviano sobre más facturas.

Laboratorio 2 — E2E experimental (15/11/2026): el recorrido captura móvil → OCR V2 → matching SES/PackCompra → Terra Low → Review → precarga de NuevoComprobante se completó y se verificó con una auditoría independiente sobre la factura de Giuseppe de la Toscana S.A. A 0026-00073210. **Sigue siendo experimental: no se registró ningún comprobante, no hubo escrituras productivas; al 15/11/2026 Review V2/V3 era el flujo operativo (histórico).** Es la evidencia de un solo documento, apoyada en la evidencia OCR V2 persistida; la evolución futura de Luna y la integración de «Luna mínimo» siguen pendientes. Quedan por decidir la política ante diferencias de centavos entre el total impreso y sus componentes, la verificación económica independiente y la prueba real de la escritura de PackCompra dentro del camino histórico de registración; el contrato WebDev y la persistencia anticipada ya fueron validados por separado el 26/11/2026. Detalle: [Laboratorio 2 — E2E Giuseppe](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#37-laboratorio-2--e2e-experimental-con-giuseppe-de-la-toscana-sa-a-0026-00073210-15112026).

Laboratorio 2 — COMPACTA_2 y cierre E2E (17–18/11/2026): `LABORATORIO_2_PROMPT_7_VOCABULARIO` con el contrato `LABORATORIO_2_RESPUESTA_COMPACTA_2` (pie fiscal estructurado), `analizarPieFiscal` corregido (subtotal como base e impuestos internos decididos por evidencia), Review con COMPACTA_2 y confirmación atada a la ejecución. E2E informado por el responsable del proyecto con Mayorista López, Lincoln A 0004-00245643 y Rojo A 0002-00087250: las tres llegaron a NuevoComprobante con diferencia cero y sin registrarse. Sigue experimental (una factura por proveedor, sin auditoría por renglón). **Mejora pendiente de Review:** mostrar la procedencia documental (etiqueta, orden de aparición, origen y evidencia) de los importes fiscales que requieren clasificación del operador. Pendiente de decisión, fuera de este cierre: mostrar la asociación guardada con un aviso cuando WinDev no devuelve la ficha del artículo en la sección C. Detalle: [sección 41](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#41-laboratorio-2--compacta_2-pie-fiscal-estructurado-integración-en-review-y-cierre-e2e-17182026).

Laboratorio 2 — Fiscal completo experimental (19/11/2026): opción `FISCAL_EXPERIMENTAL_1` (`fiscalLinea` y `resultadoFiscal` entregados por Terra Low en una llamada; SES verifica y transporta), con selector en Laboratorio 2, Review con procedencia de los importes y adaptador a NuevoComprobante que incluye la composición MIXTA de impuestos internos. Probada con respuestas reales de las cuatro facturas en pruebas automatizadas, sin registrar comprobantes. Pendiente: pruebas de pantalla automatizadas, decisión del operador para un componente sin resolver y revisión del contrato económico antes de integrarla como circuito habitual; la reescritura transversal de COMPACTA_2 sigue sin confirmar.

Laboratorio 2 — Fiscal completo por objetivos (20/11/2026): variante experimental `LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1` (prompt de objetivos de 4.962 caracteres, mismo esquema y modelo) con cinco E2E favorables (Trafigura, BaiDist, Lincoln, Mayorista López, Rojo). Superado el 22/11/2026: PROMPT_8.2 (derivado de este prompt) es la interpretación habitual y PROMPT_8 y 8.1 se conservan para comparación. Pendiente: ampliar la muestra más allá de una factura por proveedor, auditar renglón por renglón, evaluar universalmente las reglas fiscales de COMPACTA_2 (incorporadas por dependencia funcional) y decidir el futuro de la imagen directa experimental.

Subproyecto futuro — Identificación Tributaria Inteligente (SUSPENDIDO el 23/11/2026, para priorizar la finalización de OCR + Review): precargar, como propuesta editable y confirmada por el operador, el tributo del catálogo SES y el rol tributario de las percepciones y otros tributos del pie, a partir de la interpretación de Terra y del catálogo SES, sin reglas por proveedor. Existe un experimento aislado y sin integrar, PROMPT_8.3 (consolidado como experimento independiente y suspendido, con auditoría técnica de Codex satisfactoria; PROMPT_8.2 sigue intacto como habitual): 23 pruebas locales y dos ejecuciones reales (Lincoln y Trafigura) con evidencia favorable pero limitada (IIBB Buenos Aires propuesto correctamente; RG 5329 sin correspondencia). Pendiente, con el subproyecto suspendido: decisiones funcionales (fuente de la propuesta, jurisdicción de IIBB, alcance). Ver [Continuidad](Continuidad.md#4-siguiente-trabajo-acordado-precarga-propuesta-de-tributo-y-rol) y la sección 45 de la [investigación](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md). Estado consolidado, decisiones vigentes y pendientes clasificados: [Continuidad](Continuidad.md).

Laboratorio 2 — PROMPT_8.4 a PROMPT_8.7 (24/11/2026): variantes experimentales de modalidad documental y costo de referencia. PROMPT_8.7 (`FISCAL_ORIENTATIVA_3`, que envía a Terra el precio de costo unitario de referencia de HFSQL) resolvió las alternativas de cantidad innecesarias de López sin regresiones en Lincoln, Nanni, Rojo, BaiDist y Trafigura, con verificación del operador; se mantiene experimental, no es la habitual. Pendiente: decidir si reemplaza a PROMPT_8.2 (más muestra y auditoría), artículos sin costo de referencia y los hallazgos de la sección 46 de la investigación.

Laboratorio 2 — PROMPT_8.8 (24/11/2026): variante experimental `FISCAL_AUTONOMA_1` que quita de PROMPT_8.7 la orientación de modalidad documental: Terra interpreta las cantidades con el documento, los artículos vinculados, el Pack Compra y el costo de referencia de HFSQL, sin que el operador indique Unidades, Packs o Mixto. Validada en siete facturas (López, Lincoln, Rojo 86372 y 87250, Nanni, BaiDist y Trafigura) sin diferencias de cantidad ni costo frente a 8.7 salvo una mejora, con una sola alternativa justificada; permitiría simplificar el flujo (sin selección de modalidad), sin implementarlo. La auditoría posterior verificó la hidratación y derivó en la corrección de identidad del proveedor descrita a continuación; Nanni quedó excluida como E2E completo por captura incompleta. Al finalizar el experimento se mantuvo experimental; el 24/11/2026 se consolidó como habitual (siguiente párrafo). Pendiente: ampliar la muestra (artículos sin costo de referencia, costos no representativos, más proveedores, estabilidad entre corridas) y decidir si se retira la selección de modalidad de las variantes 8.4 a 8.7 (secciones 47 a 49 de la investigación).

Laboratorio 2 — identidad del proveedor en hidratación (24/11/2026): la auditoría funcional de PROMPT_8.8 detectó con Lincoln A 0004-00254179 que una inferencia temporal por CUIT OCR podía competir con el proveedor SES 149 ya establecido. Corregido: el contexto distingue proveedor persistido e inferido, la identidad persistida y la de la ejecución tienen prioridad, las incompatibilidades reales bloquean, se valida existencia/vigencia y el CUIT queda sólo como fallback. Auditoría final favorable (44/44 pruebas focalizadas; familia Laboratorio 2: 353 aprobadas, 1 omitida, 0 fallidas). Nanni se excluye como E2E completo por captura documental incompleta, sin cambiar el bloqueo por total ausente. Detalle: [sección 48](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#48-laboratorio-2--identidad-ses-del-proveedor-durante-la-hidratación-24112026).

Laboratorio 2 — PROMPT_8.8 como interpretación habitual (24/11/2026): tras seis hidrataciones satisfactorias por interfaz hasta NuevoComprobante, sin registrar (Nanni excluida por captura incompleta), PROMPT_8.8 (`FISCAL_AUTONOMA_1`) reemplaza a PROMPT_8.2 como interpretación habitual y predeterminada; PROMPT_8.2 y las versiones anteriores se conservan seleccionables. Auditoría independiente de Codex: aprobado con observaciones, sin bloqueantes. Pendiente: evaluar la registración definitiva, la repetibilidad y los costos de referencia ausentes o no representativos; decidir la retención de las variantes 8.4 a 8.7 (sección 49 de la investigación).

Laboratorio 2 — cierre de pruebas funcionales con PROMPT_8.8 (25/11/2026): el operador cerró satisfactoriamente la ronda de interpretación económica e hidratación a NuevoComprobante. En Giuseppe de la Toscana A 0026-00073210, Terra resolvió correctamente los tres Flynn Paff como 12 unidades físicas; las alternativas unitarias se aceptan como exceso de cautela y no motivan cambios en el prompt. Nanni y Bastari no pudieron completar el recorrido por capturas documentales incompletas y quedan fuera de la evidencia E2E. **Este cierre valida la hidratación observada, no la registración definitiva:** no se registraron comprobantes ni se validaron sus efectos persistentes. *Antecedente (al 25/11/2026):* la planificación de la etapa siguiente quedó cerrada en el punto posterior y su implementación aún no había comenzado. *Vigente:* reserva, backend de matching y pantalla de Preparación ya están implementados (26 y 27/11/2026); Revisión, pendiente en esa fecha, se implementó el 01/12/2026. Detalle: [sección 50](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#50-laboratorio-2--cierre-de-la-ronda-de-pruebas-funcionales-con-prompt_88-25112026).

PackCompra fuera de la entrada de Terra y propuestas de presentación — experimentos cerrados (27/11/2026): el propietario aprobó definitivamente eliminar `PackCompra` como requisito obligatorio del circuito OCR y como entrada de Terra, adoptar `PROMPT_8.8_SIN_PACK` como base de la futura integración operativa (preservando `PROMPT_8.8`), mantener obligatorio el matching de artículos SES y conservar el costo de referencia, `PackCompra` en HFSQL y el endpoint de mantenimiento de WinDev. Respaldo: siete facturas reales con la cantidad física coincidente en 77 de 80 renglones y el total igual en todas (0,2680 USD), y el hallazgo de que los tres Flynn Paff de Giuseppe corresponden al artículo SES 7394. **Implementado el 27/11/2026:** se retiró la obligatoriedad de `PackCompra` en Preparación, en el matching operativo y en el gate previo a Terra, y se integró `PROMPT_8.8_SIN_PACK` al procesamiento de la factura. **Etapa futura (pospuesta):** Terra podrá proponer posibles presentaciones de compra (`PROMPT_8.8_SIN_PACK_INFERENCIA`, resultado favorable en una corrida, 0,0507 USD, con una variación en la declaración de ICL/ITC e IDC a verificar) y el operador decidirá voluntariamente si las aprovecha; esta funcionalidad nunca deberá bloquear el procesamiento de una factura. Detalle: [Interfaces operativas de preparación y revisión](../Frontend/Laboratorio2-Interfaces-Operativas.md), sección 8.7.

Interfaces operativas de Laboratorio 2 — Preparación de factura implementada y validada (27/11/2026); Revisión implementada después, el 01/12/2026 (el resto de este párrafo es histórico): el diseño se consolidó el 26/11/2026, el backend de matching se cerró ese día y la pantalla de Preparación se implementó y se validó con una prueba E2E real el 27/11/2026, y se consolidó en el commit `3c9e650` (28/11/2026). La recuperación de borradores parciales de Review quedó fuera del alcance. Preparación reconcilia todos los renglones contra HFSQL (fuente de verdad), persiste anticipadamente la relación, el aprendizaje y el matching por factura, **no pide PackCompra** (relación nueva con 1; existente conservada) y procesa con `PROMPT_8.8_SIN_PACK`. **Etapas pendientes al 28/11/2026 (histórico; las cinco primeras ya están implementadas y la sexta sigue pospuesta):** (1) ingreso opcional de códigos de barras faltantes en Preparación (definido el 28/11/2026; reemplaza la ubicación en Revisión registrada el 27/11/2026; ver [Recepción móvil y mantenimiento de artículos](../Frontend/Recepcion-Movil-y-Mantenimiento-de-Articulos.md)); (2) pantalla operativa de Revisión de factura; (3) navegación automática de Preparación a Revisión conservando la reserva documental; (4) validación económica, confirmación del operador e hidratación a NuevoComprobante desde el nuevo circuito; (5) activación desde la bandeja de documentos; (6) inferencia de PackCompra, pospuesta a una etapa futura. No habrá edición económica libre, alta web de artículos ni cambios en PROMPT_8.8, OCR, economía, hidratación o NuevoComprobante. Detalle: [Interfaces operativas de preparación y revisión](../Frontend/Laboratorio2-Interfaces-Operativas.md), 8.8 y sección 12.

Reserva exclusiva de documentos de compras — cerrada (26/11/2026): una fila por factura y empresa, advisory lock PostgreSQL compartido por todas las instancias, token más identidad de pestaña, vencimiento a los 30 minutos de inactividad real y frontend sin renovaciones por tráfico genérico. Los resultados tardíos de Terra se descartan cuando se pierde la reserva. La registración mantiene el mismo lock durante WinDev y cierra documento y reserva en una única transacción, sin alterar sus reglas funcionales. Se retiraron borradores parciales y recuperación especial de Terra. Seis pruebas de integración con PostgreSQL real fueron satisfactorias; las bases desechables se eliminaron. La migración se aplicó el 27/11/2026 sólo en `compras_e2e`; sigue pendiente en las demás bases y la exigencia global permanece desactivada hasta activar el circuito desde la bandeja. Corrección del 27/11/2026: la doble adquisición bajo React StrictMode se resolvió reutilizando la adquisición en curso del mismo documento, sin cambiar la exclusividad.

---

# Etapa 7

Libro IVA Compras

*Alcance mínimo de la primera versión comercial: paso 5 (22/12/2026).*

Estado

⚪ No iniciado

---

# Largo plazo

- Completar capacidades avanzadas de la plataforma multiempresa: permisos granulares, recuperación/reset de contraseñas, auditoría administrativa, identidades asociadas a múltiples empresas, provisioning y runner multiempresa.
- Auditoría avanzada
- Dashboard operativo
- Reportes
- BI

## Evolución futura registrada (09/12/2026; sin diseño aprobado ni autorización de implementar)

- **Relevamiento estructural integral de SES ERP**, distinguiendo para cada elemento: previsto, diseñado, aprobado, implementado y verificado.
- **Integración segura de agentes de IA** internos y externos.
- **Consultas empresariales en lenguaje natural** y automatización mediante WhatsApp.
- **Modelo comercial con IA opcional**, con límites y control de costos, preservando un abono accesible (la medición por empresa es el pendiente 7 de «Infraestructura transversal de SES»).
- **Renovación UI/UX de Gestión Ventas mediante Computer Use:** a evaluar.

## Evolución estratégica de SES ERP (24/12/2026)

No altera las prioridades vigentes de SES Compras ni autoriza a diseñar o implementar.

**ACORDADO.** Preservar la capacidad actual de Gestión Ventas de operar sin Internet dentro de la red local.

**PROPUESTA PENDIENTE (a evaluar).**

- Evolución progresiva hacia React y Node, con componentes locales y servicios centrales en la nube. La migración tecnológica no implica necesariamente trasladar toda la operación a un servidor central.
- Desarrollar funcionalidades web sobre los datos existentes en HFSQL, sin exigir antes su migración completa.

## Inteligencia empresarial (24/12/2026)

**IDEA FUTURA.** Amplía las «consultas empresariales en lenguaje natural» y el «modelo comercial con IA opcional» registrados el 09/12/2026. Sin diseño ni autorización de implementar.

- Consultas en lenguaje natural sobre datos HFSQL y PostgreSQL.
- Estadísticas, tablas, gráficos e informes.
- Controles periódicos y alertas proactivas.
- Acceso autorizado y de **sólo lectura** para las consultas empresariales.
- Control del consumo y del costo de IA por empresa, como posible servicio comercial adicional al abono habitual.

**Visión futura (25/12/2026, IDEA FUTURA): Tablero de Control Empresarial** integrado con Compras, Ventas, Tesorería, Cuenta Corriente, Stock e inteligencia empresarial.

**Por evaluar:** un laboratorio acotado que mida exactitud, latencia y costo de consultas empresariales reales con modelos económicos.

**Antecedente informado.** Un cliente avanzado ya usa Claude conectado a HFSQL mediante ODBC para consultas, estadísticas y controles periódicos ([documento 05, sección 19](../01-Backend/05-Integracion-Node-WinDev.md#19-integración-con-hfsql-mediante-odbc-propuesta-a-evaluar-24122026)).

---

# Política de documentación

## Fuente oficial de la documentación

A partir de la versión **Compras v1.1.0**, el proyecto adopta una política documental basada en una única fuente de verdad.

### Principio

Todos los documentos **Markdown (.md)** constituyen la documentación técnica oficial del proyecto.

Toda modificación funcional, técnica, arquitectónica o de diseño deberá registrarse primero en el documento Markdown correspondiente.

### Documentos Word

Los documentos **Microsoft Word (.docx)** son exclusivamente versiones derivadas para distribución, presentación o impresión.

No deben editarse manualmente. Siempre deberán generarse a partir del contenido vigente del documento Markdown correspondiente.

### Flujo documental

```text
Cambio del proyecto
        │
        ▼
Actualización del Markdown
        │
        ▼
Revisión técnica
        │
        ▼
Generación del DOCX
```

### Objetivos

- Mantener una única fuente de verdad.
- Evitar diferencias entre las versiones Markdown y Word.
- Facilitar el versionado mediante Git.
- Simplificar el mantenimiento documental.
- Permitir regenerar documentación distribuible en cualquier momento.
- Garantizar que toda la documentación técnica permanezca sincronizada.

### Regla para futuras tareas

Toda documentación técnica del proyecto deberá seguir obligatoriamente este flujo de trabajo:

1. Crear inicialmente el documento en formato Markdown.
2. Actualizar el Markdown cuando existan cambios funcionales o técnicos.
3. Revisar técnicamente el contenido del Markdown.
4. Generar el documento DOCX a partir del Markdown vigente.
5. No editar posteriormente el DOCX de forma manual.

> Toda nueva documentación técnica deberá crearse inicialmente en formato Markdown. La generación del documento DOCX será siempre el último paso del proceso documental y nunca el primero.

Esta regla garantiza que exista una única fuente de verdad documental para todo el proyecto.

## Directriz para asistentes de IA

Cuando un asistente de IA participe en tareas documentales deberá:

- Considerar siempre el Markdown como fuente oficial.
- No modificar directamente documentos DOCX.
- Actualizar primero el Markdown antes de generar cualquier documento Word.
- Generar los DOCX utilizando el contenido vigente del Markdown.
- Mantener sincronizadas las versiones Markdown y DOCX.
- Aplicar la versión Markdown cuando exista cualquier diferencia entre ambas representaciones.

Esta directriz es obligatoria para cualquier herramienta de IA utilizada en el proyecto, incluidos ChatGPT, Codex y otras herramientas equivalentes.
