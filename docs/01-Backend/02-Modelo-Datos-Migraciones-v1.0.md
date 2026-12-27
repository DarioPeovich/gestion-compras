# SES Compras

# 02 - Modelo de Datos y Migraciones

**Estado:** En desarrollo

**Versión:** 0.5

**Última actualización:** Septiembre 2026

> Documento vivo.
>
> Este documento describe el modelo de datos del módulo Compras implementado sobre PostgreSQL, su evolución a través de las migraciones y las decisiones de diseño que guiaron su construcción.
>
> No reemplaza la documentación de Prisma ni de las migraciones SQL; su objetivo es explicar el modelo conceptual y su arquitectura.

---

# Historial

| Versión | Fecha | Cambios |
|----------|---------|------------------------------|
| 0.1 | Julio 2026 | Filosofía del modelo, Arquitectura del dominio y Dominios funcionales. |
| 0.2 | Agosto 2026 | Adopción formal de Prisma Migrate, baseline empresarial y relación con multiempresa. |
| 0.3 | Agosto 2026 | Migración posterior al baseline, FORM Administrativo e infraestructura Prisma empresarial. |
| 0.4 | Agosto 2026 | Modelo documental, mapeos de artículos y persistencia económica a seis decimales. |
| 0.5 | Septiembre 2026 | Rol de `compras_articulos_cache`, status y sincronización empresarial de artículos. |

---

# Índice

1. Filosofía del modelo
2. Arquitectura del dominio
3. Dominios funcionales
4. Modelo relacional
5. Evolución del modelo
6. Convenciones
7. Integridad y Consistencia
8. Migraciones
9. Riesgos
10. Evolución prevista

---

# 1. Filosofía del modelo

## 1.1 Objetivo

El modelo de datos de SES Compras fue diseñado para soportar el nuevo módulo web de Compras sin modificar la estructura del ERP existente desarrollado en WinDev y HFSQL.

El objetivo no consiste en replicar la totalidad del sistema legado, sino únicamente incorporar aquellas entidades necesarias para administrar el ciclo completo de compras desde una plataforma moderna basada en React, Node.js y PostgreSQL.

Como consecuencia, PostgreSQL se convierte en el repositorio principal de toda la información propia del módulo Compras, mientras que HFSQL continúa siendo la autoridad sobre los datos operacionales del ERP.

---

## 1.2 Separación de responsabilidades

Desde el inicio del proyecto se adoptó un principio fundamental:

> Cada dominio funcional posee un único sistema responsable.

Esta decisión evita duplicar lógica de negocio y reduce significativamente el riesgo de inconsistencias entre ambos motores de datos.

En consecuencia:

| Dominio | Sistema responsable |
|----------|---------------------|
| Compras | PostgreSQL |
| Cuenta Corriente de Proveedores | PostgreSQL |
| Documentación fiscal de compras | PostgreSQL |
| Remitos | PostgreSQL |
| Configuración propia del módulo | PostgreSQL |
| Stock | HFSQL |
| Costos | HFSQL |
| Artículos maestros | HFSQL |
| Proveedores maestros | HFSQL |

Esta separación constituye una de las decisiones arquitectónicas más importantes del proyecto.

---

## 1.3 Modelo complementario

El modelo PostgreSQL no intenta reemplazar HFSQL.

Ambos modelos conviven.

HFSQL continúa siendo el sistema operativo del ERP.

PostgreSQL incorpora nuevas capacidades que históricamente no existían en el sistema original.

Por ese motivo existen entidades completamente nuevas, como:

- remitos de compra;
- detalle normalizado de IVA;
- detalle normalizado de tributos;
- aplicaciones de cuenta corriente;
- sincronizaciones;
- estados de integración.

---

## 1.4 Evolución incremental

El modelo fue construido mediante migraciones sucesivas.

Cada migración resolvió un problema concreto del negocio.

Nunca se diseñó la totalidad del modelo desde el primer día.

La arquitectura evolucionó siguiendo el crecimiento funcional del módulo Compras.

Este enfoque permitió validar cada etapa antes de incorporar nuevas responsabilidades.

---

# 2. Arquitectura del dominio

## 2.1 Organización general

El modelo puede dividirse en varios dominios funcionales claramente diferenciados.

Cada dominio posee responsabilidades específicas y mantiene un bajo acoplamiento respecto de los demás.

Esta organización facilita la evolución del sistema y reduce el impacto de futuras modificaciones.

---

## 2.2 Vista conceptual

```text
                    MAESTROS
            ┌──────────────────────┐
            │                      │
            │ Artículos            │
            │ Proveedores          │
            │ Tipos de IVA         │
            │ Tipos Comprobante    │
            │ Sucursales           │
            └──────────┬───────────┘
                       │
                       ▼
              DOCUMENTOS DE COMPRA
        ┌──────────────────────────────┐
        │                              │
        │ Remitos                      │
        │ Facturas                     │
        │ NC                           │
        │ ND                           │
        └──────────────┬───────────────┘
                       │
                       ▼
             CUENTA CORRIENTE
                       │
                       ▼
              INTEGRACIÓN WINDEV
```

Esta representación resume la organización conceptual del módulo.

No pretende reflejar relaciones físicas entre tablas sino responsabilidades funcionales.

---

## 2.3 Principios de organización

El modelo sigue cuatro principios fundamentales.

### Separación entre maestros y documentos

Los catálogos permanecen desacoplados de los documentos transaccionales.

Esto evita redundancias y facilita futuras sincronizaciones.

---

### Normalización tributaria

El pie impositivo de cada comprobante se almacena en estructuras específicas.

Esto evita depender de columnas fijas para cada alícuota y permite incorporar nuevos tributos sin alterar el modelo principal.

---

### Desacoplamiento del sistema legado

Las entidades propias del módulo Compras no dependen físicamente de HFSQL.

La comunicación entre ambos sistemas se realiza exclusivamente mediante la API WinDev.

---

### Evolución por dominios

Cada nuevo requerimiento incorpora nuevas entidades dentro de un dominio claramente definido, evitando modificar innecesariamente estructuras existentes.

---

# 3. Dominios funcionales

El modelo actual puede agruparse en los siguientes dominios.

---

## 3.1 Maestros

Contiene información utilizada por el resto del sistema.

Incluye principalmente:

- proveedores;
- artículos;
- tipos de comprobante;
- tipos de IVA;
- sucursales;
- depósitos;
- configuraciones auxiliares.

En la mayoría de los casos estos datos provienen de sincronizaciones con WinDev.

---

## 3.2 Documentos

Es el núcleo del módulo Compras.

Aquí se registran los documentos comerciales generados durante el proceso de compra.

Actualmente comprende:

- facturas;
- notas de crédito;
- notas de débito;
- remitos.

Este dominio concentra la mayor parte de la lógica del sistema.

---

## 3.3 Impuestos

Este dominio normaliza la información tributaria.

En lugar de almacenar columnas específicas para cada impuesto, el modelo registra cada concepto impositivo como un detalle independiente.

Esta decisión facilita la incorporación de nuevos tributos sin alterar la estructura principal de los comprobantes.

---

## 3.4 Cuenta Corriente

Agrupa las entidades responsables del seguimiento financiero de cada proveedor.

Su función consiste en registrar:

- débitos;
- créditos;
- aplicaciones;
- movimientos.

Actualmente continúa en evolución.

Desde el 27/12/2026 el saldo y los movimientos se calculan desde comprobantes y pagos. La migración empresarial `20261227000000_retiro_compras_cc_movimientos` retiró la tabla derivada de `compras_dev` y el modelo Prisma perdió sus tres relaciones inversas asociadas. Se conservan las operaciones originales y sus saldos individuales. [Documento 14](14-Tesoreria-y-Orden-de-Pago.md#16-retiro-de-compras_cc_movimientos).

`compras_cc_aplicaciones` exige un origen (pago o nota de crédito), un destino (factura o nota de débito) e importe positivo y finito en `DECIMAL(19,6)`. Los tres vínculos con comprobantes tienen claves foráneas con `NO ACTION` al borrar o actualizar. La migración empresarial `20261227001000_integridad_cc_aplicaciones` quedó validada en `compras_dev`. [Documento 14](14-Tesoreria-y-Orden-de-Pago.md#17-integridad-de-compras_cc_aplicaciones-a2).

---

## 3.5 Integración

Este dominio administra la comunicación con WinDev.

Incluye principalmente:

- sincronizaciones;
- estados;
- identificadores utilizados durante la integración;
- información auxiliar requerida para mantener la consistencia entre PostgreSQL y HFSQL.

Su objetivo es desacoplar completamente la lógica documental del mecanismo de integración.

---

## 3.6 Evolución del modelo

La incorporación de nuevos dominios seguirá la misma filosofía utilizada hasta el momento:

- un dominio;
- una responsabilidad;
- un conjunto acotado de entidades;
- mínima dependencia con el resto del sistema.

Este criterio constituye uno de los pilares del diseño del modelo de datos.

---

**Fin de la versión 0.1**

Próxima versión:

- Capítulo 4 — Modelo Relacional.
- Capítulo 5 — Evolución del Modelo.


---

## 3.7 Tesorería

La migración empresarial `20261227002000_tesoreria_base`, validada en `compras_dev`, crea `compras_tesorerias`, `compras_cuentas_financieras` y `compras_tesorerias_operadores`. Cada cuenta pertenece a una Tesorería y admite los tipos caja y banco en ARS. La autorización es única por Tesorería y UUID de usuario SES. El responsable y los operadores apuntan lógicamente a `ses_global`, con validación de pertenencia a la empresa en el backend.

La inicialización por empresa crea Tesorería General y Caja General ARS mediante claves de sistema únicas. Al repetirla se conserva la configuración. [Modelo y validación](14-Tesoreria-y-Orden-de-Pago.md#18-modelo-base-de-tesorería).

La migración `20261227003000_tesoreria_movimientos`, aplicada en `compras_dev`, agrega `compras_tesoreria_operaciones` para la identidad y el resultado de los actos, `compras_tesoreria_transferencias` para el estado y las fechas del traspaso, y `compras_tesoreria_movimientos` para calcular los saldos desde los registros. La migración no carga fondos. [Movimientos y validación](14-Tesoreria-y-Orden-de-Pago.md#19-movimientos-de-tesorería).

La migración `20261227004000_orden_pago_directa`, aplicada en `compras_dev`, agrega `compras_ordenes_pago_permisos` por UUID de usuario y amplía pagos, medios, aplicaciones y movimientos de Tesorería. Registra la numeración y las identidades de ejecución y anulación, vincula el egreso con la orden y conserva la aplicación anulada con su fecha. Los pagos anteriores conservan sus datos. [Orden de Pago directa y validación](14-Tesoreria-y-Orden-de-Pago.md#20-orden-de-pago-directa).

La migración `20261227005000_anticipos_proveedores`, aplicada en `compras_dev`, distingue los anticipos en `compras_pagos` y registra operador e identidad de aplicación y de reversión en `compras_cc_aplicaciones`. Los anticipos requieren estado. Al revertir una aplicación de anticipo se exige fecha válida, operador, motivo e identidad. [Anticipos y validación](14-Tesoreria-y-Orden-de-Pago.md#21-anticipos-a-proveedores).

La migración `20261227006000_aplicacion_notas_credito`, aplicada en `compras_dev`, admite el UUID del operador como autor de una aplicación sin pago asociado. La aplicación vincula una nota de crédito y una factura en `compras_cc_aplicaciones`, con la precisión exacta de los saldos y los mismos datos de identidad y reversión usados en anticipos. [Aplicación de notas de crédito](14-Tesoreria-y-Orden-de-Pago.md#22-aplicación-de-notas-de-crédito-a-facturas).

---

# 4. Modelo Relacional

## 4.1 Principios generales

El modelo relacional del módulo Compras fue diseñado siguiendo un criterio de especialización funcional. Cada entidad representa un concepto del negocio y mantiene responsabilidades claramente definidas.

## 4.2 Clasificación de entidades

### Entidades maestras

- Proveedores
- Artículos
- Tipos de comprobante
- Tipos de IVA
- Sucursales
- Depósitos

### Entidades transaccionales

- Comprobantes
- Detalle de comprobantes
- Remitos
- Detalle de remitos
- Movimientos de cuenta corriente
- Aplicaciones

### Entidades auxiliares

- Sincronizaciones
- Estados de integración
- Parámetros

## 4.3 Organización documental

El modelo abandonó el esquema de una tabla por tipo de comprobante. La especialización se obtiene mediante el tipo documental y no mediante estructuras duplicadas.

## 4.4 Normalización tributaria

IVA y tributos se almacenan en estructuras especializadas para facilitar la incorporación de nuevos conceptos impositivos sin modificar la estructura principal del comprobante. `compras_comprobantes_tributos_detalle.tributo_id` conserva la identidad tributaria y `tributos_roles_id` opcional conserva el rol externo vigente (`1 = Impuesto`, `2 = Percepción`, `3 = Retención`). El campo de rol no posee FK local porque el catálogo se obtiene de WinDev; backend valida el rol antes de persistir y Retención todavía no está soportada para registración.

## 4.5 Modelo documental

```text
Proveedor
    │
    ▼
Comprobante
    ├──► Detalle
    ├──► IVA
    ├──► Tributos
    └──► Cuenta Corriente
```

El origen documental se representa mediante `compras_documentos`, entidad permanente que conserva metadatos y referencias del PDF almacenado fuera de PostgreSQL, JSON extraído versionado, auditoría mediante UUID externos de `SES_GLOBAL` y un vínculo exclusivo con el comprobante o remito resultante. El documento permanece `PENDIENTE` hasta su cierre y luego queda `PROCESADO`.

Las equivalencias confirmadas se conservan en `compras_articulos_mapeo_codigo_proveedor` y `compras_articulos_mapeo_descripcion_proveedor`. Ambas relacionan proveedor y evidencia normalizada con el identificador maestro HFSQL; no convierten a PostgreSQL en maestro de artículos. `compras_articulos_cache` es sólo un catálogo auxiliar para candidatos aproximados.

`compras_articulos_cache` mantiene un snapshot independiente dentro de cada base empresarial. WinDev/HFSQL es la fuente de verdad del maestro; la caché sirve para matching documental, búsqueda fuzzy e identificación local y no debe considerarse autoridad sobre costo, impuestos u otra información económica que requiera vigencia inmediata. La sincronización hace upsert por `hfsql_articulos_id`, conserva campos no modelados en `extra`, no elimina automáticamente ausentes y persiste `updated_at_hfsql` sin desplazar los componentes del timestamp naive recibido.

`compras_sync_status`, con `proceso = articulos`, registra estado, cursor, estimación, registros procesados, inicio, finalización y último error de la ejecución correspondiente a esa base empresarial. El registro es operativo y no convierte la caché en fuente maestra.

Los importes económicos de comprobantes, detalle, IVA, tributos y cuenta corriente se persisten con seis decimales. `compras_comprobantes_detalle.ajuste_precision_neto` registra exclusivamente la diferencia entre el neto fiscal objetivo de la línea y el neto recalculado; no redistribuye el residual ni altera costo o cantidad. La cabecera, IVA y tributos globales pueden conservar el pie fiscal confirmado mientras el detalle mantiene los importes operativos recalculados.

### Control de diferencia del total

La migración `20260918000000_control_diferencia_total_comprobantes` agrega a `compras_comprobantes`:

| Campo | Tipo | Uso |
| --- | --- | --- |
| `total_calculado_control` | `DECIMAL(18,6) NULL` | Snapshot del Total SES reconstruido independientemente. |
| `diferencia_calculo_abs` | `DECIMAL(18,6) NULL` | Diferencia absoluta contra el Total Final Documental. |
| `diferencia_aceptada_por_usuario_id` | `UUID NULL` | Usuario autenticado que aceptó la banda intermedia. |
| `diferencia_aceptada_at` | `TIMESTAMPTZ(6) NULL` | Timestamp de aceptación generado por servidor. |

La restricción `compras_comprobantes_aceptacion_diferencia_par_check` exige que UUID y timestamp sean ambos `NULL` o ambos `NOT NULL`. El UUID referencia lógicamente a un usuario de `SES_GLOBAL`, pero no posee FK física porque cada comprobante reside en una base empresarial distinta. Los comprobantes históricos anteriores a la funcionalidad pueden conservar los cuatro campos en `NULL`.

Los campos de control sólo se completan cuando existe un Total SES reconstruido de manera independiente. No se crea un snapshot artificial para documentos donde el supuesto total calculado y el documental derivarían del mismo importe.

## 4.6 Modelo de Remitos

Los remitos constituyen un dominio independiente con cabecera, detalle, estado documental, actualización de stock e identificador de integración (operacionID).

## 4.7 Integración con HFSQL

El modelo PostgreSQL evita dependencias físicas con HFSQL y se integra exclusivamente mediante la API WinDev.

---

# 5. Evolución del Modelo

## 5.1 Filosofía evolutiva

El modelo evolucionó acompañando el crecimiento funcional del módulo Compras. Cada migración resolvió una necesidad concreta.

## 5.2 Primera etapa

Infraestructura básica: proveedores, artículos, tipos documentales y comprobantes.

## 5.3 Segunda etapa

Normalización del modelo mediante IVA, tributos y unificación documental.

## 5.4 Tercera etapa

Incorporación de remitos, sincronizaciones, integración de stock y cuenta corriente.

## 5.5 Cuarta etapa

Implementación del protocolo de idempotencia basado en operacionID y confirmación mediante GET.

## 5.6 Línea evolutiva

```text
Modelo inicial
   │
   ▼
Catálogos
   │
   ▼
Comprobantes
   │
   ▼
Normalización tributaria
   │
   ▼
Cuenta Corriente
   │
   ▼
Remitos
   │
   ▼
Integración Node–WinDev
   │
   ▼
Idempotencia
```

## 5.7 Próxima versión

La próxima sesión incorporará Convenciones, Integridad y Migraciones.


---

# 6. Convenciones

## 6.1 Objetivo

El modelo de datos sigue un conjunto de convenciones cuyo objetivo es mantener uniformidad entre las entidades y facilitar su evolución. Estas reglas reducen la complejidad del código, simplifican las migraciones y mejoran la legibilidad del esquema.

## 6.2 Convenciones de nombres

- PostgreSQL utiliza nombres en `snake_case`.
- Las claves primarias se identifican mediante `id`.
- Los identificadores provenientes de WinDev/HFSQL utilizan el prefijo `hfsql_`.
- Las tablas transaccionales poseen tablas de detalle claramente diferenciadas.

## 6.3 Identificadores

Se distinguen dos tipos de identificadores:

- **Locales**, generados por PostgreSQL.
- **Externos**, utilizados para mantener la referencia con HFSQL.

Esta separación permite evolucionar el modelo sin depender de claves físicas del sistema legado.

## 6.4 Precisión numérica

Los importes, cantidades y porcentajes utilizan escalas compatibles con las necesidades contables del módulo, evitando pérdidas de precisión durante cálculos tributarios.

## 6.5 Convenciones de Prisma

Prisma constituye la única capa autorizada para acceder al modelo relacional desde el backend. Las migraciones representan la evolución oficial del esquema y deben mantener compatibilidad con las versiones anteriores.

---

# 7. Integridad y Consistencia

## 7.1 Filosofía

La integridad del modelo no depende exclusivamente de restricciones relacionales. Se obtiene mediante la combinación de restricciones en PostgreSQL, reglas de negocio del backend e integración con WinDev.

## 7.2 Integridad referencial

Las relaciones entre entidades se implementan mediante claves foráneas cuando ambas pertenecen al dominio PostgreSQL.

Las referencias hacia HFSQL se mantienen mediante identificadores externos y son verificadas durante los procesos de sincronización.

## 7.3 Integridad documental

Cada documento debe mantener coherencia entre:

- Cabecera.
- Detalle.
- Información tributaria.
- Estado documental.

La persistencia se realiza mediante transacciones Prisma para asegurar atomicidad dentro del dominio PostgreSQL.

## 7.4 Integridad con WinDev

Las operaciones que afectan stock o costos requieren confirmación del ERP mediante la API WinDev.

Cuando existe incertidumbre, el backend utiliza el protocolo de idempotencia basado en `operacionID` para determinar el resultado definitivo.

## 7.5 Consistencia eventual

Al no existir transacciones distribuidas entre PostgreSQL y HFSQL, la consistencia entre ambos sistemas es eventual y se garantiza mediante:

- confirmación posterior;
- reintentos;
- compensaciones documentales;
- consultas de recuperación.

---

# 8. Migraciones

## 8.1 Historia anterior al baseline

La evolución inicial se realizó mediante scripts SQL manuales secuenciales ubicados en `backend/esquemas_control/`, aproximadamente del `001` al `030`. Estos archivos se conservan sin modificaciones como historia técnica del desarrollo previo al baseline, pero el mecanismo queda cerrado: no deben agregarse nuevas migraciones empresariales con esa numeración.

## 8.2 Baseline empresarial

El historial oficial de Prisma Migrate comienza en:

```text
backend/prisma/migrations/
├── migration_lock.toml
├── 20260817000000_baseline_compras/
│   └── migration.sql
├── 20260819000000_formularios_generales/
│   └── migration.sql
├── 20260822000000_documentos_compras/
│   └── migration.sql
├── 20260827000000_precision_economica_compras_6_decimales/
│   └── migration.sql
├── 20260827001000_ajuste_precision_neto_comprobantes/
│   └── migration.sql
└── 20260912000000_tributos_roles_comprobante/
    └── migration.sql
```

El baseline fue generado inicialmente desde `prisma/schema.prisma` y luego revisado y completado para reproducir el estado físico aprobado de `compras_dev`. Se aplicó desde cero sobre `ses_compras_baseline_test`, base descartable que se conserva temporalmente para futuras pruebas.

La validación comprobó 18 tablas, 178 columnas, PK, FK, UNIQUE, acciones referenciales e índices equivalentes; cinco restricciones `CHECK`; tres índices parciales; una función; un trigger; el identity de `compras_formularios.id`; comentarios SQL; 13 tipos documentales universales; Prisma Client operativo; y `prisma migrate diff` sin diferencias representables por Prisma.

## 8.3 Objetos PostgreSQL especiales

`schema.prisma` describe el modelo utilizado por Prisma Client, pero no representa necesariamente toda la estructura física PostgreSQL. El baseline incorpora explícitamente:

Restricciones `CHECK`:

- `chk_cc_mov_origen`;
- `compras_comprobantes_estado_integracion_check`;
- `compras_formularios_puesto_emision_ck`;
- `compras_formularios_prefijo_ck`;
- `compras_formularios_ultimo_numero_ck`.

Índices parciales:

- `ix_cbte_detalle_articulo`;
- `ix_cc_mov_comprobante`;
- `ix_cc_mov_pago`.

La migración posterior agrega `compras_formularios_tipo_general_uk`, índice UNIQUE parcial sobre `comprobante_tipo_id` cuando `puesto_emision_id IS NULL`. Prisma 5.22 no representa íntegramente este objeto; su definición oficial permanece en `migration.sql`.

Otros objetos preservados:

- función `public.compras_formularios_set_updated_at()`;
- trigger `trg_compras_formularios_updated_at`;
- `compras_formularios.id BIGINT GENERATED BY DEFAULT AS IDENTITY`;
- comentarios SQL vigentes.

Por esta diferencia de representación, todo `migration.sql` generado debe revisarse antes de aplicarse. La revisión debe considerar `CHECK`, índices parciales o funcionales, funciones, triggers, comentarios, SQL específico de PostgreSQL y datos maestros requeridos. Prisma genera gran parte de la migración; el artefacto real versionado y operativo es `migration.sql`.

## 8.4 Datos maestros y datos excluidos

El baseline incluye exactamente los 13 registros universales de `compras_comprobantes_tipo` y el ajuste de su secuencia, porque son necesarios para que una base empresarial nueva funcione.

No incluye proveedores, caché de artículos, comprobantes, remitos, movimientos de cuenta corriente, estados de sincronización ni ningún otro dato empresarial o transaccional. Tampoco incluye filas de `compras_formularios`: son configuración específica de cada empresa, ya sean formularios generales o asociados a puestos, y deberán provisionarse posteriormente.

El índice `ix_comprobantes_periodo_fiscal` no forma parte del baseline. Aunque aparecía en un script histórico, no existe en `compras_dev` y ninguna consulta actual filtra, ordena o agrupa por `periodo_fiscal`. Su necesidad estaba asociada al futuro Libro IVA Compras; cuando ese módulo se implemente, la consulta real determinará mediante una migración nueva si corresponde un índice simple o compuesto. Su ausencia actual no es un error del baseline.

## 8.5 Adopción en compras_dev

Tras validar la reconstrucción desde cero, se registró el baseline en la base existente con:

```text
prisma migrate resolve \
  --applied 20260817000000_baseline_compras \
  --schema prisma/schema.prisma
```

El contenido de `migration.sql` no fue ejecutado sobre `compras_dev`, porque la base ya poseía físicamente la estructura. `migrate resolve --applied` creó `_prisma_migrations` y registró `20260817000000_baseline_compras` como aplicado, con checksum `fc4b3a92bb6503991c3cf1dba587fc95cfa2b8e29484350ff8439d954082e216`.

La verificación posterior informó `Database schema is up to date!`, sin migraciones pendientes, y los datos de negocio permanecieron intactos.

### Primera evolución posterior al baseline

La migración `20260819000000_formularios_generales` fue validada sobre `ses_compras_baseline_test` y aplicada mediante `prisma migrate deploy` en `compras_dev` el 19/08/2026. Volvió nullable `compras_formularios.puesto_emision_id`, instaló la unicidad parcial de formularios generales y convirtió exclusivamente las filas históricas de `NDInt_Cmp` y `NCInt_Cmp` del puesto 1 a `NULL`, preservando prefijos y contadores.

Después del despliegue, `prisma migrate status` informó `Database schema is up to date`. El baseline permaneció inmutable.

### Evoluciones documentales y económicas

`20260822000000_documentos_compras` incorporó `compras_documentos`, sus restricciones e índices y los mapeos aprendidos de artículos. El PDF no se guarda en la base: `pdf_storage_key` referencia el storage empresarial y `pdf_sha256` permite conservar su huella.

`20260827000000_precision_economica_compras_6_decimales` amplió a seis decimales los importes económicos de comprobantes y cuenta corriente. `20260827001000_ajuste_precision_neto_comprobantes` agregó el ajuste explícito por línea. Ambas migraciones fueron verificadas desde cero y como upgrade controlado antes de su despliegue; el cálculo runtime correspondiente utiliza `decimal.js` con `ROUND_HALF_UP`.

`20260912000000_tributos_roles_comprobante` agrega `tributos_roles_id INTEGER NULL` al detalle de tributos. La nulabilidad preserva registros históricos; las altas v2 informan el rol resuelto y backend valida los IDs soportados sin crear una FK local al catálogo WinDev.

`20261125000000_reserva_trabajo_documento` agrega `compras_reservas_documento` en la base de cada empresa: una fila por documento (`documento_id` UUID, clave primaria) con `token`, `instancia_id`, `usuario_id`, `login`, `adquirida_en`, `renovada_en`, `vence_en` y `version`, más el índice `ix_reservas_documento_vence`. Es aditiva (sólo crea la tabla; no inserta ni modifica filas) y su reversión manual es `DROP TABLE "compras_reservas_documento"`. Sostiene la reserva exclusiva de trabajo por factura (ver [Interfaces operativas](../Frontend/Laboratorio2-Interfaces-Operativas.md), 8.3). **Estado de aplicación (27/11/2026): aplicada únicamente en `compras_e2e` (SES TEST E2E)**, con autorización expresa y verificada (registrada en `_prisma_migrations`, tabla de nueve columnas y dos índices); `compras_dev` y las demás bases empresariales **no la tienen todavía**.

`20261130000000_netos_fiscales_comprobante` (30/11/2026) agrega a `compras_comprobantes` las columnas `neto_gravado`, `neto_no_gravado`, `neto_exento` e `iva_total`, todas `DECIMAL(18,6) NULL`. Los comprobantes ya registrados y los que no tienen pie fiscal con netos (facturas B y C, notas de débito sin artículos, notas internas y remitos) no se modifican ni se completan. Es una migración aditiva. Comprobantes con estos campos: Lincoln (neto 133.881,88; IVA 28.115,20) y Nexo (neto 56.167,33; IVA 11.795,14).

**Estado de las bases (01/12/2026).** `compras_dev` y `compras_e2e` están al día con las 15 migraciones (`prisma migrate status`). `compras_dev` se migró el 01/12/2026 con `prisma migrate deploy`: se aplicaron `20261016000000_tributos_identidad_empresa`, `20261125000000_reserva_trabajo_documento` y `20261130000000_netos_fiscales_comprobante`, con respaldo previo (`pg_dump`, huella SHA-256 registrada) y sin cambios en los datos existentes. Cualquier otra base empresarial debe migrarse antes de usar el circuito operativo (tabla `compras_reservas_documento` y columnas de netos). Las pruebas de aislamiento sobre PostgreSQL real requieren una base descartable migrada; la que se usa está atrasada (ver Operación, sección 9).

Modelo de documentos del circuito operativo (07/12/2026): el matching por documento y las ejecuciones económicas con sus confirmaciones están en PostgreSQL (`compras_documentos_matching_operativo` y `compras_ejecuciones_economicas_operativas`, migración aditiva `20261204000000_persistencia_operativa_postgresql`; [documento 11](11-Consolidacion-Persistencia-Operativa-PostgreSQL.md)); los archivos JSON quedan sólo para los laboratorios. El documento guarda en `datos_json` la revisión confirmada y la identidad del proveedor. La confirmación documental (proveedor, tipo, total) es compartida entre circuitos.

`20261207000000_operador_registro_comprobantes_remitos` (07/12/2026) agrega `creado_por_usuario_id UUID NULL` a `compras_comprobantes` y `compras_remitos`: usuario SES de la sesión que registró, sin clave foránea (los usuarios están en `ses_global`). `NULL` en las filas anteriores. Debe aplicarse antes de arrancar el backend que la usa ([documento 12](12-Identidad-y-Vinculacion-de-Usuarios.md), 9.2).

**Estado de las bases (07/12/2026).** `compras_dev` tiene las 18 migraciones; la última se aplicó ese día, con autorización y respaldo previo, sin cambios en los datos existentes. `compras_e2e` tiene 15 y `ses_compras_baseline_test` tampoco tiene la columna del operador: no se modificaron.

## 8.6 Flujo oficial para cambios futuros

```text
Cambio de modelo
    ↓
modificar prisma/schema.prisma
    ↓
generar migración Prisma
    ↓
revisar migration.sql
    ↓
agregar o ajustar SQL PostgreSQL específico, si corresponde
    ↓
probar la migración
    ↓
versionar
    ↓
prisma migrate deploy
```

Toda modificación estructural empresarial debe incorporarse como una migración acumulativa y reproducible dentro de `backend/prisma/migrations/`, preservando los datos existentes y documentando las decisiones funcionales relevantes. No deben crearse nuevos scripts secuenciales en `backend/esquemas_control/`.

## 8.7 Bases empresariales nuevas y existentes

Para una base vacía, `prisma migrate deploy` aplica el baseline y luego todas las migraciones posteriores hasta alcanzar la estructura vigente. Para una base existente, Prisma consulta su `_prisma_migrations`, detecta las migraciones pendientes y `prisma migrate deploy` aplica sólo esas versiones.

Cada base empresarial, por ejemplo `BD_0001`, `BD_0002` o `BD_0003`, compartirá el mismo historial versionado de `backend/prisma/migrations/`, pero mantendrá su propio registro `_prisma_migrations`. Todavía no existe un runner automático para recorrer múltiples empresas.

## 8.8 Relación con la arquitectura multiempresa

La adopción de Prisma Migrate permite mantener todas las bases empresariales con el mismo esquema versionado. `autenticarRequest` expone `req.auth`; `resolverContextoEmpresa` carga `empresaId`, `razonSocial`, `cuit`, `postgresDatabase` y `windevApiUrl`; `prismaEmpresaManager` reutiliza un `PrismaClient` por base; y `resolverPrismaEmpresa` lo expone como `req.prismaEmpresa`.

Proveedores, sincronización, Artículos, Sucursales, Depósitos, IVA Tipos, Status WinDev, Remitos, Comprobantes, numeración interna y FORM Administrativo utilizan el contexto empresarial. La auditoría final de residuos monobase/globales fue completada y el backend empresarial multiempresa quedó cerrado con deudas no bloqueantes. También están implementados la autenticación frontend, el CRUD global de Empresas/Usuarios y la administración por `ADMIN_EMPRESA` de usuarios de su propia empresa. Permanecen pendientes la vinculación de usuarios con WinDev ([documento 12](12-Identidad-y-Vinculacion-de-Usuarios.md)), el provisioning automático, el runner multiempresa y capacidades avanzadas de identidad y permisos.

`DATABASE_URL` conserva funciones técnicas legítimas: datasource del Prisma estándar, health general y plantilla de host, puerto, credenciales y parámetros para `prismaEmpresaManager`; el manager reemplaza únicamente el nombre de base con el `postgresDatabase` obtenido del contexto autenticado. `SES_GLOBAL_DATABASE_URL` corresponde deliberadamente a la base transversal de empresas, usuarios y sesiones.

## 8.9 Separación de SES_GLOBAL

Este baseline corresponde exclusivamente a las bases empresariales de Compras. `SES_GLOBAL` usa `backend/prisma/global/schema.prisma`, datasource `SES_GLOBAL_DATABASE_URL`, cliente generado separado y un historial propio en `backend/prisma/global/migrations/`. Su baseline y la migración que desacopla las sesiones de la empresa fueron formalizados y aplicados; ambos historiales no deben mezclarse.

`SES_GLOBAL` contiene `SesEmpresa → ses_empresas`, `SesUsuario → ses_usuarios` y `SesSesion → ses_sesiones`. Un usuario empresarial pertenece a una empresa; Supervisor/`ADMIN_SES` conserva `empresaId = NULL`. La sesión registra de manera independiente usuario y empresa histórica de emisión. Tiene vigencia de ocho horas; se entrega el token mediante la cookie HTTP-only `ses_session` y se persiste sólo su hash SHA-256, junto con expiración y eventual revocación.

La administración global permite CRUD de empresas y usuarios empresariales; la empresarial limita cada operación de usuario a la empresa autenticada. `ses_usuarios` guarda además, opcionales, `windev_user_id`, `apellido` y `nombre` (migración global `20261208000000_identidad_windev_usuarios`), con unicidad por `(empresa_id, windev_user_id)`: [documento 12](12-Identidad-y-Vinculacion-de-Usuarios.md), 12.12.

## 8.10 FORM Administrativo

FORM Administrativo no es una tabla nueva. Es el concepto funcional de una fila de `compras_formularios` con `puesto_emision_id = NULL`, es decir, una serie documental general dentro de una base empresarial. Un valor no nulo continúa representando una serie por puesto.

`compras_comprobantes_tipo` define qué documento es; `compras_formularios` define cómo se numera. Cada formulario conserva `comprobante_tipo_id`, puesto opcional, `prefijo_nro`, `ultimo_numero`, `activo` y timestamps. El prefijo pertenece al formulario y no se deriva necesariamente del puesto.

La integridad física combina:

- `UNIQUE (puesto_emision_id, comprobante_tipo_id)` para series por puesto;
- `compras_formularios_tipo_general_uk` para una única serie general por tipo.

Esto permite que una serie general y varias series por puesto del mismo tipo coexistan. `NDInt_Cmp` y `NCInt_Cmp` utilizan actualmente series generales independientes. La numeración conserva bloqueo `FOR UPDATE`, incremento y alta dentro de la misma transacción y rollback conjunto.

Queda pendiente un ABM de FORM Administrativo para visualizar formularios, gestionar prefijo, consultar contador, realizar ajustes controlados y activar o desactivar filas. Todo ajuste futuro deberá preservar integridad, concurrencia y trazabilidad. También permanece pendiente revisar la diferencia entre `prefijo_nro` hasta 99999 y `punto_venta SMALLINT`, limitado actualmente a 32767 por el servicio.


---

# 9. Riesgos

## 9.1 Filosofía

Todo modelo de datos representa un equilibrio entre flexibilidad, simplicidad y consistencia. Los riesgos identificados en el modelo actual no corresponden a errores de implementación, sino a decisiones arquitectónicas propias de un sistema que convive con un ERP legado y continúa evolucionando de forma incremental.

## 9.2 Dependencia de sistemas externos

El módulo Compras depende parcialmente de la API WinDev para completar operaciones que afectan al ERP. La disponibilidad de dichas funciones está condicionada a la disponibilidad del servicio de integración.

## 9.3 Consistencia entre PostgreSQL y HFSQL

No existen transacciones distribuidas entre ambos motores. La consistencia se logra mediante:

- protocolo de idempotencia;
- confirmación de operaciones;
- compensaciones documentales;
- consultas posteriores de recuperación.

## 9.4 Sincronización de maestros

Los maestros sincronizados desde HFSQL constituyen una copia operativa. Una interrupción de sincronización puede provocar diferencias temporales entre ambos sistemas.

## 9.5 Evolución del modelo

Persisten dominios en evolución, entre ellos:

- Cuenta Corriente.
- Órdenes de Compra.
- Pagos.
- Libro IVA Compras.

## 9.6 Integridad funcional

Una parte importante de las reglas de negocio continúa ejecutándose dentro del ERP WinDev. PostgreSQL garantiza la integridad estructural; WinDev garantiza parte de la integridad funcional.

## 9.7 Deuda técnica

Se identifican como principales líneas futuras:

- consolidación del modelo de Cuenta Corriente;
- extensión del protocolo de idempotencia;
- conciliación automática entre motores;
- ampliación de la auditoría documental.

---

# 10. Evolución prevista

## 10.1 Filosofía

El modelo fue diseñado para crecer mediante migraciones sucesivas, preservando compatibilidad con las versiones anteriores y evitando reestructuraciones masivas.

## 10.2 Próximos dominios

Se prevé incorporar:

- Órdenes de Compra.
- Recepciones.
- Pagos a Proveedores.
- Libro IVA Compras.
- Captura móvil y reserva multiusuario de documentos (la reserva por documento ya se incorporó con `20261125000000_reserva_trabajo_documento`; resta extender su aplicación y uso).
- Conciliación automática Node–WinDev.

## 10.3 Principios de crecimiento

Toda ampliación deberá respetar los principios definidos en este documento:

- una responsabilidad por dominio;
- mínima duplicación de datos;
- integración exclusivamente mediante la API WinDev;
- evolución mediante migraciones controladas.

## 10.4 Estado del documento

Con esta versión queda documentado el modelo vigente del backend de Compras, incluida su infraestructura documental y su precisión económica.

---

# Referencias

Este documento complementa:

- 01-Filosofia-y-Arquitectura.md
- 03-API-REST.md (en desarrollo)
- 04-Compras-Especificacion-Funcional.md (en desarrollo)
- 05-Integracion-Node-WinDev.md

---

**Fin del documento**
