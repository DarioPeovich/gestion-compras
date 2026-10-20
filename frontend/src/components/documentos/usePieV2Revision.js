import { useEffect, useMemo, useState } from 'react'

import { prepararInterpretacionPieV2 } from '../../services/documentosComprasService.js'
import { crearCoordinadorPieV2 } from './pieV2RevisionCoordinador.js'
import { claveInsumosPieV2, crearEstadoPieV2 } from './pieV2ReviewState.js'

// Pie v2 en Review (P7C-1): el estado vive en el coordinador (una instancia por montaje y documento) y
// se refleja en React para renderizar. Sin lógica propia: todas las reglas son de pieV2ReviewState y del
// coordinador. El coordinador deduplica dentro de su instancia (re-render, doble efecto); un desmontaje
// y montaje nuevo crea otra instancia (useState no sobrevive), y esas peticiones simultáneas idénticas
// las deduplica el transporte (prepararInterpretacionPieV2).
//   habilitado  usaConfirmacionPieV2 (capacidad + documento OCR v2)
//   enPaso      el Wizard está en TOTALES_COMPROBANTE
//   revision    construirRevisionPreparacionPieV2 o null si todavía no se puede armar
export const usePieV2Revision = ({ documentoId, habilitado, enPaso, revision }) => {
  const [estadoPieV2, setEstadoPieV2] = useState(() => crearEstadoPieV2())
  // Una instancia por montaje y documento (inicialización perezosa). Si cambia el documento de la ruta,
  // se crea otra y la anterior queda descartada.
  const crearInstancia = (id) => ({
    documentoId: id,
    coordinador: crearCoordinadorPieV2({
      preparar: (solicitud) => prepararInterpretacionPieV2(id, solicitud),
      alCambiar: setEstadoPieV2,
    }),
  })
  const [instancia, setInstancia] = useState(() => crearInstancia(documentoId))
  let { coordinador } = instancia
  if (instancia.documentoId !== documentoId) {
    const nueva = crearInstancia(documentoId)
    coordinador = nueva.coordinador
    setInstancia(nueva)
    setEstadoPieV2(nueva.coordinador.estado())
  }
  const claveRevision = useMemo(() => (revision == null ? null : claveInsumosPieV2(revision)), [revision])

  // Cambio de insumos anteriores del Wizard: la preparación vigente deja de valer.
  useEffect(() => {
    if (habilitado && revision != null) coordinador.sincronizar(revision)
    // La clave identifica la revisión: no se re-sincroniza por una nueva referencia equivalente.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [habilitado, claveRevision, coordinador])

  // Entrada al paso: una sola preparación por combinación de insumos (el coordinador deduplica).
  useEffect(() => {
    if (habilitado && enPaso && revision != null) void coordinador.asegurarPreparacion(revision)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [habilitado, enPaso, claveRevision, coordinador])

  return { estadoPieV2, coordinador }
}
