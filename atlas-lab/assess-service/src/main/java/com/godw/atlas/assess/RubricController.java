package com.godw.atlas.assess;

import com.fasterxml.jackson.databind.JsonNode;
import com.godw.atlas.core.ApiException;
import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Ids;
import com.godw.atlas.core.Json;
import com.godw.atlas.core.Principal;
import com.godw.atlas.core.RequestIds;
import com.godw.atlas.core.RequireRole;
import com.godw.atlas.core.Roles;
import jakarta.servlet.http.HttpServletRequest;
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

/** 评价量规：教师配置维度、权重和四级水平描述，答辩与能力档案按它评分。 */
@RestController
public class RubricController {
    private final Db db;

    public RubricController(Db db) {
        this.db = db;
    }

    @GetMapping("/rubrics")
    public ApiResult<List<Map<String, Object>>> list(HttpServletRequest req) {
        return ApiResult.ok(db.list("SELECT * FROM rubric ORDER BY created_at").stream().map(RubricController::view).toList(), RequestIds.existing(req));
    }

    @GetMapping("/rubrics/{id}")
    public ApiResult<Map<String, Object>> get(@PathVariable String id, HttpServletRequest req) {
        return ApiResult.ok(view(Support.require(db.one("SELECT * FROM rubric WHERE id = ?", id), "评价量规")), RequestIds.existing(req));
    }

    @PostMapping("/rubrics")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<Map<String, Object>> create(@RequestBody Map<String, Object> body, Principal p, HttpServletRequest req) {
        JsonNode dims = validate(body);
        String id = Ids.newId("rub");
        long now = System.currentTimeMillis();
        db.exec("INSERT INTO rubric (id, name, description, dimensions, status, created_by, created_by_name, created_at, updated_at) VALUES (?,?,?,?,'draft',?,?,?,?)",
                id, Support.str(body, "name", "量规名称"), Support.opt(body, "description"), Json.str(dims), p.userId(), p.name(), now, now);
        return ApiResult.ok(view(db.one("SELECT * FROM rubric WHERE id = ?", id)), RequestIds.existing(req));
    }

    @PutMapping("/rubrics/{id}")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<Map<String, Object>> update(@PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest req) {
        Support.require(db.one("SELECT id FROM rubric WHERE id = ?", id), "评价量规");
        JsonNode dims = validate(body);
        db.exec("UPDATE rubric SET name = ?, description = ?, dimensions = ?, updated_at = ? WHERE id = ?",
                Support.str(body, "name", "量规名称"), Support.opt(body, "description"), Json.str(dims), System.currentTimeMillis(), id);
        return ApiResult.ok(view(db.one("SELECT * FROM rubric WHERE id = ?", id)), RequestIds.existing(req));
    }

    @PostMapping("/rubrics/{id}/publish")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<Map<String, Object>> publish(@PathVariable String id, HttpServletRequest req) {
        Support.require(db.one("SELECT id FROM rubric WHERE id = ?", id), "评价量规");
        db.exec("UPDATE rubric SET status = 'published', updated_at = ? WHERE id = ?", System.currentTimeMillis(), id);
        return ApiResult.ok(view(db.one("SELECT * FROM rubric WHERE id = ?", id)), RequestIds.existing(req));
    }

    @PostMapping("/rubrics/{id}/archive")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<Map<String, Object>> archive(@PathVariable String id, HttpServletRequest req) {
        Support.require(db.one("SELECT id FROM rubric WHERE id = ?", id), "评价量规");
        db.exec("UPDATE rubric SET status = 'archived', updated_at = ? WHERE id = ?", System.currentTimeMillis(), id);
        return ApiResult.ok(view(db.one("SELECT * FROM rubric WHERE id = ?", id)), RequestIds.existing(req));
    }

    /** 维度 2–6 个，编码唯一，每个维度四级水平都有描述；权重自动归一为 100。 */
    private static JsonNode validate(Map<String, Object> body) {
        String name = Support.str(body, "name", "量规名称");
        if (name.length() < 2 || name.length() > 40) throw ApiException.badRequest("量规名称需为 2–40 个字");
        Object raw = body.get("dimensions");
        if (!(raw instanceof List<?> list) || list.size() < 2 || list.size() > 6) throw ApiException.badRequest("量规需要 2–6 个评价维度");
        List<Map<String, Object>> dims = new ArrayList<>();
        java.util.Set<String> codes = new java.util.HashSet<>();
        double weightSum = 0;
        for (Object o : list) {
            Map<String, Object> d = Json.map(o);
            String code = Support.str(d, "code", "维度编码");
            if (!code.matches("[a-z][a-z0-9_]{1,20}") || !codes.add(code)) throw ApiException.badRequest("维度编码需为小写英文且不重复：" + code);
            String dname = Support.str(d, "name", "维度名称");
            double w = Support.intOf(d, "weight", 0);
            if (w <= 0) throw ApiException.badRequest("维度「" + dname + "」的权重要大于 0");
            weightSum += w;
            if (!(d.get("levels") instanceof List<?> levels) || levels.size() != 4) throw ApiException.badRequest("维度「" + dname + "」需要恰好 4 级水平描述");
            List<Map<String, Object>> lv = new ArrayList<>();
            for (int i = 0; i < 4; i++) {
                Map<String, Object> l = Json.map(levels.get(i));
                String desc = Support.str(l, "desc", "第 " + (i + 1) + " 级的水平描述");
                if (desc.length() < 6) throw ApiException.badRequest("维度「" + dname + "」第 " + (i + 1) + " 级描述至少 6 个字");
                Map<String, Object> out = new LinkedHashMap<>();
                out.put("level", i + 1);
                out.put("label", Support.opt(l, "label") == null ? DEFAULT_LABELS[i] : Support.opt(l, "label"));
                out.put("desc", desc);
                lv.add(out);
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("code", code);
            out.put("name", dname);
            out.put("desc", Support.opt(d, "desc"));
            out.put("weight", w);
            out.put("levels", lv);
            dims.add(out);
        }
        for (Map<String, Object> d : dims) d.put("weight", Math.round(((Number) d.get("weight")).doubleValue() / weightSum * 1000) / 10.0);
        return Json.mapper().valueToTree(dims);
    }

    public static final String[] DEFAULT_LABELS = {"需要支持", "有意识但不稳", "熟练运用", "迁移自如"};

    public static Map<String, Object> view(Map<String, Object> r) {
        return Support.view(r, "dimensions");
    }
}
