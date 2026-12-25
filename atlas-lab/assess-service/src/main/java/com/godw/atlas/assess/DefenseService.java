package com.godw.atlas.assess;

import com.fasterxml.jackson.databind.JsonNode;
import com.godw.atlas.core.ApiException;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Ids;
import com.godw.atlas.core.Json;
import com.godw.atlas.core.Principal;
import com.godw.atlas.core.Roles;
import com.godw.atlas.core.Rows;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 新情境答辩：AI 辅助关闭，学生在没见过的情境下独立作答；
 * 本地评分器按量规逐维打分并给出可追溯的要点命中情况，教师复核后签发能力凭证。
 */
@Service
public class DefenseService {
    private final Db db;
    private final LearnClient learn;
    private final DiagnosticService snapshots;

    public DefenseService(Db db, LearnClient learn, DiagnosticService snapshots) {
        this.db = db;
        this.learn = learn;
        this.snapshots = snapshots;
    }

    public Map<String, Object> start(String projectId, Map<String, Object> body, Principal p) {
        JsonNode project = learn.project(projectId);
        if (!p.userId().equals(project.path("studentId").asText())) throw ApiException.forbidden("只能参加自己项目的答辩");
        String status = project.path("status").asText();
        Map<String, Object> open = db.one("SELECT * FROM defense WHERE project_id = ? AND status = 'in_progress' ORDER BY started_at DESC LIMIT 1", projectId);
        if (open != null) return view(open, p);
        if (!status.equals("reviewed")) {
            throw ApiException.badRequest(switch (status) {
                case "submitted", "returned" -> "作品还没有通过评审，通过后才能参加答辩";
                case "defending", "evaluated" -> "答辩已经在进行或等待教师签发";
                case "credentialed" -> "这个挑战已经完成";
                default -> "请先提交作品并通过评审";
            });
        }
        JsonNode meta = project.path("challenge").path("themeMeta");
        int idx = 1;
        String wanted = Support.opt(body, "scenario");
        if ("supply".equals(wanted)) idx = 2;
        if ("surge".equals(wanted)) idx = 1;
        String rubricId = project.path("challenge").path("rubricId").asText("rub_practice");
        JsonNode dims = rubricDims(rubricId);
        String id = Ids.newId("def");
        JsonNode scenarios = Json.mapper().valueToTree(meta.path("scenarios"));
        JsonNode sc = scenarios.size() > idx ? scenarios.get(idx) : scenarios.get(0);
        db.exec("INSERT INTO defense (id, project_id, student_id, student_name, challenge_id, challenge_title, theme, rubric_id, scenario, scenario_title, brief, questions, status, ai_off, started_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'in_progress',TRUE,?)",
                id, projectId, p.userId(), p.name(), project.path("challengeId").asText(), project.path("challenge").path("title").asText(),
                project.path("challenge").path("theme").asText(), rubricId, sc.path("code").asText(), sc.path("name").asText(), sc.path("description").asText(),
                Json.str(DefenseBank.build(Json.map(meta), idx)), System.currentTimeMillis());
        learn.setProjectStatus(projectId, "defending", null);
        return view(db.one("SELECT * FROM defense WHERE id = ?", id), p);
    }

    private JsonNode rubricDims(String rubricId) {
        Map<String, Object> rub = db.one("SELECT dimensions FROM rubric WHERE id = ?", rubricId);
        if (rub != null) return Json.node(String.valueOf(rub.get("dimensions")));
        Map<String, Object> def = db.one("SELECT dimensions FROM rubric WHERE id = 'rub_practice'");
        return def == null ? Json.node(Seeder.DEFAULT_DIMENSIONS) : Json.node(String.valueOf(def.get("dimensions")));
    }

    public Map<String, Object> submit(String id, Map<String, Object> body, Principal p) {
        Map<String, Object> row = Support.require(db.one("SELECT * FROM defense WHERE id = ?", id), "答辩");
        Support.requireOwner(p, row);
        if (!"in_progress".equals(row.get("status"))) throw ApiException.badRequest("这场答辩已经提交或尚未开始");
        JsonNode questions = Json.node(String.valueOf(row.get("questions")));
        Map<String, Object> answers = new LinkedHashMap<>();
        if (body.get("answers") instanceof Map<?, ?> m) m.forEach((k, v) -> { if (v != null && !String.valueOf(v).isBlank()) answers.put(String.valueOf(k), String.valueOf(v).trim()); });
        int missing = 0;
        for (var q : questions) if (!answers.containsKey(q.path("id").asText())) missing++;
        if (missing > 0) throw ApiException.badRequest("还有 " + missing + " 题没答，答完再提交");
        Map<String, Object> rub = db.one("SELECT dimensions FROM rubric WHERE id = ?", row.get("rubric_id"));
        JsonNode dims = rub == null ? Json.node(Seeder.DEFAULT_DIMENSIONS) : Json.node(String.valueOf(rub.get("dimensions")));
        Map<String, Object> evaluation = Grader.grade(questions, Json.mapper().valueToTree(answers), dims);
        db.exec("UPDATE defense SET answers = ?, evaluation = ?, status = 'evaluated', submitted_at = ?, evaluated_at = ? WHERE id = ?",
                Json.str(answers), Json.str(evaluation), System.currentTimeMillis(), System.currentTimeMillis(), id);
        Map<String, Object> scores = new LinkedHashMap<>();
        for (Map<String, Object> d : Json.listOfMap(Json.mapper().valueToTree(evaluation.get("dimensions")))) scores.put(String.valueOf(d.get("code")), d.get("score"));
        snapshots.snapshot(String.valueOf(row.get("student_id")), "defense", scores);
        return view(db.one("SELECT * FROM defense WHERE id = ?", id), p);
    }

    public Map<String, Object> sign(String id, Map<String, Object> body, Principal p) {
        Map<String, Object> row = Support.require(db.one("SELECT * FROM defense WHERE id = ?", id), "答辩");
        if (!"evaluated".equals(row.get("status"))) throw ApiException.badRequest("学生还没有提交答辩，或凭证已经签发");
        Map<String, Object> evaluation = Json.map(Json.node(String.valueOf(row.get("evaluation"))));
        List<Map<String, Object>> dims = Json.listOfMap(Json.mapper().valueToTree(evaluation.get("dimensions")));
        if (body.get("scores") instanceof Map<?, ?> adj) {
            for (Map<String, Object> d : dims) {
                Object v = adj.get(String.valueOf(d.get("code")));
                if (v == null) continue;
                int lv = Support.intOf(Map.of("v", v), "v", 0);
                if (lv < 1 || lv > 4) throw ApiException.badRequest("维度「" + d.get("name") + "」的水平只能是 1–4 级");
                d.put("level", lv);
                d.put("adjusted", true);
                Map<String, Object> rub = db.one("SELECT dimensions FROM rubric WHERE id = ?", row.get("rubric_id"));
                if (rub != null) {
                    for (var rd : Json.node(String.valueOf(rub.get("dimensions")))) {
                        if (rd.path("code").asText().equals(d.get("code")) && rd.path("levels").size() >= lv) {
                            d.put("levelLabel", rd.path("levels").get(lv - 1).path("label").asText());
                            d.put("descriptor", rd.path("levels").get(lv - 1).path("desc").asText());
                        }
                    }
                }
            }
            double weighted = 0, ws = 0;
            for (Map<String, Object> d : dims) {
                weighted += ((Number) d.get("level")).doubleValue() * ((Number) d.get("weight")).doubleValue();
                ws += ((Number) d.get("weight")).doubleValue();
            }
            double overall = ws > 0 ? weighted / ws : 0;
            evaluation.put("overall", Math.round(overall * 100) / 100.0);
            evaluation.put("levelLabel", overall >= 3.5 ? "迁移自如" : overall >= 2.75 ? "熟练运用" : overall >= 2 ? "有意识但不稳" : "需要支持");
            evaluation.put("adjustedBy", p.name());
            db.exec("UPDATE defense SET evaluation = ? WHERE id = ?", Json.str(evaluation), id);
        }
        String levelLabel = String.valueOf(evaluation.get("levelLabel"));
        String code = "FL-" + LocalDate.now().getYear() + "-" + String.format("%04d", db.count("SELECT COUNT(*) FROM credential") + 1) + "-"
                + Ids.newId("x").substring(2, 5).toUpperCase();
        String cid = Ids.newId("cred");
        Map<String, Object> rub = db.one("SELECT name FROM rubric WHERE id = ?", row.get("rubric_id"));
        db.exec("INSERT INTO credential (id, code, student_id, student_name, project_id, defense_id, challenge_title, theme, rubric_id, rubric_name, scores, level, issued_by, issued_by_name, note, issued_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                cid, code, row.get("student_id"), row.get("student_name"), row.get("project_id"), id, row.get("challenge_title"), row.get("theme"),
                row.get("rubric_id"), rub == null ? "实践问题解决量规" : rub.get("name"), Json.str(evaluation.get("dimensions")), levelLabel,
                p.userId(), p.name(), Support.opt(body, "note"), System.currentTimeMillis());
        db.exec("UPDATE defense SET status = 'issued' WHERE id = ?", id);
        Map<String, Object> scores = new LinkedHashMap<>();
        for (Map<String, Object> d : dims) scores.put(String.valueOf(d.get("code")), ((Number) d.get("score")).doubleValue());
        snapshots.snapshot(String.valueOf(row.get("student_id")), "credential", scores);
        learn.setProjectStatus(String.valueOf(row.get("project_id")), "credentialed", null);
        Map<String, Object> out = view(db.one("SELECT * FROM defense WHERE id = ?", id), p);
        out.put("credential", CredentialController.view(db.one("SELECT * FROM credential WHERE id = ?", cid)));
        return out;
    }

    /** 进行中的答辩对学生隐藏答案要点；提交后展示评分细节。 */
    public Map<String, Object> view(Map<String, Object> row, Principal viewer) {
        Map<String, Object> out = Rows.camel(row, "questions", "answers", "evaluation");
        boolean student = viewer != null && viewer.role().equals(Roles.STUDENT);
        boolean inProgress = "in_progress".equals(row.get("status"));
        if (inProgress) {
            out.put("answers", null);
            out.put("evaluation", null);
            List<Map<String, Object>> qs = new ArrayList<>();
            for (Map<String, Object> q : Json.listOfMap(Json.node(String.valueOf(row.get("questions"))))) {
                Map<String, Object> c = new LinkedHashMap<>(q);
                c.remove("keyPoints");
                c.remove("correct");
                c.remove("expected");
                qs.add(c);
            }
            out.put("questions", qs);
        } else if (student) {
            List<Map<String, Object>> qs = new ArrayList<>();
            for (Map<String, Object> q : Json.listOfMap(Json.node(String.valueOf(row.get("questions"))))) {
                Map<String, Object> c = new LinkedHashMap<>(q);
                c.remove("keyPoints");
                qs.add(c);
            }
            out.put("questions", qs);
        }
        // 已签发的答辩带上凭证，教师刷新详情后仍能看到签发结果
        if ("issued".equals(row.get("status"))) {
            Map<String, Object> c = db.one("SELECT * FROM credential WHERE defense_id = ?", row.get("id"));
            if (c != null) out.put("credential", CredentialController.view(c));
        }
        return out;
    }

    public static Map<String, Object> brief(Map<String, Object> r) {
        Map<String, Object> m = Rows.camel(r);
        Map<String, Object> ev = r.get("evaluation") == null ? null : Json.map(Json.node(String.valueOf(r.get("evaluation"))));
        if (ev != null) {
            m.put("overall", ev.get("overall"));
            m.put("levelLabel", ev.get("levelLabel"));
        }
        m.remove("evaluation");
        m.remove("questions");
        m.remove("answers");
        m.remove("brief");
        m.put("brief", r.get("brief"));
        return m;
    }
}
