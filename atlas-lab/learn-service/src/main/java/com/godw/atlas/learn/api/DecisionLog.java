package com.godw.atlas.learn.api;

import com.godw.atlas.core.Db;
import com.godw.atlas.core.Ids;
import com.godw.atlas.core.Json;
import com.godw.atlas.core.Rows;
import org.springframework.stereotype.Component;

import java.util.Map;

/** 记录学生在项目里做过的每一个关键判断，供能力档案与教师回放使用。 */
@Component
public class DecisionLog {
    private final Db db;

    public DecisionLog(Db db) {
        this.db = db;
    }

    public Map<String, Object> record(String projectId, String studentId, String kind, String title, String detail,
                                      String reasoning, Object evidence, Object meta, boolean aiInvolved) {
        String id = Ids.newId("dec");
        long now = System.currentTimeMillis();
        db.exec("INSERT INTO decision (id, project_id, student_id, kind, title, detail, reasoning, evidence, meta, ai_involved, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                id, projectId, studentId, kind, title, cut(detail, 2000), cut(reasoning, 2000), Json.str(evidence == null ? Rows.json(null) : evidence),
                Json.str(meta == null ? Rows.json(null) : meta), aiInvolved, now);
        return Rows.camel(db.one("SELECT * FROM decision WHERE id = ?", id), "evidence", "meta");
    }

    private static String cut(String s, int n) {
        if (s == null) return null;
        return s.length() <= n ? s : s.substring(0, n);
    }
}
