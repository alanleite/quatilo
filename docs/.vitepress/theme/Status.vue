<script setup>
defineProps({
  state: { type: String, required: true }
});
</script>

<template>
  <svg
    :class="['release-status', `release-status--${state.replace(' ', '-')}`]"
    viewBox="0 0 20 20"
    role="img"
    :aria-label="state"
  >
    <circle cx="10" cy="10" r="8" class="release-status__circle" />
    <path v-if="state === 'in progress'" d="M10 2a8 8 0 0 0 0 16Z" class="release-status__fill" />
    <path v-if="state === 'done'" d="m6.3 10 2.4 2.4 5-5" class="release-status__check" />
  </svg>
</template>
