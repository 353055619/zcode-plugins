package com.godw.atlas.assess;

import com.fasterxml.jackson.databind.JsonNode;
import com.godw.atlas.core.ApiException;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Ids;
import com.godw.atlas.core.Json;
import com.godw.atlas.core.Principal;
import com.godw.atlas.core.Rows;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 起点诊断：领取挑战时生成，5 道题对应量规的四个维度。
 * 提交后按维度打分，为薄弱维度生成个性化学习计划，并通过学习服务写成学生的今日任务。
 */
@Service
public class DiagnosticService {
    static final Map<String, String> DIM_NAMES = Map.of("framing", "问题界定", "evidence", "证据推理", "tradeoff", "约束权衡", "transfer", "迁移应用");

    private final Db db;
    private final LearnClient learn;

    public DiagnosticService(Db db, LearnClient learn) {
        this.db = db;
        this.learn = learn;
    }

    /** 学习服务在学生领取挑战时调用。 */
    public Map<String, Object> create(JsonNode body) {
        JsonNode project = learn.project(body.path("projectId").asText());
        JsonNode meta = project.path("challenge").path("themeMeta");
        String id = Ids.newId("diag");
        db.exec("INSERT INTO diagnostic (id, project_id, challenge_id, challenge_title, theme, student_id, student_name, questions, status, created_at) VALUES (?,?,?,?,?,?,?,?,'pending',?)",
                id, body.path("projectId").asText(), body.path("challengeId").asText(), body.path("challengeTitle").asText(), body.path("theme").asText(),
                body.path("studentId").asText(), body.path("studentName").asText(), Json.str(QuestionBank.build(Json.map(meta))), System.currentTimeMillis());
        return get(id, null);
    }

    public Map<String, Object> submit(String id, Map<String, Object> body, Principal p) {
        Map<String, Object> row = Support.require(db.one("SELECT * FROM diagnostic WHERE id = ?", id), "诊断");
        Support.requireOwner(p, row);
        if (!"pending".equals(row.get("status"))) throw ApiException.badRequest("这份诊断已经提交过了");
        JsonNode questions = Json.node(String.valueOf(row.get("questions")));
        Map<String, Object> answers = new LinkedHashMap<>();
        if (body.get("answers") instanceof Map<?, ?> m) m.forEach((k, v) -> answers.put(String.valueOf(k), v));
        int answered = 0;
        for (var q : questions) if (answers.containsKey(q.path("id").asText()) && answers.get(q.path("id").asText()) != null) answered++;
        if (answered < questions.size()) throw ApiException.badRequest("还有 " + (questions.size() - answered) + " 道题没答，答完再提交");

        // 按维度汇总
        Map<String, Double> dimScore = new LinkedHashMap<>();
        Map<String, Integer> dimCount = new LinkedHashMap<>();
        List<Map<String, Object>> results = new ArrayList<>();
        int correctTotal = 0;
        for (var q : questions) {
            String dim = q.path("dim").asText();
            int picked = -1;
            try {
                picked = answers.get(q.path("id").asText()) == null ? -1 : (int) Double.parseDouble(String.valueOf(answers.get(q.path("id").asText())));
            } catch (NumberFormatException ignored) { }
            boolean ok = picked == q.path("correct").asInt();
            if (ok) correctTotal++;
            dimScore.merge(dim, ok ? 1.0 : 0.0, Double::sum);
            dimCount.merge(dim, 1, Integer::sum);
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("id", q.path("id").asText());
            r.put("dim", dim);
            r.put("correct", ok);
            r.put("picked", picked);
            r.put("answer", q.path("correct").asInt());
            r.put("explain", q.path("explain").asText());
            results.add(r);
        }
        Map<String, Object> scores = new LinkedHashMap<>();
        dimScore.forEach((k, v) -> scores.put(k, Math.round(v / dimCount.get(k) * 100) / 100.0));
        List<Map<String, Object>> plan = planFor(scores);
        List<String> weak = new ArrayList<>(), strong = new ArrayList<>();
        scores.forEach((k, v) -> ((Double) v < 1.0 ? weak : strong).add(DIM_NAMES.getOrDefault(k, k)));
        String summary = weak.isEmpty()
                ? "答对 " + correctTotal + "/" + questions.size() + "。四个维度起点都不错，学习计划以压力测试和独立迁移为主。"
                : "答对 " + correctTotal + "/" + questions.size() + "。" + String.join("、", strong) + "较稳；" + String.join("、", weak) + "需要重点练习，下面的任务围绕它们安排。";

        db.exec("UPDATE diagnostic SET answers = ?, scores = ?, summary = ?, plan_items = ?, status = 'completed', completed_at = ? WHERE id = ?",
                Json.str(Map.of("picked", answers, "results", results)), Json.str(scores), summary, Json.str(plan), System.currentTimeMillis(), id);
        snapshot(String.valueOf(row.get("student_id")), "diagnostic", scores);

        // 跨服务：学习计划写成学生的任务，项目进入"进行中"
        for (Map<String, Object> item : plan) {
            Map<String, Object> t = new LinkedHashMap<>();
            t.put("projectId", row.get("project_id"));
            t.put("studentId", row.get("student_id"));
            t.put("kind", item.get("kind"));
            t.put("title", item.get("title"));
            t.put("detail", item.get("detail"));
            t.put("link", item.get("link"));
            t.put("source", "plan");
            JsonNode created = learn.createTask(Json.mapper().valueToTree(t));
            item.put("taskId", created.path("id").asText(null));
        }
        db.exec("UPDATE diagnostic SET plan_items = ? WHERE id = ?", Json.str(plan), id);
        learn.setProjectStatus(String.valueOf(row.get("project_id")), "active", null);
        return get(id, p);
    }

    /** 薄弱维度 → 具体任务；全部答对也给两项进阶任务。 */
    private static List<Map<String, Object>> planFor(Map<String, Object> scores) {
        List<Map<String, Object>> plan = new ArrayList<>();
        if (weak(scores, "framing")) plan.add(item("hypothesis", "把假设写成可度量的版本", "你的假设里目前缺少数字目标。写一条带指标和目标值的假设，例如“常规周剩余减少 30% 以上，同时排队不增加”。", Map.of("tab", "collaborate")));
        if (weak(scores, "evidence")) plan.add(item("delegate", "先验证，再裁决", "下次委托 Agent 后，先在沙盘里跑一次，再决定采纳还是驳回，并把跑出来的依据写进理由。", Map.of("tab", "collaborate")));
        if (weak(scores, "tradeoff")) plan.add(item("sandbox", "三个情境各跑一遍再定方案", "把常规周和另外两个情境各跑一次，记下每条约束的变化，再制定方案。", Map.of("tab", "sandbox")));
        if (weak(scores, "transfer")) plan.add(item("sandbox", "用突发情境做一次压力测试", "在第二个情境里用当前参数跑一次，找出最先被突破的那条约束。", Map.of("tab", "sandbox")));
        if (plan.isEmpty()) {
            plan.add(item("delegate", "委托策略师做一次敏感度分析", "看看哪个参数对你的方案影响最大，再决定要不要调。", Map.of("tab", "collaborate")));
            plan.add(item("sandbox", "跑满三个情境", "把三个情境都跑一遍，确认方案在每种情况下都站得住。", Map.of("tab", "sandbox")));
        }
        plan.add(item("plan", "固定一版方案准备提交", "调到满意后，写清方案说明和依据，保存为方案版本。", Map.of("tab", "plan")));
        return plan;
    }

    private static boolean weak(Map<String, Object> scores, String dim) {
        Object v = scores.get(dim);
        return v == null || ((Number) v).doubleValue() < 1.0;
    }

    private static Map<String, Object> item(String kind, String title, String detail, Map<String, String> link) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("kind", kind);
        m.put("title", title);
        m.put("detail", detail);
        m.put("link", link);
        m.put("taskId", null);
        return m;
    }

    public void snapshot(String studentId, String source, Map<String, Object> scores) {
        db.exec("INSERT INTO profile_snapshot (id, student_id, source, scores, created_at) VALUES (?,?,?,?,?)",
                Ids.newId("snap"), studentId, source, Json.str(scores), System.currentTimeMillis());
    }

    /** 学生视角隐藏答案与正确项；教师或已完成时展示全部。 */
    public Map<String, Object> get(String id, Principal viewer) {
        Map<String, Object> row = Support.require(db.one("SELECT * FROM diagnostic WHERE id = ?", id), "诊断");
        Map<String, Object> out = Rows.camel(row, "questions", "answers", "scores", "plan_items");
        boolean studentOwn = viewer != null && viewer.role().equals(com.godw.atlas.core.Roles.STUDENT) && viewer.userId().equals(row.get("student_id"));
        boolean pending = "pending".equals(row.get("status"));
        if (studentOwn && pending) {
            List<Map<String, Object>> qs = new ArrayList<>();
            for (Map<String, Object> q : Json.listOfMap(Json.node(String.valueOf(row.get("questions"))))) {
                Map<String, Object> c = new LinkedHashMap<>(q);
                c.remove("correct");
                c.remove("explain");
                qs.add(c);
            }
            out.put("questions", qs);
        }
        if (pending) {
            out.put("answers", null);
            out.put("scores", null);
            out.put("planItems", null);
        }
        return out;
    }

    public Map<String, Object> byProject(String projectId) {
        Map<String, Object> row = db.one("SELECT * FROM diagnostic WHERE project_id = ? ORDER BY created_at DESC LIMIT 1", projectId);
        return row == null ? null : Rows.camel(row, "questions", "answers", "scores", "plan_items");
    }
}
