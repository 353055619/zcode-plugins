package com.godw.atlas.assess;

import com.fasterxml.jackson.databind.JsonNode;
import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Json;
import com.godw.atlas.core.Principal;
import com.godw.atlas.core.RequestIds;
import com.godw.atlas.core.RequireRole;
import com.godw.atlas.core.Roles;
import com.godw.atlas.core.Rows;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
public class MicroTaskController {
    private final Db db;
    private final MisconceptionService misconceptions;

    public MicroTaskController(Db db, MisconceptionService misconceptions) {
        this.db = db;
        this.misconceptions = misconceptions;
    }

    @GetMapping("/micro-tasks/mine")
    @RequireRole(Roles.STUDENT)
    public ApiResult<List<Map<String, Object>>> mine(Principal p, HttpServletRequest req) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> r : db.list("SELECT m.*, i.title AS i_title, i.code AS i_code, i.status AS i_status FROM micro_task m JOIN intervention i ON i.id = m.intervention_id WHERE m.student_id = ? ORDER BY CASE m.status WHEN 'todo' THEN 0 ELSE 1 END, m.completed_at DESC", p.userId())) {
            Map<String, Object> v = view(r);
            v.put("title", r.get("i_title"));
            v.put("code", r.get("i_code"));
            out.add(v);
        }
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    @GetMapping("/micro-tasks/{id}")
    public ApiResult<Map<String, Object>> get(@PathVariable String id, Principal p, HttpServletRequest req) {
        Map<String, Object> m = Support.require(db.one("SELECT * FROM micro_task WHERE id = ?", id), "微任务");
        Support.requireReader(p, m);
        Map<String, Object> inv = Support.require(db.one("SELECT * FROM intervention WHERE id = ?", m.get("intervention_id")), "干预");
        Map<String, Object> out = view(m);
        Map<String, Object> iv = Rows.camel(inv, "options", "baseline", "student_ids");
        if ("done".equals(m.get("status"))) iv.put("correctIndex", inv.get("correct_index"));
        else iv.remove("correctIndex");
        iv.remove("baseline");
        iv.remove("studentIds");
        out.put("intervention", iv);
        // 页面顶部的标题、误区标签与下发时间
        out.put("title", iv.get("title"));
        out.put("code", iv.get("code"));
        out.put("createdAt", iv.get("createdAt"));
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    @PostMapping("/micro-tasks/{id}/complete")
    @RequireRole(Roles.STUDENT)
    public ApiResult<Map<String, Object>> complete(@PathVariable String id, @RequestBody Map<String, Object> body, Principal p, HttpServletRequest req) {
        return ApiResult.ok(misconceptions.completeMicro(id, body, p), RequestIds.existing(req));
    }

    static Map<String, Object> view(Map<String, Object> r) {
        Map<String, Object> m = Rows.camel(r, "attempt");
        Object attempt = m.get("attempt");
        if (attempt instanceof JsonNode n && n.isArray() && n.size() > 0) {
            Map<String, Object> last = Json.map(n.get(n.size() - 1));
            m.put("lastAttempt", last);
            m.put("attempts", n.size());
        }
        return m;
    }
}
