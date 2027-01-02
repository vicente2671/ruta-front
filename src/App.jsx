import { useState, useRef, useEffect, lazy, Suspense, Component } from 'react'
import { MapContainer, TileLayer, Polyline, CircleMarker, Marker, useMap, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { hay3D } from './hay3d'
import { useViajes } from './viajes'
import EntrarViajes from './EntrarViajes'
import { metros, calcularRuta, calcularRutaPor, simplificar, buscarDireccion, enMetros, hablar, prepararRuta, avanceEnRuta } from './nav'

const Mapa3D = lazy(() => import('./Mapa3D'))

// Si el mapa 3D falla, vuelve solo al mapa plano
class SiFalla extends Component {
  componentDidCatch() {
    this.props.alFallar()
  }
  state = { fallo: false }
  static getDerivedStateFromError() {
    return { fallo: true }
  }
  render() {
    return this.state.fallo ? null : this.props.children
  }
}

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
  const zoomSeguir = useRef(17)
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
    if (siguiendo) zoomSeguir.current = 17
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

function fechaDe(ms) {
  return ms == null ? 'Sin fecha' : new Date(ms).toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

function horaDe(ms) {
  return ms == null ? '--:--' : new Date(ms).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false })
}

// Duración, km y velocidad promedio de un viaje
function resumenDe(v) {
  const min = v.inicio == null || v.fin == null ? null : (v.fin - v.inicio) / 60000
  const valido = min != null && min >= 0
  const m = Math.round(min)
  return [
    ['Duración', !valido ? '—' : m < 1 ? '< 1 min' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`],
    ['Distancia', `${v.km.toLocaleString('es-CL', { maximumFractionDigits: v.km < 100 ? 2 : 0 })} km`],
    // Con menos de 1 minuto el promedio no dice nada
    ['Vel. promedio', valido && min >= 1 ? `${Math.round(v.km / (min / 60))} km/h` : '—'],
  ]
}

function App() {
  const [puntos, setPuntos] = useState([])
  const [calles, setCalles] = useState([])
  const [inicio, setInicio] = useState(null)
  const { lista: viajes, pendientes, estado, sesion, agregar, quitar, sincronizar, entrar, salir } = useViajes(!!inicio)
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
  const nav = useRef({ ruta: null, destino: null, idx: 0, seg: 0, dicho: new Set(), fuera: 0, ultimoRecalculo: 0, calculando: false, llego: false })
  const ultimaPos = useRef(null)
  const silencioRef = useRef(silencio)
  const precision = useRef(0)
  const [siguiendo, setSiguiendo] = useState(true)
  const [encuadre, setEncuadre] = useState(0)
  const reanudar = useRef(null)
  const mapaCaja = useRef(null)
  const [volar, setVolar] = useState(null)
  const [guardarRuta, setGuardarRuta] = useState(null)
  const [ultimoViaje, setUltimoViaje] = useState(null)
  // Mapa en 3D (edificios en bloques) o el mapa plano de siempre
  const [puede3D] = useState(hay3D)
  const [tres, setTres] = useState(() => localStorage.getItem('mapa3d') !== '0')
  // Ruta de trabajo: mapa 3D de sus poblaciones con su camión y el último recorrido en camión
  const [trabajo, setTrabajo] = useState(() => localStorage.getItem('rutaTrabajo') === '1')
  const [verTrabajo, setVerTrabajo] = useState(false)
  const [fallo3D, setFallo3D] = useState(false)
  function cambiarTrabajo(v) {
    setTrabajo(v)
    localStorage.setItem('rutaTrabajo', v ? '1' : '0')
    if (v) setVehiculo('Camión')
  }
  function elegirVehiculo(v) {
    setVehiculo(v)
    if (v === 'Auto' && trabajo) cambiarTrabajo(false)
  }
  const recorridoTrabajo = viajes.find((v) => v.vehiculo === 'Camión' && v.puntos?.length > 1)?.puntos || null
  const en3D = puede3D && !fallo3D && (tres || trabajo)
  function cambiarMapa() {
    const v = !tres
    setTres(v)
    localStorage.setItem('mapa3d', v ? '1' : '0')
  }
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
    setVolar(null)
    setPuntos([])
    setCalles([])
    setInicio(new Date().toLocaleString('es-CL'))
    watchId.current = navigator.geolocation.watchPosition(
      async (pos) => {
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude }
        precision.current = pos.coords.accuracy
        // Velocidad en m/s (del GPS, o calculada con el punto anterior)
        let v = pos.coords.speed
        const antes = ultimaPos.current
        if ((v == null || Number.isNaN(v)) && antes && pos.timestamp > antes.t) v = metros(antes.p, p) / ((pos.timestamp - antes.t) / 1000)
        ultimaPos.current = { p, t: pos.timestamp }
        setPuntos((prev) => [...prev, p])
        guiar(p, v)
        // Que la pantalla no se apague durante el viaje
        if (document.visibilityState === 'visible' && (!wakeLock.current || wakeLock.current.released)) {
          navigator.wakeLock?.request('screen').then((l) => (wakeLock.current = l)).catch(() => {})
        }
        const ahora = Date.now()
        if (ahora - ultimaConsulta.current > 15000) {
          ultimaConsulta.current = ahora
          const calle = await nombreCalle(p)
          if (calle) setCalles((prev) => (prev[prev.length - 1] === calle ? prev : [...prev, calle]))
        }
      },
      () => setError('No pude obtener tu ubicación'),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }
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
    prepararRuta(r)
    n.ruta = r
    n.idx = primerPaso(r)
    n.seg = 0
    n.dicho = new Set()
    n.fuera = 0
    setRuta(r)
    const paso = r.pasos[n.idx]
    setIndicacion(paso ? { texto: paso.texto, m: null } : null)
  }

  function llegada(n) {
    n.llego = true
    decir('Llegaste a tu destino')
    setIndicacion({ texto: 'Llegaste a tu destino', m: null })
  }

  // Avisa cada giro con tiempo, según la velocidad:
  // uno lejos (~300 m o más si va rápido), otro a ~100 m y "Ahora" justo antes de doblar
  function guiar(p, v) {
    const n = nav.current
    if (!n.ruta || n.llego) return
    const pasos = n.ruta.pasos
    if (metros(p, n.destino) < 40) return llegada(n)

    const pos = avanceEnRuta(p, n.ruta, n.seg)

    // Fuera de la ruta: recalcular
    // Con GPS impreciso (por ejemplo dentro de la casa) no se cuenta como salirse
    if (precision.current > 40) {
      // nada
    } else if (pos.dist > 50) n.fuera++
    else n.fuera = 0
    if (n.fuera >= 3 && !n.calculando && Date.now() - n.ultimoRecalculo > 12000) {
      recalcular(p)
      return
    }
    if (pos.dist <= 60) n.seg = pos.seg

    // Saltar los giros que ya pasó (aunque el GPS no lo haya marcado justo en la esquina)
    while (n.idx < pasos.length - 1 && pasos[n.idx].along < pos.along - 15) n.idx++
    const paso = pasos[n.idx]
    if (!paso) return
    const dm = pos.dist <= 60 ? Math.max(0, paso.along - pos.along) : metros(p, paso)
    setIndicacion({ texto: paso.texto, m: dm })
    if (paso.tipo === 'arrive' && dm < 25) return llegada(n)

    const vel = Math.max(Number.isFinite(v) ? v : 0, 8) // al menos ~30 km/h
    const lejos = Math.max(300, vel * 22)
    const cerca = Math.max(100, vel * 7)
    const ahora = Math.max(35, vel * 3)
    const k = n.idx + ':'
    const prox = pasos[n.idx + 1]
    const luego = prox && prox.tipo !== 'arrive' && prox.along - paso.along < 150 ? ` Luego, ${minus(prox.texto)}.` : ''

    if (dm <= ahora) {
      if (paso.tipo !== 'arrive' && !n.dicho.has(k + 'ahora')) {
        ;['ahora', 'cerca', 'lejos'].forEach((x) => n.dicho.add(k + x))
        decir(`Ahora, ${minus(paso.texto)}.${luego}`)
      }
    } else if (dm <= cerca) {
      if (!n.dicho.has(k + 'cerca')) {
        ;['cerca', 'lejos'].forEach((x) => n.dicho.add(k + x))
        decir(`En ${enMetros(dm)}, ${minus(paso.texto)}`)
      }
    } else if (dm <= lejos && dm > cerca + 60) {
      if (!n.dicho.has(k + 'lejos')) {
        n.dicho.add(k + 'lejos')
        decir(`En ${enMetros(dm)}, ${minus(paso.texto)}`)
      }
    }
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
      verRutaCompleta(5000) // muestra la ruta 5 s y vuelve a seguirlo de cerca
      const km = String(Math.round(r.km * 10) / 10).replace('.', ',')
      const paso = r.pasos[nav.current.idx]
      const hastaPaso = paso ? paso.along || metros(desde, paso) : 0
      const k = nav.current.idx + ':'
      // Si el primer giro está cerca, se dice junto con la ruta (y no se repite enseguida)
      if (paso && hastaPaso <= 320) nav.current.dicho.add(k + 'lejos')
      if (paso && hastaPaso <= 120) nav.current.dicho.add(k + 'cerca')
      decir(`Ruta a ${dest.nombre || 'tu destino'}: ${km} kilómetros, unos ${r.minutos} minutos.` + (paso && hastaPaso <= 320 ? ` En ${enMetros(hastaPaso)}, ${minus(paso.texto)}.` : ''))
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
    try {
      agregar(viaje) // queda en el celular y se sube a la base (si no se puede, reintenta después)
    } catch {
      setError('No queda espacio en el celular para guardar este viaje')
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
    setVerTrabajo(false)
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

  function borrarViaje(v) {
    const aviso = v.pendiente
      ? '¿Borrar este viaje? Todavía no se sube a la base, así que se pierde.'
      : '¿Quitar este viaje de la lista? En la base queda guardado.'
    if (window.confirm(aviso)) quitar([v])
  }

  function borrarTodos() {
    const aviso = pendientes
      ? `¿Quitar todos los viajes de la lista? Hay ${pendientes} sin subir a la base: esos se pierden.`
      : '¿Quitar todos los viajes de la lista? En la base quedan guardados.'
    if (window.confirm(aviso + ' Los lugares favoritos se quedan.')) quitar(viajes)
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

  const verMapa = !!inicio || eligiendo || resultados.length > 0 || !!destino || verTrabajo
  const tarjeta = { background: '#fff', borderRadius: 18, padding: 16, marginBottom: 16, boxShadow: '0 6px 18px rgba(31,41,55,0.12)' }
  const boton = { border: 'none', borderRadius: 14, padding: '14px 12px', fontSize: 16, fontWeight: 600, cursor: 'pointer', boxSizing: 'border-box' }
  const iconoLugar = (n) => {
    const t = normal(n)
    if (t.includes('casa') || t.includes('hogar')) return '🏠'
    if (t.includes('trabajo') || t.includes('pega') || t.includes('empresa')) return '💼'
    if (t.includes('inacap') || t.includes('universidad') || t.includes('instituto') || t.includes('colegio')) return '🎓'
    return '⭐'
  }

  return (
    <div style={{ padding: '20px 16px 32px', fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif', color: '#1f2937', minHeight: '100vh', boxSizing: 'border-box', maxWidth: 560, margin: '0 auto' }}>
      {verMapa && (
      <div ref={mapaCaja} style={{ position: 'fixed', inset: 0, zIndex: 1000, background: '#fff' }}>
        {en3D ? (
          <SiFalla alFallar={() => { setTres(false); setFallo3D(true) }}>
          <Suspense fallback={<div style={{ padding: 20 }}>Cargando mapa 3D...</div>}>
            <Mapa3D
              key={trabajo ? 'trabajo' : 'normal'}
              trabajo={trabajo}
              recorrido={recorridoTrabajo}
              aqui={aqui}
              ultimo={ultimo}
              puntos={puntos}
              ruta={ruta}
              destino={destino}
              favoritos={favoritos}
              resultados={resultados}
              inicio={!!inicio}
              vehiculo={vehiculo}
              siguiendo={siguiendo && !!inicio}
              setSiguiendo={(v) => { if (!v) clearTimeout(reanudar.current); setSiguiendo(v) }}
              encuadre={encuadre}
              volar={volar}
              centradoRef={centrado}
              eligiendo={eligiendo}
              alTocar={elegirPunto}
              elegirResultado={elegirResultado}
            />
          </Suspense>
          </SiFalla>
        ) : (
          <MapContainer center={aqui ? [aqui.lat, aqui.lng] : [-33.36, -70.73]} zoom={aqui ? 16 : 13} style={{ height: '100%', width: '100%' }}>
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
        )}
        {puede3D && !trabajo && (
          <button onClick={cambiarMapa} style={{ position: 'absolute', right: 12, top: '42%', zIndex: 1100, fontSize: 13, fontWeight: 700, padding: '8px 10px', border: 'none', borderRadius: 12, background: 'rgba(255,255,255,0.95)', color: '#1f2937', boxShadow: '0 2px 8px rgba(0,0,0,0.3)' }}>
            <div style={{ fontSize: 20 }}>{tres ? '🗺️' : '🏙️'}</div>{tres ? '2D' : '3D'}
          </button>
        )}
        {verTrabajo && !inicio && !destino && !eligiendo && resultados.length === 0 && (
          <div style={{ position: 'absolute', left: 10, right: 10, bottom: 10, zIndex: 1100, background: 'rgba(255,255,255,0.92)', borderRadius: 14, padding: 12, boxShadow: '0 4px 14px rgba(0,0,0,0.25)', fontSize: 14 }}>
            {recorridoTrabajo
              ? <>🚛 Tu camión va recorriendo tu último viaje en camión (línea naranja).</>
              : <>Todavía no hay un viaje en camión guardado. Graba uno con Ruta de trabajo marcada y aquí se verá el recorrido.</>}
          </div>
        )}
        {!inicio && !eligiendo && (
          <button onClick={limpiar} style={{ position: 'absolute', top: 12, left: 12, zIndex: 1100, ...boton, padding: '10px 14px', background: '#fff', boxShadow: '0 4px 14px rgba(0,0,0,0.25)' }}>← Volver</button>
        )}
        {!inicio && eligiendo && (
          <div style={{ position: 'absolute', top: 10, left: 10, right: 10, zIndex: 1100, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, background: '#fbbc04', borderRadius: 14, padding: '10px 12px', boxShadow: '0 4px 14px rgba(0,0,0,0.25)', fontWeight: 'bold' }}>
            <span>👆 Toca el punto de destino en el mapa</span>
            <button onClick={() => setEligiendo(false)} style={{ flexShrink: 0, fontSize: 14, padding: '8px 12px', border: 'none', borderRadius: 10, background: '#fff' }}>Cancelar</button>
          </div>
        )}
        {!inicio && !destino && !eligiendo && resultados.length > 0 && (
          <div style={{ position: 'absolute', left: 10, right: 10, bottom: 10, zIndex: 1100, background: '#fff', borderRadius: 16, padding: 12, boxShadow: '0 4px 14px rgba(0,0,0,0.3)', maxHeight: '45vh', overflowY: 'auto' }}>
            <div style={{ fontWeight: 'bold', marginBottom: 8 }}>Encontré {resultados.length} {resultados.length === 1 ? 'lugar' : 'lugares'}. Toca el que corresponde.</div>
            {resultados.map((r, i) => (
              <button key={'r' + i} onClick={() => elegirResultado(r)} style={{ display: 'block', width: '100%', textAlign: 'left', fontSize: 14, padding: 10, marginBottom: 6, border: '1px solid #e5e7eb', borderRadius: 10, background: '#f9fafb', boxSizing: 'border-box' }}>
                <b style={{ color: '#1a73e8' }}>{i + 1}.</b> {r.nombre}
                {aqui && <span style={{ color: '#777' }}> · a {(metros(aqui, r) / 1000).toFixed(1)} km</span>}
              </button>
            ))}
          </div>
        )}
        {!inicio && destino && !eligiendo && (
          <div style={{ position: 'absolute', left: 10, right: 10, bottom: 10, zIndex: 1100, background: '#fff', borderRadius: 16, padding: 14, boxShadow: '0 4px 14px rgba(0,0,0,0.3)' }}>
            <div style={{ fontSize: 16, fontWeight: 'bold', marginBottom: 10 }}>🔴 {destino.nombre}</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => navegar(destino)} style={{ ...boton, flex: 2, minWidth: 0, background: '#1a73e8', color: '#fff' }}>🔊 Navegar</button>
              <button onClick={guardarDestino} style={{ ...boton, flex: 2, minWidth: 0, background: '#f3f4f6' }}>⭐ Guardar</button>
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
      )}

      {/* Pantalla de inicio: solo botones */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '4px 0 18px' }}>
        <div style={{ width: 46, height: 46, borderRadius: 14, background: '#1a73e8', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 26, boxShadow: '0 4px 12px rgba(26,115,232,0.4)' }}>🧭</div>
        <div>
          <div style={{ fontSize: 26, fontWeight: 800, lineHeight: 1.1 }}>Mi ruta</div>
          <div style={{ fontSize: 14, color: '#374151' }}>¿A dónde vamos hoy?</div>
        </div>
      </div>

      {error && <div style={{ ...tarjeta, padding: 12, background: '#fdecea', color: '#a50e0e' }}>{error}</div>}

      {ultimoViaje && !guardarRuta && (
        <button onClick={() => setGuardarRuta({ puntos: ultimoViaje.puntos })} style={{ ...boton, padding: '8px 14px', fontSize: 14, marginBottom: 14, border: '1px solid #34a853', color: '#1e7e34', background: '#fff' }}>
          🛣️ Guardar ruta
        </button>
      )}
      {guardarRuta && (() => {
        const fin = guardarRuta.puntos[guardarRuta.puntos.length - 1]
        const orden = favoritos.map((f, i) => ({ f, i, d: metros(fin, f) })).sort((a, b) => a.d - b.d)
        return (
          <div id="guardar-ruta" style={tarjeta}>
            <div style={{ fontWeight: 'bold', fontSize: 17, marginBottom: 4 }}>🛣️ ¿A qué lugar es esta ruta?</div>
            <div style={{ fontSize: 14, color: '#555', marginBottom: 10 }}>Después, Navegar a ese lugar te lleva por aquí.</div>
            {orden.map(({ f, i, d }) => (
              <button key={i} onClick={() => asignarRuta(i)} style={{ ...boton, display: 'block', width: '100%', textAlign: 'left', marginBottom: 8, background: d < 300 ? '#e8f0fe' : '#f3f4f6' }}>
                {iconoLugar(f.nombre)} Ruta a {f.nombre}{d < 300 ? ' (llegaste aquí)' : ''}
              </button>
            ))}
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={nuevoConRuta} style={{ ...boton, flex: 2, minWidth: 0, background: '#1a73e8', color: '#fff' }}>➕ Lugar nuevo aquí</button>
              <button onClick={() => setGuardarRuta(null)} style={{ ...boton, flex: 1, minWidth: 0, background: '#f3f4f6' }}>No</button>
            </div>
          </div>
        )
      })()}

      {/* Lugares favoritos como tarjetas grandes */}
      <div style={{ fontSize: 13, fontWeight: 700, color: '#374151', textTransform: 'uppercase', letterSpacing: 0.5, margin: '0 4px 8px' }}>Ir a</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, marginBottom: 16 }}>
        {favoritos.map((f, i) => (
          <div key={i} style={{ background: '#fff', borderRadius: 18, padding: 12, boxShadow: '0 6px 18px rgba(31,41,55,0.12)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button onClick={() => navegar(f)} style={{ border: 'none', background: 'none', padding: 0, textAlign: 'left', cursor: 'pointer' }}>
              <div style={{ fontSize: 30 }}>{iconoLugar(f.nombre)}</div>
              <div style={{ fontSize: 17, fontWeight: 700, color: '#1f2937', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.nombre}</div>
              <div style={{ fontSize: 12, color: f.rutaFija ? '#1e7e34' : '#6b7280' }}>{f.rutaFija ? '🛣️ Con tu ruta' : 'Ruta calculada'}</div>
            </button>
            <button onClick={() => navegar(f)} style={{ ...boton, padding: '10px 8px', fontSize: 15, background: '#1a73e8', color: '#fff' }}>🔊 Navegar</button>
            <div style={{ display: 'flex', gap: 6, justifyContent: 'space-between' }}>
              <button onClick={() => irA(f)} style={{ fontSize: 12, padding: '6px 8px', border: 'none', borderRadius: 8, background: '#f3f4f6' }}>Maps</button>
              {f.rutaFija && <button onClick={() => quitarRutaFija(i)} style={{ fontSize: 12, padding: '6px 8px', border: 'none', borderRadius: 8, background: '#f3f4f6' }}>Quitar ruta</button>}
              <button onClick={() => borrarLugar(i)} style={{ fontSize: 12, padding: '6px 8px', border: 'none', borderRadius: 8, background: '#f3f4f6' }}>🗑️</button>
            </div>
          </div>
        ))}
        <button onClick={guardarLugar} style={{ borderRadius: 18, padding: 12, border: '2px dashed rgba(31,41,55,0.35)', background: 'rgba(255,255,255,0.55)', color: '#1f2937', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 120, cursor: 'pointer' }}>
          <span style={{ fontSize: 28 }}>➕</span>
          <span style={{ fontSize: 14, fontWeight: 600 }}>Guardar donde estoy</span>
        </button>
      </div>

      {/* Buscar otro destino */}
      <div style={tarjeta}>
        <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 10 }}>🔎 Otro destino</div>
        <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && buscar()}
            placeholder="Calle y número, comuna"
            style={{ flex: 1, minWidth: 0, width: 0, boxSizing: 'border-box', fontSize: 16, padding: '12px 14px', borderRadius: 14, border: '1px solid #d1d5db', background: '#f9fafb' }}
          />
          <button onClick={() => buscar()} style={{ ...boton, flexShrink: 0, padding: '12px 14px', background: '#1f2937', color: '#fff' }}>{buscando ? '...' : 'Buscar'}</button>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={() => setEligiendo(true)} style={{ ...boton, flex: 1, minWidth: 0, background: '#f3f4f6' }}>📍 En el mapa</button>
          <button
            onClick={escuchar}
            disabled={!Reconocer || escuchando}
            style={{ ...boton, flex: 1, minWidth: 0, background: escuchando ? '#d93025' : '#1a73e8', color: '#fff', opacity: Reconocer ? 1 : 0.4 }}
          >
            {escuchando ? 'Escuchando...' : '🎤 Hablar'}
          </button>
        </div>
        {escuchando && <p style={{ margin: '10px 0 0', fontWeight: 'bold' }}>🎤 Te escucho... di la dirección o "Trabajo"</p>}
        {!Reconocer && <p style={{ margin: '10px 0 0', fontSize: 13, color: '#555' }}>Este navegador no permite dictar con el micrófono. Prueba con Chrome.</p>}
      </div>

      {/* Iniciar viaje */}
      <div style={tarjeta}>
        <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 10 }}>🚦 Grabar un viaje</div>
        <div style={{ display: 'flex', gap: 8, marginBottom: 10, background: '#f3f4f6', padding: 4, borderRadius: 14 }}>
          {[['Auto', '🚗'], ['Camión', '🚛']].map(([v, ic]) => (
            <button key={v} onClick={() => elegirVehiculo(v)} style={{ ...boton, flex: 1, padding: '10px 8px', background: vehiculo === v ? '#fff' : 'transparent', boxShadow: vehiculo === v ? '0 2px 6px rgba(0,0,0,0.15)' : 'none', color: '#1f2937' }}>
              {ic} {v}
            </button>
          ))}
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, padding: '10px 12px', borderRadius: 14, background: trabajo ? '#fff3e0' : '#f3f4f6', border: trabajo ? '1px solid #f57c00' : '1px solid transparent', cursor: 'pointer' }}>
          <input type="checkbox" checked={trabajo} onChange={(e) => cambiarTrabajo(e.target.checked)} style={{ width: 22, height: 22, accentColor: '#f57c00' }} />
          <span>
            <span style={{ fontWeight: 700 }}>💼 Ruta de trabajo</span>
            <span style={{ display: 'block', fontSize: 12, color: '#555' }}>Mapa 3D de tus poblaciones con tu camión</span>
          </span>
        </label>
        {trabajo && puede3D && (
          <button onClick={() => setVerTrabajo(true)} style={{ ...boton, width: '100%', marginBottom: 10, background: '#fff', border: '1px solid #f57c00', color: '#b45309' }}>
            🏙️ Ver mapa de la ruta de trabajo
          </button>
        )}
        {trabajo && !puede3D && <p style={{ margin: '0 0 10px', fontSize: 13, color: '#555' }}>Este celular no puede mostrar el mapa 3D; se usa el mapa normal.</p>}
        <button onClick={iniciar} style={{ ...boton, width: '100%', padding: 16, fontSize: 18, background: 'linear-gradient(180deg, #3cba5f, #2e9e4f)', color: '#fff', boxShadow: '0 6px 14px rgba(46,158,79,0.35)' }}>▶ Iniciar viaje</button>
      </div>

      {/* Mis viajes */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '4px 4px 8px' }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: '#374151', textTransform: 'uppercase', letterSpacing: 0.5 }}>Mis viajes</div>
        {viajes.length > 0 && (
          <button onClick={borrarTodos} style={{ fontSize: 12, padding: '6px 10px', border: 'none', borderRadius: 8, background: 'rgba(255,255,255,0.7)' }}>Borrar todos</button>
        )}
      </div>
      {!sesion && <EntrarViajes entrar={entrar} aviso={estado} tarjeta={tarjeta} boton={boton} />}
      <div role="status" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 13, color: '#374151', margin: '0 4px 10px' }}>
        <span>
          {estado === 'subiendo' ? '⏳ Sincronizando...'
            : estado === 'sin-conexion' ? `📴 Sin conexión con la base.${pendientes ? ` ${pendientes} por subir;` : ''} Reintento solo.`
            : (sesion && estado) || (pendientes ? `⏳ ${pendientes} por subir` : sesion && '☁️ Todo guardado en la base')}
        </span>
        {sesion && (
          <span style={{ display: 'flex', gap: 6 }}>
            {estado !== 'subiendo' && (pendientes > 0 || estado) && <button onClick={sincronizar} style={{ fontSize: 12, padding: '6px 10px', border: 'none', borderRadius: 8, background: 'rgba(255,255,255,0.7)' }}>Reintentar</button>}
            <button onClick={salir} style={{ fontSize: 12, padding: '6px 10px', border: 'none', borderRadius: 8, background: 'rgba(255,255,255,0.7)' }}>Salir ({sesion.nombre || sesion.usuario})</button>
          </span>
        )}
      </div>
      {viajes.length === 0 && <div style={{ ...tarjeta, color: '#6b7280', fontSize: 14 }}>Todavía no hay viajes grabados.</div>}
      {viajes.map((v) => {
        return (
          <div key={v.llave} style={{ ...tarjeta, padding: 14, marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span style={{ fontWeight: 'bold', fontSize: 16 }}>{v.vehiculo === 'Auto' ? '🚗' : '🚛'} {v.vehiculo}</span>
              <span>
                <button onClick={() => borrarViaje(v)} style={{ fontSize: 14, padding: '4px 8px', border: 'none', borderRadius: 8, background: '#f3f4f6' }}>🗑️</button>
              </span>
            </div>
            <div style={{ color: '#555', fontSize: 14, marginBottom: 6 }}>📅 {fechaDe(v.inicio)} · 🕒 {horaDe(v.inicio)} a {horaDe(v.fin)}{v.pendiente && <span style={{ color: '#b45309' }}> · ⏳ Por subir</span>}</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, margin: '8px 0 10px' }}>
              {resumenDe(v).map(([nombre, valor]) => (
                <div key={nombre} style={{ background: '#f3f4f6', borderRadius: 12, padding: '8px 6px', textAlign: 'center' }}>
                  <div style={{ fontSize: 16, fontWeight: 700, color: '#1a73e8' }}>{valor}</div>
                  <div style={{ fontSize: 12, color: '#555' }}>{nombre}</div>
                </div>
              ))}
            </div>
            {v.puntos?.length > 1 && (
              <button onClick={() => { setGuardarRuta({ puntos: v.puntos }) }} style={{ fontSize: 13, padding: '4px 10px', marginBottom: 6, border: '1px solid #34a853', color: '#1e7e34', borderRadius: 8, background: '#fff' }}>
                🛣️ Usar como ruta
              </button>
            )}
            {v.calles.length > 0 && (() => {
              const lista = v.calles
              const resumen = lista.length > 1 ? `${lista[0]} → ${lista[lista.length - 1]}` : lista[0]
              return (
                <div style={{ color: '#777', fontSize: 13 }}>
                  <div>{resumen}</div>
                  <button
                    onClick={() => setAbierto(abierto === v.llave ? null : v.llave)}
                    style={{ marginTop: 6, fontSize: 13, padding: '4px 10px', border: 'none', borderRadius: 8, background: '#f3f4f6' }}
                  >
                    {abierto === v.llave ? 'Ocultar calles' : `Ver ${lista.length} ${lista.length === 1 ? 'calle' : 'calles'}`}
                  </button>
                  {abierto === v.llave && <div style={{ marginTop: 6 }}>{lista.join(' → ')}</div>}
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
