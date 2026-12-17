# -*- coding: utf-8 -*-
"""
独立骨骼识别推理服务（FastAPI + MediaPipe）
前端只负责：采集摄像头 -> JPEG 压缩 -> 通过 WebSocket 上传
本服务负责：MediaPipe 手部/姿态推理 + 手势/动作规则识别
返回统一骨骼数据包（与前端 UnifiedDataPacket 兼容）

启动：python -m uvicorn app:app --host 0.0.0.0 --port 8767
"""
import asyncio
import base64
import io
import json
import time
from collections import deque

import numpy as np
import cv2
import mediapipe as mp
from fastapi import FastAPI, WebSocket

app = FastAPI(title="骨骼识别推理服务", version="1.0.0")

mp_hands = mp.solutions.hands
mp_pose = mp.solutions.pose

# 模型实例（模块级单例，避免每帧重建）
hands = mp_hands.Hands(
    static_image_mode=False,
    max_num_hands=2,
    model_complexity=1,
    min_detection_confidence=0.5,
    min_tracking_confidence=0.5,
)
pose = mp_pose.Pose(
    static_image_mode=False,
    model_complexity=1,
    smooth_landmarks=True,
    enable_segmentation=False,
    min_detection_confidence=0.5,
    min_tracking_confidence=0.5,
)

# ---- 关键点命名（与前端 DataConnector 保持一致，COCO 33）----
LANDMARK_NAMES = [
    "nose", "left_eye_inner", "left_eye", "left_eye_outer",
    "right_eye_inner", "right_eye", "right_eye_outer", "left_ear",
    "right_ear", "mouth_left", "mouth_right", "left_shoulder",
    "right_shoulder", "left_elbow", "right_elbow", "left_wrist",
    "right_wrist", "left_pinky", "right_pinky", "left_index",
    "right_index", "left_thumb", "right_thumb", "left_hip",
    "right_hip", "left_knee", "right_knee", "left_ankle",
    "right_ankle", "left_heel", "right_heel", "left_foot_index",
    "right_foot_index",
]


def dist3(a, b):
    return float(np.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2))


def dist2(a, b):
    return float(np.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2))


def recognize_gesture(hand_landmarks):
    """移植前端 recognizeMediaPipeGesture：OK / pinch / fist / none"""
    if hand_landmarks is None or len(hand_landmarks) < 21:
        return "none"
    lm = hand_landmarks.landmark
    thumb_tip, index_tip, middle_tip, ring_tip, pinky_tip = lm[4], lm[8], lm[12], lm[16], lm[20]
    index_mcp, middle_mcp, ring_mcp, pinky_mcp = lm[5], lm[9], lm[13], lm[17]

    thumb_index = dist3(thumb_tip, index_tip)
    middle_folded = dist2(middle_tip, middle_mcp) < 0.1
    ring_folded = dist2(ring_tip, ring_mcp) < 0.1
    pinky_folded = dist2(pinky_tip, pinky_mcp) < 0.1

    if thumb_index < 0.05 and middle_folded and ring_folded and pinky_folded:
        return "OK"
    if thumb_index < 0.08:
        return "pinch"
    is_fist = True
    for tip_idx, mcp_idx in ((4, 2), (8, 5), (12, 9), (16, 13), (20, 17)):
        if dist3(lm[tip_idx], lm[mcp_idx]) > 0.1:
            is_fist = False
            break
    if is_fist:
        return "fist"
    return "none"


class MotionRecognizer:
    """移植前端 recognizeMediaPipeMotion：脚踝位移判定 walking，带 10 帧冷却"""

    def __init__(self):
        self.motion_state = "standing"
        self.cooldown = 0
        self.arm_cooldown = 0
        self.prev = None
        self.swing_history = deque(maxlen=30)  # 最近 30 帧挥臂状态，用于计算挥臂频率
        self.speed_level = 0  # 0=停 1=慢 2=中 3=快

        # 骨骼绑定（校准）状态：头部+双臂关键点连续稳定可见后才允许移动
        self.ready_frames = 0
        self.skeleton_ready = False
        self.arm_phase = {}  # side -> (x, y) 手腕相对肩部（归一化）
        self.arm_direction = {}  # side -> 当前摆动方向
        self.swing_events = 0  # 累计有效挥臂次数
        self.swing_event_now = False  # 本帧是否发生一次有效挥臂

    def recognize(self, keypoints):
        prev_keypoints = self.prev
        self.check_skeleton_ready(keypoints)
        self.detect_swing_event(keypoints)
        curr_l = keypoints.get("left_ankle")
        curr_r = keypoints.get("right_ankle")
        prev_l = (self.prev or {}).get("left_ankle")
        prev_r = (self.prev or {}).get("right_ankle")
        self.prev = keypoints

        is_walking = False
        if curr_l and curr_r and prev_l and prev_r:
            conf_ok = curr_l.get("confidence", 0) > 0.6 and curr_r.get("confidence", 0) > 0.6
            if conf_ok:
                left_mv = ((curr_l["x"] - prev_l["x"]) ** 2 + (curr_l["y"] - prev_l["y"]) ** 2) ** 0.5
                right_mv = ((curr_r["x"] - prev_r["x"]) ** 2 + (curr_r["y"] - prev_r["y"]) ** 2) ** 0.5
                if (left_mv + right_mv) / 2 > 0.015:
                    is_walking = True

        # 上半身移动（适配"肩膀向前/侧移"的操作习惯）：肩膀中点位移或肩宽变化明显即视为行走意图
        if not is_walking and prev_keypoints:
            ls = keypoints.get("left_shoulder")
            rs = keypoints.get("right_shoulder")
            pls = prev_keypoints.get("left_shoulder")
            prs = prev_keypoints.get("right_shoulder")
            if ls and rs and pls and prs:
                chest_x = (ls["x"] + rs["x"]) / 2
                chest_y = (ls["y"] + rs["y"]) / 2
                pchest_x = (pls["x"] + prs["x"]) / 2
                pchest_y = (pls["y"] + prs["y"]) / 2
                width = abs(rs["x"] - ls["x"])
                pwidth = abs(prs["x"] - pls["x"])
                if (abs(chest_x - pchest_x) > 0.02 or abs(chest_y - pchest_y) > 0.02 or abs(width - pwidth) > 0.015):
                    is_walking = True

        # Half-body fallback: compare wrist movement relative to its shoulder,
        # so camera framing and a person stepping closer do not create motion.
        arm_activity = 0.0
        if prev_keypoints:
            shoulder_width = np.hypot(
                keypoints.get("left_shoulder", {}).get("x", 0.0)
                - keypoints.get("right_shoulder", {}).get("x", 0.0),
                keypoints.get("left_shoulder", {}).get("y", 0.0)
                - keypoints.get("right_shoulder", {}).get("y", 0.0),
            )
            shoulder_width = max(float(shoulder_width), 0.08)
            for side in ("left", "right"):
                curr_wrist = keypoints.get(f"{side}_wrist")
                prev_wrist = prev_keypoints.get(f"{side}_wrist")
                curr_shoulder = keypoints.get(f"{side}_shoulder")
                prev_shoulder = prev_keypoints.get(f"{side}_shoulder")
                if not all((curr_wrist, prev_wrist, curr_shoulder, prev_shoulder)):
                    continue
                curr_x = curr_wrist["x"] - curr_shoulder["x"]
                curr_y = curr_wrist["y"] - curr_shoulder["y"]
                prev_x = prev_wrist["x"] - prev_shoulder["x"]
                prev_y = prev_wrist["y"] - prev_shoulder["y"]
                arm_activity = max(
                    arm_activity,
                    float(np.hypot(curr_x - prev_x, curr_y - prev_y) / shoulder_width),
                )
        if arm_activity > 0.025:  # 挥臂幅度阈值（相对肩宽）
            self.arm_cooldown = 12
        elif self.arm_cooldown > 0:
            self.arm_cooldown -= 1

        # 挥臂频率 -> 速度等级（调研推荐：离散档位 + 时间窗口 + 滞回防抖）
        # 滑动窗口（30 帧 ≈ 2 秒）内挥臂帧占比越高，速度越快
        self.swing_history.append(1 if arm_activity > 0.025 else 0)
        if self.swing_history:
            ratio = sum(self.swing_history) / len(self.swing_history)
            # 滞回：升档阈值高于降档阈值，避免在档位边界来回抖动
            prev = self.speed_level
            if prev == 0:
                level = 1 if ratio > 0.18 else 0
            elif prev == 1:
                level = 2 if ratio > 0.45 else (0 if ratio < 0.06 else 1)
            elif prev == 2:
                level = 3 if ratio > 0.68 else (1 if ratio < 0.22 else 2)
            else:  # 3
                level = 2 if ratio < 0.38 else 3
            self.speed_level = level

        is_walking = is_walking or self.arm_cooldown > 0

        if is_walking:
            self.cooldown = 10
            self.motion_state = "walking"
        else:
            if self.cooldown > 0:
                self.cooldown -= 1
            else:
                self.motion_state = "standing"
        return self.motion_state

    def check_skeleton_ready(self, keypoints):
        # 骨骼绑定校准：头部 + 双臂关键点连续稳定可见（置信度达标），才算绑定完成
        needed = [
            "nose", "left_shoulder", "right_shoulder",
            "left_elbow", "right_elbow", "left_wrist", "right_wrist",
        ]
        ok = all(keypoints.get(n) and keypoints[n].get("confidence", 0) > 0.5 for n in needed)
        if ok:
            self.ready_frames += 1
            if self.ready_frames >= 10:
                self.skeleton_ready = True
        else:
            self.ready_frames = 0
            self.skeleton_ready = False

    def detect_swing_event(self, keypoints):
        # 每次检测到一次完整挥臂（方向翻转 + 幅度达标）-> 输出一次有效挥臂事件
        self.swing_event_now = False
        ls = keypoints.get("left_shoulder")
        rs = keypoints.get("right_shoulder")
        if not (ls and rs):
            return
        width = max(abs(rs["x"] - ls["x"]), 0.08)

        for side, wrist_name, shoulder in (
            ("left", "left_wrist", ls), ("right", "right_wrist", rs),
        ):
            wrist = keypoints.get(wrist_name)
            if not wrist or wrist.get("confidence", 0) < 0.4:
                continue
            phase = ((wrist["x"] - shoulder["x"]) / width, (wrist["y"] - shoulder["y"]) / width)
            prev = self.arm_phase.get(side)
            self.arm_phase[side] = phase
            if prev is None:
                continue
            dx = prev[0] - phase[0]
            dy = prev[1] - phase[1]
            mag = float(np.hypot(dx, dy))
            if mag < 0.03:
                continue
            direction = 1 if (dy if abs(dy) >= abs(dx) else dx) >= 0 else -1
            prev_dir = self.arm_direction.get(side)
            self.arm_direction[side] = direction
            # 方向翻转 = 一次完整摆动 = 一次有效挥臂
            if prev_dir is not None and prev_dir != direction:
                self.swing_event_now = True
                self.swing_events += 1
                return


frame_counter = 0
inference_lock = asyncio.Lock()


def build_packet(pose_results, hand_results, recognizer, ts, fps):
    global frame_counter
    frame_counter += 1
    persons = []

    if pose_results.pose_landmarks:
        keypoints = {}
        for i, lm in enumerate(pose_results.pose_landmarks.landmark):
            if i >= len(LANDMARK_NAMES):
                break
            keypoints[LANDMARK_NAMES[i]] = {
                "x": float(lm.x),
                "y": float(lm.y),
                "z": float(lm.z),
                "confidence": float(lm.visibility),
                "tracking_state": 2 if lm.visibility > 0.5 else 1,
            }

        gesture = "none"
        hands_out = []
        if hand_results.multi_hand_landmarks:
            gesture = recognize_gesture(hand_results.multi_hand_landmarks[0])
            for idx, hl in enumerate(hand_results.multi_hand_landmarks):
                handedness = "Right"
                if hand_results.multi_handedness and idx < len(hand_results.multi_handedness):
                    handedness = hand_results.multi_handedness[idx].classification[0].label
                hands_out.append({
                    "landmarks": [
                        {"x": float(p.x), "y": float(p.y), "z": float(p.z), "visibility": 1.0}
                        for p in hl.landmark
                    ],
                    "handedness": handedness,
                })

        motion = recognizer.recognize(keypoints)
        spine = keypoints.get("spine_mid")
        persons.append({
            "id": 0,
            "gesture": gesture,
            "motion": motion,
            "speed_level": getattr(recognizer, "speed_level", 0),  # 挥臂频率速度等级 0-3
            "skeleton_ready": getattr(recognizer, "skeleton_ready", False),  # 骨骼绑定完成（头部+双臂稳定可见）
            "swing_event": getattr(recognizer, "swing_event_now", False),  # 本帧发生一次有效挥臂
            "swing_count": getattr(recognizer, "swing_events", 0),  # 累计有效挥臂次数
            "keypoints": keypoints,
            "hands": hands_out,
            "position": [spine["x"], spine["y"], spine["z"]] if spine else None,
            "velocity": None,
        })

    return {
        "mode": "webcam",
        "timestamp": ts,
        "fps": fps,
        "persons": persons,
        "frame_id": frame_counter,
    }


@app.get("/health")
async def health():
    return {"status": "ok", "service": "inference-server"}


@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    """前端帧上传通道：收 {"type":"frame","data":"<base64 jpeg>"} -> 返回骨骼数据包"""
    await ws.accept()
    # Keep temporal recognition state isolated per browser/client.
    motion_recognizer = MotionRecognizer()
    last = time.time()
    while True:
        try:
            # 1.5 秒收不到帧则发心跳保活（连接活性确认，防止前端误判超时）
            msg = await asyncio.wait_for(ws.receive_text(), timeout=1.5)
        except asyncio.TimeoutError:
            try:
                await ws.send_text(json.dumps({"type": "heartbeat", "timestamp": time.time()}))
            except Exception:
                break
            continue
        except Exception:
            break
        if not msg:
            continue
        try:
            data = json.loads(msg)
        except Exception:
            continue

        if data.get("type") != "frame" or not data.get("data"):
            continue

        try:
            img_bytes = base64.b64decode(data["data"], validate=True)
            if len(img_bytes) > 2_000_000:
                continue
            arr = np.frombuffer(img_bytes, dtype=np.uint8)
            frame_bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
            if frame_bgr is None:
                continue
        except Exception:
            continue

        # 转为 RGB 供 MediaPipe 使用
        frame_rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)

        # 并行推理（MediaPipe 内部线程池）
        async with inference_lock:
            hand_results, pose_results = await asyncio.gather(
                asyncio.to_thread(hands.process, frame_rgb),
                asyncio.to_thread(pose.process, frame_rgb),
            )

        now = time.time()
        fps = 1.0 / (now - last) if now > last else 0.0
        last = now
        packet = build_packet(pose_results, hand_results, motion_recognizer, now, fps)
        try:
            await ws.send_text(json.dumps(packet))
        except Exception:
            break
