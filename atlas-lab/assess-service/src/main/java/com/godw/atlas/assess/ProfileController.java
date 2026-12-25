package com.godw.atlas.assess;

import com.godw.atlas.core.ApiException;
import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Json;
import com.godw.atlas.core.Principal;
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

@RestController
public class ProfileController {
    private final ProfileService profiles;
    private final LearnClient learn;
    private final Db db;
    private final DirectoryClient directory;

    public ProfileController(ProfileService profiles, LearnClient learn, Db db, DirectoryClient directory) {
        this.profiles = profiles;
        this.learn = learn;
        this.db = db;
        this.directory = directory;
    }

    @GetMapping("/profile")
    public ApiResult<Map<String, Object>> mine(Principal p, @RequestParam(required = false) String studentId, HttpServletRequest req) {
        String sid = studentId;
        if (p.role().equals(Roles.STUDENT)) {
            sid = p.userId();
        } else if (sid == null || sid.isBlank()) {
            throw ApiException.badRequest("请指定要查看的学生（studentId）");
        }
        return ApiResult.ok(profiles.profile(sid), RequestIds.existing(req));
    }

    @GetMapping("/students")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<List<Map<String, Object>>> students(HttpServletRequest req) {
        Map<String, Map<String, Object>> dir = directory.directory();
        List<Map<String, Object>> out = new ArrayList<>();
        JsonNode projects = learn.allProjects();
        for (Map<String, Object> u : dir.values()) {
            if (!"student".equals(u.get("role"))) continue;
            Map<String, Object> m = new LinkedHashMap<>(u);
            List<Map<String, Object>> ps = new ArrayList<>();
            for (var pj : projects) {
                if (pj.path("studentId").asText().equals(u.get("id"))) ps.add(Json.map(pj));
            }
            m.put("projects", ps);
            m.put("activeMisconceptions", db.count("SELECT COUNT(*) FROM student_misconception WHERE student_id = ? AND addressed_at IS NULL", u.get("id")));
            m.put("credentials", db.count("SELECT COUNT(*) FROM credential WHERE student_id = ?", u.get("id")));
            out.add(m);
        }
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    /** 教师回放某学生：能力档案 + 每个项目的完整过程时间线 + 诊断 + 提交 + 答辩。 */
    @GetMapping("/students/{studentId}")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<Map<String, Object>> student(@PathVariable String studentId, HttpServletRequest req) {
        Map<String, Object> out = profiles.profile(studentId);
        List<Map<String, Object>> timelines = new ArrayList<>();
        JsonNode projects = learn.allProjects();
        for (var pj : projects) {
            if (!pj.path("studentId").asText().equals(studentId)) continue;
            Map<String, Object> t = new LinkedHashMap<>();
            t.put("projectId", pj.path("id").asText());
            t.put("challengeTitle", pj.path("challengeTitle").asText());
            t.put("status", pj.path("status").asText());
            t.put("events", Json.listOfMap(learn.timeline(pj.path("id").asText())));
            timelines.add(t);
        }
        out.put("timelines", timelines);
        out.put("submissions", db.list("SELECT * FROM submission WHERE student_id = ? ORDER BY submitted_at", studentId).stream().map(SubmissionController::view).toList());
        out.put("defenses", db.list("SELECT * FROM defense WHERE student_id = ? ORDER BY started_at", studentId).stream().map(DefenseService::brief).toList());
        out.put("diagnostics", db.list("SELECT * FROM diagnostic WHERE student_id = ? ORDER BY created_at", studentId).stream()
                .map(r -> {
                    Map<String, Object> m = com.godw.atlas.core.Rows.camel(r, "scores", "plan_items");
                    m.remove("questions");
                    m.remove("answers");
                    return m;
                }).toList());
        return ApiResult.ok(out, RequestIds.existing(req));
    }
}
