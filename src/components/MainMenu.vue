<script setup>
import MenuBackground from './MenuBackground.vue'

defineEmits(['play', 'credits', 'weapons', 'character', 'weather'])
</script>

<template>
  <div class="screen">
    <MenuBackground />

    <h1 class="logo">NICO<span>SHOOT</span><small>BATTLE ARENA</small></h1>

    <button class="btn primary menu-play" @click="$emit('play')">Jugar</button>
    <button class="btn menu-credits" @click="$emit('credits')">Créditos</button>

    <button class="square-btn weather" @click="$emit('weather')">
      <span class="icon">🌦️</span>
      <span>Clima</span>
    </button>
    <button class="square-btn weapons" @click="$emit('weapons')">
      <span class="icon">🔫</span>
      <span>Armas</span>
    </button>
    <button class="square-btn character" @click="$emit('character')">
      <span class="icon">🧍</span>
      <span>Personaje</span>
    </button>
  </div>
</template>
