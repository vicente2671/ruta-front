import { useEffect, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { metros } from './nav'

// Mapa 3D (MapLibre + OpenFreeMap): calles de OpenStreetMap con edificios en bloques
const ESTILO = 'https://tiles.openfreemap.org/styles/liberty'
const vacio = { type: 'FeatureCollection', features: [] }

function linea(pts) {
  return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts.map((p) => [p.lng, p.lat]) } }
}

function puntosFC(pts) {
  return {
    type: 'FeatureCollection',
    features: pts.map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } })),
  }
}

// Hacia dónde va (grados, 0 = norte), mirando un punto unos 10 m atrás
function rumbo(puntos) {
  const b = puntos[puntos.length - 1]
  for (let i = puntos.length - 2; i >= 0; i--) {
    const a = puntos[i]
    if (metros(a, b) >= 10) {
      const rad = (x) => (x * Math.PI) / 180
      const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat))
      const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng))
      return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
    }
  }
  return null
}

function pinNumero(n, activo) {
  const el = document.createElement('div')
  el.innerHTML = `<div style="width:30px;height:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${activo ? '#d93025' : '#1a73e8'};border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center"><span style="transform:rotate(45deg);color:#fff;font-weight:bold;font-size:14px">${n}</span></div>`
  el.style.cursor = 'pointer'
  return el
}

export default function Mapa3D(props) {
  const { aqui, ultimo, puntos, ruta, destino, favoritos, resultados, inicio, siguiendo, encuadre, volar, centradoRef, trabajo, recorrido } = props
  const vehiculo = props.vehiculo === 'Camión' ? 'Camión' : 'Auto'
  const caja = useRef(null)
  const mapa = useRef(null)
  const yo = useRef(null)
  const flecha = useRef(null)
  const pines = useRef([])
  const giro = useRef(0)
  const ultimos = useRef(props)
  ultimos.current = props
  const [listo, setListo] = useState(false)
  const auto = useRef(null)
  const [cargados, setCargados] = useState(0) // sube cada vez que termina de cargar un modelo
  const repasando = useRef(false) // el camión está recorriendo el último viaje de trabajo

  // Crear el mapa una vez
  useEffect(() => {
    const q = ultimos.current
    const c = q.ultimo || q.aqui
    const map = new maplibregl.Map({
      container: caja.current,
      style: ESTILO,
      center: c ? [c.lng, c.lat] : [-70.73, -33.36],
      zoom: c ? 17 : 13,
      pitch: 60,
      maxPitch: 75,
      attributionControl: { compact: true },
    })
    mapa.current = map

    map.on('load', () => {
      const estilo = map.getStyle()
      const fuente = Object.keys(estilo.sources).find((k) => estilo.sources[k].type === 'vector')
      for (const l of estilo.layers) if (l['source-layer'] === 'building') map.removeLayer(l.id)
      // Ruta de trabajo: suelo color tierra, como el modelo de Blender
      if (ultimos.current.trabajo) {
        for (const l of map.getStyle().layers) {
          try {
            if (l.type === 'background') map.setPaintProperty(l.id, 'background-color', '#dcc9a6')
            else if (l.type === 'fill' && (l['source-layer'] === 'landuse' || l['source-layer'] === 'landcover')) map.setPaintProperty(l.id, 'fill-color', '#d4bf98')
          } catch { /* capa sin ese color */ }
        }
      }
      const primerTexto = map.getStyle().layers.find((l) => l.type === 'symbol')?.id
      // En la ruta de trabajo, los edificios sin altura en el mapa quedan como blocks de 4 pisos (11 m)
      const alto = ['coalesce', ['get', 'render_height'], 6]
      map.addLayer(ultimos.current.trabajo ? {
        id: 'edificios-3d',
        type: 'fill-extrusion',
        source: fuente,
        'source-layer': 'building',
        minzoom: 13,
        paint: {
          'fill-extrusion-color': '#f2efe9',
          'fill-extrusion-height': ['case', ['<=', alto, 6], 11, alto],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': 0.92,
        },
      } : {
        id: 'edificios-3d',
        type: 'fill-extrusion',
        source: fuente,
        'source-layer': 'building',
        minzoom: 13,
        paint: {
          'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6], 0, '#e8dccb', 10, '#d9c7ae', 25, '#b9a58c', 60, '#8f7f6d'],
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': 0.85,
        },
      }, primerTexto)

      for (const id of ['recorrido', 'ruta', 'traza', 'favs', 'destino']) map.addSource(id, { type: 'geojson', data: vacio })
      // Último recorrido en camión (ruta de trabajo), naranjo, debajo de todo lo demás
      map.addLayer({ id: 'recorrido', type: 'line', source: 'recorrido', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#f57c00', 'line-width': 7, 'line-opacity': 0.8 } })
      map.addLayer({ id: 'ruta', type: 'line', source: 'ruta', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#34a853', 'line-width': 9, 'line-opacity': 0.85 } })
      map.addLayer({ id: 'traza', type: 'line', source: 'traza', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#3388ff', 'line-width': 5 } })
      map.addLayer({ id: 'favs', type: 'circle', source: 'favs', paint: { 'circle-radius': 7, 'circle-color': '#f9a825', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } })
      map.addLayer({ id: 'destino', type: 'circle', source: 'destino', paint: { 'circle-radius': 10, 'circle-color': '#d93025', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } })
      setListo(true)

      // Su auto o su camión en 3D (si no carga, queda el punto azul)
      import('./auto3d')
        .then(({ crearAuto }) => {
          if (!mapa.current) return
          const a = crearAuto(map, () => setCargados((n) => n + 1))
          a.usar(ultimos.current.vehiculo === 'Camión' ? 'Camión' : 'Auto')
          map.addLayer(a.capa)
          auto.current = a
        })
        .catch(() => {})
    })

    // Si él mueve, gira o hace zoom con el dedo, deja de seguirlo hasta que toque Seguirme
    map.on('movestart', (e) => {
      if (e.originalEvent) {
        ultimos.current.setSiguiendo(false)
        ultimos.current.centradoRef.current = true
      }
    })

    map.on('click', (e) => {
      const q = ultimos.current
      if (q.eligiendo && !q.inicio) q.alTocar({ lat: e.lngLat.lat, lng: e.lngLat.lng })
    })
    map.on('contextmenu', (e) => {
      const q = ultimos.current
      if (!q.inicio) q.alTocar({ lat: e.lngLat.lat, lng: e.lngLat.lng })
    })

    // Mantener el dedo apretado en el mapa = elegir ese punto (fuera del viaje)
    const el = map.getCanvasContainer()
    let timer = null
    let inicioToque = null
    const cancelar = () => { clearTimeout(timer); timer = null }
    const toque = (ev) => {
      ultimos.current.centradoRef.current = true
      cancelar()
      if (ev.touches.length !== 1 || ultimos.current.inicio) return
      const t = ev.touches[0]
      inicioToque = [t.clientX, t.clientY]
      timer = setTimeout(() => {
        const r = el.getBoundingClientRect()
        const ll = map.unproject([inicioToque[0] - r.left, inicioToque[1] - r.top])
        ultimos.current.alTocar({ lat: ll.lat, lng: ll.lng })
      }, 650)
    }
    const mover = (ev) => {
      if (!timer || !inicioToque) return
      const t = ev.touches[0]
      if (Math.hypot(t.clientX - inicioToque[0], t.clientY - inicioToque[1]) > 10) cancelar()
    }
    el.addEventListener('touchstart', toque, { passive: true })
    el.addEventListener('touchmove', mover, { passive: true })
    el.addEventListener('touchend', cancelar)

    // Punto azul (con flecha durante el viaje)
    const punto = document.createElement('div')
    punto.style.cssText = 'position:relative;width:24px;height:24px'
    punto.innerHTML = '<div style="position:absolute;inset:0;border-radius:50%;background:#1a73e8;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.45);box-sizing:border-box"></div>'
    const f = document.createElement('div')
    f.style.cssText = 'position:absolute;left:50%;top:-13px;margin-left:-8px;width:0;height:0;border-left:8px solid transparent;border-right:8px solid transparent;border-bottom:13px solid #1a73e8;display:none'
    punto.appendChild(f)
    flecha.current = f
    yo.current = new maplibregl.Marker({ element: punto, rotationAlignment: 'map', pitchAlignment: 'map' })

    return () => {
      mapa.current = null
      cancelar()
      el.removeEventListener('touchstart', toque)
      el.removeEventListener('touchmove', mover)
      el.removeEventListener('touchend', cancelar)
      map.remove()
    }
  }, [])

  // Ruta verde, recorrido azul, favoritos y destino
  useEffect(() => {
    if (listo) mapa.current.getSource('ruta').setData(ruta?.linea?.length > 1 ? linea(ruta.linea) : vacio)
  }, [ruta, listo])
  useEffect(() => {
    if (listo) mapa.current.getSource('traza').setData(puntos.length > 1 ? linea(puntos) : vacio)
  }, [puntos, listo])
  useEffect(() => {
    if (listo) mapa.current.getSource('favs').setData(puntosFC(favoritos))
  }, [favoritos, listo])
  useEffect(() => {
    if (listo) mapa.current.getSource('destino').setData(destino ? puntosFC([destino]) : vacio)
  }, [destino, listo])

  // Ruta de trabajo: el último viaje en camión, en naranjo
  useEffect(() => {
    if (listo) mapa.current.getSource('recorrido').setData(trabajo && recorrido?.length > 1 ? linea(recorrido) : vacio)
  }, [trabajo, recorrido, listo])

  // Al abrir la ruta de trabajo sin viaje: ver todo el recorrido, inclinado
  const encuadrado = useRef(false)
  useEffect(() => {
    if (!listo || !trabajo || inicio || encuadrado.current || !(recorrido?.length > 1)) return
    encuadrado.current = true
    centradoRef.current = true
    const b = new maplibregl.LngLatBounds()
    recorrido.forEach((q) => b.extend([q.lng, q.lat]))
    mapa.current.fitBounds(b, { padding: 50, pitch: 55, bearing: -20, maxZoom: 17, duration: 0 })
  }, [listo, trabajo, inicio, recorrido, centradoRef])

  // Sin viaje en curso: su camión va recorriendo el último viaje de trabajo, una y otra vez
  useEffect(() => {
    if (!trabajo || inicio || !(recorrido?.length > 1) || !auto.current?.tiene('Camión')) return
    // Un punto cada ~20 m del recorrido
    const pasos = [recorrido[0]]
    for (const q of recorrido.slice(1)) if (metros(pasos[pasos.length - 1], q) >= 20) pasos.push(q)
    if (pasos.length < 2) return
    let i = 0
    let giroR = 0
    repasando.current = true
    auto.current.usar('Camión')
    const paso = () => {
      const a = pasos[i]
      const b = pasos[Math.min(i + 1, pasos.length - 1)]
      const r = rumbo([a, b])
      if (r != null) giroR = r
      auto.current?.mover(a, giroR)
      i = i + 1 >= pasos.length ? 0 : i + 1
    }
    paso()
    const t = setInterval(paso, 900)
    return () => {
      clearInterval(t)
      repasando.current = false
      auto.current?.ocultar()
    }
  }, [trabajo, inicio, recorrido, cargados])

  // Pines numerados de la búsqueda
  useEffect(() => {
    pines.current.forEach((m) => m.remove())
    pines.current = []
    if (inicio) return
    resultados.forEach((r, i) => {
      const activo = destino && destino.lat === r.lat && destino.lng === r.lng
      const el = pinNumero(i + 1, activo)
      el.addEventListener('click', (e) => {
        e.stopPropagation()
        ultimos.current.elegirResultado(r)
      })
      pines.current.push(new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([r.lng, r.lat]).addTo(mapa.current))
    })
  }, [resultados, destino, inicio])

  // Dónde estoy y hacia dónde voy
  useEffect(() => {
    const p = inicio ? ultimo : aqui
    if (!p) {
      yo.current.remove()
      if (!repasando.current) auto.current?.ocultar()
      return
    }
    if (inicio && puntos.length > 1) {
      const r = rumbo(puntos)
      if (r != null) giro.current = r
    }
    // En el viaje se ve su auto o su camión en 3D en vez del punto azul
    if (inicio && auto.current?.tiene(vehiculo)) {
      auto.current.usar(vehiculo)
      yo.current.remove()
      auto.current.mover(p, giro.current)
      return
    }
    if (!repasando.current) auto.current?.ocultar()
    flecha.current.style.display = inicio ? 'block' : 'none'
    yo.current.setLngLat([p.lng, p.lat]).setRotation(inicio ? giro.current : 0).addTo(mapa.current)
  }, [aqui, ultimo, puntos, inicio, vehiculo, cargados])

  // Seguirlo como GPS de auto: cerca de la calle, inclinado y girando con su rumbo
  useEffect(() => {
    if (!inicio || !siguiendo || !ultimo) return
    const map = mapa.current
    map.easeTo({
      center: [ultimo.lng, ultimo.lat],
      zoom: 17.8,
      pitch: 60,
      bearing: giro.current,
      offset: [0, Math.round(map.getContainer().clientHeight * 0.2)],
      duration: 900,
    })
  }, [ultimo, siguiendo, inicio])

  // Sin viaje: mostrar dónde estoy al abrir
  useEffect(() => {
    if (!inicio && aqui && !centradoRef.current) {
      centradoRef.current = true
      mapa.current.jumpTo({ center: [aqui.lng, aqui.lat], zoom: 16.5 })
    }
  }, [aqui, inicio, centradoRef])

  // Botón Ruta: ver toda la ruta desde arriba
  // (solo cuando toca Ruta o calcula una ruta nueva, no al cambiar a 3D)
  const encuadreAlAbrir = useRef(encuadre)
  useEffect(() => {
    const { ruta: r, ultimo: u } = ultimos.current
    if (!encuadre || encuadre === encuadreAlAbrir.current || !r?.linea?.length) return
    const b = new maplibregl.LngLatBounds()
    r.linea.forEach((q) => b.extend([q.lng, q.lat]))
    if (u) b.extend([u.lng, u.lat])
    mapa.current.fitBounds(b, { padding: { top: 150, bottom: 120, left: 24, right: 24 }, bearing: 0, pitch: 45, duration: 900 })
  }, [encuadre])

  // Resultados de búsqueda
  useEffect(() => {
    if (!volar) return
    const map = mapa.current
    if (volar.puntos.length === 1) {
      const p = volar.puntos[0]
      map.flyTo({ center: [p.lng, p.lat], zoom: 17, duration: 800 })
    } else if (volar.puntos.length > 1) {
      const b = new maplibregl.LngLatBounds()
      volar.puntos.forEach((p) => b.extend([p.lng, p.lat]))
      map.fitBounds(b, { padding: 40, maxZoom: 17, duration: 800 })
    }
  }, [volar])

  return <div ref={caja} style={{ position: 'absolute', inset: 0 }} />
}
