package com.godw.atlas.assess;

import com.fasterxml.jackson.databind.JsonNode;
import com.godw.atlas.core.ApiException;
import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Principal;
import com.godw.atlas.core.RequestIds;
import com.godw.atlas.core.RequireRole;
import com.godw.atlas.core.Roles;
import com.godw.atlas.core.Rows;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

@RestController
public class CredentialController {
    private final Db db;

    public CredentialController(Db db) {
        this.db = db;
    }

    @GetMapping("/credentials")
    public ApiResult<List<Map<String, Object>>> list(Principal p, @RequestParam(required = false) String studentId, HttpServletRequest req) {
        String sid = p.role().equals(Roles.STUDENT) ? p.userId() : studentId;
        if (sid == null || sid.isBlank()) throw ApiException.badRequest("请指定学生");
        return ApiResult.ok(db.list("SELECT * FROM credential WHERE student_id = ? ORDER BY issued_at DESC", sid).stream().map(CredentialController::view).toList(), RequestIds.existing(req));
    }

    /** 公开核验：任何人凭凭证编号可查，不需要登录。 */
    @GetMapping("/credentials/verify")
    public ApiResult<Map<String, Object>> verify(@RequestParam String code, HttpServletRequest req) {
        Map<String, Object> row = db.one("SELECT * FROM credential WHERE code = ?", code == null ? "" : code.trim());
        if (row == null) throw ApiException.notFound("没有找到编号为 " + code + " 的凭证");
        Map<String, Object> m = view(row);
        m.put("note", "本凭证由未来学习工坊实验系统签发，仅用于本机演示，数据为合成数据");
        return ApiResult.ok(m, RequestIds.existing(req));
    }

    public static Map<String, Object> view(Map<String, Object> r) {
        Map<String, Object> m = Rows.camel(r, "scores");
        if (m.get("scores") instanceof JsonNode n) {
            List<Map<String, Object>> dims = new java.util.ArrayList<>();
            for (var d : n) {
                Map<String, Object> x = new java.util.LinkedHashMap<>();
                x.put("code", d.path("code").asText());
                x.put("name", d.path("name").asText());
                x.put("level", d.path("level").asInt());
                x.put("levelLabel", d.path("levelLabel").asText());
                x.put("score", d.path("score").asDouble());
                x.put("weight", d.path("weight").asDouble());
                dims.add(x);
            }
            m.put("scores", dims);
        }
        return m;
    }
}
