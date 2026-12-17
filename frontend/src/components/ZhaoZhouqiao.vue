<template>
  <div class="app-container">
    <!-- 3D场景容器 -->
    <div class="scene-container">
      <div ref="sceneRef" class="three-scene"></div>
    </div>

    <!-- 显示相机实时位置 -->
    <div class="position-display">
      视角位置: X={{ cameraPosition.x.toFixed(2) }}, Y={{ cameraPosition.y.toFixed(2) }}, Z={{ cameraPosition.z.toFixed(2) }}
    </div>

    <!-- 显示到达目标点的距离 -->
    <div class="distance-display">
      距离目标点: {{ distanceToTarget.toFixed(2) }} 米
    </div>

    <!-- 吹气检测UI (仅在第二个节点显示) -->
    <div v-if="showBlowDetection && !showDialog" class="blow-detection-ui">
      <h2>用力吹铃铛！唤醒铃铛灵</h2>
      <div class="controls">
        <span v-if="isConnected" class="status success"> (当前灵力: {{ currentForce }}g)</span>
      </div>

      <!-- 力度条 (UI) -->
      <div class="force-bar-container">
        <div class="force-bar-bg">
          <!-- 动态改变宽度和颜色 -->
          <div
            class="force-bar-fill"
            :style="{ width: forcePercentage + '%' }"
            :class="{ 'is-enough': isForceEnough }"
          ></div>
          <!-- 阈值指示线 -->
          <div class="threshold-line" :style="{ left: thresholdPercentage + '%' }"></div>
        </div>
        <p class="hint">灵力超过红线即可进入构建拼合</p>
      </div>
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
        alt="赵州桥线索"
        class="animation-image"
        :class="{ 'full-screen': isImageFullScreen }"
      />
    </div>

    <!-- 延时提示 -->
    <div v-if="showDelayPrompt" class="delay-prompt">
      <h2>准备进入游戏...</h2>
      <p>{{ countdown }}秒后进入</p>
    </div>

    <!-- 骨骼可视化 -->
    <SkeletonViewer />
     <button v-if="!reachedTarget" class="skip-level-btn" @click="skipLevel">跳过本关</button>
    <div class="skeleton-ready-hint">挥臂一次前进 · 头部转动转向</div>
    <LoadingOverlay :visible="loadingVisible" :progress="loadingProgress" title="赵州桥加载中" />
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch, computed } from 'vue';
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
// WASD 键盘控制（键盘优先于体感；UI 弹窗/吹气检测/视频播放期间锁定）
const keyboard = useKeyboardControl(
  () => sceneController,
  () => !(showBlowDetection.value || showDialog.value || showImageAnimation.value || showDelayPrompt.value || reachedTarget.value)
);


// 状态管理
const sceneStore = useSceneStore();
const motionStore = useMotionStore();
const motionMovement = new MotionMovementController();

// ====== 体感移动相关 ======
const STEP_DISTANCE = SceneController.DEFAULT_STEP_DISTANCE; // 一次挥臂迈出的步距（与 text/测试/index.html 的 stepDistance = 2.5 一致）
let headPitchBaseline: number | null = null; // 头部俯仰静态偏置校准（鼻尖天然低于双眼中心）
let uiFrameCount = 0; // 动画循环 UI 刷新计数（降频用）

// ====== 引用 ======
const sceneRef = ref<HTMLElement>();
// 加载进度
const loadingProgress = ref(0);
const loadingVisible = ref(true);
let sceneController: SceneController | null = null;

// 目标点坐标
const targetPosition = { x: 0.5, y: 2.80, z: 6.57 };
// 距离目标点的距离
const distanceToTarget = ref(0);
// 是否到达目标点
const reachedTarget = ref(false);

// 相机实时位置
const cameraPosition = ref({ x: 0, y: 0, z: 0 });

// 计算距离目标点的距离
const calculateDistance = (currentPos: { x: number, y: number, z: number }, targetPos: { x: number, y: number, z: number }) => {
  const dx = currentPos.x - targetPos.x;
  const dy = currentPos.y - targetPos.y;
  const dz = currentPos.z - targetPos.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
};

// ====== 吹气检测相关 ======
// 响应式状态
const isConnected = ref(false);
const currentForce = ref(0);
const showBlowDetection = ref(false);

// ====== NPC 对话框相关 ======
const showDialog = ref(false);
const dialogShown = ref(false); // 标记对话框是否已经显示过
const npcName = ref('元清玄');
const npcImage = ref('/photo/2-1-0.png');
const dialogs = ref([
  {
    text: '若想获得灵力，请根据所给线索，完成赵州桥零部件的正确拼接。'
  }
]);

// ====== 图片动画相关 ======
const showImageAnimation = ref(false);
const isImageFullScreen = ref(false);

// ====== 延时提示相关 ======
const showDelayPrompt = ref(false);
const countdown = ref(5);
let countdownTimer: number | null = null;

// 力度参数配置 (与 Arduino 的 PRESS_MAX 对应)
const MAX_FORCE = 50;      // 最大力度 50g
const PLAY_THRESHOLD = 30;  // 启动播放的阈值（可根据你的实际情况调整）

// 计算百分比供 UI 使用
const forcePercentage = computed(() => {
  return Math.min((currentForce.value / MAX_FORCE) * 100, 100);
});
const thresholdPercentage = computed(() => {
  return (PLAY_THRESHOLD / MAX_FORCE) * 100;
});

// 判断力度是否达标
const isForceEnough = computed(() => {
  return currentForce.value >= PLAY_THRESHOLD;
});

// 监听力度达标状态，控制导航到Pjyouxi
watch(isForceEnough, (enough) => {
  if (enough && showBlowDetection.value && !dialogShown.value) {
    // 隐藏吹气检测UI
    showBlowDetection.value = false;

    // 当力度达标时，显示NPC对话框
    showDialog.value = true;
    dialogShown.value = true;

    // 2秒后自动关闭对话框
    setTimeout(() => {
      handleDialogClose();
    }, 2000);
  }
});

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

// 开始倒计时
const startCountdown = () => {
  countdown.value = 5;
  countdownTimer = window.setInterval(() => {
    countdown.value--;
    if (countdown.value <= 0) {
      clearInterval(countdownTimer!);
      navigateToGame();
    }
  }, 1000);
};

const navigateToGame = () => {
  showDelayPrompt.value = false;
  showImageAnimation.value = false;
  sceneStore.disconnectCamera();
  sessionStorage.setItem('return_from_scene', 'zhaozhouqiao');
  setTimeout(() => {
    window.location.href = '/pjyouxi';
  }, 500);
};

// Web Serial API 读取逻辑
async function connectSerial() {
  try {
    let port;

    // 尝试获取已授权的端口
    const ports = await (navigator as any).serial.getPorts();

    // 查找 COM7 端口
    for (const p of ports) {
      const info = p.getInfo();
      // COM7 的 USB Vendor ID 和 Product ID 可能需要根据实际情况调整
      // 这里我们尝试自动连接第一个可用端口
      if (info && info.usbVendorId !== undefined) {
        port = p;
        break;
      }
    }

    // 如果没有找到已授权的端口，请求用户选择
    if (!port) {
      port = await (navigator as any).serial.requestPort();
    }

    // 打开串口 (波特率必须与 Arduino 的 9600 一致)
    await port.open({ baudRate: 9600 });
    isConnected.value = true;

    // 建立数据流读取器
    const textDecoder = new TextDecoderStream();
    const readableStreamClosed = port.readable.pipeTo(textDecoder.writable);
    const reader = textDecoder.readable.getReader();

    let buffer = '';

    // 循环读取数据
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        reader.releaseLock();
        break;
      }

      // 拼接数据 (因为串口数据可能会被切断)
      buffer += value;
      let lines = buffer.split('\n');

      // 保留最后一行未接收完整的数据
      const lastLine = lines.pop();
      buffer = lastLine || '';

      for (let line of lines) {
        // 清理空白字符并转换为数字
        const forceValue = parseInt(line.trim(), 10);
        if (!isNaN(forceValue)) {
          // 平滑过滤异常值 (可选)
          if(forceValue >= 0 && forceValue <= MAX_FORCE + 500) {
            currentForce.value = forceValue;
          }
        }
      }
    }
  } catch (error) {
    console.error('串口连接失败:', error);
  }
}

// ====== 生命周期 ======
// 跳过本关：直接把相机移到目标点并触发互动
const skipLevel = () => {
  router.push('/dangdaiminju');
};
onMounted(async () => {
  if (sceneRef.value) {
    // 初始化场景控制器
    sceneController = new SceneController({
      container: sceneRef.value,
      modelPath: '/building/2-1.glb',
      //initialPosition: {  x: 0.97, y: 2.80, z: 6.57 }, // 使用第一个路线点作为初始位置
      initialPosition: { x: 0.50, y: 2.80, z: 12.30 },
      moveSpeed: 0.05,
      scale: 1,
      fov: 40,
      backgroundImage: '/photo/2-1.hdr',
      backgroundType: 'hdr',
      useDefaultLights: false,
      exposure: 0.6,
    onLoadProgress: (p) => { loadingProgress.value = p; },
    onLoadComplete: () => { loadingVisible.value = false; }
    });

    console.log(' 3D场景已初始化');

    // 暴露到window便于调试
    (window as any).currentSceneController = sceneController;
  }

  // 自动检测并切换摄像头模式
  await sceneStore.autoDetectCamera();

  // 监听数据变化，控制相机移动
  watch(() => motionStore.currentData, (newData) => {
    // 键盘控制优先：键盘按住时体感识别不干预移动
    if (keyboard.isActive()) return;

    // 如果显示吹气检测UI或对话框，停止移动和转向
    if (showBlowDetection.value || showDialog.value || showImageAnimation.value || showDelayPrompt.value) {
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
        showBlowDetection.value = true;
        // 自动连接串口
        connectSerial();
      }
    }
    requestAnimationFrame(animate);
  };

  animate();

  // 设置当前场景
  sceneStore.setCurrentScene('zhaozhouqiao');
});

onUnmounted(() => {
  sceneStore.disconnectCamera();
  sceneController?.destroy();
});
</script>

<style scoped>
.app-container {
  display: flex;
  height: 100vh;
  background: white;
  position: relative;
}

.scene-container {
  flex: 1;
  position: relative;
}

.three-scene {
  width: 100%;
  height: 100%;
}

.position-display {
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

.distance-display {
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

.exit-button-container {
  position: absolute;
  top: 20px;
  right: 20px;
  z-index: 100;
}

.exit-button {
  padding: 10px 20px;
  background-color: #409EFF;
  color: white;
  border: none;
  border-radius: 4px;
  font-size: 16px;
  cursor: pointer;
  transition: background-color 0.3s;
}

.exit-button:hover {
  background-color: #66B1FF;
}

/* 吹气检测UI样式 */
.blow-detection-ui {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  background: rgba(255, 255, 255, 0.3);
  padding: 30px;
  border-radius: 10px;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.15);
  z-index: 200;
  text-align: center;
  min-width: 300px;
}

.blow-detection-ui h2 {
  margin-top: 0;
  color: #333;
}

.controls {
  margin: 20px 0;
}

.status {
  font-size: 16px;
  color: #666;
}

.status.success {
  color: #4CAF50;
  font-weight: bold;
  font-size: 18px;
}

/* 力度条样式 */
.force-bar-container {
  margin: 30px auto;
  width: 80%;
}

.force-bar-bg {
  width: 100%;
  height: 40px;
  background-color: #eee;
  border-radius: 20px;
  overflow: hidden;
  position: relative;
  box-shadow: inset 0 2px 5px rgba(0,0,0,0.1);
}

.force-bar-fill {
  height: 100%;
  background-color: #ff9800; /* 默认橙色 */
  transition: width 0.1s ease, background-color 0.3s ease;
}

.force-bar-fill.is-enough {
  background-color: #4CAF50; /* 达标变绿色 */
}

.threshold-line {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 4px;
  background-color: red;
  z-index: 10;
}

.hint { color: #666; font-size: 14px; margin-top: 10px; }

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
  z-index: 9999;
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
  z-index: 9999;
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
