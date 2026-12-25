package com.godw.atlas.learn.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.godw.atlas.core.ApiException;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Ids;
import com.godw.atlas.core.Json;
import com.godw.atlas.core.Principal;
import com.godw.atlas.core.Roles;
import com.godw.atlas.core.Rows;
import com.godw.atlas.learn.agent.AgentService;
import com.godw.atlas.learn.client.AssessClient;
import com.godw.atlas.learn.theme.Theme;
import com.godw.atlas.learn.theme.Themes;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 项目：学生领取挑战后的全部工作载体，阶段由评估服务的评审/答辩结果推动。 */
@Service
public class ProjectService {
    private final Db db;
    public Db db() { return db; }
    private final TaskService tasks;
    private final AssessClient assess;

    public ProjectService(Db db, TaskService tasks, AssessClient assess) {
        this.db = db;
        this.tasks = tasks;
        this.assess = assess;
    }

    public Map<String, Object> claim(Principal p, String challengeId) {
        Map<String, Object> ch = Support.require(db.one("SELECT * FROM challenge WHERE id = ?", challengeId), "挑战");
        if (!"published".equals(ch.get("status"))) throw ApiException.badRequest("该挑战当前不在开放领取状态");
        Map<String, Object> existing = db.one("SELECT id, status FROM project WHERE challenge_id = ? AND student_id = ? ORDER BY created_at DESC LIMIT 1", challengeId, p.userId());
        if (existing != null && !"credentialed".equals(existing.get("status"))) {
            throw new ApiException(409, "ALREADY_CLAIMED", "你已经领取过这个挑战，继续做就好");
        }
        String id = Ids.newId("prj");
        long now = System.currentTimeMillis();
        db.exec("INSERT INTO project (id, challenge_id, student_id, student_name, status, created_at, updated_at) VALUES (?,?,?,?,'diagnosing',?,?)",
                id, challengeId, p.userId(), p.name(), now, now);

        // 跨服务：评估服务据此生成起点诊断
        Map<String, Object> diagBody = new LinkedHashMap<>();
        diagBody.put("projectId", id);
        diagBody.put("challengeId", challengeId);
        diagBody.put("challengeTitle", ch.get("title"));
        diagBody.put("theme", ch.get("theme"));
        diagBody.put("studentId", p.userId());
        diagBody.put("studentName", p.name());
        JsonNode diag;
        try {
            diag = assess.createDiagnostic(diagBody);
        } catch (RuntimeException e) {
            // 评估服务没能生成诊断：撤掉刚建的项目，避免留下卡在"诊断中"的空项目
            db.exec("DELETE FROM project WHERE id = ?", id);
            throw e;
        }

        tasks.create(id, p.userId(), "diagnostic", "完成起点诊断", "共 5 道题，约 3 分钟。诊断结果会生成你的个性化学习计划。", "system",
                Map.of("diagnosticId", diag.path("id").asText(), "projectId", id));
        return detail(id, p);
    }

    public List<Map<String, Object>> listFor(String studentId) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> r : db.list("SELECT p.*, c.title AS c_title, c.theme AS c_theme, c.difficulty AS c_difficulty FROM project p JOIN challenge c ON c.id = p.challenge_id WHERE p.student_id = ? ORDER BY p.updated_at DESC", studentId)) {
            out.add(summary(r));
        }
        return out;
    }

    public List<Map<String, Object>> listAll(String status, String studentId, String challengeId) {
        StringBuilder sql = new StringBuilder("SELECT p.*, c.title AS c_title, c.theme AS c_theme, c.difficulty AS c_difficulty FROM project p JOIN challenge c ON c.id = p.challenge_id WHERE 1=1");
        List<Object> args = new ArrayList<>();
        if (status != null && !status.isBlank()) { sql.append(" AND p.status = ?"); args.add(status); }
        if (studentId != null && !studentId.isBlank()) { sql.append(" AND p.student_id = ?"); args.add(studentId); }
        if (challengeId != null && !challengeId.isBlank()) { sql.append(" AND p.challenge_id = ?"); args.add(challengeId); }
        sql.append(" ORDER BY p.updated_at DESC");
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> r : db.list(sql.toString(), args.toArray())) out.add(summary(r));
        return out;
    }

    private static Map<String, Object> summary(Map<String, Object> r) {
        Map<String, Object> m = Rows.camel(r);
        m.put("challengeTitle", r.get("c_title"));
        m.put("theme", r.get("c_theme"));
        m.put("difficulty", r.get("c_difficulty"));
        return m;
    }

    public Map<String, Object> detail(String id, Principal viewer) {
        Map<String, Object> p = Support.project(db, id);
        Map<String, Object> ch = Support.require(db.one("SELECT * FROM challenge WHERE id = ?", p.get("challenge_id")), "挑战");
        Map<String, Object> out = Rows.camel(p);
        out.put("challenge", ChallengeController.view(ch));
        List<Map<String, Object>> plans = new ArrayList<>();
        for (Map<String, Object> pl : db.list("SELECT * FROM plan WHERE project_id = ? ORDER BY version_no", id)) {
            Map<String, Object> m = Rows.camel(pl, "params", "hypothesis_ids");
            m.put("hypothesisIds", m.get("hypothesisIds") == null ? List.of() : m.get("hypothesisIds"));
            plans.add(m);
        }
        out.put("plans", plans);
        String currentPlanId = p.get("current_plan_id") == null ? null : String.valueOf(p.get("current_plan_id"));
        out.put("currentPlan", plans.stream().filter(x -> String.valueOf(x.get("id")).equals(currentPlanId)).findFirst().orElse(null));
        out.put("hypothesisCount", db.count("SELECT COUNT(*) FROM hypothesis WHERE project_id = ?", id));
        out.put("delegationCount", db.count("SELECT COUNT(*) FROM agent_task WHERE project_id = ?", id));
        out.put("decisionCount", db.count("SELECT COUNT(*) FROM decision WHERE project_id = ?", id));
        out.put("runCount", db.count("SELECT COUNT(*) FROM sandbox_run WHERE project_id = ?", id));
        out.put("hypotheses", db.list("SELECT * FROM hypothesis WHERE project_id = ? ORDER BY created_at", id).stream().map(r -> Rows.camel(r)).toList());
        // 每个情境最近一次运行
        Theme th = Themes.get(String.valueOf(ch.get("theme")));
        List<Map<String, Object>> latest = new ArrayList<>();
        for (var sc : th.scenarios) {
            Map<String, Object> r = db.one("SELECT * FROM sandbox_run WHERE project_id = ? AND scenario = ? ORDER BY created_at DESC LIMIT 1", id, sc.code());
            if (r != null) latest.add(SandboxController.summary(r, th));
        }
        out.put("latestRuns", latest);
        out.put("tasks", tasks.listByProject(id));
        if (viewer != null && !viewer.userId().equals(p.get("student_id")) && !viewer.hasAnyRole(Roles.TEACHER, Roles.ADMIN)) {
            throw ApiException.forbidden("只能查看自己的项目");
        }
        return out;
    }

    /** 过程时间线：把假设、委托、裁决、方案、运行按时间串起来，供学生回顾与教师回放。 */
    public List<Map<String, Object>> timeline(String projectId) {
        List<Map<String, Object>> ev = new ArrayList<>();
        for (Map<String, Object> r : db.list("SELECT * FROM hypothesis WHERE project_id = ?", projectId)) {
            ev.add(event(r.get("created_at"), "hypothesis", "提出假设", String.valueOf(r.get("text")), String.valueOf(r.get("metric") == null ? "" : r.get("metric")), false, String.valueOf(r.get("id"))));
        }
        for (Map<String, Object> r : db.list("SELECT * FROM plan WHERE project_id = ?", projectId)) {
            ev.add(event(r.get("created_at"), "plan", "方案 v" + r.get("version_no") + "：" + r.get("title"), String.valueOf(r.get("summary") == null ? "" : r.get("summary")), String.valueOf(r.get("basis") == null ? "" : r.get("basis")), false, String.valueOf(r.get("id"))));
        }
        for (Map<String, Object> r : db.list("SELECT * FROM agent_task WHERE project_id = ?", projectId)) {
            JsonNode out = Json.node(String.valueOf(r.get("output")));
            ev.add(event(r.get("created_at"), "delegation", "委托" + AgentService.AGENT_NAMES.get(String.valueOf(r.get("agent"))) + " · " + taskTypeName(String.valueOf(r.get("task_type"))),
                    out.path("headline").asText(), "产出状态：" + agentStatusName(String.valueOf(r.get("status"))), true, String.valueOf(r.get("id"))));
        }
        for (Map<String, Object> r : db.list("SELECT * FROM sandbox_run WHERE project_id = ?", projectId)) {
            JsonNode res = Json.node(String.valueOf(r.get("result")));
            Map<String, Object> m = Json.map(res.path("metrics"));
            ev.add(event(r.get("created_at"), "run", "运行沙盘 · " + res.path("scenarioName").asText() + (r.get("label") == null ? "" : " · " + r.get("label")),
                    m.get("wasteReductionPct") + "% " + res.path("baseline").asText() + (Boolean.TRUE.equals(res.path("passed").asBoolean()) ? "，约束全部满足" : "，有约束未满足"), null, false, String.valueOf(r.get("id"))));
        }
        for (Map<String, Object> r : db.list("SELECT * FROM decision WHERE project_id = ?", projectId)) {
            // 假设与方案事件已由上面的来源生成，这里跳过对应的关键判断记录避免重复
            if ("hypothesis".equals(r.get("kind")) || "plan_created".equals(r.get("kind"))) continue;
            Map<String, Object> e = Rows.camel(r, "evidence", "meta");
            e.put("at", r.get("created_at"));
            e.put("type", String.valueOf(r.get("kind")));
            e.put("aiInvolved", r.get("ai_involved"));
            e.put("detail", r.get("detail"));
            e.put("reasoning", r.get("reasoning"));
            ev.add(e);
        }
        ev.sort((a, b) -> Long.compare(((Number) a.get("at")).longValue(), ((Number) b.get("at")).longValue()));
        return ev;
    }

    private static String agentStatusName(String status) {
        switch (status) {
            case "pending": return "待处理";
            case "adopted": return "已采纳";
            case "rejected": return "已驳回";
            case "done": return "已处理";
            default: return status;
        }
    }

    private static Map<String, Object> event(Object at, String type, String title, String detail, String reasoning, boolean ai, String refId) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("at", at);
        m.put("type", type);
        m.put("title", title);
        m.put("detail", detail);
        m.put("reasoning", reasoning);
        m.put("aiInvolved", ai);
        m.put("id", refId);
        return m;
    }

    private static String taskTypeName(String t) {
        return switch (t) {
            case "analyze_hypothesis" -> "分析假设";
            case "data_profile" -> "数据画像";
            case "compare_runs" -> "对比运行";
            case "challenge_hypothesis" -> "质疑假设";
            case "challenge_plan" -> "质疑方案";
            case "optimize" -> "方案寻优";
            case "sensitivity" -> "敏感度分析";
            default -> t;
        };
    }

    /** 评估服务回流：项目阶段变化，并据此产生或完成学生的任务。 */
    public Map<String, Object> setStatus(String projectId, String status, String note) {
        Map<String, Object> p = Support.project(db, projectId);
        String sid = String.valueOf(p.get("student_id"));
        db.exec("UPDATE project SET status = ?, updated_at = ? WHERE id = ?", status, System.currentTimeMillis(), projectId);
        switch (status) {
            case "active" -> tasks.completeKind(projectId, "diagnostic");
            case "submitted" -> {
                tasks.completeKind(projectId, "submit");
                tasks.completeKind(projectId, "revise");
            }
            case "returned" -> tasks.create(projectId, sid, "revise", "按教师意见修改并重新提交",
                    note == null ? "教师在评审中退回了你的作品，请查看意见后修改重交。" : note, "teacher", Map.of("projectId", projectId));
            case "reviewed" -> {
                tasks.completeKind(projectId, "revise");
                tasks.create(projectId, sid, "defense", "参加新情境答辩", "AI 辅助将关闭。你会拿到一个没见过的新情境，独立作答后由量规评分。", "system", Map.of("projectId", projectId));
            }
            case "defending" -> tasks.completeKind(projectId, "defense");
            case "credentialed" -> {
                tasks.create(projectId, sid, "profile", "查看能力档案，领取下一个挑战", "教师已签发能力凭证。看看哪些能力长了，再挑一个新主题。", "system", Map.of("projectId", projectId));
            }
            default -> { }
        }
        return Rows.camel(Support.project(db, projectId));
    }
}
