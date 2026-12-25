package com.godw.atlas.learn.api;

import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Principal;
import com.godw.atlas.core.RequestIds;
import com.godw.atlas.core.RequireRole;
import com.godw.atlas.core.Roles;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

@RestController
public class ProjectController {
    private final ProjectService projects;

    public ProjectController(ProjectService projects) {
        this.projects = projects;
    }

    @PostMapping("/projects/claim")
    @RequireRole(Roles.STUDENT)
    public ApiResult<Map<String, Object>> claim(@RequestBody Map<String, Object> body, Principal p, HttpServletRequest req) {
        return ApiResult.ok(projects.claim(p, Support.str(body, "challengeId", "挑战")), RequestIds.existing(req));
    }

    @GetMapping("/projects/mine")
    @RequireRole(Roles.STUDENT)
    public ApiResult<List<Map<String, Object>>> mine(Principal p, HttpServletRequest req) {
        return ApiResult.ok(projects.listFor(p.userId()), RequestIds.existing(req));
    }

    @GetMapping("/projects")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<List<Map<String, Object>>> all(@RequestParam(required = false) String status,
                                                    @RequestParam(required = false) String studentId,
                                                    @RequestParam(required = false) String challengeId, HttpServletRequest req) {
        return ApiResult.ok(projects.listAll(status, studentId, challengeId), RequestIds.existing(req));
    }

    @GetMapping("/projects/{id}")
    public ApiResult<Map<String, Object>> detail(@PathVariable String id, Principal p, HttpServletRequest req) {
        Support.requireReader(p, Support.project(projects.db(), id));
        return ApiResult.ok(projects.detail(id, p), RequestIds.existing(req));
    }

    @GetMapping("/projects/{id}/timeline")
    public ApiResult<List<Map<String, Object>>> timeline(@PathVariable String id, Principal p, HttpServletRequest req) {
        Support.requireReader(p, Support.project(projects.db(), id));
        return ApiResult.ok(projects.timeline(id), RequestIds.existing(req));
    }
}
