import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import maplibregl from 'maplibre-gl'
import { crearCamion, LARGO_CAMION } from './camion3d'

// Su vehículo en 3D, dibujado sobre el mapa con three.js: el Chery Tiggo 2 o el camión recolector.
// Cada modelo tiene el frente hacia +Z y Y hacia arriba.
const DURACION = 900 // igual que el movimiento del mapa
const FORMA = {
  // largo del modelo, largo en pantalla (para que se vea al navegar) y largo real mínimo en metros
  Auto: { largo: 1.99, pixeles: 30, minimo: 4.2 },
  'Camión': { largo: LARGO_CAMION, pixeles: 46, minimo: 8.6 },
}

// alCambiar() avisa cuando un modelo terminó de cargar (o falló), para volver a mirar tiene()
export function crearAuto(map, alCambiar) {
  let renderer, scene, camera
  const modelos = { Auto: null, 'Camión': null }
  let tipo = 'Auto'
  let visible = false
  let desde = null
  let hasta = null
  let t0 = 0
  let giroDesde = 0
  let giroHasta = 0

  const capa = {
    id: 'auto-3d',
    type: 'custom',
    renderingMode: '3d',
    onAdd(m, gl) {
      camera = new THREE.Camera()
      scene = new THREE.Scene()
      scene.add(new THREE.AmbientLight(0xffffff, 1.8))
      const sol = new THREE.DirectionalLight(0xffffff, 2.2)
      sol.position.set(0.6, 1, 0.8)
      scene.add(sol)
      renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true })
      renderer.autoClear = false
      const camion = crearCamion()
      camion.visible = tipo === 'Camión'
      scene.add(camion)
      modelos['Camión'] = camion
      alCambiar()
      new GLTFLoader().load(
        '/modelos/tiggo2.glb',
        (g) => {
          const auto = g.scene
          auto.position.y = 0.436
          auto.visible = tipo === 'Auto'
          scene.add(auto)
          modelos.Auto = auto
          alCambiar()
          map.triggerRepaint()
        },
        undefined,
        () => alCambiar()
      )
    },
    render(gl, matrix) {
      const modelo = modelos[tipo]
      if (!modelo || !visible || !hasta) return
      const forma = FORMA[tipo]
      const k = Math.min(1, (performance.now() - t0) / DURACION)
      const lng = desde.lng + (hasta.lng - desde.lng) * k
      const lat = desde.lat + (hasta.lat - desde.lat) * k
      const giro = giroDesde + (giroHasta - giroDesde) * k

      const c = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], 0)
      const mpp = (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** map.getZoom()
      const metros = Math.max(forma.minimo, forma.pixeles * mpp)
      const s = (c.meterInMercatorCoordinateUnits() * metros) / forma.largo
      // Rumbo 0 = norte; el frente del modelo mira a +Z
      const th = Math.PI - (giro * Math.PI) / 180
      const l = new THREE.Matrix4()
        .makeTranslation(c.x, c.y, c.z)
        .scale(new THREE.Vector3(s, -s, s))
        .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2))
        .multiply(new THREE.Matrix4().makeRotationY(th))
      camera.projectionMatrix = new THREE.Matrix4().fromArray(matrix).multiply(l)
      renderer.resetState()
      renderer.render(scene, camera)
      if (k < 1) map.triggerRepaint()
    },
  }

  return {
    capa,
    // Qué vehículo mostrar: 'Auto' o 'Camión'
    usar(v) {
      tipo = modelos[v] !== undefined ? v : 'Auto'
      for (const [k, m] of Object.entries(modelos)) if (m) m.visible = k === tipo
      map.triggerRepaint()
    },
    tiene(v) {
      return !!modelos[v]
    },
    mover(p, rumbo) {
      const ahora = performance.now()
      const k = hasta ? Math.min(1, (ahora - t0) / DURACION) : 1
      desde = hasta && visible
        ? { lng: desde.lng + (hasta.lng - desde.lng) * k, lat: desde.lat + (hasta.lat - desde.lat) * k }
        : { lng: p.lng, lat: p.lat }
      const giroActual = giroDesde + (giroHasta - giroDesde) * k
      // Girar por el lado corto
      const d = ((rumbo - giroActual + 540) % 360) - 180
      giroDesde = giroActual
      giroHasta = giroActual + d
      hasta = { lng: p.lng, lat: p.lat }
      t0 = ahora
      visible = true
      map.triggerRepaint()
    },
    ocultar() {
      if (!visible) return
      visible = false
      map.triggerRepaint()
    },
  }
}
