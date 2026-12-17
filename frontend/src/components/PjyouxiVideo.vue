<template>
  <div class="pjyouxi-video-container">
    <video ref="pjyouxiVideo" class="pjyouxi-video" autoplay @ended="handleVideoEnd">
      <source src="/video/2-1-1.mp4" type="video/mp4">
      您的浏览器不支持视频播放。
    </video>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';

const router = useRouter();
const pjyouxiVideo = ref<HTMLVideoElement | null>(null);

const handleVideoEnd = () => {
  router.push('/zhuanchan');
};

onMounted(() => {
  if (pjyouxiVideo.value) {
    pjyouxiVideo.value.play().catch(error => {
      console.error('视频播放失败:', error);
      // 如果自动播放失败，手动触发跳转到主页面
      setTimeout(() => {
        router.push('/zhuanchan');
      }, 1000);
    });
  }
});
</script>

<style scoped>
.pjyouxi-video-container {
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

.pjyouxi-video {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>