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

function Seguir({ punto }) {
  const map = useMap()
  useEffect(() => {
    if (punto) map.setView([punto.lat, punto.lng], 16)
  }, [punto, map])
  return null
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
  const watchId = useRef(null)
  const ultimaConsulta = useRef(0)
  const wakeLock = useRef(null)

  function iniciar() {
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

  return (
    <div style={{ padding: 20, fontFamily: 'sans-serif' }}>
      <h1>Mi ruta</h1>
      <MapContainer center={[-33.36, -70.73]} zoom={13} style={{ height: "80vh", marginBottom: 16 }}>
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution="© OpenStreetMap"
        />
        {puntos.length > 1 && <Polyline positions={puntos.map((p) => [p.lat, p.lng])} />}
        {ultimo && <CircleMarker center={[ultimo.lat, ultimo.lng]} radius={8} />}
        <Seguir punto={ultimo} />
      </MapContainer>
      {!inicio ? (
                <>
          <select value={vehiculo} onChange={(e) => setVehiculo(e.target.value)} style={{ fontSize: 20, padding: 8, marginRight: 8 }}>
            <option>Camión</option>
            <option>Auto</option>
          </select>
          <button onClick={iniciar} style={{ fontSize: 24, padding: 16 }}>Iniciar viaje</button>
        </>
      ) : (
        <>
          <p>En viaje desde {inicio}: {totalKm(puntos).toFixed(2)} km</p>
          <p>Calle actual: {calles[calles.length - 1] || 'buscando...'}</p>
          <button onClick={terminar} style={{ fontSize: 24, padding: 16 }}>Terminar viaje</button>
        </>
      )}
      {error && <p>{error}</p>}
      <h2>Mis viajes</h2>
      {viajes.map((v, i) => (
        <p key={i}>
          {v.vehiculo} · {v.inicio} a {v.fin}: {v.km} km<br />
          {v.calles}
        </p>
      ))}
    </div>
  )
}

export default App