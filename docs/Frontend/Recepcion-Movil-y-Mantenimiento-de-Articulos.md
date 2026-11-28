# SES Compras — Recepción móvil de mercadería y mantenimiento asistido de artículos

**Estado:** alcance inmediato aprobado y **no implementado**; visión futura registrada, **sin diseño técnico aprobado ni autorización de implementación**

**Fecha:** 28/11/2026

**Origen:** definición funcional del propietario de SES Compras

## 1. Propósito y alcances

Este documento registra dos cosas distintas, que no deben mezclarse:

| Alcance | Naturaleza | Estado |
| --- | --- | --- |
| **A. Ingreso opcional de códigos de barras faltantes en Preparación de factura** (sección 3) | alcance inmediato **aprobado**, a incorporar **antes de comenzar Review** | pendiente de implementación; contratos técnicos sin diseñar |
| **B. Recepción móvil de mercadería y mantenimiento asistido de artículos** (sección 4) | **visión** de evolución futura | sin diseño aprobado ni autorización |

**La prioridad vigente sigue siendo finalizar SES Compras y ponerlo en producción.** Nada de este documento modifica esa prioridad ni autoriza a implementar.

## 2. Motivación

El empleado de depósito recibe físicamente la mercadería y dispone de información que normalmente no tiene el empleado administrativo: tiene los productos en la mano y puede leer sus códigos de barras. La visión busca aprovechar esa información en el momento en que existe, para que el trabajo administrativo no dependa de tener la mercadería delante.

## 3. Alcance A — inmediato aprobado: códigos de barras faltantes en Preparación de factura

### 3.1 Reglas funcionales aprobadas

- Se incorpora el **ingreso opcional** de códigos de barras **faltantes** en la pantalla de **Preparación de factura**, donde hoy se resuelve el matching, **incluso en artículos cuyo matching ya está resuelto**.
- **No** se permite modificar un código de barras existente.
- **No** se permite reasignar un código que pertenece a otro artículo.
- Un **duplicado** se informa **identificando el artículo propietario**.
- La ausencia del código, o un error al persistirlo, **no bloquea** el matching ni el procesamiento económico.
- El código de barras **no se envía a Terra**.

### 3.2 Ubicación y orden (confirmados por el propietario el 28/11/2026)

La ubicación es la pantalla operativa de **Preparación de factura** ([Interfaces operativas](Laboratorio2-Interfaces-Operativas.md), sección 12), ya implementada y consolidada en el commit `3c9e650`. Las pantallas históricas se conservan sin cambios.

Esta funcionalidad **se incorporará antes de comenzar el desarrollo de Review**. La definición del orden no autoriza por sí sola su implementación.

Esta decisión **reemplaza** la ubicación registrada el 27/11/2026, que situaba el ingreso de código de barras en la futura pantalla de Revisión con una definición funcional pendiente.

### 3.3 Pendiente antes de diseñar

- **Evaluar** la reutilización de endpoints existentes o la creación de un **endpoint WebDev independiente**. La evaluación no está hecha y este documento no define contratos.
- Relevar en WinDev/HFSQL cómo se almacena el código de barras de un artículo y cómo se determina su propietario.

Antecedentes ya conocidos, que la evaluación debe considerar sin darlos por suficientes:

- la ficha de artículo que SES consulta en WinDev informa `cod_barras`;
- el buscador de artículos ya admite la búsqueda por código de barras;
- el código de barras no es criterio de matching del OCR de compras, porque las facturas de proveedor normalmente no lo informan ([Especificación funcional](../01-Backend/04-Compras-Especificacion-Funcional.md));
- el procedimiento WebDev de relación proveedor-artículo ([Integración Node–WinDev](../01-Backend/05-Integracion-Node-WinDev.md)) mantiene el código **del proveedor** y el PackCompra, que son datos distintos del código de barras.

## 4. Alcance B — visión futura (no aprobada para implementar)

Lo siguiente describe una intención de evolución. **No es un diseño técnico aprobado ni una autorización de implementación**; no define pantallas, contratos, datos ni plazos.

### 4.1 Recepción móvil

1. El empleado de depósito fotografía la factura o el remito desde su celular.
2. SES realiza la extracción documental mediante OCR.
3. El empleado puede resolver el matching **escaneando los códigos de barras de los productos físicos**.
4. Si el artículo **existe** en SES pero carece de código de barras, puede incorporarlo.
5. Si el artículo **no existe** en SES, puede guardar el código de barras capturado en el **renglón documental**, aunque el matching permanezca pendiente.
6. El administrativo recupera esa información **sin necesitar físicamente la mercadería**.

### 4.2 Alta de artículos

La evolución se contempla por etapas:

1. **Inicialmente**, el alta de artículos continúa realizándose desde **WinDev**.
2. **Posteriormente**, se contempla el alta desde el celular mediante un endpoint WebDev, ingresando la información mínima necesaria.
3. **Como evolución adicional**, el alta **asistida por IA** mediante fotografías del producto (sesión de **1..N**; dos o tres es una referencia orientativa): la IA podrá proponer descripción, marca, contenido, presentación y otros datos identificables.

Condiciones que acompañan a la visión:

- el **código de barras debe obtenerse y verificarse mediante una lectura fiable** (no se toma por cierto el que proponga la IA a partir de una imagen);
- toda información propuesta por la IA queda **sujeta a verificación y confirmación humana**.

### 4.3 Control físico en depósito

Se contempla el **control físico de la mercadería en depósito**, **separado** de la revisión económica y de la registración administrativa.

## 5. Relación con definiciones existentes

Este documento no redefine los siguientes temas; los relaciona:

- **Alta Inteligente de Artículos** (prevista y no iniciada) está descripta en la [Especificación funcional](../01-Backend/04-Compras-Especificacion-Funcional.md) y en la [Integración Node–WinDev](../01-Backend/05-Integracion-Node-WinDev.md), sección 17. La etapa 4.2.3 corresponde a esa funcionalidad. Se mantiene la frontera allí definida: WinDev/HFSQL es el maestro, Node orquesta y no hay alta automática. Se **mantiene** esa definición de sesiones de **1..N fotografías**; la referencia a «dos o tres» de esta visión es sólo orientativa (confirmado por el propietario el 28/11/2026).
- **Captura móvil de documentos** ya existe como canal de captura; esta visión amplía su uso hacia el depósito.
- **Recepciones** figura en el [Roadmap](../00-Proyecto/Roadmap.md) como etapa no iniciada (recepciones asociadas a órdenes de compra y remitos). La relación entre esa etapa y el control físico de 4.3 está **sin definir**.
- **Consulta/Auditoría en Góndola** sigue siendo un proceso distinto.

## 6. Cuestiones abiertas

No se resuelven en este documento; deben definirse con el propietario cuando corresponda:

- Alcance A: forma de ingreso del código (teclado, lector o cámara) y qué se muestra en artículos que ya tienen código.
- Alcance B: permisos del rol de depósito, convivencia con la reserva exclusiva por documento, destino y vigencia del código capturado para artículos inexistentes, e información mínima para el alta móvil.
