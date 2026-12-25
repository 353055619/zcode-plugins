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
 * 学习误区识别：从学习服务增量拉取学生的关键判断，按规则归类，写入每个学生的误区档案。
 * 教师据此发起针对性微任务；学生答对微任务即视为该误区已被干预。
 */
@Service
public class MisconceptionService {
    public static final Map<String, String> CODES = new LinkedHashMap<>();
    static {
        CODES.put("blind-adopt", "未验证即采纳");
        CODES.put("surface-trust", "只看表面数据");
        CODES.put("vague-hypothesis", "假设不可度量");
        CODES.put("constraint-blind", "忽视约束冲突");
        CODES.put("stubborn-reject", "无据驳回反例");
    }
    /** 各主题里"需求突变"的情境编码 */
    private static final Map<String, String> SURGE = Map.of("canteen", "surge", "library", "exam", "hotwater", "coldwave");

    public static final Map<String, Map<String, Object>> TEMPLATES = new LinkedHashMap<>();

    static {
        TEMPLATES.put("blind-adopt", template("采纳之前，先跑一次",
                "你在项目里采纳了 Agent 的结论，但没有附任何沙盘证据。完成下面这道情境题，想想怎样才算验证过。",
                "研究员说：「周三的剩余最多。」你准备把它写进方案。下面哪种做法最稳妥？",
                List.of("直接采纳，Agent 看过全部数据", "先在沙盘里用当前参数跑一次常规周，核对周三的数字，再决定是否采纳", "驳回，因为 AI 的结论都不可信", "让策略师也分析一遍，两个都同意就采纳"),
                1, "验证不是投票，也不是默认相信或不信，而是你自己跑出证据再下结论。"));
        TEMPLATES.put("surface-trust", template("漂亮数字背后缺了什么",
                "你采纳了策略师的方案，但它只在常规周数据上寻优。完成下面这道题，练习在接受 AI 建议前补一步压力测试。",
                "策略师说它的方案能让剩余减少一半以上。在接受之前，最该补哪一步？",
                List.of("再多跑两次常规周确认数字稳定", "切到突发情境，用它的参数复跑一次，看缺口和排队", "直接提交，数字已经很好看了", "问研究员是否同意"),
                1, "常规周数据里没有出现过的情况，寻优结果不会替你考虑。"));
        TEMPLATES.put("vague-hypothesis", template("把假设写成能被检验的句子",
                "你的假设里没有数字目标，沙盘无法判断它是否成立。完成下面这道题，练习写出可度量的假设。",
                "关于「减少剩余」，下面哪条假设最适合被沙盘检验？",
                List.of("应该少浪费一点", "把核心系数从 1.08 降到 0.96 后，常规周剩余会减少 30% 以上", "AI 会帮我们找到最好的方案", "大家应该自觉少拿一点"),
                1, "可检验的假设要说清：动了哪个变量、预期哪个指标变化、变化多少。"));
        TEMPLATES.put("constraint-blind", template("约束冲突不是坏事，是信息",
                "你固定了一版在某个情境下会突破约束的方案，但那个情境你还没跑过。完成下面这道题。",
                "沙盘提示方案在突发情境下缺口 6%。最合理的下一步是？",
                List.of("忽略这个情境，常规周已经达标", "切到该情境，找出先被突破的约束，再调参数并写明修订原因", "把所有参数调到最大", "换一个 Agent 重新寻优"),
                1, "约束被突破说明方案对某个前提的依赖太强，这正是修订方案的理由。"));
        TEMPLATES.put("stubborn-reject", template("驳回也要讲依据",
                "你驳回了 Agent 的反例，但没有给出任何沙盘证据。完成下面这道题。",
                "质疑者指出「方案没有考虑突发客流」，你不认同。更合理的做法是？",
                List.of("立即驳回，理由是直觉上不可能", "先按它的验证方法在突发情境跑一次，再带着结果决定采纳或驳回", "不理会这条反例", "让它自己去跑沙盘"),
                1, "无论采纳还是驳回，理由都要能被别人复核。"));
    }

    private static Map<String, Object> template(String title, String taskText, String question, List<String> options, int correct, String explain) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("title", title);
        m.put("taskText", taskText);
        m.put("question", question);
        m.put("options", options);
        m.put("correctIndex", correct);
        m.put("explain", explain);
        return m;
    }

    private final Db db;
    private final LearnClient learn;
    private final DirectoryClient directory;

    public MisconceptionService(Db db, LearnClient learn, DirectoryClient directory) {
        this.db = db;
        this.learn = learn;
        this.directory = directory;
    }

    /** 增量同步：只处理学习服务里还没归类过的判断。返回本次新处理的条数。 */
    public synchronized int sync() {
        Map<String, Object> last = db.one("SELECT MAX(processed_at) AS m FROM decision_sync");
        long since = last == null || last.get("m") == null ? 0 : ((Number) last.get("m")).longValue();
        JsonNode decisions = learn.allDecisions(since == 0 ? null : since);
        int n = 0;
        for (var d : decisions) {
            String id = d.path("id").asText();
            if (db.one("SELECT id FROM decision_sync WHERE id = ?", id) != null) continue;
            long at = d.path("createdAt").asLong();
            for (String code : classify(d)) hit(d.path("studentId").asText(), code, d.path("title").asText(), at);
            db.exec("INSERT INTO decision_sync (id, processed_at) VALUES (?,?)", id, at);
            n++;
        }
        return n;
    }

    /** 一条关键判断命中的误区编码。 */
    public static List<String> classify(JsonNode d) {
        List<String> hits = new ArrayList<>();
        String kind = d.path("kind").asText();
        JsonNode meta = d.path("meta");
        int evidence = meta.path("evidenceCount").asInt(0);
        String verdict = meta.path("verdict").asText();
        switch (kind) {
            case "hypothesis" -> {
                if (!meta.path("hasNumber").asBoolean(false)) hits.add("vague-hypothesis");
            }
            case "agent_verdict" -> {
                if (verdict.equals("adopt") && evidence == 0) hits.add("blind-adopt");
                if (verdict.equals("reject") && evidence == 0) hits.add("stubborn-reject");
                if (verdict.equals("adopt") && meta.path("agent").asText().equals("strategist")) {
                    String surge = SURGE.getOrDefault(meta.path("theme").asText(), "surge");
                    boolean checkedSurge = false;
                    for (var s : meta.path("scenariosChecked")) if (s.asText().equals(surge)) checkedSurge = true;
                    if (!checkedSurge) hits.add("surface-trust");
                }
            }
            case "plan_created" -> {
                if (meta.path("failedScenarios").isArray() && !meta.path("failedScenarios").isEmpty()
                        && meta.path("scenariosStudentRan").isArray() && meta.path("scenariosStudentRan").isEmpty()) {
                    hits.add("constraint-blind");
                }
            }
            default -> { }
        }
        return hits;
    }

    private void hit(String studentId, String code, String evidence, long at) {
        int n = db.exec("UPDATE student_misconception SET hit_count = hit_count + 1, last_seen = ?, last_evidence = ?, addressed_by = NULL, addressed_at = NULL WHERE student_id = ? AND code = ?",
                at, evidence, studentId, code);
        if (n == 0) {
            db.exec("INSERT INTO student_misconception (student_id, code, hit_count, first_seen, last_seen, last_evidence) VALUES (?,?,1,?,?,?)",
                    studentId, code, at, at, evidence);
        }
    }

    public List<Map<String, Object>> ofStudent(String studentId) {
        return db.list("SELECT * FROM student_misconception WHERE student_id = ? ORDER BY last_seen DESC", studentId).stream().map(MisconceptionService::view).toList();
    }

    /** 按误区编码汇总：仍在的（未被干预）与已消除的。 */
    public List<Map<String, Object>> summary(String className) {
        Map<String, Map<String, Object>> dir = directory.directory();
        List<Map<String, Object>> rows = db.list("SELECT * FROM student_misconception ORDER BY last_seen DESC");
        Map<String, List<Map<String, Object>>> active = new LinkedHashMap<>(), resolved = new LinkedHashMap<>();
        for (Map<String, Object> r : rows) {
            String sid = String.valueOf(r.get("student_id"));
            Map<String, Object> u = dir.get(sid);
            if (className != null && !className.isBlank() && (u == null || !className.equals(u.get("className")))) continue;
            Map<String, Object> v = view(r);
            v.put("studentName", u == null ? sid : u.get("name"));
            v.put("className", u == null ? null : u.get("className"));
            (r.get("addressed_at") == null ? active : resolved).computeIfAbsent(String.valueOf(r.get("code")), k -> new ArrayList<>()).add(v);
        }
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map.Entry<String, String> e : CODES.entrySet()) {
            List<Map<String, Object>> a = active.getOrDefault(e.getKey(), List.of()), r = resolved.getOrDefault(e.getKey(), List.of());
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("code", e.getKey());
            m.put("label", e.getValue());
            m.put("activeCount", a.size());
            m.put("resolvedCount", r.size());
            m.put("students", a);
            m.put("template", TEMPLATES.get(e.getKey()));
            out.add(m);
        }
        out.sort((x, y) -> Integer.compare((Integer) y.get("activeCount"), (Integer) x.get("activeCount")));
        return out;
    }

    public static Map<String, Object> view(Map<String, Object> r) {
        Map<String, Object> m = Rows.camel(r);
        String label = CODES.get(String.valueOf(r.get("code")));
        m.put("label", label == null ? r.get("code") : label);
        m.put("active", r.get("addressed_at") == null);
        return m;
    }

    public void resolve(String studentId, String code, String interventionId) {
        db.exec("UPDATE student_misconception SET addressed_by = ?, addressed_at = ? WHERE student_id = ? AND code = ?", interventionId, System.currentTimeMillis(), studentId, code);
    }

    /** 发起干预：记录基线，给每个目标学生生成微任务，并通过学习服务写进学生的今日任务。 */
    public Map<String, Object> createIntervention(Map<String, Object> body, Principal p) {
        String code = Support.str(body, "code", "误区");
        if (!CODES.containsKey(code)) throw ApiException.badRequest("未知的误区编码：" + code);
        String title = Support.str(body, "title", "干预标题");
        if (title.length() < 4) throw ApiException.badRequest("干预标题至少 4 个字");
        String question = Support.str(body, "question", "微任务题目");
        if (question.length() < 8) throw ApiException.badRequest("题目至少写 8 个字");
        if (!(body.get("options") instanceof List<?> opts) || opts.size() < 2) throw ApiException.badRequest("至少提供两个选项");
        List<String> options = opts.stream().map(String::valueOf).toList();
        if (options.stream().anyMatch(String::isBlank)) throw ApiException.badRequest("选项不能为空");
        int correct = Support.intOf(body, "correctIndex", -1);
        if (correct < 0 || correct >= options.size()) throw ApiException.badRequest("请标出正确选项");
        if (!(body.get("studentIds") instanceof List<?> ids) || ids.isEmpty()) throw ApiException.badRequest("请选择至少一名学生");
        List<String> studentIds = ids.stream().map(String::valueOf).distinct().toList();

        Map<String, Object> baseline = new LinkedHashMap<>();
        baseline.put("at", System.currentTimeMillis());
        Map<String, Object> byStudent = new LinkedHashMap<>();
        int activeCount = 0;
        for (String sid : studentIds) {
            Map<String, Object> m = db.one("SELECT hit_count, addressed_at FROM student_misconception WHERE student_id = ? AND code = ?", sid, code);
            boolean active = m != null && m.get("addressed_at") == null;
            if (active) activeCount++;
            byStudent.put(sid, active ? m.get("hit_count") : 0);
        }
        baseline.put("activeCount", activeCount);
        baseline.put("studentCount", studentIds.size());
        baseline.put("byStudent", byStudent);

        String id = Ids.newId("int");
        db.exec("INSERT INTO intervention (id, class_name, code, title, task_text, question, options, correct_index, baseline, student_ids, status, created_by, created_by_name, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,'open',?,?,?)",
                id, Support.opt(body, "className"), code, title, Support.opt(body, "taskText"), question, Json.str(options), correct,
                Json.str(baseline), Json.str(studentIds), p.userId(), p.name(), System.currentTimeMillis());
        for (String sid : studentIds) {
            String mid = Ids.newId("micro");
            String name = directory.name(sid);
            db.exec("INSERT INTO micro_task (id, intervention_id, student_id, student_name, status) VALUES (?,?,?,?,'todo')", mid, id, sid, name);
            Map<String, Object> t = new LinkedHashMap<>();
            String projectId = latestProjectId(sid);
            t.put("projectId", projectId);
            t.put("studentId", sid);
            t.put("kind", "micro");
            t.put("title", "教师微任务：" + title);
            t.put("detail", "针对误区「" + CODES.get(code) + "」的 1 道情境题，约 1 分钟。");
            t.put("link", Map.of("microTaskId", mid, "interventionId", id, "projectId", projectId == null ? "" : projectId));
            String learnTaskId = learn.createTask(Json.mapper().valueToTree(t)).path("id").asText(null);
            db.exec("UPDATE micro_task SET learn_task_id = ? WHERE id = ?", learnTaskId, mid);
        }
        return intervention(id);
    }

    private String latestProjectId(String studentId) {
        try {
            JsonNode projects = learn.projectsOf(studentId);
            for (var pj : projects) if (!pj.path("status").asText().equals("credentialed")) return pj.path("id").asText();
            return projects.size() > 0 ? projects.get(0).path("id").asText() : null;
        } catch (ApiException e) {
            return null;
        }
    }

    public List<Map<String, Object>> interventions() {
        return db.list("SELECT * FROM intervention ORDER BY created_at DESC").stream().map(r -> {
            Map<String, Object> m = Rows.camel(r, "options", "baseline", "student_ids");
            m.remove("baseline");
            return m;
        }).toList();
    }

    public Map<String, Object> intervention(String id) {
        Map<String, Object> r = Support.require(db.one("SELECT * FROM intervention WHERE id = ?", id), "干预");
        Map<String, Object> out = Rows.camel(r, "options", "baseline", "student_ids");
        List<Map<String, Object>> tasks = db.list("SELECT * FROM micro_task WHERE intervention_id = ? ORDER BY student_name", id).stream().map(MicroTaskController::view).toList();
        long done = tasks.stream().filter(t -> "done".equals(t.get("status"))).count();
        long retried = tasks.stream().filter(t -> t.get("attempt") != null && !"done".equals(t.get("status"))).count();
        Map<String, Object> current = new LinkedHashMap<>();
        current.put("total", tasks.size());
        current.put("done", done);
        current.put("inProgress", retried);
        current.put("notStarted", tasks.size() - done - retried);
        int stillActive = db.list("SELECT student_id FROM student_misconception WHERE code = ? AND addressed_at IS NULL", r.get("code")).stream()
                .map(x -> String.valueOf(x.get("student_id"))).distinct().toList().size();
        current.put("stillActiveInClass", stillActive);
        Map<String, Object> baseline = Json.map(Json.node(String.valueOf(r.get("baseline"))));
        out.put("baseline", baseline);
        out.put("current", current);
        out.put("change", Map.of("from", baseline.get("activeCount"), "to", (int) baseline.getOrDefault("studentCount", 0) - done));
        out.put("tasks", tasks);
        return out;
    }

    public Map<String, Object> completeMicro(String microId, Map<String, Object> body, Principal p) {
        Map<String, Object> m = Support.require(db.one("SELECT * FROM micro_task WHERE id = ?", microId), "微任务");
        if (!p.userId().equals(m.get("student_id"))) throw ApiException.forbidden("只能完成自己的微任务");
        if ("done".equals(m.get("status"))) throw ApiException.badRequest("这道微任务已经完成了");
        Map<String, Object> inv = Support.require(db.one("SELECT * FROM intervention WHERE id = ?", m.get("intervention_id")), "干预");
        int picked = Support.intOf(body, "optionIndex", -1);
        if (picked < 0) throw ApiException.badRequest("请选择一个答案");
        boolean correct = picked == ((Number) inv.get("correct_index")).intValue();
        Map<String, Object> attempt = new LinkedHashMap<>();
        attempt.put("optionIndex", picked);
        attempt.put("correct", correct);
        attempt.put("note", Support.opt(body, "note"));
        attempt.put("at", System.currentTimeMillis());
        if (correct) {
            db.exec("UPDATE micro_task SET status = 'done', attempt = ?, completed_at = ? WHERE id = ?", Json.str(attempt), System.currentTimeMillis(), microId);
            resolve(String.valueOf(m.get("student_id")), String.valueOf(inv.get("code")), String.valueOf(inv.get("id")));
            learn.doneTask(m.get("learn_task_id") == null ? null : String.valueOf(m.get("learn_task_id")));
        } else {
            List<?> prev = m.get("attempt") == null ? List.of() : Json.listOfMap(Json.node(String.valueOf(m.get("attempt"))));
            List<Object> history = new ArrayList<>(prev);
            history.add(attempt);
            db.exec("UPDATE micro_task SET attempt = ? WHERE id = ?", Json.str(history), microId);
        }
        Map<String, Object> out = MicroTaskController.view(db.one("SELECT * FROM micro_task WHERE id = ?", microId));
        out.put("correct", correct);
        Map<String, Object> tpl = TEMPLATES.get(String.valueOf(inv.get("code")));
        out.put("explain", tpl == null ? "" : tpl.get("explain"));
        out.put("correctIndex", correct ? ((Number) inv.get("correct_index")).intValue() : null);
        return out;
    }
}
