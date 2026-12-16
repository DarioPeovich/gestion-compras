import { validarUrlCompras } from './delegacionCompras.js'

// Instancias comerciales permanentes (documento 10, sección 20.8). A es la de SES_INSTANCIA_A_URL, o la de SES_COMPRAS_URL de las versiones anteriores.
export const IDENTIFICADORES_INSTANCIA = Object.freeze(['A', 'B'])

export const leerDireccionesInstancias = (env = process.env) => {
  const direcciones = {}
  const a = env.SES_INSTANCIA_A_URL?.trim() || env.SES_COMPRAS_URL
  direcciones.A = validarUrlCompras(a, 'SES_INSTANCIA_A_URL')
  if (env.SES_INSTANCIA_B_URL?.trim()) direcciones.B = validarUrlCompras(env.SES_INSTANCIA_B_URL, 'SES_INSTANCIA_B_URL')
  return direcciones
}
