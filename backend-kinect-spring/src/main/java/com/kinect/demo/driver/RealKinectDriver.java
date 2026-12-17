package com.kinect.demo.driver;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.kinect.demo.model.Keypoint3D;
import com.kinect.demo.model.PersonData;
import com.kinect.demo.model.UnifiedDataPacket;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantLock;

public class RealKinectDriver {
    private final String cppServicePath;
    private Process process;
    private boolean isConnected;
    private UnifiedDataPacket currentData;
    private final ReentrantLock dataLock = new ReentrantLock();
    private final List<UnifiedDataPacket> dataBuffer = new ArrayList<>();
    private final int bufferSize = 10;
    private int frameCounter;
    private final long startTime = System.currentTimeMillis();
    private long lastFrameTime = System.currentTimeMillis();
    private long lastValidDataTime = System.currentTimeMillis();
    private final ObjectMapper objectMapper = new ObjectMapper();

    // 关节点名称映射（确保与C++服务一致）
    private final Map<String, String> jointMapping = new HashMap<>() {
        {
            put("head", "head");
            put("neck", "neck");
            put("spine_shoulder", "spine_shoulder");
            put("spine_mid", "spine_mid");
            put("spine_base", "spine_base");
            put("left_shoulder", "left_shoulder");
            put("right_shoulder", "right_shoulder");
            put("left_elbow", "left_elbow");
            put("right_elbow", "right_elbow");
            put("left_wrist", "left_wrist");
            put("right_wrist", "right_wrist");
            put("left_hand", "left_hand");
            put("right_hand", "right_hand");
            put("left_hand_tip", "left_hand_tip");
            put("right_hand_tip", "right_hand_tip");
            put("left_thumb", "left_thumb");
            put("right_thumb", "right_thumb");
            put("left_hip", "left_hip");
            put("right_hip", "right_hip");
            put("left_knee", "left_knee");
            put("right_knee", "right_knee");
            put("left_ankle", "left_ankle");
            put("right_ankle", "right_ankle");
            put("left_foot", "left_foot");
            put("right_foot", "right_foot");
        }
    };

    public RealKinectDriver() {
        this("./KinectDataService.exe");
    }

    public RealKinectDriver(String cppServicePath) {
        this.cppServicePath = cppServicePath;
    }

    public boolean connect() {
        try {
            System.out.println("正在启动Kinect C++服务: " + cppServicePath);

            // 启动C++可执行程序
            ProcessBuilder processBuilder = new ProcessBuilder(cppServicePath);
            processBuilder.redirectErrorStream(true);
            process = processBuilder.start();

            // 启动数据读取线程
            Thread readerThread = new Thread(this::readOutput, "KinectDataReader");
            readerThread.setDaemon(true);
            readerThread.start();

            // 等待第一帧数据
            System.out.println("等待Kinect第一帧数据...");
            long timeout = 10000; // 10秒超时
            long startWait = System.currentTimeMillis();

            while (System.currentTimeMillis() - startWait < timeout) {
                dataLock.lock();
                try {
                    if (currentData != null) {
                        isConnected = true;
                        System.out.println("✅ Kinect连接成功！第一帧接收时间: " + (System.currentTimeMillis() - startWait) / 1000.0 + "秒");
                        return true;
                    }
                } finally {
                    dataLock.unlock();
                }
                Thread.sleep(100);
            }

            System.out.println("❌ 警告：Kinect数据接收超时，检查硬件连接和C++服务");
            return false;

        } catch (IOException e) {
            System.out.println("❌ 错误：找不到C++服务文件: " + cppServicePath);
            System.out.println("请确保已编译 KinectDataService.exe 并放在当前目录");
            return false;
        } catch (Exception e) {
            System.out.println("❌ 启动Kinect服务失败: " + e.getClass().getName() + ": " + e.getMessage());
            return false;
        }
    }

    private void readOutput() {
        System.out.println("[数据读取线程] 开始读取C++服务输出...");

        try (BufferedReader reader = new BufferedReader(new InputStreamReader(process.getInputStream()))) {
            String line;
            while ((line = reader.readLine()) != null) {
                line = line.trim();
                if (line.isEmpty()) {
                    continue;
                }

                // 增强过滤逻辑
                if (!line.startsWith("{") && !line.startsWith("[")) {
                    // 如果是重要的状态信息，可以打印到日志
                    if (line.contains("初始化") || line.contains("成功") || line.contains("采集") || line.contains("退出") || line.contains("失败")) {
                        System.out.println("[C++状态] " + line);
                    }
                    continue;
                }

                // 验证基本的JSON格式
                if (!line.startsWith("{") || !line.endsWith("}")) {
                    // 尝试修复：去掉可能的额外空白字符
                    line = line.trim();
                    if (!line.startsWith("{") || !line.endsWith("}")) {
                        System.out.println("[警告] 跳过格式异常行: " + (line.length() > 80 ? line.substring(0, 80) + "..." : line));
                        continue;
                    }
                }

                // 检查JSON长度（太短可能是无效数据）
                if (line.length() < 50) {
                    System.out.println("[警告] JSON数据过短，跳过: " + line);
                    continue;
                }

                // 尝试解析JSON
                try {
                    Map<String, Object> data = objectMapper.readValue(line, Map.class);

                    // 验证数据结构
                    if (!(data instanceof Map)) {
                        System.out.println("[警告] 非字典JSON: " + (line.length() > 50 ? line.substring(0, 50) + "..." : line));
                        continue;
                    }

                    // 必须包含这些关键字段
                    if (!data.containsKey("mode") || !data.containsKey("timestamp") || !data.containsKey("persons")) {
                        System.out.println("[警告] JSON缺少关键字段: " + data.keySet());
                        continue;
                    }

                    // 计算帧率
                    long currentTime = System.currentTimeMillis();
                    long timeDiff = currentTime - lastFrameTime;
                    lastFrameTime = currentTime;

                    float fps = timeDiff > 0 ? 1000.0f / timeDiff : 0.0f;

                    // 更新数据
                    dataLock.lock();
                    try {
                        // 转换为UnifiedDataPacket
                        UnifiedDataPacket packet = convertToDataPacket(data, fps, currentTime);
                        currentData = packet;
                        lastValidDataTime = currentTime;

                        // 添加到缓冲区
                        dataBuffer.add(packet);
                        if (dataBuffer.size() > bufferSize) {
                            dataBuffer.remove(0);
                        }

                        frameCounter++;
                    } finally {
                        dataLock.unlock();
                    }

                    // 调试：打印有效数据计数
                    int personsCount = ((List<?>) data.get("persons")).size();
                    if (personsCount > 0) {
                        if (frameCounter % 30 == 0) { // 每30帧打印一次
                            System.out.println("[数据] 帧" + frameCounter + ": 检测到" + personsCount + "人");
                        }
                    } else if (frameCounter % 60 == 0) { // 每60帧打印一次无人状态
                        System.out.println("[数据] 帧" + frameCounter + ": 等待识别...");
                    }

                } catch (Exception e) {
                    System.out.println("[JSON错误] " + e.getMessage() + ", 原始数据开头: " + (line.length() > 100 ? line.substring(0, 100) + "..." : line));
                    continue;
                }
            }
        } catch (Exception e) {
            if (isConnected) {
                System.out.println("[读取错误] " + e.getClass().getName() + ": " + e.getMessage());
            }
        }

        System.out.println("[数据读取线程] 线程已停止");
    }

    private UnifiedDataPacket convertToDataPacket(Map<String, Object> data, float fps, long currentTime) {
        UnifiedDataPacket packet = new UnifiedDataPacket();
        packet.setMode((String) data.get("mode"));
        packet.setTimestamp(currentTime / 1000.0);
        packet.setFps(fps);
        packet.setFrameId(frameCounter);

        List<PersonData> persons = new ArrayList<>();
        List<?> rawPersons = (List<?>) data.get("persons");

        for (Object rawPersonObj : rawPersons) {
            if (rawPersonObj instanceof Map) {
                Map<?, ?> rawPerson = (Map<?, ?>) rawPersonObj;
                try {
                    int personId = ((Number) rawPerson.get("id")).intValue();
                    Map<?, ?> keypointsRaw = (Map<?, ?>) rawPerson.get("keypoints");

                    // 转换关键点格式
                    Map<String, Keypoint3D> keypoints = new HashMap<>();
                    for (Map.Entry<?, ?> entry : keypointsRaw.entrySet()) {
                        String jointName = (String) entry.getKey();
                        // 使用映射表确保关节名一致
                        String mappedName = jointMapping.getOrDefault(jointName, jointName);

                        // 提取关节数据
                        Map<?, ?> jointData = (Map<?, ?>) entry.getValue();
                        float x = ((Number) jointData.get("x")).floatValue();
                        float y = ((Number) jointData.get("y")).floatValue();
                        float z = ((Number) jointData.get("z")).floatValue();
                        float confidence = jointData.containsKey("confidence") ? ((Number) jointData.get("confidence")).floatValue() : 1.0f;
                        int trackingState = jointData.containsKey("tracking_state") ? ((Number) jointData.get("tracking_state")).intValue() : 0;

                        keypoints.put(mappedName, new Keypoint3D(x, y, z, confidence, trackingState));
                    }

                    // 创建PersonData对象
                    PersonData person = new PersonData(
                            personId,
                            "none", // 手势将在ActionRecognizer中识别
                            "standing", // 动作将在ActionRecognizer中识别
                            keypoints
                    );

                    persons.add(person);

                } catch (Exception e) {
                    System.out.println("[警告] 处理人物数据出错: " + e.getClass().getName() + ": " + e.getMessage());
                    continue;
                }
            }
        }

        packet.setPersons(persons);
        return packet;
    }

    public List<PersonData> getSkeleton3d() {
        if (!isConnected) {
            System.out.println("[警告] Kinect未连接，返回空数据");
            return new ArrayList<>();
        }

        dataLock.lock();
        try {
            if (currentData == null) {
                return new ArrayList<>();
            }
            return currentData.getPersons();
        } finally {
            dataLock.unlock();
        }
    }

    public Map<String, Object> getStatus() {
        dataLock.lock();
        try {
            boolean hasData = currentData != null;
            int bufferLen = dataBuffer.size();
            float fps = currentData != null ? currentData.getFps() : 0.0f;
            double dataAge = hasData ? (System.currentTimeMillis() - lastValidDataTime) / 1000.0 : 0.0;

            Map<String, Object> status = new ConcurrentHashMap<>();
            status.put("connected", isConnected);
            status.put("has_data", hasData);
            status.put("buffer_size", bufferLen);
            status.put("fps", fps);
            status.put("frame_count", frameCounter);
            status.put("uptime", (System.currentTimeMillis() - startTime) / 1000.0);
            status.put("data_age", Math.round(dataAge * 100) / 100.0);

            // 如果有数据，添加persons信息
            if (hasData) {
                status.put("persons_count", currentData.getPersons().size());
            }

            return status;
        } finally {
            dataLock.unlock();
        }
    }

    public void disconnect() {
        System.out.println("正在断开Kinect连接...");
        isConnected = false;

        if (process != null) {
            // 发送停止命令（如果有）
            try {
                OutputStream outputStream = process.getOutputStream();
                if (outputStream != null) {
                    try {
                        outputStream.write("exit\n".getBytes());
                        outputStream.flush();
                    } catch (IOException e) {
                        // 子进程已关闭 stdin，无需处理
                    }
                }
            } catch (Exception e) {
                // 忽略异常
            }

            // 等待进程结束
            try {
                if (!process.waitFor(2000, java.util.concurrent.TimeUnit.MILLISECONDS)) {
                    process.destroy();
                    process.waitFor(1000, java.util.concurrent.TimeUnit.MILLISECONDS);
                }
            } catch (Exception e) {
                // 忽略异常
            }

            process = null;
        }

        System.out.println("Kinect连接已断开");
    }

    public boolean isConnected() {
        return isConnected;
    }

    public int getFrameCounter() {
        return frameCounter;
    }
}