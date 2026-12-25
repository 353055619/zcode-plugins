package com.godw.atlas.learn.agent;

import com.fasterxml.jackson.databind.JsonNode;
import com.godw.atlas.core.ApiException;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Ids;
import com.godw.atlas.core.Json;
import com.godw.atlas.core.Principal;
import com.godw.atlas.core.Rows;
import com.godw.atlas.learn.api.DecisionLog;
import com.godw.atlas.learn.api.Support;
import com.godw.atlas.learn.client.AssessClient;
import com.godw.atlas.learn.theme.Theme;
import com.godw.atlas.learn.theme.Themes;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Agent 协作的入口：先按评估服务里的「AI 使用边界」和答辩状态放行，再交给模型适配层生成，
 * 产出落库并标明来源模型；学生对产出的采纳/驳回都记为关键判断。
 */
@Service
public class AgentService {
    public static final Map<String, String> AGENT_NAMES = Map.of("researcher", "研究员", "questioner", "质疑者", "strategist", "策略师");

    private final Db db;
    private final AssessClient assess;
    private final DecisionLog decisions;
    private final LocalSimulatedBackend local;
    private final RemoteAgentBackend remote;
    private final AgentConfig cfg;

    public AgentService(Db db, AssessClient assess, DecisionLog decisions, LocalSimulatedBackend local, RemoteAgentBackend remote, AgentConfig cfg) {
        this.db = db;
        this.assess = assess;
        this.decisions = decisions;
        this.local = local;
        this.remote = remote;
        this.cfg = cfg;
    }

    private AgentBackend backend() {
        return cfg.remote() ? remote : local;
    }

    public Map<String, Object> delegate(Principal p, String projectId, Map<String, Object> body) {
        Map<String, Object> prj = Support.project(db, projectId);
        Support.requireOwner(p, prj);
        Map<String, Object> ch = Support.require(db.one("SELECT * FROM challenge WHERE id = ?", prj.get("challenge_id")), "挑战");
        String agent = Support.str(body, "agent", "Agent 角色");
        String taskType = Support.str(body, "taskType", "任务类型");
        if (!AGENT_NAMES.containsKey(agent)) throw ApiException.badRequest("Agent 角色只能是研究员、质疑者或策略师");

        // 1) AI 使用边界与答辩状态（评估服务）
        JsonNode policy = assess.policy(String.valueOf(prj.get("challenge_id")), projectId);
        if (policy.path("defenseActive").asBoolean()) {
            throw new ApiException(403, "AI_OFF", "答辩期间 AI 辅助已关闭，不能委托 Agent，请独立完成");
        }
        boolean allowed = switch (agent) {
            case "researcher" -> policy.path("allowResearcher").asBoolean(true);
            case "questioner" -> policy.path("allowQuestioner").asBoolean(true);
            default -> policy.path("allowStrategist").asBoolean(true);
        };
        if (!allowed) throw ApiException.forbidden("教师在「AI 使用边界」里关闭了" + AGENT_NAMES.get(agent) + "，本次委托被拒绝");
        long used = db.count("SELECT COUNT(*) FROM agent_task WHERE project_id = ?", projectId);
        long max = policy.path("maxDelegations").asLong(20);
        if (used >= max) throw ApiException.forbidden("本挑战最多可委托 " + max + " 次，已经用完。请自己完成判断，或请教师调整边界");

        // 2) 组装上下文
        Theme th = Themes.get(String.valueOf(ch.get("theme")));
        Map<String, Object> ctx = new LinkedHashMap<>();
        String hypothesisId = Support.opt(body, "hypothesisId");
        if (hypothesisId == null && taskType.contains("hypothesis")) {
            // 没指定假设时，默认分析或质疑最新一条
            Map<String, Object> latest = db.one("SELECT id FROM hypothesis WHERE project_id = ? ORDER BY created_at DESC LIMIT 1", projectId);
            hypothesisId = latest == null ? null : String.valueOf(latest.get("id"));
        }
        if (hypothesisId != null) {
            Map<String, Object> h = db.one("SELECT * FROM hypothesis WHERE id = ? AND project_id = ?", hypothesisId, projectId);
            if (h == null) throw ApiException.notFound("假设不存在或不属于本项目");
            ctx.put("hypothesis", Map.of("id", hypothesisId, "text", h.get("text"), "metric", String.valueOf(h.get("metric") == null ? "" : h.get("metric"))));
        }
        Map<String, Object> plan = null;
        String planId = Support.opt(body, "planId");
        if (planId != null) plan = db.one("SELECT * FROM plan WHERE id = ? AND project_id = ?", planId, projectId);
        if (plan == null) plan = db.one("SELECT * FROM plan WHERE id = ?", prj.get("current_plan_id"));
        if (plan != null) {
            ctx.put("plan", Map.of("id", plan.get("id"), "versionNo", plan.get("version_no"),
                    "params", Json.node(String.valueOf(plan.get("params")))));
        } else {
            // 还没有方案时，默认质疑"现状参数"，保证产出有内容
            ctx.put("plan", Map.of("id", "", "versionNo", 0, "implicit", true, "params", th.baselineParams.toMap()));
        }
        List<Map<String, Object>> runs = new ArrayList<>();
        for (Map<String, Object> r : db.list("SELECT id, scenario, result, created_at FROM sandbox_run WHERE project_id = ? ORDER BY created_at DESC LIMIT 8", projectId)) {
            JsonNode res = Json.node(String.valueOf(r.get("result")));
            runs.add(Map.of("id", r.get("id"), "scenario", String.valueOf(r.get("scenario")),
                    "metrics", res.path("metrics"), "passed", res.path("passed"), "at", r.get("created_at")));
        }
        ctx.put("runs", runs);
        ctx.put("note", Support.opt(body, "note"));

        // 3) 生成
        AgentBackend backend = backend();
        Map<String, Object> output;
        try {
            output = backend.generate(new AgentRequest(agent, taskType, th, ctx));
        } catch (ApiException e) {
            throw e;
        } catch (Exception e) {
            throw new ApiException(502, "AGENT_FAILED", "Agent 生成失败：" + e.getClass().getSimpleName());
        }
        output.put("model", backend.model());
        output.put("simulated", backend == local);
        output.put("agentName", AGENT_NAMES.get(agent));

        // 4) 落库
        String id = Ids.newId("agt");
        Map<String, Object> input = new LinkedHashMap<>(body);
        input.put("contextPlanVersion", plan == null ? null : plan.get("version_no"));
        input.put("runsCount", runs.size());
        db.exec("INSERT INTO agent_task (id, project_id, student_id, agent, task_type, input, output, status, model, created_at) VALUES (?,?,?,?,?,?,?,'pending',?,?)",
                id, projectId, p.userId(), agent, taskType, Json.str(input), Json.str(output), backend.model(), System.currentTimeMillis());
        return view(db.one("SELECT * FROM agent_task WHERE id = ?", id));
    }

    public Map<String, Object> verdict(Principal p, String agentTaskId, Map<String, Object> body) {
        Map<String, Object> task = Support.require(db.one("SELECT * FROM agent_task WHERE id = ?", agentTaskId), "Agent 委托");
        Map<String, Object> prj = Support.project(db, String.valueOf(task.get("project_id")));
        Support.requireOwner(p, prj);
        if (!"pending".equals(task.get("status"))) throw ApiException.badRequest("这条 Agent 产出已经有裁决了，不能重复裁决");
        String verdict = Support.str(body, "verdict", "裁决");
        if (!verdict.equals("adopt") && !verdict.equals("reject")) throw ApiException.badRequest("裁决只能是 adopt（采纳）或 reject（驳回）");
        String reasoning = Support.str(body, "reasoning", "裁决理由");
        if (reasoning.length() < 10) throw ApiException.badRequest("请写清裁决理由，至少 10 个字");

        List<String> runIds = stringList(body.get("evidenceRunIds"));
        List<Map<String, Object>> evidence = new ArrayList<>();
        for (String rid : runIds) {
            Map<String, Object> r = db.one("SELECT * FROM sandbox_run WHERE id = ? AND project_id = ?", rid, prj.get("id"));
            if (r == null) throw ApiException.badRequest("证据 " + rid + " 不属于本项目");
            JsonNode res = Json.node(String.valueOf(r.get("result")));
            Map<String, Object> e = new LinkedHashMap<>();
            e.put("type", "run");
            e.put("id", rid);
            e.put("scenario", r.get("scenario"));
            e.put("scenarioName", res.path("scenarioName").asText());
            e.put("metrics", res.path("metrics"));
            e.put("passed", res.path("passed").asBoolean());
            evidence.add(e);
        }

        JsonNode policy = assess.policy(String.valueOf(prj.get("challenge_id")), String.valueOf(prj.get("id")));
        if (policy.path("requireEvidenceOnVerdict").asBoolean() && evidence.isEmpty()) {
            throw ApiException.forbidden("按本挑战的 AI 使用边界，裁决前必须至少附一条沙盘证据");
        }

        String status = verdict.equals("adopt") ? "adopted" : "rejected";
        db.exec("UPDATE agent_task SET status = ?, decided_at = ? WHERE id = ?", status, System.currentTimeMillis(), agentTaskId);
        JsonNode output = Json.node(String.valueOf(task.get("output")));
        String agentName = AGENT_NAMES.get(String.valueOf(task.get("agent")));
        List<String> scenarios = evidence.stream().map(e -> String.valueOf(e.get("scenario"))).distinct().toList();
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("agent", task.get("agent"));
        meta.put("taskType", task.get("task_type"));
        meta.put("verdict", verdict);
        meta.put("evidenceCount", evidence.size());
        meta.put("scenariosChecked", scenarios);
        meta.put("model", task.get("model"));
        Map<String, Object> ch = db.one("SELECT theme FROM challenge c JOIN project p ON p.challenge_id = c.id WHERE p.id = ?", prj.get("id"));
        meta.put("theme", ch == null ? null : ch.get("theme"));
        Map<String, Object> decision = decisions.record(String.valueOf(prj.get("id")), p.userId(), "agent_verdict",
                (verdict.equals("adopt") ? "采纳" : "驳回") + agentName + "的产出：" + output.path("headline").asText(),
                output.path("summary").asText(), reasoning, evidence, meta, true);
        Map<String, Object> out = view(db.one("SELECT * FROM agent_task WHERE id = ?", agentTaskId));
        out.put("decision", decision);
        return out;
    }

    public static Map<String, Object> view(Map<String, Object> r) {
        return Rows.camel(r, "input", "output");
    }

    private static List<String> stringList(Object o) {
        List<String> out = new ArrayList<>();
        if (o instanceof Iterable<?> it) for (Object x : it) if (x != null) out.add(String.valueOf(x));
        return out;
    }
}
