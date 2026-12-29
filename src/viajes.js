import { useState, useEffect, useCallback, useMemo } from 'react'

// Viajes: se guardan primero en el celular y después se suben a gastos-api.
// Mientras no estén en la base quedan como "pendientes" y se reintenta solo.
const API = import.meta.env.VITE_API_URL || 'https://gastos-api-nzqe.onrender.com'
const ESPERA = 90000 // la API gratis de Render puede tardar cerca de 1 minuto en despertar
const REINTENTO = 60000
const MAX_PUNTOS = 4500 // la API acepta hasta 200 kb por viaje

const leer = (clave, defecto) => {
  try {
    return JSON.parse(localStorage.getItem(clave)) ?? defecto
  } catch {
    return defecto
  }
}

// "29-12-2026, 2:47:56 p. m." o "29-12-2026, 14:47:56" → milisegundos (null si no se entiende)
export function aFecha(texto) {
  const m = String(texto || '').match(/(\d{1,2})[-/](\d{1,2})[-/](\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])?/i)
  if (!m) return null
  let h = +m[4]
  if (m[7]) h = (h % 12) + (m[7].toLowerCase() === 'p' ? 12 : 0)
  return new Date(+m[3], +m[2] - 1, +m[1], h, +m[5], +(m[6] || 0)).getTime()
}

// Id propio de cada viaje. Sale de sus datos, así los viajes antiguos también tienen uno y siempre
// es el mismo: si se manda dos veces, la API reconoce que ya lo tiene.
const idViaje = (v) => `${v.vehiculo || ''}|${v.inicio}|${v.fin}`

function deLocal(v) {
  return {
    id: v.idServidor ?? null,
    llave: idViaje(v),
    vehiculo: v.vehiculo || 'Camión',
    inicio: aFecha(v.inicio),
    fin: aFecha(v.fin),
    km: Number(v.km) || 0,
    calles: v.calles ? v.calles.split(' → ') : [],
    puntos: v.puntos || [],
    local: v,
  }
}

function deServidor(f) {
  return {
    id: f.id,
    llave: f.id_cliente || `base|${f.id}`,
    vehiculo: f.vehiculo || 'Auto',
    inicio: f.inicio ? Date.parse(f.inicio) : null,
    fin: f.fin ? Date.parse(f.fin) : null,
    km: Number(f.distancia_km) || 0,
    calles: Array.isArray(f.calles) ? f.calles : [],
    puntos: Array.isArray(f.puntos) ? f.puntos : [],
  }
}

function aliviar(puntos) {
  if (puntos.length <= MAX_PUNTOS) return puntos
  const cada = Math.ceil(puntos.length / (MAX_PUNTOS - 1))
  const out = puntos.filter((_, i) => i % cada === 0)
  if (out[out.length - 1] !== puntos[puntos.length - 1]) out.push(puntos[puntos.length - 1])
  return out
}

async function pedir(ruta, { token, cuerpo } = {}) {
  const r = await fetch(API + ruta, {
    method: cuerpo ? 'POST' : 'GET',
    headers: {
      ...(cuerpo ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    signal: AbortSignal.timeout(ESPERA),
  })
  const datos = await r.json().catch(() => null)
  if (!r.ok || !datos) throw Object.assign(new Error(datos?.error || `Error ${r.status}`), { status: r.ok ? 502 : r.status })
  return datos
}

function guardarEnCelular(lista) {
  // Si no cabe: primero se sueltan los trazos que ya están en la base, y al final los más antiguos
  const intentos = [
    lista,
    lista.map((v) => (v.idServidor ? { ...v, puntos: undefined } : v)),
    lista.map((v, j) => (j < 10 && !v.idServidor ? v : { ...v, puntos: undefined })),
  ]
  for (const [i, l] of intentos.entries()) {
    try {
      localStorage.setItem('viajes', JSON.stringify(l))
      return l
    } catch (e) {
      if (i === intentos.length - 1) throw e
    }
  }
}

// Solo una subida a la vez, también si la app está abierta en dos pestañas
let subiendo = false
async function deAUna(fn) {
  if (subiendo) return
  subiendo = true
  try {
    if (navigator.locks) await navigator.locks.request('subir-viajes', { ifAvailable: true }, (l) => (l ? fn() : undefined))
    else await fn()
  } finally {
    subiendo = false
  }
}

export function useViajes(enViaje) {
  const [locales, setLocales] = useState(() => leer('viajes', []))
  const [remotos, setRemotos] = useState(null) // null = todavía no se pudo leer la base
  const [ocultos, setOcultos] = useState(() => leer('viajesOcultos', []))
  const [sesion, setSesion] = useState(() => leer('sesion', null))
  const [estado, setEstado] = useState('') // '', 'subiendo', 'sin-conexion' o un mensaje de error
  const token = sesion?.token

  // Siempre se parte de lo que está guardado, para no pisar cambios hechos mientras se subía
  const cambiarLocales = useCallback((fn) => setLocales(guardarEnCelular(fn(leer('viajes', [])))), [])
  const ocultar = useCallback((claves) => {
    const nuevos = [...new Set([...leer('viajesOcultos', []), ...claves])]
    localStorage.setItem('viajesOcultos', JSON.stringify(nuevos))
    setOcultos(nuevos)
  }, [])

  const sincronizar = useCallback(() => {
    if (!token) return Promise.resolve()
    return deAUna(async () => {
      setEstado('subiendo')
      try {
        const enBase = (await pedir('/viajes', { token })).map(deServidor)
        setRemotos([...enBase])
        const ids = new Map(enBase.map((v) => [v.llave, v.id]))
        let rechazo = ''
        for (const l of leer('viajes', []).reverse()) {
          if (l.idServidor) continue
          const v = deLocal(l)
          if (v.inicio == null || v.fin == null) continue // sin fecha no se puede guardar en la base
          const k = v.llave
          if (!ids.has(k)) {
            try {
              const fila = await pedir('/viajes', {
                token,
                cuerpo: {
                  id_cliente: k,
                  vehiculo: v.vehiculo,
                  inicio: new Date(v.inicio).toISOString(),
                  fin: new Date(v.fin).toISOString(),
                  distancia_km: v.km,
                  calles: v.calles,
                  puntos: aliviar(v.puntos),
                },
              })
              ids.set(k, fila.id)
              enBase.push(deServidor(fila))
            } catch (e) {
              if (e.status !== 400 && e.status !== 413) throw e
              rechazo = e.message // este viaje no lo acepta la API: sigue pendiente, se intentan los demás
              continue
            }
          }
          const id = ids.get(k)
          const esEste = (x) => idViaje(x) === k
          // Si lo borró mientras se subía, que no vuelva a aparecer
          if (!leer('viajes', []).some(esEste)) ocultar([k])
          cambiarLocales((lista) => lista.map((x) => (esEste(x) ? { ...x, idServidor: id } : x)))
          setRemotos([...enBase])
        }
        setEstado(rechazo && `Un viaje no se pudo subir: ${rechazo}`)
      } catch (e) {
        if (e.status === 401 || e.status === 403) {
          localStorage.removeItem('sesion')
          setSesion(null)
          setRemotos(null)
          setEstado(e.status === 403
            ? 'Esta app es solo para Vicente'
            : 'Tu sesión venció. Entra de nuevo; tus viajes siguen guardados en el celular.')
        } else setEstado('sin-conexion')
      }
    })
  }, [token, cambiarLocales, ocultar])

  const lista = useMemo(() => {
    const todos = new Map((remotos || []).map((r) => [r.llave, r]))
    for (const l of locales.map(deLocal)) {
      const r = todos.get(l.llave)
      // El trazo del celular es el completo; el de la base puede venir aliviado
      todos.set(l.llave, r ? { ...r, puntos: l.puntos.length ? l.puntos : r.puntos, local: l.local } : l)
    }
    return [...todos.values()]
      .filter((v) => !ocultos.includes(v.llave))
      .map((v) => ({ ...v, pendiente: !v.id }))
      .sort((a, b) => (b.inicio ?? 0) - (a.inicio ?? 0))
  }, [locales, remotos, ocultos])

  const pendientes = lista.filter((v) => v.pendiente).length

  // Al abrir o entrar, al volver a la app y al recuperar internet
  useEffect(() => {
    const t = setTimeout(sincronizar, 0)
    const volver = () => document.visibilityState === 'visible' && sincronizar()
    window.addEventListener('online', sincronizar)
    document.addEventListener('visibilitychange', volver)
    return () => {
      clearTimeout(t)
      window.removeEventListener('online', sincronizar)
      document.removeEventListener('visibilitychange', volver)
    }
  }, [sincronizar])

  // Mientras quede algo pendiente (o no se haya podido leer la base), reintentar cada minuto
  const falta = !!token && !enViaje && (pendientes > 0 || !remotos)
  useEffect(() => {
    if (!falta) return
    const t = setInterval(() => document.visibilityState === 'visible' && sincronizar(), REINTENTO)
    return () => clearInterval(t)
  }, [falta, sincronizar])

  function agregar(viaje) {
    cambiarLocales((l) => [viaje, ...l])
    sincronizar()
  }

  // Quita de la lista del celular. Lo que ya está en la base NO se borra de la base.
  function quitar(viajes) {
    ocultar(viajes.filter((v) => v.id).map((v) => v.llave))
    const fuera = new Set(viajes.map((v) => v.llave))
    cambiarLocales((l) => l.filter((x) => !fuera.has(idViaje(x))))
  }

  async function entrar(usuario, contrasena) {
    const s = await pedir('/login', { cuerpo: { usuario, clave: contrasena } })
    localStorage.setItem('sesion', JSON.stringify(s))
    setEstado('')
    setSesion(s)
  }

  function salir() {
    localStorage.removeItem('sesion')
    setSesion(null)
    setRemotos(null)
    setEstado('')
  }

  return { lista, pendientes, estado, sesion, agregar, quitar, sincronizar, entrar, salir }
}
