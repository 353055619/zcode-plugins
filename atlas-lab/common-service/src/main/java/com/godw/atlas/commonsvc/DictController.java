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

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 数据字典。业务前端所有状态、角色、任务类型的显示文字都从这里取，
 * 因此在这里改一个标签，学生端和教师端刷新后即可看到。
 */
@RestController
public class DictController {
    private final Db db;

    public DictController(Db db) {
        this.db = db;
    }

    @GetMapping("/dicts")
    public ApiResult<Map<String, Object>> all(HttpServletRequest req) {
        return ApiResult.ok(allDicts(), RequestIds.existing(req));
    }

    @GetMapping("/dicts/{type}")
    public ApiResult<Map<String, Object>> one(@PathVariable String type, HttpServletRequest req) {
        List<Map<String, Object>> items = db.list("SELECT * FROM dict_item WHERE type_code = ? AND enabled = TRUE ORDER BY sort_order", type).stream().map(DictController::view).toList();
        return ApiResult.ok(Map.of("type", type, "items", items), RequestIds.existing(req));
    }

    @PostMapping("/dicts")
    @RequireRole(Roles.ADMIN)
    public ApiResult<Map<String, Object>> createType(@RequestBody Map<String, String> body, HttpServletRequest req) {
        String code = require(body, "code");
        if (!code.matches("[a-z][a-z0-9_.-]{1,40}")) throw ApiException.badRequest("字典类型编码需为小写字母开头的英文、数字或 ._-");
        if (db.one("SELECT code FROM dict_type WHERE code = ?", code) != null) throw ApiException.badRequest("字典类型已存在");
        db.exec("INSERT INTO dict_type (code, name, remark, sort_order, updated_at) VALUES (?,?,?,?,?)",
                code, require(body, "name"), body.get("remark"), 99, System.currentTimeMillis());
        return ApiResult.ok(allDicts(), RequestIds.existing(req));
    }

    @PutMapping("/dicts/{code}")
    @RequireRole(Roles.ADMIN)
    public ApiResult<Map<String, Object>> renameType(@PathVariable String code, @RequestBody Map<String, String> body, HttpServletRequest req) {
        if (db.one("SELECT code FROM dict_type WHERE code = ?", code) == null) throw ApiException.notFound("字典类型不存在");
        db.exec("UPDATE dict_type SET name = ?, remark = ?, updated_at = ? WHERE code = ?", require(body, "name"), body.get("remark"), System.currentTimeMillis(), code);
        return ApiResult.ok(allDicts(), RequestIds.existing(req));
    }

    @DeleteMapping("/dicts/{code}")
    @RequireRole(Roles.ADMIN)
    public ApiResult<Map<String, Object>> deleteType(@PathVariable String code, HttpServletRequest req) {
        if (db.one("SELECT code FROM dict_type WHERE code = ?", code) == null) throw ApiException.notFound("字典类型不存在");
        db.exec("DELETE FROM dict_item WHERE type_code = ?", code);
        db.exec("DELETE FROM dict_type WHERE code = ?", code);
        return ApiResult.ok(allDicts(), RequestIds.existing(req));
    }

    @PostMapping("/dicts/{code}/items")
    @RequireRole(Roles.ADMIN)
    public ApiResult<Map<String, Object>> addItem(@PathVariable String code, @RequestBody Map<String, Object> body, HttpServletRequest req) {
        if (db.one("SELECT code FROM dict_type WHERE code = ?", code) == null) throw ApiException.notFound("字典类型不存在");
        String itemCode = String.valueOf(body.get("code")).trim();
        if (itemCode.isEmpty() || "null".equals(itemCode)) throw ApiException.badRequest("请填写字典项编码");
        if (db.one("SELECT id FROM dict_item WHERE type_code = ? AND code = ?", code, itemCode) != null) {
            throw ApiException.badRequest("该类型下已存在编码 " + itemCode);
        }
        String label = String.valueOf(body.get("label")).trim();
        if (label.isEmpty() || "null".equals(label)) throw ApiException.badRequest("请填写显示名称");
        String id = Ids.newId("di");
        Number sort = (Number) body.get("sortOrder");
        db.exec("INSERT INTO dict_item (id, type_code, code, label, color, sort_order, enabled, updated_at) VALUES (?,?,?,?,?,?,TRUE,?)",
                id, code, itemCode, label, body.get("color"), sort == null ? 99 : sort.intValue(), System.currentTimeMillis());
        return ApiResult.ok(allDicts(), RequestIds.existing(req));
    }

    @PutMapping("/dicts/items/{id}")
    @RequireRole(Roles.ADMIN)
    public ApiResult<Map<String, Object>> updateItem(@PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest req) {
        Map<String, Object> row = db.one("SELECT * FROM dict_item WHERE id = ?", id);
        if (row == null) throw ApiException.notFound("字典项不存在");
        String label = body.get("label") == null ? null : String.valueOf(body.get("label")).trim();
        if (label != null && label.isEmpty()) throw ApiException.badRequest("显示名称不能为空");
        Number sort = (Number) body.get("sortOrder");
        db.exec("UPDATE dict_item SET label = COALESCE(?, label), color = COALESCE(?, color), sort_order = COALESCE(?, sort_order), enabled = COALESCE(?, enabled), updated_at = ? WHERE id = ?",
                label, body.get("color"), sort, body.get("enabled"), System.currentTimeMillis(), id);
        return ApiResult.ok(allDicts(), RequestIds.existing(req));
    }

    @DeleteMapping("/dicts/items/{id}")
    @RequireRole(Roles.ADMIN)
    public ApiResult<Map<String, Object>> deleteItem(@PathVariable String id, HttpServletRequest req) {
        if (db.exec("DELETE FROM dict_item WHERE id = ?", id) == 0) throw ApiException.notFound("字典项不存在");
        return ApiResult.ok(allDicts(), RequestIds.existing(req));
    }

    Map<String, Object> allDicts() {
        Map<String, List<Map<String, Object>>> byType = new LinkedHashMap<>();
        for (Map<String, Object> t : db.list("SELECT * FROM dict_type ORDER BY sort_order, code")) {
            byType.put((String) t.get("code"), new ArrayList<>());
        }
        for (Map<String, Object> i : db.list("SELECT * FROM dict_item ORDER BY type_code, sort_order, code")) {
            byType.computeIfAbsent((String) i.get("type_code"), k -> new ArrayList<>()).add(view(i));
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("types", db.list("SELECT code, name, remark, sort_order, updated_at FROM dict_type ORDER BY sort_order, code"));
        out.put("items", byType);
        return out;
    }

    private static String require(Map<String, String> body, String key) {
        String v = body.get(key);
        if (v == null || v.isBlank()) throw ApiException.badRequest("缺少必填项：" + key);
        return v.trim();
    }

    private static Map<String, Object> view(Map<String, Object> r) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", r.get("id"));
        m.put("typeCode", r.get("type_code"));
        m.put("code", r.get("code"));
        m.put("label", r.get("label"));
        m.put("color", r.get("color"));
        m.put("sortOrder", r.get("sort_order"));
        m.put("enabled", r.get("enabled"));
        return m;
    }
}
