# Experimento de autocorrección económica — Baidist

`autocorreccionEconomiaBaidist.js` reproduce de forma aislada la etapa `ECONOMIA` para la Factura A Baidist `0013-00044198`. Reutiliza los contratos, proyectores y evaluadores de SES, pero no forma parte del Wizard ni modifica servicios, rutas o datos productivos.

## Modos

Desde `backend/scripts/experimentos`:

```text
node autocorreccionEconomiaBaidist.js
node autocorreccionEconomiaBaidist.js --simular
node autocorreccionEconomiaBaidist.js --ejecutar --confirmo-llamadas-reales
node --test autocorreccionEconomiaBaidist.test.mjs
```

- Sin argumentos prepara y audita el snapshot, sin llamar a OpenAI.
- `--simular` ejecuta el ciclo con respuestas guionadas, sin llamar a OpenAI.
- `--ejecutar --confirmo-llamadas-reales` habilita hasta dos inferencias reales. Requiere autorización explícita para cada ejecución experimental.
- La prueba automatizada no usa base de datos ni red.

El acceso a PostgreSQL está envuelto por una guarda que permite sólo lecturas y aborta ante cualquier escritura. WinDev se consulta únicamente mediante `GET`. La única escritura prevista es un JSON local `resultado-baidist-autocorreccion-*.json` en esta carpeta.

## Evidencia y seguridad

Los JSON de resultados pueden contener datos reales de facturas, entradas completas, respuestas del modelo y metadatos del proveedor. Permanecen ignorados y no deben versionarse, copiarse a documentación ni compartirse sin una revisión específica. Tampoco deben versionarse `.env`, credenciales ni `node_modules`.

El primer prompt excluye la regla económica confirmada y el criterio de control. Si hay un segundo intento, éste recibe por diseño la primera hipótesis y la evaluación detallada de SES; que repita una fórmula descubierta en el primer intento no constituye filtración del criterio externo.

El resultado comprobado y sus límites están documentados en `docs/01-Backend/08-Investigacion-IA-Contextual-Review-V2.md`, sección 12.
