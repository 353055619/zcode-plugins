package com.godw.atlas.core;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public final class Json {
    private static final ObjectMapper OM = new ObjectMapper()
            .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);

    public static ObjectMapper mapper() { return OM; }

    public static String str(Object o) {
        try {
            return OM.writeValueAsString(o);
        } catch (Exception e) {
            throw new IllegalArgumentException("JSON 序列化失败", e);
        }
    }

    public static JsonNode node(String s) {
        try {
            return s == null || s.isBlank() ? OM.nullNode() : OM.readTree(s);
        } catch (Exception e) {
            throw new IllegalArgumentException("JSON 解析失败", e);
        }
    }

    public static ObjectNode obj() { return OM.createObjectNode(); }
    public static ArrayNode arr() { return OM.createArrayNode(); }

    @SuppressWarnings("unchecked")
    public static Map<String, Object> map(Object o) {
        return OM.convertValue(o, new TypeReference<LinkedHashMap<String, Object>>() {});
    }

    public static List<Map<String, Object>> listOfMap(JsonNode arr) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (arr != null && arr.isArray()) arr.forEach(n -> out.add(map(n)));
        return out;
    }
}
