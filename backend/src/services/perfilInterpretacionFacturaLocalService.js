import {
  construirPerfilInterpretacionFacturaDesdeRevisionConfirmada,
  tributosConfirmadosPortables,
} from '../domain/interpretacionFactura/aprendizaje.js'
import { cuitDelDocumento, evaluarAlcanceDocumento } from '../domain/interpretacionFactura/compatibilidad.js'
import {
  CATEGORIA_FACTURA,
  InterpretacionFacturaError,
  VERSION_CONTRATO_INTERPRETACION_FACTURA,
} from '../domain/interpretacionFactura/normalizacion.js'
import { hashCanonicoPerfil, validarYNormalizarPerfil } from '../domain/interpretacionFactura/perfil.js'
import { documentoConfirmadoParaInterpretacion } from './fuenteInterpretacionDocumentoConfirmadoService.js'

// Persistencia LOCAL (base de cada empresa) del PerfilInterpretacionFactura: un perfil activo por
// proveedor, categoría FACTURA y versión del contrato. El JSON portable queda separado de la
// metadata local (proveedor, documento de origen, usuario, fechas, hash y revisión), de modo que
// una futura fuente global pueda consumir el mismo JSON sin migrar el contrato.
// `db` es siempre el Prisma (o la transacción) de la empresa efectiva: nunca se consultan otras.

const idPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0

// ── Fuente LOCAL para el resolvedor ──
// Busca por proveedor local, CUIT, categoría y versión; NO exige igualdad de firma. Sólo entrega un
// perfil que valida, cuyo hash canónico coincide con el persistido y cuyo CUIT coincide.
export const crearFuentePerfilInterpretacionFacturaLocal = ({ db }) => {
  if (db?.compras_perfil_interpretacion_factura?.findUnique == null) {
    throw new TypeError('La fuente local requiere el Prisma de la empresa')
  }
  return {
    obtener: async ({ cuit, categoria, version, local } = {}) => {
      const proveedorId = local?.proveedorId
      if (!idPositivo(proveedorId) || categoria !== CATEGORIA_FACTURA || typeof cuit !== 'string') return null
      const registro = await db.compras_perfil_interpretacion_factura.findUnique({
        where: {
          proveedor_id_categoria_version_contrato: {
            proveedor_id: proveedorId, categoria, version_contrato: version,
          },
        },
      })
      if (!registro || registro.activo !== true || registro.cuit !== cuit) return null
      let perfil
      try {
        perfil = validarYNormalizarPerfil(registro.perfil_json)
      } catch (error) {
        if (error instanceof InterpretacionFacturaError) return null // un JSON corrupto nunca se aplica
        throw error
      }
      if (hashCanonicoPerfil(perfil) !== registro.hash_canonico || perfil.proveedor.cuit !== cuit) return null
      return {
        perfil,
        metadata: {
          perfilId: String(registro.id),
          revision: registro.revision,
          hashCanonico: registro.hash_canonico,
          documentoOrigenId: registro.documento_origen_id,
          actualizadoEn: registro.updated_at,
        },
      }
    },
  }
}

// ── Guardado idempotente del único perfil activo ──
// Mismo hash canónico: no escribe. Perfil distinto: reemplaza el activo e incrementa la revisión.
export const guardarPerfilInterpretacionFacturaLocal = async ({
  db, perfil, proveedorId, documentoId = null, usuarioId = null, fecha = new Date(),
}) => {
  const normalizado = validarYNormalizarPerfil(perfil)
  const hash = hashCanonicoPerfil(normalizado)
  const clave = {
    proveedor_id_categoria_version_contrato: {
      proveedor_id: proveedorId, categoria: normalizado.categoria, version_contrato: normalizado.version,
    },
  }
  const actual = await db.compras_perfil_interpretacion_factura.findUnique({ where: clave })
  if (actual && actual.activo === true && actual.hash_canonico === hash) {
    return { estado: 'SIN_CAMBIOS', perfilId: String(actual.id), revision: actual.revision }
  }
  const datos = {
    cuit: normalizado.proveedor.cuit,
    perfil_json: structuredClone(normalizado),
    hash_canonico: hash,
    activo: true,
    documento_origen_id: documentoId,
    confirmado_por_usuario_id: usuarioId,
    updated_at: fecha,
  }
  const guardado = await db.compras_perfil_interpretacion_factura.upsert({
    where: clave,
    create: {
      proveedor_id: proveedorId,
      categoria: normalizado.categoria,
      version_contrato: normalizado.version,
      revision: 1,
      created_at: fecha,
      ...datos,
    },
    update: { ...datos, revision: { increment: 1 } },
  })
  return {
    estado: actual ? 'REEMPLAZADO' : 'CREADO',
    perfilId: String(guardado.id),
    revision: guardado.revision,
  }
}

// ── Mapping tributario LOCAL: tributoLogico portable → IDs de la empresa ──
// Reutiliza compras_tributos_mapeo_proveedor (por proveedor). Para estas filas el concepto
// normalizado ES la clave lógica, lo que mantiene la unicidad existente por proveedor y concepto
// alineada con la unicidad parcial por proveedor y tributo_logico.
export const guardarMappingsTributariosLocales = async ({ db, proveedorId, tributos, fecha = new Date() }) => {
  const resultados = []
  for (const tributo of tributos) {
    const where = {
      proveedor_id_concepto_normalizado: { proveedor_id: proveedorId, concepto_normalizado: tributo.tributoLogico },
    }
    const actual = await db.compras_tributos_mapeo_proveedor.findUnique({ where })
    if (actual && actual.activo === true && actual.tributo_logico === tributo.tributoLogico
      && actual.tributos_subtabla_id === tributo.tributoSesId && actual.tributos_roles_id === tributo.tributosRolesID) {
      resultados.push({ tributoLogico: tributo.tributoLogico, estado: 'SIN_CAMBIOS' })
      continue
    }
    const datos = {
      concepto_original_ultimo: tributo.conceptoOriginal || tributo.tributoLogico,
      tributos_subtabla_id: tributo.tributoSesId,
      tributo_logico: tributo.tributoLogico,
      tributos_roles_id: tributo.tributosRolesID,
      activo: true,
      updated_at: fecha,
    }
    await db.compras_tributos_mapeo_proveedor.upsert({
      where,
      create: { proveedor_id: proveedorId, concepto_normalizado: tributo.tributoLogico, created_at: fecha, ...datos },
      update: datos,
    })
    resultados.push({ tributoLogico: tributo.tributoLogico, estado: actual ? 'ACTUALIZADO' : 'CREADO' })
  }
  return resultados
}

// Resolución productiva para la proyección de un perfil: sólo el mapping de la empresa y del
// proveedor actuales. Sin mapping (o incompleto) devuelve null y el PIE queda pendiente/bloqueado.
export const crearResolutorTributoLogicoLocal = ({ db, proveedorId }) => async ({ tributoLogico }) => {
  if (!idPositivo(proveedorId) || typeof tributoLogico !== 'string') return null
  const fila = await db.compras_tributos_mapeo_proveedor.findFirst({
    where: { proveedor_id: proveedorId, tributo_logico: tributoLogico, activo: true },
  })
  return fila && idPositivo(fila.tributos_subtabla_id) && idPositivo(fila.tributos_roles_id)
    ? { tributoSesId: fila.tributos_subtabla_id, tributosRolesID: fila.tributos_roles_id }
    : null
}

// ── Aprendizaje al confirmar Review ──
// Se invoca sólo desde la confirmación exitosa de Review, con la transacción de la confirmación.
// Primero mantiene el mapping tributario local de los tributos confirmados; luego construye y
// guarda el perfil (que sólo lleva tributoLogico). NO_APRENDIBLE no interrumpe la confirmación.
// Un error de persistencia se propaga y la transacción existente revierte todo (documento,
// mappings y perfil), con la misma política que el aprendizaje de mappings de artículos.
// `omitirAprendizajeTributarioPieV1` (false por defecto; true sólo en una confirmación del pie v2):
// no mantiene el mapping tributario por proveedor y el perfil conserva el pie v1 del perfil activo sin
// aprender nada v1 del pie del documento; en cambio aprende las reglas PORTABLES del pie v2 confirmado
// (sección pieV2). Sin pie v2 confirmado, la sección pieV2 del perfil activo se conserva.
// Secciones del pie del perfil activo que una confirmación puede conservar: el pie v1 (`pie`) y el pie
// v2 aprendido (`pieV2`), cada una null si no existe.
const pieDelPerfilActivo = async ({ tx, datos, proveedorId }) => {
  const cuit = cuitDelDocumento(datos)
  if (cuit === null) return { pie: null, pieV2: null }
  const activo = await crearFuentePerfilInterpretacionFacturaLocal({ db: tx }).obtener({
    cuit, categoria: CATEGORIA_FACTURA, version: VERSION_CONTRATO_INTERPRETACION_FACTURA, local: { proveedorId },
  })
  return { pie: activo?.perfil.pie ?? null, pieV2: activo?.perfil.pieV2 ?? null }
}

export const crearAprendizajePerfilInterpretacionFactura = ({
  registrar = (evento) => console.info(`[perfil-factura] ${JSON.stringify(evento)}`),
} = {}) => ({
  aprender: async ({
    tx, datos, jsonSchemaVersion, reglasEconomicas, proveedorId, cuitProveedor = null,
    documentoId = null, usuarioId = null, fecha = new Date(), omitirAprendizajeTributarioPieV1 = false,
  }) => {
    const base = { proveedorId, documentoId }
    let resultado
    let mappings = []
    if (jsonSchemaVersion !== 'compras_documento_v2') {
      resultado = { estado: 'NO_APRENDIBLE', motivos: [{ codigo: 'VERSION_DOCUMENTO_NO_SOPORTADA', detalle: null }] }
    } else if (!evaluarAlcanceDocumento(datos).enAlcance) {
      resultado = { estado: 'NO_APRENDIBLE', motivos: [{ codigo: 'FUERA_DE_ALCANCE', detalle: null }] }
    } else if (!documentoConfirmadoParaInterpretacion(datos)) {
      resultado = { estado: 'NO_APRENDIBLE', motivos: [{ codigo: 'REVISION_NO_CONFIRMADA', detalle: null }] }
    } else {
      if (!omitirAprendizajeTributarioPieV1) {
        mappings = await guardarMappingsTributariosLocales({
          db: tx, proveedorId, tributos: tributosConfirmadosPortables(datos).tributos, fecha,
        })
      }
      const construir = (activo) => construirPerfilInterpretacionFacturaDesdeRevisionConfirmada({
        datos,
        reglasEconomicas,
        cuitProveedor,
        pieV2Conservado: activo?.pieV2 ?? null,
        ...(omitirAprendizajeTributarioPieV1 ? { omitirAprendizajeTributarioPieV1: true, pieConservado: activo?.pie ?? null } : {}),
      })
      // v2: el pie del perfil activo se necesita siempre. v1: sólo si hay algo que guardar (para conservar
      // el pie v2 aprendido antes); un perfil no aprendible no agrega lecturas.
      let construccion = await construir(omitirAprendizajeTributarioPieV1 ? await pieDelPerfilActivo({ tx, datos, proveedorId }) : null)
      if (!omitirAprendizajeTributarioPieV1 && construccion.estado === 'APRENDIBLE') {
        const activo = await pieDelPerfilActivo({ tx, datos, proveedorId })
        if (activo.pieV2 != null) construccion = await construir(activo)
      }
      resultado = construccion.estado === 'APRENDIBLE'
        ? await guardarPerfilInterpretacionFacturaLocal({
            db: tx, perfil: construccion.perfil, proveedorId, documentoId, usuarioId, fecha,
          })
        : construccion
    }
    registrar({
      ...base,
      estado: resultado.estado,
      motivos: (resultado.motivos ?? []).map((item) => item.codigo),
      revision: resultado.revision ?? null,
      mappingsTributarios: mappings.map((item) => item.estado),
    })
    return { ...resultado, mappingsTributarios: mappings }
  },
})
