<script setup>
import { ref } from 'vue'
import MainMenu from './components/MainMenu.vue'
import CreditsPanel from './components/CreditsPanel.vue'
import WeaponsPanel from './components/WeaponsPanel.vue'
import CharacterPanel from './components/CharacterPanel.vue'
import WeatherPanel from './components/WeatherPanel.vue'
import GameView from './components/GameView.vue'

const screen = ref('menu')
const gameKey = ref(0)

function play() {
  gameKey.value++
  screen.value = 'game'
}
</script>

<template>
  <MainMenu
    v-if="screen === 'menu'"
    @play="play"
    @credits="screen = 'credits'"
    @weapons="screen = 'weapons'"
    @weather="screen = 'weather'"
    @character="screen = 'character'"
  />
  <CreditsPanel v-else-if="screen === 'credits'" @back="screen = 'menu'" />
  <WeaponsPanel v-else-if="screen === 'weapons'" @back="screen = 'menu'" />
  <WeatherPanel v-else-if="screen === 'weather'" @back="screen = 'menu'" />
  <CharacterPanel v-else-if="screen === 'character'" @back="screen = 'menu'" />
  <GameView
    v-else-if="screen === 'game'"
    :key="gameKey"
    @exit="screen = 'menu'"
    @restart="play"
  />
</template>
