<script setup lang="ts">
import { ref, watch, onMounted, onUnmounted } from 'vue';
import { useMotionStore } from '@/stores/motion';

const motionStore = useMotionStore();
const canvasRef = ref<HTMLCanvasElement | null>(null);
let animationId: number | null = null;

const KINECT_JOINT_CONNECTIONS = [
  ['head', 'neck'],
  ['neck', 'spine_shoulder'],
  ['spine_shoulder', 'spine_mid'],
  ['spine_mid', 'spine_base'],
  ['spine_shoulder', 'left_shoulder'],
  ['spine_shoulder', 'right_shoulder'],
  ['left_shoulder', 'left_elbow'],
  ['left_elbow', 'left_wrist'],
  ['left_wrist', 'left_hand'],
  ['right_shoulder', 'right_elbow'],
  ['right_elbow', 'right_wrist'],
  ['right_wrist', 'right_hand'],
  ['spine_base', 'left_hip'],
  ['spine_base', 'right_hip'],
  ['left_hip', 'left_knee'],
  ['left_knee', 'left_ankle'],
  ['left_ankle', 'left_foot'],
  ['right_hip', 'right_knee'],
  ['right_knee', 'right_ankle'],
  ['right_ankle', 'right_foot'],
];

const MEDIAPIPE_JOINT_CONNECTIONS = [
  ['nose', 'left_eye_inner'],
  ['left_eye_inner', 'left_eye'],
  ['left_eye', 'left_eye_outer'],
  ['left_eye_outer', 'left_ear'],
  ['nose', 'right_eye_inner'],
  ['right_eye_inner', 'right_eye'],
  ['right_eye', 'right_eye_outer'],
  ['right_eye_outer', 'right_ear'],
  ['left_shoulder', 'right_shoulder'],
  ['left_shoulder', 'left_elbow'],
  ['left_elbow', 'left_wrist'],
  ['right_shoulder', 'right_elbow'],
  ['right_elbow', 'right_wrist'],
  ['left_shoulder', 'left_hip'],
  ['right_shoulder', 'right_hip'],
  ['left_hip', 'right_hip'],
  ['left_hip', 'left_knee'],
  ['left_knee', 'left_ankle'],
  ['right_hip', 'right_knee'],
  ['right_knee', 'right_ankle'],
];

const draw = () => {
  const canvas = canvasRef.value;
  if (!canvas) return;
  
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  
  const width = canvas.width;
  const height = canvas.height;
  
  ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
  ctx.fillRect(0, 0, width, height);
  
  const data = motionStore.currentData;
  if (!data || !data.persons || data.persons.length === 0) {
    ctx.fillStyle = '#666';
    ctx.font = '16px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('等待识别...', width / 2, height / 2);
    return;
  }
  
  const person = data.persons[0];
  if (!person) {
    ctx.fillStyle = '#666';
    ctx.font = '16px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('等待识别...', width / 2, height / 2);
    return;
  }
  
  const keypoints = person.keypoints;
  
  const isKinect = data.mode === 'kinect';
  const connections = isKinect ? KINECT_JOINT_CONNECTIONS : MEDIAPIPE_JOINT_CONNECTIONS;
  
  ctx.strokeStyle = '#00ff00';
  ctx.lineWidth = 2;
  
  for (const [start, end] of connections) {
    const startName = start as string;
    const endName = end as string;
    const startKeypoint = keypoints[startName];
    const endKeypoint = keypoints[endName];
    
    if (startKeypoint && endKeypoint) {
      const startX = startKeypoint.x * width;
      const startY = startKeypoint.y * height;
      const endX = endKeypoint.x * width;
      const endY = endKeypoint.y * height;
      
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.lineTo(endX, endY);
      ctx.stroke();
    }
  }
  
  ctx.fillStyle = '#ff0000';
  for (const [name, keypoint] of Object.entries(keypoints)) {
    const x = keypoint.x * width;
    const y = keypoint.y * height;
    
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  
  ctx.fillStyle = '#fff';
  ctx.font = '14px Arial';
  ctx.textAlign = 'left';
  ctx.fillText(`模式: ${data.mode}`, 10, 20);
  ctx.fillText(`动作: ${person.motion}`, 10, 40);
  ctx.fillText(`手势: ${person.gesture}`, 10, 60);
  ctx.fillText(`FPS: ${data.fps?.toFixed(1) || 0}`, 10, 80);
  
  const headKeypoint = keypoints['head'] || keypoints['nose'];
  if (headKeypoint) {
    ctx.fillStyle = '#ffcc00';
    ctx.fillText(`头部X: ${headKeypoint.x.toFixed(3)}`, 10, 100);
  }
};

const animate = () => {
  draw();
  animationId = requestAnimationFrame(animate);
};

onMounted(() => {
  const canvas = canvasRef.value;
  if (canvas) {
    canvas.width = 320;
    canvas.height = 240;
  }
  animate();
});

onUnmounted(() => {
  if (animationId) {
    cancelAnimationFrame(animationId);
  }
});
</script>

<template>
  <div class="skeleton-viewer">
    <canvas ref="canvasRef" class="skeleton-canvas"></canvas>
  </div>
</template>

<style scoped>
.skeleton-viewer {
  position: fixed;
  bottom: 20px;
  right: 20px;
  z-index: 1000;
  border-radius: 8px;
  overflow: hidden;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
}

.skeleton-canvas {
  display: block;
  border: 2px solid #333;
  border-radius: 8px;
}
</style>
