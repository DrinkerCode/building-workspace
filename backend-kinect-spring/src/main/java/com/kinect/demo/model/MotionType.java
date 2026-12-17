package com.kinect.demo.model;

public enum MotionType {
    STANDING("standing"),
    WALKING("walking"),
    RUNNING("running"),
    JUMPING("jumping"),
    SITTING("sitting"),
    CROUCHING("crouching");

    private final String value;

    MotionType(String value) {
        this.value = value;
    }

    public String getValue() {
        return value;
    }

    public static MotionType fromValue(String value) {
        for (MotionType type : values()) {
            if (type.value.equals(value)) {
                return type;
            }
        }
        return STANDING;
    }
}