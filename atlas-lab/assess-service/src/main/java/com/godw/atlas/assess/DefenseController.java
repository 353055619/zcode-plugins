package com.godw.atlas.assess;

import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Principal;
import com.godw.atlas.core.RequestIds;
import com.godw.atlas.core.RequireRole;
import com.godw.atlas.core.Roles;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

@RestController
public class DefenseController {
    private final Db db;
    private final DefenseService defenses;

    public DefenseController(Db db, DefenseService defenses) {
        this.db = db;
        this.defenses = defenses;
    }

    @PostMapping("/defenses/start")
    @RequireRole(Roles.STUDENT)
    public ApiResult<Map<String, Object>> start(@RequestBody Map<String, Object> body, Principal p, HttpServletRequest req) {
        return ApiResult.ok(defenses.start(Support.str(body, "projectId", "项目"), body, p), RequestIds.existing(req));
    }

    @PostMapping("/defenses/{id}/submit")
    @RequireRole(Roles.STUDENT)
    public ApiResult<Map<String, Object>> submit(@PathVariable String id, @RequestBody Map<String, Object> body, Principal p, HttpServletRequest req) {
        return ApiResult.ok(defenses.submit(id, body, p), RequestIds.existing(req));
    }

    @GetMapping("/defenses/{id}")
    public ApiResult<Map<String, Object>> get(@PathVariable String id, Principal p, HttpServletRequest req) {
        Map<String, Object> row = Support.require(db.one("SELECT * FROM defense WHERE id = ?", id), "答辩");
        Support.requireReader(p, row);
        return ApiResult.ok(defenses.view(row, p), RequestIds.existing(req));
    }

    @GetMapping("/defenses/mine")
    @RequireRole(Roles.STUDENT)
    public ApiResult<List<Map<String, Object>>> mine(Principal p, HttpServletRequest req) {
        return ApiResult.ok(db.list("SELECT * FROM defense WHERE student_id = ? ORDER BY started_at DESC", p.userId()).stream().map(DefenseService::brief).toList(), RequestIds.existing(req));
    }

    @GetMapping("/defenses")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<List<Map<String, Object>>> list(@RequestParam(required = false) String status, HttpServletRequest req) {
        List<Map<String, Object>> rows = status == null || status.isBlank()
                ? db.list("SELECT * FROM defense ORDER BY started_at DESC")
                : db.list("SELECT * FROM defense WHERE status = ? ORDER BY started_at DESC", status);
        return ApiResult.ok(rows.stream().map(DefenseService::brief).toList(), RequestIds.existing(req));
    }

    @PostMapping("/defenses/{id}/sign")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<Map<String, Object>> sign(@PathVariable String id, @RequestBody(required = false) Map<String, Object> body, Principal p, HttpServletRequest req) {
        return ApiResult.ok(defenses.sign(id, body == null ? Map.of() : body, p), RequestIds.existing(req));
    }
}
