// ¿El celular puede dibujar el mapa 3D? (necesita WebGL)
export function hay3D() {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch {
    return false
  }
}
