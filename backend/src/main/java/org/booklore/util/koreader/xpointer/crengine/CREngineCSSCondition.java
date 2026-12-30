package org.booklore.util.koreader.xpointer.crengine;

public class CREngineCSSCondition {
    private static final int COLOR_COUNT = 8;

    enum ConditionType {
        // These are related to the size of the page (in CSS pixels, which may
        // not be screen pixels), excluding crengine margins. They will change
        // a lot when switching between single and 2-pages mode).
        WIDTH,
        MIN_WIDTH,
        MAX_WIDTH,
        HEIGHT,
        MIN_HEIGHT,
        MAX_HEIGHT,
        ASPECT_RATIO,
        MIN_ASPECT_RATIO,
        MAX_ASPECT_RATIO,
        ORIENTATION,

        // These are related to the size of the screen (in CSS pixels, which may
        // not be screen pixels)
        DEVICE_WIDTH,
        MIN_DEVICE_WIDTH,
        MAX_DEVICE_WIDTH,
        DEVICE_HEIGHT,
        MIN_DEVICE_HEIGHT,
        MAX_DEVICE_HEIGHT,
        DEVICE_ASPECT_RATIO,
        MIN_DEVICE_ASPECT_RATIO,
        MAX_DEVICE_ASPECT_RATIO,

        // These are to be compared to gRenderDPI
        RESOLUTION,
        MIN_RESOLUTION,
        MAX_RESOLUTION,

        COLOR,           // We don't know the buffer type when loading a document,
        MIN_COLOR,       // so we can't be accurate: we'll pretend for now we have 16M colors
        MAX_COLOR,
        MONOCHROME,      // For now, we'll say we're not monochrome, even on eInk
        GRID,            // false, we're not a tty terminal with a fixed font
        SCRIPTING,       // "none", we don't support scripting
        UPDATE,          // "none", "Once it has been rendered, the layout can no longer be updated"
        OVERFLOW_INLINE, // "none", no horizontal scrolling
        OVERFLOW_BLOCK,  // "paged", which is our main purpose (even if we have a scroll mode)
    }

    private final ConditionType conditionType;
    private final String value;

    CREngineCSSCondition(ConditionType conditionType, String value) {
        this.conditionType = conditionType;
        this.value = value;
    }

    private int asInt(int defaultValue) {
        if (value == null || value.isBlank()) {
            return defaultValue;
        }

        try {
            return Integer.parseInt(value, 10);
        } catch (Exception _) {
            return defaultValue;
        }
    }

    private int asPixels() {
        // Somehow convert the value to pixels??
        if (value == null || value.isBlank()) {
            return 0;
        }

        if (value.endsWith("px")) {
            // Nothing to do; already pixels!
            return Integer.parseInt(value.substring(0, value.length() - 2), 10);
        }

        // Everything else is ignored.
        return 0;
    }

    private boolean matches(String value) {
        if (value == null || this.value == null) {
            return false;
        }

        return this.value.equalsIgnoreCase(value);
    }

    boolean matches(int viewportWidth, int viewportHeight, int screenWidth, int screenHeight, int dpi) {
        return switch (conditionType) {
            case WIDTH -> viewportWidth == asPixels();
            case MIN_WIDTH -> viewportWidth >= asPixels();
            case MAX_WIDTH -> viewportWidth <= asPixels();
            case HEIGHT -> viewportHeight == asPixels();
            case MIN_HEIGHT -> viewportHeight >= asPixels();
            case MAX_HEIGHT -> viewportHeight <= asPixels();

            // Not implemented: Aspect ratios

            case DEVICE_WIDTH -> screenWidth == asPixels();
            case MIN_DEVICE_WIDTH -> screenWidth >= asPixels();
            case MAX_DEVICE_WIDTH -> screenWidth <= asPixels();
            case DEVICE_HEIGHT -> screenHeight == asPixels();
            case MIN_DEVICE_HEIGHT -> screenHeight >= asPixels();
            case MAX_DEVICE_HEIGHT -> screenHeight <= asPixels();

            case ORIENTATION -> matches(viewportHeight >= viewportWidth ? "portrait" : "landscape");
            case COLOR -> COLOR_COUNT == asInt(8);
            case MIN_COLOR -> COLOR_COUNT >= asInt(8);
            case MAX_COLOR -> COLOR_COUNT <= asInt(8);
            case MONOCHROME -> false;
            case GRID -> 0 == asInt(0);
            case SCRIPTING -> matches("none");
            case UPDATE -> matches("none");
            case OVERFLOW_INLINE -> matches("none");
            case OVERFLOW_BLOCK -> matches("paged");
            default -> false;

        };
    }
}
