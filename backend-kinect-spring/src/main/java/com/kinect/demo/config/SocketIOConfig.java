package com.kinect.demo.config;

import com.corundumstudio.socketio.SocketIOServer;
import com.kinect.demo.driver.RealKinectDriver;
import com.kinect.demo.recognizer.ActionRecognizer;
import com.kinect.demo.model.PersonData;
import com.kinect.demo.model.UnifiedDataPacket;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@Configuration
public class SocketIOConfig {

    @Bean
    public SocketIOServer socketIOServer() {
        com.corundumstudio.socketio.Configuration config = new com.corundumstudio.socketio.Configuration();
        config.setHostname("0.0.0.0");
        config.setPort(8765);
        config.setMaxFramePayloadLength(1024 * 1024); // 1MB
        config.setMaxHttpContentLength(1024 * 1024); // 1MB

        SocketIOServer server = new SocketIOServer(config);
        setupEventListeners(server);

        // 启动服务器
        server.start();
        System.out.println("🚀 Socket.IO 服务器已启动在: http://localhost:8765");

        return server;
    }

    private void setupEventListeners(SocketIOServer server) {
        RealKinectDriver kinectDriver = new RealKinectDriver();
        ActionRecognizer actionRecognizer = new ActionRecognizer();
        ObjectMapper objectMapper = new ObjectMapper();
        ExecutorService executorService = Executors.newCachedThreadPool();

        // 连接事件
        server.addEventListener("connect", String.class, (client, data, ackSender) -> {
            System.out.println("✅ 客户端 " + client.getSessionId() + " 已连接");

            // 发送欢迎消息
            Map<String, Object> welcomeMsg = new ConcurrentHashMap<>();
            welcomeMsg.put("type", "welcome");
            welcomeMsg.put("client_id", client.getSessionId().toString());
            welcomeMsg.put("message", "已连接到Kinect V2服务器");
            welcomeMsg.put("timestamp", System.currentTimeMillis() / 1000.0);

            Map<String, Object> serverInfo = new ConcurrentHashMap<>();
            serverInfo.put("mode", "kinect");
            serverInfo.put("version", "1.0.0");
            serverInfo.put("fps_limit", 30);
            serverInfo.put("kinect_connected", kinectDriver.isConnected());

            welcomeMsg.put("server_info", serverInfo);

            client.sendEvent("welcome", welcomeMsg);

            // 发送服务器状态
            client.sendEvent("status", getServerStatus(kinectDriver, server));
        });

        // 断开连接事件
        server.addEventListener("disconnect", String.class, (client, data, ackSender) -> {
            System.out.println("客户端 " + client.getSessionId() + " 已断开连接");
        });

        // 命令事件
        server.addEventListener("command", Map.class, (client, data, ackSender) -> {
            String command = (String) data.get("command");

            if ("start".equals(command)) {
                System.out.println("🚀 客户端 " + client.getSessionId() + " 请求开始发送数据");
                // 开始发送Kinect数据
                executorService.submit(() -> sendKinectData(client, kinectDriver, actionRecognizer, server));
            } else if ("stop".equals(command)) {
                System.out.println("⏹️ 客户端 " + client.getSessionId() + " 请求停止发送数据");
                // 停止发送数据（通过关闭任务实现）
            } else if ("status".equals(command)) {
                client.sendEvent("status", getServerStatus(kinectDriver, server));
            } else if ("reconnect".equals(command)) {
                System.out.println("🔄 客户端 " + client.getSessionId() + " 请求重新连接Kinect");
                reconnectKinect(client, kinectDriver);
            }
            
            // 发送确认
            if (ackSender != null) {
                ackSender.sendAckData("ok");
            }
        });

        // 启动Kinect连接
        executorService.submit(() -> {
            System.out.println("🔗 正在连接Kinect V2硬件...");
            if (!kinectDriver.connect()) {
                System.out.println("❌ 警告：Kinect连接失败，请检查：");
                System.out.println("  1. Kinect V2是否已连接到USB 3.0端口");
                System.out.println("  2. 电源指示灯是否常亮（白色）");
                System.out.println("  3. KinectDataService.exe是否在当前目录");
                System.out.println("  4. 是否已安装Kinect for Windows SDK 2.0");
            } else {
                System.out.println("✅ Kinect连接成功！");
            }
        });

        // 启动状态广播任务
        executorService.submit(() -> broadcastStatus(server, kinectDriver));
    }

    private void sendKinectData(com.corundumstudio.socketio.SocketIOClient client, RealKinectDriver kinectDriver, ActionRecognizer actionRecognizer, SocketIOServer server) {
        System.out.println("📡 开始向客户端 " + client.getSessionId() + " 发送Kinect数据...");

        int frameCount = 0;
        long lastStatusTime = System.currentTimeMillis();
        int lastPersonsCount = 0;

        try {
            while (client.isChannelOpen()) {
                // 获取骨骼数据
                java.util.List<PersonData> persons = kinectDriver.getSkeleton3d();

                // 应用识别逻辑
                for (PersonData person : persons) {
                    // 识别手势
                    person.setGesture(actionRecognizer.recognizeGesture(person.getKeypoints()));

                    // 识别动作（传入 personId）
                    Map<String, com.kinect.demo.model.Keypoint3D> prevKeypoints = actionRecognizer.getPreviousKeypoints(person.getId());
                    person.setMotion(actionRecognizer.recognizeMotion(person.getKeypoints(), prevKeypoints, person.getId()));

                    // 更新历史记录
                    actionRecognizer.updateHistory(person.getId(), person.getKeypoints());
                }

                // 创建数据包
                UnifiedDataPacket packet = new UnifiedDataPacket(
                        "kinect",
                        System.currentTimeMillis() / 1000.0,
                        (float) kinectDriver.getStatus().get("fps"),
                        persons,
                        kinectDriver.getFrameCounter()
                );

                // 发送数据
                client.sendEvent("kinect_data", packet);
                frameCount++;

                // 定期打印状态
                long currentTime = System.currentTimeMillis();
                if (currentTime - lastStatusTime > 3000) { // 每3秒打印一次
                    float fps = frameCount / ((currentTime - lastStatusTime) / 1000.0f);
                    int personsCount = persons.size();

                    if (personsCount != lastPersonsCount) {
                        String statusText = personsCount > 0 ? "👥 " + personsCount + "人" : "👤 等待识别";
                        System.out.println("客户端 " + client.getSessionId() + ": " + statusText + " | FPS: " + String.format("%.1f", fps));
                        lastPersonsCount = personsCount;
                    }

                    frameCount = 0;
                    lastStatusTime = currentTime;
                }

                // 控制发送频率（约30FPS）
                Thread.sleep(33); // ~30FPS
            }
        } catch (Exception e) {
            System.out.println("❌ 客户端 " + client.getSessionId() + " 数据发送出错: " + e.getClass().getName() + ": " + e.getMessage());
        }
    }

    private void reconnectKinect(com.corundumstudio.socketio.SocketIOClient client, RealKinectDriver kinectDriver) {
        System.out.println("🔄 正在重新连接Kinect...");

        // 断开现有连接
        kinectDriver.disconnect();

        // 等待一段时间
        try {
            Thread.sleep(1000);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }

        // 重新连接
        boolean success = kinectDriver.connect();

        // 发送结果
        Map<String, Object> result = new ConcurrentHashMap<>();
        result.put("type", "reconnect_result");
        result.put("success", success);
        result.put("timestamp", System.currentTimeMillis() / 1000.0);
        result.put("message", success ? "Kinect重新连接成功" : "Kinect重新连接失败");

        client.sendEvent("reconnect_result", result);
    }

    private Map<String, Object> getServerStatus(RealKinectDriver kinectDriver, SocketIOServer server) {
        Map<String, Object> kinectStatus = kinectDriver.getStatus();

        Map<String, Object> status = new ConcurrentHashMap<>();
        status.put("type", "status");
        status.put("timestamp", System.currentTimeMillis() / 1000.0);

        Map<String, Object> serverInfo = new ConcurrentHashMap<>();
        serverInfo.put("running", true);
        serverInfo.put("uptime", kinectStatus.get("uptime"));
        serverInfo.put("host", "localhost");
        serverInfo.put("port", 8765);
        serverInfo.put("connected_clients", server.getAllClients().size());

        status.put("server", serverInfo);
        status.put("kinect", kinectStatus);

        Map<String, Object> frames = new ConcurrentHashMap<>();
        frames.put("total", kinectDriver.getFrameCounter());
        frames.put("fps", kinectStatus.get("fps"));
        frames.put("persons", kinectStatus.getOrDefault("persons_count", 0));

        status.put("frames", frames);

        return status;
    }

    private void broadcastStatus(SocketIOServer server, RealKinectDriver kinectDriver) {
        while (true) {
            try {
                Map<String, Object> status = getServerStatus(kinectDriver, server);
                server.getBroadcastOperations().sendEvent("status", status);
            } catch (Exception e) {
                System.out.println("广播状态出错: " + e.getClass().getName() + ": " + e.getMessage());
            }

            try {
                Thread.sleep(2000); // 每2秒广播一次
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            }
        }
    }
}