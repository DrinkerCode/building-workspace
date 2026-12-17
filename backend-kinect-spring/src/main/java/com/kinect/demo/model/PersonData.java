package com.kinect.demo.model;

import java.util.List;
import java.util.Map;

public class PersonData {
    private int id;
    private String gesture; // 手势类型
    private String motion; // 动作类型
    private Map<String, Keypoint3D> keypoints; // 关节名 -> 3D坐标
    private List<Float> position; // 中心位置 [x, y, z]
    private List<Float> velocity; // 速度向量 [vx, vy, vz]

    public PersonData() {}

    public PersonData(int id, String gesture, String motion, Map<String, Keypoint3D> keypoints) {
        this.id = id;
        this.gesture = gesture;
        this.motion = motion;
        this.keypoints = keypoints;
        calculateCenter();
    }

    public void calculateCenter() {
        if (keypoints != null && position == null) {
            if (keypoints.containsKey("spine_mid")) {
                Keypoint3D spine = keypoints.get("spine_mid");
                position = List.of(spine.getX(), spine.getY(), spine.getZ());
            } else if (keypoints.containsKey("spine_base")) {
                Keypoint3D spine = keypoints.get("spine_base");
                position = List.of(spine.getX(), spine.getY(), spine.getZ());
            }
        }
    }

    public int getId() {
        return id;
    }

    public void setId(int id) {
        this.id = id;
    }

    public String getGesture() {
        return gesture;
    }

    public void setGesture(String gesture) {
        this.gesture = gesture;
    }

    public String getMotion() {
        return motion;
    }

    public void setMotion(String motion) {
        this.motion = motion;
    }

    public Map<String, Keypoint3D> getKeypoints() {
        return keypoints;
    }

    public void setKeypoints(Map<String, Keypoint3D> keypoints) {
        this.keypoints = keypoints;
        calculateCenter();
    }

    public List<Float> getPosition() {
        return position;
    }

    public void setPosition(List<Float> position) {
        this.position = position;
    }

    public List<Float> getVelocity() {
        return velocity;
    }

    public void setVelocity(List<Float> velocity) {
        this.velocity = velocity;
    }
}