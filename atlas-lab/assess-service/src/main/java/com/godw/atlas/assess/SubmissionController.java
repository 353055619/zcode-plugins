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
import com.godw.atlas.core.Rows;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 作品提交与教师评审：退回会驱动学习服务把项目退回并生成修改任务。 */
@RestController
public class SubmissionController {
    private final Db db;
    private final LearnClient learn;

    public SubmissionController(Db db, LearnClient learn) {
        this.db = db;
        this.learn = learn;
    }

    @PostMapping("/submissions")
    @RequireRole(Roles.STUDENT)
    public ApiResult<Map<String, Object>> submit(@RequestBody Map<String, Object> body, Principal p, HttpServletRequest req) {
        String projectId = Support.str(body, "projectId", "项目");
        String planId = Support.str(body, "planId", "方案版本");
        JsonNode project = learn.project(projectId);
        if (!p.userId().equals(project.path("studentId").asText())) throw ApiException.forbidden("只能提交自己的项目");
        String status = project.path("status").asText();
        if (!status.equals("active") && !status.equals("returned")) {
            throw ApiException.badRequest(switch (status) {
                case "submitted" -> "作品已经在评审中，等教师给出结果";
                case "reviewed", "defending" -> "作品已通过评审，接下来是新情境答辩";
                case "credentialed" -> "这个挑战已经完成";
                default -> "请先完成起点诊断，再提交作品";
            });
        }
        JsonNode plan = learn.plan(planId);
        if (!planId.equals(project.path("currentPlanId").asText())) throw ApiException.badRequest("提交的必须是当前方案版本");
        List<String> runIds = new ArrayList<>();
        if (body.get("evidenceRunIds") instanceof Iterable<?> it) it.forEach(x -> runIds.add(String.valueOf(x)));
        if (runIds.isEmpty()) throw ApiException.badRequest("提交作品必须附至少一条沙盘证据（运行记录）");
        List<Map<String, Object>> evidence = new ArrayList<>();
        java.util.Set<String> planRuns = new java.util.HashSet<>();
        plan.path("runs").forEach(r -> planRuns.add(r.path("id").asText()));
        for (String rid : runIds) {
            if (!planRuns.contains(rid)) throw ApiException.badRequest("证据 " + rid + " 不属于这个方案版本，请在运行沙盘时选择该版本");
        }
        for (var r : plan.path("runs")) {
            if (!runIds.contains(r.path("id").asText())) continue;
            Map<String, Object> e = new LinkedHashMap<>();
            e.put("runId", r.path("id").asText());
            e.put("scenario", r.path("scenario").asText());
            e.put("label", r.path("label").isNull() ? null : r.path("label").asText());
            evidence.add(e);
        }
        int round = (int) db.count("SELECT COUNT(*) FROM submission WHERE project_id = ?", projectId) + 1;
        String id = Ids.newId("sub");
        db.exec("INSERT INTO submission (id, project_id, student_id, student_name, plan_id, version_no, plan_title, challenge_title, theme, evidence_run_ids, evidence, note, status, round, submitted_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'pending',?,?)",
                id, projectId, p.userId(), p.name(), planId, plan.path("versionNo").asInt(), plan.path("title").asText(),
                project.path("challenge").path("title").asText(), project.path("challenge").path("theme").asText(),
                Json.str(runIds), Json.str(evidence), Support.opt(body, "note"), round, System.currentTimeMillis());
        learn.setProjectStatus(projectId, "submitted", null);
        return ApiResult.ok(getRow(id), RequestIds.existing(req));
    }

    @GetMapping("/submissions/mine")
    @RequireRole(Roles.STUDENT)
    public ApiResult<List<Map<String, Object>>> mine(Principal p, HttpServletRequest req) {
        return ApiResult.ok(db.list("SELECT * FROM submission WHERE student_id = ? ORDER BY submitted_at DESC", p.userId()).stream().map(SubmissionController::view).toList(), RequestIds.existing(req));
    }

    @GetMapping("/submissions")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<List<Map<String, Object>>> list(@RequestParam(required = false) String status, HttpServletRequest req) {
        List<Map<String, Object>> rows = status == null || status.isBlank()
                ? db.list("SELECT * FROM submission ORDER BY submitted_at DESC")
                : db.list("SELECT * FROM submission WHERE status = ? ORDER BY submitted_at DESC", status);
        return ApiResult.ok(rows.stream().map(SubmissionController::view).toList(), RequestIds.existing(req));
    }

    @GetMapping("/submissions/{id}")
    public ApiResult<Map<String, Object>> get(@PathVariable String id, Principal p, HttpServletRequest req) {
        Map<String, Object> out = getRow(id);
        Support.requireReader(p, db.one("SELECT * FROM submission WHERE id = ?", id));
        if (!p.role().equals(Roles.STUDENT)) {
            JsonNode project = learn.project(String.valueOf(out.get("projectId")));
            out.put("project", project);
            out.put("plan", learn.plan(String.valueOf(out.get("planId"))));
            out.put("decisions", learn.decisionsOf(String.valueOf(out.get("projectId"))));
        }
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    @PostMapping("/submissions/{id}/review")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<Map<String, Object>> review(@PathVariable String id, @RequestBody Map<String, Object> body, Principal p, HttpServletRequest req) {
        Map<String, Object> row = Support.require(db.one("SELECT * FROM submission WHERE id = ?", id), "作品");
        if (!"pending".equals(row.get("status"))) throw ApiException.badRequest("这份作品已经评审过了");
        String decision = Support.str(body, "decision", "评审结论");
        String note = Support.opt(body, "note");
        if (decision.equals("return")) {
            if (note == null || note.length() < 8) throw ApiException.badRequest("退回请写明意见（至少 8 个字），学生要据此修改");
            db.exec("UPDATE submission SET status = 'returned', review_note = ?, reviewed_by = ?, reviewed_by_name = ?, reviewed_at = ? WHERE id = ?",
                    note, p.userId(), p.name(), System.currentTimeMillis(), id);
            learn.setProjectStatus(String.valueOf(row.get("project_id")), "returned", note);
        } else if (decision.equals("pass")) {
            db.exec("UPDATE submission SET status = 'passed', review_note = ?, reviewed_by = ?, reviewed_by_name = ?, reviewed_at = ? WHERE id = ?",
                    note, p.userId(), p.name(), System.currentTimeMillis(), id);
            learn.setProjectStatus(String.valueOf(row.get("project_id")), "reviewed", note);
        } else {
            throw ApiException.badRequest("评审结论只能是 return（退回）或 pass（通过）");
        }
        return ApiResult.ok(getRow(id), RequestIds.existing(req));
    }

    private Map<String, Object> getRow(String id) {
        return view(Support.require(db.one("SELECT * FROM submission WHERE id = ?", id), "作品"));
    }

    public static Map<String, Object> view(Map<String, Object> r) {
        Map<String, Object> m = Rows.camel(r, "evidence_run_ids", "evidence");
        if (m.get("evidenceRunIds") instanceof JsonNode n && !n.isArray()) m.put("evidenceRunIds", List.of());
        return m;
    }
}
