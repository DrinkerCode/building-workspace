<template>
  <div class="zhuanchan-container">
    <TokenDisplay />
    <SkipHint />

    <!-- 底部黄色盒子 -->
    <div class="yellow-box" :style="yellowStyle"></div>

    <!-- 背景图片盒子 -->
    <div class="background-box">
      <img src="/photo/1-2.png" alt="background" class="background-image">
    </div>

    <!-- 人物图片盒子 -->
    <div class="character-box" :style="characterStyle">
      <img src="/video/1-1.gif" alt="character" class="character-image">
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue';
import { useRouter } from 'vue-router';
import { useTokenStore } from '@/stores/token';
import { useSceneStore } from '@/stores/scene';
import TokenDisplay from './TokenDisplay.vue';
import SkipHint from './SkipHint.vue';

const router = useRouter();
const tokenStore = useTokenStore();
const sceneStore = useSceneStore();

/**
 * =====================================
 * 节点配置文件 (方便你随时修改)
 * =====================================
 * 原人物盒子进度:起点 12%, 终点 70% (总跨度58%)
 * 原黄色盒子进度:起点 -81vw, 终点 0vw (总跨度81vw)
 * 原动画时间: 人物3000ms, 黄色4500ms
 */
const animationNodes =[
  {
    charTargetRight: '33.5%',
    yellowTargetRight: '-57vw',
    charDuration: 1800,
    yellowDuration: 2100,
    easing: 'linear',
    delayAfter: 2000,
    nextRoute: '/zhaozhouqiao'
  },
  {
    charTargetRight: '52%',
    yellowTargetRight: '-39vw',
    charDuration: 1800,
    yellowDuration: 2100,
    easing: 'linear',
    delayAfter: 2000,
    nextRoute: '/daminggong'
  },
  {
    charTargetRight: '70%',
    yellowTargetRight: '0vw',
    charDuration: 1800,
    yellowDuration: 4500,
    easing: 'ease-out',
    delayAfter: 2000,
    nextRoute: '/dangdaiminju'
  }
];

// 初始位置定义
const initialPositions = {
  charRight: '12%',
  yellowRight: '-81vw'
};

// 状态
const currentStage = ref(0);
const characterStyle = ref({});
const yellowStyle = ref({});

// 执行动画逻辑
const executeStageAnimation = () => {
  const node = animationNodes[currentStage.value];

  //  增加判断：如果 node 是 undefined，直接返回，解决 TS 报错
  if (!node) return;

  // 1. 设置动画目标和过渡效果
  characterStyle.value = {
    right: node.charTargetRight,
    transition: `right ${node.charDuration}ms ${node.easing}`
  };

  yellowStyle.value = {
    right: node.yellowTargetRight,
    transition: `right ${node.yellowDuration}ms ${node.easing}`
  };

  // 2. 计算当前阶段最长的动画时间
  const maxAnimTime = Math.max(node.charDuration, node.yellowDuration);

  // 3. 动画完成后的逻辑 (等待动画结束 -> 延迟2秒 -> 跳转)
  setTimeout(() => {
    setTimeout(() => {
      // 记录进度到下个阶段
      sessionStorage.setItem('zhuanchan_stage', (currentStage.value + 1).toString());
      // 路由跳转
      router.push(node.nextRoute);
    }, node.delayAfter);
  }, maxAnimTime);
};

// 空格跳过：直接跳转到当前动画节点的目标关卡
let skipped = false;
const skipToNext = () => {
  if (skipped) return;
  const node = animationNodes[currentStage.value];
  if (!node) return;
  skipped = true;
  sessionStorage.setItem('zhuanchan_stage', (currentStage.value + 1).toString());
  router.push(node.nextRoute);
};

const onKeyDown = (e: KeyboardEvent) => {
  if (e.code === 'Space') {
    e.preventDefault();
    skipToNext();
  }
};
window.addEventListener('keydown', onKeyDown);

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
});

onMounted(async () => {
  const savedStage = sessionStorage.getItem('zhuanchan_stage');
  if (savedStage) {
    currentStage.value = parseInt(savedStage, 10);
  }

  if (currentStage.value >= animationNodes.length) {
    currentStage.value = 0;
    sessionStorage.removeItem('zhuanchan_stage');
  }

  const returnFromScene = sessionStorage.getItem('return_from_scene');
  if (returnFromScene) {
    tokenStore.incrementToken();
    sessionStorage.removeItem('return_from_scene');
  }

  // 重新连接摄像头
  await sceneStore.autoDetectCamera();

  const startCharRight = currentStage.value === 0
    ? initialPositions.charRight
    : animationNodes[currentStage.value - 1]?.charTargetRight ?? initialPositions.charRight;

  const startYellowRight = currentStage.value === 0
    ? initialPositions.yellowRight
    : animationNodes[currentStage.value - 1]?.yellowTargetRight ?? initialPositions.yellowRight;

  characterStyle.value = { right: startCharRight, transition: 'none' };
  yellowStyle.value = { right: startYellowRight, transition: 'none' };

  setTimeout(() => {
    executeStageAnimation();
  }, 500);
});
</script>

<style scoped>
.zhuanchan-container {
  width: 100%;
  height: 100vh;
  position: relative;
  overflow: hidden;
}

/* 底部黄色盒子 */
.yellow-box {
  position: absolute;
  top: 0;
  width: 100%;
  height: 100vh;
  background-color: rgb(255, 245, 20);
  z-index: 0;
  /* transition 与 right 均交由 js 动态控制 */
}

/* 背景图片盒子 */
.background-box {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100vh;
  z-index: 1;
  opacity: 1;
}

.background-image {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

/* 人物图片盒子 */
.character-box {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: 20%;
  height: 35%;
  z-index: 2;
  /* transition 与 right 均交由 js 动态控制 */
}

.character-image {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
</style>
