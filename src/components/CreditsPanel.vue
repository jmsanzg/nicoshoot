<script setup>
defineEmits(['back'])
</script>

<template>
  <div class="screen">
    <section class="panel framed">
      <h2>Créditos</h2>
      <p class="sub">El equipo detrás de NicoShoot</p>

      <div class="credits-body">
        <div>
          <strong>Creador</strong>
          <span>Nicolas Sanz</span>
        </div>
        <div>
          <strong>Con la ayuda de</strong>
          <span>Josemiguel Sanz</span>
        </div>
      </div>

      <div class="panel-actions">
        <button class="btn small" @click="$emit('back')">Volver</button>
      </div>
    </section>
  </div>
</template>
