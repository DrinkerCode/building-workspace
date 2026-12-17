import io from 'socket.io-client';
import { type UnifiedDataPacket } from '@/types/motion';

export type CameraAccessErrorCode = 'permission-denied' | 'insecure-context' | 'unsupported' | 'device-unavailable';

export class CameraAccessError extends Error {
  constructor(public readonly code: CameraAccessErrorCode, message: string) {
    super(message);
    this.name = 'CameraAccessError';
  }
}

function normalizeCameraError(error: unknown): CameraAccessError {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return new CameraAccessError('permission-denied', '摄像头权限被拒绝，请在浏览器地址栏中允许摄像头后重试。');
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return new CameraAccessError('device-unavailable', '未检测到可用摄像头。');
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return new CameraAccessError('device-unavailable', '摄像头可能正被其他应用占用。');
  }
  return new CameraAccessError('device-unavailable', error instanceof Error ? error.message : '摄像头初始化失败。');
}

// 摄像头类型枚举
export enum CameraType {
  KINECT = 'kinect',
  WEBCAM = 'webcam'
}

// 数据连接器接口
export interface DataConnector {
  connect(): Promise<void>;
  disconnect(): void;
  onData(callback: (data: UnifiedDataPacket) => void): void;
  isConnected(): boolean;
  getType(): CameraType;
}

type SocketClient = SocketIOClient.Socket;
interface ConnectorFactoryOptions {
  serverUrl?: string;
}

// Kinect 连接器
export class KinectConnector implements DataConnector {
  private socket: SocketClient | null = null;
  private dataCallback: ((data: UnifiedDataPacket) => void) | null = null;
  private connected = false;
  private connectTimeoutId: number | undefined;

  constructor(private serverUrl: string = import.meta.env.VITE_KINECT_URL || 'https://building.zzxl.space') {}

  getType(): CameraType {
    return CameraType.KINECT;
  }

  async connect(): Promise<void> {
    this.disconnect();
    return new Promise((resolve, reject) => {
      let settled = false;
      const succeed = () => {
        if (settled) return;
        settled = true;
        this.connected = true;
        resolve();
      };
      const fail = (error: Error) => {
        if (settled) return;
        settled = true;
        this.disconnect();
        reject(error);
      };
      this.socket = io(this.serverUrl, {
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionAttempts: 5,
        reconnectionDelay: 1000
      });

      console.log(' KinectConnector: 正在连接Socket.IO服务器...');

      // 设置连接超时
      let commandTimeout: number | undefined;
      let kinectConnected = false;

      this.socket.on('connect', () => {
        console.log(' KinectConnector: 已连接到服务器，连接ID:', this.socket?.id);

        // 设置命令超时
        commandTimeout = setTimeout(() => {
          console.error(' KinectConnector: 命令确认超时');
          reject(new Error('命令确认超时'));
        }, 5000);

        // 发送开始命令
        this.socket?.emit('command', { command: 'start' }, (ack: any) => {
            clearTimeout(commandTimeout);
            console.log(' KinectConnector: 已发送开始命令并收到确认:', ack);
            // 检查Kinect是否真正连接
            if (kinectConnected) {
                succeed();
            } else {
                // 等待Kinect连接状态
                const kinectCheckTimeout = setTimeout(() => {
                    console.error(' KinectConnector: Kinect硬件未连接');
                    reject(new Error('Kinect硬件未连接'));
                }, 5000);

                const statusListener = (data: any) => {
                    if (data.kinect?.connected) {
                        clearTimeout(kinectCheckTimeout);
                        this.socket?.off('status', statusListener);
                        succeed();
                    }
                };

                this.socket?.on('status', statusListener);
            }
        });
        console.log(' KinectConnector: 已发送开始命令，等待确认...');
      });

      this.socket.on('kinect_data', (data: unknown) => {
            kinectConnected = true;

            if (this.dataCallback) {
                try {
                    const packet = typeof data === 'string' ? JSON.parse(data) : data;
                    this.dataCallback(packet);
                } catch (error: unknown) {
                    console.error(' KinectConnector: 数据解析错误:', error);
                }
            } else {
                console.warn(' KinectConnector: 收到数据但没有设置dataCallback');
            }
        });

        this.socket.on('welcome', (data: any) => {
            console.log(' KinectConnector: 服务器欢迎消息:', data.message);
            if (data.server_info?.kinect_connected) {
                kinectConnected = true;
            }
        });

        this.socket.on('status', (data: any) => {
            console.log(' KinectConnector: 服务器状态:', data.kinect?.connected);
            if (data.kinect?.connected) {
                kinectConnected = true;
            }
        });

        this.socket.on('connect_error', (error: any) => {
            console.error(' KinectConnector: 连接服务器失败:', error);
            fail(error instanceof Error ? error : new Error(String(error)));
        });

        this.socket.on('disconnect', (reason: string) => {
            console.log(' KinectConnector: 断开连接:', reason);
            this.connected = false;
        });

      // 设置连接超时
      this.connectTimeoutId = window.setTimeout(() => {
        if (!this.connected) {
          fail(new Error('连接超时'));
        }
      }, 10000);
    });
  }

  disconnect(): void {
    if (this.connectTimeoutId !== undefined) {
      window.clearTimeout(this.connectTimeoutId);
      this.connectTimeoutId = undefined;
    }
    console.log(' KinectConnector: 正在断开连接...');
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    this.connected = false;
    console.log(' KinectConnector: 已断开连接');
  }

  onData(callback: (data: UnifiedDataPacket) => void): void {
    console.log(' KinectConnector: 设置数据回调函数');
    this.dataCallback = callback;
  }

  isConnected(): boolean {
    return this.connected;
  }

  getSocketState(): string {
    if (!this.socket) return '未初始化';
    return this.socket.connected ? '已连接' : '未连接';
  }
}

// MediaPipe 连接器
export class MediaPipeConnector implements DataConnector {
  private videoElement?: HTMLVideoElement;
  private canvasElement?: HTMLCanvasElement; // 摄像头骨骼叠加画布
  private canvasCtx?: CanvasRenderingContext2D | null;
  private captureCanvas?: HTMLCanvasElement; // 离屏帧压缩画布
  private captureCtx?: CanvasRenderingContext2D | null;
  private ws: WebSocket | null = null;
  private stream: MediaStream | null = null;
  private dataCallback: ((data: UnifiedDataPacket) => void) | null = null;
  private connected = false;
  private rafId = 0;
  private lastSendTime = 0;
  private frameEncoding = false;

  private readonly serverUrl: string;
  private readonly FRAME_INTERVAL = 66; // ~15fps 上传
  private readonly JPEG_QUALITY = 0.6;
  private readonly CAPTURE_WIDTH = 480;
  private reconnectTimer: number | null = null; // WebSocket 断线重连定时器
  private reconnecting = false; // 重连进行中（防止重连风暴）
  private lastReconnectAt = 0; // 上次重连时间（看门狗冷却用）
  private watchdogId: number | null = null; // 骨骼数据看门狗
  private lastPacketTime = 0; // 最近一次收到骨骼数据的时间

  constructor(serverUrl: string = import.meta.env.VITE_MEDIAPIPE_WS_URL || 'ws://localhost:8767/ws') {
    this.serverUrl = serverUrl;
  }

  getType(): CameraType {
    return CameraType.WEBCAM;
  }

  async connect(): Promise<void> {
    console.log(' MediaPipeConnector: 正在初始化摄像头...');
    this.disconnect();

    try {
      // 1. 请求摄像头（640x480）
      const hostname = window.location.hostname;
      const localHost = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
      if (!window.isSecureContext && !localHost) {
        throw new CameraAccessError('insecure-context', '摄像头需要 HTTPS 或 localhost 安全上下文。');
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new CameraAccessError('unsupported', '当前浏览器不支持摄像头访问。');
      }
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false
        });
      } catch (error) {
        throw normalizeCameraError(error);
      }

      // 2. 视频显示元素（右下角，仅展示）
      this.videoElement = document.createElement('video');
      this.videoElement.style.position = 'fixed';
      this.videoElement.style.bottom = '20px';
      this.videoElement.style.right = '20px';
      this.videoElement.style.width = '320px';
      this.videoElement.style.height = '240px';
      this.videoElement.style.border = '2px solid #333';
      this.videoElement.style.borderRadius = '8px';
      this.videoElement.style.zIndex = '1000';
      this.videoElement.style.transform = 'scaleX(-1)'; // 镜像
      this.videoElement.muted = true;
      this.videoElement.playsInline = true;
      this.videoElement.srcObject = this.stream;
      document.body.appendChild(this.videoElement);
      await this.videoElement.play().catch(() => {});

      // 3. 骨骼叠加画布（覆盖在摄像头窗口上）
      this.canvasElement = document.createElement('canvas');
      this.canvasElement.width = 320;
      this.canvasElement.height = 240;
      this.canvasElement.style.position = 'fixed';
      this.canvasElement.style.bottom = '20px';
      this.canvasElement.style.right = '20px';
      this.canvasElement.style.width = '320px';
      this.canvasElement.style.height = '240px';
      this.canvasElement.style.borderRadius = '8px';
      this.canvasElement.style.zIndex = '1001';
      this.canvasElement.style.pointerEvents = 'none';
      this.canvasElement.style.transform = 'scaleX(-1)';
      document.body.appendChild(this.canvasElement);
      this.canvasCtx = this.canvasElement.getContext('2d');

      // 4. 离屏压缩画布（480 宽 JPEG）
      this.captureCanvas = document.createElement('canvas');
      this.captureCanvas.width = this.CAPTURE_WIDTH;
      this.captureCanvas.height = Math.round((this.CAPTURE_WIDTH * 3) / 4);
      this.captureCtx = this.captureCanvas.getContext('2d');

      // 5. 连接远程推理服务
      await this.connectWs();
      this.lastPacketTime = Date.now();
      // 看门狗：3 秒无骨骼数据自动重连（防止推理链路卡死导致摄像头卡住）
      this.watchdogId = window.setInterval(() => {
        // 3 秒无数据，且距上次重连 10 秒以上才重连（防止风暴）
        if (this.connected && Date.now() - this.lastPacketTime > 3000 && Date.now() - this.lastReconnectAt > 10000) {
          console.warn('骨骼数据超时，自动重连推理服务');
          this.lastReconnectAt = Date.now();
          this.reconnectWs();
        }
      }, 3000);

      // 6. 采集循环：压缩帧 -> 上传
      const loop = () => {
        this.rafId = requestAnimationFrame(loop);
        this.captureAndSend();
      };
      loop();

      this.connected = true;
      console.log(' MediaPipeConnector: 远程推理连接成功');
    } catch (error) {
      console.error(' MediaPipeConnector: 初始化失败:', error);
      this.disconnect();
      throw error;
    }
  }

  private connectWs(): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('推理服务连接超时: ' + this.serverUrl)), 5000);
      const ws = new WebSocket(this.serverUrl);
      ws.onopen = () => {
        clearTimeout(timer);
        resolve();
      };
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error('推理服务连接失败: ' + this.serverUrl));
      };
      ws.onmessage = (ev) => {
        this.lastPacketTime = Date.now();
        try {
          const packet = JSON.parse(ev.data as string) as UnifiedDataPacket;
          this.drawSkeletonFromPacket(packet);
          if (this.dataCallback) this.dataCallback(packet);
        } catch (e) {
          console.warn(' 骨骼数据解析失败:', e);
        }
      };
      ws.onclose = () => {
        // 只处理当前连接：被替换/主动关闭的旧连接直接忽略，避免重连风暴
        if (this.ws !== ws) return;
        this.ws = null;
        if (this.connected && !this.reconnecting) this.scheduleReconnect();
      };
      this.ws = ws;
    });
  }


  // 断线自动重连（3 秒后）
  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null || !this.connected) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.connected) return;
      this.reconnecting = true;
      this.connectWs()
        .catch(() => this.scheduleReconnect())
        .finally(() => { this.reconnecting = false; });
    }, 3000);
  }

  // 看门狗触发：立即重建 WebSocket 连接（带重入保护，避免重连风暴）
  private reconnectWs(): void {
    if (this.reconnecting) return;
    this.reconnecting = true;
    if (this.ws) {
      const old = this.ws;
      this.ws = null; // 先置空：旧连接 onclose 通过身份检查直接忽略
      try { old.close(); } catch (e) { /* 忽略 */ }
    }
    this.connectWs()
      .catch(() => this.scheduleReconnect())
      .finally(() => { this.reconnecting = false; });
  }
  // 每帧：把视频帧压缩为 JPEG（15fps 节流）并上传
  private captureAndSend(): void {
    if (!this.videoElement || !this.captureCanvas || !this.captureCtx || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (this.frameEncoding || this.ws.bufferedAmount > 512_000) return;
    const now = performance.now();
    if (now - this.lastSendTime < this.FRAME_INTERVAL) return;
    this.lastSendTime = now;
    this.frameEncoding = true;

    try {
      this.captureCtx.drawImage(this.videoElement, 0, 0, this.captureCanvas.width, this.captureCanvas.height);
      this.captureCanvas.toBlob((blob) => {
        try {
          if (!blob || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
          const reader = new FileReader();
          reader.onload = () => {
            if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
            const dataUrl = String(reader.result);
            this.ws.send(JSON.stringify({ type: 'frame', data: dataUrl.slice(dataUrl.indexOf(',') + 1) }));
          };
          reader.readAsDataURL(blob);
        } finally {
          this.frameEncoding = false;
        }
      }, 'image/jpeg', this.JPEG_QUALITY);
    } catch (e) {
      this.frameEncoding = false;
      // 忽略单帧失败
    }
  }

  // 按 keypoints 名称画骨骼（覆盖在摄像头画面上）
  private drawSkeletonFromPacket(packet: UnifiedDataPacket): void {
    if (!this.canvasElement || !this.canvasCtx || !this.videoElement) return;
    const ctx = this.canvasCtx;
    const w = this.canvasElement.width;
    const h = this.canvasElement.height;

    ctx.clearRect(0, 0, w, h);
    if (this.videoElement.readyState >= 2) {
      try { ctx.drawImage(this.videoElement, 0, 0, w, h); } catch (e) { /* 忽略 */ }
    }

    const kp = packet.persons?.[0]?.keypoints;
    if (!kp) return;

    const px = (n: string) => (kp[n] ? kp[n].x * w : 0);
    const py = (n: string) => (kp[n] ? kp[n].y * h : 0);
    const vis = (n: string) => !!(kp[n] && kp[n].confidence > 0.3);

    const bones: [string, string][] = [
      // 脸部
      ['nose', 'left_eye_inner'], ['nose', 'right_eye_inner'],
      ['left_eye_inner', 'left_eye'], ['left_eye', 'left_eye_outer'],
      ['right_eye_inner', 'right_eye'], ['right_eye', 'right_eye_outer'],
      ['left_eye_outer', 'left_ear'], ['right_eye_outer', 'right_ear'],
      ['nose', 'mouth_left'], ['nose', 'mouth_right'],
      ['mouth_left', 'mouth_right'],
      // 上肢
      ['left_shoulder', 'left_elbow'], ['left_elbow', 'left_wrist'],
      ['right_shoulder', 'right_elbow'], ['right_elbow', 'right_wrist'],
      ['left_shoulder', 'right_shoulder'],
      // 躯干
      ['left_shoulder', 'left_hip'], ['right_shoulder', 'right_hip'],
      ['left_hip', 'right_hip'],
      // 下肢
      ['left_hip', 'left_knee'], ['left_knee', 'left_ankle'],
      ['right_hip', 'right_knee'], ['right_knee', 'right_ankle'],
      ['left_ankle', 'left_heel'], ['right_ankle', 'right_heel'],
      ['left_heel', 'left_foot_index'], ['right_heel', 'right_foot_index'],
    ];

    ctx.strokeStyle = '#b9c9bb';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    for (const [a, b] of bones) {
      if (vis(a) && vis(b)) {
        ctx.beginPath();
        ctx.moveTo(px(a), py(a));
        ctx.lineTo(px(b), py(b));
        ctx.stroke();
      }
    }

    ctx.fillStyle = '#c88a63';
    for (const name of Object.keys(kp)) {
      if (vis(name)) {
        ctx.beginPath();
        ctx.arc(px(name), py(name), 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  disconnect(): void {
    console.log(' MediaPipeConnector: 正在断开连接并且释放资源...');
    if (this.reconnectTimer !== null) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    if (this.watchdogId !== null) { clearInterval(this.watchdogId); this.watchdogId = null; }
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = 0;

    if (this.ws) {
      try { this.ws.close(); } catch (e) { /* 忽略 */ }
      this.ws = null;
    }

    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }

    if (this.canvasElement) {
      if (this.canvasElement.parentNode) {
        this.canvasElement.parentNode.removeChild(this.canvasElement);
      }
      this.canvasElement = undefined;
      this.canvasCtx = undefined;
    }

    if (this.videoElement) {
      this.videoElement.pause();
      this.videoElement.srcObject = null;
      if (this.videoElement.parentNode) {
        this.videoElement.parentNode.removeChild(this.videoElement);
      }
      this.videoElement = undefined;
    }

    this.captureCanvas = undefined;
    this.captureCtx = undefined;
    this.frameEncoding = false;
    this.dataCallback = null;
    this.connected = false;
    console.log(' MediaPipeConnector: 已彻底断开连接');
  }

  onData(callback: (data: UnifiedDataPacket) => void): void {
    this.dataCallback = callback;
  }

  isConnected(): boolean {
    return this.connected;
  }
}
// 数据连接器工厂类
export class DataConnectorFactory {
  static createConnector(type: CameraType, options?: ConnectorFactoryOptions): DataConnector {
    switch (type) {
      case CameraType.KINECT:
        return new KinectConnector(options?.serverUrl);
      case CameraType.WEBCAM:
        return new MediaPipeConnector();
      default:
        throw new Error(`不支持的摄像头类型: ${type}`);
    }
  }
}
