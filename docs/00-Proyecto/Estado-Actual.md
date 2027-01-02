# Estado actual del proyecto

Versión vigente: **Compras v1.1.0**

Última actualización: **27/12/2026**

## Punto de corte y etapa vigente

**Criterio estratégico (ACORDADO, 22/12/2026):** SES Compras no saldrá a producción parcialmente; la primera versión comercial debe cubrir el circuito administrativo mínimo completo (ingreso y consulta de comprobantes, Cuenta Corriente, Orden de Pago, la Tesorería necesaria para pagar, Libro IVA Compras, consultas, informes y anexos). El primer paso, `IDExternal`, quedó **resuelto en desarrollo el 23/12/2026** con un trigger de servidor HFSQL (documento 12, 14.10) y con cierre funcional: Gestión Ventas lo instala al arrancar (14.11). **Pendiente:** validar el instalador de Gestión Ventas en otra PC y los permisos HFSQL necesarios para que instale el trigger automáticamente. El ingreso ya está implementado. La consulta de comprobantes registrados y de Remitos quedó cerrada en desarrollo el 24/12/2026. El modelo base y los movimientos de Tesorería, el primer microobjetivo de Orden de Pago directa y los anticipos a proveedores quedaron cerrados en desarrollo el 27/12/2026. Secuencia y pendientes en el [Roadmap](Roadmap.md), «Alcance mínimo de la primera versión comercial».

**Etapa 6 (Administración Central) y su validación integral 6E: cerradas funcionalmente en VirtualBox el 22/12/2026**, con aprobación del propietario; comprende 6A, 6B, 6C, 6D.1, 6D.2, 6D.3 y 6E. No es una puesta en producción. Punto funcional probado: commit `b83b868` (ajuste del aviso de recarga de Central), publicado como `central-v1.1.0-prueba.3` y `v1.1.0-prueba.3`. **VM final:** Central `central-v1.1.0-prueba.3`, A ESTABLE `v1.1.0-prueba.3` con las dos empresas, B PILOTO `v1.1.0-prueba.1` sin empresas, ejecutor protocolo 6 y canal `pruebas`, sin operaciones pendientes. **Verificado:** actualización de Central desde el dominio público, ciclo completo de distribución, respaldo en caliente, restauración de una empresa y conservación de datos y documentos. **Sin verificar:** migraciones estructurales o incompatibilidad real, fallos inducidos, interrupción del ejecutor, drenaje prolongado, carga real, indisponibilidad pública exacta, restauración global, OCR/IA y registración con estas imágenes, publicación oficial y producción. **Pendiente nuevo:** evaluar capacidad y retención en la VM (86 % de disco) antes de publicar más versiones. **Próximo objetivo, al cierre de 6E: por definir** (definido después, ver arriba). Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 21.10. Los párrafos que siguen conservan el estado que tenían en su fecha.

**Actualización independiente de SES Central, 6D.3 (21/12/2026): cerrada funcionalmente** (commits `28be045` y `13e81be`; validada en VirtualBox y aprobada por Codex; documento 10, sección 21.9; procedimiento en INSTALACION-DOCKER, sección 22). Con 6D.1 y 6D.2, **6D está completa**. Versiones separadas por componente (`v*` Compras, `central-v*` Central) y canal (`produccion` o `pruebas`), ejecutor protocolo 6 y menú corregido. La pestaña «Actualización de SES Central» prevalida con la imagen candidata el historial de `ses_global`, respalda en caliente, cierra ordenadamente la admisión de Central, cambia sólo `SES_CENTRAL_VERSION`, verifica y recupera la versión anterior si falla. **Sin probar en la VM** (el regreso por el dominio público se comprobó después, en 6E): drenaje con petición prolongada, recuperación con imagen que no arranca, incompatibilidad real, interrupción del ejecutor y canal de producción con una versión oficial. 6E, entonces pendiente, se cerró el 22/12/2026 (arriba).

**Respaldos desde SES Central, 6D.1 (20/12/2026): cerrada funcionalmente** (documento 10, sección 21.7). Validada en VirtualBox con SES Central `6848aec-resp3-sin-commit`: ejecutor protocolo 4, **respaldo en caliente** de una empresa con sesión comercial activa (494.085 bytes, seis PDF con SHA-256 coincidente), 36 respaldos antes y 37 después con las 95 entradas anteriores intactas. Las pruebas de concurrencia documental son de desarrollo (PostgreSQL real); el rendimiento con carga real no se evaluó. Versionada en el commit «feat: respaldos en caliente desde SES Central (etapa 6D.1)». 6D.2 (restauración controlada) se cerró después (ver abajo); 6D.3 (actualización de Central) y 6E se cerraron después.

**Restauración de empresas desde SES Central, 6D.2 (20/12/2026): cerrada funcionalmente y versionada en el commit «feat: restauración controlada de empresas desde SES Central (etapa 6D.2)».** Validada en VirtualBox (funcional y técnica, con `restauracion1`) y sus ajustes posteriores con Central `9494b57-rest2-sin-commit` (panel que se cierra al habilitar con «Estado actual» y etiqueta «Respaldo en caliente»; sin sustituir otra vez la base). El mensaje específico ante el rechazo de la autenticación administrativa y la comparación exacta del usuario se probaron **sólo en desarrollo**. 6D.3 y 6E se cerraron después. Descripción original: (documento 10, sección 21.8). «Restaurar» en «Respaldos y restauración» con mantenimiento desde la misma pantalla, compatibilidad exacta de migraciones con la instancia asignada, confirmación de mantenimiento retirada durante la restauración y habilitación expresa al final. `ses_global` sigue manual. Requiere reinstalar el ejecutor, crear la credencial administrativa en el anfitrión y actualizar Central (paquete `restauracion1`, `INSTALACION-DOCKER.md`, sección 21). 6D.3 y 6E se cerraron después.

**Actualización de versiones desde SES Central — Wizard (19/12/2026):** SES Central tiene dos opciones de administración: **Actualización de versiones** (pantalla general y asistente de cuatro etapas: instalar, evaluar con la empresa piloto, distribuir, finalizar) y **Mantenimiento por empresa** (independiente de las actualizaciones). El recorrido y la **finalización automática** (Central pide sola la promoción cuando todas las empresas están actualizadas y habilitadas, sin reintentos automáticos y con alternativa manual) se **validaron en VirtualBox el 19/12/2026**; un fallo real de la promoción automática sólo se probó con ejecutor simulado, y los últimos ajustes visuales (rótulos y colores) se verificaron en desarrollo. Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 21.6.

**Circuito de distribución desde SES Central (18/12/2026):** microobjetivo 6C de la etapa 6, **validado en VirtualBox y cerrado**. El Supervisor elige la piloto, actualiza, aprueba, suspende, distribuye y promueve desde la pantalla, con ventanas de progreso y resultado. En la VM se recorrió el ciclo completo: B quedó ESTABLE en `v1.1.0-prueba.1` con las dos empresas y A PILOTO en `v1.1.0-prueba.2`. La interrupción por un fallo sólo se probó en forma automatizada; no hay evidencia del cierre del navegador durante una actualización. La ventana no muestra la ruta del respaldo de las empresas actualizadas, y quedó sin determinar la causa de una discrepancia de interfaz observada en Edge. *(Actualización: el Wizard del 19/12 pasó a mostrar la ruta del respaldo en el resultado.)* Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 21.5.

**Instalación de versiones en PILOTO (17/12/2026):** microobjetivo 6B de la etapa 6, **validado en VirtualBox y cerrado**. El Supervisor busca en GHCR e instala en PILOTO desde SES Central, con ventana de progreso. La recuperación ante fallos se probó sólo en forma automatizada. Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 21.4.

**Consulta de versiones e infraestructura (17/12/2026):** microobjetivo 6A de la etapa 6, **validado en VirtualBox y cerrado**. SES Central muestra versiones, roles, empresas y servicios mediante un ejecutor restringido que sólo consulta. En ese momento 6C a 6E no estaban autorizados. Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 21.

**Etapa 5 de despliegue cerrada (17/12/2026):** la validación integral recorrió publicación, descarga, piloto, traslado, distribución y promoción con `v1.1.0-prueba.2`. En la VM, A es ESTABLE con las dos empresas y B es PILOTO. No se ensayaron migraciones nuevas, registración ni IA con esa imagen. Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 20.11.

**Publicación de imágenes (17/12/2026):** objetivo 5 de la etapa 5 de despliegue, **validado en GitHub y VirtualBox y cerrado**. Un workflow manual publica en GHCR privado la imagen de una etiqueta Git y los servidores la descargan por digest; `v1.1.0-prueba.1` está instalada en la instancia A de la VM, con las empresas en B sin cambios. No se ensayaron operaciones comerciales completas con esa imagen. Detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 20.10.

**Distribución de versiones (17/12/2026):** microobjetivo 4B de la etapa 5 de despliegue, **validado en VirtualBox y cerrado**. El comando `distribucionVersiones.mjs` completa el ciclo piloto, aprobación, distribución y promoción; en la VM se promovió B a ESTABLE con las dos empresas. El manejo de fallos, las empresas nuevas y las inactivas sólo se probaron en desarrollo. Detalle y lo no comprobado en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 20.9.

**Actualización individual de una empresa (17/12/2026):** microobjetivo 4A de la etapa 5 de despliegue, **validado en VirtualBox y cerrado**. El comando `trasladarEmpresa.mjs` actualiza una empresa en mantenimiento con la versión de destino y la pasa a la otra instancia; iniciado un traslado, el mantenimiento no se puede cancelar. En la VM se trasladó una empresa de B a A, sin migraciones ni parámetros que aplicar; la actualización con migraciones sólo se probó en desarrollo. La distribución (4B) se describe arriba. Detalle y lo no comprobado en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 20.9.

**Instancias comerciales A y B (16/12/2026):** tercer objetivo de la etapa 5 de despliegue, aprobado en VirtualBox. Dos versiones de SES pueden convivir y SES Central dirige cada empresa a su instancia (`ses-a` o `ses-b`), que exige un frontend de su misma versión. La VM corre `9b33a4a-sin-commit` (A) y `ses-prueba-b-sin-commit` (B), con el mismo código. En ese objetivo no hubo traslado operativo de empresas (lo agregó 4A, arriba); no hay distribución, aprobación ni promoción de versiones. Detalle y lo no ejercitado en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 20.8.

**Acceso único (16/12/2026):** segundo objetivo de la etapa 5 de despliegue, aprobado en VirtualBox y con Cloudflare. Todos ingresan por `pruebas.ses-erp.com`, atendido por SES Central; SES Compras está bajo `/compras/`. Versionado en `9b33a4a`. Pendiente de infraestructura: DNS permanente de la VM.

**SES Central (15/12/2026):** primer objetivo de la etapa 5 de despliegue, aprobado en VirtualBox. La administración del Supervisor se puede ejecutar en un proceso propio, separado de SES Compras; parámetros y mantenimiento necesitan SES Compras en ejecución. La etapa 4 (mantenimiento por empresa) está finalizada. A la fecha de ese objetivo, ESTABLE/PILOTO no estaba implementado (ver las instancias A y B, arriba). Detalle y limitaciones en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), secciones 19 y 20.

**Despliegue con Docker Compose (14/12/2026):** pasos 1 a 3 (imagen y PostgreSQL 17; mantenimiento, respaldos con PDF y restauración; Cloudflare Tunnel con HTTPS) validados en VirtualBox, con pendientes; detalle en el [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), secciones 18.9 a 18.11. Hostinger sigue con la instalación tradicional. Las etapas descritas como vigentes más abajo en materia de despliegue son anteriores a esta actualización.

**Incidencia del pool de Prisma: cerrada** (14/12/2026, commit `460c6cf`), validada en simulación y en VirtualBox. La VM de pruebas quedó en la versión `460c6cf`. Detalle y alcance de la prueba en el [documento 11](../01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), sección 28.

```text
Compras V1
    ✅ cerrado

Flujo documental de Compras
    ✅ OCR → revisión/matching → comprobante → stock → documento PROCESADO

Infraestructura de identidad y empresa
    ✅ autenticación backend/frontend, sesiones, contextoEmpresa y Prisma dinámico

Administración de SES_GLOBAL
    ✅ CRUD global y administración empresarial de usuarios terminados

Infraestructura de migraciones empresariales
    ✅ baseline y migraciones posteriores aplicados en compras_dev y compras_e2e (compras_dev al día desde el 01/12/2026; la migración de netos fiscales versionada en `f928cda`)

Infraestructura backend multiempresa
    ✅ CERRADA con deudas no bloqueantes

Infraestructura GroupWare
    ✅ preparada

Salida de Review V2
    ✅ DTO nativo de hidratación de NuevoComprobante, sin V1 en el circuito

Control manual Baidist
    ✅ F5 → Paso 6 → Resumen → NuevoComprobante → registración cerrado
```

La primera versión productiva de `NuevoComprobante.jsx` y la consolidación estructural de Compras V1 están cerradas. Las mejoras incrementales registradas no reabren esa etapa.

El circuito documental de Compras está implementado y validado de extremo a extremo. La captura móvil y la Alta Inteligente de Artículos permanecen como evoluciones separadas; la reserva exclusiva, las pantallas operativas de Preparación, Revisión e ingreso de factura y su activación desde la bandeja ya están implementadas y validadas con dos pruebas E2E reales (Lincoln y Nexo, 30/11 y 01/12/2026); ver «Consolidación del circuito operativo (01/12/2026)».

**Identidad del operador (07/12/2026):** comprobantes y remitos guardan el UUID del usuario de la sesión (hasta `6cd7885` todo operador figuraba como `1` / «Operador»); `compras_dev` está migrada. **I1 cerrada** (auditoría de Codex favorable y aprobación del propietario). **I2 terminada (08/12/2026):** la API WinDev consulta, vincula y desvincula usuarios, con las limitaciones aceptadas y escenarios sin verificar del [documento 12](../01-Backend/12-Identidad-y-Vinculacion-de-Usuarios.md), 12.11. **I3 e I4 cerradas funcionalmente (08/12/2026):** SES administra el vínculo y `ses_global` está migrada. **I5 cerrada funcionalmente (08/12/2026):** salvo `ADMIN_SES`, el ingreso exige un vínculo coincidente. **I6 cerrada funcionalmente (08/12/2026):** WinDev recibe el usuario vinculado. **I7 cerrada (08/12/2026):** Gestión Ventas abre SES Compras en el navegador, sin autenticación automática. **Proyecto de identidad y vinculación de usuarios cerrado** (documento 12, 12.16).

**Persistencia operativa y Etapa 5 (06/12/2026):** las Etapas 1 a 4 de consolidación en PostgreSQL y la prueba funcional intermedia sobre `compras_dev` están aprobadas. La **Etapa 5 — Eliminación de dependencias operativas de los laboratorios** quedó **definitivamente aprobada y versionada en `e32367c`** (06/12/2026): Laboratorio IA queda deprecado y conservado; Laboratorio 2 y los JSON experimentales se mantienen para investigación, sin migración ni tablas nuevas. La **Etapa 6 — Protección DEV/PROD** quedó **aprobada y versionada en `4bc5a2e`**: Laboratorio IA, Laboratorio 2 y Review V2 sólo existen en DEV. La **Etapa 7 — Reanudación de documentos históricos** está **auditada y versionada en `6cd7885`** (07/12/2026; auditoría independiente de Codex: backend 34/34, frontend 16/16 y PostgreSQL real 4/4; limitaciones no bloqueantes): el destino del botón habitual de la bandeja lo decide la ejecución operativa vigente en PostgreSQL: sin ejecución, Preparación (cualesquiera sean los indicadores de `datos_json`); con ejecución, Revisión; con la confirmación ligada a esa ejecución y el documento confirmado, ingreso; sin lectura de archivos ni de circuitos históricos. La bandeja muestra «Datos extraídos» y «Continuar», y `/ingresar` existe sólo en DEV. Una nueva confirmación económica operativa anula la confirmación documental anterior y el registro exige la marca de confirmación en documentos v2 (sección 26.5). La **Etapa 8 — Validación integral** está **cerrada definitivamente** (07/12/2026): auditoría independiente de Codex favorable (**APTO PARA COMMIT**) y aprobación del propietario; con ella queda cerrada la consolidación. Fuente rectora: [documento 11](../01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), secciones 23 a 27.

**Laboratorio 2 — identidad del proveedor en la hidratación (24/11/2026):** corregido el defecto detectado con Lincoln A 0004-00254179: un CUIT mal extraído por OCR ya no puede sustituir al proveedor SES 149 previamente establecido. El contexto distingue proveedor persistido de inferencia temporal por CUIT; la hidratación prioriza la identidad persistida y la guardada en la ejecución, bloquea incompatibilidades reales con 409, valida existencia y vigencia y sólo usa el fallback por CUIT cuando no hay identidad SES. Auditoría final favorable: 44/44 pruebas focalizadas y 353 aprobadas, 1 omitida y 0 fallidas en la familia completa de Laboratorio 2. Nanni queda fuera de la evidencia E2E completa porque su captura documental está incompleta; el bloqueo por ausencia de total documental no cambió. Detalle: [sección 48 de la investigación](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#48-laboratorio-2--identidad-ses-del-proveedor-durante-la-hidratación-24112026).

**Laboratorio 2 — cierre funcional de PROMPT_8.8 (25/11/2026):** el operador dio por satisfactoria la ronda de interpretación económica e hidratación a NuevoComprobante. En Giuseppe de la Toscana A 0026-00073210, Terra eligió correctamente 12 unidades físicas para los tres renglones Flynn Paff; la alternativa de una unidad se acepta como exceso de cautela y no se modifica PROMPT_8.8. Nanni y Bastari quedan fuera del E2E por capturas incompletas. El resultado valida la precarga observada en NuevoComprobante, **no la registración definitiva** ni sus escrituras y efectos operativos. *Antecedente (al 25/11/2026):* la etapa siguiente de diseño funcional quedó cerrada en el párrafo posterior y su implementación aún no había comenzado. *Vigente:* reserva, backend de matching y pantalla de Preparación ya están implementados (26 y 27/11/2026); Revisión sigue pendiente. Detalle: [sección 50 de la investigación](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#50-laboratorio-2--cierre-de-la-ronda-de-pruebas-funcionales-con-prompt_88-25112026).

**Matching operativo y persistencia anticipada (26/11/2026):** backend implementado, probado y aprobado. HFSQL conserva la autoridad sobre artículos, relaciones proveedor-artículo y `PackCompra`; PostgreSQL acelera y aprende sin imponer contradicciones. La reconciliación contrasta aprendizaje, búsqueda por código y ficha individual. La confirmación ejecuta idempotentemente HFSQL → aprendizaje PostgreSQL → matching por factura, conserva los éxitos parciales y completa sólo lo faltante. En esa fecha `PackCompra` debía ser entero positivo antes de cualquier escritura: **regla reemplazada el 27/11/2026** (el circuito operativo ya no lo pide; relación nueva con 1 y existente conservada). B2 quedó resuelto mediante verificación de unicidad aun cuando el código ya coincide; B3 exige coherencia entre `por-proveedor` y `por-id`; B1 quedó cerrado por reserva obligatoria y aceptación funcional expresa del riesgo residual de escritura tardía. La suite focalizada aprobó 49/49 pruebas y la validación real Node–WebDev comprobó actualización, repetición, conflicto, reasignación y concurrencia sin duplicados ni múltiples titulares. Las relaciones de prueba fueron restauradas. Los circuitos históricos, `Labo2Page`, `Labo2ReviewPage`, PROMPT_8.8, hidratación y NuevoComprobante permanecen intactos. Detalle: [Interfaces operativas de Laboratorio 2 y Review](../Frontend/Laboratorio2-Interfaces-Operativas.md) e [Integración Node–WinDev](../01-Backend/05-Integracion-Node-WinDev.md).

**Reserva exclusiva de documentos de compras (26/11/2026):** infraestructura transversal implementada y validada. Una factura admite una reserva por base empresarial; PostgreSQL serializa adquisición, renovación, validación y liberación con un advisory lock por documento. Vence tras 30 minutos sin actividad real; el tráfico HTTP genérico no renueva y el frontend retira localmente la edición al vencer. Token e identidad de pestaña impiden continuar con credenciales vencidas o reemplazadas. Laboratorio 2 descarta respuestas tardías de Terra si se perdió la reserva, sin heartbeat ni recuperación especial de ejecuciones. La registración toma el mismo lock dentro de su transacción principal, lo mantiene durante WinDev y elimina la reserva después del cierre documental en el mismo commit; un rollback la conserva. No cambió ninguna regla funcional de registración. Las seis pruebas con PostgreSQL real aprobaron exclusividad entre conexiones, retención del lock, commit/rollback, credenciales reemplazadas, aislamiento multiempresa y atomicidad cierre/liberación. Las bases temporales fueron eliminadas. La migración se aplicó el 27/11/2026 únicamente en `compras_e2e` (SES TEST E2E) y sigue pendiente en las demás bases empresariales; `SES_RESERVA_DOCUMENTO_EXIGIDA` permanecía desactivada hasta activar el circuito operativo desde la bandeja (actualización del 01/12/2026: activada sólo en el entorno local de desarrollo; ver «Limitaciones conocidas de la integración del circuito operativo con la bandeja»). El 27/11/2026 se corrigió un defecto del registro de reservas del frontend (doble adquisición bajo React StrictMode; ver el párrafo de Preparación). Próxima etapa: ingreso opcional de códigos de barras faltantes en Preparación y, después, la pantalla de Revisión de factura.

**PackCompra fuera de la entrada de Terra (27/11/2026):** el propietario aprobó definitivamente retirar `PackCompra` como entrada de Terra y como requisito obligatorio del circuito operativo, tras el experimento `PROMPT_8.8_SIN_PACK` (siete facturas reales, 0,2680 USD): la cantidad física coincidió en 77 de 80 renglones y el total del comprobante en las siete facturas; la única diferencia sustantiva fue la de los tres Flynn Paff de Giuseppe, cuyo matching correcto es el artículo SES 7394 (70 unidades a 75,95 sin alternativas con el matching corregido, 0,0464 USD). `PROMPT_8.8_SIN_PACK` será la base de la futura integración operativa y `PROMPT_8.8` original se preserva; el matching de artículos SES y el costo de referencia siguen siendo obligatorios, y `PackCompra` y el endpoint de mantenimiento de WinDev se conservan en HFSQL. El experimento `PROMPT_8.8_SIN_PACK_INFERENCIA` (una corrida, 0,0507 USD) dio resultado favorable según el propietario: cantidades físicas, costos, netos, IVA y totales quedaron iguales y Terra propuso presentaciones de compra con justificación, aunque declaró el ICL/ITC y el IDC de los renglones y del pie como `INCIERTO` (antes `0` inferido), punto a verificar antes de incorporarla; su implementación se pospone y, cuando se incorpore, Terra sólo **propondrá** y el operador decidirá voluntariamente, sin que pueda bloquear el procesamiento de una factura. **Actualización del 27/11/2026:** `PROMPT_8.8_SIN_PACK` y el retiro de `PackCompra` como requisito ya están implementados en el circuito operativo (párrafo siguiente); la inferencia de `PackCompra` sigue sin integrarse y pospuesta. Detalle, limitaciones, costos y procedimiento de reproducción: [Interfaces operativas de Laboratorio 2 y Review](../Frontend/Laboratorio2-Interfaces-Operativas.md), sección 8.7.

**Códigos de barras faltantes en Preparación (29/11/2026):** implementados y validados con una incorporación E2E real en SES TEST E2E (artículo 13379); el servidor admite sólo artículos asociados en la factura reservada (verificación agregada después de la prueba real, validada de forma automatizada). Consolidado en el commit `924450e`. Esta entrada reemplaza la mención como pendiente del párrafo del 27/11/2026; [detalle](../Frontend/Recepcion-Movil-y-Mantenimiento-de-Articulos.md), sección 3.

**Preparación de factura operativa y prueba E2E real con Lincoln (27/11/2026):** implementadas la pantalla nueva `/documentos-compras/:documentoId/preparacion-factura` (independiente de las pantallas históricas, que no cambiaron; *histórico:* en esa fecha la bandeja todavía no apuntaba a ella, lo que cambió el 01/12/2026, ver «Consolidación del circuito operativo») y el procesamiento `POST /api/matching-operativo/documentos/:id/procesar`. Decisiones vigentes: **HFSQL es la fuente de verdad del matching** (un renglón sólo figura «Guardado» si HFSQL lo respalda; una confirmación histórica vigente por sí sola no alcanza; PostgreSQL propone candidatos) con **reconciliación integral** de todos los renglones al cargar; **persistencia anticipada** al pulsar «Usar» (HFSQL → aprendizaje → confirmación por factura); **PackCompra eliminado como requisito** (no se pide, muestra ni envía a Terra; relación nueva con PackCompra 1; relación existente conservada íntegra); **`PROMPT_8.8_SIN_PACK` integrado** (familia `FISCAL_AUTONOMA_SIN_PACK_1`, constructor consolidado y auditoría de entrada; prompt y huella sin cambios); **protección contra procesamiento duplicado**. Prueba E2E real (Lincoln A 0004-00254179, SES TEST E2E): 2/11 resueltos al inicio; el propietario confirmó los nueve renglones restantes (nueve relaciones nuevas en HFSQL con PackCompra 1; 526 = 0 y 7035 = 24 conservados; 0 diferencias en 23 campos económicos); una ejecución, `68890444-a620-4fb2-be6b-870648a552dd`, completada con `gpt-6.1-terra` razonamiento `low` en 55,3 s y costo estimado USD 0,0361, total del comprobante 175.568,63 con conciliación 0,00, sin alternativas de cantidad y con cantidades y netos iguales a las ejecuciones anteriores; reserva conservada y ningún comprobante registrado. Durante la prueba se corrigieron la doble adquisición de la reserva bajo StrictMode, el reprocesamiento accidental (hallazgo P1 de Codex; auditoría favorable) y las confirmaciones históricas mostradas como guardadas sin respaldo en HFSQL (el gate las había rechazado sin consultar a Terra). **Limitaciones:** una factura, un proveedor y una empresa de prueba; costo estimado y no facturado; la ficha de WebDev no informa el precio de venta; dos relaciones de prueba WebDev (12892–83 y 12885–83) siguen pendientes de eliminación manual; la hidratación y la futura Revisión todavía no reconocen la familia nueva; el trabajo quedó consolidado el 28/11/2026 en el commit `3c9e650`. **Pendientes (no implementados):** ingreso opcional de códigos de barras faltantes en Preparación, antes de comenzar Review (definido el 28/11/2026, en reemplazo de su ubicación inicial en Revisión; [detalle](../Frontend/Recepcion-Movil-y-Mantenimiento-de-Articulos.md)); pantalla de Revisión de factura; navegación automática de Preparación a Revisión conservando la reserva; validación económica, confirmación del operador e hidratación a NuevoComprobante; activación desde la bandeja de documentos; inferencia de PackCompra (etapa futura). Detalle completo: [Interfaces operativas](../Frontend/Laboratorio2-Interfaces-Operativas.md), 8.8 y sección 12.

## Consolidación del circuito operativo de facturas (01/12/2026)

Esta sección es la **fuente vigente** del circuito operativo. Si un párrafo anterior del documento difiere (por ejemplo, «la bandeja todavía no apunta a la pantalla», «la exigencia global sigue desactivada» o «la migración sólo está aplicada en `compras_e2e`»), el párrafo anterior es **histórico**. Las referencias históricas se conservan a propósito. Estado de Git: el código, la migración y las pruebas quedaron consolidados en el commit `f928cda` (01/12/2026); la documentación, en el commit siguiente.

### Circuito y pantallas

Circuito vigente: **bandeja → Preparación de factura → Revisión de factura → ingreso (NuevoComprobante) → registración**, completamente independiente del Laboratorio IA.

| Etapa | Ruta | Contenido |
|---|---|---|
| Bandeja | `/documentos-compras` | Resuelve el destino de cada factura (`rutaRegistroDocumento.js`) con la última ejecución de la familia operativa: sin ejecución → Preparación; ejecución sin confirmar → Revisión; ejecución confirmada → ingreso. Los documentos ya resueltos por Review V2 o confirmados en el Laboratorio 2 histórico conservan su camino. |
| Preparación | `/documentos-compras/:id/preparacion-factura` | OCR liviano Terra Low, vinculación de renglones con HFSQL como verdad, ingreso opcional de códigos de barras, «Procesar factura» (Terra `PROMPT_8.8_SIN_PACK`). |
| Revisión | `/documentos-compras/:id/revision-factura` | Review económica: resultado fiscal, verificaciones SES, evidencia documental, tributos y correcciones del operador; confirma la ejecución. |
| Ingreso | `/documentos-compras/:id/ingreso-factura` | Hidrata `NuevoComprobante` (sin cambios de contrato) y registra. |
| Review V2 (Wizard) | `/documentos-compras/:id/revisar` | Sigue disponible y **no depende** del Laboratorio IA. |

Las pantallas históricas (Laboratorio 2, Laboratorio IA, imagen directa) y el Review V2 pasan por `RutaConReserva`. El detalle funcional está en [Interfaces operativas de Laboratorio 2](../Frontend/Laboratorio2-Interfaces-Operativas.md).

### Estado definitivo por funcionalidad

- **OCR y Preparación.** OCR liviano Terra Low como motor predeterminado. La Preparación muestra el documento original, el contador `resueltos / requeridos` y bloquea «Procesar» mientras haya renglones sin vincular o sin respaldo en HFSQL; tras el éxito se bloquea el reprocesamiento y la reserva se conserva.
- **Matching y persistencia de vinculaciones.** HFSQL es la fuente de verdad de artículos, relaciones proveedor-artículo y `PackCompra`; PostgreSQL acelera y aprende pero no impone. «Usar» persiste de inmediato (HFSQL → aprendizaje PostgreSQL → confirmación por factura), de forma idempotente. Un aprendizaje sin relación en HFSQL es candidato, no vinculación.
- **Códigos de barras.** Ingreso opcional en Preparación mediante un endpoint WebDev independiente: no modifica códigos existentes, no bloquea, no viaja a Terra y exige que el artículo esté asociado a la factura reservada (`422 ARTICULO_NO_ASOCIADO_A_FACTURA`). E2E real (artículo 13379).
- **PackCompra fuera del circuito operativo.** No se pide, muestra ni envía a Terra. Una relación nueva nace con 1; una existente conserva el suyo. Sigue vigente en HFSQL y en el recorrido normal del Wizard y de NuevoComprobante (el ingreso se dejó de exigir durante la prueba E2E de Lincoln, por decisión del propietario).
- **Interpretación económica Terra SIN_PACK.** `PROMPT_8.8_SIN_PACK` (familia `FISCAL_AUTONOMA_SIN_PACK_1`, fijada por el servidor); modelo `gpt-6.1-terra`, razonamiento `low`. Prompts, contratos y huellas sin cambios. Habilitación independiente: `SES_CONSULTA_IA_OPERATIVA_HABILITADA`.
- **Review económica.** Presenta el resultado de Terra sin recalcularlo: SES verifica, informa diferencias y bloquea las materiales; las correcciones del operador las aplica y verifica el servidor (`POST /api/matching-operativo/documentos/:id/revision`, sólo lectura). La confirmación (`PUT …/confirmacion-review`) queda atada a la ejecución y siempre exige la reserva vigente de quien confirma.
- **Hidratación de NuevoComprobante.** Reconoce la familia `FISCAL_AUTONOMA_SIN_PACK_1`; el DTO llega por el mismo ingreso que el resto de los orígenes.
- **Netos fiscales e impuestos.** Migración `20261130000000_netos_fiscales_comprobante`: columnas `neto_gravado`, `neto_no_gravado`, `neto_exento` e `iva_total` (nulas, `DECIMAL(18,6)`) en la cabecera de `compras_comprobantes`; los comprobantes anteriores y los que no tienen pie fiscal con netos no se modifican. Los impuestos internos, ICL/ITC e IDC se resuelven con los destinos de la empresa; un impuesto interno inferido en cero **no** se advierte todavía (ver pendientes).
- **Artículos repetidos.** Las líneas no se consolidan: todas participan en cantidad, stock, impuestos y cálculo; por artículo se aplica **un solo costo** (6 actualizaciones de costo para 7 renglones en Nexo). Verificado en la ficha de Gestión Ventas.
- **Independencia del Laboratorio IA y aislamiento de ejecuciones.** Ver la subsección siguiente.
- **Reservas multioperador.** Una reserva por factura y empresa (30 minutos de inactividad, token + instancia de pestaña, advisory lock). Exigencia global `SES_RESERVA_DOCUMENTO_EXIGIDA`: **activada el 01/12/2026 sólo en el entorno local de desarrollo**; la ruta de matching operativo y la confirmación de una ejecución operativa la exigen siempre. Pruebas reales con dos operadores: exclusividad en Preparación y en Laboratorio IA histórico, «Eliminar» rechazado con reserva ajena, traspaso entre usuarios, liberación verificada en la base.
- **Errores de integración WebDev.** Éxito sólo con integración APLICADA o NO_REQUIERE; PENDIENTE con diálogo de aceptación obligatoria; error confirmado con causa y referencia; resultado incierto con pedido de verificar antes de reintentar. `errorHandler` expone `code` sólo para `DocumentosComprasError` 4xx (el resolutor de la bandeja y la vigencia de Preparación dependen de él).
- **Logs persistentes con aislamiento multiempresa.** `backend/src/services/integracionWinDevLog.js`: `<SES_LOG_DIR>/integracion-windev/<empresaId>/AAAA-MM.jsonl` (por omisión `<home>/.ses-compras/logs`; debe estar fuera del repositorio, del almacenamiento de documentos y de directorios públicos). Rotación mensual; **retención de 24 meses sin eliminación automática** (los archivos más antiguos se borran a mano). La empresa sale sólo del contexto autenticado; el log nunca altera el resultado de la petición; las credenciales se excluyen por nombre de campo y patrones de texto (no es una garantía absoluta). Detalle: [Integración Node–WinDev](../01-Backend/05-Integracion-Node-WinDev.md).
- **Migraciones (comprobado el 07/12/2026).** `compras_dev` tiene aplicadas las 18 migraciones; `compras_e2e`, 15 (le faltan `20261202000000`, `20261204000000` y `20261207000000`). Cualquier otra base empresarial requiere `prisma migrate deploy` antes de usar este circuito.

### Independencia de los laboratorios y aislamiento de ejecuciones

**Decisión vigente del 06/12/2026:** Laboratorio IA queda **deprecado**, conservado sin evolución; Laboratorio 2 continúa como herramienta de investigación. Ambos están disponibles exclusivamente en DEV (Etapa 6). Sus archivos JSON se conservan como persistencia experimental flexible y sus resultados se consideran descartables; no se migran a PostgreSQL ni originan tablas nuevas.

- El circuito operativo no requiere los archivos experimentales: el matching se guarda en `compras_documentos_matching_operativo` y las ejecuciones de la familia `FISCAL_AUTONOMA_SIN_PACK_1`, incluida `confirmacionReview`, en `compras_ejecuciones_economicas_operativas`.
- Los servicios compartidos con nombres históricos de Laboratorio IA/Laboratorio 2 se conservan porque son dependencias operativas comprobadas; no se autoriza refactorizarlos sólo para cambiar su denominación.
- Una acción experimental no puede modificar matching, ejecuciones, confirmaciones documentales ni aprendizaje empresariales. La protección corresponde al backend y al origen del circuito, no a indicadores enviados por el cliente.
- No se construirá el snapshot experimental del matching operativo previsto por el diseño anterior. Tampoco se agregan funciones de comparación o recuperación experimental hasta que exista una necesidad concreta.
- **Separación implementada.** El matching operativo se lee por `GET /api/matching-operativo/documentos/:id/presentaciones` (sólo PostgreSQL); la ruta de presentaciones del Laboratorio IA es exclusivamente experimental (archivos) y ya no está exenta de la bandera. `hidratacion-compacta` sin familia no se sustituye por la ejecución operativa cuando el laboratorio está deshabilitado (404).
- **Alternativa C.** El Review experimental (`Labo2ReviewPage`) termina en la confirmación experimental (archivo JSON): no invoca `confirmar-revision`, no genera mappings ni aprendizaje empresarial y no navega al Ingreso; la URL directa `/labo-2/ingreso` redirige al Review. La consulta experimental con `FISCAL_AUTONOMA_SIN_PACK_1` sólo lee el matching operativo. Servicios compartidos, contratos y circuito operativo preservados.
- **Deuda resuelta.** Recuperados los 22 fallos de frontend de categoría B y adaptado/verificado el simulador manual `frontend/simulador/servidor.mjs`.
- **Pruebas (auditoría independiente).** Backend completo: 2859 pruebas, 2745 aprobadas, 109 omitidas, **5 fallos preexistentes** (guard de nombres de proveedor, `contingenciaReview` y tres de aislamiento PostgreSQL real). Frontend completo: 1399/1400, con el fallo **«Nanni» preexistente** (reproducido sobre una exportación aislada de HEAD `d0b8e34`). Sin regresiones nuevas; los fallos preexistentes no forman parte del alcance.
- **Límite.** El backend no distingue quién invoca la ruta común `confirmar-revision`, que permanece disponible en producción; el cierre del recorrido experimental se logró en la aplicación.

### Protección DEV/PROD (Etapa 6, 07/12/2026)

- **Estado.** Implementada, auditada, aprobada y versionada en `4bc5a2e`.
- **Protección.** En producción, Laboratorio IA, Laboratorio 2 y Review V2 quedan bloqueados (botones, pantallas, URLs directas y endpoints: 404 en 20 rutas de laboratorios y 11 exclusivas de Review V2), preservando las rutas compartidas del circuito operativo y las barreras de autenticación, empresa, OCR y reservas.
- **Sin cambios.** Las banderas experimentales no gobiernan el OCR ni Terra operativa; sin cambios en persistencia, Prisma, migraciones, contratos económicos ni parametrización; sin nuevas regresiones operativas. NuevoComprobante dice «Volver a Documentos de Compras» cuando regresa a la bandeja.
- **Auditoría.** Auditoría independiente de Codex: backend focalizado 34/34, frontend focalizado 64/64, build de producción con las banderas experimentales activadas aprobado y reproducción aislada en producción 4/6 (dos fallos por expectativas experimentales incompatibles con producción, no bloqueantes); dictamen **APTO PARA CIERRE DOCUMENTAL**. Las suites completas son de la autoauditoría de Claude, no de Codex ([documento 11](../01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md), sección 25.3).
- **Limitaciones.** Review V2 ya no es una alternativa manual disponible en producción; seis fallos preexistentes fuera del alcance; `laboratorio2HidratacionGuardada.test.mjs` depende de la configuración ambiental del laboratorio (deuda preexistente, no bloqueante).

### Paquete de producción (etapa 1A del despliegue, 09/12/2026)

- **Estado.** 1A terminada y validada en local (Windows). **1B (Ubuntu) ejecutada el 10/12/2026: validación funcional satisfactoria; HTTPS con autenticación completa, OCR con IA y registración definitiva sin validar** (ver «Etapa 1B» más abajo). Detalle y secuencia de seis etapas: [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 18.
- **Qué hay.** `scripts/prepararPaquete.mjs` arma un paquete identificable (`VERSION.json`) con el backend, Prisma y sólo los módulos de `scripts/experimentos` que el código importa (18 archivos), más el frontend compilado en modo producción; `backend/scripts/iniciarProduccion.mjs` lo arranca con `NODE_ENV=production`, sin migrar ni inicializar parámetros y con la configuración fuera del paquete; Express sirve el frontend y la API en un único origen. Instrucciones: `despliegue/INSTALACION.md`.
- **Fuera del paquete.** Pruebas, `.env`, SQL histórico, scripts de desarrollo y datos de facturas reales de los experimentos; la página `/ui` existe sólo en DEV.
- **Validado en local.** Instalación en carpeta limpia, servidor del paquete 22/22 sobre bases descartables, prueba integral de la Etapa 8 en producción 14/14 y 31 huellas de prompts y esquemas operativos idénticas. Pruebas focalizadas de laboratorios: backend 497 (493 aprobadas, 3 fallidas y 1 omitida) y frontend 209 (208 y 1), idénticas antes y después de la corrección; los 3 fallos del backend (`laboratorio2RevisionConfirmada.test.mjs`, 401 de operador) no figuran entre los 5 conocidos y no se analizaron.
- **Etapa 1B (10/12/2026, Ubuntu Server 24.04.5, Node 24.24.0, npm 11.21.3, PostgreSQL 17.12, paquete `34bf206`, bases descartables).** *Validado:* dependencias y Prisma, `sharp` y `argon2`, migraciones, parámetros, arranque productivo, Supervisor, empresa y administrador, vinculación con WinDev, proveedores y artículos, ingreso de comprobante sin registrarlo, JPEG a PDF con almacenamiento externo, recarga de rutas, laboratorios ocultos (6 endpoints en 404, ruta operativa en 401). *No probado:* OCR con IA (sin clave de OpenAI), registración definitiva, ejecución como servicio, respaldo. *Parcial:* HTTPS; un Quick Tunnel de Cloudflare dio 401 `Unauthorized` en `POST /api/auth/identificar` (causa sin confirmar) y quedó descartado; pendiente el túnel definitivo. No se modificó código de SES. Hallazgos (Supervisor creado por la migración base, URL de WinDev sin `/apicompras`, `IDExternal` duplicado en el Groupware nativo de WinDev) y pendientes: [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), 18.3 a 18.7, y [Roadmap](Roadmap.md), pendientes 10 a 14 de infraestructura.
- **Etapa 2 finalizada dentro del alcance validado (10/12/2026, paquete `b6ce444`).** Scripts de actualización por empresa y global y de restauración manual (`backend/scripts/actualizarEmpresa.mjs`, `actualizarGlobal.mjs`, `restaurarBase.mjs`); respaldo previo obligatorio; restauración por base nueva y renombrado, conservando la anterior como `<base>_previa_<fecha>`. Pruebas automatizadas locales 21/21 sobre bases descartables. En Ubuntu Server 24.04.5 con PostgreSQL 17.12, la instalación, los planes global y empresarial, la actualización y restauración empresariales y el arranque posterior fueron satisfactorios. En Ubuntu no se ejecutaron migraciones estructurales pendientes ni una restauración global efectiva. No respalda PDF ni recupera HFSQL. Detalle: [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 18.8.
- **Auditoría.** Codex dio inicialmente NO APTO PARA COMMIT (datos y herramientas de desarrollo en el paquete); corregido y dado por suficiente por el propietario.
- **Seguridad pendiente.** Vulnerabilidades npm a resolver o evaluar antes de la exposición externa (Roadmap, pendiente 9); sin actualizar dependencias. Una ruta inexistente muestra la pantalla en blanco.

### Configuración por entorno

| Variable | Desarrollo | Producción |
|---|---|---|
| `NODE_ENV` (backend) | distinto de `production` | `production` (obligatorio en ESTABLE y PILOTO) |
| `SES_LABORATORIO_IA_HABILITADO` (backend) | `true` | `false` |
| `VITE_LABORATORIO_IA_HABILITADO` (frontend; se fija al compilar) | `true` o sin definir | `false` o sin definir |
| `SES_LABORATORIO_IA_CONSULTA_HABILITADA` | según necesidad | `false` |
| `SES_CONSULTA_IA_OPERATIVA_HABILITADA` | `true` | `true` |
| `SES_RESERVA_DOCUMENTO_EXIGIDA` | `true` (activada el 01/12/2026) | `true` (antes de habilitar a más de un operador) |
| `SES_LOG_DIR` | opcional | recomendada (ruta absoluta fuera del repositorio) |

Es la configuración **prevista**: en esta consolidación no se modificó ningún `.env` ni se desplegó nada. Las variables de frontend y backend son independientes y se mantienen coherentes a mano. Desde la Etapa 6, ESTABLE y PILOTO (productivo, no es DEV) deben ejecutar el backend con `NODE_ENV=production` y compilar el frontend en modo producción (`import.meta.env.DEV === false`); el despliegue deberá garantizarlo ([documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md), sección 3); la etapa 1A lo cumple en la preparación y el arranque del paquete (validada sólo en Windows; ver «Paquete de producción»); en producción las banderas experimentales no habilitan nada.

### Pruebas E2E reales

| Prueba | Resultado |
|---|---|
| **Lincoln A 0004-00254179** (SES TEST E2E, 30/11/2026) | Comprobante 15 APLICADA, total $175.568,63, `stockMovId` **14344** (11 renglones de detalle, 114 unidades, 9 costos). Primer intento (comprobante 14) quedó PENDIENTE por el incidente de WebDev descripto abajo; recuperado y registrado de nuevo desde la interpretación guardada, sin consultar a Terra. |
| **Nexo A 0002-00019353** (SES TEST E2E, 01/12/2026 17:36, circuito completo con la exigencia de reservas activa) | Comprobante 16 APLICADA, total **$67.962,47** (neto 56.167,33 + IVA 11.795,14), `stockMovId` **14345**, 7 renglones de detalle (35 unidades) y 6 costos actualizados (artículo 5407 repetido). Terra: `gpt-6.1-terra` low, 47,4 s, USD 0,0302 estimados. Cuenta corriente: un débito de 67.962,47; documento PROCESADO; reserva liberada; sin duplicados ni pendientes de integración; la ejecución de Terra no se volvió a ejecutar ni se alteró. El propietario verificó el artículo 5407 en Gestión Ventas (costo $1.459,35, costo final $1.765,81, precio de venta $2.631,51 con utilidad 49,0256 %, un único registro de histórico con los valores anteriores conservados). |

### Incidente: sobrescritura de `actualizarArticulosStock` en WebDev (30/11/2026)

- **Qué pasó.** En el primer registro de Lincoln, la operación quedó PENDIENTE. El propietario halló la causa: el procedimiento `actualizarArticulosStock()` de WebDev había sido **sobrescrito con el código de `actualizarArticuloProveedor()`**.
- **Recuperación.** Se restauró el procedimiento del 06/11/2026, se compiló y se publicó. Antes de tocar datos se hizo un respaldo de `compras_e2e`; la reconciliación (NO_ENCONTRADA) eliminó el comprobante 14 y su movimiento.
- **Validación posterior.** Segundo registro desde la interpretación guardada: APLICADA (comprobante 15, `stockMovId` 14344); registro de Nexo APLICADA (`stockMovId` 14345) con el procedimiento restaurado. El código de Node no cambió por este incidente; a raíz de él se agregó el tratamiento de errores y el log persistente de integración. Lección: ante un PENDIENTE sin causa visible, verificar primero que el procedimiento publicado en WebDev sea el esperado.

### Auditorías independientes

- Auditoría de Codex sobre el circuito operativo, con un **hallazgo bloqueante** (el descripto arriba) y una observación menor (línea en blanco final en `nuevoComprobanteCalculosVisuales.test.mjs`). Ambos corregidos.
- **Reauditoría focalizada de Codex: favorable.** Sin hallazgos críticos, altos ni bloqueantes pendientes. El propietario autorizó la consolidación final.
- Antecedentes: auditorías favorables de Preparación (27/11/2026, hallazgo P1 corregido) y de los códigos de barras (29/11/2026, hallazgo corregido).

### Pendientes y limitaciones (registrados, sin implementar)

**Funcionales:**
- Selector compacto cuando existan tres o más candidatos SES para un renglón en Preparación.
- Advertencia cuando un impuesto interno se infiere en cero sin indicios documentales.
- Parametrización centralizada por empresa: Etapa 1 (núcleo) y Etapa 2 (administración por rol, pantalla dinámica y `ParametrosError` integrado con `errorHandler`) implementadas el 02/12/2026 y Etapa 3.1 (alícuota de IVA predeterminada; `NuevoComprobante` la toma de la parametrización de la empresa, sin 21 % de contingencia) y Etapa 3.2 (habilitación del OCR por empresa, `ocr.habilitado`, nivel Supervisor, fail-closed: bloquea en el backend todo el circuito operativo de OCR, incluida la captura móvil y la registración con `documento_id`, y oculta Documentos de Compras e «Importar PDF»; ingreso manual y consulta de comprobantes intactos) el 03/12/2026. Migración e inicialización aplicadas sólo sobre `compras_dev` (probadas por el propietario en Puma 7 y 50; siete pruebas funcionales de la 3.2 satisfactorias); `compras_e2e` y las demás bases sin modificar (sin el parámetro, el OCR queda bloqueado en ellas). La auditoría de Codex de la parametrización fue favorable en lo general y su hallazgo bloqueante (variantes de URL que eludían la barrera OCR en las rutas operativas de los laboratorios) se corrigió; la reauditoría independiente de Codex fue satisfactoria (86/86 pruebas focalizadas) y el módulo de parametrización por empresa quedó **cerrado** con dos parámetros operativos; próxima etapa: despliegue, mantenimiento y actualización segura de versiones, cuyo **diseño conceptual quedó consensuado el 04/12/2026** (dos instancias ESTABLE/PILOTO, acceso único con asignación por empresa, Administración Central independiente, publicación manualmente autorizada y mantenimiento individual por empresa; [documento 10](../01-Backend/10-Despliegue-Mantenimiento-y-Actualizacion-Segura.md)), **pendiente de verificación técnica y de planificación; sin implementación ni autorización de implementar.** De esa verificación derivó el diseño técnico aprobado (04/12/2026) para consolidar en PostgreSQL la persistencia operativa que aún depende de archivos JSON de los laboratorios ([documento 11](../01-Backend/11-Consolidacion-Persistencia-Operativa-PostgreSQL.md)); su **Etapa 1 quedó implementada, auditada y aprobada el 05/12/2026** (dos modelos Prisma, migración aditiva `20261204000000_persistencia_operativa_postgresql` y dos repositorios PostgreSQL independientes; 26/26 pruebas sobre bases descartables; repositorios **desconectados** del circuito operativo y migración **no aplicada** a las bases existentes; cinco fallos preexistentes de la suite general, ajenos); su **Etapa 2 quedó implementada, auditada y aprobada el 05/12/2026** (matching operativo por documento exclusivamente en PostgreSQL con el `tx` de la reserva, sin doble escritura ni fallback a archivos, con verificación posterior al commit; 114/114 pruebas; migración aún no aplicada a las bases existentes y repositorio de ejecuciones todavía desconectado; la ruta GET compartida de presentaciones lee PostgreSQL mientras las escrituras experimentales siguen en archivos, limitación aceptada hasta la Etapa 5); su **Etapa 3 quedó implementada, auditada y aprobada el 05/12/2026** (ejecuciones económicas operativas de Terra exclusivamente en PostgreSQL, con historial completo, ciclo INICIADA → COMPLETADA/FALLIDA sin transacciones abiertas durante la consulta a Terra, reserva revalidada, detección del rollback silencioso de Prisma 5.22 y protección de las COMPLETADAS ante fallos de la relectura posterior; 50/50 pruebas; sin doble escritura ni fallback a archivos; migración aún no aplicada a las bases existentes; la confirmación de Review y evaluar siguen en archivos hasta la Etapa 4, los listados y lecturas experimentales hasta la Etapa 5, y el circuito completo aún no es probable E2E sobre las bases existentes); su **Etapa 4 quedó implementada, auditada y aprobada el 06/12/2026** (confirmación de Review operativa dentro del JSONB de la ejecución en PostgreSQL bajo la misma reserva y transacción que la selección de la vigente, con la ejecución aún COMPLETADA; ruta operativa independiente de confirmación y ruta compartida del Laboratorio 2 exclusivamente experimental; adaptación mínima del frontend; verificación completa de la confirmación ante rollback silencioso; 42/42 backend, 9/9 PostgreSQL real y 12/12 frontend focalizadas; 22 fallos de frontend de categoría B —pruebas y simuladores de la arquitectura anterior— y el simulador manual `servidor.mjs` registrados como deuda a adecuar al finalizar la Etapa 5; migración aún no aplicada a las bases existentes, y el propietario evaluará una prueba funcional intermedia sobre una base de desarrollo antes de la Etapa 5, con autorización separada); la **prueba funcional intermedia del 06/12/2026** (servicios reales sobre `compras_dev`, con la migración aplicada sólo allí tras un respaldo verificado; Factura A 0004-00254179 de Lincoln Refrescos: matching de 11/11 renglones y una única ejecución COMPLETADA en PostgreSQL, confirmación de Review persistida en su JSONB, hidratación correcta de NuevoComprobante, total $175.568,63 y diferencia $0,00, sin escrituras nuevas en archivos operativos; el documento sigue PENDIENTE) fue **aprobada** sin regresiones; no se probaron la registración definitiva, WinDev, la reanudación del documento ni la Etapa 8; recordatorio para la Etapa 6: verificar que «Laboratorio IA» y «Review V2 experimental» estén sólo en DEV (frontend y rutas backend); deuda de 22 pruebas de frontend y del simulador manual conservada; las Etapas 5 (versionada en `e32367c`) y 6 se implementaron después (ver «Persistencia operativa y Etapa 5» y «Protección DEV/PROD»). Frontend: 1 fallo de prueba (`Nanni (ejecución guardada)…`), confirmado como preexistente en la auditoría de la Etapa 5 (ver Roadmap y [documento 09](../01-Backend/09-Parametrizacion-por-Empresa-y-Despliegue.md), sección 9).
- Consulta de comprobantes registrados. El listado operativo, la consulta individual, el documento original y la consulta de Remitos se cerraron funcionalmente en desarrollo el 24/12/2026. La prueba real con documentos originados en imágenes se difirió a una validación integral. Queda por evaluar la vinculación del documento original durante el ingreso de Remitos. [Documento 04](../01-Backend/04-Compras-Especificacion-Funcional.md#consulta-de-comprobantes-registrados).
- Remitos: si no se puede confirmar la actualización de stock, el remito se elimina aunque HFSQL pudiera haberla aplicado; su respuesta WinDev no usa el log persistente. Notas internas: la numeración automática impide que el control de duplicados detenga un reintento tras un resultado incierto.
- Mejora futura de utilidad y precio de venta durante el ingreso.
- Identificación tributaria inteligente mediante catálogos SES (PROMPT_8.3): **experimento suspendido** (23/11/2026).
- Inferencia de `PackCompra` (`PROMPT_8.8_SIN_PACK_INFERENCIA`), recepción móvil y mantenimiento asistido de artículos: visión futura sin autorización.
- Otros pendientes aprobados y vigentes: eliminación manual de las relaciones de prueba WebDev 12892–83 y 12885–83; IA integral (E2E de registro real, Notas de Crédito/Débito); IA contextual de descuentos (concurrencia real y habilitación por empresa); Etapa 7, Libro IVA Compras; deudas de Compras v1.1.0 del Roadmap.

**Limitaciones:**
- **Documentos históricos y experimentales:** una confirmación experimental sobre el mismo documento puede sobrescribir proveedor, tipo y total compartidos; cambiar un artículo desde una pantalla experimental desactualiza la interpretación operativa; con el laboratorio deshabilitado ya no se distingue una confirmación histórica de Laboratorio 2 (caso raro: ejecución operativa sin decisiones; el resolutor lleva a Revisión).
- **Reservas y concurrencia no verificadas en la aplicación real:** peticiones autenticadas contra el backend operativo (puerto 3001) con la exigencia activa; comportamiento visual de las pantallas históricas con la exigencia activa; carreras entre navegadores reales. Lo probado: guard y `errorHandler` reales en un servidor aislado con reservas en memoria, pruebas HTTP con usuarios autenticados contra los routers reales con almacén en memoria, y las pruebas con dos operadores descriptas arriba. Con la exigencia apagada, un cliente sin reserva puede escribir.
- **Errores WebDev:** sin probar contra WebDev real; no se anotan las registraciones exitosas ni lo que ocurra si Node cae entre la respuesta de WebDev y el guardado; si WebDev aplica y el documento ya estaba procesado el operador ve un rechazo 409 (el log lo marca como incidente crítico); la advertencia de pendiente se pierde si se recarga antes de aceptarla; escritura síncrona a disco local.
- **E2E de Lincoln y Nexo:** existencias por depósito y precios de venta no verificables con la API de lectura (sólo el artículo 5407 de Nexo, observado por el propietario); los otros cinco artículos de Nexo quedan por confirmar; las vinculaciones comerciales de los artículos de Nexo son aproximadas; una factura por proveedor en una empresa de prueba. Los costos previos de 5077, 5075 y 5407 eran muy inferiores a los de la factura: conviene confirmar que reflejan el costo de compra de las presentaciones.
- **Pruebas automatizadas:** fallas preexistentes, no regresiones: frontend, «Nanni» (`labo2PieEstructurado`); backend, 5 (guard «ningún nombre de proveedor decide economía», `contingenciaReview.test.mjs` y tres «aislamiento PostgreSQL real»). Las de PostgreSQL real requieren una base descartable migrada (la base de pruebas está atrasada). La prueba B1 de `matchingOperativoDocumento` ya no depende de `SES_RESERVA_DOCUMENTO_EXIGIDA`.
- **Pruebas de visibilidad del frontend:** leen el código fuente (no hay entorno de renderizado de React).

## Backend

Estado aproximado: **80 %**

### Funcionalidades implementadas

- Sincronización automática e incremental de Proveedores con caché operativa PostgreSQL
- Consultas empresariales de Artículos contra WinDev como fuente maestra
- Sincronización explícita multiempresa de Artículos mediante `POST /api/sync/articulos`
- `compras_articulos_cache` utilizada como catálogo auxiliar del matching documental, fuera de las búsquedas operativas actuales
- Tipos de comprobantes
- Facturas
- Notas de Crédito
- Notas de Débito
- Remitos
- Actualización de costos
- Actualización de stock
- Integración Node ↔ WinDev para comprobantes, implementada y validada
- Cliente Node del contrato WebDev para relación proveedor-artículo (`actualizar`, `por-id` y `por-proveedor`)
- Reconciliación y persistencia anticipada del matching operativo, con reserva obligatoria e idempotencia por etapas, sin PackCompra como requisito (relación nueva con 1; existente conservada)
- Pantalla operativa de Preparación de factura y procesamiento con `PROMPT_8.8_SIN_PACK`, validados con una prueba E2E real (27/11/2026)
- Protocolo idempotente de comprobantes finalizado
- Subsistema de verificación de disponibilidad mediante `GET /api/status` y `GET /api/status/windev`
- Prisma independiente para `SES_GLOBAL`
- Autenticación backend, sesiones persistentes y middleware `autenticarRequest`
- CRUD global de empresas y usuarios empresariales, exclusivo de `ADMIN_SES`
- Administración de usuarios de la propia empresa, exclusiva de `ADMIN_EMPRESA`
- Resolución de empresa mediante `resolverContextoEmpresa`
- `prismaEmpresaManager`, con caché y reutilización de `PrismaClient` por `postgresDatabase`
- Resolución de `req.prismaEmpresa` mediante `resolverPrismaEmpresa`
- PostgreSQL y/o WinDev empresariales en Proveedores, sincronización de Proveedores, Artículos, Sucursales, Depósitos, IVA Tipos, Status WinDev, Remitos, Comprobantes, numeración interna y FORM Administrativo
- Auditoría final de aislamiento completada; backend multiempresa cerrado con deudas no bloqueantes
- Baseline empresarial `20260817000000_baseline_compras` validado y adopción formal de Prisma Migrate en `compras_dev`
- Migración `20260819000000_formularios_generales` aplicada en `compras_dev`
- FORM Administrativo para las series generales de `NDInt_Cmp` y `NCInt_Cmp`
- Modelo, almacenamiento local, runtime y API de Documentos de Compras
- Extracción con OpenAI Responses API y Structured Outputs mediante contratos versionados `compras_documento_v1` y `compras_documento_v2`; el contrato v2 preserva `conceptosPieObservados` (evidencia documental literal del pie) separado de las estructuras normalizadas SES; `proveedorExtraido.cuitObservado` conserva el CUIT literal del comprobante tal como está impreso, separado del `cuit` normalizado de 11 dígitos
- Resolución, revisión, matching y aprendizaje de equivalencias de artículos
- Cierre transaccional opcional de `documento_id` durante `POST /api/comprobantes/registrar`
- Motor económico decimal a seis decimales con `decimal.js` y `ROUND_HALF_UP`

### Sincronización empresarial de artículos

`POST /api/sync/articulos` sincroniza exclusivamente la empresa de la sesión mediante la cadena `autenticarRequest → resolverContextoEmpresa → resolverPrismaEmpresa`. Usa `req.contextoEmpresa.windevApiUrl` para consultar el maestro WinDev/HFSQL y `req.prismaEmpresa` para escribir `compras_articulos_cache` en la base indicada por `req.contextoEmpresa.postgresDatabase`. No acepta selectores de infraestructura desde el request, no recorre `SES_GLOBAL` y no se ejecuta desde el bootstrap.

La carga inicial obtiene el total con `/apicompras/articulos/count` y recorre `/apicompras/articulos/inicial/:desde/:hasta` en rangos de 2.000 IDs. El total es una cantidad, no un máximo de ID: se toleran huecos hasta alcanzar la cantidad informada. Con una caché existente, el incremental consulta `/apicompras/articulos/sync/:AAAAMMDDHHMMSS` desde `MAX(updated_at_hfsql)`, conservando la fecha HFSQL como timestamp naive sin desplazamiento horario.

La persistencia hace upsert por `hfsql_articulos_id`, utiliza una transacción por lote, no elimina ausentes y registra el proceso `articulos` en `compras_sync_status`. Las solicitudes concurrentes para la misma `postgresDatabase` comparten la ejecución en curso; empresas distintas permanecen independientes.

La validación real en **SES TEST E2E** cargó 12.339 registros distintos en `compras_e2e` (`MIN = 1`, `MAX = 13378`) y dejó status completo. `compras_dev` conservó sus 12.339 registros. Quedan pendientes la prueba incremental real y la revisión de la política histórica de ejecución automática/periódica para todas las empresas activas.

### Pendiente

- Órdenes de Compra
- Recepciones
- Cuenta Corriente
- Pagos
- Libro IVA Compras
- Recuperación y cambio o reset administrativo de contraseñas
- Permisos granulares por módulo y acción
- Auditoría administrativa completa
- Soporte de un mismo login asociado a múltiples empresas
- Mejora de uso (solicitada el 08/12/2026): filtro por empresa en la administración de usuarios de `ADMIN_SES`. No implementada
- No bloqueante (observado el 08/12/2026): `ses_empresas.updated_at` no se actualiza al editar la empresa; en `backend/prisma/global/schema.prisma` el campo sólo tiene valor por defecto. Sin corregir
- Protección del acceso a la API WinDev antes de exponerla fuera de la red local, y configuración de `SESCompras_URL` con la URL oficial al desplegar ([documento 12](../01-Backend/12-Identidad-y-Vinculacion-de-Usuarios.md), 4.4 y 12.16)
- Provisioning de nuevas bases empresariales
- Automatización de despliegue de migraciones sobre múltiples bases empresariales
- Extensión de la reserva de documentos al resto del circuito (implementada el 26/11/2026 y usada hoy por la Preparación operativa): exigencia global y migración en las demás bases empresariales
- Escalabilidad del matching fuzzy para catálogos grandes (`pg_trgm`, índices o estrategia equivalente a evaluar)

### Estado de Prisma Migrate para bases empresariales

El historial estructural oficial de las bases empresariales de Compras comienza en `backend/prisma/migrations/20260817000000_baseline_compras/`. El baseline fue aplicado desde cero y validado sobre `ses_compras_baseline_test`; esta base descartable se conserva para pruebas controladas. Luego `compras_dev`, que ya poseía la estructura, fue incorporada mediante `prisma migrate resolve --applied`, sin ejecutar el SQL del baseline ni alterar sus datos de negocio.

La evolución posterior `20260819000000_formularios_generales` fue validada primero sobre la base descartable y aplicada mediante `prisma migrate deploy` en `compras_dev` el 19/08/2026. `prisma migrate status` informa actualmente `Database schema is up to date`. Las bases empresariales nuevas deben construirse aplicando el baseline y, a continuación, todas las migraciones posteriores.

Los scripts `backend/esquemas_control/001..030` quedan congelados como historia técnica: no se eliminan ni modifican, pero tampoco recibirán nuevas migraciones empresariales secuenciales. La evolución futura se versiona exclusivamente en `backend/prisma/migrations/`. `SES_GLOBAL` mantiene un schema y un ciclo de migraciones independientes.

El baseline reproduce 18 tablas y 178 columnas, junto con las claves, acciones referenciales, índices y objetos PostgreSQL especiales aprobados. Incluye los 13 tipos documentales universales, pero no datos transaccionales ni filas de configuración de `compras_formularios`. El índice histórico `ix_comprobantes_periodo_fiscal` se excluyó deliberadamente: no existe en `compras_dev` ni responde a consultas actuales; deberá reevaluarse al implementar Libro IVA Compras.

---

## Frontend

Estado: **Consolidación del frontend v1 finalizada**

### Implementado

- Arquitectura de `NuevoComprobante` estabilizada como orquestador de secciones SES
- Configuración centralizada por categoría y encabezados dinámicos
- Validaciones específicas extraídas, preservando Remitos y documentos sin ítems
- Especialización `SESItemsFactura` / `SESItemsRemito` mediante `SESItemsSection`
- SES Design System organizado por Forms, Data, Actions, Layout, Feedback y Navigation
- Feedback: `SESBadge`, `SESBadgeGroup`, `SESToast` y `SESConfirmDialog`
- Facturas
- Notas de Crédito
- Notas de Débito
- Remitos con flujo frontend específico y no valorizado
- Buscador de artículos mediante Portal
- Búsqueda por Código SES implementada de extremo a extremo mediante WinDev, Node y frontend
- Carga de múltiples líneas correspondientes al mismo artículo, sin consolidación automática y con participación normal en cantidades, stock, impuestos y total
- Selección opcional de una única línea por artículo para `Actualizar precio costo`, con cambio atómico entre líneas repetidas
- Protección contra la actualización de costo desde líneas con precio no positivo o con precios simbólicos que no superen el umbral funcional definido respecto del mayor precio positivo del artículo
- Validación final defensiva de la selección de costo antes de enviar el comprobante al backend, independiente del control entre Total Final Documental y Total SES
- Pie fiscal editable con protección de correcciones manuales y valores OCR frente a recálculos operativos
- Total Final Documental obligatorio para Facturas y Notas de Crédito y control Decimal de diferencia en bandas `AUTOMATICA`, `REQUIERE_ACEPTACION` y `BLOQUEADA`
- Total fiscal calculado desde el pie confirmado, sin doble conteo de ICL/IDC ni tributos ya representados
- Cancelación inteligente basada en datos significativos ingresados
- Browser incremental de proveedores por razón social o CUIT, con actualización manual integrada y persistencia mediante `proveedor_id`
- Login, activación inicial de Supervisor y recuperación de sesión mediante `AuthContext`
- Transporte autenticado común con cookies, invalidación global ante `401` y revalidación silenciosa sin bucles
- Restauración de la ruta empresarial solicitada después de volver a iniciar sesión
- Identidad real de empresa y usuario, y cierre de sesión, integrados en `SESTopBar`
- Panel global independiente para CRUD de empresas y usuarios por `ADMIN_SES`
- Panel empresarial `Configuración → Usuarios` para administrar usuarios de la propia empresa por `ADMIN_EMPRESA`
- Bandeja de Documentos de Compras, subida de PDF, extracción y estados operativos
- Revisión/matching con resolución de tipo, proveedor, duplicado y artículos
- Precarga documental desacoplada mediante `datosIniciales` y `documentoId` opcional
- Salida post-registro separada mediante `onRegistrado`, con regreso a bandeja para 201/202

### Selección y sincronización de proveedores

Estado: ✅ Implementado y validado

WinDev/HFSQL continúa siendo la fuente de verdad de proveedores y `compras_proveedores` funciona como caché operativa local. `GET /api/proveedores` verifica automáticamente la vigencia de esa caché: si está vigente responde desde PostgreSQL; si venció ejecuta una sincronización incremental desde `MAX(updated_at_hfsql)` antes de responder; y si la tabla está vacía realiza una sincronización completa.

- La ventana de frescura es configurable mediante `PROVEEDORES_SYNC_FRESCURA_MINUTOS`.
- Un error de WinDev no elimina la caché ni impide trabajar con la última copia válida de PostgreSQL.
- La pantalla de Proveedores conserva `Actualizar proveedores`, que fuerza `POST /api/sync/proveedores` sin depender de la ventana de frescura y reutiliza el mismo servicio de sincronización.
- `NuevoComprobante` ya no carga el maestro completo: utiliza un browser con debounce de 350 ms, mínimo de dos caracteres y máximo de veinte resultados.
- El browser busca exclusivamente en PostgreSQL por razón social o CUIT y no consulta WinDev por cada búsqueda.
- Los resultados priorizan CUIT exacto, razón social que comienza con el texto, razón social que contiene el texto y CUIT parcial; dentro de cada nivel se ordenan alfabéticamente.
- El proveedor seleccionado permanece visible, puede reemplazarse sin recargar el formulario y dispone de una actualización compacta que sincroniza y repite la búsqueda actual.
- El frontend y el backend continúan utilizando exclusivamente `proveedor_id`; el contrato de registro de comprobantes no cambió y ni el nombre ni el CUIT se utilizan como claves de negocio.

### Artículos repetidos

Estado: ✅ Implementado y validado

- Se permite ingresar múltiples líneas del mismo artículo sin consolidarlas.
- Todas las líneas participan en cantidades, stock, impuestos y total del comprobante.
- Por cada artículo puede haber cero o una línea marcada para actualizar el precio de costo.
- Si se elimina la línea marcada, puede seleccionarse otra línea sin restricciones derivadas de la selección anterior.
- El precio de costo se obtiene únicamente de la línea marcada.

### Impuestos Internos

Estado: ✅ Implementado y validado

El contrato de artículos incorpora `es_combustible` como única fuente válida para determinar el tratamiento tributario. La clasificación no se infiere mediante los importes de ICL o IDC.

- En combustible puro, ICL e IDC fiscales son editables; el Impuesto Interno se recompone como `ICL + IDC` y permanece de sólo lectura.
- En artículos no combustibles, ICL e IDC de línea permanecen en cero y el Impuesto Interno es independiente y editable.
- En comprobantes mixtos, `II total = ICL + IDC + residual no combustible`; editar ICL/IDC preserva el residual y editar II lo redefine. Un residual negativo bloquea.
- En Simplificado, sin artículos para clasificar, ICL/IDC positivos conservan la derivación histórica y ambos en cero dejan II independiente.
- El Total incorpora únicamente Impuesto Interno; ICL e IDC son apertura y no se adicionan nuevamente.
- La línea operativa y el pie fiscal pueden diferir legítimamente: backend recalcula y persiste el detalle, pero registra el importe fiscal confirmado en el detalle global de tributos.

### Validación funcional del bloque

Se validaron satisfactoriamente:

- Factura A simple;
- Factura A con múltiples artículos;
- artículos repetidos;
- combustibles;
- no combustibles;
- comprobantes mixtos;
- actualización de stock;
- actualización de precio de costo;
- persistencia PostgreSQL;
- persistencia WinDev;
- `apiOperacionesProcesadas`;
- idempotencia.

### Notas de Débito sin artículos

Estado: ✅ Implementado y validado para Nota de Débito fiscal

Las Notas de Débito se registran como ajustes monetarios sin detalle de artículos. Requieren motivo e importe total mayor que cero; las fiscales también requieren tipo, letra, punto de venta y número externo del proveedor.

- El motivo se persiste en la cabecera del comprobante.
- No generan registros en `compras_comprobantes_detalle`.
- No actualizan stock ni precio de costo.
- No generan integración de artículos ni una operación WinDev por stock o costo.
- El estado esperado es `estado_integracion = NO_REQUIERE`, con `operacion_id = null`.
- Una nueva compra de mercadería debe documentarse mediante una Factura; la Nota de Débito se reserva para intereses, diferencias, gastos, recargos, redondeos y otras correcciones monetarias.

Se validó satisfactoriamente una Nota de Débito fiscal A con persistencia de cabecera y ausencia de detalle, movimientos de stock, actualización de costo y operación WinDev.

### Notas de Crédito y Débito internas

Estado: ✅ Implementadas y validadas

`NDInt_Cmp` (tipo 11) y `NCInt_Cmp` (tipo 12) se registran sin artículos y requieren proveedor, fecha, motivo e importe total mayor que cero. El motivo se persiste en `observaciones`.

La numeración es asignada exclusivamente por el backend mediante `compras_formularios`. `NDInt_Cmp` y `NCInt_Cmp` utilizan actualmente FORM Administrativo: una serie general de la empresa identificada por `puesto_emision_id = NULL`. Esto no significa ausencia de formulario. Cada fila conserva su prefijo, contador y estado, se bloquea con `SELECT ... FOR UPDATE` y se incrementa dentro de la misma transacción Prisma que crea el comprobante.

Al aplicar la migración, ND interna conservó `prefijo_nro = 1` y `ultimo_numero = 4`, y NC interna conservó `prefijo_nro = 1` y `ultimo_numero = 3`; los contadores continuarán evolucionando con el uso. Ambas series son independientes. `prefijo_nro` se persiste como `punto_venta` y el contador incrementado como `numero_comprobante`. La arquitectura runtime ya no utiliza `COMPRAS_PUESTO_EMISION_ID`.

- ND interna validada: `0001-00000001` y `0001-00000002`.
- NC interna validada: `0001-00000001`, con secuencia independiente.
- No actualizan stock ni precio de costo y no integran con WinDev.
- Conservan `operacion_id = null` y `estado_integracion = NO_REQUIERE`.
- El frontend no permite editar la numeración y muestra el número definitivo devuelto por el backend.
- Las pruebas cubren concurrencia, rollback, formularios inválidos y validaciones funcionales.

### Arquitectura de NuevoComprobante

`NuevoComprobante` conserva el estado, los cálculos, las validaciones y el submit, y coordina:

- `SESProveedorSection`
- `SESComprobanteSection`
- `SESItemsSection`, con vistas especializadas `SESItemsFactura` y `SESItemsRemito`
- `SESResumenSection`
- `SESFooterActions`

La arquitectura se considera estabilizada para el frontend v1, sin impedir evoluciones incrementales posteriores.

### Remitos

El frontend de Remitos está finalizado para su alcance actual:

- punto de venta y número de remito;
- encabezado y secciones específicas;
- mercadería recibida sin totales ni valorización fiscal;
- acción `Confirmar remito`;
- uso exclusivo de `POST /api/remitos/registrar`;
- sucursal, depósito y actualización obligatoria de stock;
- Cancelar disponible durante todo el flujo.

La asociación con Facturas u Órdenes de Compra y la reversa o compensación de stock no forman parte de este cierre.

### Cuenta Corriente

**Cálculo, retiro de la tabla derivada e integridad estructural de aplicaciones cerrados en desarrollo (27/12/2026).** El saldo y los movimientos de un proveedor se calculan desde comprobantes definitivos y pagos, incluidas las notas internas. `compras_cc_movimientos` fue retirada de `compras_dev` tras un respaldo verificado y la reconciliación conserva su transacción sin usarla. Las seis restricciones de `compras_cc_aplicaciones` quedaron activas y validadas en `compras_dev`. [Validación de A2](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#17-integridad-de-compras_cc_aplicaciones-a2).

**Composición de saldos actuales cerrada en desarrollo (02/01/2027).** Desde Proveedores se consulta el saldo pendiente o el crédito disponible por comprobante. El acumulado continúa entre páginas y el detalle devuelve al proveedor y a la página de origen. En Chrome, los 34 comprobantes de Alberdi conciliaron exactamente con el saldo general de **$11.363.884,67**. [Validación en el documento 14](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#305-validación-y-cierre-del-microobjetivo-1)

**Historial de Cuenta Corriente cerrado en desarrollo (02/01/2027).** Incluye operaciones saldadas y los dos efectos de una orden anulada. En Chrome, los 36 movimientos de Alberdi conciliaron exactamente con su composición por **$11.363.884,67**. Ambas pestañas muestran los totales completos al pie y conservan el contexto al regresar desde el detalle. [Validación en el documento 14](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#307-validación-y-cierre-del-microobjetivo-2)

En el cierre del cálculo original se registraron 17 fallas de pruebas preexistentes. [Alcance y resultados](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#15-primer-microobjetivo-cuenta-corriente-calculada).

### Tesorería

**Modelo base y movimientos cerrados en desarrollo (27/12/2026).** El backend permite a `ADMIN_EMPRESA` administrar Tesorerías, cuentas financieras y operadores de su empresa. La inicialización creó Tesorería General y Caja General ARS en `compras_dev`. Los operadores autorizados pueden registrar aperturas, ingresos, egresos, transferencias y reversiones mediante la API. Los flujos se verificaron en bases descartables. La migración quedó aplicada en `compras_dev`. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#196-validación-y-cierre).

**Primer recorte del frontend cerrado en desarrollo (27/12/2026).** Configuración de Tesorería permite designar al responsable, gestionar operadores y administrar cuentas. Movimientos muestra tarjetas de las cuentas autorizadas e historial con saldo progresivo. Desde allí se registran el saldo inicial, los ingresos y egresos manuales. Dario y Codex validaron el recorrido en Chrome. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#234-validación-y-cierre).

### Orden de Pago directa

**Primer microobjetivo cerrado en desarrollo por backend (27/12/2026).** Permite pagar total o parcialmente una factura definitiva con efectivo o transferencia bancaria y anular el pago con trazabilidad. Se verificaron en bases descartables los efectos en Cuenta Corriente y Tesorería, la numeración y la concurrencia. En `compras_dev` se verificó la migración con respaldo previo. La puesta en uso requiere el FORM Administrativo y los permisos correspondientes. La pantalla sigue pendiente. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#207-validación-y-cierre).

**Selección y confirmación conjunta cerradas en desarrollo por backend (28/12/2026).** Permite aplicar varios débitos y créditos de un proveedor y registrar su anulación conjunta. Con neto positivo crea una orden, un medio y un egreso. Con neto cero registra sólo aplicaciones. Se preservaron los circuitos individuales y se verificó la migración en `compras_dev` con respaldo previo. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#247-validación-y-cierre)

**Múltiples medios cerrados por backend en desarrollo (28/12/2026).** Una orden conjunta puede combinar efectivo y transferencias de cuentas habilitadas de una sola Tesorería. Los fondos se validan por cuenta y la anulación revierte todos los egresos vinculados. El neto cero y la anulación de órdenes anteriores conservan su comportamiento. La migración se aplicó y verificó en `compras_dev`. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#254-validación-y-cierre)

**Primer recorte del frontend de Orden de Pago cerrado en desarrollo (31/12/2026).** Permite seleccionar varios débitos y créditos de un proveedor, editar importes parciales y revisar la distribución, incluido el neto cero. Las tablas compactas tienen desplazamiento independiente, encabezados fijos y un resumen permanente. La preparación no registra efectos financieros. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#262-validación-y-cierre)

**Configuración de medios por cuenta cerrada en desarrollo (31/12/2026).** Desde Configuración de Tesorería, `ADMIN_EMPRESA` puede consultar y cambiar la habilitación de cada medio compatible. En Chrome se verificó la persistencia de ambos estados y la restitución de las dos cuentas. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#271-validación-y-cierre)

**Confirmación desde la interfaz cerrada en desarrollo (31/12/2026).** Nueva Orden de Pago permite combinar efectivo y transferencias de una Tesorería o aplicar créditos con neto cero. La recuperación de respuestas inciertas reutiliza el pedido original dentro de la misma sesión. En Chrome se validaron ambas variantes en `compras_dev` y se cotejaron sus efectos en PostgreSQL. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#282-validación-en-chrome-y-cierre)

**Consulta unificada de Comprobantes cerrada en desarrollo (01/01/2027).** Incluye órdenes y anticipos en el listado de facturas y notas, con detalle de sólo lectura y acceso acotado a la empresa. En Chrome se comprobó la orden ejecutada de Alberdi, la conservación de filtros y la pestaña Remitos. Los anticipos y las órdenes anuladas se verificaron en bases descartables. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#294-validación-y-cierre)

**Consulta de aplicaciones cerrada en desarrollo (01/01/2027).** Los detalles de Comprobantes enlazan los documentos relacionados y el acto de origen, incluidos los de neto cero. **Nueva Orden de Pago** es la única vía de alta desde la interfaz. Las aplicaciones individuales que admitían reversión conservan esa acción. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#296-validación-y-cierre-del-microobjetivo-2)

**Anulación y reversión desde Comprobantes cerradas en desarrollo (02/01/2027).** Los detalles permiten anular órdenes y anticipos y revertir actos conjuntos con neto cero según los permisos vigentes. En Chrome se verificaron la anulación de la orden de Alberdi con dos contramovimientos y la reversión independiente sin efectos en Tesorería. Un cambio de sesión, empresa u operador invalida el detalle antes de que se pueda operar. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#298-validación-y-cierre-del-microobjetivo-3)

### Anticipos a proveedores

**Cerrados en desarrollo por backend (27/12/2026).** Se puede emitir un anticipo, aplicarlo a una factura definitiva del mismo proveedor, revertir la aplicación y anular el anticipo cuando no tiene aplicaciones vigentes. Los flujos se verificaron en bases descartables. En `compras_dev` se aplicó la migración con respaldo previo y se confirmaron activas y validadas las restricciones de estado y trazabilidad de reversión. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#217-validación-y-cierre).

### Aplicación de notas de crédito

**Cerrada en desarrollo (27/12/2026).** El detalle de una nota fiscal o interna permite aplicarla a una factura del mismo proveedor, consultar las aplicaciones y revertirlas. El circuito conserva la precisión exacta y la identidad al reintentar. Fue verificado en bases descartables. En `compras_dev` se confirmó la migración con respaldo previo y la restricción de autoría por UUID validada. [Validación del cierre](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md#221-validación-y-cierre).

### Total SES, Total Final Documental y Diferencia

En detallado y simplificado, el Total SES reconstruido independientemente representa neto e IVA fiscales, Impuesto Interno y los tributos aplicables. El Total Final Documental confirmado es la autoridad documental: se registra como `compras_comprobantes.total`, alimenta el saldo y determina el importe de cuenta corriente. El Total SES no reemplaza ese valor; se conserva como snapshot económico/fiscal de control.

Cuando existe una reconstrucción independiente, backend calcula con Decimal la diferencia absoluta respecto del Total Final Documental. Hasta `0,05` inclusive clasifica `AUTOMATICA`; por encima de `0,05` y hasta `1%` inclusive del valor absoluto documental clasifica `REQUIERE_ACEPTACION`; por encima de `1%` clasifica `BLOQUEADA`, sin override ni registro. La comparación porcentual es exacta y no utiliza el porcentaje visual redondeado. Frontend replica la clasificación sólo para UX y nunca modifica líneas, impuestos o totales para ocultar una diferencia.

La banda intermedia requiere intención explícita del operador. Backend obtiene el UUID exclusivamente de `req.auth.usuarioId`, genera el timestamp y persiste ambos junto con `total_calculado_control` y `diferencia_calculo_abs`. En banda automática no existe aceptación persistida. Cuando no hay una reconstrucción independiente —por ejemplo, ciertos documentos internos sin ítems donde ambos importes derivarían del mismo valor— el control no se fabrica artificialmente. Remitos no valorizados continúan fuera de este mecanismo.

En OCR v2, el `total` enviado debe coincidir con el único `TOTAL_COMPROBANTE` canónico confirmado en Review; backend rechaza discrepancias manipuladas.

El contrato completo está en [NuevoComprobante — flujo funcional y contrato OCR/Review](../Frontend/NuevoComprobante-Flujo-Funcional.md).

### Feedback y cancelación

- `SESToastProvider` está integrado globalmente y mantiene el aviso general junto con los errores locales de validación. Los toast se presentan debajo de la barra superior. Los `alert` existentes no fueron migrados en su totalidad.
- `SESConfirmDialog` es un diálogo controlado de Feedback. `variant` define la semántica visual del diálogo y `confirmVariant` la del botón confirmatorio. Por defecto conserva cierre con Escape y foco inicial seguro; el bloqueo superior al `1%` usa `variant="danger"`, `dismissible={false}`, sin Cancelar y con única acción neutral `Entendido`.
- `NuevoComprobante` deriva `tieneDatosIngresados` sin mantener un dirty flag mediante efectos.
- La detección considera proveedor, numeración, fechas o período modificados, selección manual de tipo cuando corresponde, cambio de modo, ítems, conceptos, filas IVA significativas, tributos, importes, motivo, stock y sucursal seleccionada por el operador.
- Se excluyen categoría, fechas y período iniciales automáticos, tipo o depósito autoasignados, sucursal inicial de contexto, fila IVA técnica vacía, IVA derivado de ítems, listas maestras, carga, errores y valores calculados.
- Con el formulario limpio, Cancelar ejecuta `onCancelar` directamente. Con datos significativos, `SESFooterActions` abre el diálogo y permite continuar cargando o confirmar la salida.
- El `window.confirm` de Cancelar fue eliminado. El correspondiente al cambio de modo detallado/simplificado permanece pendiente.

### Validación técnica

- El cierre vigente validó frontend con `579/579` tests y build Vite correcto (1930 módulos transformados).
- Backend registró `738` pruebas aprobadas, `2` omitidas y `3` fallos preexistentes, causados por una base PostgreSQL externa de tests desalineada que no contiene `compras_proveedores.existe`; no constituyen una regresión del bloque. La regresión focal de economía, pie y Review aprobó `125/125`.
- Los tests focalizados cubren Total Final Documental, control de diferencia y aceptación, IVA intervenido, combustible puro/no combustible/mixto, precarga, retorno a Review, persistencia fiscal/operativa, WINEROD, Precio de costo sin bonificación, tributos documentales por línea, identidad estructural del pie y coherencia frontend/backend.
- El lint de los archivos modificados y `git diff --check` son correctos. El lint global conserva 10 incidencias preexistentes fuera del alcance del cierre.

### Pendiente

- Mensaje visual de error en búsquedas de artículos.
- Presentación de alícuota IVA 10,50 %.
- Filas fiscales editables específicas para netos no gravados y exentos.
- Resolución explícita de comprobantes mixtos en Simplificado, donde no hay artículos para clasificarlos.
- Idempotencia local general del alta documental ante reenvíos posteriores a una respuesta perdida.
- Sustitución del `window.confirm` del cambio de modo.
- Confirmación definitiva del mapeo del id de artículo en Remitos.
- Asociación de Remitos con Facturas y Órdenes de Compra.
- Reversa o anulación de stock en WinDev.
- Reintentos o compensación de operaciones con resultado incierto.
- Órdenes de Compra, Recepciones, Cuenta Corriente y Pagos a Proveedores.
- Libro IVA Compras.
- Documentación final DOCX derivada del Markdown vigente.

---

## Infraestructura Documental / Importación Inteligente

Estado: **IMPLEMENTADA Y VALIDADA END-TO-END**.

La base empresarial contiene `compras_documentos`, mapeos aprendidos por proveedor y las migraciones `20260822000000_documentos_compras`, `20260827000000_precision_economica_compras_6_decimales` y `20260827001000_ajuste_precision_neto_comprobantes`. El PDF final se conserva fuera de PostgreSQL mediante un storage configurable; la base persiste su clave, hash, metadatos, estado y JSON estructurado.

El circuito vigente es:

```text
PDF_SUBIDO o CAPTURA_MOVIL
→ compras_documentos PENDIENTE
→ PDF final en storage
→ extracción OpenAI / contrato documental versionado
→ resolución determinística y candidatos
→ Review: identidad, cantidades, economía, pie y matching
→ aprendizaje por proveedor
→ adaptador de precarga genérica
→ NuevoComprobante
→ PostgreSQL + WinDev/stock
→ compras_documentos PROCESADO
```

### Punto de restauración de Review V2 — 20/10/2026

Review V2 quedó implementado y probado manualmente con facturas reales de Trafigura a través de encabezado, matching, columnas, cantidad, precio de costo, pie, resumen, precarga de `NuevoComprobante` y registración real. El aprendizaje local compatible del proveedor reutiliza las decisiones confirmadas de columnas, cantidad, economía y pie; en una factura compatible posterior presenta los cálculos realizados con los valores del nuevo documento y no requiere otra consulta a la IA. El OCR continúa siendo una operación inevitable por documento y la IA queda disponible como acción explícita cuando el perfil no alcanza o el operador desea reinterpretar.

La salida nativa vigente es:

```text
Review V2 confirmado
→ construir DTO de hidratación que NuevoComprobante ya espera
→ NuevoComprobante sin cambios en sus reglas de negocio
```

Los documentos con `interpretacionPieV2.vigente` ya no materializan ni consumen `resolucionesPieFactura`: el adaptador V2 construye directamente el DTO que `NuevoComprobante` sabe hidratar. La compatibilidad V1 permanece sólo como diagnóstico dentro del resultado y no gobierna el recorrido. El código V1 se conserva temporalmente para documentos históricos y rollback de desarrollo. La proyección V2 es determinística y se limita a transportar decisiones ya confirmadas: no llama a IA, no reinfiere, no altera cálculos y preserva cada renglón físico, incluidos varios renglones asociados al mismo artículo SES. `NuevoComprobante` mantiene intactas sus validaciones, cálculos, guardado, stock y la elección discrecional de una única línea por artículo para `Actualizar precio costo`.

La validación E2E real se cerró con Trafigura Argentina S.A., Factura A `01111-00203266`, documento `22906463-c6b6-43b9-80bc-bf1dc2bd2ef5`: cuatro renglones físicos llegaron a `NuevoComprobante`, incluidos dos de GAS-OIL PUMA con precios diferentes; el operador seleccionó exclusivamente el de menor costo para actualizar el precio. La factura se registró por `$ 88.248.777,70`, con diferencia visual de `$ -0,001`; `Actualizar stock` permaneció desmarcado. La advertencia de unidad documental corresponde a metadata conservada que el formulario actual no representa y no bloqueó el alta.

### Checkpoint Baidist y continuidad de sesión — 21/10/2026

Al repetir Baidist Factura A `0013-00044198`, documento `494518be-e219-4cf8-b7bd-a7c4c2ae442c`, el recorrido llegó al Paso 6 con todas las decisiones visibles, pero `POST /pie-v2/preparar` respondió `PIE_V2_SOLICITUD_INVALIDA`. El payload real era válido. La causa era una divergencia interna: el snapshot confirmado interpretaba la columna `PRECIO` como `PRECIO_UNITARIO_FINAL`, mientras la evidencia OCR inmutable conservaba esa semántica en `null`; al recalcular la economía del `CONCEPTO` `SERVICIOS LOGISTICOS`, backend consultaba la evidencia original en lugar de la decisión confirmada, convertía una resolución válida en `AMBIGUA` y rechazaba su propia confirmación previa.

La corrección proyecta `interpretacionColumnasDetalleConfirmada` sobre una copia de `estructuraColumnasEconomicas` exclusivamente para los cálculos de confirmación. No muta ni reemplaza la evidencia OCR persistida, no agrega condiciones para Baidist y no modifica `NuevoComprobante`. La prueba de regresión demuestra simultáneamente que la resolución económica del concepto se conserva y que la semántica OCR original continúa en `null`.

Validación del checkpoint:

- payload exacto de Baidist ejecutado contra `compras_e2e` y el catálogo WinDev local: preparación correcta, proveedor `2687`, seis líneas y cinco efectos planificados;
- suites focalizadas de confirmación, evidencia OCR y decisiones confirmadas: `64/64` aprobadas;
- suite backend completa: `1552` aprobadas, `22` fallidas por restricciones del entorno aislado (acceso a localhost/PostgreSQL y hard links) y `2` omitidas; no hubo fallos de la regresión focalizada;
- pendiente al momento del checkpoint: con backend E2E en recarga automática, hacer F5, repetir el documento Baidist y comprobar visualmente `Paso 6 → Resumen → NuevoComprobante → registración`.

El control pendiente se cerró el 21/10/2026. Tras F5, el Wizard se reconstruyó desde el Paso 1 y llegó al Paso 6 sin reproducir `PIE_V2_SOLICITUD_INVALIDA`. La clasificación de `Imp. Int.` como información adicional evitó duplicar el tributo ya representado por línea; el Resumen conservó las semánticas confirmadas, los cinco costos `1040.87/1363.04/1244.91/761.66/697.23` y el concepto `SERVICIOS LOGISTICOS`. `NuevoComprobante` recibió seis líneas, neto documental `60775.380`, IVA `12762.830`, Impuesto Interno calculado `207129.600` y Total Final Documental `280667.880`. La Factura A `0013-00044198` se registró correctamente por `$ 280.667,88`, sin actualizar stock, aceptando una diferencia asistiva de `$ 0,070`; el documento salió de pendientes.

Para retomar el entorno E2E desde una sesión nueva se ejecuta `scripts\iniciar-e2e.bat`. Abre dos terminales externas identificadas, backend en `http://localhost:3001` y frontend en `http://localhost:4174`, con usuario esperado `operador_e2e`, empresa `SES TEST E2E` y PostgreSQL `compras_e2e`. Cada proceso se detiene con `Ctrl+C` en su propia terminal. El entorno general utiliza `scripts\iniciar-desarrollo.bat` y respeta `backend/.env` y `frontend/.env.local`.

OpenAI se consume exclusivamente desde backend. La API key se obtiene de `OPENAI_API_KEY`, el modelo de `OPENAI_DOCUMENT_MODEL` y el timeout de `OPENAI_DOCUMENT_TIMEOUT_MS`; no hay secretos hardcodeados, expuestos al frontend ni persistidos en la base empresarial. Cambiar cuenta, proyecto, key o modelo no exige alterar el contrato documental ni los datos. La implementación utiliza Responses API con Structured Outputs y schema versionado.

Motor OCR (16/11/2026): `LIVIANO_TERRA` es el predeterminado (sin `SES_OCR_MOTOR` definida; OCR_LIVIANO_2, `gpt-6.1-terra` low, una inferencia por documento, adaptado a `compras_documento_v2` sin semántica económica); `SES_OCR_MOTOR=ACTUAL` selecciona explícitamente GPT-5.6 Sol, motor alternativo disponible; `SES_OCR_LIVIANO_MAX_REINTENTOS` (0, 1 o 2) sólo afecta al motor liviano. Un motor por documento, sin respaldo automático. Tokens, duración y costo estimado en `ocrMetricas` y en el log `ocr_documento` (no persistidos). Detalle: [sección 40](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#40-ocr-liviano-terra-low-y-simplificación-de-laboratorio-2-16112026).

La bandeja permite subir PDF, JPG, JPEG o PNG; las imágenes se normalizan al PDF documental final antes de ejecutar o reintentar la extracción, revisar y continuar al ingreso. El OCR conserva literalmente tributos observados mediante `tributosGlobalesExtraidos`/`tributosExtraidos`, `codigoObservado`, `descripcionObservada` e `importe`; una sigla impresa como ITC no se reinterpreta durante la extracción. Review exige una única resolución confirmada de `TOTAL_COMPROBANTE` y permite clasificar evidencia conocida como `INFORMACION_ADICIONAL` no registrable. El Wizard V2 exige clasificar explícitamente toda fila del pie con importe distinto de cero; las filas sin resolver o informativas no se transportan como componentes fiscales. `NuevoComprobante` realiza el cierre fiscal final asistido.

Review interpreta el documento y formula decisiones de negocio; `NuevoComprobante` valida y registra. El retorno `Review → NuevoComprobante → Volver a revisión → Guardar → Continuar al ingreso` vuelve a cargar la revisión persistida y conserva resoluciones no dependientes de la corrección. La precarga protege IVA y tributos fiscales documentales contra efectos automáticos posteriores.

### Wizard V2 — Review OCR

Review OCR migró de una única pantalla a un Wizard de pasos, cada uno respondiendo una única pregunta funcional, precedido por la Verificación Documental.

- **Paso 1 — Encabezado:** implementado y probado manualmente.
- **Paso 2 — Interpretación de columnas del detalle:** implementado y probado manualmente. Incorpora `estructuraColumnasDetalle` y preserva todas las celdas en `valoresColumnasDetalleObservados`. Las inferencias claras se muestran como propuestas OCR no confirmadas y no bloqueantes; UxB, tributos y ambigüedades requieren decisión explícita. Para `TRIBUTO_LINEA`, completa destino y magnitud reutilizando las reglas V1.
- **Paso 3.1 — Correspondencia de artículos:** implementado dentro del Wizard, reutilizando matching y selección de artículos SES.
- **Paso 3.2 — Cantidad y Presentación (Pack):** para contratos nuevos separa `UNIDADES`, `PRESENTACION` y `OTRA`; UxB documental, maestro y operador conservan procedencia por línea. Los contratos históricos `UNIDADES`/`PACK` continúan por el camino legacy.
- **Paso 3.3/3.4 — Cantidades:** mantiene `Cantidad SES = Cantidad impresa × unidades por Presentación / PackVenta` y el tratamiento de cantidades no convencionales.
- **Paso 3.5 — Precio de costo:** para `ARTICULO` es obligatorio exista o no bonificación. Precio por unidad usa `UNITARIO_SES`; Precio por Presentación usa `UNITARIO_PRESENTACION`; `UNITARIO_DOCUMENTAL`, `TOTAL_LINEA` y expresiones históricas conservan significado. Los `CONCEPTO` se muestran en una sección separada: no usan la fórmula de artículos y requieren confirmación explícita cuando SES reconstruye su economía documental.
- **Paso 4 — Totales del comprobante:** implementado.
- **Paso 5 — Sábana / Resumen de la interpretación:** implementado.

Estado: **CERRADO E2E HASTA NUEVOCOMPROBANTE**. El recorrido `OCR → Verificación Documental → Wizard V2 → Sábana → NuevoComprobante` fue validado manualmente, sin registrar los comprobantes de estas pruebas, con Lincoln, Nanni, Trafigura/Puma, Maxiconsumo, Bastari y Baidist.

- **Lincoln Refrescos** `0004-00254179` (documento `00af8a84-31b5-439f-83b2-7e919693ab37`): en Verificación se corrigieron SUBTOTAL `133801.88 → 133881.88` y PER. 5329 `4015.46 → 4016.46`; `NuevoComprobante` mostró neto gravado `133881.88`, IVA `28115.20`, Impuesto Interno `9555.09`, percepción `4016.46`, Total y Total impreso `175568.63` y diferencia `0`. Los dos artículos con importe `$0` corresponden a bonificación del 100%.
- **Nanni** (documento `0f87891f-44d6-4dd3-b207-7eb9d5142463`): validó el tributo documental por línea, la prioridad de la regla confirmada sobre el maestro SES y la precarga de una única base IVA material, sin duplicar el neto gravado.
- **Trafigura** (documento `d3f7b984-ae4b-4160-9461-7ac742fad679`): validó `PRECIO/UNI` como Precio unitario, Precio de costo sin bonificación, ICL/IDC documentales por línea y globales, la composición vigente de Impuesto Interno de combustible, percepción IIBB, resúmenes como `INFORMACION_ADICIONAL`, Total Final Documental y una diferencia final de `0,01` aceptable por redondeo. La prueba se detuvo en `NuevoComprobante`.
- **Maxiconsumo** `3152-614915` (documento `2f9fb4f3-bce6-495a-8e3b-cdc73b8520e7`): validó UxB documental `10/24/10`, Cantidad SES `10/24/10`, Precio Unitario SES `2727.19/454.46/1487.52`, RG3337 como percepción de IVA, Total Final Documental `65787.10` y reconstrucción `65787.13`. La diferencia `-0.03` quedó como control asistivo y la navegación llegó a `NuevoComprobante`.
- **Bastari:** el recorrido manual llegó a `NuevoComprobante`, sin registrar.
- **Baidist** (cinco artículos y la línea `CONCEPTO` `SERVICIOS LOGISTICOS`): **aprobado hasta `NuevoComprobante`; el comprobante no se registró.** Validó la columna `PRECIO` confirmada como Precio unitario, el Precio de costo con **Construir fórmula** `PRECIO - IMP INT` (ambos operandos **Por unidad impresa**) con resultados `1040.87/1363.04/1244.91/761.66/697.23`, y la resolución económica V2 del `CONCEPTO` (cantidad `1`, costo facturado `2081.64`, IVA `21 %`, importe operativo `2081.64`). El pie mostró neto documental `60775.380` (calculado `60775.340`), IVA documental `12762.830` (calculado ≈ `12762.821`), Impuesto Interno documental `207129.670` (calculado `207129.600`), Total impreso y final `280667.88` y diferencia final `$0.000`.

La implementación es general: no contiene condiciones por proveedor, CUIT, UUID, etiqueta particular ni formato de estos documentos.

El refactor Cantidad/Presentación/Precio está implementado, cubierto por pruebas automatizadas y cerrado manualmente con Maxiconsumo hasta `NuevoComprobante`.

Reglas vigentes validadas en este cierre:

- La Verificación Documental es la verdad documental confirmada por el operador. **Revisar datos del documento** permite volver a ella desde cualquier paso del Wizard y desde la Sábana.
- La Verificación Documental valida la transcripción de lo impreso («mirar la factura y confirmar que SES leyó correctamente»); el Wizard interpreta qué significan esos valores para SES. No se mezclan las dos responsabilidades.
- Las correcciones de importes del pie y la confirmación de Verificación sincronizan o reconcilian las proyecciones normalizadas (`totalesExtraidos`, `ivaExtraido`, tributos) cuando la correspondencia es inequívoca. Una edición real que no puede proyectarse se rechaza explícitamente (`422`), sin persistencia parcial; una confirmación sin edición es best effort: alinea sólo lo inequívoco, conserva la ambigüedad asistiva del pie para el Wizard y no se rechaza.
- Precio de costo de artículos ofrece dos caminos permanentes: **Forma simple** y **Construir fórmula**, que funciona como una calculadora sobre columnas numéricas/económicas reales del comprobante con `+ - * / ( )` y constantes. `EXPRESION` versión 1 admite el token `PARENTESIS` con precedencia matemática, `Decimal`, rechazo de expresiones mal formadas y de división por cero; no usa `eval`. **Calcular precio de costo** es sólo una previsualización: la regla queda confirmada únicamente con **Confirmar fórmula**, y editar la fórmula o cambiar de modo invalida la previsualización y la confirmación. `UNITARIO_DOCUMENTAL` se muestra como **Por unidad impresa** sin cambiar su identificador interno.
- Si el documento informa IVA total sin alícuota, la alícuota se completa desde los artículos SES sólo cuando existe una única alícuota gravada inequívoca; el importe documental de IVA no se sustituye.
- Cantidad impresa y Precio impreso se interpretan de forma independiente. UxB documental resuelve sólo la factura actual y no actualiza automáticamente PackCompra maestro; si falta, el maestro es propuesta revisable y el operador puede reemplazarla para esa factura.
- Precio de costo reutiliza la columna propuesta/decidida en el Paso 2. `PRECIO_UNITARIO_LISTA` tiene prioridad funcional sobre `PRECIO_UNITARIO_FINAL`; varias candidatas equivalentes no se eligen automáticamente y la magnitud nunca se preconfirma como `UNITARIO_DOCUMENTAL`.
- Un `CONCEPTO` V2 sin precio/neto legacy se evalúa exclusivamente con su cantidad operativa y evidencia documental confirmada: precio, IVA y total de línea deben cerrar dentro de `0,01`, y el IVA debe identificar una única alícuota del catálogo empresarial. Un tributo material no soportado deja el concepto pendiente; importe cero no bloquea. La propuesta no se autoconfirma y el backend la recalcula antes de persistirla.
- Cuando no existe columna de descuento, SES puede proponer operativamente una fórmula sin bonificación. Esa derivación no se muestra como decisión explícita del operador, no afirma que el proveedor nunca aplique descuentos y no se aprende como regla general.
- Las reglas documentales de tributos por línea se evalúan de forma independiente del precio y prevalecen sobre el valor del maestro SES. El maestro continúa como fallback cuando no existe una regla documental para ese destino.
- Una aparición con identidad estructural explícita pertenece al concepto canónico correspondiente y no crea una segunda obligación económica. La evidencia observada permanece en el documento; no se deduplica por igualdad de etiqueta o importe, y tributos, percepciones o resúmenes sin identidad inequívoca continúan separados.
- En Totales, todo hecho económico material independiente debe quedar clasificado; los importes cero no bloquean. `INFORMACION_ADICIONAL` representa evidencia conocida que no se registra ni bloquea.
- El gating del Wizard, la Sábana y backend exige Precio de costo vigente y propuestas económicas completas por artículo, resolución explícita de cada `CONCEPTO` V2 que no tenga contrato legacy suficiente, conceptos materiales del pie resueltos y Total Final Documental canónico. Las propuestas completas e inequívocas de artículo se materializan conservando su procedencia automática; las de concepto exigen confirmación explícita identificada por `numeroLinea`; las ambiguas continúan bloqueando. La Sábana no puede confirmarse con Precio de costo `Sin definir` ni con un concepto pendiente.
- En cada paso, **Siguiente** permite intentar el avance y explica el primer pendiente de los gates existentes; no convierte propuestas OCR opcionales en obligaciones.
- La conciliación económica es control y advertencia: `DIFERENCIA_DOCUMENTAL` no bloquea por sí sola la salida hacia `NuevoComprobante`; el control definitivo de diferencia queda en ingreso/registración. Un clic en la Sábana produce una sola confirmación lógica, sin reintentos automáticos.
- **Cambiar** el tipo de documento reabre la selección actual como pendiente y permite reconfirmarla.
- No hay borrador persistente del Wizard: al abandonar se acepta recomenzar. F5, cerrar la pestaña o el navegador advierten cuando hay cambios sin confirmar.

Limitaciones y pendientes conocidos: precisión visual del IVA de un `CONCEPTO` (se muestra con seis decimales internos, por ejemplo `437.144`, frente a `437.14` impreso; no afecta importes ni diferencia); persistencia de borrador del Wizard; protección de la navegación interna (menú lateral, botón Atrás); cambio manual real del tipo documental; casos ambiguos de sincronización y matching del pie; aprendizaje reutilizable por familia/formato; mini guía contextual; revisar **Otra interpretación**; separar conceptualmente en nombres/contratos futuros `puedePrecargarNuevoComprobante` de `listoParaRegistrarComprobante`; y verificación real de la escritura de PackCompra exclusivamente en el camino histórico de registración. El contrato WebDev y el nuevo camino de persistencia anticipada sí fueron verificados con datos reales; esa validación no sustituye la prueba separada del circuito histórico.

El detalle funcional completo está en [Especificación funcional de Compras](../01-Backend/04-Compras-Especificacion-Funcional.md).

### Matching vigente

Un CUIT OCR con formato de once dígitos pero dígito verificador argentino inválido se conserva sin alteraciones como evidencia extraída y visible en Review, pero se excluye del matching automático de proveedor.

1. Cuando el comprobante informa código del artículo del proveedor, el mapeo aprendido `proveedorId + codigoProveedor` es la primera evidencia de resolución; la relación maestra proveedor-artículo continúa en WinDev/HFSQL.
2. Si no existe `codigoProveedor`, se utiliza `proveedorId + descripcionNormalizada` contra mapeos aprendidos.
3. Si tampoco existe un mapeo, se realiza una búsqueda aproximada sobre la caché de artículos para ofrecer candidatos al operador.
4. El código de barras no es criterio inicial para OCR de compras porque normalmente no aparece en facturas de proveedor.
5. IA/OCR tiene como responsabilidad principal la extracción estructurada.
6. La decisión de equivalencia pertenece a SES y no se delega a la IA como fuente de verdad.
7. Las equivalencias confirmadas por el operador alimentan mapeos para importaciones futuras.

WinDev/HFSQL es la única fuente de verdad actual de los dominios maestros todavía no migrados, incluidos artículos, relaciones proveedor-artículo, `PackCompra`, fiscalidad, costos/precios y presentaciones. `compras_articulos_cache` es un índice reconstruible de identificación, búsqueda y matching, no el maestro ni un destino de altas; identificado el artículo, los datos vigentes se consultan en WinDev. La regla rectora y la transición futura de autoridad están documentadas en `docs/01-Backend/05-Integracion-Node-WinDev.md`. Para catálogos grandes queda pendiente evaluar `pg_trgm`, índices o una estrategia equivalente.

**Backend de matching para la nueva Preparación (implementado y validado):** se conservan `compras_articulos_cache`, `compras_articulos_mapeo_codigo_proveedor` y `compras_articulos_mapeo_descripcion_proveedor` como aceleradores. El backend contrasta el resultado PostgreSQL con la relación HFSQL: coincidencia o relación única HFSQL permiten resolución automática; un aprendizaje sin respaldo HFSQL queda como candidato; HFSQL prevalece ante contradicción y una respuesta múltiple requiere operador. Código ausente incluye `null`, vacío, espacios y `"0"`. La confirmación anticipada escribe, en orden, HFSQL, aprendizaje PostgreSQL y matching por factura, conservando éxitos ante fallos parciales y permitiendo reintentos idempotentes. No cambia el matching histórico ni amplía la sincronización general del catálogo. La interfaz de Preparación que consume este backend y el gate previo a Terra se implementaron y probaron el 27/11/2026.

### Precisión económica

La autoridad económica interna trabaja a seis decimales mediante `decimal.js` y `ROUND_HALF_UP`; `Number` binario no se utiliza como autoridad monetaria. La presentación visual puede redondear sin cambiar la precisión persistida.

```text
neto_calculado = cantidad × precio_costo
importe_linea = neto_calculado + ajuste_precision_neto
importe_iva = importe_linea × alicuota / 100
```

`neto_calculado` no se persiste. `ajuste_precision_neto` expresa exclusivamente la diferencia de precisión de una línea del proveedor; puede ser cero, positivo o negativo y no es descuento, bonificación, impuesto ni redondeo global. Editar cantidad o precio lo reinicia. El OCR puede conservar `netoLinea`; el adaptador calcula con decimal exacto `netoLinea - cantidad × precioUnitarioFinal` y entrega el ajuste al contrato genérico. `NuevoComprobante` no conoce `netoLinea` ni conceptos OCR.

Para `CONCEPTO` V2, el adaptador consume primero `resolucionEconomica.precioCosto.valorUnitarioSesConfirmado`, el ajuste y el IVA confirmados; una resolución presente pero incompleta falla sin fallback. Si no existe resolución, conserva exactamente la compatibilidad legacy: `precioUnitarioFinal`, o precio representativo derivado a seis decimales desde cantidad positiva y `netoLinea`, dejando el residual en `ajuste_precision_neto`. No se fuerza cantidad `1`, y el concepto continúa como artículo especial `-99`, sin stock, actualización de costo ni operación de artículo real.

Las discrepancias globales mínimas no se redistribuyen artificialmente entre líneas. La conciliación OCR/Review verifica independientemente neto, IVA, tributos, total y totales impresos. Para precio sin descuento y precio con descuento porcentual en magnitudes `UNITARIO_SES`, `UNITARIO_DOCUMENTAL` inequívoca o `TOTAL_LINEA`, deriva tolerancia desde la escala impresa y las cantidades; IVA propaga la incertidumbre de base y agrega sólo `0,005`. Los patrones desconocidos conservan `0,01 × líneas`, y totales impresos mantienen `0,01`. No existe un propagador genérico de expresiones.

### Cierre transaccional y concurrencia

`POST /api/comprobantes/registrar` acepta `documento_id` opcional. El alta manual no lo requiere; en el alta documental, cabecera, detalle, IVA, tributos, movimiento de cuenta corriente y cierre documental participan en la misma transacción PostgreSQL. El `updateMany` condicionado exige documento `PENDIENTE`, sin comprobante ni remito, y lo lleva a `PROCESADO` con `comprobante_id`, `procesado_at` y `procesado_por_usuario_id`. Si `count !== 1`, responde 409 con `DOCUMENTO_CIERRE_CONFLICTO` y revierte.

El 409 fiscal por `P2002` no utiliza ese código: el frontend abandona el ingreso sólo ante conflicto documental y permanece en el formulario ante duplicado fiscal. HTTP 201 y 202 representan registro local exitoso; 202 significa integración WinDev incierta/PENDIENTE, no fallo, y el documento también queda `PROCESADO`.

La reconciliación conserva documento y comprobante cuando WinDev confirma `APLICADA`. Ante `ERROR` o `NO_ENCONTRADA`, libera primero el documento, lo devuelve a `PENDIENTE`, limpia vínculo y auditoría y luego elimina dependencias/comprobante. Esta secuencia respeta la FK `RESTRICT` y la coherencia funcional.

UNIQUE, FK, CHECK, validaciones y cierre condicionado impiden persistir dos cierres concurrentes. *Antecedente:* al cerrar esa etapa no existía una reserva previa por operador. *Vigente:* la reserva exclusiva por documento se implementó el 26/11/2026; hoy la usa el circuito operativo; *histórico (27/11/2026):* la exigencia global estaba desactivada y la migración sólo estaba aplicada en `compras_e2e` (desde el 01/12/2026: exigencia activada en el entorno local de desarrollo y ambas bases al día, ver «Consolidación del circuito operativo»); en los circuitos históricos, que no la adquieren, dos personas todavía pueden abrir y revisar el mismo documento antes de que una confirme.

### Validación end-to-end

Se cerró el E2E de **Trafigura Argentina S.A.**, Factura A `01111-00197635`, comprobante final ID `6`: ICL/ITC `12767672.69`, IDC `1280783.38`, Impuesto Interno `14048456.07`, IIBB `2546052.91`, Total SES reconstruido `90205407.16` y Total Final Documental `90205407.17`. Cabecera, saldo y cuenta corriente conservaron `90205407.17`; el centavo no se corrigió deformando líneas. `PRECIO/UNI` se interpretó como `UNITARIO_SES`, ITC e IDC como `TOTAL_LINEA`; las filas repetidas se acumularon sin volver a sumar ICL/IDC además del agregado de Impuesto Interno. Se procesaron tres artículos físicos y una línea concepto quedó correctamente fuera de stock y costo.

Las bandas del control se validaron además con WINEROD: comprobante ID `7`, `176143.490000` contra `176143.520000`, diferencia automática `0.030000` sin aceptación; ID `8`, `176143.490000` contra `176243.490000`, diferencia `100.000000` aceptada por el usuario autenticado y cuenta corriente documental; y `0001-00000786`, `176143.490` contra `180000.000`, diferencia `3856.510`, bloqueada sin override, POST ni registro. En la primera prueba, `Actualizar stock = false` y `Act. Precio = true`: la operación WinDev quedó `APLICADA` por costo mientras `fecha_actualizacion_stock = NULL`; `operacion_id` o `APLICADA` no implican por sí solos actualización de stock.

También se completó el primer E2E OCR v2 de **WINEROD SRL**, Factura A `0014-00094172`, documento `4579e987-bce4-4cd4-98ae-80695e8168ca`. PostgreSQL conservó neto fiscal `213573.10`, IVA `44850.35`, Impuesto Interno fiscal `12227.30`, percepción IVA `6407.19` y Total/saldo/cuenta corriente `277057.90`. Las líneas operativas reconstruyeron Impuesto Interno `12225.60`; la diferencia no se repartió artificialmente. La suite reproduce la separación y la conciliación derivada de WINEROD.

### Interpretación económica contextual con IA

Estado: **IMPLEMENTADA Y PROBADA E2E (09/10/2026) para un alcance acotado: asociar renglones negativos de descuentos comerciales con artículos en Review V2.** No es una interpretación económica integral ni reemplaza las decisiones de cantidad, artículo, presentación o política empresarial, que siguen siendo del operador y de las reglas existentes.

Circuito vigente: el OCR extrae evidencia, el operador confirma su fidelidad en Verificación Documental y, con una acción explícita en el paso de Precio de costo, SES consulta a una IA contextual que **sólo propone** qué renglones negativos pertenecen a cada artículo. SES verifica de forma determinística cobertura, roles, huellas, importes, alícuotas, regla y costos; el operador aplica o descarta. Únicamente una respuesta RESUELTA, sin requerimiento global de operador y completamente verificable puede aplicarse. No hay lógica específica por proveedor, y una propuesta matemáticamente consistente sigue sin equivaler a una decisión confirmada.

Modelo económico: la asociación confirmada se persiste como `interpretacionDescuentosConfirmada` (grupos con artículo, renglones absorbidos, huella y origen). Una vista derivada, sólo en memoria, agrega la columna «Descuento comercial asociado» y el neto descontado; **no se persisten columna, celdas ni netos derivados**. La regla canónica de `PRECIO_COSTO` es `NETO_LINEA [TOTAL_LINEA] − Descuento comercial asociado [TOTAL_LINEA]`. Los descuentos absorbidos permanecen como renglones documentales, pero no son obligaciones económicas independientes ni ítems del comprobante. El Precio de costo proviene exclusivamente del evaluador SES; el adaptador a `NuevoComprobante` usa `valorUnitarioSesConfirmado`; la confirmación recalcula con autoridad en backend y la reapertura reconstruye la vista.

Operación: habilitación por empresa (lista de UUID, falla cerrada), guarda de concurrencia en memoria **por proceso (no distribuida)**, errores públicos cerrados `IA_*` y log con lista blanca. Detalle en [Operación, despliegue y pruebas](../01-Backend/06-Operacion-Despliegue-Pruebas.md) y [API REST](../01-Backend/03-API-REST.md).

Evidencia E2E (09/10/2026, empresa SES TEST E2E, GlobalTerra `0026-00114437`): una única inferencia real de 45,621 s (4.343 tokens de entrada, 3.040 de salida y 896 de razonamiento); 8 asociaciones verificadas y aplicadas; confirmación y reapertura correctas; documento `PENDIENTE` y listo para registrar. No se registró el comprobante y no se hizo prueba concurrente real. No se persistieron respuesta de IA, advertencias, columna sintética ni netos derivados.

Límites pendientes: la guarda no es distribuida entre múltiples procesos; no hay cancelación del trabajo backend si el cliente se desconecta; las advertencias de la IA viven sólo en la sesión de revisión y no se persisten, por diseño; la concurrencia real está cubierta por tests y no por E2E; el E2E llegó hasta confirmación y reapertura, no al registro del comprobante; y siguen abiertos tres fallos de PostgreSQL multiempresa preexistentes y ajenos (`comprobantesMultiempresa`, `proveedoresMultiempresa`, `remitosMultiempresa`).

Los scripts y resultados experimentales de la investigación permanecen locales y no se versionan porque contienen evidencia comercial. Antecedentes, problemas descubiertos y cómo se resolvieron: [Investigación de IA contextual en Review V2](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md).

### IA contextual por etapas de Review V2

Estado: **IMPLEMENTADA Y PROBADA MANUALMENTE CON IA REAL Y FACTURAS TRAFIGURA (20/10/2026).** Las pruebas automatizadas verifican contratos, contexto enviado, cálculo y verificación de SES, contradicciones, invalidación, persistencia del perfil y ausencia de llamadas automáticas cuando existe un perfil compatible. Las pruebas manuales confirmaron el recorrido por etapas y la reutilización posterior del aprendizaje. Reemplaza en el recorrido activo a la acción integral y a la acción independiente «Analizar descuentos con IA» (ver abajo); el código de ambas se conserva.

Recorrido: Encabezado → Correspondencia de artículos → Interpretación de columnas → Cantidad y presentación → Interpretación económica del detalle. El pie y el resumen siguen operativos sin IA en esta fase.

- **Correspondencia de artículos (sin IA)**, inmediatamente después del encabezado: muestra todos los renglones; distingue un artículo SES existente sin asociación con el proveedor de un artículo inexistente (que debe darse de alta en WinDev); «Actualizar búsqueda» sincroniza el catálogo y vuelve a pedir sugerencias sin perder la sesión. El OCR no decide definitivamente la naturaleza del renglón: el operador la corrige **en ambos sentidos** («No es un artículo» / «Es un artículo»), y volver al tipo del documento restaura exactamente el renglón. La decisión viaja en `clasificacionRenglonesConfirmada` con la huella de la evidencia **emitida por el backend** (`huellasEvidencia` en `GET revision` y en la confirmación de la Verificación Documental) y revalidada al confirmar; el navegador no calcula hashes. Un renglón pasado a artículo debe asociarse antes de avanzar.
- **Columnas, Cantidad y Economía con IA (comportamiento vigente)**: cada etapa tiene un botón explícito y actualmente nunca se llama a la IA al entrar al paso. Recibe la evidencia documental verificada completa (incluido el pie), los datos maestros (combustible, PackVenta, PackCompra) y las decisiones del operador de las etapas anteriores, separados entre sí y sin IDs locales; **no recibe aprendizajes históricos**. SES verifica con los proyectores y evaluadores existentes (columnas, evaluador de cantidad, reglas, descuentos, evaluador económico y conciliación); Review muestra la propuesta, las explicaciones y ambigüedades de la IA, lo pendiente y las contradicciones con lo ya confirmado. Aplicar carga la propuesta en el paso sin reemplazar decisiones del operador; nada se persiste hasta la confirmación final.
- **Decisión de producto pendiente (20/10/2026):** cuando la IA esté habilitada, la etapa tenga residuo interpretable y no exista un perfil compatible aprendido, la primera interpretación deberá consultar automáticamente a la IA una sola vez. Si existe aprendizaje compatible, no debe haber llamada automática; el botón quedará para reinterpretar, completar residuo o forzar una consulta. Esta evolución no cambia que SES verifique determinísticamente la propuesta ni que el operador deba aplicarla y confirmar la revisión. Todavía no está implementada.
- **Economía del detalle integral, con una sola acción**: costo unitario SES (precio por unidad SES con descuentos y bonificaciones aplicados, sin ningún impuesto), descuentos y bonificaciones (incluidos renglones separados y su artículo asociado), IVA, impuestos internos, otros tributos y conceptos independientes. Para un concepto, la IA puede proponer la alícuota de IVA cuando la evidencia lo permite: SES la verifica contra el catálogo y la evidencia impresa (IVA impreso, neto, total) y sólo propone las verificadas; aplicarla es la decisión del operador, que se persiste en la resolución económica del concepto con origen `OPERADOR` y se transporta en `ivaConceptos` al reevaluar la economía. Sin distribución automática de cargos.
- Si cambia una decisión anterior (matching, columnas, cantidad), la propuesta posterior deja de ser vigente y no puede aplicarse.
- Habilitación por empresa: la de la IA contextual (`SES_IA_CONTEXTUAL_EMPRESAS_HABILITADAS`). Modelo `gpt-6-astra`; **razonamiento alto en las tres etapas** para la primera validación real (bajarlo es una optimización posterior, con evidencia).
- **Llamada transmitida (`stream: true`, 15/10/2026)**, sólo en estas tres etapas: el primer intento real (columnas, 14/10) se perdió porque el remoto cerró la conexión a los ~60 s de espera silenciosa de una solicitud no transmitida (`APIConnectionError`; el SDK, undici, el proxy, la inspección TLS y el corte local por inactividad se descartaron con pruebas sin costo). El backend consume el stream completo y valida sólo la respuesta final con los mismos validadores; nada parcial llega al operador. Maneja `response.completed`, `response.failed`, `response.incomplete`, eventos `error` y un stream que termina sin evento terminal; plazo total de 600 s sobre cabeceras y stream (transporte 660 s); `store: false`, esquema estricto y una sola llamada, sin reintentos (una conexión perdida pudo haber generado consumo). El log conserva el diagnóstico seguro temporal (`errorName`, `errorCode`, `causaCode`, `causaRaizCode`). Validado sólo con streams simulados y un servidor SSE local.

**Aprendizaje vigente:** correspondencia usa los mapeos código/descripción del proveedor; el perfil local de interpretación se resuelve por proveedor, categoría, versión y compatibilidad de estructura, y puede aplicar columnas, cantidad y reglas económicas sobre los valores de la nueva factura. El pie V2 aprende reglas portables por identidad semántica, etiqueta normalizada y signo, nunca importes ni IDs empresariales; SES vuelve a proyectarlas y verificarlas contra cada documento. Las decisiones persistidas y las explícitas del operador prevalecen sobre el perfil. Con perfil compatible completo, la preparación informa `ia.estado: NO_REQUERIDA` o `NO_SOLICITADA`; sólo la acción «Interpretar con IA» puede consultar nuevamente. La limpieza acotada a un proveedor, con vista previa por defecto, respaldo JSON, transacción y verificación posterior, es `backend/scripts/limpiarAprendizajesPruebaEtapas.mjs`.

Límites comprobados: el perfil se aplica sólo cuando la estructura es compatible y cualquier residuo conserva revisión explícita. La salida vigente del pie todavía exige materializar compatibilidad V1; esa dependencia se retirará mediante el DTO directo de hidratación de `NuevoComprobante`. La economía de un concepto con contrato documental suficiente y sin alícuota decidida sigue usando el evaluador existente.

**Experimento de autocorrección iterativa — Baidist (21/10/2026):** ejecutado en forma aislada y sin cambios productivos. La primera inferencia descubrió `PRECIO[UNITARIO_DOCUMENTAL] - IMP INT[UNITARIO_DOCUMENTAL]`; SES la verificó y concilió. La segunda mantuvo la fórmula y redujo las ambigüedades declaradas de cuatro a tres. Se consumieron 16.923 tokens con `gpt-6-astra`; no hubo escrituras en base, persistencia ni aprendizaje. No se demostró autocorrección porque la primera hipótesis ya era correcta. Quedaron para investigación futura la discrepancia observada entre las columnas 4 y 5 de cantidad, evitar un segundo intento cuando sólo persisten ambigüedades narrativas y conservar la conciliación detallada como retroalimentación. Diseño, resultado y límites: [Investigación de IA contextual en Review V2](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#12-diagnóstico-de-autocorrección-iterativa-sobre-baidist-21102026).

**Review V3 — Paso 1: clasificador de la verificación económica (22/10/2026):** implementado y probado, sin integración productiva. `clasificarVerificacionEconomia` clasifica el resultado SES de la etapa `ECONOMIA` como `ACEPTADA_DETERMINISTICAMENTE`, `RECHAZADA_CORREGIBLE`, `REQUIERE_DATOS_O_OPERADOR` o `NO_EVALUABLE` con una lista cerrada de códigos reales, la conciliación global y los motivos del evaluador; ignora el estado, el pedido de operador y las ambigüedades declaradas por la IA. Review V2 no cambia y no hay reintentos ni nuevas llamadas a OpenAI. Contrato, tabla de códigos y riesgos: [Investigación de IA contextual en Review V2](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#13-review-v3--paso-1-clasificador-determinístico-de-la-verificación-económica-22102026).

**Review V3 — Paso 2: retroalimentación SES → IA para ECONOMIA (22/10/2026):** implementada y probada; la usa el ciclo del Paso 3. `construirRetroalimentacionEconomiaV3` genera el contrato `REVIEW_V3_FEEDBACK_1` sólo cuando el clasificador del Paso 1 devuelve `RECHAZADA_CORREGIBLE`: hipótesis anterior de la IA, diagnósticos SES clasificados, evaluación por renglón, conciliación global y restricciones sobre las decisiones del operador, todo por lista blanca y sin valores confirmados, perfiles ni explicaciones del modelo. Limitaciones: SES no expone la tolerancia de ajuste por renglón ni las diferencias de conciliación salvo la de totales impresos. Contrato y límites: [Investigación de IA contextual en Review V2](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#14-review-v3--paso-2-retroalimentación-estructurada-ses--ia-para-economia-22102026).

**Review V3 — Paso 3: ciclo acotado de autocorrección de ECONOMIA (22/10/2026):** implementado e integrado en `interpretar-etapa` para `ECONOMIA` detrás del interruptor temporal `SES_REVIEW_V3_ECONOMIA_HABILITADO` (apagado por omisión: sin él, `ECONOMIA` es exactamente V2), con el contrato HTTP de V2 y sin cambios en el frontend ni en las demás etapas. Hasta dos inferencias: la segunda sólo con veredicto `RECHAZADA_CORREGIBLE`, retroalimentación `REVIEW_V3_FEEDBACK_1` y presupuesto disponible (900 s por omisión); SES verifica ambas y se elige determinísticamente (segunda sólo si es aceptada o reduce estrictamente los diagnósticos). Una sola guarda por documento durante el ciclo; cualquier falla del segundo intento conserva el primer resultado. Nada se confirma ni persiste. Probado con respuestas simuladas; **falta la validación con la API real**. Diseño, límites y pendientes: [Investigación de IA contextual en Review V2](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#15-review-v3--paso-3-ciclo-acotado-de-autocorrección-de-economia-22102026).

**Laboratorio 2 — circuito elegido, estado experimental (12/11/2026):** el recorrido elegido para continuar la investigación es PDF/JPG → Luna mínimo (OCR) → matching SES/PackCompra → Terra Low (interpretación económica) → revisión económica. Las pruebas A/B de Lincoln, Baidist y Trafigura resultaron satisfactorias para continuar investigando, con observaciones. Existe una pantalla experimental de Laboratorio 2, pero **el recorrido completo con Luna mínimo todavía no está integrado al flujo operativo** y la pantalla actual utiliza evidencia OCR V2. Las tres comparaciones terminaron `DIFIERE`: sirven para continuar investigando, pero no demostraron equivalencia económica independiente ni aptitud productiva. Review V2/V3 sigue existiendo como flujo operativo, y la reutilización de fórmulas del Laboratorio 1 no forma parte del nuevo camino elegido. Detalle: [Laboratorio 2](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#36-laboratorio-2--circuito-luna-mínimo--matchingpackcompra--terra-low-12112026).

**Laboratorio 2 — E2E experimental con Giuseppe de la Toscana S.A. A 0026-00073210 (15/11/2026):** el recorrido captura móvil → OCR V2 → matching SES → PackCompra confirmado por el operador → Terra Low (COMPACTA_1) → Review de Laboratorio 2 → precarga de NuevoComprobante fue completado y verificado con una auditoría independiente sobre una única factura real. **No se registró ningún comprobante**: no hubo escrituras productivas en PostgreSQL ni HFSQL. Se integró el fuzzy existente de Review V2 como sugerencia explícita (nunca se elige solo), se resuelve el proveedor por CUIT único, el buscador de artículos traduce el proveedor local a HFSQL en sus cuatro modalidades (proveedor 0 = catálogo general) y la búsqueda por descripción exige elección explícita; el puente a Review distingue artículos, conceptos comerciales y conceptos fiscales del pie (la Percepción IVA de $3.101,24 no es un ítem y conserva su importe exacto; el total documental es $128.184,41 y la diferencia de $0,01 queda visible, sin corregirse). Se apoya en la evidencia OCR V2 persistida; la evolución futura de Luna y la integración de «Luna mínimo» no forman parte de este resultado. Limitaciones: un solo documento, economía sin verificación matemática independiente, PackCompra en HFSQL sin verificar y sin decidir si la diferencia de $0,01 debe exigir confirmación expresa. Detalle: [Laboratorio 2 — E2E Giuseppe](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#37-laboratorio-2--e2e-experimental-con-giuseppe-de-la-toscana-sa-a-0026-00073210-15112026).

**Laboratorio 2 — modo documental, PROMPT_5 y PROMPT_6; E2E Mayorista López (15–16/11/2026):** el operador confirma antes de consultar cómo expresa la factura sus cantidades (UNIDADES, PACKS o MIXTO, sin valor predeterminado); el servidor lo resuelve a UNIDAD/PACK por renglón y lo envía a Terra Low como `modoFacturacion` y `unidadesPorPackConfirmadas`, distinto del Pack Compra SES (`packCompraConfirmadoRevision`). La decisión se guarda en `modo-documental-laboratorio-2.json`, atada al hash del PDF (con otro PDF vuelve a quedar pendiente), y sin ella la entrada no se prepara ni se consulta. `LABORATORIO_2_PROMPT_5` (huella `0419…955f`) fija ese contrato y `LABORATORIO_2_PROMPT_6` (huella `eaac…c480`, activo) define `impuestoInterno` (importe; `0` sin indicios; `null` con indicios sin importe o con contradicción). **E2E con Mayorista López (Factura A 0006-00002169, 18 renglones, UNIDADES, PROMPT_5):** según el resultado informado por el responsable, 18 artículos interpretados, cantidades y costos correctos, conciliación fiscal con diferencia cero y llegada a NuevoComprobante sin registrar; una sola factura y sin auditoría independiente documentada. **`LABORATORIO_2_PROMPT_6` fue validado con una consulta real a Terra Low (Rojo Jorge A. Distribuciones, Factura A 0002-00086372, 16/11/2026): devolvió `0`, y no `null`, en los 18 renglones, porque el documento no presenta impuestos internos.** Es evidencia de una sola factura sin ese tributo: los demás escenarios del prompt (impuesto identificado y cuantificado, indicios sin importe, contradicciones) todavía no tienen una consulta real propia. Sigue experimental: no se registró ningún comprobante ni hubo escrituras en HFSQL. Validación local (16/11/2026): frontend 1128/1128; build correcto; backend 2165 pruebas, 2110 aprobadas y 32 fallos ajenos a este cambio (27 de PackCompra, 3 de infraestructura PostgreSQL, el blindaje de nombres de proveedor y `laboratorio2EconomicaV2.test.mjs`, de otra línea experimental, que todavía asume `LABORATORIO_2_PROMPT_3` como prompt activo).

**Laboratorio 2 — E2E con Rojo Jorge A. Distribuciones y validación de PROMPT_6 (16/11/2026):** Rojo Jorge A. Distribuciones, Factura A 0002-00086372, 18 renglones, modo UNIDADES, `gpt-6.1-terra` con razonamiento `low` y PROMPT_6: la primera ejecución cubrió 18/18 renglones en 32,5 s (costo estimado USD 0,0262) con Impuestos Internos `0` en los 18 y dos diferencias señaladas entre descripciones documentales y artículos SES; el operador aceptó la del renglón 7 (Speed Energy, 473 cc frente a 500 cc) y corrigió el matching incorrecto del renglón 12 (artículo SES 12928, Baggio Durazno 1,5 L, por el 7818, Baggio Durazno 1 L, con PackCompra operativo Unidades (1)); la segunda ejecución (18/18, 31,4 s, 13.622 tokens de entrada, 2.417 de salida y 196 de razonamiento, costo estimado USD 0,0257) incorporó el 7818, mantuvo `0` en Impuestos Internos y no repitió la advertencia del Baggio Durazno. En NuevoComprobante: neto gravado $255.057,15, IVA 21 % $53.562,00, Impuestos Internos $0,00, total calculado $308.619,15 contra total documental $308.619,15 (diferencia $0,00); **el comprobante no se registró**. PROMPT_6 quedó validado con una consulta real en ausencia documental de impuestos internos (devolvió `0` en los 18 renglones); la IA detectó una discrepancia real de matching que el operador corrigió, y se decidió repetir la consulta (unos USD 0,026) en lugar de desarrollar reutilización de ejecuciones. La conciliación fiscal exacta no constituye por sí sola una auditoría independiente de cada costo o artículo: es la evidencia de una sola factura y no se verificó cada renglón por separado. Sigue siendo experimental: no se registró ningún comprobante ni hubo escrituras en HFSQL. Próximo trabajo de investigación: optimización del OCR. Evaluar sustituir GPT-5.6 Sol por un modelo más económico; auditar el prompt OCR actual y los campos que SES realmente consume; reducir tokens y eliminar interpretaciones económicas redundantes con Terra Low; revisar la necesidad de las consultas actuales de OCR e identificación de CUIT; conservar la evidencia documental necesaria para matching, Review y Laboratorio 2; y comparar precisión, costos y resultados antes de cambiar el OCR operativo. Referencia observada el 16/11/2026: una solicitud a GPT-5.6 Sol de 17.707 tokens totales con un gasto aproximado de USD 0,25; ese gasto no se atribuye al OCR de Rojo sin corroborarlo con el registro de ejecución. No está implementado ni decidido.

**Laboratorio 2 — OCR liviano Terra Low y presentaciones derivadas (16/11/2026):** la selección Unidades / Packs / Mixto fue reemplazada por la derivación automática desde el Pack Compra operativo confirmado (todo renglón viaja como `PACK` con su pack real, también con 1; la sección C sigue mostrando Unidades (1)). E2E con Rojo Jorge A. Distribuciones A 0002-00087250 (OCR_LIVIANO_2 → matching → PackCompra → Laboratorio 2 con Terra Low → Review → NuevoComprobante), según el responsable del proyecto: 9/9 artículos, neto $129.057,91, IVA documental $27.102,16 clasificado por el operador en Review, total $156.160,07, diferencia $0,00, Laboratorio 2 aprox. USD 0,019 por ejecución; **el comprobante no se registró**. Es una sola factura, sin auditoría independiente por renglón. Posteriormente el OCR liviano pasó a ser el motor predeterminado; GPT-5.6 Sol se elige con `SES_OCR_MOTOR=ACTUAL`. Ver [sección 40](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#40-ocr-liviano-terra-low-y-simplificación-de-laboratorio-2-16112026).

**Laboratorio 2 — COMPACTA_2 y cierre E2E con López, Lincoln y Rojo (17–18/11/2026):** Laboratorio 2 interpreta con `LABORATORIO_2_PROMPT_7_VOCABULARIO` y el contrato `LABORATORIO_2_RESPUESTA_COMPACTA_2` (renglones de COMPACTA_1 más pie fiscal estructurado); `analizarPieFiscal` verifica el pie sin corregir a la IA; Review acepta COMPACTA_2, la confirmación del operador queda atada a la ejecución revisada y el pie del DTO de NuevoComprobante sale de `pieFiscal`. Según el responsable del proyecto: **Mayorista López** (18 renglones, $401.635,74), **Lincoln A 0004-00245643** (6 renglones, internos $10.987,67, percepción IVA RG 5329 $4.311,74 clasificada por el operador, $189.206,09) y **Rojo A 0002-00087250** (9 renglones, IVA $27.102,16 identificado por Terra pese a un sello, $156.160,07) llegaron a NuevoComprobante con diferencia cero; **ninguna se registró**. Sigue experimental. Limitaciones: una factura por proveedor sin auditoría por renglón, importes fiscales ambiguos que requieren clasificación del operador, y la restauración de la sección C depende de que WinDev devuelva la ficha del artículo. Pendiente de Review (no implementado): mostrar la procedencia documental de los importes fiscales a clasificar. Validación local: frontend 1163/1163; backend 2311 pruebas con 32 fallos, todos anteriores a este trabajo. Detalle: [sección 41](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#41-laboratorio-2--compacta_2-pie-fiscal-estructurado-integración-en-review-y-cierre-e2e-17182026).

**Laboratorio 2 — Fiscal completo experimental, FISCAL_EXPERIMENTAL_1 (19/11/2026):** Laboratorio 2 ofrece una segunda interpretación, «Fiscal completo (experimental)», que se elige a propósito (la habitual sigue siendo COMPACTA_2 y es la predeterminada). Con una única llamada Terra Low devuelve, además de los renglones de COMPACTA_2, el IVA y los impuestos de cada renglón (`fiscalLinea`) y el pie económico final (`resultadoFiscal`). SES verifica y transporta sin inferir: Review muestra el resultado con su procedencia y bloquea si un componente quedó sin resolver o si el total impreso difiere en más de 0,05; el adaptador entrega `imp_interno` como agregado de ICL/ITC, IDC y otros. Probado con respuestas reales de Trafigura, Lincoln, López y Rojo en pruebas automatizadas (37 renglones conservados); el responsable informó que las cuatro facturas llegaron a NuevoComprobante en pruebas E2E y no se registra ningún comprobante. Quedan diferidos las pruebas de pantalla automatizadas, la resolución del operador de un componente sin resolver y la reescritura transversal de COMPACTA_2, que no se confirmó. Detalle en la sección 42 de `docs/01-Backend/08-Investigacion-IA-Contextual-Review-V2.md`.

**Laboratorio 2 — Fiscal completo por objetivos, LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1 (20/11/2026):** variante experimental del prompt fiscal expresada como objetivos (SES define qué necesita; la IA decide cómo obtenerlo), de 4.962 caracteres (SHA-256 `1985220f561683e846f8d4d4d925e04136b6a7621dcb9641698703d409ec6abf`) frente a 23.266 del prompt fiscal anterior, que se conserva. Misma Terra Low, mismo esquema fiscal y misma verificación propia de SES; se elige como «Fiscal completo por objetivos (experimental)» y deja de ser una variante pendiente: se conserva para comparación (la habitual pasó a ser PROMPT_8.2, ver el párrafo siguiente). Cinco pruebas E2E (Trafigura, BaiDist, Lincoln, Mayorista López y Rojo) dieron diferencia final de $0,01 en Trafigura y $0,00 en las demás, conservando la diferencia documental de $0,07 de BaiDist; es evidencia favorable con una factura por proveedor, no una garantía de exactitud universal. La carga en NuevoComprobante sin registro es resultado informado de la prueba manual. Detalle: sección 43 de `docs/01-Backend/08-Investigacion-IA-Contextual-Review-V2.md`.

**Laboratorio 2 — PROMPT_8.2 como interpretación habitual (22/11/2026; superado el 24/11/2026 por PROMPT_8.8):** la interpretación predeterminada es PROMPT_8.2 (`FISCAL_INCERTIDUMBRE_1`, Terra Low `gpt-6.1-terra`/`low`), que agrega a PROMPT_8.1 (clasificación de renglones) la declaración de incertidumbre de cantidad entre unidades físicas y packs: Terra la declara, SES verifica las alternativas con la tolerancia de redondeo ya usada y el operador elige en Review, sin alternativa preseleccionada, antes de confirmar. PROMPT_8, PROMPT_8.1, Fiscal completo experimental y COMPACTA_2 siguen disponibles para comparación, con sus prompts, contratos y ejecuciones guardadas. Se incluye la interpretación experimental por imagen directa y la lectura actualizada del pie fiscal de COMPACTA_2 (incorporada por dependencia funcional, sin declararla validada de forma universal). PackCompra: obligatorio y confirmado en el recorrido normal; la contingencia del Wizard permite continuar con PackCompra pendiente y NuevoComprobante y el backend lo exigen antes de registrar. Pruebas del cierre (checkout limpio): backend 2320 de 2349 (5 fallos ajenos: "ningún nombre de proveedor decide economía", tres de PostgreSQL real y `ocrMinimoLuna`) y frontend 1234 de 1234. Las pruebas E2E con Nanni, Mayorista López, Rojo, BaiDist y Trafigura hasta NuevoComprobante (sin registrar) son resultado informado por el responsable. Detalle: sección 44 del mismo documento.

**Laboratorio 2 — PROMPT_8.4 a PROMPT_8.7, modalidad documental y costo de referencia (24/11/2026):** cuatro variantes **experimentales** derivadas de PROMPT_8.2 (que sigue siendo la habitual y no cambió), con el mismo contrato de 8.2 y seleccionables a propósito en Laboratorio 2: 8.4 (`FISCAL_MODALIDAD_1`: la modalidad Unidades/Packs/Mixto como dato dado; rompió Lincoln), 8.5 (`FISCAL_ORIENTATIVA_1`: como contexto orientativo, por el canal histórico de PROMPT_8), 8.6 (`FISCAL_ORIENTATIVA_2`: reformula el bloque de `alternativasCantidad`) y **8.7 (`FISCAL_ORIENTATIVA_3`)**, que además envía a Terra el precio de costo unitario de referencia de SES (`precio_costo` de la ficha viva de HFSQL, no del caché PostgreSQL). Con 8.7 López dio 18/18 sin alternativas (8.5 y 8.6 declaraban 18), Lincoln 11/11 y las cinco facturas de regresión (Nanni, Rojo 87250 y 86372, BaiDist, Trafigura) no tuvieron diferencias respecto de las interpretaciones previas exitosas; las siete diferencias de Rojo 86372 y su alternativa del renglón 11 fueron confirmadas por el operador contra la factura original. **PROMPT_8.7 queda validado y se mantiene como variante experimental; no es la habitual.** Principio aprendido: antes de agregar restricciones al razonamiento de la IA, investigar qué información usa el operador humano y si la IA dispone de ella. Hallazgos pendientes sin resolver (artículos sin costo, costos no representativos, caché PostgreSQL desactualizado, vigencia ante cambios de costo, fecha de Nanni, muestra pequeña) y detalle: sección 46 de [Investigación de IA contextual en Review V2](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md).

**Laboratorio 2 — PROMPT_8.8, interpretación autónoma de cantidades sin orientación de modalidad (24/11/2026):** variante **experimental** `FISCAL_AUTONOMA_1` (SHA-256 `7caaa4aa…8932`), derivada de PROMPT_8.7 al quitar sólo la oración que anuncia la orientación de modalidad; mismo contrato de 8.2. Terra recibe el documento, los artículos vinculados, el Pack Compra confirmado y el costo de referencia de HFSQL, **sin** orientación de modalidad (ni general ni por renglón, ni derivada del Pack Compra); no pide ni guarda modalidad. Hipótesis del operador validada en las siete facturas evaluadas (López, Lincoln, Rojo 86372 y 87250, Nanni, BaiDist y Trafigura): mismas cantidades y costos que 8.7 en 76 de los 77 renglones de artículo (en Rojo 86372, renglón 11, el valor principal es el confirmado por el operador), una sola alternativa de cantidad justificada y conciliación sin diferencia con el total; costo USD 0,2694 frente a USD 0,2867 de 8.7. Permitiría simplificar el flujo (sin selección de modalidad), **sin implementarlo**. Se detectaron diferencias fiscales y de representación frente a 8.7 (impuestos internos `null` en López, clase de PER. 5329 en Lincoln, suma de netos de Rojo 86372, tratamiento `REGISTRAR` del neto en el pie de Rojo 87250, flete de Trafigura con cantidad 0, `diferenciaConTotal` `null` en Nanni) **que no se califican como inocuas hasta verificar su efecto funcional**. **Al finalizar el experimento, 8.8 era experimental y PROMPT_8.2 la habitual; ese estado se superó el 24/11/2026 (siguiente párrafo).** Detalle, muestra limitada y casos pendientes: sección 47 de [Investigación de IA contextual en Review V2](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md).

**Laboratorio 2 — PROMPT_8.8 como interpretación habitual (24/11/2026):** tras verificar por interfaz seis facturas hasta NuevoComprobante sin registrar (Mayorista López 0006-00002169, Lincoln 0004-00254179, Rojo 0002-00086372 y 0002-00087250, BaiDist 0013-00044198 y Trafigura 01111-00197635; hidratación satisfactoria en las seis, con el $0,01 de Trafigura advertido por SES; Nanni excluida por captura incompleta), el responsable decidió que **PROMPT_8.8 (`FISCAL_AUTONOMA_1`) sea la interpretación habitual y predeterminada de Laboratorio 2, en reemplazo de PROMPT_8.2**. Backend y frontend usan 8.8 cuando no se elige familia (sin modalidad previa, con el costo de referencia de HFSQL y sin contexto comercial); la pantalla la muestra primera, rotulada «habitual», y PROMPT_8.2 queda como «anterior». PROMPT_8.2 y todas las versiones anteriores, sus contratos, huellas y ejecuciones se conservan y siguen seleccionables; el contenido de 8.8, los contratos, la hidratación, Review, NuevoComprobante, el OCR, el matching y el Pack Compra no cambiaron. **Limitaciones:** no se evaluó la registración definitiva, la repetibilidad de las respuestas ni el comportamiento ante costos de referencia ausentes o no representativos; la evidencia visual es informada por el responsable. Auditoría independiente de Codex: APROBADO CON OBSERVACIONES, sin hallazgos bloqueantes ni regresiones atribuibles a la implementación (sección 49.6). Detalle y hallazgos pendientes: sección 49 de [Investigación de IA contextual en Review V2](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md).

**PackCompra proveedor-artículo — estado y diseño futuro (26/11/2026):** en el circuito vigente, el transporte de la decisión desde Node hacia WinDev durante la registración (`actualizarPackCompra`, `packCompra`) está implementado, pero su escritura efectiva no fue verificada con una registración real. *Antecedente (al 26/11/2026):* para la Preparación, entonces sin construir, se aprobó usar anticipadamente el contrato WebDev específico ya comunicado y probado, con conflictos y reasignación explícita; en ese momento la integración Node y la pantalla no estaban implementadas y la concurrencia simultánea real seguía sin probarse. **Vigente (27/11/2026):** la integración Node y la pantalla de Preparación ya están implementadas, la concurrencia se validó el 26/11/2026 y el circuito operativo dejó de pedir `PackCompra` (relación nueva con 1; existente conservada; comprobado con pruebas reales y con el E2E de Lincoln). NuevoComprobante no se modifica y, al registrar, volverá a leer los valores vigentes de HFSQL y derivará sus flags con el comportamiento actual. Detalle: [Especificación funcional](../01-Backend/04-Compras-Especificacion-Funcional.md).

**Laboratorio IA — Paso 1 cerrado funcionalmente (30/10/2026):** la pantalla experimental, accesible sólo en DEV con su bandera (`SES_LABORATORIO_IA_HABILITADO`, apagada por omisión; desde la Etapa 6 ninguna bandera la habilita en producción), permite revisar PDF, OCR y matching, asociar artículos SES y confirmar por renglón `UNIDAD` o `PACK` con sus unidades. Las confirmaciones se guardan en un JSON propio del laboratorio, vinculado a empresa, documento, PDF, renglón, artículo y evidencia; no modifican Review, matching productivo, PostgreSQL, HFSQL ni datos maestros. Al reabrir sólo se reconstruyen asociaciones con confirmación vigente y válida; una corrección local sin confirmación vigente se pierde. Validación manual con Lincoln A `0004-00257592`: SES 526 PACK ×6 sobrevivió a F5 y el cambio SES 527 → 5342 conservó la confirmación anterior como invalidada sin reactivarla tras F5. La recuperación visual del historial después de F5 no fue comprobada. No llama a la IA y no usa `GET /revision`. Alcance, arquitectura y límites: [Laboratorio IA](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#18-laboratorio-ia--etapa-1-contexto-documental-y-matching-24102026).

**Laboratorio IA — Etapa 2.1 cerrada técnicamente (31/10/2026):** Laboratorio 1 construye `LABORATORIO_IA_ENTRADA_2` únicamente cuando todos los renglones económicos tienen matching y presentación experimentales vigentes y verificables. El artículo confirmado por el operador prevalece para esta entrada sobre el matching productivo, y su ficha maestra exacta alimenta `conocidoPorSes`; la referencia productiva divergente queda fuera del contrato. Los conceptos que no requieren artículo permanecen en la evidencia. La preparación vuelve a comprobar documento, hash del PDF y evidencia OCR contra el contexto que realmente construyó la entrada final, rechazando cambios entre lecturas. La sección D muestra pendientes o permite ver el JSON, sin reemplazar «Nueva Consulta IA» ni consultar a OpenAI. No ejecuta fórmulas, no escribe en bases y conserva INTEGRAL_3 y sus históricos. El riesgo conocido de `node:vm` del intérprete económico experimental de desarrollo fue aceptado temporalmente y no se aborda ni se ejercita en esta etapa. Detalle: [Laboratorio IA — Etapa 2.1](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#187-etapa-21--preparación-de-laboratorio_ia_entrada_2-31102026).

**Laboratorio IA — Etapa 2.2 cerrada técnicamente (31/10/2026):** las ejecuciones guardadas se identifican por la versión que declara su respuesta y reconocen INTEGRAL_1, 2, 3 y 5 sin reinterpretar una versión con el esquema de otra. La versión registrada funciona sólo como fallback cuando no existe respuesta JSON; un JSON sin versión textual válida queda `SIN_VERSION` y una versión desconocida queda `NO_ADMITIDO`, sin capacidades. Esta regla corrige el bloqueante por el que `{}` podía heredar INTEGRAL_3. INTEGRAL_1/2/3 conservan visualización, derivaciones, reverificación y decisiones. Al cerrar esta etapa, INTEGRAL_5 sólo validaba su estructura y mostraba la respuesta original; la evaluación y visualización económica se incorporaron después en la Etapa 2.3, mientras reverificación, decisiones y aprendizaje permanecen deshabilitados. La validación recalculada no se persiste ni reemplaza la histórica, y «Nueva consulta IA» continúa en INTEGRAL_3. Detalle: [Laboratorio IA — Etapa 2.2](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#188-etapa-22--compatibilidad-de-contratos-e-históricos-31102026).

**Laboratorio IA — Etapa 2.3 cerrada técnicamente (31/10/2026):** al abrir el detalle de una ejecución INTEGRAL_5, Laboratorio 1 valida la respuesta y exige `LABORATORIO_IA_ENTRADA_2`, luego reutiliza `evaluarRespuestaIntegral5` sobre copias en memoria. El visor propio expone fórmulas, `condicionJs`, datos y alternativas originales, valores IA, cálculos SES, verificaciones documentales, derivaciones del pie fiscal y la conversión posterior por PackVenta, sin persistir resultados ni consultar a la IA. Las comparaciones reutilizan los veredictos y tolerancias del ejecutor original —incluido `POR_REDONDEO`— y no incorporan otra política económica. INTEGRAL_1/2/3 y «Nueva consulta IA» siguen intactos; no hay confirmación ni aprendizaje de reglas. La repetición aritmética usada para recuperar comparaciones ocurre sólo en memoria, no reevalúa condiciones y no mostró inconsistencias. Validación: backend 332/332, frontend 71/71, ESLint y `git diff --check` correctos. Pendientes: Etapa 2.4 para activar nuevas consultas INTEGRAL_5; incorporación controlada y autorizada de la ejecución real del 29/10 al almacén experimental —acción distinta de habilitar consultas—; prueba manual del visor; y confirmación/persistencia de reglas en una etapa posterior. Detalle: [Laboratorio IA — Etapa 2.3](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#189-etapa-23--ejecución-y-verificación-económica-integral_5-31102026).

**Laboratorio IA — Etapa 2.4 cerrada técnicamente (31/10/2026):** «Nueva consulta IA» usa exclusivamente `LABORATORIO_IA_ENTRADA_2`, `LABORATORIO_IA_PROMPT_7` y `LABORATORIO_IA_INTEGRAL_5`, con `construirSolicitudIntegral5`. El servidor reconstruye la entrada desde el documento y las confirmaciones persistidas de la sección C, valida nuevamente documento, PDF, OCR y vigencia antes de crear la ejecución y conserva como entrada histórica exactamente la enviada. Se reutilizan el endpoint, la guarda de concurrencia, el almacenamiento, el historial y el evaluador económico existentes; la Opción A aprobada mantiene una sola llamada sin reintentos ni idempotencia adicional. INTEGRAL_1/2/3 permanecen consultables, pero no existe una ruta pública para iniciar nuevas consultas INTEGRAL_3. Las respuestas inválidas se conservan sin evaluación económica y esta etapa no confirma ni aprende reglas. No hubo llamadas reales a la API ni escrituras en PostgreSQL/HFSQL. Validación: backend 342/342, frontend 80/80, ESLint del alcance y `git diff --check` correctos. Pendientes: prueba manual E2E con backend real; primera consulta real INTEGRAL_5 desde Laboratorio 1, sólo con autorización expresa; fixtures sintéticos sin correspondencia económica completa con la factura; `interpretarIntegral3` conservado sin ruta pública; y posible ejecución `INICIADA` si el servidor se reinicia durante la consulta. Detalle: [Laboratorio IA — Etapa 2.4](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#1810-etapa-24--activación-de-integral_5-en-nueva-consulta-ia-31102026).

**Laboratorio IA — corrección posterior a Etapa 2.4 (01/11/2026):** la preparación manual de Lincoln Refrescos A 0004-00257592 completó 8/8 confirmaciones y llegó correctamente al diálogo de consulta. La consulta real posterior terminó `FALLIDA` porque OpenAI devolvió `status: incomplete` al alcanzar exactamente 60.000 tokens de salida; no produjo una interpretación económica válida ni evaluación. La ejecución experimental anterior de Lincoln A 0004-00254179 había requerido 67.415 tokens de salida bajo un límite de 128.000. Por ello, únicamente las nuevas consultas INTEGRAL_5 de Laboratorio IA 1 utilizan ahora `max_output_tokens: 128000`; los demás circuitos conservan su configuración. Las futuras respuestas incompletas preservan por separado estado, motivo, identificadores, texto parcial y métricas disponibles, con `respuestaOriginal: null`, sin validación ni ejecución económica. No existe recuperación, continuación ni reintento automático, y la salida de la ejecución anterior no se recuperó porque no había sido conservada. El límite ampliado no garantiza finalización y puede incrementar el costo. La interpretación económica real integrada sigue pendiente de una ejecución completada. Cierre verificado con backend 346/346, frontend 80/80 y `git diff --check` correcto, sin nuevas llamadas a OpenAI ni escrituras en bases. Detalle: [corrección posterior de límite y diagnóstico](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#1811-corrección-posterior--límite-y-diagnóstico-de-respuestas-incomplete-01112026).

**Laboratorio IA — INTEGRAL_5: criterios congelados y consulta preparada (29/10/2026):** los criterios de éxito (I1 a I7 obligatorios, I8 informativo) se fijaron antes de consultar y distinguen fórmula exacta, condición ejecutable, condición que selecciona bien y regla potencialmente reutilizable; la reutilización no se da por demostrada con la factura original. El script de una única inferencia verifica PDF, huellas y las 11 presentaciones y no reintenta. Detalle: [Laboratorio IA — INTEGRAL_5: criterios y consulta](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#33-laboratorio-ia--integral_5-criterios-de-éxito-congelados-y-consulta-29102026).

**Laboratorio IA — INTEGRAL_5: ejecución real (29/10/2026):** la consulta preparada se ejecutó una sola vez sobre Lincoln A 0004-00254179. SES reprodujo 110/110 derivaciones exactamente; 99 condiciones fueron ejecutables, 88 seleccionaron correctamente y 22 quedaron pendientes por la abstención de IVA. Los 11 renglones convirtieron a magnitudes SES y conciliaron el neto. El veredicto congelado permanece `NO_CUMPLE_TODOS_LOS_OBJETIVOS`; no se modificaron criterios ni evidencia. Detalle: [Laboratorio IA — INTEGRAL_5: ejecución real](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#34-laboratorio-ia--integral_5-ejecución-real-y-resultado-congelado-29102026).

**Laboratorio IA — repositorio y reutilización experimental de INTEGRAL_5 (29/10/2026):** 44 instancias históricas necesarias para cantidad y costo físicos se agruparon en 8 candidatas con fórmula, condición JavaScript, dependencias, procedencia y huellas intactas. El repositorio local queda fuera de Git, no contiene la alícuota maestra de IVA como regla, no tiene confirmaciones reales y no integra Review V2. Con una confirmación marcada como fixture sintético, las mismas reglas resolvieron PACK 6/12/24, cantidades `2.000`, `3.000`, `0.018` y `0.006`, bonificaciones, costo físico y PackVenta; casos fuera del patrón, datos faltantes y presentación no confirmada quedaron pendientes, y una contradicción se abstuvo. No está validado sobre otra factura real. Detalle: [Laboratorio IA — reutilización experimental](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#35-laboratorio-ia--repositorio-y-reutilización-experimental-de-reglas-de-integral_5-29102026).

**Laboratorio IA — INTEGRAL_5: contrato y preparación (29/10/2026):** entrada, prompt y contrato se prepararon antes de la ejecución registrada arriba. La IA recibió las 11 presentaciones confirmadas de Lincoln A 0004-00254179 y devolvió cantidad y costo por unidad física con fórmulas y condiciones JavaScript; SES ejecuta, evalúa, detecta contradicciones, convierte con PackVenta (null = 1) y concilia. Detalle: [Laboratorio IA — INTEGRAL_5: contrato y preparación](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#32-laboratorio-ia--integral_5-contrato-y-preparación-sin-ejecutar-29102026).

**Laboratorio IA — INTEGRAL_5: pantalla de matching y presentación confirmada (29/10/2026):** pantalla local, exclusiva del laboratorio, donde el operador confirma por artículo la correspondencia SES y la presentación facturada (UNIDAD / PACK y unidades por pack). Las 11 confirmaciones de Lincoln A 0004-00254179 se cargaron y sobrevivieron a una recarga. No pertenece a Review V2 y guarda en un JSON local fuera del repositorio. Detalle: [Laboratorio IA — INTEGRAL_5: pantalla de matching](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#31-laboratorio-ia--integral_5-pantalla-de-matching-y-presentación-confirmada-29102026).

**Laboratorio IA — consulta de condiciones de INTEGRAL_3 preparada (28/10/2026):** la solicitud, el ejecutor controlado y el evaluador están listos y **no se ejecutaron**. La solicitud incluye la evidencia documental original de la columna de descripción y, antes de cualquier llamada, se comprueba que las rutas de salida sean distintas, escribibles, fuera del repositorio y no existentes. La consulta real requiere autorización explícita. Detalle: [Laboratorio IA — consulta de condiciones de INTEGRAL_3](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#30-laboratorio-ia--consulta-de-condiciones-de-integral_3-preparada-sin-ejecutar-28102026).

**Laboratorio IA — INTEGRAL_3 preparado para condiciones ejecutables (28/10/2026):** las 110 derivaciones de Lincoln A 0004-00254179 tienen un catálogo con identificadores estables y huella, un contrato para que una consulta posterior devuelva sólo condiciones ejecutables y un adaptador que selecciona la fórmula original aplicable. Es una preparación con fixtures técnicos: no se consultó a la IA, no se usó la segunda factura y no se validó la economía. Las instancias equivalentes de una misma fórmula forman una sola alternativa, las condiciones pueden leer textos impresos con patrones seguros y el catálogo debe estar vinculado a su origen. Quedan pendientes las instrucciones para la IA y los criterios de éxito. Detalle: [Laboratorio IA — INTEGRAL_3 y condiciones ejecutables](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#29-laboratorio-ia--integral_3-preparado-para-condiciones-ejecutables-28102026).

**Laboratorio IA — experimento 4: criterios congelados (27/10/2026):** los criterios para evaluar las instrucciones `_5` están congelados antes de consultar. Se mantienen los criterios económicos del experimento 3 y se agregan criterios estructurales obligatorios sobre la justificación semántica (F6, E8 y E10). E9 (apoyo en contrastes CONTRADICE) es un diagnóstico informativo, por una revisión hecha antes de consultar. Una revisión manual informativa (RM1–RM7) completa la evaluación sin cambiar el resultado. La línea de base reproduce los resultados históricos.

**El experimento 4 todavía no se ejecutó.** Detalle: [Laboratorio IA — experimento 4: criterios](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#28-laboratorio-ia--experimento-4-criterios-congelados-preparación-sin-ejecutar-27102026).

**Laboratorio IA — instrucciones _5 (27/10/2026):** las instrucciones `_5` piden a la IA interpretar, contrastar y justificar antes de formalizar, con una justificación semántica estructurada que se vincula con cada alternativa. Están integradas como versión seleccionable con su propio esquema. SES las conserva y verifica en estructura, sin lógica económica; el ejecutor no cambia.

**El `_5` todavía no se consultó.** Sus criterios de éxito deben congelarse antes. Detalle: [Laboratorio IA — instrucciones _5](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#27-laboratorio-ia--instrucciones-_5-interpretar-antes-de-formalizar-27102026).

**Laboratorio IA — reglas IA: consultas 2 y 3 (27/10/2026):** dos consultas más, con los prompts `_3` y `_4`, mejoraron la cobertura y la validez de las reglas, pero las dos dan FRACASO según sus criterios congelados.
- Los códigos se siguen leyendo como presentación.
- En la consulta 3, el neto se extrae de un total redondeado y tiene un centavo de diferencia.

El evaluador experimental se amplió con conjuntos de riesgo y dimensiones separadas de cobertura, exactitud, incertidumbre y certeza semántica. Detalle: [Laboratorio IA — consultas 2 y 3](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#26-laboratorio-ia--reglas-ia-consultas-2-y-3-y-evaluador-ampliado-2627102026).

**Laboratorio IA — reglas condicionales generadas por IA (experimento 4, 26/10/2026):** primera prueba cerrada de reglas escritas por la IA y ejecutadas por SES sin corregirlas. Con una única consulta autorizada sobre Lincoln A 0004-00254179, la IA produjo reglas con condiciones, supuestos y controles, y descubrió sola la notación presentaciones.unidades sueltas. Evaluadas sobre el origen, la factura no vista A 0004-00257592 y ocho variantes:
- 103 valores correctos, 1 distinto por orden de redondeo y 18 no obtenidos;
- 104 corroboraciones de control sensibles, que prueban coherencia numérica, no unicidad semántica;
- 148/148 pruebas del Laboratorio IA.

Lo que la prueba mostró:
- Los patrones de texto no toleran variantes tipográficas («PETX6» frente a «PET X6»).
- El neto depende innecesariamente de la presentación, y se pierde cuando ésta queda pendiente.
- El orden de redondeo del costo unitario no está fijado en la definición.

**La respuesta original queda congelada; no se implementó ninguna integración.** Hipótesis para el próximo experimento: pedir fórmulas con dependencias mínimas y patrones tipográficamente robustos. Detalle: [Laboratorio IA — reglas condicionales](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#25-laboratorio-ia--reglas-condicionales-generadas-por-ia-experimento-4-26102026).

**Laboratorio IA — continuidad V3 → Review V2 → NuevoComprobante (experimento 3, 26/10/2026):** un experimento aislado proyecta la economía reutilizada de la factura Lincoln A 0004-00257592 hacia los contratos de Review V2. Sus fórmulas V3 se traducen a la regla `PRECIO_COSTO` `P.UNIT − BONIF.` y a la regla de impuesto interno, y el validador vigente las acepta. En una simulación con matching y maestro de prueba:
- el evaluador de Review reproduce los 8 costos;
- el control del Total SES queda en banda automática;
- la conciliación sólo advierte en los totales impresos, porque la columna PRECIO incluye la percepción.

Lo que el experimento no resuelve:
- Las presentaciones requieren validación contra el maestro SES.
- «PET6» sigue siendo condicional.
- La economía operativa SES depende del matching.
- La procedencia, las condiciones y las dependencias V3 no se representan en el contrato vigente.

**No se implementó la integración productiva ni la persistencia de fórmulas V3.** Próximo paso: diseñar la integración operativa V3 → Review. Detalle: [Laboratorio IA — continuidad V3 → Review](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#24-laboratorio-ia--continuidad-v3--review-v2--nuevocomprobante-experimento-3-26102026).

**Laboratorio IA — reutilización de fórmulas entre facturas (experimento 2, 25/10/2026):** un experimento aislado aplica las fórmulas de la ejecución Lincoln A 0004-00254179 a la factura A 0004-00257592 (OCR V2 leído de PostgreSQL), sin OpenAI y sin matching. Elige cada fórmula por rasgos documentales del renglón: cantidad entera o no, bonificación impresa o no y presentación respaldada por el origen. El resultado:
- los 8 renglones tienen neto de línea;
- 7 tienen además cantidad física y costo por unidad física;
- el renglón «PET6» queda con presentación y costo condicionales;
- la alícuota de IVA por artículo queda sin determinar porque requiere matching;
- la suma de netos difiere en 0.01 del SUBTOTAL, y la diferencia no se distribuye.

Los valores son documentales o físicos, no SES confirmados, y las plantillas no se guardan. Detalle: [Laboratorio IA — reutilización de fórmulas](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#23-laboratorio-ia--reutilización-de-fórmulas-entre-facturas-experimento-2-25102026).

**Laboratorio IA — ejecución de derivaciones (experimento, 25/10/2026):** un ejecutor determinístico aislado (sin `eval`, con Decimal) ejecuta las fórmulas de una ejecución guardada desde las fuentes, sin usar los valores declarados como entrada, y distingue lo reproducido desde fuentes de lo que depende de supuestos de la IA. En Lincoln reproduce las 110 derivaciones sin diferencias: 53 desde fuentes comprobables y 57 con supuestos de la IA (números leídos en un texto impreso o constantes propuestas). Las condiciones de aplicación siguen en texto libre, por lo que la reutilización automática no está habilitada. Detalle: [Laboratorio IA — ejecución de derivaciones](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#22-laboratorio-ia--ejecución-determinística-de-derivaciones-experimento-25102026).

**Laboratorio IA — derivaciones económicas (25/10/2026):** el contrato experimental `LABORATORIO_IA_INTEGRAL_3` pide a la IA, además de cada valor, su fórmula, sus operandos documentales y sus condiciones de aplicación, con una reutilización que es sólo una hipótesis. SES analiza la estructura y los operandos sin ejecutar las fórmulas; los valores y la verificación no cambian. Primera ejecución real: Lincoln A 0004-00254179 (25/10/2026), 110 derivaciones. Detalle: [Laboratorio IA — derivaciones económicas](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#21-laboratorio-ia--derivaciones-económicas-por-valor-interpretado-25102026).

**Laboratorio IA — contrato fiscal del pie (24/10/2026):** el pie interpretado distingue conceptos, apariciones e información adicional con tratamiento explícito, y el verificador compara cada línea con su evidencia y detecta doble contabilización. Las ejecuciones históricas se conservan y se reverifican sin OpenAI. La primera ejecución real con el contrato nuevo (Trafigura) queda sin discrepancias tras limitar `resumeConceptos` a relaciones entre conceptos fiscales (verificador 4); Lincoln conserva sus discrepancias por renglón, que siguen en estudio. Detalle: [Laboratorio IA — contrato fiscal del pie](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#20-laboratorio-ia--contrato-fiscal-del-pie-y-regresión-multiproveedor-24102026).

**Laboratorio IA — Etapa 2 (24/10/2026):** interpretación integral experimental, aislada de Review y de NuevoComprobante. Con una acción explícita del operador, una consulta envía a la IA el PDF original, el JSON OCR V2 y el matching SES; SES verifica de forma independiente (verificador v2, con controles contra las celdas OCR y tolerancias determinísticas) y el operador acepta o corrige. Las ejecuciones y decisiones se guardan en archivos JSON fuera de PostgreSQL y se pueden reabrir y reverificar sin consultar a OpenAI. Validada en DEV con WINEROD (0 discrepancias, `SIN_DISCREPANCIAS`) y BAI-EXPORT (0 discrepancias, `PARCIAL`); no demuestra exactitud para otros proveedores. Pendientes: tratamiento de una cantidad SES distinta de la documental y prueba con una factura de estructura distinta. Detalle y limitaciones: [Laboratorio IA — Etapa 2](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#19-laboratorio-ia--etapa-2-interpretación-integral-y-verificación-documental-v2-24102026).

**Review V3 — Paso 5: totales impresos diferidos al pie (23/10/2026):** la primera prueba real de V3 (WINEROD) mostró que una percepción global todavía no resuelta hacía fallar `totalesImpresos` y provocaba una segunda inferencia inútil. Ahora esa discrepancia, cuando es la única y la explican conceptos del pie pendientes, se informa como `TOTALES_IMPRESOS_DEPENDEN_DEL_PIE` (diagnóstico diferido) y no dispara reintento, pero tampoco oculta errores corregibles de la fórmula. La selección entre intentos lo excluye y compara la conciliación por comprobación: se conserva la mejor hipótesis comprobable. Con el pie v2 resuelto, la comprobación se ejecuta con la misma conciliación, excluyendo solo las percepciones confirmadas. Una diferencia real impide que el pie quede listo para confirmar, y la confirmación también la rechaza. Sin lógica por proveedor. Criterio y riesgos: [Investigación de IA contextual en Review V2](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#17-review-v3--paso-5-comprobación-de-totales-impresos-diferida-al-pie-23102026).

**Review V3 — Paso 4.1: observabilidad de ECONOMIA (22/10/2026):** la respuesta de `interpretar-etapa` para `ECONOMIA` incluye el campo opcional `observabilidadEconomia` (`REVIEW_V3_OBSERVABILIDAD_1`) con modo V2/V3, inferencias, motivo de detención, intento elegido, clasificación SES y duración, y el backend registra un resumen `ia_review_economia` con modelo y tokens. No es una decisión económica, no se persiste y el frontend todavía no lo muestra. Probado con respuestas simuladas. Contrato: [Investigación de IA contextual en Review V2](../01-Backend/08-Investigacion-IA-Contextual-Review-V2.md#16-review-v3--paso-41-observabilidad-de-economia-22102026).

### Interpretación integral de Facturas y contingencia

Estado: **RETIRADA DEL RECORRIDO ACTIVO (14/10/2026)** en favor de la IA por etapas; su infraestructura y evaluadores se conservan y se reutilizan. Había sido **IMPLEMENTADA Y VALIDADA E2E HASTA NUEVOCOMPROBANTE (11/10/2026)**. La contingencia sigue operativa. La IA integral propone cómo interpretar detalle y pie sin agregar excepciones por proveedor; SES sigue siendo autoridad sobre cálculos, catálogo y consistencia, y el operador conserva la decisión final. Una propuesta parcial no modifica Review y puede corregirse y reverificarse sin otra llamada.

El plan B queda explícito: Review no intenta resolver indefinidamente cada representación. Si no alcanza para entregar una interpretación económica completa, una salida `CONTINGENCIA` transporta sólo tipo, proveedor, matching y cantidades/presentaciones confirmadas. `NuevoComprobante` mantiene pendientes en `null` y exige completarlos antes de registrar. De ese recorrido no se aprende economía ni se actualizan costos automáticamente.

La confirmación de una Factura aprendible guarda un perfil local por proveedor, categoría y versión. El contrato portable no contiene IDs empresariales y admite en el futuro una fuente global; hoy la resolución y persistencia son individuales por empresa.

El registro de ICL, IDC e impuesto interno usa configuración explícita por empresa y catálogo vigente, no IDs convencionales. Desarrollo y E2E están migrados y configurados; cada nueva base debe completar esa configuración antes de registrar importes especiales.

### Alta Inteligente de Artículos

Estado: **PREVISTA / NO INICIADA**. Es una definición conceptual futura que reutilizará la infraestructura de Documentos de Compras ya terminada. No existen actualmente endpoint Node de alta, FORM web de Artículos, contrato definitivo, integración OpenAI ni scanner implementado. El foco vigente es cerrar el circuito administrativo de Compras —Orden de Pago, Cuenta Corriente y Tesorería—; Alta Inteligente no se declara como etapa inmediatamente posterior. *(Actualización, 22/12/2026: Alta Inteligente queda como evolución posterior al alcance mínimo de la primera versión comercial.)*

La infraestructura móvil debe diseñarse considerando una posible reutilización, sin confundir tres procesos distintos:

1. **Documentos de Compras:** captura de 1..N páginas, persistencia, PDF, OCR/análisis, JSON, matching, revisión y precarga de `NuevoComprobante`.
2. **Alta Inteligente de Artículos:** sesión de 1..N fotografías del producto, análisis conjunto, propuesta estructurada, revisión humana, FORM web y alta mediante Node → `gestionCompras_API` → HFSQL.
3. **Consulta/Auditoría en Góndola:** lectura rápida EAN/UPC, identificación y consulta de precio o stock, normalmente sin IA visual.

En Alta Inteligente, la IA sólo propondrá información potencialmente visible —descripción, marca, variedad, presentación, contenido neto, unidad, código de barras, fabricante y otros atributos—. La propuesta futura deberá distinguir **OBSERVADO**, **INFERIDO** y **NO_ENCONTRADO**. Rubro, subrubro, IVA, impuestos internos, familias de precios, utilidades y relaciones comerciales no deberán asumirse como verdad por reconocimiento visual.

La revisión humana y la confirmación explícita serán obligatorias. El JSON enriquecido de IA, con evidencias y datos auxiliares, será distinto del DTO/comando de alta formado sólo por datos revisados y aceptados. El FORM web tomará como referencia funcional el ABM de Artículos de WinDev —campos, conceptos, validaciones y reglas—, sin copiar necesariamente su interfaz.

WinDev/HFSQL continúa siendo el maestro actual de Artículos. React deberá interactuar conceptualmente con Node, y Node orquestará el alta mediante `gestionCompras_API`; así el frontend no quedará acoplado a la implementación física y podrá conservarse si el maestro migra en el futuro. `compras_articulos_cache` no es el maestro, no participa hoy en búsquedas operativas y permanece destinada principalmente a OCR/Importación Inteligente y matching.

Para identificación simple se preferirá, cuando sea viable, un lector EAN/UPC en el frontend móvil. `@zxing/browser` es sólo un candidato técnico inicial pendiente de prueba física en Android/iOS, no una dependencia decidida. Esta lectura no modifica la regla del OCR de facturas: el código de barras no es criterio inicial obligatorio porque normalmente no figura en esos documentos.

### Identidad SES y contexto empresarial

La infraestructura de identidad cuenta con Prisma independiente para `SES_GLOBAL`, autenticación backend y frontend, sesiones y cierre de sesión. Los endpoints vigentes son `POST /api/auth/identificar`, `POST /api/auth/activar-supervisor`, `POST /api/auth/login`, `POST /api/auth/logout` y `GET /api/auth/me`.

La sesión se entrega mediante la cookie HTTP-only `ses_session`. En `SES_GLOBAL.ses_sesiones` se persiste exclusivamente el hash SHA-256 del token, nunca el token real, junto con `created_at`, `expires_at` y `revoked_at`; la vigencia es de ocho horas. El logout revoca la sesión y elimina la cookie. El frontend incluye siempre las credenciales, recupera la identidad al iniciar o recargar y trata los `401` de forma centralizada.

El middleware `autenticarRequest` expone:

```js
req.auth = { usuarioId, login, rol, empresaId }
```

Para usuarios asociados a una empresa, `resolverContextoEmpresa` valida y carga desde `SES_GLOBAL`:

```js
req.contextoEmpresa = {
  empresaId,
  razonSocial,
  cuit,
  postgresDatabase,
  windevApiUrl
}
```

Arquitectura vigente del request empresarial:

```text
Sesión
→ autenticarRequest
→ req.auth
→ resolverContextoEmpresa
→ req.contextoEmpresa
```

Existen dos patrones completos y válidos:

```text
Con PostgreSQL empresarial:
autenticarRequest → resolverContextoEmpresa → resolverPrismaEmpresa → controlador

Sólo WinDev empresarial:
autenticarRequest → resolverContextoEmpresa → controlador
```

Cuando el endpoint necesita PostgreSQL empresarial, `resolverPrismaEmpresa` obtiene el cliente desde `prismaEmpresaManager`, que crea los clientes bajo demanda, reutiliza una instancia por `postgresDatabase` y la expone como `req.prismaEmpresa`. Los handlers de `SIGINT` y `SIGTERM` desconectan esos clientes. Cuando el endpoint sólo necesita WinDev, la cadena válida termina en `resolverContextoEmpresa` y no requiere Prisma empresarial.

Las URLs WinDev operativas se toman exclusivamente de `req.contextoEmpresa.windevApiUrl`. La empresa efectiva nace de la sesión y `req.auth.empresaId`; empresa, base o URL no pueden sustituirse desde body, query ni params. `ADMIN_SES` sin empresa recibe 403 en rutas empresariales y no existe fallback silencioso a `compras_dev`.

Los roles vigentes en los contratos implementados son `ADMIN_SES`, sin empresa y reservado para administración global, y los roles empresariales `ADMIN_EMPRESA` y `USUARIO`, asociados a una empresa activa. Las rutas administrativas aplican `autenticarRequest → requerirAdminSes`; las empresariales resuelven siempre la empresa desde la sesión.

`SES_GLOBAL` usa `backend/prisma/global/schema.prisma`, el datasource `SES_GLOBAL_DATABASE_URL` y los modelos `SesEmpresa`, `SesUsuario` y `SesSesion`, mapeados respectivamente a `ses_empresas`, `ses_usuarios` y `ses_sesiones`. Su historial Prisma Migrate es independiente del historial de las bases empresariales.

`ADMIN_SES` —incluido el Supervisor global, sin empresa— utiliza un panel separado de `SESLayout`. Puede listar, crear, editar, activar y desactivar empresas (`razonSocial`, `cuit`, `postgresDatabase`, `windevApiUrl`, `activa`) y usuarios empresariales. En usuarios puede asignar o cambiar empresa, rol y estado; sólo administra roles `ADMIN_EMPRESA` y `USUARIO`. Supervisor no forma parte de ese CRUD. Un usuario asignado a una empresa inactiva puede conservarla al editar otros datos; una reasignación exige una empresa destino activa. No se implementaron eliminación física, reset de contraseña ni provisioning.

`ADMIN_EMPRESA` utiliza `GET/POST/PUT/PATCH /api/usuarios` bajo la cadena `autenticarRequest → resolverContextoEmpresa → requerirAdminEmpresa`. Sólo administra usuarios de su propia empresa: el backend combina el UUID objetivo con `req.contextoEmpresa.empresaId` y responde como no encontrado ante IDs de otra empresa. El frontend no envía `empresaId`, no permite elegir empresa y ofrece `Configuración → Usuarios` en `/usuarios`; `USUARIO` no ve ese acceso y el router lo redirige. `ADMIN_SES` permanece fuera de `SESLayout`.

La autoprotección impide que un `ADMIN_EMPRESA` se desactive o degrade a sí mismo, aunque permite modificar su login conservando el rol. La UI oculta la autodesactivación y bloquea el selector de rol, pero la seguridad reside en backend. La empresa debe conservar al menos un `ADMIN_EMPRESA` activo: antes de desactivar o degradar uno, backend cuenta los restantes y responde `409` si no existe otro; el frontend sólo presenta ese mensaje. La secuencia actual `count` seguido de `update` deja una carrera teórica bajo alta concurrencia administrativa. Es deuda no bloqueante evaluar transacción serializable, locking o un mecanismo atómico equivalente.

La validación real controlada creó la empresa **Puma 7 y 50** (`CUIT 30665855127`, base `compras_dev`, WinDev `http://localhost`) y el usuario **Admin** con rol `ADMIN_EMPRESA`. Se comprobó de extremo a extremo el login, la identidad real en Topbar, la resolución del contexto empresarial, Proveedores y la búsqueda de proveedores y artículos en Nuevo Comprobante mediante el Prisma dinámico de `compras_dev`. No se documentan contraseñas, hashes, tokens ni UUID.

También se validó manualmente la recuperación después de F5 y el logout, incluida la eliminación de la cookie y la respuesta `401` posterior de `/me`. En el circuito global de sesión inválida, al revocar directamente una sesión de prueba, una solicitud protegida a Proveedores respondió `401`, el frontend volvió a Login conservando `/proveedores` y, tras un nuevo login de Admin, restauró esa ruta y sus datos.

El circuito empresarial de usuarios se validó realmente con login `ADMIN_EMPRESA`, listado, alta, edición, promoción `USUARIO → ADMIN_EMPRESA`, activación y desactivación, login de un segundo administrador, autoprotección dependiente de la identidad autenticada, desactivación de otro administrador cuando existía uno adicional activo y posterior reactivación. Al cierre del hito, backend ejecuta 188 pruebas (186 aprobadas, 0 fallidas y 2 omitidas preexistentes) y frontend 35 pruebas (35 aprobadas, 0 fallidas y 0 omitidas), con build correcto.

Ya operan con este contexto Proveedores, sincronización de Proveedores, Artículos, Sucursales, Depósitos, IVA Tipos, Status WinDev, Remitos, Comprobantes, Documentos de Compras, numeración interna y FORM Administrativo. Sucursales, Depósitos e IVA Tipos son endpoints protegidos que sólo requieren autenticación y contexto; no utilizan PostgreSQL. Artículos continúa consultando WinDev como fuente maestra; `compras_articulos_cache` no participa en las búsquedas operativas y se utiliza como catálogo auxiliar del matching documental.

**Backend multiempresa: CERRADO CON DEUDAS NO BLOQUEANTES.** La auditoría final confirmó que no quedan flujos empresariales activos dependientes de Prisma monobase, `WINDEV_API_URL`, localhost o infraestructura elegida desde el request. Permanecen como deudas no bloqueantes: `cargaArticulos.js`, inactivo y fuera del startup; `test.routes`/`test.controller`, no montados; el endpoint diagnóstico protegido `GET /api/auth/contexto-empresa/prisma`; y `GET /api/status`, health general que usa deliberadamente el Prisma fijo para ejecutar sólo una comprobación PostgreSQL.

`DATABASE_URL` sigue siendo legítima como datasource estándar, conexión del health general y plantilla técnica de `prismaEmpresaManager`, que conserva host, puerto, credenciales y parámetros y sustituye únicamente la base por `req.contextoEmpresa.postgresDatabase`. `SES_GLOBAL_DATABASE_URL` permanece como configuración transversal de empresas, usuarios y sesiones. La variable histórica `WINDEV_API_URL` puede seguir existiendo físicamente, pero ya no es fuente runtime de los módulos empresariales activos.

La infraestructura base de **autenticación, sesiones, multiempresa y administración global/empresarial** está terminada. Siguen pendientes permisos granulares, recuperación y reset de contraseñas, auditoría administrativa completa, soporte de un mismo login en múltiples empresas, endurecimiento atómico de la regla del último administrador, provisioning, runner de migraciones para múltiples empresas y el futuro contexto de sucursales autorizadas.

### Decisiones futuras de Tesorería y Sucursal

**24/12/2026:** se acordó diseñar Orden de Pago y la Tesorería mínima para pagar antes de completar la consulta de Cuenta Corriente. Hoy Gestión Ventas registra cobranzas y medios de cobro, pero no administra el destino de los fondos ni sus movimientos financieros. **SES Tesorería** como módulo transversal de Compras y Ventas es una propuesta a evaluar; la Tesorería integral y su integración con Gestión Ventas están pendientes de diseño y autorización. **25/12/2026:** se acordó que SES desarrolle una Tesorería operativa (cuentas financieras, saldos, movimientos y cheques), sin diseño detallado ni implementación. **26/12/2026:** se relevó el circuito de cajas, cobranzas y cheques de Gestión Ventas y se validó el acceso ODBC de sólo lectura a HFSQL de desarrollo (sólo para relevamiento): [documento 05, secciones 19 y 20](../01-Backend/05-Integracion-Node-WinDev.md#20-relevamiento-de-gestión-ventas-para-ses-tesorería-26122026). Detalle: [antecedentes](Roadmap.md#orden-de-pago-y-tesorería--antecedentes-de-diseño-24122026) y [diseño funcional](../01-Backend/14-Tesoreria-y-Orden-de-Pago.md). **27/12/2026:** se consensuó el diseño funcional base, todavía en consolidación; los hallazgos y propuestas de una revisión arquitectónica independiente quedaron registrados en ese documento como pendientes, sin aprobar.

SES deberá soportar una o varias Tesorerías por empresa, sin clasificar obligatoriamente a toda la empresa mediante un flag centralizada/distribuida. Tesorería es una entidad financiera distinta de Usuario, Sucursal, puesto operativo y Caja; podrá asociarse opcionalmente a una Sucursal, pero no se presupone una relación 1:1.

Un usuario podrá estar autorizado a cero, una o varias Tesorerías. La futura Orden de Pago deberá persistir la `tesoreria_id` efectiva y no inferirla exclusivamente desde usuario, sucursal o puesto. Su posible numeración mediante FORM Administrativo deberá confirmarse durante el diseño del módulo.

Con cero Tesorerías autorizadas, el usuario podrá continuar operando Compras según sus permisos, pero no ejecutar operaciones de Tesorería. Con una podrá resolverse automáticamente; con varias deberá resolverse o seleccionarse la Tesorería efectiva. Por defecto, una autorización de Tesorería habilitará a operar obligaciones de proveedores de la empresa; límites por sucursal, proveedor, monto o tipo de obligación serán políticas futuras si resultan necesarias. Caja diaria, caja chica, bancos, cheques y otros fondos son posibles orígenes futuros, no un modelo ya diseñado.

El modelo futuro de usuarios prevé una sucursal por defecto y varias sucursales autorizadas. La sucursal activa será un contexto operativo por defecto, no un filtro global obligatorio: cada proceso decidirá si la usa, la ignora o permite otra sucursal autorizada. El acceso desde WinDev podrá heredar una sucursal inicial; el acceso web podrá usar la predeterminada o una selección autorizada. Nada de este bloque está implementado todavía.

---

## Infraestructura independiente de gestionCompras_API

`gestionCompras_API` es una aplicación independiente y administra su propia configuración de infraestructura. `gestionVentas` puede ejecutarse en PCs individuales y la API puede ejecutarse en un servidor; cada aplicación debe resolver de forma independiente cómo localizar HFSQL.

La API dispone de `STConfigGestionComprasAPI`, `leerConfiguracionGestionComprasAPI()`, `escribirLog()` e `InicializarConexionSistema()`. La conexión principal `ConexionBD_GestionVtas` se abre directamente desde la API. Las ubicaciones operativas comprobadas son:

```text
C:\SES\gestionCompras_API\configGestionComprasAPI.ini
C:\SES\gestionCompras_API\gestionCompras_API.log
```

No se documentan passwords ni valores sensibles.

El paquete activo ya no depende de `HFConexion`, `COL_ProcedimientosHFConexion`, `cConexionSistema`, `gConexion` ni `iniciarGroupWare`. Persisten residuos del IDE en `.env` y `.cpl`; no son dependencias de ejecución, no deben borrarse manualmente y podrán regenerarse mediante los mecanismos normales de WinDev.

La inicialización general abre únicamente la conexión HFSQL principal. `CSGroupWare` se abre localmente cuando un endpoint lo necesita y se cierra al liberar los recursos de la solicitud; no queda como conexión persistente.

La infraestructura de vinculación implementada utiliza `GPU_User.UserID → GPU_WebUser.IDExternal → ID de usuario SES`. El modelo de usuarios SES ya existe en `SES_GLOBAL`; la vinculación operativa y sus flujos administrativos continúan pendientes.

---

## Integración Node ↔ WinDev

La integración de comprobantes de compra está **finalizada, implementada y validada**. El flujo unifica la actualización selectiva de costos y la actualización global de stock mediante un único endpoint WinDev y un solo `operacionID` UUID compartido con PostgreSQL.

Se encuentran implementados:

- endpoint único `POST /apicompras/comprobantes/actualizar-articulos-stock`;
- protocolo idempotente sin repetición automática del POST;
- transacción PostgreSQL con rollback completo ante `ERROR` definitivo;
- estados persistibles `NO_REQUIERE`, `PENDIENTE` y `APLICADA`;
- persistencia `PENDIENTE` exclusivamente cuando el resultado es incierto;
- reconciliación al pulsar `+ Nuevo comprobante` y `Volver a verificar`;
- consultas de reconciliación exclusivamente mediante GET y con el mismo UUID;
- eliminación transaccional ante `ERROR` o `NO_ENCONTRADA` confirmados;
- bloqueo preventivo de nuevas altas mientras persista un pendiente;
- diálogo operativo con las acciones `Cerrar` y `Volver a verificar`;
- pruebas automatizadas y pruebas manuales integrales validadas.

El protocolo transaccional y de reconciliación descrito corresponde a comprobantes. Remitos conserva su flujo específico y no debe considerarse implementado con exactamente el mismo mecanismo.

Pendientes detectados el 30/11/2026, sin resolver:

- **Remitos:** si no se puede confirmar la actualización de stock, el remito se elimina aunque HFSQL pudiera haberla aplicado (registrarlo de nuevo podría duplicar el stock). Además, la respuesta de WinDev de ese flujo no se conserva en el log persistente de integración.
- **Notas internas:** su numeración es automática, por lo que un reintento después de un resultado incierto (por ejemplo, un corte de red) no lo detiene el control de duplicados.
- **Pantalla Comprobantes (microobjetivos 1 a 4 cerrados el 24/12/2026).** Tiene las pestañas **Facturas y notas** y **Remitos**; la de Remitos muestra los confirmados con stock actualizado, con consulta individual (9 en `compras_dev`; el documento original sólo se probó con datos simulados). El listado empresarial tiene filtros, ordenamiento, paginación y aviso independiente de pendientes. **Ver** abre la consulta de sólo lectura y **Volver al listado** conserva los criterios y la página. La validación real incluyó una factura con artículos, una factura simplificada y una nota interna. Se verificó el desglose de ICL e IDC debajo del Impuesto interno y se ocultó el período fiscal de las notas internas. La reconciliación parcial del listado se probó con datos simulados. Los comprobantes con documento asociado ofrecen la pestaña **Documento original**, disponible también con el OCR deshabilitado. La opción «Documentos de Compras» se muestra ahora como **Importación de comprobantes**. [Documento 04](../01-Backend/04-Compras-Especificacion-Funcional.md#consulta-de-comprobantes-registrados).

Limitaciones conocidas de la integración del circuito operativo con la bandeja (etapas A y B, 01/12/2026; el estado definitivo y los pendientes están en «Consolidación del circuito operativo»; lo siguiente es el registro de esas etapas):

- **Exclusividad entre operadores (etapa B, implementada el 01/12/2026):** Review V2, «Eliminar», «Procesar» y los circuitos históricos toman o validan la reserva de la factura; las pruebas reales con dos operadores superaron la exclusividad en Preparación y en Laboratorio IA histórico. `SES_RESERVA_DOCUMENTO_EXIGIDA=true` se activó el 01/12/2026 **sólo en el entorno local de desarrollo** (`backend/.env`, con Node reiniciado); no está activada en ningún otro entorno. Sigue sin verificarse en la aplicación real: peticiones autenticadas contra el backend operativo del puerto 3001 (los rechazos del servidor sin reserva se probaron con el guard y el `errorHandler` reales en un servidor aislado con reservas en memoria), validar visualmente las pantallas históricas con la exigencia activa La auditoría independiente de Codex concluyó favorablemente (ver la consolidación).
- **Bases migradas (resuelto el 01/12/2026):** `compras_dev` quedó al día con las 15 migraciones (se aplicaron `20261016000000_tributos_identidad_empresa`, `20261125000000_reserva_trabajo_documento` y `20261130000000_netos_fiscales_comprobante`), con respaldo previo y sin cambios en los datos existentes. La compatibilidad se verificó sólo con lecturas; falta la prueba desde la aplicación. `SES_RESERVA_DOCUMENTO_EXIGIDA` quedó activada el 01/12/2026 en el entorno local de desarrollo (ver el punto anterior).
- **Pantallas históricas:** una ejecución operativa posterior sigue desplazando a las anteriores en ellas. Un documento confirmado en el Laboratorio 2 histórico y procesado después en el circuito nuevo se lleva a la Revisión nueva.
- **Confirmación documental única:** proveedor, tipo y total en PostgreSQL son compartidos; confirmar una ejecución experimental sobre el mismo documento puede sobrescribirlos.
- **Vinculaciones compartidas:** cambiar un artículo desde una pantalla experimental desactualiza la interpretación operativa.
- **Verificación:** el aislamiento por familia se probó con el servicio real y datos ficticios, no en el navegador ni con datos reales.

Todas las llamadas Node → WinDev comparten un control de concurrencia por origen WinDev (2 en curso por proceso por defecto, `WINDEV_MAX_CONEXIONES`) y reintentan sólo GET/HEAD ante el rechazo por saturación de conexiones del Webmaster. Con varias instancias Node contra el mismo WinDev, la suma de cupos no debe superar 2. El detalle está en [Integración Node–WinDev](../01-Backend/05-Integracion-Node-WinDev.md).

### Disponibilidad de servicios

El subsistema de verificación de disponibilidad se encuentra completamente implementado y forma parte de la arquitectura operativa mediante dos endpoints exclusivamente de consulta:

```text
GET /api/status
GET /api/status/windev
```

`GET /api/status` verifica la disponibilidad de SES Compras API (Node) y la conectividad con PostgreSQL. `GET /api/status/windev` consulta Gestión Ventas API y permite diferenciar si el servicio responde y si HFSQL se encuentra disponible. Ninguno de estos endpoints ejecuta lógica de negocio.

El frontend ejecuta ambas verificaciones antes de iniciar la reconciliación. El flujo vigente de Nuevo Comprobante es:

```text
Usuario
    ↓
Nuevo Comprobante
    ↓
GET /api/status
    ↓
GET /api/status/windev
    ↓
si ambos servicios están disponibles
    ↓
GET /api/comprobantes/reconciliar-pendientes
    ↓
apertura del formulario
```

`GET /api/status` verifica SES Compras API y PostgreSQL. `GET /api/status/windev` verifica Gestión Ventas API y HFSQL. La reconciliación sólo comienza cuando ambos servicios se encuentran disponibles.

Si alguna dependencia no está disponible o su estado no puede verificarse, el flujo se interrumpe antes de ejecutar la reconciliación y el operador recibe un mensaje específico. De esta forma se distinguen SES Compras API, PostgreSQL, Gestión Ventas API y HFSQL, y una caída de Node ya no se presenta como un problema de Gestión Ventas.

La reconciliación de operaciones pendientes continúa siendo un mecanismo independiente y no fue reemplazada por los endpoints de estado.
