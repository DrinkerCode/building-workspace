package com.kinect.demo.model;

public enum GestureType {
    NONE("none"),
    FIST("fist"),
    WAVE("wave"),
    POINTING("pointing"),
    THUMBS_UP("thumbs_up"),
    OPEN_HAND("open_hand"),
    PINCH("pinch");

    private final String value;

    GestureType(String value) {
        this.value = value;
    }

    public String getValue() {
        return value;
    }

    public static GestureType fromValue(String value) {
        for (GestureType type : values()) {
            if (type.value.equals(value)) {
                return type;
            }
        }
        return NONE;
    }
}