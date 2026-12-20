// Navegación por voz: ruta con el servidor público de OSRM (sin cuenta ni clave)
// e indicaciones en español con la voz del navegador.

const RAD = Math.PI / 180

// Distancia en metros entre dos puntos {lat, lng}
export function metros(a, b) {
  const R = 6371000
  const dLat = (b.lat - a.lat) * RAD
  const dLng = (b.lng - a.lng) * RAD
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

// Distancia en metros desde p hasta la línea de la ruta (lista de {lat, lng})
export function distanciaARuta(p, linea) {
  if (!linea || linea.length === 0) return Infinity
  const k = Math.cos(p.lat * RAD) * 111320
  const xy = (q) => ({ x: (q.lng - p.lng) * k, y: (q.lat - p.lat) * 110540 })
  let min = Infinity
  for (let i = 1; i < linea.length; i++) {
    const a = xy(linea[i - 1])
    const b = xy(linea[i])
    const dx = b.x - a.x
    const dy = b.y - a.y
    const largo = dx * dx + dy * dy
    let t = largo ? -(a.x * dx + a.y * dy) / largo : 0
    t = Math.max(0, Math.min(1, t))
    const d = Math.hypot(a.x + t * dx, a.y + t * dy)
    if (d < min) min = d
  }
  return min
}

const GIROS = {
  right: 'dobla a la derecha',
  left: 'dobla a la izquierda',
  'slight right': 'mantente a la derecha',
  'slight left': 'mantente a la izquierda',
  'sharp right': 'dobla fuerte a la derecha',
  'sharp left': 'dobla fuerte a la izquierda',
  straight: 'sigue derecho',
  uturn: 'da la vuelta en U',
}

const ORDINAL = ['', 'primera', 'segunda', 'tercera', 'cuarta', 'quinta', 'sexta', 'séptima', 'octava']

function textoPaso(s) {
  const m = s.maneuver
  const calle = s.name ? s.name : ''
  const giro = GIROS[m.modifier] || 'sigue'
  switch (m.type) {
    case 'depart':
      return calle ? `Sal por ${calle}` : 'Comienza el recorrido'
    case 'arrive':
      return 'Llegas a tu destino'
    case 'roundabout':
    case 'rotary': {
      const salida = m.exit ? ORDINAL[m.exit] || `número ${m.exit}` : ''
      return `En la rotonda, toma la ${salida} salida`.replace('la  salida', 'la salida') +
        (calle ? ` hacia ${calle}` : '')
    }
    case 'merge':
      return `Incorpórate${calle ? ` a ${calle}` : ''}`
    case 'on ramp':
      return `Toma la entrada${calle ? ` a ${calle}` : ''}`
    case 'off ramp':
      return `Toma la salida${calle ? ` hacia ${calle}` : ''}`
    case 'fork':
      return `En la bifurcación, ${giro}${calle ? ` hacia ${calle}` : ''}`
    case 'continue':
      return `${giro === 'sigue derecho' ? 'Sigue derecho' : giro[0].toUpperCase() + giro.slice(1)}${calle ? ` por ${calle}` : ''}`
    default:
      // turn, end of road, new name, etc.
      return `${giro[0].toUpperCase() + giro.slice(1)}${calle ? ` en ${calle}` : ''}`
  }
}

// Pide la ruta en auto desde "desde" hasta "hasta" ({lat, lng})
// Cuántas veces la ruta pasa por autopista
function tramosAutopista(ruta) {
  let n = 0
  for (const s of ruta.legs[0].steps) {
    for (const x of s.intersections || []) if (x.classes?.includes('motorway')) n++
  }
  return n
}

async function pedirOsrm(desde, hasta, extra) {
  const url =
    `https://router.project-osrm.org/route/v1/driving/` +
    `${desde.lng},${desde.lat};${hasta.lng},${hasta.lat}` +
    `?overview=full&geometries=geojson&steps=true${extra}`
  const r = await fetch(url)
  const d = await r.json().catch(() => null)
  if (!d || d.code !== 'Ok' || !d.routes?.length) return null
  return d.routes
}

// Por defecto evita autopistas (va por caleteras y calles)
export async function calcularRuta(desde, hasta, { evitarAutopistas = true } = {}) {
  let ruta = null
  if (evitarAutopistas) {
    const sin = await pedirOsrm(desde, hasta, '&exclude=motorway')
    if (sin) ruta = sin[0]
    else {
      // Si el servidor no acepta "exclude", elegir la alternativa con menos autopista
      const alt = await pedirOsrm(desde, hasta, '&alternatives=3')
      if (alt) ruta = [...alt].sort((x, y) => tramosAutopista(x) - tramosAutopista(y))[0]
    }
  }
  if (!ruta) {
    const normal = await pedirOsrm(desde, hasta, '')
    if (!normal) throw new Error('sin ruta')
    ruta = normal[0]
  }
  const linea = ruta.geometry.coordinates.map(([lng, lat]) => ({ lat, lng }))
  const pasos = []
  for (const s of ruta.legs[0].steps) {
    const m = s.maneuver
    // "new name" y "continue" derecho no son giros: no se anuncian
    if (m.type === 'new name') continue
    if (m.type === 'continue' && (!m.modifier || m.modifier === 'straight')) continue
    pasos.push({
      lat: m.location[1],
      lng: m.location[0],
      tipo: m.type,
      texto: textoPaso(s),
    })
  }
  return {
    linea,
    pasos,
    km: ruta.distance / 1000,
    minutos: Math.max(1, Math.round(ruta.duration / 60)),
  }
}

// Busca una dirección en Chile (Nominatim, el mismo servicio que ya usa la app)
function aLugar(x) {
  const a = x.address || {}
  const calle = [a.road || x.name, a.house_number].filter(Boolean).join(' ')
  const sector = a.neighbourhood || a.suburb || a.quarter || a.hamlet
  const comuna = a.city || a.town || a.village || a.municipality
  const partes = [calle, sector, comuna].filter(Boolean)
  return {
    nombre: partes.length ? [...new Set(partes)].join(', ') : x.display_name.split(',').slice(0, 3).join(','),
    lat: parseFloat(x.lat),
    lng: parseFloat(x.lon),
    conNumero: !!a.house_number,
  }
}

const BASE = 'https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=cl&limit=5'

// Busca una dirección en Chile (Nominatim). Prueba también sin el cero
// inicial del número (el dictado lo cambia) y separando calle y comuna.
export async function buscarDireccion(texto) {
  const urls = [`${BASE}&q=${encodeURIComponent(texto)}`]
  const sinCero = texto.replace(/\b0+(\d)/g, '$1')
  if (sinCero !== texto) urls.push(`${BASE}&q=${encodeURIComponent(sinCero)}`)
  const coma = texto.indexOf(',')
  if (coma > 0) {
    const street = texto.slice(0, coma).trim()
    const city = texto.slice(coma + 1).trim()
    urls.push(`${BASE}&street=${encodeURIComponent(street)}&city=${encodeURIComponent(city)}`)
  }
  const vistos = new Set()
  const todos = []
  for (const url of urls) {
    try {
      const r = await fetch(url)
      const d = await r.json()
      for (const x of d) {
        const l = aLugar(x)
        const k = l.lat.toFixed(4) + ',' + l.lng.toFixed(4)
        if (vistos.has(k)) continue
        vistos.add(k)
        todos.push(l)
      }
    } catch {
      // probar la siguiente forma
    }
    // Si ya hay uno con número exacto, no hace falta seguir
    if (todos.some((l) => l.conNumero)) break
  }
  // Los que traen número primero
  todos.sort((a, b) => Number(b.conNumero) - Number(a.conNumero))
  return todos.slice(0, 6)
}

// Texto de distancia para decir en voz alta
export function enMetros(m) {
  if (m >= 1000) {
    const km = Math.round(m / 100) / 10
    return `${String(km).replace('.', ',')} kilómetros`
  }
  return `${Math.max(50, Math.round(m / 50) * 50)} metros`
}

let voz = null
function elegirVoz() {
  const voces = window.speechSynthesis?.getVoices() || []
  const pref = ['es-CL', 'es-419', 'es-US', 'es-MX', 'es-AR', 'es-ES']
  for (const l of pref) {
    const v = voces.find((x) => x.lang?.replace('_', '-') === l)
    if (v) return v
  }
  return voces.find((x) => x.lang?.toLowerCase().startsWith('es')) || null
}
if (typeof window !== 'undefined' && window.speechSynthesis) {
  window.speechSynthesis.onvoiceschanged = () => (voz = elegirVoz())
}

export function hablar(texto, silencio) {
  if (silencio || !window.speechSynthesis) return
  const u = new SpeechSynthesisUtterance(texto)
  if (!voz) voz = elegirVoz()
  if (voz) u.voice = voz
  u.lang = voz?.lang || 'es-CL'
  u.rate = 1
  window.speechSynthesis.cancel()
  window.speechSynthesis.speak(u)
}
