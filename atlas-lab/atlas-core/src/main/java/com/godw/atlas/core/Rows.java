package com.godw.atlas.core;

import com.fasterxml.jackson.databind.JsonNode;

import java.util.LinkedHashMap;
import java.util.Map;

/** 数据库行转接口视图：列名转驼峰，指定的 JSON 列解析为对象。 */
public final class Rows {
    public static Map<String, Object> camel(Map<String, Object> row, String... jsonCols) {
        Map<String, Object> out = new LinkedHashMap<>();
        if (row == null) return out;
        for (Map.Entry<String, Object> e : row.entrySet()) {
            String key = camelCase(e.getKey());
            Object v = e.getValue();
            for (String c : jsonCols) {
                if (c.equalsIgnoreCase(e.getKey()) && v instanceof String s && !s.isBlank()) {
                    try {
                        v = Json.node(s);
                    } catch (Exception ignored) {
                        // 保留原字符串
                    }
                }
            }
            out.put(key, v);
        }
        return out;
    }

    public static String camelCase(String s) {
        StringBuilder sb = new StringBuilder();
        boolean up = false;
        for (char c : s.toCharArray()) {
            if (c == '_') {
                up = true;
            } else {
                sb.append(up ? Character.toUpperCase(c) : c);
                up = false;
            }
        }
        return sb.toString();
    }

    public static JsonNode json(Object o) {
        return o == null ? Json.arr() : Json.mapper().valueToTree(o);
    }

    private Rows() {}
}
