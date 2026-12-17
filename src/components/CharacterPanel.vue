<script setup>
import { PLAYER } from '../game/config'
import { settings } from '../store'

defineEmits(['back'])
</script>

<template>
  <div class="screen">
    <section class="panel">
      <h2>Customizar jugador</h2>
      <p class="sub">Tu aspecto y tus estadísticas de combate.</p>

      <div class="char-grid">
        <div class="preview">
          <svg viewBox="0 0 160 260" aria-label="Vista previa del personaje">
            <ellipse cx="80" cy="250" rx="42" ry="6" fill="rgba(0,0,0,.35)" />
            <rect x="51" y="236" width="26" height="14" rx="4" fill="#1b1f27" />
            <rect x="83" y="236" width="26" height="14" rx="4" fill="#1b1f27" />
            <rect x="55" y="164" width="22" height="78" rx="6" :fill="settings.character.pants" />
            <rect x="83" y="164" width="22" height="78" rx="6" :fill="settings.character.pants" />
            <rect x="30" y="104" width="16" height="62" rx="8" :fill="settings.character.shirt" />
            <rect x="114" y="104" width="16" height="62" rx="8" :fill="settings.character.shirt" />
            <rect x="46" y="100" width="68" height="76" rx="14" :fill="settings.character.shirt" />
            <rect x="70" y="88" width="20" height="16" rx="5" :fill="settings.character.skin" />
            <circle cx="80" cy="68" r="30" :fill="settings.character.skin" />
            <circle cx="52" cy="70" r="6" :fill="settings.character.skin" />
            <circle cx="108" cy="70" r="6" :fill="settings.character.skin" />
            <path
              d="M50 68a30 30 0 0 1 60 0c0-28-12-42-30-42S50 40 50 68z"
              :fill="settings.character.hair"
            />
            <circle cx="70" cy="69" r="3.2" fill="#1b1b1b" />
            <circle cx="90" cy="69" r="3.2" fill="#1b1b1b" />
            <path d="M72 82q8 6 16 0" stroke="rgba(0,0,0,.45)" stroke-width="2.5" fill="none" stroke-linecap="round" />
          </svg>
        </div>

        <div>
          <div class="stat-card">
            <h3>Colores</h3>
            <div class="color-row">
              <span>Pelo</span>
              <input v-model="settings.character.hair" type="color" />
            </div>
            <div class="color-row">
              <span>Tono de piel</span>
              <input v-model="settings.character.skin" type="color" />
            </div>
            <div class="color-row">
              <span>Camiseta</span>
              <input v-model="settings.character.shirt" type="color" />
            </div>
            <div class="color-row">
              <span>Pantalones</span>
              <input v-model="settings.character.pants" type="color" />
            </div>
          </div>

          <div class="stat-card" style="margin-top: 18px">
            <h3>Estadísticas del jugador</h3>
            <div class="stat-row"><span>Vida</span><b>{{ PLAYER.hp }}</b></div>
            <div class="stat-row"><span>Velocidad</span><b>{{ PLAYER.speed }} bloques / segundo</b></div>
            <div class="stat-row"><span>Con cuchillo</span><b>{{ PLAYER.speed + 0.5 }} bloques / segundo</b></div>
            <div class="stat-row"><span>Curación pasiva</span><b>{{ PLAYER.regen }} punto / segundo</b></div>
            <div class="stat-row"><span>Curación con curas</span><b>+{{ PLAYER.heal }} puntos</b></div>
          </div>
        </div>
      </div>

      <div class="panel-actions">
        <button class="btn small" @click="$emit('back')">Volver</button>
      </div>
    </section>
  </div>
</template>
