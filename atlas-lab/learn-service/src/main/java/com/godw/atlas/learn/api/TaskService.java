package com.godw.atlas.learn.api;

import com.godw.atlas.core.Db;
import com.godw.atlas.core.Ids;
import com.godw.atlas.core.Json;
import com.godw.atlas.core.Rows;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;

/** 今日任务：由领取、诊断、教师干预、评审等环节产生，学生逐项完成。 */
@Service
public class TaskService {
    private final Db db;

    public TaskService(Db db) {
        this.db = db;
    }

    public Map<String, Object> create(String projectId, String studentId, String kind, String title, String detail, String source, Object link) {
        String id = Ids.newId("task");
        db.exec("INSERT INTO task (id, project_id, student_id, kind, title, detail, status, source, link, created_at) VALUES (?,?,?,?,?,?,'todo',?,?,?)",
                id, projectId, studentId, kind, title, detail, source, Json.str(Rows.json(link)), System.currentTimeMillis());
        return Rows.camel(db.one("SELECT * FROM task WHERE id = ?", id), "link");
    }

    /** 同一项目同类任务只保留一条未完成的，避免重复刷屏。 */
    public Map<String, Object> createOnce(String projectId, String studentId, String kind, String title, String detail, String source, Object link) {
        Map<String, Object> open = db.one("SELECT id FROM task WHERE project_id = ? AND kind = ? AND status = 'todo'", projectId, kind);
        if (open != null) return null;
        return create(projectId, studentId, kind, title, detail, source, link);
    }

    /** 完成某项目下某一类的全部待办（例如第一次跑沙盘后，"沙盘实验"任务就算完成）。 */
    public int completeKind(String projectId, String kind) {
        return db.exec("UPDATE task SET status = 'done', done_at = ? WHERE project_id = ? AND kind = ? AND status = 'todo'",
                System.currentTimeMillis(), projectId, kind);
    }

    public List<Map<String, Object>> listFor(String studentId, String status) {
        String base = "SELECT t.*, p.status AS project_status, c.title AS challenge_title, c.theme AS theme FROM task t " +
                "LEFT JOIN project p ON p.id = t.project_id LEFT JOIN challenge c ON c.id = p.challenge_id " +
                "WHERE t.student_id = ? %s ORDER BY CASE t.status WHEN 'todo' THEN 0 ELSE 1 END, t.created_at DESC";
        List<Map<String, Object>> rows = (status == null || status.isBlank())
                ? db.list(String.format(base, ""), studentId)
                : db.list(String.format(base, "AND t.status = ?"), studentId, status);
        return rows.stream().map(r -> {
            Map<String, Object> m = view(r, null);
            m.put("projectStatus", r.get("project_status"));
            return m;
        }).toList();
    }

    public List<Map<String, Object>> listByProject(String projectId) {
        return db.list("SELECT * FROM task WHERE project_id = ? ORDER BY CASE status WHEN 'todo' THEN 0 ELSE 1 END, created_at", projectId)
                .stream().map(r -> view(r, null)).toList();
    }

    public static Map<String, Object> view(Map<String, Object> r, String challengeTitle) {
        Map<String, Object> m = Rows.camel(r, "link");
        if (challengeTitle != null) m.put("challengeTitle", challengeTitle);
        return m;
    }

    public Map<String, Object> done(String id) {
        db.exec("UPDATE task SET status = 'done', done_at = ? WHERE id = ? AND status = 'todo'", System.currentTimeMillis(), id);
        return Rows.camel(db.one("SELECT * FROM task WHERE id = ?", id), "link");
    }
}
