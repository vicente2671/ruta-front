import { useState, useRef, useEffect } from 'react'
import { MapContainer, TileLayer, Polyline, CircleMarker, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'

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

function Seguir({ punto, full }) {
  const map = useMap()
  useEffect(() => {
    if (punto) map.setView([punto.lat, punto.lng], 16)
  }, [punto, map])
  useEffect(() => {
    const t = setTimeout(() => map.invalidateSize(), 300)
    return () => clearTimeout(t)
  }, [full, map])
  return null
}

function CentrarAqui({ aqui, centrado }) {
  const map = useMap()
  useEffect(() => {
    if (aqui && !centrado.current) {
      centrado.current = true
      map.setView([aqui.lat, aqui.lng], 16)
    }
  }, [aqui, centrado, map])
  return null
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
  const [vehiculo, setVehiculo] = useState('Camión')
  const [abierto, setAbierto] = useState(null)
  const [favoritos, setFavoritos] = useState(
    () => JSON.parse(localStorage.getItem('favoritos') || '[]')
  )
  const watchId = useRef(null)
  const ultimaConsulta = useRef(0)
  const wakeLock = useRef(null)
  const [aqui, setAqui] = useState(null)
  const centrado = useRef(false)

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
    setPuntos([])
    setCalles([])
    setInicio(new Date().toLocaleString('es-CL'))
    watchId.current = navigator.geolocation.watchPosition(
      async (pos) => {
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude }
        setPuntos((prev) => [...prev, p])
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

  function terminar() {
    navigator.geolocation.clearWatch(watchId.current)
    wakeLock.current?.release(); wakeLock.current = null
    if (document.fullscreenElement) document.exitFullscreen?.()?.catch(() => {})
    const viaje = {
      inicio,
      vehiculo,
      fin: new Date().toLocaleString('es-CL'),
      km: totalKm(puntos).toFixed(2),
      calles: calles.join(' → '),
    }
    const nuevos = [viaje, ...viajes]
    setViajes(nuevos)
    localStorage.setItem('viajes', JSON.stringify(nuevos))
    setInicio(null)
  }

  function guardarFavoritos(lista) {
    setFavoritos(lista)
    localStorage.setItem('favoritos', JSON.stringify(lista))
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
    document.body.style.background = 'linear-gradient(180deg, #e3f0ff 0%, #c9e0fb 100%)'
    document.body.style.backgroundAttachment = 'fixed'
    document.body.style.minHeight = '100vh'
  }, [])

  return (
    <div style={{ padding: 20, fontFamily: 'sans-serif', color: '#1f2937', minHeight: '100vh', boxSizing: 'border-box' }}>
      <h1>Mi ruta</h1>
      <div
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
          <Seguir punto={ultimo} full={!!inicio} />
        </MapContainer>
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
      {!inicio && (
        <>
          <select value={vehiculo} onChange={(e) => setVehiculo(e.target.value)} style={{ fontSize: 20, padding: 8, marginRight: 8 }}>
            <option>Camión</option>
            <option>Auto</option>
          </select>
          <button onClick={iniciar} style={{ fontSize: 24, padding: 16 }}>Iniciar viaje</button>
        </>
      )}
      {error && <p>{error}</p>}
      {!inicio && (
        <>
          <h2>Lugares favoritos</h2>
          <button onClick={guardarLugar} style={{ fontSize: 18, padding: 10, marginBottom: 12 }}>⭐ Guardar este lugar</button>
          {favoritos.map((f, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#fff', borderRadius: 12, padding: 12, marginBottom: 10, boxShadow: '0 2px 8px rgba(0,0,0,0.12)' }}>
              <span style={{ fontWeight: 'bold', fontSize: 16 }}>⭐ {f.nombre}</span>
              <span>
                <button onClick={() => irA(f)} style={{ fontSize: 16, padding: '8px 14px', marginRight: 8, background: '#1a73e8', color: '#fff', border: 'none', borderRadius: 8 }}>Ir</button>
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
