// Reglas del juego en un único sitio: armas, rarezas y estadísticas del jugador.
export const RARITY_ORDER = ['common', 'rare', 'epic']

export const RARITIES = {
  common: { name: 'Común', color: '#aab6c8', step: 0, mult: 1 },
  rare: { name: 'Raro', color: '#3b9dff', step: 1, mult: 1.2 },
  epic: { name: 'Épico', color: '#b44bff', step: 2, mult: 1.4 },
}

export const WEAPONS = {
  rifle: { name: 'Fusil', damage: 20, fire: 0.25, reload: 1.2, mag: 10, range: 100, auto: true },
  pistol: { name: 'Pistola', damage: 10, fire: 0.1, reload: 1, mag: 15, range: 80, auto: false },
  knife: { name: 'Cuchillo', damage: 30, fire: 1.5, range: 2.2, melee: true },
}

export const PLAYER = { hp: 125, speed: 3, regen: 1, heal: 30 }

export const BOT_COUNT = 19
export const MAP_SIZE = 200

export const BOT_NAMES = [
  'Vega', 'Kraken', 'Turbo', 'Menta', 'Zorro', 'Panda', 'Neón', 'Rayo', 'Tango', 'Fuego',
  'Lobo', 'Pixel', 'Onda', 'Tigre', 'Sombra', 'Chispa', 'Ciclón', 'Mango', 'Duna',
]
