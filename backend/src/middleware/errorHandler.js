export const errorHandler = (err, req, res, next) => {
    console.error(err.stack)
  
    const status = err.status || 500
    const message = status >= 500
      ? 'Error interno del servidor'
      : err.message || 'Error interno del servidor'
  
    res.status(status).json({
      ok: false,
      error: message
    })
  }
