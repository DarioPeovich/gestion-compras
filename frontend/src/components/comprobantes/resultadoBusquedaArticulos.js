// Qué hace el buscador de artículos con el resultado de una búsqueda. Por código exacto (SES, barras, proveedor) un único
// resultado se selecciona solo; por descripción siempre se muestran los resultados y el operador elige explícitamente.
export const seleccionaUnicoAutomaticamente = (modo, cantidad) => cantidad === 1 && modo !== 'descripcion'
