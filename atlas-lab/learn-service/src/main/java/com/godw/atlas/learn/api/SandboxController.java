package com.godw.atlas.learn.api;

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
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 可交互沙盘：学生调参数、换情境、看浪费/排队/成本变化。 */
@RestController
public class SandboxController {
    private final Db db;
    private final TaskService tasks;

    public SandboxController(Db db, TaskService tasks) {
        this.db = db;
        this.tasks = tasks;
    }

    @GetMapping("/sandbox/themes")
    public ApiResult<List<Map<String, Object>>> themes(HttpServletRequest req) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Theme th : Themes.all()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("code", th.code);
            m.put("name", th.name);
            m.put("tagline", th.tagline);
            m.put("unit", th.unit);
            m.put("wasteLabel", th.wasteLabel);
            m.put("waitLabel", th.waitLabel);
            m.put("unservedLabel", th.unservedLabel);
            m.put("scenarios", th.scenarios.stream().map(s -> Map.of("code", s.code(), "name", s.name())).toList());
            out.add(m);
        }
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    @GetMapping("/sandbox/themes/{code}")
    public ApiResult<Map<String, Object>> theme(@PathVariable String code, HttpServletRequest req) {
        Theme th = Themes.get(code);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("code", th.code);
        out.put("name", th.name);
        out.put("tagline", th.tagline);
        out.put("unit", th.unit);
        out.put("wasteLabel", th.wasteLabel);
        out.put("waitLabel", th.waitLabel);
        out.put("unservedLabel", th.unservedLabel);
        out.put("costLabel", th.costLabel);
        out.put("reserveReason", th.reserveReason);
        out.put("wasteTargetPct", th.wasteTargetPct);
        out.put("maxUnservedPct", th.maxUnservedPct);
        out.put("dataNote", "客流、备餐与成本均为平台内置的合成数据，仅用于练习");
        List<Map<String, Object>> params = new ArrayList<>();
        Map<String, Object> base = th.baselineParams.toMap();
        params.add(spec("forecast", th, "select", null, null, null, base.get("forecast")));
        params.add(spec("ratio", th, "range", 0.70, 1.25, 0.01, base.get("ratio")));
        params.add(spec("buffer", th, "range", 0.0, 0.30, 0.01, base.get("buffer")));
        params.add(spec("batches", th, "range", 1.0, 6.0, 1.0, base.get("batches")));
        params.add(spec("surgeReserve", th, "range", 0.0, 0.30, 0.01, base.get("surgeReserve")));
        params.add(spec("serviceInvest", th, "range", 0.0, 0.40, 0.01, base.get("serviceInvest")));
        params.add(spec("simplify", th, "range", 0.0, 0.40, 0.01, base.get("simplify")));
        out.put("params", params);
        out.put("scenarios", th.scenarios.stream().map(s -> Map.of("code", s.code(), "name", s.name(), "description", s.description())).toList());
        Map<String, Object> ds = th.datasetSummary();
        ds.put("facts", th.facts);
        out.put("dataset", ds);
        out.put("baseline", Simulator.run(th, th.baselineParams, "normal"));
        out.put("constraints", ChallengeController.constraintLabels(th));
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    private static Map<String, Object> spec(String key, Theme th, String type, Double min, Double max, Double step, Object def) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("key", key);
        m.put("label", th.labels.get(key).label());
        m.put("hint", th.labels.get(key).hint());
        m.put("type", type);
        if (min != null) {
            m.put("min", min);
            m.put("max", max);
            m.put("step", step);
        }
        m.put("default", def);
        if (th.labels.get(key).options() != null) m.put("options", th.labels.get(key).options());
        return m;
    }

    @PostMapping("/sandbox/run")
    public ApiResult<Map<String, Object>> run(@RequestBody Map<String, Object> body, Principal p, HttpServletRequest req) {
        String projectId = Support.opt(body, "projectId");
        Map<String, Object> prj = null;
        Theme th;
        if (projectId == null) {
            // 不带项目时允许教师试跑某个主题
            if (p.role().equals(com.godw.atlas.core.Roles.STUDENT)) throw ApiException.badRequest("请选择项目后再运行沙盘");
            th = Themes.get(Support.str(body, "theme", "主题"));
        } else {
            prj = Support.project(db, projectId);
            Support.requireOwner(p, prj);
            Map<String, Object> ch = Support.require(db.one("SELECT * FROM challenge WHERE id = ?", prj.get("challenge_id")), "挑战");
            th = Themes.get(String.valueOf(ch.get("theme")));
        }
        Params params = Params.fromMap(Json.map(body.get("params")));
        String scenario = Support.opt(body, "scenario");
        if (scenario == null) scenario = "normal";
        Map<String, Object> result = Simulator.run(th, params, scenario);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("result", result);
        boolean save = !Boolean.FALSE.equals(body.get("save"));
        if (save && prj != null) {
            String id = Ids.newId("run");
            String agentTaskId = Support.opt(body, "agentTaskId");
            if (agentTaskId != null && db.one("SELECT id FROM agent_task WHERE id = ? AND project_id = ?", agentTaskId, projectId) == null) {
                throw ApiException.badRequest("Agent 委托不属于本项目");
            }
            // 只有参数与方案一致的运行才归到该方案名下：方案对比与提交证据都以"某个方案的运行"为准，
            // 学生调了滑块再保存属于探索性运行，不算这版方案的结果
            String planId = Support.opt(body, "planId");
            if (planId != null) {
                Map<String, Object> plan = db.one("SELECT params FROM plan WHERE id = ? AND project_id = ?", planId, projectId);
                Params planParams = plan == null ? null : Params.fromMap(Json.map(Json.node(String.valueOf(plan.get("params")))));
                if (!params.equals(planParams)) planId = null;
            }
            db.exec("INSERT INTO sandbox_run (id, project_id, plan_id, scenario, params, result, label, agent_task_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
                    id, projectId, planId, scenario, Json.str(params.toMap()), Json.str(result), Support.opt(body, "label"), agentTaskId, System.currentTimeMillis());
            out.put("runId", id);
            tasks.completeKind(projectId, "sandbox");
        }
        out.put("saved", save && prj != null);
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    @GetMapping("/projects/{id}/runs")
    public ApiResult<List<Map<String, Object>>> runs(@PathVariable String id, Principal p, HttpServletRequest req) {
        Support.requireReader(p, Support.project(db, id));
        Theme th = themeOf(id);
        return ApiResult.ok(db.list("SELECT * FROM sandbox_run WHERE project_id = ? ORDER BY created_at DESC", id).stream().map(r -> summary(r, th)).toList(), RequestIds.existing(req));
    }

    @GetMapping("/runs/{id}")
    public ApiResult<Map<String, Object>> run(@PathVariable String id, Principal p, HttpServletRequest req) {
        Map<String, Object> r = Support.require(db.one("SELECT * FROM sandbox_run WHERE id = ?", id), "运行记录");
        Support.requireReader(p, Support.project(db, String.valueOf(r.get("project_id"))));
        Map<String, Object> m = summary(r, themeOf(String.valueOf(r.get("project_id"))));
        m.put("result", Json.node(String.valueOf(r.get("result"))));
        return ApiResult.ok(m, RequestIds.existing(req));
    }

    private Theme themeOf(String projectId) {
        Map<String, Object> ch = Support.require(db.one("SELECT c.* FROM challenge c JOIN project p ON p.challenge_id = c.id WHERE p.id = ?", projectId), "挑战");
        return Themes.get(String.valueOf(ch.get("theme")));
    }

    public static Map<String, Object> summary(Map<String, Object> r, Theme th) {
        Map<String, Object> m = Rows.camel(r, "params");
        var result = Json.node(String.valueOf(r.get("result")));
        m.put("scenarioName", result.path("scenarioName").asText());
        m.put("metrics", result.path("metrics"));
        m.put("passed", result.path("passed").asBoolean());
        m.put("failed", ((com.fasterxml.jackson.databind.node.ArrayNode) result.path("constraints")).findValuesAsText("passed"));
        List<String> failed = new ArrayList<>();
        result.path("constraints").forEach(c -> { if (!c.path("passed").asBoolean()) failed.add(c.path("label").asText()); });
        m.put("failedLabels", failed);
        m.put("agentTaskId", r.get("agent_task_id"));
        m.remove("result");
        return m;
    }
}
