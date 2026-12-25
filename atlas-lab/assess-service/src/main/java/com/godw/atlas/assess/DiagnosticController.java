package com.godw.atlas.assess;

import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Db;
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

import java.util.List;
import java.util.Map;

@RestController
public class DiagnosticController {
    private final DiagnosticService diagnostics;
    private final Db db;

    public DiagnosticController(DiagnosticService diagnostics, Db db) {
        this.diagnostics = diagnostics;
        this.db = db;
    }

    /** 学生作答提交。 */
    @PostMapping("/diagnostics/{id}/submit")
    @RequireRole(Roles.STUDENT)
    public ApiResult<Map<String, Object>> submit(@PathVariable String id, @RequestBody Map<String, Object> body, Principal p, HttpServletRequest req) {
        return ApiResult.ok(diagnostics.submit(id, body, p), RequestIds.existing(req));
    }

    @GetMapping("/diagnostics/{id}")
    public ApiResult<Map<String, Object>> get(@PathVariable String id, Principal p, HttpServletRequest req) {
        Map<String, Object> row = Support.require(db.one("SELECT * FROM diagnostic WHERE id = ?", id), "诊断");
        Support.requireReader(p, row);
        return ApiResult.ok(diagnostics.get(id, p), RequestIds.existing(req));
    }

    @GetMapping("/diagnostics/project/{projectId}")
    public ApiResult<Map<String, Object>> byProject(@PathVariable String projectId, Principal p, HttpServletRequest req) {
        Map<String, Object> d = diagnostics.byProject(projectId);
        if (d == null) throw com.godw.atlas.core.ApiException.notFound("这个项目还没有诊断");
        if (p.role().equals(Roles.STUDENT) && !p.userId().equals(d.get("studentId"))) throw com.godw.atlas.core.ApiException.forbidden("只能查看自己的诊断");
        return ApiResult.ok(d, RequestIds.existing(req));
    }

    /** 教师查看某个学生（或全部）的诊断结果。 */
    @GetMapping("/diagnostics")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<List<Map<String, Object>>> list(HttpServletRequest req) {
        List<Map<String, Object>> rows = db.list("SELECT * FROM diagnostic ORDER BY created_at DESC").stream()
                .map(r -> Rows.camel(r, "questions", "answers", "scores", "plan_items")).toList();
        return ApiResult.ok(rows, RequestIds.existing(req));
    }
}
