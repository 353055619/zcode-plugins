package com.godw.atlas.learn.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.godw.atlas.core.ApiException;
import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Ids;
import com.godw.atlas.core.Json;
import com.godw.atlas.core.Principal;
import com.godw.atlas.core.RequestIds;
import com.godw.atlas.core.Rows;
import com.godw.atlas.learn.sim.Params;
import com.godw.atlas.learn.sim.Simulator;
import com.godw.atlas.learn.theme.Theme;
import com.godw.atlas.learn.theme.Themes;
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

/** 方案版本：学生把调好的参数和依据固定下来，才能提交评审；修订会产生新版本并要求写原因。 */
@RestController
public class PlanController {
    private final Db db;
    private final DecisionLog decisions;
    private final TaskService tasks;

    public PlanController(Db db, DecisionLog decisions, TaskService tasks) {
        this.db = db;
        this.decisions = decisions;
        this.tasks = tasks;
    }

    @GetMapping("/projects/{id}/plans")
    public ApiResult<List<Map<String, Object>>> list(@PathVariable String id, Principal p, HttpServletRequest req) {
        Support.requireReader(p, Support.project(db, id));
        return ApiResult.ok(db.list("SELECT * FROM plan WHERE project_id = ? ORDER BY version_no", id).stream().map(PlanController::view).toList(), RequestIds.existing(req));
    }

    @PostMapping("/projects/{id}/plans")
    public ApiResult<Map<String, Object>> create(@PathVariable String id, @RequestBody Map<String, Object> body, Principal p, HttpServletRequest req) {
        Map<String, Object> prj = Support.project(db, id);
        Support.requireOwner(p, prj);
        Map<String, Object> ch = Support.require(db.one("SELECT * FROM challenge WHERE id = ?", prj.get("challenge_id")), "挑战");
        Theme th = Themes.get(String.valueOf(ch.get("theme")));
        String title = Support.str(body, "title", "方案名称");
        if (title.length() < 2 || title.length() > 40) throw ApiException.badRequest("方案名称需为 2–40 个字");
        String summary = Support.str(body, "summary", "方案说明");
        if (summary.length() < 15) throw ApiException.badRequest("方案说明至少写 15 个字：你调了哪些参数、为什么这样调");
        Params params = Params.fromMap(Json.map(body.get("params")));
        int version = (int) db.count("SELECT COUNT(*) FROM plan WHERE project_id = ?", id) + 1;
        String revisionReason = Support.opt(body, "revisionReason");
        if (version > 1 && (revisionReason == null || revisionReason.length() < 8)) {
            throw ApiException.badRequest("修订方案必须写原因（至少 8 个字）：上一版哪里不行、你改了什么");
        }
        List<String> hypIds = strings(body.get("hypothesisIds"));
        for (String h : hypIds) {
            if (db.one("SELECT id FROM hypothesis WHERE id = ? AND project_id = ?", h, id) == null) throw ApiException.badRequest("假设 " + h + " 不属于本项目");
        }
        String planId = Ids.newId("plan");
        long now = System.currentTimeMillis();
        db.exec("UPDATE plan SET status = 'superseded' WHERE project_id = ? AND status = 'current'", id);
        db.exec("INSERT INTO plan (id, project_id, version_no, title, summary, params, hypothesis_ids, basis, status, created_at) VALUES (?,?,?,?,?,?,?,?,'current',?)",
                planId, id, version, title, summary, Json.str(params.toMap()), Json.str(hypIds), Support.opt(body, "basis"), now);
        db.exec("UPDATE project SET current_plan_id = ?, updated_at = ? WHERE id = ?", planId, now, id);

        // 服务端对三个情境各算一遍，提醒学生哪些情境自己还没跑过
        List<Map<String, Object>> sim = new ArrayList<>();
        List<String> warnings = new ArrayList<>();
        java.util.Set<String> ran = new java.util.HashSet<>();
        db.list("SELECT DISTINCT scenario FROM sandbox_run WHERE project_id = ?", id).forEach(r -> ran.add(String.valueOf(r.get("scenario"))));
        for (var sc : th.scenarios) {
            Map<String, Object> r = Simulator.run(th, params, sc.code());
            Map<String, Object> m = Json.map(Json.mapper().valueToTree(r.get("metrics")));
            m.put("scenario", sc.code());
            m.put("scenarioName", sc.name());
            m.put("passed", r.get("passed"));
            m.put("failed", ((List<?>) r.get("constraints")).stream().filter(c -> !Boolean.TRUE.equals(((Map<?, ?>) c).get("passed"))).map(c -> ((Map<?, ?>) c).get("label")).toList());
            sim.add(m);
            if (!Boolean.TRUE.equals(r.get("passed")) && !ran.contains(sc.code())) {
                warnings.add("方案在「" + sc.name() + "」下不满足 " + m.get("failed") + "，但你还没有在沙盘里跑过这个情境");
            }
        }
        List<String> passedScenarios = sim.stream().filter(m -> Boolean.TRUE.equals(m.get("passed"))).map(m -> String.valueOf(m.get("scenario"))).toList();
        List<String> failedScenarios = sim.stream().filter(m -> !Boolean.TRUE.equals(m.get("passed"))).map(m -> String.valueOf(m.get("scenario"))).toList();
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("planId", planId);
        meta.put("versionNo", version);
        meta.put("passedScenarios", passedScenarios);
        meta.put("failedScenarios", failedScenarios);
        meta.put("scenariosStudentRan", new ArrayList<>(ran));
        meta.put("params", params.toMap());
        decisions.record(id, p.userId(), "plan_created", version == 1 ? "制定方案 v1：" + title : "修订方案 v" + version + "：" + title,
                summary, version == 1 ? Support.opt(body, "basis") : revisionReason, sim, meta, false);
        tasks.completeKind(id, "plan");
        Map<String, Object> out = view(db.one("SELECT * FROM plan WHERE id = ?", planId));
        out.put("sim", sim);
        out.put("warnings", warnings);
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    @GetMapping("/projects/{id}/plans/compare")
    public ApiResult<Map<String, Object>> compare(@PathVariable String id, @RequestParam(required = false) String planA, @RequestParam(required = false) String planB,
                                                  Principal p, HttpServletRequest req) {
        Support.requireReader(p, Support.project(db, id));
        Map<String, Object> ch = Support.require(db.one("SELECT c.* FROM challenge c JOIN project p ON p.challenge_id = c.id WHERE p.id = ?", id), "挑战");
        Theme th = Themes.get(String.valueOf(ch.get("theme")));
        List<Map<String, Object>> versions = db.list("SELECT * FROM plan WHERE project_id = ? ORDER BY version_no DESC", id);
        if (versions.size() < 2) throw ApiException.badRequest("至少需要两个方案版本才能对比，先修订出第二版吧");
        Map<String, Object> a = pick(versions, planA, 1), b = pick(versions, planB, 0);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("planA", withScenarios(a, th));
        out.put("planB", withScenarios(b, th));
        out.put("labels", Map.of("waste", th.wasteLabel, "wait", th.waitLabel, "unserved", th.unservedLabel, "unit", th.unit));
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    private static Map<String, Object> pick(List<Map<String, Object>> versions, String planId, int fallbackIdx) {
        if (planId != null && !planId.isBlank()) {
            for (Map<String, Object> v : versions) if (planId.equals(v.get("id"))) return v;
            throw ApiException.badRequest("方案版本 " + planId + " 不存在");
        }
        return versions.get(Math.min(fallbackIdx, versions.size() - 1));
    }

    /** 优先用学生真实跑过的结果；没跑过的情境由服务端按参数计算并标明来源。 */
    private Map<String, Object> withScenarios(Map<String, Object> plan, Theme th) {
        Map<String, Object> out = view(plan);
        Params params = Params.fromMap(Json.map(out.get("params")));
        List<Map<String, Object>> scenarios = new ArrayList<>();
        for (var sc : th.scenarios) {
            Map<String, Object> run = db.one("SELECT * FROM sandbox_run WHERE plan_id = ? AND scenario = ? ORDER BY created_at DESC LIMIT 1", plan.get("id"), sc.code());
            Map<String, Object> result = run != null
                    ? Json.map(Json.node(String.valueOf(run.get("result"))))
                    : Simulator.run(th, params, sc.code());
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("scenario", sc.code());
            m.put("scenarioName", sc.name());
            m.put("source", run != null ? "run" : "computed");
            m.put("runId", run == null ? null : run.get("id"));
            m.put("metrics", result.get("metrics"));
            m.put("passed", result.get("passed"));
            m.put("failed", ((List<?>) result.get("constraints")).stream().filter(c -> !Boolean.TRUE.equals(((Map<?, ?>) c).get("passed"))).map(c -> ((Map<?, ?>) c).get("label")).toList());
            scenarios.add(m);
        }
        out.put("scenarios", scenarios);
        return out;
    }

    public static Map<String, Object> view(Map<String, Object> r) {
        Map<String, Object> m = Rows.camel(r, "params", "hypothesis_ids");
        Object ids = m.get("hypothesisIds");
        if (ids instanceof JsonNode n) {
            List<String> l = new ArrayList<>();
            n.forEach(x -> l.add(x.asText()));
            m.put("hypothesisIds", l);
        }
        return m;
    }

    private static List<String> strings(Object o) {
        List<String> out = new ArrayList<>();
        if (o instanceof Iterable<?> it) for (Object x : it) if (x != null) out.add(String.valueOf(x));
        if (o instanceof JsonNode n) n.forEach(x -> out.add(x.asText()));
        return out;
    }
}
