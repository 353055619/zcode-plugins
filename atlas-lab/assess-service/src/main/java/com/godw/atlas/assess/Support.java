package com.godw.atlas.assess;

import com.godw.atlas.core.ApiException;
import com.godw.atlas.core.Rows;

import java.util.Map;

final class Support {
    private Support() {}

    static String str(Map<String, Object> m, String key, String label) {
        Object v = m == null ? null : m.get(key);
        if (v == null || String.valueOf(v).isBlank()) throw ApiException.badRequest("请填写" + label);
        return String.valueOf(v).trim();
    }

    static String opt(Map<String, Object> m, String key) {
        Object v = m == null ? null : m.get(key);
        return v == null || String.valueOf(v).isBlank() ? null : String.valueOf(v).trim();
    }

    static int intOf(Map<String, Object> m, String key, int def) {
        Object v = m == null ? null : m.get(key);
        if (v == null) return def;
        try {
            return (int) Double.parseDouble(String.valueOf(v));
        } catch (NumberFormatException e) {
            throw ApiException.badRequest(key + " 需要是数字");
        }
    }

    static boolean boolOf(Map<String, Object> m, String key, boolean def) {
        Object v = m == null ? null : m.get(key);
        return v == null ? def : Boolean.parseBoolean(String.valueOf(v));
    }

    static Map<String, Object> require(Map<String, Object> row, String what) {
        if (row == null) throw ApiException.notFound(what + "不存在");
        return row;
    }

    /** 学生只能操作自己的记录。 */
    static void requireOwner(com.godw.atlas.core.Principal p, Map<String, Object> row) {
        if (p.role().equals("admin") || p.userId().equals(row.get("student_id"))) return;
        throw ApiException.forbidden(p.role().equals("teacher") ? "这是学生的记录，教师只能查看和评审" : "只能操作自己的记录");
    }

    static void requireReader(com.godw.atlas.core.Principal p, Map<String, Object> row) {
        if (p.role().equals("admin") || p.role().equals("teacher") || p.userId().equals(row.get("student_id"))) return;
        throw ApiException.forbidden("只能查看自己的记录");
    }

    static Map<String, Object> view(Map<String, Object> row, String... jsonCols) {
        return Rows.camel(row, jsonCols);
    }
}
