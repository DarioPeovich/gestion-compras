import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

import { prepararAB, RAIZ_RESULTADOS_AB } from '../../scripts/experimentos/abTerraLunaLincoln.mjs'
import { prepararBaidist, RAIZ_RESULTADOS_BAIDIST } from '../../scripts/experimentos/abTerraLunaBaidist.mjs'
import { prepararTrafigura, RAIZ_RESULTADOS_TRAFIGURA } from '../../scripts/experimentos/abTerraLunaTrafigura.mjs'
import { DocumentosComprasError } from './documentosComprasService.js'

const VERSION_RESPUESTA = 'LABORATORIO_2_RESPUESTA_COMPACTA_1'

const CASOS = Object.freeze({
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

const leerJson = async (ruta) => JSON.parse(await readFile(ruta, 'utf8'))

const ejecucionesGuardadas = async (raiz) => (await readdir(raiz, { withFileTypes: true }))
  .filter((entrada) => entrada.isDirectory() && entrada.name.startsWith('ejecucion-'))
  .map((entrada) => entrada.name)
  .sort()
  .reverse()

const cargarUltimaExitosa = async ({ raiz, pdfSha256 }) => {
  for (const nombre of await ejecucionesGuardadas(raiz)) {
    const directorio = path.join(raiz, nombre)
    let metricas
    let respuesta
    try {
      [metricas, respuesta] = await Promise.all([
        leerJson(path.join(directorio, 'metricas.json')),
        leerJson(path.join(directorio, 'respuesta.json')),
      ])
    } catch {
      continue
    }
    if (metricas.estado !== 'COMPLETADA'
      || metricas.estructura?.valida !== true
      || metricas.estructura?.cobertura?.completa !== true
      || metricas.modeloUtilizado !== 'gpt-6.1-terra'
      || metricas.razonamientoUtilizado !== 'low'
      || metricas.pdfSha256 !== pdfSha256
      || respuesta.version !== VERSION_RESPUESTA) continue
    return { ejecucionId: nombre, metricas, respuesta }
  }
  throw new DocumentosComprasError(
    'No existe una ejecución guardada y completa de COMPACTA_1 con Terra Low para este documento',
    404,
    'LABO2_HIDRATACION_SIN_EJECUCION',
  )
}

export const cargarFuenteHidratacionLaboratorio2 = async ({ documentoId, pdfSha256 = null }) => {
  const caso = CASOS[documentoId]
  if (caso == null) {
    throw new DocumentosComprasError(
      'La prueba de hidratación sólo está disponible para Lincoln, Baidist y Trafigura/Puma',
      404,
      CODIGO_CASO_NO_ADMITIDO,
    )
  }

  const preparado = await caso.preparar()
  if (preparado.entrada?.confirmadoPorOperador?.documentoId !== documentoId) {
    throw new DocumentosComprasError('La entrada guardada pertenece a otro documento', 409, 'LABO2_HIDRATACION_IDENTIDAD_INVALIDA')
  }
  if (pdfSha256 != null && preparado.pdf.sha256 !== String(pdfSha256).toLowerCase()) {
    throw new DocumentosComprasError('El PDF actual no coincide con la ejecución guardada', 409, 'LABO2_HIDRATACION_PDF_MODIFICADO')
  }

  const ejecucion = await cargarUltimaExitosa({ raiz: caso.raiz, pdfSha256: preparado.pdf.sha256 })
  return {
    caso: caso.nombre,
    documentoId,
    pdfSha256: preparado.pdf.sha256,
    ejecucionId: ejecucion.ejecucionId,
    entrada: preparado.entrada,
    respuesta: ejecucion.respuesta,
    metricas: {
      modelo: ejecucion.metricas.modeloUtilizado,
      razonamiento: ejecucion.metricas.razonamientoUtilizado,
      estado: ejecucion.metricas.estado,
    },
  }
}

export const CASOS_HIDRATACION_LABORATORIO_2 = CASOS
export const CODIGO_CASO_NO_ADMITIDO = 'LABO2_HIDRATACION_CASO_NO_ADMITIDO'

// Cualquier otro documento: la última ejecución COMPACTA_1 guardada por la pantalla de Laboratorio 2 con PROMPT_3, PROMPT_5 o
// PROMPT_6 (PROMPT_2 no se acepta), con Terra Low,
// COMPLETADA, estructura válida, cobertura completa y mismo PDF. Reutiliza la entrada y la respuesta tal como se guardaron: no
// consulta a la IA, no prepara de nuevo y no escribe. `ejecuciones` es el almacén de ejecuciones de Laboratorio 2.
export const cargarFuenteDesdeEjecucionesGuardadas = async ({ ejecuciones, empresaId, documentoId, pdfSha256 }) => {
  if (pdfSha256 == null) {
    throw new DocumentosComprasError('El documento no informa la huella de su PDF', 409, 'LABO2_HIDRATACION_PDF_MODIFICADO')
  }
  const pdf = String(pdfSha256).toLowerCase()
  const esValida = (registro) => registro.estado === 'COMPLETADA'
    && registro.estructura?.valida === true
    && registro.estructura?.cobertura?.completa === true
    && ['LABORATORIO_2_PROMPT_3', 'LABORATORIO_2_PROMPT_5', 'LABORATORIO_2_PROMPT_6'].includes(registro.versiones?.instrucciones)
    && registro.versiones?.esquema === VERSION_RESPUESTA
    && registro.respuestaOriginal?.json?.version === VERSION_RESPUESTA
    && registro.metricas?.modeloUtilizado === 'gpt-6.1-terra'
    && registro.metricas?.razonamientoUtilizado === 'low'
    && String(registro.versiones?.pdfSha256 ?? '').toLowerCase() === pdf
    && registro.entrada?.confirmadoPorOperador?.documentoId === documentoId
  const registro = (await ejecuciones.listar({ empresaId, documentoId })).find(esValida)
  if (registro == null) {
    throw new DocumentosComprasError(
      'No existe una ejecución guardada y completa de COMPACTA_1 con Terra Low para este documento',
      404,
      'LABO2_HIDRATACION_SIN_EJECUCION',
    )
  }
  return {
    caso: `${registro.documento?.proveedorImpreso?.razonSocial ?? 'Documento'} ${registro.documento?.id ?? documentoId}`,
    documentoId,
    pdfSha256: pdf,
    ejecucionId: registro.ejecucionId,
    entrada: registro.entrada,
    respuesta: registro.respuestaOriginal.json,
    metricas: { modelo: registro.metricas.modeloUtilizado, razonamiento: registro.metricas.razonamientoUtilizado, estado: registro.estado },
  }
}
