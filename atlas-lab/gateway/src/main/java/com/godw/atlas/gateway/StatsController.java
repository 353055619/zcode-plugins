package com.godw.atlas.gateway;

import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.RequestIds;
import com.godw.atlas.core.RequireRole;
import com.godw.atlas.core.Roles;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

@RestController
public class StatsController {
    private final RouteTable table;
    private final RouteRefresher refresher;
    private final AccessLogService accessLog;
    private final ServiceHealth health;

    public StatsController(RouteTable table, RouteRefresher refresher, AccessLogService accessLog, ServiceHealth health) {
        this.table = table;
        this.refresher = refresher;
        this.accessLog = accessLog;
        this.health = health;
    }

    @GetMapping("/gateway/health")
    public ApiResult<Map<String, Object>> health(HttpServletRequest req) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("status", "UP");
        out.put("routes", routeState());
        out.put("services", health.all());
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    @GetMapping("/gateway/routes")
    public ApiResult<Map<String, Object>> routes(HttpServletRequest req) {
        return ApiResult.ok(routeState(), RequestIds.existing(req));
    }

    @PostMapping("/gateway/routes/refresh")
    @RequireRole(Roles.ADMIN)
    public ApiResult<Map<String, Object>> refresh(HttpServletRequest req) {
        boolean ok = refresher.refresh();
        Map<String, Object> out = routeState();
        out.put("refreshed", ok);
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    @GetMapping("/gateway/routes/lookup")
    public ApiResult<Map<String, Object>> lookup(@RequestParam String path, HttpServletRequest req) {
        Optional<RouteTable.Match> m = table.match(path);
        Map<String, Object> out = new LinkedHashMap<>();
        if (m.isPresent()) {
            out.put("matched", true);
            out.put("route", m.get().rule());
            out.put("targetPath", m.get().targetPath());
            out.put("willForwardTo", "known-service:" + m.get().rule().targetService());
        } else {
            out.put("matched", false);
            out.put("note", "没有命中任何路由，将由网关自己处理（404 或网关内置接口）");
        }
        out.put("tableVersion", table.current().version());
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    @GetMapping("/gateway/stats/daily")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<Map<String, Object>> daily(@RequestParam(required = false) String date, HttpServletRequest req) {
        String day = date == null || date.isBlank() ? LocalDate.now().toString() : date;
        return ApiResult.ok(accessLog.daily(day), RequestIds.existing(req));
    }

    @GetMapping("/gateway/stats/trend")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<List<Map<String, Object>>> trend(@RequestParam(defaultValue = "7") int days, HttpServletRequest req) {
        return ApiResult.ok(accessLog.trend(Math.max(1, Math.min(days, 90))), RequestIds.existing(req));
    }

    @GetMapping("/gateway/stats/requests")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<Map<String, Object>> requests(@RequestParam(required = false) String date,
                                                   @RequestParam(required = false) String userId,
                                                   @RequestParam(required = false) String service,
                                                   @RequestParam(required = false) String q,
                                                   @RequestParam(required = false) Integer minStatus,
                                                   @RequestParam(defaultValue = "50") int limit,
                                                   HttpServletRequest req) {
        String day = date == null || date.isBlank() ? LocalDate.now().toString() : date;
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("date", day);
        out.put("items", accessLog.requests(day, userId, service, q, minStatus, limit));
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    @GetMapping("/gateway/stats/requests/{requestId}")
    @RequireRole({Roles.TEACHER, Roles.ADMIN})
    public ApiResult<Map<String, Object>> byId(@PathVariable String requestId, HttpServletRequest req) {
        Map<String, Object> row = accessLog.byRequestId(requestId);
        if (row == null) throw com.godw.atlas.core.ApiException.notFound("没有找到请求 " + requestId);
        return ApiResult.ok(row, RequestIds.existing(req));
    }

    private Map<String, Object> routeState() {
        RouteTable.Snapshot s = table.current();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("version", s.version());
        out.put("loadedAt", s.loadedAt());
        out.put("source", s.source());
        out.put("lastAttemptAt", table.lastAttempt());
        out.put("lastError", table.lastError());
        out.put("rules", s.rules());
        return out;
    }
}
