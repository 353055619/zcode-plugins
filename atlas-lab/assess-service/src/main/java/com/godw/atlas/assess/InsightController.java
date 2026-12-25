package com.godw.atlas.assess;

import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Json;
import com.godw.atlas.core.RequestIds;
import com.godw.atlas.core.RequireRole;
import com.godw.atlas.core.Roles;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 教师端学情：班级共性误区、项目分布、待办评审与答辩。 */
@RestController
@RequireRole({Roles.TEACHER, Roles.ADMIN})
public class InsightController {
    private final MisconceptionService misconceptions;
    private final LearnClient learn;
    private final Db db;
    private final DirectoryClient directory;

    public InsightController(MisconceptionService misconceptions, LearnClient learn, Db db, DirectoryClient directory) {
        this.misconceptions = misconceptions;
        this.learn = learn;
        this.db = db;
        this.directory = directory;
    }

    @GetMapping("/overview")
    public ApiResult<Map<String, Object>> overview(@RequestParam(required = false) String className, HttpServletRequest req) {
        misconceptions.sync();
        Map<String, Object> out = new LinkedHashMap<>();
        Map<String, Map<String, Object>> dir = directory.directory();
        long students = dir.values().stream().filter(u -> "student".equals(u.get("role"))).filter(u -> className == null || className.isBlank() || className.equals(u.get("className"))).count();
        out.put("students", students);
        out.put("classes", dir.values().stream().filter(u -> u.get("className") != null).map(u -> String.valueOf(u.get("className"))).distinct().sorted().toList());
        JsonNode projects = learn.allProjects();
        Map<String, Integer> byStatus = new LinkedHashMap<>();
        for (var p : projects) {
            if (className != null && !className.isBlank()) {
                Map<String, Object> u = dir.get(p.path("studentId").asText());
                if (u == null || !className.equals(u.get("className"))) continue;
            }
            byStatus.merge(p.path("status").asText(), 1, Integer::sum);
        }
        out.put("projectsByStatus", byStatus);
        out.put("activeProjects", projects.size());
        out.put("pendingReviews", db.count("SELECT COUNT(*) FROM submission WHERE status = 'pending'"));
        out.put("awaitingSign", db.count("SELECT COUNT(*) FROM defense WHERE status = 'evaluated'"));
        out.put("inDefense", db.count("SELECT COUNT(*) FROM defense WHERE status = 'in_progress'"));
        out.put("openInterventions", db.count("SELECT COUNT(*) FROM intervention WHERE status = 'open'"));
        out.put("credentials", db.count("SELECT COUNT(*) FROM credential"));
        out.put("misconceptions", misconceptions.summary(className));
        out.put("recentProjects", recentProjects(projects, dir, className));
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    private List<Map<String, Object>> recentProjects(JsonNode projects, Map<String, Map<String, Object>> dir, String className) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (var p : projects) {
            Map<String, Object> u = dir.get(p.path("studentId").asText());
            if (className != null && !className.isBlank() && (u == null || !className.equals(u.get("className")))) continue;
            Map<String, Object> m = Json.map(p);
            m.put("studentName", u == null ? p.path("studentName").asText() : u.get("name"));
            m.put("className", u == null ? null : u.get("className"));
            out.add(m);
            if (out.size() >= 12) break;
        }
        return out;
    }

    @GetMapping("/insights/misconceptions")
    public ApiResult<List<Map<String, Object>>> misconceptionsView(@RequestParam(required = false) String className, HttpServletRequest req) {
        misconceptions.sync();
        return ApiResult.ok(misconceptions.summary(className), RequestIds.existing(req));
    }

    @GetMapping("/insights/templates")
    public ApiResult<Map<String, Map<String, Object>>> templates(HttpServletRequest req) {
        return ApiResult.ok(MisconceptionService.TEMPLATES, RequestIds.existing(req));
    }

    @GetMapping("/interventions")
    public ApiResult<List<Map<String, Object>>> interventions(HttpServletRequest req) {
        return ApiResult.ok(misconceptions.interventions(), RequestIds.existing(req));
    }

    @GetMapping("/interventions/{id}")
    public ApiResult<Map<String, Object>> intervention(@PathVariable String id, HttpServletRequest req) {
        return ApiResult.ok(misconceptions.intervention(id), RequestIds.existing(req));
    }

    @GetMapping("/insights/students/{studentId}")
    public ApiResult<Map<String, Object>> studentMisconceptions(@PathVariable String studentId, HttpServletRequest req) {
        misconceptions.sync();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("studentId", studentId);
        out.put("misconceptions", misconceptions.ofStudent(studentId));
        return ApiResult.ok(out, RequestIds.existing(req));
    }
}
