package com.godw.atlas.assess;

import com.fasterxml.jackson.databind.JsonNode;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Json;
import com.godw.atlas.core.Rows;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 个人能力档案：起点诊断（前测）→ 过程中的关键判断质量 → 答辩评分（后测），
 * 每个维度都能追溯到具体的判断、运行和答辩记录。
 */
@Service
public class ProfileService {
    private final Db db;
    private final LearnClient learn;
    private final MisconceptionService misconceptions;

    public ProfileService(Db db, LearnClient learn, MisconceptionService misconceptions) {
        this.db = db;
        this.learn = learn;
        this.misconceptions = misconceptions;
    }

    public Map<String, Object> profile(String studentId) {
        misconceptions.sync();
        JsonNode projects = learn.projectsOf(studentId);
        String rubricId = "rub_practice";
        for (var p : projects) {
            if (!p.path("rubricId").isMissingNode()) rubricId = p.path("rubricId").asText(rubricId);
        }
        Map<String, Object> rub = db.one("SELECT * FROM rubric WHERE id = ?", rubricId);
        JsonNode dims = rub == null ? Json.node(Seeder.DEFAULT_DIMENSIONS) : Json.node(String.valueOf(rub.get("dimensions")));
        String rubricName = rub == null ? "实践问题解决量规" : String.valueOf(rub.get("name"));

        // 前测：最近一次完成的诊断
        Map<String, Object> diag = db.one("SELECT * FROM diagnostic WHERE student_id = ? AND status = 'completed' ORDER BY completed_at DESC LIMIT 1", studentId);
        Map<String, Object> pre = diag == null ? Map.of() : Json.map(Json.node(String.valueOf(diag.get("scores"))));

        // 过程：关键判断的质量
        Map<String, Object> quality = decisionQuality(studentId);

        // 后测：最近一场已评分的答辩
        Map<String, Object> defense = db.one("SELECT * FROM defense WHERE student_id = ? AND status IN ('evaluated','issued') ORDER BY evaluated_at DESC LIMIT 1", studentId);
        Map<String, Double> defenseScores = new LinkedHashMap<>();
        if (defense != null) {
            for (Map<String, Object> d : Json.listOfMap(Json.node(String.valueOf(defense.get("evaluation"))).path("dimensions"))) {
                defenseScores.put(String.valueOf(d.get("code")), ((Number) d.get("score")).doubleValue());
            }
        }

        List<Map<String, Object>> dimensions = new ArrayList<>();
        for (var d : dims) {
            String code = d.path("code").asText();
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("code", code);
            m.put("name", d.path("name").asText());
            m.put("weight", d.path("weight").asDouble());
            Double preV = pre.get(code) == null ? null : ((Number) pre.get(code)).doubleValue() * 100;
            Double q = (Double) quality.get(code);
            Double defV = defenseScores.get(code);
            Double post = defV == null ? null : 0.6 * defV * 100 + 0.25 * (q == null ? 0 : q) * 100 + 0.15 * (preV == null ? 50 : preV);
            m.put("pre", preV == null ? null : Math.round(preV));
            m.put("process", q == null ? null : Math.round(q * 100));
            m.put("defense", defV == null ? null : Math.round(defV * 100));
            m.put("post", post == null ? null : Math.round(post));
            m.put("growth", post == null || preV == null ? null : Math.round(post - preV));
            dimensions.add(m);
        }
        if (defense != null) {
            for (Map<String, Object> d : Json.listOfMap(Json.node(String.valueOf(defense.get("evaluation"))).path("dimensions"))) {
                for (Map<String, Object> m : dimensions) {
                    if (String.valueOf(d.get("code")).equals(m.get("code"))) {
                        m.put("levelLabel", d.get("levelLabel"));
                        m.put("level", d.get("level"));
                        m.put("descriptor", d.get("descriptor"));
                    }
                }
            }
        }

        // 趋势快照
        List<Map<String, Object>> trend = new ArrayList<>();
        for (Map<String, Object> s : db.list("SELECT * FROM profile_snapshot WHERE student_id = ? ORDER BY created_at", studentId)) {
            Map<String, Object> t = new LinkedHashMap<>();
            t.put("source", s.get("source"));
            t.put("at", s.get("created_at"));
            t.put("scores", Json.node(String.valueOf(s.get("scores"))));
            trend.add(t);
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("studentId", studentId);
        out.put("rubricId", rubricId);
        out.put("rubricName", rubricName);
        out.put("dimensions", dimensions);
        out.put("overall", defense == null ? null : Json.map(Json.node(String.valueOf(defense.get("evaluation")))).get("overall"));
        out.put("levelLabel", defense == null ? null : Json.map(Json.node(String.valueOf(defense.get("evaluation")))).get("levelLabel"));
        out.put("trend", trend);
        out.put("credentials", credentialsOf(studentId));
        out.put("misconceptions", misconceptions.ofStudent(studentId));
        out.put("decisionStats", quality.get("_stats"));
        out.put("diagnostic", diag == null ? null : Rows.camel(diag, "scores", "plan_items"));
        if (diag != null) ((Map<String, Object>) out.get("diagnostic")).remove("questions");
        out.put("defense", defense == null ? null : DefenseService.brief(defense));
        out.put("projects", Json.listOfMap(projects));
        out.put("recommendations", recommend(studentId, projects, dimensions));
        return out;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> decisionQuality(String studentId) {
        JsonNode all = learn.allDecisions(null);
        int hyp = 0, hypWithNumber = 0, verdicts = 0, withEvidence = 0, plans = 0, plansRobust = 0, aiInvolved = 0, total = 0;
        java.util.Set<String> scenarios = new java.util.HashSet<>();
        for (var d : all) {
            if (!d.path("studentId").asText().equals(studentId)) continue;
            total++;
            if (d.path("aiInvolved").asBoolean()) aiInvolved++;
            JsonNode meta = d.path("meta");
            switch (d.path("kind").asText()) {
                case "hypothesis" -> {
                    hyp++;
                    if (meta.path("hasNumber").asBoolean()) hypWithNumber++;
                }
                case "agent_verdict" -> {
                    verdicts++;
                    if (meta.path("evidenceCount").asInt() > 0) withEvidence++;
                    meta.path("scenariosChecked").forEach(s -> scenarios.add(s.asText()));
                }
                case "plan_created" -> {
                    plans++;
                    if (meta.path("failedScenarios").isEmpty()) plansRobust++;
                    meta.path("scenariosStudentRan").forEach(s -> scenarios.add(s.asText()));
                }
                default -> { }
            }
        }
        Map<String, Object> q = new LinkedHashMap<>();
        q.put("framing", hyp == 0 ? null : (double) hypWithNumber / hyp);
        q.put("evidence", verdicts == 0 ? null : (double) withEvidence / verdicts);
        q.put("tradeoff", plans == 0 ? null : (double) plansRobust / plans);
        q.put("transfer", scenarios.isEmpty() ? null : Math.min(1.0, scenarios.size() / 3.0));
        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("total", total);
        stats.put("aiInvolved", aiInvolved);
        stats.put("hypotheses", hyp);
        stats.put("hypothesesWithNumber", hypWithNumber);
        stats.put("verdicts", verdicts);
        stats.put("verdictsWithEvidence", withEvidence);
        stats.put("plans", plans);
        stats.put("plansRobust", plansRobust);
        stats.put("scenariosCovered", new ArrayList<>(scenarios));
        q.put("_stats", stats);
        return q;
    }

    private List<Map<String, Object>> credentialsOf(String studentId) {
        return db.list("SELECT * FROM credential WHERE student_id = ? ORDER BY issued_at DESC", studentId).stream().map(CredentialController::view).toList();
    }

    /** 推荐下一个挑战：跳过已完成的主题，按最弱的两个维度排序。 */
    private List<Map<String, Object>> recommend(String studentId, JsonNode projects, List<Map<String, Object>> dims) {
        Map<String, String> prefer = Map.of("framing", "canteen", "evidence", "hotwater", "tradeoff", "library", "transfer", "hotwater");
        List<Map<String, Object>> weak = dims.stream().filter(d -> d.get("post") != null)
                .sorted((a, b) -> Integer.compare(((Number) a.get("post")).intValue(), ((Number) b.get("post")).intValue())).toList();
        java.util.Set<String> done = new java.util.HashSet<>();
        for (var p : projects) if (p.path("status").asText().equals("credentialed")) done.add(p.path("theme").asText());
        java.util.Set<String> active = new java.util.HashSet<>();
        for (var p : projects) if (!p.path("status").asText().equals("credentialed")) active.add(p.path("challengeId").asText());
        List<Map<String, Object>> out = new ArrayList<>();
        for (var c : learn.challenges()) {
            String cid = c.path("id").asText(), theme = c.path("theme").asText();
            Map<String, Object> m = Json.map(c);
            m.remove("themeMeta");
            m.put("state", done.contains(theme) ? "done" : active.contains(cid) ? "active" : "available");
            StringBuilder why = new StringBuilder();
            for (Map<String, Object> d : weak) {
                if (prefer.get(String.valueOf(d.get("code"))).equals(theme)) why.append("针对你较弱的「").append(d.get("name")).append("」");
            }
            m.put("reason", why.isEmpty() ? "换一个主题继续练习" : why.toString());
            out.add(m);
        }
        out.sort((a, b) -> {
            int sa = "available".equals(a.get("state")) ? 0 : "active".equals(a.get("state")) ? 1 : 2;
            int sb = "available".equals(b.get("state")) ? 0 : "active".equals(b.get("state")) ? 1 : 2;
            if (sa != sb) return sa - sb;
            return Boolean.compare(String.valueOf(b.get("reason")).startsWith("针对"), String.valueOf(a.get("reason")).startsWith("针对"));
        });
        return out;
    }

    public List<Map<String, Object>> students() {
        return db.list("SELECT student_id, student_name FROM diagnostic GROUP BY student_id, student_name").stream()
                .map(r -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("studentId", r.get("student_id"));
                    m.put("studentName", r.get("student_name"));
                    return m;
                }).toList();
    }
}
