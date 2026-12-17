import { defineStore } from 'pinia';
import { useMotionStore } from './motion';

let cameraDetectionPromise: Promise<'kinect' | 'mediapipe' | null> | null = null;

export const useSceneStore = defineStore('scene', {
  state: () => ({
    currentScene: 'zhuanchan',
    isCameraConnected: false,
    cameraMode: 'mediapipe' as 'kinect' | 'mediapipe',
  }),

  getters: {
    isMoving: (state) => {
      const motionStore = useMotionStore();
      if (!motionStore.currentData || !motionStore.currentData.persons) {
        return false;
      }
      const person = motionStore.currentData.persons[0];
      return person && (person.motion === 'walking' || person.motion === 'running');
    },
  },

  actions: {
    async switchCameraMode(mode: 'kinect' | 'mediapipe') {
      const motionStore = useMotionStore();
      try {
        await motionStore.switchMode(mode);
        this.cameraMode = mode;
        this.isCameraConnected = motionStore.isConnected;
        return true;
      } catch (error) {
        console.error('切换相机模式失败:', error);
        this.isCameraConnected = false;
        return false;
      }
    },

    autoDetectCamera(): Promise<'kinect' | 'mediapipe' | null> {
      // 多个页面组件可能在同一时刻请求设备；复用同一个任务，避免连接器互相断开。
      if (cameraDetectionPromise) return cameraDetectionPromise;

      cameraDetectionPromise = this.detectCamera();
      return cameraDetectionPromise.finally(() => {
        cameraDetectionPromise = null;
      });
    },

    async detectCamera(): Promise<'kinect' | 'mediapipe' | null> {
      const motionStore = useMotionStore();

      // 开发环境默认只启用本机摄像头。远程 Kinect 必须显式开启，避免浏览器对
      // 未配置 CORS 的 Socket.IO 地址发起预检并在控制台报错。
      if (import.meta.env.VITE_ENABLE_KINECT === 'true') {
        try {
          await motionStore.switchMode('kinect');
          if (motionStore.isConnected) {
            this.cameraMode = 'kinect';
            this.isCameraConnected = true;
            console.log('使用 Kinect 摄像头');
            return 'kinect';
          }
        } catch {
          console.warn('Kinect 不可用，改用本机摄像头。');
        }
      }

      // 使用 MediaPipe (笔记本摄像头)
      try {
        await motionStore.switchMode('mediapipe');
        this.cameraMode = 'mediapipe';
        this.isCameraConnected = motionStore.isConnected;
        console.log(' 使用笔记本摄像头');
        return 'mediapipe';
      } catch (error) {
        console.error(' 所有相机模式都连接失败:', error);
        this.isCameraConnected = false;
        return null;
      }
    },

    setCurrentScene(scene: string) {
      this.currentScene = scene;
    },

    disconnectCamera() {
      const motionStore = useMotionStore();
      motionStore.disconnect();
      this.isCameraConnected = false;
    },
  },
});
