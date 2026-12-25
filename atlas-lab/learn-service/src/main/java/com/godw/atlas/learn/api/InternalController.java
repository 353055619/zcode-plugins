package com.godw.atlas.learn.api;

import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.RequestIds;
import com.godw.atlas.core.Rows;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/** 供评估服务调用的内部接口（需内部口令），承载真实的跨服务读写。 */
@RestController
public class InternalController {
    private final Db db;
    private final ProjectService projects;
    private final TaskService tasks;

    public InternalController(Db db, ProjectService projects, TaskService tasks) {
        this.db = db;
        this.projects = projects;
        this.tasks = tasks;
    }

    @GetMapping("/internal/projects/{id}")
    public ApiResult<Map<String, Object>> project(@PathVariable String id, HttpServletRequest req) {
        Map<String, Object> p = Support.project(db, id);
        Map<String, Object> ch = Support.require(db.one("SELECT * FROM challenge WHERE id = ?", p.get("challenge_id")), "挑战");
        Map<String, Object> out = Rows.camel(p);
        out.put("challenge", ChallengeController.view(ch));
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    @GetMapping("/internal/projects")
    public ApiResult<List<Map<String, Object>>> projects(@RequestParam(required = false) String studentId, HttpServletRequest req) {
        return ApiResult.ok(projects.listAll(null, studentId, null), RequestIds.existing(req));
    }

    @GetMapping("/internal/projects/{id}/decisions")
    public ApiResult<List<Map<String, Object>>> decisions(@PathVariable String id, HttpServletRequest req) {
        return ApiResult.ok(db.list("SELECT * FROM decision WHERE project_id = ? ORDER BY created_at", id).stream().map(r -> Rows.camel(r, "evidence", "meta")).toList(), RequestIds.existing(req));
    }

    @GetMapping("/internal/decisions")
    public ApiResult<List<Map<String, Object>>> allDecisions(@RequestParam(required = false) Long since, HttpServletRequest req) {
        List<Map<String, Object>> rows = since == null
                ? db.list("SELECT * FROM decision ORDER BY created_at")
                : db.list("SELECT * FROM decision WHERE created_at > ? ORDER BY created_at", since);
        return ApiResult.ok(rows.stream().map(r -> Rows.camel(r, "evidence", "meta")).toList(), RequestIds.existing(req));
    }

    @GetMapping("/internal/plans/{id}")
    public ApiResult<Map<String, Object>> plan(@PathVariable String id, HttpServletRequest req) {
        Map<String, Object> plan = Support.require(db.one("SELECT * FROM plan WHERE id = ?", id), "方案");
        Map<String, Object> out = PlanController.view(plan);
        // 与学生端运行历史同样的摘要（含情境名、指标、约束结论），评审页直接展示
        Map<String, Object> ch = Support.require(db.one("SELECT c.theme FROM challenge c JOIN project p ON p.challenge_id = c.id WHERE p.id = ?", plan.get("project_id")), "挑战");
        com.godw.atlas.learn.theme.Theme th = com.godw.atlas.learn.theme.Themes.get(String.valueOf(ch.get("theme")));
        out.put("runs", db.list("SELECT * FROM sandbox_run WHERE plan_id = ? ORDER BY created_at", id).stream().map(r -> SandboxController.summary(r, th)).toList());
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    @GetMapping("/internal/projects/{id}/timeline")
    public ApiResult<List<Map<String, Object>>> timeline(@PathVariable String id, HttpServletRequest req) {
        return ApiResult.ok(projects.timeline(id), RequestIds.existing(req));
    }

    @GetMapping("/internal/challenges")
    public ApiResult<List<Map<String, Object>>> challenges(@RequestParam(defaultValue = "published") String status, HttpServletRequest req) {
        return ApiResult.ok(db.list("SELECT * FROM challenge WHERE status = ? ORDER BY created_at", status).stream().map(ChallengeController::view).toList(), RequestIds.existing(req));
    }

    @PostMapping("/internal/projects/{id}/status")
    public ApiResult<Map<String, Object>> status(@PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest req) {
        String status = Support.str(body, "status", "项目阶段");
        return ApiResult.ok(projects.setStatus(id, status, Support.opt(body, "note")), RequestIds.existing(req));
    }

    @PostMapping("/internal/tasks")
    public ApiResult<Map<String, Object>> createTask(@RequestBody Map<String, Object> body, HttpServletRequest req) {
        Map<String, Object> t = tasks.create(Support.opt(body, "projectId"), Support.str(body, "studentId", "学生"), Support.str(body, "kind", "任务类型"),
                Support.str(body, "title", "任务标题"), Support.opt(body, "detail"), sourceOf(body), body.get("link"));
        return ApiResult.ok(t, RequestIds.existing(req));
    }

    /** 任务来源：教师下发（默认）、学习计划等。 */
    private static String sourceOf(Map<String, Object> body) {
        String s = Support.opt(body, "source");
        return s == null ? "teacher" : s;
    }

    @PostMapping("/internal/tasks/{id}/done")
    public ApiResult<Map<String, Object>> doneTask(@PathVariable String id, HttpServletRequest req) {
        return ApiResult.ok(tasks.done(id), RequestIds.existing(req));
    }
}
