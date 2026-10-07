import { useState } from 'react'

import SESButton from '../ui/actions/SESButton.jsx'
import SESField from '../ui/forms/SESField.jsx'
import {
  agregarTokenFormulaPrecio,
  borrarUltimoTokenFormulaPrecio,
  normalizarConstanteFormulaPrecio,
} from './revisionDocumentoComprasState.js'

const OPERADORES = [
  { valor: '+', etiqueta: '+' },
  { valor: '-', etiqueta: '−' },
  { valor: '*', etiqueta: '×' },
  { valor: '/', etiqueta: '÷' },
]

const MAGNITUDES = [
  { valor: 'UNITARIO_DOCUMENTAL', etiqueta: 'Por unidad impresa' },
  { valor: 'UNITARIO_SES', etiqueta: 'Por unidad SES' },
  { valor: 'UNITARIO_PRESENTACION', etiqueta: 'Por Presentación (Pack)' },
  { valor: 'TOTAL_LINEA', etiqueta: 'Total de la línea' },
]

const SEMANTICAS_ESCALARES = new Set(['DESCUENTO_PORCENTAJE', 'IVA_ALICUOTA'])

const esperaOperando = (tokens) => {
  const ultimo = tokens.at(-1)
  return ultimo == null || ultimo.tipo === 'OPERADOR'
    || (ultimo.tipo === 'PARENTESIS' && ultimo.valor === '(')
}

const parentesisAbiertos = (tokens) => tokens.reduce((cantidad, token) => {
  if (token.tipo !== 'PARENTESIS') return cantidad
  return cantidad + (token.valor === '(' ? 1 : -1)
}, 0)

const etiquetaToken = (token) => {
  if (token.tipo === 'COLUMNA' || token.tipo === 'COLUMNA_ESCALAR') return token.encabezado
  if (token.tipo === 'CONSTANTE') return token.valor
  if (token.tipo === 'PARENTESIS') return token.valor
  return OPERADORES.find(({ valor }) => valor === token.valor)?.etiqueta ?? token.valor
}

export default function SESCalculadoraPrecioCosto({
  columnas,
  tokens,
  disabled = false,
  onChange,
}) {
  const [columnaPendiente, setColumnaPendiente] = useState(null)
  const [mostrandoNumero, setMostrandoNumero] = useState(false)
  const [numero, setNumero] = useState('')
  const [errorNumero, setErrorNumero] = useState('')
  const faltaOperando = esperaOperando(tokens)
  const abiertos = parentesisAbiertos(tokens)

  const agregar = (token) => {
    onChange(agregarTokenFormulaPrecio(tokens, token))
    setColumnaPendiente(null)
    setMostrandoNumero(false)
    setNumero('')
    setErrorNumero('')
  }

  const elegirColumna = (columna) => {
    if (!faltaOperando) return
    if (SEMANTICAS_ESCALARES.has(columna.semantica)) {
      agregar({ tipo: 'COLUMNA_ESCALAR', encabezado: columna.encabezado })
      return
    }
    const magnitudConocida = [...tokens].reverse().find(
      (token) => token.tipo === 'COLUMNA' && token.encabezado === columna.encabezado,
    )?.magnitudValor
    if (magnitudConocida) {
      agregar({ tipo: 'COLUMNA', encabezado: columna.encabezado, magnitudValor: magnitudConocida })
      return
    }
    setMostrandoNumero(false)
    setColumnaPendiente(columna)
  }

  const agregarNumero = () => {
    try {
      agregar({ tipo: 'CONSTANTE', valor: normalizarConstanteFormulaPrecio(numero) })
    } catch (error) {
      setErrorNumero(error.message)
    }
  }

  return (
    <div className="space-y-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Precio de Costo Unitario SES
        </p>
        <div
          aria-label="Fórmula de precio de costo"
          className="mt-2 flex min-h-14 flex-wrap items-center gap-2 rounded-lg border border-slate-300 bg-white p-3"
        >
          <span className="font-semibold text-slate-700">Precio Costo Unitario SES =</span>
          {tokens.length === 0 && <span className="text-sm text-slate-400">Elegí una columna o un número</span>}
          {tokens.map((token, indice) => (
            <span
              key={`${token.tipo}:${token.valor ?? token.encabezado}:${indice}`}
              className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 font-medium text-blue-900"
            >
              {etiquetaToken(token)}
            </span>
          ))}
        </div>
      </div>

      <div>
        <p className="text-sm font-semibold text-slate-800">Columnas del comprobante</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {columnas.map((columna) => (
            <SESButton
              key={`${columna.ordenColumna}:${columna.encabezado}`}
              size="sm"
              variant="secondary"
              disabled={disabled || !faltaOperando}
              onClick={() => elegirColumna(columna)}
            >
              {columna.encabezado}
            </SESButton>
          ))}
          <SESButton
            size="sm"
            variant="secondary"
            disabled={disabled || !faltaOperando}
            onClick={() => {
              setColumnaPendiente(null)
              setMostrandoNumero(true)
            }}
          >
            Número
          </SESButton>
        </div>
        {columnas.length === 0 && (
          <p className="mt-2 text-sm text-amber-700">
            No hay columnas numéricas utilizables en las líneas de artículos.
          </p>
        )}
      </div>

      {columnaPendiente && (
        <div className="rounded-lg border border-blue-200 bg-white p-4">
          <p className="font-semibold text-slate-800">
            ¿Cómo está expresado {columnaPendiente.encabezado}?
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {MAGNITUDES.map((magnitud) => (
              <SESButton
                key={magnitud.valor}
                size="sm"
                variant="secondary"
                disabled={disabled}
                onClick={() => agregar({
                  tipo: 'COLUMNA',
                  encabezado: columnaPendiente.encabezado,
                  magnitudValor: magnitud.valor,
                })}
              >
                {magnitud.etiqueta}
              </SESButton>
            ))}
          </div>
        </div>
      )}

      {mostrandoNumero && (
        <div className="rounded-lg border border-blue-200 bg-white p-4">
          <SESField label="Número">
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                inputMode="decimal"
                value={numero}
                disabled={disabled}
                className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Ejemplo: 100 o 2,5"
                onChange={(event) => {
                  setNumero(event.target.value)
                  setErrorNumero('')
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    agregarNumero()
                  }
                }}
              />
              <SESButton size="sm" disabled={disabled} onClick={agregarNumero}>Agregar número</SESButton>
            </div>
          </SESField>
          {errorNumero && <p className="mt-2 text-sm text-red-700">{errorNumero}</p>}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {OPERADORES.map((operador) => (
          <SESButton
            key={operador.valor}
            size="sm"
            variant="secondary"
            disabled={disabled || faltaOperando}
            onClick={() => agregar({ tipo: 'OPERADOR', valor: operador.valor })}
          >
            {operador.etiqueta}
          </SESButton>
        ))}
        <SESButton
          size="sm"
          variant="secondary"
          disabled={disabled || !faltaOperando}
          onClick={() => agregar({ tipo: 'PARENTESIS', valor: '(' })}
        >
          (
        </SESButton>
        <SESButton
          size="sm"
          variant="secondary"
          disabled={disabled || faltaOperando || abiertos <= 0}
          onClick={() => agregar({ tipo: 'PARENTESIS', valor: ')' })}
        >
          )
        </SESButton>
        <SESButton
          size="sm"
          variant="secondary"
          disabled={disabled || (tokens.length === 0 && !columnaPendiente && !mostrandoNumero)}
          onClick={() => {
            if (!columnaPendiente && !mostrandoNumero) {
              onChange(borrarUltimoTokenFormulaPrecio(tokens))
            }
            setColumnaPendiente(null)
            setMostrandoNumero(false)
            setErrorNumero('')
          }}
        >
          Borrar
        </SESButton>
      </div>
    </div>
  )
}
