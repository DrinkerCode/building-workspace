<template>
  <div class="token-display">
    <div class="token-icon">
      <img src="/photo/1-1.png" alt="Token" class="token-image">
    </div>
    <div class="token-label">令牌</div>
    <div class="token-count">{{ tokenCount }}</div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useTokenStore } from '@/stores/token';

const tokenStore = useTokenStore();
const tokenCount = computed(() => tokenStore.tokenCount);
</script>

<style scoped>
.token-display {
  position: fixed;
  top: 20px;
  left: 50%;
  transform: translateX(-50%);
  background: #667eea;
  padding: 12px 30px;
  border-radius: 50px;
  box-shadow: 0 8px 32px rgba(102, 126, 234, 0.4);
  display: flex;
  align-items: center;
  gap: 12px;
  z-index: 10000;
  backdrop-filter: blur(10px);
  border: 2px solid rgba(255, 255, 255, 0.3);
  animation: fadeInDown 0.5s ease-out;
}

@keyframes fadeInDown {
  from {
    opacity: 0;
    transform: translateX(-50%) translateY(-20px);
  }
  to {
    opacity: 1;
    transform: translateX(-50%) translateY(0);
  }
}

.token-icon {
  animation: bounce 2s infinite;
  background: transparent;
  border: none;
}

.token-image {
  width: 32px;
  height: 32px;
  background: transparent;
  border: none;
  transform: translateY(2px);
}

.token-label {
  font-size: 20px;
  font-weight: bold;
  color: white;
  text-shadow: 2px 2px 4px rgba(0, 0, 0, 0.3);
}

@keyframes bounce {
  0%, 100% {
    transform: translateY(0);
  }
  50% {
    transform: translateY(-5px);
  }
}

.token-count {
  font-size: 24px;
  font-weight: bold;
  color: white;
  text-shadow: 2px 2px 4px rgba(0, 0, 0, 0.3);
  min-width: 30px;
  text-align: center;
}
</style>
