import { defineStore } from 'pinia';
import { ref, computed, shallowRef } from 'vue';
import { type UnifiedDataPacket, RecognitionMode } from '@/types/motion';
import { KinectConnector, MediaPipeConnector, type DataConnector } from '@/core/DataConnector';

export const useMotionStore = defineStore('motion', () => {
  const currentMode = ref<RecognitionMode>(RecognitionMode.NONE);
  const currentData = ref<UnifiedDataPacket | null>(null);
  const isConnected = ref(false);
  const isConnecting = ref(false); //  新增：连接锁
  const error = ref<string | null>(null);
  
  //  优化：使用 shallowRef 存储连接器，避免内部状态被 Vue 深度代理导致性能问题
  const connector = shallowRef<DataConnector | null>(null);
  
  // Getter
  const currentPerson = computed(() => currentData.value?.persons?.[0] || null);
  const currentGesture = computed(() => currentPerson.value?.gesture || 'none');
  const currentMotion = computed(() => currentPerson.value?.motion || 'standing');
  
  // Actions
  const switchMode = async (mode: RecognitionMode | string): Promise<void> => {
    //  优化：防止并发切换
    if (isConnecting.value) {
      console.warn(' 正在连接摄像头，请勿频繁操作');
      return;
    }

    const recognitionMode = typeof mode === 'string' ? 
      (mode === 'kinect' ? RecognitionMode.KINECT : 
       mode === 'mediapipe' ? RecognitionMode.MEDIAPIPE : 
       RecognitionMode.NONE) : mode;

    // 如果当前已经是这个模式且已连接，直接返回
    if (currentMode.value === recognitionMode && isConnected.value) {
      return;
    }

    isConnecting.value = true;
    error.value = null;

    try {
      await disconnect(); // 确保先彻底断开旧连接
      
      currentMode.value = recognitionMode;
      let newConnector: DataConnector | null = null;

      switch (recognitionMode) {
        case RecognitionMode.KINECT:
          newConnector = new KinectConnector();
          break;
        case RecognitionMode.MEDIAPIPE:
          newConnector = new MediaPipeConnector();
          break;
      }
      
      if (newConnector) {
        connector.value = newConnector;
        await newConnector.connect();
        isConnected.value = true;
        
        newConnector.onData((data: UnifiedDataPacket) => {
          currentData.value = data;
        });
      }
    } catch (err: any) {
      error.value = `切换到${recognitionMode}模式失败: ${err.message}`;
      isConnected.value = false;
      currentMode.value = RecognitionMode.NONE;
      await disconnect(); // 出错时也要清理垃圾
      throw err; // 将错误抛出给 sceneStore 处理
    } finally {
      isConnecting.value = false;
    }
  };
  
  const disconnect = async (): Promise<void> => {
    if (connector.value) {
      connector.value.disconnect();
      connector.value = null;
    }
    isConnected.value = false;
    currentData.value = null;
  };
  
  return {
    currentMode,
    currentData,
    isConnected,
    isConnecting,
    error,
    currentPerson,
    currentGesture,
    currentMotion,
    switchMode,
    disconnect
  };
});