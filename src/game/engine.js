import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { BOT_COUNT, BOT_NAMES, PLAYER, RARITIES, WEAPONS } from './config'
import { WEATHERS, DEFAULT_WEATHER } from './weather'
import {
  HALF,
  baseTerrainHeight,
  createSky,
  createTerrain,
  rayTerrainDistance,
  setBasins,
  terrainBlocked,
  terrainHeight,
} from './terrain'

const EYE = 1.6
const BOT_SPEED = 1.75

function pickRarity() {
  const r = Math.random()
  if (r < 0.05) return 'epic'
  if (r < 0.25) return 'rare'
  return 'common'
}

const FILES = {
  oak: 'tree_oak.glb',
  pine: 'tree_pine.glb',
  house: 'house.glb',
  house2: 'house2.glb',
  stonewall: 'stonewall.glb',
  fence: 'fence.glb',
  rock1: 'rock1.glb',
  rock2: 'rock2.glb',
  character: 'character.glb',
  rifle: 'rifle.glb',
  pistol: 'pistol.glb',
  knife: 'knife.glb',
}

const VIEW_WEAPON = {
  rifle: { p: [0.27, -0.33, -0.52], r: [0, -0.07, 0], s: 0.72 },
  pistol: { p: [0.25, -0.3, -0.55], r: [0, -0.05, 0], s: 0.7 },
  knife: { p: [0.27, -0.32, -0.72], r: [0.06, 0.55, -0.06], s: 0.9 },
}

function rng(seed) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

async function loadAssets() {
  const loader = new GLTFLoader()
  const entries = await Promise.all(
    Object.entries(FILES).map(async ([key, file]) => {
      const url = `${import.meta.env.BASE_URL}models/${file}`
      return [key, await loader.loadAsync(url)]
    }),
  )
  return Object.fromEntries(entries)
}

export async function startGame(host, opts) {
  const assets = await loadAssets()
  const { colors, onHud, onEnd, onFeed, onPause, onDamage, onLightning } = opts
  const weather = WEATHERS[opts.weather] ?? WEATHERS[DEFAULT_WEATHER]

  const texLoader = new THREE.TextureLoader()
  const loadTex = (file, srgb) =>
    new Promise((resolve) => {
      texLoader.load(
        `${import.meta.env.BASE_URL}textures/${file}`,
        (t) => {
          t.wrapS = t.wrapT = THREE.RepeatWrapping
          t.repeat.set(weather.groundRepeat, weather.groundRepeat)
          t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
          t.anisotropy = 8
          resolve(t)
        },
        undefined,
        () => resolve(null),
      )
    })
  const groundKey = weather.ground === 'snow' ? 'snow' : 'grass'
  const [groundMap, groundNormal, wallMap, wallNormal] = await Promise.all([
    loadTex(`${groundKey}_albedo.png`, true),
    loadTex(`${groundKey}_normal.png`, false),
    loadTex('stone_wall_albedo.png', true),
    loadTex('stone_wall_normal.png', false),
  ])
  if (wallMap) wallMap.repeat.set(2, 1)
  if (wallNormal) wallNormal.repeat.set(2, 1)

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(weather.fog)
  scene.fog = new THREE.Fog(weather.fog, weather.fogNear, weather.fogFar)

  const camera = new THREE.PerspectiveCamera(75, 1, 0.05, 600)
  camera.rotation.order = 'YXZ'
  scene.add(camera)

  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.domElement.style.display = 'block'
  host.appendChild(renderer.domElement)

  const hemi = new THREE.HemisphereLight(weather.hemiSky, weather.hemiGround, weather.hemiIntensity)
  scene.add(hemi)
  const sun = new THREE.DirectionalLight(weather.sunColor, weather.sunIntensity)
  sun.position.set(70, 95, 35)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.camera.left = -110
  sun.shadow.camera.right = 110
  sun.shadow.camera.top = 110
  sun.shadow.camera.bottom = -110
  sun.shadow.camera.near = 1
  sun.shadow.camera.far = 250
  sun.shadow.bias = -0.0006
  sun.shadow.normalBias = 0.02
  scene.add(sun)
  scene.add(sun.target)

  // Nieve: aclarar copas y tejados.
  if (weather.ground === 'snow') {
    const tint = (m, color) => {
      const c = m.clone()
      c.color.set(color)
      return c
    }
    const tintAsset = (key, token, color) => {
      assets[key].scene.traverse((o) => {
        if (!o.isMesh) return
        if (Array.isArray(o.material)) {
          o.material = o.material.map((m) => (m.name.includes(token) ? tint(m, color) : m))
        } else if (o.material.name.includes(token)) {
          o.material = tint(o.material, color)
        }
      })
    }
    for (const key of ['oak', 'pine']) tintAsset(key, 'Leaf', 0xd8e6ea)
    for (const key of ['house', 'house2']) tintAsset(key, 'Roof', 0xdfe7ec)
  }

  // Lagos: se buscan las zonas más bajas y llanas del mapa y se excava una
  // hondonada de verdad, así el agua siempre queda en la parte baja.
  const lakes = []
  {
    const lakeRand = rng(7654321)
    const candidates = []
    for (let gx = -76; gx <= 76; gx += 4) {
      for (let gz = -76; gz <= 76; gz += 4) {
        if (Math.hypot(gx, gz) < 24) continue
        if (Math.hypot(gx, gz - 14) < 16) continue
        let sum = 0
        let min = Infinity
        let max = -Infinity
        for (let a = 0; a < 8; a++) {
          const ang = (a / 8) * Math.PI * 2
          const h = baseTerrainHeight(gx + Math.cos(ang) * 8, gz + Math.sin(ang) * 8)
          sum += h
          if (h < min) min = h
          if (h > max) max = h
        }
        candidates.push({ x: gx, z: gz, avg: sum / 8, range: max - min })
      }
    }
    candidates.sort((a, b) => a.avg + a.range * 0.35 - (b.avg + b.range * 0.35))
    const picks = []
    for (const c of candidates) {
      if (picks.length >= 4) break
      if (c.range > 4.5) continue
      if (picks.some((p) => Math.hypot(p.x - c.x, p.z - c.z) < 38)) continue
      picks.push(c)
    }
    for (const p of picks) {
      lakes.push({
        x: p.x,
        z: p.z,
        basinR: 7.2 + lakeRand() * 1.4,
        depth: 2.3 + lakeRand() * 0.5,
      })
    }
    setBasins(lakes.map((l) => ({ x: l.x, z: l.z, r: l.basinR, depth: l.depth })))
  }
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x2b6d8d,
    transparent: true,
    opacity: 0.72,
    roughness: 0.15,
    metalness: 0.15,
    depthWrite: false,
  })
  const iceMat = new THREE.MeshStandardMaterial({
    color: 0xcfe7ef,
    transparent: true,
    opacity: 0.95,
    roughness: 0.25,
    metalness: 0.05,
  })
  for (const l of lakes) {
    l.h = terrainHeight(l.x, l.z)
    l.waterY = l.h + Math.min(1.15, l.depth * 0.5)
    let shore = l.basinR
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2
      let rr = 0.8
      while (rr < l.basinR && terrainHeight(l.x + Math.cos(ang) * rr, l.z + Math.sin(ang) * rr) < l.waterY) rr += 0.25
      shore = Math.min(shore, rr)
    }
    l.r = Math.max(2.6, shore - 0.15)
    l.frozen = weather.ground === 'snow'
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(l.r, 36), l.frozen ? iceMat : waterMat)
    mesh.rotation.x = -Math.PI / 2
    mesh.position.set(l.x, l.waterY, l.z)
    mesh.receiveShadow = true
    scene.add(mesh)
  }

  const terrain = createTerrain()
  if (groundMap) terrain.material.map = groundMap
  if (groundNormal) {
    terrain.material.normalMap = groundNormal
    terrain.material.normalScale.set(0.3, 0.3)
  }
  terrain.material.vertexColors = weather.ground !== 'snow'
  terrain.material.needsUpdate = true
  terrain.receiveShadow = true
  scene.add(terrain)
  scene.add(createSky({ top: weather.skyTop, bottom: weather.skyBottom, sun: weather.sun }))

  // ---------- modelos de armas para el suelo ----------
  function lootWeaponGeometry(key) {
    const parts = []
    assets[key].scene.updateMatrixWorld(true)
    assets[key].scene.traverse((o) => {
      if (!o.isMesh) return
      const name = o.material?.name || ''
      if (name.startsWith('Skin') || name.startsWith('Shirt')) return
      const g = o.geometry.clone()
      g.applyMatrix4(o.matrixWorld)
      for (const attr of Object.keys(g.attributes)) {
        if (attr !== 'position' && attr !== 'normal') g.deleteAttribute(attr)
      }
      const ng = g.index ? g.toNonIndexed() : g
      parts.push(ng)
    })
    const merged = mergeGeometries(parts, false)
    merged.computeBoundingBox()
    const center = new THREE.Vector3()
    merged.boundingBox.getCenter(center)
    merged.translate(-center.x, -center.y, -center.z)
    merged.computeBoundingSphere()
    return merged
  }

  const lootGeo = {
    rifle: lootWeaponGeometry('rifle'),
    pistol: lootWeaponGeometry('pistol'),
  }
  const lootMat = {}
  for (const key of ['common', 'rare', 'epic']) {
    lootMat[key] = new THREE.MeshStandardMaterial({
      color: 0x747b86,
      metalness: 0.5,
      roughness: 0.38,
      emissive: new THREE.Color(RARITIES[key].color),
      emissiveIntensity: 0.12,
    })
  }

  function glowTexture() {
    const c = document.createElement('canvas')
    c.width = c.height = 128
    const ctx = c.getContext('2d')
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
    g.addColorStop(0, 'rgba(255,255,255,0.95)')
    g.addColorStop(0.35, 'rgba(255,255,255,0.45)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 128, 128)
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    return tex
  }
  const glowTex = glowTexture()
  const glowMats = {}
  for (const key of ['common', 'rare', 'epic', 'heal']) {
    glowMats[key] = new THREE.SpriteMaterial({
      map: glowTex,
      color: key === 'heal' ? '#4ade80' : RARITIES[key].color,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  }

  // ---------- estado del mundo ----------
  const colliders = []
  const blockers = []
  const loot = []
  const bots = []
  const corpses = []
  const hitboxes = []
  const tracers = []
  const rand = rng(20261208)
  const hiddenMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
    colorWrite: false,
  })
  const stoneMat = new THREE.MeshStandardMaterial({
    color: wallMap ? 0xffffff : 0x8b8579,
    roughness: 0.95,
    map: wallMap ?? null,
  })
  if (wallNormal) {
    stoneMat.normalMap = wallNormal
    stoneMat.normalScale.set(0.5, 0.5)
  }

  function addCollider(x, z, w, d) {
    colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 })
  }

  function collidesAt(x, z, r) {
    for (const c of colliders) {
      if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) return true
    }
    return false
  }

  function isFree(x, z, r) {
    if (Math.abs(x) > HALF - 3 || Math.abs(z) > HALF - 3) return false
    for (const l of lakes) if (Math.hypot(x - l.x, z - l.z) < l.r + r + 1.2) return false
    return !collidesAt(x, z, r)
  }

  function cloneStatic(key, castShadow = true) {
    const g = assets[key].scene.clone(true)
    g.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = castShadow
        o.receiveShadow = true
      }
    })
    return g
  }

  function addBlockers(obj) {
    obj.traverse((o) => {
      if (o.isMesh) blockers.push(o)
    })
  }

  // ---------- casas ----------
  const houseDefs = [
    { key: 'house', w: 6.4, d: 4.6 },
    { key: 'house2', w: 7.2, d: 5.2 },
  ]
  const rotations = [0, Math.PI / 2, Math.PI, -Math.PI / 2]
  let placedHouses = 0
  let guard = 0
  while (placedHouses < 10 && guard++ < 900) {
    const def = houseDefs[placedHouses % houseDefs.length]
    const rot = rotations[Math.floor(rand() * rotations.length)]
    const swapped = Math.abs(Math.abs(rot) - Math.PI / 2) < 0.1
    const cw = swapped ? def.d : def.w
    const cd = swapped ? def.w : def.d
    const x = (rand() - 0.5) * 150
    const z = (rand() - 0.5) * 150
    if (Math.hypot(x, z) < 18) continue
    if (!isFree(x, z, Math.max(cw, cd) / 2 + 2.2)) continue
    const corners = [
      terrainHeight(x - cw / 2, z - cd / 2),
      terrainHeight(x + cw / 2, z - cd / 2),
      terrainHeight(x - cw / 2, z + cd / 2),
      terrainHeight(x + cw / 2, z + cd / 2),
    ]
    const minH = Math.min(...corners)
    const maxH = Math.max(...corners)
    if (maxH - minH > 1.5) continue
    const y = (minH + maxH) / 2

    const house = cloneStatic(def.key)
    house.position.set(x, y + 0.05, z)
    house.rotation.y = rot
    scene.add(house)
    addBlockers(house)

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(cw + 0.1, 2.6, cd + 0.1), stoneMat)
    plinth.position.set(x, y - 1.25, z)
    plinth.castShadow = true
    plinth.receiveShadow = true
    scene.add(plinth)
    addBlockers(plinth)

    addCollider(x, z, cw, cd)
    placedHouses++
  }

  // ---------- obstáculos pequeños ----------
  function placeStoneWall() {
    for (let t = 0; t < 60; t++) {
      const x = (rand() - 0.5) * 170
      const z = (rand() - 0.5) * 170
      if (Math.hypot(x, z) < 12) continue
      if (!isFree(x, z, 2.4)) continue
      const rot = rand() < 0.5 ? 0 : Math.PI / 2
      const hw = rot ? 0.5 : 1.45
      const hd = rot ? 1.45 : 0.5
      const h0 = terrainHeight(x - hw, z - hd)
      const h1 = terrainHeight(x + hw, z + hd)
      if (Math.abs(h1 - h0) > 0.3) continue
      const s = 0.95 + rand() * 0.25
      const g = cloneStatic('stonewall')
      g.scale.setScalar(s)
      g.rotation.y = rot
      g.position.set(x, (h0 + h1) / 2 - 0.08, z)
      scene.add(g)
      addBlockers(g)
      addCollider(x, z, rot ? 0.95 * s : 2.85 * s, rot ? 2.85 * s : 0.95 * s)
      return
    }
  }

  function placeFence() {
    for (let t = 0; t < 60; t++) {
      const x = (rand() - 0.5) * 170
      const z = (rand() - 0.5) * 170
      if (Math.hypot(x, z) < 11) continue
      if (!isFree(x, z, 1.8)) continue
      const rot = rand() < 0.5 ? 0 : Math.PI / 2
      const g = cloneStatic('fence')
      g.rotation.y = rot
      g.position.set(x, terrainHeight(x, z) - 0.02, z)
      scene.add(g)
      addBlockers(g)
      addCollider(x, z, rot ? 0.55 : 2.8, rot ? 2.8 : 0.55)
      return
    }
  }

  function placeRock() {
    for (let t = 0; t < 60; t++) {
      const x = (rand() - 0.5) * 180
      const z = (rand() - 0.5) * 180
      if (Math.hypot(x, z) < 9) continue
      if (!isFree(x, z, 1.8)) continue
      const s = 0.7 + rand() * 1.1
      const key = rand() < 0.5 ? 'rock1' : 'rock2'
      const g = cloneStatic(key)
      g.scale.setScalar(s)
      g.rotation.y = rand() * Math.PI * 2
      g.position.set(x, terrainHeight(x, z) - 0.2 * s, z)
      scene.add(g)
      addBlockers(g)
      addCollider(x, z, 1.8 * s, 1.4 * s)
      return
    }
  }

  for (let i = 0; i < 24; i++) placeStoneWall()
  for (let i = 0; i < 18; i++) placeFence()
  for (let i = 0; i < 28; i++) placeRock()

  const treeData = { oak: [], pine: [] }

  function placeTree(edge) {
    for (let t = 0; t < 60; t++) {
      let x, z
      if (edge) {
        const a = rand() * Math.PI * 2
        const r = 88 + rand() * 9
        x = Math.cos(a) * r
        z = Math.sin(a) * r
      } else {
        x = (rand() - 0.5) * 172
        z = (rand() - 0.5) * 172
        if (Math.hypot(x, z) < 12) continue
      }
      if (!isFree(x, z, 1.5)) continue
      const key = rand() < 0.6 ? 'oak' : 'pine'
      const s = 0.8 + rand() * 0.55
      const y = terrainHeight(x, z)
      treeData[key].push({ x, y: y - 0.05, z, s, r: rand() * Math.PI * 2 })
      addCollider(x, z, 0.95 * s, 0.95 * s)
      // Solo el tronco detiene las balas (invisible, no se dibuja).
      const trunk = new THREE.Mesh(new THREE.BoxGeometry(0.5 * s, 2.7 * s, 0.5 * s), hiddenMat)
      trunk.position.set(x, y + 1.35 * s, z)
      trunk.visible = false
      scene.add(trunk)
      blockers.push(trunk)
      return
    }
  }

  for (let i = 0; i < 78; i++) placeTree(false)
  for (let i = 0; i < 46; i++) placeTree(true)

  // InstancedMesh por cada primitiva/material del árbol: todo el bosque en 6 draw calls.
  for (const key of Object.keys(treeData)) {
    const list = treeData[key]
    if (!list.length) continue
    const meshes = []
    assets[key].scene.traverse((o) => {
      if (o.isMesh) meshes.push(o)
    })
    for (const mesh of meshes) {
      const inst = new THREE.InstancedMesh(mesh.geometry, mesh.material, list.length)
      const dummy = new THREE.Object3D()
      list.forEach((t, i) => {
        dummy.position.set(t.x, t.y, t.z)
        dummy.rotation.set(0, t.r, 0)
        dummy.scale.setScalar(t.s)
        dummy.updateMatrix()
        inst.setMatrixAt(i, dummy.matrix)
      })
      inst.instanceMatrix.needsUpdate = true
      inst.castShadow = true
      inst.receiveShadow = true
      inst.frustumCulled = false
      scene.add(inst)
    }
  }

  // ---------- botín ----------
  function spawnLoot(kind, rarity, x, z, ammo = null) {
    const baseY = terrainHeight(x, z)
    const hover = kind === 'heal' ? 0.6 : 0.8
    const magazine = kind === 'heal' ? 0 : (ammo ?? WEAPONS[kind].mag)
    const g = new THREE.Group()
    const color = kind === 'heal' ? '#4ade80' : RARITIES[rarity].color
    if (kind === 'heal') {
      const mat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.55,
        roughness: 0.35,
      })
      const a = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), mat)
      const b = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.15, 0.15),
        new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.6 }),
      )
      g.add(a, b)
    } else {
      const weapon = new THREE.Mesh(lootGeo[kind], lootMat[rarity])
      weapon.scale.setScalar(kind === 'rifle' ? 0.9 : 0.95)
      g.add(weapon)
    }

    const glow = new THREE.Sprite(glowMats[kind === 'heal' ? 'heal' : rarity])
    glow.scale.set(1.7, 1.7, 1)
    g.add(glow)

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.3, 0.55, 20),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }),
    )
    ring.rotation.x = -Math.PI / 2
    ring.position.y = -hover + 0.06
    g.add(ring)

    g.position.set(x, baseY + hover, z)
    scene.add(g)
    loot.push({ kind, rarity, x, z, baseY, hover, group: g, ammo: magazine, phase: Math.random() * Math.PI * 2 })
  }

  function freeSpot() {
    for (let i = 0; i < 200; i++) {
      const x = (rand() - 0.5) * (200 - 24)
      const z = (rand() - 0.5) * (200 - 24)
      if (Math.hypot(x, z) < 8) continue
      if (isFree(x, z, 0.7)) return [x, z]
    }
    return [(rand() - 0.5) * 120, (rand() - 0.5) * 120]
  }

  for (let i = 0; i < 64; i++) {
    const [x, z] = freeSpot()
    const kind = rand() < 0.55 ? 'rifle' : 'pistol'
    spawnLoot(kind, pickRarity(), x, z)
  }
  for (let i = 0; i < 28; i++) {
    const [x, z] = freeSpot()
    spawnLoot('heal', null, x, z)
  }

  // ---------- torre central, lagos, barro y nieve ----------
  const spawn = { x: 0, z: 14 }
  const tower = {
    x: 0,
    z: 0,
    base: terrainHeight(0, 0),
    height: 18,
    radius: 2.5,
    stairInner: 2.95,
    stairOuter: 4.5,
    topR: 3.4,
    steps: 72,
  }
  tower.topY = tower.base + tower.height
  const stairSteps = []
  for (let i = 0; i < tower.steps; i++) {
    stairSteps.push({
      a0: (i / tower.steps) * Math.PI * 2,
      top: tower.base + 0.2 + ((i + 1) * (tower.height - 0.2)) / tower.steps,
    })
  }

  const towerBody = new THREE.Mesh(
    new THREE.CylinderGeometry(tower.radius, tower.radius + 0.15, tower.height, 24),
    stoneMat,
  )
  towerBody.position.set(tower.x, tower.base + tower.height / 2, tower.z)
  towerBody.castShadow = true
  towerBody.receiveShadow = true
  scene.add(towerBody)
  addBlockers(towerBody)

  for (let i = 0; i < tower.steps; i++) {
    const a = ((i + 0.5) / tower.steps) * Math.PI * 2
    const step = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.24, 0.34), stoneMat)
    step.position.set(
      tower.x + Math.cos(a) * 3.72,
      stairSteps[i].top - 0.12,
      tower.z + Math.sin(a) * 3.72,
    )
    step.rotation.y = -a
    step.castShadow = true
    step.receiveShadow = true
    scene.add(step)
    addBlockers(step)
  }

  const topPlatform = new THREE.Mesh(
    new THREE.CylinderGeometry(tower.topR, tower.topR, 0.26, 28),
    stoneMat,
  )
  topPlatform.position.set(tower.x, tower.topY - 0.13, tower.z)
  topPlatform.castShadow = true
  topPlatform.receiveShadow = true
  scene.add(topPlatform)
  addBlockers(topPlatform)

  const rim = new THREE.Mesh(new THREE.TorusGeometry(tower.topR, 0.11, 6, 32), stoneMat)
  rim.rotation.x = Math.PI / 2
  rim.position.set(tower.x, tower.topY + 0.35, tower.z)
  scene.add(rim)

  const powerup = new THREE.Group()
  const orb = new THREE.Mesh(
    new THREE.SphereGeometry(0.42, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0xff2b2b, emissive: 0xff1010, emissiveIntensity: 1.6, roughness: 0.3 }),
  )
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(0.68, 0.045, 8, 28),
    new THREE.MeshBasicMaterial({ color: 0xff6666 }),
  )
  halo.rotation.x = Math.PI / 2
  const powerLight = new THREE.PointLight(0xff2020, 2.5, 9, 2)
  powerup.add(orb, halo, powerLight)
  powerup.position.set(tower.x, tower.topY + 1.25, tower.z)
  scene.add(powerup)
  let powerupTaken = false

  const lakeAt = (x, z) => {
    for (const lake of lakes) {
      if (Math.hypot(x - lake.x, z - lake.z) < lake.r) return lake
    }
    return null
  }

  // Barro (lluvia/tormenta) y cúmulos de nieve.
  const mudZones = []
  const snowZones = []
  function mudTexture() {
    const c = document.createElement('canvas')
    c.width = c.height = 256
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#3b2a1c'
    ctx.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 2600; i++) {
      const x = Math.random() * 256
      const y = Math.random() * 256
      ctx.fillStyle = Math.random() < 0.5 ? 'rgba(22,14,8,0.35)' : 'rgba(96,72,46,0.25)'
      ctx.fillRect(x, y, 1 + Math.random() * 3, 1 + Math.random() * 3)
    }
    ctx.globalCompositeOperation = 'destination-in'
    const g = ctx.createRadialGradient(128, 128, 20, 128, 128, 126)
    g.addColorStop(0, 'rgba(255,255,255,1)')
    g.addColorStop(0.7, 'rgba(255,255,255,0.9)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 256, 256)
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    return tex
  }
  if (weather.key === 'rain' || weather.key === 'storm') {
    const mudMat = new THREE.MeshStandardMaterial({
      map: mudTexture(),
      transparent: true,
      depthWrite: false,
      roughness: 1,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
    for (let i = 0; i < 9; i++) {
      for (let t = 0; t < 50; t++) {
        const x = (rand() - 0.5) * 160
        const z = (rand() - 0.5) * 160
        const r = 3.5 + rand() * 3
        if (Math.hypot(x - tower.x, z - tower.z) < 9) continue
        if (Math.hypot(x - spawn.x, z - spawn.z) < 7) continue
        if (lakes.some((l) => Math.hypot(l.x - x, l.z - z) < l.r + r + 2)) continue
        if (!isFree(x, z, 1.2)) continue
        const geo = new THREE.CircleGeometry(r, 28)
        geo.rotateX(-Math.PI / 2)
        const pos = geo.attributes.position
        for (let v = 0; v < pos.count; v++) {
          const wx = x + pos.getX(v)
          const wz = z + pos.getZ(v)
          pos.setY(v, terrainHeight(wx, wz) + 0.04)
        }
        geo.computeVertexNormals()
        const mesh = new THREE.Mesh(geo, mudMat)
        mesh.receiveShadow = true
        scene.add(mesh)
        mudZones.push({ x, z, r })
        break
      }
    }
  }
  if (weather.ground === 'snow') {
    const driftMat = new THREE.MeshStandardMaterial({ color: 0xeaf3f8, roughness: 1 })
    for (let i = 0; i < 9; i++) {
      for (let t = 0; t < 50; t++) {
        const x = (rand() - 0.5) * 160
        const z = (rand() - 0.5) * 160
        const r = 3.5 + rand() * 3
        if (Math.hypot(x - tower.x, z - tower.z) < 9) continue
        if (Math.hypot(x - spawn.x, z - spawn.z) < 7) continue
        if (lakes.some((l) => Math.hypot(l.x - x, l.z - z) < l.r + r + 2)) continue
        if (!isFree(x, z, 1)) continue
        const drift = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 10), driftMat)
        drift.scale.set(r, 0.3 + rand() * 0.15, r * 0.8)
        drift.position.set(x, terrainHeight(x, z) - 0.08, z)
        drift.receiveShadow = true
        scene.add(drift)
        snowZones.push({ x, z, r: r * 0.8 })
        break
      }
    }
  }

  // Detalle del suelo: matas de hierba y piedrecitas (climas sin nieve).
  if (weather.ground !== 'snow') {
    const tuftCanvas = document.createElement('canvas')
    tuftCanvas.width = tuftCanvas.height = 64
    const tctx = tuftCanvas.getContext('2d')
    tctx.clearRect(0, 0, 64, 64)
    for (let i = 0; i < 14; i++) {
      tctx.strokeStyle = `rgba(${40 + Math.random() * 35},${100 + Math.random() * 70},${35 + Math.random() * 30},1)`
      tctx.lineWidth = 1 + Math.random() * 2
      tctx.beginPath()
      tctx.moveTo(18 + Math.random() * 28, 64)
      tctx.quadraticCurveTo(10 + Math.random() * 44, 30 + Math.random() * 15, 8 + Math.random() * 48, 6 + Math.random() * 16)
      tctx.stroke()
    }
    const tuftTex = new THREE.CanvasTexture(tuftCanvas)
    tuftTex.colorSpace = THREE.SRGBColorSpace
    const p1 = new THREE.PlaneGeometry(0.7, 0.65)
    p1.translate(0, 0.32, 0)
    const p2 = p1.clone()
    p2.rotateY(Math.PI / 2)
    const tuftGeo = mergeGeometries([p1, p2], false)
    const tuftMat = new THREE.MeshLambertMaterial({ map: tuftTex, alphaTest: 0.35, side: THREE.DoubleSide })
    const tuftCount = 1100
    const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftCount)
    const dummy = new THREE.Object3D()
    let placed = 0
    for (let i = 0; i < tuftCount * 3 && placed < tuftCount; i++) {
      const x = (rand() - 0.5) * 185
      const z = (rand() - 0.5) * 185
      if (!isFree(x, z, 0.35)) continue
      if (Math.hypot(x - tower.x, z - tower.z) < 6) continue
      if (lakes.some((l) => Math.hypot(l.x - x, l.z - z) < l.r + 1)) continue
      if (mudZones.some((m) => Math.hypot(m.x - x, m.z - z) < m.r)) continue
      dummy.position.set(x, terrainHeight(x, z), z)
      dummy.rotation.y = Math.random() * Math.PI * 2
      dummy.scale.setScalar(0.75 + Math.random() * 0.7)
      dummy.updateMatrix()
      tufts.setMatrixAt(placed++, dummy.matrix)
    }
    tufts.count = placed
    tufts.instanceMatrix.needsUpdate = true
    tufts.frustumCulled = false
    scene.add(tufts)

    const pebbleMat = new THREE.MeshStandardMaterial({ color: 0x8a867c, roughness: 1 })
    const pebbles = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.13, 0), pebbleMat, 420)
    let pcount = 0
    for (let i = 0; i < 1400 && pcount < 420; i++) {
      const x = (rand() - 0.5) * 190
      const z = (rand() - 0.5) * 190
      if (!isFree(x, z, 0.2)) continue
      if (lakes.some((l) => Math.hypot(l.x - x, l.z - z) < l.r)) continue
      dummy.position.set(x, terrainHeight(x, z) + 0.02, z)
      dummy.rotation.set(Math.random(), Math.random(), Math.random())
      dummy.scale.setScalar(0.5 + Math.random() * 1.2)
      dummy.updateMatrix()
      pebbles.setMatrixAt(pcount++, dummy.matrix)
    }
    pebbles.count = pcount
    pebbles.instanceMatrix.needsUpdate = true
    pebbles.frustumCulled = false
    scene.add(pebbles)
  }

  function surfaceFactor(x, z) {
    let f = 1
    for (const m of mudZones) if (Math.hypot(x - m.x, z - m.z) < m.r) f *= 0.55
    for (const s of snowZones) if (Math.hypot(x - s.x, z - s.z) < s.r) f *= 0.5
    return f
  }

  function groundAt(x, z, currentY) {
    let y = terrainHeight(x, z)
    if (weather.ground === 'snow') {
      const lake = lakeAt(x, z)
      if (lake) y = Math.max(y, lake.waterY)
    }
    const dx = x - tower.x
    const dz = z - tower.z
    const d = Math.hypot(dx, dz)
    if (d > tower.stairInner && d < tower.stairOuter) {
      let a = Math.atan2(dz, dx)
      if (a < 0) a += Math.PI * 2
      const idx = Math.min(tower.steps - 1, Math.floor(a / ((Math.PI * 2) / tower.steps)))
      const top = stairSteps[idx].top
      if (top <= currentY + 0.85) y = Math.max(y, top)
    }
    if (d < tower.topR && currentY >= tower.topY - 0.8) y = Math.max(y, tower.topY)
    return y
  }

  // ---------- jugador ----------
  const player = {
    pos: new THREE.Vector3(spawn.x, terrainHeight(spawn.x, spawn.z), spawn.z),
    yaw: 0,
    pitch: 0,
    hp: PLAYER.hp,
    kills: 0,
    heals: 2,
    rifle: { rarity: null },
    pistol: { rarity: null },
    slot: 'knife',
    ammo: { rifle: 0, pistol: 0 },
    mags: { rifle: [], pistol: [] },
    nextShot: 0,
    reloadUntil: 0,
    healRemaining: 0,
    healTotal: 1.5,
    muzzleUntil: 0,
    recoil: 0,
    swingAt: 0,
    bob: 0,
    vx: 0,
    vz: 0,
    buffUntil: 0,
    buffActive: false,
    waterTime: 0,
    inWater: false,
  }

  const owned = (slot) => slot === 'knife' || player[slot]?.rarity !== null
  const botSpeed = Math.max(0.8, BOT_SPEED * weather.speedMult + weather.speedAdd)
  const playerSpeed = () =>
    Math.max(0.6, (PLAYER.speed + (player.slot === 'knife' ? 0.5 : 0)) * weather.speedMult + weather.speedAdd)

  // ---------- clima y partículas ----------
  const cloudGroup = new THREE.Group()
  scene.add(cloudGroup)
  const cloudGeo = new THREE.SphereGeometry(1, 8, 6)
  const cloudMat = new THREE.MeshBasicMaterial({
    color: weather.cloudColor,
    transparent: true,
    opacity: weather.cloudOpacity,
    fog: false,
  })
  for (let i = 0; i < weather.cloudCount; i++) {
    const cluster = new THREE.Group()
    const puffs = 4 + Math.floor(Math.random() * 3)
    for (let j = 0; j < puffs; j++) {
      const puff = new THREE.Mesh(cloudGeo, cloudMat)
      puff.scale.set(4 + Math.random() * 5, 3 + Math.random() * 2.5, 3.5 + Math.random() * 3)
      puff.position.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 1.5 + 1.2, (Math.random() - 0.5) * 9)
      cluster.add(puff)
    }
    cluster.position.set((Math.random() - 0.5) * 280, 40 + Math.random() * 22, (Math.random() - 0.5) * 280)
    cluster.userData.speed = 0.4 + Math.random() * 0.7
    cloudGroup.add(cluster)
  }

  let rain = null
  if (weather.rainCount > 0) {
    const count = weather.rainCount
    const positions = new Float32Array(count * 6)
    const speeds = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * 34
      const y = Math.random() * 18 - 2
      const z = (Math.random() - 0.5) * 34
      positions[i * 6] = x
      positions[i * 6 + 1] = y
      positions[i * 6 + 2] = z
      positions[i * 6 + 3] = x + 0.06
      positions[i * 6 + 4] = y - 0.55
      positions[i * 6 + 5] = z
      speeds[i] = weather.rainSpeed * (0.75 + Math.random() * 0.5)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const mat = new THREE.LineBasicMaterial({
      color: 0xbcd2e2,
      transparent: true,
      opacity: weather.lightning ? 0.55 : 0.4,
      depthWrite: false,
    })
    const lines = new THREE.LineSegments(geo, mat)
    lines.frustumCulled = false
    scene.add(lines)
    rain = { lines, positions, speeds, count }
  }

  let snow = null
  if (weather.snowCount > 0) {
    const count = weather.snowCount
    const positions = new Float32Array(count * 3)
    const speeds = new Float32Array(count)
    const phases = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 40
      positions[i * 3 + 1] = Math.random() * 20
      positions[i * 3 + 2] = (Math.random() - 0.5) * 40
      speeds[i] = 1.2 + Math.random() * 1.8
      phases[i] = Math.random() * Math.PI * 2
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const flakeCanvas = document.createElement('canvas')
    flakeCanvas.width = flakeCanvas.height = 64
    const fctx = flakeCanvas.getContext('2d')
    const fgrad = fctx.createRadialGradient(32, 32, 2, 32, 32, 30)
    fgrad.addColorStop(0, 'rgba(255,255,255,1)')
    fgrad.addColorStop(0.55, 'rgba(255,255,255,0.75)')
    fgrad.addColorStop(1, 'rgba(255,255,255,0)')
    fctx.fillStyle = fgrad
    fctx.fillRect(0, 0, 64, 64)
    const flakeTex = new THREE.CanvasTexture(flakeCanvas)
    flakeTex.colorSpace = THREE.SRGBColorSpace
    const mat = new THREE.PointsMaterial({
      color: 0xffffff,
      map: flakeTex,
      size: 0.19,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      sizeAttenuation: true,
      alphaTest: 0.03,
    })
    const points = new THREE.Points(geo, mat)
    points.frustumCulled = false
    scene.add(points)
    snow = { points, positions, speeds, phases, count }
  }

  let lightningTimer = 4 + Math.random() * 6
  let flashUntil = 0

  function lightningBolt(cx, cz) {
    const pts = []
    let y = 52
    pts.push(new THREE.Vector3(cx, y, cz))
    while (y > 2) {
      y -= 4 + Math.random() * 4
      cx += (Math.random() - 0.5) * 6
      cz += (Math.random() - 0.5) * 6
      pts.push(new THREE.Vector3(cx, y, cz))
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts)
    const mat = new THREE.LineBasicMaterial({
      color: 0xe8f6ff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
    })
    const bolt = new THREE.Line(geo, mat)
    scene.add(bolt)
    setTimeout(() => {
      scene.remove(bolt)
      geo.dispose()
      mat.dispose()
    }, 160)
  }

  function triggerLightning(now) {
    flashUntil = now + 0.16
    onLightning?.()
    sfx('thunder')
    lightningBolt(player.pos.x + (Math.random() - 0.5) * 60, player.pos.z + (Math.random() - 0.5) * 60)
  }

  function waterStrike() {
    const now = performance.now() / 1000
    flashUntil = now + 0.18
    lightningBolt(player.pos.x, player.pos.z)
    onLightning?.()
    sfx('thunder')
    player.hp = 0
    endGame('defeat')
  }

  function updateWeather(dt, now) {
    if (!powerupTaken) {
      powerup.rotation.y += dt * 1.2
      powerup.position.y = tower.topY + 1.25 + Math.sin(now * 2.2) * 0.12
    }
    for (const c of cloudGroup.children) {
      c.position.x += c.userData.speed * dt
      if (c.position.x > 155) c.position.x = -155
    }

    if (rain) {
      const arr = rain.positions
      for (let i = 0; i < rain.count; i++) {
        let x = arr[i * 6] + 1.6 * dt
        let y = arr[i * 6 + 1] - rain.speeds[i] * dt
        let z = arr[i * 6 + 2]
        if (y < -3) {
          y = 14 + Math.random() * 3
          x = (Math.random() - 0.5) * 34
          z = (Math.random() - 0.5) * 34
        }
        arr[i * 6] = x
        arr[i * 6 + 1] = y
        arr[i * 6 + 2] = z
        arr[i * 6 + 3] = x + 0.06
        arr[i * 6 + 4] = y - 0.55
        arr[i * 6 + 5] = z
      }
      rain.lines.geometry.attributes.position.needsUpdate = true
      rain.lines.position.set(player.pos.x, player.pos.y, player.pos.z)
    }

    if (snow) {
      const arr = snow.positions
      for (let i = 0; i < snow.count; i++) {
        let x = arr[i * 3] + Math.sin(now * 0.7 + snow.phases[i]) * 0.35 * dt
        let y = arr[i * 3 + 1] - snow.speeds[i] * dt
        let z = arr[i * 3 + 2] + Math.cos(now * 0.5 + snow.phases[i]) * 0.25 * dt
        if (y < -2) {
          y = 18
          x = (Math.random() - 0.5) * 40
          z = (Math.random() - 0.5) * 40
        }
        arr[i * 3] = x
        arr[i * 3 + 1] = y
        arr[i * 3 + 2] = z
      }
      snow.points.geometry.attributes.position.needsUpdate = true
      snow.points.position.set(player.pos.x, player.pos.y, player.pos.z)
    }

    if (weather.lightning) {
      lightningTimer -= dt
      if (lightningTimer <= 0) {
        triggerLightning(now)
        lightningTimer = 4 + Math.random() * 7
      }
      if (now < flashUntil) {
        hemi.intensity = weather.hemiIntensity * 3.2
        sun.intensity = Math.max(0.6, weather.sunIntensity * 4)
      } else {
        hemi.intensity = weather.hemiIntensity
        sun.intensity = weather.sunIntensity
      }
    }
  }


  // ---------- armas en primera persona ----------
  const gunRig = new THREE.Group()
  gunRig.visible = false
  camera.add(gunRig)
  const viewLight = new THREE.PointLight(0xfff3e0, 1.6, 3.2, 2)
  viewLight.position.set(0.25, 0.15, -0.2)
  camera.add(viewLight)
  const gunModels = {}

  function buildViewWeapon(slot) {
    const root = assets[slot].scene.clone(true)
    root.traverse((o) => {
      if (!o.isMesh) return
      o.material = o.material.clone()
      const n = o.material.name
      if (n.startsWith('Skin')) o.material.color.set(colors.skin)
      else if (n.startsWith('Shirt')) o.material.color.set(colors.shirt)
      else if (n.startsWith('GunMetal')) {
        o.material.color.set(0x4b525c)
        o.material.metalness = 0.25
        o.material.roughness = 0.55
      } else if (n.startsWith('Grip')) {
        o.material.color.set(0x2f3339)
      } else if (n.startsWith('Steel')) {
        o.material.color.set(0xa9b2bc)
        o.material.metalness = 0.5
        o.material.roughness = 0.35
      }
      o.castShadow = false
      o.receiveShadow = false
    })
    const v = VIEW_WEAPON[slot]
    root.position.set(...v.p)
    root.rotation.set(...v.r)
    root.scale.setScalar(v.s)

    // Aura potente: dos contornos aditivos, un halo y una luz del color de la rareza.
    const shellA = root.clone(true)
    const shellB = root.clone(true)
    const auraMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.75,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const auraMatOuter = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.22,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const setupShell = (shell, mat, scale) => {
      shell.traverse((o) => {
        if (!o.isMesh) return
        const n = o.material?.name || ''
        if (n.startsWith('Skin') || n.startsWith('Shirt')) {
          o.visible = false
          return
        }
        o.material = mat
        o.castShadow = false
        o.receiveShadow = false
        o.renderOrder = 2
      })
      shell.position.set(0, 0, 0)
      shell.rotation.set(0, 0, 0)
      shell.scale.setScalar(scale)
      shell.visible = false
      root.add(shell)
    }
    setupShell(shellA, auraMat, 1.08)
    setupShell(shellB, auraMatOuter, 1.22)

    const glowMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const auraGlow = new THREE.Sprite(glowMat)
    auraGlow.scale.set(1.15, 1.15, 1)
    auraGlow.position.set(0, 0.02, -0.22)
    auraGlow.visible = false
    root.add(auraGlow)

    const auraLight = new THREE.PointLight(0xffffff, 2.4, 3.4, 2)
    auraLight.position.set(0, 0.05, -0.35)
    auraLight.visible = false
    root.add(auraLight)

    const muzzle = root.getObjectByName('Muzzle') || root
    const flash = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 7, 5),
      new THREE.MeshBasicMaterial({ color: 0xffd27a }),
    )
    flash.visible = false
    muzzle.add(flash)
    root.visible = false
    gunRig.add(root)
    gunModels[slot] = {
      root,
      muzzle,
      flash,
      aura: [shellA, shellB],
      auraMat,
      auraMatOuter,
      auraGlow,
      glowMat,
      auraLight,
      base: root.position.clone(),
      baseRot: root.rotation.clone(),
    }
  }

  buildViewWeapon('rifle')
  buildViewWeapon('pistol')
  buildViewWeapon('knife')
  for (const k of Object.keys(gunModels)) gunModels[k].root.visible = k === player.slot

  function updateWeaponAura() {
    for (const slot of ['rifle', 'pistol', 'knife']) {
      const gm = gunModels[slot]
      if (!gm) continue
      const rarity = player[slot]?.rarity
      const buffed = player.buffActive
      const on = buffed || (!!rarity && rarity !== 'common')
      for (const shell of gm.aura) shell.visible = on
      gm.auraGlow.visible = on
      gm.auraLight.visible = on
      if (on) {
        const color = buffed ? '#ff2d2d' : RARITIES[rarity].color
        gm.auraMat.color.set(color)
        gm.auraMatOuter.color.set(color)
        gm.glowMat.color.set(color)
        gm.auraLight.color.set(color)
      }
    }
  }
  updateWeaponAura()

  // ---------- botiquín en primera persona ----------
  const medkitRig = new THREE.Group()
  medkitRig.visible = false
  medkitRig.scale.setScalar(0.6)
  medkitRig.position.set(0.26, -0.4, -0.62)
  medkitRig.rotation.set(0.12, -0.12, 0)
  camera.add(medkitRig)

  const kitWhite = new THREE.MeshStandardMaterial({ color: 0xeef2f6, roughness: 0.6 })
  const kitRed = new THREE.MeshStandardMaterial({ color: 0xd93b3b, roughness: 0.5 })
  medkitRig.add(new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.24), kitWhite))
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.012), kitRed)
  crossH.position.set(0, 0, 0.127)
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.012), kitRed)
  crossV.position.set(0, 0, 0.127)
  medkitRig.add(crossH, crossV)

  const lidPivot = new THREE.Group()
  lidPivot.position.set(0, 0.09, -0.12)
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.035, 0.26), kitWhite)
  lid.position.set(0, 0, 0.12)
  const lidCrossH = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.008, 0.045), kitRed)
  lidCrossH.position.set(0, 0.022, 0.12)
  const lidCrossV = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.008, 0.13), kitRed)
  lidCrossV.position.set(0, 0.022, 0.12)
  lidPivot.add(lid, lidCrossH, lidCrossV)
  medkitRig.add(lidPivot)

  const kitInside = new THREE.Mesh(
    new THREE.BoxGeometry(0.26, 0.02, 0.18),
    new THREE.MeshBasicMaterial({ color: 0x7dff9b }),
  )
  kitInside.position.set(0, 0.085, 0)
  medkitRig.add(kitInside)
  const kitLight = new THREE.PointLight(0x8dff9f, 0.9, 1.1, 2)
  kitLight.position.set(0, 0.2, 0)
  medkitRig.add(kitLight)

  // ---------- bots ----------
  const shirtColors = ['#3b82f6', '#ef4444', '#22c55e', '#f59e0b', '#a855f7', '#06b6d4', '#ec4899']
  const skinColors = ['#e0b090', '#c68863', '#8d5524', '#f1c27d']
  const hairColors = ['#2b1b12', '#6b4226', '#d9b26f', '#1f2937', '#b91c1c']
  const hitAuraMat = new THREE.MeshBasicMaterial({
    color: 0xff2d2d,
    transparent: true,
    opacity: 0.8,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  })

  function tintCharacter(model, skin, shirt, pants, hair) {
    const tint = (m) => {
      const mat = m.clone()
      const n = mat.name
      if (n.startsWith('Skin')) mat.color.set(skin)
      else if (n.startsWith('Shirt')) mat.color.set(shirt)
      else if (n.startsWith('Pants')) mat.color.set(pants)
      else if (n.startsWith('Hair')) mat.color.set(hair)
      return mat
    }
    model.traverse((o) => {
      if (!o.isMesh) return
      o.material = Array.isArray(o.material) ? o.material.map(tint) : tint(o.material)
      o.castShadow = true
      o.receiveShadow = true
    })
  }

  function makeBot(index) {
    const g = new THREE.Group()
    const model = assets.character.scene.clone(true)
    tintCharacter(
      model,
      skinColors[Math.floor(Math.random() * skinColors.length)],
      shirtColors[index % shirtColors.length],
      Math.random() < 0.5 ? '#22303f' : '#3b3b46',
      hairColors[Math.floor(Math.random() * hairColors.length)],
    )
    g.add(model)

    const hitAura = model.clone(true)
    hitAura.traverse((o) => {
      if (!o.isMesh) return
      o.material = hitAuraMat
      o.castShadow = false
      o.receiveShadow = false
      o.renderOrder = 2
    })
    hitAura.position.set(0, 0, 0)
    hitAura.rotation.set(0, 0, 0)
    hitAura.scale.setScalar(1.05)
    hitAura.visible = false
    g.add(hitAura)

    const hitbox = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.9, 0.8), hiddenMat)
    hitbox.position.y = 0.95
    hitbox.visible = false
    g.add(hitbox)

    const bot = {
      group: g,
      hitbox,
      hitAura,
      hitUntil: 0,
      hp: 100,
      alive: true,
      name: BOT_NAMES[index % BOT_NAMES.length],
      target: new THREE.Vector3(),
      fireTimer: 2 + Math.random() * 2,
      rifleRarity: pickRarity(),
      pistolRarity: pickRarity(),
      rifleAmmo: WEAPONS.rifle.mag,
      pistolAmmo: WEAPONS.pistol.mag,
      reloadUntil: 0,
      legL: model.getObjectByName('LegL'),
      legR: model.getObjectByName('LegR'),
      walkPhase: Math.random() * 6,
      moving: false,
      strafe: Math.random() < 0.5 ? 1 : -1,
      strafeAt: 0,
    }
    hitbox.userData.bot = bot
    scene.add(g)
    bots.push(bot)
    hitboxes.push(hitbox)
    pickBotTarget(bot)
    return bot
  }

  function pickBotTarget(bot) {
    for (let i = 0; i < 24; i++) {
      const x = (Math.random() - 0.5) * (200 - 16)
      const z = (Math.random() - 0.5) * (200 - 16)
      if (isFree(x, z, 0.5)) {
        bot.target.set(x, 0, z)
        return
      }
    }
    bot.target.set(0, 0, 0)
  }

  function spawnBots() {
    let i = 0
    let tries = 0
    while (i < BOT_COUNT && tries++ < 3000) {
      const a = Math.random() * Math.PI * 2
      const r = 28 + Math.random() * 58
      const x = Math.cos(a) * r
      const z = Math.sin(a) * r
      if (!isFree(x, z, 0.8)) continue
      const bot = makeBot(i)
      bot.group.position.set(x, terrainHeight(x, z), z)
      i++
    }
  }
  spawnBots()

  // ---------- colisiones y línea de visión ----------
  const tmpRay = new THREE.Raycaster()
  const tmpVec = new THREE.Vector3()

  function collides(x, z, r, height = 0) {
    if (Math.abs(x) > HALF - 1.4 || Math.abs(z) > HALF - 1.4) return true
    if (height < tower.topY - 0.5 && Math.hypot(x - tower.x, z - tower.z) < tower.radius + r) return true
    return collidesAt(x, z, r)
  }

  function obstacleRay(from, to) {
    const dir = tmpVec.copy(to).sub(from)
    const dist = dir.length()
    if (dist < 0.01) return false
    tmpRay.set(from, dir.normalize())
    tmpRay.far = dist - 0.2
    return tmpRay.intersectObjects(blockers, false).length > 0
  }

  function losBlocked(from, to) {
    return terrainBlocked(from, to) || obstacleRay(from, to)
  }

  // ---------- efectos ----------
  function tracer(from, to, color = 0xffe9a8) {
    const geo = new THREE.BufferGeometry().setFromPoints([from.clone(), to.clone()])
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }))
    scene.add(line)
    tracers.push({ line, ttl: 0.09 })
  }

  // ---------- audio sintético ----------
  let audio = null
  function sfx(kind) {
    if (!audio) return
    const t = audio.currentTime
    const osc = audio.createOscillator()
    const gain = audio.createGain()
    osc.connect(gain)
    gain.connect(audio.destination)
    if (kind === 'shot') {
      osc.type = 'square'
      osc.frequency.setValueAtTime(340, t)
      osc.frequency.exponentialRampToValueAtTime(70, t + 0.09)
      gain.gain.setValueAtTime(0.1, t)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11)
      osc.start(t)
      osc.stop(t + 0.12)
    } else if (kind === 'hit') {
      osc.type = 'sine'
      osc.frequency.setValueAtTime(880, t)
      osc.frequency.exponentialRampToValueAtTime(1320, t + 0.06)
      gain.gain.setValueAtTime(0.06, t)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.08)
      osc.start(t)
      osc.stop(t + 0.09)
    } else if (kind === 'hurt') {
      osc.type = 'sawtooth'
      osc.frequency.setValueAtTime(180, t)
      osc.frequency.exponentialRampToValueAtTime(60, t + 0.25)
      gain.gain.setValueAtTime(0.09, t)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.26)
      osc.start(t)
      osc.stop(t + 0.27)
    } else if (kind === 'pickup') {
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(520, t)
      osc.frequency.exponentialRampToValueAtTime(1040, t + 0.12)
      gain.gain.setValueAtTime(0.08, t)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14)
      osc.start(t)
      osc.stop(t + 0.15)
    } else if (kind === 'empty') {
      osc.type = 'square'
      osc.frequency.setValueAtTime(90, t)
      gain.gain.setValueAtTime(0.05, t)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.05)
      osc.start(t)
      osc.stop(t + 0.06)
    } else if (kind === 'thunder') {
      osc.type = 'sawtooth'
      osc.frequency.setValueAtTime(58, t)
      osc.frequency.exponentialRampToValueAtTime(26, t + 0.9)
      gain.gain.setValueAtTime(0.14, t)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.0)
      osc.start(t)
      osc.stop(t + 1.05)
    }
  }

  // ---------- entrada ----------
  const keys = {}
  let firing = false
  let started = false
  let paused = true
  let running = true
  let ended = false
  let elapsed = 0
  let hudClock = 0

  function onKeyDown(e) {
    keys[e.code] = true
    if (!started || ended) return
    if (e.code === 'Escape' && !locked && freeLookMode) {
      if (paused) resume()
      else pauseGame()
      return
    }
    if (paused) return
    if (e.code === 'KeyR') startReload(performance.now() / 1000)
    if (e.code === 'KeyE') useMedkit(performance.now() / 1000)
    if (e.code === 'Digit1') switchWeapon('rifle')
    if (e.code === 'Digit2') switchWeapon('pistol')
    if (e.code === 'Digit3') switchWeapon('knife')
  }
  function onKeyUp(e) {
    keys[e.code] = false
  }
  function onMouseDown(e) {
    if (e.button !== 0) return
    if (!started || paused || ended) return
    if (player.healRemaining > 0) return
    if (player.slot !== 'knife' && !owned(player.slot)) return
    firing = true
    const now = performance.now() / 1000
    if (WEAPONS[player.slot].melee) melee(now)
    else shoot(now)
  }
  function onMouseUp() {
    firing = false
  }
  function onMouseMove(e) {
    if (!started || paused || ended) return
    player.yaw -= e.movementX * 0.0022
    player.pitch -= e.movementY * 0.0022
    player.pitch = Math.max(-1.45, Math.min(1.45, player.pitch))
  }

  let locked = false
  let freeLookMode = false
  let lockAttemptAt = 0
  function applyCursor() {
    renderer.domElement.style.cursor = !started || paused || ended ? 'default' : 'none'
  }
  function pauseGame() {
    paused = true
    firing = false
    for (const k of Object.keys(keys)) keys[k] = false
    applyCursor()
    onPause?.(true)
  }
  function resume() {
    if (!started || ended) return
    paused = false
    applyCursor()
    onPause?.(false)
    requestLock()
    pushHud()
  }
  function onLockChange() {
    const wasLocked = locked
    locked = document.pointerLockElement === renderer.domElement
    if (!started || ended) return
    if (locked) {
      freeLookMode = false
      paused = false
      applyCursor()
      onPause?.(false)
    } else if (wasLocked) {
      pauseGame()
    }
  }
  function onLockError() {
    locked = false
    freeLookMode = true
    applyCursor()
  }
  function requestLock() {
    lockAttemptAt = performance.now()
    if (locked) return
    try {
      const p = renderer.domElement.requestPointerLock()
      if (p && p.catch) p.catch(() => {})
    } catch {
      /* sin captura de ratón se juega con ratón libre */
    }
  }
  function onCanvasClick() {
    if (!started || ended || paused) return
    if (!locked) requestLock()
  }

  document.addEventListener('keydown', onKeyDown)
  document.addEventListener('keyup', onKeyUp)
  document.addEventListener('mousemove', onMouseMove)
  document.addEventListener('mouseup', onMouseUp)
  document.addEventListener('pointerlockchange', onLockChange)
  document.addEventListener('pointerlockerror', onLockError)
  renderer.domElement.addEventListener('mousedown', onMouseDown)
  renderer.domElement.addEventListener('click', onCanvasClick)

  function onResize() {
    const w = host.clientWidth || innerWidth
    const h = host.clientHeight || innerHeight
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setSize(w, h)
  }
  window.addEventListener('resize', onResize)
  onResize()

  // ---------- armas ----------
  function switchWeapon(slot) {
    if (player.slot === slot) return
    if (!owned(slot)) return
    player.slot = slot
    player.reloadUntil = 0
    player.nextShot = 0
    for (const k of Object.keys(gunModels)) gunModels[k].root.visible = k === slot
    pushHud()
  }

  function startReload(now) {
    if (player.slot === 'knife' || !owned(player.slot)) return
    if (player.healRemaining > 0) return
    if (player.reloadUntil > 0) return
    if (player.ammo[player.slot] >= WEAPONS[player.slot].mag) return
    if (!player.mags[player.slot].length) return
    player.reloadUntil = now + WEAPONS[player.slot].reload
  }

  function useMedkit(now) {
    if (player.heals <= 0 || player.hp >= PLAYER.hp || player.healRemaining > 0) return
    player.heals--
    player.healRemaining = player.healTotal
    sfx('pickup')
    onFeed?.('Abriendo botiquín…', '#4ade80')
    pushHud()
  }

  function melee(now) {
    if (now < player.nextShot) return
    player.nextShot = now + WEAPONS.knife.fire
    player.swingAt = now
    sfx('shot')
    tmpRay.setFromCamera(new THREE.Vector2(0, 0), camera)
    tmpRay.far = WEAPONS.knife.range
    const hits = tmpRay.intersectObjects(hitboxes, false)
    const hit = hits.find((h) => h.object.userData.bot?.alive)
    if (hit) damageBot(hit.object.userData.bot, WEAPONS.knife.damage * (player.buffActive ? 2 : 1))
  }

  function shoot(now) {
    const def = WEAPONS[player.slot]
    if (!owned(player.slot) || player.healRemaining > 0) return
    if (player.reloadUntil > 0) return
    if (now < player.nextShot) return
    if (player.ammo[player.slot] <= 0) {
      startReload(now)
      sfx('empty')
      return
    }
    player.nextShot = now + def.fire
    player.ammo[player.slot]--
    player.recoil = Math.min(0.9, player.recoil + (player.slot === 'rifle' ? 0.55 : 0.3))
    player.muzzleUntil = now + 0.05
    sfx('shot')

    const rarity = player[player.slot].rarity
    const dmg = def.damage * RARITIES[rarity].mult * (player.buffActive ? 2 : 1)
    tmpRay.setFromCamera(new THREE.Vector2(0, 0), camera)
    tmpRay.far = def.range
    const hits = tmpRay.intersectObjects([...hitboxes, ...blockers], false)
    let hit = hits.length ? hits[0] : null
    let dist = hit ? hit.distance : Infinity
    const groundDist = rayTerrainDistance(tmpRay.ray.origin, tmpRay.ray.direction, def.range)
    if (groundDist < dist) {
      dist = groundDist
      hit = null
    }

    const gm = gunModels[player.slot]
    const muzzle = new THREE.Vector3()
    gm.muzzle.getWorldPosition(muzzle)
    const end = tmpRay.ray.at(Math.min(dist, def.range), new THREE.Vector3())

    if (hit) {
      const bot = hit.object.userData.bot
      if (bot?.alive) damageBot(bot, dmg)
    }
    tracer(muzzle, end)
    if (player.ammo[player.slot] <= 0) startReload(now)
    pushHud()
  }

  function damageBot(bot, dmg) {
    if (!bot.alive) return
    bot.hp -= dmg
    bot.hitAura.visible = true
    bot.hitUntil = performance.now() / 1000 + 0.28
    if (bot.hp > 0) {
      sfx('hit')
      return
    }
    killBot(bot, true)
  }

  function killBot(bot, byPlayer) {
    bot.alive = false
    // El cadáver cae sin el arma en la mano.
    bot.group.traverse((o) => {
      if (!o.isMesh) return
      const mats = Array.isArray(o.material) ? o.material : [o.material]
      for (const m of mats) if (m?.name?.startsWith('Gun')) m.visible = false
    })
    const idx = hitboxes.indexOf(bot.hitbox)
    if (idx >= 0) hitboxes.splice(idx, 1)
    // El cuerpo cae y se queda tirado en el suelo.
    const startQ = bot.group.quaternion.clone()
    const side = Math.random() < 0.5 ? 1 : -1
    const fall = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (Math.PI / 2) * side)
    corpses.push({
      group: bot.group,
      t: 0,
      q0: startQ,
      q1: startQ.clone().multiply(fall),
      y0: bot.group.position.y,
    })
    const { x, z } = bot.group.position
    if (byPlayer) {
      player.kills++
      sfx('hit')
      onFeed?.(`Has eliminado a ${bot.name}`, '#7dffb0')
    } else {
      onFeed?.(`${bot.name} ha caído`, '#ffb86b')
    }
    // Suelta fusil y pistola (el cuchillo no) con las balas que le queden.
    spawnLoot('rifle', bot.rifleRarity, x - 0.55, z, bot.rifleAmmo)
    spawnLoot('pistol', bot.pistolRarity, x + 0.55, z, bot.pistolAmmo)
    checkVictory()
    pushHud()
  }

  // ---------- IA ----------
  function updateBot(bot, dt, now) {
    if (!bot.alive) return
    if (bot.rifleAmmo <= 0) {
      if (bot.reloadUntil === 0) bot.reloadUntil = now + WEAPONS.rifle.reload
      else if (now >= bot.reloadUntil) {
        bot.rifleAmmo = WEAPONS.rifle.mag
        bot.reloadUntil = 0
      }
    }
    const pos = bot.group.position
    pos.y = terrainHeight(pos.x, pos.z)
    const chest = new THREE.Vector3(player.pos.x, player.pos.y + 1.05, player.pos.z)
    const eye = new THREE.Vector3(pos.x, pos.y + 1.5, pos.z)
    const dist = Math.hypot(player.pos.x - pos.x, player.pos.z - pos.z)
    const sees = dist < 27 && player.hp > 0 && !losBlocked(eye, chest)

    if (sees) {
      const dx = player.pos.x - pos.x
      const dz = player.pos.z - pos.z
      const len = Math.hypot(dx, dz) || 1
      const ux = dx / len
      const uz = dz / len
      let mx = 0
      let mz = 0
      if (dist > 14) {
        mx = ux
        mz = uz
      } else if (dist < 7) {
        mx = -ux
        mz = -uz
      } else {
        mx = -uz * bot.strafe
        mz = ux * bot.strafe
      }
      if (now > bot.strafeAt) {
        bot.strafe *= -1
        bot.strafeAt = now + 2 + Math.random() * 2
      }
      const nx = pos.x + mx * botSpeed * dt
      const nz = pos.z + mz * botSpeed * dt
      if (!collides(nx, nz, 0.4, pos.y)) {
        pos.x = nx
        pos.z = nz
        pos.y = terrainHeight(nx, nz)
        bot.moving = true
        bot.walkPhase += dt * 8
      } else {
        bot.moving = false
      }
      bot.group.lookAt(player.pos.x, pos.y, player.pos.z)
      bot.fireTimer -= dt
      if (bot.fireTimer <= 0 && bot.rifleAmmo > 0) {
        bot.fireTimer = 1.9 + Math.random() * 1.6
        botShoot(bot, dist)
      }
    } else {
      const dir = tmpVec.copy(bot.target).sub(pos)
      dir.y = 0
      const d = dir.length()
      if (d < 1) {
        pickBotTarget(bot)
      } else {
        dir.normalize()
        const nx = pos.x + dir.x * botSpeed * dt
        const nz = pos.z + dir.z * botSpeed * dt
        if (!collides(nx, nz, 0.4, pos.y)) {
          pos.x = nx
          pos.z = nz
          pos.y = terrainHeight(nx, nz)
          bot.moving = true
          bot.walkPhase += dt * 8
        } else {
          pickBotTarget(bot)
        }
        bot.group.lookAt(pos.x + dir.x, pos.y, pos.z + dir.z)
      }
    }

    const swing = bot.moving ? Math.sin(bot.walkPhase) * 0.5 : 0
    if (bot.legL) bot.legL.rotation.x = swing
    if (bot.legR) bot.legR.rotation.x = -swing
  }

  function botShoot(bot, dist) {
    if (bot.rifleAmmo <= 0) return
    bot.rifleAmmo--
    const pos = bot.group.position
    const from = new THREE.Vector3(pos.x, pos.y + 1.25, pos.z)
    const to = new THREE.Vector3(player.pos.x, player.pos.y + 1.05, player.pos.z)
    const miss = Math.random() > (dist < 12 ? 0.55 : 0.35)
    const target = to.clone()
    if (miss) {
      target.x += (Math.random() - 0.5) * 2.4
      target.y += Math.random() * 1.2
      target.z += (Math.random() - 0.5) * 2.4
    }
    tracer(from, target, 0xff8a5c)
    sfx('shot')
    if (miss) return
    const dmg = 14 * RARITIES[bot.rifleRarity].mult
    player.hp -= dmg
    onDamage?.(dmg)
    sfx('hurt')
    if (player.hp <= 0) {
      player.hp = 0
      endGame('defeat')
    }
    pushHud()
  }

  let battleTimer = 8 + Math.random() * 6
  function updateFakeBattles(dt) {
    battleTimer -= dt
    if (battleTimer > 0) return
    battleTimer = 9 + Math.random() * 8
    const alive = bots.filter((b) => b.alive)
    if (alive.length < 3) return
    const victim = alive[Math.floor(Math.random() * alive.length)]
    const killer = alive.find((b) => b !== victim && b.group.position.distanceTo(victim.group.position) < 45)
    if (!killer) return
    killBot(victim, false)
  }

  function updateCorpses(dt) {
    for (let i = corpses.length - 1; i >= 0; i--) {
      const c = corpses[i]
      c.t = Math.min(1, c.t + dt / 0.45)
      const e = 1 - (1 - c.t) ** 2
      c.group.quaternion.slerpQuaternions(c.q0, c.q1, e)
      c.group.position.y = c.y0 + 0.24 * e
      if (c.t >= 1) corpses.splice(i, 1)
    }
  }

  function checkVictory() {
    if (ended) return
    if (bots.every((b) => !b.alive)) endGame('victory')
  }

  function endGame(result) {
    if (ended) return
    ended = true
    running = false
    firing = false
    if (document.pointerLockElement) document.exitPointerLock()
    applyCursor()
    pushHud()
    onEnd?.(result, { kills: player.kills })
  }

  // ---------- loot ----------
  function updateLoot(dt, now) {
    for (let i = loot.length - 1; i >= 0; i--) {
      const item = loot[i]
      item.group.rotation.y += dt * 2
      item.group.position.y = item.baseY + item.hover + Math.sin(now * 2.4 + item.phase) * 0.12
      const d = Math.hypot(item.x - player.pos.x, item.z - player.pos.z)
      if (d > 1.25) continue

      if (item.kind === 'heal') {
        if (player.heals >= 4) continue
        player.heals++
        sfx('pickup')
        onFeed?.('+1 cura', '#4ade80')
        grabLoot(i)
      } else {
        const slot = item.kind
        const magazine = item.ammo ?? WEAPONS[slot].mag
        const current = player[slot].rarity
        const ownedNow = current !== null
        if (!ownedNow) {
          player[slot].rarity = item.rarity
          player.ammo[slot] = magazine
          player.mags[slot] = []
          updateWeaponAura()
          sfx('pickup')
          onFeed?.(`Has cogido ${WEAPONS[slot].name} ${RARITIES[item.rarity].name} · ${magazine} balas`, RARITIES[item.rarity].color)
          if (player.slot === 'knife') switchWeapon(slot)
        } else if (RARITIES[item.rarity].step > RARITIES[current].step) {
          if (player.ammo[slot] > 0) player.mags[slot].push(player.ammo[slot])
          player[slot].rarity = item.rarity
          player.ammo[slot] = magazine
          updateWeaponAura()
          sfx('pickup')
          onFeed?.(`Mejora: ${WEAPONS[slot].name} ${RARITIES[item.rarity].name} · ${magazine} balas`, RARITIES[item.rarity].color)
        } else {
          player.mags[slot].push(magazine)
          sfx('pickup')
          onFeed?.(`+1 cargador de ${WEAPONS[slot].name} (${magazine} balas)`, RARITIES[current].color)
        }
        grabLoot(i)
      }
      pushHud()
    }
  }

  function grabLoot(i) {
    scene.remove(loot[i].group)
    loot.splice(i, 1)
  }

  // ---------- jugador ----------
  function updatePlayer(dt, now) {
    if (player.hp > 0) player.hp = Math.min(PLAYER.hp, player.hp + PLAYER.regen * dt)

    if (player.healRemaining > 0) {
      player.healRemaining = Math.max(0, player.healRemaining - dt)
      if (player.healRemaining === 0) {
        player.hp = Math.min(PLAYER.hp, player.hp + PLAYER.heal)
        sfx('pickup')
        onFeed?.(`+${PLAYER.heal} vida`, '#4ade80')
        pushHud()
      }
    }
    const healing = player.healRemaining > 0
    medkitRig.visible = healing
    gunRig.visible = !healing
    if (healing) {
      const p = 1 - player.healRemaining / player.healTotal
      medkitRig.position.set(0.26, -0.62 + Math.min(1, p * 3.5) * 0.24, -0.62)
      medkitRig.rotation.set(0.12, -0.12, Math.sin(p * 18) * 0.04)
      lidPivot.rotation.x = -Math.min(1, Math.max(0, (p - 0.18) / 0.3)) * 1.35
    }

    const f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0)
    const s = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0)
    const speedNow = playerSpeed() * surfaceFactor(player.pos.x, player.pos.z)
    let dx = 0
    let dz = 0
    if (f || s) {
      const len = Math.hypot(f, s)
      const fx = -Math.sin(player.yaw)
      const fz = -Math.cos(player.yaw)
      const rx = Math.cos(player.yaw)
      const rz = -Math.sin(player.yaw)
      dx = ((fx * f + rx * s) / len) * speedNow
      dz = ((fz * f + rz * s) / len) * speedNow
    }
    if (weather.slip) {
      const k = Math.min(1, dt * (f || s ? 3.2 : 1.2))
      player.vx += (dx - player.vx) * k
      player.vz += (dz - player.vz) * k
      const nx = player.pos.x + player.vx * dt
      const nz = player.pos.z + player.vz * dt
      if (!collides(nx, player.pos.z, 0.4, player.pos.y)) player.pos.x = nx
      else player.vx = 0
      if (!collides(player.pos.x, nz, 0.4, player.pos.y)) player.pos.z = nz
      else player.vz = 0
      const sp = Math.hypot(player.vx, player.vz)
      if (sp > 0.15) player.bob += dt * 9 * Math.min(1, sp / 2.5)
    } else {
      player.vx = 0
      player.vz = 0
      const mx = dx * dt
      const mz = dz * dt
      if (!collides(player.pos.x + mx, player.pos.z, 0.4, player.pos.y)) player.pos.x += mx
      if (!collides(player.pos.x, player.pos.z + mz, 0.4, player.pos.y)) player.pos.z += mz
      if (f || s) player.bob += dt * 9
    }
    player.pos.y = groundAt(player.pos.x, player.pos.z, player.pos.y)

    const waterLake = lakeAt(player.pos.x, player.pos.z)
    const inWater = !!waterLake && !waterLake.frozen && player.pos.y < waterLake.waterY - 0.05
    player.inWater = inWater
    if (weather.key === 'storm' && inWater && player.hp > 0) {
      player.waterTime += dt
      player.hp -= 5 * dt
      if (player.waterTime > 1.5) {
        waterStrike()
        return
      }
      if (player.hp <= 0) {
        player.hp = 0
        endGame('defeat')
        return
      }
    } else {
      player.waterTime = 0
    }

    const buffed = now < player.buffUntil
    if (buffed !== player.buffActive) {
      player.buffActive = buffed
      updateWeaponAura()
    }
    if (
      !powerupTaken &&
      Math.hypot(player.pos.x - tower.x, player.pos.z - tower.z) < 1.7 &&
      player.pos.y > tower.topY - 0.4
    ) {
      powerupTaken = true
      scene.remove(powerup)
      player.buffUntil = now + 15
      player.buffActive = true
      updateWeaponAura()
      sfx('pickup')
      onFeed?.('¡POWER-UP! Daño x2 durante 15 s', '#ff5a5a')
      pushHud()
    }

    camera.position.set(player.pos.x, player.pos.y + EYE + Math.sin(player.bob) * 0.025, player.pos.z)
    camera.rotation.y = player.yaw
    camera.rotation.x = player.pitch

    if (player.reloadUntil > 0 && now >= player.reloadUntil) {
      const spares = player.mags[player.slot]
      if (spares.length) {
        const best = spares.indexOf(Math.max(...spares))
        player.ammo[player.slot] = spares.splice(best, 1)[0]
      }
      player.reloadUntil = 0
      pushHud()
    }

    if (!healing && firing && now >= player.nextShot) {
      if (WEAPONS[player.slot].melee) melee(now)
      else if (WEAPONS[player.slot].auto) shoot(now)
    }

    const gm = gunModels[player.slot]
    if (gm) {
      const reloading = player.reloadUntil > 0
      const reloadT = reloading ? 1 - (player.reloadUntil - now) / WEAPONS[player.slot].reload : 0
      const dip = reloading ? Math.sin(Math.max(0, Math.min(1, reloadT)) * Math.PI) : 0
      const swing = player.swingAt > 0 ? Math.max(0, 1 - (now - player.swingAt) / 0.3) : 0
      const swingPulse = Math.sin(swing * Math.PI)
      const isKnife = player.slot === 'knife'
      player.recoil = Math.max(0, player.recoil - dt * 3.5)
      const b = gm.base
      const r = gm.baseRot
      gm.root.position.set(
        b.x,
        b.y - dip * 0.18,
        b.z + player.recoil * 0.05 - (isKnife ? swingPulse * 0.24 : 0),
      )
      gm.root.rotation.set(
        r.x - player.recoil * 0.22 + dip * 0.8 - (isKnife ? swingPulse * 0.12 : swingPulse * 1.1),
        r.y,
        r.z + dip * 0.3,
      )
    }
    for (const key of Object.keys(gunModels)) {
      gunModels[key].flash.visible = key === player.slot && now < player.muzzleUntil
    }
  }

  // ---------- HUD ----------
  function pushHud() {
    const def = WEAPONS[player.slot]
    const rarity = player[player.slot]?.rarity
    const slotInfo = (slot, key) => {
      if (slot === 'knife') {
        return {
          slot,
          key,
          name: WEAPONS.knife.name,
          rarity: null,
          color: '#aab6c8',
          ammo: null,
          mag: null,
          mags: 0,
          magClass: '',
          active: player.slot === slot,
        }
      }
      const r = player[slot].rarity
      const mags = 1 + player.mags[slot].length
      const magClass = mags >= 4 ? 'green' : mags === 3 ? 'yellow' : mags === 2 ? 'orange' : 'red'
      return {
        slot,
        key,
        name: WEAPONS[slot].name,
        rarity: RARITIES[r].name,
        color: RARITIES[r].color,
        ammo: player.ammo[slot],
        mag: WEAPONS[slot].mag,
        mags,
        magClass,
        active: player.slot === slot,
      }
    }
    const items = []
    if (player.rifle.rarity) items.push(slotInfo('rifle', 1))
    if (player.pistol.rarity) items.push(slotInfo('pistol', 2))
    items.push(slotInfo('knife', 3))
    onHud?.({
      hp: Math.ceil(player.hp),
      maxHp: PLAYER.hp,
      heals: player.heals,
      kills: player.kills,
      alive: bots.filter((b) => b.alive).length,
      weapon: def.name,
      rarity: rarity ? RARITIES[rarity].name : null,
      rarityColor: rarity ? RARITIES[rarity].color : '#aab6c8',
      ammo: player.ammo[player.slot] ?? '—',
      mag: def.mag ?? '—',
      reloading: player.reloadUntil > 0,
      healing: player.healRemaining > 0,
      healProgress: player.healRemaining > 0 ? 1 - player.healRemaining / player.healTotal : 0,
      buff: player.buffActive,
      buffTime: Math.max(0, player.buffUntil - performance.now() / 1000),
      inventory: items,
      minimap: {
        player: [(player.pos.x + HALF) / (HALF * 2), (player.pos.z + HALF) / (HALF * 2)],
        yaw: player.yaw,
        bots: bots
          .filter((b) => b.alive)
          .map((b) => [
            (b.group.position.x + HALF) / (HALF * 2),
            (b.group.position.z + HALF) / (HALF * 2),
          ]),
      },
      freeLook: freeLookMode && !locked,
      elapsed,
    })
  }

  // ---------- bucle ----------
  let lastFrame = performance.now()
  let raf = 0

  function frame() {
    raf = requestAnimationFrame(frame)
    const t = performance.now()
    const dt = Math.min((t - lastFrame) / 1000, 0.1)
    lastFrame = t
    const now = t / 1000
    updateWeather(dt, now)

    if (!started) {
      const a = now * 0.1
      camera.position.set(Math.cos(a) * 62, 34, Math.sin(a) * 62)
      camera.lookAt(0, 4, 0)
      for (const bot of bots) updateBotIdle(bot, dt)
    } else if (!paused && running) {
      elapsed += dt
      if (!locked && !freeLookMode && performance.now() - lockAttemptAt > 1200) {
        freeLookMode = true
        pushHud()
      }
      updatePlayer(dt, now)
      for (const bot of bots) {
        updateBot(bot, dt, now)
        if (bot.hitAura.visible && now > bot.hitUntil) bot.hitAura.visible = false
      }
      updateCorpses(dt)
      updateLoot(dt, now)
      updateFakeBattles(dt)
      updateFx(dt)
      hudClock += dt
      if (hudClock > 0.1) {
        hudClock = 0
        pushHud()
      }
    }

    renderer.render(scene, camera)
  }

  let idlePhase = 0
  function updateBotIdle(bot, dt) {
    idlePhase += dt
    if (bot.legL) bot.legL.rotation.x = Math.sin(idlePhase * 2 + bot.walkPhase) * 0.05
    if (bot.legR) bot.legR.rotation.x = -Math.sin(idlePhase * 2 + bot.walkPhase) * 0.05
  }

  function updateFx(dt) {
    for (let i = tracers.length - 1; i >= 0; i--) {
      tracers[i].ttl -= dt
      if (tracers[i].ttl <= 0) {
        scene.remove(tracers[i].line)
        tracers[i].line.geometry.dispose()
        tracers[i].line.material.dispose()
        tracers.splice(i, 1)
      }
    }
  }

  function begin() {
    if (started) return
    started = true
    paused = false
    gunRig.visible = true
    try {
      audio = new (window.AudioContext || window.webkitAudioContext)()
      audio.resume?.()
    } catch {
      audio = null
    }
    onPause?.(false)
    requestLock()
    applyCursor()
    pushHud()
  }

  pushHud()
  frame()

  return {
    begin,
    resume,
    requestLock,
    dispose() {
      running = false
      cancelAnimationFrame(raf)
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('keyup', onKeyUp)
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
      document.removeEventListener('pointerlockchange', onLockChange)
      document.removeEventListener('pointerlockerror', onLockError)
      window.removeEventListener('resize', onResize)
      renderer.domElement.removeEventListener('mousedown', onMouseDown)
      renderer.domElement.removeEventListener('click', onCanvasClick)
      if (document.pointerLockElement) document.exitPointerLock()
      audio?.close?.()
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}
