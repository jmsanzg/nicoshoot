<script setup>
import { computed, ref } from 'vue'
import { RARITIES, RARITY_ORDER, WEAPONS } from '../game/config'
import { settings } from '../store'

defineEmits(['back'])

const tab = ref('rifle')
const tabs = [
  { id: 'rifle', label: 'Fusil' },
  { id: 'pistol', label: 'Pistola' },
  { id: 'knife', label: 'Cuchillo' },
]

const def = computed(() => WEAPONS[tab.value])
const damageByRarity = computed(() =>
  RARITY_ORDER.filter((r) => tab.value !== 'knife').map((r) => ({
    key: r,
    name: RARITIES[r].name,
    color: RARITIES[r].color,
    damage: Math.round(def.value.damage * RARITIES[r].mult),
  })),
)
</script>

<template>
  <div class="screen">
    <section class="panel">
      <h2>Customizar armas</h2>
      <p class="sub">Estadísticas base y color de cada arma. El color se aplica en partida.</p>

      <div class="tabs">
        <button
          v-for="t in tabs"
          :key="t.id"
          class="tab"
          :class="{ on: tab === t.id }"
          @click="tab = t.id"
        >
          {{ t.label }}
        </button>
      </div>

      <div class="weapon-grid">
        <div class="stat-card">
          <h3>Estadísticas · {{ def.name }} común</h3>

          <template v-if="tab === 'knife'">
            <div class="stat-row"><span>Daño cuerpo a cuerpo</span><b>{{ def.damage }}</b></div>
            <div class="stat-row"><span>Velocidad de ataque</span><b>{{ def.fire }}s</b></div>
            <div class="stat-row"><span>Alcance</span><b>{{ def.range }} bloques</b></div>
            <div class="stat-row"><span>Balas y recarga</span><b>No tiene</b></div>
            <p class="sub" style="margin: 14px 0 0">
              Sin rarezas. Al terminar el ataque vuelve a atacar mientras mantengas el clic.
            </p>
          </template>

          <template v-else>
            <div class="stat-row"><span>Daño a 15 bloques</span><b>{{ def.damage }}</b></div>
            <div class="stat-row"><span>Velocidad de disparo</span><b>{{ def.fire }}s</b></div>
            <div class="stat-row"><span>Velocidad de recarga</span><b>{{ def.reload }}s</b></div>
            <div class="stat-row"><span>Balas en el cargador</span><b>{{ def.mag }}</b></div>
            <div class="stat-row"><span>Alcance máximo</span><b>{{ def.range }} bloques</b></div>
            <p v-if="tab === 'pistol'" class="sub" style="margin: 12px 0 0">
              Dispara un tiro por cada clic, no en automático.
            </p>

            <h3 style="margin-top: 20px">Daño según rareza (+20% cada una)</h3>
            <div class="rarity-list">
              <div v-for="r in damageByRarity" :key="r.key" class="rarity-line">
                <span><i class="dot" :style="{ background: r.color }" />{{ r.name }}</span>
                <b>{{ r.damage }}</b>
              </div>
            </div>
          </template>
        </div>

        <div class="paint-card">
          <h3>Color del arma</h3>
          <div class="color-row">
            <span>{{ def.name }}</span>
            <input v-model="settings.weapons[tab].color" type="color" />
          </div>
          <p class="sub" style="margin-top: 16px">
            Cada arma guarda su propio color. La franja lateral del arma muestra la rareza que
            lleves en partida.
          </p>
        </div>
      </div>

      <div class="panel-actions">
        <button class="btn small" @click="$emit('back')">Volver</button>
      </div>
    </section>
  </div>
</template>
