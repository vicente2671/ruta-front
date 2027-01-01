import * as THREE from 'three'

// Su camión recolector de carga lateral, armado con cajas (sin archivo que descargar):
// cabina blanca, caja blanca con franja rosada, compactadora azul y brazo rojo con pinzas grises.
// Medidas en metros, con el frente hacia +Z, Y hacia arriba y las ruedas en Y = 0.
export const LARGO_CAMION = 8.6

function caja(grupo, color, [an, al, la], [x, y, z]) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(an, al, la), new THREE.MeshStandardMaterial({ color, roughness: 0.6 }))
  m.position.set(x, y, z)
  grupo.add(m)
  return m
}

export function crearCamion() {
  const g = new THREE.Group()
  const blanco = 0xf4f4f4
  // Chasis
  caja(g, 0x333333, [2.1, 0.35, 8.2], [0, 0.8, 0])
  // Cabina
  caja(g, blanco, [2.45, 2.3, 2.0], [0, 2.1, 3.25])
  caja(g, 0x1e3a5f, [2.15, 0.95, 0.06], [0, 2.55, 4.26]) // parabrisas
  caja(g, 0x1e3a5f, [2.47, 0.7, 1.0], [0, 2.6, 3.5]) // ventanas laterales
  caja(g, 0x555555, [2.3, 0.35, 0.1], [0, 1.15, 4.28]) // parachoques
  caja(g, 0xffe08a, [0.35, 0.2, 0.06], [0.85, 1.45, 4.27]) // focos
  caja(g, 0xffe08a, [0.35, 0.2, 0.06], [-0.85, 1.45, 4.27])
  // Caja recolectora con franja rosada
  caja(g, blanco, [2.5, 2.7, 4.5], [0, 2.35, -0.25])
  caja(g, 0xe75a9a, [2.52, 0.5, 4.52], [0, 1.7, -0.25])
  // Compactadora trasera azul
  caja(g, 0x1f5fbf, [2.45, 2.6, 1.3], [0, 2.3, -3.15])
  // Brazo lateral rojo (entre la cabina y la caja) con pinzas grises
  caja(g, 0xd32f2f, [0.3, 2.2, 0.45], [-1.45, 2.1, 1.75])
  caja(g, 0xd32f2f, [0.9, 0.3, 0.4], [-1.85, 1.15, 1.75])
  caja(g, 0x9e9e9e, [0.15, 0.6, 0.15], [-2.25, 1.1, 2.05])
  caja(g, 0x9e9e9e, [0.15, 0.6, 0.15], [-2.25, 1.1, 1.45])
  // Ruedas (3 ejes)
  const rueda = new THREE.CylinderGeometry(0.52, 0.52, 0.38, 20)
  const goma = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 })
  for (const z of [3.0, -1.5, -2.65]) {
    for (const x of [1.05, -1.05]) {
      const r = new THREE.Mesh(rueda, goma)
      r.rotation.z = Math.PI / 2
      r.position.set(x, 0.52, z)
      g.add(r)
    }
  }
  return g
}
