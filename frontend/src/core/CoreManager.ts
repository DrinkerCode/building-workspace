import { useMotionStore } from '@/stores/motion';
import { useSceneStore } from '@/stores/scene';
import type { UnifiedDataPacket } from '@/types/motion';
import { SceneController, type SceneConfig } from './SceneController';

export class CoreManager {
  private static instance: CoreManager | undefined;
  private sceneControllers: Map<string, SceneController> = new Map();
  private isInitializing = false; // 添加防并发锁

  // 懒加载 stores，确保 Pinia 已经挂载
  private get motionStore() { return useMotionStore(); }
  private get sceneStore() { return useSceneStore(); }

  public static getInstance(): CoreManager {
    if (!CoreManager.instance) {
      CoreManager.instance = new CoreManager();
    }
    return CoreManager.instance;
  }

  public async initialize(): Promise<void> {
    if (this.isInitializing || this.isCameraConnected()) return; // 防止重复初始化
    
    try {
      this.isInitializing = true;
      // 自动检测并连接相机
      await this.sceneStore.autoDetectCamera();
      console.log(' CoreManager: 初始化完成');
    } catch (error) {
      console.error(' CoreManager: 初始化失败:', error);
      throw error;
    } finally {
      this.isInitializing = false;
    }
  }

  // 切换相机模式
  public async switchCameraMode(mode: 'kinect' | 'mediapipe'): Promise<boolean> {
    return this.sceneStore.switchCameraMode(mode);
  }

  // 断开相机连接
  public disconnectCamera(): void {
    this.sceneStore.disconnectCamera();
  }

  // 切换场景
  public switchScene(sceneName: string): void {
    this.sceneStore.setCurrentScene(sceneName);
  }

  // 创建场景控制器
  public createSceneController(sceneName: string, config: SceneConfig): SceneController {
    // 如果已存在，先销毁
    if (this.sceneControllers.has(sceneName)) {
      this.sceneControllers.get(sceneName)?.destroy();
    }

    const controller = new SceneController(config);
    this.sceneControllers.set(sceneName, controller);
    return controller;
  }

  // 获取场景控制器
  public getSceneController(sceneName: string): SceneController | undefined {
    return this.sceneControllers.get(sceneName);
  }

  // 销毁场景控制器
  public destroySceneController(sceneName: string): void {
    const controller = this.sceneControllers.get(sceneName);
    if (controller) {
      controller.destroy();
      this.sceneControllers.delete(sceneName);
    }
  }

  // 销毁所有场景控制器
  public destroyAllSceneControllers(): void {
    for (const [sceneName, controller] of this.sceneControllers.entries()) {
      controller.destroy();
    }
    this.sceneControllers.clear();
  }

  // 获取当前相机模式
  public getCurrentCameraMode(): 'kinect' | 'mediapipe' {
    return this.sceneStore.cameraMode;
  }

  // 获取相机连接状态
  public isCameraConnected(): boolean {
    return this.sceneStore.isCameraConnected;
  }

  // 获取当前场景
  public getCurrentScene(): string {
    return this.sceneStore.currentScene;
  }

  // 获取运动数据
  public getMotionData() {
    return this.motionStore.currentData;
  }

  // 订阅运动数据变化
  public onMotionDataChange(callback: (data: UnifiedDataPacket | null) => void): () => void {
    const unsubscribe = this.motionStore.$subscribe((mutation, state) => {
      callback(state.currentData);
    });
    return unsubscribe;
  }

  // 订阅场景变化
  public onSceneChange(callback: (scene: string) => void): () => void {
    const unsubscribe = this.sceneStore.$subscribe((mutation, state) => {
      callback(state.currentScene);
    });
    return unsubscribe;
  }

  // 销毁核心管理器
  public destroy(): void {
    this.destroyAllSceneControllers();
    this.sceneStore.disconnectCamera();
    CoreManager.instance = undefined;
  }
}

export const coreManager = CoreManager.getInstance();
