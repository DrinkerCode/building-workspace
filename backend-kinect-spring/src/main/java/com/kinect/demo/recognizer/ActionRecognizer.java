package com.kinect.demo.recognizer;

import com.kinect.demo.model.Keypoint3D;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public class ActionRecognizer {
    // 历史数据用于平滑和轨迹分析
    private final Map<Integer, List<Map<String, Keypoint3D>>> history = new HashMap<>();
    private final int maxHistory = 15; // 增加历史帧数，更稳定
    
    // 新增：用于行走状态的连续帧验证
    private final Map<Integer, Integer> walkingFrameCounter = new HashMap<>();
    private final int WALKING_THRESHOLD_FRAMES = 5; // 必须连续5帧都检测到才判定为行走

    // 识别参数
    private final Map<String, Float> gestureThresholds = new HashMap<>() {
        {
            put("fist", 0.15f);      // 手部关节点平均距离阈值
            put("wave", 0.3f);       // 手腕水平移动幅度
            put("thumbs_up", 0.25f); // 拇指位置阈值
            put("open_hand", 0.3f);  // 手指展开阈值
        }
    };

    private final Map<String, Float> motionThresholds = new HashMap<>() {
        {
            put("walking", 0.2f);     // 提高脚踝垂直运动幅度阈值
            put("running", 0.35f);    // 提高跑步幅度阈值
            put("jumping", 0.3f);     // 跳跃幅度阈值
        }
    };
    
    // 新增：检查关键点可信度的阈值
    private static final float MIN_CONFIDENCE = 0.5f;

    public String recognizeGesture(Map<String, Keypoint3D> keypoints) {
        try {
            // 检查手部关键点是否存在
            Keypoint3D leftHand = keypoints.get("left_hand");
            Keypoint3D rightHand = keypoints.get("right_hand");
            Keypoint3D leftWrist = keypoints.get("left_wrist");
            Keypoint3D rightWrist = keypoints.get("right_wrist");

            if (leftHand == null || rightHand == null || leftWrist == null || rightWrist == null) {
                return "none";
            }

            // 1. 检测挥手（手腕水平移动）
            // 计算手腕相对身体中心的水平位移
            Keypoint3D spineMid = keypoints.get("spine_mid");
            if (spineMid != null) {
                float leftHorizontal = Math.abs(leftWrist.getX() - spineMid.getX());
                float rightHorizontal = Math.abs(rightWrist.getX() - spineMid.getX());

                if (leftHorizontal > gestureThresholds.get("wave") || rightHorizontal > gestureThresholds.get("wave")) {
                    return "wave";
                }
            }

            // 2. 检测握拳（需要手指关键点）
            // 这里简化：检查手部与手腕的距离
            float leftHandToWrist = calculateDistance(leftHand, leftWrist);
            float rightHandToWrist = calculateDistance(rightHand, rightWrist);

            if (leftHandToWrist < gestureThresholds.get("fist") && rightHandToWrist < gestureThresholds.get("fist")) {
                return "fist";
            }

            // 3. 检测竖起大拇指（需要拇指关键点）
            Keypoint3D leftThumb = keypoints.get("left_thumb");
            Keypoint3D rightThumb = keypoints.get("right_thumb");

            if (leftThumb != null && rightThumb != null) {
                // 检查拇指是否在手部上方
                if (leftThumb.getY() > leftHand.getY() + 0.05f) {
                    return "thumbs_up";
                }
                if (rightThumb.getY() > rightHand.getY() + 0.05f) {
                    return "thumbs_up";
                }
            }

        } catch (Exception e) {
            System.out.println("[手势识别出错] " + e.getClass().getName() + ": " + e.getMessage());
        }

        return "none";
    }

    public String recognizeMotion(Map<String, Keypoint3D> keypoints, Map<String, Keypoint3D> prevKeypoints, int personId) {
        try {
            if (detectArmSwing(keypoints, prevKeypoints)) {
                updateWalkingCounter(personId);
                if (getWalkingCounter(personId) >= WALKING_THRESHOLD_FRAMES) {
                    return "walking";
                }
            }
            // 检查腿部关键点
            Keypoint3D leftAnkle = keypoints.get("left_ankle");
            Keypoint3D rightAnkle = keypoints.get("right_ankle");
            Keypoint3D leftKnee = keypoints.get("left_knee");
            Keypoint3D rightKnee = keypoints.get("right_knee");
            Keypoint3D spineBase = keypoints.get("spine_base");

            // 1. 首先验证所有必要关键点是否存在且可信度足够
            if (leftAnkle == null || rightAnkle == null || leftKnee == null || rightKnee == null || spineBase == null) {
                resetWalkingCounter(personId);
                return "standing";
            }

            // 2. 检查关键点可信度
            if (leftAnkle.getConfidence() < MIN_CONFIDENCE || 
                rightAnkle.getConfidence() < MIN_CONFIDENCE ||
                leftKnee.getConfidence() < MIN_CONFIDENCE || 
                rightKnee.getConfidence() < MIN_CONFIDENCE) {
                resetWalkingCounter(personId);
                return "standing";
            }

            // 3. 更精确的行走检测：脚踝交替垂直运动 + 身体整体移动
            boolean detectedWalking = false;
            
            if (prevKeypoints != null && prevKeypoints.containsKey("spine_base")) {
                Keypoint3D prevSpine = prevKeypoints.get("spine_base");
                
                // 计算脚踝高度差
                float ankleHeightDiff = Math.abs(leftAnkle.getY() - rightAnkle.getY());
                
                // 计算身体向前移动距离（Z轴）
                float spineMovementZ = Math.abs(spineBase.getZ() - prevSpine.getZ());
                
                // 计算身体水平移动距离（X轴）
                float spineMovementX = Math.abs(spineBase.getX() - prevSpine.getX());
                
                // 更严格的条件：脚踝高度差 + 身体移动
                if (ankleHeightDiff > motionThresholds.get("walking") && 
                    (spineMovementZ > 0.03f || spineMovementX > 0.03f)) {
                    detectedWalking = true;
                }
                
                // 跑步检测（更严格）
                if (ankleHeightDiff > motionThresholds.get("running") && 
                    (spineMovementZ > 0.05f || spineMovementX > 0.05f)) {
                    updateWalkingCounter(personId);
                    if (getWalkingCounter(personId) >= WALKING_THRESHOLD_FRAMES) {
                        return "running";
                    }
                    return "standing";
                }
            }

            // 4. 使用连续帧验证
            if (detectedWalking) {
                updateWalkingCounter(personId);
                if (getWalkingCounter(personId) >= WALKING_THRESHOLD_FRAMES) {
                    return "walking";
                }
            } else {
                resetWalkingCounter(personId);
            }

            // 5. 检测跳跃（整体向上运动）
            if (prevKeypoints != null && prevKeypoints.containsKey("spine_base")) {
                Keypoint3D prevSpine = prevKeypoints.get("spine_base");
                float verticalSpeed = (spineBase.getY() - prevSpine.getY()) * 30; // 假设30FPS

                if (verticalSpeed > motionThresholds.get("jumping")) {
                    return "jumping";
                }
            }

            // 6. 检测下蹲（膝盖弯曲角度）
            Keypoint3D leftHip = keypoints.get("left_hip");
            Keypoint3D rightHip = keypoints.get("right_hip");
            if (leftHip != null && rightHip != null) {
                float kneeToAnkleLeft = Math.abs(leftKnee.getY() - leftAnkle.getY());
                float kneeToAnkleRight = Math.abs(rightKnee.getY() - rightAnkle.getY());

                if (kneeToAnkleLeft < 0.2f && kneeToAnkleRight < 0.2f) {
                    return "crouching";
                }
            }

        } catch (Exception e) {
            System.out.println("[动作识别出错] " + e.getClass().getName() + ": " + e.getMessage());
            resetWalkingCounter(0);
        }

        return "standing";
    }
    
    // 辅助方法：更新行走计数
    private void updateWalkingCounter(int personId) {
        int current = walkingFrameCounter.getOrDefault(personId, 0);
        walkingFrameCounter.put(personId, current + 1);
    }
    
    // 辅助方法：重置行走计数
    private void resetWalkingCounter(int personId) {
        walkingFrameCounter.put(personId, 0);
    }
    
    // 辅助方法：获取当前行走计数
    private int getWalkingCounter(int personId) {
        return walkingFrameCounter.getOrDefault(personId, 0);
    }

    private boolean detectArmSwing(Map<String, Keypoint3D> current, Map<String, Keypoint3D> previous) {
        if (current == null || previous == null) return false;
        Keypoint3D leftShoulder = current.get("left_shoulder");
        Keypoint3D rightShoulder = current.get("right_shoulder");
        Keypoint3D prevLeftShoulder = previous.get("left_shoulder");
        Keypoint3D prevRightShoulder = previous.get("right_shoulder");
        if (!isUsable(leftShoulder) || !isUsable(rightShoulder)
                || !isUsable(prevLeftShoulder) || !isUsable(prevRightShoulder)) return false;

        float shoulderWidth = Math.max(Math.abs(leftShoulder.getX() - rightShoulder.getX()), 0.08f);
        for (String side : new String[]{"left", "right"}) {
            Keypoint3D wrist = current.get(side + "_wrist");
            Keypoint3D previousWrist = previous.get(side + "_wrist");
            Keypoint3D shoulder = "left".equals(side) ? leftShoulder : rightShoulder;
            Keypoint3D previousShoulder = "left".equals(side) ? prevLeftShoulder : prevRightShoulder;
            if (!isUsable(wrist) || !isUsable(previousWrist)) continue;

            float currentX = wrist.getX() - shoulder.getX();
            float currentY = wrist.getY() - shoulder.getY();
            float previousX = previousWrist.getX() - previousShoulder.getX();
            float previousY = previousWrist.getY() - previousShoulder.getY();
            float delta = (float) Math.sqrt(
                    (currentX - previousX) * (currentX - previousX)
                            + (currentY - previousY) * (currentY - previousY));
            if (delta / shoulderWidth > 0.018f) return true;
        }
        return false;
    }

    private boolean isUsable(Keypoint3D point) {
        return point != null && point.getConfidence() >= MIN_CONFIDENCE;
    }

    private float calculateDistance(Keypoint3D kp1, Keypoint3D kp2) {
        if (kp1 == null || kp2 == null) {
            return Float.MAX_VALUE;
        }

        float dx = kp1.getX() - kp2.getX();
        float dy = kp1.getY() - kp2.getY();
        float dz = kp1.getZ() - kp2.getZ();

        return (float) Math.sqrt(dx * dx + dy * dy + dz * dz);
    }

    public void updateHistory(int personId, Map<String, Keypoint3D> keypoints) {
        if (!history.containsKey(personId)) {
            history.put(personId, new ArrayList<>());
        }

        List<Map<String, Keypoint3D>> personHistory = history.get(personId);
        personHistory.add(new HashMap<>(keypoints));

        if (personHistory.size() > maxHistory) {
            personHistory.remove(0);
        }
    }

    public Map<String, Keypoint3D> getPreviousKeypoints(int personId) {
        List<Map<String, Keypoint3D>> personHistory = history.get(personId);
        if (personHistory != null && !personHistory.isEmpty()) {
            return personHistory.get(personHistory.size() - 1);
        }
        return null;
    }
}
