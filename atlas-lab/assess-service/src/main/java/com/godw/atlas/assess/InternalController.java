package com.godw.atlas.assess;

import com.godw.atlas.core.ApiException;
import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.RequestIds;
import com.godw.atlas.core.Rows;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;

/** 供学习服务调用的内部接口（需内部口令）。 */
@RestController
public class InternalController {
    private final Db db;
    private final PolicyController policies;
    private final DiagnosticService diagnostics;

    public InternalController(Db db, PolicyController policies, DiagnosticService diagnostics) {
        this.db = db;
        this.policies = policies;
        this.diagnostics = diagnostics;
    }

    /** AI 使用边界 + 该项目是否有进行中的答辩（答辩期间 AI 辅助关闭）。 */
    @GetMapping("/internal/ai-policy")
    public ApiResult<Map<String, Object>> policy(@RequestParam String challengeId, @RequestParam(required = false) String projectId, HttpServletRequest req) {
        Map<String, Object> out = new LinkedHashMap<>(policies.getOrDefault(challengeId));
        boolean defenseActive = projectId != null && db.one("SELECT id FROM defense WHERE project_id = ? AND status = 'in_progress'", projectId) != null;
        out.put("defenseActive", defenseActive);
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    @GetMapping("/internal/rubrics/{id}")
    public ApiResult<Map<String, Object>> rubric(@PathVariable String id, HttpServletRequest req) {
        Map<String, Object> row = db.one("SELECT * FROM rubric WHERE id = ?", id);
        if (row == null) throw ApiException.notFound("评价量规不存在");
        return ApiResult.ok(Rows.camel(row, "dimensions"), RequestIds.existing(req));
    }

    @PostMapping("/internal/diagnostics")
    public ApiResult<Map<String, Object>> createDiagnostic(@RequestBody JsonNode body, HttpServletRequest req) {
        return ApiResult.ok(diagnostics.create(body), RequestIds.existing(req));
    }
}
