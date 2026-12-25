package com.godw.atlas.assess;

import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Principal;
import com.godw.atlas.core.RequestIds;
import com.godw.atlas.core.RequireRole;
import com.godw.atlas.core.Roles;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** AI 使用边界：教师决定学生能委托哪些 Agent、委托多少次、裁决是否必须带证据。学习服务在每次委托时实时读取。 */
@RestController
public class PolicyController {
    private final Db db;

    public PolicyController(Db db) {
        this.db = db;
    }

    @GetMapping("/ai-policies")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<List<Map<String, Object>>> list(HttpServletRequest req) {
        return ApiResult.ok(db.list("SELECT * FROM ai_policy ORDER BY updated_at DESC").stream().map(PolicyController::view).toList(), RequestIds.existing(req));
    }

    @GetMapping("/ai-policies/{challengeId}")
    public ApiResult<Map<String, Object>> get(@PathVariable String challengeId, HttpServletRequest req) {
        return ApiResult.ok(getOrDefault(challengeId), RequestIds.existing(req));
    }

    @PutMapping("/ai-policies/{challengeId}")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<Map<String, Object>> save(@PathVariable String challengeId, @RequestBody Map<String, Object> body, Principal p, HttpServletRequest req) {
        int max = Support.intOf(body, "maxDelegations", 20);
        if (max < 0 || max > 200) throw com.godw.atlas.core.ApiException.badRequest("委托次数上限需在 0–200 之间");
        db.exec("MERGE INTO ai_policy (challenge_id, challenge_title, allow_researcher, allow_questioner, allow_strategist, max_delegations, require_evidence_on_verdict, notes, updated_by, updated_by_name, updated_at) KEY (challenge_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                challengeId, Support.opt(body, "challengeTitle"),
                Support.boolOf(body, "allowResearcher", true), Support.boolOf(body, "allowQuestioner", true), Support.boolOf(body, "allowStrategist", true),
                max, Support.boolOf(body, "requireEvidenceOnVerdict", false), Support.opt(body, "notes"), p.userId(), p.name(), System.currentTimeMillis());
        return ApiResult.ok(view(db.one("SELECT * FROM ai_policy WHERE challenge_id = ?", challengeId)), RequestIds.existing(req));
    }

    public Map<String, Object> getOrDefault(String challengeId) {
        Map<String, Object> row = db.one("SELECT * FROM ai_policy WHERE challenge_id = ?", challengeId);
        if (row != null) return view(row);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("challengeId", challengeId);
        m.put("challengeTitle", null);
        m.put("allowResearcher", true);
        m.put("allowQuestioner", true);
        m.put("allowStrategist", true);
        m.put("maxDelegations", 20);
        m.put("requireEvidenceOnVerdict", false);
        m.put("notes", null);
        m.put("default", true);
        m.put("updatedAt", null);
        return m;
    }

    public static Map<String, Object> view(Map<String, Object> r) {
        Map<String, Object> m = Support.view(r);
        m.put("default", false);
        return m;
    }
}
