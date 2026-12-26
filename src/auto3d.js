import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import maplibregl from 'maplibre-gl'

// Su Chery Tiggo 2 en 3D, dibujado sobre el mapa con three.js
// El modelo mide ~2 unidades de largo, con el frente hacia +Z y Y hacia arriba
const LARGO = 1.99
const PISO = 0.436
const PIXELES = 46 // largo del auto en pantalla, para que se vea al navegar
const DURACION = 900 // igual que el movimiento del mapa

export function crearAuto(map, alCargar) {
  let renderer, scene, camera, modelo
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
      new GLTFLoader().load(
        '/modelos/tiggo2.glb',
        (g) => {
          modelo = g.scene
          modelo.position.y = PISO
          scene.add(modelo)
          alCargar(true)
          map.triggerRepaint()
        },
        undefined,
        () => alCargar(false)
      )
    },
    render(gl, matrix) {
      if (!modelo || !visible || !hasta) return
      const k = Math.min(1, (performance.now() - t0) / DURACION)
      const lng = desde.lng + (hasta.lng - desde.lng) * k
      const lat = desde.lat + (hasta.lat - desde.lat) * k
      const giro = giroDesde + (giroHasta - giroDesde) * k

      const c = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], 0)
      const mpp = (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** map.getZoom()
      const metros = Math.max(4.2, PIXELES * mpp)
      const s = (c.meterInMercatorCoordinateUnits() * metros) / LARGO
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
