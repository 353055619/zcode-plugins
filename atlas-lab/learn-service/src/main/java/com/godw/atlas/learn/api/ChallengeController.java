package com.godw.atlas.learn.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.godw.atlas.core.ApiException;
import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Ids;
import com.godw.atlas.core.Principal;
import com.godw.atlas.core.RequestIds;
import com.godw.atlas.core.RequireRole;
import com.godw.atlas.core.Roles;
import com.godw.atlas.core.Rows;
import com.godw.atlas.learn.client.AssessClient;
import com.godw.atlas.learn.client.DictClient;
import com.godw.atlas.learn.theme.Theme;
import com.godw.atlas.learn.theme.Themes;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** 挑战：教师发布，学生领取。 */
@RestController
public class ChallengeController {
    private final Db db;
    private final DictClient dicts;
    private final AssessClient assess;

    public ChallengeController(Db db, DictClient dicts, AssessClient assess) {
        this.db = db;
        this.dicts = dicts;
        this.assess = assess;
    }

    @GetMapping("/challenges")
    public ApiResult<List<Map<String, Object>>> list(Principal p, @RequestParam(required = false) String theme,
                                                     @RequestParam(required = false) String status, HttpServletRequest req) {
        boolean student = p.role().equals(Roles.STUDENT);
        StringBuilder sql = new StringBuilder("SELECT * FROM challenge WHERE 1=1");
        List<Object> args = new ArrayList<>();
        if (student) {
            sql.append(" AND status = 'published'");
        } else if (status != null && !status.isBlank()) {
            sql.append(" AND status = ?");
            args.add(status);
        }
        if (theme != null && !theme.isBlank()) {
            sql.append(" AND theme = ?");
            args.add(theme);
        }
        sql.append(" ORDER BY CASE status WHEN 'published' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, created_at DESC");
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> r : db.list(sql.toString(), args.toArray())) {
            Map<String, Object> v = view(r);
            if (student) {
                Map<String, Object> mine = db.one("SELECT id, status FROM project WHERE challenge_id = ? AND student_id = ? ORDER BY created_at DESC LIMIT 1",
                        r.get("id"), p.userId());
                v.put("myProjectId", mine == null ? null : mine.get("id"));
                v.put("myProjectStatus", mine == null ? null : mine.get("status"));
            }
            v.put("projectCount", db.count("SELECT COUNT(*) FROM project WHERE challenge_id = ?", r.get("id")));
            out.add(v);
        }
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    @GetMapping("/challenges/{id}")
    public ApiResult<Map<String, Object>> detail(@PathVariable String id, Principal p, HttpServletRequest req) {
        Map<String, Object> r = Support.require(db.one("SELECT * FROM challenge WHERE id = ?", id), "挑战");
        if (p.role().equals(Roles.STUDENT) && !"published".equals(r.get("status"))) {
            throw ApiException.notFound("挑战不存在或尚未发布");
        }
        Map<String, Object> out = view(r);
        Theme th = Themes.get(String.valueOf(r.get("theme")));
        out.put("scenarios", th.scenarios.stream().map(s -> Map.of("code", s.code(), "name", s.name(), "description", s.description())).toList());
        out.put("datasetSummary", th.datasetSummary());
        out.put("constraints", constraintLabels(th));
        try {
            out.put("rubric", assess.rubric(String.valueOf(r.get("rubric_id"))));
        } catch (ApiException e) {
            out.put("rubric", null);
            out.put("rubricWarning", e.getMessage());
        }
        if (!p.role().equals(Roles.STUDENT)) {
            out.put("projectCount", db.count("SELECT COUNT(*) FROM project WHERE challenge_id = ?", id));
        } else {
            Map<String, Object> mine = db.one("SELECT id, status FROM project WHERE challenge_id = ? AND student_id = ? ORDER BY created_at DESC LIMIT 1", id, p.userId());
            out.put("myProjectId", mine == null ? null : mine.get("id"));
            out.put("myProjectStatus", mine == null ? null : mine.get("status"));
        }
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    @PostMapping("/challenges")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<Map<String, Object>> create(@RequestBody Map<String, Object> body, Principal p, HttpServletRequest req) {
        validate(body);
        String id = Ids.newId("ch");
        long now = System.currentTimeMillis();
        db.exec("INSERT INTO challenge (id, theme, title, brief, background, goal, difficulty, status, rubric_id, creator_id, creator_name, created_at, updated_at) VALUES (?,?,?,?,?,?,?,'draft',?,?,?,?,?)",
                id, body.get("theme"), body.get("title"), body.get("brief"), Support.opt(body, "background"), Support.opt(body, "goal"),
                body.get("difficulty"), body.get("rubricId"), p.userId(), p.name(), now, now);
        return ApiResult.ok(view(Support.require(db.one("SELECT * FROM challenge WHERE id = ?", id), "挑战")), RequestIds.existing(req));
    }

    @PutMapping("/challenges/{id}")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<Map<String, Object>> update(@PathVariable String id, @RequestBody Map<String, Object> body, Principal p, HttpServletRequest req) {
        Map<String, Object> r = Support.require(db.one("SELECT * FROM challenge WHERE id = ?", id), "挑战");
        if ("archived".equals(r.get("status"))) throw ApiException.badRequest("已归档的挑战不能修改");
        validate(body);
        db.exec("UPDATE challenge SET theme = ?, title = ?, brief = ?, background = ?, goal = ?, difficulty = ?, rubric_id = ?, updated_at = ? WHERE id = ?",
                body.get("theme"), body.get("title"), body.get("brief"), Support.opt(body, "background"), Support.opt(body, "goal"),
                body.get("difficulty"), body.get("rubricId"), System.currentTimeMillis(), id);
        return ApiResult.ok(view(db.one("SELECT * FROM challenge WHERE id = ?", id)), RequestIds.existing(req));
    }

    @PostMapping("/challenges/{id}/publish")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<Map<String, Object>> publish(@PathVariable String id, HttpServletRequest req) {
        Map<String, Object> r = Support.require(db.one("SELECT * FROM challenge WHERE id = ?", id), "挑战");
        JsonNode rubric = assess.rubric(String.valueOf(r.get("rubric_id")));
        if (!"published".equals(rubric.path("status").asText())) {
            throw ApiException.badRequest("评价量规「" + rubric.path("name").asText() + "」还没有发布，请先在评估服务中发布量规");
        }
        db.exec("UPDATE challenge SET status = 'published', published_at = ?, updated_at = ? WHERE id = ?", System.currentTimeMillis(), System.currentTimeMillis(), id);
        return ApiResult.ok(view(db.one("SELECT * FROM challenge WHERE id = ?", id)), RequestIds.existing(req));
    }

    @PostMapping("/challenges/{id}/archive")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<Map<String, Object>> archive(@PathVariable String id, HttpServletRequest req) {
        db.exec("UPDATE challenge SET status = 'archived', updated_at = ? WHERE id = ?", System.currentTimeMillis(), id);
        return ApiResult.ok(view(Support.require(db.one("SELECT * FROM challenge WHERE id = ?", id), "挑战")), RequestIds.existing(req));
    }

    private void validate(Map<String, Object> body) {
        String title = Support.str(body, "title", "挑战标题");
        if (title.length() < 4 || title.length() > 60) throw ApiException.badRequest("挑战标题需为 4–60 个字");
        String brief = Support.str(body, "brief", "挑战背景");
        if (brief.length() < 10) throw ApiException.badRequest("挑战背景至少写 10 个字，让学生明白要解决什么问题");
        String theme = Support.str(body, "theme", "沙盘主题");
        try {
            Themes.get(theme);
        } catch (IllegalArgumentException e) {
            throw ApiException.badRequest("沙盘主题不存在：" + theme);
        }
        String level = Support.str(body, "difficulty", "难度");
        if (!dicts.codes("challenge.level").contains(level)) {
            throw ApiException.badRequest("难度「" + level + "」不在数据字典 challenge.level 中，请到工服控制台维护或改选已有难度");
        }
        String rubricId = Support.str(body, "rubricId", "评价量规");
        JsonNode rubric = assess.rubric(rubricId);
        if (rubric.path("dimensions").isArray() && rubric.path("dimensions").isEmpty()) {
            throw ApiException.badRequest("评价量规「" + rubric.path("name").asText() + "」还没有配置维度");
        }
    }

    public static Map<String, Object> view(Map<String, Object> r) {
        Map<String, Object> m = Rows.camel(r);
        Theme th = Themes.get(String.valueOf(r.get("theme")));
        m.put("themeName", th.name);
        m.put("themeTagline", th.tagline);
        m.put("unit", th.unit);
        m.put("themeMeta", themeMeta(th));
        return m;
    }

    /** 主题的业务名词，供评估服务生成诊断题与答辩情境时使用正确的说法。 */
    public static Map<String, Object> themeMeta(Theme th) {
        Map<String, Object> t = new java.util.LinkedHashMap<>();
        t.put("name", th.name);
        t.put("unit", th.unit);
        t.put("wasteLabel", th.wasteLabel);
        t.put("waitLabel", th.waitLabel);
        t.put("unservedLabel", th.unservedLabel);
        t.put("costLabel", th.costLabel);
        t.put("wasteTargetPct", th.wasteTargetPct);
        Map<String, String> labels = new java.util.LinkedHashMap<>();
        th.labels.forEach((k, v) -> labels.put(k, v.label()));
        t.put("paramLabels", labels);
        t.put("forecastOptions", th.labels.get("forecast").options());
        t.put("scenarios", th.scenarios.stream().map(s -> Map.of("code", s.code(), "name", s.name(), "description", s.description())).toList());
        t.put("reserveReason", th.reserveReason);
        Map<String, Object> spike = th.facts.get(3);
        t.put("spikeFact", Map.of("title", String.valueOf(spike.get("title")), "detail", String.valueOf(spike.get("detail"))));
        t.put("facts", th.facts);
        // 每个情境里受影响最大的时段，答辩出数值题时使用
        List<Map<String, Object>> defenseFacts = new ArrayList<>();
        for (var sc : th.scenarios) {
            double bestScore = -1;
            int bd = 0, bt = 0;
            for (int d = 0; d < th.dayFactor.length; d++) {
                for (int sl = 0; sl < th.slotDemand.length; sl++) {
                    double baseDemand = th.slotDemand[sl] * th.dayFactor[d];
                    double impact = sc.demandFactor()[d][sl] * sc.supplyFactor()[d][sl];
                    double score = Math.abs(impact - 1) * baseDemand;
                    if (score > bestScore) { bestScore = score; bd = d; bt = sl; }
                }
            }
            double baseDemand = th.slotDemand[bt] * th.dayFactor[bd];
            Map<String, Object> f = new java.util.LinkedHashMap<>();
            f.put("code", sc.code());
            f.put("day", th.dayLabels[bd]);
            f.put("slot", th.slotLabels[bt]);
            f.put("baseDemand", Math.round(baseDemand));
            f.put("demandFactor", sc.demandFactor()[bd][bt]);
            f.put("supplyFactor", sc.supplyFactor()[bd][bt]);
            f.put("expectedDemand", Math.round(baseDemand * sc.demandFactor()[bd][bt]));
            defenseFacts.add(f);
        }
        t.put("defenseFacts", defenseFacts);
        Map<String, Object> base = th.baseline();
        t.put("baseline", Map.of("waste", Math.round(((Number) base.get("waste")).doubleValue()),
                "avgWait", Math.round(((Number) base.get("avgWait")).doubleValue() * 10) / 10.0,
                "cost", Math.round(((Number) base.get("cost")).doubleValue()), "demand", Math.round(((Number) base.get("demand")).doubleValue())));
        return t;
    }

    public static List<Map<String, Object>> constraintLabels(Theme th) {
        List<Map<String, Object>> out = new ArrayList<>();
        out.add(Map.of("code", "waste", "label", th.wasteLabel + "比现状减少 ≥ " + (int) th.wasteTargetPct + "%"));
        out.add(Map.of("code", "wait", "label", th.waitLabel + "不高于现状"));
        out.add(Map.of("code", "serve", "label", th.unservedLabel + "占比 ≤ " + th.maxUnservedPct + "%"));
        out.add(Map.of("code", "budget", "label", th.costLabel + "（每百" + th.unit + "服务量）不高于现状"));
        out.add(Map.of("code", "experience", "label", "满意度 ≥ 80%"));
        return out;
    }
}
