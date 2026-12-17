<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useSceneStore } from '@/stores/scene';
import { useMotionStore } from '@/stores/motion';
import { SceneController } from '@/core/SceneController';
import { useKeyboardControl } from '@/core/useKeyboardControl';
import { MotionMovementController } from '@/core/MotionMovementController';
import GameDialog from './GameDialog.vue';
import SkeletonViewer from './SkeletonViewer.vue';
import LoadingOverlay from './LoadingOverlay.vue';

// 路由
const router = useRouter();
// WASD 键盘控制（键盘优先于体感；UI 弹窗/视频播放期间锁定）
const keyboard = useKeyboardControl(
  () => sceneController,
  () => !(showDialog.value || showImageAnimation.value || currentVideoUrl.value || reachedTarget.value || showDelayPrompt.value)
);


// 状态管理
const sceneStore = useSceneStore();
const motionStore = useMotionStore();
const motionMovement = new MotionMovementController();

// ====== 体感移动相关 ======
const STEP_DISTANCE = SceneController.DEFAULT_STEP_DISTANCE; // 一次挥臂迈出的步距（与 text/测试/index.html 的 stepDistance = 2.5 一致）
let headPitchBaseline: number | null = null; // 头部俯仰静态偏置校准（鼻尖天然低于双眼中心）
let uiFrameCount = 0; // 动画循环 UI 刷新计数（降频用）


const container = ref<HTMLElement | null>(null);
// 加载进度
const loadingProgress = ref(0);
const loadingVisible = ref(true);
let sceneController: SceneController | null = null;
// 相机实时位置
const cameraPosition = ref({ x: 0, y: 0, z: 0 });

// 目标点坐标
const targetPosition = { x: 4.73, y: 1.70, z: -1.64 };
// 距离目标点的距离
const distanceToTarget = ref(0);
// 是否到达目标点
const reachedTarget = ref(false);

// 计算距离目标点的距离
const calculateDistance = (currentPos: { x: number, y: number, z: number }, targetPos: { x: number, y: number, z: number }) => {
  const dx = currentPos.x - targetPos.x;
  const dy = currentPos.y - targetPos.y;
  const dz = currentPos.z - targetPos.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
};

// NFC 相关状态
const isConnected = ref(false);
const currentVideoUrl = ref<string | null>(null);
const lastScannedUid = ref('');
let ws: WebSocket | null = null;

// 图片和视频数据
const mediaItems = [
  { id: '1', image: '/photo/2-2-1.png', video: '/video/2-2-1.mp4' },
  { id: '2', image: '/photo/2-2-2.png', video: '/video/2-2-2.mp4' },
  { id: '3', image: '/photo/2-2-3.png', video: '/video/2-2-3.mp4' },
  { id: '4', image: '/photo/2-2-4.png', video: '/video/2-2-4.mp4' }
];

// 已播放的视频索引
const playedVideos = ref<number[]>([]);

// 图片响应状态
const imageResponse = ref<number | null>(null);

// ====== NPC 对话框相关 ======
const showDialog = ref(false);
const dialogShown = ref(false);
const npcName = ref('萧鉴山');
const npcImage = ref('/photo/2-2-0.png');
const dialogs = ref([
  {
    text: '若想获得令牌，请根据所给线索，找到铜镜并且完成挑战。'
  }
]);

// ====== 图片动画相关 ======
const showImageAnimation = ref(false);
const isImageFullScreen = ref(false);

// ====== 延时提示相关 ======
const showDelayPrompt = ref(false);
const countdown = ref(5);
let countdownTimer: number | null = null;

// NFC 映射表
const nfcMap: Record<string, number> = {
  '0486234DBD2A81': 0, // 对应第一个视频
  '04721A4DBD2A81': 1, // 对应第二个视频
  '04123456789012': 2, // 对应第三个视频
  '04987654321098': 3  // 对应第四个视频
};

// 连接到本地 NFC 服务器
const connectToLocalNfcServer = () => {
  // 连接本地 8080 端口
  ws = new WebSocket('ws://localhost:8080');

  // 连接成功
  ws.onopen = () => {
    isConnected.value = true;
    console.log(' 成功连接到本地 NFC 硬件服务');
  };

  // 接收到消息（核心：有人刷卡了！）
  ws.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);

      // 判断是不是刷卡事件
      if (data.type === 'NFC_TAG_SCANNED' && data.uid) {
        lastScannedUid.value = data.uid;
        console.log(` 接收到刷卡信号，UID: ${data.uid}`);

        // 核心逻辑：去映射表里找有没有这个 UID 对应的视频
        const uid = data.uid as string;
        const videoIndex = nfcMap[uid];

        if (videoIndex !== undefined && !playedVideos.value.includes(videoIndex) && mediaItems[videoIndex]) {
          console.log(`▶ 匹配成功，即将播放视频: ${mediaItems[videoIndex].video}`);

          // 图片响应
          imageResponse.value = videoIndex;

          // 延迟一下再播放视频，让用户看到图片响应
          setTimeout(() => {
            if (mediaItems[videoIndex]) {
              currentVideoUrl.value = mediaItems[videoIndex].video as string;
              playedVideos.value.push(videoIndex);
            }
          }, 500);
        } else if (videoIndex !== undefined && playedVideos.value.includes(videoIndex)) {
          console.warn(` 该视频已经播放过了`);
        } else {
          console.warn(` 未知的 UID: ${data.uid}，没有配置对应的视频`);
        }
      }
    } catch (err) {
      console.error('解析硬件消息失败:', err);
    }
  };

  // 连接断开 (例如你把 server.js 关了)
  ws.onclose = () => {
    isConnected.value = false;
    console.log(' 与 NFC 服务的连接已断开，3秒后尝试重连...');
    setTimeout(connectToLocalNfcServer, 3000); // 自动断线重连
  };
};

const handleVideoEnd = () => {
  currentVideoUrl.value = null;
  imageResponse.value = null;

  if (playedVideos.value.length >= mediaItems.length) {
    setTimeout(() => {
      sceneStore.disconnectCamera();
      sessionStorage.setItem('return_from_scene', 'daminggong');
      router.push('/zhuanchan');
    }, 1000);
  }
};

// 开始倒计时
const startCountdown = () => {
  countdown.value = 5;
  countdownTimer = window.setInterval(() => {
    countdown.value--;
    if (countdown.value <= 0) {
      clearInterval(countdownTimer!);
      // 倒计时结束后关闭所有动画
      showDelayPrompt.value = false;
      showImageAnimation.value = false;
      isImageFullScreen.value = false;
    }
  }, 1000);
};

// 处理对话框关闭
const handleDialogClose = () => {
  showDialog.value = false;
  // 显示图片放大动画
  showImageAnimation.value = true;

  // 延迟后将图片放大到全屏
  setTimeout(() => {
    isImageFullScreen.value = true;
    // 图片全屏后，同时显示延时提示
    showDelayPrompt.value = true;
    startCountdown();
  }, 1500);
};

// 跳过本关：直接把相机移到目标点并触发互动
const skipLevel = () => {
  router.push('/zhaozhouqiao');
};
onMounted(async () => {
  if (!container.value) return;

  // 初始化场景控制器
  sceneController = new SceneController({
    container: container.value,
    modelPath: '/building/2-2.glb',
    initialPosition: {  x: -4.84, y: 1.70, z: -4.30 }, // 起点位置
    moveSpeed: 0.05,
    scale: 1,
    fov: 50,
    backgroundImage: '/photo/2-2.hdr',
    backgroundType: 'hdr',
    useDefaultLights: true,
    exposure: 1.0,
    onLoadProgress: (p) => { loadingProgress.value = p; },
    onLoadComplete: () => { loadingVisible.value = false; }
  });

  // 显示NPC对话框
  showDialog.value = true;
  dialogShown.value = true;

  // 2秒后自动关闭对话框
  setTimeout(() => {
    handleDialogClose();
  }, 2000);

  // 自动检测并切换摄像头模式
  await sceneStore.autoDetectCamera();

  // 监听数据变化，控制相机移动
  watch(() => motionStore.currentData, (newData) => {
    // 键盘控制优先：键盘按住时体感识别不干预移动
    if (keyboard.isActive()) return;

    // 如果显示对话框或图片动画或正在播放视频，停止移动检测，保持镜头固定
    if (showDialog.value || showImageAnimation.value || currentVideoUrl.value || reachedTarget.value) {
      sceneController?.setMoving(false);
      sceneController?.setTurnSpeed(0);
      return;
    }

    if (newData && newData.persons && newData.persons.length > 0) {
      const person = newData.persons[0];

      if (person) {
        const stepEvent = motionMovement.update(person);
        // 一次完整挥臂（举起→放下）→ 朝当前朝向迈出固定一步（照搬 index.html 的 triggerStep）
        if (stepEvent.step) {
          sceneController?.stepForward(STEP_DISTANCE);
        }

        // 2. 头部偏转转向（照搬 index.html：鼻尖相对双眼中心的偏移 → 目标朝向，lerp 平滑）
        const kp = person.keypoints;
        const leftEye = kp['left_eye'];
        const rightEye = kp['right_eye'];
        const nose = kp['nose'];
        let headRollX: number | undefined;
        let headPitchY: number | undefined;
        if (leftEye && rightEye && nose) {
          const eyeCenterX = (leftEye.x + rightEye.x) / 2;
          const eyeCenterY = (leftEye.y + rightEye.y) / 2;
          headRollX = nose.x - eyeCenterX;
          headPitchY = nose.y - eyeCenterY;
        } else {
          // Kinect 模式没有双眼/鼻尖关键点：退化为头部相对颈部的偏移（语义一致）
          const head = kp['head'];
          const neck = kp['neck'];
          if (head && neck) {
            headRollX = head.x - neck.x;
            headPitchY = head.y - neck.y;
          }
        }
        if (headRollX !== undefined && headPitchY !== undefined) {
          // 与 index.html 相同的转向灵敏度系数（×18 / ×10）；
          // three.js 实测：rotation.x > 0 = 抬头，故低头（y 向下坐标 headPitchY > 0）需负号映射；
          // 鼻尖天然低于双眼中心使 headPitchY 有固定正偏置，用首次检测值校准消除（头回正时视角水平）
          if (headPitchBaseline === null) headPitchBaseline = headPitchY;
          sceneController?.setTargetRotation(-headRollX * 18, -(headPitchY - headPitchBaseline) * 10);
        }
      }
    } else {
      // 画面没人时，全停
      motionMovement.reset();
      headPitchBaseline = null; // 画面无人时重置俯仰校准，下次识别重新锁定
      sceneController?.setMoving(false);
      sceneController?.setTurnSpeed(0);
    }
  });

  // 添加动画循环来更新相机实时位置
  const animate = () => {
    if (sceneController && sceneController.camera) {
      const currentPos = sceneController.camera.position;
      const dist = calculateDistance(currentPos, targetPosition);

      // 每 15 帧更新一次 UI 显示，减少 Vue 响应式渲染压力
      uiFrameCount++;
      if (uiFrameCount % 15 === 0) {
        distanceToTarget.value = dist;
        cameraPosition.value = {
          x: currentPos.x,
          y: currentPos.y,
          z: currentPos.z
        };
      }

      // 检查是否到达目标点（每帧计算，不依赖 UI 刷新频率）
      if (dist < 1.0 && !reachedTarget.value) {
        reachedTarget.value = true;
        // 连接 NFC 服务
        connectToLocalNfcServer();
      }
    }
    requestAnimationFrame(animate);
  };

  animate();

  // 设置当前场景
  sceneStore.setCurrentScene('daminggong');
});

onUnmounted(() => {
  sceneStore.disconnectCamera();
  sceneController?.destroy();
  if (ws) {
    ws.close();
  }
});
</script>

<template>
  <div class="app-container">
    <!-- 3D场景容器 -->
    <div ref="container" class="container"></div>
    <!-- 显示到达目标点的距离 -->
    <div class="distance-display">
      距离目标点: {{ distanceToTarget.toFixed(2) }} 米
    </div>
    <!-- 显示相机实时位置 -->
    <div class="position-display">
      视角位置: X={{ cameraPosition.x.toFixed(2) }}, Y={{ cameraPosition.y.toFixed(2) }}, Z={{ cameraPosition.z.toFixed(2) }}
    </div>

    <!-- 到达目标点后显示的图片网格 -->
    <div v-if="reachedTarget" class="image-grid">
      <div
        v-for="(item, index) in mediaItems"
        :key="item.id"
        class="image-item"
        :class="{ 'image-response': imageResponse === index }"
      >
        <img :src="item.image" :alt="`Image ${item.id}`" class="grid-image">
      </div>
    </div>

    <!-- 视频播放器 -->
    <div v-if="currentVideoUrl" class="video-overlay">
      <video
        :src="currentVideoUrl"
        class="interactive-video"
        autoplay
        muted
        @ended="handleVideoEnd"
      ></video>
    </div>

    <!-- NFC 连接状态 -->
    <div v-if="reachedTarget" class="nfc-status" :class="{ 'connected': isConnected }">
      <span class="status-dot"></span>
      {{ isConnected ? '铜镜已开启，请识别构件' : '等待铜镜开启...'  }}
    </div>

    <!-- NPC 对话框 -->
    <GameDialog
      :visible="showDialog"
      :npcName="npcName"
      :npcImage="npcImage"
      :dialogs="dialogs"
      @close="handleDialogClose"
    />

    <!-- 图片放大动画 -->
    <div v-if="showImageAnimation" class="image-animation-container">
      <img
        src="/photo/2-1-2.png"
        alt="大明宫线索"
        class="animation-image"
        :class="{ 'full-screen': isImageFullScreen }"
      />
    </div>

    <!-- 延时提示 -->
    <div v-if="showDelayPrompt" class="delay-prompt">
      <h2>准备进入挑战...</h2>
      <p>{{ countdown }}秒后开始</p>
    </div>

    <!-- 骨骼可视化 -->
    <SkeletonViewer />
     <button v-if="!reachedTarget" class="skip-level-btn" @click="skipLevel">跳过本关</button>
    <div class="skeleton-ready-hint">挥臂一次前进 · 头部转动转向</div>
    <LoadingOverlay :visible="loadingVisible" :progress="loadingProgress" title="大明宫加载中" />
  </div>
</template>

<style scoped>
.app-container {
  display: flex;
  height: 100vh;
  background: white;
  position: relative;
}

.container {
  flex: 1;
  overflow: hidden;
}



.distance-display {
  position: absolute;
  top: 20px;
  left: 20px;
  background-color: rgba(0, 0, 0, 0.7);
  color: white;
  padding: 10px 15px;
  border-radius: 4px;
  font-size: 16px;
  z-index: 100;
}

.position-display {
  position: absolute;
  top: 60px;
  left: 20px;
  background-color: rgba(0, 0, 0, 0.7);
  color: white;
  padding: 10px 15px;
  border-radius: 4px;
  font-size: 16px;
  z-index: 100;
}

/* 图片网格样式 */
.image-grid {
  position: absolute;
  bottom: 20px;
  left: 50%;
  transform: translateX(-50%);
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
  width: 80%;
  max-width: 800px;
  z-index: 200;
}

.image-item {
  width: 100%;
  aspect-ratio: 1;
  border: 2px solid #ccc;
  border-radius: 8px;
  overflow: hidden;
  transition: all 0.3s ease;
  background-color: rgba(255, 255, 255, 0.9);
}

.image-item:hover {
  transform: scale(1.05);
  border-color: #409EFF;
}

.image-response {
  animation: pulse 0.5s ease-in-out;
  border-color: #52c41a;
  box-shadow: 0 0 20px rgba(82, 196, 26, 0.6);
}

.grid-image {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

/* 视频覆盖层 */
.video-overlay {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background-color: transparent;
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 2000;
}

.interactive-video {
  width: 80%;
  height: 80%;
  object-fit: contain;
}

/* NFC 状态 */
.nfc-status {
  position: absolute;
  top: 100px;
  left: 20px;
  background-color: #ff4d4f;
  color: white;
  padding: 10px 15px;
  border-radius: 4px;
  font-size: 16px;
  display: flex;
  align-items: center;
  z-index: 100;
  transition: background-color 0.3s;
}

.nfc-status.connected {
  background-color: #52c41a;
}

.status-dot {
  width: 10px;
  height: 10px;
  background-color: white;
  border-radius: 50%;
  margin-right: 10px;
  animation: pulse 2s infinite;
}

@keyframes pulse {
  0% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.5; transform: scale(0.8); }
  100% { opacity: 1; transform: scale(1); }
}

/* 图片放大动画样式 */
.image-animation-container {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10000;
  background: rgba(255, 255, 255, 0.2);
  backdrop-filter: blur(10px);
}

.animation-image {
  width: 100px;
  height: 100px;
  object-fit: contain;
  transition: all 1.5s ease-out;
  transform: scale(0.1);
}

.animation-image.full-screen {
  width: 100%;
  height: 100vh;
  transform: scale(1);
}

/* 延时提示样式 */
.delay-prompt {
  position: fixed;
  top: 20px;
  right: 20px;
  background: rgba(0, 0, 0, 0.8);
  color: white;
  padding: 20px;
  border-radius: 10px;
  text-align: center;
  z-index: 10000;
  min-width: 200px;
  box-shadow: 0 0 20px rgba(255, 255, 255, 0.5);
}

.delay-prompt h2 {
  margin-top: 0;
  font-size: 1.2rem;
  margin-bottom: 10px;
}

.delay-prompt p {
  font-size: 1.5rem;
  font-weight: bold;
  margin: 0;
}
.skip-level-btn {
  position: fixed;
  top: 20px;
  right: 20px;
  padding: 10px 22px;
  border-radius: 999px;
  border: 1px solid rgba(0, 255, 136, 0.6);
  background: rgba(0, 0, 0, 0.55);
  color: #00ff88;
  font-size: 14px;
  letter-spacing: 2px;
  cursor: pointer;
  z-index: 850;
  transition: all 0.3s;
}
.skip-level-btn:hover {
  background: rgba(0, 255, 136, 0.2);
  box-shadow: 0 0 16px rgba(0, 255, 136, 0.5);
}
.skeleton-ready-hint {
  position: fixed;
  bottom: 12%;
  left: 50%;
  transform: translateX(-50%);
  padding: 8px 24px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.65);
  color: #eee;
  font-size: 14px;
  letter-spacing: 1px;
  z-index: 960;
  pointer-events: none;
}
</style>
