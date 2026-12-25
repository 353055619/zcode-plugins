package com.godw.atlas.commonsvc;

import com.godw.atlas.core.ApiResult;
import com.godw.atlas.core.Db;
import com.godw.atlas.core.RequestIds;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;

/** 网关轮询的内部接口：返回当前启用的路由与版本号。 */
@RestController
public class InternalController {
    private final Db db;

    public InternalController(Db db) {
        this.db = db;
    }

    @GetMapping("/internal/routes")
    public ApiResult<Map<String, Object>> routes(HttpServletRequest req) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("version", RouteController.version(db));
        out.put("knownServices", RouteController.KNOWN_SERVICES);
        out.put("routes", db.list("SELECT * FROM gateway_route WHERE enabled = TRUE ORDER BY sort_order DESC, prefix DESC")
                .stream().map(RouteController::view).toList());
        return ApiResult.ok(out, RequestIds.existing(req));
    }
}
