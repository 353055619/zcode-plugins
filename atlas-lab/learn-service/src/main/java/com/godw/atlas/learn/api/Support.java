package com.godw.atlas.learn.api;

import com.godw.atlas.core.ApiException;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Json;
import com.godw.atlas.core.Principal;
import com.godw.atlas.core.Roles;
import com.godw.atlas.core.Rows;
import com.fasterxml.jackson.databind.JsonNode;

import java.util.Map;

/** 控制器共用的小工具：取参、归属校验、行转视图。 */
public final class Support {
    private Support() {}

    public static String str(Map<String, Object> m, String key, String label) {
        Object v = m == null ? null : m.get(key);
        if (v == null || String.valueOf(v).isBlank()) throw ApiException.badRequest("请填写" + label);
        return String.valueOf(v).trim();
    }

    public static String opt(Map<String, Object> m, String key) {
        Object v = m == null ? null : m.get(key);
        return v == null || String.valueOf(v).isBlank() ? null : String.valueOf(v).trim();
    }

    public static int optInt(Map<String, Object> m, String key, int def) {
        Object v = m == null ? null : m.get(key);
        if (v == null) return def;
        try {
            return Integer.parseInt(String.valueOf(v));
        } catch (NumberFormatException e) {
            return def;
        }
    }

    public static Map<String, Object> require(Map<String, Object> row, String what) {
        if (row == null) throw ApiException.notFound(what + "不存在");
        return row;
    }

    /** 学生只能操作自己的项目；教师可读不可写。 */
    public static void requireOwner(Principal p, Map<String, Object> project) {
        if (p.role().equals(Roles.ADMIN)) return;
        if (!p.userId().equals(project.get("student_id"))) {
            throw ApiException.forbidden(p.role().equals(Roles.TEACHER)
                    ? "这是学生的项目，教师只能查看和评审，不能代为操作"
                    : "只能操作自己的项目");
        }
    }

    /** 教师或项目主人可读。 */
    public static void requireReader(Principal p, Map<String, Object> project) {
        if (p.role().equals(Roles.ADMIN) || p.role().equals(Roles.TEACHER)) return;
        if (!p.userId().equals(project.get("student_id"))) throw ApiException.forbidden("只能查看自己的项目");
    }

    public static Map<String, Object> project(Db db, String id) {
        return require(db.one("SELECT * FROM project WHERE id = ?", id), "项目");
    }

    public static JsonNode node(Object o) {
        return Rows.json(o);
    }

    public static String json(Object o) {
        return Json.str(o);
    }
}
