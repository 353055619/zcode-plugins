package com.godw.atlas.gateway;

import com.godw.atlas.core.Db;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/** 每一次经网关转发的请求都落一行：带请求 ID、归属接口模板、状态与耗时。 */
@Service
public class AccessLogService {
    public record Entry(String requestId, String method, String path, String routeId, String service,
                        String userId, String role, int status, long durationMs, String error) {}

    private static final Pattern ID_LIKE = Pattern.compile("^(\\d+|[a-z]{1,6}_[0-9a-z]{6,14}|[0-9a-fA-F-]{20,})$");

    private final Db db;

    public AccessLogService(Db db) {
        this.db = db;
    }

    public void record(Entry e) {
        try {
            db.exec("INSERT INTO access_log (request_id, log_day, method, path, path_tpl, route_id, service, user_id, user_role, status, duration_ms, error, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    e.requestId(), LocalDate.now().toString(), e.method(), cut(e.path(), 500), template(e.path()),
                    e.routeId(), e.service(), e.userId(), e.role(), e.status(), e.durationMs(), cut(e.error(), 250), System.currentTimeMillis());
        } catch (Exception ex) {
            // 记录失败不影响已返回的响应
        }
    }

    /** 把路径里的 ID 段归一化为 {id}，使同一接口的调用能聚合到一行。 */
    public static String template(String path) {
        String[] segs = path.split("/", -1);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < segs.length; i++) {
            if (i > 0) sb.append('/');
            sb.append(ID_LIKE.matcher(segs[i]).matches() ? "{id}" : segs[i]);
        }
        return sb.toString();
    }

    private static String cut(String s, int n) {
        if (s == null) return null;
        return s.length() <= n ? s : s.substring(0, n);
    }

    public Map<String, Object> daily(String day) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("date", day);
        out.put("total", db.count("SELECT COUNT(*) FROM access_log WHERE log_day = ?", day));
        out.put("errors", db.count("SELECT COUNT(*) FROM access_log WHERE log_day = ? AND status >= 400", day));
        out.put("avgMs", db.one("SELECT COALESCE(AVG(duration_ms),0) AS v FROM access_log WHERE log_day = ?", day).get("v"));
        out.put("byService", db.list("SELECT service, COUNT(*) AS count, SUM(CASE WHEN status >= 400 THEN 1 ELSE 0 END) AS errors, AVG(duration_ms) AS avg_ms FROM access_log WHERE log_day = ? GROUP BY service ORDER BY count DESC", day));
        out.put("interfaces", db.list("SELECT method, path_tpl, service, COUNT(*) AS count, SUM(CASE WHEN status >= 400 THEN 1 ELSE 0 END) AS errors, AVG(duration_ms) AS avg_ms, MAX(duration_ms) AS max_ms, MAX(created_at) AS last_at FROM access_log WHERE log_day = ? GROUP BY method, path_tpl, service ORDER BY count DESC, path_tpl", day));
        return out;
    }

    public List<Map<String, Object>> trend(int days) {
        return db.list("SELECT log_day, COUNT(*) AS count, SUM(CASE WHEN status >= 400 THEN 1 ELSE 0 END) AS errors, COUNT(DISTINCT user_id) AS users FROM access_log WHERE log_day >= ? GROUP BY log_day ORDER BY log_day",
                LocalDate.now().minusDays(days - 1).toString());
    }

    public List<Map<String, Object>> requests(String day, String userId, String service, String q, Integer minStatus, int limit) {
        StringBuilder sql = new StringBuilder("SELECT id, request_id, log_day, method, path, path_tpl, route_id, service, user_id, user_role, status, duration_ms, error, created_at FROM access_log WHERE log_day = ?");
        java.util.ArrayList<Object> args = new java.util.ArrayList<>(List.of(day));
        if (userId != null && !userId.isBlank()) {
            sql.append(" AND user_id = ?");
            args.add(userId);
        }
        if (service != null && !service.isBlank()) {
            sql.append(" AND service = ?");
            args.add(service);
        }
        if (minStatus != null) {
            sql.append(" AND status >= ?");
            args.add(minStatus);
        }
        if (q != null && !q.isBlank()) {
            sql.append(" AND (LOWER(request_id) LIKE ? OR LOWER(path) LIKE ?)");
            args.add("%" + q.toLowerCase() + "%");
            args.add("%" + q.toLowerCase() + "%");
        }
        sql.append(" ORDER BY id DESC LIMIT ?");
        args.add(Math.max(1, Math.min(limit, 500)));
        return db.list(sql.toString(), args.toArray());
    }

    public Map<String, Object> byRequestId(String requestId) {
        return db.one("SELECT * FROM access_log WHERE request_id = ? ORDER BY id DESC LIMIT 1", requestId);
    }
}
