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
async function pedirOsrm(puntos) {
  const coords = puntos.map((q) => `${q.lng.toFixed(6)},${q.lat.toFixed(6)}`).join(';')
  const url =
    `https://router.project-osrm.org/route/v1/driving/${coords}` +
    `?overview=full&geometries=geojson&steps=true`
  const r = await fetch(url)
  const d = await r.json().catch(() => null)
  if (!d || d.code !== 'Ok' || !d.routes?.length) return null
  return d.routes[0]
}

// Arma la ruta desde la respuesta de OSRM (sirve con varios tramos)
function desdeOsrm(ruta) {
  const linea = ruta.geometry.coordinates.map(([lng, lat]) => ({ lat, lng }))
  const pasos = []
  const n = ruta.legs.length
  ruta.legs.forEach((leg, i) => {
    for (const s of leg.steps) {
      const m = s.maneuver
      // Los puntos intermedios no se anuncian como llegada/salida
      if (m.type === 'depart' && i > 0) continue
      if (m.type === 'arrive' && i < n - 1) continue
      // "new name" y "continue" derecho no son giros
      if (m.type === 'new name') continue
      if (m.type === 'continue' && (!m.modifier || m.modifier === 'straight')) continue
      pasos.push({ lat: m.location[1], lng: m.location[0], tipo: m.type, texto: textoPaso(s) })
    }
  })
  return { linea, pasos, km: ruta.distance / 1000, minutos: Math.max(1, Math.round(ruta.duration / 60)) }
}

// Línea codificada de Valhalla (precisión 6)
function decodificar(str) {
  const out = []
  let i = 0, lat = 0, lng = 0
  while (i < str.length) {
    for (const k of [0, 1]) {
      let b, shift = 0, res = 0
      do {
        b = str.charCodeAt(i++) - 63
        res |= (b & 0x1f) << shift
        shift += 5
      } while (b >= 0x20)
      const d = res & 1 ? ~(res >> 1) : res >> 1
      if (k === 0) lat += d
      else lng += d
    }
    out.push({ lat: lat / 1e6, lng: lng / 1e6 })
  }
  return out
}

// Ruta sin autopistas con el servidor público de Valhalla (OpenStreetMap, sin clave)
async function rutaValhalla(desde, hasta) {
  const cuerpo = {
    locations: [
      { lat: desde.lat, lon: desde.lng },
      { lat: hasta.lat, lon: hasta.lng },
    ],
    costing: 'auto',
    costing_options: { auto: { use_highways: 0, use_tolls: 0 } },
    language: 'es-ES',
    units: 'kilometers',
  }
  const r = await fetch('https://valhalla1.openstreetmap.de/route', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
  })
  if (!r.ok) return null
  const d = await r.json()
  const leg = d?.trip?.legs?.[0]
  if (!leg) return null
  const linea = decodificar(leg.shape)
  const pasos = []
  for (const m of leg.maneuvers) {
    // 8 = seguir, 22 = mantener derecho: no son giros
    if (m.type === 8 || m.type === 22) continue
    const q = linea[m.begin_shape_index] || linea[0]
    const tipo = m.type >= 1 && m.type <= 3 ? 'depart' : m.type >= 4 && m.type <= 6 ? 'arrive' : 'turn'
    const texto = (m.instruction || '').replace(/\.$/, '')
    pasos.push({ lat: q.lat, lng: q.lng, tipo, texto, i: m.begin_shape_index })
  }
  return {
    linea,
    pasos,
    km: d.trip.summary.length,
    minutos: Math.max(1, Math.round(d.trip.summary.time / 60)),
  }
}

// Ruta normal: sin autopistas (Valhalla); si falla, la de OSRM
export async function calcularRuta(desde, hasta, { evitarAutopistas = true } = {}) {
  if (evitarAutopistas) {
    try {
      const v = await rutaValhalla(desde, hasta)
      if (v && v.linea.length > 1) return v
    } catch {
      // seguir con OSRM
    }
  }
  const o = await pedirOsrm([desde, hasta])
  if (!o) throw new Error('sin ruta')
  return desdeOsrm(o)
}

// Ruta que sigue un viaje grabado: puntos intermedios del trazo cada ~400 m
export async function calcularRutaPor(desde, traza, hasta) {
  let cerca = 0
  let min = Infinity
  traza.forEach((q, i) => {
    const d = metros(desde, q)
    if (d < min) {
      min = d
      cerca = i
    }
  })
  const resto = traza.slice(cerca)
  const paradas = []
  let acum = 0
  for (let i = 1; i < resto.length; i++) {
    acum += metros(resto[i - 1], resto[i])
    if (acum >= 400) {
      paradas.push(resto[i])
      acum = 0
    }
  }
  // No más de 30 puntos intermedios
  const paso = Math.ceil(paradas.length / 30) || 1
  const elegidas = paradas.filter((_, i) => i % paso === 0)
  // Sin el último si queda pegado al destino
  while (elegidas.length && metros(elegidas[elegidas.length - 1], hasta) < 150) elegidas.pop()
  const o = await pedirOsrm([desde, ...elegidas, hasta])
  if (!o) return calcularRuta(desde, hasta)
  return desdeOsrm(o)
}

// Reduce un trazo a un punto cada ~25 m (para guardarlo)
export function simplificar(puntos, cada = 25) {
  if (!puntos.length) return []
  const out = [puntos[0]]
  for (const q of puntos) if (metros(out[out.length - 1], q) >= cada) out.push(q)
  const ult = puntos[puntos.length - 1]
  if (out[out.length - 1] !== ult) out.push(ult)
  return out.map((q) => ({ lat: +q.lat.toFixed(6), lng: +q.lng.toFixed(6) }))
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
  const ss = window.speechSynthesis
  // En Chrome del celular, hablar justo después de cancelar a veces se pierde
  if (ss.speaking || ss.pending) {
    ss.cancel()
    setTimeout(() => {
      ss.resume()
      ss.speak(u)
    }, 120)
  } else {
    ss.resume()
    ss.speak(u)
  }
}

// --- Avance a lo largo de la ruta (para avisar los giros a tiempo) ---

// Calcula los metros acumulados de la línea y a cuántos metros del inicio está cada giro
export function prepararRuta(r) {
  const acum = [0]
  for (let i = 1; i < r.linea.length; i++) acum.push(acum[i - 1] + metros(r.linea[i - 1], r.linea[i]))
  let desde = 0
  for (const paso of r.pasos) {
    if (Number.isInteger(paso.i) && paso.i < r.linea.length) {
      paso.along = acum[paso.i]
      desde = paso.i
      continue
    }
    let mejor = desde
    let dMin = Infinity
    // El giro más cercano hacia adelante (los giros van en orden)
    for (let i = desde; i < r.linea.length; i++) {
      const d = metros(paso, r.linea[i])
      if (d < dMin) {
        dMin = d
        mejor = i
      }
      if ((dMin < 5 && acum[i] - acum[mejor] > 200) || (dMin < 40 && acum[i] - acum[mejor] > 1500)) break
    }
    paso.along = acum[mejor]
    desde = mejor
  }
  r.acum = acum
  return r
}

// Dónde va él sobre la ruta: metros recorridos desde el inicio y distancia a la línea.
// Busca cerca del último tramo conocido para no saltar a otra parte de la ruta.
export function avanceEnRuta(p, r, segAnterior = 0) {
  const linea = r.linea
  const k = Math.cos(p.lat * RAD) * 111320
  const xy = (q) => ({ x: (q.lng - p.lng) * k, y: (q.lat - p.lat) * 110540 })
  const buscar = (ini, fin) => {
    let res = { dist: Infinity, seg: ini, along: 0 }
    for (let i = Math.max(1, ini); i < Math.min(linea.length, fin); i++) {
      const a = xy(linea[i - 1])
      const b = xy(linea[i])
      const dx = b.x - a.x
      const dy = b.y - a.y
      const largo = dx * dx + dy * dy
      let t = largo ? -(a.x * dx + a.y * dy) / largo : 0
      t = Math.max(0, Math.min(1, t))
      const d = Math.hypot(a.x + t * dx, a.y + t * dy)
      if (d < res.dist) res = { dist: d, seg: i, along: r.acum[i - 1] + t * (r.acum[i] - r.acum[i - 1]) }
    }
    return res
  }
  let res = buscar(segAnterior - 5, segAnterior + 300)
  if (res.dist > 60) {
    const todo = buscar(1, linea.length)
    if (todo.dist < res.dist - 20) res = todo
  }
  return res
}
