// Experimento AISLADO (3): continuidad V3 → Review V2 → NuevoComprobante. Reutiliza las fórmulas de UNA ejecución
// guardada del Laboratorio IA sobre otra factura (experimento 2), proyecta el resultado hacia los contratos de Review,
// valida las reglas traducidas sobre una copia del documento y, con --simular, recorre el camino a NuevoComprobante
// con matching y decisiones de prueba. Sólo lectura: no llama a OpenAI, no escribe en la base (findUnique), no
// confirma Review ni registra comprobantes y no modifica los archivos leídos (SHA-256 antes y después). Imprime un
// informe Markdown; con --salida lo escribe además en el archivo indicado (no versionar: contiene datos reales).
//
//   node proyectarReviewLaboratorioIa.mjs --origen <ejecucion.json> --destino-documento <empresaId>/<documentoId> [--simular] [--salida informe.md]
//   node proyectarReviewLaboratorioIa.mjs --origen <ejecucion.json> --destino-ocr <entrada.json> --destino-datos <documento.json> [--simular] [--salida informe.md]
//
// --destino-ocr    JSON con entrada.observadoEnDocumento (sólo se usa el OCR).
// --destino-datos  JSON con datos_json y json_schema_version del documento (lectura de compras_documentos).
// --simular        agrega la simulación con datos de prueba (artículos, maestro e identidad tributaria ficticios).
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  matrizCompatibilidadReview,
  proyectarEconomiaHaciaReview,
  simularCaminoNuevoComprobante,
  traducirReglasV2,
  validarReglasEnDocumento,
} from './proyeccionReviewLaboratorioIa.js'
import { reutilizarFormulasLaboratorioIa } from './reutilizacionFormulasLaboratorioIa.js'

const argumentos = process.argv.slice(2)
const opcion = (nombre) => {
  const indice = argumentos.indexOf(nombre)
  return indice < 0 ? null : argumentos[indice + 1]
}
const rutaOrigen = opcion('--origen')
const documentoDestino = opcion('--destino-documento')
const rutaOcr = opcion('--destino-ocr')
const rutaDatos = opcion('--destino-datos')
const salida = opcion('--salida')
const simular = argumentos.includes('--simular')
if (rutaOrigen == null || (documentoDestino == null) === (rutaOcr == null || rutaDatos == null)) {
  console.error('Uso: node proyectarReviewLaboratorioIa.mjs --origen <ejecucion.json> (--destino-documento <empresaId>/<documentoId> | --destino-ocr <entrada.json> --destino-datos <documento.json>) [--simular] [--salida informe.md]')
  process.exit(2)
}
const entradas = [rutaOrigen, rutaOcr, rutaDatos].filter((ruta) => ruta != null)
// El informe nunca se escribe sobre una entrada.
if (salida != null && entradas.some((ruta) => path.resolve(ruta) === path.resolve(salida))) throw new Error('--salida no puede ser un archivo de entrada')

const sha256 = (contenido) => createHash('sha256').update(contenido).digest('hex')
const leerJson = async (ruta) => {
  const bytes = await readFile(ruta)
  return { datos: JSON.parse(bytes.toString('utf8')), hash: sha256(bytes) }
}
const { datos: registro, hash: hashOrigen } = await leerJson(rutaOrigen)
const respuesta = registro.respuestaOriginal?.json
if (registro.validacion?.valida !== true || respuesta == null) throw new Error('La ejecución de origen no tiene una respuesta válida')

// Sólo lectura de la base: el contexto del laboratorio (matching vacío) y el documento V2 con findUnique.
const leerDocumento = async (referencia) => {
  const [empresaId, documentoId] = referencia.split('/')
  const backend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  process.loadEnvFile(path.join(backend, '.env'))
  const { default: prismaGlobal } = await import('../../src/config/prismaGlobal.js')
  const { obtenerPrismaEmpresa, desconectarPrismasEmpresa } = await import('../../src/config/prismaEmpresaManager.js')
  const { default: laboratorio } = await import('../../src/services/laboratorioIaService.js')
  const { construirEntradaLaboratorioIa } = await import('../../src/domain/laboratorioIa/entradaInterpretacionIntegral.js')
  try {
    const empresa = await prismaGlobal.sesEmpresa.findUnique({ where: { id: empresaId }, select: { postgresDatabase: true } })
    if (empresa == null) throw new Error(`Empresa ${empresaId} no encontrada`)
    const db = obtenerPrismaEmpresa(empresa.postgresDatabase)
    const contexto = await laboratorio.obtenerContexto({ db, id: documentoId })
    if (contexto.evidencia == null || !contexto.ocrV2) throw new Error('El documento de destino no tiene OCR V2')
    const fila = await db.compras_documentos.findUnique({ where: { id: documentoId }, select: { estado: true, datos_json: true, json_schema_version: true } })
    return {
      descripcion: `documento \`${documentoId}\` leído de PostgreSQL (estado ${fila.estado}, OCR del ${contexto.documento.ocr?.fecha?.toISOString?.() ?? '—'})`,
      entrada: construirEntradaLaboratorioIa({ contexto, matching: [] }),
      datosDocumento: fila.datos_json,
      jsonSchemaVersion: fila.json_schema_version,
    }
  } finally {
    await desconectarPrismasEmpresa()
    await prismaGlobal.$disconnect()
  }
}

const hashes = new Map([[rutaOrigen, hashOrigen]])
let destino
if (documentoDestino != null) {
  destino = await leerDocumento(documentoDestino)
} else {
  const ocr = await leerJson(rutaOcr)
  const documento = await leerJson(rutaDatos)
  hashes.set(rutaOcr, ocr.hash).set(rutaDatos, documento.hash)
  destino = {
    descripcion: `archivos \`${path.basename(rutaOcr)}\` y \`${path.basename(rutaDatos)}\``,
    entrada: ocr.datos.entrada,
    datosDocumento: documento.datos.datos_json,
    jsonSchemaVersion: documento.datos.json_schema_version,
  }
}

// Etapa A: el reutilizador existente, sin cambios.
const reutilizacion = reutilizarFormulasLaboratorioIa({ origen: { entrada: registro.entrada, respuesta }, destino: { entrada: destino.entrada } })
if (!reutilizacion.aplicado) throw new Error(`Formato incompatible: ${reutilizacion.compatibilidad.motivo}`)
// Etapas B-D.
const proyeccion = proyectarEconomiaHaciaReview({ reutilizacion, ejecucionOrigen: registro.ejecucionId })
const traduccion = traducirReglasV2({ reutilizacion, datosDocumento: destino.datosDocumento })
const validacionReglas = validarReglasEnDocumento({ datosDocumento: destino.datosDocumento, jsonSchemaVersion: destino.jsonSchemaVersion, reglas: traduccion.reglas })
const matriz = matrizCompatibilidadReview({ proyeccion, traduccion })
// Etapa E (opcional): datos de PRUEBA. Pack de compra = unidades por bulto leídas; el renglón no reconocido se
// resuelve con la decisión simulada del operador «misma presentación que su hipótesis».
let simulacion = null
let supuestosSimulacion = []
if (simular) {
  const valor = (renglon, componente) => renglon.valores.find((item) => item.componente === componente)?.valor ?? null
  const matchingSimulado = new Map(reutilizacion.renglones.map((renglon) => [renglon.numeroLinea, {
    articuloId: 900000 + renglon.numeroLinea, esCombustible: false, packVenta: '1', packCompra: renglon.rasgos.presentacion.estado === 'RECONOCIDA' ? valor(renglon, 'unidadesPorBulto') : null,
    alicuotaIva: reutilizacion.conciliacion.iva.tasaRedondeada, ivaTipoId: 5,
  }]))
  const decisionesSimuladas = new Map(reutilizacion.renglones
    .filter((renglon) => renglon.rasgos.presentacion.estado !== 'RECONOCIDA' && valor(renglon, 'unidadesPorBulto') != null)
    .map((renglon) => [renglon.numeroLinea, { packCompra: valor(renglon, 'unidadesPorBulto') }]))
  const percepciones = reutilizacion.conciliacion.percepciones.filter(({ importe }) => Number(importe) !== 0)
  supuestosSimulacion = [
    `artículos ficticios 900001-${900000 + reutilizacion.renglones.length}, no combustibles, packVenta 1 y alícuota ${reutilizacion.conciliacion.iva.tasaRedondeada} % (tipo IVA 5 ficticio)`,
    'pack de compra = unidades por bulto leídas en la descripción (lo que el operador confirmaría)',
    ...[...decisionesSimuladas].map(([numeroLinea, { packCompra }]) => `renglón ${numeroLinea}: el operador decide pack de compra ${packCompra} (hipótesis V3, no respaldada)`),
    `percepciones del pie con identidad tributaria ficticia (tributo 99, rol percepción): ${percepciones.map(({ etiqueta, importe }) => `${etiqueta} ${importe}`).join(', ')}`,
  ]
  simulacion = simularCaminoNuevoComprobante({
    datosDocumento: destino.datosDocumento,
    jsonSchemaVersion: destino.jsonSchemaVersion,
    reutilizacion,
    reglas: traduccion.reglas,
    matchingSimulado,
    decisionesSimuladas,
    pieSimulado: {
      proveedorId: 999001,
      tributos: percepciones.map(({ importe }) => ({ tributo_id: 99, tributos_roles_id: 2, importe })),
      impInterno: reutilizacion.conciliacion.impuestosInternos.documental,
      ivaTipoId: 5,
      alicuotaIva: reutilizacion.conciliacion.iva.tasaRedondeada,
    },
  })
}

for (const [ruta, hash] of hashes) {
  if (sha256(await readFile(ruta)) !== hash) throw new Error(`El archivo ${path.basename(ruta)} cambió durante el experimento`)
}

// ── Informe ──
const lineas = []
const escribir = (...texto) => lineas.push(...texto)
const celda = (valor) => String(valor ?? '—').replace(/\|/g, '\\|').replace(/\n/g, ' ')
const comp = (renglon, componente) => renglon.economiaDocumental.find((item) => item.componente === componente)
const corto = (item) => (item == null ? '—' : `${item.valor ?? '—'} · ${item.clasificacion}${item.intervencion ? ` (${item.intervencion})` : ''}`)
const oc = registro.entrada.observadoEnDocumento.comprobante
const dc = destino.entrada.observadoEnDocumento.comprobante
const textoComprobante = (c) => `${c.tipo} ${c.letra} ${String(c.puntoVenta).padStart(4, '0')}-${String(c.numero).padStart(8, '0')} · ${c.proveedorImpreso?.razonSocial ?? ''}`

escribir(
  '# Continuidad V3 → Review V2 → NuevoComprobante — Laboratorio IA (experimento 3)',
  '',
  `- Origen: ejecución \`${registro.ejecucionId}\` · documento \`${registro.documento?.id}\` · ${textoComprobante(oc)}`,
  `- Destino: ${destino.descripcion} · ${textoComprobante(dc)}`,
  `- \`${reutilizacion.version}\` + \`${proyeccion.version}\` · sin OpenAI · sin escrituras · sin confirmación de Review ni registración`,
  '',
  '## Etapa A — Reproducción',
  '',
  '| Renglón | Descripción | Cantidad física | Costo por unidad física | Neto | Categoría del costo |',
  '|---:|---|---:|---:|---:|---|',
  ...reutilizacion.renglones.map((renglon) => {
    const v = (componente) => renglon.valores.find((item) => item.componente === componente)
    return `| ${renglon.numeroLinea} | ${celda(renglon.rasgos.descripcion)} | ${v('cantidadSes')?.valor ?? '—'} | ${v('precioCostoUnitarioSes')?.valor ?? '—'} | ${v('netoLinea')?.valor ?? '—'} | ${v('precioCostoUnitarioSes')?.categoria ?? '—'} |`
  }),
  '',
  `Suma de netos ${reutilizacion.conciliacion.subtotal.calculado} frente a SUBTOTAL ${reutilizacion.conciliacion.subtotal.documental} (${reutilizacion.conciliacion.subtotal.resultado}).`,
  '',
  '## A. Proyección hacia Review',
  '',
  'VERIFICADO es economía documental reproducible, no un costo SES confirmado. Una interpretación semántica (la presentación) no se marca VERIFICADO sólo porque la fórmula se ejecute.',
  '',
  '| Renglón | Presentación | Estado | Neto | Costo por unidad física | Cantidad física | Unidades por bulto | Impuesto interno | Decisiones del operador |',
  '|---:|---|---|---|---|---|---|---|---|',
  ...proyeccion.renglones.map((renglon) => `| ${renglon.numeroLinea} | ${renglon.presentacion ?? 'no reconocida'} | ${renglon.estado} | ${corto(comp(renglon, 'netoLinea'))} | ${corto(comp(renglon, 'precioCostoUnitarioSes'))} | ${corto(comp(renglon, 'cantidadSes'))} | ${corto(comp(renglon, 'unidadesPorBulto'))} | ${corto(comp(renglon, 'impuestoInterno'))} | ${celda(renglon.decisionesPendientes.map(({ componente }) => componente).join(', ') || '—')} |`),
  '',
  `Economía operativa SES: ${proyeccion.conMatching ? 'con maestro informado' : 'sin matching, todos sus datos (artículo, pack de venta, pack de compra, Cantidad SES, costo SES, IVA del maestro, tributos locales) quedan PENDIENTE_MATCHING; ninguno se completa con datos inventados'}.`,
  '',
  'Pie:',
  '',
  ...proyeccion.pie.conceptos.map((item) => `- ${item.claveConcepto}: ${item.valor} (${item.verificacion}) · ${item.clasificacion}: ${item.destinoReview.nota}`),
  `- Total Final Documental ${proyeccion.pie.totalFinalDocumental.valor}: ${proyeccion.pie.totalFinalDocumental.verificacion} · ${proyeccion.pie.totalFinalDocumental.destinoReview.nota}`,
  `- IVA global ${proyeccion.pie.ivaGlobal.valor} (tasa implícita ${proyeccion.pie.ivaGlobal.tasaImplicita} %): ${proyeccion.pie.ivaGlobal.destinoReview.nota}`,
  `- Discrepancias de IVA con el maestro: ${proyeccion.discrepanciasIva.estado} (${proyeccion.discrepanciasIva.motivo ?? ''}).`,
  '',
  'Invalidaciones (dependencias de las propuestas V3 de un renglón con bultos y bonificación):',
  '',
  ...Object.entries(proyeccion.renglones[0].invalidaciones).map(([cambio, afectados]) => `- ${cambio}: ${afectados.join(', ')}`),
  '',
  '## B. Compatibilidad con Review',
  '',
  'Reglas V2 traducidas desde las plantillas V3 por la estructura de su fórmula:',
  '',
  ...[...new Map(traduccion.traducciones.map((item) => [item.plantilla, item])).values()].map((item) => `- ${item.plantilla} \`${item.formula}\` → ${item.destino}: ${item.estado}${item.regla ? ` \`${JSON.stringify(item.regla)}\`` : ` (${item.motivo})`}`),
  traduccion.unificacion == null ? '' : `- Unificación de PRECIO_COSTO: ${traduccion.unificacion.aplicada ? traduccion.unificacion.motivo : `no aplicada (columna ${traduccion.unificacion.semanticaColumnaDescuento})`}.`,
  `- Conflictos: ${traduccion.conflictos.length === 0 ? 'ninguno' : JSON.stringify(traduccion.conflictos)}.`,
  `- validarDocumentoCompras sobre una copia del documento con \`interpretacionEconomicaConfirmada = { version: 2, reglas }\`: ${validacionReglas.aceptadas ? 'ACEPTADA' : `RECHAZADA (${validacionReglas.motivo})`}.`,
  '',
  '| Campo | Compatibilidad | Detalle |',
  '|---|---|---|',
  ...matriz.map(({ campo, compatibilidad, detalle }) => `| ${celda(campo)} | ${compatibilidad} | ${celda(detalle)} |`),
  '',
  '## C. Compatibilidad con NuevoComprobante',
  '',
  'Con el documento real (sin simulación) el camino se detiene antes del evaluador económico: el documento no tiene proveedor ni artículos resueltos, ni Cantidad SES confirmada, ni pie confirmado. No se fabrica un documento confirmado.',
)
if (simulacion != null) {
  escribir(
    '',
    '**Simulación con datos de prueba** (copia en memoria del documento; no es un documento confirmado y no se persiste):',
    '',
    ...supuestosSimulacion.map((item) => `- ${item}`),
    '',
    '| Etapa | Resultado | Detalle |',
    '|---|---|---|',
    ...simulacion.etapas.map(({ nombre, resultado, detalle }) => `| ${celda(nombre)} | ${resultado} | ${celda(detalle)} |`),
    '',
    '| Renglón | Cantidad SES | Costo V2 (evaluador) | Costo V3 | Coincide | importe_linea V2 | Neto V3 | Diferencia | Imp. interno V2 (línea) |',
    '|---:|---:|---:|---:|---|---:|---:|---:|---:|',
    ...simulacion.comparacion.map((item) => `| ${item.numeroLinea} | ${item.cantidadSes} | ${item.costoV2 ?? item.motivoV2} | ${item.costoV3 ?? '—'} | ${item.costoCoincide ? 'sí' : 'no'} | ${item.importeLineaV2 ?? '—'} | ${item.netoV3 ?? '—'} | ${item.diferenciaNeto ?? '—'} | ${item.impInternoLineaV2 ?? '—'} |`),
    '',
    simulacion.conciliacion?.comprobaciones
      ? `Conciliación de Review: ${simulacion.conciliacion.estado} · comprobaciones ${JSON.stringify(simulacion.conciliacion.comprobaciones)} · diferencia de totales impresos ${simulacion.conciliacion.diferenciaTotalesImpresos}.`
      : `Conciliación de Review: ${simulacion.conciliacion?.estado ?? '—'} (${simulacion.conciliacion?.motivo ?? ''}).`,
    simulacion.control == null ? '' : `Control de registración: Total SES ${simulacion.control.totalSes} (neto ${simulacion.control.subtotalLineas} + IVA ${simulacion.control.ivaLineas} + imp. interno ${simulacion.control.impInternoLineas} + percepciones ${simulacion.control.percepciones}) frente a Total Final Documental ${simulacion.control.totalFinalDocumental}: diferencia ${simulacion.control.diferenciaAbsoluta} → ${simulacion.control.clasificacion}.`,
    simulacion.fiscal == null ? '' : `Cálculo fiscal con el pie informado: subtotal ${simulacion.fiscal.subtotal}, IVA ${simulacion.fiscal.iva}, imp. interno ${simulacion.fiscal.impInterno}, percepciones ${simulacion.fiscal.percepciones}, total ${simulacion.fiscal.total}.`,
  )
}
escribir(
  '',
  '## D. Riesgos',
  '',
  '- Procedencia: el contrato V2 sólo admite REGLA_PROVEEDOR u OPERADOR para el precio de costo; una regla V3 aplicada quedaría rotulada REGLA_PROVEEDOR y la evidencia (ejecución, plantilla, supuestos) se perdería.',
  '- Autoridad de valores: los valores V3 no deben copiarse a Review; Review debe recalcularlos con su evaluador a partir de la regla traducida y de la Cantidad SES confirmada.',
  '- Presentación: la conciliación nunca verifica las unidades por bulto (el neto no depende de ellas). Sin corroboración del maestro, el costo por unidad física depende de una interpretación no verificada.',
  '- Unidad física frente a unidad SES: la cantidad física V3 sólo coincide con la Cantidad SES si el pack de venta del maestro es 1.',
  '- IVA: la tasa global implícita no es la alícuota de cada artículo; con alícuotas distintas en el maestro el IVA de líneas no cerraría con el del pie.',
  '- Totales impresos: la columna PRECIO del destino incluye la percepción; con la percepción resuelta como global, la comprobación de totales impresos de Review falla aunque neto, IVA, tributos y total cierren.',
  '- Invalidaciones: si el operador cambia artículo, cantidad o presentación, las propuestas V3 dependientes deben descartarse; Review no conoce ese grafo.',
)
const integridad = [...hashes].map(([ruta, hash]) => `\`${path.basename(ruta)}\` sin cambios (SHA-256 \`${hash}\`).`).join(' ')
escribir('', integridad)

const informe = `${lineas.join('\n')}\n`
if (salida != null) await writeFile(salida, informe)
process.stdout.write(informe)
