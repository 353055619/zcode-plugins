package com.godw.atlas.learn.theme;

import java.util.List;
import java.util.Map;

/** 某个主题下一个参数的显示名、说明、单位与选项。 */
public record ParamLabels(String label, String hint, List<Map<String, String>> options) {
    public static ParamLabels of(String label, String hint) {
        return new ParamLabels(label, hint, null);
    }

    public static ParamLabels select(String label, String hint, String[][] options) {
        return new ParamLabels(label, hint, java.util.Arrays.stream(options)
                .map(o -> Map.of("value", o[0], "label", o[1], "hint", o[2])).toList());
    }
}
