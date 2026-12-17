import { onMounted, onUnmounted } from 'vue';
import type { SceneController } from './SceneController';

/**
 * WASD / 方向键 键盘控制场景移动（作为体感识别的补充方式）
 *
 * @param getController 获取当前 SceneController 实例
 * @param isEnabled     是否允许键盘控制（例如 UI 弹窗/播放视频期间返回 false 锁定）
 *
 * 键位：W/ 前进、S/ 后退、A/ 左转、D/ 右转
 */
export function useKeyboardControl(
  getController: () => SceneController | null,
  isEnabled: () => boolean = () => true
) {
  const activeKeys = new Set<string>();
  const TURN_SPEED = 0.03; // 键盘转向角速度（弧度/帧）
  const MOVE_KEYS = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

  const apply = () => {
    const sc = getController();
    if (!sc) return;

    // 被 UI 锁定或控制器不可用时，清空移动/转向状态
    if (!isEnabled()) {
      sc.setMoving(false);
      sc.setBackward(false);
      sc.setTurnSpeed(0);
      return;
    }

    const w = activeKeys.has('KeyW') || activeKeys.has('ArrowUp');
    const s = activeKeys.has('KeyS') || activeKeys.has('ArrowDown');
    const a = activeKeys.has('KeyA') || activeKeys.has('ArrowLeft');
    const d = activeKeys.has('KeyD') || activeKeys.has('ArrowRight');

    // 前进/后退互斥：同时按下时保持不动
    sc.setMoving(w && !s);
    sc.setBackward(s && !w);

    // 转向：A/D 同时按下时相互抵消
    sc.setTurnSpeed((a ? -TURN_SPEED : 0) + (d ? TURN_SPEED : 0));
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (MOVE_KEYS.includes(e.code)) {
      e.preventDefault();
      activeKeys.add(e.code);
      apply();
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    if (activeKeys.delete(e.code)) {
      apply();
    }
  };

  // 窗口失焦时清空按键，避免"卡住"持续移动
  const onBlur = () => {
    if (activeKeys.size > 0) {
      activeKeys.clear();
      apply();
    }
  };

  onMounted(() => {
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
  });

  onUnmounted(() => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    activeKeys.clear();
  });

  // 返回是否处于键盘控制中，供体感 watch 判断"键盘优先"
  return { isActive: () => activeKeys.size > 0 };
}