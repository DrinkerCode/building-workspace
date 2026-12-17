// 统一定义前后端数据格式
export enum GestureType {
  NONE = 'none',
  FIST = 'fist',
  WAVE = 'wave',
  POINTING = 'pointing',
  THUMBS_UP = 'thumbs_up'
}

export enum MotionType {
  STANDING = 'standing',
  WALKING = 'walking',
  RUNNING = 'running',
  JUMPING = 'jumping'
}

export interface Keypoint3D {
  x: number;  // 米
  y: number;
  z: number;
  confidence: number;
}

export interface HandLandmark {
  x: number;
  y: number;
  z: number;
  visibility: number;
}

export interface HandData {
  landmarks: HandLandmark[];
  handedness: 'Left' | 'Right';
}

export interface PersonData {
  id: number;
  gesture: string;
  motion: string;
  speed_level?: number; // 挥臂频率速度等级 0-3
  skeleton_ready?: boolean; // 骨骼绑定完成（头部+双臂稳定可见）
  swing_event?: boolean; // 本帧发生一次有效挥臂
  swing_count?: number; // 累计有效挥臂次数
  keypoints: Record<string, Keypoint3D>;
  hands?: HandData[];
}

export interface UnifiedDataPacket {
  mode: 'kinect' | 'webcam';
  timestamp: number;
  persons: PersonData[];
  fps?: number;
  frame_id?: number;
}

// 模式枚举
export enum RecognitionMode {
  MEDIAPIPE = 'mediapipe',
  KINECT = 'kinect',
  NONE = 'none'
}
