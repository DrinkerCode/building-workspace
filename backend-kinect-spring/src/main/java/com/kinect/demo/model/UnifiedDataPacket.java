package com.kinect.demo.model;

import java.util.ArrayList;
import java.util.List;

public class UnifiedDataPacket {
    private String mode = "kinect"; // 模式：kinect 或 webcam
    private double timestamp = 0.0; // 时间戳（秒）
    private float fps = 0.0f; // 当前帧率
    private List<PersonData> persons = new ArrayList<>(); // 多人数据
    private int frameId = 0; // 帧ID

    public UnifiedDataPacket() {}

    public UnifiedDataPacket(String mode, double timestamp, float fps, List<PersonData> persons, int frameId) {
        this.mode = mode;
        this.timestamp = timestamp;
        this.fps = fps;
        this.persons = persons != null ? persons : new ArrayList<>();
        this.frameId = frameId;
    }

    public String getMode() {
        return mode;
    }

    public void setMode(String mode) {
        this.mode = mode;
    }

    public double getTimestamp() {
        return timestamp;
    }

    public void setTimestamp(double timestamp) {
        this.timestamp = timestamp;
    }

    public float getFps() {
        return fps;
    }

    public void setFps(float fps) {
        this.fps = fps;
    }

    public List<PersonData> getPersons() {
        return persons;
    }

    public void setPersons(List<PersonData> persons) {
        this.persons = persons != null ? persons : new ArrayList<>();
    }

    public int getFrameId() {
        return frameId;
    }

    public void setFrameId(int frameId) {
        this.frameId = frameId;
    }
}