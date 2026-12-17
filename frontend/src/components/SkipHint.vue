<template>
  <div class="skip-hint">
    <span class="skip-key">␣</span> 按 <span class="skip-text">空格</span> 键跳过
  </div>
</template>

<script setup lang="ts">
// 呼吸灯跳过提示：动画/关卡/视频播放期间显示
</script>

<style scoped>
.skip-hint {
  position: fixed;
  bottom: 15%;
  left: 50%;
  transform: translateX(-50%);
  padding: 12px 30px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.6);
  border: 1px solid rgba(0, 255, 136, 0.6);
  color: #00ff88;
  font-size: 16px;
  letter-spacing: 3px;
  z-index: 950;
  pointer-events: none;
  user-select: none;
  /* 游戏开场动画式闪烁（透明度 + 轻微缩放脉冲） */
  animation: breathe 1.6s ease-in-out infinite;
}

.skip-key {
  display: inline-block;
  width: 22px;
  height: 22px;
  line-height: 22px;
  text-align: center;
  border: 1px solid #00ff88;
  border-radius: 4px;
  font-size: 13px;
  margin-right: 6px;
}

.skip-text {
  color: #fff;
}

@keyframes breathe {
  0%, 100% {
    opacity: 0.3;
    transform: translateX(-50%) scale(0.96);
    box-shadow: 0 0 8px rgba(0, 255, 136, 0.2);
  }
  50% {
    opacity: 1;
    transform: translateX(-50%) scale(1.04);
    box-shadow: 0 0 30px rgba(0, 255, 136, 0.75);
  }
}
</style>