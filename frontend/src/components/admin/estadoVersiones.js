// Presentación de las versiones publicadas de un componente (documento 10, sección 21.9). El ejecutor del servidor ya las entrega filtradas por componente
// y canal, ordenadas de la más nueva a la más vieja por sus números y con su clase («oficial» o «prueba»); acá sólo se destaca y se agrupa.
export const NOMBRE_CANAL = { produccion: 'Producción', pruebas: 'Pruebas' }
export const NOMBRE_CLASE = { oficial: 'oficial', prueba: 'de prueba' }

export const ultimaDe = (versiones, tipo) => (versiones ?? []).find((v) => v.tipo === tipo) ?? null

// `destacadas`: la última publicación de cada clase que admite el canal (puede no haber ninguna todavía). `anteriores`: el resto, sin la que ya se ejecuta.
export const ofertaDeVersiones = (publicacion, enEjecucion) => {
  const versiones = publicacion?.versiones ?? []
  const clases = publicacion?.canal === 'pruebas' ? ['oficial', 'prueba'] : ['oficial']
  const destacadas = clases.map((tipo) => {
    const publicada = ultimaDe(versiones, tipo)
    return { tipo, publicada, instalada: Boolean(publicada) && publicada.version === enEjecucion }
  })
  const anteriores = versiones.filter((v) => v.version !== enEjecucion && !destacadas.some((d) => d.publicada?.version === v.version))
  return { destacadas, anteriores }
}
