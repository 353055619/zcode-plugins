package com.godw.atlas.commonsvc;

import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.AtlasProps;
import com.godw.atlas.core.RequestIds;
import com.godw.atlas.core.RequireRole;
import com.godw.atlas.core.Roles;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

/** 工服管理界面的总览：各服务健康与网关当前加载的路由版本。 */
@RestController
public class AdminController {
    private final Db db;
    private final AtlasProps props;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();

    public AdminController(Db db, AtlasProps props) {
        this.db = db;
        this.props = props;
    }

    @GetMapping("/admin/overview")
    @RequireRole(Roles.ADMIN)
    public ApiResult<Map<String, Object>> overview(HttpServletRequest req) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("routeVersion", RouteController.version(db));
        out.put("counts", Map.of(
                "users", db.count("SELECT COUNT(*) FROM app_user"),
                "routes", db.count("SELECT COUNT(*) FROM gateway_route"),
                "dictTypes", db.count("SELECT COUNT(*) FROM dict_type"),
                "dictItems", db.count("SELECT COUNT(*) FROM dict_item")));
        Map<String, Object> services = new LinkedHashMap<>();
        services.put("common", health(props.serviceUrl("common")));
        services.put("gateway", health(props.serviceUrl("gateway")));
        services.put("learn", health(props.serviceUrl("learn")));
        services.put("assess", health(props.serviceUrl("assess")));
        out.put("services", services);
        out.put("gatewayRoutes", get(props.serviceUrl("gateway") + "/gateway/routes"));
        return ApiResult.ok(out, RequestIds.existing(req));
    }

    private Map<String, Object> health(String base) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("url", base);
        try {
            HttpResponse<String> r = http.send(HttpRequest.newBuilder(URI.create(base + "/actuator/health")).timeout(Duration.ofSeconds(3)).GET().build(), HttpResponse.BodyHandlers.ofString());
            m.put("status", r.statusCode() == 200 && r.body().contains("\"UP\"") ? "UP" : "DOWN");
            m.put("httpStatus", r.statusCode());
        } catch (Exception e) {
            m.put("status", "DOWN");
            m.put("httpStatus", null);
        }
        return m;
    }

    private Object get(String url) {
        try {
            HttpResponse<String> r = http.send(HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(3)).GET().build(), HttpResponse.BodyHandlers.ofString());
            if (r.statusCode() != 200) return Map.of("error", "HTTP " + r.statusCode());
            return com.godw.atlas.core.Json.node(r.body()).path("data");
        } catch (Exception e) {
            return Map.of("error", "网关暂不可达");
        }
    }
}
