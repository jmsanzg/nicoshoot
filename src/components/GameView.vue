<script setup>
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { BOT_NAMES } from '../game/config'
import { startGame } from '../game/engine'
import { terrainHeight } from '../game/terrain'
import { getWeather } from '../game/weather'
import { settings } from '../store'

const emit = defineEmits(['exit', 'restart'])

const weather = getWeather(settings.weather)
const host = ref(null)
const minimapCanvas = ref(null)
const started = ref(false)
const lightning = ref(0)
const ready = ref(false)
const overlay = ref('lobby')
const result = ref(null)
const feed = ref([])
const flash = ref(0)
const error = ref('')
const hud = reactive({
  hp: 125,
  maxHp: 125,
  heals: 2,
  kills: 0,
  alive: BOT_NAMES.length,
  weapon: 'Fusil',
  rarity: 'Común',
  rarityColor: '#aab6c8',
  ammo: 10,
  mag: 10,
  reloading: false,
  healing: false,
  healProgress: 0,
  buff: false,
  buffTime: 0,
  inventory: [],
  minimap: null,
})

let game = null
let feedId = 0
const timers = []
let minimapBase = null

function buildMinimapBase(size) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d')
  const steps = 60
  const cell = size / steps
  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < steps; j++) {
      const x = -100 + (i + 0.5) * (200 / steps)
      const z = -100 + (j + 0.5) * (200 / steps)
      const h = terrainHeight(x, z)
      const t = Math.max(0, Math.min(1, (h + 2) / 13))
      const r = Math.round(36 + t * 72)
      const g = Math.round(70 + t * 78)
      const b = Math.round(44 + t * 34)
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.5)`
      ctx.fillRect(i * cell, j * cell, cell + 1, cell + 1)
    }
  }
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.2, size / 2, size / 2, size * 0.72)
  grad.addColorStop(0, 'rgba(0,0,0,0)')
  grad.addColorStop(1, 'rgba(0,0,0,0.3)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = 'rgba(255,255,255,0.72)'
  ctx.font = 'bold 17px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('N', size / 2, 21)
  return c
}

function drawMinimap(data) {
  const canvas = minimapCanvas.value
  if (!canvas || !data) return
  const s = canvas.width
  if (!minimapBase) minimapBase = buildMinimapBase(s)
  const ctx = canvas.getContext('2d')
  const pad = 10
  const toPx = (nx, nz) => [pad + nx * (s - pad * 2), pad + nz * (s - pad * 2)]

  ctx.clearRect(0, 0, s, s)
  ctx.drawImage(minimapBase, 0, 0)

  // Torre central
  const towerPx = pad + 0.5 * (s - pad * 2)
  ctx.fillStyle = 'rgba(230, 238, 248, 0.35)'
  ctx.fillRect(towerPx - 4, towerPx - 4, 8, 8)

  const [px, py] = toPx(data.player[0], data.player[1])

  // Cono de visión del jugador.
  ctx.save()
  ctx.translate(px, py)
  ctx.rotate(-data.yaw)
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.arc(0, 0, 62, -Math.PI / 2 - 0.52, -Math.PI / 2 + 0.52)
  ctx.closePath()
  ctx.fillStyle = 'rgba(255, 219, 80, 0.16)'
  ctx.fill()
  ctx.restore()

  // Enemigos vivos.
  for (const b of data.bots) {
    const [x, y] = toPx(b[0], b[1])
    ctx.beginPath()
    ctx.arc(x, y, 4.4, 0, Math.PI * 2)
    ctx.fillStyle = '#ff5555'
    ctx.fill()
    ctx.lineWidth = 1.6
    ctx.strokeStyle = 'rgba(0,0,0,0.75)'
    ctx.stroke()
  }

  // Jugador.
  ctx.save()
  ctx.translate(px, py)
  ctx.rotate(-data.yaw)
  ctx.beginPath()
  ctx.moveTo(0, -9)
  ctx.lineTo(5.5, 7)
  ctx.lineTo(0, 4)
  ctx.lineTo(-5.5, 7)
  ctx.closePath()
  ctx.fillStyle = '#ffd93d'
  ctx.fill()
  ctx.lineWidth = 1.8
  ctx.strokeStyle = 'rgba(10,12,20,0.9)'
  ctx.stroke()
  ctx.restore()
}

function pushFeed(text, color = '#c9d4e2') {
  const id = ++feedId
  feed.value = [...feed.value.slice(-4), { id, text, color }]
  timers.push(setTimeout(() => {
    feed.value = feed.value.filter((f) => f.id !== id)
  }, 4000))
}

function handlePause(pausedNow) {
  if (pausedNow) {
    if (started.value && overlay.value !== 'over') overlay.value = 'paused'
  } else if (overlay.value === 'paused') {
    overlay.value = null
  }
}

onMounted(async () => {
  try {
    game = await startGame(host.value, {
      weather: settings.weather,
      colors: {
        rifle: settings.weapons.rifle.color,
        pistol: settings.weapons.pistol.color,
        knife: settings.weapons.knife.color,
        skin: settings.character.skin,
        shirt: settings.character.shirt,
      },
      onHud: (data) => {
        Object.assign(hud, data)
        if (data.minimap) drawMinimap(data.minimap)
      },
      onFeed: pushFeed,
      onPause: handlePause,
      onDamage: () => {
        flash.value++
      },
      onLightning: () => {
        lightning.value++
      },
      onEnd: (res, stats) => {
        result.value = { res, kills: stats.kills }
        overlay.value = 'over'
      },
    })
    ready.value = true
  } catch (e) {
    console.error(e)
    error.value = 'No se ha podido iniciar el motor 3D. Comprueba que tu navegador tenga WebGL activado.'
  }
})

function begin() {
  if (!game) return
  started.value = true
  overlay.value = null
  game.begin()
}

function resume() {
  game?.resume()
}

onBeforeUnmount(() => {
  timers.forEach(clearTimeout)
  game?.dispose()
  game = null
})
</script>

<template>
  <div class="game">
    <div ref="host" class="game-canvas" />

    <div v-if="started" class="hud">
      <canvas ref="minimapCanvas" class="minimap" width="344" height="344" />
      <div v-if="lightning" :key="lightning" class="lightning-flash" />
      <div class="crosshair"><span /></div>

      <div v-if="flash" :key="flash" class="hurt" />

      <div class="hp">
        <div class="hp-head">
          <span class="hp-name">Vida</span>
          <span class="hp-num">{{ hud.hp }} / {{ hud.maxHp }}</span>
        </div>
        <div class="bar" :class="{ low: hud.hp <= 40 }">
          <i :style="{ width: `${(hud.hp / hud.maxHp) * 100}%` }" />
        </div>
        <div class="hp-foot">
          <span class="hp-key" :class="{ dim: !hud.heals }">E</span>
          <span class="hp-pills">
            <span v-for="n in hud.heals" :key="n" class="pill" />
            <span v-if="!hud.heals" class="hp-empty">Sin curas</span>
          </span>
          <span v-if="hud.heals" class="hp-heal">CURAR +30</span>
        </div>
      </div>

      <div class="topleft-feed">
        <div v-for="f in feed" :key="f.id" class="feed-line" :style="{ color: f.color }">
          {{ f.text }}
        </div>
      </div>

      <div class="topright">
        <div class="alive">{{ hud.alive }} RIVALES</div>
        <div class="kills">
          {{ hud.kills }}
          <small>BAJAS</small>
        </div>
      </div>

      <div class="inventory">
        <div
          v-for="it in hud.inventory"
          :key="it.slot"
          class="inv-slot"
          :class="{ active: it.active, buffed: it.active && hud.buff }"
          :style="{ '--aura': it.color }"
        >
          <span class="inv-key">{{ it.key }}</span>
          <div class="inv-body">
            <div class="inv-top">
              <span class="inv-name">{{ it.name }}</span>
              <span v-if="it.ammo !== null" class="inv-ammo">
                {{ it.active && hud.reloading ? '…' : it.ammo }}<small>/{{ it.mag }}</small>
              </span>
              <span v-else class="inv-ammo">—</span>
            </div>
            <div class="inv-bottom">
              <span class="inv-rarity">{{ it.rarity || '—' }}</span>
              <span v-if="it.active && hud.buff" class="inv-buff">x2 · {{ Math.ceil(hud.buffTime) }}s</span>
              <span v-else-if="it.active" class="inv-badge">ELEGIDA</span>
            </div>
          </div>
          <span v-if="it.mags" class="mag-wrap" :class="it.magClass">
            <span class="mag">
              <i v-for="n in 6" :key="n" :class="{ on: n <= Math.min(it.mags, 6) }" />
            </span>
            <b v-if="it.mags > 6" class="mag-count">{{ it.mags }}</b>
          </span>
        </div>
      </div>

      <div v-if="hud.healing" class="heal-progress">
        <span>ABRIENDO BOTIQUÍN…</span>
        <div class="bar"><i :style="{ width: `${hud.healProgress * 100}%` }" /></div>
      </div>

      <div v-if="hud.freeLook" class="freelook-hint">
        Ratón libre · mueve el ratón para mirar · Esc para pausar
      </div>
    </div>

    <div v-if="overlay === 'lobby'" class="overlay">
      <div class="card">
        <template v-if="error">
          <h2>Error</h2>
          <p class="lead">{{ error }}</p>
          <div class="actions">
            <button class="btn small" @click="emit('exit')">Volver al menú</button>
          </div>
        </template>

        <template v-else>
          <h2>Sala de espera</h2>
          <p class="lead">
            20 de 20 jugadores · mapa de 200 × 200 · {{ weather.icon }} {{ weather.name }} ·
            empiezas solo con el cuchillo
          </p>

          <div class="lobby-list">
            <div class="you">Tú</div>
            <div v-for="n in BOT_NAMES" :key="n">{{ n }}</div>
          </div>

          <div class="controls-row">
            <span><b>WASD</b> moverte</span>
            <span><b>Ratón</b> apuntar</span>
            <span><b>Clic</b> disparar</span>
            <span><b>R</b> recargar</span>
            <span><b>E</b> curarte</span>
            <span><b>1 · 2 · 3</b> cambiar arma</span>
          </div>

          <div class="actions">
            <button class="btn primary" :disabled="!ready" @click="begin">
              {{ ready ? 'Empezar partida' : 'Cargando…' }}
            </button>
            <button class="btn small ghost" @click="emit('exit')">Volver al menú</button>
          </div>
        </template>
      </div>
    </div>

    <div v-if="overlay === 'paused'" class="overlay">
      <div class="card">
        <h2>Pausa</h2>
        <p class="lead">
          Pulsa Continuar{{ hud.freeLook ? ' (o Esc)' : '' }} para volver al combate.
        </p>
        <div class="actions">
          <button class="btn primary small" @click="resume">Continuar</button>
          <button class="btn small ghost" @click="emit('exit')">Salir al menú</button>
        </div>
        <div class="controls-row">
          <span><b>Flechas del ratón</b> apuntar</span>
          <span><b>Esc</b> pausar</span>
          <span><b>E</b> curarte</span>
        </div>
      </div>
    </div>

    <div v-if="overlay === 'over' && result" class="overlay">
      <div class="card">
        <h2>Fin de la partida</h2>
        <div class="big" :class="result.res === 'victory' ? 'win' : 'lose'">
          {{ result.res === 'victory' ? 'HAS GANADO' : 'HAS CAÍDO' }}
        </div>
        <p class="statline">
          <b>{{ result.kills }}</b> bajas · <b>{{ hud.alive }}</b> rivales en pie
        </p>
        <div class="actions">
          <button class="btn primary small" @click="emit('restart')">Jugar otra vez</button>
          <button class="btn small ghost" @click="emit('exit')">Menú principal</button>
        </div>
      </div>
    </div>
  </div>
</template>
