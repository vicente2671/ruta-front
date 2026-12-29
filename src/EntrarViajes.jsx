import { useState } from 'react'

// Login con el mismo usuario y clave de "Mis gastos"
export default function EntrarViajes({ entrar, aviso, tarjeta, boton }) {
  const [usuario, setUsuario] = useState('')
  const [contrasena, setContrasena] = useState('')
  const [error, setError] = useState(aviso || '')
  const [cargando, setCargando] = useState(false)
  const campo = { width: '100%', boxSizing: 'border-box', fontSize: 16, padding: '12px 14px', borderRadius: 14, border: '1px solid #d1d5db', background: '#f9fafb', marginBottom: 8 }

  async function enviar(e) {
    e.preventDefault()
    setError('')
    setCargando(true)
    try {
      await entrar(usuario, contrasena)
    } catch (err) {
      setError(err.status === 401 ? 'Usuario o clave incorrectos' : 'No pude conectarme. Revisa tu internet e intenta de nuevo.')
      setCargando(false)
    }
  }

  return (
    <form onSubmit={enviar} style={tarjeta}>
      <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 4 }}>☁️ Guarda tus viajes en tu cuenta</div>
      <div style={{ fontSize: 14, color: '#555', marginBottom: 10 }}>Entra con el mismo usuario y clave de Mis gastos.</div>
      <input value={usuario} onChange={(e) => setUsuario(e.target.value)} placeholder="Usuario" aria-label="Usuario" autoComplete="username" autoCapitalize="none" required style={campo} />
      <input value={contrasena} onChange={(e) => setContrasena(e.target.value)} type="password" placeholder="Clave" aria-label="Clave" autoComplete="current-password" required style={campo} />
      {error && <div role="alert" style={{ color: '#a50e0e', fontSize: 14, marginBottom: 8 }}>{error}</div>}
      <button disabled={cargando} style={{ ...boton, width: '100%', background: '#1a73e8', color: '#fff', opacity: cargando ? 0.6 : 1 }}>{cargando ? 'Entrando... (puede tardar 1 minuto)' : 'Entrar'}</button>
    </form>
  )
}
