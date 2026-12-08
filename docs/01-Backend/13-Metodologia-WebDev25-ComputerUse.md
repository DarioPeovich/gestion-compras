# 13 - Metodología WebDev 25 mediante Computer Use

Metodología permanente para modificar la API WinDev/WebDev de SES Compras (`gestionCompras_API`) con un agente de IA que maneja el IDE. Registrada el 07/12/2026 a partir de la prueba de viabilidad realizada ese día sobre una copia experimental, que el propietario consideró satisfactoria. Actualizada el 08/12/2026 con lo aprendido en la etapa I2 ([documento 12](12-Identidad-y-Vinculacion-de-Usuarios.md)), la primera aplicación completa de la metodología.

El documento nació dentro de la copia (`docs\Metodologia_WebDev25_ComputerUse.md`); **esta es la versión vigente**, para que no se pierda si la copia se elimina o se vuelve a crear.

Este documento no autoriza ningún cambio: cada tarea sobre la API requiere autorización expresa.

## 1. Proyectos

| Proyecto | Carpeta | Uso |
| --- | --- | --- |
| Original | `D:\My Sites\gestionCompras_API` | Sólo recibe cambios ya revisados, con autorización. |
| Copia experimental | `D:\My Sites\gestionCompras_API_PruebaIA` | Desarrollo y compilación. |

## 2. Metodología adoptada

1. Desarrollar y compilar sobre la copia independiente.
2. Recuperar los procedimientos completos como texto mediante el portapapeles.
3. Revisar las modificaciones antes de trasladarlas al original.
4. Hacer cambios pequeños y reversibles.
5. Respaldar antes de las pruebas funcionales.
6. Probar con WDTestREST sólo con autorización expresa del propietario: primero las consultas `GET`.
7. Cada operación `POST` que modifique datos requiere autorización específica.
8. No ejecutar, generar ni publicar desde la copia mientras no esté garantizado su aislamiento.

Por decisión del propietario (07/12/2026) **no se construye por ahora una máquina virtual ni otro entorno HFSQL**. Como la copia no puede ejecutarse, en ella sólo se comprueba que compila; las pruebas funcionales son posteriores al traslado al original.

## 3. Aislamiento de la copia

Comprobado el 07/12/2026:

| Componente | Estado | Cómo se comprobó |
| --- | --- | --- |
| Directorio del proyecto y análisis | Apuntan a la copia | Descripción del proyecto |
| 7 elementos (2 conjuntos de procedimientos, 4 consultas, 1 webservice) | Apuntan a la copia | «Copiar ruta» en cada pestaña y pestaña Elementos de la configuración |
| Scripts antes y después de la generación | Vacíos | Descripción de la configuración, General |
| Compilación | Escribe sólo en la copia | Comparación del original por contenido |
| **Ruta de salida al generar** | **No verificada** | El `.wwp` de la copia contiene `D:\My Sites\gestionCompras_API\Exe` |
| **Configuración y log de la API** | **Compartidos con el original** | Código del proyecto: `gsCarpetaTrabajo = "C:\SES\gestionCompras_API"` |
| **Registro del servicio REST local** | **Apunta al original** | `HKLM\SOFTWARE\WOW6432Node\PC SOFT\WEBDEV\25.0\WebservicesREST\gestionCompras_API` |

**La copia no está aislada.** En ella:

- no usar «Generar», «Implementar sitio» ni la prueba de implementación;
- no ejecutar la API (GO, F9, WDTestREST): leería el mismo INI y se conectaría al mismo servidor (`127.0.0.1:4900`, base `gestionVentas`).

La configuración de tipo «Webservice REST» no muestra la carpeta de salida. No se abrió el asistente de generación porque no se sabe si escribe antes de pedir confirmación.

## 4. Manejo del IDE

### 4.1 Acceso

1. Pedir permiso para `webdev25.exe`. El nombre «WEBDEV 25» concede otra entrada y la ventana sigue oculta.
2. Para usar la barra de tareas hace falta «File Explorer» (sólo clic).
3. Para leer código como texto hace falta permiso de lectura del portapapeles.
4. Para cambiar de proyecto, `Ctrl+O` y escribir la ruta completa. Verificar después qué proyecto quedó abierto.

### 4.2 Antes de editar

1. Verificar el directorio en el panel del proyecto.
2. En cada pestaña a modificar: clic derecho, «Copiar ruta en el portapapeles».
3. Tomar huellas SHA-256 del original para compararlas al terminar.
4. Compilar y anotar errores y advertencias (línea base).

### 4.3 Navegar

- Panel Código (abajo): doble clic en el procedimiento.
- Cinta Código: lista desplegable de procedimientos.
- Panel del proyecto (ícono P), «Código»: inicialización y variables globales.

### 4.4 Leer un procedimiento completo como texto

1. Clic en una línea vacía del procedimiento.
2. `Ctrl+A` y `Ctrl+C`.
3. Clic otra vez para quitar la selección **antes de pulsar cualquier otra tecla**.
4. Leer el portapapeles.
5. Confirmar que el título no muestra `*` (sin cambios).

Probado con `obtenerUsuariosGroupWare` (con su bloque comentado final), `leerConfiguracionGestionComprasAPI` e `InicializarConexionSistema`: llegan completos, con tabulaciones y acentos.

- `Ctrl+A` copió sólo el procedimiento actual, no todo el conjunto.
- El portapapeles del usuario se reemplaza.
- El texto puede guardarse en archivos para comparar versiones. Es una copia de lectura: no actualiza el `.wdg`, que es binario.

### 4.5 Editar

- Cambios chicos: clic en la posición, ampliar la imagen para confirmar el cursor y recién entonces borrar o escribir.
- Verificar cada cambio copiando el procedimiento como texto.
- Guardar con `Ctrl+S`.
- **No pegar un procedimiento completo sobre sí mismo:** `Ctrl+A` y `Ctrl+V` no lo reemplazan, crean un duplicado que no compila (07/12/2026). Si ocurre, «Abrir» → «Volver a cargar el documento» descarta lo no guardado.
- Para cambios mayores, reemplazar por bloques: cursor en la primera línea, `Home`, `Shift+Abajo`, `Shift+Fin` y pegar. Se conserva la sangría.
- Verificar el resultado comparando el texto copiado con el aprobado.
- Para un bloque largo: cargar el portapapeles desde un archivo, clic en la primera línea, `Home`, `Shift`+clic al final de la última y pegar. El editor puede realinear las declaraciones: comparar el texto, no la columna.

### 4.6 Compilar

Proyecto, «Recompilar y sincronizar», «Recompilar proyecto». Revisar el panel «Errores de compilación» (ícono rojo de la izquierda).

Compilar no es probar: no verifica el comportamiento.

### 4.7 Tratamiento específico de excepciones

**Escribir `CASE EXCEPTION:` no alcanza** (comprobado el 07/12/2026). El bloque sólo se ejecuta si el procedimiento tiene activada la opción; si está apagada, **compila igual, sin errores ni advertencias**.

1. En la franja de encabezado del procedimiento, clic en «En caso de excepción: por programa».
2. Pestaña «Si se produce un error fatal (Excepción)»: marcar «Implementar un proceso de error específico» y dejar «Ejecutar proceso de error ('CASE EXCEPTION:' en el código)».
3. Aceptar, guardar y recargar el documento.
4. Verificar que el encabezado muestre «En caso de excepción: ejecutar CASE EXCE…».

La opción es una propiedad del procedimiento: **copiar y pegar el texto no la traslada**. Hay que repetir estos pasos en el original. El comentario `//// Gestión automática de excepciones` que agrega el IDE no la activa por sí solo.

### 4.8 Agregar un punto de entrada REST

Comprobado el 08/12/2026. Abrir `WebserviceREST.wdrest` de la copia, seleccionar una entrada equivalente, «Duplicar», y en la nueva cambiar «Recurso» y «Procedimiento asociado». Revisar que la entrada original no haya cambiado, guardar y recompilar. El botón de código junto al procedimiento asociado lo abre directamente.

### 4.9 Comportamientos de WLanguage comprobados (08/12/2026)

- `StringToJSON` no lanza excepción ante un JSON malformado: hay que consultar `ErrorOccurred`. **Tolera la coma sobrante** al final de un objeto.
- `jBody.campo..Exist` detecta un campo ausente; `jBody.campo..Type` distingue texto (`wlString`, `wlAnsiString`, `wlUnicodeString`).
- Acceder a un campo cuando la raíz no es un objeto produce una excepción («El variant no es un objeto»).
- `HLockFile(…, hLockWrite)` funciona con archivos declarados con `HDeclareExternal` entre solicitudes del webservice: rechaza sin esperar y permite leer.

## 5. Pruebas funcionales

Se ejecutan con WDTestREST sobre el original, que trabaja contra el HFSQL local (`127.0.0.1:4900`).

> **Probar equivale a desplegar en la PC (comprobado el 07/12/2026).** IIS sirve `/apicompras` desde `D:\My Sites\gestionCompras_API\Exe\gestionCompras_API.wdl`, y es la API que usa el backend (`WINDEV_API_URL=http://localhost`). «Modo de prueba» → «Depurar Webservice» abre `WWINST.EXE`, que **regenera ese archivo antes de mostrar ninguna confirmación**. La autorización para probar debe incluir expresamente el despliegue local. La documentación de PC SOFT presenta depurar y desplegar como pasos separados; no alcanza para esta instalación.

Secuencia comprobada: «Depurar Webservice» → «Implementar Webservice en el equipo local» → «Adelante» → «Terminar» → «Ejecutar prueba … herramienta de prueba del editor» → «Iniciar prueba». El despliegue **permanece** al cerrar la prueba.

**WDTestREST abre con `POST` seleccionado** y su autocompletado ofrece URLs de escritura (`…/vincular`): elegir el método, escribir la URL y revisar ambos antes de «Enviar». Requiere permiso propio para `wdtestrest.exe`; el asistente de instalación, para `wwinst.exe`.

Para terminar el asistente: «Terminar» → «Cerrar». Después de cada despliegue, registrar el SHA-256 del `.wdl` servido.

**Al ejecutar tandas:**

- Espaciar las solicitudes (1,5 a 2 segundos): muy seguidas, el servidor responde 500 `ERR_MAX_CONNECTION` (máximo 10 conexiones).
- Comprobar los datos después de cada solicitud que no deba escribir: la respuesta sola no lo demuestra.
- Para comparar datos, exportar la tabla desde HFSQL Control Center («Copiar todo») antes y después y comparar el SHA-256. La ventana puede abrirse en un segundo monitor, invisible para las capturas: traerla al principal.
- Una pausa o una falla provocada para probar bloqueos y excepciones es una **versión temporal**: requiere autorización, se activa sólo con valores ficticios, y al terminar se retira, se compara el texto con el aprobado, se recompila y se vuelve a desplegar.

Antes de cada tanda:

1. autorización expresa del propietario, indicando qué endpoints se prueban y que se reemplazará la API local;
2. respaldo del proyecto original y, si se va a escribir, de los datos afectados;
3. primero `GET /apicompras/status` y luego las demás consultas;
4. los `POST`, al final y cada uno con autorización específica.

## 6. Limitaciones y pendientes

- El aislamiento de la copia sigue sin resolverse (sección 3).
- Ubicar el cursor por posición en pantalla sirve para cambios puntuales, no para refactorizaciones grandes.
- El INI de la API tenía la contraseña de HFSQL vacía (observado el 07/12/2026). Conviene revisarlo.
- Sólo se revisó una parte del código: no está descartado que existan otras conexiones o rutas fijas.

Si se decide aislar la copia, la prueba de viabilidad propuso: servidor HFSQL de pruebas en otra instancia o máquina virtual (otra base en el mismo servidor no alcanza, porque `obtenerUsuariosGroupWare` tiene fijo `CSGroupWare`), datos ficticios, usuario exclusivo, carpeta `C:\SES` propia y resolución del registro REST y de la ruta de salida. **Nada de esto está hecho ni aprobado.**
