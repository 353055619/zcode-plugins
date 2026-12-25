package com.godw.atlas.assess;

import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Principal;
import com.godw.atlas.core.RequestIds;
import com.godw.atlas.core.RequireRole;
import com.godw.atlas.core.Roles;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
public class InterventionController {
    private final MisconceptionService misconceptions;
    private final Db db;

    public InterventionController(MisconceptionService misconceptions, Db db) {
        this.misconceptions = misconceptions;
        this.db = db;
    }

    @PostMapping("/interventions")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<Map<String, Object>> create(@RequestBody Map<String, Object> body, Principal p, HttpServletRequest req) {
        return ApiResult.ok(misconceptions.createIntervention(body, p), RequestIds.existing(req));
    }

    @PostMapping("/interventions/{id}/close")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<Map<String, Object>> close(@PathVariable String id, HttpServletRequest req) {
        db.exec("UPDATE intervention SET status = 'closed', closed_at = ? WHERE id = ?", System.currentTimeMillis(), id);
        return ApiResult.ok(misconceptions.intervention(id), RequestIds.existing(req));
    }
}
