import { useState, useRef, useEffect } from 'react'
import { MapContainer, TileLayer, Polyline, CircleMarker, Marker, useMap, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { metros, distanciaARuta, calcularRuta, calcularRutaPor, simplificar, buscarDireccion, enMetros, hablar } from './nav'

function distanciaKm(a, b) {
  const R = 6371
  const rad = (x) => (x * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

function totalKm(puntos) {
  let km = 0
  for (let i = 1; i < puntos.length; i++) km += distanciaKm(puntos[i - 1], puntos[i])
  return km
}

async function nombreCalle(p) {
  try {
    const r = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${p.lat}&lon=${p.lng}`
    )
    const d = await r.json()
    return d.address?.road || null
  } catch {
    return null
  }
}

function Seguir({ punto, full, siguiendo, setSiguiendo, encuadre, ruta, primero }) {
  const map = useMap()
  const zoomSeguir = useRef(16)
  const parar = useRef(setSiguiendo)
  parar.current = setSiguiendo

  // Si él toca, arrastra o hace zoom en el mapa, deja de seguirlo hasta que toque Seguirme
  useEffect(() => {
    const el = map.getContainer()
    const dedo = () => parar.current(false)
    el.addEventListener('touchstart', dedo, { passive: true })
    el.addEventListener('wheel', dedo, { passive: true })
    el.addEventListener('mousedown', dedo)
    map.on('dragstart', dedo)
    return () => {
      el.removeEventListener('touchstart', dedo)
      el.removeEventListener('wheel', dedo)
      el.removeEventListener('mousedown', dedo)
      map.off('dragstart', dedo)
    }
  }, [map])

  useEffect(() => {
    if (punto && siguiendo) map.setView([punto.lat, punto.lng], zoomSeguir.current)
  }, [punto, siguiendo, map])

  // Al volver a seguir, zoom de manejo
  useEffect(() => {
    if (siguiendo) zoomSeguir.current = 16
  }, [siguiendo])

  // Encuadrar la ruta completa (dejando espacio para el letrero de arriba y el panel de abajo)
  const datos = useRef({})
  datos.current = { ruta, primero }
  useEffect(() => {
    const { ruta: r, primero: yo } = datos.current
    if (!encuadre || !r?.linea?.length) return
    const pts = r.linea.map((q) => [q.lat, q.lng])
    if (yo) pts.push([yo.lat, yo.lng])
    map.fitBounds(pts, { paddingTopLeft: [24, 150], paddingBottomRight: [24, 120] })
  }, [encuadre, map])

  useEffect(() => {
    const t = setTimeout(() => map.invalidateSize(), 300)
    return () => clearTimeout(t)
  }, [full, map])
  return null
}

function CentrarAqui({ aqui, centrado }) {
  const map = useMap()
  useEffect(() => {
    const el = map.getContainer()
    const dedo = () => (centrado.current = true)
    el.addEventListener('touchstart', dedo, { passive: true })
    el.addEventListener('mousedown', dedo)
    return () => {
      el.removeEventListener('touchstart', dedo)
      el.removeEventListener('mousedown', dedo)
    }
  }, [map, centrado])
  useEffect(() => {
    if (aqui && !centrado.current) {
      centrado.current = true
      map.setView([aqui.lat, aqui.lng], 16)
    }
  }, [aqui, centrado, map])
  return null
}

function pinNumero(n, activo) {
  return L.divIcon({
    className: '',
    iconSize: [30, 30],
    iconAnchor: [15, 30],
    html: `<div style="width:30px;height:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${activo ? '#d93025' : '#1a73e8'};border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center"><span style="transform:rotate(45deg);color:#fff;font-weight:bold;font-size:14px">${n}</span></div>`,
  })
}

// Mueve el mapa a un punto o encuadra varios (resultados de búsqueda)
function Volar({ pedido }) {
  const map = useMap()
  useEffect(() => {
    if (!pedido) return
    if (pedido.puntos.length === 1) {
      const p = pedido.puntos[0]
      map.flyTo([p.lat, p.lng], 17, { duration: 0.8 })
    } else if (pedido.puntos.length > 1) {
      map.fitBounds(pedido.puntos.map((p) => [p.lat, p.lng]), { padding: [40, 40], maxZoom: 17 })
    }
  }, [pedido, map])
  return null
}

function TocarMapa({ activo, permitido, alTocar }) {
  useMapEvents({
    click(e) {
      if (activo) alTocar({ lat: e.latlng.lat, lng: e.latlng.lng })
    },
    contextmenu(e) {
      // Mantener el dedo apretado en el mapa
      e.originalEvent?.preventDefault?.()
      if (permitido) alTocar({ lat: e.latlng.lat, lng: e.latlng.lng })
    },
  })
  return null
}

function minus(t) {
  return t ? t[0].toLowerCase() + t.slice(1) : ''
}

function hhmm(texto) {
  return (texto || '').split(':').slice(0, 2).join(':')
}

function App() {
  const [puntos, setPuntos] = useState([])
  const [calles, setCalles] = useState([])
  const [inicio, setInicio] = useState(null)
  const [viajes, setViajes] = useState(
    () => JSON.parse(localStorage.getItem('viajes') || '[]')
  )
  const [error, setError] = useState('')
  const [vehiculo, setVehiculo] = useState('Auto')
  const [abierto, setAbierto] = useState(null)
  const [favoritos, setFavoritos] = useState(
    () => JSON.parse(localStorage.getItem('favoritos') || '[]')
  )
  const watchId = useRef(null)
  const ultimaConsulta = useRef(0)
  const wakeLock = useRef(null)
  const [aqui, setAqui] = useState(null)
  const centrado = useRef(false)

  // Navegación por voz
  const [destino, setDestino] = useState(null)
  const [ruta, setRuta] = useState(null)
  const [indicacion, setIndicacion] = useState(null)
  const [silencio, setSilencio] = useState(() => localStorage.getItem('silencio') === '1')
  const [eligiendo, setEligiendo] = useState(false)
  const [busqueda, setBusqueda] = useState('')
  const [resultados, setResultados] = useState([])
  const [buscando, setBuscando] = useState(false)
  const nav = useRef({ ruta: null, destino: null, idx: 0, dicho: new Set(), fuera: 0, ultimoRecalculo: 0, calculando: false, llego: false, minDist: Infinity })
  const silencioRef = useRef(silencio)
  const precision = useRef(0)
  const [siguiendo, setSiguiendo] = useState(true)
  const [encuadre, setEncuadre] = useState(0)
  const reanudar = useRef(null)
  const mapaCaja = useRef(null)
  const [volar, setVolar] = useState(null)
  const [guardarRuta, setGuardarRuta] = useState(null)
  const [ultimoViaje, setUltimoViaje] = useState(null)
  useEffect(() => {
    if (!guardarRuta) return
    const t = setTimeout(() => document.getElementById('guardar-ruta')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 400)
    return () => clearTimeout(t)
  }, [guardarRuta])
  useEffect(() => {
    if (destino && !inicio) mapaCaja.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [destino, inicio])

  // Sin viaje: mostrar dónde estoy apenas se abre la app (y al terminar un viaje)
  useEffect(() => {
    if (inicio || !navigator.geolocation) return
    centrado.current = false
    const id = navigator.geolocation.watchPosition(
      (pos) => setAqui({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => {},
      { enableHighAccuracy: true }
    )
    return () => navigator.geolocation.clearWatch(id)
  }, [inicio])

  function iniciar() {
    document.documentElement.requestFullscreen?.()?.catch(() => {})
    navigator.wakeLock?.request('screen').then((l) => (wakeLock.current = l)).catch(() => {})
    clearTimeout(reanudar.current)
    setSiguiendo(true)
    setUltimoViaje(null)
    setGuardarRuta(null)
    setPuntos([])
    setCalles([])
    setInicio(new Date().toLocaleString('es-CL'))
    watchId.current = navigator.geolocation.watchPosition(
      async (pos) => {
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude }
        precision.current = pos.coords.accuracy
        setPuntos((prev) => [...prev, p])
        guiar(p)
        const ahora = Date.now()
        if (ahora - ultimaConsulta.current > 15000) {
          ultimaConsulta.current = ahora
          const calle = await nombreCalle(p)
          if (calle) setCalles((prev) => (prev[prev.length - 1] === calle ? prev : [...prev, calle]))
        }
      },
      () => setError('No pude obtener tu ubicación'),
      { enableHighAccuracy: true }
    )
  }

  function decir(texto) {
    hablar(texto, silencioRef.current)
  }

  function primerPaso(r) {
    return r.pasos[0]?.tipo === 'depart' ? 1 : 0
  }

  function ponerRuta(r) {
    const n = nav.current
    n.ruta = r
    n.idx = primerPaso(r)
    n.dicho = new Set()
    n.fuera = 0
    n.minDist = Infinity
    setRuta(r)
    const paso = r.pasos[n.idx]
    setIndicacion(paso ? { texto: paso.texto, m: null } : null)
  }

  function guiar(p) {
    const n = nav.current
    if (!n.ruta || n.llego) return
    const pasos = n.ruta.pasos
    const paso = pasos[n.idx]
    const dm = paso ? metros(p, paso) : Infinity

    // Llegada
    if (metros(p, n.destino) < 40 || (paso?.tipo === 'arrive' && dm < 40)) {
      n.llego = true
      decir('Llegaste a tu destino')
      setIndicacion({ texto: 'Llegaste a tu destino', m: null })
      return
    }

    // Fuera de la ruta: recalcular
    // Con GPS impreciso (por ejemplo dentro de la casa) no se cuenta como salirse
    if (precision.current > 40) {
      // nada
    } else if (distanciaARuta(p, n.ruta.linea) > 60) n.fuera++
    else n.fuera = 0
    if (n.fuera >= 3 && !n.calculando && Date.now() - n.ultimoRecalculo > 20000) {
      recalcular(p)
      return
    }

    if (!paso) return
    setIndicacion({ texto: paso.texto, m: dm })

    if (dm < 40) {
      if (!n.dicho.has(n.idx + 'ya')) decir(paso.texto)
      siguiente(n)
    } else if (dm < 250 && dm > 70 && !n.dicho.has(n.idx + 'pre')) {
      n.dicho.add(n.idx + 'pre')
      decir(`En ${enMetros(dm)}, ${minus(paso.texto)}`)
    } else if (dm < 1200 && dm > 600 && !n.dicho.has(n.idx + 'lejos')) {
      n.dicho.add(n.idx + 'lejos')
      decir(`En ${enMetros(dm)}, ${minus(paso.texto)}`)
    } else if (n.minDist < 90 && dm > n.minDist + 30) {
      // Ya pasó el giro sin que el GPS lo marcara: seguir con el próximo
      siguiente(n)
      return
    }
    n.minDist = Math.min(n.minDist, dm)
  }

  function siguiente(n) {
    n.idx++
    n.minDist = Infinity
    const prox = n.ruta.pasos[n.idx]
    setIndicacion(prox ? { texto: prox.texto, m: null } : null)
  }

  // Si el favorito tiene una ruta guardada (un viaje grabado), se navega por ahí
  function rutaHacia(desde, dest) {
    if (dest?.rutaFija?.length > 1) return calcularRutaPor(desde, dest.rutaFija, dest)
    return calcularRuta(desde, dest)
  }

  async function recalcular(p) {
    const n = nav.current
    n.calculando = true
    decir('Recalculando')
    setIndicacion({ texto: 'Recalculando ruta...', m: null })
    try {
      ponerRuta(await rutaHacia(p, n.destino))
    } catch {
      setIndicacion({ texto: 'No pude recalcular, sigo intentando', m: null })
    } finally {
      n.calculando = false
      n.ultimoRecalculo = Date.now()
      n.fuera = 0
    }
  }

  function posicionActual() {
    return new Promise((ok, mal) => {
      if (aqui) return ok(aqui)
      navigator.geolocation.getCurrentPosition(
        (pos) => ok({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        mal,
        { enableHighAccuracy: true, timeout: 15000 }
      )
    })
  }

  async function navegar(dest) {
    // Este toque también activa la voz en el celular
    decir('Calculando ruta')
    setError('')
    setEligiendo(false)
    setResultados([])
    if (!inicio) iniciar() // pantalla completa y grabación en el mismo toque
    let desde
    try {
      desde = await posicionActual()
    } catch {
      setError('No pude obtener tu ubicación')
      return
    }
    const n = nav.current
    n.destino = dest
    n.llego = false
    n.calculando = true
    setDestino(dest)
    setIndicacion({ texto: 'Calculando ruta...', m: null })
    try {
      const r = await rutaHacia(desde, dest)
      ponerRuta(r)
      verRutaCompleta()
      const km = String(Math.round(r.km * 10) / 10).replace('.', ',')
      const paso = r.pasos[nav.current.idx]
      decir(`Ruta a ${dest.nombre || 'tu destino'}: ${km} kilómetros, unos ${r.minutos} minutos.` + (paso ? ` Luego, ${minus(paso.texto)}.` : ''))
    } catch {
      setIndicacion({ texto: 'No pude calcular la ruta', m: null })
      decir('No pude calcular la ruta')
    } finally {
      n.calculando = false
      n.ultimoRecalculo = Date.now()
    }
  }

  // Muestra toda la ruta. Con "volverEn" vuelve a seguirte solo después de ese tiempo.
  function verRutaCompleta(volverEn) {
    clearTimeout(reanudar.current)
    setSiguiendo(false)
    setEncuadre((x) => x + 1)
    if (volverEn) reanudar.current = setTimeout(() => setSiguiendo(true), volverEn)
  }

  function seguirme() {
    clearTimeout(reanudar.current)
    setSiguiendo(true)
  }

  function quitarRuta() {
    nav.current.ruta = null
    nav.current.destino = null
    window.speechSynthesis?.cancel()
    setRuta(null)
    setDestino(null)
    setIndicacion(null)
  }

  function cambiarSilencio() {
    const v = !silencio
    setSilencio(v)
    silencioRef.current = v
    localStorage.setItem('silencio', v ? '1' : '0')
    if (v) window.speechSynthesis?.cancel()
    else hablar('Voz activada')
  }

  async function buscar(texto = busqueda) {
    if (!texto.trim()) return []
    setBuscando(true)
    try {
      const r = await buscarDireccion(texto)
      setResultados(r)
      if (!r.length) setError('No encontré esa dirección')
      else {
        setError('')
        setDestino(null)
        setVolar({ puntos: r })
        mapaCaja.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
      return r
    } catch {
      setError('No pude buscar la dirección')
      return []
    } finally {
      setBuscando(false)
    }
  }

  // Micrófono: dictar el destino
  const Reconocer = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)
  const [escuchando, setEscuchando] = useState(false)

  function normal(t) {
    return (t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[.,!?¿¡]/g, '').trim()
  }

  function escuchar() {
    if (!Reconocer) return
    window.speechSynthesis?.cancel()
    const rec = new Reconocer()
    rec.lang = 'es-CL'
    rec.interimResults = false
    rec.maxAlternatives = 1
    rec.onstart = () => setEscuchando(true)
    rec.onend = () => setEscuchando(false)
    rec.onerror = (e) => {
      setEscuchando(false)
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') setError('Falta dar permiso al micrófono')
      else if (e.error === 'no-speech') setError('No te escuché, prueba otra vez')
      else setError('No pude usar el micrófono')
    }
    rec.onresult = async (e) => {
      const dicho = e.results[0][0].transcript.trim()
      setBusqueda(dicho)
      setError('')
      // ¿Dijo el nombre de un favorito? ("trabajo", "ir al trabajo")
      const t = normal(dicho)
      const fav = favoritos.find((f) => {
        const n = normal(f.nombre)
        return n && (t === n || t.includes(n))
      })
      if (fav) {
        setResultados([])
        elegirResultado(fav)
        decir(`${fav.nombre} listo. Toca Navegar.`)
        return
      }
      const r = await buscar(dicho)
      if (r.length === 1) {
        elegirResultado(r[0])
        decir(`Encontré ${r[0].nombre.split(',')[0]}. Toca Navegar.`)
      } else if (r.length > 1) {
        decir(`Encontré ${r.length} lugares. Elige uno.`)
      } else {
        decir('No encontré esa dirección')
      }
    }
    try {
      rec.start()
    } catch {
      setError('No pude usar el micrófono')
    }
  }

  function terminar() {
    quitarRuta()
    seguirme()
    navigator.geolocation.clearWatch(watchId.current)
    wakeLock.current?.release(); wakeLock.current = null
    if (document.fullscreenElement) document.exitFullscreen?.()?.catch(() => {})
    const viaje = {
      inicio,
      vehiculo,
      fin: new Date().toLocaleString('es-CL'),
      km: totalKm(puntos).toFixed(2),
      calles: calles.join(' → '),
      puntos: simplificar(puntos),
    }
    const nuevos = [viaje, ...viajes]
    setViajes(nuevos)
    try {
      localStorage.setItem('viajes', JSON.stringify(nuevos))
    } catch {
      // Si no cabe, guardar sin los trazos de los viajes antiguos
      const livianos = nuevos.map((v, j) => (j < 10 ? v : { ...v, puntos: undefined }))
      setViajes(livianos)
      localStorage.setItem('viajes', JSON.stringify(livianos))
    }
    setInicio(null)
    // No pregunta: solo deja disponible el botón "Guardar ruta" para este viaje
    if (viaje.puntos.length > 1 && totalKm(puntos) > 0.2) setUltimoViaje({ puntos: viaje.puntos })
  }

  // Guardar un viaje grabado como la ruta de un favorito
  function asignarRuta(i) {
    const lista = favoritos.map((f, j) => (j === i ? { ...f, rutaFija: guardarRuta.puntos } : f))
    guardarFavoritos(lista)
    setGuardarRuta(null)
    setUltimoViaje(null)
    decir(`Listo. Navegar a ${lista[i].nombre} va a usar este camino.`)
  }

  function nuevoConRuta() {
    const nombre = window.prompt('¿Cómo se llama el lugar donde llegaste? (ej: INACAP)')
    if (!nombre) return
    const fin = guardarRuta.puntos[guardarRuta.puntos.length - 1]
    guardarFavoritos([...favoritos, { nombre, lat: fin.lat, lng: fin.lng, rutaFija: guardarRuta.puntos }])
    setGuardarRuta(null)
    setUltimoViaje(null)
    decir(`Listo. Guardé ${nombre} con este camino.`)
  }

  function quitarRutaFija(i) {
    if (!window.confirm(`¿Quitar la ruta guardada de ${favoritos[i].nombre}? Navegar volverá a calcular el camino.`)) return
    guardarFavoritos(favoritos.map((f, j) => (j === i ? { ...f, rutaFija: undefined } : f)))
  }

  function guardarFavoritos(lista) {
    setFavoritos(lista)
    localStorage.setItem('favoritos', JSON.stringify(lista))
  }

  // Borra resultados, pines, destino elegido y la ruta (fuera del viaje)
  function limpiar() {
    setResultados([])
    setBusqueda('')
    setEligiendo(false)
    setVolar(null)
    quitarRuta()
  }

  function elegirResultado(r) {
    setDestino(r)
    setVolar({ puntos: [r] })
  }

  async function elegirPunto(p) {
    setEligiendo(false)
    setResultados([])
    const lugar = { ...p, nombre: 'Punto elegido' }
    setDestino(lugar)
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=18&lat=${p.lat}&lon=${p.lng}`)
      const d = await r.json()
      const a = d.address || {}
      const calle = [a.road, a.house_number].filter(Boolean).join(' ')
      const comuna = a.city || a.town || a.village || a.suburb
      const nombre = [calle, comuna].filter(Boolean).join(', ')
      if (nombre) setDestino((x) => (x && x.lat === p.lat && x.lng === p.lng ? { ...x, nombre } : x))
    } catch {
      // queda como "Punto elegido"
    }
  }

  function guardarDestino() {
    const nombre = window.prompt('¿Cómo se llama este lugar? (ej: Trabajo)')
    if (!nombre) return
    guardarFavoritos([...favoritos, { nombre, lat: destino.lat, lng: destino.lng }])
    setDestino({ ...destino, nombre })
  }

  function guardarLugar() {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nombre = window.prompt('¿Cómo se llama este lugar? (ej: Trabajo)')
        if (!nombre) return
        guardarFavoritos([
          ...favoritos,
          { nombre, lat: pos.coords.latitude, lng: pos.coords.longitude },
        ])
      },
      () => setError('No pude obtener tu ubicación'),
      { enableHighAccuracy: true }
    )
  }

  function borrarLugar(i) {
    if (window.confirm(`¿Borrar ${favoritos[i].nombre}?`)) {
      guardarFavoritos(favoritos.filter((_, j) => j !== i))
    }
  }

  function guardarViajes(lista) {
    setViajes(lista)
    localStorage.setItem('viajes', JSON.stringify(lista))
  }

  function borrarViaje(i) {
    if (window.confirm('¿Borrar este viaje?')) guardarViajes(viajes.filter((_, j) => j !== i))
  }

  function borrarTodos() {
    if (window.confirm('¿Borrar todos los viajes? Los lugares favoritos se quedan.')) guardarViajes([])
  }

  function irA(f) {
    window.open(
      `https://www.google.com/maps/dir/?api=1&destination=${f.lat},${f.lng}&travelmode=driving`,
      '_blank'
    )
  }

  useEffect(() => {
    const volver = () => {
      if (inicio && document.visibilityState === 'visible') {
        navigator.wakeLock?.request('screen').then((l) => (wakeLock.current = l)).catch(() => {})
      }
    }
    document.addEventListener('visibilitychange', volver)
    return () => document.removeEventListener('visibilitychange', volver)
  }, [inicio])

  const ultimo = puntos[puntos.length - 1]

  useEffect(() => {
    document.body.style.margin = '0'
    document.body.style.background = 'linear-gradient(180deg, #a9cdf5 0%, #7fb3ec 100%)'
    document.body.style.backgroundAttachment = 'fixed'
    document.body.style.minHeight = '100vh'
  }, [])

  return (
    <div style={{ padding: 20, fontFamily: 'sans-serif', color: '#1f2937', minHeight: '100vh', boxSizing: 'border-box' }}>
      <h1>Mi ruta</h1>
      <div
        ref={mapaCaja}
        style={
          inicio
            ? { position: 'fixed', inset: 0, zIndex: 1000, background: '#fff' }
            : { height: '65vh', marginBottom: 16, position: 'relative' }
        }
      >
        <MapContainer center={[-33.36, -70.73]} zoom={13} style={{ height: '100%', width: '100%' }}>
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution="© OpenStreetMap"
          />
          {ruta && <Polyline positions={ruta.linea.map((p) => [p.lat, p.lng])} pathOptions={{ color: '#34a853', weight: 7, opacity: 0.75 }} />}
          {destino && <CircleMarker center={[destino.lat, destino.lng]} radius={10} pathOptions={{ color: '#fff', weight: 3, fillColor: '#d93025', fillOpacity: 1 }} />}
          {!inicio && resultados.map((r, i) => (
            <Marker
              key={'m' + i + r.lat}
              position={[r.lat, r.lng]}
              icon={pinNumero(i + 1, destino && destino.lat === r.lat && destino.lng === r.lng)}
              eventHandlers={{ click: () => elegirResultado(r) }}
            />
          ))}
          <Volar pedido={volar} />
          <TocarMapa activo={eligiendo && !inicio} permitido={!inicio} alTocar={elegirPunto} />
          {puntos.length > 1 && <Polyline positions={puntos.map((p) => [p.lat, p.lng])} />}
          {ultimo && <CircleMarker center={[ultimo.lat, ultimo.lng]} radius={8} />}
          {favoritos.map((f, i) => (
            <CircleMarker key={'f' + i} center={[f.lat, f.lng]} radius={7} pathOptions={{ color: '#f9a825', fillOpacity: 0.9 }} />
          ))}
          {!inicio && aqui && (
            <CircleMarker
              center={[aqui.lat, aqui.lng]}
              radius={9}
              pathOptions={{ color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1 }}
            />
          )}
          {!inicio && <CentrarAqui aqui={aqui} centrado={centrado} />}
          <Seguir
            punto={ultimo}
            full={!!inicio}
            siguiendo={siguiendo && !!inicio}
            setSiguiendo={(v) => { if (!v) clearTimeout(reanudar.current); setSiguiendo(v) }}
            encuadre={encuadre}
            ruta={ruta}
            primero={ultimo}
          />
        </MapContainer>
        {!inicio && eligiendo && (
          <div style={{ position: 'absolute', top: 10, left: 10, right: 10, zIndex: 1100, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, background: '#fbbc04', borderRadius: 12, padding: '10px 12px', boxShadow: '0 4px 14px rgba(0,0,0,0.25)', fontWeight: 'bold' }}>
            <span>👆 Toca el punto de destino en el mapa</span>
            <button onClick={() => setEligiendo(false)} style={{ flexShrink: 0, fontSize: 14, padding: '6px 10px', border: 'none', borderRadius: 8, background: '#fff' }}>Cancelar</button>
          </div>
        )}
        {!inicio && !destino && !eligiendo && resultados.length > 1 && (
          <div style={{ position: 'absolute', left: 10, right: 10, bottom: 10, zIndex: 1100, background: '#fff', borderRadius: 12, padding: 10, boxShadow: '0 4px 14px rgba(0,0,0,0.3)', fontSize: 15 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span>Encontré {resultados.length} lugares. Toca el pin que corresponde.</span>
              <button onClick={limpiar} style={{ flexShrink: 0, fontSize: 14, padding: '8px 10px', border: 'none', borderRadius: 8, background: '#eee' }}>✖ Limpiar</button>
            </div>
          </div>
        )}
        {!inicio && destino && !eligiendo && (
          <div style={{ position: 'absolute', left: 10, right: 10, bottom: 10, zIndex: 1100, background: '#fff', borderRadius: 12, padding: 12, boxShadow: '0 4px 14px rgba(0,0,0,0.3)' }}>
            <div style={{ fontSize: 15, fontWeight: 'bold', marginBottom: 8 }}>🔴 {destino.nombre}</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => navegar(destino)} style={{ flex: 2, minWidth: 0, fontSize: 16, padding: 10, background: '#1a73e8', color: '#fff', border: 'none', borderRadius: 8 }}>🔊 Navegar</button>
              <button onClick={guardarDestino} style={{ flex: 2, minWidth: 0, fontSize: 15, padding: 10, border: '1px solid #ccc', borderRadius: 8, background: '#fff' }}>⭐ Guardar</button>
              <button onClick={limpiar} style={{ flexShrink: 0, fontSize: 16, padding: '10px 12px', border: 'none', borderRadius: 8, background: '#eee' }}>✖</button>
            </div>
          </div>
        )}
        {inicio && destino && (
          <div style={{ position: 'absolute', top: 12, left: 12, right: 12, zIndex: 1100, display: 'flex', gap: 8, alignItems: 'stretch' }}>
            <div style={{ flex: 1, background: 'rgba(26,115,232,0.92)', color: '#fff', borderRadius: 12, padding: '10px 14px', boxShadow: '0 4px 14px rgba(0,0,0,0.25)' }}>
              {indicacion?.m != null && <div style={{ fontSize: 26, fontWeight: 'bold' }}>{indicacion.m >= 1000 ? `${(indicacion.m / 1000).toFixed(1)} km` : `${Math.round(indicacion.m / 10) * 10} m`}</div>}
              <div style={{ fontSize: 18 }}>{indicacion?.texto || 'Sigue la ruta verde'}</div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <button onClick={cambiarSilencio} style={{ fontSize: 24, padding: '6px 10px', border: 'none', borderRadius: 12, background: 'rgba(255,255,255,0.9)' }}>{silencio ? '🔇' : '🔊'}</button>
              <button onClick={quitarRuta} style={{ fontSize: 13, padding: '6px 8px', border: 'none', borderRadius: 12, background: 'rgba(255,255,255,0.9)' }}>Quitar ruta</button>
            </div>
          </div>
        )}
        {inicio && (ruta || !siguiendo) && (
          <div style={{ position: 'absolute', left: 12, bottom: 12, zIndex: 1100, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {ruta && (
              <button onClick={() => verRutaCompleta()} style={{ fontSize: 12, padding: '6px 8px', border: 'none', borderRadius: 12, background: 'rgba(255,255,255,0.92)', boxShadow: '0 2px 8px rgba(0,0,0,0.25)' }}>
                <div style={{ fontSize: 22 }}>🗺️</div>Ruta
              </button>
            )}
            {!siguiendo && (
              <button onClick={seguirme} style={{ fontSize: 12, padding: '6px 8px', border: 'none', borderRadius: 12, background: 'rgba(26,115,232,0.95)', color: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,0.25)' }}>
                <div style={{ fontSize: 22 }}>📍</div>Seguirme
              </button>
            )}
          </div>
        )}
        {inicio && (
          <div style={{ position: 'absolute', right: 12, bottom: 12, width: 'min(260px, calc(100% - 24px))', zIndex: 1100, background: 'rgba(255,255,255,0.6)', backdropFilter: 'blur(4px)', borderRadius: 12, padding: 8, boxShadow: '0 4px 14px rgba(0,0,0,0.25)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span style={{ fontSize: 14, color: '#555' }}>{calles[calles.length - 1] || 'Buscando calle...'}</span>
              <span style={{ fontWeight: 'bold', fontSize: 18, color: '#1a73e8' }}>{totalKm(puntos).toFixed(2)} km</span>
            </div>
            <button onClick={terminar} style={{ width: '100%', fontSize: 16, padding: 8, background: 'rgba(217,48,37,0.9)', color: '#fff', border: 'none', borderRadius: 8 }}>Terminar viaje</button>
          </div>
        )}
      </div>
      {!inicio && ultimoViaje && !guardarRuta && (
        <button onClick={() => setGuardarRuta({ puntos: ultimoViaje.puntos })} style={{ fontSize: 14, padding: '6px 12px', marginBottom: 10, border: '1px solid #34a853', color: '#1e7e34', borderRadius: 8, background: '#fff' }}>
          🛣️ Guardar ruta
        </button>
      )}
      {!inicio && guardarRuta && (() => {
        const fin = guardarRuta.puntos[guardarRuta.puntos.length - 1]
        const orden = favoritos.map((f, i) => ({ f, i, d: metros(fin, f) })).sort((a, b) => a.d - b.d)
        return (
          <div id="guardar-ruta" style={{ background: '#fff', borderRadius: 12, padding: 14, marginBottom: 14, boxShadow: '0 4px 14px rgba(0,0,0,0.2)' }}>
            <div style={{ fontWeight: 'bold', fontSize: 16, marginBottom: 4 }}>🛣️ ¿A qué lugar es esta ruta?</div>
            <div style={{ fontSize: 14, color: '#555', marginBottom: 10 }}>Después, Navegar a ese lugar te lleva por aquí.</div>
            {orden.map(({ f, i, d }) => (
              <button key={i} onClick={() => asignarRuta(i)} style={{ display: 'block', width: '100%', boxSizing: 'border-box', textAlign: 'left', fontSize: 16, padding: 10, marginBottom: 8, borderRadius: 8, border: '1px solid #ccc', background: d < 300 ? '#e8f0fe' : '#fff' }}>
                ⭐ Ruta a {f.nombre}{d < 300 ? ' (llegaste aquí)' : ''}
              </button>
            ))}
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={nuevoConRuta} style={{ flex: 2, minWidth: 0, fontSize: 15, padding: 10, borderRadius: 8, border: 'none', background: '#1a73e8', color: '#fff' }}>➕ Lugar nuevo aquí</button>
              <button onClick={() => setGuardarRuta(null)} style={{ flex: 1, minWidth: 0, fontSize: 15, padding: 10, borderRadius: 8, border: 'none', background: '#eee' }}>No</button>
            </div>
          </div>
        )
      })()}
      {!inicio && (
        <>
          <div style={{ display: 'flex', gap: 8, alignItems: 'stretch', width: '100%', boxSizing: 'border-box' }}>
            <select value={vehiculo} onChange={(e) => setVehiculo(e.target.value)} style={{ flex: 1, minWidth: 0, height: 48, boxSizing: 'border-box', fontSize: 17, padding: '0 10px', borderRadius: 8, border: '1px solid #ccc', background: '#fff' }}>
              <option>Auto</option>
              <option>Camión</option>
            </select>
            <button onClick={iniciar} style={{ flex: 2, minWidth: 0, height: 48, boxSizing: 'border-box', fontSize: 17, fontWeight: 'bold', padding: '0 12px', borderRadius: 8, border: 'none', background: '#34a853', color: '#fff' }}>▶ Iniciar viaje</button>
          </div>
        </>
      )}
      {error && <p>{error}</p>}
      {!inicio && (
        <>
          <div style={{ display: 'flex', gap: 8, marginTop: 16, marginBottom: 8, width: '100%', boxSizing: 'border-box' }}>
            <input
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && buscar()}
              placeholder="Calle y número, comuna"
              style={{ flex: 1, minWidth: 0, width: 0, boxSizing: 'border-box', fontSize: 16, padding: 10, borderRadius: 8, border: '1px solid #ccc' }}
            />
            <button onClick={() => buscar()} style={{ flexShrink: 0, fontSize: 15, padding: '8px 12px', borderRadius: 8, border: '1px solid #ccc', background: '#fff' }}>{buscando ? '...' : '🔍 Buscar'}</button>
          </div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 8, width: '100%', boxSizing: 'border-box' }}>
            <button onClick={() => { setEligiendo(!eligiendo); mapaCaja.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }} style={{ flex: 1, minWidth: 0, fontSize: 16, padding: 10, borderRadius: 8, border: '1px solid #ccc', background: eligiendo ? '#fbbc04' : '#fff' }}>
              {eligiendo ? 'Toca el mapa' : '📍 Elegir en el mapa'}
            </button>
            <button
              onClick={escuchar}
              disabled={!Reconocer || escuchando}
              title={Reconocer ? 'Decir el destino' : 'Este navegador no reconoce la voz'}
              style={{ flex: 1, minWidth: 0, fontSize: 16, padding: 10, borderRadius: 8, border: 'none', background: escuchando ? '#d93025' : '#1a73e8', color: '#fff', opacity: Reconocer ? 1 : 0.4 }}
            >
              {escuchando ? 'Escuchando...' : '🎤 Hablar'}
            </button>
          </div>
          {escuchando && <p style={{ margin: '0 0 8px', fontWeight: 'bold' }}>🎤 Te escucho... di la dirección o "Trabajo"</p>}
          {!Reconocer && <p style={{ margin: '0 0 8px', fontSize: 13, color: '#555' }}>Este navegador no permite dictar con el micrófono. Prueba con Chrome.</p>}
          <div style={{ marginBottom: 4 }} />
          {resultados.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <b>Resultados</b>
              <button onClick={limpiar} style={{ fontSize: 14, padding: '6px 10px', border: '1px solid #ccc', borderRadius: 8, background: '#fff' }}>✖ Limpiar</button>
            </div>
          )}
          {resultados.map((r, i) => (
            <div key={'r' + i} onClick={() => elegirResultado(r)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, background: '#fff', borderRadius: 12, padding: 12, marginBottom: 8, boxShadow: '0 2px 8px rgba(0,0,0,0.12)', cursor: 'pointer' }}>
              <span style={{ fontSize: 14 }}>
                <b style={{ color: '#1a73e8' }}>{i + 1}.</b> {r.nombre}
                {aqui && <span style={{ color: '#777' }}> · a {(metros(aqui, r) / 1000).toFixed(1)} km de ti</span>}
              </span>
              <button onClick={(e) => { e.stopPropagation(); elegirResultado(r) }} style={{ flexShrink: 0, fontSize: 15, padding: '8px 12px', background: '#1a73e8', color: '#fff', border: 'none', borderRadius: 8 }}>Ver en mapa</button>
            </div>
          ))}
          <h2>Lugares favoritos</h2>
          <button onClick={guardarLugar} style={{ fontSize: 18, padding: 10, marginBottom: 12 }}>⭐ Guardar este lugar</button>
          {favoritos.map((f, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#fff', borderRadius: 12, padding: 12, marginBottom: 10, boxShadow: '0 2px 8px rgba(0,0,0,0.12)' }}>
              <span style={{ fontWeight: 'bold', fontSize: 16 }}>
                ⭐ {f.nombre}
                {f.rutaFija && (
                  <div style={{ fontWeight: 'normal', fontSize: 12, color: '#34a853' }}>
                    🛣️ Con tu ruta{' '}
                    <button onClick={() => quitarRutaFija(i)} style={{ fontSize: 11, padding: '2px 6px', border: '1px solid #ccc', borderRadius: 6, background: '#fff' }}>Quitar</button>
                  </div>
                )}
              </span>
              <span>
                <button onClick={() => navegar(f)} style={{ fontSize: 16, padding: '8px 14px', marginRight: 8, background: '#1a73e8', color: '#fff', border: 'none', borderRadius: 8 }}>🔊 Navegar</button>
                <button onClick={() => irA(f)} style={{ fontSize: 13, padding: '8px 10px', marginRight: 8, border: '1px solid #ccc', borderRadius: 8, background: '#f5f5f5' }}>Maps</button>
                <button onClick={() => borrarLugar(i)} style={{ fontSize: 16, padding: '8px 10px', border: 'none', borderRadius: 8 }}>🗑️</button>
              </span>
            </div>
          ))}
        </>
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2>Mis viajes</h2>
        {viajes.length > 0 && (
          <button onClick={borrarTodos} style={{ fontSize: 13, padding: '6px 10px', border: '1px solid #ccc', borderRadius: 8, background: '#f5f5f5' }}>Borrar todos</button>
        )}
      </div>
      {viajes.map((v, i) => {
        const [fecha, horaIni] = (v.inicio || '').split(', ')
        const horaFin = (v.fin || '').split(', ')[1]
        return (
          <div key={i} style={{ background: '#fff', borderRadius: 12, padding: 14, marginBottom: 12, boxShadow: '0 2px 8px rgba(0,0,0,0.12)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span style={{ fontWeight: 'bold', fontSize: 16 }}>{v.vehiculo === 'Auto' ? '🚗' : '🚛'} {v.vehiculo}</span>
              <span>
                <span style={{ fontWeight: 'bold', fontSize: 20, color: '#1a73e8', marginRight: 8 }}>{v.km} km</span>
                <button onClick={() => borrarViaje(i)} style={{ fontSize: 14, padding: '4px 8px', border: 'none', borderRadius: 8 }}>🗑️</button>
              </span>
            </div>
            {v.puntos?.length > 1 && (
              <button onClick={() => { setGuardarRuta({ puntos: v.puntos }) }} style={{ fontSize: 13, padding: '4px 10px', marginBottom: 6, border: '1px solid #34a853', color: '#1e7e34', borderRadius: 8, background: '#fff' }}>
                🛣️ Usar como ruta
              </button>
            )}
            <div style={{ color: '#555', fontSize: 14, marginBottom: 6 }}>📅 {fecha} · 🕒 {hhmm(horaIni)} a {hhmm(horaFin)}</div>
            {v.calles && (() => {
              const lista = v.calles.split(' → ')
              const resumen = lista.length > 1 ? `${lista[0]} → ${lista[lista.length - 1]}` : lista[0]
              return (
                <div style={{ color: '#777', fontSize: 13 }}>
                  <div>{resumen}</div>
                  <button
                    onClick={() => setAbierto(abierto === i ? null : i)}
                    style={{ marginTop: 6, fontSize: 13, padding: '4px 10px', border: '1px solid #ccc', borderRadius: 8, background: '#f5f5f5' }}
                  >
                    {abierto === i ? 'Ocultar calles' : `Ver ${lista.length} calles`}
                  </button>
                  {abierto === i && <div style={{ marginTop: 6 }}>{v.calles}</div>}
                </div>
              )
            })()}
          </div>
        )
      })}
    </div>
  )
}

export default App
