<script setup>
import { WEATHERS, WEATHER_KEYS } from '../game/weather'
import { settings } from '../store'

defineEmits(['back'])
</script>

<template>
  <div class="screen">
    <section class="panel">
      <h2>Configuración · Clima</h2>
      <p class="sub">Elige el clima con el que empezará la partida.</p>

      <div class="weather-grid">
        <button
          v-for="key in WEATHER_KEYS"
          :key="key"
          class="weather-card"
          :class="{ on: settings.weather === key }"
          @click="settings.weather = key"
        >
          <span class="weather-icon">{{ WEATHERS[key].icon }}</span>
          <span class="weather-name">{{ WEATHERS[key].name }}</span>
          <span class="weather-speed">{{ WEATHERS[key].speeds }}</span>
          <span class="weather-desc">{{ WEATHERS[key].desc }}</span>
        </button>
      </div>

      <div class="panel-actions">
        <button class="btn small" @click="$emit('back')">Volver</button>
      </div>
    </section>
  </div>
</template>
