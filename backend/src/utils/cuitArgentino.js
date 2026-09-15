export const esCuitArgentinoValido = (valor) => {
  if (typeof valor !== 'string') return false
  const cuit = valor.replace(/[\s-]/g, '')
  if (!/^\d{11}$/.test(cuit)) return false

  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]
  const suma = pesos.reduce(
    (total, peso, indice) => total + Number(cuit[indice]) * peso,
    0,
  )
  const resto = 11 - (suma % 11)
  const verificador = resto === 11 ? 0 : resto === 10 ? 9 : resto
  return verificador === Number(cuit[10])
}
