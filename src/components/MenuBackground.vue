<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const host = ref(null)
const RARITY_TINT = {
  common: { gun: '#6d7480', glow: '#dfe7f2', emissive: '#1a1f28' },
  rare: { gun: '#4f86c6', glow: '#3b9dff', emissive: '#0a2f5a' },
  epic: { gun: '#a86be0', glow: '#b44bff', emissive: '#2b0a4a' },
}

let renderer = null
let scene = null
let camera = null
let raf = 0
let disposed = false
let last = 0
let items = []
let onResize = null

function pickRarity() {
  const r = Math.random()
  return r < 0.4 ? 'common' : r < 0.75 ? 'rare' : 'epic'
}

function glowTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  g.addColorStop(0, 'rgba(255,255,255,0.95)')
  g.addColorStop(0.35, 'rgba(255,255,255,0.4)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function tintWeapon(root, rarity) {
  const tint = RARITY_TINT[rarity]
  root.traverse((o) => {
    if (!o.isMesh) return
    const n = o.material?.name || ''
    if (n.startsWith('Skin') || n.startsWith('Shirt')) {
      o.visible = false
      return
    }
    o.material = o.material.clone()
    o.material.color.set(tint.gun)
    o.material.roughness = 0.35
    o.material.metalness = 0.65
    if (rarity !== 'common') {
      o.material.emissive = new THREE.Color(tint.emissive)
      o.material.emissiveIntensity = 0.5
    }
    o.castShadow = false
    o.receiveShadow = false
  })
}

function makeItem(template, glowTex, index) {
  const root = template.clone(true)
  const rarity = pickRarity()
  tintWeapon(root, rarity)
  root.scale.setScalar(1.5 + Math.random() * 0.9)

  const group = new THREE.Group()
  group.add(root)

  const glowMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: RARITY_TINT[rarity].glow,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const glow = new THREE.Sprite(glowMat)
  glow.scale.set(2.6, 2.6, 1)
  glow.position.z = -0.15
  group.add(glow)

  const side = index % 2 === 0 ? -1 : 1
  group.position.set(side * (7 + Math.random() * 4), -2.8 + Math.random() * 5.6, -1.6 - Math.random() * 3.4)
  group.rotation.set(Math.random() * 0.5 - 0.25, Math.random() * Math.PI, Math.random() * 0.5 - 0.25)
  scene.add(group)

  return {
    group,
    root,
    glow,
    rarity,
    vx: -side * (0.55 + Math.random() * 0.9),
    spin: 0.35 + Math.random() * 0.8,
    phase: Math.random() * 6,
    baseY: group.position.y,
  }
}

function animate() {
  if (disposed) return
  raf = requestAnimationFrame(animate)
  const t = performance.now()
  const dt = Math.min((t - last) / 1000, 0.05)
  last = t

  for (const it of items) {
    it.group.position.x += it.vx * dt
    it.group.position.y = it.baseY + Math.sin(t * 0.001 + it.phase) * 0.35
    it.group.rotation.y += it.spin * dt
    it.group.rotation.z = Math.sin(t * 0.0007 + it.phase) * 0.22

    if (it.group.position.x < -10 || it.group.position.x > 10) {
      const side = it.vx > 0 ? -1 : 1
      it.group.position.x = side * (8 + Math.random() * 3)
      it.group.position.z = -1.6 - Math.random() * 3.4
      it.baseY = -2.8 + Math.random() * 5.6
      const rarity = pickRarity()
      if (rarity !== it.rarity) {
        it.rarity = rarity
        tintWeapon(it.root, rarity)
        it.glow.material.color.set(RARITY_TINT[rarity].glow)
      }
    }
  }

  renderer.render(scene, camera)
}

onMounted(async () => {
  const el = host.value
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))
  renderer.setSize(el.clientWidth, el.clientHeight)
  renderer.setClearColor(0x000000, 0)
  el.appendChild(renderer.domElement)

  scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(50, el.clientWidth / el.clientHeight, 0.1, 60)
  camera.position.set(0, 0, 6)
  scene.add(new THREE.HemisphereLight(0xa8cdf0, 0x2a1f3a, 1.5))
  const sun = new THREE.DirectionalLight(0xfff2d8, 2.2)
  sun.position.set(3, 5, 6)
  scene.add(sun)

  onResize = () => {
    if (!renderer) return
    const w = el.clientWidth || innerWidth
    const h = el.clientHeight || innerHeight
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setSize(w, h)
  }
  window.addEventListener('resize', onResize)

  try {
    const loader = new GLTFLoader()
    const base = import.meta.env.BASE_URL
    const [rifle, pistol] = await Promise.all([
      loader.loadAsync(`${base}models/rifle.glb`),
      loader.loadAsync(`${base}models/pistol.glb`),
    ])
    if (disposed) return
    const glowTex = glowTexture()
    items = Array.from({ length: 7 }, (_, i) => makeItem(i < 4 ? rifle.scene : pistol.scene, glowTex, i))
    last = performance.now()
    animate()
  } catch (e) {
    console.error('No se pudieron cargar las armas del menú', e)
  }
})

onBeforeUnmount(() => {
  disposed = true
  cancelAnimationFrame(raf)
  window.removeEventListener('resize', onResize)
  if (renderer) {
    renderer.dispose()
    renderer.domElement.remove()
    renderer = null
  }
})
</script>

<template>
  <div ref="host" class="menu-bg" />
</template>
