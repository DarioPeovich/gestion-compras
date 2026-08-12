# Estado actual del proyecto

Versión vigente: **Compras v1.1.0**

Última actualización: **12/08/2026**

## Punto de corte y etapa vigente

```text
Compras V1
    ✅ cerrado

Etapa actual
    Infraestructura Documental / Importación Inteligente

Trabajo de identidad
    surgió como prerrequisito de captura móvil

Infraestructura GroupWare
    ✅ preparada

Usuarios SES
    ⚪ pendientes

Próximo foco
    diseño del Repositorio Documental
```

La primera versión productiva de `NuevoComprobante.jsx` y la consolidación estructural de Compras V1 están cerradas. Las mejoras incrementales registradas no reabren esa etapa.

La infraestructura de identidad no constituye un módulo prioritario independiente: apareció durante el diseño del portal y la captura móvil del futuro Repositorio Documental.

## Backend

Estado aproximado: **80 %**

### Funcionalidades implementadas

- Sincronización automática e incremental de Proveedores con caché operativa PostgreSQL
- Sincronización de Artículos
- Caché local PostgreSQL
- Tipos de comprobantes
- Facturas
- Notas de Crédito
- Notas de Débito
- Remitos
- Actualización de costos
- Actualización de stock
- Integración Node ↔ WinDev para comprobantes, implementada y validada
- Protocolo idempotente de comprobantes finalizado
- Subsistema de verificación de disponibilidad mediante `GET /api/status` y `GET /api/status/windev`

### Pendiente

- Órdenes de Compra
- Recepciones
- Cuenta Corriente
- Pagos
- Infraestructura Documental / Importación Inteligente
- Libro IVA Compras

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
- Validación final defensiva de la selección de costo antes de enviar el comprobante al backend, independiente del cálculo y la validación de `Total Factura`
- Control obligatorio de Total Factura para Facturas y Notas de Crédito
- Comparación de `totalManual` contra `sumaCalculada` con tolerancia absoluta de 0,05
- Cancelación inteligente basada en datos significativos ingresados
- Browser incremental de proveedores por razón social o CUIT, con actualización manual integrada y persistencia mediante `proveedor_id`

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

- En artículos combustibles, ICL e IDC son editables, el Impuesto Interno se calcula como `ICL + IDC` y permanece en modo de sólo lectura.
- En artículos no combustibles, ICL e IDC permanecen en cero y el Impuesto Interno es editable.
- El total del comprobante incorpora únicamente el Impuesto Interno.
- ICL e IDC constituyen exclusivamente la apertura informativa exigida por ARCA y no se adicionan nuevamente al total.
- La misma regla se aplica en React y Node.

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

La numeración es asignada exclusivamente por el backend mediante `compras_formularios`, separada por puesto de emisión y tipo documental. El puesto se obtiene desde `COMPRAS_PUESTO_EMISION_ID`; `sucursalId` no cumple esa función. El formulario se bloquea con `SELECT ... FOR UPDATE` y su contador se incrementa dentro de la misma transacción Prisma que crea el comprobante.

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

### Total Factura

En modo detallado, `sumaCalculada` utiliza `subtotalNeto` e IVA directo de los ítems. En modo simplificado utiliza la base y el IVA de las filas manuales. Esto reduce la dependencia de estado derivado potencialmente desactualizado.

Para Facturas y Notas de Crédito, Total Factura es obligatorio, debe ser positivo y debe coincidir con `sumaCalculada` dentro de una tolerancia absoluta de 0,05. `totalManual` actúa como control final contra el comprobante físico o informado por el proveedor. La regla no aplica a Remitos no valorizados.

### Feedback y cancelación

- `SESToastProvider` está integrado globalmente y mantiene el aviso general junto con los errores locales de validación. Los toast se presentan debajo de la barra superior. Los `alert` existentes no fueron migrados en su totalidad.
- `SESConfirmDialog` es un diálogo controlado de Feedback, con variantes `default` y `danger`, overlay, semántica accesible, cierre con Escape y foco inicial en la acción segura.
- `NuevoComprobante` deriva `tieneDatosIngresados` sin mantener un dirty flag mediante efectos.
- La detección considera proveedor, numeración, fechas o período modificados, selección manual de tipo cuando corresponde, cambio de modo, ítems, conceptos, filas IVA significativas, tributos, importes, motivo, stock y sucursal seleccionada por el operador.
- Se excluyen categoría, fechas y período iniciales automáticos, tipo o depósito autoasignados, sucursal inicial de contexto, fila IVA técnica vacía, IVA derivado de ítems, listas maestras, carga, errores y valores calculados.
- Con el formulario limpio, Cancelar ejecuta `onCancelar` directamente. Con datos significativos, `SESFooterActions` abre el diálogo y permite continuar cargando o confirmar la salida.
- El `window.confirm` de Cancelar fue eliminado. El correspondiente al cambio de modo detallado/simplificado permanece pendiente.

### Validación técnica

- ESLint correcto en `SESConfirmDialog.jsx` y `SESFooterActions.jsx`.
- `NuevoComprobante.jsx` conserva errores preexistentes fuera del alcance de esta consolidación.
- `git diff --check` correcto.
- `npm run build` afectado por una instalación externa conocida de npm.
- Build local exitoso con Vite 8.0.16: 1875 módulos transformados.
- Implementación validada mediante build e inspección; prueba interactiva completa de `SESConfirmDialog` pendiente a cargo del operador.

### Pendiente

- Mensaje visual de error en búsquedas de artículos.
- Presentación de alícuota IVA 10,50 %.
- Mejora del mensaje exitoso para identificar claramente tipo, número definitivo, total y resultado del alta.
- Confirmación operativa cuando un comprobante con artículos se registra con `Actualizar stock` desmarcado, sin aplicarla a documentos que no manejan stock.
- Idempotencia local general del alta documental ante reenvíos posteriores a una respuesta perdida.
- Movimientos de cuenta corriente para notas internas.
- Sustitución del `window.confirm` del cambio de modo.
- Confirmación definitiva del mapeo del id de artículo en Remitos.
- Asociación de Remitos con Facturas y Órdenes de Compra.
- Reversa o anulación de stock en WinDev.
- Reintentos o compensación de operaciones con resultado incierto.
- Órdenes de Compra, Recepciones, Cuenta Corriente y Pagos a Proveedores.
- Infraestructura Documental / Importación Inteligente y Libro IVA Compras.
- Documentación detallada del frontend y documentación final DOCX.

---

## Infraestructura Documental / Importación Inteligente

Esta es la etapa vigente. Su arquitectura conceptual es:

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

OCR es una capacidad dentro de este flujo y no constituye por sí solo la arquitectura documental.

Todavía no existe un diseño físico definitivo para la entidad Documento, tablas del repositorio, almacenamiento, estados, captura desde PC o celular, QR temporal, portal móvil ni bandeja de documentos pendientes. Estos elementos son próximos diseños; no son funcionalidades implementadas.

### Reglas funcionales de matching definidas

1. Cuando el comprobante informa código del artículo del proveedor, `proveedorId + codigoProveedor` es la fuente de verdad.
2. Si no existe `codigoProveedor`, se utiliza `proveedorId + descripcionNormalizada` contra mapeos aprendidos.
3. Si tampoco existe un mapeo, se realiza una búsqueda aproximada sobre la caché de artículos para ofrecer candidatos al operador.
4. El código de barras no es criterio inicial para OCR de compras porque normalmente no aparece en facturas de proveedor.
5. IA/OCR tiene como responsabilidad principal la extracción estructurada.
6. La decisión de equivalencia pertenece a SES y no se delega a la IA como fuente de verdad.
7. Las equivalencias confirmadas por el operador podrán alimentar mapeos para futuras importaciones.

### Identidad SES pendiente

La infraestructura WinDev para relacionar GroupWare con un futuro usuario SES está preparada. Continúan pendientes, sin diseño físico en esta etapa:

- modelo o tabla de usuarios SES;
- autenticación y mecanismo de login SES;
- eventual acceso desde WinDev;
- roles y permisos SES;
- eventual desvinculación de identidades.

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

La infraestructura de vinculación implementada utiliza `GPU_User.UserID → GPU_WebUser.IDExternal → futuro ID de usuario SES`. El modelo real de usuarios SES todavía no existe.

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
