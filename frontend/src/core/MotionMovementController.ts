import type { Keypoint3D, PersonData } from '@/types/motion';

export interface MotionStepEvent {
  /** 本帧是否发生一次完整挥臂（举起→放下）= 迈一步 */
  step: boolean;
  source: 'arm-swing' | 'none';
}

const MIN_CONFIDENCE = 0.35;
/** 举起判定容差：手腕高于「肩部 + 肩宽×该系数」即视为举起。
 *  等价于 index.html 的 wrist.y < shoulder.y + 0.05（MediaPipe 归一化坐标下 0.05 ≈ 0.3×肩宽），
 *  用相对肩宽适配 Kinect（米）与 MediaPipe（归一化）两种关键点坐标。 */
const RAISE_TOLERANCE = 0.3;
/** 两次迈步的最小间隔（防抖：防止快速抖动或帧噪声连续触发） */
const MIN_STEP_INTERVAL_MS = 200;

function usable(point?: Keypoint3D): point is Keypoint3D {
  return !!point && Number.isFinite(point.x) && Number.isFinite(point.y)
    && (point.confidence ?? 1) >= MIN_CONFIDENCE;
}

function point(keypoints: Record<string, Keypoint3D>, ...names: string[]): Keypoint3D | undefined {
  return names.map((name) => keypoints[name]).find(usable);
}

/**
 * 体感移动控制器：完全沿用 text/测试/index.html 的姿态检测方法——
 * 「揮動手臂一次，朝當前方向邁進一步」：
 * 手腕举起（wrist.y < shoulder.y + 阈值）置 armUpState，
 * 放下时触发一次迈步（step 事件），由 SceneController.stepForward() 执行。
 */
export class MotionMovementController {
  private armUpState = false;
  private lastStepAt = 0;

  update(person?: PersonData | null, now = performance.now()): MotionStepEvent {
    if (!person?.keypoints) {
      this.reset();
      return { step: false, source: 'none' };
    }

    const keypoints = person.keypoints;
    const leftShoulder = point(keypoints, 'left_shoulder');
    const rightShoulder = point(keypoints, 'right_shoulder');
    if (!leftShoulder || !rightShoulder) {
      return { step: false, source: 'none' };
    }

    const shoulderWidth = Math.max(Math.abs(leftShoulder.x - rightShoulder.x), 0.08);
    const leftWrist = point(keypoints, 'left_wrist', 'left_hand');
    const rightWrist = point(keypoints, 'right_wrist', 'right_hand');
    const isLeftRaised = !!leftWrist && leftWrist.y < leftShoulder.y + RAISE_TOLERANCE * shoulderWidth;
    const isRightRaised = !!rightWrist && rightWrist.y < rightShoulder.y + RAISE_TOLERANCE * shoulderWidth;
    const isAnyHandUp = isLeftRaised || isRightRaised;

    // 举起 → 放下 完成一次挥臂（与 index.html 的 armUpState 状态机一致）
    if (isAnyHandUp && !this.armUpState) {
      this.armUpState = true;
    } else if (!isAnyHandUp && this.armUpState) {
      this.armUpState = false;
      if (now - this.lastStepAt >= MIN_STEP_INTERVAL_MS) {
        this.lastStepAt = now;
        return { step: true, source: 'arm-swing' };
      }
    }

    return { step: false, source: 'none' };
  }

  reset(): void {
    this.armUpState = false;
    this.lastStepAt = 0;
  }
}