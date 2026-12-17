import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

// 开启 three.js 文件级缓存：同一模型/HDR 只在首次下载，路由切换不再重复加载
THREE.Cache.enabled = true;

export interface RoutePoint {
  x: number;
  y: number;
  z: number;
  rotationY?: number;
}

export interface SceneConfig {
  container: HTMLElement;
  modelPath: string;
  initialPosition: { x: number; y: number; z: number };
  moveSpeed?: number;
  scale?: number;
  fov?: number;
  backgroundImage?: string;
  backgroundType?: 'image' | 'hdr';
  modelOffset?: { x: number; y: number; z: number };
  useDefaultLights?: boolean;
  exposure?: number;
  /** GLB 渲染网格通常包含地面和内部面，不适合作为直接碰撞体。 */
  enableCollision?: boolean;
  onLoadProgress?: (progress: number) => void; // 模型加载进度回调（0-100）
  onLoadComplete?: () => void; // 模型加载完成回调
}

export class SceneController {
  private scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private dracoLoader?: DRACOLoader;
  private backgroundTexture?: THREE.Texture;
  private model?: THREE.Group;
  private clock: THREE.Clock = new THREE.Clock();
  private animationFrameId = 0;
  private isDisposed = false;
  private readonly forwardDirection = new THREE.Vector3();
  private readonly movementDirection = new THREE.Vector3();
  private readonly rayOrigin = new THREE.Vector3();
  private readonly rayAxis = new THREE.Vector3(0, 1, 0);
  private readonly collisionDirection = new THREE.Vector3();
  private readonly movementEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly resizeHandler = () => this.onWindowResize();

  private isMoving = false;
  private isMovingBack = false; // 键盘后退（WASD 的 S）
  private moveSpeed = 0.08;
  private speedMultiplier = 1; // 当前速度倍率（每帧向目标平滑过渡）
  private targetSpeedMultiplier = 1; // 目标速度倍率（挥臂频率控制）
  private readonly referenceFrameRate = 60;
  private readonly maxMovementDelta = 1 / 20;
  private modelPath: string;
  private scale = 1;
  private modelOffset?: { x: number; y: number; z: number };
  private collisionEnabled = false;

  /** 步进距离：一次挥臂迈出的一步（与 text/测试/index.html 的 stepDistance = 2.5 一致） */
  public static readonly DEFAULT_STEP_DISTANCE = 2.5;

  private maxPitch = Math.PI / 10;

  //  碰撞检测相关
  private raycaster = new THREE.Raycaster();
  private collisionDistance = 0.24; // 安全距离（贴近墙面才阻挡，保证行走流畅）

  // ‍ 镜头浮动(Head Bobbing)相关
  private baseY: number; // 相机的基准高度 (比如 1.7m)
  private bobTimer = 0; // 步伐计时器
  private bobFrequency = 15; // 步伐频率（数值越大，步伐越快）
  private bobAmplitude = 0.035; // 浮动幅度（数值越大，上下起伏越剧烈）

  //  平滑过渡(Lerp)专用的旋转变量
  private targetRotationY = 0;
  private currentRotationY = 0;
  private targetRotationX = 0;
  private currentRotationX = 0;

  // 当前每一帧的旋转速度
  private turnSpeedY = 0;

  private onLoadProgress?: (progress: number) => void;
  private onLoadComplete?: () => void;

  constructor(config: SceneConfig) {
    const { container, modelPath, initialPosition, moveSpeed = 0.08, scale = 1, fov = 75, backgroundImage, backgroundType = 'image', modelOffset, useDefaultLights = true, exposure = 1.2, enableCollision = false, onLoadProgress, onLoadComplete } = config;

    this.modelPath = modelPath;
    this.moveSpeed = moveSpeed;
    this.scale = scale;
    this.modelOffset = modelOffset;
    this.collisionEnabled = enableCollision;
    this.onLoadProgress = onLoadProgress;
    this.onLoadComplete = onLoadComplete;
    
    // ‍ 记录初始高度作为行走的基础平面高度
    this.baseY = initialPosition.y;

    this.scene = new THREE.Scene();
    this.setupBackground(backgroundImage, backgroundType);

    this.camera = new THREE.PerspectiveCamera(fov, container.clientWidth / container.clientHeight, 0.1, 2000);
    this.camera.rotation.order = 'YXZ';
    this.camera.position.set(initialPosition.x, initialPosition.y, initialPosition.z);

    this.targetRotationY = this.camera.rotation.y;
    this.currentRotationY = this.camera.rotation.y;
    this.targetRotationX = this.camera.rotation.x;
    this.currentRotationX = this.camera.rotation.x;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); // 高分屏限制 2 倍，避免渲染压力过大
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = exposure;
    container.appendChild(this.renderer.domElement);

    if (useDefaultLights) {
      this.setupLights();
    }
    this.loadModel();
    this.animate();

    window.addEventListener('resize', this.resizeHandler);
  }

  public setTurnSpeed(speedY: number): void {
    this.turnSpeedY = speedY;
  }

  /**
   * 直接设置相机目标朝向（照搬 text/测试/index.html 的 targetYaw/targetPitch）：
   * 只写目标角度，由 animate 主循环按 0.1 系数平滑插值到目标值。
   *
   * 注意：与键盘增量转向（setTurnSpeed）共用 targetRotationY，二者由调用方
   * 保证互斥（键盘激活时体感 watch 直接 return；键盘松键时 setTurnSpeed(0)）。
   */
  public setTargetRotation(yaw: number, pitch: number): void {
    this.targetRotationY = yaw;
    this.targetRotationX = Math.max(-this.maxPitch, Math.min(this.maxPitch, pitch));
  }

  public setMoving(moving: boolean): void {
    this.isMoving = moving;
  }

  public setBackward(moving: boolean): void {
    this.isMovingBack = moving;
  }

  // 设置目标移动速度倍率（挥臂频率控制：0.2 ~ 3），实际速度每帧平滑逼近
  public setSpeedMultiplier(multiplier: number): void {
    this.targetSpeedMultiplier = Math.min(3, Math.max(0.2, multiplier));
  }

  /**
   * 朝当前朝向迈出固定一步（照搬 text/测试/index.html 的 triggerStep 方法）：
   * 按相机当前朝向（rotation.y）计算前进向量，一次性位移 stepDistance；
   * 保留扇形多射线碰撞检测（撞墙截断、不穿模）与一次镜头浮动。
   */
  public stepForward(stepDistance = SceneController.DEFAULT_STEP_DISTANCE): void {
    // 1. 获取当前朝向的正前方单位向量（与持续移动共用同一方向算法）
    const forwardDirection = this.forwardDirection.set(0, 0, -1);
    this.movementEuler.set(0, this.camera.rotation.y, 0, 'YXZ');
    forwardDirection.applyEuler(this.movementEuler).normalize();

    let moveDistance = stepDistance;

    // 2. 扇形多射线碰撞检测：命中墙体时把一步截断到碰撞点前，不穿模
    if (this.collisionEnabled && this.model) {
      const rayOrigin = this.rayOrigin.set(
        this.camera.position.x + forwardDirection.x * 0.08,
        this.baseY - 0.9,
        this.camera.position.z + forwardDirection.z * 0.08,
      );
      const angles = [0, -Math.PI / 12, Math.PI / 12, -Math.PI / 6, Math.PI / 6, -Math.PI / 4, Math.PI / 4, -Math.PI / 3, Math.PI / 3]; // 9 根射线覆盖前方 ±60° 扇面
      let nearestHit = stepDistance;
      for (const angle of angles) {
        const rayDirection = this.collisionDirection.copy(forwardDirection).applyAxisAngle(this.rayAxis, angle);
        this.raycaster.set(rayOrigin, rayDirection);
        this.raycaster.far = stepDistance + this.collisionDistance;
        const hits = this.raycaster.intersectObject(this.model, true);
        const hit = hits[0];
        if (hit) {
          const freeDistance = Math.max(0, hit.distance - this.collisionDistance);
          if (freeDistance < nearestHit) nearestHit = freeDistance;
        }
      }
      moveDistance = Math.min(stepDistance, nearestHit);
    }

    if (moveDistance <= 0) return; // 贴着墙面，迈不出去

    // 3. 执行一步位移（index.html: position.add(forward.multiplyScalar(stepDistance))）
    this.camera.position.addScaledVector(forwardDirection, moveDistance);

    // 4. 一步的镜头浮动（Head Bobbing）
    this.bobTimer += 1.2;
    this.camera.position.y = this.baseY + Math.sin(this.bobTimer) * this.bobAmplitude;
  }

  private updateMovement(deltaTime: number): void {
    // 1. 获取当前相机的正前方单位向量
    const forwardDirection = this.forwardDirection.set(0, 0, -1);
    this.movementEuler.set(0, this.camera.rotation.y, 0, 'YXZ');
    forwardDirection.applyEuler(this.movementEuler).normalize();

    let canMove = this.isMoving || this.isMovingBack;
    const directionFactor = this.isMovingBack ? -1 : 1;
    // moveSpeed 原本是“每帧距离”。换算到时间后，保持 60 FPS 时的现有速度，
    // 同时避免刷新率波动或页面短暂卡顿时产生忽快忽慢的前进体验。
    // 速度平滑过渡（每帧向目标倍率逼近 12%），档位切换不突兀
    this.speedMultiplier += (this.targetSpeedMultiplier - this.speedMultiplier) * 0.12;

    const moveDistance = this.moveSpeed
      * this.speedMultiplier
      * this.referenceFrameRate
      * Math.min(deltaTime, this.maxMovementDelta);

    // 2. 扇形多射线防穿模检测。必须逐帧计算：缓存上一帧的阻挡结果会让
    // 前进在墙体边缘出现“走两帧、停一帧”的抖动，后退因没有命中墙体而不明显。
    if (this.collisionEnabled && this.model && canMove) {
      const movementDirection = this.movementDirection.copy(forwardDirection).multiplyScalar(directionFactor);
      const rayOrigin = this.rayOrigin.set(
        this.camera.position.x + movementDirection.x * 0.08,
        this.baseY - 0.9,
        this.camera.position.z + movementDirection.z * 0.08,
      );
      const collisionRange = moveDistance + this.collisionDistance;
      const angles = [0, -Math.PI/12, Math.PI/12, -Math.PI/6, Math.PI/6, -Math.PI/4, Math.PI/4, -Math.PI/3, Math.PI/3]; // 9 根射线覆盖前方 ±60° 扇面

      for (const angle of angles) {
        const rayDirection = this.collisionDirection.copy(movementDirection).applyAxisAngle(this.rayAxis, angle);
        this.raycaster.set(rayOrigin, rayDirection);
        this.raycaster.far = collisionRange;

        if (this.raycaster.intersectObject(this.model, true).length > 0) {
          canMove = false;
          break;
        }
      }
    }

    // 3. 执行物理位移与浮动效果
    if (canMove) {
      // 向前移动
      this.camera.position.addScaledVector(forwardDirection, moveDistance * directionFactor);

      // ‍ 行走时的镜头上下浮动计算
      this.bobTimer += deltaTime * this.bobFrequency;
      // 使用正弦波 Math.sin 计算当前的 Y 轴偏移量
      this.camera.position.y = this.baseY + Math.sin(this.bobTimer) * this.bobAmplitude;
    } else {
      // ‍ 如果停下来了（没在走或者撞墙了），让镜头平滑恢复到原本的正常身高
      this.bobTimer = 0; 
      this.camera.position.y += (this.baseY - this.camera.position.y) * 0.1;
    }
  }

  private setupBackground(url?: string, type?: string): void {
    if (!url) {
      this.scene.background = new THREE.Color(0x87ceeb);
      return;
    }
    if (type === 'hdr') {
      new HDRLoader().load(url, (texture) => {
        if (this.isDisposed) {
          texture.dispose();
          return;
        }
        this.backgroundTexture = texture;
        texture.mapping = THREE.EquirectangularReflectionMapping;
        this.scene.background = texture;
        // 环境贴图提供 IBL 光照：模型明暗依赖它，去掉会导致模型纯黑
        this.scene.environment = texture;
      });
    } else {
      new THREE.TextureLoader().load(url, (texture) => {
        if (this.isDisposed) {
          texture.dispose();
          return;
        }
        this.backgroundTexture = texture;
        texture.mapping = THREE.EquirectangularReflectionMapping;
        texture.colorSpace = THREE.SRGBColorSpace;
        this.scene.background = texture;
      });
    }
  }

  private setupLights(): void {
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.8));
    const sun = new THREE.DirectionalLight(0xffffff, 1.2);
    sun.position.set(10, 20, 10);
    this.scene.add(sun);
  }

  private loadModel(): void {
    const loader = new GLTFLoader();
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('/draco/');
    this.dracoLoader = dracoLoader;
    loader.setDRACOLoader(dracoLoader);

    loader.load(
      this.modelPath,
      (gltf) => {
        this.model = gltf.scene;

        const box = new THREE.Box3().setFromObject(this.model);
        const center = new THREE.Vector3();
        box.getCenter(center);
        this.model.position.set(-center.x, -box.min.y, -center.z);
        if (this.modelOffset) {
          this.model.position.add(new THREE.Vector3(this.modelOffset.x, this.modelOffset.y, this.modelOffset.z));
        }
        this.model.scale.set(this.scale, this.scale, this.scale);

        this.scene.add(this.model);

        this.model.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            materials.forEach((mat) => {
              mat.side = THREE.FrontSide;
              mat.depthWrite = true;
              mat.depthTest = true;
            });
          }
        });

        this.onLoadProgress?.(100);
        this.onLoadComplete?.();
      },
      (event) => {
        if (event.lengthComputable && this.onLoadProgress) {
          this.onLoadProgress(Math.round((event.loaded / event.total) * 100));
        }
      },
      (error) => {
        console.error('模型加载失败:', error);
        this.onLoadComplete?.();
      }
    );
  }

  private animate(): void {
    if (this.isDisposed) return;
    this.animationFrameId = requestAnimationFrame(() => this.animate());

    // 获取两帧之间的时间差（用于让浮动速度在不同刷新率的显示器下保持一致）
    const deltaTime = this.clock.getDelta();

    // 根据当前速度，增加目标旋转角度
    this.targetRotationY += this.turnSpeedY;

    // 核心平滑算法 (Lerp)
    this.currentRotationY += (this.targetRotationY - this.currentRotationY) * 0.1;
    this.currentRotationX += (this.targetRotationX - this.currentRotationX) * 0.1;

    // 将平滑后的值赋给相机
    this.camera.rotation.y = this.currentRotationY;
    this.camera.rotation.x = this.currentRotationX;

    // 传入 deltaTime 执行位移与浮动
    this.updateMovement(deltaTime);
    
    this.renderer.render(this.scene, this.camera);
  }

  private onWindowResize(): void {
    const container = this.renderer.domElement.parentElement;
    if (container && container.clientWidth > 0 && container.clientHeight > 0) {
      this.camera.aspect = container.clientWidth / container.clientHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(container.clientWidth, container.clientHeight);
    }
  }

  public destroy(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    cancelAnimationFrame(this.animationFrameId);
    window.removeEventListener('resize', this.resizeHandler);
    this.renderer.dispose();
    this.dracoLoader?.dispose();
    this.dracoLoader = undefined;
    if (this.model) {
      this.model.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry.dispose();
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          materials.forEach((material) => material.dispose());
        }
      });
      this.scene.remove(this.model);
    }
    this.backgroundTexture?.dispose();
    this.backgroundTexture = undefined;
    this.scene.environment = null;
    this.scene.background = null;
    this.renderer.domElement.remove();
  }
}
