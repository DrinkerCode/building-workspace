<template>
  <div v-if="visible" class="loading-overlay">
    <div class="loading-box">
      <div class="loading-title">{{ title }}</div>
      <div class="loading-bar">
        <div class="loading-fill" :style="{ width: progress + '%' }"></div>
      </div>
      <div class="loading-text">{{ progress }}%</div>
    </div>
  </div>
</template>

<script setup lang="ts">
defineProps<{
  visible: boolean;
  progress: number;
  title?: string;
}>();
</script>

<style scoped>
.loading-overlay {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.72);
  z-index: 9999;
}

.loading-box {
  width: 320px;
  padding: 28px 32px;
  border-radius: 14px;
  background: rgba(20, 24, 34, 0.92);
  border: 1px solid rgba(0, 255, 136, 0.35);
  box-shadow: 0 0 30px rgba(0, 255, 136, 0.2);
  text-align: center;
}

.loading-title {
  color: #e8e8e8;
  font-size: 16px;
  letter-spacing: 2px;
  margin-bottom: 18px;
}

.loading-bar {
  height: 8px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.12);
  overflow: hidden;
}

.loading-fill {
  height: 100%;
  border-radius: 4px;
  background: #00ff88;
  transition: width 0.25s ease;
}

.loading-text {
  margin-top: 12px;
  color: #00ff88;
  font-size: 14px;
  letter-spacing: 1px;
}
</style>