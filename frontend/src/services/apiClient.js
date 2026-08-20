export const API_URL = (
  import.meta.env?.VITE_API_URL || 'http://localhost:3000/api'
).replace(/\/+$/, '')

export const apiClient = (path, options = {}) => {
  const { headers, ...fetchOptions } = options
  const normalizedPath = String(path).replace(/^\/+/, '')

  return fetch(`${API_URL}/${normalizedPath}`, {
    ...fetchOptions,
    headers: new Headers(headers),
    credentials: 'include',
  })
}

export default apiClient
