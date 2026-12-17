<template>
  <div class="skeleton3d-container">
    <div ref="mountRef" class="skeleton3d-mount"></div>
    <div class="skeleton3d-title">骨骼绑定</div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch } from 'vue';
import * as THREE from 'three';
import { useMotionStore } from '@/stores/motion';

const mountRef = ref<HTMLElement | null>(null);
const motionStore = useMotionStore();

// MediaPipe COCO 33 关键点命名（与 DataConnector 一致）
const LANDMARK_NAMES = [
  'nose', 'left_eye_inner', 'left_eye', 'left_eye_outer',
  'right_eye_inner', 'right_eye', 'right_eye_outer', 'left_ear',
  'right_ear', 'mouth_left', 'mouth_right', 'left_shoulder',
  'right_shoulder', 'left_elbow', 'right_elbow', 'left_wrist',
  'right_wrist', 'left_pinky', 'right_pinky', 'left_index',
  'right_index', 'left_thumb', 'right_thumb', 'left_hip',
  'right_hip', 'left_knee', 'right_knee', 'left_ankle',
  'right_ankle', 'left_heel', 'right_heel', 'left_foot_index',
  'right_foot_index',
];

// 骨骼连线表（名称对）
const BONES: [string, string][] = [
  ['nose', 'left_eye_inner'], ['left_eye_inner', 'left_eye'], ['left_eye', 'left_eye_outer'],
  ['nose', 'right_eye_inner'], ['right_eye_inner', 'right_eye'], ['right_eye', 'right_eye_outer'],
  ['left_eye_outer', 'left_ear'], ['right_eye_outer', 'right_ear'],
  ['nose', 'mouth_left'], ['nose', 'mouth_right'],
  ['left_shoulder', 'left_elbow'], ['left_elbow', 'left_wrist'],
  ['right_shoulder', 'right_elbow'], ['right_elbow', 'right_wrist'],
  ['left_shoulder', 'right_shoulder'],
  ['left_shoulder', 'left_hip'], ['right_shoulder', 'right_hip'],
  ['left_hip', 'right_hip'],
  ['left_hip', 'left_knee'], ['left_knee', 'left_ankle'],
  ['right_hip', 'right_knee'], ['right_knee', 'right_ankle'],
  ['left_ankle', 'left_heel'], ['right_ankle', 'right_heel'],
  ['left_heel', 'left_foot_index'], ['right_heel', 'right_foot_index'],
];

let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
let lineGeom: THREE.BufferGeometry | null = null;
let pointsGeom: THREE.BufferGeometry | null = null;
let linePositions: Float32Array | null = null;
let pointPositions: Float32Array | null = null;
let rafId = 0;
let resizeObserver: ResizeObserver | null = null;
const smoothedPoints = new Map<string, THREE.Vector3>();
const hiddenPosition = new THREE.Vector3(0, -10, 0);
const MIN_CONFIDENCE = 0.35;
const SMOOTHING = 0.35;

onMounted(() => {
  const mount = mountRef.value;
  if (!mount) return;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0d0f14);

  camera = new THREE.PerspectiveCamera(50, mount.clientWidth / mount.clientHeight, 0.01, 10);
  camera.position.set(0, 0, 2.4);

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(mount.clientWidth, mount.clientHeight);
  mount.appendChild(renderer.domElement);
  resizeObserver = new ResizeObserver(() => {
    if (!renderer || !camera || !mount.clientWidth || !mount.clientHeight) return;
    camera.aspect = mount.clientWidth / mount.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(mount.clientWidth, mount.clientHeight);
  });
  resizeObserver.observe(mount);

  // 参考网格（地面）
  const grid = new THREE.GridHelper(2, 10, 0x334455, 0x223344);
  scene.add(grid);

  // 骨骼线
  linePositions = new Float32Array(BONES.length * 6);
  lineGeom = new THREE.BufferGeometry();
  lineGeom.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
  scene.add(new THREE.LineSegments(lineGeom, new THREE.LineBasicMaterial({ color: 0xb9c9bb })));

  // 关节点
  pointPositions = new Float32Array(LANDMARK_NAMES.length * 3);
  pointsGeom = new THREE.BufferGeometry();
  pointsGeom.setAttribute('position', new THREE.BufferAttribute(pointPositions, 3));
  scene.add(new THREE.Points(pointsGeom, new THREE.PointsMaterial({ color: 0xc88a63, size: 0.045 })));

  // 渲染循环
  const animate = () => {
    rafId = requestAnimationFrame(animate);
    if (renderer && scene && camera) renderer.render(scene, camera);
  };
  animate();

  // 数据驱动骨架更新
  watch(
    () => motionStore.currentData,
    (data) => updateSkeleton(data),
    { deep: false }
  );
});

function updateSkeleton(data: any): void {
  const kp = data?.persons?.[0]?.keypoints;
  if (!kp || !lineGeom || !pointsGeom || !linePositions || !pointPositions) return;

  // 归一化坐标 -> 3D 空间（x 左右、y 上下翻转、z 深度）
  const W = 1.4;
  const H = 1.8;
  const D = 0.7;
  const map: Record<string, THREE.Vector3> = {};
  for (const name of Object.keys(kp)) {
    const p = kp[name];
    if (p && typeof p.x === 'number' && typeof p.y === 'number' && (p.confidence ?? 1) >= MIN_CONFIDENCE) {
      const target = new THREE.Vector3((p.x - 0.5) * W, (0.5 - p.y) * H, (p.z ?? 0) * D);
      const smoothed = smoothedPoints.get(name)?.lerp(target, SMOOTHING) ?? target;
      smoothedPoints.set(name, smoothed);
      map[name] = smoothed;
    }
  }

  // 更新骨骼线段
  let li = 0;
  for (const [a, b] of BONES) {
    const pa = map[a];
    const pb = map[b];
    if (pa && pb) {
      linePositions[li++] = pa.x; linePositions[li++] = pa.y; linePositions[li++] = pa.z;
      linePositions[li++] = pb.x; linePositions[li++] = pb.y; linePositions[li++] = pb.z;
    } else {
      linePositions[li++] = hiddenPosition.x; linePositions[li++] = hiddenPosition.y; linePositions[li++] = hiddenPosition.z;
      linePositions[li++] = hiddenPosition.x; linePositions[li++] = hiddenPosition.y; linePositions[li++] = hiddenPosition.z;
    }
  }
  (lineGeom.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  lineGeom.computeBoundingSphere();

  // 更新关节点
  let pi = 0;
  for (let i = 0; i < LANDMARK_NAMES.length; i++) {
    const name = LANDMARK_NAMES[i];
    if (!name) { pi += 3; continue; }
    const p = map[name];
    if (p) {
      pointPositions[pi++] = p.x; pointPositions[pi++] = p.y; pointPositions[pi++] = p.z;
    } else {
      pointPositions[pi++] = hiddenPosition.x; pointPositions[pi++] = hiddenPosition.y; pointPositions[pi++] = hiddenPosition.z;
    }
  }
  (pointsGeom.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  pointsGeom.computeBoundingSphere();
}

onUnmounted(() => {
  cancelAnimationFrame(rafId);
  resizeObserver?.disconnect();
  resizeObserver = null;
  smoothedPoints.clear();
  if (renderer) {
    renderer.dispose();
    renderer.domElement.remove();
  }
  renderer = null;
  scene = null;
  camera = null;
  lineGeom = null;
  pointsGeom = null;
});
</script>

<style scoped>
.skeleton3d-container {
  position: fixed;
  top: 50%;
  right: 20px;
  transform: translateY(-50%);
  width: 280px;
  height: 420px;
  border: 1px solid rgba(210, 201, 185, 0.82);
  border-radius: 12px;
  background: rgba(34, 38, 39, 0.92);
  backdrop-filter: blur(4px);
  z-index: 900;
  overflow: hidden;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.24);
}

.skeleton3d-mount {
  width: 100%;
  height: 100%;
}

.skeleton3d-title {
  position: absolute;
  top: 8px;
  left: 0;
  right: 0;
  text-align: center;
  font-size: 13px;
  letter-spacing: 4px;
  color: #e4dac9;
  text-shadow: none;
  pointer-events: none;
}
</style>
