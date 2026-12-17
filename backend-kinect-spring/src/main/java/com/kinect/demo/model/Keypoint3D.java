package com.kinect.demo.model;

public class Keypoint3D {
    private float x; // 米为单位，X轴：左右方向（右为正）
    private float y; // 米为单位，Y轴：上下方向（上为正）
    private float z; // 米为单位，Z轴：前后方向（前为正）
    private float confidence = 1.0f; // 置信度 0.0-1.0
    private int trackingState = 2; // 跟踪状态：0=未跟踪，1=推断，2=已跟踪

    public Keypoint3D() {}

    public Keypoint3D(float x, float y, float z) {
        this.x = x;
        this.y = y;
        this.z = z;
    }

    public Keypoint3D(float x, float y, float z, float confidence, int trackingState) {
        this.x = x;
        this.y = y;
        this.z = z;
        this.confidence = confidence;
        this.trackingState = trackingState;
    }

    public float getX() {
        return x;
    }

    public void setX(float x) {
        this.x = x;
    }

    public float getY() {
        return y;
    }

    public void setY(float y) {
        this.y = y;
    }

    public float getZ() {
        return z;
    }

    public void setZ(float z) {
        this.z = z;
    }

    public float getConfidence() {
        return confidence;
    }

    public void setConfidence(float confidence) {
        this.confidence = confidence;
    }

    public int getTrackingState() {
        return trackingState;
    }

    public void setTrackingState(int trackingState) {
        this.trackingState = trackingState;
    }
}