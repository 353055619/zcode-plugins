package com.godw.atlas.learn.api;

import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.Ids;
import com.godw.atlas.core.Principal;
import com.godw.atlas.core.RequestIds;
import com.godw.atlas.core.Rows;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 学生提出的假设：必须是学生自己写的判断，不经过 AI。 */
@RestController
public class HypothesisController {
    private final Db db;
    private final DecisionLog decisions;
    private final TaskService tasks;

    public HypothesisController(Db db, DecisionLog decisions, TaskService tasks) {
        this.db = db;
        this.decisions = decisions;
        this.tasks = tasks;
    }

    @GetMapping("/projects/{id}/hypotheses")
    public ApiResult<List<Map<String, Object>>> list(@PathVariable String id, Principal p, HttpServletRequest req) {
        Support.requireReader(p, Support.project(db, id));
        return ApiResult.ok(db.list("SELECT * FROM hypothesis WHERE project_id = ? ORDER BY created_at", id).stream().map(Rows::camel).toList(), RequestIds.existing(req));
    }

    @PostMapping("/projects/{id}/hypotheses")
    public ApiResult<Map<String, Object>> create(@PathVariable String id, @RequestBody Map<String, Object> body, Principal p, HttpServletRequest req) {
        Map<String, Object> prj = Support.project(db, id);
        Support.requireOwner(p, prj);
        String text = Support.str(body, "text", "假设内容");
        if (text.length() < 8) throw com.godw.atlas.core.ApiException.badRequest("假设至少写 8 个字，说清楚你认为什么会导致什么");
        String metric = Support.opt(body, "metric");
        if (metric != null && metric.isBlank()) metric = null;
        String hid = Ids.newId("hyp");
        db.exec("INSERT INTO hypothesis (id, project_id, text, metric, status, created_at) VALUES (?,?,?,?,'active',?)",
                hid, id, text, metric, System.currentTimeMillis());
        boolean hasNumber = (text + " " + (metric == null ? "" : metric)).matches(".*\\d.*");
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("hasMetric", metric != null);
        meta.put("hasNumber", hasNumber);
        meta.put("hypothesisId", hid);
        decisions.record(id, p.userId(), "hypothesis", "提出假设：" + cut(text, 40), text, metric, null, meta, false);
        tasks.completeKind(id, "hypothesis");
        return ApiResult.ok(Rows.camel(db.one("SELECT * FROM hypothesis WHERE id = ?", hid)), RequestIds.existing(req));
    }

    private static String cut(String s, int n) {
        return s.length() <= n ? s : s.substring(0, n) + "…";
    }
}
