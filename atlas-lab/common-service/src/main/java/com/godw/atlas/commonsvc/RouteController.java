package com.godw.atlas.commonsvc;

import com.godw.atlas.core.ApiException;
import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Ids;
import com.godw.atlas.core.RequestIds;
import com.godw.atlas.core.RequireRole;
import com.godw.atlas.core.Roles;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 网关路由表。目标服务只能从本项目已知服务里选，网关按服务名在自己的配置里解析地址，
 * 因此路由表里不出现任何自由填写的 URL。
 */
@RestController
public class RouteController {
    /** 本项目已知的后端服务 */
    public static final List<String> KNOWN_SERVICES = List.of("common", "learn", "assess");

    private final Db db;

    public RouteController(Db db) {
        this.db = db;
    }

    public static long version(Db db) {
        Map<String, Object> row = db.one("SELECT v FROM config_state WHERE k = 'route_version'");
        return row == null ? 0 : Long.parseLong((String) row.get("v"));
    }

    public static void bumpVersion(Db db) {
        db.exec("MERGE INTO config_state (k, v, updated_at) KEY (k) VALUES ('route_version', ?, ?)",
                String.valueOf(System.currentTimeMillis()), System.currentTimeMillis());
    }

    @GetMapping("/routes")
    @RequireRole(Roles.ADMIN)
    public ApiResult<Map<String, Object>> list(HttpServletRequest req) {
        List<Map<String, Object>> routes = db.list("SELECT * FROM gateway_route ORDER BY sort_order, prefix").stream().map(RouteController::view).toList();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("version", version(db));
        out.put("knownServices", KNOWN_SERVICES);
        out.put("routes", routes);
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    @PostMapping("/routes")
    @RequireRole(Roles.ADMIN)
    public ApiResult<Map<String, Object>> create(@RequestBody Map<String, Object> body, HttpServletRequest req) {
        String id = Ids.newId("rt");
        validate(body, null);
        db.exec("INSERT INTO gateway_route (id, name, prefix, target_service, strip_prefix, enabled, sort_order, remark, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
                id, str(body, "name"), str(body, "prefix"), str(body, "targetService"),
                bool(body.get("stripPrefix"), true), bool(body.get("enabled"), true),
                body.get("sortOrder") == null ? 0 : ((Number) body.get("sortOrder")).intValue(),
                body.get("remark") == null ? null : String.valueOf(body.get("remark")), System.currentTimeMillis());
        bumpVersion(db);
        return ApiResult.ok(view(db.one("SELECT * FROM gateway_route WHERE id = ?", id)), RequestIds.existing(req));
    }

    @PutMapping("/routes/{id}")
    @RequireRole(Roles.ADMIN)
    public ApiResult<Map<String, Object>> update(@PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest req) {
        if (db.one("SELECT id FROM gateway_route WHERE id = ?", id) == null) throw ApiException.notFound("路由不存在");
        validate(body, id);
        db.exec("UPDATE gateway_route SET name = ?, prefix = ?, target_service = ?, strip_prefix = ?, enabled = ?, sort_order = ?, remark = ?, updated_at = ? WHERE id = ?",
                str(body, "name"), str(body, "prefix"), str(body, "targetService"),
                bool(body.get("stripPrefix"), true), bool(body.get("enabled"), true),
                body.get("sortOrder") == null ? 0 : ((Number) body.get("sortOrder")).intValue(),
                body.get("remark") == null ? null : String.valueOf(body.get("remark")), System.currentTimeMillis(), id);
        bumpVersion(db);
        return ApiResult.ok(view(db.one("SELECT * FROM gateway_route WHERE id = ?", id)), RequestIds.existing(req));
    }

    @PostMapping("/routes/{id}/toggle")
    @RequireRole(Roles.ADMIN)
    public ApiResult<Map<String, Object>> toggle(@PathVariable String id, HttpServletRequest req) {
        Map<String, Object> row = db.one("SELECT * FROM gateway_route WHERE id = ?", id);
        if (row == null) throw ApiException.notFound("路由不存在");
        boolean next = !((Boolean) row.get("enabled"));
        db.exec("UPDATE gateway_route SET enabled = ?, updated_at = ? WHERE id = ?", next, System.currentTimeMillis(), id);
        bumpVersion(db);
        return ApiResult.ok(view(db.one("SELECT * FROM gateway_route WHERE id = ?", id)), RequestIds.existing(req));
    }

    @DeleteMapping("/routes/{id}")
    @RequireRole(Roles.ADMIN)
    public ApiResult<Map<String, Object>> delete(@PathVariable String id, HttpServletRequest req) {
        int n = db.exec("DELETE FROM gateway_route WHERE id = ?", id);
        if (n == 0) throw ApiException.notFound("路由不存在");
        bumpVersion(db);
        return ApiResult.ok(Map.of("deleted", id, "version", version(db)), RequestIds.existing(req));
    }

    private void validate(Map<String, Object> body, String selfId) {
        String prefix = str(body, "prefix");
        String target = str(body, "targetService");
        if (!prefix.startsWith("/api/") || prefix.contains("*") || prefix.contains("?") || prefix.endsWith("/") || prefix.contains("//")) {
            throw ApiException.badRequest("路径前缀必须以 /api/ 开头，且不能含通配符或以 / 结尾");
        }
        if (!KNOWN_SERVICES.contains(target)) {
            throw ApiException.badRequest("目标服务只能是本项目已知服务：" + String.join("、", KNOWN_SERVICES));
        }
        Map<String, Object> dup = db.one("SELECT id FROM gateway_route WHERE prefix = ?", prefix);
        if (dup != null && !dup.get("id").equals(selfId)) {
            throw ApiException.badRequest("路径前缀 " + prefix + " 已被其他路由占用");
        }
        if (!str(body, "name").matches("[\\u4e00-\\u9fa5A-Za-z0-9 ·_-]{2,32}")) {
            throw ApiException.badRequest("路由名称需为 2–32 个中英文、数字或空格");
        }
    }

    private static String str(Map<String, Object> body, String key) {
        Object v = body.get(key);
        if (v == null || String.valueOf(v).isBlank()) throw ApiException.badRequest("缺少必填项：" + key);
        return String.valueOf(v).trim();
    }

    private static boolean bool(Object v, boolean def) {
        return v == null ? def : Boolean.parseBoolean(String.valueOf(v)) || "1".equals(String.valueOf(v));
    }

    static Map<String, Object> view(Map<String, Object> r) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", r.get("id"));
        m.put("name", r.get("name"));
        m.put("prefix", r.get("prefix"));
        m.put("targetService", r.get("target_service"));
        m.put("stripPrefix", r.get("strip_prefix"));
        m.put("enabled", r.get("enabled"));
        m.put("sortOrder", r.get("sort_order"));
        m.put("remark", r.get("remark"));
        m.put("updatedAt", r.get("updated_at"));
        return m;
    }
}
