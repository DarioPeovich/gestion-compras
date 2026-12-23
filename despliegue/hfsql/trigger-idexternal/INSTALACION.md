# Trigger `TRG_IDExternal`: instalación en un servidor HFSQL

Impide que un usuario nuevo del GroupWare automático quede con el `IDExternal` de otro. Contexto y pruebas: [documento 12, sección 14](../../../docs/01-Backend/12-Identidad-y-Vinculacion-de-Usuarios.md).

Requiere **HFSQL Client/Server** (no funciona con HFSQL Classic). Se instala **una vez por servidor y base de GroupWare**.

Gestión Ventas lo instala al arrancar si falta (documento 12, 14.11); estos pasos quedan para instalarlo o revisarlo a mano. **Pendiente:** validar el instalador de Gestión Ventas en otra PC y los permisos HFSQL necesarios para que instale el trigger automáticamente.

## Archivos

| Archivo | Uso |
| --- | --- |
| `TRG_IDExternalHeredado.wl` | Fuente legible del procedimiento (WLanguage) |
| `trg_prueba/` | Proyecto WinDev 25 mínimo. Su análisis (`trg_prueba.wdd`) tiene `COL_TriggerPrueba` como procedimiento almacenado; el Control Center lo carga desde ahí. Copiar la carpeta completa |

El nombre `Prueba` viene de la validación; se conserva para instalar exactamente lo probado.

## Pasos (HFSQL Control Center)

1. Conectarse al servidor como administrador y abrir la base del GroupWare (`CSGroupWare`).
2. Anotar el estado previo de `GPU_WebUser` (`UserID`, `IDExternal`).
3. **Stored procedures** → **Update the sets** → elegir `trg_prueba/trg_prueba.wdd` → marcar `COL_TriggerPrueba` → **Terminar**. Debe informar que la actualización fue exitosa. Si la lista aparece vacía, la base ya tiene esa misma versión.
4. **Triggers** → **Nuevo**:
   - Nombre: `TRG_IDExternal`
   - Procedimiento: `COL_TriggerPrueba.TRG_IDExternalHeredado`
   - **Después** de ejecutar las funciones HFSQL
   - Sólo **Agregar**
   - Archivo: `GPU_WebUser.fic` de la carpeta que usa la aplicación (en desarrollo, `Gpw_gestionVentas\GPU_WebUser.fic`; puede haber más de una carpeta)
5. Verificar que figure como **Activo**.

## Comprobación

En el GroupWare: editar y guardar un usuario vinculado, crear un usuario nuevo y revisar en `GPU_WebUser` que el nuevo tenga `IDExternal` vacío y que los demás no hayan cambiado.

## Si falla o hay que quitarlo

Si el alta muestra un error fatal, **desactivar** el trigger (casilla **Activo**). El fallo no deshace el alta: el usuario nuevo puede quedar con el valor heredado y hay que revisarlo. Quitar el trigger no modifica datos.

Los valores repetidos anteriores a la instalación no se corrigen solos. En SQL, el archivo se nombra con su carpeta: `"Gpw_gestionVentas\GPU_WebUser"`.

## Modificar el procedimiento

Editarlo en el análisis de `trg_prueba`, generar el análisis **sin sincronizar datos**, repetir el paso 3 y probarlo primero en una copia de la base. No usar `HAlias` en el procedimiento: en el servidor falló.

No se comprobó si el trigger sobrevive a la restauración de un respaldo ni a la actualización del servidor HFSQL: después de cualquiera de las dos, repetir el paso 5 y la comprobación.

**Límite de la copia guardada:** algunos archivos de `trg_prueba/` conservan la ruta original (`D:\My Projects\temp\trg_prueba`). El Control Center listó el procedimiento desde esta copia en la misma PC donde existe esa carpeta; no se probó en otra. Si no lo lista, crear un análisis nuevo y pegar `TRG_IDExternalHeredado.wl` en un conjunto `COL_TriggerPrueba` asociado como procedimiento almacenado.
