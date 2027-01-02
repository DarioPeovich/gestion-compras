# Cambios posteriores a v1.1.0 — 17/08/2026

No se asigna una nueva versión de producto en esta entrada; registra el estado comprobado posterior a v1.1.0.

## Historial de Cuenta Corriente de Proveedores — microobjetivo 2 cerrado en desarrollo — 02/01/2027

- Se incorporó el historial por período con el saldo anterior, el saldo al cierre y el regreso desde el detalle al contexto de consulta.
- Las dos pestañas muestran **Saldo** como encabezado y los totales completos, alineados y destacados al pie de la tabla. Composición calcula Debe y Haber con aritmética decimal exacta.
- En Chrome se validaron los 36 movimientos de Alberdi, los dos efectos de su orden anulada y la conciliación con Composición por **$11.363.884,67**. [Validación en el documento 14](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#307-validación-y-cierre-del-microobjetivo-2)

## Composición de saldos actuales de proveedores — microobjetivo 1 cerrado en desarrollo — 02/01/2027

- Desde Proveedores se consulta el saldo de cada comprobante pendiente o con crédito disponible, con conciliación exacta y acceso a los detalles.
- En Chrome se verificaron los dos accesos, las 34 filas de Alberdi, el acumulado continuo entre páginas, el saldo de **$11.363.884,67** y el regreso al proveedor y a la página. Se comprobó también la vuelta a Comprobantes con sus filtros. [Validación en el documento 14](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#305-validación-y-cierre-del-microobjetivo-1)

## Anulación y reversión desde Comprobantes — microobjetivo 3 cerrado en desarrollo — 02/01/2027

- Se incorporaron la anulación de órdenes y anticipos y la reversión de actos conjuntos con neto cero desde sus detalles. El diálogo muestra las variaciones y, si cambia la sesión, la empresa o el operador, exige recargar el detalle.
- En Chrome se anuló la orden conjunta de Alberdi y luego se revirtió el acto independiente de $42,00. Se verificaron los saldos, las aplicaciones, las dos contrapartidas de la orden, la conservación de ambos historiales y el contador en 1. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#298-validación-y-cierre-del-microobjetivo-3)

## Consulta de aplicaciones de Comprobantes — microobjetivo 2 cerrado en desarrollo — 01/01/2027

- Los detalles de Comprobantes enlazan cada aplicación con los documentos relacionados y con la orden o el acto de origen, incluido el neto cero. En Chrome se comprobó el acto de $42,00 desde la factura y la nota de crédito de Alberdi, los enlaces y el regreso con filtros.
- **Nueva Orden de Pago** es la única vía de alta en la interfaz. Se conservan las reversiones individuales ya habilitadas. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#296-validación-y-cierre-del-microobjetivo-2)

## Consulta unificada de Comprobantes — microobjetivo 1 cerrado en desarrollo — 01/01/2027

- **Comprobantes** lista facturas, notas, órdenes de pago y anticipos por fecha y reutiliza filtros, paginación y navegación. Las órdenes y los anticipos tienen detalle de sólo lectura. **Remitos** conserva su pestaña.
- En Chrome se verificaron la orden de Alberdi, sus medios, aplicaciones y egresos, el regreso con filtros y la consulta de Remitos. Los anticipos y las órdenes anuladas se verificaron en bases descartables. La aplicación de $42,00 se vio en la nota de crédito, sin fila propia en el listado. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#294-validación-y-cierre)

## Frontend de Orden de Pago — confirmación conjunta cerrada en desarrollo — 31/12/2026

- Se incorporó la confirmación con efectivo y transferencias de una Tesorería y la aplicación de créditos con neto cero. La recuperación tras recargar conserva el pedido vinculado a la sesión, empresa y operador originales.
- En Chrome se validaron la orden de $150,00 y la aplicación de $42,00. Los registros de prueba quedaron en `compras_dev`. La recuperación, el vínculo de sesión y la prevención de duplicados se verificaron con pruebas automatizadas. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#282-validación-en-chrome-y-cierre)

## Medios habilitados por cuenta — configuración cerrada en desarrollo — 31/12/2026

- Configuración de Tesorería muestra los medios compatibles de cada cuenta y permite habilitarlos o deshabilitarlos. La interfaz usa el catálogo del backend para determinar la compatibilidad.
- En Chrome se comprobó que la habilitación y deshabilitación persisten al recargar. Caja General y Banco prueba Tesorería quedaron con sus medios originales habilitados. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#271-validación-y-cierre)

## Frontend de Orden de Pago — selección y preparación cerradas en desarrollo — 31/12/2026

- Se incorporó **Nueva Orden de Pago** para seleccionar débitos y créditos, editar importes y revisar los cruces previstos. Incluye vencimientos registrados, selección masiva de débitos, tablas compactas con desplazamiento independiente y resumen permanente.
- La validación en Chrome con Alberdi cubrió el recorrido hasta la revisión. Pasaron 15 de 15 pruebas de backend en bases descartables, 8 de 8 de frontend y el build. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#262-validación-y-cierre)

## Múltiples medios de pago — backend cerrado en desarrollo — 28/12/2026

- Una Orden de Pago conjunta puede combinar efectivo y transferencias desde cuentas de una misma Tesorería. Los fondos se validan por cuenta y cada egreso queda vinculado a su medio. La anulación revierte el conjunto y conserva el circuito de las órdenes anteriores.
- La revisión focalizada pasó 64 de 64 en bases descartables. La migración se aplicó y verificó en `compras_dev` con respaldo previo. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#254-validación-y-cierre)

## Orden de Pago con varios débitos y créditos — backend cerrado en desarrollo — 28/12/2026

- Se incorporaron la preparación, la distribución automática, la confirmación y la anulación conjunta. Con neto positivo se registra un solo egreso. Con neto cero se guardan sólo las aplicaciones. Los circuitos individuales se conservan.
- La prueba focalizada de Codex pasó 7 de 7 en PostgreSQL descartable. La migración quedó aplicada y verificada en `compras_dev` con respaldo previo. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#247-validación-y-cierre)

## Frontend de Tesorería — primer microobjetivo cerrado en desarrollo — 27/12/2026

- Se incorporaron la configuración de responsable, operadores y cuentas, las tarjetas de cuentas autorizadas y el historial con saldo progresivo. La interfaz permite registrar el saldo inicial, ingresos y egresos manuales.
- La corrida final pasó 9 de 9 pruebas focalizadas, incluido el reintento de una apertura cuya respuesta se perdió. En Chrome se validó el recorrido hasta los primeros movimientos en una cuenta bancaria de prueba. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#234-validación-y-cierre).

## Aplicación de notas de crédito — cerrada en desarrollo — 27/12/2026

- El detalle de una nota de crédito fiscal o interna permite aplicarla total o parcialmente a una factura del proveedor, consultar el historial y revertir la aplicación. Se conserva la precisión exacta de los saldos y la identidad al reintentar tras una respuesta perdida.
- La corrida final pasó 23 de 23 pruebas de frontend y 6 de 6 de backend. En `compras_dev` se aplicó y verificó la migración con respaldo previo. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#221-validación-y-cierre).

## Anticipos a proveedores — cerrados en desarrollo — 27/12/2026

- El backend permite emitir un anticipo, aplicarlo total o parcialmente a una factura del proveedor, revertir la aplicación y anular el anticipo cuando queda libre de aplicaciones.
- La corrida final pasó 16 de 16 pruebas en bases descartables. En `compras_dev` se aplicó la migración con respaldo verificado y se confirmó que ambas restricciones quedaron activas y validadas. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#217-validación-y-cierre).

## Orden de Pago directa — primer microobjetivo cerrado en desarrollo — 27/12/2026

- El backend permite pagar una factura definitiva en forma total o parcial con efectivo o transferencia, y anular el pago conservando el historial de Cuenta Corriente y Tesorería.
- La corrida final pasó 9 de 9 pruebas en bases descartables, incluidas las de concurrencia. En `compras_dev` se aplicó y verificó la migración tras respaldar la base. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#207-validación-y-cierre).

## Movimientos de Tesorería — cerrados en desarrollo — 27/12/2026

- El backend incorpora aperturas, ingresos y egresos manuales, transferencias inmediatas y pendientes de recepción, devoluciones y reversiones para cajas y bancos en ARS.
- La corrida final pasó 19 de 19 pruebas en bases descartables. En `compras_dev` se aplicó la migración con respaldo previo verificado y se confirmó que las tablas nuevas quedaron vacías. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#196-validación-y-cierre).

## Modelo base de Tesorería — cerrado en desarrollo — 27/12/2026

- El backend incorpora Tesorerías, cuentas financieras de caja y banco en ARS y autorizaciones de operadores por empresa.
- La inicialización por empresa crea Tesorería General y Caja General ARS. Validada en bases descartables y en `compras_dev` con respaldo previo. Al repetirla se conservaron los registros, sin duplicados ni fondos iniciales. [Modelo y validación](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#18-modelo-base-de-tesorería).

## Integridad de `compras_cc_aplicaciones` (A2) — cerrada en desarrollo — 27/12/2026

- Se incorporaron tres claves foráneas a comprobantes y tres controles que exigen origen único, destino único e importe positivo y finito.
- Se probó la migración en bases descartables. En `compras_dev` se aplicó tras verificar el respaldo y se confirmaron las seis restricciones activas y validadas. [Validación de A2](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#17-integridad-de-compras_cc_aplicaciones-a2).

## Retiro de `compras_cc_movimientos` — cerrado en desarrollo — 27/12/2026

- Se eliminó la tabla derivada del esquema empresarial y su último uso en la reconciliación. Se conserva el cálculo desde comprobantes y pagos.
- Se probó la migración en bases descartables y se aplicó a `compras_dev` tras verificar un respaldo. Se comprobó que se conservaron los recuentos de operaciones y las sumas de saldos individuales. El backend local se reinició correctamente. [Validación y límites en el documento 14](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#16-retiro-de-compras_cc_movimientos).

## Cuenta Corriente calculada — primer microobjetivo cerrado en desarrollo — 27/12/2026

- El saldo y los movimientos de un proveedor se calculan desde comprobantes definitivos y pagos, incluidas las notas internas (`cuentaCorrienteService.js`). Todavía no hay endpoint ni pantalla.
- El alta dejó de leer y grabar `compras_cc_movimientos`. En ese primer microobjetivo la tabla se conservó para la limpieza durante la reconciliación. El retiro posterior se registra arriba.
- Pruebas con PostgreSQL descartable: 154 aprobadas y 17 fallas preexistentes sin corregir. Al implementar la Orden de Pago se deberán contar sólo los pagos ejecutados. [Documento 14](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#15-primer-microobjetivo-cuenta-corriente-calculada).

## Consulta de Remitos — microobjetivo 4 cerrado en desarrollo — 24/12/2026

- **Comprobantes** tiene las pestañas **Facturas y notas** y **Remitos**. `GET /api/remitos`, su consulta individual y su PDF son de sólo lectura y por empresa. Se listan los confirmados con stock actualizado.
- Validado por Dario: los 9 Remitos definitivos, el Remito ID 19, las pestañas y la conservación de filtros. El documento original sólo se probó con datos simulados; queda por evaluar su vinculación durante el ingreso. [Documento 04](../01-Backend/04-Compras-Especificacion-Funcional.md#consulta-de-comprobantes-registrados).

## Orden de Pago y Tesorería: prioridad de diseño — 24/12/2026

- Acordado diseñar Orden de Pago y la Tesorería mínima para pagar antes de completar la consulta de Cuenta Corriente. SES Tesorería transversal queda como propuesta a evaluar. Sin implementación. [Roadmap](Roadmap.md#orden-de-pago-y-tesorería--antecedentes-de-diseño-24122026).

## Documento original del comprobante — microobjetivo 3 cerrado en desarrollo — 24/12/2026

- La consulta individual muestra las pestañas **Datos registrados** y **Documento original**, con **Ampliar**, cuando hay un documento asociado. El PDF se lee con `GET /api/comprobantes/:id/pdf`, también con el OCR deshabilitado.
- Validado por Dario en desarrollo: PDF real del comprobante ID 89, pestañas, zoom, ampliación, OCR deshabilitado y comprobante ID 91 sin documento. La prueba con documentos originados en imágenes queda diferida. [Documento 04](../01-Backend/04-Compras-Especificacion-Funcional.md#consulta-de-comprobantes-registrados).

## «Documentos de Compras» pasa a llamarse «Importación de comprobantes» — 24/12/2026

- Cambia el texto del menú, del título de la pantalla, de los botones de navegación, del aviso de captura móvil y de la descripción del parámetro de OCR. Sin cambios de rutas, permisos ni funcionamiento.

## Consulta individual de comprobantes — microobjetivo 2 cerrado en desarrollo — 24/12/2026

- **Ver** abre la consulta de los datos registrados del comprobante mediante `GET /api/comprobantes/:id`. **Volver al listado** recupera filtros, orden, tamaño de página y página.
- Se muestran los datos aplicables para comprobantes con artículos, simplificados y notas sin artículos. En el detalle fiscal, ICL e IDC aparecen como desglose del Impuesto interno cuando puede identificarse la fila principal. Las notas internas omiten el período fiscal.
- Dario y Codex validaron en Chrome los comprobantes ID 90, 6 y 91 de Puma 7 y 50, incluido el regreso a la página 2 y los dos ajustes visuales. [Documento 04](../01-Backend/04-Compras-Especificacion-Funcional.md#consulta-de-comprobantes-registrados).

## Listado de comprobantes registrados — microobjetivo 1 cerrado en desarrollo — 24/12/2026

- `/comprobantes` lista las registraciones definitivas de la empresa mediante `GET /api/comprobantes`. La consulta resuelve filtros, orden, paginación y recuento en PostgreSQL. Las registraciones pendientes se muestran en un aviso independiente.
- Se preservan los criterios al volver del alta. La reconciliación parcial actualiza el listado si resolvió algún pendiente. Se unificó con el alta el número visible de las notas internas y se sincronizaron las fechas mostradas y las aplicadas al actualizar un período relativo.
- Validación funcional real con Dario y Codex en Puma 7 y 50. La Nota de Débito Interna `0001-00000005` apareció en primera fila al volver, con filtros y orden conservados; el recuento pasó de 6 a 7. La reconciliación parcial se verificó con datos simulados. [Documento 04](../01-Backend/04-Compras-Especificacion-Funcional.md#consulta-de-comprobantes-registrados).

## Instalación automática de `TRG_IDExternal` desde Gestión Ventas; cierre funcional en desarrollo — 23/12/2026

- Gestión Ventas (proyecto WinDev, fuera de este repositorio) instala al arrancar el procedimiento y el trigger si faltan, antes del ingreso. GroupWare con integración automática e **inicio manual**.
- La contraseña HFSQL de la ventana de conexión se muestra oculta, con el botón para verla. La ventana puede abrirse sin ingreso si falla la conexión: riesgo aceptado por el propietario.
- Validado en desarrollo sobre el proyecto original; objetivo `IDExternal` cerrado funcionalmente en desarrollo. Detalle: [documento 12](../01-Backend/12-Identidad-y-Vinculacion-de-Usuarios.md), 14.11.
- **Pendiente:** validar el instalador de Gestión Ventas en otra PC y los permisos HFSQL necesarios para que instale el trigger automáticamente.

## Corrección del arrastre de `IDExternal` en el GroupWare de WinDev — 23/12/2026

- Trigger de servidor HFSQL `TRG_IDExternal` instalado en `CSGroupWare` de desarrollo; probado con un alta nativa tras editar un usuario vinculado.
- Saneados los duplicados de los usuarios de prueba 7 y 8.
- Fuente y guía de instalación en `despliegue/hfsql/trigger-idexternal`. Detalle: [documento 12](../01-Backend/12-Identidad-y-Vinculacion-de-Usuarios.md), 14.10.

## Aviso de recarga de SES Central, validación integral 6E y cierre de la etapa 6 — 22/12/2026

**6E y la etapa 6 (6A a 6E) quedan cerradas funcionalmente en VirtualBox**, con aprobación del propietario. No es una puesta en producción ni una nueva versión comercial oficial. Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 21.10.

- **Ajuste** (`b83b868`, «fix: corregir aviso de recarga de SES Central (etapa 6E)»): el aviso y el botón «Recargar SES Central» dependen de la identidad de la compilación cargada, ya no sólo del resultado COMPLETADA; el detalle histórico se conserva. Probado en desarrollo y en VirtualBox.
- **Publicaciones de prueba privadas** desde ese commit: `central-v1.1.0-prueba.3` y `v1.1.0-prueba.3`.
- **Validación integral** desde el dominio público: actualización de Central, respaldo en caliente, instalación, piloto, aprobación y suspensión, distribución, promoción automática y restauración de una empresa; datos y documentos conservados.
- **Sin ejercitar:** migraciones estructurales, fallos inducidos, carga real, restauración global, OCR/IA, publicación oficial y producción (lista completa en 21.10).

## Ajustes de cierre de 6D.3: versiones por componente y canal, y menú — 21/12/2026 (versionados en «fix: selección de versiones y menú de SES Central (etapa 6D.3)»; **validados en VirtualBox**)

**6D.3 cerrada funcionalmente el 21/12/2026** (validación en VirtualBox y aprobación de Codex), y con ella 6D. Central actualizada desde su pantalla a `central-v1.1.0-prueba.2` con el ejecutor protocolo 6. Quedan pruebas de fallo y de producción sin ejecutar (documento 10, 21.9). 6E, entonces pendiente, se cerró el 22/12/2026 (entrada anterior).

Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 21.9.

- Convención `v*` (Compras) y `central-v*` (Central), con `-prueba.<n>`; canal `SES_CANAL_VERSIONES` (`produccion` por defecto, o `pruebas`); el ejecutor filtra al listar y valida también el pedido directo.
- Ejecutor con **protocolo 6** y consultas separadas; conserva la consulta compartida para la Central anterior.
- SES Central destaca la última versión de cada clase e informa si ya está instalada; el asistente de Compras sólo lista publicaciones de Compras.
- El menú de administración permite el salto de fila. El workflow valida la convención y `prepararPaquete.mjs` admite `--etiqueta`, **obligatorio si el commit tiene varias etiquetas** (si falta, se detiene y las lista).
- Pruebas: backend 156 de 156, frontend 47 de 47, lint y builds; menú verificado entre 375 y 1280 px con Central simulada.

## Actualización independiente de SES Central, microobjetivo 6D.3 — 21/12/2026 (versionada en «feat: actualización independiente de SES Central (etapa 6D.3)»; recorrido principal validado en VirtualBox; **cerrada después, ver arriba**)

Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 21.9, y procedimiento en `despliegue/INSTALACION-DOCKER.md`, sección 22.

- Pestaña «Actualización de SES Central» (sólo Supervisor): versión en ejecución, búsqueda de versiones publicadas, confirmación que advierte la interrupción del acceso de todas las empresas, progreso y resultado con reconexión (sin reenviar el pedido) y los cuatro desenlaces.
- Ejecutor con **protocolo 5** (aditivo): operación fija con registro propio y bloqueo único compartido, prevalidación con la imagen candidata (`scripts/verificarCentral.mjs`: historial de `ses_global` por nombre y SHA-256, sin aplicar migraciones), respaldo en caliente de `ses_global`, copia de `.env`, reinicio ordenado por admisión con vigencia, cambio de una sola variable, verificación estricta y recuperación de la versión anterior (`REQUIERE_INTERVENCION` si no se pudo verificar).
- Central: admisión como primer middleware, `/api/status` con `version` y rutas de la operación; la imagen y la descarga de 6B se extrajeron a `imagen.mjs` sin cambiar sus contratos.
- Pruebas en desarrollo: ejecutor (37), admisión (10), servicio (5), PostgreSQL descartable (3), suites relacionadas (129 y 17 con PostgreSQL) y frontend (44, lint, `build`, `build:central`), más un recorrido en el navegador con una Central simulada. **No comprobado:** Docker/GHCR/Compose reales, reinicio real, Cloudflare, recuperación con imagen que no arranca.
- **Correcciones de la auditoría (21/12/2026):** confirmación vigente del cierre y de cero peticiones en curso inmediatamente antes de reemplazar Central (si se pierde, se aborta sin modificar nada) e Id exacto de la imagen que se ejecutaba, conservado y exigido en la recuperación (si no vuelve esa misma imagen, «requiere intervención»). Una prueba de regresión por escenario (44 en el ejecutor de actualización; suites relacionadas 131 de 131).
- Requiere reinstalar el ejecutor, instalar a mano la primera Central con 6D.3 y publicar una segunda versión (con autorización) para validarla. 6E sigue pendiente y sin autorizar. *(Estado a esa fecha; 6E se cerró el 22/12/2026.)*

## Administración de respaldos desde SES Central, microobjetivo 6D.1 — 20/12/2026 (cerrada funcionalmente; versionada en el commit «feat: respaldos en caliente desde SES Central (etapa 6D.1)»)

Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 21.7.

- Pestaña «Respaldos y restauración» (sólo respaldos): lista con empresa, base, fecha y tamaño, filtro por empresa, respaldo manual de una empresa en mantenimiento confirmado y respaldo de `ses_global` con SES funcionando. La habilitación de la empresa sigue siendo expresa.
- Ejecutor con protocolo 4 (rutas fijas de respaldo, operación única compartida y última operación de respaldo aparte). Central no accede al almacenamiento de respaldos ni a Docker.
- Decisiones registradas al cerrar 6D.1 (6D.2 se implementó y cerró después, ver más abajo; 6D.3 sigue sin implementar): 6D.2 (restauración controlada, `ses_global` manual, credencial sólo para el ejecutor, sin asumir compatibilidad de esquema) y 6D.3 (actualización independiente de Central). Pendiente futuro: respaldos programados con el mismo mecanismo.
- **Validado en VirtualBox (20/12/2026, `6848aec-resp1-sin-commit`):** ejecutor protocolo 4, lista y filtros, respaldo de empresa (494.085 bytes, seis PDF con SHA-256 coincidente), respaldo de `ses_global` con SES funcionando (20.544 bytes), concurrencia HTTP 202/409, Wizard conservado, inventario de 33 a 36 respaldos con las 88 entradas originales intactas; A, B, PostgreSQL y Cloudflare siguieron funcionando.
- **Ajustes de interfaz:** el mantenimiento dentro de la pantalla de respaldos (paquete `respaldos2`, **no desplegado**) quedó reemplazado por el respaldo en caliente; las horas en formato de 24 horas se validaron.
- **Revisión (20/12/2026): respaldo en caliente.** La empresa se respalda con sus usuarios operando (instantánea `pg_export_snapshot` + `pg_dump --snapshot`, referencias y PDF de la misma instantánea; aborta y limpia ante un PDF faltante). La pantalla ofrece «Respaldar» directo y ya no incluye acciones de mantenimiento. Probado con PostgreSQL real en bases descartables.
- **Validado en VirtualBox (20/12/2026, `6848aec-resp3-sin-commit`):** respaldo en caliente de SES Empresa de Prueba con sesión comercial activa (`compras_prueba_20261220T153450Z.dump`, 494.085 bytes, seis PDF con SHA-256 coincidente; las seis referencias de `pg_restore` coinciden con el manifiesto); interfaz simplificada y 24 horas; 36 respaldos antes y 37 después con las 95 entradas anteriores; A, B, PostgreSQL y Cloudflare operativos. La concurrencia documental se probó sólo en desarrollo; el rendimiento con carga real no se evaluó.
- **6D.1 cerrada funcionalmente.** (En ese momento 6D.2, 6D.3 y 6E estaban pendientes; 6D.2 se cerró después, ver más abajo; 6D.3 y 6E estaban pendientes entonces; se cerraron el 21 y el 22/12/2026.)

## Restauración controlada de empresas desde SES Central, 6D.2 — 20/12/2026 (cerrada funcionalmente; validada en VirtualBox; versionada en el commit «feat: restauración controlada de empresas desde SES Central (etapa 6D.2)»)

- **Validación real (20/12/2026):** el propietario informó la validación funcional y técnica como satisfactoria con `restauracion1` (base `compras_prueba_previa_20261220215726` conservada, ambas empresas operativas; verificaciones finales por SSH informadas satisfactorias, sin su salida detallada en el registro). Primer intento: rechazo de la autenticación administrativa, resuelto regenerando el archivo de la credencial.
- **Ajustes posteriores (paquete `restauracion2`, `9494b57-rest2-sin-commit`):** el panel de restauración se cierra al habilitar y el resumen de la última operación agrega «Estado actual» de la empresa; la etiqueta «Operando» de «Generar un respaldo» pasa a «Respaldo en caliente»; mensaje específico, sin credenciales, cuando PostgreSQL rechaza la autenticación administrativa. **Correcciones de la revisión:** «Estado actual» se refresca con «Actualizar consulta» y cada 10 s; el usuario del error de autenticación se compara de forma exacta con el administrativo (`ses_admin_app` ya no se confunde con `ses_admin`). Pendiente de la próxima versión comercial: aviso de mantenimiento de 1 minuto.
- **Cierre (20/12/2026): 6D.2 cerrada funcionalmente.** Validado en VirtualBox con Central `9494b57-rest2-sin-commit`: etiqueta «Respaldo en caliente», actualización del «Estado actual» durante el mantenimiento y cierre automático del panel al habilitar. Se aprovechó la restauración anterior, sin sustituir otra vez la base. El **mensaje de autenticación administrativa y la comparación exacta del usuario** quedaron probados **sólo en desarrollo**. 6D.3 y 6E siguen pendientes y sin autorización. *(Estado a esa fecha; ambos se cerraron después, el 21 y el 22/12/2026.)*

### Implementación original de 6D.2 (implementada y probada en desarrollo antes de la validación)


- «Restaurar» en la pestaña «Respaldos y restauración» para un respaldo empresarial identificable, con panel que reutiliza el mantenimiento por empresa (anunciar, confirmar, habilitar) y confirmación expresa (pérdida de datos posteriores, base anterior conservada como `_previa_`, HFSQL no se restaura).
- Se reutiliza el restaurador existente. Antes del intercambio se verifica, sobre la base temporal, la compatibilidad **exacta** (nombre y checksum) con el catálogo de migraciones de la instancia comercial asignada, leído por el ejecutor de la instancia en ejecución, y las referencias documentales contra el manifiesto. No se usa la versión de Central, `versionPaquete` ni la cantidad de migraciones.
- La confirmación de mantenimiento se retira al restaurar (no se puede habilitar durante la intervención) y sólo se devuelve una nueva tras el intercambio; ante un fallo la empresa queda bloqueada hasta la intervención del Supervisor.
- Ejecutor: nueva acción fija `restaurar` (protocolo 4, operación única compartida). Credencial administrativa de PostgreSQL en un archivo privado del anfitrión, sólo en el entorno del contenedor temporal.
- `ses_global` sigue manual. Sin tablas ni migraciones nuevas.
- **Corrección focalizada (20/12/2026, antes de VirtualBox):** una restauración cuyo script no entrega un informe válido (corte, plazo, salida ilegible) ya no se informa como fallo confirmado sino como **requiere intervención**, con la indicación de verificar las bases y el contenedor de mantenimiento antes de reintentar o habilitar. Y el servicio rechaza explícitamente restaurar `ses_global`, aunque una empresa estuviera configurada con ese nombre de base.
- Pruebas: PostgreSQL real con bases descartables, ejecutor, servicio, frontend, lint y builds; recorrido en el navegador con una Central simulada. **No validada en VirtualBox.** Detalle en el documento 10, sección 21.8.

## Wizard de actualización de versiones y finalización automática — 19/12/2026 (commit `6848aec`)

Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 21.6.

- Pantalla **Actualización de versiones** (información general y asistente de cuatro etapas) y pestaña independiente **Mantenimiento por empresa**, en lugar de «Mantenimiento y versiones». La etapa se reconstruye del estado real del servidor.
- **Validado en VirtualBox (19/12/2026)** con `c63f83f-ux2-sin-commit`: recorrido del asistente, continuidad, evaluación de la empresa piloto, aprobación, distribución, ruta del respaldo y promoción manual. Estado final: A ESTABLE `v1.1.0-prueba.2` con las dos empresas; B PILOTO `v1.1.0-prueba.1` sin empresas.
- **Validación final en VirtualBox (19/12/2026, `c63f83f-ux3-sin-commit`):** la promoción automática funcionó sin accionar el botón de promoción; B ESTABLE `v1.1.0-prueba.1` con las dos empresas, A PILOTO `v1.1.0-prueba.2` sin empresas. **Ajustes de esa segunda ronda (ya validados):** «Instalar en la instancia disponible» y «Utilizar esta versión»; acciones por empresa según su estado («Anunciar actualización», «Cancelar actualización», «Habilitar empresa»; «Anunciar mantenimiento» en Mantenimiento por empresa); texto de la aprobación; «Suspender distribución» sólo con empresas pendientes; línea «Estado actual» junto al registro de la última operación.
- **Últimos ajustes visuales (sólo presentación, verificados en desarrollo):** «Lista para actualizar», «Actualización OK» + «Pendiente de habilitar», «Operativa» + «Actualizada», «Confirmar para actualizar» en verde y «Cancelar actualización» en rojo.
- **Finalización automática:** SES Central pide sola la promoción (misma acción y validaciones del ejecutor) al habilitar la última empresa o al terminar la aprobación; sin reintentos automáticos, con alternativa manual si falla. Sin cambios de ejecutor, tablas ni contratos. Pruebas: `backend/tests/promocionAutomatica.test.mjs`.

## Circuito de distribución desde SES Central, microobjetivo 6C — cerrado el 18/12/2026

Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 21.5.

- Sección «Distribución de la versión PILOTO» en SES Central: elegir la piloto, anunciar y confirmar, actualizar, aprobar, suspender, distribuir (seleccionadas o todas las restantes, de a una) y promover, con siguiente paso, ayuda y ventanas de progreso y resultado. El ejecutor suma `POST /v1/distribucion` (protocolo 3) y comparte con la instalación un único control de operación.
- **Validado en VirtualBox (17 y 18/12/2026):** ciclo completo con las dos empresas de prueba, con respaldo previo de cada una, suspensión y nueva aprobación, y promoción de B a ESTABLE; rechazo de la acción `registrar`.
- **No ejecutado en VirtualBox:** la interrupción por un fallo (sólo pruebas automatizadas); el cierre del navegador durante una actualización no tiene evidencia.
- **Observaciones:** la ventana no muestra la ruta del respaldo de las empresas actualizadas; no se determinó la causa de la discrepancia de interfaz vista en Edge.

## Buscar e instalar versiones PILOTO desde SES Central, microobjetivo 6B — cerrado el 17/12/2026

Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 21.4.

- Consulta del GHCR privado, descarga por digest e instalación en la instancia PILOTO, con recuperación ante fallos y ventana de progreso y resultado.
- **Validado en VirtualBox:** instalación de `v1.1.0-prueba.1` y `v1.1.0-prueba.2` en B, ventana modal y rechazo de un pedido inválido.
- **No ejecutado en VirtualBox:** la recuperación ante fallos (sólo pruebas automatizadas), el cierre del navegador durante la instalación y el rechazo al usuario comercial.
- **Limitaciones:** el ejecutor puede leer las claves de `/srv/ses`; sin bloqueo común con la consola; la escritura de `.env` no es atómica.

## Ejecutor de infraestructura y consulta de versiones, microobjetivo 6A — cerrado el 17/12/2026

Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 21.

- Servicio `ses-ejecutor` en el anfitrión (systemd, socket Unix, sólo consulta) y pantalla **Mantenimiento y versiones** en SES Central, con ayuda contextual.
- **Validado en VirtualBox:** consulta real, ejecutor detenido y restablecido, sin afectar la operación.
- **Limitaciones:** el grupo `docker` equivale a administrar el servidor; requiere Node.js 24 en el anfitrión; se instala a mano; permisos y rechazos sólo probados en desarrollo.

## Validación integral y cierre de la etapa 5 de despliegue — 17/12/2026

Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 20.11.

- Recorrido completo con `v1.1.0-prueba.2`: segunda publicación en GHCR privado, descarga por digest, piloto, traslado, aprobación, distribución y promoción. A quedó ESTABLE con las dos empresas y B PILOTO.
- **La etapa 5 de despliegue queda cerrada definitivamente.**
- **Sin comprobar o no ensayado:** último reingreso de AdminPrueba y sus 6 documentos; migraciones nuevas, registración comercial, IA y republicación de una etiqueta.

## Publicación de imágenes con GitHub Actions y GHCR, objetivo 5 de la etapa 5 — cerrado el 17/12/2026

Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 20.10.

- Workflow manual `publicar-imagen.yml` (`6774f27`): publica en GHCR la imagen de una etiqueta Git, sin `latest` y sin sobrescribir versiones.
- Los servidores la descargan por digest y la etiquetan `ses-compras:<versión>`; el traslado con `docker save` queda como contingencia.
- **Validado (17/12/2026):** publicación de `v1.1.0-prueba.1`, descarga por digest e instalación sólo en A, sin reiniciar B ni SES Central.
- **Limitaciones:** el paquete nació público y se cambió a mano a privado; sin ensayar la repetición de una versión ni operaciones comerciales completas; sólo `linux/amd64`, sin firma.

## Distribución de versiones, microobjetivo 4B de la etapa 5 — cerrado el 17/12/2026

Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 20.9.

- Comando `distribucionVersiones.mjs`: registrar versiones, elegir la piloto, aprobar o suspender, distribuir de a una y promover PILOTO a ESTABLE.
- A PILOTO sólo entra la empresa piloto o, con la versión aprobada, el resto; un fallo suspende la distribución.
- Las empresas nuevas entran a ESTABLE; una inactiva se actualiza con `trasladarEmpresa.mjs` y sólo entonces se reactiva.
- Migración de `ses_global`: `empresa_piloto_id` y `piloto_iniciado_en` en `ses_instancias`.
- **Validado en VirtualBox (17/12/2026):** respaldo y migración de `ses_global`, registro, piloto, rechazo sin aprobación, aprobación, distribución completa y promoción (B ESTABLE, A PILOTO).
- **Limitaciones:** el fallo con suspensión, las empresas nuevas y la reactivación de inactivas sólo se probaron en desarrollo; sin captura del último reingreso de AdminPrueba ni de sus 6 documentos; sin interfaz, GitHub Actions ni GHCR.

## Actualización individual de una empresa, microobjetivo 4A de la etapa 5 — cerrado el 17/12/2026

Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 20.9.

- Comando `trasladarEmpresa.mjs`: con la empresa confirmada en mantenimiento, respalda, migra e inicializa parámetros con la versión de destino, verifica y cambia la instancia asignada.
- Una instancia no habilita una base que no corresponde a sus migraciones (`BASE_NO_ACTUALIZADA`) ni abre la de una empresa de otra instancia.
- Corrección de la auditoría: un traslado retira la confirmación al empezar; habilitar, confirmar y cancelar sólo los resuelve la instancia asignada; origen y destino deben tener las protecciones de traslado.
- Iniciado un traslado, el mantenimiento ya no se puede cancelar, aunque falle: la empresa se confirma de nuevo y se habilita. La pantalla deja de ofrecer Cancelar.
- `GET /api/status` de una instancia informa `instancia`, `version` y `proteccionesTraslado`; `compose.yaml` agrega sus direcciones al servicio `mantenimiento`.
- **Validado en VirtualBox (17/12/2026):** fallo con el destino detenido, nueva confirmación, traslado de B a A y habilitación; respaldos correctos y sin migraciones pendientes.
- Regla rectora nueva en `AGENTS.md` (sección 8) y en la Guía (sección 12): robustez, recuperación y criterio de finalización.
- **Limitaciones:** la actualización con migraciones y las peticiones tardías sólo se probaron en desarrollo; sin evidencia del último reingreso de los operadores ni de la versión recibida por AdminPruebaB; sin distribución ni promoción de versiones (4B).

## Coexistencia de instancias comerciales A/B, tercer objetivo de la etapa 5 — 16/12/2026

Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 20.8.

- Dos instancias comerciales (`ses-a` y `ses-b`) con versiones distintas funcionan a la vez; SES Central dirige cada empresa a la suya. `ses-estable` pasa a ser `ses-a`.
- **Migración de `ses_global`:** tabla `ses_instancias` e `instancia_id` en `ses_empresas` (las existentes quedan en A). Compatible con el código anterior.
- Cada backend rechaza empresas de otra instancia (`INSTANCIA_INCORRECTA`) y frontends de otra versión (`FRONTEND_INCOMPATIBLE`); parámetros y mantenimiento se resuelven en la instancia asignada.
- Script `asignarInstancia.mjs`, sólo para empresas inactivas.
- Dos auditorías de Codex y **validación aprobada en VirtualBox** con dos identificadores de versión sobre el mismo código.
- **Limitaciones:** sin traslado operativo, distribución ni promoción; sin ejercitar en la VM el ciclo completo de mantenimiento ni la recarga de pestañas antiguas.

## Acceso único y enrutamiento, segundo objetivo de la etapa 5 — 16/12/2026

Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 20.7.

- Todos los usuarios ingresan por una única dirección, atendida por SES Central, que autentica y deriva: el Supervisor, a la administración; el usuario de empresa, a SES Compras bajo `/compras/`. Central reenvía en flujo, sin dependencias nuevas.
- Sin migraciones ni tablas nuevas. La dirección pública se configura sólo en `SES_CENTRAL_ORIGINS`.
- Auditoría focalizada de Codex favorable y **validación aprobada en VirtualBox y con Cloudflare** (`pruebas.ses-erp.com`): ingreso único, OCR de JPEG y PDF, captura móvil real, y Compras detenido y recuperado sin reiniciar Central.
- **Limitaciones:** sin Matching, Review ni registración tras el cambio; sin peticiones que excedan el límite de lectura de Cloudflare; **pendiente de infraestructura** el DNS permanente de la VM. Versionado en `9b33a4a`.

## SES Central independiente, primer objetivo de la etapa 5 — 15/12/2026

Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 20.6.

- SES Central se ejecuta como proceso propio (puerto 3002) sobre `ses_global`: ingreso del Supervisor, empresas, usuarios y vinculación con WinDev, aun con SES Compras detenido.
- Parámetros y mantenimiento se delegan en SES Compras; si no está disponible, se informa.
- Docker Compose agrega el servicio opcional `ses-central`. Sin migraciones.
- Auditoría de Codex favorable y **validación funcional aprobada en VirtualBox**.
- **Limitaciones:** mismo paquete e imagen para ambos, una sola instancia comercial y sin publicación de Central por Cloudflare.

## Mantenimiento seguro por empresa, etapa 4 — 14/12/2026

**Etapa finalizada: 4A a 4D implementadas, probadas y auditadas, y validación funcional 4E satisfactoria en VirtualBox** (`bd5586b`, con acceso por Cloudflare). Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 19.

- El Supervisor anuncia el mantenimiento de una empresa (o de todas) con 5 o 10 minutos, espera las peticiones en curso, confirma, actualiza con los scripts y habilita.
- El backend bloquea las peticiones nuevas y los ingresos; las demás empresas siguen operando y el bloqueo se conserva ante reinicios.
- Al habilitar se cierran las sesiones de la empresa y se liberan sus reservas de factura.
- **Requiere migrar `ses_global`** antes de arrancar esta versión.
- **Auditoría de Codex.** Primer dictamen NO APTO por tres defectos (empaquetado, ingreso concurrente con el anuncio y habilitaciones simultáneas), corregidos; dictamen final **APTO PARA COMMIT**.
- **Corrección durante la validación (`bd5586b`).** El control de estado `/api/status`, consultado por el `HEALTHCHECK` y el frontend, mantenía abierta una conexión a la base de `DATABASE_URL` e impedía respaldar esa empresa con SES en ejecución. Ahora comprueba sobre `ses_global`, con el mismo contrato; en la VM quedaron cero conexiones y el respaldo fue satisfactorio.
- **No ejercitado en VirtualBox:** restaurar ni actualizar bases empresariales con SES en ejecución.
- **Pendientes:** arrastre de `IDExternal` en el GroupWare de WinDev, prioritario antes de producción, y título del botón **Confirmar**.

## Registro del modelo de IA en la consulta económica operativa — 14/12/2026

- El log informaba `gpt-6-astra` (modelo de la IA contextual) aunque la consulta usaba `gpt-6.1-terra` con razonamiento `low`, verificado en PostgreSQL.
- Ahora registra el modelo que respondió (o el solicitado si falla) y, cuando el proveedor los devuelve, tokens e identificador de la petición.
- Sin cambios en el modelo, el razonamiento, los prompts ni el comportamiento de la interpretación; las consultas experimentales no cambian.
- Pruebas relacionadas 101/101, sin llamadas reales a la IA. La VM sigue en `460c6cf`: se incorpora en la próxima actualización.

## Agotamiento del pool de conexiones en la confirmación de matching — 14/12/2026

**Cerrado: validado en simulación y en VirtualBox** (commit `460c6cf`). Documento 11, sección 28.

- Cola en memoria por empresa y documento antes de abrir la transacción de reserva.
- Las confirmaciones de una factura pasan de a una, en orden de llegada.
- Hasta 2 confirmaciones protegidas simultáneas por empresa.
- Sin cambios en el frontend, los límites de conexiones, los timeouts ni el aprendizaje.
- **Validación real (14/12/2026).** VM actualizada de `ba44f98-sin-commit` a `460c6cf`; WineRod completó Review e hidratación sin errores de pool, reanudando con cuatro renglones ya guardados en Matching. Toda la prueba fue por `https://pruebas.ses-erp.com`; interpretación económica en 49.934 ms, sin error 524. No se registró la factura.

## Publicación por Cloudflare Tunnel, paso 3 — 13/12/2026

**Validado en VirtualBox el 14/12/2026, con pendientes.** Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 18.11. Sin cambios de código funcional.

- Contenedor `cloudflared` de versión fija bajo el perfil `publicacion`, redes separadas, plantilla del token y guía con Cloudflare Access, regla de limitación y validación.
- Registrada para SES Central la interfaz gráfica de administración de infraestructura, versiones, mantenimiento, respaldos y restauraciones.
- **Validado.** `https://pruebas.ses-erp.com` con Access, HTTPS, sesión y cookie segura, CORS, limitación de intentos (429), redes separadas, recuperación tras reinicio, contingencia local, documentos y captura móvil, OCR real (26,5 s, sin error 524).
- **Pendiente.** PDF cercano a 25 MiB, tiempos de la interpretación económica, imágenes de distinto contenido, token de Access inválido, respuesta CORS 500 y clave administrativa de PostgreSQL (Roadmap 20).
- **Incidencia observada.** Agotamiento del pool de conexiones de Prisma con un operador durante Preparación y Matching (corrección posterior en la entrada del 14/12/2026).

## Respaldo de documentos y mantenimiento con Docker, paso 2 — 12/12/2026

**Implementado y validado en VirtualBox (13/12/2026).** Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 18.10.

- **Cambio.** El respaldo de una empresa incluye sus PDF, verificados por SHA-256; la restauración sólo agrega los que faltan y no restaura ante un PDF distinto. Script `respaldar.mjs` y servicio `mantenimiento` en Compose.
- **Pruebas locales.** `actualizacionBases.test.mjs` 27/27 sobre bases descartables.
- **Validación práctica A-G.** Imagen `ba44f98-sin-commit`; respaldo a pedido con PDF, aislamiento de respaldos, rechazo ante PDF ausente o alterado, recuperación de un documento eliminado, actualización con migración descartable, detección por la imagen anterior y restauración de empresa y `ses_global`.
- **Incidencias.** `respaldar.mjs` no admite `--help`; `--confirm-respaldo` sólo el nombre del archivo; clave administrativa codificada en `SES_PG_ADMIN_URL`; la incompatibilidad estructural no bloquea el arranque de SES.
- **Límites y pendiente.** No restaura HFSQL; volver de imagen no restaura datos. Antes de producción: respaldos externos, automatización, rotación y recuperación en otro VPS (Roadmap 18).

## Despliegue con Docker Compose, paso 1 — 12/12/2026

**Validado funcionalmente en Ubuntu VirtualBox, con pendientes.** Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 18.9. Sin cambios de código funcional.

- **Cambio.** `despliegue/Dockerfile`, `compose.yaml`, `.dockerignore`, plantillas de configuración e `INSTALACION-DOCKER.md`; `.gitattributes` para fin de línea LF. Imagen de SES construida desde el paquete existente, PostgreSQL 17 y SES ESTABLE; configuración, datos y documentos fuera de la imagen. La instalación tradicional no cambia.
- **Validado.** Docker 29.10.2 y Compose 5.8.1; imagen `5337848-sin-commit`; migraciones (3 globales, 18 empresariales), parámetros, Supervisor, empresa, administrador, WinDev, carga y visualización de JPEG y PDF, persistencia tras `down` y `up -d`, ejecución sin root.
- **Pendiente.** Archivos cercanos a los límites, captura móvil, OCR real, bloqueo de rutas de laboratorio y persistencia del parámetro de OCR.

## Actualización de dependencias productivas del backend — 11/12/2026

Corrección de las vulnerabilidades de `npm audit --omit=dev` posteriores al paquete `b6ce444` (pendiente 9 del [Roadmap](Roadmap.md)), previa a publicar SES. **Sólo cambia `backend/package-lock.json`; `package.json` queda intacto.**

- **Actualizadas dentro de sus rangos (7).** `body-parser` 2.2.2 → 2.4.0, `multer` 2.2.0 → 2.5.0, `proxy-addr` 2.0.7 → 2.0.8, `qs` 6.15.2 → 6.17.2, `fast-uri` 3.1.6 → 3.1.9, `cross-spawn` 7.0.6 → 7.1.2 y `sharp` 0.35.4 → 0.35.6 (con sus binarios `@img/*` y libvips 1.3.5). Cambios transitivos incidentales: `iconv-lite`, `semver` y `tslib`; `multer` 2.5.0 deja de depender de `concat-stream` y paquetes asociados.
- **Evaluación de riesgo.** Alcanzables en SES: `body-parser` (se aplica antes de autenticar) y `multer` (rutas autenticadas de carga de documentos y captura móvil). Sin ruta de explotación en el código actual: `proxy-addr` (no hay `trust proxy` ni uso de IP), `cross-spawn` (fallas de Windows), `fast-uri` (sólo esquemas propios de `ajv`) y `qs` (sin `urlencoded` ni query extendida). `sharp`: exposición mínima (imágenes de operadores autenticados).
- **`undici` se mantiene fijado en 7.24.4, a propósito.** Las fallas que informa `npm audit` corresponden a funciones que SES no usa (proxy, caché, cookies, WebSocket, EventSource, interceptores de reintento y descompresión, TLS personalizado); sólo se usa `Agent` y `fetch` hacia OpenAI. Subirlo exige editar `package.json` (está fijado exacto desde `eb115e6` por los timeouts de transporte, `headersTimeout` y `bodyTimeout`) y validarlo con una llamada real. Queda como única vulnerabilidad de `npm audit --omit=dev`.
- **Compatibilidad con `multer` 2.5.0.** Ahora `parts` (también `fileSize` y `fieldSize`) es el máximo admitido, no el valor que dispara el rechazo. Se mantiene `CAPTURA_MOVIL_LIMITE_PARTES = 12` (sin cambio funcional; `fields` y `files` siguen acotando) y se corrigieron el comentario de `capturaMovilUpload.js` y la prueba de exceso de partes de `capturaMovilUpload.test.mjs`. Con el middleware real, cinco casos de captura dieron resultados idénticos con 2.2.0 y 2.5.0.
- **Pruebas locales (sin `.env`, sin bases ni OpenAI).** 12 archivos del backend (carga y captura móvil, rutas y controlador de documentos, `sharp`, autenticación, CORS, protección dev/prod, circuito operativo, esquemas `ajv`, IA contextual): 132/132 antes y 132/132 después, idénticas caso por caso. `npm audit --omit=dev`: sólo `undici`.
- **No validado.** La subida de PDF e imágenes desde el navegador con las versiones nuevas (pendiente 16 del Roadmap), la suite completa del backend y pruebas contra PostgreSQL real. No se generó paquete productivo: el VPS sigue con `b6ce444`, con las ocho vulnerabilidades, hasta que se despliegue con Docker.

## Actualización por empresa y restauración — etapa 2 del despliegue — 10/12/2026

**Etapa 2 finalizada dentro del alcance validado con `b6ce444`.** Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 18.8.

- **Cambio.** `backend/src/services/actualizacionBasesService.js` y los scripts `actualizarEmpresa.mjs`, `actualizarGlobal.mjs` y `restaurarBase.mjs` (incluidos en el empaquetador). Respaldo previo obligatorio (`pg_dump` verificado, manifiesto con SHA-256), migraciones de Prisma, inicialización de parámetros sin modificar valores existentes, protección por conexiones activas y restauración manual por base nueva y renombrado (la anterior se conserva como `<base>_previa_<fecha>`; usa `SES_PG_ADMIN_URL`), con verificación de destino único. `construirDatabaseUrl` pasó a exportarse. Configuración nueva: `SES_BACKUP_DIR` (y `SES_PG_BIN_DIR` opcional); procedimiento en `despliegue/INSTALACION.md`, sección 9. Sin cambios de esquema, tablas ni comportamiento de SES en ejecución.
- **Pruebas automatizadas locales.** `actualizacionBases.test.mjs` 21/21 (9 unitarias, 12 de integración) sobre bases descartables, incluida la restauración tras una migración que crea una tabla y otra que falla; comprobación aparte con un rol sin superusuario.
- **Pruebas manuales en Ubuntu.** Instalación de `b6ce444` en Ubuntu Server 24.04.5 y PostgreSQL 17.12, generación de ambos clientes Prisma, planes `SIN_CAMBIOS`, actualización y restauración empresariales, conservación de la base anterior y arranque con continuidad de sesión. Sin cambios de código durante el ensayo.
- **Sin probar en Ubuntu.** Migraciones estructurales pendientes, restauración global efectiva y operación con bases grandes.
- **Limitaciones.** SES detenido para todas las empresas; los PDF no se respaldan; la restauración no recupera HFSQL ni archivos externos.

## Validación en Ubuntu — etapa 1B del despliegue — 10/12/2026

**Ejecutada con pruebas manuales; validación funcional satisfactoria, HTTPS con autenticación completa pendiente.** Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), secciones 18.3 a 18.7.

- **Entorno.** VirtualBox, Ubuntu Server 24.04.5 LTS, Node.js 24.24.0, npm 11.21.3, PostgreSQL 17.12; paquete del commit `34bf206` (sin `--sin-commit`); bases descartables `ses_global` y `compras_prueba` creadas con las migraciones; WebDev en Windows.
- **Validado.** Instalación y clientes Prisma, `sharp` y `argon2` en Linux, migraciones, parámetros, arranque productivo, Supervisor, empresa y administrador, vinculación con WinDev, proveedores y artículos, ingreso de comprobante sin registrarlo, JPEG a PDF con almacenamiento externo, recarga de rutas y sesión, laboratorios ocultos (seis endpoints 404; ruta operativa 401 sin sesión).
- **Hallazgos.** El Supervisor lo crea la migración base (el SQL 003 duplica y falla); la URL base de WinDev va sin `/apicompras`; `IDExternal` duplicado en el Groupware nativo de WinDev (corregido sólo el dato de prueba; causa pendiente); procedimiento de instalación documentado.
- **HTTPS (parcial).** Cloudflare Quick Tunnel: conectividad, frontend y autenticación de Cloudflare correctos, pero `POST /api/auth/identificar` dio 401 `Unauthorized` (causa sin confirmar); se descartó esa modalidad y se restauró `localhost`. Pendiente el túnel definitivo.
- **No probado.** OCR con IA (sin clave de OpenAI), registración definitiva, ejecución como servicio, respaldo y restauración.
- **Documentación.** Se actualizaron `despliegue/INSTALACION.md`, documento 10, Roadmap (pendientes 10 a 14 de infraestructura), Continuidad y Estado Actual. **Sin cambios de código**, de dependencias ni de comportamiento; sin commit, etiquetas ni push al registrar esta entrada.

## Paquete de producción — etapa 1A del despliegue — 09/12/2026

**Terminada, validada sólo en local (Windows).** Secuencia de seis etapas y estado en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 18. Próximo paso: etapa 1B, validación en Linux (sin autorizar).

- **Cambio.** `scripts/prepararPaquete.mjs` arma un paquete identificable (`VERSION.json`, etiqueta Git o hash) con el backend, Prisma, el frontend compilado en modo producción y sólo los 18 archivos de `scripts/experimentos` que el backend importa; `backend/scripts/iniciarProduccion.mjs` lo arranca con `NODE_ENV=production`, sin migraciones ni inicialización de parámetros; Express sirve el frontend y la API en un único origen (`frontendEstatico.js`, sólo en producción); instrucciones y plantilla de configuración en `despliegue/`.
- **Tras la auditoría de Codex (NO APTO inicial).** Se acotó el contenido del paquete (de 59 a 18 archivos de `experimentos`), el empaquetador quedó bajo control de cambios, los datos de facturas reales (`casosHidratacionLaboratorio2.mjs`, `identidadLaboratorio2Lincoln.mjs`) se cargan sólo en desarrollo y la página `/ui` existe sólo en DEV. Sin cambios en esquema, validador ni prompts operativos (31 huellas idénticas); `.gitignore` con las excepciones de los dos archivos nuevos.
- **Pruebas locales (bases descartables).** Servidor del paquete 22/22; prueba integral de la Etapa 8 en producción 14/14; pruebas focalizadas de laboratorios: backend 497 = 493 aprobadas + 3 fallidas + 1 omitida y frontend 209 = 208 + 1, con los mismos fallos antes y después (los 3 del backend, en `laboratorio2RevisionConfirmada.test.mjs` por 401 de operador, no figuran entre los 5 conocidos y no se analizaron); 73/73 de las pruebas que leen el enrutador.
- **No validado.** Linux (dependencias nativas, versión de Node, permisos, servicio, HTTPS), OCR, IA y registración desde el paquete.
- **Sin cambios** de dependencias (las vulnerabilidades npm quedaron agendadas en el Roadmap) ni de comportamiento operativo o comercial; sin etiquetas ni push.

## Acceso desde Gestión Ventas — I7 y cierre del proyecto de identidad — 08/12/2026

**Cerrada** ([documento 12](../01-Backend/12-Identidad-y-Vinculacion-de-Usuarios.md), 12.16). Con ella quedan cerradas I1 a I7 y el proyecto de identidad y vinculación de usuarios.

- **Cambio** (Gestión Ventas, WinDev 25, implementado por el propietario; fuera de este repositorio). Botón «Ir a Web Compras» en la pestaña Compras, que abre en el navegador predeterminado la dirección del parámetro `SESCompras_URL`. Sin autenticación automática ni transferencia de credenciales.
- **Pruebas.** Satisfactorias según el propietario, con `http://localhost:4174`.
- **Pendiente para el despliegue.** Configurar la URL oficial y proteger la API WinDev antes de exponerla fuera de la red local.

## Usuario vinculado en las registraciones — I6 — 08/12/2026

**Cerrada funcionalmente** ([documento 12](../01-Backend/12-Identidad-y-Vinculacion-de-Usuarios.md), 12.15).

- **Cambio.** Comprobantes y remitos envían a WinDev el número y «Apellido, Nombre» (hasta 50 caracteres) del usuario vinculado, y guardan ese número en `usuario_id`. Sin vínculo no se registra.
- **Pruebas.** WinDev simulado y bases descartables: 130/130 focalizadas, 2/2 de aislamiento y 14/14 integrales. Prueba real del propietario: un remito y una factura con `usuarioID` 2 y «De anton, Diego» en `StockMov`, coincidentes en PostgreSQL.
- **Sin cambios** en la API WebDev, el frontend, el esquema ni los registros anteriores.

## Remitos: actualización de stock obligatoria — 08/12/2026

Defectos **preexistentes**, detectados durante la prueba funcional de I6 ([documento 12](../01-Backend/12-Identidad-y-Vinculacion-de-Usuarios.md), 12.15).

- **Pantalla.** Los remitos ya no muestran «Confirmar sin actualizar stock».
- **Backend.** Un remito con `actualizar_stock` en `false` o sin el campo se rechaza con `400`, sin persistir.

## Validación del vínculo al iniciar sesión — I5 — 08/12/2026

**Cerrada funcionalmente** por el propietario ([documento 12](../01-Backend/12-Identidad-y-Vinculacion-de-Usuarios.md), 12.14).

- **Cambio.** Salvo `ADMIN_SES`, el ingreso exige un vínculo coincidente en SES y WinDev; si falta, no coincide o WinDev no responde, se rechaza con el motivo.
- **Pruebas.** WinDev simulado: 83/83 focalizadas y 14/14 integrales sobre bases descartables. Prueba real del propietario: ingreso correcto, rechazo por falta de vínculo, por falta de coincidencia y por WinDev sin respuesta, e ingreso de `ADMIN_SES` en ese caso.
- **Datos.** Se retiró el identificador ficticio `SES-USER-001` del usuario WinDev 1.

## Vinculación de usuarios en SES — I3 e I4 — 08/12/2026

**Cerradas funcionalmente** por el propietario ([documento 12](../01-Backend/12-Identidad-y-Vinculacion-de-Usuarios.md), 12.12 y 12.13). I5 a I7 pendientes.

- **Cambio.** `ses_usuarios` suma identificador WinDev, apellido y nombre; el alta exige elegir un usuario WinDev y activa sólo con el vínculo verificado; se puede cambiar, reintentar y desvincular desde las dos administraciones. Contratos en [API REST](../01-Backend/03-API-REST.md).
- **Pruebas.** WinDev simulado (84/84), base descartable, compilación del frontend y prueba real del propietario: alta, cambio, desactivación y desvinculación.
- **Migración.** `ses_global` migrada con respaldo verificado; ninguna base empresarial.
- **Pendiente.** Proteger el acceso a la API WinDev antes de exponerla fuera de la red local (documento 12, 4.4).

## API WinDev de usuarios — I2 — 08/12/2026

**Etapa terminada** por el propietario ([documento 12](../01-Backend/12-Identidad-y-Vinculacion-de-Usuarios.md), 12.11). Los cambios están en el proyecto WebDev, fuera de este repositorio, y desplegados en la API local; en este repositorio sólo cambió documentación. I3 a I7 pendientes.

- **Cambio.** La consulta de usuarios devuelve cada usuario una vez, también sin grupo; `vincular` sólo acepta UUID y no reemplaza ni duplica; nuevo `desvincular`; bloqueo de `GPU_WebUser` con rechazo inmediato; validación del cuerpo. Contratos definitivos en [API REST](../01-Backend/03-API-REST.md).
- **Pruebas.** Con datos ficticios sobre la API local: bloqueo, idempotencia, concurrencia, 20 cuerpos por endpoint y regresión de los `GET` que consume SES. Los datos quedaron como al inicio; `SES-USER-001` no se modificó.
- **Limitaciones aceptadas.** El analizador JSON de WebDev 25 tolera una coma sobrante (y procesa la solicitud); una raíz que no es objeto se informa como error inesperado.
- **Sin verificar.** Entre otros, bloqueo frente a Gestión Ventas, usuarios con varios grupos y los `POST` comerciales con la biblioteca nueva (documento 12, 12.11).
- **Documentación.** Nuevo [documento 13](../01-Backend/13-Metodologia-WebDev25-ComputerUse.md): metodología para modificar la API WebDev mediante Computer Use.

## Identidad del operador — I1 — 07/12/2026

Posterior a la Etapa 8 y separada de ella ([documento 12](../01-Backend/12-Identidad-y-Vinculacion-de-Usuarios.md), 9.2). **Implementada, verificada y cerrada:** auditoría independiente de Codex favorable y aprobación del propietario. I2 a I7 pendientes de implementación.

- **Cambio.** Comprobantes y remitos guardan el UUID del usuario de la sesión (migración aditiva `20261207000000_operador_registro_comprobantes_remitos`). El navegador ya no informa el usuario y WinDev recibe el login y un número fijo.
- **Pruebas.** Bases descartables con WinDev simulado: integral 14/14 (los 11 casos de la Etapa 8 y 3 del operador).
- **Migración de `compras_dev` (autorizada).** Respaldo previo verificado con restauración de ensayo; sólo se aplicó esa migración; sin cambios en los datos existentes (Lincoln idéntica); cliente Prisma regenerado y backend de desarrollo restablecido. Sin registraciones. Ninguna otra base se migró.
- **Antes de producción.** Migrar cada base antes de arrancar el backend nuevo y actualizar el backend antes que el frontend. WinDev todavía no recibe el usuario vinculado y no hubo registraciones reales con operador.
- **Documentación.** Nuevo [documento 12](../01-Backend/12-Identidad-y-Vinculacion-de-Usuarios.md): diseño aprobado de identidad y vinculación de usuarios; la vinculación no está implementada.
- **Auditoría independiente de Codex:** dictamen definitivo **APTO PARA COMMIT**. El primero había sido técnicamente favorable y NO APTO sólo por cuestiones documentales, ya corregidas. Aprobado por el propietario.

## Persistencia operativa en PostgreSQL — Etapa 8 (Validación integral) — 07/12/2026

Sobre HEAD `6cd7885` ([documento 11](../01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), sección 27). Validación **cerrada definitivamente** (07/12/2026): auditoría independiente de Codex favorable (**APTO PARA COMMIT**) y aprobación del propietario; con ella queda cerrada la consolidación. Sin cambios de código productivo ni de esquema.

- **Pruebas nuevas.** `backend/tests/consolidacionE2EPostgresReal.test.mjs` y sus ayudas: dos procesos, dos empresas, fallos inducidos, registración, reinicio, producción y coexistencia de versiones, con bases descartables y servicios simulados (11/11).
- **Suites completas.** Frontend 1403/1404 («Nanni» preexistente); backend 2693 aprobadas, 124 omitidas y 11 fallos (8 por bases deliberadamente inalcanzables, 2 preexistentes y 1 prueba de inventario desactualizada desde la Etapa 7).
- **Pruebas funcionales del propietario.** Reanudación de Trafigura A 1111-00197635 y Lincoln A 0004-00254179 aprobada, sin OCR, Terra ni registración.
- **Documentación.** Corregidas las referencias a ejecuciones y confirmaciones operativas en archivos.
- **Corrección autorizada.** `pieV2R1CEscritores.test.mjs` contempla el escritor de la Etapa 7 sin quitarlo del control (20/20; relacionadas 256/256 y 76/76; sin repetir suites completas).
- **Hallazgo separado (sólo diagnóstico).** La registración identifica a todo operador como `1` / «Operador» (documento 11, 27.8). Es ajeno a la persistencia y no se corrige en esta etapa.
- **Despliegue.** Registrado en el documento 10 que debe incluir las dependencias de `backend/scripts/experimentos`.
- **Limitaciones y pendientes.** No hubo registración real con WinDev/HFSQL después de la consolidación ([documento 11](../01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), 27.5). La sucursal en remitos quedó registrada como pendiente, sin cambios de implementación.
- **Auditoría independiente de Codex:** dictamen definitivo **APTO PARA COMMIT**. El primero había sido técnicamente favorable y NO APTO sólo por cuestiones documentales, ya corregidas. El propietario aprobó el cierre de la Etapa 8.

## Persistencia operativa en PostgreSQL — Etapa 7 (Reanudación de documentos históricos) — 07/12/2026

Sobre HEAD `4bc5a2e` ([documento 11](../01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), secciones 6 y 26). **Implementada, auditada y versionada en `6cd7885`.**

- **Cambio.** El destino del botón habitual de la bandeja lo decide la ejecución operativa vigente en PostgreSQL: sin ejecución, Preparación (cualesquiera sean los indicadores de `datos_json`); con ejecución, Revisión; con la confirmación ligada a esa ejecución y el documento confirmado, ingreso; sin lectura de archivos ni de circuitos históricos. Antes, los indicadores de Review V2 y del Laboratorio 2 histórico llevaban a sus pantallas.
- **Correcciones posteriores.** La bandeja muestra «Datos extraídos» y un único botón «Continuar»; la ruta histórica `/documentos-compras/:id/ingresar` existe sólo en DEV. Pruebas focalizadas 147/147.
- **Alcance.** Navegación y textos de la bandeja en el frontend, y en el backend la confirmación de la Revisión operativa y el registro; sin cambios en Prisma, migraciones, contratos, laboratorios ni datos.
- **Pruebas de Claude (previas a las correcciones posteriores).** Frontend completo 1402/1403 («Nanni» preexistente), compilación correcta, backend relacionado 146/146 y PostgreSQL real sobre bases descartables 48/48.
- **Corrección de correspondencia (autorizada tras reconsiderar el pendiente).** Una nueva confirmación económica operativa anula en la misma transacción la confirmación documental anterior, y el registro exige `resultadoRevision` en documentos v2. Sin tablas ni migraciones; la alternativa A no se implementó. Pruebas focalizadas y PostgreSQL descartable 52/52 (documento 11, sección 26.5).
- **Auditoría independiente de Codex.** Implementación técnicamente apta, sin defectos funcionales bloqueantes; alternativa B aprobada; atomicidad, rollback, pérdida de reserva, reconfirmación, protección del registro y reanudación verificados; backend 34/34, frontend 16/16 y PostgreSQL real 4/4; limitaciones no bloqueantes. El primer dictamen (NO APTO PARA COMMIT) se debió sólo a documentación desactualizada. Etapa 8: única restante, sin autorización.
- **Limitaciones y hallazgos menores.** Documentos históricos con pie V2 o formato v1 sin mecanismo de compatibilidad; ver el documento 11, secciones 26.4 y 26.6.

## Persistencia operativa en PostgreSQL — Etapa 6 (Protección DEV/PROD) — 07/12/2026

Sobre HEAD `e32367c` ([documento 11](../01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), secciones 11 y 25). **Implementada, auditada, aprobada y versionada en `4bc5a2e`**.

- **Protección.** En producción, Laboratorio IA, Laboratorio 2 y Review V2 quedan bloqueados (botones, pantallas, URLs directas y endpoints: 404 en 20 rutas de laboratorios y 11 exclusivas de Review V2), preservando las rutas compartidas del circuito operativo y las barreras de autenticación, empresa, OCR y reservas. Ninguna bandera experimental habilita nada en producción.
- **Circuito operativo.** OCR y Terra operativa no dependen de las banderas experimentales. NuevoComprobante dice «Volver a Documentos de Compras» cuando el regreso lleva a la bandeja.
- **Sin cambios.** Persistencia, Prisma, migraciones, contratos económicos y parametrización; sin nuevas regresiones operativas.
- **Auditoría independiente.** Auditoría independiente de Codex: backend focalizado 34/34, frontend focalizado 64/64, build de producción con las banderas experimentales activadas aprobado y reproducción aislada en producción 4/6 (dos fallos, en `circuitoOperativoSinLaboratorio` y `laboratorio2HidratacionGuardada` según confirmó Codex, por expectativas experimentales incompatibles con producción; no bloqueantes); dictamen **APTO PARA CIERRE DOCUMENTAL**.
- **Pruebas de Claude (implementación y autoauditoría; no ejecutadas por Codex).** Backend completo 2806 (2695 aprobadas, 109 omitidas, 2 fallos preexistentes; excluidas las tres de aislamiento PostgreSQL real y los dos tests experimentales sin versionar); frontend completo 1400/1401 («Nanni»); 33 suites operativas con producción forzada 502 (492 aprobadas, 8 omitidas, 2 fallos en `circuitoOperativoSinLaboratorio` y `laboratorio2HidratacionGuardada`, que esperan comportamiento experimental cerrado en producción).
- **Despliegue.** ESTABLE y PILOTO (productivo, no es DEV) deben ejecutar el backend con `NODE_ENV=production` y compilar el frontend en modo producción (`import.meta.env.DEV === false`); el despliegue deberá garantizarlo ([documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 3), sin mecanismos diseñados ni implementados todavía.
- **Deudas y límites.** Seis fallos preexistentes fuera del alcance; `laboratorio2HidratacionGuardada.test.mjs` no es hermética (depende de la configuración ambiental del laboratorio; preexistente, no bloqueante); Review V2 ya no es una alternativa manual en producción.
- **Próximas etapas, sin autorizar.** 7 (reanudación de documentos históricos) y 8 (validación integral E2E).

## Persistencia operativa en PostgreSQL — Etapa 5 — 06/12/2026

Eliminación de dependencias operativas de los laboratorios ([documento 11](../01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), secciones 23 y 24), sobre HEAD `d0b8e34`, con el alcance redefinido y la alternativa C aprobada por el propietario. **Implementada y auditada satisfactoriamente en sus aspectos funcionales por Codex** (sin hallazgos críticos, altos ni medios; sin regresiones nuevas); **definitivamente aprobada y versionada en `e32367c`**.

- **Qué se agregó.** Lectura operativa de presentaciones `GET /api/matching-operativo/documentos/:id/presentaciones` (sólo PostgreSQL); la ruta de presentaciones del Laboratorio IA pasa a ser exclusivamente experimental (archivos) y deja de estar exenta de la bandera; `hidratacion-compacta` sin familia con el laboratorio deshabilitado ya no se sustituye por la ejecución operativa (404 `LABO2_HIDRATACION_SIN_EJECUCION`); `usePreparacionFactura.js` lee con `obtenerPresentacionesOperativas`.
- **Alternativa C.** El Review experimental termina en la confirmación experimental (archivo JSON): ya no invoca `confirmar-revision`, no genera mappings ni aprendizaje empresarial y no navega al Ingreso; la URL directa `/labo-2/ingreso` redirige al Review (el componente histórico se conserva sin ruta). La consulta experimental con `FISCAL_AUTONOMA_SIN_PACK_1` sólo lee el matching operativo.
- **Decisiones registradas.** Laboratorio IA deprecado; Laboratorio 2 conservado para investigación; persistencia experimental en JSON (resultados descartables, sin tablas experimentales ni migración); servicios compartidos y contratos operativos preservados.
- **Pruebas y simulador.** Recuperados los 22 fallos de frontend de categoría B (`revisionFacturaOperativa` 2, `erroresDominioHttp` 1, `aislamientoEjecucionesOperativas` 4, `laboratorioDeshabilitadoHttp` 15) sin debilitarlos; pruebas nuevas `independenciaLaboratoriosEtapa5` y `consultaExperimentalFamiliaOperativaEtapa5`; simulador manual adaptado y verificado por HTTP.
- **Resultados de la auditoría independiente.** Backend focalizado 44/44; frontend focalizado ampliado 115/115; cuatro suites de la deuda 53/53; backend completo 2859 pruebas (2745 aprobadas, 109 omitidas, **5 fallos preexistentes**: guard de nombres de proveedor, `contingenciaReview` y tres de aislamiento PostgreSQL real); frontend completo 1399/1400 (**«Nanni» preexistente**, reproducido sobre una exportación aislada de HEAD `d0b8e34`). Ninguno se incorpora al alcance.
- **Sin cambios.** Prisma y migraciones, prompts, esquemas y algoritmos económicos, ruta común `confirmar-revision`, NuevoComprobante y circuito operativo; no se crearon tablas experimentales ni se migraron archivos; los dos tests experimentales sin versionar no se tocaron.
- **Límites y próximas etapas.** El backend no distingue quién invoca `confirmar-revision`; la protección efectiva de las rutas experimentales corresponde a la **Etapa 6 (Protección DEV/PROD)**, que debe verificar que «Laboratorio IA» y «Review V2 experimental» estén sólo en DEV, en frontend y en backend. La Etapa 6 se implementó después (ver su entrada).

## Persistencia operativa en PostgreSQL — Prueba funcional intermedia — 06/12/2026

Prueba manual del propietario con servicios reales sobre `compras_dev` (Puma 7 y 50; respaldo previo; migración `20261204000000_persistencia_operativa_postgresql` aplicada, 17/17) con la Factura A 0004-00254179 de Lincoln Refrescos, sobre HEAD `92eff67` ([documento 11](../01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), sección 22).

- **Resultado.** **Aprobada**, sin regresiones funcionales ni defectos de persistencia: OCR, matching automático de 11/11 renglones persistido en PostgreSQL, consulta real a Terra SIN_PACK (una única ejecución COMPLETADA, 18.609 tokens, costo estimado USD 0,0432), confirmación de Review persistida en el JSONB de la ejecución e hidratación correcta de NuevoComprobante (total $175.568,63, diferencia $0,00). Codex verificó de forma independiente la persistencia y la ausencia de escrituras nuevas en archivos JSON operativos.
- **No probado.** Registración definitiva, integración WinDev, reanudación del documento y validación integral de la Etapa 8.
- **Recordatorio para la Etapa 6.** Verificar que «Laboratorio IA» y «Review V2 experimental» estén disponibles exclusivamente en DEV (visibilidad en el frontend y protección de las rutas backend); cumplido después en la Etapa 6.
- **Sin cambios.** Deuda de los 22 fallos de frontend y del simulador manual conservada; migración aplicada sólo en `compras_dev`; **Etapa 5: posteriormente redefinida, implementada y auditada (ver entrada de la Etapa 5).**

## Persistencia operativa en PostgreSQL — Etapa 4 — 06/12/2026

Implementación autorizada de la Etapa 4 ([documento 11](../01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), secciones 14 y 21), sobre el commit `eba1bc3`.

- **Qué se agregó.** La confirmación de Review operativa se persiste dentro del JSONB de la ejecución económica en PostgreSQL (la ejecución sigue COMPLETADA y conserva su contenido económico), con la selección de la ejecución vigente y la escritura bajo la misma reserva y el mismo `tx`. Contratos económicos y de hidratación de NuevoComprobante sin cambios.
- **Ruta operativa independiente.** `PUT /api/matching-operativo/documentos/:id/ejecuciones/:ejecucionId/confirmacion-review` (origen operativo fijado por su controlador); la ruta compartida del Laboratorio 2 queda exclusivamente experimental. Adaptación mínima autorizada del frontend (`confirmarRevisionOperativa`, `useRevisionFactura.js`).
- **Auditoría independiente de Codex.** Dos impedimentos (frontera operativa/experimental dependiente de la ubicación del UUID; verificación posterior que sólo comparaba la marca temporal), corregidos: origen fijado por el backend y comparación completa de la confirmación, con conservación de la confirmación previa ante rollback silencioso. Revalidación: APTO PARA COMMIT.
- **Pruebas.** 42/42 backend focalizadas, 9/9 sobre PostgreSQL real y 12/12 frontend focalizadas; cinco fallos generales del backend preexistentes, ajenos.
- **Deuda registrada.** 22 fallos de frontend (categoría B: pruebas y simuladores de la arquitectura anterior; `revisionFacturaOperativa` 2, `erroresDominioHttp` 1, `aislamientoEjecucionesOperativas` 4, `laboratorioDeshabilitadoHttp` 15) y el simulador manual `servidor.mjs` sin la nueva ruta; a adecuar al finalizar la Etapa 5 (a la Etapa 6 sólo lo específico de DEV/PROD). Sin eliminar ni debilitar pruebas.
- **Sin cambios / limitaciones.** Migración no aplicada a las bases empresariales existentes; limitaciones experimentales pendientes de la Etapa 5; los dos tests experimentales sin versionar no se tocaron. El propietario evaluará una prueba funcional intermedia sobre una base de desarrollo antes de la Etapa 5 (la migración y la prueba requieren autorización separada). **Etapa 5: siguiente tarea, aún no autorizada.**

## Persistencia operativa en PostgreSQL — Etapa 3 — 05/12/2026

Implementación autorizada de la Etapa 3 ([documento 11](../01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), secciones 14 y 20), sobre el commit `cf7a83a`.

- **Qué se agregó.** Las ejecuciones económicas operativas de Terra se persisten exclusivamente en PostgreSQL (sin doble escritura ni fallback a archivos), con historial completo, solicitudes, respuestas, versiones, métricas, costos y errores. Ciclo INICIADA → COMPLETADA/FALLIDA: la INICIADA se confirma antes de llamar a Terra, sin transacciones abiertas durante la consulta externa, y la reserva se revalida antes de persistir el resultado.
- **Rollback silencioso de Prisma 5.22.** Se detecta releyendo tras el commit (INICIADA y resultado); no se entrega un resultado cuya persistencia no se comprobó.
- **Auditoría independiente de Codex.** Un único impedimento (el tratamiento de errores podía sobrescribir con FALLIDA una COMPLETADA si fallaba sólo la relectura posterior), corregido: FALLIDA sólo modifica una ejecución aún INICIADA, comprobado bajo bloqueo de fila y reserva vigente; con regresiones unitaria y sobre PostgreSQL real. Revalidación: APTO PARA COMMIT.
- **Pruebas.** 41 locales y 9 sobre PostgreSQL real: 50 de 50 aprobadas, en bases descartables y con servicios externos simulados.
- **Limitaciones aceptadas.** Confirmación de Review y `evaluar` siguen en archivos hasta la Etapa 4; listados y lecturas experimentales y el GET compartido de presentaciones, hasta la Etapa 5; el circuito completo aún no es probable E2E sobre las bases existentes.
- **Sin cambios / limitaciones.** Migración no aplicada a las bases empresariales existentes; cinco fallos generales preexistentes, ajenos; los dos tests experimentales sin versionar no se tocaron. **Etapa 4: siguiente tarea, aún no autorizada.**

## Persistencia operativa en PostgreSQL — Etapa 2 — 05/12/2026

Implementación autorizada de la Etapa 2 ([documento 11](../01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), secciones 14 y 19), sobre el commit `e34832e`.

- **Qué se agregó.** Matching operativo por documento persistido exclusivamente en PostgreSQL (sin doble escritura ni fallback a archivos), mediante un almacén PostgreSQL intercambiable del servicio de presentaciones; `conReservaVigente` entrega el `tx` de la reserva y la escritura final del matching lo usa. Se conserva la secuencia HFSQL → aprendizaje → matching con sus efectos parciales. El gate previo a Terra, Preparación y la hidratación de la familia operativa leen PostgreSQL.
- **Verificación posterior al commit.** Prisma 5.22 no informa un commit revertido por una excepción de un disparador diferido; tras la sección protegida se relee el matching y sólo se declara GUARDADO si está confirmado, es del artículo y está vigente.
- **Auditoría independiente de Codex.** Un único impedimento (la relectura no exigía vigencia, de modo que un matching anterior del mismo artículo con evidencia invalidada se aceptaba), corregido con regresiones unitaria y sobre PostgreSQL real. Revalidación: APTO PARA COMMIT.
- **Pruebas.** 101 unitarias y de reservas y 13 sobre PostgreSQL real: 114 de 114 aprobadas, en bases descartables y con HFSQL/WebDev simulados.
- **Limitación aceptada hasta la Etapa 5.** La ruta GET compartida de presentaciones consulta el PostgreSQL operativo mientras las escrituras experimentales siguen en archivos.
- **Sin cambios / limitaciones.** Migración no aplicada a las bases empresariales existentes; repositorio de ejecuciones económicas desconectado; cinco fallos generales preexistentes, ajenos; los dos tests experimentales sin versionar no se tocaron. **Etapa 3: siguiente tarea, aún no autorizada.**

## Persistencia operativa en PostgreSQL — Etapa 1 — 05/12/2026

Implementación autorizada de la Etapa 1 del diseño aprobado ([documento 11](../01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), secciones 14 y 18), sobre el commit `7c817dd`.

- **Qué se agregó.** Dos modelos Prisma y la migración aditiva `20261204000000_persistencia_operativa_postgresql` (tablas de matching operativo por documento y de ejecuciones económicas operativas, con JSONB, `Timestamptz(3)`, restricciones de integridad y borrado en cascada), y dos repositorios PostgreSQL independientes (`matchingOperativoRepositorioPg`, `ejecucionesEconomicasOperativasRepositorioPg`).
- **Auditoría independiente de Codex.** Dictamen inicial NO APTO por dos impedimentos de integridad, corregidos: (1) la huella del PDF se deriva de `versiones.pdfSha256` y debe coincidir con `documento.pdf.sha256`, en el repositorio y en restricciones de la base; (2) `contenido` ya no puede sustituir los campos autoritativos de `crear()` (versión, identificador, estado inicial, fechas, empresa y documento). Revalidación puntual: APTO PARA COMMIT.
- **Pruebas.** 9 unitarias y 17 sobre PostgreSQL real, 26 de 26 aprobadas, sólo en bases descartables.
- **Sin cambios / limitaciones.** Los repositorios **no están conectados** al circuito operativo; la migración **no se aplicó** a `compras_dev`, `compras_e2e` ni otras bases existentes; los cinco fallos preexistentes de la suite general, ajenos, no se corrigieron; los dos tests experimentales sin versionar no se tocaron. **Etapa 2: siguiente tarea, aún no autorizada.**

## Parametrización por empresa — reauditoría de Codex y cierre del módulo — 03/12/2026

Sobre las correcciones de la auditoría ([documento 09](../01-Backend/09-Parametrizacion-por-Empresa-y-Despliegue.md), secciones 12.6 y 12.7).

- **Reauditoría independiente de Codex: satisfactoria.** El hallazgo bloqueante quedó resuelto, sin regresiones funcionales ni cambios fuera del alcance; **86 de 86 pruebas focalizadas** favorables.
- **Cierre definitivo del módulo de parametrización por empresa.** Auditoría integral completada, hallazgo bloqueante corregido y reauditoría satisfactoria. Quedan **dos parámetros operativos**: alícuota de IVA predeterminada (Etapa 3.1) y habilitación del OCR (Etapa 3.2).
- **Coherencia documental del documento 09.** Revisión integral de su coherencia temporal: se distinguieron los antecedentes históricos (preservados y marcados) del estado vigente (cabecera, secciones 2.8, 2.9, 2.11, 6, 7, 8 y 9; nueva sección 12.7).
- **Próxima etapa:** diseño del despliegue, el mantenimiento y la actualización segura de versiones (sin autorización de implementar).
- **Sin cambios:** código funcional, bases de datos, fallos de prueba preexistentes y los dos tests experimentales sin versionar.

## Parametrización por empresa — correcciones de la auditoría de Codex — 03/12/2026

Sobre el commit `b3ed757` ([documento 09](../01-Backend/09-Parametrizacion-por-Empresa-y-Despliegue.md), sección 12.6). La auditoría independiente resultó favorable respecto de la infraestructura general de parametrización; identificó un defecto bloqueante y inconsistencias documentales.

- **Defecto corregido.** Con `SES_LABORATORIO_IA_HABILITADO=true` y el OCR deshabilitado, las rutas operativas de `laboratorio-2` (`entrada`, `hidratacion-compacta`, `confirmacion-review`) y `laboratorio-ia` (`contexto`, `presentaciones`) eludían la barrera con una barra final en la URL. Reproducido antes de corregir: además de la barra final eludían la barrera las variantes con mayúsculas (Express 5 no distingue mayúsculas); la doble barra final no la enruta Express. Corrección localizada: los cinco patrones de `OPERATIVAS` toleran la barra final y no distinguen mayúsculas. Con la bandera del laboratorio apagada, esas variantes se tratan ahora como la ruta canónica.
- **Pruebas de regresión.** Tres pruebas HTTP (routers, reservas y `errorHandler` reales; variantes canónicas, con barra final y en mayúsculas; OCR deshabilitado, habilitado y rutas experimentales) y una unitaria. Antes de la corrección fallaban con 30 variantes eludiendo la barrera; después pasan. Intactos: OCR habilitado, rutas experimentales, autenticación, aislamiento multiempresa y reservas.
- **Documentación corregida.** Cabecera y secciones del documento 09 que afirmaban «sólo la Etapa 1», «OCR sin autorización» o «un único parámetro», y el comentario inicial de `catalogoParametros.js`.
- **Sin cambios:** bases existentes, infraestructura, errores de lint preexistentes y los dos tests experimentales sin versionar. **La validación final independiente de Codex sigue pendiente.**

## Parametrización por empresa — Etapa 3.2 (habilitación del OCR) — 03/12/2026

Implementación autorizada sobre el commit `07db3be` ([documento 09](../01-Backend/09-Parametrizacion-por-Empresa-y-Despliegue.md), sección 12). Segundo parámetro funcional real.

- **Qué se agregó.** Parámetro `ocr.habilitado` («Habilitar OCR», booleano, nivel `SUPERVISOR`, sección «OCR», valor inicial `true`). Deshabilitado, se bloquea todo el circuito operativo de OCR de la empresa, sin excepciones para documentos pendientes y sin eliminar ni modificar documentos, resultados, estados ni reservas. Siguen disponibles el ingreso manual y la consulta de comprobantes registrados. Sin mecanismos de cancelación, gracia ni recuperación de pendientes.
- **Backend (barrera efectiva).** Middleware `exigirOcrHabilitado` (lee el parámetro en cada petición, sin caché), ubicado tras `resolverPrismaEmpresa` y antes de la reserva en `/api/documentos-compras` (incluida la captura móvil), `/api/matching-operativo`, `/api/reservas-documento`, las rutas operativas de `/api/laboratorio-2` y `/api/laboratorio-ia` (las mismas excepciones que ya usa el circuito, sin tocar las experimentales) y `POST /api/comprobantes/registrar` cuando trae `documento_id` (la registración manual no depende del OCR). `false` responde 403 `OCR_DESHABILITADO`; si el valor no puede determinarse (parámetro ausente o inválido, tabla inexistente, base caída) responde 503 `OCR_NO_VERIFICABLE` (**fail-closed**, decisión aprobada).
- **Frontend.** Se oculta «Documentos de Compras» del menú; las rutas de bandeja, revisión, ingreso, Preparación, Revisión de factura, ingreso de factura y la captura móvil muestran el aviso «OCR no habilitado» (la reserva no se adquiere); se oculta «Importar PDF» en Nuevo comprobante. Con `parametros: null` se trata como no habilitado. Las rutas experimentales del frontend no se modificaron.
- **Intacto.** Banderas de entorno (`SES_LABORATORIO_IA_HABILITADO`, `SES_CONSULTA_IA_OPERATIVA_HABILITADA`, `SES_RESERVA_DOCUMENTO_EXIGIDA` y las listas de empresas), rutas experimentales de los laboratorios, registración manual, documentos y reservas existentes.
- **Operaciones sobre `compras_dev` (03/12/2026, autorizadas expresamente).** Destino verificado (`127.0.0.1:5432/compras_dev`, `current_database()`); la migración `20261202000000_parametros_empresa` ya estaba aplicada y no había otra pendiente; inicialización integral con `--execute --confirm-database compras_dev`: creó únicamente `ocr.habilitado = true`; el IVA predeterminado (`"21"`) permaneció intacto (misma fecha de modificación) y la parametrización quedó consistente. No se hizo un respaldo adicional (no hubo migración; se insertó una fila). **`compras_e2e` y las demás bases permanecen sin modificar** y, sin el parámetro, bloquean el OCR (fail-closed) hasta migrar e inicializar.
- **Pruebas funcionales del propietario (compras_dev): siete, satisfactorias.** Visualización de ambos parámetros desde Supervisor; inhabilitación del OCR; ocultamiento del parámetro OCR para `ADMIN_EMPRESA`; ocultamiento de «Documentos de Compras» y de «Importar PDF» con el ingreso manual disponible; bloqueo del acceso directo por URL; bloqueo de la captura móvil; rehabilitación del OCR y recuperación de la bandeja con el documento anterior (Trafigura) intacto. El parámetro quedó nuevamente habilitado.
- **Pruebas automatizadas.** Backend: 13 pruebas unitarias (`ocrHabilitado.test.mjs`, que ejecuta la capa real de cada router) y 8 sobre PostgreSQL real (`ocrHabilitadoPostgresReal.test.mjs`, bases descartables `ses_parametros_ocr_a/_b`, creadas y borradas por la prueba). Frontend: 8 pruebas (`ocrHabilitado.test.mjs`) y 3 pruebas HTTP con routers reales (`laboratorioDeshabilitadoHttp.test.mjs`). Suite backend completa con PostgreSQL real habilitado (sin las dos pruebas experimentales sin versionar): 2658 pasan, 5 fallan (los preexistentes: tres «aislamiento PostgreSQL real», `contingenciaReview` y «ningún nombre de proveedor…») y 24 se omiten. Suite frontend: 1394 pasan y 1 falla (`Nanni (ejecución guardada)…`, presumiblemente ajeno y no confirmado sobre el commit anterior). Verificación en el simulador (habilitado, deshabilitado y ausente: menú, rutas, captura, «Importar PDF», administración; sin llamadas a `/api/` desde las pantallas bloqueadas). La prueba del script independiente de la Etapa 1, corregida por el catálogo de dos parámetros, pasa.
- **Pruebas anteriores modificadas** por el comportamiento nuevo: seis aserciones sobre la cantidad de parámetros y los valores vigentes; tres aserciones de texto sobre la cadena de middleware de los routers; la del botón «desde documento»; y el stub de base del arnés HTTP de laboratorio (ahora incluye `compras_parametros`).
- **Limitaciones y hallazgos fuera de alcance.** Una base sin migración e inicialización bloquea el OCR (503). El frontend toma el valor al ingresar o recargar (el backend bloquea de inmediato). Las rutas experimentales del frontend (`labo-2`, `laboratorio-ia`, `imagen-directa`) no tienen aviso propio y mostrarían errores 403 del backend. `hidratacion-compacta` es operativa con o sin familia y por lo tanto queda gobernada por el parámetro. El simulador reproduce el cableado sin ejecutar el `AppRouter` real (cubierto por pruebas estáticas). `AppRouter.jsx` conserva un error de lint preexistente (`Layout` sin usar). **La auditoría integral del módulo de parametrización por Codex sigue pendiente.**

## Parametrización por empresa — Etapa 3.1 (alícuota de IVA predeterminada) — 03/12/2026

Implementación autorizada sobre el commit `36c464c` ([documento 09](../01-Backend/09-Parametrizacion-por-Empresa-y-Despliegue.md), sección 11). Primer parámetro funcional real.

- **Qué se agregó.** Parámetro `comprobantes.iva_alicuota_predeterminada` (selección, nivel `EMPRESA`, sección «Ingreso de comprobantes», valor inicial `"21"`, porcentaje en texto canónico). Las opciones provienen del catálogo de IVA de cada empresa mediante `origenOpciones: IVA_ALICUOTAS` (único origen admitido; el catálogo fiscal no se duplica). `GET /api/auth/contexto-empresa` entrega `parametros` (o `null` si no se pueden leer, sin impedir el ingreso). `NuevoComprobante` usa el valor en la fila inicial del modo simplificado, en «Agregar alícuota» y en el concepto manual, en lugar del 21 % fijo.
- **Comportamiento aprobado (opción C).** Si el parámetro no está disponible o su alícuota no existe en el catálogo, la alícuota queda sin seleccionar y se avisa al operador; no se usa el 21 % ni la primera del catálogo. Se impide registrar conceptos manuales o filas del modo simplificado con importe que no tengan tipo de IVA. Un 0 % elegido expresamente es distinto de «sin seleccionar».
- **Administración.** Selector con las opciones vigentes; sin acceso al catálogo el control se deshabilita y el guardado responde 503; un valor guardado fuera del catálogo se informa y no se reemplaza.
- **Operaciones sobre `compras_dev` (previo respaldo).** Respaldo `compras_dev_antes_de_parametros_20261203201557.dump` (verificado con `pg_restore --list`); migración `20261202000000_parametros_empresa` (la única pendiente) aplicada con `prisma migrate deploy`; inicialización integral ejecutada; valor persistido `"21"`. **`compras_e2e` y las demás bases permanecen sin modificar.**
- **Pruebas funcionales del propietario (compras_dev, Puma 7 y 50): satisfactorias.** Parametrización desde Supervisor y `ADMIN_EMPRESA`, valor inicial 21 %, guardado de 10,5 %, persistencia entre sesiones, aplicación del 10,5 % en conceptos manuales, fila inicial del modo simplificado y «Agregar alícuota», y restablecimiento del 21 %. No se registraron comprobantes.
- **Pruebas automatizadas.** Parametrización 70 de 70 con PostgreSQL real (41 pasan y 29 se omiten sin esa opción); 10 pruebas nuevas de frontend. Suite backend: 5 fallos preexistentes (más uno de la Etapa 1, corregido, que suponía el catálogo vacío). Suite frontend: 1 fallo (`Nanni (ejecución guardada)…`), presumiblemente ajeno y no confirmado sobre el commit anterior. Verificación en el simulador (parámetro ausente, inexistente, 0 %, 21 %, administración con catálogo inaccesible).
- **Pruebas anteriores modificadas** por el comportamiento nuevo: la que fijaba «21 % o el primero», las dos que afirmaban «catálogo vacío», la de `contextoEmpresa` y la de PostgreSQL real del script de la Etapa 1. Se actualizaron los comentarios que decían que el catálogo operativo estaba vacío.
- **Intacto.** Cálculos y reglas fiscales, IVA de artículos existentes, exentos, no gravados, OCR y Review.
- **Limitaciones y hallazgos fuera de alcance.** Una empresa sin migración e inicialización pasa de predeterminar 21 % a pedir elegir el IVA: `compras_e2e` y otras bases requieren ambas antes de usar esta versión. Un artículo cuya ficha no informa IVA puede quedar con el tipo vacío y se registra con tipo nulo (anterior a la etapa; no se resolvió). La integración de la inicialización al despliegue sigue pendiente.

## Parametrización por empresa — Etapa 2 (administración) — 02/12/2026

Implementación autorizada de la Etapa 2, sobre el commit `fd19824` ([documento 09](../01-Backend/09-Parametrizacion-por-Empresa-y-Despliegue.md), sección 10).

- **Qué se agregó.** Rutas `/api/parametros` (`ADMIN_EMPRESA`, parámetros de nivel `EMPRESA` de su empresa) y `/api/admin/empresas/:empresaId/parametros` (`ADMIN_SES`, todos los parámetros de la empresa seleccionada), sólo `GET` y `PUT` (sin alta ni baja); middleware `resolverEmpresaSeleccionada` limitado a la parametrización; filtrado por niveles en el servicio; integración de `ParametrosError` con `errorHandler`; pantalla dinámica única por secciones (cinco tipos, guardado explícito, aviso de conflicto con recarga, estados «No inicializado» y «Valor inválido»), ruta `/parametros` y enlace de menú para `ADMIN_EMPRESA`, y sección «Parámetros» en la administración de `ADMIN_SES`; simulador `/parametros` y `/admin-parametros`.
- **Decisiones.** Concurrencia optimista por `updated_at` (409 `PARAMETRO_MODIFICADO`), considerada suficiente para la naturaleza administrativa; las claves fuera del nivel permitido se informan como inexistentes; la administración no inicializa ni crea parámetros; empresas inactivas no administrables por `ADMIN_SES` (409), criterio definitivo diferido al despliegue.
- **Pruebas.** Parametrización: 52 de 52 favorables con PostgreSQL real habilitado (bases descartables `ses_parametros_admin_*`); frontend: 11 propias favorables. Suite backend: 2596 pasan, 5 fallan (los mismos cinco preexistentes) y 47 omitidas. Suite frontend: 1374 pasan y 1 falla (`Nanni (ejecución guardada)…`, `labo2PieEstructurado.test.mjs`), **presumiblemente ajena a esta etapa, sin confirmar sobre el commit anterior** (la copia limpia no pudo ejecutarla por falta de dependencias). Verificación visual con el simulador de ambos roles, los cinco controles, el conflicto, los estados especiales y la vista móvil.
- **Registrado explícitamente.** El catálogo operativo **sigue vacío**; la migración **no se aplicó** sobre `compras_dev`, `compras_e2e` ni otras bases existentes; sin consumo operativo desde React ni parámetros reales; no se modificaron OCR ni NuevoComprobante. La integración de la inicialización al despliegue sigue pendiente. **La próxima etapa es la integración funcional (Etapa 3).**

## Parametrización por empresa — Etapa 1 (núcleo) — 02/12/2026

Implementación autorizada de la Etapa 1 del diseño cerrado en el commit `1e2b250` ([documento 09](../01-Backend/09-Parametrizacion-por-Empresa-y-Despliegue.md), sección 9).

- **Qué se agregó.** Tabla `compras_parametros` (`clave`, `valor` JSONB, `created_at`, `updated_at` en `timestamptz(3)`) y migración `20261202000000_parametros_empresa`; catálogo de definiciones con validación de los cinco tipos (booleano, entero, decimal, texto y selección) y niveles de acceso; servicio de parámetros (inicialización integral, verificación, consulta, listado y actualización con control de concurrencia por `updated_at`); lógica exportable de inicialización/verificación y script independiente `scripts/inicializarParametros.mjs` (`npm run parametros:inicializar`).
- **Decisiones técnicas.** `timestamptz(3)` para que la versión leída se compare sin pérdida (con `(6)` una fila con `now()` daría 409 permanente); restricciones de integridad de la clave y del valor JSONB; la inicialización nunca sobrescribe, corrige ni borra; la consulta no usa predeterminados ni crea parámetros; sin caché ni historial de modificaciones.
- **Pruebas.** 16 unitarias y 15 sobre PostgreSQL real (bases descartables `ses_parametros_test_*`, opt-in con `SES_PARAMETROS_PG_REAL=1`), todas favorables: persistencia JSONB, idempotencia, preservación, obsoletos, concurrencia, aislamiento multiempresa, restricciones, tabla ausente y recorrido completo de escritura del script con un catálogo ficticio. `prisma migrate deploy` aplicó el historial completo en una base nueva y descartable.
- **Suite general del backend.** 2583 pasan, 5 fallan y 39 quedan omitidas. Los cinco fallos son **preexistentes** (idénticos en una copia limpia del commit `1e2b250`): `contingenciaReview`, «ningún nombre de proveedor decide economía en el código productivo» y tres pruebas de «aislamiento PostgreSQL real». No se corrigieron.
- **Registrado explícitamente.** El catálogo operativo **permanece vacío** (sin parámetros funcionales reales). La migración **no se aplicó** sobre `compras_dev`, `compras_e2e` ni otras bases existentes. La integración de `ParametrosError` con `errorHandler` queda pendiente para la Etapa 2. La inicialización integral está implementada y probada, pero **su integración al procedimiento de despliegue sigue pendiente**. **La próxima etapa es la administración de parámetros.**

## Consolidación del circuito operativo de facturas — 01/12/2026

Trabajo posterior al commit `924450e`, consolidado en el commit `f928cda` (código, migración, pruebas y simulador de desarrollo `frontend/simulador/`, ver [Operación](../01-Backend/06-Operacion-Despliegue-Pruebas.md), sección 10). Detalle y estado definitivo: [Estado-Actual](Estado-Actual.md), sección «Consolidación del circuito operativo (01/12/2026)».

- **Circuito.** Bandeja → Preparación → Revisión de factura (`/revision-factura`, `POST /api/matching-operativo/documentos/:id/revision`) → ingreso (`/ingreso-factura`) → registración. La bandeja resuelve el destino por la última ejecución de la familia `FISCAL_AUTONOMA_SIN_PACK_1`; las rutas de Preparación, Revisión e ingreso no dependen del Laboratorio IA. La consulta operativa se habilita con `SES_CONSULTA_IA_OPERATIVA_HABILITADA`.
- **Independencia y aislamiento del Laboratorio IA.** Rutas del laboratorio que usa el circuito (`entrada` con la familia operativa, `hidratacion-compacta`, `confirmacion-review`, `contexto`, `presentaciones`) disponibles sin la bandera. **Hallazgo bloqueante de Codex corregido:** con el laboratorio deshabilitado ya no se leen ni se confirman ejecuciones experimentales (404); confirmar una ejecución operativa exige siempre la reserva. El botón «Laboratorio IA», las seis rutas experimentales y el «Recorrido experimental» de Review V2 dependen de `laboratorioIaHabilitado()`; `VITE_LABORATORIO_IA_HABILITADO=false` también los oculta en el servidor de desarrollo.
- **Reservas multioperador (etapa B).** Reserva en Review V2, «Eliminar», «Procesar» y los circuitos históricos (`RutaConReserva`). `SES_RESERVA_DOCUMENTO_EXIGIDA=true` activada el 01/12/2026 sólo en el entorno local de desarrollo. Pruebas reales con dos operadores superadas.
- **Netos fiscales.** Migración `20261130000000_netos_fiscales_comprobante` (`neto_gravado`, `neto_no_gravado`, `neto_exento`, `iva_total`, nulas, `DECIMAL(18,6)`).
- **Errores de integración WebDev y log persistente.** `integracionWinDevLog.js`, `integracionLogConfig.js` (`SES_LOG_DIR`), éxito sólo con APLICADA/NO_REQUIERE, diálogo de aceptación para PENDIENTE, errores con causa y referencia, retención de 24 meses sin borrado automático. `errorHandler` expone `code` sólo para `DocumentosComprasError` 4xx.
- **PackCompra** deja de exigirse en el ingreso del circuito operativo; **artículos repetidos:** un solo costo por artículo.
- **Migraciones.** `compras_dev` migrada el 01/12/2026 (respaldo previo, sin cambios en sus datos); ambas bases al día (15 migraciones).
- **E2E reales (SES TEST E2E).** Lincoln A 0004-00254179 (30/11): comprobante 15 APLICADA, `stockMovId` 14344. Nexo A 0002-00019353 (01/12, circuito completo con reservas exigidas): comprobante 16 APLICADA, total $67.962,47, `stockMovId` 14345, 7 renglones, 6 costos. Verificación del propietario del artículo 5407 en Gestión Ventas.
- **Incidente WebDev.** `actualizarArticulosStock()` había sido sobrescrito con el código de `actualizarArticuloProveedor()`; se restauró la versión del 06/11/2026, se compiló y se publicó; reconciliación y segundo registro correctos.
- **Auditorías.** Codex: auditoría con un hallazgo bloqueante y una observación menor, ambos corregidos; reauditoría focalizada favorable, sin hallazgos críticos, altos ni bloqueantes pendientes.
- **Pruebas.** Nuevas: `laboratorioDeshabilitadoHttp` (14), `visibilidadLaboratorioIa` (5), `erroresDominioHttp` (5), `reservaMultioperador`, `reservaOperacionesLargas`, `integracionWinDevLog`, entre otras. La prueba B1 de `matchingOperativoDocumento` quedó independiente de `SES_RESERVA_DOCUMENTO_EXIGIDA` (60/60 con la bandera en `true`, en `false` y con el `.env`). Fallas preexistentes: frontend 1 («Nanni»), backend 5.
- **Pendientes y limitaciones** sin implementar: ver Estado-Actual y Roadmap.

## Códigos de barras faltantes en Preparación y prueba E2E real — 29/11/2026

- **Funcionalidad.** Ingreso opcional del código de barras faltante en Preparación (`POST /api/matching-operativo/documentos/:id/codigo-barras`, reserva obligatoria), mediante el endpoint WebDev independiente. No modifica códigos existentes, no bloquea el procesamiento y no se envía a Terra.
- **Hallazgo de auditoría (Codex) corregido.** El servidor admite sólo artículos con asociación guardada y vigente en la factura reservada; en otro caso responde `422 ARTICULO_NO_ASOCIADO_A_FACTURA` sin llamar a WebDev.
- **Prueba E2E real (SES TEST E2E, Lincoln A 0004-00254179).** Artículo 13379, código `7791813403036`: persistido en HFSQL con `FechaActualizacion` actualizada; documento `PENDIENTE`, sin comprobante ni ejecución nueva de Terra. Realizada antes de agregar la verificación del punto anterior.
- **Estado.** Consolidado en el commit `924450e`. Alcance de la evidencia: [detalle](../Frontend/Recepcion-Movil-y-Mantenimiento-de-Articulos.md), sección 3.

## Preparación de factura operativa sin PackCompra y prueba E2E real con Lincoln — 27/11/2026

- **Pantalla.** Nueva pantalla `/documentos-compras/:documentoId/preparacion-factura` (`PreparacionFacturaPage`, `PreparacionRenglon`, `DocumentoFacturaPanel`, `usePreparacionFactura`, `preparacionFacturaEstado`, `matchingOperativoService`), independiente de `Labo2Page`, `Labo2ReviewPage` y la bandeja, que no se modificaron. Documento original, contador `resueltos / requeridos`, filtro de pendientes, sugerencias y búsqueda, conflicto de código con reasignación expresa y Procesar factura con tiempo transcurrido real.
- **Procesamiento.** `POST /api/matching-operativo/documentos/:id/procesar`: gate previo a Terra y, si es completo, la consulta económica existente con `PROMPT_8.8_SIN_PACK` (familia `FISCAL_AUTONOMA_SIN_PACK_1`, fijada por el servidor, con el constructor consolidado y su auditoría de entrada; prompt, contrato y huella sin cambios). Con vinculaciones pendientes responde `409 MATCHING_INCOMPLETO` y no consulta a Terra.
- **PackCompra eliminado como requisito del circuito operativo.** No se pide, muestra, compara ni envía a Terra. Una relación proveedor-artículo nueva se crea con PackCompra 1; una existente conserva su valor íntegro (la actualización de código se envía con `actualizarPackCompra: false`); una reasignación conserva los dos packs. Reemplaza la regla de «entero positivo» del 26/11/2026.
- **HFSQL como fuente de verdad del matching.** Un renglón sólo figura «Guardado» si HFSQL respalda la vinculación; una confirmación histórica vigente por sí sola no alcanza; el aprendizaje PostgreSQL sin relación en HFSQL se muestra como candidato pendiente; se reconcilian todos los renglones al cargar; las lecturas en curso o con error nunca cuentan como verificadas. «Usar» persiste al instante (HFSQL → aprendizaje → confirmación por factura) y el Guardado se conserva tras la confirmación satisfactoria del servidor.
- **Protección contra procesamiento duplicado (hallazgo P1 de Codex).** Guarda de una sola invocación y ninguna tras el éxito; tras el éxito se bloquean Procesar y los controles de edición; un fallo permite reintentar; la reserva se conserva. Cuando se implemente Revisión, el estado final se reemplazará por la navegación automática.
- **Reserva: corrección y migración.** Corregida la doble adquisición bajo React StrictMode: `registro.adquirir` reutiliza la adquisición en curso del mismo documento (un solo POST; la exclusividad entre pestañas y operadores no cambia). Migración `20261125000000_reserva_trabajo_documento` aplicada el 27/11/2026 **únicamente en `compras_e2e`**, verificada (14 migraciones, tabla de nueve columnas, dos índices). `compras_dev` y las demás bases siguen sin ella; la exigencia global permanece desactivada.
- **Defecto hallado en la prueba E2E.** Preparación mostró 11/11 «Guardado» por confirmaciones históricas del 20/11 sin relación en HFSQL en nueve renglones; el gate los rechazó correctamente sin consultar a Terra. Corregido en la pantalla (sin tocar el backend ni el gate): resultado inicial 2/11 resueltos y 9 pendientes con su artículo sugerido.
- **Pruebas automáticas.** `matchingOperativoDocumento` 60, `preparacionSinPackIntegracion` 7 (servicio, almacén y familia reales con dobles de OpenAI y WebDev), `laboratorio2SinPack` y su variante de inferencia 21, `preparacionFacturaOperativa` 23 y `reservaFacturaOperativa` 30 (incluida la integración con el servicio de reserva real en memoria). Regresión: backend 2599 de 2627 (24 omitidas; 4 fallos preexistentes) y frontend 1286 de 1287 (1 fallo preexistente).
- **Pruebas reales con WebDev (27/11/2026).** Creación con PackCompra 1, actualización sólo del código conservando el PackCompra 12 y reasignación autorizada conservando ambos packs, en SES TEST E2E (proveedor 83). Las dos relaciones de prueba (12892–83 y 12885–83) permanecen pendientes de eliminación manual.
- **Prueba E2E real con Lincoln A 0004-00254179 (SES TEST E2E).** Inicio 2/11 resueltos; nueve confirmaciones del propietario; nueve relaciones nuevas en HFSQL con PackCompra 1 y las preexistentes conservadas (526 = 0, 7035 = 24), con 0 diferencias en 23 campos económicos; una única ejecución `68890444-a620-4fb2-be6b-870648a552dd` completada con `LABORATORIO_2_PROMPT_8_8_SIN_PACK_FISCAL_AUTONOMA_1`, `gpt-6.1-terra` y razonamiento `low`, sin ninguno de los cuatro canales de PackCompra en la solicitud efectiva, 11 renglones con matching conservado, total 175.568,63 con conciliación 0,00, sin alternativas de cantidad, cantidades y netos iguales a las ejecuciones anteriores (los renglones 5 y 6 son packs bonificados al 100 %), costo estimado USD 0,0361 y 55,3 s; reserva conservada y ningún comprobante registrado.
- **Dictámenes.** Auditoría de Codex sobre Preparación favorable, con el hallazgo P1 corregido y cerrado; P3 corresponde a esta actualización documental.
- **Limitaciones.** Una factura, un proveedor y una empresa de prueba; el costo es una estimación con la tarifa configurada y no el facturado; la ficha de WebDev no informa el precio de venta; `validacion` y `verificacion` de la ejecución quedan para Revisión; la hidratación y la futura Revisión no reconocen todavía la familia nueva; al redactarse esta entrada el trabajo no estaba commiteado; quedó consolidado el 28/11/2026 en el commit `3c9e650`.
- **Preservación.** Circuitos históricos, NuevoComprobante, hidratación, OCR, WinDev, `PROMPT_8.8` y todas las versiones anteriores de los prompts, e inferencia de PackCompra (sin integrar) no se modificaron.
- **Pendientes.** Pantalla de Revisión; ingreso de código de barras en Revisión para artículos que no lo posean (definición funcional detallada pendiente con el propietario; *ubicación reemplazada el 28/11/2026: se hará en Preparación, antes de Review, ver [detalle](../Frontend/Recepcion-Movil-y-Mantenimiento-de-Articulos.md)*); navegación automática de Preparación a Revisión conservando la reserva; validación económica, confirmación del operador e hidratación a NuevoComprobante; activación desde la bandeja; inferencia de PackCompra en una etapa futura. Detalle: [Interfaces operativas](../Frontend/Laboratorio2-Interfaces-Operativas.md), 8.8 y sección 12.

## Experimentos PROMPT_8.8_SIN_PACK e INFERENCIA — 27/11/2026

- **Decisión.** El propietario aprobó definitivamente eliminar `PackCompra` como requisito obligatorio del circuito OCR y como entrada de Terra, y adoptar `PROMPT_8.8_SIN_PACK` como base de la futura integración. No hay cambios en el circuito operativo: Preparación, matching, gate, `PROMPT_8.8` original, HFSQL y WinDev permanecen intactos.
- **Variantes experimentales aisladas.** `PROMPT_8.8_SIN_PACK` (una línea de instrucciones distinta y cuatro campos de entrada menos) y `PROMPT_8.8_SIN_PACK_INFERENCIA` (SIN_PACK más un bloque que pide propuestas informativas de presentación de compra y una propiedad `propuestasPackCompra` en el esquema). No se registran como familias del servicio ni se exponen a endpoints o interfaces.
- **Resultados.** Siete facturas reales con SIN_PACK: cantidad física coincidente en 77 de 80 renglones, total del comprobante igual en las siete (0,2680 USD). Giuseppe con el artículo SES 7394 para los tres Flynn Paff: 70 unidades a 75,947857 sin alternativas (0,0464 USD). Inferencia de packs en Giuseppe: cantidades, costos, netos, IVA y totales iguales, propuestas con justificación y ICL/ITC e IDC declarados como `INCIERTO` (0,0507 USD). Costo total 0,3651 USD.
- **Auditoría de cierre.** Los metadatos reales de los archivos versionados se conservan por autorización expresa. El comparador `compararRespuestas` ahora incluye los impuestos del renglón (`fiscalLinea`), lo que hace reproducibles las cifras documentadas (59 renglones idénticos de 80) y corrige la comparación del segundo experimento.
- **Continuidad.** Queda pospuesta la implementación de las propuestas de presentación (nunca bloquearán el procesamiento); retirar la obligatoriedad de `PackCompra` en Preparación y en el gate previo a Terra se implementó después, el 27/11/2026 (ver la entrada anterior).
- **Reproducibilidad.** Módulos de dominio, scripts de experimento y pruebas versionados (los scripts requieren `git add -f`); los insumos y salidas con datos reales permanecen fuera del repositorio. Procedimiento en [Interfaces operativas](../Frontend/Laboratorio2-Interfaces-Operativas.md), sección 8.7.

## Persistencia anticipada del matching operativo — 26/11/2026

- **Backend definitivo.** Se incorporaron el cliente Node del procedimiento WebDev de relación proveedor-artículo, la reconciliación por renglón y la confirmación anticipada bajo `/api/matching-operativo`. La ruta usa autenticación, contexto y Prisma empresariales y exige reserva aun con la bandera global desactivada.
- **Autoridad y secuencia.** HFSQL permanece como maestro. La confirmación ejecuta, en orden, relación/código/`PackCompra` en HFSQL → aprendizaje PostgreSQL → matching por factura. Cada reintento ejecuta sólo lo faltante; un fallo parcial conserva lo ya aplicado y deja el renglón pendiente.
- **Contratos WebDev.** Node encapsula `POST /apicompras/articulos-proveedores/actualizar`, `GET /apicompras/articulos/por-id/:proveedor/:articulo` y `GET /apicompras/articulos/por-proveedor/:proveedor/:codigo`. HTTP 200 no implica éxito sin `ok:true` y `procesados:1`; los POST no se reintentan a ciegas y un resultado incierto se reconcilia primero contra HFSQL.
- **Validación funcional.** (Reemplazada el 27/11/2026: el circuito operativo ya no pide ni valida `PackCompra`; relación nueva con 1 y existente conservada.) En el nuevo circuito `PackCompra` debía ser entero positivo antes de cualquier escritura. Los decimales, cero, negativos y valores no numéricos quedan pendientes o se rechazan sin tocar HFSQL, PostgreSQL ni el matching por factura. Esta decisión no altera la estructura de HFSQL ni los circuitos históricos.
- **Conflicto y reasignación.** Un código asignado a otro artículo queda pendiente y requiere autorización expresa; la relación anterior se conserva con código `"0"`. Los duplicados históricos no se resuelven automáticamente.
- **B2 y B3.** B2 quedó resuelto verificando la unicidad del código aun cuando la relación ya coincide y WebDev no necesitaría reescribirlo. B3 exige coherencia entre la búsqueda `por-proveedor` y la ficha `por-id`; una divergencia no se declara resuelta.
- **B1.** La ruta nueva exige reserva y mantiene el advisory lock durante la operación externa. El propietario cerró B1 por aceptación funcional expresa del riesgo residual de una escritura HFSQL tardía, limitado al mantenimiento del matching; no se reducen las garantías de registración de compras.
- **Pruebas automatizadas.** `matchingOperativoDocumento.test.mjs`: 49/49 aprobadas. Cubren contrato, matriz HFSQL/PostgreSQL, orden de efectos, idempotencia, fallos parciales, reconciliación, conflicto/reasignación, PackCompra, reserva, B1/B2/B3, concurrencia local, multiempresa y preservación de alcance.
- **Prueba real Node–WebDev.** En SES TEST E2E, proveedor 83, se aprobaron actualización (260,68 ms), repetición idéntica (115,88 ms), conflicto sin efectos parciales (116,55 ms), reasignación autorizada (133,42 ms), dos POST idénticos simultáneos (224,97 ms el par) y dos artículos compitiendo por el mismo código (241,14 ms el par: una aplicación y un conflicto). No hubo relaciones duplicadas ni múltiples titulares. Se restauraron exactamente las relaciones 10469 y 10470, incluidos código, PackCompra, costo cero y fechas vacías.
- **Preservación de alcance.** No se modificaron OCR, Terra, economía, hidratación, NuevoComprobante, stock, costos, registración ni los circuitos históricos. Los tests históricos sin versionar `laboratorio2EconomicaV2.test.mjs` y `ocrLivianoTerra.test.mjs` permanecen fuera de esta consolidación.
- **Continuidad (antecedente histórico: situación al 26/11/2026, no vigente).** En esa fecha la etapa backend quedaba cerrada, el siguiente bloque previsto era construir la interfaz operativa de Preparación y su gate previo a Terra, y todavía no se habían iniciado Preparación, Review ni la activación controlada. **Actualización:** Preparación se implementó y probó el 27/11/2026 (ver la entrada correspondiente) y la exigencia de `PackCompra` entero positivo de esta entrada quedó reemplazada; Review y la activación controlada siguen pendientes.

## Reserva exclusiva de documentos de compras — 26/11/2026

- **Diseño simplificado.** Una factura admite una reserva por base empresarial, identificada por token aleatorio e instancia de pestaña. PostgreSQL serializa todas las operaciones mediante el mismo advisory lock por documento. No hay modo lectura, transferencia ni desbloqueo forzado.
- **Inactividad real.** La reserva vence a los 30 minutos. Clics, teclas, toques y acciones operativas explícitas renuevan; el tráfico HTTP genérico no. El frontend deshabilita localmente la edición al vencer y el backend conserva la autoridad definitiva.
- **Alcance retirado.** No se implementan borradores parciales de Review ni infraestructura de heartbeat, recuperación o reconciliación de ejecuciones Terra. Si la reserva vence durante Terra, el resultado tardío se descarta; una caída de Node puede dejar la ejecución iniciada como diagnóstico, sin recuperar su respuesta.
- **Registración.** La transacción principal toma el advisory lock antes de escribir, lo mantiene durante WinDev y elimina la reserva después de cerrar satisfactoriamente el documento dentro del mismo commit. Un rollback conserva la reserva. No cambia ninguna regla económica, tributaria, de integración, idempotencia o cierre de la registración.
- **Validación real.** Seis pruebas sobre dos bases PostgreSQL desechables y clientes Prisma independientes comprobaron exclusividad, retención del lock, commit/rollback, rechazo de credenciales reemplazadas, aislamiento multiempresa y atomicidad entre cierre documental y liberación. Las bases temporales fueron eliminadas.
- **Activación pendiente.** La migración `20261125000000_reserva_trabajo_documento` se aplicó el 27/11/2026 únicamente en `compras_e2e` y sigue pendiente en las demás bases empresariales; y `SES_RESERVA_DOCUMENTO_EXIGIDA` permanece desactivada (hoy, hasta activar el circuito desde la bandeja). El backend de matching ya exige reserva siempre. *Antecedente (al 26/11/2026):* la próxima etapa prevista era la interfaz operativa de Preparación y su gate previo a Terra, implementados después, el 27/11/2026.

## Laboratorio 2 — cierre de pruebas funcionales de PROMPT_8.8 — 25/11/2026

- **Resultado.** El operador cerró satisfactoriamente la ronda de interpretación económica e hidratación a NuevoComprobante con PROMPT_8.8 (`FISCAL_AUTONOMA_1`). No se introducen cambios funcionales.
- **Flynn Paff.** En Giuseppe de la Toscana A 0026-00073210, Terra interpretó como valor principal 12 unidades físicas en los tres renglones. La alternativa de una unidad se acepta como exceso de cautela: la entrada incluía `(12)`, PackCompra 12 y costos de referencia que volvían esa alternativa entre 9,34 y 10,04 veces más costosa. No se modifica el prompt.
- **Casos incompletos.** Nanni y Bastari no pudieron continuar por capturas documentales incompletas y no integran la evidencia E2E completa. No se relajan validaciones ni bloqueos documentales.
- **Límite.** La hidratación satisfactoria significa que el DTO llegó correctamente a NuevoComprobante; no se registraron comprobantes y no se validaron escrituras, costo, stock, PackCompra persistido ni cierre documental.
- **Continuidad.** La próxima etapa será acordar el diseño funcional y luego realizar exclusivamente la limpieza/mejora UI/UX de Laboratorio 2 y Review. Detalle y limitaciones: sección 50 de `docs/01-Backend/08-Investigacion-IA-Contextual-Review-V2.md`.

## Laboratorio 2 — PROMPT_8.8 como interpretación habitual (reemplaza a PROMPT_8.2) — 24/11/2026

- **Decisión.** Tras verificar por interfaz seis facturas (Mayorista López 0006-00002169, Lincoln 0004-00254179, Rojo 0002-00086372 y 0002-00087250, BaiDist 0013-00044198 y Trafigura 01111-00197635) con hidratación satisfactoria a NuevoComprobante, sin registrar (Trafigura con $0,01 de diferencia documental advertida por SES; Nanni excluida por captura incompleta), PROMPT_8.8 (`FISCAL_AUTONOMA_1`) pasa a ser la interpretación habitual y predeterminada de Laboratorio 2. Resultado informado por el responsable; el repositorio no guarda capturas.
- **Backend y frontend coherentes.** Sin familia, el servidor y la pantalla usan 8.8 (sin modalidad previa, con el costo de referencia de HFSQL, sin contexto comercial). La opción se muestra primera como «habitual» y PROMPT_8.2 pasa a «anterior»; se retiraron los textos «experimental» de 8.8. Las ejecuciones guardadas con 8.8 se rotulan sin marca experimental.
- **Conservado.** PROMPT_8.2 y todas las versiones anteriores, con sus prompts, contratos, huellas y ejecuciones, siguen seleccionables. No cambian el contenido de 8.8, los contratos, las verificaciones de SES, la hidratación, Review, NuevoComprobante, el OCR, el matching ni el Pack Compra.
- **Pruebas.** Se actualizaron las pruebas que fijaban a 8.2 como habitual y se agregó una que verifica el valor predeterminado; fallos ajenos conocidos sin cambios.
- **Limitaciones.** No se evaluó la registración definitiva, la repetibilidad ni los costos de referencia ausentes o no representativos. Auditoría independiente de Codex: APROBADO CON OBSERVACIONES, sin hallazgos bloqueantes ni regresiones atribuibles a la implementación. Detalle, limitaciones y hallazgos pendientes: sección 49 de `docs/01-Backend/08-Investigacion-IA-Contextual-Review-V2.md`.

## Laboratorio 2 — corrección de identidad del proveedor durante la hidratación — 24/11/2026

- La auditoría de PROMPT_8.8 detectó con Lincoln A 0004-00254179 que la hidratación podía volver a identificar por el CUIT OCR a un proveedor ya establecido en SES. El documento y la ejecución correspondían al proveedor 149, pero el CUIT mal extraído podía producir una sustitución o incompatibilidad artificial.
- El contexto informa ahora si el proveedor es `PERSISTIDO` o `INFERIDO_POR_CUIT`. Sólo la identidad persistida del documento y la conservada en la ejecución se comparan como identidades estables; una inferencia temporal no puede desplazar a ninguna de ellas.
- Las incompatibilidades reales bloquean con 409. El proveedor elegido se valida por existencia y vigencia; el fallback por CUIT se conserva únicamente cuando no existe identidad SES establecida.
- Auditoría final favorable: 44/44 pruebas focalizadas y 353 aprobadas, 1 omitida y 0 fallidas en las 354 pruebas de `laboratorio2*.test.mjs`. PROMPT_8.8, NuevoComprobante y Review V2 no cambian.
- Nanni queda excluida como caso E2E completo porque la captura documental está incompleta. No se modifica el bloqueo por ausencia de total documental. Detalle: sección 48 de `docs/01-Backend/08-Investigacion-IA-Contextual-Review-V2.md`.

## Laboratorio 2 — PROMPT_8.8: interpretación autónoma de cantidades sin orientación de modalidad (variante experimental) — 24/11/2026

- **Variante experimental.** `FISCAL_AUTONOMA_1` (PROMPT_8.8): PROMPT_8.7 sin la oración de orientación de modalidad, con el mismo contrato de 8.2, el costo de referencia de HFSQL, el Pack Compra confirmado y el mecanismo de alternativas. No pide ni guarda modalidad, rechaza el contexto comercial y se elige a propósito en el selector. La habitual sigue siendo PROMPT_8.2; 8.7 y las versiones anteriores no cambian.
- **Entrada.** La de 8.7 sin `sugerenciasSES` (entre 347 y 797 tokens menos); ninguna orientación de modalidad llega a Terra, ni la del operador ni la derivada del Pack Compra.
- **Resultados reales (una consulta por factura, Terra Low).** Siete facturas (López, Lincoln, Rojo 86372 y 87250, Nanni, BaiDist y Trafigura): mismas cantidades y costos que 8.7 en 76 de 77 renglones de artículo (Rojo 86372, renglón 11, mejora), una alternativa de cantidad justificada y diferencia con el total $0,00. Costo total $0,2694 (8.7: $0,2867).
- **Hallazgos al cierre del experimento.** Diferencias fiscales y de representación frente a 8.7 (impuestos internos `null` en López, clase de PER. 5329 en Lincoln, suma de netos de Rojo 86372 —que además corrige lo dicho de 8.7—, neto `REGISTRAR` en el pie de Rojo 87250, flete de Trafigura con cantidad 0, `diferenciaConTotal` `null` en Nanni); en ese momento no se calificaron como inocuas. La auditoría posterior de hidratación y la corrección accionable se registran en la entrada anterior y en la sección 48 de la investigación.
- **Estado y pruebas.** Experimental; 7 pruebas nuevas con OpenAI simulado; fallos ajenos conocidos sin cambios. Detalle, simplificación posible, limitaciones de la muestra y casos pendientes: sección 47 de `docs/01-Backend/08-Investigacion-IA-Contextual-Review-V2.md`.

## Laboratorio 2 — PROMPT_8.4 a PROMPT_8.7: modalidad documental y costo de referencia (variantes experimentales) — 24/11/2026

- **Variantes experimentales.** Cuatro familias derivadas de PROMPT_8.2 por texto exacto y con su mismo contrato: `FISCAL_MODALIDAD_1` (8.4, modalidad Unidades/Packs/Mixto como dato dado), `FISCAL_ORIENTATIVA_1` (8.5, como contexto orientativo con sugerencias por renglón coherentes), `FISCAL_ORIENTATIVA_2` (8.6, bloque de `alternativasCantidad` reformulado) y `FISCAL_ORIENTATIVA_3` (8.7, agrega el precio de costo unitario de referencia de SES y una instrucción). Se eligen a propósito en el selector; la habitual sigue siendo PROMPT_8.2 y las versiones anteriores no cambian.
- **Costo de referencia.** `precio_costo` de la ficha viva de WinDev/HFSQL, sólo para 8.7 (`incluirCostoReferencia`, apagado por omisión); no se lee del caché PostgreSQL. El resto de las familias nunca recibe el costo.
- **Selección de modalidad.** Selección Unidades/Packs/Mixto atada al PDF antes de consultar (sólo variantes 8.4 a 8.7); una selección distinta de la usada marca la interpretación como desactualizada.
- **Resultados reales (una consulta por factura, Terra Low).** 8.7: López 18/18 sin alternativas (8.5 y 8.6: 18 alternativas), Lincoln 11/11, y regresión sin diferencias en Nanni, Rojo 87250, BaiDist y Trafigura; en Rojo 86372 siete renglones distintos de PROMPT_6 y una alternativa justificada, confirmados por el operador contra la factura. Costo por consulta entre $0,0276 y $0,0582.
- **Principio metodológico.** Antes de agregar restricciones al razonamiento de la IA, investigar qué información usa el operador humano y si la IA dispone de ella: dar el costo de referencia resolvió lo que tres reformulaciones de instrucciones no resolvieron.
- **Estado y pruebas.** Variantes experimentales; 8.7 validada, no habitual. Pruebas con OpenAI simulado en el backend (35 nuevas) y en el frontend; fallos ajenos conocidos sin cambios. Detalle y hallazgos pendientes: sección 46 de `docs/01-Backend/08-Investigacion-IA-Contextual-Review-V2.md`.

## Laboratorio 2 — PROMPT_8.2 como interpretación habitual, imagen directa y PackCompra — 22/11/2026

- **Interpretación habitual.** PROMPT_8.2 (`FISCAL_INCERTIDUMBRE_1`, Terra Low) reemplaza a COMPACTA_2 como predeterminada. Agrega a PROMPT_8.1 (`tipoRenglon` y referencias estructuradas) la declaración de incertidumbre de cantidad entre unidades físicas y packs; SES verifica las alternativas por tolerancia de redondeo y el operador elige en Review, sin preselección y ligado a la ejecución confirmada. Se oculta el contexto comercial del proveedor en la pantalla habitual.
- **Conservado para comparación.** PROMPT_8, PROMPT_8.1, Fiscal completo experimental y COMPACTA_2, con sus prompts, contratos, huellas y ejecuciones guardadas.
- **Imagen directa (experimental).** Terra recibe el comprobante original sin OCR previo y entrega lectura e interpretación en una respuesta; SES compone la respuesta fiscal después del matching y del Pack Compra. Recorrido separado del OCR actual.
- **PackCompra.** Pack Compra confirmado (UNIDADES = 1 o PACK = N) obligatorio en el recorrido normal y en NuevoComprobante antes de registrar; la contingencia del Wizard permite continuar con Pack pendiente. Recorrido experimental Review → Pack Compra → Laboratorio IA.
- **COMPACTA_2.** Se incorpora la lectura actualizada del pie fiscal (ICL/ITC/IDC, IVA repetido, tratamiento indeterminado) por dependencia funcional con el circuito actual de Laboratorio 2; no se declara validada de forma universal.
- **Pruebas (checkout limpio).** Backend 2320 de 2349 y frontend 1234 de 1234. Fallos ajenos conocidos: "ningún nombre de proveedor decide economía", tres de aislamiento PostgreSQL real y `ocrMinimoLuna` (importa scripts de una carpeta ignorada). Las pruebas E2E hasta NuevoComprobante son resultado informado por el responsable. Detalle en la sección 44 de `docs/01-Backend/08-Investigacion-IA-Contextual-Review-V2.md`.

## Laboratorio 2 — Fiscal completo por objetivos (LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1) — 20/11/2026

- **Decisión.** SES define qué necesita y la IA decide cómo obtenerlo: los prompts describen objetivos, datos y criterios de calidad, sin procedimientos económicos, fórmulas ni reglas por proveedor. SES verifica estructura, consistencia y conciliación; el operador confirma; las diferencias legítimas de precisión y redondeo se informan sin corregir los importes.
- **Variante experimental.** Prompt `LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1` (SHA-256 `1985220f561683e846f8d4d4d925e04136b6a7621dcb9641698703d409ec6abf`), 4.962 caracteres frente a 23.266 del prompt fiscal anterior (`cdc5b965…`, que se conserva). Terra Low (`gpt-6.1-terra`, `low`) y el esquema fiscal existente, sin cambios. Se elige en Laboratorio 2 como «Fiscal completo por objetivos (experimental)»; no es la opción predeterminada. Cada ejecución guarda el nombre y la huella de su prompt.
- **Resultados (cinco E2E, corroborados en las ejecuciones guardadas).** Trafigura $90.205.407,17 con diferencia de $0,01; BaiDist $280.667,88 conservando la diferencia documental de $0,07 entre detalle y pie; Lincoln $189.206,09 (cantidad 0.006 interpretada como 6 unidades); López $401.635,74 (18 renglones); Rojo $156.160,07 (9 renglones, IVA 21 % omitido por el OCR recuperado del PDF). Diferencia final $0,00 salvo Trafigura. BaiDist tiene seis hallazgos informativos del verificador fiscal (redondeos de IVA por renglón y del impuesto interno). Que las cinco llegaron a NuevoComprobante sin registrarse es resultado informado de la prueba manual.
- **Alcance.** Evidencia favorable con una factura por proveedor; no es garantía de exactitud universal ni validación de registración en producción.
- **Estado.** Commiteado junto con PROMPT_8.1 y PROMPT_8.2 (ver la entrada del 22/11/2026). Detalle en la sección 43 de `docs/01-Backend/08-Investigacion-IA-Contextual-Review-V2.md`.

## Laboratorio 2 — Fiscal completo experimental (FISCAL_EXPERIMENTAL_1) — 19/11/2026

- **Opción experimental.** Laboratorio 2 ofrece «Interpretación a ejecutar»: la habitual (COMPACTA_2, predeterminada y sin cambios) o «Fiscal completo (experimental)». La experimental hace una única llamada Terra Low con el prompt `LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1` (huella `cdc5b965…`) y el esquema `LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1` (huella `d98db5d5…`): COMPACTA_2 más `fiscalLinea` por renglón y `resultadoFiscal` (pie económico final). Cada ejecución se guarda por familia, sin sobrescribir las anteriores; la vigente de un documento es la más reciente de cualquiera de las dos familias.
- **Principio.** Terra interpreta; SES verifica y transporta. El adaptador hacia NuevoComprobante no infiere alícuotas ni reconstruye impuestos, no usa el pie por apariciones para armar importes, entrega `imp_interno` como el agregado ICL/ITC + IDC + otros (composición MIXTA) y distingue cero determinado, informado, no informado y sin resolver; este último bloquea Review aunque el total concilie. La diferencia con el total impreso queda visible y Review bloquea si supera 0,05.
- **Verificación de SES (sólo informa).** Estado de los componentes opcionales y verificaciones matemáticas de netos, IVA, impuestos internos, importes declarados en renglones y total.
- **Review.** Muestra el resultado fiscal de la IA con su procedencia (observado, inferido, incierto), las representaciones repetidas como evidencia, la conciliación, las diferencias documentales, las incertidumbres y el `fiscalLinea` de cada renglón.
- **Corrección de COMPACTA_2.** La hidratación restablece la clasificación ARTICULO/CONCEPTO desde la que SES ya tiene (el flete de Trafigura se materializa como `-99`), sin inferirla; la prueba de Rojo de COMPACTA_2 filtra por familia en lugar de tomar la ejecución guardada más reciente.
- **Resultados del experimento (una llamada por factura, costo estimado).** Trafigura, Lincoln, López y Rojo (37 renglones conservados): totales $90.205.407,17, $189.206,09, $401.635,74 y $156.160,07, con diferencias de 0,01 o 0,00 y costo total estimado de USD 0,1587. El responsable del proyecto informó que llegaron correctamente a NuevoComprobante en las pruebas E2E y ninguna se registró; en el repositorio hay pruebas automatizadas de esa secuencia, sin pruebas de pantalla.
- **Limitaciones y pendientes.** Sin pruebas de pantalla automatizadas; sin decisión explícita del operador para un componente sin resolver; con el verificador de COMPACTA_2 confirmado, Trafigura muestra cuatro `DUPLICACION_POSIBLE` y un `CONCILIACION_PIE` informativos del pie por apariciones (no afectan importes ni bloquean); la reescritura transversal de COMPACTA_2 y la inferencia de la alícuota de un concepto desde el pie siguen sin confirmar ni aprobar. Detalle en la sección 42 de `08-Investigacion-IA-Contextual-Review-V2.md`.
- **Validación.** Árbol confirmado: frontend 1153 pruebas con 1152 aprobadas (la restante, de PackCompra, ya fallaba sin estos cambios); backend, suites `laboratorio2*`, 174 de 174. Sin llamadas a OpenAI.

## Laboratorio 2 — COMPACTA_2, pie fiscal estructurado, integración en Review y cierre E2E — 17–18/11/2026

- **Contrato y prompt.** `LABORATORIO_2_RESPUESTA_COMPACTA_2` (huella `a7d66e73…`: COMPACTA_1 más pie fiscal estructurado con clase, origen del importe, tratamiento y relación con los renglones) y `LABORATORIO_2_PROMPT_7_VOCABULARIO` (huella `3ea01053…`). COMPACTA_1, PROMPT_6 y las ejecuciones históricas no cambian.
- **Verificador `analizarPieFiscal`.** Un único subtotal que reproduce los netos de los renglones se toma como base; los impuestos internos del pie «incluidos en los renglones» se suman aparte, se consideran ya incorporados o quedan sin decidir según la base del pie contra los renglones (nunca probando combinaciones). Devuelve `criterios` de primer nivel; `conciliacion` conserva su forma. Sólo informa: no corrige importes de la IA.
- **Review e hidratación.** Review acepta COMPACTA_2; la confirmación del operador queda atada a la ejecución revisada (`confirmacionReview`, `PUT /documentos/:id/ejecuciones/:ejecucionId/confirmacion-review`; 409 `LABO2_EJECUCION_DESACTUALIZADA` si cambió ejecución, matching, Pack Compra o evidencia); el pie del DTO de NuevoComprobante sale de `pieFiscal` y las decisiones del operador prevalecen.
- **E2E (resultado informado por el responsable del proyecto; ninguna factura se registró).** Mayorista López: 18 renglones, total $401.635,74, diferencia cero. Lincoln A 0004-00245643: 6 renglones, impuestos internos $10.987,67, percepción de IVA RG 5329 $4.311,74 clasificada por el operador, total $189.206,09, diferencia cero. Rojo A 0002-00087250: 9 renglones, IVA 21 % ($27.102,16) parcialmente oculto por un sello e identificado por Terra con COMPACTA_2, total $156.160,07, diferencia cero, sin tributo adicional ni duplicación.
- **Limitaciones.** Una factura por proveedor, sin auditoría independiente por renglón; importes fiscales ambiguos requieren clasificación del operador; la restauración de la sección C depende de leer la ficha del artículo en WinDev (con respuesta vacía se muestra «Sin asociar» aunque la asociación siga guardada).
- **Mejora pendiente de Review (no implementada):** mostrar la procedencia documental (etiqueta, orden, origen y evidencia) de los importes fiscales que requieren clasificación del operador.
- **Validación (18/11/2026).** Frontend 1163/1163. Backend 2311 pruebas, 2256 aprobadas, 32 fallos y 23 omitidas, todos anteriores (PackCompra y contingencia, aislamiento PostgreSQL, blindaje de nombres de proveedor, `laboratorio2EconomicaV2`). Las pruebas de Rojo de `laboratorio2ClasificacionIva.test.mjs` se fijaron por identificador a las ejecuciones COMPACTA_1 y COMPACTA_2, con cobertura de ambas. Detalle: [sección 41](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#41-laboratorio-2--compacta_2-pie-fiscal-estructurado-integración-en-review-y-cierre-e2e-17182026).

## OCR liviano Terra Low como motor OCR predeterminado — 16/11/2026

- Sin `SES_OCR_MOTOR` definida (o vacía) rige `LIVIANO_TERRA` (OCR_LIVIANO_2, `gpt-6.1-terra` con razonamiento `low`). `SES_OCR_MOTOR=ACTUAL` selecciona explícitamente GPT-5.6 Sol con doble lectura, sin cambios. Un motor por documento, sin respaldo automático; un valor desconocido sigue fallando con `503 OCR_MOTOR_INVALIDO`. `SES_OCR_LIVIANO_MAX_REINTENTOS` no cambia (predeterminado 2).
- Es sólo el cambio de la constante `OCR_MOTOR_DEFAULT` y de la prueba de selección: sin cambios de prompts, contratos, OCR, matching, Laboratorio 2, Review ni NuevoComprobante. Para volver al motor anterior basta `SES_OCR_MOTOR=ACTUAL` y reiniciar el backend. Decisión del responsable del proyecto tras el E2E de Rojo A 0002-00087250; la evidencia sigue siendo la de pocas facturas (ver [sección 40](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#40-ocr-liviano-terra-low-y-simplificación-de-laboratorio-2-16112026)).

## OCR liviano Terra Low seleccionable y simplificación de presentaciones de Laboratorio 2 — 16/11/2026

- **Motor OCR configurable.** `SES_OCR_MOTOR` = `ACTUAL` (predeterminado: GPT-5.6 Sol, sin cambios, disponible como motor alternativo) o `LIVIANO_TERRA` (OCR_LIVIANO_2 con `gpt-6.1-terra`, razonamiento `low`, una inferencia por documento). Un motor por documento, sin respaldo automático; un valor desconocido falla con `OCR_MOTOR_INVALIDO`. `SES_OCR_LIVIANO_MAX_REINTENTOS` (0, 1 o 2; predeterminado 2) sólo afecta al motor liviano. El OCR liviano está en **activación controlada**.
- **Arquitectura.** Extractor `extractorDocumentoComprasLiviano.js`, selector `extractorDocumentoComprasSegunMotor.js` y `domain/ocrLiviano/` (contrato congelado con huellas y adaptador puro a `compras_documento_v2`). El adaptador transcribe sin interpretar la economía: semánticas e importes por renglón en `null`; un total fiscal sólo si hay un único concepto de su clase; nada se suma ni se calcula y `null` nunca pasa a cero. La interpretación económica sigue siendo de Laboratorio 2 y Review. `ocr_proveedor` queda en `OPENAI_TERRA_LIVIANO`. Del extractor actual sólo se exportaron `traducirErrorOpenAI` y `obtenerTextoEstructurado`.
- **Observabilidad.** `ocrMetricas` en la respuesta de `/extraer` y línea de log `ocr_documento` con modelo, razonamiento, duración, tokens y costo estimado (no facturado; no se persiste).
- **Laboratorio 2: presentaciones derivadas.** Se eliminó la selección global Unidades / Packs / Mixto y las elecciones por renglón: cada renglón confirmado viaja como `PACK` con `unidadesPorPackConfirmadas` igual al Pack Compra operativo real (1, 6, 18…), también con 1; la sección C sigue mostrando Unidades (1). `modoDocumental` de la preparación pasa a `null` y `MODO_DOCUMENTAL_PENDIENTE` deja de informarse. La ruta `PUT …/modo-documental`, su almacén y sus helpers quedan sin uso y no se retiraron. Prompt, esquema, economía, OCR actual, matching y NuevoComprobante no cambiaron.
- **E2E con Rojo Jorge A. Distribuciones A 0002-00087250** (resultado informado por el responsable del proyecto): 9/9 artículos interpretados, neto $129.057,91, IVA documental $27.102,16 (clasificado por el operador en Review), total $156.160,07, diferencia $0,00, Laboratorio 2 aprox. USD 0,019 por ejecución; **el comprobante no se registró**. La entrada simplificada de los nueve renglones se comparó localmente con la ejecución exitosa y coincide; no se volvió a consultar a la IA con ella.
- **Limitaciones.** Una sola factura sin auditoría independiente por renglón; posible lectura incorrecta de códigos en zonas deterioradas; el IVA documental requirió clasificación manual; las métricas no se persisten. Detalle: [sección 40](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#40-ocr-liviano-terra-low-y-simplificación-de-laboratorio-2-16112026).

## Laboratorio 2 — E2E con Rojo Jorge A. Distribuciones y validación de PROMPT_6 — 16/11/2026

- Rojo Jorge A. Distribuciones, Factura A 0002-00086372, 18 renglones, modo UNIDADES, `gpt-6.1-terra` con razonamiento `low` y PROMPT_6: la primera ejecución cubrió 18/18 renglones en 32,5 s (costo estimado USD 0,0262) con Impuestos Internos `0` en los 18 y dos diferencias señaladas entre descripciones documentales y artículos SES; el operador aceptó la del renglón 7 (Speed Energy, 473 cc frente a 500 cc) y corrigió el matching incorrecto del renglón 12 (artículo SES 12928, Baggio Durazno 1,5 L, por el 7818, Baggio Durazno 1 L, con PackCompra operativo Unidades (1)); la segunda ejecución (18/18, 31,4 s, 13.622 tokens de entrada, 2.417 de salida y 196 de razonamiento, costo estimado USD 0,0257) incorporó el 7818, mantuvo `0` en Impuestos Internos y no repitió la advertencia del Baggio Durazno. En NuevoComprobante: neto gravado $255.057,15, IVA 21 % $53.562,00, Impuestos Internos $0,00, total calculado $308.619,15 contra total documental $308.619,15 (diferencia $0,00); **el comprobante no se registró**.
- **Conclusiones.** (1) PROMPT_6 quedó validado con una consulta real en un documento sin impuestos internos y la IA devolvió correctamente `0` (ausencia identificada documentalmente) en los 18 renglones, en lugar de `null`. (2) El circuito OCR → matching → Laboratorio 2 → NuevoComprobante llegó a una conciliación fiscal exacta. (3) La IA señaló una discrepancia real de matching (renglón 12) que el operador corrigió. (4) Repetir una consulta de aproximadamente USD 0,026 fue una decisión práctica frente a desarrollar un mecanismo de reutilización de ejecuciones. (5) La conciliación fiscal exacta no constituye por sí sola una auditoría independiente de cada costo o artículo: es la evidencia de una sola factura y no se verificó cada renglón por separado.
- Sin cambios de código, prompts ni contratos: es sólo documentación de la prueba. El resultado es el informado por el responsable del proyecto.
- Próximo trabajo de investigación: optimización del OCR. Evaluar sustituir GPT-5.6 Sol por un modelo más económico; auditar el prompt OCR actual y los campos que SES realmente consume; reducir tokens y eliminar interpretaciones económicas redundantes con Terra Low; revisar la necesidad de las consultas actuales de OCR e identificación de CUIT; conservar la evidencia documental necesaria para matching, Review y Laboratorio 2; y comparar precisión, costos y resultados antes de cambiar el OCR operativo. Referencia observada el 16/11/2026: una solicitud a GPT-5.6 Sol de 17.707 tokens totales con un gasto aproximado de USD 0,25; ese gasto no se atribuye al OCR de Rojo sin corroborarlo con el registro de ejecución. No está implementado ni decidido.

## Laboratorio 2 — modo documental UNIDADES/PACKS/MIXTO, PROMPT_5 y PROMPT_6; E2E Mayorista López — 15–16/11/2026

- **Modo documental confirmado por el operador.** Antes de consultar a Terra Low, la pantalla de Laboratorio 2 pregunta «¿Cómo expresa esta factura las cantidades de los artículos?»: **UNIDADES** (todos los renglones), **PACKS** (todos, con el Pack Compra confirmado de cada artículo) o **MIXTO** (UNIDAD o PACK por renglón). No hay valor predeterminado. El servidor resuelve la selección a una confirmación concreta por renglón y la envía en `confirmadoPorOperador.renglones`: `modoFacturacion` (UNIDAD o PACK), `unidadesPorPackConfirmadas` (con UNIDAD es `null`: no corresponde) y `packCompraConfirmadoRevision` (sin cambios: es la presentación de compra SES del artículo y no declara cómo factura el proveedor). Se agrega `modoFacturacionGeneral` como trazabilidad. La etiqueta de la entrada sigue siendo `LABORATORIO_IA_ENTRADA_2`.
- **Persistencia e invalidación.** La decisión se guarda en `modo-documental-laboratorio-2.json` (versión `LABORATORIO_2_MODO_DOCUMENTAL_1`), junto a las ejecuciones de la factura y separada del archivo de presentaciones del Laboratorio 1 (que no se toca). Está atada al SHA-256 del PDF: con otro PDF no vale y el modo vuelve a quedar pendiente. Cambiar la selección reconstruye la entrada; las ejecuciones anteriores conservan su entrada, su prompt y su huella. Con el modo pendiente (o MIXTO incompleto) la entrada no se prepara, `consultar` responde 422 `LABO2_ENTRADA_NO_PREPARADA` sin llamar a la IA, y «Consultar IA» permanece deshabilitado mientras se guarda o se reconstruye la entrada. Nuevo endpoint: `PUT /api/laboratorio-2/documentos/:id/modo-documental`.
- **`LABORATORIO_2_PROMPT_5`** (huella `0419…955f`): contrato coherente con el modo confirmado. Parte de PROMPT_2 y de la sección de combustibles de PROMPT_3 y reemplaza sólo las frases que hacían decidir a la IA la magnitud de la cantidad impresa: con UNIDAD la cantidad es física; con PACK es la cantidad impresa × `unidadesPorPackConfirmadas`; la magnitud confirmada no se duda ni se devuelve `null` por esa duda; las discrepancias reales con los importes se informan sin forzar valores. Con `modoFacturacion` null rigen las reglas anteriores. Sin reglas de proveedor. PROMPT_2 y PROMPT_3 no cambian.
- **`LABORATORIO_2_PROMPT_6`** (huella `eaac…c480`, prompt activo): PROMPT_5 íntegro con una definición explícita de `impuestoInterno`: importe si está identificado y cuantificado; **`0`** si el documento no informa impuestos internos ni indicios de que estén incluidos como concepto identificable (ausencia identificada documentalmente, no una afirmación de exención); `null` con explicación si hay indicios pero no se puede determinar el importe; `null` con la discrepancia informada si hay contradicciones. El backend no convierte `null` en `0`. **`LABORATORIO_2_PROMPT_6` fue validado con una consulta real a Terra Low (Rojo Jorge A. Distribuciones, Factura A 0002-00086372, 16/11/2026): devolvió `0`, y no `null`, en los 18 renglones, porque el documento no presenta impuestos internos.** Es evidencia de una sola factura sin ese tributo: los demás escenarios del prompt (impuesto identificado y cuantificado, indicios sin importe, contradicciones) todavía no tienen una consulta real propia. PROMPT_5 se conserva con su huella y sus ejecuciones.
- **Hidratación.** La hidratación hacia Review y NuevoComprobante acepta ejecuciones con PROMPT_3, PROMPT_5 y PROMPT_6.
- **Resultado E2E con Mayorista López (Factura A 0006-00002169, 18 renglones, modo UNIDADES, PROMPT_5).** Según el resultado informado por el responsable del proyecto: 18 artículos interpretados, cantidades y costos correctos, conciliación fiscal con diferencia cero y llegada a NuevoComprobante **sin registrar el comprobante**. Es la evidencia de una sola factura y no hay una auditoría independiente documentada de ese resultado. En esa corrida Terra Low devolvió `impuestoInterno: null` en los 18 renglones aunque la factura no presenta ese tributo; eso motivó PROMPT_6. Una corrida previa con la entrada sin modo confirmado (cantidades desconocidas) devolvió `cantidadFisica` y `costoUnitarioFisico` en null, que es lo que corrige el modo documental.
- Validación local (16/11/2026): frontend 1128/1128; build correcto; backend 2165 pruebas, 2110 aprobadas y 32 fallos ajenos a este cambio (27 de PackCompra, 3 de infraestructura PostgreSQL, el blindaje de nombres de proveedor y `laboratorio2EconomicaV2.test.mjs`, de otra línea experimental, que todavía asume `LABORATORIO_2_PROMPT_3` como prompt activo). Sin llamadas a OpenAI en la implementación de PROMPT_6.

## Laboratorio 2 — E2E experimental con Giuseppe de la Toscana S.A. A 0026-00073210 — 15/11/2026

- Se completó y verificó, con auditoría independiente, el recorrido captura móvil → OCR V2 → matching SES → PackCompra confirmado por el operador → Terra Low (COMPACTA_1) → Review de Laboratorio 2 → precarga de NuevoComprobante sobre una factura real. **No se registró ningún comprobante** y no hubo escrituras productivas en PostgreSQL ni HFSQL.
- Proveedor por CUIT: el contexto del laboratorio identifica al proveedor SES con el resolver existente (CUIT exacto, una única coincidencia activa) cuando el documento no tiene proveedor asociado; no persiste la asociación.
- Matching: Laboratorio 2 muestra los candidatos del fuzzy existente de Review V2 antes del buscador manual; ninguno se elige ni confirma solo y el algoritmo no cambió. El endpoint exige un documento `PENDIENTE`.
- Buscador de artículos: el servidor traduce el ID local del proveedor a HFSQL en las búsquedas por descripción, código de proveedor, código de barras y código SES; proveedor 0 se envía literalmente a WinDev (búsqueda general) y los proveedores inválidos se rechazan sin consultar a WinDev. La búsqueda por descripción ya no selecciona sola un resultado único; las búsquedas por código exacto conservan la selección automática. El componente es compartido por todos sus consumidores.
- Puente a Review: se distinguen artículos, conceptos comerciales materializables y conceptos fiscales del pie. La Percepción IVA ($3.101,24) ya no se materializa como ítem ni se reconstruye como residual de $3.101,23; conserva su identidad e importe documental exacto y requiere la identificación del tributo por el operador. El total documental ($128.184,41) se conserva y la diferencia de $0,01 queda como advertencia visible, sin distribuirse ni corregirse. Los estados incompletos o contradictorios se rechazan.
- Alcance y límites: una sola factura; se apoya en la evidencia OCR V2 persistida (no incorpora la evolución futura de Luna); la economía no tuvo verificación matemática independiente; la escritura de PackCompra en HFSQL sigue sin verificarse. Review V2/V3 permanece como flujo operativo.
- Validación: frontend 1122/1122. Backend 2144 pruebas con 31 fallos ajenos (27 de PackCompra, 3 de infraestructura PostgreSQL y el blindaje de nombres de proveedor, que señala archivos de Laboratorio 2 previos a esta tarea). Detalle: [Laboratorio 2 — E2E Giuseppe](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#37-laboratorio-2--e2e-experimental-con-giuseppe-de-la-toscana-sa-a-0026-00073210-15112026).

## PackCompra proveedor-artículo — transporte de la decisión hacia WinDev (escritura HFSQL sin verificar)

- Review vuelve a consultar la ficha con el proveedor del comprobante (la relación proveedor-artículo), no propone Pack Compra 1 por omisión: sin relación, o con Pack Compra vacío/nulo/0 (pendiente), el operador indica UNIDADES (1) o PACK (N). Se elimina la casilla «Guardar Pack Compra para este proveedor»: la escritura se deriva del valor confirmado y del maestro vigente, nunca de un flag histórico.
- La precarga normal y CONTINGENCIA transporta la decisión confirmada; NuevoComprobante permite fijarla o corregirla en el ingreso manual y la envía (`pack_compra`, `actualizar_pack_compra`).
- El backend la incorpora al payload unificado (`actualizarPackCompra`, `packCompra`), activa WinDev aunque sea la única actualización y rechaza valores no positivos y cualquier contradicción de Pack Compra entre renglones del mismo artículo, con o sin flag de escritura. Sin cambios en remitos, Laboratorios ni WinDev.
- Alcance real: está implementado el transporte desde Node hacia WinDev. La escritura efectiva de PackCompra en HFSQL **no fue verificada** y requiere una prueba real; la decisión confirmada en Review se guarda en PostgreSQL.

## Laboratorio 2 — LABORATORIO_2_PROMPT_3 (impuesto interno de combustibles)

- Las ejecuciones nuevas del Laboratorio 2 usan `LABORATORIO_2_PROMPT_3` = `LABORATORIO_2_PROMPT_2` íntegro + una sección final con el contrato económico SES del impuesto interno de combustibles (`backend/src/domain/laboratorioIa/promptsLaboratorio2.js`). PROMPT_2 se conserva sin cambios (huella `4e29…2d77`) y puede reconstruirse; PROMPT_3 tiene huella `3366…0aa1`.
- Motivo: PROMPT_2 pedía el impuesto interno «que el documento muestra para ese renglón»; en Trafigura/Puma A 01111-00197635 el ICL/ITC y el IDC figuran con esos nombres y la IA devolvió `impuestoInterno: null` aunque tenía los componentes (resultado PARCIAL en la auditoría). La sección es general (sin reglas de proveedor): ITC e ICL son el mismo componente (no se suman entre sí); con ICL/ITC e IDC discriminados `impuestoInterno = ICL/ITC + IDC` por renglón; un total informado se devuelve tal cual; un solo componente sin total, o sin evidencia, es `null` con la incertidumbre explicada; sin inventar valores ni tablas externas; impuestos incluidos o adicionales sin duplicarlos; IVA y percepciones aparte.
- No cambian el esquema ni la estructura de la respuesta, SES no calcula nada del impuesto, y las ejecuciones guardadas (cada una registra su versión y huella de prompt) no se tocan.

## Laboratorio IA — ajuste de límite y diagnóstico INTEGRAL_5 — 01/11/2026

- La primera consulta real INTEGRAL_5 iniciada desde Laboratorio IA 1 para Lincoln Refrescos A 0004-00257592 llegó correctamente a 8/8 confirmaciones de matching y presentación y al diálogo de consulta, pero finalizó `FALLIDA`: OpenAI devolvió `status: incomplete` al alcanzar exactamente 60.000 tokens de salida.
- Como antecedente, la ejecución experimental exitosa sobre Lincoln A 0004-00254179 había utilizado 67.415 tokens de salida con un límite de 128.000.
- Las nuevas consultas INTEGRAL_5 de Laboratorio IA 1 usan exclusivamente `max_output_tokens: 128000`; los demás circuitos conservan sus límites anteriores. No se modificaron prompt, esquema, razonamiento, timeout ni política de reintentos.
- Las futuras respuestas `incomplete` permanecen `FALLIDA`, con `respuestaOriginal: null`, y conservan por separado el estado del proveedor, `incomplete_details`, `response.id`, `_request_id`, texto parcial y métricas disponibles. Ese contenido no se valida ni se ejecuta como respuesta económica.
- No se incorporó recuperación, continuación ni reintento automático. La respuesta parcial de la ejecución ya fallida no pudo recuperarse porque el circuito anterior no la había persistido.
- El límite ampliado no garantiza que una respuesta finalice y puede aumentar el costo de una consulta. La interpretación económica real integrada continúa pendiente de una ejecución `completed`.
- Cierre verificado sin llamadas nuevas a OpenAI ni escrituras en PostgreSQL/HFSQL: backend 346/346, frontend 80/80 y `git diff --check` correcto.

## Laboratorio IA — Etapa 2.4: consultas activas INTEGRAL_5 — 31/10/2026

- El único botón «Nueva consulta IA» de Laboratorio IA 1 usa ahora `LABORATORIO_IA_ENTRADA_2`, `LABORATORIO_IA_PROMPT_7` y la respuesta `LABORATORIO_IA_INTEGRAL_5`, mediante el constructor original `construirSolicitudIntegral5`. No queda una ruta pública para iniciar consultas INTEGRAL_3.
- El backend reconstruye la entrada desde el documento y las confirmaciones persistidas de matching y presentación de la sección C; el navegador no aporta esos datos. Antes de crear la ejecución o llamar a la IA se vuelven a validar documento, PDF, OCR y vigencia de las confirmaciones. La entrada enviada es la misma que se conserva en la ejecución.
- Se reutilizan el endpoint, la protección de concurrencia, el almacenamiento, el historial y el evaluador económico existentes. La protección mantiene la Opción A aprobada para DEV: una sola llamada por confirmación, sin reintentos ni idempotencia adicional. Las ejecuciones INTEGRAL_1/2/3 siguen consultables con sus visores históricos.
- Una respuesta INTEGRAL_5 se conserva literalmente. Si su estructura es inválida, la ejecución puede quedar `COMPLETADA`, pero no se realiza evaluación económica. Los errores de API quedan registrados como `FALLIDA`. Esta etapa no incorpora confirmación ni aprendizaje de reglas.
- No se realizaron llamadas reales a la API ni escrituras en PostgreSQL/HFSQL. Validación: backend **342/342**, frontend **80/80**, ESLint del alcance y `git diff --check` correctos.
- Permanecen pendientes la prueba manual E2E en navegador con backend real y la primera consulta real INTEGRAL_5 desde Laboratorio IA 1, que requiere autorización expresa. Los fixtures sintéticos no tienen correspondencia económica completa con la factura; `interpretarIntegral3` se conserva sin ruta pública; y un reinicio del servidor durante una consulta puede dejar una ejecución `INICIADA`, comportamiento preexistente.

## Laboratorio IA — Etapa 2.3: evaluación económica INTEGRAL_5 — 31/10/2026

- El detalle de una ejecución `LABORATORIO_IA_INTEGRAL_5` integra el evaluador experimental existente `evaluarRespuestaIntegral5`. Antes de ejecutar exige una respuesta estructuralmente válida y una entrada `LABORATORIO_IA_ENTRADA_2`; trabaja exclusivamente sobre copias en memoria, sin persistir la evaluación ni realizar consultas IA.
- El visor específico de INTEGRAL_5 muestra por renglón y en el pie fiscal las fórmulas y condiciones originales, sus operandos y datos, alternativas, valores declarados por la IA, resultados calculados por SES, verificaciones documentales y la conversión posterior por PackVenta a magnitudes SES. Las discrepancias permanecen visibles y no se corrigen silenciosamente.
- La comparación IA–SES reutiliza los veredictos, diferencias y tolerancias del ejecutor original (`EXACTO`, `PRECISION_INTERMEDIA`, `POR_REDONDEO`, `DIFERENCIA` y `NO_COMPARABLE`). En particular, `100 / 6` declarado como `16.67` queda `POR_REDONDEO`, con tolerancia `0.005`, y no como discrepancia.
- INTEGRAL_1/2/3 y el botón vigente «Nueva consulta IA» permanecen intactos; esta etapa no confirma ni aprende reglas. Quedan pendientes la Etapa 2.4 para cambiar la consulta activa a INTEGRAL_5, la incorporación controlada —con autorización separada— de la ejecución real del 29/10 al almacén experimental de Laboratorio 1, la prueba manual del visor y una etapa posterior de confirmación y persistencia de reglas. Incorporar aquella ejecución histórica no habilita nuevas consultas IA.
- Para recuperar el detalle de las comparaciones se repite en memoria la ejecución aritmética determinística sobre las mismas copias; no se vuelven a evaluar `condicionJs` y no se observó inconsistencia funcional. Validación: backend **332/332**, frontend **71/71**, ESLint del alcance y `git diff --check` correctos.

## Laboratorio IA — Etapa 2.2: contratos e históricos compatibles — 31/10/2026

- Laboratorio 1 reconoce por su identificador real las respuestas `LABORATORIO_IA_INTEGRAL_1`, `_2`, `_3` y `_5`. La versión declarada dentro de una respuesta JSON es autoritativa; la versión registrada en la ejecución sólo se usa cuando no existe respuesta JSON.
- Una respuesta JSON sin versión textual válida queda `SIN_VERSION`, y una versión textual desconocida queda `NO_ADMITIDO`; ambos estados deshabilitan visualización económica, derivaciones, reverificación, decisiones y validación estructural. Se corrigió el bloqueante que permitía que un JSON `{}` heredara incorrectamente la versión INTEGRAL_3 registrada.
- INTEGRAL_1/2/3 conservan sus capacidades históricas. INTEGRAL_5 reutiliza literalmente `validarRespuestaIntegral5` para validar su estructura y muestra la respuesta original sin normalizarla ni pasarla por el análisis económico de INTEGRAL_3. Su visualización económica, derivaciones, reverificación y decisiones permanecen pendientes para una etapa posterior.
- La lista y el detalle de ejecuciones muestran versión y estado del contrato. Las validaciones estructurales se recalculan sólo para lectura y no sobrescriben las validaciones ni los archivos históricos. «Nueva consulta IA» continúa usando INTEGRAL_3; no hubo consultas IA ni cambios en Review, PostgreSQL o HFSQL.

## Laboratorio IA — Etapa 2.1: preparación de entrada INTEGRAL_5 — 31/10/2026

- Laboratorio 1 puede construir `LABORATORIO_IA_ENTRADA_2` desde la evidencia OCR vigente y las confirmaciones experimentales de matching y presentación del Paso 1. La sección D permite consultar el estado de preparación y, sólo cuando está completo, visualizar el JSON INTEGRAL_5; «Nueva Consulta IA» continúa usando el circuito histórico de INTEGRAL_3.
- El artículo confirmado experimentalmente es autoritativo para esta entrada aunque difiera del matching productivo. Tanto `confirmadoPorOperador` como `conocidoPorSes` usan ese artículo y su ficha maestra exacta; el matching productivo queda únicamente como diagnóstico fuera del contrato. Si la ficha confirmada no está disponible, no se sustituye por la productiva.
- La preparación rechaza confirmaciones incompletas, invalidadas o con evidencia desactualizada. También comprueba que documento, hash del PDF y evidencia OCR permanezcan iguales entre la validación inicial, la lectura de confirmaciones y el contexto que construye la entrada final; el hash se compara sin distinguir mayúsculas. Los conceptos documentales excluidos del matching obligatorio se conservan como evidencia.
- Se corrigieron los dos bloqueantes de auditoría: autoridad del matching experimental y consistencia documental entre lecturas, incluido el hash del PDF de la entrada final. El riesgo conocido del uso de `node:vm` en el intérprete económico experimental de desarrollo permanece aceptado y fuera de esta etapa; la preparación 2.1 no ejecuta ese intérprete.
- Sin consultas IA, ejecución de fórmulas, escrituras en PostgreSQL/HFSQL, cambios en Review, modificaciones de históricos ni alteraciones de INTEGRAL_3.

## Laboratorio IA — Paso 1: matching experimental y presentaciones — 30/10/2026

- Laboratorio 1 integra en su matching existente la confirmación experimental, por renglón, de la correspondencia con el artículo SES y de la presentación facturada (`UNIDAD` o `PACK` con unidades por pack). Las decisiones se guardan en `presentaciones-matching.json`, fuera de PostgreSQL y HFSQL, vinculadas a empresa, documento, PDF, renglón, artículo y huella de evidencia.
- Los cambios de artículo se sincronizan por renglón: PUT y POST se serializan, cada mutación se reconcilia con GET y un estado incierto queda bloqueado hasta una lectura satisfactoria. Una confirmación invalidada se conserva como historial y no se reactiva al volver al artículo anterior.
- Al reabrir o recargar, sólo se reconstruye el matching experimental respaldado por una confirmación `CONFIRMADO`, con correspondencia verificada y evidencia vigente. Los borradores, registros invalidados, evidencia desactualizada, conflictos con el matching productivo y artículos que no pueden resolverse no se restauran. Las correcciones locales sin confirmación vigente se pierden; es una limitación aceptada para cerrar este paso.
- Validación manual con Lincoln Refrescos A `0004-00257592`: el renglón 1 recuperó tras F5 el artículo SES 526 y PACK ×6; en el renglón 2, cambiar SES 527 PACK ×6 por SES 5342 invalidó definitivamente la confirmación anterior y F5 no la reactivó. No se comprobó la recuperación visual del historial después de F5.
- Sin cambios en «Nueva Consulta IA», Review productivo, PostgreSQL, HFSQL, datos maestros ni lógica económica de INTEGRAL_5; no hubo llamadas a la IA.

## Laboratorio IA — INTEGRAL_5: ejecución real y reutilización experimental — 29/10/2026

- La consulta real preparada para INTEGRAL_5 se ejecutó una sola vez sobre Lincoln A 0004-00254179. SES reprodujo 110/110 derivaciones exactamente; 99 condiciones fueron ejecutables, 88 selecciones correctas y 22 quedaron pendientes por la abstención de `ivaAlicuota`. Los 11 renglones convirtieron a magnitudes SES y conciliaron su neto. El veredicto congelado permanece `NO_CUMPLE_TODOS_LOS_OBJETIVOS`; no se recalificaron criterios históricos.
- Se agregó un repositorio experimental, fuera de Git y sin persistencia productiva, que agrupa 44 instancias históricas en 8 candidatas necesarias para cantidad física y costo físico. Conserva fórmulas y condiciones JavaScript originales, procedencia, dependencias, estados y huellas; excluye la alícuota maestra de IVA como regla IA.
- La reutilización delega en el evaluador JavaScript aislado, el selector y el ejecutor existentes; exige confirmación separada, verifica proveedor/formato y se abstiene ante datos faltantes, ninguna condición o contradicción. Las pruebas sólo usan una confirmación marcada como fixture sintético.
- Los casos PACK 6/12/24, cantidades enteras y no convencionales, bonificaciones, costo físico y PackVenta (`null = 1` y valores mayores) dieron los resultados esperados. `1.006`, `1.500`, UNIDAD, presentación no confirmada y precio faltante quedaron pendientes; dos alternativas verdaderas produjeron contradicción sin selección.
- Sin cambios en Review V2, PostgreSQL, HFSQL, matching, respuesta histórica o criterios congelados. No se llamó a la API durante este bloque y no se realizó commit. Detalle: [ejecución y reutilización experimental de INTEGRAL_5](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#34-laboratorio-ia--integral_5-ejecución-real-y-resultado-congelado-29102026).

## Laboratorio IA — INTEGRAL_5: criterios congelados y script de consulta (sin ejecutar) — 29/10/2026

- **Criterios de éxito congelados** antes de consultar (I1 a I7 obligatorios, I8 informativo), con los cuatro niveles que no se confunden (fórmula exacta, condición ejecutable, condición que selecciona bien, regla potencialmente reutilizable) y una línea de base de INTEGRAL_4. La reutilización nunca se da por demostrada con la factura original.
- **Script de consulta** de una sola inferencia, con verificación previa del PDF, de las huellas y de las 11 presentaciones; sin reintentos. Pruebas sintéticas de variación de packs.
- **PackVenta null = 1** documentado como regla del sistema (no se extiende a PackCompra ni a la presentación confirmada).
- Las dependencias de INTEGRAL_3 (paso 2) e INTEGRAL_4 se registraron en commits propios. No se llamó a la API. Detalle: [Laboratorio IA — INTEGRAL_5: criterios y consulta](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#33-laboratorio-ia--integral_5-criterios-de-éxito-congelados-y-consulta-29102026).

## Laboratorio IA — INTEGRAL_5: contrato y preparación (sin ejecutar) — 29/10/2026

- **Entrada, prompt y contrato** de INTEGRAL_5: la IA recibe la presentación confirmada por el operador y devuelve cantidad y costo en unidades físicas con fórmulas y condiciones reutilizables; SES convierte a magnitudes SES con PackVenta (null = 1, sólo para PackVenta). El prompt de INTEGRAL_4 se adaptó sin contradicciones y los históricos no se modificaron.
- **Infraestructura experimental:** resolución del origen `PRESENTACION_CONFIRMADA`, evaluación aislada de condiciones, detección de contradicciones y conversión a magnitudes SES, con un informe comparable con el de INTEGRAL_4. Verificación local previa de los 11 artículos confirmados, del PDF, del OCR y de la evidencia de INTEGRAL_4.
- No se llamó a la API ni se ejecutó el experimento; no se modificó Review V2 ni los experimentos anteriores. Detalle: [Laboratorio IA — INTEGRAL_5: contrato y preparación](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#32-laboratorio-ia--integral_5-contrato-y-preparación-sin-ejecutar-29102026).

## Laboratorio IA — INTEGRAL_5: pantalla de matching y presentación confirmada — 29/10/2026

- **Pantalla local del laboratorio** para confirmar, por artículo, la correspondencia con SES y la presentación facturada (UNIDAD o PACK y unidades por pack). Lee los datos de la ejecución original usada por INTEGRAL_4 y guarda las confirmaciones en un JSON fuera del repositorio, sin PostgreSQL ni HFSQL.
- Nada se precarga ni se deduce de las descripciones; PACK exige unidades enteras mayores que cero y un renglón sin artículo SES no se confirma.
- Es exclusiva del laboratorio: no modifica el circuito productivo Review V2 ni llama a la IA. Detalle: [Laboratorio IA — INTEGRAL_5: pantalla de matching](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#31-laboratorio-ia--integral_5-pantalla-de-matching-y-presentación-confirmada-29102026).

## Laboratorio IA — INTEGRAL_3: consulta de condiciones preparada (sin ejecutar) — 28/10/2026

- **Solicitud, ejecutor controlado y evaluador** para una única consulta que traduzca las condiciones narrativas de las 110 derivaciones a condiciones ejecutables. No se llamó a la API; la ejecución real requiere autorización explícita y la confirmación de la huella de la solicitud revisada.
- **Correcciones de auditoría:**
  - la solicitud incluye la evidencia documental original (encabezado de la columna de descripción y, por renglón, `numeroLinea`, `descripcionImpresa` y `valorImpreso`) para poder fundar patrones de texto;
  - antes de llamar se comprueba que las rutas de solicitud y respuesta sean distintas, escribibles, fuera del repositorio y no existentes, y la respuesta se reserva con escritura exclusiva; si algo falla, no se llama.
- Se corrigió en el documento técnico el hash del esquema de la sección 29. Sin cambios en el intérprete, la gramática, las fórmulas originales ni producción. Detalle: [Laboratorio IA — consulta de condiciones de INTEGRAL_3](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#30-laboratorio-ia--consulta-de-condiciones-de-integral_3-preparada-sin-ejecutar-28102026).

## Laboratorio IA — INTEGRAL_3 preparado para condiciones ejecutables — 28/10/2026

- **Catálogo de derivaciones** de `INTEGRAL_3` con identificadores estables (`R10.netoLinea`, `PIE.…`) y huella de integridad por derivación y del conjunto. Las fórmulas y los operandos se conservan sin cambios y el catálogo detecta cualquier modificación.
- **Contrato de entrada y salida** para que una consulta posterior a la IA devuelva sólo condiciones ejecutables asociadas a esas derivaciones, validadas con el intérprete existente.
- **Adaptador experimental** que evalúa las condiciones y selecciona la fórmula original aplicable (una alternativa verdadera → aplica; ninguna → pendiente; varias alternativas distintas → abstención) delegando la lectura de operandos y el cálculo en el ejecutor de derivaciones.
  - Las instancias estructuralmente equivalentes de una misma fórmula forman una sola alternativa: no producen contradicción y todas deben dar el mismo resultado.
  - Las condiciones pueden leer textos impresos con los patrones seguros de las reglas IA (`validarPatron`), por ejemplo para distinguir `X6` de `4X6`.
  - El catálogo debe estar vinculado a la respuesta histórica o a una huella congelada externa: uno alterado y rehuellado se rechaza.
  - Huella del catálogo original de Lincoln A 0004-00254179 (referencia externa): `51e7560960edffb9dddfe0ea5ad57d4d2687e12f234a3fc9adc1e4435cf6b04b`.
- Sobre la ejecución real de Lincoln A 0004-00254179, las 110 derivaciones se ejecutan literalmente igual que con el ejecutor existente (0 diferencias). No es una validación económica.
- No se consultó a OpenAI ni se usó la segunda factura. Sin cambios en la gramática, el ejecutor, el intérprete, producción, Review, NuevoComprobante ni la base de datos. Pruebas: `backend/tests/laboratorioIaCondicionesDerivaciones.test.mjs` (18, con fixtures técnicos). Detalle: [Laboratorio IA — INTEGRAL_3 y condiciones ejecutables](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#29-laboratorio-ia--integral_3-preparado-para-condiciones-ejecutables-28102026).

## Laboratorio IA — experimento 4: criterios congelados (sin ejecutar) — 27/10/2026

- **Criterios del experimento 4** (versión 2), congelados antes de consultar: F1–F5 y E1–E7 idénticos al experimento 3, más los nuevos criterios estructurales sobre la justificación semántica del `_5`.
  - **F6:** ids y referencias íntegros.
  - **E8:** las lecturas de datos impresos están vinculadas a una interpretación.
  - **E10:** las lecturas abiertas tienen un supuesto de maestro u operador.
  - **Precedencia:** FRACASO > ÉXITO (E1–E8 y E10) > ÉXITO PARCIAL > SIN MEJORA.
- **E9 es un diagnóstico informativo:** alternativas apoyadas en contrastes CONTRADICE. Se revisó antes de la primera consulta: el `_5` admite ese apoyo si la condición excluye los casos contradichos, y eso se revisa a mano.
- **Revisión manual informativa** con la rúbrica RM1–RM7 (incluye E9 en RM2 y RM5, y E11 en RM6). No modifica el resultado.
- **Instrumentación:** `criteriosExperimento4ReglasIa.js` y `aplicarCriteriosExperimento4ReglasIa.mjs`, que validan con el esquema `_5`. La línea de base reproduce exactamente los resultados históricos de las respuestas 1–3, con los criterios semánticos en NO_APLICA.
- **El experimento 4 todavía no se ejecutó.** Sin cambios en el ejecutor, el evaluador, producción ni la base de datos, y la versión por omisión sigue siendo `_4`. Pruebas: `backend/tests/laboratorioIaCriteriosExperimento4.test.mjs`. Detalle: [Laboratorio IA — experimento 4: criterios](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#28-laboratorio-ia--experimento-4-criterios-congelados-preparación-sin-ejecutar-27102026).

## Laboratorio IA — instrucciones _5: interpretar antes de formalizar — 27/10/2026

- **Instrucciones `_5`:** piden interpretar antes de formalizar (observar, interpretar, contrastar, formalizar y comprobar), con `interpretacionesSemanticas` y vínculos `interpretacionesIds` por alternativa.
  - Se integran como versión seleccionable con su propio esquema estricto; `_2`, `_3`, `_4`, su esquema y su ejemplo no cambian, y la vigente por omisión sigue siendo `_4`.
  - SES conserva la justificación y verifica su estructura (ids, referencias, lecturas sin interpretación, contradicciones, lecturas abiertas sin supuesto) sin lógica económica.
  - `respuestaAConjunto`, la gramática y el ejecutor no cambian.
  - El `_5` todavía no se consultó.
- Sin cambios en producción, Review, NuevoComprobante ni la base de datos. Pruebas: `backend/tests/laboratorioIaReglasIaV5.test.mjs`. Detalle: [Laboratorio IA — instrucciones _5](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#27-laboratorio-ia--instrucciones-_5-interpretar-antes-de-formalizar-27102026).

## Laboratorio IA — reglas IA: consultas 2 y 3 y evaluador ampliado — 27/10/2026

- **Consultas 2 y 3 (prompts `_3` y `_4`):** cada una con una única llamada autorizada; las respuestas quedan congeladas sin corregir.
  - **Consulta 2:** el neto deja de depender de la presentación y la robustez tipográfica llega a 20/20. Pero se pierden condiciones de validez: `1.5` se lee como 506 unidades y algunos códigos como presentación.
  - **Consulta 3:** las cantidades inválidas quedan pendientes y los supuestos vuelven a declararse. Siguen los códigos leídos como presentación, y aparece un neto extraído de PRECIO con un centavo de diferencia.
  - Ambas dan FRACASO según los criterios congelados de cada una.
- **Evaluador experimental:**
  - conjuntos nuevos (tipográfico, dependencias y riesgo, validez de cantidad, códigos y números, ambiguas acotadas) con dimensiones de cobertura, exactitud, incertidumbre y certeza semántica;
  - referencias `INDETERMINABLE` y `ACOTADA` (referencia experimental, no regla de negocio de SES);
  - constantes juzgadas por su función;
  - diagnósticos que no cuentan como criterios.
- Sin cambios en producción, Review, NuevoComprobante ni la base de datos. Pruebas: `backend/tests/laboratorioIaReglasIa.test.mjs`. Detalle: [Laboratorio IA — consultas 2 y 3](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#26-laboratorio-ia--reglas-ia-consultas-2-y-3-y-evaluador-ampliado-2627102026).

## Laboratorio IA — reglas condicionales generadas por IA (experimento 4) — 26/10/2026

- **Componentes nuevos (experimentales, ningún servicio los usa):**
  - Extensión del ejecutor `ejecutorDerivaciones.js`: `parteEntera`, `parteDecimal` y condiciones (`analizarCondicion`, `evaluarCondicion`) con comparadores, `y`, `o`, `no` y `existe`, en lógica de tres valores. Las fórmulas existentes se evalúan igual.
  - `scripts/experimentos/reglasCondicionalesLaboratorioIa.js`: ejecuta reglas `LABORATORIO_IA_REGLAS_CONDICIONALES_1` (operandos de celda, texto, pie y derivados; alternativas con condición, fórmula y supuestos; controles). Una sola alternativa verdadera se aplica; ninguna deja el valor pendiente; más de una, contradicción.
  - `contratoReglasIaLaboratorioIa.js` (esquema estricto y prompt `LABORATORIO_IA_PROMPT_REGLAS_2`), `consultarReglasIaLaboratorioIa.mjs` (solicitud en seco por omisión; una consulta con `--ejecutar`), `evaluacionReglasIaLaboratorioIa.js` y `evaluarReglasIaLaboratorioIa.mjs` (origen, factura no vista y ocho variantes contra referencias que la IA no ve).
- **Primera consulta real (única, autorizada):** sobre Lincoln A 0004-00254179, la IA escribió seis reglas, incluida sin ayuda la notación presentaciones.unidades sueltas de la cantidad. La respuesta queda congelada (SHA-256 `d75e0b2a…c5c`) y su evidencia se conserva fuera del repositorio.
- **Resultado:** 103 correctos, 1 distinto por orden de redondeo del costo unitario y 18 no obtenidos; 104 corroboraciones de control sensibles; 148/148 pruebas del Laboratorio IA. En la factura no vista, «PETX6» y «PET6» quedan pendientes.
- **Corrección del evaluador:** la sensibilidad de los controles se mide por renglón, descarta perturbaciones que no cambian el valor o lo vuelven negativo y usa una perturbación aditiva para los ceros. La corroboración se informa como coherencia numérica, no como unicidad semántica.
- **Limitaciones e hipótesis:** patrones de texto estrictos ante variantes tipográficas, dependencias matemáticas innecesarias (el neto exige la presentación), controles que prueban coherencia y no unicidad, y orden de redondeo no fijado. El próximo experimento debería pedir fórmulas con dependencias mínimas y patrones tipográficamente robustos. Sin cambios en producción, Review, NuevoComprobante ni la base de datos. Pruebas: `backend/tests/laboratorioIaReglasCondicionales.test.mjs` y `backend/tests/laboratorioIaReglasIa.test.mjs`. Detalle: [Laboratorio IA — reglas condicionales generadas por IA](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#25-laboratorio-ia--reglas-condicionales-generadas-por-ia-experimento-4-26102026).

## Laboratorio IA — continuidad V3 → Review V2 → NuevoComprobante (experimento 3) — 26/10/2026

- **Componentes nuevos:** módulo puro `scripts/experimentos/proyeccionReviewLaboratorioIa.js` y script de sólo lectura `scripts/experimentos/proyectarReviewLaboratorioIa.mjs`. Proyectan la economía que la reutilización de fórmulas obtiene para otra factura hacia los contratos vigentes de Review V2.
  - Por valor: evidencia, fórmula, dependencias, condiciones, matching, intervención del operador y clasificación `VERIFICADO`, `REQUIERE_OPERADOR` o `NO_REPRESENTABLE_EN_V2`.
  - Separan la economía documental de la operativa SES, que sin matching queda pendiente.
  - Traducen las plantillas V3 a reglas V2 (`PRECIO_COSTO` e `IMP_INTERNO`) y las validan con el validador vigente.
  - Con `--simular`, recorren el camino hasta los ítems de NuevoComprobante y el control del Total SES con datos de prueba.
- **Resultado:** sobre Lincoln A 0004-00254179 → A 0004-00257592, la regla `P.UNIT [UNITARIO_DOCUMENTAL] − BONIF. [TOTAL_LINEA]` reproduce con el evaluador de Review los 8 costos V3. El Total SES queda en banda automática (0.00728).
  - Los costos no quedan verificados: dependen de la presentación, que sólo el maestro corrobora.
  - «PET6» queda como decisión del operador.
  - La conciliación de Review advierte en los totales impresos porque la columna PRECIO incluye la percepción.
  - La procedencia, las condiciones y las dependencias V3 no se representan en el contrato vigente.
- **Límites y pruebas:** no se implementó la integración productiva ni la persistencia de fórmulas V3. Sin cambios en Review, Wizard V2, NuevoComprobante, contratos ni esquema. Pruebas: `backend/tests/laboratorioIaProyeccionReview.test.mjs`. Detalle: [Laboratorio IA — continuidad V3 → Review](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#24-laboratorio-ia--continuidad-v3--review-v2--nuevocomprobante-experimento-3-26102026).

## Laboratorio IA — reutilización de fórmulas entre facturas (experimento 2) — 25/10/2026

- **Componentes nuevos:** módulo puro `scripts/experimentos/reutilizacionFormulasLaboratorioIa.js` y script de sólo lectura `scripts/experimentos/reutilizarFormulasLaboratorioIa.mjs`. Aplican las derivaciones `INTEGRAL_3` de una ejecución guardada a otra factura del mismo formato, sin OpenAI y sin matching.
  - Del destino usa sólo el OCR, leído de un archivo o de PostgreSQL con `findUnique`.
  - Verifica la compatibilidad documental (CUIT, tipo, punto de venta, columnas reasociadas por encabezado y pie).
  - Agrupa las fórmulas del origen en plantillas validadas contra el origen y las elige por rasgos documentales del renglón.
  - Ejecuta con el ejecutor de derivaciones y concilia contra el pie sin distribuir diferencias.
- **Cambio en el ejecutor:** nueva opción `compararConDeclarado: false` para calcular sin valores declarados. Su comportamiento por defecto no cambia.
- **Resultado:** sobre Lincoln A 0004-00254179 → A 0004-00257592, los 8 renglones tienen neto, y 7 tienen además cantidad física y costo por unidad física. La presentación «PET6» queda condicional. La suma de netos difiere en 0.01 del SUBTOTAL.
- **Límites y pruebas:** sin persistencia de reglas ni cambios en Review, matching, contratos ni esquema. Pruebas: `backend/tests/laboratorioIaReutilizacionFormulas.test.mjs`. Detalle: [Laboratorio IA — reutilización de fórmulas](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#23-laboratorio-ia--reutilización-de-fórmulas-entre-facturas-experimento-2-25102026).

## Laboratorio IA — ejecución determinística de derivaciones (experimento) — 25/10/2026

- Ejecutor experimental `LABORATORIO_IA_EJECUCION_DERIVACIONES_1` (`ejecutorDerivaciones.js`, puro y aislado; ningún servicio lo usa) y script de sólo lectura `scripts/experimentos/ejecutarDerivacionesLaboratorioIa.mjs`. Ejecuta las fórmulas del contrato `INTEGRAL_3` con una gramática mínima (`+ - * /`, paréntesis, `redondear`), sin `eval` y con Decimal `ROUND_HALF_UP`. Los operandos salen de las fuentes (OCR, pie, maestro) o de ejecutar la derivación referenciada, nunca del valor declarado; lo que sólo afirma la IA (números leídos en un texto, constantes propuestas) se informa como supuesto. Rechaza referencias inexistentes, ciclos, identificadores no declarados, división por cero, expresiones no admitidas y magnitudes incompatibles. Sobre Lincoln A 0004-00254179: 110 derivaciones reproducidas (53 desde fuentes, 57 con supuestos), sin diferencias. La reproducción no aprueba la reutilización. Detalle: [Laboratorio IA — ejecución de derivaciones](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#22-laboratorio-ia--ejecución-determinística-de-derivaciones-experimento-25102026).
- Corrección del cliente del laboratorio (`ejecucionDesde`): conserva `derivaciones`, que la pantalla no recibía.

## Laboratorio IA — derivaciones económicas — 25/10/2026

- Contrato experimental `LABORATORIO_IA_INTEGRAL_3` y prompt `LABORATORIO_IA_PROMPT_5`: cada valor económico determinado del renglón, cada descuento y cada concepto del pie llevan su derivación (fórmula con identificadores; operandos con origen, referencia estructurada, magnitud y valor; condiciones estructurales, semánticas o supuestos; reutilización propuesta por la IA). Es aditivo: los valores, el verificador `LABORATORIO_IA_VERIFICACION_4`, las tolerancias y el total no cambian. SES analiza la estructura y contrasta cada operando con su dato (`LABORATORIO_IA_DERIVACIONES_1`) sin ejecutar las fórmulas ni aprobar su reutilización; la interfaz las muestra plegadas en el detalle del renglón y del pie. Las ejecuciones guardadas (contratos 1 y 2) se validan y verifican igual que antes. Sin ejecución real todavía. Detalle: [Laboratorio IA — derivaciones económicas](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#21-laboratorio-ia--derivaciones-económicas-por-valor-interpretado-25102026).

## Laboratorio IA — contrato fiscal del pie — 24/10/2026

- El contrato de respuesta pasa a `LABORATORIO_IA_INTEGRAL_2`: el pie separa conceptos fiscales (por `claveConcepto`), apariciones impresas (por `orden`, vinculables a un concepto) e información adicional sólo del PDF, con un `tratamiento` explícito (cargo independiente, distribuido, resumen de conceptos o informativo) que evita sumar dos veces un tributo. Verificador `LABORATORIO_IA_VERIFICACION_4` y prompt `LABORATORIO_IA_PROMPT_4` (en `resumeConceptos`, una línea `TOTAL` no se usa como fórmula: el total lo verifica sólo el control `TOTAL`). Validado manualmente con Trafigura A 1111-00203266: 72 correctas, 9 redondeos, 0 discrepancias, total $ 88.248.777,70; BAI-EXPORT, WINEROD y Lincoln sin cambios. El Laboratorio IA sigue en etapa experimental. Las ejecuciones guardadas con el contrato anterior no se modifican y se reverifican con una lectura de compatibilidad sin llamadas a OpenAI. Motivo: 17 discrepancias falsas en Trafigura por emparejar dos colecciones distintas por posición. Detalle y regresión con cuatro facturas reales: [Laboratorio IA — contrato fiscal del pie](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#20-laboratorio-ia--contrato-fiscal-del-pie-y-regresión-multiproveedor-24102026).

## Laboratorio IA — Etapa 2 — 24/10/2026

- Interpretación integral experimental: una consulta a OpenAI con el PDF original, el JSON OCR V2 y el matching SES (`PDF_JSON`), solo por acción explícita del operador y detrás de `SES_LABORATORIO_IA_CONSULTA_HABILITADA` (apagada por omisión). Contratos `LABORATORIO_IA_ENTRADA_1` e `LABORATORIO_IA_INTEGRAL_1`; el PDF se lee del almacenamiento de la empresa autenticada y no se copia.
- Verificador SES determinístico: la v2 corrige los falsos positivos de la v1 (multiplicador del precio según su magnitud, tolerancias derivadas de la precisión impresa) y contrasta cantidades, precios, impuestos y subtotales con las celdas OCR.
- Ejecuciones y decisiones del operador en archivos JSON experimentales (fuera de PostgreSQL); abrirlas no consulta a la IA. Nueva reverificación «Reverificar con SES» (`POST …/ejecuciones/:ejecucionId/reverificacion`), de solo lectura y sin OpenAI.
- Validada con WINEROD (21 discrepancias en v1, 0 en v2) y BAI-EXPORT (5 en v1, 0 en v2; estado `PARCIAL`). Sin cambios en Review V2/V3, matching, NuevoComprobante ni esquema. Pruebas: `backend/tests/laboratorioIa*.test.mjs` y `frontend/tests/laboratorioIaInterpretacion.test.mjs`. Detalle y límites: [Laboratorio IA — Etapa 2](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#19-laboratorio-ia--etapa-2-interpretación-integral-y-verificación-documental-v2-24102026).

## Laboratorio IA — Etapa 1 — 24/10/2026

- Nueva pantalla experimental de solo lectura para revisar el contexto que recibiría una interpretación integral con IA: PDF, evidencia OCR (`construirEvidenciaIntegral`) y matching de artículos SES con datos maestros. Acceso «Laboratorio IA» desde Documentos de Compras; selector propio con documentos pendientes y procesados, sin cambiar la bandeja.
- Endpoints `GET /api/laboratorio-ia/documentos` y `GET /api/laboratorio-ia/documentos/:id/contexto`: solo lecturas, cadena multiempresa existente y 404 sin `SES_LABORATORIO_IA_HABILITADO=true`. No usa `GET /revision`.
- Corrección del matching solo en el estado de la pantalla, con el buscador existente y sin costos. No modifica documentos, mappings, resoluciones ni artículos.
- Sin llamadas a OpenAI, prompt, esquema de resultados, verificación económica, aprendizaje, persistencia ni cambios de esquema. Pruebas: `backend/tests/laboratorioIa.test.mjs` y `frontend/tests/laboratorioIa.test.mjs`.

## Review V3 — Paso 5: totales impresos diferidos al pie — 23/10/2026

- La primera prueba real de V3, con WINEROD A `0014-00097245`, mostró una segunda inferencia innecesaria: `totalesImpresos` fallaba solo porque la percepción global aún no estaba resuelta, que es una decisión del pie posterior a ECONOMIA.
- Si la única comprobación fallida es `totalesImpresos` y la diferencia se explica por conceptos globales del pie sin resolver, ECONOMIA informa `TOTALES_IMPRESOS_DEPENDEN_DEL_PIE` en lugar de `CONCILIACION_NO_CIERRA`, y V3 no reintenta por esa diferencia.
- La conciliación no se debilita: sigue `NO_CONCILIADA` y se completa cuando el pie está resuelto.
- El diagnóstico diferido tiene la categoría `DIFERIDO`. No oculta errores corregibles (diagnósticos mixtos → `RECHAZADA_CORREGIBLE`) y, si es lo único que queda, da `REQUIERE_DATOS_O_OPERADOR` (`COMPROBACION_DIFERIDA`).
- La selección entre intentos excluye lo diferido y compara la conciliación por comprobación fallida. Una segunda que corrige la fórmula y solo conserva el pendiente del pie se selecciona; una que agrega contradicciones o falla más comprobaciones, no.
- Con el pie v2 resuelto, la comprobación se ejecuta. `comprobarTotalesImpresosPieV2` reutiliza `conciliarEconomiaDocumentoCompras` con los tributos globales resueltos por el pie v2 y excluye solo las percepciones. Si no concilia, el pie no queda `LISTA_PARA_CONFIRMAR` (incoherencia `TOTALES_IMPRESOS_NO_CONCILIAN`) y la confirmación lo rechaza. Si el pie está incompleto, queda pendiente; sin totales impresos, nada cambia.
- Sin lógica por proveedor ni cambios de tolerancias, prompts o contrato de IA. En el frontend solo se agregaron dos mensajes del pie. Pruebas: `backend/tests/verificacionTotalesImpresosPie.test.mjs`, `backend/tests/pieV2TotalesImpresos.test.mjs` y `frontend/tests/totalesImpresosDiferidosPie.test.mjs`.

## Review V3 — Paso 4.1: observabilidad de ECONOMIA — 22/10/2026

- La respuesta de `interpretar-etapa` para `ECONOMIA` agrega el campo opcional `observabilidadEconomia` (`REVIEW_V3_OBSERVABILIDAD_1`): modo V2/V3, inferencias iniciadas, respuestas recibidas, intentos verificados, intento seleccionado, motivo de detención, clasificación SES, conciliación, duración y detalle por intento. Los campos anteriores, errores y reglas de aplicación no cambian; el frontend no se modificó.
- El log por ciclo `ia_review_v3_economia` se reemplaza por `ia_review_economia`, emitido también en V2, con modelo y tokens por intento. Una falla del registro no altera el resultado.
- Sin cambios en evaluadores, clasificación, retroalimentación, selección ni interruptor. Probado con respuestas simuladas en `backend/tests/cicloAutocorreccionEconomia.test.mjs`.

## Review V3 — interruptor temporal de ECONOMIA — 22/10/2026

- Se agregó `SES_REVIEW_V3_ECONOMIA_HABILITADO`: sólo el valor exacto `true` activa el ciclo V3 de `ECONOMIA`; ausente, `false` o inválido conservan exactamente el camino V2 (una inferencia, guarda, errores y plazos originales). Apagado por omisión.
- `COLUMNAS`, `CANTIDAD` y `PIE` y el contrato HTTP no cambian. Es transitorio, hasta validar V3. Cubierto en `backend/tests/cicloAutocorreccionEconomia.test.mjs` sin modificar `process.env`.

## Review V3 — Paso 3: ciclo acotado de autocorrección económica — 22/10/2026

- `interpretar-etapa` con `ECONOMIA` ejecuta `ejecutarCicloEconomiaV3` (`backend/src/services/cicloAutocorreccionEconomiaService.js`): hasta dos inferencias, la segunda sólo para un primer resultado `RECHAZADA_CORREGIBLE`, con la misma evidencia y la retroalimentación `REVIEW_V3_FEEDBACK_1`.
- Selección determinística por resultados SES: la segunda se elige sólo si queda aceptada o si sus diagnósticos son un subconjunto estricto de los del primero; hipótesis repetida, empate, peor, incomparable o cualquier falla conservan el primero.
- Una sola entrada de la guarda de concurrencia durante todo el ciclo (`ejecutarCicloConGuardaIA`), presupuesto total configurable (`SES_REVIEW_V3_ECONOMIA_PRESUPUESTO_MS`, 900 s por omisión) y plazo de la segunda acotado a lo que resta.
- `consultarIA` admite la retroalimentación del segundo intento sólo para `ECONOMIA`; la primera llamada y las demás etapas son idénticas a V2. Log acotado `ia_review_v3_economia` por ciclo.
- Sin cambios en el contrato HTTP, el frontend, la aplicación, la confirmación, la persistencia, el aprendizaje ni Prisma. Cubierto por `backend/tests/cicloAutocorreccionEconomia.test.mjs` con respuestas simuladas; no se hicieron llamadas reales.

## Review V3 — Paso 2: retroalimentación económica SES → IA — 22/10/2026

- Se agregó `construirRetroalimentacionEconomiaV3` (`backend/src/services/retroalimentacionVerificacionEconomiaService.js`), que arma el contrato `REVIEW_V3_FEEDBACK_1` para un futuro segundo intento de `ECONOMIA`: hipótesis anterior, diagnósticos con la categoría del clasificador del Paso 1, evaluación por renglón, conciliación global y restricciones.
- Sólo un veredicto `RECHAZADA_CORREGIBLE` habilita reintento; los demás devuelven la misma forma, sin retroalimentación y con el motivo.
- Proyección por lista blanca: excluye valores confirmados, reglas vigentes, perfiles, explicaciones, ambigüedades, metadatos y evidencia, y preserva los decimales calculados por SES sin recalcular.
- Sin cambios en Review V2, endpoints, Wizard, persistencia, aprendizaje ni frontend, y sin llamadas a OpenAI. Cubierto por `backend/tests/retroalimentacionVerificacionEconomia.test.mjs`; el arnés de verificación compartido con el Paso 1 pasó a `backend/tests/helpers/verificacionEconomiaEtapa.mjs`.

## Review V3 — Paso 1: clasificador determinístico de la verificación económica — 22/10/2026

- Se agregó `clasificarVerificacionEconomia` (`backend/src/services/clasificacionVerificacionEconomiaService.js`): clasifica el resultado SES de `ECONOMIA` en aceptada determinísticamente, rechazada corregible, requiere datos u operador o no evaluable, con una lista cerrada de códigos y motivos reales.
- La aceptación depende sólo de la ausencia de diagnósticos SES y de la conciliación `CONCILIADA`; las ambigüedades narrativas de la IA no la impiden. Códigos desconocidos y casos mixtos con bloqueos no corregibles nunca habilitan otra inferencia.
- Sin cambios en Review V2, contratos HTTP, aplicación, confirmación, persistencia, frontend ni llamadas a OpenAI. Cubierto por `backend/tests/clasificacionVerificacionEconomia.test.mjs` con resultados reales del verificador.

## Cierre del experimento de IA iterativa sobre Baidist — 21/10/2026

- Se ejecutó fuera del flujo productivo el experimento de hasta dos inferencias para Baidist Factura A `0013-00044198`. La primera descubrió `PRECIO[UNITARIO_DOCUMENTAL] - IMP INT[UNITARIO_DOCUMENTAL]`; SES calculó, verificó y concilió la propuesta.
- La segunda inferencia mantuvo la fórmula y redujo las ambigüedades declaradas de cuatro a tres. El caso no demostró autocorrección porque la primera hipótesis ya era correcta.
- Las dos consultas consumieron 16.923 tokens con `gpt-6-astra`. No hubo escrituras en PostgreSQL, persistencia, aprendizaje ni cambios en Wizard, frontend, endpoints o servicios productivos.
- Se preservaron únicamente el script, sus pruebas sin red/base y una guía de ejecución. Los JSON con datos reales, entradas y respuestas completas permanecen locales e ignorados.
- Quedaron pendientes la discrepancia entre las columnas 4 y 5 de cantidad, evitar segundos intentos motivados sólo por ambigüedades narrativas cuando SES ya verificó y concilió, y conservar la conciliación detallada para futuras pruebas de autocorrección.

## Investigación de IA iterativa sobre Baidist — 21/10/2026

- Se cerró el diagnóstico técnico para usar Baidist Factura A `0013-00044198` como caso de una posible segunda inferencia económica. No se modificaron el Wizard, los servicios productivos ni los contratos, y no se realizaron llamadas a la API.
- Se comprobó por código que SES puede detectar una hipótesis `TOTAL / UND` cuando provoca un ajuste de neto excesivo o una conciliación fallida, pero no puede rechazarla sólo por semántica económica si reconcilia dentro de tolerancia.
- Se documentó un experimento pendiente y aislado en `backend/scripts/experimentos/`: snapshot descontaminado, máximo de dos inferencias, evaluación desde cero con los servicios actuales, sin persistencia ni aprendizaje y sin anticipar al modelo la fórmula utilizada como criterio final.

## Cierre E2E de Baidist después de F5 — 21/10/2026

- Se repitió desde F5 la Factura A Baidist `0013-00044198`, documento `494518be-e219-4cf8-b7bd-a7c4c2ae442c`, en `SES TEST E2E`. El Wizard reconstruyó la revisión desde el Paso 1 y completó `Paso 6 → Resumen → NuevoComprobante → registración` sin reproducir `PIE_V2_SOLICITUD_INVALIDA`.
- El Resumen confirmó `UxB` como Cantidad, `BULT` y `UND` como no utilizadas, `PRECIO` como Precio unitario, `IVA` como Importe IVA, `DTO` como descuento porcentual e `IMP INT` como tributo por unidad impresa. `Imp. Int.` del pie quedó informativo para no duplicar el tributo ya representado por línea.
- La fórmula `PRECIO - IMP INT`, ambos por unidad impresa, conservó los costos `1040.87/1363.04/1244.91/761.66/697.23`; `SERVICIOS LOGISTICOS` conservó cantidad `1`, costo `2081.64` e IVA `21 %`.
- `NuevoComprobante` recibió seis líneas y mantuvo su lógica vigente. Mostró neto documental `60775.380`, IVA `12762.830`, Impuesto Interno calculado `207129.600`, Total SES `280667.810` y Total Final Documental `280667.880`.
- La factura se registró correctamente por `$ 280.667,88`, sin actualizar stock y aceptando la diferencia asistiva de `$ 0,070` (`0,000 %`). El documento salió de la bandeja de pendientes. No se implementó IA automática.

## Confirmación V2 coherente con decisiones de columnas — 21/10/2026

- Se corrigió un defecto general expuesto al repetir Baidist Factura A `0013-00044198`: la confirmación recalculaba conceptos con la semántica OCR original aunque el operador ya hubiera confirmado otra interpretación de la columna. Esto podía transformar una resolución económica válida en ambigua y producir `PIE_V2_SOLICITUD_INVALIDA` en el Paso 6.
- La evaluación ahora proyecta el snapshot confirmado sobre una copia en memoria de las columnas económicas. La evidencia OCR persistida permanece inmutable y `NuevoComprobante` no recibe cambios de lógica ni contratos especiales.
- Se agregó una regresión que parte de una columna OCR ambigua, confirma su semántica, preserva una resolución de línea `CONCEPTO` y comprueba que la evidencia original continúa sin reescribirse.
- Las suites focalizadas aprobaron `64/64`. El payload exacto capturado en navegador atravesó la preparación contra `compras_e2e` y WinDev local. Queda pendiente repetir visualmente el circuito completo y registrar la factura Baidist.
- Quedó documentado como evolución posterior el disparo automático, una sola vez por etapa, de la IA contextual cuando existe residuo interpretable y no hay aprendizaje compatible; todavía no está implementado.

## Review V2 por etapas, aprendizaje compatible y punto de restauración — 20/10/2026

- Se reemplazó, para documentos con pie V2 vigente, el puente posicional `V2 → compatibilidad V1` por una salida nativa `Review V2 → DTO de hidratación actual de NuevoComprobante`. El adaptador transporta únicamente decisiones V2 confirmadas y verificadas; no llama a IA, no reinfiere el documento y no modifica la lógica de negocio, los cálculos, las validaciones ni el registro de `NuevoComprobante`.
- La confirmación de Review V2 dejó de persistir `resolucionesPieFactura`: conserva `interpretacionPieV2` como fuente autoritativa. La compatibilidad V1 puede seguir calculándose como diagnóstico, pero no gobierna la salida, la condición de listo ni la precarga de documentos V2.
- Se corrigió la validación del snapshot de columnas: `estructuraColumnasDetalle` es evidencia OCR y `interpretacionColumnasDetalleConfirmada` es la decisión vigente. Una decisión confirmada puede corregir la semántica sugerida por OCR sin quedar falsamente obsoleta; continúan bloqueándose columnas inexistentes, repetidas, incompletas o con semánticas inválidas y la manipulación de evidencia desde el cliente.
- El contrato automatizado cubre pie V2 sin materialización V1, perfil aprendido sin nuevas llamadas a IA, tributos locales, IVA, renglones físicos repetidos del mismo artículo y la hidratación mediante el normalizador vigente de `NuevoComprobante`.
- Se cerró manualmente el E2E real de Trafigura Argentina S.A., Factura A `01111-00203266` (documento `22906463-c6b6-43b9-80bc-bf1dc2bd2ef5`): Review reutilizó el perfil compatible, preservó cuatro renglones físicos —dos asociados a GAS-OIL PUMA con costos distintos—, abrió `NuevoComprobante` y registró la factura por `$ 88.248.777,70`. El operador eligió solamente el renglón de GAS-OIL de menor costo para actualizar precio; `Actualizar stock` quedó desmarcado. La diferencia visual previa al alta fue `$ -0,001`, dentro del redondeo documental.
- Se implementó el recorrido de Review V2 por etapas para encabezado, correspondencia de artículos, interpretación de columnas, cantidad/presentación, economía del detalle, pie y resumen. La IA se usa para interpretar representaciones; SES recalcula y verifica, y el operador conserva la decisión final.
- La correspondencia de artículos y el perfil local compatible del proveedor permiten reutilizar decisiones confirmadas en facturas posteriores. El perfil proyecta columnas, cantidad, precio de costo y pie sobre los valores del nuevo documento; no guarda importes ni IDs empresariales y una edición del operador mantiene precedencia.
- El pie V2 incorporó preparación, confirmación, persistencia, reapertura, descarte auditable y aprendizaje portable. Con un perfil compatible que resuelve el documento, la IA no se consulta automáticamente; continúa disponible únicamente como acción explícita sobre el residuo.
- Las pruebas manuales con facturas Trafigura confirmaron matching aprendido, interpretación del detalle, cantidad, cálculo del precio de costo, pie y llegada a `NuevoComprobante`. Los renglones repetidos de un mismo artículo se preservan individualmente, de acuerdo con la regla existente que deja al operador elegir una única línea para actualizar el precio de costo.
- La factura `A-01111-00203266` dejó expuesta y permitió cerrar la deuda de transición: una interpretación V2 completa ya no queda bloqueada por correspondencias posicionales legacy (`POSICIONAL_LEGACY_SIN_CORRESPONDENCIA_UNIVOCA`).
- Este estado queda como nuevo punto de restauración. V1 permanece temporalmente en el repositorio y en el camino de documentos históricos, pero está fuera del recorrido de documentos nuevos con pie V2 vigente.

## IA integral, contingencia y destinos tributarios multiempresa — 11/10/2026

- Review V2 incorporó una interpretación integral de Facturas: la IA propone roles, columnas, cantidad, reglas, descuentos y pie; SES proyecta, resuelve identidades locales, recalcula y verifica; el operador aplica, corrige o descarta. La reverificación de borradores parciales no llama a la IA y ninguna respuesta cruda se persiste.
- Se cerró el camino `CONTINGENCIA`: conserva sólo decisiones seguras y confirmadas, marca como pendientes los datos económicos restantes y los completa en `NuevoComprobante`. No aprende economía ni eleva cantidades propuestas a confirmadas.
- Se agregó aprendizaje local de perfiles de interpretación por proveedor, categoría y versión, posterior a la confirmación. La arquitectura mantiene una frontera portable para una futura fuente global sin mezclar IDs empresariales.
- ICL, IDC e impuesto interno dejaron de depender de IDs fijos. Cada empresa configura sus destinos contra su catálogo WinDev en `compras_tributos_destino_empresa`; la ausencia, incompletitud u obsolescencia con importes no cero bloquea el registro antes de escribir.
- La prueba E2E integral llegó a aplicación, confirmación y precarga de `NuevoComprobante`. El registro real quedó fuera del ensayo. `compras_dev` y `compras_e2e` quedaron migradas y configuradas; producción no se tocó.

- Wizard V2 incorporó la resolución económica mínima de líneas `CONCEPTO`: cantidad operativa, precio documental, ajuste de precisión e IVA real se reconstruyen con `Decimal` desde la evidencia confirmada del renglón, sin aplicar fórmulas, matching, cantidades SES ni maestros de `ARTICULO`. Un tributo material no soportado o una contradicción mantiene el concepto pendiente; un tributo cero no bloquea.
- El Paso de Precio de costo muestra los conceptos en una sección compacta separada y exige **Confirmar concepto**. La confirmación se identifica por `numeroLinea`; backend recalcula con el catálogo IVA empresarial y rechaza confirmaciones manipuladas o desactualizadas antes de persistir en el JSON documental existente.
- Wizard, Sábana, `listoParaRegistrar` y `/ingresar` quedaron alineados: un `CONCEPTO` V2 sin contrato legacy suficiente debe tener resolución confirmada. El adaptador prioriza esa resolución y falla si está incompleta; sólo cuando no existe conserva los fallbacks históricos por `precioUnitarioFinal` o `netoLinea / cantidad`.
- El caso automatizado Baidist `SERVICIOS LOGISTICOS` valida cantidad `1`, valor unitario/neto `2081.640000`, IVA `21%` / `437.140000`, total `2518.78` y ajuste cero, sin hardcodear proveedor, etiqueta, columna ni ID IVA. También quedaron cubiertos ambigüedad, tributo material/cero, varias líneas por `numeroLinea`, compatibilidad de artículos/calculadora y rechazo transaccional de precio o IVA alterados.
- Se incorporó el constructor general de Precio de costo como alternativa permanente en el paso económico, junto a la **Forma simple**: funciona como una calculadora sobre las columnas numéricas/económicas reales del comprobante, con `+ - * / ( )` y constantes. `EXPRESION` versión 1 admite ahora el token `PARENTESIS`, conservando precedencia matemática, `Decimal`, rechazo de expresiones mal formadas y de división por cero, y compatibilidad con expresiones previas sin paréntesis; no usa `eval`. La UI muestra `UNITARIO_DOCUMENTAL` como **Por unidad impresa** sin cambiar el identificador interno.
- **Calcular precio de costo** es sólo una previsualización: el Precio de costo queda confirmado únicamente con **Confirmar fórmula**, y editar la fórmula o cambiar de modo invalida el cálculo pendiente. La Forma simple conserva su confirmación inmediata.
- Verificación Documental queda definida como validación de la transcripción de lo impreso; el Wizard interpreta su significado. Ajuste respecto de la reconciliación del 03/10/2026: una edición real del pie que no puede proyectarse inequívocamente se rechaza con `422`, pero la mera confirmación sin edición es best effort —alinea lo inequívoco, conserva la ambigüedad asistiva para el Wizard y no se rechaza—. Verificación también muestra y corrige las líneas `CONCEPTO`.
- Se cerró el E2E manual de Baidist hasta la precarga de `NuevoComprobante`, **sin registrar el comprobante**: la columna `PRECIO` se confirmó como Precio unitario y el Precio de costo se construyó con la fórmula `PRECIO - IMP INT` (**Por unidad impresa**), con resultados `1040.87`, `1363.04`, `1244.91`, `761.66` y `697.23`. El `CONCEPTO` `SERVICIOS LOGISTICOS` llegó con cantidad `1`, costo `2081.64`, IVA `21 %` e importe operativo `2081.64`. El pie mostró neto documental `60775.380` (calculado `60775.340`), IVA documental `12762.830` (calculado ≈ `12762.821`), Impuesto Interno documental `207129.670` (calculado `207129.600`), Total impreso y final `280667.88` y diferencia final `$0.000`. Bastari también llegó a `NuevoComprobante`, sin registrar.
- Pendiente visual menor: el IVA de un `CONCEPTO` se muestra con seis decimales internos (por ejemplo `437.144`) frente a `437.14` impreso; no afecta los importes ni la diferencia final.
- Se cerró el E2E manual de Maxiconsumo, Factura A `3152-614915`, documento `2f9fb4f3-bce6-495a-8e3b-cdc73b8520e7`, hasta la precarga de `NuevoComprobante`, sin registrar. UxB `10/24/10` produjo Cantidad SES `10/24/10`; los Precios Unitarios SES fueron `2727.19/454.46/1487.52`; el pie conservó neto `53054.14`, IVA `11141.37`, RG3337 `1591.62` como percepción de IVA y Total Final Documental `65787.10`. La reconstrucción `65787.13` dejó diferencia asistiva `-0.03`, sin deformar los valores documentales.
- El Resumen usa el mismo formateador visual de cantidades que Cantidad/Presentación: elimina ceros finales y usa coma decimal sin modificar valores internos. La ausencia de columna de descuento sigue permitiendo derivar una fórmula sin bonificación, pero ya no se representa visualmente como selección humana ni como aprendizaje del proveedor.
- **Siguiente** permite intentar avanzar y explica el primer pendiente exigido por los gates existentes. No se agregaron obligaciones y las propuestas OCR opcionales continúan sin bloquear.
- Se documentó la frontera: Review resuelve y construye una precarga segura; `NuevoComprobante` valida el alta y la registración. El nombre actual `listoParaRegistrar` en Review equivale operativamente a “puede construir/abrir la precarga”, no garantiza por sí solo que el POST final vaya a superar todos los controles de registración; una eventual separación de nombres queda como deuda arquitectónica.
- La confirmación final del Wizard V2 materializa automáticamente toda propuesta económica completa e inequívoca que aún no tenga `resolucionEconomica`, conservando el origen real de la derivación y sin atribuirla al operador. Las propuestas ambiguas o incompletas continúan pendientes y bloquean la salida a `NuevoComprobante`.

## IA contextual para descuentos comerciales asociados en Review V2 — 09/10/2026

- Se implementó la asociación de renglones negativos de descuentos comerciales con artículos mediante IA contextual en el paso de Precio de costo de Review V2. Alcance acotado: no es una interpretación económica integral ni reemplaza decisiones de cantidad, artículo, presentación o política empresarial. La IA sólo propone; SES verifica de forma determinística cobertura, roles, huellas, importes, alícuotas, regla y costos; el operador aplica o descarta. Sólo una respuesta RESUELTA, sin requerimiento global de operador y completamente verificable puede aplicarse. No hay lógica por proveedor.
- Nuevo endpoint `POST /api/documentos-compras/:id/sugerir-interpretacion-economica` (sólo lectura, no persiste) y capacidad `capacidades.interpretacionContextualIA` en `GET /revision`. El análisis se dispara únicamente por acción explícita del operador.
- Modelo económico: la asociación confirmada se persiste como `interpretacionDescuentosConfirmada`; una vista derivada en memoria agrega «Descuento comercial asociado» y el neto descontado, sin persistir columna, celdas ni netos. La regla canónica `PRECIO_COSTO` es `NETO_LINEA [TOTAL_LINEA] − Descuento comercial asociado [TOTAL_LINEA]`. Los descuentos absorbidos permanecen como renglones documentales pero dejan de ser obligaciones económicas independientes e ítems del comprobante. El costo proviene exclusivamente del evaluador SES; el adaptador usa `valorUnitarioSesConfirmado`; la confirmación recalcula y la reapertura reconstruye la vista.
- UI: «Aplicar propuesta» aplica relación, regla y propuestas de forma atómica. «Descartar interpretación» elimina la relación y evita reglas sintéticas huérfanas. Las advertencias de la IA se conservan sólo durante la sesión de revisión y no se persisten. La descripción visible de la fórmula del Wizard depende ahora de la magnitud del precio y del descuento.
- Operación: habilitación por empresa mediante `SES_IA_CONTEXTUAL_EMPRESAS_HABILITADAS` (falla cerrada), máximo de análisis simultáneos `SES_IA_CONTEXTUAL_MAX_SIMULTANEAS` (1–10, por defecto 1), guarda en memoria por proceso sin cola, caché ni reintentos, errores públicos `IA_NO_HABILITADA`, `IA_ANALISIS_EN_CURSO`, `IA_CAPACIDAD_AGOTADA`, `IA_TIEMPO_AGOTADO` e `IA_NO_DISPONIBLE`, y log con lista blanca. Configuración fija: `gpt-6-astra`, razonamiento `high`, `max_output_tokens` 16000, timeout 300000 ms, `store:false`, `maxRetries:0` y transporte `undici` con 60000 ms adicionales; se agregó `undici` como dependencia directa del backend.
- Evidencia E2E: empresa SES TEST E2E, GlobalTerra `0026-00114437`, una única inferencia real de 45,621 s (4.343 tokens de entrada, 3.040 de salida y 896 de razonamiento), 8 asociaciones verificadas y aplicadas, confirmación y reapertura correctas, documento `PENDIENTE` y listo para registrar. No se registró el comprobante ni se hizo prueba concurrente real. No se persistieron respuesta de IA, advertencias, columna sintética ni netos derivados.
- Pendientes: guarda no distribuida, sin cancelación por desconexión del cliente, advertencias de IA no persistidas por diseño, concurrencia real cubierta sólo por tests, E2E sin registro del comprobante y tres fallos de PostgreSQL multiempresa preexistentes y ajenos.

## Cantidad / Presentación (Pack) / Precio en Wizard V2 — 05/10/2026

- OCR v2 conserva `valoresColumnasDetalleObservados` para todas las celdas del detalle y reconoce `UNIDADES_POR_PRESENTACION`, manteniendo en paralelo `valoresEconomicosObservados` y un normalizador compatible con documentos históricos.
- La resolución de cantidad nueva queda versionada con `UNIDADES`, `PRESENTACION` y `OTRA`. `PRESENTACION` persiste por línea unidades por presentación, PackVenta y procedencia documental/maestro/operador; la fórmula histórica `Cantidad impresa × Presentación / PackVenta` se conserva. `UNIDADES`/`PACK` históricos no se reinterpretan.
- UxB documental confirmado resuelve la factura actual sin escribir ni marcar una actualización automática de PackCompra. Cuando falta, el maestro proveedor-artículo es sólo una propuesta que debe aceptarse o puede reemplazarse para esa factura. No se incorporó aprendizaje por familia/formato ni el transporte pendiente de actualización explícita a WinDev.
- Precio continúa usando `PRECIO_COSTO`: `UNITARIO_SES` representa Precio por unidad, se agregó `UNITARIO_PRESENTACION` para Precio por Presentación y permanecen `UNITARIO_DOCUMENTAL`, `TOTAL_LINEA` y `EXPRESION`. Una columna de precio puede proponerse, pero su magnitud ya no se preconfirma inseguramente como `UNITARIO_DOCUMENTAL`.
- El Wizard dejó de forzar `PACK`/`OPERADOR` al salir de Correspondencia. Las inferencias claras se muestran como propuestas OCR no confirmadas y no bloqueantes; UxB, tributos y ambigüedades sí exigen decisión explícita. Sábana muestra Cantidad impresa, Presentación, Cantidad SES, Precio impreso y Precio Unitario SES; `NuevoComprobante` continúa consumiendo sólo las verdades finales.
- Las regresiones automatizadas cubren Maxiconsumo (`10/24/10` y precios `2727.19/454.46/1487.52`), PackVenta, maestro/operador, precio por Presentación, Lincoln, Nanni, Trafigura, ICL/IDC y adaptador. El E2E manual Maxiconsumo completó el cierre funcional hasta `NuevoComprobante`, sin registrar.

## Paridad económica de Wizard V2 y cierre E2E — 04/10/2026

- El Paso 2 completa la interpretación de una columna `TRIBUTO_LINEA` indicando el destino SES (`IMP_INTERNO`, `ICL` o `IDC`) y su magnitud documental (`UNITARIO_DOCUMENTAL`, `UNITARIO_SES` o `TOTAL_LINEA`). La decisión materializa las reglas V1 existentes; la columna es documental por definición y el fallback al maestro SES permanece en el evaluador sólo cuando no existe regla documental.
- Precio de costo pasó a ser una interpretación económica obligatoria e independiente de que la factura tenga bonificación. El paso interno conserva el identificador `BONIFICACION`, pero la UX permite seleccionar la columna de precio, confirmar su magnitud y declarar explícitamente `Sin descuento/bonificación`; en ese caso construye `PRECIO_COSTO` con un único token. Una regla histórica válida se conserva y una decisión explícita del Paso 2 prevalece sobre inferencias OCR.
- La Sábana y la navegación del Wizard exigen una regla `PRECIO_COSTO` vigente y propuestas económicas completas por artículo. **Cambiar** en Precio de costo vuelve al paso económico correspondiente; ya no es posible confirmar una interpretación que muestre el costo como `Sin definir`.
- Frontend y backend consolidan como un único hecho económico las apariciones que poseen identidad estructural explícita `NETO_GRAVADO`, `NETO_NO_GRAVADO`, `EXENTO`, `IVA_TOTAL` o `TOTAL_COMPROBANTE`. La evidencia OCR subyacente se conserva; no se agrupa por etiqueta, importe, proveedor ni posición. Percepciones, tributos y resúmenes sin identidad inequívoca continúan siendo obligaciones independientes hasta su resolución o clasificación como `INFORMACION_ADICIONAL`.
- El gating de Totales quedó alineado entre frontend y backend: los importes cero no bloquean; `INFORMACION_ADICIONAL` no se registra ni bloquea; todo concepto material independiente sin resolver sí bloquea.
- El adaptador dejó de copiar el neto gravado como base de cada fila IVA cuando existen varias filas documentales. Una fila IVA cero sin base utiliza base cero; una fila material sin base en un documento con varias alícuotas se rechaza como no determinable. Esto evita duplicar la base confirmada al precargar `NuevoComprobante`.
- La evaluación transitoria utiliza la interpretación de columnas que el operador mantiene en el borrador del Paso 2, igual que la reevaluación de `confirmar-revision`, evitando propuestas construidas con una semántica OCR ya corregida.
- Se validó manualmente el recorrido V2 hasta `NuevoComprobante`, sin registrar comprobantes, con Lincoln, Nanni y una nueva ejecución de Trafigura. Trafigura (documento `d3f7b984-ae4b-4160-9461-7ac742fad679`) confirmó Precio de costo sin bonificación, ICL/IDC documentales por línea y globales, IIBB, resúmenes como información adicional, Total Final Documental y una diferencia de `0,01` aceptable por redondeo. Las correcciones son semánticas y no contienen condiciones por proveedor, CUIT, UUID o etiqueta particular.
- Validación técnica: frontend `579/579`; regresión backend focal `125/125`; suite backend completa `738` aprobadas, `2` omitidas y los mismos `3` fallos externos ya documentados por la ausencia de `compras_proveedores.existe` en la base PostgreSQL de pruebas; lint focalizado y `git diff --check` correctos; build Vite correcto con 1930 módulos. El lint global conserva 10 incidencias preexistentes fuera del bloque.

## Cierre OCR V2 / Review V2 → NuevoComprobante — 03/10/2026

- Se cerró E2E el recorrido `OCR → Verificación Documental → Wizard V2 → Sábana → NuevoComprobante` con la factura Lincoln Refrescos `0004-00254179` (documento `00af8a84-31b5-439f-83b2-7e919693ab37`). En Verificación se corrigieron SUBTOTAL `133801.88 → 133881.88` y PER. 5329 `4015.46 → 4016.46`; `NuevoComprobante` mostró neto gravado `133881.88`, IVA `28115.20`, Impuesto Interno `9555.09`, percepción `4016.46`, Total y Total impreso `175568.63` y diferencia `0`. Los dos artículos en `$0` corresponden a bonificación del 100%. La prueba llegó hasta la precarga; el comprobante no se registró.
- Wizard V2 completo: Encabezado, Columnas, Correspondencia de artículos, Pack Compra, Cantidades y no convencionales, Bonificación cuando corresponde, Totales y Sábana. **Revisar datos del documento** vuelve a la Verificación desde cualquier paso, incluida la Sábana.
- Verificación Documental es la verdad documental: las correcciones de importes del pie y la confirmación de Verificación sincronizan o reconcilian `totalesExtraidos`, `ivaExtraido` y los tributos cuando la correspondencia es inequívoca; ante ambigüedad se rechaza explícitamente (`422`, mensaje en pantalla) sin persistencia parcial. `resolucionesPieFactura` se conserva.
- `listoParaRegistrar` usa una regla única en `GET /revision` y `confirmar-revision`: resoluciones económicas completas y Total Final Documental confirmado. La conciliación económica pasa a ser control y advertencia; `DIFERENCIA_DOCUMENTAL` ya no bloquea la salida hacia `NuevoComprobante`. Un clic en la Sábana produce una sola confirmación; se eliminó la reconfirmación automática de hasta cuatro intentos.
- Precarga: si el documento informa IVA total sin alícuota, se completa desde los renglones gravados resueltos sólo con un único tipo de IVA inequívoco, conservando el importe documental (`IVA_ALICUOTA_NO_DETERMINABLE` en caso contrario).
- El paso de bonificación reutiliza la columna de precio validada en el Paso 2 cuando es la única de su tipo.
- En Totales, todo concepto con importe distinto de cero debe quedar clasificado (estructural, tributo SES o `INFORMACION_ADICIONAL`); los ceros no bloquean. En la Sábana, `TOTAL_COMPROBANTE` se muestra al final.
- Las llamadas Node → WinDev comparten un control de concurrencia por origen (`windevHttp.js`, 2 en curso por proceso, `WINDEV_MAX_CONEXIONES`) con reintento de GET/HEAD ante rechazo por saturación del Webmaster; resolvió los HTTP 500 intermitentes al precargar fichas de artículos en `/ingresar`.
- **Cambiar** el tipo de documento reabre la selección como pendiente en vez de borrarla. F5, cerrar la pestaña o el navegador advierten cuando hay cambios sin confirmar.
- UX: `Siguiente` primario y `Anterior` secundario; **Revisar datos del documento** como acción secundaria visible con ícono `Pencil`.
- Limitaciones conocidas: sin borrador persistente del Wizard; la navegación por menú lateral o botón Atrás no advierte; no hay cambio manual real de tipo documental.
- Validación del cierre: frontend `565/565` y build Vite correctos; backend `734` aprobados, `2` omitidos y `3` fallos preexistentes de aislamiento PostgreSQL real (`comprobantesMultiempresa`, `proveedoresMultiempresa`, `remitosMultiempresa`), ajenos a este hito.

## Wizard V2 — Review OCR: Paso 1 y Paso 2 cerrados — 27/09/2026

- Se inició la migración de Review OCR hacia un Wizard de pasos, cada uno respondiendo una única pregunta funcional, en reemplazo progresivo de la pantalla única de Review V1.
- Paso 1 — Encabezado: cerrado y validado manualmente. Permite revisar/corregir proveedor, tipo de documento, fecha, punto de venta/número, vencimiento, período fiscal y moneda, junto con el control de duplicado asociado.
- Paso 2 — Interpretación de columnas del detalle: cerrado y validado manualmente. Responde qué es cada columna física impresa (no todavía cómo se usa su valor), mediante el nuevo contrato OCR `estructuraColumnasDetalle` (una entrada por columna realmente presente, con `ordenColumna`, `encabezadoObservado` y `semantica`, entre 13 semánticas admitidas).
- El operador acepta o corrige cada interpretación (Aceptar/Cambiar) antes de poder avanzar; un documento histórico sin `estructuraColumnasDetalle` sigue siendo compatible sin bloquear el avance.
- Las aceptaciones/correcciones del Paso 2 son, por ahora, estado local de la pantalla: sobreviven la navegación entre pasos de la misma revisión, pero no hay persistencia backend ni aprendizaje reutilizable para futuras facturas todavía.
- Próximo bloque: Paso 3.1 (sincronización/matching de artículos del proveedor con artículos SES), con UX ya diseñada y validada en Excalidraw.

## Review OCR — flujo semántico, rematch exacto y artículo nuevo sin sincronizar — 21/09/2026

- Fase 2 (Paso 4): `SESInterpretacionEconomica` quedó reubicada en el orden visual definitivo — Identificación → Interpretación → Interpretación económica → Artículos y conceptos → Resumen del documento → Interpretación del pie de factura. Validado manualmente sobre la factura Lincoln.
- Rematch exacto al cambiar de proveedor dentro de una revisión ya abierta: Review vuelve a resolver por mapping aprendido (código, o descripción cuando no hay código) contra el proveedor recién seleccionado, reutilizando la misma resolución que ya corre al extraer/cargar el documento; las líneas sin mapping siguen su camino por fuzzy/manual sin cambios. Validado manualmente: las asociaciones aprendidas de Lincoln se recuperaron automáticamente antes de ofrecer fuzzy.
- Confirmación de revisión: si un artículo confirmado todavía no está en `compras_articulos_cache` (por ejemplo, uno recién dado de alta en WinDev durante la misma factura), `confirmarRevision` lo busca por ID directamente en WinDev/HFSQL de la empresa actual —antes de abrir la transacción de persistencia— y usa esos datos para la resolución del artículo, el Evaluator y la conciliación. No escribe en el caché. Validado con el caso real de `GASEOSA H2OH MANZANA 1.5L` (`hfsql_articulos_id` 13379).
- Pendiente inmediato siguiente (resuelto más abajo, misma fecha): definir/recuperar la política de sincronización automática incremental multiempresa de `compras_articulos_cache`.

## Frescura automática de `compras_articulos_cache` bajo demanda — 21/09/2026

- Se recuperó, sólo para Artículos, la política de frescura que ya usa Proveedores: `asegurarArticulosActualizados` (`articulosSyncService.js`) decide si el caché está vigente (`compras_articulos_cache.count() > 0` y `compras_sync_status.finalizado_en` dentro de la ventana configurada) y, si está vencido o vacío, delega en la sincronización incremental/completa `sincronizarArticulos` ya existente — sin cron ni scheduler, sin abstraerlo en común con Proveedores.
- Se dispara en un único punto: al abrir o recargar una revisión (`GET /:id/revision`, controlador `obtenerRevision`), con `req.prismaEmpresa`, `req.contextoEmpresa.windevApiUrl` y `req.contextoEmpresa.postgresDatabase` — nunca variables globales. No se agregó a `obtenerCandidatos`, `obtenerMapeosExactosProveedor`, `evaluarEconomiaRevision` ni a las búsquedas manuales de artículos.
- Frescura configurable de forma independiente: `ARTICULOS_SYNC_FRESCURA_MINUTOS` (default 10 minutos), sin acoplarse a `PROVEEDORES_SYNC_FRESCURA_MINUTOS`.
- Concurrencia: reutiliza la coalescencia en memoria por `postgresDatabase` que `sincronizarArticulos` ya tenía; no se agregó ningún lock nuevo.
- Si WinDev no responde, la apertura de Review no se interrumpe: se registra el error y se sigue sirviendo el caché existente (`usandoCacheAnterior: true`).
- El fallback puntual de `confirmarRevision` para un artículo nuevo todavía ausente del caché (cierre anterior, mismo día) permanece intacto y funciona de forma completamente independiente de esta política de frescura.

## Cierre OCR E2E y control de diferencia total — 18/09/2026

- Se cerró el E2E de **Trafigura Argentina S.A.**, Factura A `01111-00197635`, comprobante final ID `6`: ICL/ITC `12767672.69`, IDC `1280783.38`, Impuesto Interno `14048456.07`, IIBB `2546052.91`, Total SES reconstruido `90205407.16` y Total Final Documental `90205407.17`. Cabecera, saldo y cuenta corriente conservaron `90205407.17`; el centavo de diferencia no se distribuyó ni deformó las líneas.
- Review mantiene rigor sobre líneas y artículos, pero distingue el pie documental: exige un único `TOTAL_COMPROBANTE` canónico confirmado, admite `INFORMACION_ADICIONAL` no registrable y permite que filas positivas no-total permanezcan sin resolver sin bloquear el paso. Esas filas no se transportan como componentes fiscales; el cierre final asistido ocurre en `NuevoComprobante`.
- Las líneas `CONCEPTO` pueden derivar un precio representativo a seis decimales desde cantidad positiva y `netoLinea`, conservando el residual en `ajuste_precision_neto`, sin forzar cantidad `1` ni producir stock, costo o una operación de artículo real. En Trafigura, `PRECIO/UNI` se resolvió como `UNITARIO_SES` e ITC/IDC como `TOTAL_LINEA`; las filas repetidas se acumulan sin duplicar ICL/IDC dentro de Impuesto Interno.
- Se incorporó el control Decimal entre Total SES reconstruido independientemente y Total Final Documental: hasta `0.05` inclusive es `AUTOMATICA`; por encima de `0.05` y hasta `1%` inclusive requiere aceptación explícita; por encima de `1%` queda `BLOQUEADA`, sin override ni registro. Backend recalcula y clasifica como autoridad; frontend replica la regla sólo para UX.
- El Total Final Documental gobierna `total`, saldo y cuenta corriente. El Total SES se conserva como snapshot de control. Cuando no existe una reconstrucción independiente —por ejemplo, ciertos documentos internos sin ítems— no se fabrica el control comparando dos valores derivados del mismo importe.
- La aceptación intermedia persiste el UUID autenticado de `req.auth.usuarioId` y un timestamp generado por servidor. Se añadieron `total_calculado_control`, `diferencia_calculo_abs`, `diferencia_aceptada_por_usuario_id` y `diferencia_aceptada_at`, con consistencia conjunta de UUID y timestamp. En OCR v2, backend rechaza un total enviado que no coincida con el `TOTAL_COMPROBANTE` canónico de Review.
- Se validaron las tres bandas con WINEROD: ID `7`, diferencia `0.030000`, automática; ID `8`, diferencia `100.000000`, aceptación autenticada; y `0001-00000786`, diferencia `3856.510`, bloqueada sin POST ni registro. El bloqueo usa un diálogo persistente `variant="danger"`, sin Cancelar y con única acción `Entendido`.
- Se corrigió la salida de `NuevoComprobante`: `ComprobantesPage` siempre vuelve a modo lista y, cuando el alta proviene de `/comprobantes/nuevo`, navega luego a `/comprobantes`. El listado real de comprobantes continúa pendiente.
- Validación del cierre: frontend `351/351` y build Vite correctos; backend `614` aprobados, `2` omitidos y `3` fallos preexistentes por desalineación de la base PostgreSQL externa de tests, donde falta `compras_proveedores.existe`.

## OCR v2 y cierre funcional de NuevoComprobante — 15/09/2026

- Se formalizó la separación entre la verdad operativa del detalle y la verdad fiscal/documental del pie. Las líneas conservan cantidades, costo, IVA e impuestos unitarios recalculados; neto, IVA, tributos y total confirmados en el pie gobiernan cabecera, saldo y cuenta corriente.
- En Detallado, IVA y tributos fiscales se proponen desde artículos mientras no exista intervención. Las correcciones manuales y los valores fiscales precargados desde OCR quedan protegidos frente a recálculos posteriores.
- En Simplificado, base, IVA y tributos son entradas fiscales directas. Base o alícuota proponen IVA a tres decimales, y una edición manual del IVA prevalece.
- La UI final incorporó `Total`, `Total impreso` y `Diferencia = Total impreso - Total`. En ese cierre inicial la diferencia era sólo visual; la regla fue sustituida el 18/09/2026 por el control definitivo de tres bandas documentado arriba. Facturas y Notas de Crédito exigen Total impreso positivo y no usan fallback silencioso al Total calculado.
- El backend usa el Total impreso confirmado para `compras_comprobantes.total`, `saldo`, respuesta HTTP y débito/crédito de cuenta corriente. El toast muestra ese valor con dos decimales.
- Se corrigió la composición fiscal de combustibles: combustible puro deriva II como `ICL + IDC`; no combustible mantiene II independiente; mixto preserva el residual no combustible al editar ICL/IDC y permite redefinirlo editando II. Un residual negativo bloquea y el Total nunca suma ICL/IDC dos veces.
- Los tributos OCR v2 conservan identidad y rol. Impuesto y Percepción participan positivamente; Retención permanece no soportada. Los tributos ya representados en líneas o campos específicos no se duplican.
- La bandeja vigente admite PDF, JPG, JPEG y PNG; las imágenes se normalizan al PDF documental final. También se incorporó `GET /api/tributos-roles` contra el catálogo WinDev empresarial.
- Un CUIT OCR con dígito verificador argentino inválido se conserva como evidencia documental visible, pero queda excluido del matching automático de proveedor.
- Review incorporó interpretación económica funcional para precio sin descuento, descuento monetario y descuento porcentual. El contrato técnico admite columnas monetarias `UNITARIO_DOCUMENTAL`, `UNITARIO_SES`, `TOTAL_LINEA`, columnas escalares, constantes y operadores `+ - * /`, con evaluación determinista.
- La conciliación OCR v2 deriva tolerancias desde escala documental y cantidades para los patrones V1 seguros. Mantiene controles independientes de neto, IVA, tributos, total y totales impresos, fallback estricto para patrones desconocidos y `0,01` para totales impresos.
- La precarga transporta proveedor, tipo, fechas, período, líneas, economía, pie, roles y Total impreso. Para Factura fiscal sin vencimiento documental usa una emisión válida como vencimiento operativo, sin alterar el JSON OCR persistido. Volver a Review y continuar reconstruye la precarga desde la revisión guardada.
- Se añadió confirmación explícita antes de registrar artículos con `Actualizar stock` desmarcado y se completó el toast exitoso con tipo, número y total devuelto por backend.
- La cobertura automatizada de esa etapa incluyó Total fiscal/impreso, IVA intervenido, combustible puro/no combustible/mixto, residual, precarga, retorno a Review, reglas económicas, tolerancia derivada, persistencia fiscal/operativa, roles y cuenta corriente. Los resultados vigentes del cierre se registran en la entrada del 18/09/2026 para evitar presentar el conteo histórico como actual.
- Se validó manualmente combustible puro: al corregir ICL `3066.500` e IDC `360.200`, II se recompuso a `3426.700` y Total a `26044.625`, manteniendo los valores operativos calculados como referencia.
- Se completó el E2E real de WINEROD SRL, Factura A `0014-00094172`, documento `4579e987-bce4-4cd4-98ae-80695e8168ca`: neto fiscal `213573.10`, IVA `44850.35`, II fiscal `12227.30`, percepción IVA `6407.19` y Total/saldo/cuenta corriente `277057.90`. El II operativo `12225.60` quedó separado del pie, sin ajuste unitario artificial.

## Decisión rectora sobre maestros y cachés — 03/09/2026

- Durante la transición, WinDev/HFSQL queda formalizado como única fuente de verdad de cada dominio maestro todavía no migrado; PostgreSQL sólo conserva índices, cachés o proyecciones reconstruibles.
- `compras_articulos_cache` se delimita como índice de identificación, búsqueda y matching. Los valores económicos y maestros vigentes se obtienen de WinDev/HFSQL después de identificar el artículo; los cambios del esquema maestro no deben propagarse a la caché salvo necesidad real del índice.
- `PackCompra` y la relación proveedor-artículo pertenecen al maestro WinDev/HFSQL. Una migración futura de autoridad a PostgreSQL deberá ser explícita y eliminar la convivencia indefinida de dos maestros.
- Se corrigió la documentación de matching: los mapeos aprendidos por proveedor son evidencia prioritaria de resolución OCR, no una fuente maestra alternativa.

## Sincronización multiempresa de artículos — 01/09/2026

- Se incorporó `POST /api/sync/articulos` como sincronización explícita de una única empresa, determinada exclusivamente por la sesión, `req.contextoEmpresa` y `req.prismaEmpresa`.
- WinDev/HFSQL permanece como fuente de verdad del maestro. `compras_articulos_cache` es un snapshot auxiliar empresarial para matching documental, búsqueda fuzzy e identificación local; no es autoridad sobre costo, impuestos ni otros datos económicos que requieran vigencia inmediata.
- La carga inicial consulta `GET /apicompras/articulos/count` y recorre `GET /apicompras/articulos/inicial/:desde/:hasta` en rangos de 2.000 IDs. El proceso tolera huecos y no supone que el total informado coincida con `MAX(hfsql_articulos_id)`.
- Cuando la caché ya contiene datos, el incremental parte de `MAX(updated_at_hfsql)` y consulta `GET /apicompras/articulos/sync/:AAAAMMDDHHMMSS`. La fecha HFSQL se trata como timestamp naive, preservando sus componentes sin desplazamiento horario.
- Cada lote utiliza upsert por `hfsql_articulos_id` dentro de una transacción, sin borrar automáticamente artículos ausentes. El progreso queda en `compras_sync_status` con `proceso = articulos`, y las ejecuciones concurrentes sobre la misma `postgresDatabase` se coalescen.
- La prueba controlada sobre **SES TEST E2E** y `compras_e2e` cargó 12.339 artículos y 12.339 IDs distintos, con mínimo 1, máximo 13.378 y status completo; `compras_dev` permaneció en 12.339 registros, confirmando el aislamiento empresarial.
- `backend/src/jobs/cargaArticulos.js` continúa como antecedente legado monobase, inactivo y fuera del startup. No es el mecanismo productivo multiempresa actual.
- Quedan pendientes una prueba incremental real separada y recuperar/definir la política histórica de disparo automático, periodicidad y mantenimiento de las cachés de todas las empresas activas. Este cierre no establece esa política futura.

## Cierre end-to-end de Documentos de Compras — 28/08/2026

- Se incorporó el modelo documental empresarial, sus migraciones Prisma, el storage de PDF configurable por `SES_DOCUMENT_STORAGE_ROOT` y la bandeja frontend de documentos pendientes.
- La extracción se ejecuta exclusivamente en backend mediante OpenAI Responses API y Structured Outputs con el contrato versionado `compras_documento_v1`. La configuración utiliza `OPENAI_API_KEY`, `OPENAI_DOCUMENT_MODEL` y `OPENAI_DOCUMENT_TIMEOUT_MS`; ninguna credencial se expone al frontend ni se documenta con valores reales.
- El flujo permite subir PDF, extraer, resolver tipo y proveedor, detectar duplicados, revisar líneas, asociar artículos manualmente o mediante mapeos aprendidos y reconstruir esas confirmaciones después de recargar.
- `compras_articulos_cache` se utiliza como catálogo auxiliar de candidatos para el matching; WinDev/HFSQL continúa siendo la fuente maestra de artículos y la caché no participa como maestro ni en las búsquedas operativas ordinarias.
- Los tributos globales extraídos conservan literalmente `codigoObservado`, `descripcionObservada`, `importe` y demás evidencia disponible. La interpretación tributaria posterior no se delega al extractor.
- Se consolidó el cálculo económico con `decimal.js`, seis decimales y `ROUND_HALF_UP`. `ajuste_precision_neto` expresa exclusivamente `netoFiscalObjetivo - sumaNetoCalculado`, mientras que el adaptador documental transporta `netoLinea` por renglón sin repartir el residual entre artículos.
- `NuevoComprobante` admite una entrada genérica controlada mediante `datosIniciales` y `documentoId`; el componente no conoce detalles de OCR y conserva el ingreso manual existente.
- El alta con `documento_id` bloquea reintentos concurrentes, crea comprobante y dependencias y marca el documento `PROCESADO` dentro de la misma transacción PostgreSQL. Un `409` documental se distingue de un duplicado fiscal y, al momento de esta entrada, no existía un claim previo por operador (la reserva por documento se implementó después, el 26/11/2026).
- La respuesta es `201` cuando no se requiere WinDev o la integración queda `APLICADA`, y `202` cuando queda `PENDIENTE`. Si la reconciliación posterior elimina un comprobante por `ERROR` o `NO_ENCONTRADA`, libera también su documento para volver a `PENDIENTE`.
- Se validó end-to-end un documento real de Trafigura: proveedor, tipo, tres artículos, control sin duplicado, revisión persistida, comprobante PostgreSQL, operación WinDev/HFSQL y documento procesado. La corrección final normalizó `iva_tipo_id` al entero exigido por Prisma antes de persistir.
- WinDev mantiene idempotencia por `operacionID`, pero PostgreSQL y HFSQL no forman una transacción distribuida. Permanece como deuda evolutiva la idempotencia local general ante pérdida de respuesta fuera del cierre documental protegido.

## Autenticación, multiempresa y administración global/empresarial terminadas

- Se cerró la infraestructura base de identidad con Prisma independiente para `SES_GLOBAL`, roles `ADMIN_SES`, `ADMIN_EMPRESA` y `USUARIO`, contraseñas Argon2id y sesiones de ocho horas mediante cookie HTTP-only, token aleatorio y persistencia exclusiva de su hash SHA-256 con revocación.
- La empresa efectiva se resuelve exclusivamente desde la sesión. Cada empresa conserva una base PostgreSQL independiente con el mismo esquema Prisma; ningún parámetro libre del frontend selecciona empresa, base o URL WinDev.
- `ADMIN_SES` dispone de un panel global separado de `SESLayout` y CRUD de empresas y usuarios empresariales. Supervisor permanece fuera del CRUD ordinario y no opera módulos de Compras.
- `ADMIN_EMPRESA` dispone de `/usuarios` para listar, crear, editar, activar y desactivar usuarios de su propia empresa. El frontend no envía `empresaId`; `USUARIO` no ve el acceso y es redirigido si intenta abrirlo.
- El backend evita revelar usuarios de otras empresas, impide autodesactivación y autodegradación, y exige conservar al menos un administrador activo. El frontend refleja las autoprotecciones y presenta el `409` funcional sin recalcular la regla.
- Se validó manualmente el circuito empresarial con altas, edición, promoción, activación/desactivación, segundo administrador y autoprotección según la sesión. Al cierre, backend registra 188 pruebas (186 aprobadas, 0 fallidas, 2 omitidas preexistentes) y frontend 35 pruebas aprobadas, sin fallos ni omisiones, con build correcto.
- Queda como deuda no bloqueante endurecer atómicamente la comprobación del último administrador ante concurrencia administrativa; no están implementados permisos granulares, recuperación/reset de contraseñas, auditoría administrativa completa ni un mismo login asociado a múltiples empresas.

## Autenticación frontend, sesiones y administración inicial de SES_GLOBAL

- Se completó el flujo frontend de identificación, activación inicial de Supervisor, login, recuperación tras F5, logout e identidad autenticada en `SESTopBar`.
- La cookie HTTP-only `ses_session` transporta la sesión durante ocho horas. `SES_GLOBAL.ses_sesiones` persiste sólo el hash SHA-256 del token y registra la revocación; no almacena el token real.
- `apiClient` incluye credenciales en las llamadas empresariales. Ante `401`, el frontend revalida silenciosamente la sesión, evita solicitudes repetidas concurrentes y vuelve a Login cuando corresponde.
- Se validó manualmente el circuito de sesión inválida: una sesión de prueba revocada provocó `401` al acceder a Proveedores, conservó `/proveedores` y restauró la ruta y sus datos después de un nuevo login.
- El commit `8ead9e7` incorporó el primer slice administrativo de `SES_GLOBAL`: `POST /api/admin/empresas` y `POST /api/admin/usuarios`, ambos exclusivos de `ADMIN_SES`.
- Las altas administrativas aplican payload estricto, validación de CUIT, nombre de base PostgreSQL y URL WinDev sin query ni fragment, roles empresariales, empresa activa, Argon2id y manejo de conflictos de integridad; las respuestas nunca proyectan contraseñas, hashes ni tokens.
- El alta registra configuración; deliberadamente no ejecuta health-check de PostgreSQL ni WinDev y todavía no provisiona una base física.
- Se realizó una validación controlada con la empresa **Puma 7 y 50**, CUIT `30665855127`, base `compras_dev`, WinDev `http://localhost`, y el usuario **Admin** con rol `ADMIN_EMPRESA`. Se comprobaron login, Topbar, contexto empresarial, Proveedores y búsquedas de proveedor y artículo en Nuevo Comprobante.
- La suite backend vigente ejecuta 156 pruebas: 154 aprobadas, 0 fallidas y 2 omitidas preexistentes. El slice cubre autorización `ADMIN_SES`, contratos estrictos, CUIT, URL WinDev, nombres PostgreSQL, duplicados y concurrencia `P2002`/`P2003`, Argon2id, sanitización, `errorHandler` y ausencia de health-check; estas pruebas no sustituyen las validaciones manuales reales.
- Este slice no equivale a un CRUD administrativo completo. Permanecen pendientes frontend administrativo, listado, edición, activación/desactivación, restablecimiento de contraseña, eliminación, administración delegada a `ADMIN_EMPRESA`, `idExternal` y provisioning productivo.

## Backend multiempresa operativo

- Se incorporó `prismaEmpresaManager`, con caché y reutilización de `PrismaClient` por `postgresDatabase`, y `resolverPrismaEmpresa`, que expone `req.prismaEmpresa`.
- Cada request empresarial obtiene PostgreSQL y WinDev exclusivamente desde la sesión y `req.contextoEmpresa`; body, query y params no seleccionan infraestructura.
- Se migraron Proveedores, sincronización de Proveedores, Artículos, Status WinDev, Remitos, Comprobantes, numeración interna y FORM Administrativo.
- Como cierre final se migraron `GET /api/sucursales`, `GET /api/sucursales/depositos/:sucursalId` y `GET /api/iva-tipos`. Ahora requieren `autenticarRequest` y `resolverContextoEmpresa`, no necesitan Prisma empresarial y obtienen WinDev exclusivamente desde `req.contextoEmpresa.windevApiUrl`.
- Sucursales, Depósitos e IVA Tipos dejaron de ser públicos: una solicitud sin sesión recibe 401 y `ADMIN_SES` sin empresa recibe 403. `sucursalId` continúa siendo un parámetro funcional y no selecciona infraestructura.
- La migración final eliminó el último consumo empresarial activo de `WINDEV_API_URL` global y no incorpora fallback a localhost, body, query o params.
- Artículos continúa utilizando WinDev como fuente maestra. `compras_articulos_cache` dejó de participar en las búsquedas operativas y su carga automática histórica fue retirada del startup; queda reservada principalmente para Importación Inteligente/OCR.
- La auditoría final de aislamiento resultó satisfactoria. **Backend multiempresa: CERRADO CON DEUDAS NO BLOQUEANTES.** Permanecen el job `cargaArticulos.js` inactivo, el router/controlador de test no montado, el endpoint diagnóstico protegido `/api/auth/contexto-empresa/prisma` y el health general mediante Prisma fijo; ninguno participa incorrectamente en un flujo empresarial activo.

## FORM Administrativo y formularios generales

- Se agregó la migración `20260819000000_formularios_generales`, validada en una base descartable y aplicada mediante `prisma migrate deploy` sobre `compras_dev` el 19/08/2026.
- `compras_formularios.puesto_emision_id` pasó a ser opcional: `NULL` identifica una serie general/administrativa de la empresa y un ID identifica una serie por puesto.
- Se preservó el UNIQUE compuesto por puesto y tipo y se agregó el índice parcial `compras_formularios_tipo_general_uk`, que garantiza una sola serie general por tipo.
- `NDInt_Cmp` y `NCInt_Cmp` utilizan FORM Administrativo, conservan prefijo configurable, contadores independientes, `FOR UPDATE`, incremento transaccional y rollback.
- Se retiró del runtime `COMPRAS_PUESTO_EMISION_ID`; ya no constituye configuración operativa.

## Decisiones futuras de Tesorería y Sucursal

- Se definió que una empresa podrá operar con una o varias Tesorerías sin un flag global centralizada/distribuida.
- Tesorería, Sucursal, Usuario, puesto operativo y Caja se mantienen como conceptos distintos; las autorizaciones de usuario a Tesorerías podrán ser cero, una o varias.
- La futura Orden de Pago deberá persistir la Tesorería efectiva. Su numeración mediante FORM Administrativo continúa pendiente de confirmación funcional.
- Se prevén sucursal por defecto y sucursales autorizadas por usuario. La sucursal activa será contexto operativo por defecto, no filtro global obligatorio.

## Diseño futuro de Alta Inteligente de Artículos

- Se registró **Alta Inteligente de Artículos** como funcionalidad prevista y no iniciada, subordinada en prioridad a Documentos de Compras. Después de esa etapa se decidirá entre este módulo y el cierre previo del circuito administrativo.
- Se definió conceptualmente una sesión flexible de 1..N fotografías del producto, analizadas en conjunto para producir una única propuesta; no se fijaron frente/dorso ni cantidad rígida.
- La propuesta futura distinguirá datos `OBSERVADO`, `INFERIDO` y `NO_ENCONTRADO`. La IA propone y el operador debe revisar, corregir y confirmar antes del alta.
- Se separaron el JSON enriquecido de IA y el DTO/comando de alta confirmado. No se enviará ciegamente la salida bruta de IA a WinDev.
- El FORM web futuro tomará como referencia funcional el ABM de Artículos existente en WinDev, sin copiar obligatoriamente su interfaz.
- WinDev/HFSQL continúa siendo la fuente maestra. El flujo previsto es React → Node → `gestionCompras_API` → HFSQL, manteniendo a Node como frontera para una eventual migración futura del maestro.
- Se distinguieron Documentos de Compras, Alta Inteligente de Artículos y Consulta/Auditoría en Góndola. Para identificación simple se prioriza conceptualmente lectura EAN/UPC sin IA; `@zxing/browser` queda sólo como candidato técnico pendiente de prueba física.
- Esta entrada registra una decisión de diseño futura: no se implementaron tablas, endpoints, contratos, FORM, scanner ni integración OpenAI.

## Adopción de Prisma Migrate para bases empresariales

- Se incorporó el baseline `20260817000000_baseline_compras` en `backend/prisma/migrations/`, junto con `migration_lock.toml`, como inicio del historial oficial de las bases empresariales de Compras.
- El baseline fue completado a partir del schema Prisma y del estado físico aprobado de `compras_dev`, incluyendo restricciones, índices parciales, función, trigger, identity, comentarios y los 13 tipos documentales universales.
- Se aplicó desde cero y se validó sobre `ses_compras_baseline_test`: 18 tablas, 178 columnas, integridad e índices equivalentes, Prisma Client operativo y `prisma migrate diff` sin diferencias representables por Prisma.
- `compras_dev` fue incorporada formalmente mediante `prisma migrate resolve --applied 20260817000000_baseline_compras`; el SQL del baseline no se ejecutó sobre esa base y los datos de negocio permanecieron intactos.
- Los scripts `backend/esquemas_control/001..030` quedan congelados como historia previa al baseline. Toda nueva evolución empresarial se realizará en `backend/prisma/migrations/`.
- `ix_comprobantes_periodo_fiscal` se excluyó deliberadamente del baseline por no existir en la base ni responder a consultas actuales; se reevaluará al implementar Libro IVA Compras.

## Identidad y contexto empresarial

- Se incorporaron Prisma Global, autenticación backend, sesiones y el middleware `autenticarRequest`, que expone `req.auth` con la identidad, rol y empresa del usuario.
- Se incorporó `resolverContextoEmpresa`, que expone en `req.contextoEmpresa` la empresa validada y sus referencias de PostgreSQL y WinDev.
- La selección dinámica quedó implementada posteriormente mediante `prismaEmpresaManager`, `resolverPrismaEmpresa` y las URLs empresariales del contexto autenticado.

## Infraestructura independiente de gestionCompras_API

- `gestionCompras_API` pasó a administrar su configuración y logging propios mediante `STConfigGestionComprasAPI`, `leerConfiguracionGestionComprasAPI()`, `escribirLog()` e `InicializarConexionSistema()`.
- La conexión principal `ConexionBD_GestionVtas` se abre directamente desde la API, permitiendo que `gestionVentas` y `gestionCompras_API` localicen HFSQL de manera independiente.
- Se comprobaron como ubicaciones operativas `C:\SES\gestionCompras_API\configGestionComprasAPI.ini` y `C:\SES\gestionCompras_API\gestionCompras_API.log`, sin documentar credenciales.
- El paquete activo dejó de depender de `HFConexion`, `COL_ProcedimientosHFConexion`, `cConexionSistema`, `gConexion` e `iniciarGroupWare`.
- Los residuos `.env` y `.cpl` del IDE no son dependencias de ejecución, no deben borrarse manualmente y podrán regenerarse mediante el flujo normal de WinDev.
- La inicialización general quedó limitada a la conexión HFSQL principal; `CSGroupWare` se abre bajo demanda dentro de los endpoints que lo requieren y no permanece conectado globalmente.

## Vinculación GroupWare ↔ futuro usuario SES

- Se incorporó `GET /apicompras/usuarios`, con declaración dinámica de `GPU_User`, `GPU_User_Group`, `GPU_Group` y `GPU_WebUser` y devolución de `userID`, `login`, `nombre`, `apellido`, `grupo` e `idExternal`.
- Se incorporó `POST /apicompras/usuarios/{userID}/vincular`, que persiste el identificador SES externo en `GPU_WebUser.IDExternal`.
- La vinculación conserva una relación conceptual 1:1, idempotencia y protección contra el reemplazo o la reutilización de un `idExternal`.
- Se formalizaron los estados `VINCULADO`, `YA_VINCULADO`, `YA_VINCULADO_OTRO_USUARIO` y `SES_USUARIO_YA_VINCULADO`.

### Pruebas manuales con WDTestREST

- `userID = 1` con el identificador ficticio `SES-USER-001`: `VINCULADO`.
- Repetición exacta: `YA_VINCULADO`.
- Intento de sustituir el vínculo del usuario 1: `YA_VINCULADO_OTRO_USUARIO`.
- Intento de reutilizar `SES-USER-001` en otro usuario GroupWare: `SES_USUARIO_YA_VINCULADO`.
- Un GET posterior confirmó `GPU_WebUser.IDExternal = SES-USER-001` para `userID = 1`.

`SES-USER-001` es un identificador ficticio de prueba y no está vinculado al usuario real Admin creado posteriormente. `idExternal` todavía no existe en `ses_usuarios` ni forma parte de los contratos administrativos. Estas evidencias son pruebas manuales y no pruebas automatizadas.

## Etapa de producto

- Se cerró inequívocamente la primera versión productiva de `NuevoComprobante` / Compras V1.
- La etapa vigente pasó a ser Infraestructura Documental / Importación Inteligente.
- La identidad SES se reconoce como prerrequisito surgido del diseño de captura móvil, no como un módulo prioritario separado.
- Se establecieron conceptualmente el flujo documental y las reglas de matching, sin implementar todavía tablas, repositorio, almacenamiento, OCR ni captura. La autenticación general ya está disponible para integrarse cuando se construya ese flujo.

---

# v1.1.0 — 18/07/2026

## Integración Node ↔ WinDev

- Se unificó la actualización selectiva de costos y la actualización de stock en una sola operación WinDev.
- Se incorporó un `operacionID` UUID persistente y compartido entre PostgreSQL y WinDev.
- El alta de comprobantes quedó integrada dentro de una única transacción Prisma.
- Los rechazos definitivos de WinDev provocan rollback completo de PostgreSQL.
- Se formalizaron los estados persistibles `NO_REQUIERE`, `PENDIENTE` y `APLICADA`; `ERROR` no se persiste.
- Se incorporó reconciliación automática al intentar iniciar un nuevo comprobante, utilizando exclusivamente consultas GET.
- Las operaciones confirmadas como `ERROR` o `NO_ENCONTRADA` durante la reconciliación eliminan transaccionalmente el comprobante y sus dependencias.
- Mientras exista una operación pendiente no resuelta, el ingreso queda bloqueado preventivamente y el operador dispone de `Cerrar` y `Volver a verificar`.
- Se validó integralmente el protocolo mediante pruebas automatizadas y pruebas manuales de alta, rollback, incertidumbre, reconciliación y eliminación.

## Numeración automática de NC/ND internas

- Se incorporó `compras_formularios` para administrar numeradores por puesto de emisión y tipo documental.
- `NDInt_Cmp` y `NCInt_Cmp` obtienen secuencias independientes asignadas exclusivamente por el backend.
- El puesto de emisión se obtiene desde `COMPRAS_PUESTO_EMISION_ID` y no se confunde con la sucursal.
- La fila del formulario se bloquea mediante `SELECT ... FOR UPDATE` y el contador se incrementa dentro de la misma transacción Prisma que crea el comprobante.
- `prefijo_nro` se persiste como punto de venta y el contador incrementado como número de comprobante.
- Un error posterior revierte conjuntamente el comprobante y el numerador.
- Las notas internas exigen proveedor, fecha, motivo, importe positivo y ausencia de artículos.
- No actualizan stock ni costo, no integran con WinDev y conservan `operacion_id = null` y `estado_integracion = NO_REQUIERE`.
- El frontend informa la asignación automática y muestra la numeración definitiva devuelta por el backend.
- Se validaron manualmente las secuencias `ND 0001-00000001`, `ND 0001-00000002` y `NC 0001-00000001`.
- Las pruebas automáticas cubren secuencias independientes, concurrencia, rollback, formularios inexistentes o inactivos y validaciones funcionales.

## Selección y sincronización de proveedores

### Backend

- Se completó la sincronización automática de proveedores, manteniendo WinDev/HFSQL como fuente de verdad y PostgreSQL como caché operativa.
- `GET /api/proveedores` verifica la vigencia de la caché, ejecuta sincronización incremental desde `MAX(updated_at_hfsql)` cuando vence y realiza una carga completa cuando la tabla está vacía.
- La ventana de frescura se centralizó mediante `PROVEEDORES_SYNC_FRESCURA_MINUTOS`.
- Ante errores remotos se conserva y utiliza la última copia válida, sin eliminar proveedores locales.
- `POST /api/sync/proveedores` fuerza la actualización manual y reutiliza exactamente el mismo servicio que la sincronización automática.
- Se incorporó `GET /api/proveedores/buscar?q={texto}` para buscar proveedores activos en PostgreSQL por razón social o CUIT, con respuesta limitada y orden de relevancia.

### Frontend

- El selector completo de proveedores fue reemplazado por un browser incremental integrado en `NuevoComprobante`.
- Se incorporaron búsquedas por razón social y CUIT, debounce de 350 ms, mínimo de dos caracteres y máximo de veinte resultados.
- Los resultados priorizan CUIT exacto, comienzo de razón social, contenido de razón social y CUIT parcial, con orden alfabético dentro de cada nivel.
- El proveedor seleccionado permanece visible y puede sustituirse mediante una nueva búsqueda sin recargar el formulario.
- Se agregó una acción compacta de actualización que sincroniza proveedores y repite la búsqueda vigente.
- La integración conserva `proveedor_id` como única clave del proveedor en el alta y no modifica el contrato de comprobantes.

## Disponibilidad de SES Compras (Etapa 1)

Se implementó la verificación transversal de disponibilidad mediante:

```text
GET /api/status
```

Incluye:

- verificación de disponibilidad de SES Compras API;
- comprobación liviana de conectividad con PostgreSQL utilizando Prisma;
- separación entre disponibilidad del sistema y procesos funcionales;
- servicio reutilizable de consulta desde el frontend;
- integración inicial en el flujo de Nuevo Comprobante;
- verificación previa antes de ejecutar la reconciliación de comprobantes pendientes;
- interrupción temprana del flujo cuando SES Compras no está disponible;
- mensaje específico para la indisponibilidad de SES Compras;
- eliminación de la confusión entre una caída del backend Node y un problema de Gestión Ventas;
- manejo defensivo cuando falla la comprobación de disponibilidad o la reconciliación.

Al cierre inicial de la Etapa 1, `GET /api/status/windev` quedaba pendiente y requería un endpoint específico de estado en Gestión Ventas. Su implementación se completó posteriormente dentro de esta misma versión, como registra la entrada siguiente.

## Infraestructura de disponibilidad de servicios

### Backend

- Se implementó el endpoint general `GET /api/status`.
- Se implementó el endpoint específico `GET /api/status/windev`.
- La disponibilidad de PostgreSQL se verifica de manera independiente mediante Prisma.
- La disponibilidad de Gestión Ventas y HFSQL se verifica de manera independiente del estado general de SES Compras.
- Se normalizaron los estados `ACTIVO`, `NO_DISPONIBLE` y `NO_VERIFICADA` para diferenciar servicio operativo, base no disponible y estado no verificable.

### Frontend

- Se completó la integración frontend de disponibilidad antes de iniciar Nuevo Comprobante mediante la consulta secuencial de `GET /api/status` y `GET /api/status/windev`.
- La reconciliación de comprobantes pendientes sólo se inicia cuando SES Compras, PostgreSQL, Gestión Ventas y HFSQL se encuentran disponibles.
- El flujo se interrumpe antes de la reconciliación cuando una dependencia no está disponible o su estado no puede verificarse.
- Se presentan mensajes específicos cuando SES Compras no está disponible.
- Se incorporaron mensajes específicos para HFSQL `NO_DISPONIBLE` y para Gestión Ventas `NO_VERIFICADA`.
- Los errores de disponibilidad se distinguen del protocolo de reconciliación de comprobantes pendientes.

### Arquitectura

- Se separaron las responsabilidades de disponibilidad de la plataforma SES Compras y sus integraciones externas.
- La implementación se realizó conforme al diseño definido en `07-Disponibilidad-de-Servicios.md`.

## Artículos repetidos y actualización única del costo

### Frontend

- Se habilitó la carga de múltiples líneas correspondientes al mismo artículo sin consolidarlas automáticamente.
- Todas las líneas repetidas participan normalmente en cantidades, stock, impuestos y total del comprobante.
- La actualización del precio de costo quedó como una decisión opcional del operador, limitada a cero o una línea por artículo.
- Puede no existir ninguna línea marcada para actualizar el precio de costo.
- La selección entre líneas repetidas se realiza de forma atómica: al marcar una línea válida se desmarca la anterior del mismo artículo.
- Si se elimina la línea marcada, otra línea puede seleccionarse sin restricciones derivadas de la selección anterior.
- El precio de costo se obtiene únicamente de la línea marcada.
- Se incorporó protección contra precios no positivos y precios simbólicos que no superen el umbral funcional respecto del mayor precio positivo del artículo.
- Se agregó una validación final defensiva antes del envío al backend para impedir selecciones de costo inválidas.
- La selección de `Actualizar precio costo` permanecía independiente del control de total entonces vigente; hoy también es independiente de Total impreso y Diferencia.

### Impuestos Internos por artículo

- Se incorporó el campo `es_combustible` al contrato de artículos.
- `es_combustible` quedó establecido como única fuente válida de clasificación, sin inferencias basadas en ICL o IDC.
- Se implementó el tratamiento tributario diferenciado para artículos combustibles y no combustibles.
- En combustibles, ICL e IDC son editables y el Impuesto Interno, de sólo lectura, se calcula como `ICL + IDC`.
- En no combustibles, ICL e IDC permanecen en cero y el Impuesto Interno se ingresa directamente.
- El total incorpora únicamente el Impuesto Interno; ICL e IDC se conservan como apertura informativa exigida por ARCA.
- Se corrigió el cálculo de comprobantes mixtos.
- Frontend y backend utilizan `es_combustible` como fuente oficial de clasificación.

### Validación funcional

- Se validaron Factura A simple, Factura A con múltiples artículos, artículos repetidos, combustibles, no combustibles y comprobantes mixtos.
- Se validaron la actualización de stock y del precio de costo, la persistencia en PostgreSQL y WinDev, el registro en `apiOperacionesProcesadas` y la idempotencia.

## Consolidación del Frontend v1

### Agregado

- Infraestructura global de Feedback mediante `SESToast`, `SESToastProvider`, `sesToastContext` y `useSESToast`.
- API reutilizable `showToast({ type, message, duration })` y aviso global ante errores de validación, conservando los errores locales.
- `SESConfirmDialog` controlado, accesible y reutilizable, con variantes `default` y `danger`.
- Cancelación inteligente de `NuevoComprobante` mediante la derivación `tieneDatosIngresados`, sin dirty flag mantenido por efectos.

### Cambiado

- Se estabilizó `NuevoComprobante` como orquestador de secciones SES.
- Se centralizó la configuración por categoría mediante `CONFIG_CATEGORIAS` y `CONFIG_CATEGORIA_INICIAL`.
- Se extrajeron validaciones específicas para Facturas, datos fiscales y documentos con ítems, preservando Remitos y documentos sin ítems.
- Se especializó la presentación de ítems mediante `SESItemsFactura` y `SESItemsRemito`.
- En esa etapa, `sumaCalculada` dejó de depender de `ivaFilas` en modo detallado. La semántica fue sustituida el 15/09/2026 por Total fiscal desde el pie confirmado.
- El flujo frontend de Remitos quedó específico, no valorizado y conectado exclusivamente con `POST /api/remitos/registrar`.
- Cancelar sale directamente cuando el formulario está limpio y solicita confirmación mediante `SESConfirmDialog` cuando existen datos significativos.

### Corregido

- Total Factura vacío, cero o negativo bloqueaba la confirmación de Facturas y Notas de Crédito; el campo vigente se denomina Total impreso y conserva la obligatoriedad.
- En esta etapa se incorporó una tolerancia absoluta de 0,05 como bloqueo entre `totalManual` y `sumaCalculada`. La regla histórica fue reemplazada primero por un control visual y, desde el 18/09/2026, por las bandas definitivas `AUTOMATICA`, `REQUIERE_ACEPTACION` y `BLOQUEADA`.
- El toast global se ubica debajo de la barra superior para mejorar su perceptibilidad.
- Remitos presentan encabezado, secciones, acción de confirmación y controles de recepción propios, sin totales fiscales.

### Validación

- ESLint correcto en `SESConfirmDialog.jsx` y `SESFooterActions.jsx`; `NuevoComprobante.jsx` conserva errores preexistentes fuera del alcance.
- `git diff --check` correcto.
- Build local exitoso con Vite 8.0.16 y 1875 módulos transformados; `npm run build` continúa afectado por una instalación externa conocida de npm.
- Prueba interactiva completa de `SESConfirmDialog` pendiente a cargo del operador.

---

# v1.0.3 — 15/07/2026

## Remitos de Compra — Integración completa

### Backend

- Se implementó el endpoint independiente `POST /api/remitos/registrar`.
- Los remitos dejaron de utilizar la persistencia de comprobantes.
- Se agregó persistencia en `compras_remitos`.
- Se agregó persistencia en `compras_remitos_detalle`.
- Validación de duplicados por:
  - proveedor
  - punto de venta
  - número de remito
- Integración con WinDev para actualización de stock.
- Implementación completa del protocolo de idempotencia mediante `operacionID`.
- Confirmación mediante consulta al endpoint de recuperación.

### Frontend

- Se incorporó un flujo específico para Remitos.
- Adaptación de la pantalla NuevoComprobante.
- Ocultamiento de información fiscal e impositiva.
- Confirmación específica "Confirmar remito".
- Selección obligatoria de sucursal y depósito.
- Buscador de artículos renderizado mediante Portal (`createPortal`).

### Integración

Se validó completamente el flujo:

React

↓

Node

↓

PostgreSQL

↓

WinDev

↓

HFSQL

↓

Confirmación

### Estado

Remitos de Compra quedan funcionalmente finalizados en su versión 1.0.
