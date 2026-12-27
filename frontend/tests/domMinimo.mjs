// DOM mínimo para montar componentes con react-dom y operar sus controles sin sumar dependencias. No simula estilos ni eventos nativos:
// las acciones llaman a los manejadores que React dejó en cada nodo.
class Nodo {
  constructor(tipo, nombre, documento) {
    Object.assign(this, { nodeType: tipo, nodeName: nombre, tagName: nombre, ownerDocument: documento, childNodes: [], parentNode: null, atributos: {}, style: { setProperty() {} }, namespaceURI: 'http://www.w3.org/1999/xhtml' })
  }
  get firstChild() { return this.childNodes[0] ?? null }
  get lastChild() { return this.childNodes.at(-1) ?? null }
  get nextSibling() { return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null }
  appendChild(hijo) { return this.insertBefore(hijo, null) }
  insertBefore(hijo, referencia) {
    hijo.parentNode?.removeChild(hijo)
    const indice = referencia ? this.childNodes.indexOf(referencia) : this.childNodes.length
    this.childNodes.splice(indice, 0, hijo)
    hijo.parentNode = this
    return hijo
  }
  removeChild(hijo) {
    this.childNodes.splice(this.childNodes.indexOf(hijo), 1)
    hijo.parentNode = null
    return hijo
  }
  get textContent() { return this.nodeType === 3 ? this.nodeValue : this.childNodes.map((h) => h.textContent).join('') }
  set textContent(valor) {
    this.childNodes = []
    if (valor !== '') this.appendChild(this.ownerDocument.createTextNode(String(valor)))
  }
  get options() { return recorrer(this).filter((n) => n.nodeName === 'OPTION') }
  setAttribute(nombre, valor) { this.atributos[nombre] = String(valor) }
  removeAttribute(nombre) { delete this.atributos[nombre] }
  getAttribute(nombre) { return this.atributos[nombre] ?? null }
  hasAttribute(nombre) { return nombre in this.atributos }
  addEventListener() {}
  removeEventListener() {}
  focus() {}
  setSelectionRange() {}
}

export const instalarDom = () => {
  const documento = new Nodo(9, '#document', null)
  documento.createElement = (nombre) => new Nodo(1, nombre.toUpperCase(), documento)
  documento.createElementNS = (espacio, nombre) => Object.assign(documento.createElement(nombre), { namespaceURI: espacio })
  documento.createTextNode = (texto) => Object.assign(new Nodo(3, '#text', documento), { nodeValue: texto })
  documento.createComment = (texto) => Object.assign(new Nodo(8, '#comment', documento), { nodeValue: texto })
  documento.documentElement = documento.createElement('html')
  documento.body = documento.createElement('body')
  documento.activeElement = documento.body
  const ventana = { document: documento, HTMLIFrameElement: class {}, addEventListener() {}, removeEventListener() {} }
  documento.defaultView = ventana
  Object.assign(globalThis, { window: ventana, document: documento, IS_REACT_ACT_ENVIRONMENT: true })
  return documento
}

const recorrer = (nodo) => [nodo, ...nodo.childNodes.flatMap(recorrer)]
export const buscar = (raiz, nombre) => recorrer(raiz).filter((n) => n.nodeName === nombre.toUpperCase())
export const propiedades = (nodo) => nodo[Object.keys(nodo).find((clave) => clave.startsWith('__reactProps'))]
export const boton = (raiz, texto) => buscar(raiz, 'button').find((b) => b.textContent.trim() === texto)
