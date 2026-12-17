<template>
  <div class="game-container">
    <div class="ui-layer">
      <h1>构建拼合 </h1>
      <ul class="instructions">
        <li><strong>捏住部件</strong>：抓取并拖拽构件（光标显示为红色）</li>
        <li><strong>张开手掌</strong>：移动光标（光标显示为绿色）</li>
        <li><strong>捏住空白处</strong>：旋转摄像机视角（光标显示为蓝色）</li>
      </ul>
      <p class="tips">提示：将桥面和栏杆吸附到<strong>拱</strong>上，拼好后可以整体移动。</p>
      <p v-if="isLoadingAI" class="loading">正在加载 AI 手部识别模型，请稍候...</p>
      <p class="progress">拼接进度：{{ assembledCount }} / 3</p>
      <div v-if="isGameWon" class="win-message">
        赵州桥拼接完成
      </div>
    </div>

    <!-- Three.js 容器 -->
    <div ref="canvasContainer" class="canvas-container"></div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useMotionStore } from '@/stores/motion';
import { useSceneStore } from '@/stores/scene';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader';

// 路由与状态
const router = useRouter();
const motionStore = useMotionStore();
const sceneStore = useSceneStore();

// --- Vue Refs ---
const canvasContainer = ref(null);
const assembledCount = ref(1);
const isGameWon = ref(false);
const isLoadingAI = ref(true);

watch(isGameWon, (won) => {
  if (won) {
    setTimeout(() => {
      router.push('/pjyouxi-video');
    }, 2000);
  }
});

// 监听全局摄像头数据
watch(() => motionStore.currentData, (newData) => {
  if (newData && newData.persons && newData.persons.length > 0) {
    const person = newData.persons[0];
    if (person.hands && person.hands.length > 0) {
      processHandTracking(person.hands[0]);
    } else {
      hasHand = false;
      rawPinching = false;
    }
  } else {
    hasHand = false;
    rawPinching = false;
  }
}, { deep: true });

// --- Three.js 核心 ---
let scene, camera, renderer, controls;
const draggableObjects = [];
const SNAP_THRESHOLD = 5.0;

const partsConfig =[
  { id: 'railing', url: '/building/2-1-3.glb', startPos: { x: -15, y: 0, z: 10 } },
  { id: 'deck', url: '/building/2-1-2.glb', startPos: { x: 15, y: 0, z: -10 } },
  { id: 'arch', url: '/building/2-1-1.glb', startPos: { x: 0, y: 0, z: 15 } }
];

// --- 变量声明 ---
let cursorMesh;
let raycaster = new THREE.Raycaster();

const targetMouse = new THREE.Vector2(-999, -999);
const smoothedMouse = new THREE.Vector2(-999, -999);
let targetDepth = 30;
let smoothedDepth = 30;
let hasHand = false;

let rawPinching = false;
let isPinching = false;
let draggedObject = null;
let isRotatingCamera = false;
let lastMouseX = 0;
let lastMouseY = 0;

let dragPlane = new THREE.Plane();
let intersectionPoint = new THREE.Vector3();
let offset = new THREE.Vector3();

// 游戏循环ID
let animationId = null;

// ==========================================
// 1. Three.js 初始化
// ==========================================
const initScene = () => {
  const width = window.innerWidth;
  const height = window.innerHeight;

  scene = new THREE.Scene();

  camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
  camera.position.set(20, 15, 25);

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setSize(width, height);
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.6;

  if (canvasContainer.value) {
    canvasContainer.value.appendChild(renderer.domElement);
  }

  const rgbeLoader = new RGBELoader();
  rgbeLoader.load('/photo/2-1.hdr', (texture) => {
    texture.mapping = THREE.EquirectangularReflectionMapping;
    scene.background = texture;
    scene.environment = texture;
  });

  scene.add(new THREE.AmbientLight(0xffffff, 0.6));
  const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
  dirLight.position.set(10, 20, 10);
  dirLight.castShadow = true;
  scene.add(dirLight);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(50, 50),
    new THREE.MeshStandardMaterial({ color: 0xa0a0a0, depthWrite: false })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI / 2 - 0.05;

  const cursorGeo = new THREE.SphereGeometry(0.5, 16, 16);
  const cursorMat = new THREE.MeshBasicMaterial({ color: 0x5f8568, transparent: true, opacity: 0.8 });
  cursorMesh = new THREE.Mesh(cursorGeo, cursorMat);
  scene.add(cursorMesh);

  window.addEventListener('resize', onWindowResize);
  renderer.render(scene, camera);
};

// --- 加载模型 ---
const loadModels = () => {
  const loader = new GLTFLoader();

  // 配置DracoLoader处理压缩模型
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('/draco/');
  loader.setDRACOLoader(dracoLoader);

  partsConfig.forEach(config => {
    loader.load(
      config.url,
      (gltf) => {
        const model = gltf.scene;
        model.scale.set(200, 200, 200);
        model.position.set(config.startPos.x, config.startPos.y, config.startPos.z);

        model.traverse((child) => {
          if (child.isMesh) {
            child.castShadow = true;
            child.receiveShadow = true;
            if (child.material) {
              child.material.transparent = false;
              child.material.opacity = 1;
              child.material.depthWrite = true;
              child.material.side = THREE.DoubleSide;
            }
          }
        });

        model.userData = { id: config.id, isAssembled: config.id === 'arch' };
        scene.add(model);
        draggableObjects.push(model);
      },
      (xhr) => {
        console.log((xhr.loaded / xhr.total * 100) + '% loaded');
      },
      (error) => {
        console.error('模型加载错误:', error);
      }
    );
  });
};

// ==========================================
// 2. 处理手部跟踪数据
// ==========================================
const processHandTracking = (handData) => {
  if (!handData || !handData.landmarks) {
    hasHand = false;
    rawPinching = false;
    return;
  }

  hasHand = true;
  const landmarks = handData.landmarks;
  const indexTip = landmarks[8];
  const thumbTip = landmarks[4];

  if (!indexTip || !thumbTip) {
    hasHand = false;
    rawPinching = false;
    return;
  }

  const dist = Math.hypot(indexTip.x - thumbTip.x, indexTip.y - thumbTip.y);
  if (!rawPinching && dist < 0.04) rawPinching = true;
  else if (rawPinching && dist > 0.065) rawPinching = false;

  const cursorX = (indexTip.x + thumbTip.x) / 2;
  const cursorY = (indexTip.y + thumbTip.y) / 2;
  targetMouse.x = -(cursorX * 2 - 1);
  targetMouse.y = -(cursorY * 2 - 1);
};

// ==========================================
// 3. 高频渲染：相对吸附拼接逻辑
// ==========================================
const updateInteraction = () => {
  if (!hasHand) {
    cursorMesh.position.set(999, 999, 999);
    if (draggedObject || isRotatingCamera) {
      draggedObject = null;
      isRotatingCamera = false;
      controls.enabled = true;
      isPinching = false;
      cursorMesh.material.color.setHex(0x5f8568);
    }
    return;
  }

  // 增强鼠标位置平滑
  smoothedMouse.lerp(targetMouse, 0.4);
  raycaster.setFromCamera(smoothedMouse, camera);
  const intersects = raycaster.intersectObjects(draggableObjects, true);

  // 改进深度计算，避免跳变
  if (intersects.length > 0) {
    targetDepth = intersects[0].distance;
  }
  // 增强深度平滑，减少Z轴噪点影响
  smoothedDepth += (targetDepth - smoothedDepth) * 0.1;
  raycaster.ray.at(smoothedDepth, cursorMesh.position);

  if (rawPinching && !isPinching) {
    if (intersects.length > 0) {
      controls.enabled = false;
      cursorMesh.material.color.setHex(0xb85c5c);

      let object = intersects[0].object;
      while (object.parent && !object.userData.id) object = object.parent;

      if (object.userData.isAssembled) {
        draggedObject = draggableObjects.find(obj => obj.userData.id === 'arch');
      } else {
        draggedObject = object;
      }

      dragPlane.setFromNormalAndCoplanarPoint(
        camera.getWorldDirection(dragPlane.normal),
        draggedObject.position
      );
      if (raycaster.ray.intersectPlane(dragPlane, intersectionPoint)) {
        offset.copy(intersectionPoint).sub(draggedObject.position);
      }
    } else {
      controls.enabled = false;
      isRotatingCamera = true;
      cursorMesh.material.color.setHex(0x58758f);
      lastMouseX = smoothedMouse.x;
      lastMouseY = smoothedMouse.y;
    }
  }
  else if (rawPinching && isPinching) {
    if (draggedObject) {
      if (raycaster.ray.intersectPlane(dragPlane, intersectionPoint)) {
        const newPos = intersectionPoint.sub(offset);
        const delta = newPos.clone().sub(draggedObject.position);
        draggedObject.position.copy(newPos);

        if (draggedObject.userData.id === 'arch') {
          draggableObjects.forEach(obj => {
            if (obj.userData.id !== 'arch' && obj.userData.isAssembled) {
              obj.position.add(delta);
            }
          });
        }
      }
    }
    else if (isRotatingCamera) {
      const deltaX = smoothedMouse.x - lastMouseX;
      const deltaY = smoothedMouse.y - lastMouseY;
      const center = controls.target;
      const spherical = new THREE.Spherical().setFromVector3(camera.position.clone().sub(center));

      spherical.theta -= deltaX * 3.0;
      spherical.phi += deltaY * 3.0;
      spherical.phi = Math.max(0.1, Math.min(Math.PI / 2 - 0.05, spherical.phi));

      camera.position.setFromSpherical(spherical).add(center);
      camera.lookAt(center);

      lastMouseX = smoothedMouse.x;
      lastMouseY = smoothedMouse.y;
    }
  }
  else if (!rawPinching && isPinching) {
    cursorMesh.material.color.setHex(0x5f8568);
    controls.enabled = true;

    if (draggedObject) {
      if (draggedObject.userData.id !== 'arch' && !draggedObject.userData.isAssembled) {
        const arch = draggableObjects.find(obj => obj.userData.id === 'arch');
        if (arch && draggedObject.position.distanceTo(arch.position) < SNAP_THRESHOLD) {
          draggedObject.position.copy(arch.position);
          draggedObject.userData.isAssembled = true;

          assembledCount.value += 1;
          if (assembledCount.value === partsConfig.length) {
            isGameWon.value = true;
          }
        }
      }
      draggedObject = null;
    }
    isRotatingCamera = false;
  }
  isPinching = rawPinching;
};

const onWindowResize = () => {
  if(camera && renderer){
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }
};

onMounted(async () => {
  initScene();
  loadModels();

  // 确保全局摄像头已连接
  if (!motionStore.isConnected) {
    await sceneStore.autoDetectCamera();
  }

  isLoadingAI.value = false;
  gameLoop();
});

const gameLoop = () => {
  animationId = requestAnimationFrame(gameLoop);
  if (!scene || !camera || !renderer) return;

  try {
    updateInteraction();
    if (controls) controls.update();
    renderer.render(scene, camera);
  } catch (error) {
    console.error("游戏循环错误:", error);
  }
};

onBeforeUnmount(() => {
  // 停止游戏循环
  if (animationId) {
    cancelAnimationFrame(animationId);
  }

  // 移除事件监听器
  window.removeEventListener('resize', onWindowResize);

  // 清理Three.js资源
  if (controls) {
    controls.dispose();
  }

  if (renderer) {
    // 从DOM中移除canvas元素
    if (renderer.domElement && renderer.domElement.parentNode) {
      renderer.domElement.parentNode.removeChild(renderer.domElement);
    }
    renderer.dispose();
  }

  // 清理场景资源
  if (scene) {
    scene.traverse((object) => {
      const mesh = object;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach((material) => {
        const texturedMaterial = material;
        texturedMaterial.map?.dispose();
        texturedMaterial.normalMap?.dispose();
        texturedMaterial.roughnessMap?.dispose();
        texturedMaterial.metalnessMap?.dispose();
        texturedMaterial.emissiveMap?.dispose();
        material.dispose();
      });
    });
    scene.clear();
  }
  draggableObjects.length = 0;
});
</script>

<style scoped>
.game-container {
  position: relative;
  width: 100%;
  height: 100vh;
  overflow: hidden;
  background-color: #000;
}

.canvas-container {
  width: 100%;
  height: 100%;
}

.ui-layer {
  position: absolute;
  top: 20px;
  left: 20px;
  color: #222;
  background: rgba(248, 247, 243, 0.96);
  border: 1px solid #d8d2c5;
  padding: 15px 25px;
  border-radius: 10px;
  pointer-events: none;
  box-shadow: 0 4px 12px rgba(0,0,0,0.2);
  z-index: 10;
}

.instructions {
  list-style: none;
  padding: 0;
  margin: 10px 0;
  font-size: 0.95rem;
}

.instructions li {
  margin: 5px 0;
}

.tips {
  color: #5f4b32;
  font-weight: bold;
  font-size: 0.9rem;
  margin-top: 10px;
}

.loading {
  color: #9a5b13;
  font-weight: bold;
}

.webcam-container {
  position: absolute;
  bottom: 20px;
  right: 20px;
  width: 240px;
  height: 180px;
  border-radius: 12px;
  overflow: hidden;
  border: 3px solid #fff;
  box-shadow: 0 4px 12px rgba(0,0,0,0.5);
  z-index: 10;
  background-color: #333;
}

.webcam-container video {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transform: scaleX(-1);
}

.win-message {
  margin-top: 15px;
  padding: 10px;
  background-color: #2f6b4f;
  color: white;
  font-weight: bold;
  border-radius: 5px;
  text-align: center;
}
</style>
