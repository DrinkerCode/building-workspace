<template>
  <div class="intro-video-container">
    <SkipHint />
    <video ref="introVideo" class="intro-video" autoplay @ended="handleIntroEnd">
      <source src="/video/片头.mp4" type="video/mp4">
      您的浏览器不支持视频播放。
    </video>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue';
import { useRouter } from 'vue-router';
import SkipHint from './SkipHint.vue';

const router = useRouter();
const introVideo = ref<HTMLVideoElement | null>(null);

const handleIntroEnd = () => {
  router.push('/zhuanchan');
};

// 空格跳过片头
const onKeyDown = (e: KeyboardEvent) => {
  if (e.code === 'Space') {
    e.preventDefault();
    router.push('/zhuanchan');
  }
};
window.addEventListener('keydown', onKeyDown);

onMounted(() => {
  if (introVideo.value) {
    introVideo.value.play().catch(error => {
      console.error('视频播放失败:', error);
      // 如果自动播放失败，手动触发跳转到主页面
      setTimeout(() => {
        router.push('/zhuanchan');
      }, 1000);
    });
  }
});
// 添加 onUnmounted 钩子，确保视频元素被正确销毁
onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
  if (introVideo.value) {
    introVideo.value.pause();
    introVideo.value.src = '';
  }
});
</script>

<style scoped>
.intro-video-container {
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  height: 100vh;
  overflow: hidden;
  background-color: black;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 9999;
}

.intro-video {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
