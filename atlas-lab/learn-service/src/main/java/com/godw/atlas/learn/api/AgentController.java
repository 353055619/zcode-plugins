package com.godw.atlas.learn.api;

import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Principal;
import com.godw.atlas.core.RequestIds;
import com.godw.atlas.learn.agent.AgentService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

@RestController
public class AgentController {
    private final Db db;
    private final AgentService agents;

    public AgentController(Db db, AgentService agents) {
        this.db = db;
        this.agents = agents;
    }

    @GetMapping("/projects/{id}/agent-tasks")
    public ApiResult<List<Map<String, Object>>> list(@PathVariable String id, Principal p, HttpServletRequest req) {
        Support.requireReader(p, Support.project(db, id));
        return ApiResult.ok(db.list("SELECT * FROM agent_task WHERE project_id = ? ORDER BY created_at", id).stream().map(AgentService::view).toList(), RequestIds.existing(req));
    }

    @PostMapping("/projects/{id}/agent-tasks")
    public ApiResult<Map<String, Object>> delegate(@PathVariable String id, @RequestBody Map<String, Object> body, Principal p, HttpServletRequest req) {
        return ApiResult.ok(agents.delegate(p, id, body), RequestIds.existing(req));
    }

    @PostMapping("/agent-tasks/{id}/verdict")
    public ApiResult<Map<String, Object>> verdict(@PathVariable String id, @RequestBody Map<String, Object> body, Principal p, HttpServletRequest req) {
        return ApiResult.ok(agents.verdict(p, id, body), RequestIds.existing(req));
    }
}
