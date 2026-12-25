package com.godw.atlas.learn.api;

import com.godw.atlas.core.ApiException;
import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Principal;
import com.godw.atlas.core.RequestIds;
import com.godw.atlas.core.RequireRole;
import com.godw.atlas.core.Roles;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

@RestController
public class TaskController {
    private final Db db;
    private final TaskService tasks;

    public TaskController(Db db, TaskService tasks) {
        this.db = db;
        this.tasks = tasks;
    }

    @GetMapping("/tasks/mine")
    @RequireRole(Roles.STUDENT)
    public ApiResult<List<Map<String, Object>>> mine(Principal p, @RequestParam(required = false) String status, HttpServletRequest req) {
        return ApiResult.ok(tasks.listFor(p.userId(), status), RequestIds.existing(req));
    }

    @PostMapping("/tasks/{id}/done")
    @RequireRole(Roles.STUDENT)
    public ApiResult<Map<String, Object>> done(@PathVariable String id, Principal p, HttpServletRequest req) {
        Map<String, Object> t = Support.require(db.one("SELECT * FROM task WHERE id = ?", id), "任务");
        if (!p.userId().equals(t.get("student_id"))) throw ApiException.forbidden("只能完成自己的任务");
        if (!"todo".equals(t.get("status"))) throw ApiException.badRequest("这个任务已经完成了");
        return ApiResult.ok(tasks.done(id), RequestIds.existing(req));
    }
}
