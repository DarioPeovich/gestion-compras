# 14. SES Tesorería y Orden de Pago — Diseño funcional

**Estado (27/12/2026):** modelo base y movimientos de Tesorería, primer microobjetivo de Orden de Pago directa, anticipos a proveedores, aplicación de notas de crédito y primer recorte del frontend de Tesorería **cerrados en desarrollo** (secciones 18 a 23). Los alcances siguientes requieren autorización aparte.

Es el documento responsable del diseño de Tesorería y Orden de Pago. El [Roadmap](../00-Proyecto/Roadmap.md#etapa-5) conserva sólo su efecto sobre etapas y prioridades; el relevamiento de Gestión Ventas está en el [documento 05, sección 20](05-Integracion-Node-WinDev.md#20-relevamiento-de-gestión-ventas-para-ses-tesorería-26122026).

| Marca | Significado |
| --- | --- |
| **Acordado** (secciones 1 a 7) | Decisión consensuada con el propietario |
| **Propuesta / idea futura** (sección 8) | No es un requisito |
| **Pendiente** (sección 9) | Falta decidir |
| **Tensión** (sección 10) | Puntos que se contradicen o pueden interpretarse de dos maneras |
| **Hallazgo comprobado** (sección 11) | Verificado en el código; describe lo que hay, no decide qué hacer |
| **Propuesta de la revisión** (secciones 13 y 14) | Revisión arquitectónica independiente; **pendiente** salvo lo que se marque como aprobado o reemplazado |
| **Microobjetivo** (sección 15) | Recorte de implementación con su estado |

Las precisiones del propietario posteriores a la revisión del 27/12/2026 se incorporaron a las secciones 3, 5 y 7, y forman parte de lo acordado. La Cuenta Corriente calculada (sección 3.1) se aprobó después, también el 27/12/2026.

---

## 1. Alcance y conceptos (acordado)

- Se diseña Orden de Pago y Tesorería **antes** de completar la consulta de Cuenta Corriente.
- SES desarrolla una **Tesorería operativa real**: cuentas financieras, saldos iniciales, ingresos, egresos, transferencias internas, pagos, consultas de movimientos y administración de cheques.
- Orientada a pequeñas empresas: controles sencillos y trazabilidad, **sin circuitos jerárquicos de aprobación** ni un módulo complejo de auditoría.

| Concepto | Qué expresa |
| --- | --- |
| Medio de pago | Con qué se paga (efectivo, transferencia, cheque) |
| Cuenta financiera | Dónde están los fondos (una caja, una cuenta bancaria) |
| Movimiento de fondos | Entrada, salida o traspaso de dinero o valores |
| Movimiento de Cuenta Corriente | Variación de la deuda o el saldo con un tercero |

## 2. Tesorerías, cuentas y accesos (acordado)

- Una empresa admite **una o varias Tesorerías**; la estructura y las autorizaciones determinan si opera centralizada, distribuida o mixta, sin un indicador global.
- Se crean **automáticamente** una **Tesorería General** y su **Caja General en ARS** mediante la inicialización existente por empresa, tanto para empresas nuevas como existentes. No se agrega un parámetro de habilitación. Crear ambas entidades no registra fondos iniciales.
- Tesorería, Sucursal, Usuario, puesto operativo y Caja son conceptos distintos. Una Tesorería puede asociarse opcionalmente a una Sucursal, sin relación 1:1.
- Cada **cuenta financiera** tiene **una única Tesorería responsable** y su propia **moneda**; inicialmente sólo **ARS**. No es obligatorio que cada Tesorería tenga una cuenta bancaria.
- El administrador de la empresa designa al **tesorero responsable** y autoriza a los **operadores**. La misma persona puede cumplir ambas funciones.
- Se reutiliza el UUID de `SesUsuario`. El backend valida que la persona pertenezca a la empresa. Se conservan los usuarios y roles de SES.
- Un usuario puede estar autorizado a cero, una o varias Tesorerías. Con una puede resolverse automáticamente; con varias elige la efectiva; sin ninguna puede operar Compras según sus permisos, pero no operar Tesorería.
- Por defecto, una autorización habilita pagar obligaciones de todos los proveedores de la empresa. Restringir por sucursal, proveedor, monto o tipo queda para políticas futuras.
- La **sucursal del operador no determina** la Tesorería que paga.
- **Confeccionar** y **ejecutar** órdenes de pago son **permisos independientes**.

## 3. Saldos, movimientos e inicialización (acordado)

- Los saldos se **calculan desde los movimientos**; un saldo acumulado no es fuente de verdad. En Cuenta Corriente los movimientos se calculan (3.1); en Tesorería se persisten.
- Las correcciones se hacen por **reversión**, con **trazabilidad**.
- Una transferencia interna confirmada conserva el total de fondos: disminuye una cuenta y aumenta otra por el mismo importe. La sección 19 detalla la propuesta para las transferencias pendientes de recepción.
- El control de **saldo insuficiente se diferencia según el tipo de cuenta financiera** (precisión del 27/12/2026). Las reglas para caja y banco se detallan en la propuesta de la sección 19.
- Las cajas de Tesorería tienen **saldos continuos**, sin apertura ni cierre diario obligatorio. Los arqueos son controles independientes.
- La puesta en marcha se hace con **saldos reales** por cuenta e **inventario de cheques**. No se toman como existencia real los totales ni la cartera históricos de Gestión Ventas.
- Para comenzar **no se exige reconstruir cupones históricos**.
- Los **datos históricos de notas internas no se modifican automáticamente** (precisión del 27/12/2026).

### 3.1 Cuenta Corriente calculada (acordado, 27/12/2026)

- Los **movimientos y el saldo general** de Cuenta Corriente se obtienen **directamente de las operaciones originales** (comprobantes y pagos), con una **consulta centralizada en un servicio del backend**. No se usa una vista SQL ni una tabla persistente de movimientos derivados.
- Se reutilizan `compras_comprobantes`, `compras_pagos`, `compras_pagos_medios` y `compras_cc_aplicaciones`.
- Las **notas de débito y crédito internas** integran la Cuenta Corriente según su efecto sobre la deuda.
- Se **excluyen** los comprobantes pendientes de confirmación con Gestión Ventas y los que no afectan Cuenta Corriente.
- Los **saldos individuales** se siguen almacenando en comprobantes y pagos.
- Se garantizan **tres controles**: (1) saldo general calculado desde las operaciones originales; (2) saldo neto de comprobantes y pagos pendientes; (3) saldo de cada documento consistente con sus aplicaciones vigentes.
- `saldo_acumulado` no es fuente de verdad.
- **Anulaciones y reversiones** preservan el historial y su **fecha efectiva**.
- Los **movimientos propios de Tesorería sí se persisten**, y los saldos de sus cuentas financieras se calculan desde ellos.
- `compras_cc_movimientos` se retiró del esquema y de `compras_dev` el 27/12/2026 (sección 16). Un rollback a código que use la tabla requiere recuperar también un esquema compatible.

**Contexto de desarrollo (27/12/2026):** SES Compras no está en producción. No se diagnostican ni diseñan procedimientos de regularización, recuperación o compatibilidad para datos históricos de prueba. Si los datos de desarrollo condicionan el diseño o las pruebas, se usan bases descartables o se reinicializan **con autorización expresa del propietario**.

## 4. Orden de Pago (acordado)

### 4.1 Modalidades

- Dos modalidades parametrizables por empresa: **pago directo** (predeterminada) y **pago diferido**.
- Ambas se diseñan desde el comienzo; se implementa **primero el pago directo**.
- En el pago diferido, **Administración** determina proveedor, comprobantes e importes, sin necesitar autorización de Tesorería; **Tesorería** determina medios y origen de los fondos. La Tesorería efectiva se fija **al ejecutar**.
- Una orden **pendiente no afecta** Cuenta Corriente ni Tesorería.
- Las órdenes pendientes generan una **reserva administrativa** de los importes incluidos (ver 10, T1).
- La orden persiste su **Tesorería** (`tesoreria_id`); no se infiere sólo del puesto, la sucursal o el usuario.

### 4.2 Imputaciones, anticipos y notas de crédito

- Imputaciones **parciales o totales** sobre comprobantes.
- Admite **anticipos**, **saldos a favor** y **múltiples medios de pago**.
- Cada comprobante y cada pago tiene un **saldo individual**, controlado contra el **saldo general calculado** de Cuenta Corriente.
- Las **notas de crédito se aplican directamente**, sin emitir una orden de pago de importe cero.
- El diseño del primer microobjetivo de anticipos se detalla en la sección 21.

### 4.3 Retenciones

- **Manuales y parametrizables**, **deshabilitadas por defecto**, reutilizando la estructura conceptual de tributos.

### 4.4 Facturas y vencimiento

- **Todas las facturas** siguen el mismo circuito de registración y posterior pago, cualquiera sea su condición comercial. La compra de contado no tiene un circuito propio.
- En compras de contado, el **vencimiento predeterminado** es la **fecha de registración**, modificable por el operador.

### 4.5 Medios contemplados

Efectivo, transferencias, cheques propios, cheques de terceros, ECHEQ, billeteras y tarjetas (cuáles integran el primer alcance está pendiente).

## 5. Cheques (acordado)

- La **cartera de cheques en PostgreSQL** es la **fuente de verdad**. No debe haber carteras paralelas con autoridad sobre los mismos valores.
- Se contemplan cheques **físicos** y **ECHEQ**.
- Para los valores recibidos se diferencian **ingreso informado**, **recepción confirmada** y **disponibilidad efectiva**.
- En cheques propios se distinguen **emisión**, **fecha prevista de pago** y **débito efectivo**.
- Un cheque propio **cancela la deuda al entregarse al proveedor** y **afecta la cuenta bancaria al debitarse** (precisión del 27/12/2026; resuelve P1).
- **Agenda diaria** de cheques propios pendientes de débito **hasta el último vencimiento**, independiente del saldo bancario.
- **Control de vencidos no debitados**, **sin bajas automáticas**.
- Un cheque **rechazado no anula** la orden de pago original. La nota de débito interna y el seguimiento posterior son una evolución (sección 8).
- La **reversión de una Orden de Pago** y el **rechazo posterior de un cheque** son operaciones distintas y no deben confundirse (precisión del 27/12/2026): la primera deshace la orden; el segundo no la anula.

## 6. Posición de Tesorería (acordado)

Consulta por **cuenta financiera**, individual o consolidada según autorizaciones, que diferencia dinero y valores y muestra:

- saldo registrado;
- valores disponibles;
- valores pendientes;
- compromisos.

Las definiciones exactas de cada columna están pendientes (sección 9, P3).

## 7. Integración con Gestión Ventas (acordado)

La operatoria que motiva estos criterios está en el [documento 05, sección 20.5](05-Integracion-Node-WinDev.md#205-relevamiento-funcional-adicional-informado-por-el-propietario-26122026).

- **Gestión Ventas debe seguir funcionando sin Internet.**
- La **integración automática** con Gestión Ventas podrá abordarse **después de validar Tesorería con ingresos manuales** (precisión del 27/12/2026).
- **Cierre de caja** y **control definitivo del arqueo** son momentos distintos. El control definitivo es el punto natural de transferencia de la recaudación **en efectivo** a Tesorería, donde se registran el **dinero realmente recibido** y las **diferencias**.
- **Tarjetas y pasarelas:** se conserva el ingreso **agrupado** por lotes o totales, sin exigir cupones individuales.
- La **recepción de fondos se parametriza por sucursal**, sin parametrización adicional por puesto de ventas. No contradice la sección 2: una cosa es dónde se reciben los fondos y otra qué Tesorería paga.

## 8. Propuestas e ideas futuras (no acordadas)

| Tema | Estado |
| --- | --- |
| SES Tesorería como módulo transversal compartido por Compras y Ventas | Propuesta pendiente |
| Sincronización diferida Gestión Ventas–SES | Propuesta pendiente de validación técnica |
| Importación de extractos bancarios y de pasarelas | Evolución pendiente |
| Conciliación automática | Evolución pendiente |
| Registración individual de cupones como modalidad opcional | Evolución pendiente |
| Proyección financiera con saldos y compromisos futuros | Evolución pendiente |
| Nota de débito interna y seguimiento de cheques rechazados | Evolución a contemplar |
| Tratamiento de anulaciones y reemplazos de cheques | Pendiente de diseño |
| Integración de SES Ventas con pasarelas de pago | Idea futura |
| Numeración de órdenes de pago con el esquema de FORM Administrativo | Propuesta a confirmar |

**Previsión para pasarelas** (idea futura; no se diseñan APIs): permitir que coexistan los cobros por totales con operaciones electrónicas individuales; prever **origen**, **referencia externa**, **pasarela**, **cuenta de destino** y **estado de acreditación**; y evitar duplicar un cobro que llegue por la integración y por el cierre de caja.

## 9. Decisiones pendientes de consenso

Las secciones 13 y 14 sugieren respuestas a varios de estos puntos. Siguen pendientes mientras no se acuerden.

**Condicionan el modelo de datos**

- **P1. Cheque propio — RESUELTO (27/12/2026):** cancela la deuda al entregarse y afecta la cuenta bancaria al debitarse (sección 5). Queda por definir el tratamiento de un cheque emitido y todavía no entregado.
- **P2. Cheque de terceros:** qué estados tiene, cómo se entrega o endosa en un pago y cómo se deposita.
- **P3. Posición:** qué suma cada columna. En particular, si un ingreso informado sin confirmar integra algún saldo y si el cheque propio pendiente es compromiso o ya está descontado.
- **P4. Cartera y Ventas sin Internet:** qué autoridad tiene un cheque registrado en Gestión Ventas antes de llegar a PostgreSQL, y qué pasa si después se anula el recibo.
- **P5. Saldos individuales — RESUELTO (27/12/2026):** se almacenan en comprobantes y pagos, con los controles de 3.1.
- **P6. Retenciones** (Ganancias, IIBB, IVA u otras): si alguna empresa es agente de retención; si integran el total cancelado de la orden junto con los medios de pago, y en qué momento se registran.

**Operación**

- **P7.** Anulación o reversión de una orden de pago ejecutada y sus efectos sobre aplicaciones, cheques y movimientos.
- **P8.** Arqueo de Tesorería, tratamiento de **faltantes y sobrantes** y quién realiza el control definitivo de las cajas de Ventas.
- **P9.** Inicialización de fondos: la sección 19.2 propone cómo registrar la fecha de corte y el responsable de la carga. Es un paso posterior a la creación de Tesorería General y Caja General e independiente de los saldos de proveedores.
- **P10. Creación automática — RESUELTO:** se reutiliza la inicialización por empresa, para empresas nuevas y existentes, sin registrar fondos. Véanse las secciones 2 y 18.
- **P11. Permisos — RESUELTO para pago directo:** confirmar requiere los permisos de confección y ejecución y la autorización vigente en la Tesorería elegida. El pago diferido se tratará aparte. Véase la sección 20.2.
- **P12.** Cómo se determina que una compra es de contado.
- **P13.** Si las cuentas y movimientos deben ser independientes de Compras y proveedores para que los use Ventas.

**Alcance**

- **P14.** Qué parte integra la primera versión comercial, en qué orden, y qué medios de pago incluye.
- **P15.** Caja chica, conciliación y control de cheques **para evitar ingresos duplicados** desde Gestión Ventas.
- **P16.** Cómo se registran en Tesorería los ingresos, dado que las cobranzas quedan en Gestión Ventas.

## 10. Contradicciones y tensiones detectadas

| N.º | Tensión | Lectura sugerida (no acordada) |
| --- | --- | --- |
| T1 | «Una orden pendiente no afecta Cuenta Corriente ni Tesorería» frente a la **reserva** de importes | La reserva no cambia saldos; sólo impide comprometer dos veces el mismo comprobante. Falta decidir qué pasa si una nota de crédito reduce un importe reservado |
| T2 | Los saldos se calculan desde movimientos, pero hay **saldos individuales** almacenados en `compras_comprobantes.saldo` y `compras_pagos.saldo` | **RESUELTA (3.1):** se mantienen almacenados y se controlan contra las operaciones originales y las aplicaciones |
| T3 | Un cheque rechazado **no anula** la orden, y la nota de débito interna y su seguimiento quedan como evolución | La nota de débito interna registrada a mano ya restituye la deuda, porque integra la Cuenta Corriente (3.1). La automatización sigue como evolución |
| T4 | **PostgreSQL** es la fuente de verdad de la cartera, pero Gestión Ventas recibe cheques **sin Internet** | El registro de Ventas es un «ingreso informado» hasta la recepción confirmada |
| T5 | La [Etapa 5 del Roadmap](../00-Proyecto/Roadmap.md#etapa-5) fija para la primera versión «la Tesorería necesaria para pagar» (22/12), alcance que la Tesorería operativa (25/12) reemplazó | Definir P14 y actualizar esa línea |
| T6 | El **vencimiento de contado** predeterminado en la fecha de registración requiere identificar el contado, y el comprobante no tiene ese dato | Ver P12 |

## 11. Situación actual del código (verificada el 27/12/2026)

- Existen en el esquema `compras_pagos`, `compras_pagos_medios` y `compras_cc_aplicaciones`. Su uso operativo para pagos está por desarrollar.
- La estructura de `compras_cc_aplicaciones` permite relacionar una nota de crédito con una factura sin requerir un pago. La integridad estructural quedó validada en la sección 17.
- `compras_pagos` no tiene Tesorería, estado ni moneda; el medio es un texto.
- El alta de comprobantes graba el `saldo` individual. El saldo progresivo se calcula en el servicio de Cuenta Corriente.
- El alta manual exige vencimiento en las facturas y no admite uno anterior a la emisión.
- El proveedor tiene `condicion_pago` (texto libre) y `dias_pago`.
- El modelo base ya incluye Tesorerías, cuentas financieras y operadores (sección 18). El esquema de cheques sigue pendiente.

### 11.1 Hallazgos de la revisión independiente (comprobados, 27/12/2026)

H1, H3 y H4 describen el mecanismo persistente anterior, reemplazado por el cálculo de la sección 3.1. La sustitución se validó en la sección 15 y la tabla se retiró en la sección 16.
H2 describe el esquema anterior a A2. La sección 17 registra su resolución.

Verificados por lectura de código, esquema y migraciones. **No** se ejecutaron pruebas ni se consultaron bases de datos.

| N.º | Hallazgo | Evidencia |
| --- | --- | --- |
| H1 | El alta graba `saldo = total` en todos los comprobantes, pero crea el movimiento de Cuenta Corriente **sólo para los fiscales**: las notas internas no lo generan | `backend/src/controllers/comprobantes.controller.js`, cabecera (`saldo: totalCalc`) y `if (esFiscal)` (línea 920) |
| H2 | `compras_cc_aplicaciones` sólo tiene claves foráneas a pago y proveedor. No las tiene a factura, nota de crédito ni nota de débito, ni se encontraron restricciones sobre origen único, destino único o importe positivo. No se encontró código que use la tabla | `backend/prisma/migrations/20260817000000_baseline_compras/migration.sql` (desde la línea 452) |
| H3 | `saldo_acumulado` se calcula leyendo el último movimiento del proveedor, sin bloqueo de esa lectura | `comprobantes.controller.js`, líneas 921 a 939 |
| H4 | `compras_cc_movimientos` exige `comprobante_id` o `pago_id`: no admite un saldo inicial suelto | Restricción `chk_cc_mov_origen`, misma migración |
| H5 | `operacion_id` lo genera el servidor en cada pedido: no detecta un reenvío. El riesgo ya figuraba para el alta documental | `comprobantes.controller.js` (línea 641); [documento 04](04-Compras-Especificacion-Funcional.md), «Riesgo técnico pendiente» |
| H6 | La regla que excluye de Órdenes de Pago y Tesorería los comprobantes pendientes de confirmación ya está **acordada** (23/12), y este documento no la recogía. El listado de comprobantes ya la aplica | [Documento 05](05-Integracion-Node-WinDev.md#efectos-administrativos-de-los-comprobantes-pendientes-de-confirmación); `backend/src/services/listadoComprobantesService.js` |
| H7 | El catálogo de tipos ya incluye «Orden de Pago» (`OrdPago`, id 13) y existe un servicio de numeración interna | Misma migración; `backend/src/services/numeracionInternaService.js` |
| H8 | El usuario tiene un único `rol`; los permisos granulares siguen pendientes | `backend/prisma/global/schema.prisma`, `SesUsuario`; [Estado Actual](../00-Proyecto/Estado-Actual.md) |

## 12. Decisiones reemplazadas (antecedente)

- **REEMPLAZADO (25/12/2026):** el alcance «Tesorería mínima necesaria para pagar» (24/12) por la Tesorería operativa.
- **REEMPLAZADO (27/12/2026):** «la ubicación de la cartera de cheques queda por evaluar» (24/12) por la cartera en PostgreSQL como fuente de verdad.
- **REEMPLAZADO (27/12/2026):** la inicialización con saldos e inventario pasó de propuesta (26/12) a decisión.
- **REEMPLAZADO (27/12/2026):** la persistencia de movimientos derivados en `compras_cc_movimientos`, por la Cuenta Corriente calculada (3.1).
- **REEMPLAZADO (27/12/2026):** las propuestas A1 («que las notas internas generen movimiento; las históricas quedan sin tratar») y A5 en lo relativo a `saldo_acumulado`, por la misma decisión.

## 13. Revisión arquitectónica independiente (27/12/2026): propuestas pendientes

Las propuestas siguen pendientes de aprobación salvo donde se indica otro estado. Donde una propuesta se apoya en una decisión de las secciones 1 a 7, rige la decisión.

### A. A resolver antes de implementar

| N.º | Tema | Propuesta | Base |
| --- | --- | --- | --- |
| A1 | **Notas internas en Cuenta Corriente** | **REEMPLAZADA (3.1):** no generan movimientos; las incluye la consulta. Sigue pendiente, como idea de P9, usar una nota interna por factura pendiente para cargar saldos iniciales de proveedores | H1, H4 |
| A2 | **Integridad de las imputaciones** | **Cerrada en desarrollo (sección 17).** Se repusieron las claves foráneas y se exige un único origen, un único destino e importe positivo y finito | H2 |
| A3 | **Comprobantes pendientes de Gestión Ventas** | Excluirlos de la selección de pagos e imputaciones, reutilizando el filtro del listado | H6 (la regla ya está acordada) |
| A4 | **Pagos duplicados** | Identificador generado al abrir la orden, con restricción única; ante un reenvío, devolver el pago ya registrado | H5 |
| A5 | **Saldos y concurrencia** | **Aprobado en 3.1:** saldos individuales almacenados y tres controles; `saldo_acumulado` deja de usarse. **Pendiente:** actualizar el saldo en la misma transacción que la imputación y sólo si alcanza | H3 |
| A6 | **Cheques propios** | Regla **acordada** (sección 5). Propuesta: tratar el cheque entregado y no debitado como compromiso, y mostrar en la Posición saldo, cheques pendientes y diferencia (P3) | Sección 5 |
| A7 | **Anulación de la Orden de Pago** (P7) | Incluirla en la primera versión: revertir movimientos, restituir saldos y devolver a cartera el cheque de terceros. Impedirla si el cheque propio ya se debitó o el anticipo ya se aplicó. No es el circuito de cheque rechazado | Sección 5 |
| A8 | **Independencia y ubicación** (P13) | Cuentas y movimientos sin dependencia de proveedores, en la **misma base PostgreSQL de la empresa y el mismo backend**, para conservar una sola transacción | — |

El pago no requiere llamar a WinDev, por lo que puede resolverse en una sola transacción PostgreSQL.

### B. Recomendaciones no bloqueantes

| Tema | Recomendación |
| --- | --- |
| Varias Tesorerías | El modelo las admite (sección 2); resolver automáticamente y ocultar el selector cuando hay una sola. La operación con varias puede validarse después |
| Permisos | Empezar con una lista de operadores por Tesorería. El permiso de confección separado cobra uso con el pago diferido (H8) |
| Reserva (T1) | Deducirla de las órdenes pendientes y revalidar al ejecutar, sin una entidad propia |
| Saldo insuficiente por tipo de cuenta | Caja de efectivo: impedir. Cuenta bancaria: advertir y pedir confirmación. Cartera: impedir entregar un cheque que no esté en ella. La emisión de un cheque propio no depende del saldo bancario |
| Cheques de terceros (P2) | En cartera, entregado, depositado, acreditado, rechazado y anulado |
| ECHEQ | El mismo cheque con un campo de formato, sin circuito propio |
| Medios | Billetera como cuenta financiera; dejar la tarjeta de crédito fuera del primer alcance, porque genera otra deuda |
| Contado (P12) | No modelarlo como circuito. Debe respetarse 4.4; verificar antes si `dias_pago = 0` significa contado o dato no informado |
| Notas de crédito | Permitir aplicarlas también desde la pantalla de pago |
| Numeración | Reutilizar el tipo `OrdPago` y la numeración interna, creando el formulario por empresa (H7) |
| Centavos | Dos decimales en pagos y una regla para los residuos, ya que los totales admiten seis |
| Retenciones (P6) | Se mantiene 4.3. Confirmar si un cliente inicial es agente de retención, porque condiciona el orden |
| Ingresos desde Ventas | Guardar origen y referencia externa con unicidad; integrar por sucursal desde una fecha de corte. Falta definir cuándo pasan a Tesorería los cheques recibidos: 7 sólo trata el efectivo |

## 14. Alcance mínimo y orden de desarrollo sugeridos

**Estado: PROPUESTA PENDIENTE (P14).** No es un alcance aprobado ni modifica el [Roadmap](../00-Proyecto/Roadmap.md#etapa-5).

**Alcance mínimo sugerido:** cajas y cuentas bancarias en pesos; ingresos, egresos y transferencias manuales; pago directo con efectivo, transferencia, cheque propio y cheque de terceros; imputaciones parciales, anticipos, notas de crédito y anulación; posición simple y agenda de cheques.

**Modelo sugerido:** ampliar las tablas de pagos y agregar Tesorerías, operadores, cuentas financieras, movimientos y cheques.

| Paso | Contenido | Criterio de finalización |
| --- | --- | --- |
| 1 | Base de Cuenta Corriente: cálculo desde las operaciones (sección 15), integridad de imputaciones (A2), exclusión de pendientes (A3) y saldos (A5) | Los tres controles de 3.1 coinciden |
| 2 | Tesorería básica: cuentas, saldos iniciales y movimientos manuales | Una caja y un banco reflejan los saldos reales |
| 3 | Pago directo con efectivo y transferencia, anticipos y anulación | Pagar, reenviar y anular no duplica ni descuadra |
| 4 | Consulta de Cuenta Corriente y aplicación de saldos a favor | Se explica el saldo de cualquier proveedor |
| 5 | Cheques propios y agenda | Entrega y débito impactan por separado |
| 6 | Cheques de terceros | Un cheque no puede entregarse dos veces |
| 7 | Libro IVA y resto del alcance comercial | Según el Roadmap |
| 8 | Pago diferido e integración automática con Ventas | Etapas posteriores |

El paso 1 adelanta sólo la base de integridad: la consulta de Cuenta Corriente sigue después del pago, como se acordó el 24/12/2026.

## 15. Primer microobjetivo: Cuenta Corriente calculada

**Estado: CERRADO EN DESARROLLO (27/12/2026).** Aprobado, implementado y validado por el propietario. El alcance es el que describe esta sección; lo demás sigue sin autorización. Resultados en [Resultados de las pruebas](#resultados-de-las-pruebas-27122026).

**Objetivo funcional.** El saldo y los movimientos de Cuenta Corriente de un proveedor salen de los comprobantes y pagos, incluidas las notas internas, y el alta deja de grabar movimientos derivados.

**Cambios necesarios**

1. Crear un servicio de Cuenta Corriente, de sólo lectura, que para un proveedor devuelva:
   - los movimientos ordenados por fecha, registración e identificador, con débito, crédito y saldo progresivo;
   - el saldo general (control 1) y el saldo neto de saldos individuales (control 2), leídos de forma consistente.
2. Reglas del cálculo: comprobantes `CONFIRMADO` con integración `APLICADA` o `NO_REQUIERE`, reutilizando el criterio del listado; signo según `produce` del tipo (`D` débito, `C` crédito), nunca según `factor`, porque el remito también vale 1; se excluye el tipo `OrdPago`; los pagos de `compras_pagos` son créditos.
3. En el alta, dejar de leer e insertar `compras_cc_movimientos`. El borrado durante la reconciliación se conserva hasta que se elimine la tabla.

**Archivos afectados**

| Archivo | Cambio |
| --- | --- |
| `backend/src/services/cuentaCorrienteService.js` | Nuevo |
| `backend/src/controllers/comprobantes.controller.js` | Quitar el bloque de Cuenta Corriente del alta |
| `backend/src/services/listadoComprobantesService.js` | Exportar el criterio de comprobantes definitivos |
| `backend/tests/cuentaCorriente.test.mjs` | Nuevo |
| Pruebas `blindajeEvaluadorRegistro`, `comprobantesMultiempresa`, `contingenciaReview`, `destinosTributariosEmpresa`, `laboratorio2RevisionConfirmada` y `consolidacionE2EPostgresReal` | Dejar de esperar el movimiento persistido |
| Documentación (05, Estado Actual, CHANGELOG, flujo de Nuevo Comprobante) | Después de validar |

Sin cambios en el esquema Prisma, las migraciones ni el frontend; `precisionEconomicaSchema` no cambia.

**Pruebas proporcionales.** Con PostgreSQL real descartable, como en el listado:

- Factura, nota de crédito, débito y las dos notas internas: signo, saldo y orden correctos.
- Un comprobante pendiente no aparece, y aparece al pasar a `APLICADA`.
- Un pago cargado directamente en la base resta completo; un tipo sin efecto no interviene.
- Dos proveedores no se mezclan, y las sumas conservan seis decimales.
- Ejecutar las pruebas afectadas y comparar con las fallas previas conocidas.

**Criterios de aceptación**

- Después de un alta real en una base descartable, el saldo del servicio incluye el comprobante y los controles 1 y 2 coinciden.
- El alta no agrega filas en `compras_cc_movimientos` y ningún código la lee.
- No aparecen fallas nuevas en las pruebas ejecutadas.

**Límites.** No incluye: endpoint ni pantalla de Cuenta Corriente; pagos, anticipos, aplicaciones ni anulaciones (la anulación agregará estado y fecha efectiva junto con la Orden de Pago, y entonces se amplía la consulta); el control 3, que requiere las aplicaciones y su integridad (A2); eliminar la tabla o migraciones; cambios en datos; ni Tesorería.

### Resultados de las pruebas (27/12/2026)

PostgreSQL local con bases descartables, eliminadas al terminar; Gestión Ventas simulada.

| Ejecución | Resultado |
| --- | --- |
| `cuentaCorriente.test.mjs` (`SES_CTACTE_PG_REAL=1`) | 5 de 5 |
| Línea base previa, con PostgreSQL: listado y recorrido integral | 24 de 24 |
| Pruebas afectadas y la nueva, con PostgreSQL, después del cambio | 171 pruebas: 154 aprobadas, 17 fallidas, 0 omitidas |

Las 17 fallas son **preexistentes**: tienen los mismos nombres que en la línea base tomada antes de modificar el código. Por decisión del propietario no se corrigen en este microobjetivo.

| Fallas | Prueba | Causa observada |
| --- | --- | --- |
| 6 | `blindajeEvaluadorRegistro` | El operador simulado no informa `login` ni `windevUserId`; el alta responde 401 |
| 6 | `destinosTributariosEmpresa` | La misma |
| 3 | `laboratorio2RevisionConfirmada` | La misma |
| 1 | `contingenciaReview` (archivo completo) | Importa `frontend/src/services/packCompraArticulo.js`, que no existe |
| 1 | `comprobantesMultiempresa`, aislamiento PostgreSQL real | La base local `ses_compras_baseline_test` tiene el esquema atrasado |

Agregando temporalmente el operador, los tres primeros archivos pasaron 44 de 44; luego se restauraron. El ajuste de `contingenciaReview` sólo tiene verificada la sintaxis.

**Pendiente para la Orden de Pago.** El servicio toma hoy todas las filas de `compras_pagos`. Cuando los pagos tengan estados, deberá contar **exclusivamente los pagos ejecutados**.

**Continuación.** El retiro de la tabla y de su borrado en la reconciliación se cerró en la sección 16.

## 16. Retiro de `compras_cc_movimientos`

**Cerrado y validado en desarrollo el 27/12/2026.** La migración empresarial `20261227000000_retiro_compras_cc_movimientos` ejecuta `DROP TABLE "compras_cc_movimientos"` con el comportamiento restrictivo de PostgreSQL. Se retiraron el modelo Prisma, sus relaciones inversas y la limpieza de la tabla en la reconciliación. La desvinculación del documento y el borrado del comprobante pendiente siguen en una sola transacción. Cuenta Corriente conserva el cálculo desde comprobantes y pagos, incluidas las notas internas, y los saldos individuales.

**Validación de Claude Code en bases descartables.** Probó tanto la cadena completa en una base nueva como la transición desde una base con una fila derivada. En la transición verificó la conservación de las demás filas y del resultado de Cuenta Corriente. Con Gestión Ventas simulada, `APLICADA` y la respuesta incierta conservaron el comprobante. `ERROR` y `NO_ENCONTRADA` confirmados lo eliminaron y el documento vinculado volvió a `PENDIENTE`. Los escenarios de coexistencia aditiva mantienen la cadena anterior al retiro y un cliente empresarial compatible con el binario histórico.

La corrida final de Claude Code dio 155 pruebas aprobadas y las 17 fallas preexistentes de la sección 15, sin omisiones. El recorrido integral pasó 14 de 14 en las dos corridas completas posteriores a un agotamiento de tiempo ocasional en coexistencia. Las suites de Central, actualización y traslado quedaron sin ejecutar. Codex validó el esquema Prisma y repitió siete pruebas focalizadas de reconciliación y precisión, todas aprobadas.

**Aplicación local autorizada.** Codex respaldó `compras_dev` en `compras_dev-antes-retiro-cc-20261227152428885.dump` y verificó la lectura completa del archivo. Detuvo el backend, aplicó únicamente la migración de retiro y confirmó la ausencia de la tabla. Coincidieron los recuentos de comprobantes, pagos y aplicaciones y las sumas de los saldos individuales de comprobantes y pagos antes y después. El backend reinició con el código actualizado y `npm run dev:check` pasó. La reconciliación posterior al retiro se ejercitó en la base descartable con Gestión Ventas simulada.

La aplicación se limitó a `compras_dev`. El retiro requiere coordinar el código y el esquema porque el backend anterior todavía consulta la tabla al reconciliar.

## 17. Integridad de `compras_cc_aplicaciones` (A2)

**Cerrada y validada en desarrollo el 27/12/2026.** La migración empresarial `20261227001000_integridad_cc_aplicaciones` agrega tres claves foráneas a comprobantes (nota de crédito, factura y nota de débito), sin borrado ni actualización en cascada. Otras tres restricciones exigen exactamente un origen (pago o nota de crédito), un destino (factura o nota de débito) e importe positivo y finito. Se conservaron las claves foráneas existentes y la precisión `DECIMAL(19,6)`. Las seis restricciones se agregan en un solo `ALTER TABLE`.

**Pruebas de Claude Code en bases descartables.** La cadena completa admitió las cuatro combinaciones de origen y destino, incluidas aplicaciones parciales, y rechazó las referencias inexistentes, el borrado de comprobantes referenciados y los valores inválidos. Al actualizar una base con aplicaciones válidas, las filas quedaron idénticas. Al actualizar una base con una fila incompatible, PostgreSQL rechazó la migración sin modificar filas ni dejar restricciones parciales. La corrida focalizada registró 158 pruebas aprobadas y las 17 fallas preexistentes de la sección 15, sin omisiones. Las suites de Central, actualización y traslado quedaron sin ejecutar.

**Aplicación local autorizada.** Codex respaldó `compras_dev` en `compras_dev_pre_A2_2026-12-27T15-39-59-990Z.dump` y verificó la lectura completa del archivo con `pg_restore`. Prisma aplicó únicamente A2 en esa base. Codex confirmó el fin de la migración en el registro de Prisma y las seis restricciones activas y validadas en PostgreSQL. La tabla tenía cero filas antes y después.

Las reglas operativas de tipo y estado del comprobante, coincidencia de proveedor y disponibilidad de saldo corresponden al futuro registro de aplicaciones. El modelo base de Tesorería se trata en la sección 18.

## 18. Modelo base de Tesorería

**Estado:** modelo aprobado, implementado y **validado en desarrollo el 27/12/2026**. El primer alcance comprende Tesorerías, cuentas financieras, operadores y su inicialización por empresa.

### 18.1 Entidades y relaciones

Las tres entidades residen en la base PostgreSQL de la empresa. Se mantiene el aislamiento por base y el backend actual. Las cuentas financieras y las autorizaciones dependen de Tesorería. La cuenta identifica dónde están los fondos y, por sí sola, no identifica un medio de pago.

```mermaid
erDiagram
    TESORERIA ||--o{ CUENTA_FINANCIERA : administra
    TESORERIA ||--o{ OPERADOR_AUTORIZADO : habilita
    SES_USUARIO ||..o{ OPERADOR_AUTORIZADO : identifica
    SES_USUARIO |o..o{ TESORERIA : responde_por
```

| Entidad | Campos principales | Restricciones |
| --- | --- | --- |
| **Tesorería** | Identificador, nombre, referencia opcional a sucursal, UUID del responsable opcional durante la configuración y clave de sistema opcional. | Nombre obligatorio. Una sucursal puede asociarse a varias Tesorerías. La clave de sistema, si existe, es única en la base y distingue a Tesorería General aunque cambie su nombre. |
| **Cuenta financiera** | Identificador, Tesorería, nombre, tipo, moneda y clave de sistema opcional. | Tesorería obligatoria mediante clave foránea. Nombre obligatorio. Tipos iniciales: caja y banco. Moneda inicial: ARS. La clave de sistema, si existe, es única en la base y permite identificar a Caja General. |
| **Operador autorizado** | Tesorería y UUID de `SesUsuario`. | Clave compuesta por Tesorería y usuario, con clave foránea a Tesorería. Cada persona puede estar autorizada en varias Tesorerías, una vez por cada una. |

El responsable y los operadores referencian a `SesUsuario` en `ses_global` mediante su UUID, sin clave foránea entre bases. Al asignarlos, el backend valida que el usuario exista, esté activo y pertenezca a la empresa. La sucursal utiliza el identificador numérico del catálogo empresarial. El backend valida su formato y la asignación se guarda sin consultar Gestión Ventas.

El rol `ADMIN_EMPRESA` de SES administra las Tesorerías, sus cuentas, las designaciones y las autorizaciones de su empresa mediante `/api/tesorerias`. Durante la configuración una Tesorería puede existir sin responsable. Si el responsable también va a operar, se registra su autorización explícita. De una cuenta existente se puede cambiar el nombre. La baja de Tesorerías y cuentas queda fuera del alcance. Al diseñar los movimientos se deberá comprobar el acceso vigente del operador y que haya un responsable activo. Los permisos de confección y ejecución se tratarán al diseñar la Orden de Pago.

### 18.2 Inicialización por empresa

La migración empresarial `20261227002000_tesoreria_base` crea las tres tablas. El comando existente `parametros:inicializar` y la actualización desde Central usan el mismo procedimiento para crear Tesorería General y Caja General ARS después de migrar. Identifica los registros por `TESORERIA_GENERAL` y `CAJA_GENERAL`, crea los faltantes en una transacción y conserva la configuración al repetir la ejecución. El modo de verificación es de sólo lectura. La creación no registra fondos ni asigna responsables u operadores.

### 18.3 Validación del cierre

**Claude Code en bases descartables.** Probó la cadena completa y la transición desde el esquema anterior, la verificación sin escritura y la inicialización repetible que conserva la configuración. Probó también que el acceso de administración se limite a la empresa, que se rechacen usuarios inactivos y ajenos, y que la misma persona pueda ser responsable y operadora con una autorización única por Tesorería. La corrida focalizada informó 194 pruebas aprobadas y las 17 fallas preexistentes de la sección 15. Las suites de Central y actualización informaron 49 pruebas aprobadas. Codex revisó el alcance y las pruebas, validó el esquema Prisma y ejecutó 16 pruebas de parámetros, todas aprobadas.

**Aplicación local autorizada.** Codex respaldó `compras_dev` en `compras_dev_pre_tesoreria_base_2026-12-27T18-04-47-976Z.dump` y verificó su lectura completa con `pg_restore`. Aplicó únicamente la migración del modelo base. Antes de inicializar, la verificación detectó los dos registros faltantes y dejó vacías las tres tablas. La primera ejecución creó Tesorería General y su Caja General en ARS. La segunda no creó registros y la verificación final no informó faltantes. No se registraron fondos, responsables ni operadores. Se comprobó que los comprobantes, pagos, medios, aplicaciones y parámetros quedaron iguales.

El microobjetivo de movimientos y su validación se detallan en la sección 19.

## 19. Movimientos de Tesorería

**Estado:** cerrado en desarrollo el 27/12/2026. Las operaciones y la concurrencia se verificaron en bases descartables. En `compras_dev` se aplicó y verificó la migración, como se detalla en la sección 19.6.

### 19.1 Alcance y entidades

Saldos iniciales, ingresos y egresos manuales, transferencias internas inmediatas o pendientes de recepción y sus correcciones, para cajas y cuentas bancarias en ARS. Se reutilizan las cuentas, las Tesorerías y las autorizaciones de la sección 18. Las operaciones de una empresa quedan en su base PostgreSQL.

| Entidad del diseño | Datos mínimos y propósito |
| --- | --- |
| **Movimiento** | Cuenta financiera, clase (saldo inicial, ingreso, egreso, transferencia o reversión), sentido, importe decimal, fecha efectiva, momento de registro, UUID del operador y concepto. Referencia a la transferencia o al movimiento original cuando corresponda. |
| **Transferencia** | Origen, destino, importe, estado y datos del envío y del cierre (fecha efectiva y operador de cada acto). Una transferencia relaciona sus movimientos. |

Cada operación que registra movimientos guarda una identidad estable, reutilizada al reintentar la misma solicitud. Si una operación genera varios movimientos, todos quedan vinculados al mismo acto.

El saldo de la cuenta se calcula sumando los movimientos registrados según su sentido. El importe es positivo y finito. Sólo una apertura explícita en cero y su reversión admiten importe cero. El saldo inicial bancario negativo se representa con sentido de egreso y confirmación expresa. Las operaciones manuales en ARS usan aritmética decimal exacta y admiten hasta dos decimales. Los residuos de futuras imputaciones de pagos corresponden a Orden de Pago. Los movimientos registrados conservan sus datos. Las correcciones se registran con movimientos inversos y un motivo.

### 19.2 Saldos iniciales e ingresos y egresos

- Un operador autorizado registra el saldo real de cada cuenta a una fecha de corte explícita, antes de su primera operación. Hay un solo saldo inicial vigente por cuenta. Una cuenta verificada sin fondos se abre explícitamente en cero. La creación automática de cuentas no abre saldos.
- El saldo inicial se registra como el primer movimiento. Para corregirlo, el operador informa el saldo correcto a la fecha de corte. Antes de operar, la fecha informada es la nueva fecha de corte y se registran la reversión y el reemplazo juntos. Una apertura en cero puede corregirse del mismo modo, sin impacto monetario de su reversión. Después de operar, la fecha informada corresponde al ingreso o egreso compensatorio por la diferencia. La compensación queda vinculada a la apertura y puede revertirse como un ingreso o egreso manual. Se conservan la apertura y la fecha de corte originales.
- Cada ingreso o egreso manual registra el importe real y su motivo. Se admiten fechas efectivas desde la apertura, sin inserciones anteriores al último movimiento efectivo de la cuenta. Las fechas futuras se comparan con la fecha local del servidor. Para la misma cuenta y fecha efectiva, el historial se ordena por el identificador asignado al insertar bajo el bloqueo de la cuenta. La carga no reconstruye históricos ni cambia la deuda de proveedores.
- Toda salida de caja, incluida una salida al revertir, debe dejar saldo suficiente. En banco se advierte el saldo resultante negativo y se exige confirmación explícita. Si no se confirma, no se registra la salida. Antes de guardar se vuelve a calcular el saldo con las operaciones ya confirmadas.

### 19.3 Transferencias internas

Las cuentas deben ser distintas, estar inicializadas y pertenecer a la misma empresa. Origen y destino pueden pertenecer a la misma Tesorería o a distintas. Los registros representan hechos efectivos. Una transferencia prevista sin salida de fondos todavía no entra en este circuito.

| Acto | Efecto | Estado resultante |
| --- | --- | --- |
| **Confirmar entrega inmediata** | Registra juntos una salida de origen y una entrada en destino por el mismo importe. | Recibida |
| **Registrar envío** | Registra la salida efectiva en origen. El importe queda en tránsito hasta resolverse. | Pendiente de recepción |
| **Confirmar recepción** | Acredita en destino el importe completo que ya salió de origen. | Recibida |
| **Confirmar devolución** | Acredita en origen el importe completo efectivamente devuelto. | Devuelta |
| **Revertir una recibida** | Registra juntos una salida en el destino original y una entrada en el origen original, con motivo y referencia a los movimientos que compensa. Aplica el control de saldo a la cuenta que ahora entrega. | Revertida |

Recepción y devolución son mutuamente excluyentes y cada una se confirma una sola vez. La fecha efectiva de cualquiera de las dos debe ser igual o posterior a la fecha efectiva del envío. Una comunicación de rechazo, una demora o un error al registrar la recepción no devuelven fondos a origen. Se mantiene pendiente hasta su recepción o devolución efectiva. La reversión sólo procede desde recibida y es por el total. No se permite revertir por separado un movimiento de transferencia.

El importe en tránsito se obtiene de las transferencias enviadas que todavía están pendientes y no integra el saldo disponible de ninguna cuenta. La consulta de saldos devuelve las cuentas autorizadas y el tránsito en el que una de esas cuentas es origen o destino. Ese importe corresponde al alcance del operador. Se conserva la fecha efectiva de cada paso para explicar cuándo salió de origen, cuándo ingresó en destino o cuándo regresó.

| Ejemplo con una transferencia de $20.000 | Caja origen | Banco destino | En tránsito | Total |
| --- | ---: | ---: | ---: | ---: |
| Antes del envío | $100.000 | $50.000 | $0 | $150.000 |
| Enviada | $80.000 | $50.000 | $20.000 | $150.000 |
| Recibida | $80.000 | $70.000 | $0 | $150.000 |
| Si se revierte la transferencia recibida | $100.000 | $50.000 | $0 | $150.000 |

Si en lugar de recibirla se confirma su devolución, la caja vuelve a $100.000, el banco permanece en $50.000 y el importe en tránsito vuelve a cero.

### 19.4 Permisos y consistencia

- El backend valida que el operador esté activo y autorizado en la Tesorería de la cuenta y que haya un responsable activo. El envío y la devolución requieren autorización en origen. La recepción requiere autorización en destino. La transferencia inmediata y la reversión de una recibida requieren autorización en ambas Tesorerías. El rol de administración por sí solo no concede permiso para mover fondos.
- Cada acto confirma en una sola transacción PostgreSQL los movimientos y el cambio de estado que correspondan. Las escrituras se serializan por cuenta antes de leer y validar el saldo y se toman las cuentas involucradas en orden de identificador. Así, dos operaciones simultáneas no consumen el mismo saldo de caja.
- Dentro de la transacción, recepción, devolución y reversión bloquean primero el registro de la transferencia y después las cuentas afectadas en un orden estable. Una vez obtenidos los bloqueos, comprueban de nuevo el estado y los saldos que correspondan. Si una respuesta se pierde, un reintento con la misma identidad y los mismos datos devuelve el resultado ya registrado sin duplicar el efecto. Reutilizar la identidad con datos incompatibles se rechaza. Cada envío pendiente admite una sola resolución y cada hecho reversible admite una sola reversión.
- Para recuperar un resultado guardado se exige que el operador siga activo y autorizado en las Tesorerías del acto. El responsable activo se comprueba al ejecutar movimientos. Un rechazo deja libre la identidad de la operación, que puede reintentarse con la confirmación de descubierto cuando corresponda.

### 19.5 Casos para la revisión acotada

1. **Doble confirmación:** dos intentos de recepción sobre la misma transferencia deben producir una sola entrada, incluso si se pierde la primera respuesta. Recepción y devolución simultáneas deben resolver una sola vez el importe.
2. **Egresos simultáneos de caja:** con $100.000, dos salidas de $70.000 no pueden confirmarse ambas. La caja queda en $30.000 si una se confirma.
3. **Devolución de una pendiente:** el saldo de origen sólo se repone al registrar la devolución efectiva. Destino no recibe un crédito y el dinero deja de figurar en tránsito.
4. **Reversión de una recibida:** se aplican los dos efectos o ninguno. Si el destino original es caja y ya no tiene fondos suficientes, se rechaza la reversión completa.

Recepciones parciales, diferencias, comisiones, arqueos, cheques, Posición de Tesorería, Orden de Pago e integración con Gestión Ventas quedan fuera del alcance.

### 19.6 Validación y cierre

**Claude Code en bases descartables.** Probó la migración en una instalación nueva y desde el esquema anterior, así como aperturas, permisos, saldos, tránsito y reversiones. Las pruebas con conexiones independientes verificaron que una doble recepción acredite una sola vez, que recepción y devolución no puedan resolver el mismo envío y que sólo se confirme uno de dos egresos de $70.000 sobre una caja de $100.000. La última corrida informó **19 de 19 pruebas aprobadas** (14 de movimientos y 5 del modelo base), incluidas las pruebas focalizadas de pérdida de autorización al reintentar, orden del historial bajo concurrencia y rechazo de `NaN` en PostgreSQL. La prueba de orden también pasó con el código anterior. Antes de esos ajustes, la corrida focalizada ampliada informó 205 aprobadas y las 17 fallas preexistentes. Las suites de Central y actualización informaron 49 aprobadas. Esas suites ampliadas no se repitieron tras los tres ajustes.

**Aplicación local autorizada.** Codex respaldó `compras_dev` en `compras_dev_pre_tesoreria_movimientos_2026-12-27T18-35-15-760Z.dump` y verificó su lectura completa con `pg_restore`. Aplicó únicamente la migración `20261227003000_tesoreria_movimientos`. Prisma confirmó que no quedaban migraciones pendientes. Las tablas de operaciones, transferencias y movimientos quedaron vacías. PostgreSQL informó como validadas las dos restricciones de importe que excluyen `NaN`. Se verificó que las Tesorerías y cuentas preexistentes conservaron sus datos. Los recorridos operativos se probaron en bases descartables.

## 20. Orden de Pago directa

**Estado:** primer microobjetivo aprobado y cerrado en desarrollo el 27/12/2026. La operación por backend se validó en bases descartables. En `compras_dev` se aplicó y verificó la migración (sección 20.7).

### 20.1 Alcance y datos

Un operador paga total o parcialmente una factura definitiva de un proveedor, con un único medio y desde una única cuenta financiera inicializada en ARS. Puede usar efectivo desde caja o registrar una transferencia bancaria ya realizada con su referencia obligatoria. SES registra el egreso hacia el proveedor. El pago admite una anulación total con trazabilidad. La validación inicial se hace por backend.

La API `/api/ordenes-pago` permite administrar permisos, consultar y preparar facturas elegibles, confirmar y anular. Reutiliza `compras_pagos` para la orden, `compras_pagos_medios` para el medio, la cuenta y la referencia, y `compras_cc_aplicaciones` para la imputación. La orden conserva proveedor, Tesorería efectiva, número, importe, estado, fecha efectiva, identidad del acto y vínculo con la aplicación y el movimiento de Tesorería. El operador se registra por UUID de `SesUsuario`. La migración permite omitir el identificador entero en los pagos y sus aplicaciones sin cambiar los registros anteriores.

En el pago directo, la preparación todavía no genera una orden persistida, una reserva, un número ni efectos sobre saldos. Una confirmación válida crea la orden ejecutada. El pago diferido conservará la separación de la sección 4.1 y tendrá su propio diseño de persistencia y reservas.

### 20.2 Permisos

- El administrador de empresa concede por separado los permisos de **confeccionar** y **ejecutar** órdenes a usuarios activos de su empresa. La asignación se guarda por UUID de usuario en la base empresarial. Se reutilizan los roles de SES y las autorizaciones por Tesorería existentes.
- Confeccionar permite consultar y preparar la orden con las facturas elegibles de la empresa. Para confirmar un pago directo, el mismo usuario necesita ambos permisos, autorización vigente en la Tesorería de la cuenta y un responsable activo en esa Tesorería. Si tiene varias Tesorerías autorizadas, elige la efectiva. El responsable y el administrador no obtienen esos permisos por el cargo.
- Para anular se exige permiso de ejecución, autorización vigente en la Tesorería original y un responsable activo. Consultar el resultado de un reintento requiere validar los permisos vigentes correspondientes y la autorización en esa Tesorería. Recuperar el resultado guardado no ejecuta nuevamente el acto.

### 20.3 Numeración

Se usa una serie administrativa por empresa en `compras_formularios`, con tipo `OrdPago` y `puesto_emision_id = NULL`. El formulario activo define el prefijo y el contador. Todas las Tesorerías de la empresa usan esa serie para este recorte. La orden conserva el formulario, el prefijo y el número asignado.

El servicio existente de numeración interna bloquea el formulario y asigna el siguiente número dentro de la misma transacción que confirma el pago. Si falta el formulario activo o falla la operación, no se guarda el pago ni se consume numeración. Un reintento idéntico devuelve el número original. Una anulación conserva ese número y no lo libera. El número identifica la fila de pago. No se crea un segundo comprobante que registre el mismo crédito.

### 20.4 Centavos

- El importe de la orden, el medio, la aplicación y el egreso deben ser iguales. El pago se ingresa en ARS con hasta dos decimales y debe ser positivo y finito. La factura conserva su saldo exacto a seis decimales. Los cálculos usan aritmética decimal exacta.
- El importe máximo pagable es el saldo positivo truncado hacia abajo a dos decimales. Sobre `100.005001` se pueden pagar hasta `100.00`, dejando `0.005001` pendiente. Se informa el saldo exacto, el máximo pagable y el residuo. Si el saldo es menor que un centavo, se muestra que queda un residuo pendiente y no hay un importe positivo pagable en este circuito.
- Un pago es total sólo si deja el saldo exacto en cero. El residuo se conserva en Cuenta Corriente, sin anticipo, redondeo de la deuda ni ajuste automático. El tratamiento de esos residuos se consensuará aparte.

### 20.5 Confirmación y anulación

**Confirmar.** El backend comprueba que la factura sea definitiva, afecte Cuenta Corriente, pertenezca al proveedor y tenga saldo positivo. La fecha efectiva del pago debe ser igual o posterior a la de la factura y cumplir las fechas operativas de la cuenta. El backend verifica el medio, la cuenta, la Tesorería y la autorización del operador. Con la factura y la cuenta bloqueadas vuelve a leer los saldos, aplica el máximo pagable y reutiliza los controles de caja y banco de la sección 19. El bloqueo se toma primero sobre la factura y luego sobre la cuenta. Cuando el banco requiere confirmar un saldo negativo, la primera respuesta deja la operación sin registrar y el reintento vuelve a calcular el saldo.

Una única transacción empresarial registra número, orden ejecutada, medio, aplicación, disminución del saldo de factura y egreso. El saldo del pago queda en cero porque queda aplicado íntegramente. Dentro de la transacción se reutilizan el registro de movimientos y la identidad estable de Tesorería. Un reintento con identidad y datos iguales recupera el resultado guardado. La misma identidad con datos incompatibles se rechaza.

**Anular.** Para una orden ejecutada se registra una sola anulación total, con motivo, operador e identidad propios y fecha efectiva igual o posterior a la del pago. Se informa `DEVOLUCION_RECIBIDA` cuando el operador declara que recuperó el importe completo en la cuenta original, o `REGISTRO_ERRONEO` cuando se corrige un registro sin salida real. La anulación bloquea la orden antes de la factura y la cuenta. En una sola transacción se actualiza el estado, se registra la fecha en la aplicación conservada, se restituye el saldo de la factura y se vincula el movimiento inverso con el egreso. El egreso de una orden se revierte por esta vía. Un reintento no repite el efecto y una segunda anulación con otra identidad se rechaza.

En Cuenta Corriente, el pago disminuye la deuda en la fecha de ejecución y la anulación la restituye en su fecha efectiva. Se preservan ambos efectos históricos. El saldo individual de la factura refleja la aplicación vigente. La orden anulada no genera saldo a favor. La consulta general y los saldos individuales deben conciliar después de confirmar y después de anular.

### 20.6 Criterios de aceptación

- Pagar $60 de una factura de $100 deja $40 pendientes y reduce en $60 el saldo de la cuenta financiera. Un pago posterior por los $40 puede dejar la factura en cero. Un reintento no consume otro número ni crea otro egreso.
- Con una factura de $100, dos confirmaciones simultáneas por $70 no pueden aplicarse las dos. Un fallo al guardar el egreso no deja pago, aplicación ni numeración consumida.
- Anular el pago de $60 restituye ese importe a la factura y a la cuenta original, conserva el número y el historial, y mantiene el mismo resultado ante un reintento.
- Se rechazan una factura pendiente de confirmación, un importe que supere el máximo pagable y una confirmación sin alguno de los permisos requeridos. Se verifica el caso con residuo menor que un centavo.

La pantalla, la orden con varias facturas o medios, los anticipos, la aplicación de notas de crédito, las retenciones, los cheques y el pago diferido quedan para microobjetivos posteriores.

### 20.7 Validación y cierre

**Claude Code en bases descartables.** Probó la migración en una base nueva y desde el esquema anterior, la ejecución y anulación con conciliación entre Cuenta Corriente y Tesorería, la numeración, los permisos y el residuo subcentavo. Con conexiones independientes verificó que dos pagos de $70 sobre una factura de $100 confirmen sólo uno y que dos anulaciones simultáneas de la misma orden repongan ambos saldos una sola vez. Un fallo provocado al registrar el egreso dejó intactos el saldo y el contador. La última corrida dio **9 de 9 pruebas aprobadas** e incluyó el rechazo sin efectos de una fecha de pago anterior a la factura y la admisión de la misma fecha. Antes de esos dos ajustes, la corrida ampliada registró 215 aprobadas y las 17 fallas preexistentes. Central y actualización registraron 49 aprobadas. Las suites ampliadas no se repitieron tras los ajustes.

**Aplicación local autorizada.** Codex respaldó `compras_dev` en `compras_dev_pre_orden_pago_directa_2026-12-27T18-59-43-598Z.dump` y verificó la lectura completa con `pg_restore`. Aplicó únicamente `20261227004000_orden_pago_directa`. Prisma confirmó que no quedaban migraciones pendientes. Codex comprobó las columnas e índices nuevos y la conservación de los recuentos y saldos previos. No se crearon órdenes ni se asignaron permisos en la base de desarrollo.

**Puesta en uso.** Cada empresa necesita un FORM Administrativo activo de `OrdPago` y usuarios con los permisos correspondientes y autorización en la Tesorería efectiva. La configuración operativa y la validación en la interfaz quedan fuera de este cierre por backend.

## 21. Anticipos a proveedores

**Estado:** microobjetivo aprobado y cerrado en desarrollo por backend el 27/12/2026. El circuito se validó en bases descartables. En `compras_dev` se aplicó y verificó la migración (sección 21.7).

### 21.1 Emisión y datos

El anticipo es una Orden de Pago directa a un proveedor sin factura asociada al confirmar. Usa la misma serie de `OrdPago`, autorización, medio (efectivo o transferencia bancaria ya realizada), referencia y cuenta financiera que la sección 20. La misma transacción registra la orden ejecutada con su modalidad de anticipo, el medio y un egreso vinculado. El importe total se conserva y el saldo disponible inicial es igual al importe entregado. Preparar el anticipo no persiste la orden, consume numeración ni registra fondos.

La API `/api/ordenes-pago` permite consultar y preparar anticipos, emitirlos, aplicarlos y revertir sus aplicaciones. La anulación reutiliza la ruta de Orden de Pago. Para emitir se comprueba que el proveedor exista en la empresa, con el mismo criterio del pago directo.

Se reutiliza `compras_pagos` para identificar el anticipo y guardar su saldo disponible. La regla de saldo cero de la orden aplicada a una factura se conserva para esa modalidad. Un anticipo ejecutado admite un saldo entre cero y su importe total. Un anticipo anulado tiene saldo disponible cero. Se reutiliza `compras_cc_aplicaciones` para vincular el anticipo con la factura en cada acto. Cada aplicación guarda su importe, fecha efectiva, UUID del operador que la realizó e identidad de operación. La reversión conserva esos datos y registra su propia fecha, operador, motivo e identidad. La historia de pagos anteriores se conserva.

### 21.2 Aplicación

- El operador selecciona un anticipo ejecutado, con saldo disponible, y una factura definitiva con saldo pendiente del **mismo proveedor y empresa**. Se reutiliza el filtro de facturas que afectan Cuenta Corriente de la sección 20. Cada acto usa una sola factura. El remanente del anticipo puede aplicarse en un acto posterior a la misma factura o a otra del proveedor.
- La fecha efectiva de la aplicación debe ser igual o posterior a las fechas del anticipo y de la factura. Se admiten importes positivos y finitos con hasta dos decimales. El máximo aplicable es el menor entre el saldo del anticipo y el de la factura, truncado hacia abajo a centavos. Se conservan los saldos exactos y se informa cualquier residuo. Por ejemplo, si la factura tiene `60.005001` pendientes y el anticipo tiene `100.00` disponibles, se pueden aplicar `60.00` y quedan `0.005001` pendientes en la factura.
- En una transacción se bloquea primero el anticipo y luego la factura. Con ambos bloqueos se revalidan estado, proveedor, elegibilidad, fechas y saldos. Se inserta la aplicación y se disminuyen ambos saldos por el mismo importe. La aplicación no emite otra orden, no consume numeración y no mueve fondos.

### 21.3 Reversión de una aplicación

La reversión es por el importe íntegro de una aplicación vigente. El operador informa motivo y fecha efectiva igual o posterior a la aplicación. Se bloquean el anticipo y la factura en el mismo orden de la aplicación y se comprueba que la aplicación siga vigente y el anticipo siga ejecutado. En una transacción se marca la aplicación como revertida, sin borrarla, y se restituye el importe completo al saldo de la factura y al disponible del anticipo. La reversión no mueve fondos ni altera la numeración. Para corregir un importe parcial, se revierte la aplicación original y se registra una nueva por el importe correcto.

### 21.4 Anulación del anticipo

Sólo se admite anular un anticipo ejecutado que no tenga aplicaciones vigentes. Si está aplicado, aunque sea parcialmente, primero se revierten sus aplicaciones. La fecha efectiva de la anulación debe ser igual o posterior a la emisión y a las reversiones que dejaron libre el anticipo. También rigen las fechas operativas de la cuenta original.

Se reutiliza la anulación de la sección 20. Si hubo salida real, el operador declara la recuperación completa de los fondos en la cuenta original. Si se corrige un registro sin salida real, registra ese motivo. Bajo el bloqueo del anticipo se verifica que siga ejecutado y libre de aplicaciones, y se bloquea la cuenta para registrar la contrapartida. Una transacción marca la orden anulada, deja su saldo disponible en cero y vincula la reversión con el egreso original. Conserva el número, el importe original y la historia de aplicaciones y reversiones. La anulación no modifica el saldo de ninguna factura.

### 21.5 Permisos, reintentos e historial

- Emitir exige confeccionar y ejecutar, autorización en la Tesorería de la cuenta y responsable activo. Anular exige ejecutar, autorización en la Tesorería original y responsable activo. Para aplicar o revertir una aplicación se exige que el operador esté activo en la empresa y tenga permiso de confeccionar. Estos actos no requieren autorización en Tesorería porque no mueven fondos.
- Cada acto tiene una identidad estable. Un reintento con los mismos datos y permisos vigentes devuelve el resultado previo. Una reutilización con datos incompatibles se rechaza. Una aplicación sólo se revierte una vez. Si una aplicación y una anulación compiten, el bloqueo del anticipo permite que sólo se concrete el acto compatible con el estado verificado.
- Cuenta Corriente muestra el anticipo como crédito en su fecha de emisión y su anulación, si existe, como débito en la fecha efectiva. Las aplicaciones y sus reversiones se conservan en el historial de los documentos sin sumar otro débito o crédito al saldo general. El disponible de un anticipo ejecutado es el importe original menos las aplicaciones vigentes. La devolución restituye los fondos y elimina el saldo a favor disponible. Después de cada acto deben conciliar el saldo general, el neto de saldos individuales y los saldos de factura y anticipo con sus aplicaciones vigentes.

### 21.6 Criterios de aceptación

| Paso | Factura pendiente | Anticipo disponible | Deuda neta | Efecto acumulado en Tesorería |
| --- | ---: | ---: | ---: | ---: |
| Emitir un anticipo de $100, antes de registrar la factura | $0 | $100 | Saldo a favor de $100 | Egreso de $100 |
| Registrar una factura definitiva de $150 | $150 | $100 | $50 | Egreso de $100 |
| Aplicar $60 | $90 | $40 | $50 | Egreso de $100 |
| Revertir la aplicación | $150 | $100 | $50 | Egreso de $100 |
| Anular el anticipo tras recuperar los fondos | $150 | $0 | $150 | $0 neto |

Se verifica además la aplicación total, el tope por ambos saldos, el rechazo de una factura ajena o pendiente de confirmación, y la anulación rechazada con una aplicación vigente. Dos aplicaciones simultáneas no pueden consumir el mismo disponible. Se ejercitan dos reversiones simultáneas de una aplicación y una aplicación concurrente con la anulación del anticipo.

La validación inicial se hace por backend. La pantalla, las aplicaciones automáticas o a varias facturas en un acto, la combinación de anticipo y dinero nuevo, y el tratamiento de residuos quedan fuera de este recorte.

### 21.7 Validación y cierre

**Claude Code en bases descartables.** Probó la migración en una base nueva y desde el esquema anterior, y verificó que se conservaran un pago previo y una orden directa. El circuito de emisión, aplicación, reversión y anulación concilió los saldos en cada paso. Con conexiones independientes y espera comprobada en PostgreSQL, las pruebas verificaron dos aplicaciones sobre el mismo disponible, dos reversiones de una aplicación y la competencia entre aplicación y anulación en ambos órdenes de llegada. La corrida focalizada de anticipos, Orden de Pago, Cuenta Corriente, aplicaciones y Tesorería pasó **44 de 44 pruebas**, antes de los dos ajustes finales.

La última corrida de anticipos y Orden de Pago directa pasó **16 de 16 pruebas**. Incluyó pruebas SQL que rechazaron anticipos sin estado y reversiones de aplicaciones sin fecha válida, operador, motivo o identidad. También comprobó que sigan admitidos los pagos anteriores sin estado y la anulación del pago directo con sólo la fecha en la aplicación. Las suites generales y de Central no se ejecutaron en este microobjetivo.

**Aplicación local autorizada.** Codex respaldó `compras_dev` en `compras_dev_pre_anticipos_proveedores_2026-12-27T20-49-50-090Z.dump` y verificó la lectura completa con `pg_restore`. Aplicó únicamente `20261227005000_anticipos_proveedores`. Prisma confirmó que no quedaban migraciones pendientes. En PostgreSQL quedaron activas y validadas `compras_pagos_orden_check` y `compras_cc_aplicaciones_reversion_check`. No se registraron anticipos en la base de desarrollo.

## 22. Aplicación de notas de crédito a facturas

**Estado:** microobjetivo aprobado y cerrado en desarrollo el 27/12/2026. Se validó el circuito en bases descartables y se aplicó y verificó la migración en `compras_dev`.

- Se aplican notas de crédito fiscales e internas definitivas con crédito disponible a facturas definitivas con saldo pendiente, del mismo proveedor y empresa. Las aplicaciones son parciales o totales y usan la precisión exacta de los saldos (hasta seis decimales). La regla de centavos de pagos y anticipos no cambia.
- La fecha efectiva es igual o posterior a la de ambos documentos y no puede ser futura. Aplicar reduce los dos saldos; revertir restituye el importe íntegro y conserva la aplicación, con fecha, operador y motivo. El saldo general de Cuenta Corriente no cambia.
- Aplicar y revertir exigen usuario activo con permiso de confeccionar, sin autorización de Tesorería. No generan órdenes, movimientos, numeración ni cambios fiscales o de stock.
- En este cierre, el detalle de la nota de crédito permitía aplicar crédito a una factura, consultar su historial y efectuar la reversión individual con motivo. Al confirmar se informan los saldos revisados. Si cambiaron, el diálogo muestra los vigentes y pide revisar antes de confirmar. La vía de alta directa y su posible reutilización desde Cuenta Corriente quedan reemplazadas por el acuerdo de la sección 29.5. El historial y la reversión individual se conservan.
- Si se pierde la respuesta, el diálogo abierto conserva el pedido completo y su identidad. El reintento puede recuperar el resultado guardado sin duplicar la aplicación. El diálogo, el historial y la reversión usan las etiquetas del detalle.

### 22.1 Validación y cierre

**Claude Code en bases descartables.** Verificó la migración desde una base nueva y desde el esquema anterior. La corrida de backend ampliada pasó **53 de 53 pruebas**, incluidas la aplicación y reversión de `0.000004`, la conciliación de saldos y la concurrencia con conexiones independientes. En el navegador, con datos descartables y Gestión Ventas simulada, recorrió la aplicación desde el detalle, un conflicto de saldos, la reversión y el acceso a la factura.

**Ajustes finales.** Claude informó **6 de 6 pruebas de backend** y **23 de 23 de frontend**. Codex repitió las 23 pruebas de frontend, todas aprobadas. La prueba del diálogo simula una respuesta perdida después de guardar y verifica que el reintento reenvía el mismo pedido y recupera una sola aplicación. También se comprobó que `SALDOS_CAMBIARON` recarga los saldos y exige una nueva confirmación. El recorrido en navegador es anterior a los ajustes finales de reintento y etiquetas.

**Aplicación local autorizada.** Codex respaldó `compras_dev` en `compras_dev_pre_aplicacion_notas_credito_2026-12-27T21-16-49-840Z.dump` y verificó la lectura completa con `pg_restore`. Aplicó únicamente `20261227006000_aplicacion_notas_credito`. Prisma confirmó que no quedaban migraciones pendientes. PostgreSQL confirmó activa y validada la restricción de autoría por UUID para aplicaciones sin pago asociado. Se conservaron las aplicaciones, los saldos documentales y los recuentos de pagos y movimientos de Tesorería.

**Continuidad acordada.** El frontend general de Tesorería y pagos se priorizó tras este cierre. Su primer recorte se registra en la sección 23.

## 23. Frontend de Tesorería — primer microobjetivo

**Estado:** primer microobjetivo cerrado y validado funcionalmente en desarrollo el 27/12/2026. El alcance comprende configuración básica, cuentas financieras, saldo inicial e ingresos y egresos manuales.

### 23.1 Configuración y acceso

El menú principal incorpora **Tesorería**, que abre **Movimientos**. En el bloque de **Configuración** del menú, **Tesorería** da acceso a la pantalla administrativa para `ADMIN_EMPRESA`. Se reutilizan el menú y los componentes del Design System de SES Compras.

La configuración parte de la Tesorería General y la Caja General ARS que ya crea la inicialización empresarial. El administrador puede designar al responsable, autorizar o revocar operadores, agregar una cuenta de caja o banco en ARS y renombrar cuentas. Si una misma persona es responsable y operadora, se registran ambas asignaciones. Crear una cuenta no registra fondos. La autorización para operar se conserva según la sección 18.

### 23.2 Pantalla de Movimientos

Al ingresar se muestran **todas las cuentas autorizadas** en tarjetas seleccionables con nombre, tipo, moneda y saldo registrado. Se reutiliza `GET /api/movimientos-tesoreria/saldos`. Un saldo `null` se muestra como **Sin saldo inicial**. Una cuenta abierta en cero muestra **$ 0,00**. Con una sola Tesorería se muestra su nombre sin selector. Si hay varias autorizadas, el selector permite acotar la lista. La respuesta de saldos incluye `tesoreriaNombre` y conserva su filtro de autorizaciones. Las tarjetas muestran ARS, la única moneda de las cuentas de este recorte.

Al seleccionar una cuenta se muestra abajo su historial y las acciones que corresponden a esa cuenta. Si falta la apertura, se ofrece **Registrar saldo inicial**. En una cuenta abierta se ofrecen **Registrar ingreso** y **Registrar egreso**. La tabla muestra fecha, concepto, entrada, salida y **Saldo progresivo**. Este último se calcula por cuenta desde el historial, en orden ascendente de fecha efectiva e identificador. Cada fila conserva su saldo después del movimiento aunque el listado se muestre del más reciente al más antiguo. El cálculo usa aritmética decimal exacta. El saldo actual de la cuenta se toma de la API de saldos.

### 23.3 Saldo inicial y primeros movimientos

El diálogo **Registrar saldo inicial** identifica la cuenta y solicita fecha de corte e importe en ARS. El importe empieza vacío. Si la cuenta está vacía, el operador ingresa cero explícitamente. Se respetan las reglas vigentes de la sección 19.2: una caja no admite apertura negativa y un banco puede abrir con saldo negativo tras confirmación explícita. Al confirmar, se actualizan la lista de cuentas y el historial, conservando seleccionada la cuenta.

En ingresos y egresos se solicita fecha, importe y concepto. La caja con fondos insuficientes muestra el rechazo. Si el banco queda con saldo negativo, se muestra el saldo resultante devuelto por el backend y se pide confirmación. Se conserva la identidad de la operación al reintentar el mismo pedido tras una respuesta incierta o al confirmar el saldo negativo. Tras registrar el movimiento se actualizan los saldos y el historial.

Si una apertura queda sin respuesta y el operador cierra el diálogo, **Reintentar registro del saldo inicial** sigue disponible mientras exista el pedido pendiente, incluso si la cuenta ya figura abierta. Se reenvía el pedido original, incluida la confirmación de saldo negativo si correspondía. El pedido se conserva mientras se permanece en Movimientos. Si se recarga o abandona la pantalla, se consulta el historial antes de volver a registrar.

El recorrido de aceptación incluye designar al responsable, autorizar a un operador, agregar una cuenta bancaria, distinguir una cuenta sin apertura de una abierta en cero, registrar ingresos y egresos y comprobar el saldo progresivo. Se prueba además la apertura bancaria negativa con confirmación y el rechazo de una apertura negativa en caja.

Transferencias, reversiones y corrección de aperturas desde la interfaz, Órdenes de Pago y el tablero de Posición de Tesorería quedan para recortes posteriores.

### 23.4 Validación y cierre

**Claude Code en bases descartables.** Recorrió en navegador la designación del responsable, la autorización del operador, el alta de la cuenta bancaria, la apertura bancaria negativa con confirmación, el rechazo de un egreso en caja abierta en cero y el reintento de un ingreso tras perderse la respuesta. Informó **19 de 19 pruebas de backend**. Antes de los ajustes finales, la suite completa de frontend dio **1493 de 1495**. Las dos fallas informadas corresponden a `labo2PieEstructurado` y `mantenimientoEstado`, fuera de los archivos modificados.

**Ajustes finales.** Claude informó **9 de 9 pruebas focalizadas de frontend** y compilación correcta. Codex repitió las nueve, todas aprobadas. La prueba focalizada simula una apertura bancaria negativa confirmada cuya respuesta se pierde después de guardar. Reconsulta la cuenta ya abierta y comprueba que el reintento envíe el mismo pedido, que quede una sola apertura y que la acción desaparezca al recuperarse el resultado.

**Recorrido conjunto en desarrollo.** En Chrome, con la sesión de Dario en Puma 7 y 50, se designó a su usuario como responsable de Tesorería General y se lo autorizó como operador en un paso separado. Se creó **Banco prueba Tesorería**, en ARS, y se registraron una apertura explícita en cero, el ingreso **Ingreso de prueba DEV** de $200 y el egreso **Egreso de prueba DEV** de $50. Las tarjetas distinguieron **Caja General — Sin saldo inicial** de la cuenta abierta en **$ 0,00**. La cuenta de prueba quedó seleccionada y el historial mostró saldos progresivos de $0, $200 y $150, con saldo actual de $150. La configuración y esos registros de prueba quedaron en `compras_dev`. Este recorte reutilizó el esquema y las rutas existentes, con el nombre de Tesorería añadido a la respuesta de saldos.

## 24. Orden de Pago con varios débitos y créditos

**Estado:** primer microobjetivo de backend cerrado en desarrollo el 28/12/2026. El circuito se validó en bases descartables y el esquema se verificó en `compras_dev` tras aplicar la migración. La sección 20 conserva el alcance individual ya validado. La futura pantalla separará la selección de comprobantes de la carga del medio de pago.

### 24.1 Selección y preparación

- Se trabaja sobre un proveedor. Los **débitos** son facturas y notas de débito (fiscales e internas) definitivas con saldo. Los **créditos** son notas de crédito (fiscales e internas) definitivas con disponible y anticipos ejecutados con disponible. Se usa el mismo criterio de definitivos y de afectación a Cuenta Corriente.
- El operador indica un importe parcial o total por fila. La preparación es de sólo lectura y devuelve los cruces previstos, los totales, el neto, el saldo resultante de cada fila y la fecha mínima. Cada fila se identifica por tipo e identificador, también en los rechazos.
- Se rechazan documentos repetidos, ajenos o no elegibles, importes mayores que el saldo y créditos que superen a los débitos.

### 24.2 Distribución

- Primero se aplican los créditos elegidos y el dinero nuevo cubre lo que falte.
- Los débitos se cancelan del más antiguo al más nuevo por fecha de comprobante. A igual fecha, por identificador.
- Los créditos se consumen con el mismo orden por fecha. A igual fecha, las notas de crédito antes que los anticipos y después por identificador. El orden de llegada de las filas no influye.
- Se respetan exactamente los importes indicados. Los cruces de notas de crédito admiten hasta seis decimales. Los de anticipos, los de la orden y el neto deben ser exactos en centavos. Si no resultan así, se rechaza con `DISTRIBUCION_NO_REPRESENTABLE`: no se redondea, no se descartan residuos ni se cambian importes. No se prueban otros órdenes de distribución.

### 24.3 Confirmación

- Cada fila informa además el saldo revisado. Si alguno cambió, se responde `SALDOS_CAMBIARON` con los saldos vigentes de las filas afectadas.
- La fecha efectiva es única para el acto, no puede ser futura ni anterior a la de ningún documento elegido.
- Una sola transacción registra todo. Bloquea pagos, comprobantes, cuenta y formulario, en ese orden y por identificador, compatible con los circuitos individuales.
- **Neto positivo:** exige confeccionar y ejecutar, autorización en la Tesorería efectiva y responsable activo. Registra una orden con la serie `OrdPago`, un medio (efectivo desde caja o transferencia ya realizada desde banco, con referencia) y un egreso por el neto. Las aplicaciones cuyo origen es la orden suman ese importe. Rigen los controles de fondos, fecha y saldo bancario negativo.
- **Neto cero:** exige confeccionar. Registra sólo las aplicaciones, sin orden, numeración, cuenta ni movimientos.

### 24.4 Identidad y persistencia

El UUID del acto se registra una vez en el registro de operaciones, con tipo `CONFIRMACION_CONJUNTA`, y agrupa sus aplicaciones y la orden. La migración `20261227007000_confirmacion_conjunta` reemplaza las dos unicidades de `operacion_id` y `anulacion_operacion_id` en `compras_cc_aplicaciones` por índices comunes. No modifica datos y conserva claves foráneas y restricciones. `pago_id` sigue indicando el pago que aporta el crédito: la orden nueva o un anticipo.

Un reenvío con la misma identidad y los mismos datos devuelve el resultado guardado si los permisos siguen vigentes. Con otros datos se rechaza.

### 24.5 Anulación conjunta

- Se anula la confirmación completa, con motivo, fecha, operador e identidad propios. Se restituyen débitos y créditos y se conservan las aplicaciones como historial. Cada confirmación se anula una sola vez.
- Con orden, rigen las condiciones de la sección 20.5: tipo de anulación, permiso de ejecutar, Tesorería y cuenta originales, responsable activo y contrapartida del egreso. La orden conserva número e importe.
- Con neto cero, exige confeccionar y no toca Tesorería.

### 24.6 Contrato y compatibilidad

| Ruta bajo `/api/ordenes-pago` | Uso |
| --- | --- |
| `GET /confirmaciones/pendientes?proveedorId=` | Débitos y créditos disponibles |
| `POST /confirmaciones/preparacion` | Distribución prevista |
| `POST /confirmaciones` | Confirmación |
| `POST /confirmaciones/:operacionId/anulacion` | Anulación conjunta |

El pago directo, los anticipos, las notas de crédito y sus rutas individuales no cambian para actos individuales. Sobre una aplicación o una orden de una confirmación conjunta, las rutas individuales responden `ACTO_CONJUNTO` con el identificador de la confirmación, y el detalle de la nota de crédito la informa como no revertible. Un anticipo usado en una confirmación se libera anulando el conjunto y después admite su anulación individual.

**Criterios aprobados por Dario el 28/12/2026.** Se confirma el orden de créditos de 24.2, con prioridad para las notas de crédito sobre los anticipos cuando coinciden las fechas. Se confirma que las órdenes del conjunto se anulan mediante la ruta de la confirmación y que la ruta individual responde `ACTO_CONJUNTO`.

### 24.7 Validación y cierre

**Claude Code en bases descartables.** Siete pruebas propias cubren migración nueva y desde el esquema anterior con una aplicación existente, el circuito de $80.000 y $70.000 con nota de crédito, anticipo y nota de débito con selección parcial, neto cero, precisión, rechazos sin efectos, reenvíos y concurrencia con conexiones independientes. La corrida focalizada con Cuenta Corriente, aplicaciones, Orden de Pago, anticipos, notas de crédito y Tesorería pasó **57 de 57**. Central, actualización y parámetros pasaron **137 de 137**. La suite general del backend conserva fallas que también ocurren sin estos cambios.

**Revisión de Codex.** La corrida focalizada pasó **7 de 7** en PostgreSQL descartable, sin omitidas. Se comprobaron la conservación de aplicaciones en la transición de esquema, los seis decimales de las notas de crédito, los rechazos por precisión sin efectos, la competencia por saldos y la anulación conjunta con y sin egreso. Se verificó que las bases descartables se eliminaron.

**Aplicación local autorizada.** El 28/12/2026 Codex respaldó `compras_dev` en `compras_dev_pre_confirmacion_conjunta_2026-12-28T03-19-08-213Z.dump` y verificó su lectura completa con `pg_restore`. Aplicó únicamente `20261227007000_confirmacion_conjunta`. Prisma confirmó que no quedaban migraciones pendientes. PostgreSQL mostró los dos índices nuevos válidos y no únicos, la ausencia de las dos unicidades sustituidas y la conservación de las 15 restricciones verificadas, incluidas las claves foráneas y la identidad única del registro de operaciones. Las huellas y los recuentos de comprobantes, pagos, medios, aplicaciones, movimientos y operaciones de Tesorería coincidieron antes y después.

**Continuidad.** Los múltiples medios quedaron cerrados por backend en la sección 25. La selección y preparación desde la interfaz quedaron validadas en la sección 26. La registración de vencimientos y el pago diferido permanecen como microobjetivos separados.

## 25. Múltiples medios de pago en una Orden de Pago

**Estado:** microobjetivo cerrado por backend en desarrollo el 28/12/2026. El circuito operativo se validó en bases descartables y el esquema resultante se verificó en `compras_dev` tras aplicar la migración. El primer recorte de la interfaz se documenta en la sección 26.

### 25.1 Decisiones consensuadas

- El catálogo de medios de pago se define y versiona en código. La configuración de cada cuenta financiera habilita o deshabilita los medios compatibles del catálogo. El primer alcance comprende efectivo desde caja y transferencia bancaria desde banco, con referencia de la transferencia ya realizada.
- Se conservan las autorizaciones por Tesorería. Una Orden de Pago pertenece a una sola Tesorería y puede usar varios medios y cuentas financieras de esa misma Tesorería. Se conservan los permisos vigentes de confección y ejecución.
- En el segundo paso de la futura interfaz, **Agregar medio de pago** abre un selector filtrado por las cuentas autorizadas y habilitadas de la Tesorería elegida. Cada medio tiene su formulario. El neto cero conserva el circuito de la sección 24, sin medios ni egresos.
- Una única confirmación registra la orden, sus medios y todos sus efectos en Cuenta Corriente y Tesorería, en una sola transacción. Se conserva la identidad estable de la confirmación.

### 25.2 Aprobación y precisiones del propietario

Dario aprobó la adaptación mínima que esta sección proponía, con estas precisiones:

1. La transición habilita el medio compatible de las cuentas existentes. Después, el valor predeterminado sólo se aplica al crear una cuenta, incluida Caja General. Repetir la inicialización respeta la configuración del administrador, incluso si dejó la cuenta sin medios.
2. Cada egreso nuevo conserva su asociación con la fila exacta del medio y su cuenta de origen. La reversión conserva esos vínculos y referencia el egreso original.
3. Las órdenes anteriores siguen siendo anulables aunque el medio se haya deshabilitado. Sus movimientos conservan la trazabilidad por orden, cuenta y egreso original, sin reconstruir vínculos históricos con filas de medios.
4. Los fondos se verifican bajo bloqueo por la suma de todos los medios de una misma cuenta. El saldo bancario negativo se informa y se confirma por cuenta, y se recalcula al reintentar.

### 25.3 Contrato implementado

**Catálogo y habilitación.** `mediosPago.js` define `EFECTIVO` (caja) y `TRANSFERENCIA` (banco, con referencia). `compras_cuentas_medios_pago` guarda sólo las habilitaciones, con clave por cuenta y código. `ADMIN_EMPRESA` las administra con `PUT` y `DELETE` en `/api/tesorerias/:id/cuentas/:cuentaId/medios/:medio`, y cada cuenta informa `medios`. `GET /api/movimientos-tesoreria/saldos` informa los `medios` habilitados de las cuentas autorizadas. Todo pago nuevo valida la habilitación, incluidos el pago directo y el anticipo (`MEDIO_NO_HABILITADO`).

**Confirmación.** `POST /api/ordenes-pago/confirmaciones` admite `tesoreriaId` y `medios: [{ medio, cuentaId, importe, referencia }]`, o el contrato anterior de un solo medio (`cuentaId`, `medio`, `referencia`). No se aceptan ambos a la vez. Cada importe es positivo y exacto en centavos, y la suma iguala el neto (`MEDIOS_NO_COINCIDEN`). Con varios medios, las cuentas bancarias que quedan en negativo se informan juntas en `CONFIRMAR_SALDO_NEGATIVO` (`cuentas: [{ cuentaId, saldoResultante }]`) y se confirman en `confirmarSaldosNegativos: [cuentaId]`. El contrato de un medio conserva `confirmarSaldoNegativo`. La respuesta agrega `ordenPago.medios` y `pagoMedioId` en los movimientos. Con neto cero no se usan medios, cuenta, numeración ni movimientos.

**Identidad.** El contrato de un medio conserva su huella anterior. Con la lista, la huella incluye todas las líneas, sin importar su orden. Reenviar la misma identidad por el otro contrato cuenta como datos distintos. Confirmar y anular usan identidades estables propias. Recuperar un resultado registrado no depende de que el medio siga habilitado.

**Esquema y anulación.** La migración `20261228001000_medios_pago_multiples` crea las habilitaciones, habilita el medio compatible de las cuentas existentes y agrega `pago_medio_id` a los movimientos. La unicidad pasa a ser por línea y clase; los movimientos sin línea conservan la unicidad por pago y clase. La doble reversión sigue impedida por `uq_compras_tesoreria_correccion`. La anulación conjunta registra una reversión por egreso en su cuenta original.

La migración debe aplicarse antes de ejecutar este backend: sin ella fallan las consultas y los movimientos de Tesorería existentes.

### 25.4 Validación y cierre

**Claude Code en bases descartables.** Siete pruebas propias (`mediosPago.test.mjs`) cubren la migración nueva y la transición con cuentas y órdenes anteriores, la configuración, el pago repartido entre caja y banco, los rechazos sin efectos, el fallo provocado en el segundo egreso, la concurrencia con conexiones independientes y los reenvíos. La corrida focalizada con confirmación conjunta, Orden de Pago, anticipos, notas de crédito, Cuenta Corriente, aplicaciones y Tesorería pasó 63 de 64; la falla era de la preparación de una prueba de transición, que se ajustó, y la suite de Tesorería pasó luego 5 de 5. Central, actualización y parámetros pasaron 137 de 137, tras agregar la tabla nueva a la preparación de las pruebas de parámetros. Una corrida conjunta intermedia informó 18 fallas de actualización que no se reprodujeron al correr los archivos por separado ni al repetir el conjunto. La suite general sin PostgreSQL mantuvo 20 fallas, ya presentes sin estos cambios, y 206 omitidas.

**Revisión de Codex.** La corrida focalizada final en PostgreSQL descartable pasó **64 de 64**, incluidas las siete pruebas nuevas, sin omitidas. Se verificaron los fondos acumulados por cuenta, el saldo negativo de bancos, la competencia por la misma caja, el rollback completo ante un fallo en el segundo egreso, los reenvíos y la anulación de órdenes nuevas y anteriores. Se comprobó que no quedaron bases descartables de la corrida.

**Aplicación local autorizada.** Codex respaldó `compras_dev` en `compras_dev_pre_medios_pago_multiples_2026-12-28T04-08-36-322Z.dump` y verificó la lectura completa con `pg_restore`. Aplicó únicamente `20261228001000_medios_pago_multiples`. Prisma confirmó que no quedan migraciones pendientes. PostgreSQL mostró efectivo habilitado en la caja y transferencia en la cuenta bancaria, las claves validadas de la tabla de habilitaciones y la referencia de movimientos a la fila del medio. Se verificaron los índices para movimientos con y sin esa referencia y se conservó la protección contra la doble reversión. Las huellas y los recuentos de las siete tablas comparadas coincidieron antes y después, y los movimientos históricos conservaron el vínculo al medio vacío. La verificación en desarrollo fue de esquema y conservación de datos.

**Continuidad.** La selección y preparación se cerraron en la sección 26 y la configuración de medios por cuenta en la sección 27. La confirmación desde la interfaz quedó validada en la sección 28 para efectivo, transferencias y neto cero. Los demás medios y el pago diferido quedan para microobjetivos posteriores.

## 26. Frontend de Orden de Pago — selección y preparación

**Estado:** microobjetivo 1 cerrado y aprobado por Dario funcional y visualmente en desarrollo el 31/12/2026. Abarca la selección, preparación y revisión de la distribución prevista.

### 26.1 Pantalla y alcance

- **Pagos → Nueva Orden de Pago** permite buscar un proveedor por razón social o CUIT y consultar sus débitos pendientes y créditos disponibles. Los débitos muestran el vencimiento registrado o **Sin informar**. La API reutiliza `fecha_vto` del comprobante y devuelve nulo cuando falta. La registración de vencimientos queda fuera de este recorte.
- Las dos tablas se presentan en paneles compactos, uno debajo del otro y visibles simultáneamente en la vista de escritorio. Cada tabla se desplaza de forma independiente y conserva fijos los encabezados de sus columnas. El resumen al pie mantiene a la vista los débitos seleccionados, los créditos a aplicar, el importe a pagar y la acción **Revisar selección** mientras se recorren las filas.
- El operador selecciona filas y edita importes parciales. El checkbox del encabezado de débitos muestra ninguno, algunos o todos. Seleccionar o deseleccionar en bloque conserva los importes editados y la selección de créditos.
- La pantalla usa los endpoints de pendientes y preparación de la sección 24. La revisión muestra los cruces calculados por el servidor y los saldos resultantes, incluido el neto cero. **Volver a comprobantes** conserva las selecciones y los importes. La preparación no genera órdenes, aplicaciones ni movimientos financieros.

### 26.2 Validación y cierre

**Pruebas técnicas.** Codex repitió las suites focalizadas después del ajuste visual. Backend, `confirmacionConjunta.test.mjs` y `mediosPago.test.mjs`, **15 de 15** en PostgreSQL local descartable. Frontend, `nuevaOrdenPago.test.mjs`, **8 de 8**. El build de frontend y `git diff --check` pasaron. Las pruebas cubren vencimiento registrado y ausente, selección masiva, importes parciales, decimales, neto cero y conservación del estado al volver.

**Validación funcional en Chrome con `compras_dev`.** Con autorización de Dario se habilitó sólo **Confeccionar** para Admin de Puma 7 y 50. Con Alberdi Combustibles y Lubricantes se observaron 26 débitos y 8 notas de crédito, con vencimientos registrados y filas sin dato. Se verificaron la selección individual y masiva, la edición de importes parciales, el total de $300,00 en débitos con $150,00 de crédito y $150,00 a pagar, los cruces previstos, el neto cero y la vuelta a comprobantes con las mismas selecciones e importes. Los recuentos de `compras_dev` quedaron en cero órdenes y aplicaciones y tres movimientos de Tesorería preexistentes.

**Validación visual posterior al ajuste.** Con Alberdi, en la ventana de Chrome de escritorio, se vieron las dos tablas simultáneamente. Se desplazaron por separado hasta las últimas filas y se comprobó que los encabezados y el resumen con **Revisar selección** seguían visibles. Se editaron filas al pie de ambas tablas y se observó el resultado de $150,00 en débitos, $60,00 en créditos y $90,00 a pagar. Dario aprobó el resultado funcional y visual.

**Continuidad.** El microobjetivo 2 de configuración de medios por cuenta se cerró en la sección 27. El microobjetivo 3 de carga de medios y confirmación conjunta desde la interfaz se cerró en la sección 28.

## 27. Medios habilitados por cuenta desde la interfaz

**Estado:** microobjetivo 2 del frontend de Orden de Pago cerrado en desarrollo el 31/12/2026, con validación funcional aprobada por Dario.

- **Configuración → Tesorería → Cuentas financieras** muestra en la columna **Medios de pago** cada medio compatible con su estado y la acción **Habilitar** o **Deshabilitar**. Habilitar guarda directamente; deshabilitar pide confirmación. Es exclusivo de `ADMIN_EMPRESA` y sólo afecta a pagos nuevos.
- La respuesta administrativa de cada cuenta informa `mediosCompatibles` (derivados del catálogo del backend) y conserva `medios` (habilitados). La interfaz no deduce la compatibilidad por tipo de cuenta; sólo traduce los códigos a etiquetas.
- Se reutilizan los medios del catálogo, los permisos y los endpoints vigentes. El estado se vuelve a leer tras el guardado, incluso si la respuesta se pierde.

### 27.1 Validación y cierre

**Pruebas técnicas.** Codex repitió las corridas focalizadas de Claude Code. Pasaron **12 de 12** en backend con PostgreSQL local descartable (`mediosPago.test.mjs` y `tesoreria.test.mjs`) y **20 de 20** en frontend (`tesoreria.test.mjs`, `nuevaOrdenPago.test.mjs` y `sesMenuMovil.test.mjs`), sin omitidas. El build y `git diff --check` pasaron. Las pruebas cubren el contrato de compatibilidad y habilitación, el acceso del administrador, la confirmación y la relectura ante una respuesta perdida. La presentación de varios medios en una misma cuenta se probó con datos simulados.

**Validación funcional en Chrome con `compras_dev`.** En Puma 7 y 50, la columna mostró **Efectivo** para **Caja General** y **Transferencia** para **Banco prueba Tesorería**, con sus estados y acciones por medio. Se abrió y canceló la confirmación del banco y se comprobó que Transferencia siguió habilitada. Con autorización de Dario, se deshabilitó y volvió a habilitar cada medio, una cuenta por vez. En los dos casos se recargó la pantalla después de cada cambio para verificar que persistían tanto la deshabilitación como la habilitación.

**Estado final.** Ambas cuentas quedaron en su estado original, con Efectivo y Transferencia habilitados respectivamente. En PostgreSQL siguieron en cero los recuentos de órdenes y aplicaciones y se comprobó que los tres movimientos de Tesorería preexistentes conservaron su contenido.

**Continuidad.** El microobjetivo 3 de carga de medios de pago y confirmación conjunta desde la interfaz se cerró en la sección 28.

## 28. Frontend de Orden de Pago — medios, confirmación y recuperación

**Estado:** microobjetivo 3 cerrado en desarrollo el 31/12/2026. Dario aprobó las correcciones técnicas y la validación funcional de la Orden de Pago con varios medios y de la aplicación de créditos con neto cero.

- El segundo paso carga efectivo y transferencias de una sola Tesorería y confirma con la lista `medios`; con neto cero sólo aplica créditos, sin cuentas ni medios. Las opciones salen de `GET /api/movimientos-tesoreria/saldos`.
- Un rechazo por saldos documentales exige preparar de nuevo y usa otra identidad. El saldo bancario negativo se acepta por cuenta y reenvía la misma operación.
- **Recuperación:** un único pedido pendiente en `sessionStorage`, guardado antes de enviar y ligado a sesión, empresa y operador. No se reenvía solo. Un rechazo de autorización o de sesión en un reintento no prueba que el envío original no se registró. Alcance limitado a la recarga en la misma pestaña y sesión.
- `GET /api/auth/me` agrega `sesionId`, identificador no secreto de la fila de la sesión validada. Sin endpoints, permisos ni migraciones nuevas.
- La preparación conserva la sesión, la empresa y el operador originales. Antes de enviar, incluido aceptar un saldo bancario negativo o reintentar, la interfaz comprueba ese contexto. La confirmación también lo comprueba en el backend mediante una cabecera de continuidad del pedido. La cookie de sesión sigue autenticando la solicitud y los consumidores anteriores conservan su contrato.
- Un resultado sólo resuelve el pedido pendiente si identifica la operación enviada y contiene la orden registrada cuando el neto es positivo. Una respuesta incompleta o incompatible conserva el pedido y permite repetirlo con la misma identidad.
- Fuera del alcance de este microobjetivo: consultas históricas, anulaciones desde la interfaz, otros medios y pago diferido. El diseño posterior de la consulta se registra en la sección 29.

### 28.1 Correcciones y pruebas automatizadas

La revisión reprodujo dos fallas. Si cambiaba el contexto autenticado con el aviso de saldo bancario negativo abierto, la aceptación podía reenviar el pedido bajo la nueva identidad. Además, una respuesta exitosa incompleta podía borrar el pendiente y mostrar «Créditos aplicados» en una operación con dinero nuevo.

- El pedido conserva la sesión, la empresa y el operador de la preparación. Se verifican antes de la confirmación, la aceptación de saldo negativo y el reintento. El backend compara la cabecera de continuidad con el contexto autenticado por la cookie. El identificador de sesión no contiene credenciales ni las reemplaza. Los contratos anteriores siguen vigentes.
- La respuesta debe identificar la operación enviada. Si hay dinero nuevo, debe incluir la Orden de Pago correspondiente. Una respuesta incompleta o de otra operación conserva el pedido en `sessionStorage` y mantiene bloqueada una nueva confirmación.
- Las regresiones fallaron antes de las correcciones y pasaron después. En el frontend se simuló una respuesta perdida tras registrar. Al volver a montar la pantalla, el reintento envió el mismo cuerpo y obtuvo una única orden. Se comprobó que otra sesión, empresa u operador no recupera el pedido. En PostgreSQL descartable se verificaron el rechazo de un contexto distinto antes de registrar o recuperar el resultado, la recuperación con el contexto original y la ausencia de duplicados.

La corrida focalizada pasó **17 de 17 en frontend** (`nuevaOrdenPago.test.mjs` y `confirmacionOrdenPago.test.mjs`) y **25 de 25 en backend** (9 de autenticación y 16 de confirmación conjunta y medios en PostgreSQL descartable). El build y `git diff --check` pasaron. La pérdida de respuesta, la recuperación tras recargar y los cambios de sesión se cubrieron de forma automatizada.

### 28.2 Validación en Chrome y cierre

El 31/12/2026, con Admin de Puma 7 y 50 y el proveedor Alberdi Combustibles y Lubricantes, se registraron dos operaciones autorizadas por Dario exclusivamente en `compras_dev`. Como preparación se habilitó **Ejecutar** a Admin, se creó el formulario activo `OrdPago` con prefijo `0001` y contador inicial `0`, y se registró el saldo inicial de **$100,00** de Caja General (movimiento 4). Banco prueba Tesorería tenía **$150,00**.

**Orden de Pago `0001-00000001` (ID 1).** Se cancelaron **$300,00** mediante **$150,00** de la NC A `09001-00000001` y **$150,00** de dinero nuevo. Chrome mostró la orden registrada y PostgreSQL confirmó las tres aplicaciones:

| ID | Origen | Destino | Importe |
| --- | --- | --- | ---: |
| 1 | NC A `09001-00000001` | ND interna `0000-00000000` | $100,00 |
| 2 | NC A `09001-00000001` | Factura A `09001-00000001` | $50,00 |
| 3 | Orden de Pago `0001-00000001` | Factura A `09001-00000001` | $150,00 |

| Medio registrado | Cuenta | Importe | Egreso | Saldo resultante |
| --- | --- | ---: | ---: | ---: |
| Transferencia de prueba, referencia `PRUEBA-DEV-OP-001` | Banco prueba Tesorería | $100,00 | 5 | $50,00 |
| Efectivo | Caja General | $50,00 | 6 | $50,00 |

Cada egreso quedó vinculado a su fila de medio y a su cuenta. El contador de `OrdPago` pasó de **0 a 1**. La ND interna quedó en **$900,00**, la factura en **$42,00** y la nota de crédito en **$3.347,92** disponibles. La referencia del banco fue de prueba y no se realizó una transferencia real.

**Aplicación con neto cero.** Chrome mostró **Créditos aplicados** tras imputar **$42,00** de la misma nota de crédito al saldo restante de la factura. PostgreSQL confirmó una cuarta aplicación (ID 4), con identidad propia y sin pago asociado. La factura quedó saldada en **$0,00** y la nota de crédito conservó **$3.305,92** disponibles. Siguió existiendo una sola Orden de Pago, el contador quedó en **1** y se conservaron los **dos medios** y los **seis movimientos de Tesorería** que había al terminar la primera prueba. Caja General y Banco prueba Tesorería quedaron en **$50,00** cada una.

Se conservaron en `compras_dev` la configuración y los registros de prueba. Los siguientes microobjetivos requieren autorización.

## 29. Consulta de Órdenes de Pago y anticipos desde Comprobantes

### 29.1 Decisión consensuada

La consulta de Órdenes de Pago y anticipos se incorpora a **Comprobantes**, con facturas y notas en una secuencia cronológica y con acceso al detalle de cada registro. Esta decisión reemplaza la propuesta de una pantalla independiente de Historial de pagos. Se reutilizan los filtros, la paginación, la navegación y el SES Design System del [documento 04](04-Compras-Especificacion-Funcional.md#ampliación-acordada-de-comprobantes). **Remitos** conserva su consulta.

Se conservan los comprobantes anulados y la trazabilidad del acto original y de su anulación. El neto cero se ve en los detalles de los comprobantes involucrados, con acceso al acto conjunto para su futura reversión. Entre las operaciones de pago y aplicación, sólo las órdenes y anticipos registrados tienen fila propia. La consulta documental, el saldo del proveedor en Cuenta Corriente y los fondos por cuenta en Tesorería conservan sus propósitos.

### 29.2 Reutilización y acceso

- Ampliar el listado de `GET /api/comprobantes` con los registros admitidos hoy de `compras_comprobantes` y las órdenes y anticipos de `compras_pagos` en estado `EJECUTADA` o `ANULADA`. Distinguir anticipos por `es_anticipo`. Los pagos históricos sin estado quedan fuera de esta consulta porque carecen de una Orden de Pago registrada. Leer las fuentes originales, sin duplicar registros ni incorporar tablas. Filtrar, ordenar y paginar el conjunto en el backend, con desempate estable e identidad por origen e ID. Conservar la consulta separada que alimenta el aviso de pendientes.
- Conservar el detalle de factura o nota y consultar órdenes y anticipos mediante `GET /api/comprobantes/pagos/:id` de sólo lectura. Leer cabecera, numeración, medios, cuentas, aplicaciones, movimientos vinculados y datos de anulación según lo efectivamente registrado. Para una orden conjunta, reunir las aplicaciones por `operacion_id`, incluidas las financiadas por créditos. Para una orden directa, recuperar las aplicaciones vinculadas por `pago_id`. En anticipos, mostrar el importe original, el disponible y su historial de aplicación. Para movimientos históricos, usar los vínculos existentes y mostrar sólo los datos disponibles.
- Para el neto cero, ampliar la consulta de aplicaciones a los detalles que aún carecen de ella y reutilizar el historial de la nota de crédito donde ya existe. La consulta del acto conjunto se puede resolver por `compras_tesoreria_operaciones.id` y las aplicaciones correspondientes en `compras_cc_aplicaciones`. Identificar una confirmación con neto cero por la ausencia de una orden creada con ese `operacion_id`. Una aplicación puede usar un anticipo anterior. Consultar los vínculos y estados registrados, incluidos los de reversión.
- **Permisos de consulta (decisión consensuada, 31/12/2026).** Usar la misma autenticación y el mismo contexto de empresa que en la consulta vigente de Comprobantes. Un usuario habilitado para consultar esa empresa podría ver órdenes, anticipos, medios registrados y aplicaciones sin requerir **Confeccionar**, **Ejecutar** ni autorización operativa en una Tesorería. Mantener los permisos de cada escritura. Para anular una orden o un anticipo rigen **Ejecutar**, la autorización en la Tesorería original y el responsable activo. Para revertir el acto conjunto de neto cero rige **Confeccionar**, de acuerdo con las secciones 20, 21 y 24.

### 29.3 Primer microobjetivo

**Estado:** implementado el 31/12/2026 y cerrado en desarrollo el 01/01/2027 con aprobación de Dario.

**Listado unificado y detalle de sólo lectura de Orden de Pago y anticipo.** Ampliar la pestaña principal y conservar proveedor, número, período, tipo, orden y paginación. Cada fila abre su detalle. Las órdenes y anticipos muestran su número, fecha, proveedor, estado, importe y medios registrados. Facilitar la lectura de las aplicaciones y del disponible del anticipo con los vínculos existentes. Mostrar los datos de anulación cuando correspondan.

**Criterio de aceptación.** Consultar en desarrollo la Orden de Pago `0001-00000001` registrada en la sección 28.2. Debe aparecer una sola vez, con total de $150,00, sus tres aplicaciones y sus medios de $100,00 por transferencia y $50,00 por efectivo. El acto de neto cero de $42,00 queda fuera de las filas del listado. Verificar que **Ver** abra el detalle correcto aunque coincidan IDs entre fuentes, y que al volver se conserven filtros, orden y página. Comprobar los filtros combinados y el recuento y orden global al cambiar de página. Con datos descartables, verificar un anticipo, una orden anulada y el aislamiento por empresa. Verificar que se conserve la navegación de **Remitos** y el aviso de pendientes.

La consulta de aplicaciones y el acceso al acto conjunto se incorporaron en el segundo microobjetivo (sección 29.5). La anulación y reversión desde el detalle correspondiente se implementaron en el tercer microobjetivo (sección 29.7).

### 29.4 Validación y cierre

**Microobjetivo 1 cerrado funcional y visualmente en desarrollo el 01/01/2027, con aprobación de Dario.** La validación conjunta se realizó en Chrome, en Puma 7 y 50, con los registros existentes de `compras_dev`.

| Comprobación en Chrome | Resultado |
| --- | --- |
| Listado unificado y orden inicial | En **Comprobantes** se vieron facturas, notas y la Orden de Pago en la misma tabla, por fecha descendente. Con **Todas las fechas** hubo 62 comprobantes, 10 por página. La página 2 mostró los registros 11 a 20 sin repetir filas de la primera. |
| Filtros y vuelta al listado | **Alberdi** y **Orden de Pago** devolvieron una sola fila. **Volver al listado** conservó el proveedor, el tipo, el período y el orden. |
| Orden de Pago de Alberdi `0001-00000001` | El detalle mostró la orden **Ejecutada** por **$150,00**, con transferencia de **$100,00** desde Banco prueba Tesorería (referencia `PRUEBA-DEV-OP-001`) y efectivo de **$50,00** desde Caja General. Se vieron los dos egresos vinculados y las tres aplicaciones por **$100,00**, **$50,00** y **$150,00**, detalladas en la sección 28.2. |
| Aplicación con neto cero | Los **$42,00** no aparecieron como fila propia ni como aplicación de la Orden de Pago. Se consultaron en el historial de la NC A `09001-00000001`, aplicada a la Factura A `09001-00000001`. La pantalla mostró **$3.305,92** de crédito disponible en la nota. |
| Remitos | La pestaña mostró 9 remitos con **Todas las fechas**. Se abrió el remito de Nanni `09001-00000056`, se comprobó su artículo y se volvió a **Remitos** con el período conservado. |

**Comprobaciones técnicas.** Codex repitió 40 pruebas focalizadas de frontend y 6 pruebas de backend sin PostgreSQL, todas aprobadas. Se corroboraron los importes, los vínculos y el recuento del listado mediante consultas de sólo lectura en `compras_dev`. La corrida focalizada de consulta de pagos pasó **9 de 9** e incluyó pruebas en bases PostgreSQL descartables para los **anticipos y las órdenes anuladas**, la consulta sin permisos operativos y el aislamiento entre empresas. La validación en Chrome sobre `compras_dev` cubrió la orden ejecutada disponible. Se conservaron los datos y el esquema de desarrollo.

El cierre de la consulta del acto conjunto de aplicación de créditos se registra en la sección 29.6.

### 29.5 Consulta de aplicaciones y del acto que las originó

**Decisiones consensuadas el 01/01/2027. Microobjetivo 2 implementado y validado en desarrollo ese día.** Las aplicaciones se consultan desde el detalle de facturas, notas de débito y de crédito fiscales e internas, Órdenes de Pago y anticipos, con enlaces a los comprobantes relacionados y al acto de origen. El detalle de Orden de Pago se reutiliza cuando el acto generó una orden. Los actos de neto cero se consultan desde los detalles involucrados, sin fila propia ni menú independiente. Se conserva el historial de las aplicaciones revertidas y sus datos de reversión.

**Decisión reemplazada.** La vía de alta desde el detalle de la nota de crédito y la idea de reutilizar ese diálogo de alta en la futura Cuenta Corriente (sección 22) se reemplazan por **Pagos → Nueva Orden de Pago** como única vía operativa de la interfaz para registrar aplicaciones, incluso con neto cero. Los servicios individuales del backend de las secciones 21 y 22 siguen disponibles. Se mantienen las acciones de reversión ya disponibles y sus permisos. Las nuevas acciones de anulación o reversión quedan para otro microobjetivo.

**Cobertura verificada antes de retirar «Aplicar a factura».** Nueva Orden de Pago admite elegir una factura y una nota de crédito fiscal o interna, o una factura y un anticipo, del mismo proveedor. Se informa el mismo importe en ambas filas, total o parcial, y se confirma con neto cero. La nota usa hasta seis decimales exactos y el anticipo, centavos. Se mantienen la fecha efectiva y la validación de los saldos. Sólo se exige **Confeccionar** y se registran las aplicaciones sin generar una orden, numeración, medios ni movimientos. El circuito conjunto admite además notas de débito como destino. Codex comprobó la preparación de los tres pares con datos simulados y ejecutó las ocho pruebas focalizadas de Nueva Orden de Pago.

**Diferencia reproducida y corregida.** La validación individual admite anticipos de hasta 13 cifras enteras. Antes de la corrección, la confirmación conjunta sólo admitía 12 cifras enteras al leer el saldo revisado. Rechazaba una aplicación de $60,00 si el anticipo tenía $1.000.000.000.000,00 disponibles, aunque la preparación del mismo par funcionaba. La confirmación conjunta ahora admite el rango vigente del anticipo en su importe y saldo, con dos decimales, y conserva las reglas de los comprobantes. Una prueba en base descartable reprodujo el rechazo antes del ajuste.

**Alcance técnico implementado.** Reutilizar los historiales existentes y presentar cada aplicación desde sus vínculos en `compras_cc_aplicaciones`. Dar prioridad a la orden creada por el `operacion_id` de la aplicación. Si el crédito proviene de un anticipo, su `pago_id` identifica el comprobante de origen del crédito. El acto puede ser distinto y se identifica por `operacion_id`. Un acto con neto cero se consulta por ese identificador, con fecha, proveedor, aplicaciones, importes y estado registrado. Para las aplicaciones individuales anteriores que tengan identidad y no tengan orden, se puede reutilizar la misma presentación de sólo lectura con su única aplicación. Para una orden directa anterior, el vínculo de pago identifica su detalle cuando corresponda. Si el dato histórico que identifica el acto falta, se muestran los vínculos registrados. El acceso usa la empresa autenticada y los permisos de lectura de Comprobantes.

### 29.6 Validación y cierre del microobjetivo 2

**Cerrado funcionalmente en desarrollo el 01/01/2027, con aprobación de Dario.** Se recorrió Chrome en Puma 7 y 50 con los registros existentes de `compras_dev`.

| Comprobación en Chrome | Resultado |
| --- | --- |
| Consulta del acto de neto cero | Desde la Factura A y la NC A `09001-00000001` de Alberdi, **Ver aplicación** abrió el mismo acto vigente por **$42,00**. Desde ese detalle se pudo volver a ambos comprobantes. La nota mostró **$3.305,92** de crédito disponible. |
| Navegación a la orden y sus comprobantes | Desde la aplicación de **$50,00** en la factura, **Ver orden** abrió la Orden de Pago `0001-00000001`. Desde la orden se abrió la ND interna `0000-00000000` y se verificó su aplicación de **$100,00**, vinculada a la misma orden. |
| Regreso a Comprobantes | Se conservaron **Todas las fechas**, proveedor **Alberdi**, tipo **Factura Compra A**, número `09001-00000001` y orden por fecha descendente. |
| Vía única de alta | La nota conservó el crédito y el historial, y dejó de ofrecer **Aplicar a factura**. Desde **Pagos → Nueva Orden de Pago** se preparó un cruce de **$1,00** entre la nota y el débito interno, con neto **$0,00**. Se llegó a la revisión y se salió sin registrar. |

**Pruebas automatizadas.** Codex repitió **31 de 31** pruebas focalizadas de frontend. La corrida focalizada de backend pasó **21 de 21** en PostgreSQL descartable y cubrió el historial de aplicaciones revertidas, el aislamiento entre empresas, la equivalencia del alta con neto cero y el saldo de anticipo de 13 cifras enteras. En `compras_dev` se validaron la consulta y la preparación en Chrome sin modificar datos ni registrar aplicaciones nuevas. El caso revertido se verificó sólo en bases descartables.

**Limitación al cerrar el microobjetivo 2.** En ese momento la reversión del acto conjunto estaba disponible por backend. La interfaz se incorporó y validó en el microobjetivo 3 (sección 29.8). Las aplicaciones individuales anteriores que admitían **Revertir** conservan esa acción y sus permisos.

### 29.7 Microobjetivo 3. Anulación y reversión desde Comprobantes

**Diseño consensuado el 01/01/2027. Implementado, validado y cerrado funcionalmente en desarrollo el 02/01/2027.** Las acciones se incorporan en los detalles de Comprobantes. Se conservan la navegación y las reversiones individuales disponibles.

| Detalle | Acción y condiciones |
| --- | --- |
| Orden de Pago directa o conjunta | **Anular orden** cuando esté ejecutada. Requiere **Ejecutar**, autorización en la Tesorería original y responsable activo. Una orden conjunta se anula con todas las aplicaciones de su confirmación. |
| Anticipo | **Anular anticipo** cuando esté ejecutado, con los mismos permisos y sin aplicaciones vigentes. Si queda alguna, indicar que primero debe revertirse y conservar los enlaces a sus actos de origen. Al anularlo queda sin crédito disponible y no se modifican facturas. |
| Acto conjunto con neto cero | **Revertir aplicación de créditos** cuando esté vigente. Requiere **Confeccionar** y revierte todo el conjunto sin autorización de Tesorería. Las aplicaciones individuales históricas conservan su circuito. |

**Confirmación.** Reutilizar un diálogo en los tres detalles. Identificar al proveedor y al comprobante o acto, pedir fecha efectiva y motivo obligatorio, y mostrar las variaciones que se registrarán por comprobante y por cuenta original. Mostrar importes exactos a restituir, en lugar de predecir saldos finales. Proponer la fecha de hoy. El backend valida que la fecha no sea futura ni anterior al acto, y aplica las reglas vigentes sobre la última reversión que liberó el anticipo y el último movimiento de cada cuenta afectada.

Para órdenes y anticipos se exige elegir la causa. **Devolución recibida** declara que el dinero salió y que ya se recuperó el importe completo en las cuentas originales. **Registro erróneo** corrige un registro sin salida real. En ambos casos SES registra la contrapartida de los egresos en sus cuentas originales, incluso si luego se deshabilitó el medio, y conserva el número y el historial de la orden. La pantalla registra el hecho informado. El acto con neto cero pide sólo fecha y motivo, devuelve el saldo pendiente a los débitos y el disponible a los créditos, y no registra una orden, numeración, medios ni movimientos de Tesorería.

**Contratos y recuperación.** Usar `POST /api/ordenes-pago/:id/anulacion` para una orden directa o anticipo y `POST /api/ordenes-pago/confirmaciones/:id/anulacion` para una orden conjunta o un acto de neto cero. En esta última ruta, el identificador es el UUID de la confirmación original. El detalle distingue el tipo de acto y comunica la acción disponible o su bloqueo. Se mantiene la consulta por empresa y el backend revalida permisos, vigencia y fechas al ejecutar, con sus servicios y transacciones existentes.

Reutilizar la recuperación de Nueva Orden de Pago. El pedido y su identidad de anulación o reversión se conservan en la misma pestaña, ligados a sesión, empresa y operador. Ante respuesta incierta se bloquea una segunda confirmación para el mismo acto y se ofrece reenviar el pedido original. Verificar que la respuesta identifique tanto el pedido como el acto solicitado antes de darlo por resuelto. Después se recarga el detalle y se muestran estado, trazabilidad y efectos registrados.

**Pruebas de implementación.** Usar bases PostgreSQL descartables para verificar la restitución de saldos y la conciliación con Cuenta Corriente, una contrapartida por egreso en la cuenta original, la conservación de numeración, el bloqueo de anticipos con aplicaciones vigentes, la reversión de neto cero sin movimientos financieros, los permisos y la idempotencia ante reintentos y concurrencia. Cubrir en frontend la acción por tipo de acto, el resumen de efectos, la reversión individual existente y la recuperación ante respuesta perdida o incompatible.

**Comprobación previa a la implementación.** Las suites existentes de Orden de Pago, anticipos, confirmación conjunta y medios de pago pasaron 34 de 34 en PostgreSQL descartable. Esta corrida verifica los servicios vigentes. Las pruebas del nuevo diálogo quedan para la implementación.

La validación conjunta se registra en la sección 29.8. Las pruebas automatizadas se realizaron en bases descartables.

**Alcance técnico implementado.** Los detalles de pago y de acto informan `accion` sólo a quien hoy podría realizarla, con su bloqueo y las variaciones calculadas con decimales exactos. El detalle de pago informa además la identidad de la confirmación conjunta. Los demás usuarios conservan la consulta. La comprobación de continuidad de sesión, empresa y operador de la confirmación (sección 28) se aplica también a las dos rutas de anulación. El pedido pendiente se guarda por acto, en la misma pestaña. No se agregaron rutas, permisos, tablas ni migraciones.

**Corrección de continuidad del detalle.** La revisión reprodujo que, si cambiaba la sesión antes de abrir el diálogo, la pantalla ofrecía los datos de un detalle anterior bajo el contexto nuevo. Los detalles de pago y de acto quedan vinculados al contexto autenticado con que se consultaron. Si cambia la sesión, la empresa o el operador, se invalida el detalle y se exige **Recargar detalle** antes de anular o revertir. Se conservan las verificaciones al confirmar y reintentar, incluida la validación en el backend. El identificador de sesión de la consulta sólo comprueba continuidad. La autenticación sigue a cargo de la cookie de sesión.

**Pruebas de la implementación.** Claude Code informó 75 de 75 pruebas en PostgreSQL descartable y 1523 de 1525 de frontend, con las dos fallas previas de `labo2PieEstructurado` y `mantenimientoEstado`. El build pasó. Tras la corrección de continuidad, Codex ejecutó **53 de 53** pruebas focalizadas de frontend y **22 de 22** de backend en bases descartables. La regresión cubrió el detalle de pago y el acto con neto cero, el cambio de contexto antes de abrir el diálogo y la exigencia de recargar. El lint focalizado y `git diff --check` pasaron.

### 29.8 Validación y cierre del microobjetivo 3

**Cerrado funcionalmente en desarrollo el 02/01/2027, con aprobación de Dario.** Las dos operaciones se ejecutaron en Chrome con Puma 7 y 50, previa autorización por separado. Se cotejaron en PostgreSQL mediante consultas de sólo lectura sobre `compras_dev`.

**Anulación integral de la Orden de Pago de Alberdi `0001-00000001`.** El diálogo mostró los efectos por comprobante y cuenta antes de confirmar. Se registró el **02/01/2027** como **Registro erróneo**, con el motivo «Prueba funcional de anulación integral de Orden de Pago en desarrollo, sin salida real de fondos.». La orden quedó **Anulada** por su importe original de **$150,00** y conservó su número, los dos medios y el historial. Las aplicaciones 1, 2 y 3 por **$100,00**, **$50,00** y **$150,00** conservaron sus filas originales y quedaron revertidas en una sola operación, con fecha, operador y motivo. El acto independiente de **$42,00** siguió vigente.

| Contramovimiento | Cuenta original | Importe | Egreso original | Fila de medio |
| --- | --- | ---: | --- | --- |
| Entrada 7 | Banco prueba Tesorería | $100,00 | 5 | Transferencia 1 |
| Entrada 8 | Caja General | $50,00 | 6 | Efectivo 2 |

**Reversión del acto conjunto independiente de $42,00.** Desde su detalle en Chrome se confirmó con fecha **02/01/2027** y motivo «Prueba funcional de reversión de aplicación de créditos en desarrollo.». Se conservó la aplicación original, ID 4, del **31/12/2026**, entre la NC A y la Factura A `09001-00000001`. El acto y la aplicación quedaron **Revertidos**, con fecha, operador y motivo en el historial. La reversión restituyó **$42,00** al saldo pendiente de la factura y **$42,00** al crédito disponible de la nota. No agregó movimientos, órdenes, medios de pago ni numeración.

| Comprobante o cuenta | Antes de anular la orden | Después de anular la orden | Después de revertir el acto de $42,00 |
| --- | ---: | ---: | ---: |
| Factura A `09001-00000001`, saldo pendiente | $0,00 | $200,00 | $242,00 |
| ND interna `0000-00000000`, saldo pendiente | $900,00 | $1.000,00 | $1.000,00 |
| NC A `09001-00000001`, crédito disponible | $3.305,92 | $3.455,92 | $3.497,92 |
| Banco prueba Tesorería | $50,00 | $150,00 | $150,00 |
| Caja General | $50,00 | $100,00 | $100,00 |

La anulación pasó de **6** a **8** movimientos de Tesorería, con los dos egresos originales también visibles. El neto cero conservó los **8** movimientos, la única Orden de Pago en estado **Anulada**, sus **dos medios** y el contador de `OrdPago` en **1**. Los registros de prueba se conservaron en `compras_dev`.

**Cobertura.** La validación conjunta en Chrome cubrió una orden conjunta con efectivo y transferencia, y un acto con neto cero. La anulación de órdenes directas y anticipos se verificó en bases descartables. El cambio de sesión, empresa u operador se verificó con pruebas automatizadas, incluida la regresión de un cambio antes de abrir el diálogo.

## 30. Cuenta Corriente de Proveedores

### 30.1 Diseño consensuado

**Decisión del 02/01/2027, aprobada por Dario. Microobjetivo 1 (composición actual) cerrado funcionalmente en desarrollo. Microobjetivo 2 (historial) cerrado funcionalmente en desarrollo.** Una consulta por proveedor reúne dos pestañas, con navegación al detalle de cada comprobante y reutilización de los componentes de SES.

| Pestaña | Columnas | Criterio acordado |
| --- | --- | --- |
| **Cuenta Corriente** | Fecha, Comprobante, Debe, Haber y Saldo | Incluye las operaciones históricas aunque estén saldadas. La orden anulada conserva el Haber en la fecha del pago y el Debe por el mismo importe en la fecha de anulación. Una aplicación con neto cero y su reversión afectan los comprobantes involucrados, sin alterar el saldo general. |
| **Composición de saldos** | Fecha, Comprobante, Importe original, Debe, Haber y Saldo | Muestra los comprobantes con deuda pendiente o crédito disponible. Debe y Haber usan el saldo individual pendiente o disponible. El importe original queda en su propia columna. El saldo acumulado final debe conciliar exactamente con el saldo general actual. |

El primer alcance prioriza la **Composición de saldos actuales**. Ambas vistas leen las fuentes originales mediante `cuentaCorrienteService.js`. Los saldos individuales siguen en comprobantes y pagos. No se incorpora una composición histórica, tabla o vista de movimientos derivados, ni un segundo cálculo en el frontend.

### 30.2 Estado relevado en `9893b4f`

`consultarCuentaCorriente` ya obtiene en una sola instantánea de PostgreSQL los comprobantes definitivos que afectan deuda según `produce` y los pagos del proveedor. Calcula el saldo progresivo y compara el saldo general con el neto de saldos individuales, con seis decimales. Las notas internas se incluyen según su signo y los pendientes de confirmación quedan fuera. La anulación de un pago ya conserva el movimiento original y registra su efecto inverso en la fecha efectiva. Los medios y movimientos de Tesorería no se contabilizan nuevamente en la deuda del proveedor. El servicio no tiene aún una ruta de consulta ni devuelve las filas de composición.

La lectura de pagos no distingue hoy `estado` ni `es_anticipo`. La Orden de Pago ejecutada tiene saldo cero, la anulada también, y el anticipo ejecutado aporta únicamente su disponible a la composición. El anticipo anulado conserva la emisión y la anulación en el historial y queda sin disponible. La implementación de Cuenta Corriente también cuenta pagos anteriores sin estado. Si los hubiera, el detalle de Comprobantes hoy no los abre como órdenes. La propuesta conserva el efecto histórico de esas filas sin asignarles un comprobante inexistente. El recorte debe distinguir explícitamente operaciones registradas de eventuales borradores.

Se verificó en sólo lectura sobre `compras_dev` que, después de las dos reversiones de la sección 29.8, el saldo general de Alberdi y el neto de sus saldos individuales coinciden en **$11.363.884,67**. El historial calculado contiene el Haber de **$150,00** del 31/12/2026 y el Debe de **$150,00** del 02/01/2027, ambos de la orden `0001-00000001`. El acto de **$42,00** no genera un movimiento de saldo general. En esta base sólo hay una orden, anulada. Los anticipos y pagos anteriores sin estado requieren datos descartables para la aceptación.

### 30.3 Acceso, filtros y secuencia aprobados

- **Acceso y permisos.** Entrar desde Proveedores y elegir uno por razón social o CUIT. Reutilizar el buscador visual y la consulta local del maestro. La búsqueda habitual de proveedores puede sincronizar con Gestión Ventas y filtra activos. La consulta de deuda debe poder abrirse también para un proveedor inactivo, sin sincronizar. Reutilizar la autenticación, el contexto de empresa y los permisos de lectura de Comprobantes. Consultar no exige **Confeccionar**, **Ejecutar** ni autorización en Tesorería.
- **Composición actual.** Empezar por el filtro de proveedor y **Actualizar**. Mostrar la totalidad de sus saldos vigentes, por fecha de comprobante ascendente y con desempate estable. Si se pagina, calcular una sola acumulación para todo el resultado, sin reiniciarla por página. Conservar hasta seis decimales y mostrar el aviso de diferencia si el neto pendiente y el saldo general no concilian, sin partidas compensatorias.
- **Historial.** Proponer **Últimos 30 días**, **Todas las fechas** y fechas Desde/Hasta inclusivas, según fecha efectiva. Mostrar el saldo anterior al período y el saldo al cierre del período, diferenciándolo del saldo actual si el rango termina antes de hoy. Mantener orden cronológico y paginar después de establecer los saldos progresivos. Reutilizar los detalles de comprobante, orden y anticipo, con vuelta a la pestaña y los criterios vigentes.
- **Microobjetivo 1.** Entregar `Composición de saldos` como consulta de sólo lectura por proveedor. Ampliar el servicio existente para presentar las filas pendientes, los totales y el control exacto dentro de la misma instantánea. Añadir el acceso y el detalle navegable. La aceptación incluye comprobar que la suma de las filas de Alberdi concilia con el saldo general actual y que no aparecen la orden anulada ni comprobantes saldados. En bases descartables verificar anticipo con disponible, saldos subcentavo, proveedor sin operaciones y aislamiento entre empresas.
- **Microobjetivo 2.** Incorporar `Cuenta Corriente` con el historial y saldo progresivo existentes, período y saldo anterior, numeración y etiquetas coherentes con Comprobantes, paginación y regreso conservando el estado. Verificar que una orden o un anticipo anulado muestre ambos efectos, incluso si el Haber original quedó fuera del período y forma parte del saldo anterior.

### 30.4 Alcance implementado del microobjetivo 1 (02/01/2027)

**Estado al cierre.** Validado en desarrollo.

- **Acceso.** Desde **Proveedores**, con un enlace general y otro por fila, a **Cuenta Corriente** (`/proveedores/cuenta-corriente`). El proveedor y la página quedan en la dirección y se conservan al volver desde un detalle, también después de recorrer comprobantes relacionados.
- **Consultas.** `GET /api/proveedores/cuenta-corriente/buscar?q=` busca en el maestro local sin sincronizar y admite inactivos con comprobantes o pagos. `GET /api/proveedores/:id/cuenta-corriente/composicion` devuelve filas, saldo de la composición, saldo general y diferencia desde una sola instantánea. Ambas usan la autenticación y el contexto de empresa, sin permisos operativos.
- **Filas.** Saldo persistido distinto de cero de comprobantes definitivos, anticipos ejecutados y pagos anteriores sin estado. Estos últimos se muestran sin enlace. El acumulado se calcula una sola vez en el backend y la pantalla pagina de a 25.
- Sin tablas, vistas, migraciones ni cambios en registración, pagos o aplicaciones.

**Pruebas de implementación.** En PostgreSQL descartable pasaron 88 de 88 pruebas de backend de Cuenta Corriente, Comprobantes, búsqueda de proveedores, órdenes, anticipos, medios, notas de crédito y remitos. La suite de frontend dio 1527 de 1529, con las dos fallas anteriores de `labo2PieEstructurado` y `mantenimientoEstado`. El build pasó. En `compras_dev`, con sesión de sólo lectura y por los servicios, Alberdi dio 34 filas, acumulado y saldo general de **11.363.884,670000**, sin la orden anulada `0001-00000001`. La validación funcional posterior se registra en la sección 30.5.

### 30.5 Validación y cierre del microobjetivo 1

**Cerrado funcionalmente en desarrollo el 02/01/2027, con aprobación de Dario.** El recorrido se hizo en Chrome con Puma 7 y 50 y `compras_dev` en sólo lectura.

- **Acceso.** En **Proveedores** se abrió **Cuenta Corriente** desde la cabecera, se buscó «Alberdi» y se eligió a **Alberdi combustibles y lubricantes s.a.c.i.**. El acceso por fila abrió la misma composición con el proveedor seleccionado.
- **Contenido y conciliación.** Se verificaron las columnas **Fecha**, **Comprobante**, **Importe original**, **Debe**, **Haber** y **Saldo acumulado**. Las **34 filas** tenían deuda pendiente o crédito disponible. La orden anulada `0001-00000001` quedó fuera. La suma exacta de Debe menos Haber y el acumulado final coincidieron con el saldo general actual de **$11.363.884,67** (`11363884.670000`), con diferencia cero.
- **Continuidad entre páginas.** Se comprobaron las 25 filas de la primera página y las 9 de la segunda. La primera terminó con **$11.666.352,52**. La Factura Compra A `09001-00000006`, primera fila de la segunda, sumó **$3.448,50** en el Debe y dejó un acumulado de **$11.669.801,02**.
- **Navegación.** Se abrió esa factura desde la segunda página y **Volver a Cuenta Corriente** recuperó a Alberdi, la página 2 y sus nueve filas. Desde **Comprobantes** se abrió la misma factura. **Volver al listado** conservó **Todas las fechas**, **Alberdi**, **Factura Compra A** y el número `09001-00000006`.

Los anticipos con saldo disponible, los residuos subcentavo y el aislamiento por empresa se comprobaron en las pruebas automatizadas con bases descartables. En el cierre se repitieron las pruebas focalizadas de Composición de saldos y detalle de Comprobantes, con 19 de 19 aprobadas. El historial de Cuenta Corriente se trata en la sección 30.6.

### 30.6 Microobjetivo 2: historial implementado (02/01/2027)

**Estado al cierre.** Validado en desarrollo.

- **Consulta.** `GET /api/proveedores/:id/cuenta-corriente/historial?desde=&hasta=`, con fechas inclusivas y opcionales. Usa las mismas lecturas, orden, aritmética, autenticación y contexto de empresa que la composición. Devuelve saldo anterior, movimientos con saldo progresivo, totales Debe y Haber, saldo al cierre y saldo general actual.
- **Pantalla.** Pestañas **Cuenta Corriente** y **Composición de saldos** en `/proveedores/cuenta-corriente`. Los accesos existentes siguen abriendo la composición. El historial parte de **Últimos 30 días** y admite **Todas las fechas** y **Personalizado**; las fechas escritas se aplican con **Actualizar**. Pagina de a 25.
- **Movimientos.** Incluye los comprobantes saldados. La anulación figura en su fecha y abre la orden o el anticipo original. Los pagos anteriores sin estado no tienen enlace. Proveedor, pestaña, período y página se conservan al volver del detalle.
- Sin tablas, vistas, migraciones ni cambios en registración, pagos, aplicaciones, anulaciones o Tesorería.

**Pruebas.** En PostgreSQL descartable pasaron 25 de 25 pruebas focalizadas de Cuenta Corriente, consulta de pagos y búsqueda de proveedores. En frontend pasaron 46 de 46 de Cuenta Corriente, detalle, listado y anulación desde el detalle. Pasaron el build, el lint de los archivos de la pantalla y `git diff --check`. Estas corridas corresponden a la implementación previa al ajuste visual. La validación funcional y la verificación del ajuste se registran en la sección 30.7.

**`compras_dev`, sesión de sólo lectura y por los servicios.** El historial completo de Alberdi tiene 36 movimientos y cierra en **11.363.884,670000**, igual que la composición. La orden `0001-00000001` figura con Haber de $150,00 el 31/12/2026 y Debe de $150,00 el 02/01/2027. Consultando sólo el 02/01/2027, el saldo anterior es 11.363.734,670000, que ya incluye el pago. El acto de $42,00 y su reversión no generan movimientos.

### 30.7 Validación y cierre del microobjetivo 2

**Cerrado funcionalmente en desarrollo el 02/01/2027, con aprobación de Dario.** Se recorrieron ambas pestañas en Chrome con Puma 7 y 50, usando `compras_dev` en sólo lectura y los registros existentes de Alberdi.

- **Historial completo.** **Todas las fechas** mostró **36 movimientos** en páginas de 25 y 11. La Orden de Pago `0001-00000001` figuró con Haber de **$150,00** del **31/12/2026** y Debe de **$150,00** por su anulación del **02/01/2027**. Desde ambos movimientos se abrió el mismo detalle, en estado **Anulada**.
- **Período de un día.** Para **02/01/2027** el saldo anterior fue **$11.363.734,67**. Se mostró sólo la anulación en el Debe por **$150,00** y un saldo al cierre de **$11.363.884,67**.
- **Paginación y navegación.** El saldo de **$11.666.352,52** al final de la primera página continuó en **$11.669.801,02** al sumar **$3.448,50** de la primera fila de la segunda página. Al regresar del detalle se conservaron proveedor, pestaña, período y página. Al alternar pestañas se conservó Alberdi y al regresar al historial se recuperó el período aplicado.

| Consulta completa | Filas | Debe | Haber | Saldo final |
| --- | ---: | ---: | ---: | ---: |
| Cuenta Corriente | 36 | $11.699.927,11 | $336.042,44 | $11.363.884,67 |
| Composición de saldos | 34 | $11.699.777,11 | $335.892,44 | $11.363.884,67 |

**Conciliación exacta.** En Composición, `11699777.110000 − 335892.440000 = 11363884.670000`, igual al saldo general y al cierre del historial completo. El par pago y anulación explica la diferencia de $150,00 en cada total del historial, con efecto neto cero.

**Presentación aprobada.** **Saldo** reemplazó los encabezados anteriores. Ambas tablas reutilizan un pie destacado, con importes en negrita y alineados debajo de **Debe**, **Haber** y **Saldo**. Se verificó que sus totales no cambian al paginar. El historial mantiene el saldo anterior, identifica el saldo al cierre en el pie y muestra aparte el saldo general actual cuando difiere. Composición incorpora `totalDebe` y `totalHaber` sobre todas las filas devueltas, con la aritmética decimal existente.

**Verificación del ajuste.** Pasaron 21 de 21 pruebas focalizadas de frontend de Cuenta Corriente y detalle de Comprobantes. Los dos totales nuevos y su conciliación se cotejaron mediante los servicios en sólo lectura y en Chrome. Se conservaron el esquema y los datos de desarrollo.

## 31. Secuencia acordada después del cierre de Cuenta Corriente

**Decisión consensuada el 02/01/2027.** Priorizar **Libro IVA Compras**. Una vez finalizado, retomar Tesorería para completar las cuentas e instrumentos financieros, movimientos, anticipos y demás funcionalidades pendientes.

Antes de iniciar el diseño de la integración con Gestión Ventas se considerarán las ideas del propietario. Se deberá consensuar especialmente la administración de cheques propios y de terceros y su integración, preservando la operación sin Internet y evitando la duplicidad de carteras.

El acuerdo fija la secuencia de trabajo. Los diseños técnicos pendientes requerirán su propio consenso y el alcance comercial aprobado se mantiene. [Roadmap](../00-Proyecto/Roadmap.md#alcance-mínimo-de-la-primera-versión-comercial-acordado-22122026).
