// Casos fijos de la prueba de hidratación de Laboratorio 2 (datos de facturas reales). Sólo desarrollo: el paquete de producción
// no incluye este archivo y laboratorio2HidratacionService no lo carga con NODE_ENV=production.
import { prepararAB, RAIZ_RESULTADOS_AB } from './abTerraLunaLincoln.mjs'
import { prepararBaidist, RAIZ_RESULTADOS_BAIDIST } from './abTerraLunaBaidist.mjs'
import { prepararTrafigura, RAIZ_RESULTADOS_TRAFIGURA } from './abTerraLunaTrafigura.mjs'

export const CASOS = Object.freeze({
  '266c09b3-2748-409e-a7cb-b85ddfcd247d': Object.freeze({
    nombre: 'Lincoln A 0004-00254179', preparar: prepararAB, raiz: RAIZ_RESULTADOS_AB,
  }),
  'ed646cdc-6ef0-4bc6-b1b0-74fed8740bc3': Object.freeze({
    nombre: 'Baidist A 0013-00044198', preparar: prepararBaidist, raiz: RAIZ_RESULTADOS_BAIDIST,
  }),
  'd2479e39-43bd-458f-859c-63dede2833dd': Object.freeze({
    nombre: 'Trafigura/Puma A 01111-00197635', preparar: prepararTrafigura, raiz: RAIZ_RESULTADOS_TRAFIGURA,
  }),
})
