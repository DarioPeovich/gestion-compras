# Automatización Puma — POC Playwright

## Propósito

Automatizar el acceso al portal Puma y la exportación de movimientos para una futura conciliación con SES/Fusionm. La implementación actual es un POC funcional.

## Scripts

`probarSesionPuma.js` abre Chromium visible con un perfil persistente. Permite completar manualmente la autenticación Microsoft/Puma, espera hasta 15 minutos e informa `AUTENTICADO`, `REQUIERE_LOGIN` o `ERROR`.

```powershell
node backend/scripts/puma/probarSesionPuma.js
```

`descargarMovimientosPuma.js` reutiliza el mismo perfil, accede a `MovimientosEstacion`, completa el intervalo solicitado, exporta un XLSX y valida que la descarga finalice y produzca un archivo no vacío. `--desde` y `--hasta` son obligatorios y usan el formato `DD/MM/YYYY HH:mm`.

```powershell
node backend/scripts/puma/descargarMovimientosPuma.js --desde "01/09/2026 00:00" --hasta "30/09/2026 23:59"
```

El script de descarga informa `AUTENTICADO` y `DESCARGA_OK` cuando completa la exportación, `REQUIERE_LOGIN` cuando la sesión no es reutilizable y `ERROR` ante un fallo.

## Directorios locales

- `backend/.local/puma-profile/`: perfil persistente de Chromium.
- `backend/.local/puma-downloads/`: archivos XLSX descargados.

`backend/.local/` está ignorado por Git y nunca debe versionarse: puede contener el perfil Chromium, cookies, una sesión autenticada y descargas.

## Flujo actual

La primera utilización puede requerir autenticación manual mediante `probarSesionPuma.js`. Después, ambos scripts reutilizan el perfil mientras la sesión continúe válida. Si la sesión vence o cambian las credenciales, puede ser necesaria una nueva autenticación manual; no existe una duración garantizada.

## Pendientes

- Parseo del XLSX.
- Conciliación.
- Integración WinDev/HFSQL.
- Aviso operativo ante sesión vencida.
- Robustez frente a cambios del portal.
- Automatización final desde SES.
- Confirmar que el runtime Node cumpla el requisito de Playwright.
