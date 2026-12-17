import * as THREE from 'three'

export const MAP_SIZE = 200
export const HALF = MAP_SIZE / 2

// Relieve del mapa: lomas suaves + colinas grandes + borde elevado para cerrarlo.
export function baseTerrainHeight(x, z) {
  let h =
    Math.sin(x * 0.045) * 1.7 +
    Math.cos(z * 0.052) * 1.35 +
    Math.sin((x + z) * 0.027 + 0.8) * 2.1 +
    Math.sin(x * 0.11 + 1.3) * 0.35 +
    Math.cos(z * 0.09 + 0.7) * 0.45
  h += 6.5 * Math.exp(-(((x - 46) ** 2 + (z + 42) ** 2) / 1500))
  h += 4.8 * Math.exp(-(((x + 58) ** 2 + (z - 52) ** 2) / 1100))
  h += 3.2 * Math.exp(-(((x + 26) ** 2 + (z + 68) ** 2) / 700))
  const d = Math.max(Math.abs(x), Math.abs(z))
  if (d > 74) h += ((d - 74) / 26) ** 2 * 11
  return h
}

// Hondonadas excavadas para los lagos (se fijan al empezar cada partida).
let basins = []
export function setBasins(list) {
  basins = list
}

export function terrainHeight(x, z) {
  let h = baseTerrainHeight(x, z)
  for (const b of basins) {
    const d = Math.hypot(x - b.x, z - b.z)
    if (d >= b.r) continue
    const t = 1 - d / b.r
    h -= b.depth * t * t * (3 - 2 * t)
  }
  return h
}

function grassTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 512
  const ctx = c.getContext('2d')
  const grad = ctx.createLinearGradient(0, 0, 512, 512)
  grad.addColorStop(0, '#6f9d4d')
  grad.addColorStop(0.5, '#679548')
  grad.addColorStop(1, '#5e8c42')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 512, 512)

  // Briznas y motas: da textura de césped sin ninguna cuadrícula.
  for (let i = 0; i < 16000; i++) {
    const x = Math.random() * 512
    const y = Math.random() * 512
    const dark = Math.random() < 0.55
    ctx.fillStyle = dark
      ? `rgba(52, 84, 36, ${0.15 + Math.random() * 0.25})`
      : `rgba(164, 190, 112, ${0.12 + Math.random() * 0.22})`
    ctx.fillRect(x, y, 1 + Math.random() * 2, 1 + Math.random() * 4)
  }
  for (let i = 0; i < 70; i++) {
    const x = Math.random() * 512
    const y = Math.random() * 512
    const r = 18 + Math.random() * 55
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, 'rgba(64, 96, 44, 0.16)')
    g.addColorStop(1, 'rgba(64, 96, 44, 0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(34, 34)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

export function createTerrain() {
  const geo = new THREE.PlaneGeometry(MAP_SIZE, MAP_SIZE, 156, 156)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.attributes.position
  const colors = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const h = terrainHeight(x, z)
    pos.setY(i, h)
    // Variación sutil de tono, más clara en las lomas altas.
    const n = Math.sin(x * 0.37) * Math.sin(z * 0.43) + Math.sin((x + z) * 0.16)
    const v = 0.9 + n * 0.045 + Math.max(0, Math.min(1, (h - 2) / 14)) * 0.1
    colors[i * 3] = v
    colors[i * 3 + 1] = v * 1.02
    colors[i * 3 + 2] = v * 0.88
  }
  pos.needsUpdate = true
  geo.computeVertexNormals()
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))

  const material = new THREE.MeshStandardMaterial({
    map: grassTexture(),
    vertexColors: true,
    roughness: 1,
    metalness: 0,
  })
  const mesh = new THREE.Mesh(geo, material)
  mesh.receiveShadow = true
  return mesh
}

export function createSky(opts = {}) {
  const group = new THREE.Group()
  const top = new THREE.Color(opts.top ?? 0x3f7fca)
  const bottom = new THREE.Color(opts.bottom ?? 0xd8e9f3)
  const showSun = opts.sun !== false

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: top },
      bottomColor: { value: bottom },
    },
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 bottomColor;
      varying vec3 vPos;
      void main() {
        float h = normalize(vPos).y;
        gl_FragColor = vec4(mix(bottomColor, topColor, smoothstep(-0.02, 0.55, h)), 1.0);
      }
    `,
  })
  const dome = new THREE.Mesh(new THREE.SphereGeometry(300, 24, 16), skyMat)
  group.add(dome)

  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  g.addColorStop(0, 'rgba(255, 255, 240, 1)')
  g.addColorStop(0.25, 'rgba(255, 246, 205, 0.9)')
  g.addColorStop(1, 'rgba(255, 226, 160, 0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  const sun = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    fog: false,
    blending: THREE.AdditiveBlending,
  }))
  sun.scale.set(55, 55, 1)
  sun.position.set(150, 170, 80)
  sun.visible = showSun
  group.add(sun)

  return group
}

// Distancia al primer punto del rayo que queda bajo el terreno (Infinity si no toca).
export function rayTerrainDistance(origin, dir, maxDist) {
  const step = 0.9
  let prev = 0
  for (let t = step; t <= maxDist; t += step) {
    const x = origin.x + dir.x * t
    const y = origin.y + dir.y * t
    const z = origin.z + dir.z * t
    if (y <= terrainHeight(x, z)) {
      let lo = prev
      let hi = t
      for (let i = 0; i < 6; i++) {
        const mid = (lo + hi) / 2
        const mx = origin.x + dir.x * mid
        const my = origin.y + dir.y * mid
        const mz = origin.z + dir.z * mid
        if (my <= terrainHeight(mx, mz)) hi = mid
        else lo = mid
      }
      return hi
    }
    prev = t
  }
  return Infinity
}

export function terrainBlocked(from, to) {
  const dir = new THREE.Vector3().subVectors(to, from)
  const dist = dir.length()
  if (dist < 0.3) return false
  dir.divideScalar(dist)
  return rayTerrainDistance(from, dir, dist) < dist - 0.25
}
