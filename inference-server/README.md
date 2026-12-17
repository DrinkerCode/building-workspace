# inference-server — 骨骼识别推理服务

独立 Python 推理服务（FastAPI + MediaPipe），承接前端上传的摄像头帧，返回统一骨骼数据包（与前端 `UnifiedDataPacket` 兼容）。

## 架构

```
浏览器（前端，只展示）
  ├─ 摄像头采集 → canvas JPEG 压缩（约 480p / 15fps）
  ├─ WebSocket → 本服务 /ws
  │                  ├─ MediaPipe Hands（手势 OK/pinch/fist）
  │                  ├─ MediaPipe Pose（姿态 walking/standing）
  │                  └─ 返回骨骼 JSON（keypoints/gesture/motion/hands）
  └─ 3D 场景漫游 / 右侧 3D 骨架绑定（Three.js）
```

## 安装

```bash
pip install -r requirements.txt
```

## 启动

```bash
python -m uvicorn app:app --host 0.0.0.0 --port 8767
```

- 健康检查：`GET /health`
- 骨骼推理：`WS /ws`，前端发送 `{"type":"frame","data":"<base64 jpeg>"}`，收到骨骼数据包 JSON

## 部署提示

- 建议与前端同一台服务器/局域网，降低帧上传延迟
- 推理需要 CPU（MediaPipe 默认）；服务器 CPU 建议 4 核以上
- 生产可用 `uvicorn app:app --host 0.0.0.0 --port 8767 --workers 1`（MediaPipe 模型非线程安全，单 worker 即可）