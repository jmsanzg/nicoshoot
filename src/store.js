import { reactive, watch } from 'vue'

const KEY = 'nicoshoot-settings'

const defaults = {
  weather: 'sunny',
  weapons: {
    rifle: { color: '#5b6472' },
    pistol: { color: '#5b6472' },
    knife: { color: '#9aa4b2' },
  },
  character: {
    hair: '#3b2a20',
    skin: '#e0b090',
    shirt: '#3b82f6',
    pants: '#22303f',
  },
}

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}')
    return {
      weather: saved.weather ?? defaults.weather,
      weapons: {
        rifle: { ...defaults.weapons.rifle, ...saved.weapons?.rifle },
        pistol: { ...defaults.weapons.pistol, ...saved.weapons?.pistol },
        knife: { ...defaults.weapons.knife, ...saved.weapons?.knife },
      },
      character: { ...defaults.character, ...saved.character },
    }
  } catch {
    return structuredClone(defaults)
  }
}

export const settings = reactive(load())

watch(settings, (v) => localStorage.setItem(KEY, JSON.stringify(v)), { deep: true })
